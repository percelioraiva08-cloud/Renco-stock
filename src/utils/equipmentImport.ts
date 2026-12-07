import * as XLSX from 'xlsx';
import { EquipamentoRecord, EquipamentosMasterMeta, SaidaRecord } from '../types';
import { findProject } from './projectUtils';

export interface EquipmentImportWarning {
  code: 'MISSING_FLEET' | 'DUPLICATE_KEY' | 'TEXT_IN_DATE_FIELD' | 'MISSING_TYPE_EQUIPMENT' | 'RENTAL_COMPOSITE_KEY';
  message: string;
  count: number;
  samples: string[];
}

export interface EquipmentDiffResult {
  added: EquipamentoRecord[];
  removed: EquipamentoRecord[];
  updated: Array<{
    equipmentKey: string;
    before: EquipamentoRecord;
    after: EquipamentoRecord;
    changedFields: string[];
  }>;
  unchangedCount: number;
  summaryText: string;
}

export interface EquipmentParseResult {
  success: boolean;
  needsSheetSelection?: boolean;
  availableSheets?: string[];
  candidateSheets?: string[];
  selectedSheet?: string;
  delimiter?: string;
  encoding?: string;
  fileName: string;
  fileDate: string;
  equipamentos: EquipamentoRecord[];
  hash: string;
  byProject: Record<string, number>;
  bySituation: Record<string, number>;
  warnings: EquipmentImportWarning[];
  blockingErrors: string[];
  headerRowIndex: number;
  stoppedReason?: string;
}

export type ExpiryStatus = 'EXPIRED' | 'URGENT_15' | 'SOON_45' | 'OK' | 'NONE';

export interface ExpiryEvaluation {
  status: ExpiryStatus;
  daysRemaining: number | null;
  rawValue: string;
  parsedDate: Date | null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0, jane: 0, janv: 0,
  feb: 1, fev: 1, febb: 1,
  mar: 2, marc: 2,
  apr: 3, abr: 3,
  may: 4, mai: 4, mag: 4,
  jun: 5, giu: 5,
  jul: 6, lug: 6,
  aug: 7, ago: 7,
  sep: 8, set: 8, sept: 8,
  oct: 9, out: 9, ott: 9,
  nov: 10,
  dec: 11, dez: 11, dic: 11,
};

function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function cleanText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Normaliza um cabeçalho de coluna para correspondência tolerante
 * (insensível a maiúsculas, acentos, pontos, espaços, °, º, Nº).
 */
export function normalizeHeaderToken(raw: unknown): string {
  const s = stripAccents(String(raw ?? ''))
    .toUpperCase()
    .replace(/[º°]/g, 'O')
    .replace(/\bN\s*[.O°º]?\b/g, 'NO')
    .replace(/NO\./g, 'NO')
    .replace(/[^A-Z0-9]/g, '');
  return s;
}

/**
 * Determina se uma string parece um mojibake comum de Windows-1252 lido como UTF-8.
 */
function hasUtf8Mojibake(text: string): boolean {
  return /\uFFFD/.test(text) || /Ã[§£¡©­³ºª‡]|Â[°ºª]/.test(text);
}

/**
 * Descodifica buffer CSV tentando UTF-8 estrito primeiro; em caso de bytes inválidos
 * ou caracteres de substituição, recorre automaticamente a windows-1252.
 */
export function decodeCsvBuffer(buffer: ArrayBuffer | Uint8Array): { text: string; encoding: 'utf-8' | 'windows-1252' } {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  // BOM UTF-8
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes.subarray(3)),
      encoding: 'utf-8',
    };
  }

  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!hasUtf8Mojibake(utf8Text)) {
      return { text: utf8Text, encoding: 'utf-8' };
    }
  } catch {
    // Bytes inválidos em UTF-8 -> Windows-1252
  }

  try {
    const win1252Text = new TextDecoder('windows-1252').decode(bytes);
    return { text: win1252Text, encoding: 'windows-1252' };
  } catch {
    const latin1Text = new TextDecoder('iso-8859-1').decode(bytes);
    return { text: latin1Text, encoding: 'windows-1252' };
  }
}

/**
 * Deteta automaticamente o delimitador CSV (';', ',', '\t') nas primeiras 15 linhas.
 */
export function detectCsvDelimiter(text: string): ';' | ',' | '\t' {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).slice(0, 15);
  const candidates: Array<';' | ',' | '\t'> = [';', ',', '\t'];
  const scores: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };

  for (const line of lines) {
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && (ch === ';' || ch === ',' || ch === '\t')) {
        scores[ch] += 1;
      }
    }
  }

  let best: ';' | ',' | '\t' = ';';
  let bestScore = -1;
  for (const cand of candidates) {
    if (scores[cand] > bestScore) {
      bestScore = scores[cand];
      best = cand;
    }
  }
  return best;
}

/**
 * Faz parsing de CSV RFC-4180 para matriz 2D preservando células entre aspas.
 */
