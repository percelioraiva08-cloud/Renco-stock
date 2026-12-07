import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileSpreadsheet,
  FileUp,
  Layers,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export interface RdaPasteItemRow {
  id: string;
  description: string;
  partNumber: string;
  supplierItemCode?: string;
  brand: string;
  category: string;
  fleetNo: string;
  quantity: number | string;
  qtyToStock?: number | string;
  unit: string;
  unitPriceMzn: number | string;
  unitPriceEur: number | string;
  currency: 'MZN' | 'EUR' | 'USD';
  observations: string;
}

export type PasteColumnField =
  | 'ignore'
  | 'description'
  | 'partNumber'
  | 'brand'
  | 'quantity'
  | 'unit'
  | 'unitPriceMzn'
  | 'currency'
  | 'observations'
  | 'supplierItemCode'
  | 'category'
  | 'fleetNo';

interface ExcelPasteRdaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApply: (rows: RdaPasteItemRow[], mode: 'append' | 'replace') => void;
  initialRawText?: string;
  initialFile?: File | null;
  defaultFleetNo?: string;
  commonUnits: string[];
  availableCategories?: string[];
}

interface LoadedWorkbookData {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, string[][]>;
}

const KNOWN_UNITS = new Set([
  'UN', 'UND', 'UNID', 'EA', 'EACH', 'PC', 'PCS', 'PZ', 'NR', 'NO', 'NOS',
  'KG', 'G', 'GR', 'TON', 'T', 'L', 'LT', 'LTS', 'ML', 'M', 'MT', 'MTS', 'CM', 'MM',
  'M2', 'M3', 'SQM', 'SET', 'KIT', 'JG', 'JOGO', 'PAR', 'PAIR', 'PR',
  'CX', 'BOX', 'BX', 'PACK', 'PK', 'PKT', 'ROLL', 'RL', 'ROLO',
  'DRUM', 'TAMBOR', 'GAL', 'CAN', 'LATA', 'BTL', 'BAR', 'BARRA', 'TUBE', 'BAG', 'SACO', 'SHEET', 'FOLHA',
]);

const KNOWN_CURRENCIES = new Set(['MZN', 'MT', 'EUR', '€', 'USD', '$', 'US$']);

const FOOTER_ROW_KEYWORDS = [
  'TOTAL',
  'SUBTOTAL',
  'GRAND TOTAL',
  'PREPARED BY',
  'APPROVED BY',
  'SIGNATURE',
  'ASSINATURA',
  'VERIFIED BY',
  'REQUESTED BY',
];

function normalizeHeaderToken(val: string): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9/#.% ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseLocaleNumber(raw: string): number {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[^\d,.-]/g, '');
  if (!cleaned) return NaN;

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (lastComma > -1) {
    const decimals = cleaned.length - lastComma - 1;
    normalized = decimals === 3 && cleaned.indexOf(',') === lastComma
      ? cleaned.replace(/,/g, '')
      : cleaned.replace(',', '.');
  }

  const num = parseFloat(normalized);
  return Number.isFinite(num) ? num : NaN;
}

function detectDelimiter(text: string): string | null {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

  if (sampleLines.length === 0) return null;

  const candidates = ['\t', ';', '|', ','];
  for (const delim of candidates) {
    const counts = sampleLines.map((l) => l.split(delim).length - 1);
    const nonZero = counts.filter((c) => c > 0);
    if (delim === '\t' && nonZero.length > 0) return '\t';
    if (nonZero.length >= Math.max(1, Math.ceil(sampleLines.length * 0.6))) {
      if (delim === ',') {
        const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
        if (avg < 1) continue;
      }
      return delim;
    }
  }
  return null;
}

/**
 * Clean empty trailing/leading blank columns and normalize row lengths.
 */
function normalizeMatrix(rawRows: string[][]): string[][] {
  const nonEmptyRows = rawRows
    .map((r) => r.map((c) => String(c ?? '').replace(/\r?\n/g, ' ').trim()))
    .filter((r) => r.some((cell) => cell !== ''));

  if (nonEmptyRows.length === 0) return [];

  const maxCols = nonEmptyRows.reduce((max, r) => Math.max(max, r.length), 0);
  if (maxCols === 0) return [];

  // Keep only columns that have at least one non-empty cell
  const activeColIndices: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    if (nonEmptyRows.some((r) => (r[c] || '') !== '')) {
      activeColIndices.push(c);
    }
  }
  if (activeColIndices.length === 0) return [];

  return nonEmptyRows.map((r) => activeColIndices.map((c) => r[c] || ''));
}

/**
 * RFC-4180 aware tabular parser supporting Excel TSV (including quoted multi-line cells),
 * semicolon, pipe, and CSV formats.
 */
function parseClipboardMatrix(rawText: string): string[][] {
  if (!rawText || !rawText.trim()) return [];
  const delimiter = detectDelimiter(rawText);

  if (!delimiter) {
    return normalizeMatrix(
      rawText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => [line])
    );
  }

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    const next = rawText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"' && currentCell.trim() === '') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(currentCell.replace(/\r?\n/g, ' ').trim());
      currentCell = '';
      continue;
    }

    if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.replace(/\r?\n/g, ' ').trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
      continue;
    }

    if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.replace(/\r?\n/g, ' ').trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      continue;
    }

    currentCell += ch;
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.replace(/\r?\n/g, ' ').trim());
    rows.push(currentRow);
  }

  return normalizeMatrix(rows);
}

/**
 * Parse an HTML table from Excel clipboard (text/html) when available for superior fidelity.
 */
function parseHtmlTableMatrix(html: string): string[][] {
  if (!html || !/<table[\s>]/i.test(html)) return [];
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const table = doc.querySelector('table');
    if (!table) return [];
    const trs = Array.from(table.querySelectorAll('tr'));
    const rawRows: string[][] = trs.map((tr) => {
      const cells = Array.from(tr.querySelectorAll('th, td'));
      return cells.map((cell) => (cell.textContent || '').replace(/\s+/g, ' ').trim());
    });
    return normalizeMatrix(rawRows);
  } catch {
    return [];
  }
}

