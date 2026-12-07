import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import {
  EntradaRecord,
  EquipamentoRecord,
  RDARecord,
  SaidaRecord,
  StockItem,
  UserRole,
} from '../types';
import { formatUnitaryRDANumber, parseDateFlexible } from './rdaUtils';
import { getRawTotalEur } from './stockValues';
import { determineRecordWarehouse, WarehouseId } from './warehouseUtils';
import { getActiveLocale } from '../i18n/formatters';

export type HistoryMovementType = 'ENTRADA' | 'SAIDA' | 'TRANSFERENCIA';
export type EntradaOriginType = 'RDA' | 'INVENTARIO' | 'AVULSA' | 'TRANSFERENCIA';

export interface ItemHistoryMovement {
  id: string;
  rowNumber: number | null;
  dataStr: string; // DD/MM/AAAA ou "sem data"
  timestamp: number | null;
  semData: boolean;
  tipo: HistoryMovementType;
  qtdAssinada: number; // + para entradas, - para saídas
  qtdAbs: number;
  unidade: string;
  saldoAcumulado: number;
  valorEur: number | null; // TOTAL PRICE EUR se > 0, senão null ("—")
  // Campos comuns / entrada
  origem?: EntradaOriginType;
  rdaNo?: string;
  rdaStatus?: string;
  rdaDataPedido?: string;
  rdaDataRececao?: string;
  poNo?: string;
  fornecedor?: string;
  localAquisicao?: string;
  typeOperation?: string;
  requisitante: string;
  // Campos saída / equipamento
  fleetNo: string;
  assetNo: string;
  equipamentoInfo: string; // tipo, marca, modelo, matrícula
  equipamentoCompraNota?: string; // "comprado para o equipamento X"
  ordemTrabalho?: string;
  tipoManutencao?: string;
  projeto?: string;
  commesseMoz?: string;
  observacoes?: string;
  detalheResumo: string;
}

export interface ItemHistoryEquipmentGroup {
  groupKey: string;
  fleetNo: string;
  assetNo: string;
  isGeneralConsumption: boolean;
  equipamentoDisplay: string;
  tipo: string;
  marca: string;
  modelo: string;
  matricula: string;
  numSaidas: number;
  quantidadeTotal: number;
  primeiraData: string;
  ultimaData: string;
  primeiraTs: number | null;
  ultimaTs: number | null;
  manutencaoMaisFrequente: string;
  projetos: string[];
  valorTotalEur: number;
  compradoParaNotas: string[]; // entradas com FLEET Nº preenchido
}

export interface ItemHistorySummary {
  armazem: WarehouseId;
  partNumber: string;
  semPn: boolean;
  descricao: string;
  categoria: string;
  localizacao: string;
  unidade: string;
  primeiraEntrada: {
    data: string;
    qtd: number;
    origem: string;
  } | null;
  ultimaEntrada: {
    data: string;
    qtd: number;
    origem: string;
  } | null;
  ultimaSaida: {
    data: string;
    qtd: number;
    equipamento: string;
  } | null;
  diasDesdeUltimoMovimento: number | null;
  totalEntrado: number;
  totalSaido: number;
  saldoHistorico: number;
  stockFolha: number;
  temDivergencia: boolean;
  divergenciaAviso: string | null;
  numeroMovimentos: number;
  consumoMedioMensal12m: number;
  equipamentoMaisConsumiu: {
    equipamento: string;
    quantidade: number;
  } | null;
  valorTotalEntradoEur: number;
  valorTotalSaidoEur: number;
}

export interface ItemHistoryResult {
  resumo: ItemHistorySummary;
  movimentos: ItemHistoryMovement[];
  equipamentos: ItemHistoryEquipmentGroup[];
}

const EMPTY_VALUES = new Set([
  '',
  '-',
  '--',
  '---',
  'N/A',
  'NA',
  'N.A',
  'ND',
  'N/D',
  'NULL',
  'UNDEFINED',
  'SEM PN',
  'SEM P/N',
  'S/N',
]);

function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeHistoryPN(raw: any): string {
  if (raw === undefined || raw === null) return '';
  const cleaned = String(raw).trim().toUpperCase().replace(/\s+/g, ' ');
  if (EMPTY_VALUES.has(cleaned)) return '';
  return cleaned;
}

export function normalizeHistoryText(raw: any): string {
  if (raw === undefined || raw === null) return '';
  return String(raw).trim().toUpperCase().replace(/\s+/g, ' ');
}

function cleanStr(raw: any): string {
  if (raw === undefined || raw === null) return '';
  const s = String(raw).trim();
  if (!s || s === '-' || s === '--' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') {
    return '';
  }
  return s;
}