export function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateObjDDMMYYYY(d: Date): string {
  return `${pad2(d.getUTCDate())}/${pad2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function excelSerialToDate(serial: number): Date | null {
  if (!Number.isFinite(serial) || serial < 10000 || serial > 90000) return null;
  const utcDays = Math.floor(serial - 25569);
  const ms = utcDays * 86400 * 1000;
  const d = new Date(ms);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Faz parsing flexível de datas de equipamento (serial Excel, dd-Mon-yy, dd/mm/aaaa, YYYY-MM-DD).
 * Valores de texto como DISMISSAL, DEMOB, NO OPERATION, N/A ficam intactos sem falhar.
 */
export function parseEquipmentDateCell(raw: unknown): {
  value: string;
  parsedDate: Date | null;
  isTextValue: boolean;
} {
  if (raw === null || raw === undefined) {
    return { value: '', parsedDate: null, isTextValue: false };
  }

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const normalized = new Date(Date.UTC(raw.getFullYear(), raw.getMonth(), raw.getDate()));
    return {
      value: formatDateObjDDMMYYYY(normalized),
      parsedDate: normalized,
      isTextValue: false,
    };
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const d = excelSerialToDate(raw);
    if (d) {
      return { value: formatDateObjDDMMYYYY(d), parsedDate: d, isTextValue: false };
    }
    return { value: String(raw), parsedDate: null, isTextValue: true };
  }

  const trimmed = cleanText(raw);
  if (!trimmed) {
    return { value: '', parsedDate: null, isTextValue: false };
  }

  // Serial Excel em string (ex: "45321")
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    const d = excelSerialToDate(num);
    if (d) {
      return { value: formatDateObjDDMMYYYY(d), parsedDate: d, isTextValue: false };
    }
  }

  // YYYY-MM-DD (ou com hora ISO)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(Date.UTC(year, month, day));
    if (!isNaN(d.getTime()) && d.getUTCMonth() === month && d.getUTCDate() === day) {
      return { value: formatDateObjDDMMYYYY(d), parsedDate: d, isTextValue: false };
    }
  }

  // dd/mm/yyyy ou dd-mm-yyyy ou dd.mm.yyyy (suporta ano de 2 ou 4 dígitos)
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year >= 70 ? 1900 : 2000;
    const d = new Date(Date.UTC(year, month, day));
    if (!isNaN(d.getTime()) && d.getUTCMonth() === month && d.getUTCDate() === day) {
      return { value: formatDateObjDDMMYYYY(d), parsedDate: d, isTextValue: false };
    }
  }

  // dd-Mon-yy ou dd-Mon-yyyy ou dd Mon yy
  const monMatch = trimmed.match(/^(\d{1,2})[\-\s/]([A-Za-zÀ-ÿ]{3,9})[\-\s/](\d{2,4})$/);
  if (monMatch) {
    const day = Number(monMatch[1]);
    const monRaw = stripAccents(monMatch[2]).toLowerCase();
    const monKey = Object.keys(MONTH_MAP).find((k) => monRaw.startsWith(k));
    if (monKey !== undefined) {
      const month = MONTH_MAP[monKey];
      let year = Number(monMatch[3]);
      if (year < 100) year += year >= 70 ? 1900 : 2000;
      const d = new Date(Date.UTC(year, month, day));
      if (!isNaN(d.getTime()) && d.getUTCMonth() === month && d.getUTCDate() === day) {
        return { value: formatDateObjDDMMYYYY(d), parsedDate: d, isTextValue: false };
      }
    }
  }

  // Texto (ex: "DISMISSAL", "DEMOB", "NO OPERATION", "N/A")
  const upper = trimmed.toUpperCase();
  const isPlaceholderOnly = upper === '-' || upper === '--' || upper === 'N/A' || upper === 'NA';
  return {
    value: trimmed,
    parsedDate: null,
    isTextValue: !isPlaceholderOnly,
  };
}

/**
 * Extrai a data do ficheiro a partir das linhas de título acima do cabeçalho
 * (ex: "MASTER FILE EQUIPMENTS - DATE: 15/02/2026").
 */
export function extractFileDateFromRows(rows: unknown[][], maxRowIdx: number): string {
  const limit = Math.min(maxRowIdx, rows.length);
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const line = row.map((c) => cleanText(c)).filter(Boolean).join(' ');
    if (!line) continue;

    const dateLabelMatch = line.match(/DATE\s*[:\-]\s*([0-9]{1,2}[\/.\-](?:[0-9]{1,2}|[A-Za-z]{3,9})[\/.\-][0-9]{2,4}|[0-9]{4}-[0-9]{1,2}-[0-9]{1,2})/i);
    if (dateLabelMatch) {
      const parsed = parseEquipmentDateCell(dateLabelMatch[1]);
      return parsed.value || dateLabelMatch[1];
    }

    const fallbackMatch = line.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/);
    if (fallbackMatch && /MASTER|EQUIP/i.test(line)) {
      const parsed = parseEquipmentDateCell(fallbackMatch[1]);
      return parsed.value || fallbackMatch[1];
    }
  }
  return '';
}

/**
 * Seleciona a folha correta de um workbook .xlsx/.xls:
 * escolhe a folha cujo nome contém "MASTER" e NÃO contém "PIVOT".
 */
export function selectMasterEquipmentSheet(
  sheetNames: string[],
  preferredSheetName?: string
): {
  selectedSheet: string | null;
  needsSelection: boolean;
  candidateSheets: string[];
} {
  if (preferredSheetName) {
    const exact = sheetNames.find((s) => s === preferredSheetName) ||
      sheetNames.find((s) => s.trim().toLowerCase() === preferredSheetName.trim().toLowerCase());
    if (exact) {
      return { selectedSheet: exact, needsSelection: false, candidateSheets: [exact] };
    }
  }

  if (sheetNames.length === 0) {
    return { selectedSheet: null, needsSelection: false, candidateSheets: [] };
  }

  if (sheetNames.length === 1) {
    return { selectedSheet: sheetNames[0], needsSelection: false, candidateSheets: sheetNames };
  }

  const masterCandidates = sheetNames.filter((name) => {
    const upper = stripAccents(name).toUpperCase();
    return upper.includes('MASTER') && !upper.includes('PIVOT');
  });

  if (masterCandidates.length === 1) {
    return { selectedSheet: masterCandidates[0], needsSelection: false, candidateSheets: masterCandidates };
  }

  return {
    selectedSheet: null,
    needsSelection: true,
    candidateSheets: masterCandidates.length > 1 ? masterCandidates : sheetNames,
  };
}

type CanonicalFieldKey =
  | 'ITEM'
  | 'COMPANY'
  | 'PROJECT'
  | 'FLEET_NO'
  | 'ASSET_NO'
  | 'SERIAL_NO'
  | 'PLATE_NO'
  | 'TYPE_EQUIPMENT'
  | 'BRAND'
  | 'MODEL'
  | 'MANUFACTURE_YEAR'
  | 'ENGINE_BRAND'
  | 'ENGINE_MODEL'
  | 'ENGINE_SERIAL_NUMBER'
  | 'CAPACITY'
  | 'LOCATION'
  | 'MOB_DATE'
  | 'DEMOB_DATE'
  | 'DISMISSAL'
  | 'ACTUAL_SITUATION'
  | 'EQUIP_CONDITION'
  | 'THIRD_PART_INSPECTION'
  | 'THIRD_PART_INSPECTION_EXPIRED'
  | 'CCS_JV_INSPECTION'
  | 'CCS_JV_INSPECTION_EXPIRED'
  | 'INSURANCE_DATE'
  | 'INSURANCE_EXPIRED'
  | 'QR_CODE'
  | 'PIVOT_STATUS';

const HEADER_ALIAS_MAP: Record<string, CanonicalFieldKey> = {
  ITEM: 'ITEM',
  NO: 'ITEM',
  COMPANY: 'COMPANY',
  EMPRESA: 'COMPANY',
  PROJECT: 'PROJECT',
  PROJETO: 'PROJECT',
  PROJECTO: 'PROJECT',
  FLEET: 'FLEET_NO',
  FLEETNO: 'FLEET_NO',
  FLEETNR: 'FLEET_NO',
  FLEETNUMBER: 'FLEET_NO',
  ASSET: 'ASSET_NO',
  ASSETNO: 'ASSET_NO',
  ASSETNR: 'ASSET_NO',
  ASSETNUMBER: 'ASSET_NO',
  SERIAL: 'SERIAL_NO',
  SERIALNO: 'SERIAL_NO',
  SERIALNR: 'SERIAL_NO',
  SERIALNUMBER: 'SERIAL_NO',
  PLATE: 'PLATE_NO',
  PLATENO: 'PLATE_NO',
  PLATENR: 'PLATE_NO',
  PLATENUMBER: 'PLATE_NO',
  MATRICULA: 'PLATE_NO',
  TYPEEQUIPMENT: 'TYPE_EQUIPMENT',
  TYPEOFEQUIPMENT: 'TYPE_EQUIPMENT',
  EQUIPMENTTYPE: 'TYPE_EQUIPMENT',
  TYPEDISCRIPTION: 'TYPE_EQUIPMENT',
  TYPEDESCRIPTION: 'TYPE_EQUIPMENT',
  BRAND: 'BRAND',
  MARCA: 'BRAND',
  MODEL: 'MODEL',
  MODELO: 'MODEL',
  MANUFACTUREYEAR: 'MANUFACTURE_YEAR',
  YEAROFMANUFACTURE: 'MANUFACTURE_YEAR',
  YEAR: 'MANUFACTURE_YEAR',
  ANO: 'MANUFACTURE_YEAR',
  ENGINEBRAND: 'ENGINE_BRAND',
  ENGINEMODEL: 'ENGINE_MODEL',
  ENGINESERIALNUMBER: 'ENGINE_SERIAL_NUMBER',
  ENGINESERIALNO: 'ENGINE_SERIAL_NUMBER',
  ENGINESERIAL: 'ENGINE_SERIAL_NUMBER',
  NOMOTOR: 'ENGINE_SERIAL_NUMBER',
  MOTORNO: 'ENGINE_SERIAL_NUMBER',
  CAPACITY: 'CAPACITY',
  CAPACIDADE: 'CAPACITY',
  LOCATION: 'LOCATION',
  COSTCENTER: 'LOCATION',
  COSTCENTRE: 'LOCATION',
  CENTROCUSTO: 'LOCATION',
  MOBDATE: 'MOB_DATE',
  MOBILIZATIONDATE: 'MOB_DATE',
  DEMOBDATE: 'DEMOB_DATE',
  DEMOBILIZATIONDATE: 'DEMOB_DATE',
  DISMISSAL: 'DISMISSAL',
  DISMISSALDATE: 'DISMISSAL',
  ACTUALSITUATION: 'ACTUAL_SITUATION',
  SITUATION: 'ACTUAL_SITUATION',
  EQUIPCONDITION: 'EQUIP_CONDITION',
  EQUIPMENTCONDITION: 'EQUIP_CONDITION',
  CONDITION: 'EQUIP_CONDITION',
  THIRDPARTINSPECTION: 'THIRD_PART_INSPECTION',
  THIRDPARTYINSPECTION: 'THIRD_PART_INSPECTION',
  THIRDPARTINSPECTIONEXPIRED: 'THIRD_PART_INSPECTION_EXPIRED',
  THIRDPARTYINSPECTIONEXPIRED: 'THIRD_PART_INSPECTION_EXPIRED',
  THIRDPARTINSPECTIONEXPIRY: 'THIRD_PART_INSPECTION_EXPIRED',
  THIRDPARTYINSPECTIONEXPIRY: 'THIRD_PART_INSPECTION_EXPIRED',
  CCSJVINSPECTION: 'CCS_JV_INSPECTION',
  CCSJVINSPECTIONEXPIRED: 'CCS_JV_INSPECTION_EXPIRED',
  CCSJVINSPECTIONEXPIRY: 'CCS_JV_INSPECTION_EXPIRED',
  INSURANCEDATE: 'INSURANCE_DATE',
  INSURANCE: 'INSURANCE_DATE',
  INSURANCEEXPIRED: 'INSURANCE_EXPIRED',
  INSURANCEEXPIRY: 'INSURANCE_EXPIRED',
  QRCODE: 'QR_CODE',
  PIVOTSTATUS: 'PIVOT_STATUS',
};

function matchCanonicalColumn(rawHeader: unknown): CanonicalFieldKey | null {
  const token = normalizeHeaderToken(rawHeader);
  if (!token) return null;
  if (HEADER_ALIAS_MAP[token]) return HEADER_ALIAS_MAP[token];

  // Regras tolerantes adicionais mantendo distinção entre campos parecidos
  if (token.includes('THIRDPART') && token.includes('EXPIRED')) return 'THIRD_PART_INSPECTION_EXPIRED';
  if (token.includes('THIRDPART') && token.includes('INSPECT')) return 'THIRD_PART_INSPECTION';
  if (token.includes('CCS') && token.includes('EXPIRED')) return 'CCS_JV_INSPECTION_EXPIRED';
  if (token.includes('CCS') && token.includes('INSPECT')) return 'CCS_JV_INSPECTION';
  if (token.includes('INSURANCE') && token.includes('EXPIRED')) return 'INSURANCE_EXPIRED';
  if (token.includes('INSURANCE')) return 'INSURANCE_DATE';
  if (token.includes('ENGINE') && token.includes('SERIAL')) return 'ENGINE_SERIAL_NUMBER';
  if (token.includes('ENGINE') && token.includes('BRAND')) return 'ENGINE_BRAND';
  if (token.includes('ENGINE') && token.includes('MODEL')) return 'ENGINE_MODEL';
  if (token.includes('MANUFACTURE') && token.includes('YEAR')) return 'MANUFACTURE_YEAR';
  if (token.includes('ACTUAL') && token.includes('SITUATION')) return 'ACTUAL_SITUATION';
  if (token.includes('EQUIP') && token.includes('CONDITION')) return 'EQUIP_CONDITION';
  if (token.includes('TYPE') && token.includes('EQUIP')) return 'TYPE_EQUIPMENT';
  if (token.includes('PIVOT') && token.includes('STATUS')) return 'PIVOT_STATUS';
  if (token.includes('QR') && token.includes('CODE')) return 'QR_CODE';
  if (token.includes('FLEET')) return 'FLEET_NO';
  if (token.includes('ASSET')) return 'ASSET_NO';
  if (token.includes('SERIAL') && !token.includes('ENGINE')) return 'SERIAL_NO';
  if (token.includes('PLATE')) return 'PLATE_NO';

  return null;
}

/**
 * Procura a linha do cabeçalho nas primeiras 15 linhas:
 * a primeira linha que contém simultaneamente FLEET, ASSET e SERIAL.
 */
export function findHeaderRowIndex(rows: unknown[][]): number {
  const limit = Math.min(15, rows.length);
  for (let i = 0; i < limit; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const tokens = row.map((cell) => normalizeHeaderToken(cell)).filter(Boolean);
    const hasFleet = tokens.some((t) => t.includes('FLEET'));
    const hasAsset = tokens.some((t) => t.includes('ASSET'));
    const hasSerial = tokens.some((t) => t.includes('SERIAL') && !t.includes('ENGINE'));
    if (hasFleet && hasAsset && hasSerial) {
      return i;
    }
  }
  return -1;
}

function isSummaryOrPivotRow(cells: string[], itemVal: string, fleetVal: string, assetVal: string, serialVal: string): boolean {
  const joined = cells.map((c) => stripAccents(c).toUpperCase()).filter(Boolean).join(' | ');
  if (!joined) return false;

  // Se parece linha de totais ou tabela dinâmica (pivot)
  if (
    /^(TOTAL|GRAND TOTAL|SUBTOTAL|TOTAIS|ROW LABELS|COUNT OF|SUM OF|PIVOT)/i.test(cleanText(cells[0])) ||
    /^(TOTAL|GRAND TOTAL|SUBTOTAL|ROW LABELS|COUNT OF|SUM OF)/i.test(itemVal) ||
    /\b(GRAND TOTAL|ROW LABELS|COLUMN LABELS|COUNT OF|SUM OF)\b/.test(joined)
  ) {
    return true;
  }

  // Novo cabeçalho repetido (ex: tabela dinâmica ou sub-tabela)
  const hasFleetHdr = cells.some((c) => normalizeHeaderToken(c).includes('FLEET'));
  const hasAssetHdr = cells.some((c) => normalizeHeaderToken(c).includes('ASSET'));
  const hasSerialHdr = cells.some((c) => normalizeHeaderToken(c).includes('SERIAL'));
  if (hasFleetHdr && hasAssetHdr && hasSerialHdr) {
    return true;
  }

  void fleetVal;
  void assetVal;
  void serialVal;
  return false;
}

/**
 * Calcula hash determinístico (FNV-1a duplo 64-bit hex) no browser e Node para comparação rápida.
 */
export function computeEquipamentosHash(equipamentos: EquipamentoRecord[]): string {
  const canonical = JSON.stringify(
    equipamentos.map((e) => ({
      k: e.equipmentKey || '',
      f: e['Fleet Nº'] || '',
      a: e['Asset Nº'] || '',
      s: e['Serial-Nº'] || '',
      p: e['Plate-Nº'] || '',
      t: e['TYPE EQUIPMENT'] || e['Type Discription'] || '',
      pr: e['PROJECT'] || '',
      sit: e['ACTUAL SITUATION'] || '',
      cond: e['EQUIP. CONDITION'] || '',
      loc: e['LOCATION'] || '',
      i3e: e['THIRD PART INSPECTION EXPIRED'] || '',
      ccse: e['CCS-JV INSPECTION EXPIRED'] || '',
      inse: e['INSURANCE EXPIRED'] || '',
    }))
  );

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const c = canonical.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 255);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `eqm_${equipamentos.length}_${part1}${part2}`;
}

/**
 * Obtém a chave única de um equipamento (suportando registos novos e legados).
 */
export function getEquipmentKey(eq: Partial<EquipamentoRecord> | null | undefined): string {
  if (!eq) return '';
  if (eq.equipmentKey && String(eq.equipmentKey).trim()) {
    return String(eq.equipmentKey).trim();
  }
  const fleet = cleanText(eq['Fleet Nº']).toUpperCase();
  if (fleet && fleet !== 'RENTAL' && fleet !== 'N/A' && fleet !== '-') {
    return fleet;
  }
  const asset = cleanText(eq['Asset Nº']).toUpperCase();
  const serial = cleanText(eq['Serial-Nº']).toUpperCase();
  const plate = cleanText(eq['Plate-Nº']).toUpperCase();
  const item = cleanText(eq['ITEM']).toUpperCase();
  const comp = [asset, serial, plate, item].filter(Boolean).join('|');
  return comp ? `COMP:${comp}` : `ROW:${eq._rowNumber || ''}`;
}

/**
 * Analisa uma matriz 2D (vinda de CSV ou folha Excel) e produz os registos de equipamentos normalizados.
 */
export function parseEquipmentMatrix(
  rows: unknown[][],
  metaContext: {
    fileName: string;
    selectedSheet?: string;
    delimiter?: string;
    encoding?: string;
  }
): EquipmentParseResult {
  const blockingErrors: string[] = [];
  const headerRowIndex = findHeaderRowIndex(rows);

  if (headerRowIndex === -1) {
    blockingErrors.push(
      'Cabeçalho não encontrado nas primeiras 15 linhas. Certifique-se de que existem colunas para FLEET, ASSET e SERIAL.'
    );
    return {
      success: false,
      fileName: metaContext.fileName,
      selectedSheet: metaContext.selectedSheet,
      delimiter: metaContext.delimiter,
      encoding: metaContext.encoding,
      fileDate: extractFileDateFromRows(rows, 15),
      equipamentos: [],
      hash: '',
      byProject: {},
      bySituation: {},
      warnings: [],
      blockingErrors,
      headerRowIndex: -1,
    };
  }

  const fileDate = extractFileDateFromRows(rows, headerRowIndex);
  const headerRow = rows[headerRowIndex] || [];
  const colIndexMap = new Map<CanonicalFieldKey, number>();

  headerRow.forEach((cell, colIdx) => {
    const field = matchCanonicalColumn(cell);
    if (field && !colIndexMap.has(field)) {
      colIndexMap.set(field, colIdx);
    }
  });

  const getRawCell = (row: unknown[], key: CanonicalFieldKey): unknown => {
    const idx = colIndexMap.get(key);
    if (idx === undefined) return '';
    return row[idx];
  };

  const missingFleetSamples: string[] = [];
  let missingFleetCount = 0;
  const missingTypeSamples: string[] = [];
  let missingTypeCount = 0;
  const textDateSamples: string[] = [];
  let textDateCount = 0;
  const duplicateKeySamples: string[] = [];
  let duplicateKeyCount = 0;
  let rentalCompositeCount = 0;

  interface TempRow {
    rowIndex: number;
    item: string;
    company: string;
    project: string;
    fleetNo: string;
    assetNo: string;
    serialNo: string;
    plateNo: string;
    typeEquipment: string;
    brand: string;
    model: string;
    manufactureYear: string;
    engineBrand: string;
    engineModel: string;
    engineSerialNumber: string;
    capacity: string;
    location: string;
    mobDate: string;
    demobDate: string;
    dismissal: string;
    actualSituation: string;
    equipCondition: string;
    thirdPartInspection: string;
    thirdPartInspectionExpired: string;
    ccsJvInspection: string;
    ccsJvInspectionExpired: string;
    insuranceDate: string;
    insuranceExpired: string;
    qrCode: string;
    pivotStatus: string;
  }

  const tempRows: TempRow[] = [];
  let consecutiveEmptyRows = 0;
  let stoppedReason = '';

  const readDateField = (raw: unknown, label: string, rowTag: string): string => {
    const res = parseEquipmentDateCell(raw);
    if (res.isTextValue && res.value) {
      textDateCount++;
      if (textDateSamples.length < 6) {
        textDateSamples.push(`${rowTag} (${label}: "${res.value}")`);
      }
    }
    return res.value;
  };

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) {
      consecutiveEmptyRows++;
      if (tempRows.length > 0 && consecutiveEmptyRows >= 3) {
        stoppedReason = 'Fim dos registos (linhas vazias consecutivas)';
        break;
      }
      continue;
    }

    const rowTexts = row.map((c) => cleanText(c));
    const hasAnyValue = rowTexts.some((t) => t.length > 0);
    if (!hasAnyValue) {
      consecutiveEmptyRows++;
      if (tempRows.length > 0 && consecutiveEmptyRows >= 3) {
        stoppedReason = 'Fim dos registos (linhas vazias consecutivas)';
        break;
      }
      continue;
    }

    const item = cleanText(getRawCell(row, 'ITEM'));
    const fleetNo = cleanText(getRawCell(row, 'FLEET_NO'));
    const assetNo = cleanText(getRawCell(row, 'ASSET_NO'));
    const serialNo = cleanText(getRawCell(row, 'SERIAL_NO'));

    if (isSummaryOrPivotRow(rowTexts, item, fleetNo, assetNo, serialNo)) {
      stoppedReason = 'Detetada linha de totais ou tabela dinâmica abaixo dos dados';
      break;
    }

    const isNumericItem = /^\d+$/.test(item);
    const hasPrimaryId = Boolean(fleetNo || assetNo || serialNo);
    if (!isNumericItem && !hasPrimaryId) {
      consecutiveEmptyRows++;
      if (tempRows.length > 0 && consecutiveEmptyRows >= 3) {
        stoppedReason = 'Fim dos registos válidos';
        break;
      }
      continue;
    }

    consecutiveEmptyRows = 0;

    const company = cleanText(getRawCell(row, 'COMPANY'));
    const projectRaw = cleanText(getRawCell(row, 'PROJECT')).toUpperCase();
    const project = projectRaw;
    const plateNo = cleanText(getRawCell(row, 'PLATE_NO'));
    const typeEquipment = cleanText(getRawCell(row, 'TYPE_EQUIPMENT'));
    const brand = cleanText(getRawCell(row, 'BRAND'));
    const model = cleanText(getRawCell(row, 'MODEL'));
    const manufactureYear = cleanText(getRawCell(row, 'MANUFACTURE_YEAR'));
    const engineBrand = cleanText(getRawCell(row, 'ENGINE_BRAND'));
    const engineModel = cleanText(getRawCell(row, 'ENGINE_MODEL'));
    const engineSerialNumber = cleanText(getRawCell(row, 'ENGINE_SERIAL_NUMBER'));
    const capacity = cleanText(getRawCell(row, 'CAPACITY'));
    const location = cleanText(getRawCell(row, 'LOCATION'));

    const rowTag = fleetNo || assetNo || serialNo || `Linha ${r + 1}`;
    const mobDate = readDateField(getRawCell(row, 'MOB_DATE'), 'MOB DATE', rowTag);
    const demobDate = readDateField(getRawCell(row, 'DEMOB_DATE'), 'DEMOB DATE', rowTag);
    const dismissal = readDateField(getRawCell(row, 'DISMISSAL'), 'DISMISSAL', rowTag);

    const actualSituation = cleanText(getRawCell(row, 'ACTUAL_SITUATION'));
    const equipCondition = cleanText(getRawCell(row, 'EQUIP_CONDITION'));

    const thirdPartInspection = readDateField(getRawCell(row, 'THIRD_PART_INSPECTION'), '3RD PART INSP', rowTag);
    const thirdPartInspectionExpired = readDateField(
      getRawCell(row, 'THIRD_PART_INSPECTION_EXPIRED'),
      '3RD PART EXPIRED',
      rowTag
    );
    const ccsJvInspection = readDateField(getRawCell(row, 'CCS_JV_INSPECTION'), 'CCS-JV INSP', rowTag);
    const ccsJvInspectionExpired = readDateField(
      getRawCell(row, 'CCS_JV_INSPECTION_EXPIRED'),
      'CCS-JV EXPIRED',
      rowTag
    );
    const insuranceDate = readDateField(getRawCell(row, 'INSURANCE_DATE'), 'INSURANCE DATE', rowTag);
    const insuranceExpired = readDateField(getRawCell(row, 'INSURANCE_EXPIRED'), 'INSURANCE EXPIRED', rowTag);

    const qrCode = cleanText(getRawCell(row, 'QR_CODE'));
    const pivotStatus = cleanText(getRawCell(row, 'PIVOT_STATUS'));

    if (!fleetNo) {
      missingFleetCount++;
      if (missingFleetSamples.length < 6) {
        missingFleetSamples.push(assetNo || serialNo || `Linha ${r + 1}`);
      }
    }
    if (!typeEquipment) {
      missingTypeCount++;
      if (missingTypeSamples.length < 6) {
        missingTypeSamples.push(fleetNo || assetNo || serialNo || `Linha ${r + 1}`);
      }
    }

    tempRows.push({
      rowIndex: r + 1,
      item,
      company,
      project,
      fleetNo,
      assetNo,
      serialNo,
      plateNo,
      typeEquipment,
      brand,
      model,
      manufactureYear,
      engineBrand,
      engineModel,
      engineSerialNumber,
      capacity,
      location,
      mobDate,
      demobDate,
      dismissal,
      actualSituation,
      equipCondition,
      thirdPartInspection,
      thirdPartInspectionExpired,
      ccsJvInspection,
      ccsJvInspectionExpired,
      insuranceDate,
      insuranceExpired,
      qrCode,
      pivotStatus,
    });
  }

  if (tempRows.length === 0) {
    blockingErrors.push('Nenhum equipamento válido foi encontrado abaixo do cabeçalho.');
    return {
      success: false,
      fileName: metaContext.fileName,
      selectedSheet: metaContext.selectedSheet,
      delimiter: metaContext.delimiter,
      encoding: metaContext.encoding,
      fileDate,
      equipamentos: [],
      hash: '',
      byProject: {},
      bySituation: {},
      warnings: [],
      blockingErrors,
      headerRowIndex,
      stoppedReason,
    };
  }

  // Pass 1: Frequência de FLEET N° para detetar duplicados e "RENTAL"
  const fleetFrequency = new Map<string, number>();
  for (const row of tempRows) {
    const fUpper = row.fleetNo.toUpperCase();
    if (fUpper) {
      fleetFrequency.set(fUpper, (fleetFrequency.get(fUpper) || 0) + 1);
    }
  }

  // Pass 2: Construir equipmentKey único + popular campos novos e legados
  const seenKeys = new Map<string, number>();
  const byProject: Record<string, number> = {};
  const bySituation: Record<string, number> = {};

  const equipamentos: EquipamentoRecord[] = tempRows.map((row) => {
    const fUpper = row.fleetNo.toUpperCase();
    const isUniqueFleet = Boolean(fUpper && fUpper !== 'RENTAL' && fleetFrequency.get(fUpper) === 1);

    let baseKey: string;
    if (isUniqueFleet) {
      baseKey = fUpper;
    } else {
      if (fUpper === 'RENTAL') {
        rentalCompositeCount++;
      }
      const compParts = [
        row.assetNo.toUpperCase(),
        row.serialNo.toUpperCase(),
        row.plateNo.toUpperCase(),
        row.item.toUpperCase(),
      ].filter(Boolean);
      baseKey = compParts.length > 0 ? `COMP:${compParts.join('|')}` : `ROW:${row.rowIndex}`;
    }

    let equipmentKey = baseKey;
    const prevCount = seenKeys.get(baseKey) || 0;
    if (prevCount > 0) {
      duplicateKeyCount++;
      if (duplicateKeySamples.length < 6) {
        duplicateKeySamples.push(baseKey);
      }
      equipmentKey = `${baseKey}#${row.rowIndex}`;
    }
    seenKeys.set(baseKey, prevCount + 1);

    const projKey = row.project || 'SEM PROJETO';
    byProject[projKey] = (byProject[projKey] || 0) + 1;

    const sitKey = (row.actualSituation || 'SEM SITUAÇÃO').toUpperCase();
    bySituation[sitKey] = (bySituation[sitKey] || 0) + 1;

    const legacyType = row.typeEquipment || [row.brand, row.model].filter(Boolean).join(' ') || 'Equipamento';
    const legacyMotor = row.engineSerialNumber || [row.engineBrand, row.engineModel].filter(Boolean).join(' ');
    const legacyLocation = row.project
      ? row.location
        ? `${row.project} (CC ${row.location})`
        : row.project
      : row.location;

    const whId =
      row.project === 'AFUNGI' || row.project === 'PEMBA' || row.project === 'MAPUTO'
        ? row.project
        : undefined;

    return {
      _rowNumber: row.rowIndex,
      _id: `eq_${equipmentKey}`,
      ...(whId ? { warehouse_id: whId } : {}),
      equipmentKey,
      // Campos legados preenchidos para total compatibilidade com ModalSaida, ModalEntrada, CreateRDAView e StockItemHistory
      'Type Discription': legacyType,
      'Fleet Nº': row.fleetNo || row.assetNo || row.serialNo || `ITEM-${row.item || row.rowIndex}`,
      'Asset Nº': row.assetNo,
      Brand: row.brand,
      Model: row.model,
      'Plate-Nº': row.plateNo,
      'Serial-Nº': row.serialNo,
      NºMotor: legacyMotor,
      Year: row.manufactureYear,
      Condition: row.actualSituation || row.equipCondition || 'OPERACIONAL',
      'Current Location': legacyLocation || 'Projeto 8900',
      // Campos oficiais do Master File
      ITEM: row.item ? (/^\d+$/.test(row.item) ? Number(row.item) : row.item) : '',
      COMPANY: row.company,
      PROJECT: row.project,
      'TYPE EQUIPMENT': row.typeEquipment,
      'MANUFACTURE YEAR': row.manufactureYear,
      'ENGINE BRAND': row.engineBrand,
      'ENGINE MODEL': row.engineModel,
      'ENGINE SERIAL NUMBER': row.engineSerialNumber,
      CAPACITY: row.capacity,
      LOCATION: row.location,
      'MOB DATE': row.mobDate,
      'DEMOB DATE': row.demobDate,
      DISMISSAL: row.dismissal,
      'ACTUAL SITUATION': row.actualSituation,
      'EQUIP. CONDITION': row.equipCondition,
      'THIRD PART INSPECTION': row.thirdPartInspection,
      'THIRD PART INSPECTION EXPIRED': row.thirdPartInspectionExpired,
      'CCS-JV INSPECTION': row.ccsJvInspection,
      'CCS-JV INSPECTION EXPIRED': row.ccsJvInspectionExpired,
      'INSURANCE DATE': row.insuranceDate,
      'INSURANCE EXPIRED': row.insuranceExpired,
      'QR CODE': row.qrCode,
      'PIVOT STATUS': row.pivotStatus,
    };
  });

  const warnings: EquipmentImportWarning[] = [];
  if (missingFleetCount > 0) {
    warnings.push({
      code: 'MISSING_FLEET',
      message: `${missingFleetCount} equipamento(s) sem Fleet N° preenchido (identificados por Asset/Serial).`,
      count: missingFleetCount,
      samples: missingFleetSamples,
    });
  }
  if (rentalCompositeCount > 0) {
    warnings.push({
      code: 'RENTAL_COMPOSITE_KEY',
      message: `${rentalCompositeCount} linha(s) com Fleet N° = "RENTAL" receberam chave composta única (Asset + Serial + Plate + Item).`,
      count: rentalCompositeCount,
      samples: [],
    });
  }
  if (duplicateKeyCount > 0) {
    warnings.push({
      code: 'DUPLICATE_KEY',
      message: `${duplicateKeyCount} chave(s) potencialmente duplicada(s) foram diferenciadas automaticamente pelo nº de linha.`,
      count: duplicateKeyCount,
      samples: duplicateKeySamples,
    });
  }
  if (textDateCount > 0) {
    warnings.push({
      code: 'TEXT_IN_DATE_FIELD',
      message: `${textDateCount} campo(s) de data contêm texto (ex.: DISMISSAL, DEMOB, NO OPERATION) e foram preservados como texto.`,
      count: textDateCount,
      samples: textDateSamples,
    });
  }
  if (missingTypeCount > 0) {
    warnings.push({
      code: 'MISSING_TYPE_EQUIPMENT',
      message: `${missingTypeCount} equipamento(s) sem TYPE EQUIPMENT definido.`,
      count: missingTypeCount,
      samples: missingTypeSamples,
    });
  }

  return {
    success: true,
    needsSheetSelection: false,
    selectedSheet: metaContext.selectedSheet,
    delimiter: metaContext.delimiter,
    encoding: metaContext.encoding,
    fileName: metaContext.fileName,
    fileDate,
    equipamentos,
    hash: computeEquipamentosHash(equipamentos),
    byProject,
    bySituation,
    warnings,
    blockingErrors: [],
    headerRowIndex,
    stoppedReason,
  };
}