function matchHeaderToField(cell: string): PasteColumnField | null {
  const h = normalizeHeaderToken(cell);
  if (!h) return null;

  if (h === '#' || h === 'N' || h === 'NO' || h === 'NO.' || h === 'ITEM' || h === 'POS' || h === 'SEQ' || h === 'LINHA' || h === 'LINE') {
    return 'ignore';
  }
  if (h.includes('SUPPLIER') && (h.includes('CODE') || h.includes('COD') || h.includes('REF'))) {
    return 'supplierItemCode';
  }
  if (
    h.includes('PART') ||
    h === 'PN' ||
    h === 'P/N' ||
    h.includes('PRODUCT CODE') ||
    h.includes('CODIGO') ||
    h.includes('COD.') ||
    h === 'COD' ||
    h === 'CODE' ||
    h.includes('REF') ||
    h.includes('SKU') ||
    h.includes('N.S')
  ) {
    return 'partNumber';
  }
  if (
    h.includes('DESC') ||
    h.includes('MATERIAL') ||
    h.includes('ARTIGO') ||
    h.includes('DESIGNACAO') ||
    h.includes('NOME') ||
    h.includes('NAME') ||
    h.includes('SHORT TEXT') ||
    h.includes('DENOMIN')
  ) {
    return 'description';
  }
  if (h.includes('BRAND') || h.includes('MARCA') || h.includes('FABRICANTE') || h.includes('MAKE') || h.includes('MANUF')) {
    return 'brand';
  }
  if (h.includes('QTY') || h.includes('QTD') || h.includes('QUANT') || h.includes('Q.TY') || h === 'Q' || h.includes('CANT')) {
    return 'quantity';
  }
  if (
    h === 'UN' ||
    h === 'UM' ||
    h === 'U.M' ||
    h === 'U/M' ||
    h === 'UOM' ||
    h.includes('UNIT') ||
    h.includes('UNID') ||
    h.includes('MEDIDA')
  ) {
    return 'unit';
  }
  if (
    h.includes('PRICE') ||
    h.includes('PRECO') ||
    h.includes('VALOR') ||
    h.includes('COST') ||
    h.includes('CUSTO') ||
    h.includes('PREZZO') ||
    h.includes('PRECIO')
  ) {
    if (h.includes('TOTAL') && !h.includes('UNIT')) return 'ignore';
    return 'unitPriceMzn';
  }
  if (h.includes('CURR') || h.includes('MOEDA') || h.includes('VALUTA') || h.includes('MONEDA') || h === 'DIVISA') {
    return 'currency';
  }
  if (h.includes('OBS') || h.includes('NOTE') || h.includes('NOTA') || h.includes('REMARK') || h.includes('COMENT')) {
    return 'observations';
  }
  if (h.includes('CATEG') || h.includes('CLASS')) {
    return 'category';
  }
  if (h.includes('FLEET') || h.includes('ASSET') || h.includes('FROTA') || h.includes('EQUIP') || h.includes('MAQ')) {
    return 'fleetNo';
  }
  return null;
}

/**
 * Scan the first 35 rows of a sheet to detect where the real items header begins
 * (useful when an Excel sheet has company/RDA metadata banner rows at the top).
 */
function detectBestHeaderRow(matrix: string[][]): { startRowIndex: number; hasHeader: boolean } {
  if (matrix.length === 0) return { startRowIndex: 0, hasHeader: false };

  const scanLimit = Math.min(matrix.length, 35);
  let bestRowIdx = -1;
  let bestScore = 0;

  for (let r = 0; r < scanLimit; r++) {
    const row = matrix[r];
    const matchedFields = new Set<PasteColumnField>();
    let totalMatched = 0;
    let numericCount = 0;

    for (const cell of row) {
      const trimmed = cell.trim();
      if (!trimmed) continue;
      if (/^\d+([.,]\d+)?$/.test(trimmed)) {
        numericCount++;
      }
      const field = matchHeaderToField(trimmed);
      if (field !== null) {
        totalMatched++;
        if (field !== 'ignore') matchedFields.add(field);
      }
    }

    // Strongly reward rows matching multiple distinct column headers (Description + P/N + Qty etc.)
    const hasCoreField =
      matchedFields.has('description') ||
      matchedFields.has('partNumber') ||
      matchedFields.has('quantity');

    if (hasCoreField && totalMatched >= 2 && numericCount <= 1) {
      const score = matchedFields.size * 10 + totalMatched * 2 - (r > 0 ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestRowIdx = r;
      }
    } else if (r === 0 && matrix.length >= 2 && totalMatched === 1 && row.length <= 2 && numericCount === 0) {
      bestScore = 5;
      bestRowIdx = 0;
    }
  }

  if (bestRowIdx >= 0) {
    return { startRowIndex: bestRowIdx, hasHeader: true };
  }
  return { startRowIndex: 0, hasHeader: false };
}

function looksLikePartNumber(val: string): boolean {
  const s = val.trim();
  if (!s || s.length > 36 || s.includes('  ')) return false;
  const words = s.split(/\s+/);
  if (words.length > 2) return false;
  const hasDigit = /\d/.test(s);
  const hasAlphaOrSep = /[A-Za-z\-/_.]/.test(s);
  return hasDigit && hasAlphaOrSep && s.length >= 3;
}

function isLikelyFooterRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => normalizeHeaderToken(c)).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  if (nonEmpty.length <= 3) {
    return nonEmpty.some((txt) =>
      FOOTER_ROW_KEYWORDS.some((kw) => txt === kw || txt.startsWith(`${kw} `) || txt.startsWith(`${kw}:`))
    );
  }
  return false;
}