function parseQty(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, val) : 0;
  const cleaned = String(val).trim().replace(/\s/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function parseRawSignedNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val).trim().replace(/\s/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function extractRowTotalEur(row: any): number | null {
  if (!row || typeof row !== 'object') return null;
  const parsed = getRawTotalEur(row);
  return parsed > 0 ? Math.round(parsed * 100) / 100 : null;
}

function formatDateDDMMYYYY(d: Date): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function parseSafeDate(rawDate: any): { date: Date | null; timestamp: number | null; label: string } {
  const s = cleanStr(rawDate);
  if (!s) return { date: null, timestamp: null, label: 'sem data' };

  const parsed = parseDateFlexible(rawDate);
  if (!parsed || isNaN(parsed.getTime()) || parsed.getFullYear() < 1990) {
    return { date: null, timestamp: null, label: 'sem data' };
  }

  // Verificar overflow de calendário em strings dd/mm/yyyy ou yyyy-mm-dd
  if (typeof rawDate === 'string') {
    const dmY = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (dmY) {
      const day = Number(dmY[1]);
      const month = Number(dmY[2]);
      const year = Number(dmY[3]);
      if (
        parsed.getDate() !== day ||
        parsed.getMonth() !== month - 1 ||
        parsed.getFullYear() !== year
      ) {
        return { date: null, timestamp: null, label: 'sem data' };
      }
    }
  }

  const dayStart = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  return {
    date: dayStart,
    timestamp: dayStart.getTime(),
    label: formatDateDDMMYYYY(dayStart),
  };
}

function extractPnFromRecord(rec: any): string {
  return String(
    rec?.['N.S / PART NUMBER'] ??
      rec?.['N.S PART NUMBER'] ??
      rec?.['PART NUMBER'] ??
      rec?.['P/N'] ??
      rec?.['N/S'] ??
      ''
  ).trim();
}

function extractDescFromRecord(rec: any): string {
  return String(
    rec?.['DESCRIPTION / SHORT TEXT'] ??
      rec?.['DESCRIPTION'] ??
      rec?.['DESCRICAO'] ??
      rec?.['DESCRIÇÃO'] ??
      ''
  ).trim();
}

function extractValidRowNumber(rec: any): number | null {
  const raw = rec?._rowNumber;
  if (raw === undefined || raw === null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function formatQtyNum(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function formatOrigemLabel(origem: EntradaOriginType): string {
  switch (origem) {
    case 'RDA':
      return 'RDA';
    case 'INVENTARIO':
      return 'Inventário';
    case 'TRANSFERENCIA':
      return 'Transferência';
    case 'AVULSA':
    default:
      return 'Avulsa';
  }
}

function normalizeMaintenanceLabel(raw: any): string {
  const s = cleanStr(raw);
  if (!s) return '—';
  const low = stripAccents(s.toLowerCase());
  if (low.includes('prev')) return 'M.PREVENTIVA';
  if (low.includes('corr')) return 'M.CORRETIVA';
  if (low.includes('oper') || low.includes('mau') || low.includes('ma ')) return 'M.OPERAÇAO';
  return s;
}

function extractSaidaWorkOrder(sai: any): string {
  const ot = cleanStr(
    sai?.['ORDEM DE TRABALHO'] ??
      sai?.['Nº ORDEM DE TRABALHO'] ??
      sai?.['ORDEM TRABALHO'] ??
      sai?.['ORDEM\nTRABALHO'] ??
      sai?.['ORDEM\n DE TRABALHO'] ??
      sai?.['OT'] ??
      sai?.['WORK ORDER']
  );
  if (ot) return ot;
  const op = cleanStr(sai?.['TYPE OPERATION']);
  if (op && !['SAIDA', 'SAÍDA', 'OUTPUT', 'CONSUMO'].includes(op.toUpperCase())) {
    return op;
  }
  return '';
}

function extractSaidaMaintenance(sai: any): string {
  return cleanStr(
    sai?.['TIPO DE MANUTENÇÃO'] ??
      sai?.['TIPO MANUTENCAO'] ??
      sai?.['TIPO DE MANUTENCAO'] ??
      sai?.['TIPO MANUTENÇAO'] ??
      sai?.['TIPO \nMANUTENÇAO'] ??
      sai?.['TIPO\nMANUTENÇAO'] ??
      sai?.['TIPO\nMANUTENCAO'] ??
      sai?.['TIPO\n MANUTENÇÃO'] ??
      sai?.['TIPO DE MANUTENÇAO'] ??
      sai?.['MAINTENANCE TYPE'] ??
      sai?.['TIPO DE INTERVENÇÃO']
  );
}

export function canHistoryUserViewEuroValues(userRole?: UserRole | string): boolean {
  const role = String(userRole || '').toUpperCase().trim();
  return role === 'ADMIN' || role === 'MANAGER';
}

/**
 * Constrói o histórico completo, resumo analítico e agrupamento por equipamento
 * exclusivamente a partir dos dados recebidos do Google Sheets.
 */
export function buildItemHistory(
  item: StockItem | null | undefined,
  entradas: EntradaRecord[] = [],
  saidas: SaidaRecord[] = [],
  rda: RDARecord[] = [],
  equipamentos: EquipamentoRecord[] = [],
  referenceDate?: Date
): ItemHistoryResult {
  const refDate = referenceDate ? new Date(referenceDate) : new Date();
  const todayStartMs = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate()).getTime();
  const oneYearAgoMs = todayStartMs - 365 * 86400000;

  if (!item) {
    return {
      resumo: {
        armazem: 'PEMBA',
        partNumber: '',
        semPn: true,
        descricao: '',
        categoria: '—',
        localizacao: '—',
        unidade: 'UN',
        primeiraEntrada: null,
        ultimaEntrada: null,
        ultimaSaida: null,
        diasDesdeUltimoMovimento: null,
        totalEntrado: 0,
        totalSaido: 0,
        saldoHistorico: 0,
        stockFolha: 0,
        temDivergencia: false,
        divergenciaAviso: null,
        numeroMovimentos: 0,
        consumoMedioMensal12m: 0,
        equipamentoMaisConsumiu: null,
        valorTotalEntradoEur: 0,
        valorTotalSaidoEur: 0,
      },
      movimentos: [],
      equipamentos: [],
    };
  }

  const itemWh = determineRecordWarehouse(item, 'PEMBA');
  const itemPnNorm = normalizeHistoryPN(extractPnFromRecord(item));
  const itemDescRaw = extractDescFromRecord(item) || 'Artigo sem descrição';
  const itemDescNorm = normalizeHistoryText(itemDescRaw);
  const itemUnit = cleanStr(item['UN. M'] || (item as any)['UN']) || 'UN';
  const itemLoc = cleanStr(item['LOCATION'] || (item as any)['LOCALIZAÇÃO']) || itemWh;
  const itemCat = cleanStr(item['CATEGORIA'] || (item as any)['CATEGORY']) || '—';
  const stockFolha = parseRawSignedNumber(item['STOCK'] ?? (item as any)['QUANTIDADE']);

  const matchesItem = (rec: any): boolean => {
    if (!rec || String(rec._deleted).toUpperCase() === 'TRUE' || rec._deleted === true) return false;
    const recWh = determineRecordWarehouse(rec, 'PEMBA');
    if (recWh !== itemWh) return false;

    const recPn = normalizeHistoryPN(extractPnFromRecord(rec));
    if (itemPnNorm) {
      return recPn === itemPnNorm;
    }
    const recDesc = normalizeHistoryText(extractDescFromRecord(rec));
    return itemDescNorm !== '' && recDesc === itemDescNorm;
  };

  // 1. Indexar RDAs para enriquecer entradas (status + datas pedido -> receção)
  const rdaIndexByNo = new Map<string, RDARecord[]>();
  (Array.isArray(rda) ? rda : []).forEach((r) => {
    if (!r || String(r._deleted).toUpperCase() === 'TRUE' || r._deleted === true) return;
    const rawNo = cleanStr(r['Nº RDA'] || r['RDA Nº'] || (r as any)['RDA']);
    if (!rawNo) return;
    const normNo = formatUnitaryRDANumber(rawNo).normalized;
    const upperNo = rawNo.toUpperCase().replace(/\s+/g, ' ');
    if (normNo) {
      const list = rdaIndexByNo.get(normNo) || [];
      list.push(r);
      rdaIndexByNo.set(normNo, list);
    }
    if (upperNo && upperNo !== normNo) {
      const list = rdaIndexByNo.get(upperNo) || [];
      list.push(r);
      rdaIndexByNo.set(upperNo, list);
    }
  });

  // 2. Indexar Equipamentos por equipmentKey, par Fleet+Asset, Fleet único (excluindo RENTAL), Asset, Serial e Matrícula
  const equipByKey = new Map<string, EquipamentoRecord>();
  const equipByFleetAsset = new Map<string, EquipamentoRecord>();
  const equipByFleet = new Map<string, EquipamentoRecord>();
  const equipByAsset = new Map<string, EquipamentoRecord>();
  const equipBySerial = new Map<string, EquipamentoRecord>();
  const equipByPlate = new Map<string, EquipamentoRecord>();

  (Array.isArray(equipamentos) ? equipamentos : []).forEach((eq) => {
    if (!eq || String(eq._deleted).toUpperCase() === 'TRUE' || eq._deleted === true) return;
    const eqKey = normalizeHistoryText(eq.equipmentKey);
    const fleetKey = normalizeHistoryText(eq['Fleet Nº'] || (eq as any)['FLEET Nº']);
    const assetKey = normalizeHistoryText(eq['Asset Nº'] || (eq as any)['ASSET Nº']);
    const serialKey = normalizeHistoryText(eq['Serial-Nº'] || (eq as any)['SERIAL No']);
    const plateKey = normalizeHistoryText(eq['Plate-Nº'] || (eq as any)['PLATE Nº']);

    if (eqKey && !equipByKey.has(eqKey)) equipByKey.set(eqKey, eq);
    if (fleetKey && assetKey) {
      const pairKey = `${fleetKey}|${assetKey}`;
      if (!equipByFleetAsset.has(pairKey)) equipByFleetAsset.set(pairKey, eq);
    }
    if (fleetKey && fleetKey !== 'RENTAL' && !equipByFleet.has(fleetKey)) {
      equipByFleet.set(fleetKey, eq);
    }
    if (assetKey && !equipByAsset.has(assetKey)) equipByAsset.set(assetKey, eq);
    if (serialKey && !equipBySerial.has(serialKey)) equipBySerial.set(serialKey, eq);
    if (plateKey && !equipByPlate.has(plateKey)) equipByPlate.set(plateKey, eq);
  });

  const resolveEquipMetadata = (fleetNo: string, assetNo: string, fallbackRec?: any, eqKeyRaw?: string) => {
    const eqKeyNorm = normalizeHistoryText(eqKeyRaw || fallbackRec?.equipmentKey);
    const fleetNorm = normalizeHistoryText(fleetNo);
    const assetNorm = normalizeHistoryText(assetNo);
    const plateNorm = normalizeHistoryText(fallbackRec?.['PLATE Nº'] || fallbackRec?.['Plate-Nº']);
    const serialNorm = normalizeHistoryText(fallbackRec?.['SERIAL Nº'] || fallbackRec?.['Serial-Nº']);

    const eq =
      (eqKeyNorm && equipByKey.get(eqKeyNorm)) ||
      (fleetNorm && assetNorm && equipByFleetAsset.get(`${fleetNorm}|${assetNorm}`)) ||
      (assetNorm && equipByAsset.get(assetNorm)) ||
      (fleetNorm && fleetNorm !== 'RENTAL' && equipByFleet.get(fleetNorm)) ||
      (plateNorm && equipByPlate.get(plateNorm)) ||
      (serialNorm && equipBySerial.get(serialNorm)) ||
      undefined;

    const tipo =
      cleanStr(eq?.['TYPE EQUIPMENT'] || eq?.['Type Discription'] || (eq as any)?.['TYPE OF EQUIPMENT']) || '—';
    const marca = cleanStr(eq?.Brand || fallbackRec?.['MACHINE BRAND']) || '—';
    const modelo = cleanStr(eq?.Model || fallbackRec?.['MODEL']) || '—';
    const matricula = cleanStr(eq?.['Plate-Nº'] || fallbackRec?.['PLATE Nº']) || '—';

    const parts = [
      tipo !== '—' ? tipo : '',
      [marca !== '—' ? marca : '', modelo !== '—' ? modelo : ''].filter(Boolean).join(' '),
      matricula !== '—' ? `Matr: ${matricula}` : '',
    ].filter(Boolean);

    return {
      tipo,
      marca,
      modelo,
      matricula,
      infoLabel: parts.length > 0 ? parts.join(' • ') : '—',
    };
  };

  // Deduplicação rigorosa por _rowNumber (para nunca contar a mesma linha duas vezes)
  const seenEntradaRows = new Set<number>();
  const seenSaidaRows = new Set<number>();

  interface RawMov {
    mov: Omit<ItemHistoryMovement, 'saldoAcumulado'>;
    seqOrder: number;
  }
  const rawList: RawMov[] = [];
  let seqCounter = 0;

  let totalEntrado = 0;
  let totalSaido = 0;
  let valorTotalEntradoEur = 0;
  let valorTotalSaidoEur = 0;
  let consumoUltimos12m = 0;

  // 3. Processar Entradas
  (Array.isArray(entradas) ? entradas : []).forEach((ent, idx) => {
    if (!matchesItem(ent)) return;
    const rowNo = extractValidRowNumber(ent);
    if (rowNo !== null) {
      if (seenEntradaRows.has(rowNo)) return;
      seenEntradaRows.add(rowNo);
    }

    const qty = parseQty(ent['QTD'] ?? (ent as any)['QUANTIDADE']);
    const unit = cleanStr(ent['UN. M'] || (ent as any)['UN']) || itemUnit;
    const rawDate = ent['DATE'] ?? ent['DATA RECEPÇÃO'] ?? ent['RECEPTION DATE'] ?? (ent as any)['DATA'];
    const parsedDate = parseSafeDate(rawDate);
    const valEur = extractRowTotalEur(ent);

    const typeOp = cleanStr(ent['TYPE OPERATION']);
    const opUpper = stripAccents(typeOp.toUpperCase());

    const rawRda = cleanStr(ent['Nº RDA'] || (ent as any)['RDA Nº'] || (ent as any)['RDA']);
    const rdaNorm = formatUnitaryRDANumber(rawRda).normalized;
    const rdaMatches =
      (rdaNorm && rdaIndexByNo.get(rdaNorm)) ||
      (rawRda && rdaIndexByNo.get(rawRda.toUpperCase().replace(/\s+/g, ' '))) ||
      [];

    // Escolhe a linha da RDA mais próxima do artigo (PN/descrição) ou a primeira
    const matchedRdaRow =
      rdaMatches.find((r) => {
        const rPn = normalizeHistoryPN(extractPnFromRecord(r));
        const rDesc = normalizeHistoryText(extractDescFromRecord(r));
        return (itemPnNorm && rPn === itemPnNorm) || (itemDescNorm && rDesc === itemDescNorm);
      }) || rdaMatches[0];

    let origem: EntradaOriginType = 'AVULSA';
    let movTipo: HistoryMovementType = 'ENTRADA';
    if (opUpper.includes('TRANSFER')) {
      origem = 'TRANSFERENCIA';
      movTipo = 'TRANSFERENCIA';
    } else if (opUpper.includes('INVENT')) {
      origem = 'INVENTARIO';
    } else if (
      rdaMatches.length > 0 ||
      (rawRda !== '' && !opUpper.includes('ENTRADA DE MATERIAL') && !rawRda.toUpperCase().includes('AVULSA') && rawRda.toUpperCase() !== 'REC-RDA')
    ) {
      origem = 'RDA';
    } else {
      origem = 'AVULSA';
    }

    const rdaStatus = cleanStr(matchedRdaRow?.['STATUS'] || ent['STATUS']);
    const rdaPedido = parseSafeDate(matchedRdaRow?.['RDA DATE']).label;
    const rdaRececao = parseSafeDate(matchedRdaRow?.['RECEPTION DATE'] || ent['RECEPTION DATE'] || ent['DATA RECEPÇÃO']).label;
    const poNo = cleanStr(ent['Nº PO'] || ent['PO Nº'] || matchedRdaRow?.['PO Nº']);
    const fornecedor = cleanStr(ent['SUPPLIER'] || ent['FORNECEDOR LOCAL'] || matchedRdaRow?.['SUPPLIER NAME']);
    const localAquisicao = cleanStr(ent['LOCAL DE AQUISIÇÃO'] || ent['PURCHASE SITE'] || matchedRdaRow?.['PURCHASE SITE']);
    const requisitante = cleanStr(ent['REQUESTOR'] || matchedRdaRow?.['REQUESTOR']) || '—';
    const fleetNo = cleanStr(ent['FLEET Nº']);
    const assetNo = cleanStr(ent['ASSET Nº']);
    const equipMeta = fleetNo || assetNo ? resolveEquipMetadata(fleetNo, assetNo, ent) : null;
    const obs = cleanStr(ent['OBSERVATIONS']);
    const projeto = cleanStr(ent['PROJECT'] || matchedRdaRow?.['PROJECT']);
    const commesseMoz = cleanStr(ent['COMMESSE MOZ']);

    const rdaDisplay = rdaNorm || rawRda;
    const compraNota = fleetNo ? `comprado para o equipamento ${fleetNo}` : '';

    const detailParts: string[] = [`Origem: ${formatOrigemLabel(origem)}`];
    if (rdaDisplay) {
      let rdaStr = `RDA ${rdaDisplay}`;
      if (rdaStatus) rdaStr += ` (${rdaStatus})`;
      if (rdaPedido !== 'sem data' || rdaRececao !== 'sem data') {
        rdaStr += ` [${rdaPedido !== 'sem data' ? rdaPedido : '—'} → ${rdaRececao !== 'sem data' ? rdaRececao : '—'}]`;
      }
      detailParts.push(rdaStr);
    }
    if (poNo) detailParts.push(`PO: ${poNo}`);
    if (fornecedor) detailParts.push(`Forn: ${fornecedor}`);
    if (localAquisicao) detailParts.push(`Local: ${localAquisicao}`);
    if (typeOp) detailParts.push(`Op: ${typeOp}`);
    if (requisitante !== '—') detailParts.push(`Req: ${requisitante}`);
    if (compraNota) detailParts.push(compraNota);

    totalEntrado += qty;
    if (valEur !== null) valorTotalEntradoEur += valEur;

    rawList.push({
      seqOrder: seqCounter++,
      mov: {
        id: String(ent._id || `ent_${rowNo ?? idx}`),
        rowNumber: rowNo,
        dataStr: parsedDate.label,
        timestamp: parsedDate.timestamp,
        semData: parsedDate.timestamp === null,
        tipo: movTipo,
        qtdAssinada: qty,
        qtdAbs: qty,
        unidade: unit,
        valorEur: valEur,
        origem,
        rdaNo: rdaDisplay || '—',
        rdaStatus: rdaStatus || '—',
        rdaDataPedido: rdaPedido !== 'sem data' ? rdaPedido : '—',
        rdaDataRececao: rdaRececao !== 'sem data' ? rdaRececao : '—',
        poNo: poNo || '—',
        fornecedor: fornecedor || '—',
        localAquisicao: localAquisicao || '—',
        typeOperation: typeOp || '—',
        requisitante,
        fleetNo: fleetNo || '',
        assetNo: assetNo || '',
        equipamentoInfo: equipMeta ? equipMeta.infoLabel : '—',
        equipamentoCompraNota: compraNota || undefined,
        projeto: projeto || '—',
        commesseMoz: commesseMoz || '—',
        observacoes: obs || '',
        detalheResumo: detailParts.join(' · '),
      },
    });
  });

  // 4. Processar Saídas
  (Array.isArray(saidas) ? saidas : []).forEach((sai, idx) => {
    if (!matchesItem(sai)) return;
    const rowNo = extractValidRowNumber(sai);
    if (rowNo !== null) {
      if (seenSaidaRows.has(rowNo)) return;
      seenSaidaRows.add(rowNo);
    }

    const qty = parseQty(sai['QTD'] ?? (sai as any)['QUANTIDADE']);
    const unit = cleanStr(sai['UN. M'] || (sai as any)['UN']) || itemUnit;
    const rawDate = sai['DATE'] ?? (sai as any)['DATA'];
    const parsedDate = parseSafeDate(rawDate);
    const valEur = extractRowTotalEur(sai);

    const typeOp = cleanStr(sai['TYPE OPERATION']);
    const opUpper = stripAccents(typeOp.toUpperCase());
    const isTransfer = opUpper.includes('TRANSFER');
    const movTipo: HistoryMovementType = isTransfer ? 'TRANSFERENCIA' : 'SAIDA';

    const fleetNo = cleanStr(sai['FLEET Nº']);
    const assetNo = cleanStr(sai['ASSET Nº']);
    const equipMeta = resolveEquipMetadata(fleetNo, assetNo, sai);
    const ot = extractSaidaWorkOrder(sai);
    const tipoManut = normalizeMaintenanceLabel(extractSaidaMaintenance(sai));
    const projeto = cleanStr(sai['PROJECT C.C']);
    const commesseMoz = cleanStr(sai['COMMESSE MOZ']);
    const requisitante = cleanStr(sai['REQUESTOR']) || '—';
    const obs = cleanStr(sai['OBSERVATIONS']);

    const equipLabel = fleetNo
      ? assetNo
        ? `${fleetNo} (${assetNo})`
        : fleetNo
      : 'Sem equipamento indicado (consumo geral)';

    const detailParts: string[] = [
      fleetNo ? `Equip: ${equipLabel}` : 'Consumo geral (sem Fleet Nº)',
    ];
    if (equipMeta.infoLabel !== '—') detailParts.push(equipMeta.infoLabel);
    if (ot) detailParts.push(`OT: ${ot}`);
    if (tipoManut !== '—') detailParts.push(`Manut: ${tipoManut}`);
    if (projeto) detailParts.push(`Proj: ${projeto}`);
    if (commesseMoz) detailParts.push(commesseMoz);
    if (requisitante !== '—') detailParts.push(`Req: ${requisitante}`);
    if (obs) detailParts.push(`Obs: ${obs}`);

    totalSaido += qty;
    if (valEur !== null) valorTotalSaidoEur += valEur;

    if (!isTransfer && parsedDate.timestamp !== null && parsedDate.timestamp >= oneYearAgoMs) {
      consumoUltimos12m += qty;
    }

    rawList.push({
      seqOrder: seqCounter++,
      mov: {
        id: String(sai._id || `sai_${rowNo ?? idx}`),
        rowNumber: rowNo,
        dataStr: parsedDate.label,
        timestamp: parsedDate.timestamp,
        semData: parsedDate.timestamp === null,
        tipo: movTipo,
        qtdAssinada: -qty,
        qtdAbs: qty,
        unidade: unit,
        valorEur: valEur,
        typeOperation: typeOp || 'SAÍDA',
        requisitante,
        fleetNo: fleetNo || '',
        assetNo: assetNo || '',
        equipamentoInfo: equipMeta.infoLabel,
        ordemTrabalho: ot || '—',
        tipoManutencao: tipoManut,
        projeto: projeto || '—',
        commesseMoz: commesseMoz || '—',
        observacoes: obs || '',
        detalheResumo: detailParts.join(' · '),
      },
    });
  });

  // 5. Ordenar cronologicamente (do mais antigo/sem data -> mais recente) para calcular Saldo Acumulado
  rawList.sort((a, b) => {
    const tsA = a.mov.timestamp;
    const tsB = b.mov.timestamp;
    if (tsA === null && tsB === null) return a.seqOrder - b.seqOrder;
    if (tsA === null) return -1; // sem data fica no início cronológico (e no fim quando invertido para mais recente primeiro)
    if (tsB === null) return 1;
    if (tsA !== tsB) return tsA - tsB;
    return a.seqOrder - b.seqOrder;
  });

  let runningBalance = 0;
  const chronoMovs: ItemHistoryMovement[] = rawList.map(({ mov }) => {
    runningBalance = Math.round((runningBalance + mov.qtdAssinada) * 1000) / 1000;
    return {
      ...mov,
      saldoAcumulado: runningBalance,
    };
  });

  // Inverter para exibição: mais recente primeiro, e "sem data" no fim
  const movimentos: ItemHistoryMovement[] = [
    ...chronoMovs.filter((m) => !m.semData).reverse(),
    ...chronoMovs.filter((m) => m.semData),
  ];

  // 6. Calcular campos do Mini Informe (Resumo)
  const entradasChrono = chronoMovs.filter(
    (m) => m.qtdAssinada > 0 && (m.tipo === 'ENTRADA' || m.origem !== 'TRANSFERENCIA')
  );
  // Se todas as entradas forem transferências, considerar chronoMovs positivos
  const positiveChrono = entradasChrono.length > 0 ? entradasChrono : chronoMovs.filter((m) => m.qtdAssinada > 0);
  const datedPositive = positiveChrono.filter((m) => !m.semData);
  const firstEntryMov = (datedPositive[0] || positiveChrono[0]) || null;
  const lastEntryMov = (datedPositive[datedPositive.length - 1] || positiveChrono[positiveChrono.length - 1]) || null;

  const negativeChrono = chronoMovs.filter((m) => m.qtdAssinada < 0);
  const datedNegative = negativeChrono.filter((m) => !m.semData);
  const lastExitMov = (datedNegative[datedNegative.length - 1] || negativeChrono[negativeChrono.length - 1]) || null;

  // Dias desde o último movimento (mais recente entre entradas e saídas com data)
  const datedAll = chronoMovs.filter((m) => m.timestamp !== null);
  const latestDatedMov = datedAll.length > 0 ? datedAll[datedAll.length - 1] : null;
  const diasDesdeUltimoMovimento =
    latestDatedMov && latestDatedMov.timestamp !== null
      ? Math.max(0, Math.floor((todayStartMs - latestDatedMov.timestamp) / 86400000))
      : null;

  const totalEntRounded = Math.round(totalEntrado * 1000) / 1000;
  const totalSaiRounded = Math.round(totalSaido * 1000) / 1000;
  const saldoHistorico = Math.round((totalEntRounded - totalSaiRounded) * 1000) / 1000;
  const temDivergencia = Math.abs(saldoHistorico - stockFolha) > 0.001;
  const divergenciaAviso = temDivergencia
    ? `Divergência: histórico indica ${formatQtyNum(saldoHistorico)}, folha indica ${formatQtyNum(stockFolha)}`
    : null;

  // 7. Agrupar Equipamentos onde foi usado
  interface EquipAgg {
    groupKey: string;
    fleetNo: string;
    assetNo: string;
    isGeneralConsumption: boolean;
    tipo: string;
    marca: string;
    modelo: string;
    matricula: string;
    numSaidas: number;
    quantidadeTotal: number;
    primeiraTs: number | null;
    ultimaTs: number | null;
    primeiraData: string;
    ultimaData: string;
    manutCounts: Map<string, number>;
    projetos: Set<string>;
    valorTotalEur: number;
    compradoParaNotas: Set<string>;
  }

  const equipMap = new Map<string, EquipAgg>();

  const ensureGroup = (fleetRaw: string, assetRaw: string, isEntry: boolean): EquipAgg => {
    const fleetClean = cleanStr(fleetRaw);
    const assetClean = cleanStr(assetRaw);
    const isGeneral = !fleetClean && !assetClean && !isEntry;
    const fleetKey = normalizeHistoryText(fleetClean);
    const assetKey = normalizeHistoryText(assetClean);
    const matchedEq =
      (fleetKey && assetKey && equipByFleetAsset.get(`${fleetKey}|${assetKey}`)) ||
      (assetKey && equipByAsset.get(assetKey)) ||
      (fleetKey && fleetKey !== 'RENTAL' && equipByFleet.get(fleetKey)) ||
      undefined;
    const eqKeyNorm = normalizeHistoryText(matchedEq?.equipmentKey);

    const groupKey = isGeneral
      ? '__GERAL__'
      : eqKeyNorm
      ? `KEY:${eqKeyNorm}`
      : fleetKey === 'RENTAL' && assetKey
      ? `RENTAL|ASSET:${assetKey}`
      : fleetKey && assetKey
      ? `FA:${fleetKey}|${assetKey}`
      : `FLEET:${fleetKey || assetKey}`;

    let grp = equipMap.get(groupKey);
    if (!grp) {
      const meta = resolveEquipMetadata(fleetClean, assetClean, undefined, matchedEq?.equipmentKey);
      grp = {
        groupKey,
        fleetNo: isGeneral ? '' : fleetClean || matchedEq?.['Fleet Nº'] || '',
        assetNo: isGeneral ? '' : assetClean || matchedEq?.['Asset Nº'] || '',
        isGeneralConsumption: isGeneral,
        tipo: isGeneral ? 'Consumo Geral' : meta.tipo,
        marca: isGeneral ? '—' : meta.marca,
        modelo: isGeneral ? '—' : meta.modelo,
        matricula: isGeneral ? '—' : meta.matricula,
        numSaidas: 0,
        quantidadeTotal: 0,
        primeiraTs: null,
        ultimaTs: null,
        primeiraData: 'sem data',
        ultimaData: 'sem data',
        manutCounts: new Map<string, number>(),
        projetos: new Set<string>(),
        valorTotalEur: 0,
        compradoParaNotas: new Set<string>(),
      };
      equipMap.set(groupKey, grp);
    } else if (!isGeneral && !grp.assetNo && assetClean) {
      grp.assetNo = assetClean;
    }
    return grp;
  };

  chronoMovs.forEach((m) => {
    if (m.qtdAssinada < 0) {
      const grp = ensureGroup(m.fleetNo, m.assetNo, false);
      grp.numSaidas += 1;
      grp.quantidadeTotal = Math.round((grp.quantidadeTotal + m.qtdAbs) * 1000) / 1000;
      if (m.valorEur !== null) {
        grp.valorTotalEur = Math.round((grp.valorTotalEur + m.valorEur) * 100) / 100;
      }
      if (m.timestamp !== null) {
        if (grp.primeiraTs === null || m.timestamp < grp.primeiraTs) {
          grp.primeiraTs = m.timestamp;
          grp.primeiraData = m.dataStr;
        }
        if (grp.ultimaTs === null || m.timestamp > grp.ultimaTs) {
          grp.ultimaTs = m.timestamp;
          grp.ultimaData = m.dataStr;
        }
      }
      const manut = cleanStr(m.tipoManutencao);
      if (manut && manut !== '—') {
        grp.manutCounts.set(manut, (grp.manutCounts.get(manut) || 0) + 1);
      }
      const proj = cleanStr(m.projeto);
      if (proj && proj !== '—') {
        grp.projetos.add(proj);
      }
    } else if (m.qtdAssinada > 0 && m.fleetNo) {
      const grp = ensureGroup(m.fleetNo, m.assetNo, true);
      grp.compradoParaNotas.add(`comprado para o equipamento ${m.fleetNo}`);
    }
  });

  const equipamentosList: ItemHistoryEquipmentGroup[] = Array.from(equipMap.values()).map((grp) => {
    let topManut = '—';
    let topCount = 0;
    grp.manutCounts.forEach((cnt, label) => {
      if (cnt > topCount) {
        topCount = cnt;
        topManut = label;
      }
    });

    const displayName = grp.isGeneralConsumption
      ? 'Sem equipamento indicado (consumo geral)'
      : grp.assetNo
      ? `${grp.fleetNo} (${grp.assetNo})`
      : grp.fleetNo;

    return {
      groupKey: grp.groupKey,
      fleetNo: grp.fleetNo,
      assetNo: grp.assetNo,
      isGeneralConsumption: grp.isGeneralConsumption,
      equipamentoDisplay: displayName,
      tipo: grp.tipo,
      marca: grp.marca,
      modelo: grp.modelo,
      matricula: grp.matricula,
      numSaidas: grp.numSaidas,
      quantidadeTotal: grp.quantidadeTotal,
      primeiraData: grp.numSaidas > 0 ? grp.primeiraData : '—',
      ultimaData: grp.numSaidas > 0 ? grp.ultimaData : '—',
      primeiraTs: grp.primeiraTs,
      ultimaTs: grp.ultimaTs,
      manutencaoMaisFrequente: topManut,
      projetos: Array.from(grp.projetos),
      valorTotalEur: grp.valorTotalEur,
      compradoParaNotas: Array.from(grp.compradoParaNotas),
    };
  });

  equipamentosList.sort((a, b) => {
    if (b.quantidadeTotal !== a.quantidadeTotal) {
      return b.quantidadeTotal - a.quantidadeTotal;
    }
    return b.numSaidas - a.numSaidas;
  });

  const topConsumer = equipamentosList.find((e) => e.numSaidas > 0) || null;

  const resumo: ItemHistorySummary = {
    armazem: itemWh,
    partNumber: itemPnNorm || 'Sem P/N',
    semPn: itemPnNorm === '',
    descricao: itemDescRaw,
    categoria: itemCat,
    localizacao: itemLoc,
    unidade: itemUnit,
    primeiraEntrada: firstEntryMov
      ? {
          data: firstEntryMov.dataStr,
          qtd: firstEntryMov.qtdAbs,
          origem: firstEntryMov.origem ? formatOrigemLabel(firstEntryMov.origem) : 'Entrada',
        }
      : null,
    ultimaEntrada: lastEntryMov
      ? {
          data: lastEntryMov.dataStr,
          qtd: lastEntryMov.qtdAbs,
          origem: lastEntryMov.origem ? formatOrigemLabel(lastEntryMov.origem) : 'Entrada',
        }
      : null,
    ultimaSaida: lastExitMov
      ? {
          data: lastExitMov.dataStr,
          qtd: lastExitMov.qtdAbs,
          equipamento: lastExitMov.fleetNo
            ? lastExitMov.assetNo
              ? `${lastExitMov.fleetNo} (${lastExitMov.assetNo})`
              : lastExitMov.fleetNo
            : 'Consumo geral',
        }
      : null,
    diasDesdeUltimoMovimento,
    totalEntrado: totalEntRounded,
    totalSaido: totalSaiRounded,
    saldoHistorico,
    stockFolha,
    temDivergencia,
    divergenciaAviso,
    numeroMovimentos: movimentos.length,
    consumoMedioMensal12m: Math.round((consumoUltimos12m / 12) * 100) / 100,
    equipamentoMaisConsumiu: topConsumer
      ? {
          equipamento: topConsumer.equipamentoDisplay,
          quantidade: topConsumer.quantidadeTotal,
        }
      : null,
    valorTotalEntradoEur: Math.round(valorTotalEntradoEur * 100) / 100,
    valorTotalSaidoEur: Math.round(valorTotalSaidoEur * 100) / 100,
  };

  return {
    resumo,
    movimentos,
    equipamentos: equipamentosList,
  };
}

/**
 * Gera texto simples formatado do mini informe para copiar e colar no WhatsApp.
 */
export function formatItemHistorySummaryText(
  history: ItemHistoryResult,
  canViewEuro: boolean
): string {
  const { resumo } = history;
  const un = resumo.unidade;
  const lines: string[] = [
    `*RENCO — HISTÓRICO DE ARTIGO (${resumo.armazem})*`,
    `• Artigo: ${resumo.descricao}`,
    `• P/N: ${resumo.partNumber} | Loc: ${resumo.localizacao} | Cat: ${resumo.categoria}`,
    '',
    `*RESUMO:*`,
    `• 1ª Entrada: ${resumo.primeiraEntrada ? `${resumo.primeiraEntrada.data} (+${formatQtyNum(resumo.primeiraEntrada.qtd)} ${un} · ${resumo.primeiraEntrada.origem})` : '—'}`,
    `• Última Entrada: ${resumo.ultimaEntrada ? `${resumo.ultimaEntrada.data} (+${formatQtyNum(resumo.ultimaEntrada.qtd)} ${un} · ${resumo.ultimaEntrada.origem})` : '—'}`,
    `• Última Saída: ${resumo.ultimaSaida ? `${resumo.ultimaSaida.data} (-${formatQtyNum(resumo.ultimaSaida.qtd)} ${un} · ${resumo.ultimaSaida.equipamento})` : '—'}`,
    `• Dias desde último mov.: ${resumo.diasDesdeUltimoMovimento !== null ? `${resumo.diasDesdeUltimoMovimento} dias` : '—'}`,
    `• Total Entrado: +${formatQtyNum(resumo.totalEntrado)} ${un} | Total Saído: -${formatQtyNum(resumo.totalSaido)} ${un}`,
    `• Saldo Histórico: ${formatQtyNum(resumo.saldoHistorico)} ${un} | Folha STOCK: ${formatQtyNum(resumo.stockFolha)} ${un}`,
  ];

  if (resumo.divergenciaAviso) {
    lines.push(`⚠️ ${resumo.divergenciaAviso}`);
  }

  lines.push(
    `• Movimentos: ${resumo.numeroMovimentos} | Consumo médio (12m): ${resumo.consumoMedioMensal12m.toFixed(2)} ${un}/mês`,
    `• Maior consumidor: ${resumo.equipamentoMaisConsumiu ? `${resumo.equipamentoMaisConsumiu.equipamento} (${formatQtyNum(resumo.equipamentoMaisConsumiu.quantidade)} ${un})` : '—'}`
  );

  if (canViewEuro) {
    lines.push(
      `• Valor Entrado €: € ${resumo.valorTotalEntradoEur.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      `• Valor Saído €: € ${resumo.valorTotalSaidoEur.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    );
  }

  return lines.join('\n');
}

/**
 * Exporta o informe executivo de 1 página (A4 retrato) com cabeçalho, resumo,
 * últimos 10 movimentos e top 5 equipamentos usando o resultado de buildItemHistory.
 */
export function exportItemHistoryPdf(
  history: ItemHistoryResult,
  canViewEuro: boolean
): void {
  const { resumo, movimentos, equipamentos } = history;
  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const un = resumo.unidade;
  const nowStr = new Date().toLocaleDateString(getActiveLocale());

  // Cabeçalho compacto A4
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 21, 'F');
  doc.setFillColor(234, 88, 12);
  doc.rect(0, 21, pageWidth, 1.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(255, 255, 255);
  doc.text(`RENCO — INFORME HISTÓRICO DO ARTIGO (${resumo.armazem})`, 10, 8.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Emissão: ${nowStr}`, pageWidth - 10, 8.5, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(248, 250, 252);
  const titleTrunc = resumo.descricao.length > 78 ? `${resumo.descricao.slice(0, 75)}...` : resumo.descricao;
  doc.text(titleTrunc, 10, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `P/N: ${resumo.partNumber}  |  Armazém: ${resumo.armazem}  |  Localização: ${resumo.localizacao}  |  Categoria: ${resumo.categoria}`,
    10,
    18.8
  );

  // Secção Resumo (2 colunas compactas)
  let y = 26;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. RESUMO DO MATERIAL', 10, y);
  y += 2;

  const fmtEur = (n: number) =>
    `€ ${n.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const summaryRows: any[] = [
    [
      '1ª Entrada',
      resumo.primeiraEntrada
        ? `${resumo.primeiraEntrada.data} (+${formatQtyNum(resumo.primeiraEntrada.qtd)} ${un} · ${resumo.primeiraEntrada.origem})`
        : '—',
      'Última Entrada',
      resumo.ultimaEntrada
        ? `${resumo.ultimaEntrada.data} (+${formatQtyNum(resumo.ultimaEntrada.qtd)} ${un} · ${resumo.ultimaEntrada.origem})`
        : '—',
    ],
    [
      'Última Saída',
      resumo.ultimaSaida
        ? `${resumo.ultimaSaida.data} (-${formatQtyNum(resumo.ultimaSaida.qtd)} ${un} · ${resumo.ultimaSaida.equipamento})`
        : '—',
      'Dias s/ movimento',
      resumo.diasDesdeUltimoMovimento !== null ? `${resumo.diasDesdeUltimoMovimento} dias` : '—',
    ],
    [
      'Total Entrado / Saído',
      `+${formatQtyNum(resumo.totalEntrado)} ${un}  /  -${formatQtyNum(resumo.totalSaido)} ${un}`,
      'Saldo Hist. / Folha',
      `${formatQtyNum(resumo.saldoHistorico)} ${un}  /  ${formatQtyNum(resumo.stockFolha)} ${un}`,
    ],
    [
      'Nº Movimentos / Média 12m',
      `${resumo.numeroMovimentos} movs  ·  ${resumo.consumoMedioMensal12m.toFixed(2)} ${un}/mês`,
      'Maior Consumidor',
      resumo.equipamentoMaisConsumiu
        ? `${resumo.equipamentoMaisConsumiu.equipamento} (${formatQtyNum(resumo.equipamentoMaisConsumiu.quantidade)} ${un})`
        : '—',
    ],
  ];

  if (canViewEuro) {
    summaryRows.push([
      'Valor Total Entrado €',
      fmtEur(resumo.valorTotalEntradoEur),
      'Valor Total Saído €',
      fmtEur(resumo.valorTotalSaidoEur),
    ]);
  }

  if (resumo.divergenciaAviso) {
    summaryRows.push([
      { content: 'ALERTA DE DIVERGÊNCIA', styles: { textColor: [185, 28, 28], fontStyle: 'bold' } },
      { content: resumo.divergenciaAviso, colSpan: 3, styles: { textColor: [185, 28, 28], fontStyle: 'bold' } },
    ]);
  }

  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10 },
    theme: 'grid',
    styles: { fontSize: 7, cellPadding: 1.4, textColor: [30, 41, 59], overflow: 'linebreak' },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 34, fillColor: [248, 250, 252] },
      1: { cellWidth: 61 },
      2: { fontStyle: 'bold', cellWidth: 34, fillColor: [248, 250, 252] },
      3: { cellWidth: 61 },
    },
    body: summaryRows,
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 25) + 4;

  // Secção 2: Últimos 10 Movimentos
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('2. ÚLTIMOS 10 MOVIMENTOS', 10, y);
  y += 1.5;

  const top10Movs = movimentos.slice(0, 10);
  const movHeaders = canViewEuro
    ? [['Data', 'Tipo', 'Qtd', 'Saldo', 'Detalhe', 'Valor €']]
    : [['Data', 'Tipo', 'Qtd', 'Saldo', 'Detalhe']];

  const movBody = top10Movs.length > 0
    ? top10Movs.map((m) => {
        const qtdStr = `${m.qtdAssinada >= 0 ? '+' : '-'}${formatQtyNum(m.qtdAbs)}`;
        const detail = m.detalheResumo.length > 78 ? `${m.detalheResumo.slice(0, 75)}...` : m.detalheResumo;
        const base = [m.dataStr, m.tipo, qtdStr, formatQtyNum(m.saldoAcumulado), detail];
        if (canViewEuro) {
          base.push(m.valorEur !== null ? fmtEur(m.valorEur) : '—');
        }
        return base;
      })
    : [[{ content: 'Sem movimentos registados para este artigo.', colSpan: canViewEuro ? 6 : 5 }]];

  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10 },
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7, cellPadding: 1.4 },
    styles: { fontSize: 6.7, cellPadding: 1.3, overflow: 'linebreak' },
    columnStyles: canViewEuro
      ? {
          0: { cellWidth: 18 },
          1: { cellWidth: 21 },
          2: { cellWidth: 14, halign: 'right' },
          3: { cellWidth: 14, halign: 'right' },
          4: { cellWidth: 103 },
          5: { cellWidth: 20, halign: 'right' },
        }
      : {
          0: { cellWidth: 19 },
          1: { cellWidth: 22 },
          2: { cellWidth: 15, halign: 'right' },
          3: { cellWidth: 15, halign: 'right' },
          4: { cellWidth: 119 },
        },
    head: movHeaders,
    body: movBody,
  });

  y = ((doc as any).lastAutoTable?.finalY || y + 40) + 4;

  // Secção 3: Top 5 Equipamentos
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('3. TOP 5 EQUIPAMENTOS ONDE FOI USADO', 10, y);
  y += 1.5;

  const top5Equip = equipamentos.slice(0, 5);
  const eqHeaders = canViewEuro
    ? [['Equipamento', 'Descrição / Matrícula', 'Saídas', 'Qtd', 'Período', 'Manut.', 'Valor €']]
    : [['Equipamento', 'Descrição / Matrícula', 'Saídas', 'Qtd', 'Período', 'Manut.']];

  const eqBody = top5Equip.length > 0
    ? top5Equip.map((eq) => {
        const desc = [eq.tipo, eq.marca !== '—' ? eq.marca : '', eq.modelo !== '—' ? eq.modelo : '', eq.matricula !== '—' ? eq.matricula : '']
          .filter((v) => v && v !== '—')
          .join(' · ') || '—';
        const period = eq.numSaidas > 0 ? `${eq.primeiraData} → ${eq.ultimaData}` : (eq.compradoParaNotas[0] || '—');
        const base = [
          eq.equipamentoDisplay,
          desc.length > 44 ? `${desc.slice(0, 41)}...` : desc,
          String(eq.numSaidas),
          `${formatQtyNum(eq.quantidadeTotal)} ${un}`,
          period,
          eq.manutencaoMaisFrequente,
        ];
        if (canViewEuro) {
          base.push(eq.valorTotalEur > 0 ? fmtEur(eq.valorTotalEur) : '—');
        }
        return base;
      })
    : [[{ content: 'Sem consumos por equipamento registados.', colSpan: canViewEuro ? 7 : 6 }]];

  autoTable(doc, {
    startY: y,
    margin: { left: 10, right: 10 },
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7, cellPadding: 1.4 },
    styles: { fontSize: 6.7, cellPadding: 1.3, overflow: 'linebreak' },
    head: eqHeaders,
    body: eqBody,
  });

  const safePn = (resumo.partNumber || 'ARTIGO').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  doc.save(`Informe_Material_${resumo.armazem}_${safePn}.pdf`);
}