/**
 * Faz parsing de um ArrayBuffer (.xlsx, .xls ou .csv) para base de equipamentos.
 */
export function parseEquipmentFileBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: { sheetName?: string }
): EquipmentParseResult {
  const lower = (fileName || '').toLowerCase();

  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    const { text, encoding } = decodeCsvBuffer(buffer);
    const delimiter = detectCsvDelimiter(text);
    const rows = parseCsvRows(text, delimiter);
    return parseEquipmentMatrix(rows, {
      fileName,
      delimiter,
      encoding,
    });
  }

  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    return {
      success: false,
      fileName,
      fileDate: '',
      equipamentos: [],
      hash: '',
      byProject: {},
      bySituation: {},
      warnings: [],
      blockingErrors: ['O ficheiro Excel não contém nenhuma folha legível.'],
      headerRowIndex: -1,
    };
  }

  const selection = selectMasterEquipmentSheet(sheetNames, options?.sheetName);
  if (selection.needsSelection || !selection.selectedSheet) {
    return {
      success: false,
      needsSheetSelection: true,
      availableSheets: sheetNames,
      candidateSheets: selection.candidateSheets,
      fileName,
      fileDate: '',
      equipamentos: [],
      hash: '',
      byProject: {},
      bySituation: {},
      warnings: [],
      blockingErrors: [],
      headerRowIndex: -1,
    };
  }

  const ws = workbook.Sheets[selection.selectedSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: true,
    defval: '',
  });

  const result = parseEquipmentMatrix(rows, {
    fileName,
    selectedSheet: selection.selectedSheet,
  });
  result.availableSheets = sheetNames;
  return result;
}