function autoDetectColumnMappings(matrix: string[][], hasHeader: boolean): PasteColumnField[] {
  if (matrix.length === 0) return [];
  const colCount = matrix[0].length;
  const mappings: PasteColumnField[] = new Array(colCount).fill('ignore');
  const used = new Set<PasteColumnField>();

  const assign = (colIdx: number, field: PasteColumnField) => {
    if (field === 'ignore') {
      mappings[colIdx] = 'ignore';
      return;
    }
    if (!used.has(field)) {
      mappings[colIdx] = field;
      used.add(field);
    }
  };

  if (hasHeader) {
    matrix[0].forEach((headerCell, idx) => {
      const matched = matchHeaderToField(headerCell);
      if (matched) assign(idx, matched);
    });
  }

  const dataRows = (hasHeader ? matrix.slice(1) : matrix).filter((r) => !isLikelyFooterRow(r));
  if (dataRows.length === 0) {
    if (!used.has('description') && colCount > 0) mappings[0] = 'description';
    return mappings;
  }

  const sampleRows = dataRows.slice(0, 25);

  const col0NonEmpty = sampleRows.map((r) => r[0]?.trim() || '').filter(Boolean);
  const col0IsSeqIndex =
    colCount >= 3 &&
    col0NonEmpty.length > 0 &&
    col0NonEmpty.every((v) => /^\d{1,3}$/.test(v)) &&
    (!hasHeader || matchHeaderToField(matrix[0][0]) === 'ignore' || matchHeaderToField(matrix[0][0]) === null);

  interface ColStats {
    idx: number;
    nonEmptyCount: number;
    unitRatio: number;
    currencyRatio: number;
    numericRatio: number;
    pnRatio: number;
    avgLen: number;
    avgWords: number;
  }

  const stats: ColStats[] = [];
  for (let c = 0; c < colCount; c++) {
    if (mappings[c] !== 'ignore') continue;
    if (c === 0 && col0IsSeqIndex) continue;

    const vals = sampleRows.map((r) => (r[c] || '').trim()).filter(Boolean);
    if (vals.length === 0) continue;

    let unitHits = 0;
    let currHits = 0;
    let numHits = 0;
    let pnHits = 0;
    let totalLen = 0;
    let totalWords = 0;

    for (const v of vals) {
      const up = v.toUpperCase();
      totalLen += v.length;
      totalWords += v.split(/\s+/).length;
      if (KNOWN_UNITS.has(up)) unitHits++;
      if (KNOWN_CURRENCIES.has(up)) currHits++;
      const parsed = parseLocaleNumber(v);
      if (!isNaN(parsed) && /^[\d\s.,€$A-Za-z-]*$/.test(v) && /\d/.test(v) && !/[A-Za-z]{4,}/.test(v)) {
        if (!/[A-Za-z]/.test(v.replace(/MZN|MT|EUR|USD/gi, '')) && !v.includes('-') && !v.includes('/')) {
          numHits++;
        }
      }
      if (looksLikePartNumber(v)) pnHits++;
    }

    stats.push({
      idx: c,
      nonEmptyCount: vals.length,
      unitRatio: unitHits / vals.length,
      currencyRatio: currHits / vals.length,
      numericRatio: numHits / vals.length,
      pnRatio: pnHits / vals.length,
      avgLen: totalLen / vals.length,
      avgWords: totalWords / vals.length,
    });
  }

  for (const st of stats) {
    if (!used.has('currency') && st.currencyRatio >= 0.6) assign(st.idx, 'currency');
  }
  for (const st of stats) {
    if (mappings[st.idx] === 'ignore' && !used.has('unit') && st.unitRatio >= 0.5) assign(st.idx, 'unit');
  }
  if (!used.has('description')) {
    const textCandidates = stats
      .filter((st) => mappings[st.idx] === 'ignore' && st.numericRatio < 0.6)
      .sort((a, b) => b.avgWords * 10 + b.avgLen - (a.avgWords * 10 + a.avgLen));
    if (textCandidates.length > 0) assign(textCandidates[0].idx, 'description');
  }
  if (!used.has('partNumber')) {
    const pnCandidate = stats
      .filter((st) => mappings[st.idx] === 'ignore' && st.numericRatio < 0.8 && st.pnRatio >= 0.4)
      .sort((a, b) => b.pnRatio - a.pnRatio)[0];
    if (pnCandidate) assign(pnCandidate.idx, 'partNumber');
  }
  const numCols = stats.filter((st) => mappings[st.idx] === 'ignore' && st.numericRatio >= 0.6);
  for (const st of numCols) {
    if (!used.has('quantity')) assign(st.idx, 'quantity');
    else if (!used.has('unitPriceMzn')) assign(st.idx, 'unitPriceMzn');
  }
  const remaining = stats.filter((st) => mappings[st.idx] === 'ignore');
  for (const st of remaining) {
    if (!used.has('partNumber')) assign(st.idx, 'partNumber');
    else if (!used.has('brand') && st.avgWords <= 2.2) assign(st.idx, 'brand');
    else if (!used.has('observations')) assign(st.idx, 'observations');
  }

  if (!used.has('description') && colCount > 0) {
    const fallbackIdx = col0IsSeqIndex && colCount > 1 ? 1 : 0;
    mappings[fallbackIdx] = 'description';
  }

  return mappings;
}

function normalizeCurrency(val: string): 'MZN' | 'EUR' | 'USD' {
  const up = String(val || '').trim().toUpperCase();
  if (up === 'EUR' || up === '€' || up.includes('EURO')) return 'EUR';
  if (up === 'USD' || up === '$' || up === 'US$' || up.includes('DOLAR') || up.includes('DOLLAR')) return 'USD';
  return 'MZN';
}