/**
 * Exporta a cronologia completa (e abas Resumo + Equipamentos) para Excel (.xlsx).
 */
export function exportItemHistoryExcel(
  history: ItemHistoryResult,
  canViewEuro: boolean
): void {
  const { resumo, movimentos, equipamentos } = history;
  const wb = XLSX.utils.book_new();

  // Folha 1: Cronologia completa
  const cronologiaRows = movimentos.map((m) => {
    const row: Record<string, any> = {
      Data: m.dataStr,
      Tipo: m.tipo,
      'Quantidade (+/-)': m.qtdAssinada,
      Unidade: m.unidade,
      'Saldo Acumulado': m.saldoAcumulado,
      Origem: m.origem ? formatOrigemLabel(m.origem) : '—',
      'Nº RDA': m.rdaNo || '—',
      'Status RDA': m.rdaStatus || '—',
      'Pedido → Receção':
        m.rdaDataPedido || m.rdaDataRececao
          ? `${m.rdaDataPedido || '—'} → ${m.rdaDataRececao || '—'}`
          : '—',
      'Nº PO': m.poNo || '—',
      Fornecedor: m.fornecedor || '—',
      'Local Aquisição': m.localAquisicao || '—',
      'TYPE OPERATION': m.typeOperation || '—',
      'Fleet Nº': m.fleetNo || '—',
      'Asset Nº': m.assetNo || '—',
      'Descrição Equipamento': m.equipamentoInfo || '—',
      'Ordem Trabalho': m.ordemTrabalho || '—',
      'Tipo Manutenção': m.tipoManutencao || '—',
      'Projeto C.C': m.projeto || '—',
      'COMMESSE MOZ': m.commesseMoz || '—',
      Requisitante: m.requisitante || '—',
      Observações: m.observacoes || '',
      'Detalhe Completo': m.detalheResumo,
    };
    if (canViewEuro) {
      row['Valor Total €'] = m.valorEur !== null ? m.valorEur : '—';
    }
    return row;
  });

  const wsCron = XLSX.utils.json_to_sheet(
    cronologiaRows.length > 0 ? cronologiaRows : [{ Mensagem: 'Sem movimentos registados' }]
  );
  XLSX.utils.book_append_sheet(wb, wsCron, 'Cronologia');

  // Folha 2: Equipamentos
  const equipRows = equipamentos.map((eq) => {
    const row: Record<string, any> = {
      Equipamento: eq.equipamentoDisplay,
      Tipo: eq.tipo,
      Marca: eq.marca,
      Modelo: eq.modelo,
      Matrícula: eq.matricula,
      'Nº Saídas': eq.numSaidas,
      'Quantidade Total': eq.quantidadeTotal,
      'Primeira Data': eq.primeiraData,
      'Última Data': eq.ultimaData,
      'Manutenção Mais Frequente': eq.manutencaoMaisFrequente,
      Projetos: eq.projetos.join(', ') || '—',
      'Notas Compra (Entradas)': eq.compradoParaNotas.join('; ') || '—',
    };
    if (canViewEuro) {
      row['Valor €'] = eq.valorTotalEur > 0 ? eq.valorTotalEur : '—';
    }
    return row;
  });
  const wsEq = XLSX.utils.json_to_sheet(
    equipRows.length > 0 ? equipRows : [{ Mensagem: 'Sem equipamentos registados' }]
  );
  XLSX.utils.book_append_sheet(wb, wsEq, 'Equipamentos');

  // Folha 3: Resumo
  const summaryRows: Record<string, any>[] = [
    { Campo: 'Armazém', Valor: resumo.armazem },
    { Campo: 'Part Number', Valor: resumo.partNumber },
    { Campo: 'Descrição', Valor: resumo.descricao },
    { Campo: 'Localização', Valor: resumo.localizacao },
    { Campo: 'Categoria', Valor: resumo.categoria },
    {
      Campo: 'Primeira Entrada',
      Valor: resumo.primeiraEntrada
        ? `${resumo.primeiraEntrada.data} (+${resumo.primeiraEntrada.qtd} ${resumo.unidade} · ${resumo.primeiraEntrada.origem})`
        : '—',
    },
    {
      Campo: 'Última Entrada',
      Valor: resumo.ultimaEntrada
        ? `${resumo.ultimaEntrada.data} (+${resumo.ultimaEntrada.qtd} ${resumo.unidade} · ${resumo.ultimaEntrada.origem})`
        : '—',
    },
    {
      Campo: 'Última Saída',
      Valor: resumo.ultimaSaida
        ? `${resumo.ultimaSaida.data} (-${resumo.ultimaSaida.qtd} ${resumo.unidade} · ${resumo.ultimaSaida.equipamento})`
        : '—',
    },
    {
      Campo: 'Dias desde último movimento',
      Valor: resumo.diasDesdeUltimoMovimento !== null ? resumo.diasDesdeUltimoMovimento : '—',
    },
    { Campo: 'Total Entrado', Valor: resumo.totalEntrado },
    { Campo: 'Total Saído', Valor: resumo.totalSaido },
    { Campo: 'Saldo Calculado (Histórico)', Valor: resumo.saldoHistorico },
    { Campo: 'Stock na Folha STOCK', Valor: resumo.stockFolha },
    { Campo: 'Divergência', Valor: resumo.divergenciaAviso || 'Sem divergência' },
    { Campo: 'Nº de Movimentos', Valor: resumo.numeroMovimentos },
    { Campo: 'Consumo Médio Mensal (12m)', Valor: resumo.consumoMedioMensal12m },
    {
      Campo: 'Equipamento Maior Consumidor',
      Valor: resumo.equipamentoMaisConsumiu
        ? `${resumo.equipamentoMaisConsumiu.equipamento} (${resumo.equipamentoMaisConsumiu.quantidade} ${resumo.unidade})`
        : '—',
    },
  ];
  if (canViewEuro) {
    summaryRows.push(
      { Campo: 'Valor Total Entrado €', Valor: resumo.valorTotalEntradoEur },
      { Campo: 'Valor Total Saído €', Valor: resumo.valorTotalSaidoEur }
    );
  }
  const wsRes = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsRes, 'Resumo');

  const safePn = (resumo.partNumber || 'ARTIGO').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  XLSX.writeFile(wb, `Historico_Material_${resumo.armazem}_${safePn}.xlsx`);
}