/**
 * Calcula diff entre a base nova e a base atual pelo equipmentKey:
 * "X adicionados, Y removidos, Z alterados".
 */
export function computeEquipamentosDiff(
  incoming: EquipamentoRecord[],
  current: EquipamentoRecord[]
): EquipmentDiffResult {
  const currentMap = new Map<string, EquipamentoRecord>();
  for (const eq of current || []) {
    const k = getEquipmentKey(eq);
    if (k && !currentMap.has(k)) {
      currentMap.set(k, eq);
    }
  }

  const incomingMap = new Map<string, EquipamentoRecord>();
  for (const eq of incoming || []) {
    const k = getEquipmentKey(eq);
    if (k) {
      incomingMap.set(k, eq);
    }
  }

  const added: EquipamentoRecord[] = [];
  const removed: EquipamentoRecord[] = [];
  const updated: EquipmentDiffResult['updated'] = [];
  let unchangedCount = 0;

  const COMPARE_FIELDS: Array<keyof EquipamentoRecord> = [
    'COMPANY',
    'PROJECT',
    'Fleet Nº',
    'Asset Nº',
    'Serial-Nº',
    'Plate-Nº',
    'TYPE EQUIPMENT',
    'Brand',
    'Model',
    'MANUFACTURE YEAR',
    'CAPACITY',
    'LOCATION',
    'ACTUAL SITUATION',
    'EQUIP. CONDITION',
    'THIRD PART INSPECTION EXPIRED',
    'CCS-JV INSPECTION EXPIRED',
    'INSURANCE EXPIRED',
  ];

  for (const [key, nextEq] of incomingMap.entries()) {
    const prevEq = currentMap.get(key);
    if (!prevEq) {
      added.push(nextEq);
      continue;
    }

    const changedFields: string[] = [];
    for (const f of COMPARE_FIELDS) {
      const a = cleanText((prevEq as any)[f]);
      const b = cleanText((nextEq as any)[f]);
      if (a !== b) {
        changedFields.push(String(f));
      }
    }

    if (changedFields.length > 0) {
      updated.push({ equipmentKey: key, before: prevEq, after: nextEq, changedFields });
    } else {
      unchangedCount++;
    }
  }

  for (const [key, prevEq] of currentMap.entries()) {
    if (!incomingMap.has(key)) {
      removed.push(prevEq);
    }
  }

  return {
    added,
    removed,
    updated,
    unchangedCount,
    summaryText: `${added.length} adicionados, ${removed.length} removidos, ${updated.length} alterados`,
  };
}