function buildRowsFromMatrix(
  matrix: string[][],
  mappings: PasteColumnField[],
  hasHeader: boolean,
  defaultFleetNo: string
): RdaPasteItemRow[] {
  const dataRows = (hasHeader ? matrix.slice(1) : matrix).filter((r) => !isLikelyFooterRow(r));
  const ts = Date.now();

  return dataRows
    .map((cells, rowIdx) => {
      let description = '';
      let partNumber = '';
      let brand = '';
      let quantity: number | string = 1;
      let unit = 'UN';
      let unitPriceMzn: number | string = '';
      let currency: 'MZN' | 'EUR' | 'USD' = 'MZN';
      let observations = '';
      let supplierItemCode = '';
      let category = 'CONSUMABLES & GENERAL PARTS';
      let fleetNo = defaultFleetNo;

      mappings.forEach((field, colIdx) => {
        const val = (cells[colIdx] || '').trim();
        if (!val || field === 'ignore') return;

        switch (field) {
          case 'description':
            description = description ? `${description} ${val}` : val;
            break;
          case 'partNumber':
            partNumber = partNumber ? `${partNumber} / ${val}` : val;
            break;
          case 'brand':
            brand = val;
            break;
          case 'quantity': {
            const parsed = parseLocaleNumber(val);
            if (!isNaN(parsed) && parsed > 0) quantity = parsed;
            break;
          }
          case 'unit':
            unit = val.toUpperCase().slice(0, 12);
            break;
          case 'unitPriceMzn': {
            const parsed = parseLocaleNumber(val);
            if (!isNaN(parsed) && parsed >= 0) unitPriceMzn = parsed;
            if (val.includes('€') || /EUR/i.test(val)) currency = 'EUR';
            else if (val.includes('$') || /USD/i.test(val)) currency = 'USD';
            break;
          }
          case 'currency':
            currency = normalizeCurrency(val);
            break;
          case 'observations':
            observations = observations ? `${observations} - ${val}` : val;
            break;
          case 'supplierItemCode':
            supplierItemCode = val;
            break;
          case 'category':
            category = val.toUpperCase();
            break;
          case 'fleetNo':
            fleetNo = val;
            break;
        }
      });

      return {
        id: `item-paste-${ts}-${rowIdx}-${Math.random().toString(36).substring(2, 6)}`,
        description,
        partNumber,
        supplierItemCode,
        brand,
        category,
        fleetNo,
        quantity,
        qtyToStock: 0,
        unit: unit || 'UN',
        unitPriceMzn,
        unitPriceEur: '',
        currency,
        observations,
      };
    })
    .filter((r) => r.description.trim() !== '' || r.partNumber.trim() !== '');
}

function getColumnLetter(idx: number): string {
  let letter = '';
  let n = idx;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

export function isSupportedSpreadsheetFile(file: File): boolean {
  const name = (file.name || '').toLowerCase();
  return (
    name.endsWith('.xlsx') ||
    name.endsWith('.xls') ||
    name.endsWith('.xlsm') ||
    name.endsWith('.xlsb') ||
    name.endsWith('.csv') ||
    name.endsWith('.ods') ||
    name.endsWith('.tsv') ||
    file.type.includes('spreadsheet') ||
    file.type.includes('excel') ||
    file.type === 'text/csv'
  );
}

async function parseExcelFileToWorkbook(file: File): Promise<LoadedWorkbookData> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', raw: false });
  const sheets: Record<string, string[][]> = {};
  const validSheetNames: string[] = [];

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const aoa = XLSX.utils.sheet_to_json<any[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
      raw: false,
    });
    const cleaned = normalizeMatrix(
      aoa.map((row) => (Array.isArray(row) ? row.map((v) => String(v ?? '')) : []))
    );
    if (cleaned.length > 0) {
      sheets[name] = cleaned;
      validSheetNames.push(name);
    }
  }

  return {
    fileName: file.name,
    sheetNames: validSheetNames,
    sheets,
  };
}

function pickBestInitialSheet(wb: LoadedWorkbookData): string {
  if (wb.sheetNames.length <= 1) return wb.sheetNames[0] || '';
  // Prefer sheets named RDA / ITEMS / MATERIAIS / LISTA, or the one with strongest header detection
  const priorityNames = ['RDA', 'ITEMS', 'ITENS', 'MATERIAIS', 'MATERIALS', 'LISTA', 'LIST'];
  for (const preferred of priorityNames) {
    const found = wb.sheetNames.find((s) => s.toUpperCase().includes(preferred));
    if (found && wb.sheets[found]?.length > 0) return found;
  }
  let bestSheet = wb.sheetNames[0];
  let bestRowCount = 0;
  for (const name of wb.sheetNames) {
    const rows = wb.sheets[name] || [];
    const { hasHeader } = detectBestHeaderRow(rows);
    const score = rows.length + (hasHeader ? 1000 : 0);
    if (score > bestRowCount) {
      bestRowCount = score;
      bestSheet = name;
    }
  }
  return bestSheet;
}