/**
 * Avalia validade de inspeções ou seguros (alertas de 15 e 45 dias).
 */
export function evaluateExpiryDate(rawValue: unknown, referenceDate: Date = new Date()): ExpiryEvaluation {
  const raw = cleanText(rawValue);
  if (!raw) {
    return { status: 'NONE', daysRemaining: null, rawValue: '', parsedDate: null };
  }

  const parsed = parseEquipmentDateCell(raw);
  if (!parsed.parsedDate) {
    return { status: 'NONE', daysRemaining: null, rawValue: raw, parsedDate: null };
  }

  const refMidnight = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const targetMidnight = parsed.parsedDate.getTime();
  const diffDays = Math.round((targetMidnight - refMidnight) / (24 * 60 * 60 * 1000));

  let status: ExpiryStatus = 'OK';
  if (diffDays < 0) status = 'EXPIRED';
  else if (diffDays <= 15) status = 'URGENT_15';
  else if (diffDays <= 45) status = 'SOON_45';

  return {
    status,
    daysRemaining: diffDays,
    rawValue: parsed.value || raw,
    parsedDate: parsed.parsedDate,
  };
}

/**
 * Verifica se o equipamento tem situação de alerta não bloqueante (DEMOB, DISMISSAL, BREAK DOWN).
 */
export function getEquipmentSituationWarning(eq: Partial<EquipamentoRecord> | null | undefined): string | null {
  if (!eq) return null;
  const situation = cleanText(eq['ACTUAL SITUATION'] || eq.Condition || eq['EQUIP. CONDITION']).toUpperCase();
  if (!situation) return null;

  if (situation.includes('DISMISSAL')) {
    return 'Atenção: Este equipamento encontra-se marcado como DISMISSAL no Master File.';
  }
  if (situation.includes('DEMOB')) {
    return 'Atenção: Este equipamento encontra-se marcado como DEMOB (desmobilizado) no Master File.';
  }
  if (situation.includes('BRAKE DOWN') || situation.includes('BREAK DOWN') || situation.includes('BREAKDOWN') || situation.includes('AVARIAD')) {
    return `Atenção: Este equipamento encontra-se com situação "${situation}" (Avariado).`;
  }
  return null;
}

/**
 * Pesquisa equipamentos por Fleet, Asset, Serial, Plate, Type, Brand, Model ou Project.
 */
export function searchMasterEquipamentos(
  equipamentos: EquipamentoRecord[],
  query: string
): EquipamentoRecord[] {
  const q = cleanText(query).toLowerCase();
  if (!q) return equipamentos;
  const qCompact = q.replace(/[\s\-_/.]/g, '');

  return equipamentos.filter((eq) => {
    const fields = [
      eq['Fleet Nº'],
      eq['Asset Nº'],
      eq['Serial-Nº'],
      eq['Plate-Nº'],
      eq['TYPE EQUIPMENT'],
      eq['Type Discription'],
      eq.Brand,
      eq.Model,
      eq.PROJECT,
      eq.COMPANY,
      eq.equipmentKey,
    ];
    for (const f of fields) {
      const s = cleanText(f).toLowerCase();
      if (!s) continue;
      if (s.includes(q)) return true;
      const sc = s.replace(/[\s\-_/.]/g, '');
      if (qCompact && sc.includes(qCompact)) return true;
    }
    return false;
  });
}