export const ExcelPasteRdaModal: React.FC<ExcelPasteRdaModalProps> = ({
  isOpen,
  onClose,
  onApply,
  initialRawText = '',
  initialFile = null,
  defaultFleetNo = '',
  commonUnits,
}) => {
  const { t } = useLanguage();
  const [rawText, setRawText] = useState(initialRawText);
  const [fullMatrix, setFullMatrix] = useState<string[][]>([]);
  const [startRowIndex, setStartRowIndex] = useState<number>(0);
  const [loadedWorkbook, setLoadedWorkbook] = useState<LoadedWorkbookData | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [isReadingFile, setIsReadingFile] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const [pasteMode, setPasteMode] = useState<'append' | 'replace'>('append');
  const [hasHeader, setHasHeader] = useState(false);
  const [columnMappings, setColumnMappings] = useState<PasteColumnField[]>([]);
  const [draftRows, setDraftRows] = useState<RdaPasteItemRow[]>([]);
  const [isRawBoxExpanded, setIsRawBoxExpanded] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Active slice of the matrix starting from startRowIndex
  const activeMatrix = useMemo(() => {
    if (fullMatrix.length === 0) return [];
    const safeStart = Math.max(0, Math.min(startRowIndex, fullMatrix.length - 1));
    return normalizeMatrix(fullMatrix.slice(safeStart));
  }, [fullMatrix, startRowIndex]);

  const colCount = activeMatrix[0]?.length || 0;

  const applyNewMatrix = (matrixData: string[][], collapseRaw: boolean) => {
    setFullMatrix(matrixData);
    if (matrixData.length === 0) {
      setStartRowIndex(0);
      setHasHeader(false);
      setColumnMappings([]);
      setDraftRows([]);
      return;
    }
    const { startRowIndex: bestStart, hasHeader: detectedHeader } = detectBestHeaderRow(matrixData);
    const sliced = normalizeMatrix(matrixData.slice(bestStart));
    const detectedMaps = autoDetectColumnMappings(sliced, detectedHeader);
    setStartRowIndex(bestStart);
    setHasHeader(detectedHeader);
    setColumnMappings(detectedMaps);
    setDraftRows(buildRowsFromMatrix(sliced, detectedMaps, detectedHeader, defaultFleetNo));
    if (collapseRaw) {
      setIsRawBoxExpanded(false);
    }
  };

  const handleLoadExcelFile = async (file: File) => {
    setStatusError(null);
    if (!isSupportedSpreadsheetFile(file)) {
      setStatusError(t('ops.excelInvalidFileType'));
      return;
    }
    setIsReadingFile(true);
    try {
      const wbData = await parseExcelFileToWorkbook(file);
      if (wbData.sheetNames.length === 0) {
        setStatusError(t('ops.excelEmptyWorkbookError'));
        return;
      }
      const bestSheet = pickBestInitialSheet(wbData);
      setLoadedWorkbook(wbData);
      setSelectedSheet(bestSheet);
      setRawText('');
      applyNewMatrix(wbData.sheets[bestSheet] || [], true);
    } catch {
      setStatusError(t('ops.excelFileReadError'));
    } finally {
      setIsReadingFile(false);
    }
  };

  // Sync on modal open
  useEffect(() => {
    if (!isOpen) return;
    setStatusError(null);
    setIsDraggingFile(false);

    if (initialFile) {
      handleLoadExcelFile(initialFile);
      return;
    }

    if (initialRawText && initialRawText.trim()) {
      setLoadedWorkbook(null);
      setSelectedSheet('');
      setRawText(initialRawText);
      const parsed = parseClipboardMatrix(initialRawText);
      applyNewMatrix(parsed, true);
    } else {
      setLoadedWorkbook(null);
      setSelectedSheet('');
      setRawText('');
      setFullMatrix([]);
      setStartRowIndex(0);
      setHasHeader(false);
      setColumnMappings([]);
      setDraftRows([]);
      setIsRawBoxExpanded(true);
      setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [isOpen, initialRawText, initialFile, defaultFleetNo]);

  const handleSheetChange = (nextSheet: string) => {
    if (!loadedWorkbook || !loadedWorkbook.sheets[nextSheet]) return;
    setSelectedSheet(nextSheet);
    applyNewMatrix(loadedWorkbook.sheets[nextSheet], true);
  };

  const handleStartRowChange = (nextStartRow1Based: number) => {
    if (fullMatrix.length === 0) return;
    const idx = Math.max(0, Math.min(nextStartRow1Based - 1, fullMatrix.length - 1));
    setStartRowIndex(idx);
    const sliced = normalizeMatrix(fullMatrix.slice(idx));
    const detectedHeader = sliced.length >= 2 && detectBestHeaderRow(sliced).startRowIndex === 0 && detectBestHeaderRow(sliced).hasHeader;
    const detectedMaps = autoDetectColumnMappings(sliced, detectedHeader);
    setHasHeader(detectedHeader);
    setColumnMappings(detectedMaps);
    setDraftRows(buildRowsFromMatrix(sliced, detectedMaps, detectedHeader, defaultFleetNo));
  };

  const handleRawTextChange = (nextText: string) => {
    setLoadedWorkbook(null);
    setSelectedSheet('');
    setRawText(nextText);
    setStatusError(null);
    const parsed = parseClipboardMatrix(nextText);
    applyNewMatrix(parsed, parsed.length > 0);
  };

  const handleToggleHeader = (nextHasHeader: boolean) => {
    setHasHeader(nextHasHeader);
    const detectedMaps = autoDetectColumnMappings(activeMatrix, nextHasHeader);
    setColumnMappings(detectedMaps);
    setDraftRows(buildRowsFromMatrix(activeMatrix, detectedMaps, nextHasHeader, defaultFleetNo));
  };

  const handleColumnMappingChange = (colIdx: number, nextField: PasteColumnField) => {
    const nextMappings = [...columnMappings];
    nextMappings[colIdx] = nextField;
    setColumnMappings(nextMappings);
    setDraftRows(buildRowsFromMatrix(activeMatrix, nextMappings, hasHeader, defaultFleetNo));
  };

  const applyPreset = (preset: 'auto' | 'desc_pn' | 'pn_desc' | 'idx_desc_pn') => {
    if (activeMatrix.length === 0) return;
    let nextMaps: PasteColumnField[] = new Array(colCount).fill('ignore');
    if (preset === 'auto') {
      nextMaps = autoDetectColumnMappings(activeMatrix, hasHeader);
    } else if (preset === 'desc_pn') {
      const order: PasteColumnField[] = ['description', 'partNumber', 'quantity', 'unit', 'unitPriceMzn', 'observations'];
      order.forEach((f, i) => {
        if (i < colCount) nextMaps[i] = f;
      });
    } else if (preset === 'pn_desc') {
      const order: PasteColumnField[] = ['partNumber', 'description', 'quantity', 'unit', 'unitPriceMzn', 'observations'];
      order.forEach((f, i) => {
        if (i < colCount) nextMaps[i] = f;
      });
    } else if (preset === 'idx_desc_pn') {
      const order: PasteColumnField[] = ['ignore', 'description', 'partNumber', 'brand', 'quantity', 'unit', 'unitPriceMzn', 'observations'];
      order.forEach((f, i) => {
        if (i < colCount) nextMaps[i] = f;
      });
    }
    setColumnMappings(nextMaps);
    setDraftRows(buildRowsFromMatrix(activeMatrix, nextMaps, hasHeader, defaultFleetNo));
  };

  const handleReadClipboard = async () => {
    setStatusError(null);
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) {
        setStatusError(t('ops.excelPasteClipboardBlocked'));
        setIsRawBoxExpanded(true);
        textareaRef.current?.focus();
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText || !clipText.trim()) {
        setStatusError(t('ops.excelPasteClipboardEmpty'));
        return;
      }
      handleRawTextChange(clipText);
    } catch {
      setStatusError(t('ops.excelPasteClipboardBlocked'));
      setIsRawBoxExpanded(true);
      textareaRef.current?.focus();
    }
  };

  const handleDownloadSampleExcel = () => {
    const sampleRows = [
      ['Description', 'Part Number', 'Brand', 'Qty', 'U.M', 'Unit Price', 'Currency', 'Observations'],
      ['ENGINE OIL FILTER LF16015', 'LF16015', 'FLEETGUARD', 4, 'UN', 1500, 'MZN', 'Preventive maintenance'],
      ['BRAKE PAD SET FRONT', 'PT-9988', 'BOSCH', 2, 'SET', 4200, 'MZN', 'Urgent'],
      ['HYDRAULIC HOSE 3/4"', 'HH-34-200', 'PARKER', 6, 'M', 850, 'MZN', ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sampleRows);
    ws['!cols'] = [
      { wch: 30 },
      { wch: 16 },
      { wch: 14 },
      { wch: 8 },
      { wch: 8 },
      { wch: 12 },
      { wch: 10 },
      { wch: 24 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'RDA_ITEMS');
    XLSX.writeFile(wb, 'RDA_Items_Template.xlsx');
  };

  const handleUpdateDraftRow = (id: string, field: keyof RdaPasteItemRow, value: any) => {
    setDraftRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleRemoveDraftRow = (id: string) => {
    setDraftRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleDuplicateDraftRow = (row: RdaPasteItemRow) => {
    const copy: RdaPasteItemRow = {
      ...row,
      id: `item-paste-dup-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    setDraftRows((prev) => {
      const idx = prev.findIndex((r) => r.id === row.id);
      if (idx === -1) return [...prev, copy];
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  };

  const handleAddEmptyDraftRow = () => {
    setDraftRows((prev) => [
      ...prev,
      {
        id: `item-paste-new-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        description: '',
        partNumber: '',
        supplierItemCode: '',
        brand: '',
        category: 'CONSUMABLES & GENERAL PARTS',
        fleetNo: defaultFleetNo,
        quantity: 1,
        qtyToStock: 0,
        unit: 'UN',
        unitPriceMzn: '',
        unitPriceEur: '',
        currency: 'MZN',
        observations: '',
      },
    ]);
  };

  const handleClearAll = () => {
    setLoadedWorkbook(null);
    setSelectedSheet('');
    setRawText('');
    setFullMatrix([]);
    setStartRowIndex(0);
    setColumnMappings([]);
    setDraftRows([]);
    setHasHeader(false);
    setStatusError(null);
    setIsRawBoxExpanded(true);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const validDraftRows = useMemo(
    () => draftRows.filter((r) => r.description.trim() !== '' || r.partNumber.trim() !== ''),
    [draftRows]
  );

  const missingDescCount = useMemo(
    () => validDraftRows.filter((r) => r.description.trim() === '').length,
    [validDraftRows]
  );

  const totalQty = useMemo(
    () => validDraftRows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0),
    [validDraftRows]
  );

  const fieldOptions: Array<{ value: PasteColumnField; label: string }> = [
    { value: 'description', label: t('ops.excelColDescription') },
    { value: 'partNumber', label: t('ops.excelColPartNumber') },
    { value: 'brand', label: t('ops.excelColBrand') },
    { value: 'quantity', label: t('ops.excelColQuantity') },
    { value: 'unit', label: t('ops.excelColUnit') },
    { value: 'unitPriceMzn', label: t('ops.excelColUnitPrice') },
    { value: 'currency', label: t('ops.excelColCurrency') },
    { value: 'observations', label: t('ops.excelColObservations') },
    { value: 'supplierItemCode', label: t('ops.excelColSupplierCode') },
    { value: 'category', label: t('ops.excelColCategory') },
    { value: 'fleetNo', label: t('ops.excelColFleetAsset') },
    { value: 'ignore', label: t('ops.excelColIgnore') },
  ];

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/75 backdrop-blur-xs animate-in fade-in duration-150"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const droppedFile = e.dataTransfer?.files?.[0];
        if (droppedFile) {
          handleLoadExcelFile(droppedFile);
        }
      }}
      onPaste={(e) => {
        // 1. Check if the user copied an actual Excel file in Explorer/Finder and pressed Ctrl+V
        const pastedFile = e.clipboardData?.files?.[0];
        if (pastedFile && isSupportedSpreadsheetFile(pastedFile)) {
          e.preventDefault();
          handleLoadExcelFile(pastedFile);
          return;
        }

        // 2. If inside a table cell input/select, let normal editing happen
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) {
          return;
        }

        // 3. Check HTML table from Excel clipboard (better fidelity for multi-line cells)
        const htmlClip = e.clipboardData?.getData('text/html') || '';
        const textClip = e.clipboardData?.getData('text/plain') || '';

        if (target && target.tagName === 'TEXTAREA') {
          // If Excel HTML table exists AND plain text has tabs, parse via HTML for cleaner cells
          if (htmlClip && /<table[\s>]/i.test(htmlClip)) {
            const htmlMatrix = parseHtmlTableMatrix(htmlClip);
            if (htmlMatrix.length > 0 && htmlMatrix[0].length >= 2) {
              e.preventDefault();
              setLoadedWorkbook(null);
              setSelectedSheet('');
              setRawText(textClip || htmlMatrix.map((r) => r.join('\t')).join('\n'));
              applyNewMatrix(htmlMatrix, true);
              return;
            }
          }
          return;
        }

        if (htmlClip && /<table[\s>]/i.test(htmlClip)) {
          const htmlMatrix = parseHtmlTableMatrix(htmlClip);
          if (htmlMatrix.length > 0) {
            e.preventDefault();
            setLoadedWorkbook(null);
            setSelectedSheet('');
            setRawText(textClip || htmlMatrix.map((r) => r.join('\t')).join('\n'));
            applyNewMatrix(htmlMatrix, true);
            return;
          }
        }

        if (textClip.trim()) {
          e.preventDefault();
          handleRawTextChange(textClip);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.xlsm,.xlsb,.csv,.ods,.tsv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleLoadExcelFile(f);
        }}
        className="hidden"
      />

      <div
        className={`bg-white dark:bg-slate-900 rounded-3xl max-w-6xl w-full shadow-2xl border-2 flex flex-col max-h-[92vh] overflow-hidden transition ${
          isDraggingFile
            ? 'border-emerald-500 ring-4 ring-emerald-500/20'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 dark:text-white truncate">
                {t('ops.excelImportModalTitle')}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {t('ops.excelImportModalSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isReadingFile}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t('ops.excelSelectFileBtn')}</span>
            </button>

            <button
              type="button"
              onClick={handleReadClipboard}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>{t('ops.excelPasteFromClipboard')}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadSampleExcel}
              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              title={t('ops.excelDownloadSampleTooltip')}
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden md:inline">{t('ops.excelDownloadSampleBtn')}</span>
            </button>

            {(rawText.trim() || loadedWorkbook) && (
              <button
                type="button"
                onClick={handleClearAll}
                className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer"
                title={t('common.clear')}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('common.clear')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Stock Protection Notice */}
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 text-[11.5px] text-emerald-900 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{t('ops.excelPasteNoAutoStockNotice')}</span>
          </div>

          {statusError && (
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{statusError}</span>
            </div>
          )}

          {/* Loaded Excel File Bar (with Sheet Selector & Start Row Selector) */}
          {loadedWorkbook && (
            <div className="rounded-2xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/25 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black text-emerald-950 dark:text-emerald-100 truncate">
                      {loadedWorkbook.fileName}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-200/80 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-200">
                      {activeMatrix.length} × {colCount}
                    </span>
                  </div>
                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    {t('ops.excelFileLoadedHint')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {loadedWorkbook.sheetNames.length > 1 && (
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {t('ops.excelSheetLabel')}
                    </label>
                    <select
                      value={selectedSheet}
                      onChange={(e) => handleSheetChange(e.target.value)}
                      className="px-2.5 py-1 text-xs font-bold bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                    >
                      {loadedWorkbook.sheetNames.map((name) => (
                        <option key={name} value={name}>
                          {name} ({loadedWorkbook.sheets[name]?.length || 0})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {fullMatrix.length > 1 && (
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {t('ops.excelStartRowLabel')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={fullMatrix.length}
                      value={startRowIndex + 1}
                      onChange={(e) => handleStartRowChange(Math.max(1, Number(e.target.value) || 1))}
                      className="w-16 px-2 py-1 text-xs font-mono font-bold text-center bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-slate-800 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 transition cursor-pointer"
                >
                  {t('ops.excelReplaceFileBtn')}
                </button>
              </div>
            </div>
          )}

          {/* Dual Input Zone: Drag & Drop Excel File + Paste Cells/Text */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden">
            <button
              type="button"
              onClick={() => setIsRawBoxExpanded((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                <FileUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{t('ops.excelUploadOrPasteZoneTitle')}</span>
                {activeMatrix.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                    {activeMatrix.length} × {colCount}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <span>{isRawBoxExpanded ? t('ops.excelHideRawArea') : t('ops.excelShowRawArea')}</span>
                {isRawBoxExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {isRawBoxExpanded && (
              <div className="px-4 pb-4 pt-3 border-t border-slate-200/70 dark:border-slate-700/60 grid grid-cols-1 lg:grid-cols-12 gap-3">
                {/* Left: Drag & Drop Excel File Box */}
                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`lg:col-span-5 rounded-2xl border-2 border-dashed p-4 flex flex-col items-center justify-center text-center gap-2 cursor-pointer transition ${
                    isDraggingFile
                      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/60 hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20'
                  }`}
                >
                  <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Upload className={`w-5 h-5 ${isReadingFile ? 'animate-bounce' : ''}`} />
                  </div>
                  <div className="space-y-0.5">
                    <p className="text-xs font-black text-slate-800 dark:text-white">
                      {isReadingFile ? t('ops.excelReadingFileDots') : t('ops.excelDropFileTitle')}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('ops.excelDropFileSubtitle')}
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                    .xlsx · .xls · .csv · .ods
                  </span>
                </div>

                {/* Right: Paste Cells from Excel Textarea */}
                <div className="lg:col-span-7 flex flex-col gap-1.5">
                  <textarea
                    ref={textareaRef}
                    value={rawText}
                    onChange={(e) => handleRawTextChange(e.target.value)}
                    placeholder={t('ops.excelPastePlaceholder')}
                    rows={5}
                    className="w-full flex-1 px-3.5 py-2.5 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-2xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 outline-none"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('ops.excelPasteTip')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Column Mapping Bar */}
          {colCount > 0 && (
            <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {t('ops.excelColumnMappingTitle')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer bg-white dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                    <input
                      type="checkbox"
                      checked={hasHeader}
                      onChange={(e) => handleToggleHeader(e.target.checked)}
                      className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span>{t('ops.excelFirstRowIsHeader')}</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => applyPreset('auto')}
                      className="px-2 py-1 text-[10.5px] font-bold rounded-lg bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition cursor-pointer"
                    >
                      {t('ops.excelPresetAuto')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('desc_pn')}
                      className="px-2 py-1 text-[10.5px] font-semibold rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                    >
                      {t('ops.excelPresetDescPn')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyPreset('pn_desc')}
                      className="px-2 py-1 text-[10.5px] font-semibold rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                    >
                      {t('ops.excelPresetPnDesc')}
                    </button>
                    {colCount >= 4 && (
                      <button
                        type="button"
                        onClick={() => applyPreset('idx_desc_pn')}
                        className="px-2 py-1 text-[10.5px] font-semibold rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                      >
                        {t('ops.excelPresetIdxDescPn')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                {Array.from({ length: colCount }).map((_, cIdx) => {
                  const headerSample = hasHeader ? activeMatrix[0]?.[cIdx] : '';
                  const dataSample = (hasHeader ? activeMatrix[1]?.[cIdx] : activeMatrix[0]?.[cIdx]) || '';
                  const currentMap = columnMappings[cIdx] || 'ignore';
                  return (
                    <div
                      key={`col-map-${cIdx}`}
                      className={`p-2 rounded-xl border text-[11px] space-y-1 transition ${
                        currentMap === 'ignore'
                          ? 'bg-slate-100/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-75'
                          : 'bg-white dark:bg-slate-900 border-blue-200 dark:border-blue-800/80 shadow-2xs'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-black text-blue-700 dark:text-blue-400">
                          {t('ops.excelColPrefix')} {getColumnLetter(cIdx)}
                        </span>
                        {headerSample && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[110px]" title={headerSample}>
                            {headerSample}
                          </span>
                        )}
                      </div>
                      <select
                        value={currentMap}
                        onChange={(e) => handleColumnMappingChange(cIdx, e.target.value as PasteColumnField)}
                        className="w-full px-1.5 py-1 text-[11px] font-bold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                      >
                        {fieldOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <div
                        className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate"
                        title={dataSample}
                      >
                        {dataSample || '--'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Editable Preview Table */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('ops.excelPreviewTableTitle')}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {validDraftRows.length} {validDraftRows.length === 1 ? t('ops.item') : t('ops.items')}
                </span>
                {missingDescCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                    {t('ops.excelMissingDescWarning', { count: missingDescCount })}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddEmptyDraftRow}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-600" />
                <span>{t('ops.addRow')}</span>
              </button>
            </div>

            <datalist id="excel-paste-units-datalist">
              {commonUnits.map((u, idx) => (
                <option key={`paste-u-${u}-${idx}`} value={u} />
              ))}
            </datalist>

            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden bg-white dark:bg-slate-950/60">
              {draftRows.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2">
                  <FileSpreadsheet className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    {t('ops.excelEmptyTableTitle')}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {t('ops.excelEmptyTableSubtitle')}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[38vh]">
                  <table className="w-full text-left border-collapse text-[11px] min-w-[920px]">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-10 text-[9.5px] font-bold uppercase tracking-wider">
                        <th className="p-2 text-center w-8">#</th>
                        <th className="p-2 min-w-[230px]">{t('ops.excelColDescription')} *</th>
                        <th className="p-2 min-w-[130px]">{t('ops.excelColPartNumber')}</th>
                        <th className="p-2 min-w-[100px]">{t('ops.excelColBrand')}</th>
                        <th className="p-2 text-center w-20">{t('ops.excelColQuantity')} *</th>
                        <th className="p-2 text-center w-16">{t('ops.excelColUnit')}</th>
                        <th className="p-2 text-right w-24">{t('ops.excelColUnitPrice')}</th>
                        <th className="p-2 text-center w-20">{t('ops.excelColCurrency')}</th>
                        <th className="p-2 min-w-[140px]">{t('ops.excelColObservations')}</th>
                        <th className="p-2 text-center w-16">{t('table.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {draftRows.map((row, idx) => {
                        const isMissingDesc = row.description.trim() === '';
                        return (
                          <tr
                            key={row.id}
                            className={`transition ${
                              isMissingDesc
                                ? 'bg-amber-50/60 dark:bg-amber-950/20'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="p-1.5 text-center font-mono text-[10px] font-bold text-slate-500">
                              {idx + 1}
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={row.description}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'description', e.target.value)}
                                placeholder={t('b5.phEngineOilFilter')}
                                className={`w-full px-2 py-1 text-[11px] font-semibold rounded-lg border outline-none uppercase ${
                                  isMissingDesc
                                    ? 'border-amber-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:border-amber-500'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:border-emerald-500'
                                }`}
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={row.partNumber}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'partNumber', e.target.value)}
                                placeholder="Ex: 1R-0716"
                                className="w-full px-2 py-1 text-[11px] font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:border-emerald-500 outline-none uppercase"
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={row.brand}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'brand', e.target.value)}
                                placeholder="CAT"
                                className="w-full px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-emerald-500 outline-none"
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={row.quantity}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'quantity', e.target.value)}
                                className="w-full px-1.5 py-1 text-center font-mono font-black text-[11px] rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 focus:border-emerald-500 outline-none"
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                list="excel-paste-units-datalist"
                                value={row.unit}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'unit', e.target.value.toUpperCase())}
                                className="w-full px-1 py-1 text-center font-bold text-[10.5px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:border-emerald-500 outline-none uppercase"
                              />
                            </td>
                            <td className="p-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={row.unitPriceMzn}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'unitPriceMzn', e.target.value)}
                                placeholder="0.00"
                                className="w-full px-2 py-1 text-right font-mono font-bold text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:border-emerald-500 outline-none"
                              />
                            </td>
                            <td className="p-1">
                              <select
                                value={row.currency}
                                onChange={(e) =>
                                  handleUpdateDraftRow(row.id, 'currency', e.target.value as 'MZN' | 'EUR' | 'USD')
                                }
                                className="w-full px-1 py-1 text-center font-bold text-[10.5px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 outline-none cursor-pointer"
                              >
                                <option value="MZN">MZN</option>
                                <option value="EUR">EUR</option>
                                <option value="USD">USD</option>
                              </select>
                            </td>
                            <td className="p-1">
                              <input
                                type="text"
                                value={row.observations}
                                onChange={(e) => handleUpdateDraftRow(row.id, 'observations', e.target.value)}
                                className="w-full px-2 py-1 text-[10.5px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 focus:border-emerald-500 outline-none"
                              />
                            </td>
                            <td className="p-1 text-center">
                              <div className="flex items-center justify-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateDraftRow(row)}
                                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                                  title={t('ops.duplicateRow')}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDraftRow(row.id)}
                                  className="p-1 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer"
                                  title={t('ops.removeRow')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('ops.insertModeColon')}
            </span>
            <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="radio"
                name="excelPasteMode"
                value="append"
                checked={pasteMode === 'append'}
                onChange={() => setPasteMode('append')}
                className="text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span>{t('ops.appendToExistingRows')}</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="radio"
                name="excelPasteMode"
                value="replace"
                checked={pasteMode === 'replace'}
                onChange={() => setPasteMode('replace')}
                className="text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span>{t('ops.replaceAllRows')}</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            {validDraftRows.length > 0 && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 hidden md:inline">
                {t('ops.excelSummaryTotalQty', { count: validDraftRows.length, qty: totalQty })}
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => {
                if (validDraftRows.length === 0) return;
                onApply(validDraftRows, pasteMode);
                onClose();
              }}
              disabled={validDraftRows.length === 0}
              className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed rounded-xl shadow-md hover:shadow-lg transition cursor-pointer flex items-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>
                {validDraftRows.length > 0
                  ? t('ops.excelInsertCountItems', { count: validDraftRows.length })
                  : t('ops.processAndInsert')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