export function buildEquipamentosMasterMetaPreview(
  parseResult: EquipmentParseResult,
  importedBy: string
): EquipamentosMasterMeta {
  return {
    fileName: parseResult.fileName,
    fileDate: parseResult.fileDate || '',
    importedAt: new Date().toISOString(),
    importedBy: importedBy || 'Administrador',
    count: parseResult.equipamentos.length,
    hash: parseResult.hash,
    sheetName: parseResult.selectedSheet,
  };
}

export interface MasterEquipmentLookupIndex {
  byKey: Map<string, EquipamentoRecord>;
  byAsset: Map<string, EquipamentoRecord>;
  byAssetCompact: Map<string, EquipamentoRecord>;
  bySerial: Map<string, EquipamentoRecord>;
  bySerialCompact: Map<string, EquipamentoRecord>;
  byPlate: Map<string, EquipamentoRecord>;
  byPlateCompact: Map<string, EquipamentoRecord>;
  byFleetNonRental: Map<string, EquipamentoRecord>;
  byFleetNonRentalCompact: Map<string, EquipamentoRecord>;
}

function normEqLookupToken(val: unknown): string {
  return cleanText(val).toUpperCase();
}

function normEqLookupCompact(val: unknown): string {
  return normEqLookupToken(val).replace(/[\s\-_/.]/g, '');
}

function isGenericRentalOrEmpty(val: string): boolean {
  return !val || val === 'RENTAL' || val === 'N/A' || val === 'NA' || val === '-' || val === '--';
}

export function buildMasterEquipmentLookupIndex(
  equipamentos: EquipamentoRecord[]
): MasterEquipmentLookupIndex {
  const byKey = new Map<string, EquipamentoRecord>();
  const byAsset = new Map<string, EquipamentoRecord>();
  const byAssetCompact = new Map<string, EquipamentoRecord>();
  const bySerial = new Map<string, EquipamentoRecord>();
  const bySerialCompact = new Map<string, EquipamentoRecord>();
  const byPlate = new Map<string, EquipamentoRecord>();
  const byPlateCompact = new Map<string, EquipamentoRecord>();
  const byFleetNonRental = new Map<string, EquipamentoRecord>();
  const byFleetNonRentalCompact = new Map<string, EquipamentoRecord>();

  for (const eq of equipamentos || []) {
    if (!eq) continue;
    const key = getEquipmentKey(eq);
    if (key && !byKey.has(key)) byKey.set(key, eq);

    const asset = normEqLookupToken(eq['Asset Nº']);
    if (!isGenericRentalOrEmpty(asset)) {
      if (!byAsset.has(asset)) byAsset.set(asset, eq);
      const ac = normEqLookupCompact(asset);
      if (ac && !byAssetCompact.has(ac)) byAssetCompact.set(ac, eq);
    }

    const serial = normEqLookupToken(eq['Serial-Nº']);
    if (!isGenericRentalOrEmpty(serial)) {
      if (!bySerial.has(serial)) bySerial.set(serial, eq);
      const sc = normEqLookupCompact(serial);
      if (sc && !bySerialCompact.has(sc)) bySerialCompact.set(sc, eq);
    }

    const plate = normEqLookupToken(eq['Plate-Nº']);
    if (!isGenericRentalOrEmpty(plate)) {
      if (!byPlate.has(plate)) byPlate.set(plate, eq);
      const pc = normEqLookupCompact(plate);
      if (pc && !byPlateCompact.has(pc)) byPlateCompact.set(pc, eq);
    }

    const fleet = normEqLookupToken(eq['Fleet Nº']);
    if (!isGenericRentalOrEmpty(fleet)) {
      if (!byFleetNonRental.has(fleet)) byFleetNonRental.set(fleet, eq);
      const fc = normEqLookupCompact(fleet);
      if (fc && !byFleetNonRentalCompact.has(fc)) byFleetNonRentalCompact.set(fc, eq);
    }
  }

  return {
    byKey,
    byAsset,
    byAssetCompact,
    bySerial,
    bySerialCompact,
    byPlate,
    byPlateCompact,
    byFleetNonRental,
    byFleetNonRentalCompact,
  };
}

export function findMasterEquipmentForSaida(
  equipamentosOrIndex: EquipamentoRecord[] | MasterEquipmentLookupIndex,
  ref: {
    equipmentKey?: string;
    fleet?: unknown;
    asset?: unknown;
    plate?: unknown;
    serial?: unknown;
  }
): EquipamentoRecord | null {
  const index = Array.isArray(equipamentosOrIndex)
    ? buildMasterEquipmentLookupIndex(equipamentosOrIndex)
    : equipamentosOrIndex;

  if (ref.equipmentKey) {
    const byK = index.byKey.get(cleanText(ref.equipmentKey));
    if (byK) return byK;
  }

  const asset = normEqLookupToken(ref.asset);
  const serial = normEqLookupToken(ref.serial);
  const plate = normEqLookupToken(ref.plate);
  const fleet = normEqLookupToken(ref.fleet);

  // 1. Asset Nº exato e compacto (distingue todos os RENTAL)
  if (!isGenericRentalOrEmpty(asset)) {
    const m = index.byAsset.get(asset) || index.byAssetCompact.get(normEqLookupCompact(asset));
    if (m) return m;
  }

  // 2. Serial Nº exato e compacto
  if (!isGenericRentalOrEmpty(serial)) {
    const m = index.bySerial.get(serial) || index.bySerialCompact.get(normEqLookupCompact(serial));
    if (m) return m;
  }

  // 3. Plate Nº exato e compacto
  if (!isGenericRentalOrEmpty(plate)) {
    const m = index.byPlate.get(plate) || index.byPlateCompact.get(normEqLookupCompact(plate));
    if (m) return m;
  }

  // 4. Fleet Nº (ignorando RENTAL)
  if (!isGenericRentalOrEmpty(fleet)) {
    const m = index.byFleetNonRental.get(fleet) || index.byFleetNonRentalCompact.get(normEqLookupCompact(fleet));
    if (m) return m;
  }

  return null;
}

export function resolveCommesseForMasterLocation(
  masterLocation: string,
  eqProject?: string
): string {
  const loc = cleanText(masterLocation);
  if (!loc) return '';
  const projMatch = findProject(loc);
  if (projMatch) return projMatch.name;
  if (loc === '8900') return 'MANUTENZ. MEZZI CABO DELGADO';
  return cleanText(eqProject);
}

export function syncSaidasWithMasterEquipamentos(
  saidas: SaidaRecord[],
  equipamentos: EquipamentoRecord[]
): {
  updatedSaidas: SaidaRecord[];
  matchedCount: number;
  updatedCount: number;
  changedRecords: SaidaRecord[];
} {
  if (!Array.isArray(saidas) || saidas.length === 0 || !Array.isArray(equipamentos) || equipamentos.length === 0) {
    return {
      updatedSaidas: Array.isArray(saidas) ? saidas : [],
      matchedCount: 0,
      updatedCount: 0,
      changedRecords: [],
    };
  }

  const index = buildMasterEquipmentLookupIndex(equipamentos);
  let matchedCount = 0;
  let updatedCount = 0;
  const changedRecords: SaidaRecord[] = [];

  const updatedSaidas = saidas.map((s) => {
    if (!s) return s;
    const eq = findMasterEquipmentForSaida(index, {
      fleet: s['FLEET Nº'] || (s as any)['FLEET'],
      asset: s['ASSET Nº'] || (s as any)['ASSET'],
      plate: s['PLATE Nº'] || (s as any)['PLATE-Nº'],
      serial: (s as any)['SERIAL Nº'] || (s as any)['Serial-Nº'],
    });

    if (!eq) return s;
    matchedCount++;

    const nextFleet = cleanText(eq['Fleet Nº']) || cleanText(s['FLEET Nº']);
    const nextAsset = cleanText(eq['Asset Nº']) || cleanText(s['ASSET Nº']);
    const nextPlate = cleanText(eq['Plate-Nº']) || cleanText(s['PLATE Nº']);
    const nextBrand = cleanText(eq['Brand']) || cleanText(s['MACHINE BRAND']);
    const nextModel = cleanText(eq['Model']) || cleanText(s['MODEL']);
    const eqLocation = cleanText(eq['LOCATION']);
    const nextProjectCC = eqLocation || cleanText(s['PROJECT C.C']);
    const nextCommesse = eqLocation
      ? resolveCommesseForMasterLocation(eqLocation, eq['PROJECT'])
      : cleanText(s['COMMESSE MOZ']);

    const curFleet = cleanText(s['FLEET Nº']);
    const curAsset = cleanText(s['ASSET Nº']);
    const curPlate = cleanText(s['PLATE Nº']);
    const curBrand = cleanText(s['MACHINE BRAND']);
    const curModel = cleanText(s['MODEL']);
    const curProjectCC = cleanText(s['PROJECT C.C']);
    const curCommesse = cleanText(s['COMMESSE MOZ']);

    const isChanged =
      nextFleet !== curFleet ||
      nextAsset !== curAsset ||
      nextPlate !== curPlate ||
      nextBrand !== curBrand ||
      nextModel !== curModel ||
      nextProjectCC !== curProjectCC ||
      (eqLocation !== '' && nextCommesse !== curCommesse);

    if (!isChanged) return s;

    updatedCount++;
    const updatedRecord: SaidaRecord = {
      ...s,
      'FLEET Nº': nextFleet,
      'ASSET Nº': nextAsset,
      'PLATE Nº': nextPlate,
      'MACHINE BRAND': nextBrand,
      'MODEL': nextModel,
      'PROJECT C.C': nextProjectCC,
      ...(eqLocation !== '' ? { 'COMMESSE MOZ': nextCommesse } : {}),
    };
    changedRecords.push(updatedRecord);
    return updatedRecord;
  });

  return {
    updatedSaidas,
    matchedCount,
    updatedCount,
    changedRecords,
  };
}

