import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  TrackingManagerRecord,
  buildOverrideRowKey,
  getTrackingConfigValue,
  upsertOverride,
} from './rdaTrackingDb.ts';

export interface RdaTrackingRow {
  rowKey: string;
  rowNumber: number;
  rdaDate: string;          // Col A: RDA DATE
  rdaNo: string;            // Col B: Nº RDA
  requestor: string;        // Col C: REQUESTOR
  poNo: string;             // Col D: PO Nº
  poDate: string;           // Col E: PO DATE
  project: string;          // Col F: PROJECT
  daysWaitingPo: number;    // Col G: DAYS OF WAITING PO (calculated / read-only)
  assetNo: string;          // Col H: ASSET Nº
  supplierAprov: string;    // Col I: SUPPLIER APROV
  prevEntrega: string;      // Col J: PREV ENTREGA
  entradaMaputo: string;    // Col K: ENTRADA W.H MAPUTO (writable)
  entradaItaly: string;     // Col L: ENTRADA W.H ITALY (writable)
  entradaPemba: string;     // Col M: ENTRADA W.H PEMBA (writable)
  prevVencida: number;      // Col N: PREV VENCIDA (calculated / read-only)
  status: string;           // Col O: STATUS (writable)
  // Optional descriptive context from RDA sheet when available
  description?: string;
  partNumber?: string;
  qtdRequested?: number | string;
  unitM?: string;
  warehouseId?: string;
}

export interface RdaTrackingGroup {
  rdaNo: string;
  rdaDate: string;
  requestor: string;
  poNo: string;
  poNumbers: string[];
  poDate: string;
  project: string;
  daysWaitingPo: number;
  assetNo: string;
  supplierAprov: string;
  prevEntrega: string;
  entradaMaputo: string;
  entradaItaly: string;
  entradaPemba: string;
  prevVencida: number;
  status: string;
  isOverdue: boolean;
  isHighWaitingPo: boolean;
  itemCount: number;
  items: RdaTrackingRow[];
}

export interface TrackingDataResult {
  rows: RdaTrackingRow[];
  source: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT_RASTREIO' | 'SHEETS_RDA_SYNC';
  sheetName: string;
  fetchedAt: string;
  availableStatuses: string[];
  warning?: string;
}

export interface TrackingUpdatePayload {
  rdaNo: string;
  poNo?: string;
  rowNumber?: number | null;
  applyToAllItems: boolean;
  status?: string;
  entradaMaputo?: string;
  entradaItaly?: string;
  entradaPemba?: string;
}

const CORE_STATUS_OPTIONS = [
  'PENDING',
  'M.PEDENTE',
  'APROVADO',
  'SER.PROV',
  'STANDBY',
  'IN TRANSIT',
  'RECEIVED',
  'CANCELED',
];

// Simple short-lived in-memory cache (15s) to keep filtering instant while allowing forced refresh
let cachedFetch: { result: TrackingDataResult; expiresAt: number } | null = null;

export function invalidateTrackingSheetCache(): void {
  cachedFetch = null;
}

// =========================================================================
// Date & Number Parsing Utilities (read-only formatting & display helpers)
// =========================================================================

export function formatSheetDateDisplay(raw: any): string {
  if (raw === undefined || raw === null) return '';
  const str = String(raw).trim();
  if (!str || str === '-' || str === '--' || str === 'N/A' || str === '0') return '';

  // Already DD/MM/YYYY
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) return str;

  // D/M/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    const [d, m, y] = str.split('/');
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }

  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(str)) {
    const [y, m, d] = str.slice(0, 10).split('-');
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }

  // Portuguese/English short month: 09-set.-25 or 10-sep-2025
  const monthMap: Record<string, string> = {
    jan: '01', fev: '02', feb: '02', mar: '03', abr: '04', apr: '04',
    mai: '05', may: '05', jun: '06', jul: '07', ago: '08', aug: '08',
    set: '09', sep: '09', out: '10', oct: '10', nov: '11', dez: '12', dec: '12',
  };
  const mText = str.match(/^(\d{1,2})[\s\-_./]+([a-zA-Z]{3,4})\.?[\s\-_./]+(\d{2,4})$/i);
  if (mText) {
    const day = mText[1].padStart(2, '0');
    const mon = monthMap[mText[2].toLowerCase().slice(0, 3)] || '01';
    let yr = mText[3];
    if (yr.length === 2) yr = Number(yr) > 50 ? `19${yr}` : `20${yr}`;
    return `${day}/${mon}/${yr}`;
  }

  // Excel serial number
  if (typeof raw === 'number' && raw > 20000 && raw < 90000) {
    const epoch = Date.UTC(1899, 11, 30);
    const d = new Date(epoch + raw * 86400000);
    return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  }

  return str;
}

export function parseDateToMs(raw: string): number | null {
  if (!raw) return null;
  const formatted = formatSheetDateDisplay(raw);
  const m = formatted.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return isNaN(d.getTime()) ? null : d.getTime();
}

function parseNumericCell(raw: any): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const s = String(raw).trim().replace(',', '.');
  if (!s || s === '-' || s === 'N/A') return null;
  const match = s.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const n = Number(match[0]);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function computeDaysBetween(startStr: string, endStr?: string): number {
  const startMs = parseDateToMs(startStr);
  if (!startMs) return 0;
  const endMs = endStr ? parseDateToMs(endStr) : null;
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = endMs ?? todayMs;
  return Math.max(0, Math.floor((target - startMs) / 86400000));
}

function isReceivedStatus(status: string): boolean {
  const st = String(status || '').trim().toUpperCase();
  return (
    st === 'RECEIVED' ||
    st === 'RECEBIDO' ||
    st === 'RECEBIDA' ||
    st === 'RECEBIDO NO DESTINO FINAL'
  );
}

function computePrevVencida(prevEntregaStr: string, status: string, entradaPemba: string): number {
  const st = String(status || '').trim().toUpperCase();
  if (
    isReceivedStatus(st) ||
    st === 'CANCELED' ||
    st === 'CANCELLED' ||
    st === 'CANCELADO' ||
    st === 'CANCELADA' ||
    entradaPemba
  ) {
    return 0;
  }
  const prevMs = parseDateToMs(prevEntregaStr);
  if (!prevMs) return 0;
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (todayMs <= prevMs) return 0;
  return Math.floor((todayMs - prevMs) / 86400000);
}

function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toUpperCase();
}

function pickField(obj: Record<string, any>, candidates: string[]): any {
  for (const c of candidates) {
    if (obj[c] !== undefined && obj[c] !== null && String(obj[c]).trim() !== '') {
      return obj[c];
    }
  }
  const normalizedMap = new Map<string, any>();
  for (const k of Object.keys(obj)) {
    const nk = normalizeHeaderKey(k);
    if (!normalizedMap.has(nk) && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      normalizedMap.set(nk, obj[k]);
    }
  }
  for (const c of candidates) {
    const nc = normalizeHeaderKey(c);
    if (normalizedMap.has(nc)) return normalizedMap.get(nc);
  }
  return '';
}

function mapRawObjectToTrackingRow(raw: Record<string, any>, fallbackRowNum: number): RdaTrackingRow | null {
  const rdaNo = String(
    pickField(raw, ['Nº RDA', 'N RDA', 'RDA Nº', 'RDA NO', 'NR RDA', 'RDA']) || ''
  ).trim();
  if (!rdaNo || rdaNo === '-' || rdaNo === '0') return null;

  const rowNumber = Number(raw._rowNumber || raw.rowNumber || fallbackRowNum) || fallbackRowNum;
  const rdaDate = formatSheetDateDisplay(pickField(raw, ['RDA DATE', 'RDA \n DATE', 'DATA RDA']));
  const requestor = String(pickField(raw, ['REQUESTOR', 'REQUISITANTE']) || '').trim();
  const poNo = String(pickField(raw, ['PO Nº', 'PO NO', 'Nº PO', 'PO']) || '').trim();
  const poDate = formatSheetDateDisplay(pickField(raw, ['PO DATE', 'PO \n DATE', 'DATA PO']));
  const project = String(pickField(raw, ['PROJECT', 'PROJETO', 'PROJECT C C']) || '').trim();

  const rawDaysWaitingPo = parseNumericCell(
    pickField(raw, ['DAYS OF WAITING PO', 'DAYS OF \nWAITING PO', 'DAYS WAITING PO'])
  );
  const daysWaitingPo = rawDaysWaitingPo !== null ? Math.max(0, rawDaysWaitingPo) : computeDaysBetween(rdaDate, poDate);

  const assetNo = String(pickField(raw, ['ASSET Nº', 'ASSET NO', 'ASSET']) || '').trim();
  const supplierAprov = String(
    pickField(raw, ['SUPPLIER APROV', 'SUPPLIER NAME', 'SUPPLIER \n NAME', 'SUPPLIER', 'FORNECEDOR']) || ''
  ).trim();
  const prevEntrega = formatSheetDateDisplay(
    pickField(raw, ['PREV ENTREGA', 'PREV. ENTREGA', 'PREVISAO ENTREGA', 'PREVISÃO ENTREGA', 'EXPECTED DELIVERY'])
  );
  const entradaMaputo = formatSheetDateDisplay(
    pickField(raw, ['ENTRADA W.H MAPUTO', 'ENTRADA WH MAPUTO', 'ENTRADA MAPUTO', 'W.H MAPUTO'])
  );
  const entradaItaly = formatSheetDateDisplay(
    pickField(raw, ['ENTRADA W.H ITALY', 'ENTRADA WH ITALY', 'ENTRADA ITALY', 'W.H ITALY'])
  );
  const entradaPemba = formatSheetDateDisplay(
    pickField(raw, ['ENTRADA W.H PEMBA', 'ENTRADA WH PEMBA', 'ENTRADA PEMBA', 'W.H PEMBA', 'RECEPTION DATE', 'RECEPTIO\n DATE'])
  );
  const status = String(pickField(raw, ['STATUS', 'ESTADO']) || '').trim().toUpperCase();

  const rawPrevVencida = parseNumericCell(
    pickField(raw, ['PREV VENCIDA', 'PREV. VENCIDA', 'PREVISAO VENCIDA', 'DIAS ATRASO'])
  );
  const prevVencida = rawPrevVencida !== null ? rawPrevVencida : computePrevVencida(prevEntrega, status, entradaPemba);

  const description = String(
    pickField(raw, ['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'MATERIAL']) || ''
  ).trim();
  const partNumber = String(
    pickField(raw, ['N.S PART NUMBER', 'N.S \n PART NUMBER', 'N.S / PART NUMBER', 'PART NUMBER']) || ''
  ).trim();
  const qtdRequested = pickField(raw, ['QTD REQUESTED', 'QTD\n REQUESTED', 'QTD']) || '';
  const unitM = String(pickField(raw, ['UN. M', 'UN\nM', 'UN']) || '').trim();

  const rowKey = buildOverrideRowKey(rdaNo, poNo, rowNumber);

  return {
    rowKey,
    rowNumber,
    rdaDate,
    rdaNo,
    requestor,
    poNo,
    poDate,
    project,
    daysWaitingPo,
    assetNo,
    supplierAprov,
    prevEntrega,
    entradaMaputo,
    entradaItaly,
    entradaPemba,
    prevVencida,
    status,
    description: description || undefined,
    partNumber: partNumber || undefined,
    qtdRequested: qtdRequested !== '' ? qtdRequested : undefined,
    unitM: unitM || undefined,
    warehouseId: String(raw.warehouse_id || 'PEMBA'),
  };
}

function mapMatrixRowToTrackingRow(cells: any[], rowNumber: number): RdaTrackingRow | null {
  // Fixed A..O mapping per user specification:
  // A: RDA DATE (0), B: Nº RDA (1), C: REQUESTOR (2), D: PO Nº (3), E: PO DATE (4),
  // F: PROJECT (5), G: DAYS OF WAITING PO (6), H: ASSET Nº (7), I: SUPPLIER APROV (8),
  // J: PREV ENTREGA (9), K: ENTRADA W.H MAPUTO (10), L: ENTRADA W.H ITALY (11),
  // M: ENTRADA W.H PEMBA (12), N: PREV VENCIDA (13), O: STATUS (14)
  const rdaNo = String(cells[1] ?? '').trim();
  if (!rdaNo || rdaNo.toUpperCase() === 'Nº RDA' || rdaNo.toUpperCase() === 'N RDA' || rdaNo === '-') {
    return null;
  }

  const rdaDate = formatSheetDateDisplay(cells[0]);
  const requestor = String(cells[2] ?? '').trim();
  const poNo = String(cells[3] ?? '').trim();
  const poDate = formatSheetDateDisplay(cells[4]);
  const project = String(cells[5] ?? '').trim();
  const rawDaysWaitingPo = parseNumericCell(cells[6]);
  const daysWaitingPo = rawDaysWaitingPo !== null ? Math.max(0, rawDaysWaitingPo) : computeDaysBetween(rdaDate, poDate);
  const assetNo = String(cells[7] ?? '').trim();
  const supplierAprov = String(cells[8] ?? '').trim();
  const prevEntrega = formatSheetDateDisplay(cells[9]);
  const entradaMaputo = formatSheetDateDisplay(cells[10]);
  const entradaItaly = formatSheetDateDisplay(cells[11]);
  const entradaPemba = formatSheetDateDisplay(cells[12]);
  const status = String(cells[14] ?? '').trim().toUpperCase();
  const rawPrevVencida = parseNumericCell(cells[13]);
  const prevVencida = rawPrevVencida !== null ? rawPrevVencida : computePrevVencida(prevEntrega, status, entradaPemba);

  return {
    rowKey: buildOverrideRowKey(rdaNo, poNo, rowNumber),
    rowNumber,
    rdaDate,
    rdaNo,
    requestor,
    poNo,
    poDate,
    project,
    daysWaitingPo,
    assetNo,
    supplierAprov,
    prevEntrega,
    entradaMaputo,
    entradaItaly,
    entradaPemba,
    prevVencida,
    status,
  };
}

// =========================================================================
// Google Service Account JWT Auth (native Node crypto, server-only)
// =========================================================================

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

function getServiceAccountConfig(): { creds: ServiceAccountCreds; spreadsheetId: string; sheetName: string } | null {
  const spreadsheetId = (process.env.RDA_TRACKING_SPREADSHEET_ID || getTrackingConfigValue('spreadsheet_id') || '').trim();
  if (!spreadsheetId) return null;

  let creds: ServiceAccountCreds | null = null;
  const rawJson = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        creds = {
          client_email: String(parsed.client_email),
          private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
        };
      }
    } catch {
      creds = null;
    }
  } else if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    creds = {
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL.trim(),
      private_key: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }

  if (!creds) return null;
  const sheetName = (process.env.RDA_TRACKING_SHEET_NAME || getTrackingConfigValue('sheet_name') || 'RASTREIO RDA').trim();
  return { creds, spreadsheetId, sheetName };
}

let cachedGoogleToken: { token: string; expiresAt: number } | null = null;

async function getServiceAccountAccessToken(creds: ServiceAccountCreds): Promise<string> {
  if (cachedGoogleToken && Date.now() < cachedGoogleToken.expiresAt - 60000) {
    return cachedGoogleToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  ).toString('base64url');

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(creds.private_key, 'base64url');
  const jwt = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text();
    throw new Error(`Falha de autenticação Service Account Google (${tokenRes.status}): ${errText.slice(0, 180)}`);
  }

  const tokenJson = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedGoogleToken = {
    token: tokenJson.access_token,
    expiresAt: Date.now() + (Number(tokenJson.expires_in) || 3500) * 1000,
  };
  return tokenJson.access_token;
}

// =========================================================================
// Resolve Server-Only Apps Script URL
// =========================================================================

export function isTrustedAppsScriptUrl(urlStr: string): boolean {
  if (!urlStr) return false;
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/') &&
      parsed.pathname.endsWith('/exec')
    );
  } catch {
    return false;
  }
}

export function resolveTrackingWebAppUrl(): { url: string; sheetName: string } {
  const sheetName = (process.env.RDA_TRACKING_SHEET_NAME || getTrackingConfigValue('sheet_name') || 'RASTREIO RDA').trim();

  const envUrl = (process.env.RDA_TRACKING_WEBAPP_URL || '').trim();
  if (envUrl && isTrustedAppsScriptUrl(envUrl)) return { url: envUrl, sheetName };

  const cfgUrl = getTrackingConfigValue('webapp_url');
  if (cfgUrl && isTrustedAppsScriptUrl(cfgUrl)) return { url: cfgUrl, sheetName };

  try {
    const settingsPath = path.join(process.cwd(), 'data', 'settings.json');
    if (fs.existsSync(settingsPath)) {
      const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
      const url = String(parsed?.warehouseUrls?.PEMBA || parsed?.webAppUrl || '').trim();
      if (url && isTrustedAppsScriptUrl(url)) return { url, sheetName };
    }
  } catch {}

  return { url: '', sheetName };
}

export function getTrackingConnectionInfo(): {
  mode: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT' | 'LOCAL_SYNC';
  hasServiceAccount: boolean;
  hasWebAppUrl: boolean;
  sheetName: string;
  webappUrlMasked: string;
} {
  const sa = getServiceAccountConfig();
  const { url, sheetName } = resolveTrackingWebAppUrl();
  const masked = url
    ? url.length > 48
      ? `${url.slice(0, 38)}...${url.slice(-10)}`
      : url
    : '';
  return {
    mode: sa ? 'SERVICE_ACCOUNT' : url ? 'APPS_SCRIPT' : 'LOCAL_SYNC',
    hasServiceAccount: Boolean(sa),
    hasWebAppUrl: Boolean(url),
    sheetName,
    webappUrlMasked: masked,
  };
}

// =========================================================================
// Read All Tracking Rows (Service Account -> Apps Script 'RASTREIO RDA' ONLY)
// =========================================================================
// IMPORTANTE: Nunca fazer fallback para a aba 'RDA' nem para database_pemba.json.
// Se a aba 'RASTREIO RDA' não estiver disponível/encontrada, devolve vazio ([]).

function collectAvailableStatuses(rows: RdaTrackingRow[]): string[] {
  const set = new Set<string>(CORE_STATUS_OPTIONS);
  for (const r of rows) {
    const st = String(r.status || '').trim().toUpperCase();
    if (st) set.add(st);
  }
  return Array.from(set);
}

const RASTREIO_CANONICAL_FIELDS: Array<{ col: string; label: string; prop: keyof RdaTrackingRow }> = [
  { col: 'A', label: 'RDA DATE', prop: 'rdaDate' },
  { col: 'B', label: 'Nº RDA', prop: 'rdaNo' },
  { col: 'C', label: 'REQUESTOR', prop: 'requestor' },
  { col: 'D', label: 'PO Nº', prop: 'poNo' },
  { col: 'E', label: 'PO DATE', prop: 'poDate' },
  { col: 'F', label: 'PROJECT', prop: 'project' },
  { col: 'G', label: 'DAYS OF WAITING PO', prop: 'daysWaitingPo' },
  { col: 'H', label: 'ASSET Nº', prop: 'assetNo' },
  { col: 'I', label: 'SUPPLIER APROV', prop: 'supplierAprov' },
  { col: 'J', label: 'PREV ENTREGA', prop: 'prevEntrega' },
  { col: 'K', label: 'ENTRADA W.H MAPUTO', prop: 'entradaMaputo' },
  { col: 'L', label: 'ENTRADA W.H ITALY', prop: 'entradaItaly' },
  { col: 'M', label: 'ENTRADA W.H PEMBA', prop: 'entradaPemba' },
  { col: 'N', label: 'PREV VENCIDA', prop: 'prevVencida' },
  { col: 'O', label: 'STATUS', prop: 'status' },
];

function isCellEmptyValue(v: any): boolean {
  if (v === undefined || v === null) return true;
  const s = String(v).trim();
  return s === '' || s === '-' || s === '--';
}

function logRastreioSheetPayloadDiagnostic(params: {
  channel: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT_RASTREIO' | 'TEST_CONNECTION';
  sheetName: string;
  httpStatus: number;
  endpointMasked?: string;
  rawEnvelope?: Record<string, any>;
  rawHeaders?: string[];
  rawRows?: any[];
  mappedRows?: RdaTrackingRow[];
  discardedSamples?: Array<{ index: number; raw: any }>;
  rawTextPreview?: string;
}): void {
  const rawRows = Array.isArray(params.rawRows) ? params.rawRows : [];
  const mappedRows = Array.isArray(params.mappedRows) ? params.mappedRows : [];

  // 1. Análise de colunas vazias nos dados BRUTOS recebidos do Google Sheets
  const rawKeyStats: Record<string, { filled: number; empty: number; emptyPct: number; completelyEmpty: boolean }> = {};
  const rawKeysDetected = new Set<string>(params.rawHeaders || []);

  if (rawRows.length > 0 && !Array.isArray(rawRows[0]) && typeof rawRows[0] === 'object' && rawRows[0] !== null) {
    for (const item of rawRows) {
      if (item && typeof item === 'object') {
        for (const k of Object.keys(item)) {
          if (k === '_rowNumber' || k === 'rowNumber') continue;
          rawKeysDetected.add(k);
        }
      }
    }
    for (const key of rawKeysDetected) {
      let empty = 0;
      let filled = 0;
      for (const item of rawRows) {
        if (isCellEmptyValue(item?.[key])) empty++;
        else filled++;
      }
      const total = rawRows.length;
      rawKeyStats[key] = {
        filled,
        empty,
        emptyPct: total > 0 ? Math.round((empty / total) * 100) : 100,
        completelyEmpty: total > 0 && filled === 0,
      };
    }
  } else if (rawRows.length > 0 && Array.isArray(rawRows[0])) {
    const colCount = Math.max(15, ...(rawRows.map((r: any) => (Array.isArray(r) ? r.length : 0))));
    for (let c = 0; c < colCount; c++) {
      const headerLabel = (params.rawHeaders && params.rawHeaders[c]) || `COL_${c + 1}`;
      rawKeysDetected.add(headerLabel);
      let empty = 0;
      let filled = 0;
      for (const row of rawRows) {
        if (isCellEmptyValue(Array.isArray(row) ? row[c] : undefined)) empty++;
        else filled++;
      }
      const total = rawRows.length;
      rawKeyStats[headerLabel] = {
        filled,
        empty,
        emptyPct: total > 0 ? Math.round((empty / total) * 100) : 100,
        completelyEmpty: total > 0 && filled === 0,
      };
    }
  }

  // 2. Análise de colunas vazias nas 15 colunas canónicas A:O da aba 'RASTREIO RDA' após mapeamento
  const canonicalColumnStats: Record<string, { filled: number; empty: number; emptyPct: number; completelyEmpty: boolean }> = {};
  const completelyEmptyCanonicalCols: string[] = [];
  const partiallyEmptyCanonicalCols: string[] = [];

  for (const field of RASTREIO_CANONICAL_FIELDS) {
    let empty = 0;
    let filled = 0;
    for (const row of mappedRows) {
      const v = row[field.prop];
      const isZeroNumeric = (field.prop === 'daysWaitingPo' || field.prop === 'prevVencida') && typeof v === 'number';
      if (!isZeroNumeric && isCellEmptyValue(v)) empty++;
      else filled++;
    }
    const total = mappedRows.length;
    const emptyPct = total > 0 ? Math.round((empty / total) * 100) : 100;
    const completelyEmpty = total > 0 && filled === 0;
    const colTag = `${field.col}: ${field.label}`;
    canonicalColumnStats[colTag] = { filled, empty, emptyPct, completelyEmpty };
    if (completelyEmpty) completelyEmptyCanonicalCols.push(colTag);
    else if (empty > 0) partiallyEmptyCanonicalCols.push(`${colTag} (${empty}/${total} vazias - ${emptyPct}%)`);
  }

  const completelyEmptyRawKeys = Object.entries(rawKeyStats)
    .filter(([, st]) => st.completelyEmpty)
    .map(([k]) => k);

  console.log(`[RDA Sync | RASTREIO RDA | ${params.channel}] Payload exato recebido do Google Sheets:`, {
    timestamp: new Date().toISOString(),
    sheetName: params.sheetName,
    httpStatus: params.httpStatus,
    ...(params.endpointMasked ? { endpoint: params.endpointMasked } : {}),
    ...(params.rawEnvelope ? { envelope: params.rawEnvelope } : {}),
    ...(params.rawTextPreview ? { rawTextPreview: params.rawTextPreview } : {}),
    totals: {
      rawRowsReceived: rawRows.length,
      mappedRowsKept: mappedRows.length,
      discardedRows: Math.max(0, rawRows.length - mappedRows.length),
    },
    detectedRawHeadersOrKeys: Array.from(rawKeysDetected),
    emptyColumnsDetection: {
      completelyEmptyRawKeys,
      completelyEmptyCanonicalCols,
      partiallyEmptyCanonicalCols,
      rawKeyStats,
      canonicalColumnStats,
    },
    sampleRawRowsFirst3: rawRows.slice(0, 3),
    sampleMappedRowsFirst3: mappedRows.slice(0, 3),
    ...(params.discardedSamples && params.discardedSamples.length > 0
      ? { discardedRowSamplesFirst5: params.discardedSamples.slice(0, 5) }
      : {}),
  });
}

export async function fetchAllTrackingRows(forceRefresh = false): Promise<TrackingDataResult> {
  if (!forceRefresh && cachedFetch && Date.now() < cachedFetch.expiresAt) {
    return cachedFetch.result;
  }

  // Priority 1: Google Service Account direct read of 'RASTREIO RDA'!A:O
  const sa = getServiceAccountConfig();
  if (sa) {
    try {
      const accessToken = await getServiceAccountAccessToken(sa.creds);
      const range = encodeURIComponent(`'${sa.sheetName}'!A:O`);
      const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sa.spreadsheetId)}/values/${range}?valueRenderOption=FORMATTED_VALUE`;
      const res = await fetch(apiUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (res.ok) {
        const json = (await res.json()) as { values?: any[][]; range?: string; majorDimension?: string };
        const matrix = Array.isArray(json.values) ? json.values : [];
        const rows: RdaTrackingRow[] = [];
        const discardedSamples: Array<{ index: number; raw: any }> = [];
        // Detect header row (first row containing RDA)
        let startIdx = 1;
        for (let i = 0; i < Math.min(matrix.length, 5); i++) {
          const joined = (matrix[i] || []).map((c) => normalizeHeaderKey(String(c))).join(' ');
          if (joined.includes('RDA') && (joined.includes('STATUS') || joined.includes('REQUESTOR'))) {
            startIdx = i + 1;
            break;
          }
        }
        const detectedHeaders = (matrix[Math.max(0, startIdx - 1)] || []).map((h) => String(h ?? ''));
        const dataSlice = matrix.slice(startIdx);
        for (let i = startIdx; i < matrix.length; i++) {
          const mapped = mapMatrixRowToTrackingRow(matrix[i] || [], i + 1);
          if (mapped) rows.push(mapped);
          else if (discardedSamples.length < 5) discardedSamples.push({ index: i + 1, raw: matrix[i] });
        }

        logRastreioSheetPayloadDiagnostic({
          channel: 'SERVICE_ACCOUNT',
          sheetName: sa.sheetName,
          httpStatus: res.status,
          rawEnvelope: { range: json.range, majorDimension: json.majorDimension, totalMatrixRows: matrix.length, headerRowIndex: startIdx },
          rawHeaders: detectedHeaders,
          rawRows: dataSlice,
          mappedRows: rows,
          discardedSamples,
        });

        const result: TrackingDataResult = {
          rows,
          source: 'SERVICE_ACCOUNT',
          sheetName: sa.sheetName,
          fetchedAt: new Date().toISOString(),
          availableStatuses: collectAvailableStatuses(rows),
        };
        cachedFetch = { result, expiresAt: Date.now() + 15000 };
        return result;
      } else {
        const errBody = await res.text().catch(() => '');
        logRastreioSheetPayloadDiagnostic({
          channel: 'SERVICE_ACCOUNT',
          sheetName: sa.sheetName,
          httpStatus: res.status,
          rawTextPreview: errBody.slice(0, 500),
        });
      }
    } catch (err: any) {
      console.warn('[RDA Tracking] Service Account read failed, trying Apps Script:', err?.message);
    }
  }

  // Priority 2: Google Apps Script dedicated action=getRastreioRDA
  const { url, sheetName } = resolveTrackingWebAppUrl();
  let remoteDiagnostic = '';

  if (url) {
    try {
      const probe = new URL(url);
      probe.searchParams.set('action', 'getRastreioRDA');
      probe.searchParams.set('sheetName', sheetName);
      probe.searchParams.set('_t', String(Date.now()));
      const urlMasked = url.length > 18 ? `...${url.slice(-16)}` : url;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60000);
      const res = await fetch(probe.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: { Accept: 'application/json, text/plain, */*' },
      });
      clearTimeout(timer);

      if (res.ok) {
        const rawText = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(rawText);
        } catch {}

        if (json && json.success && Array.isArray(json.data)) {
          const rows: RdaTrackingRow[] = [];
          const discardedSamples: Array<{ index: number; raw: any }> = [];
          json.data.forEach((item: any, idx: number) => {
            const mapped = Array.isArray(item)
              ? mapMatrixRowToTrackingRow(item, idx + 2)
              : mapRawObjectToTrackingRow(item, idx + 2);
            if (mapped) rows.push(mapped);
            else if (discardedSamples.length < 5) discardedSamples.push({ index: idx, raw: item });
          });

          const resolvedSheetName = String(json.sheetName || json.sheet || sheetName);
          logRastreioSheetPayloadDiagnostic({
            channel: 'APPS_SCRIPT_RASTREIO',
            sheetName: resolvedSheetName,
            httpStatus: res.status,
            endpointMasked: urlMasked,
            rawEnvelope: {
              success: json.success,
              version: json.version,
              sheet: json.sheet,
              sheetName: json.sheetName,
              total: json.total,
              ...(json.error ? { remoteError: json.error } : {}),
              topLevelKeys: Object.keys(json),
            },
            rawRows: json.data,
            mappedRows: rows,
            discardedSamples,
          });

          const result: TrackingDataResult = {
            rows,
            source: 'APPS_SCRIPT_RASTREIO',
            sheetName: resolvedSheetName,
            fetchedAt: new Date().toISOString(),
            availableStatuses: collectAvailableStatuses(rows),
          };
          cachedFetch = { result, expiresAt: Date.now() + 60000 };
          return result;
        }

        logRastreioSheetPayloadDiagnostic({
          channel: 'APPS_SCRIPT_RASTREIO',
          sheetName,
          httpStatus: res.status,
          endpointMasked: urlMasked,
          rawEnvelope: json && typeof json === 'object' ? json : undefined,
          rawTextPreview: !json ? rawText.slice(0, 500) : undefined,
        });

        const errMsg = String(json?.error || '').trim();
        const urlTail = url.length > 18 ? `...${url.slice(-16)}` : url;
        if (errMsg.toLowerCase().includes('não reconhecida') || errMsg.toLowerCase().includes('nao reconhecida')) {
          remoteDiagnostic =
            `O URL configurado para Pemba (${urlTail}) ainda está a responder na versão v3.0 (sem "getRastreioRDA"). No Apps Script, clique em Implementar → Gerir implementações → Editar (lápis) → Versão: Nova versão → Implementar (ou, se criou "Nova implementação", cole o novo URL /exec nas Definições de Pemba). O Rastreio de RDA permanece vazio até a v3.1 ficar ativa.`;
        } else if (errMsg.toLowerCase().includes('não encontrada') || errMsg.toLowerCase().includes('nao encontrada')) {
          remoteDiagnostic =
            `A aba "${sheetName}" não foi encontrada na folha de Gestão de Armazém Pemba. O Rastreio de RDA permanece vazio (não utiliza a aba "RDA").`;
        } else if (errMsg) {
          remoteDiagnostic = `A folha Google Sheets de Pemba respondeu: "${errMsg}". O Rastreio de RDA permanece vazio.`;
        } else if (rawText.toLowerCase().includes('<html')) {
          remoteDiagnostic =
            'O URL do Google Apps Script de Pemba devolveu uma página HTML (verifique se a implementação está publicada com acesso "Qualquer pessoa"). O Rastreio de RDA permanece vazio.';
        }
      } else {
        logRastreioSheetPayloadDiagnostic({
          channel: 'APPS_SCRIPT_RASTREIO',
          sheetName,
          httpStatus: res.status,
          endpointMasked: urlMasked,
        });
        remoteDiagnostic = `O Google Apps Script de Pemba devolveu HTTP ${res.status}. O Rastreio de RDA permanece vazio.`;
      }
    } catch (err: any) {
      console.warn('[RDA Tracking] Apps Script getRastreioRDA unavailable, returning empty list:', err?.name, err?.message);
      remoteDiagnostic =
        err?.name === 'AbortError'
          ? 'Tempo limite excedido (60s) ao ler a aba "RASTREIO RDA" do Google Apps Script de Pemba. Tente novamente.'
          : 'Não foi possível ler a aba "RASTREIO RDA" da folha de Gestão de Armazém Pemba neste momento. O Rastreio de RDA permanece vazio.';
    }
  }

  // Sem fallback para a aba 'RDA': se 'RASTREIO RDA' não for encontrada/lida, devolve lista vazia.
  const result: TrackingDataResult = {
    rows: [],
    source: 'SHEETS_RDA_SYNC',
    sheetName,
    fetchedAt: new Date().toISOString(),
    availableStatuses: collectAvailableStatuses([]),
    warning:
      remoteDiagnostic ||
      `Aba "${sheetName}" não encontrada ou não configurada na folha de Gestão de Armazém Pemba. O Rastreio de RDA permanece vazio (não utiliza a aba "RDA"). Atualize o Code.gs para v3.1 na folha de Pemba.`,
  };
  cachedFetch = { result, expiresAt: Date.now() + 10000 };
  return result;
}

export async function testTrackingConnection(): Promise<{
  ok: boolean;
  mode: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT' | 'LOCAL_SYNC';
  scriptVersion: string;
  rastreioSupported: boolean;
  sheetName: string;
  rowCount: number;
  diagnostic: string;
}> {
  const sa = getServiceAccountConfig();
  if (sa) {
    try {
      invalidateTrackingSheetCache();
      const data = await fetchAllTrackingRows(true);
      if (data.source === 'SERVICE_ACCOUNT') {
        return {
          ok: true,
          mode: 'SERVICE_ACCOUNT',
          scriptVersion: 'API v4',
          rastreioSupported: true,
          sheetName: data.sheetName,
          rowCount: data.rows.length,
          diagnostic: `Ligação direta ativa via Conta de Serviço! Lidas ${data.rows.length} linhas da aba "${data.sheetName}".`,
        };
      }
    } catch (err: any) {
      return {
        ok: false,
        mode: 'SERVICE_ACCOUNT',
        scriptVersion: 'API v4',
        rastreioSupported: false,
        sheetName: sa.sheetName,
        rowCount: 0,
        diagnostic: `Erro na Conta de Serviço Google: ${err?.message || 'Falha de leitura.'}`,
      };
    }
  }

  const { url, sheetName } = resolveTrackingWebAppUrl();
  if (!url) {
    return {
      ok: false,
      mode: 'LOCAL_SYNC',
      scriptVersion: '',
      rastreioSupported: false,
      sheetName,
      rowCount: 0,
      diagnostic: 'Nenhum URL do Google Apps Script configurado. Configure o URL em Definições ou neste painel.',
    };
  }

  let scriptVersion = 'desconhecida';

  try {
    const probeUrl = new URL(url);
    probeUrl.searchParams.set('action', 'getRastreioRDA');
    probeUrl.searchParams.set('sheetName', sheetName);
    probeUrl.searchParams.set('_t', String(Date.now()));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    const res = await fetch(probeUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: { Accept: 'application/json, text/plain, */*' },
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(rawText);
    } catch {}
    if (json?.version) scriptVersion = String(json.version);

    const urlMasked = url.length > 18 ? `...${url.slice(-16)}` : url;
    if (json && json.success && Array.isArray(json.data)) {
      const mappedPreview: RdaTrackingRow[] = [];
      const discardedPreview: Array<{ index: number; raw: any }> = [];
      json.data.forEach((item: any, idx: number) => {
        const m = Array.isArray(item)
          ? mapMatrixRowToTrackingRow(item, idx + 2)
          : mapRawObjectToTrackingRow(item, idx + 2);
        if (m) mappedPreview.push(m);
        else if (discardedPreview.length < 5) discardedPreview.push({ index: idx, raw: item });
      });
      const detectedSheet = String(json.sheetName || json.sheet || sheetName);
      logRastreioSheetPayloadDiagnostic({
        channel: 'TEST_CONNECTION',
        sheetName: detectedSheet,
        httpStatus: res.status,
        endpointMasked: urlMasked,
        rawEnvelope: {
          success: json.success,
          version: json.version || scriptVersion,
          sheet: json.sheet,
          sheetName: json.sheetName,
          total: json.total,
          topLevelKeys: Object.keys(json),
        },
        rawRows: json.data,
        mappedRows: mappedPreview,
        discardedSamples: discardedPreview,
      });

      invalidateTrackingSheetCache();
      return {
        ok: true,
        mode: 'APPS_SCRIPT',
        scriptVersion: String(json.version || scriptVersion || 'v3.1'),
        rastreioSupported: true,
        sheetName: detectedSheet,
        rowCount: json.data.length,
        diagnostic: `Ligação direta ativa (${String(json.version || scriptVersion || 'v3.1')})! Lidas ${json.data.length} linhas diretamente da aba "${detectedSheet}".`,
      };
    }

    logRastreioSheetPayloadDiagnostic({
      channel: 'TEST_CONNECTION',
      sheetName,
      httpStatus: res.status,
      endpointMasked: urlMasked,
      rawEnvelope: json && typeof json === 'object' ? json : undefined,
      rawTextPreview: !json ? rawText.slice(0, 500) : undefined,
    });

    const errMsg = String(json?.error || '').trim();
    const urlTail = url.length > 18 ? `...${url.slice(-16)}` : url;
    if (errMsg.toLowerCase().includes('não reconhecida') || errMsg.toLowerCase().includes('nao reconhecida')) {
      return {
        ok: false,
        mode: 'APPS_SCRIPT',
        scriptVersion,
        rastreioSupported: false,
        sheetName,
        rowCount: 0,
        diagnostic: `O endpoint atual (${urlTail}) ainda responde na versão ${scriptVersion} (sem RASTREIO RDA). No Apps Script: 1) confirme que não existe outro ficheiro .gs com doGet() duplicado; 2) vá a Implementar → Gerir implementações → Lápis → Versão: Nova versão → Implementar (ou cole aqui o novo URL /exec caso tenha criado uma Nova implementação).`,
      };
    }

    if (rawText.toLowerCase().includes('<html')) {
      return {
        ok: false,
        mode: 'APPS_SCRIPT',
        scriptVersion,
        rastreioSupported: false,
        sheetName,
        rowCount: 0,
        diagnostic: 'O Google Apps Script devolveu uma página HTML em vez de JSON. Verifique se a implementação Web App está configurada para "Quem tem acesso: Qualquer pessoa".',
      };
    }

    return {
      ok: false,
      mode: 'APPS_SCRIPT',
      scriptVersion,
      rastreioSupported: false,
      sheetName,
      rowCount: 0,
      diagnostic: errMsg || `O Google Apps Script devolveu erro (HTTP ${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      mode: 'APPS_SCRIPT',
      scriptVersion,
      rastreioSupported: false,
      sheetName,
      rowCount: 0,
      diagnostic:
        err?.name === 'AbortError'
          ? 'Tempo limite excedido ao testar a ligação ao Google Apps Script.'
          : 'Não foi possível comunicar com o Google Apps Script. Verifique a ligação à internet.',
    };
  }
}

// =========================================================================
// Server-Side Strict Row-Level Access Filtering & Grouping
// =========================================================================

export function isRowAuthorizedForManager(row: RdaTrackingRow, manager: TrackingManagerRecord): boolean {
  if (!manager.active) return false;
  if (manager.accessMode === 'ALL') return true;

  const rdaSet = new Set(manager.allowedRdas.map((x) => x.trim().toUpperCase()));
  const projSet = new Set(manager.allowedProjects.map((x) => x.trim().toUpperCase()));
  const reqSet = new Set(manager.allowedRequestors.map((x) => x.trim().toUpperCase()));

  // If custom mode was chosen but nothing was selected, return NO rows (fail closed!)
  if (rdaSet.size === 0 && projSet.size === 0 && reqSet.size === 0) {
    return false;
  }

  const rowRda = row.rdaNo.trim().toUpperCase();
  const rowProj = row.project.trim().toUpperCase();
  const rowReq = row.requestor.trim().toUpperCase();

  return (
    (rdaSet.size > 0 && rdaSet.has(rowRda)) ||
    (projSet.size > 0 && projSet.has(rowProj)) ||
    (reqSet.size > 0 && reqSet.has(rowReq))
  );
}

export function filterRowsByPermissions(
  rows: RdaTrackingRow[],
  role: 'ADMIN' | 'RESPONSAVEL_RASTREIO',
  manager?: TrackingManagerRecord
): RdaTrackingRow[] {
  if (role === 'ADMIN') return rows;
  if (!manager || !manager.active) return [];
  return rows.filter((r) => isRowAuthorizedForManager(r, manager));
}

export function groupRowsByRda(rows: RdaTrackingRow[]): RdaTrackingGroup[] {
  const map = new Map<string, RdaTrackingRow[]>();

  for (const row of rows) {
    const key = row.rdaNo.trim().toUpperCase();
    const list = map.get(key);
    if (list) {
      list.push(row);
    } else {
      map.set(key, [row]);
    }
  }

  const groups: RdaTrackingGroup[] = [];

  for (const [, items] of map.entries()) {
    const first = items[0];
    const poNumbers = Array.from(new Set(items.map((i) => i.poNo).filter(Boolean)));
    const statuses = Array.from(new Set(items.map((i) => i.status).filter(Boolean)));
    const primaryStatus =
      statuses.length === 1
        ? statuses[0]
        : statuses.find(
            (s) =>
              !isReceivedStatus(s) &&
              s !== 'CANCELED' &&
              s !== 'CANCELLED' &&
              s !== 'CANCELADO' &&
              s !== 'CANCELADA'
          ) ||
          statuses[0] ||
          '';

    const maxDaysWaitingPo = Math.max(...items.map((i) => Number(i.daysWaitingPo) || 0), 0);
    const maxPrevVencida = Math.max(...items.map((i) => Number(i.prevVencida) || 0), 0);

    const firstNonEmpty = (selector: (i: RdaTrackingRow) => string) =>
      items.map(selector).find((v) => v && v.trim() !== '') || '';

    const closed =
      isReceivedStatus(primaryStatus) ||
      primaryStatus === 'CANCELED' ||
      primaryStatus === 'CANCELLED' ||
      primaryStatus === 'CANCELADO' ||
      primaryStatus === 'CANCELADA';
    const isOverdue = !closed && maxPrevVencida > 0;
    const isHighWaitingPo = !closed && maxDaysWaitingPo >= 15;

    groups.push({
      rdaNo: first.rdaNo,
      rdaDate: firstNonEmpty((i) => i.rdaDate),
      requestor: firstNonEmpty((i) => i.requestor),
      poNo: poNumbers.join(', '),
      poNumbers,
      poDate: firstNonEmpty((i) => i.poDate),
      project: firstNonEmpty((i) => i.project),
      daysWaitingPo: maxDaysWaitingPo,
      assetNo: firstNonEmpty((i) => i.assetNo),
      supplierAprov: firstNonEmpty((i) => i.supplierAprov),
      prevEntrega: firstNonEmpty((i) => i.prevEntrega),
      entradaMaputo: firstNonEmpty((i) => i.entradaMaputo),
      entradaItaly: firstNonEmpty((i) => i.entradaItaly),
      entradaPemba: firstNonEmpty((i) => i.entradaPemba),
      prevVencida: maxPrevVencida,
      status: primaryStatus,
      isOverdue,
      isHighWaitingPo,
      itemCount: items.length,
      items,
    });
  }

  // Sort most recent RDA Date / highest rowNumber first
  groups.sort((a, b) => {
    const msA = parseDateToMs(a.rdaDate) || 0;
    const msB = parseDateToMs(b.rdaDate) || 0;
    if (msB !== msA) return msB - msA;
    return (b.items[0]?.rowNumber || 0) - (a.items[0]?.rowNumber || 0);
  });

  return groups;
}

// =========================================================================
// Write Directly to Google Sheets (Columns K, L, M, O ONLY - NEVER G or N!)
// =========================================================================

export async function writeTrackingUpdateToSheet(params: {
  targetRows: RdaTrackingRow[];
  updates: {
    status?: string;
    entradaMaputo?: string;
    entradaItaly?: string;
    entradaPemba?: string;
  };
  applyToAllItems: boolean;
  actorName: string;
}): Promise<{
  success: boolean;
  sheetSynced: boolean;
  syncNote: string;
  error?: string;
}> {
  const { targetRows, updates, applyToAllItems, actorName } = params;
  if (targetRows.length === 0) {
    return { success: false, sheetSynced: false, syncNote: '', error: 'Nenhuma linha encontrada para atualizar.' };
  }

  const formattedUpdates = {
    status: updates.status !== undefined ? String(updates.status).trim().toUpperCase() : undefined,
    entradaMaputo: updates.entradaMaputo !== undefined ? formatSheetDateDisplay(updates.entradaMaputo) : undefined,
    entradaItaly: updates.entradaItaly !== undefined ? formatSheetDateDisplay(updates.entradaItaly) : undefined,
    entradaPemba: updates.entradaPemba !== undefined ? formatSheetDateDisplay(updates.entradaPemba) : undefined,
  };

  let sheetSynced = false;
  let syncNote = '';
  let remoteError = '';

  // 1. Try Service Account direct batchUpdate (ONLY columns K, L, M, O — NEVER G or N)
  const sa = getServiceAccountConfig();
  if (sa) {
    try {
      const accessToken = await getServiceAccountAccessToken(sa.creds);
      const dataRanges: Array<{ range: string; values: string[][] }> = [];
      const escapedSheet = `'${sa.sheetName.replace(/'/g, "''")}'`;

      for (const row of targetRows) {
        const r = row.rowNumber;
        if (!r || r < 2) continue;
        if (formattedUpdates.entradaMaputo !== undefined) {
          dataRanges.push({ range: `${escapedSheet}!K${r}`, values: [[formattedUpdates.entradaMaputo]] });
        }
        if (formattedUpdates.entradaItaly !== undefined) {
          dataRanges.push({ range: `${escapedSheet}!L${r}`, values: [[formattedUpdates.entradaItaly]] });
        }
        if (formattedUpdates.entradaPemba !== undefined) {
          dataRanges.push({ range: `${escapedSheet}!M${r}`, values: [[formattedUpdates.entradaPemba]] });
        }
        if (formattedUpdates.status !== undefined) {
          dataRanges.push({ range: `${escapedSheet}!O${r}`, values: [[formattedUpdates.status]] });
        }
      }

      if (dataRanges.length > 0) {
        const apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sa.spreadsheetId)}/values:batchUpdate`;
        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            valueInputOption: 'USER_ENTERED',
            data: dataRanges,
          }),
        });

        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Google Sheets API recusou a gravação (HTTP ${res.status}): ${text.slice(0, 180)}`);
        }
        sheetSynced = true;
        syncNote = `Gravado diretamente na folha "${sa.sheetName}" via Conta de Serviço (${targetRows.length} linha(s)).`;
      }
    } catch (err: any) {
      remoteError = err?.message || 'Erro ao gravar na folha Google Sheets via Conta de Serviço.';
      return {
        success: false,
        sheetSynced: false,
        syncNote: '',
        error: `Não foi possível atualizar a folha Google Sheets: ${remoteError}`,
      };
    }
  } else {
    // 2. Try Apps Script backend call (dedicated updateRastreioRDA -> fallback to updateRDA for STATUS)
    const { url, sheetName } = resolveTrackingWebAppUrl();
    if (url) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45000);
        const firstRow = targetRows[0];

        const updatesObj = {
          ...(formattedUpdates.status !== undefined ? { status: formattedUpdates.status, STATUS: formattedUpdates.status } : {}),
          ...(formattedUpdates.entradaMaputo !== undefined
            ? { entradaMaputo: formattedUpdates.entradaMaputo, 'ENTRADA W.H MAPUTO': formattedUpdates.entradaMaputo }
            : {}),
          ...(formattedUpdates.entradaItaly !== undefined
            ? { entradaItaly: formattedUpdates.entradaItaly, 'ENTRADA W.H ITALY': formattedUpdates.entradaItaly }
            : {}),
          ...(formattedUpdates.entradaPemba !== undefined
            ? { entradaPemba: formattedUpdates.entradaPemba, 'ENTRADA W.H PEMBA': formattedUpdates.entradaPemba }
            : {}),
        };

        const rowNumbers = targetRows.map((t) => t.rowNumber);
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'follow',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'updateRastreioRDA',
            sheetName,
            nRda: firstRow.rdaNo,
            rdaNo: firstRow.rdaNo,
            poNo: firstRow.poNo,
            rowNumber: applyToAllItems ? null : firstRow.rowNumber,
            rowNumbers,
            applyToAll: applyToAllItems,
            applyToAllItems,
            updatedBy: actorName,
            updates: updatesObj,
            data: {
              sheetName,
              nRda: firstRow.rdaNo,
              rdaNo: firstRow.rdaNo,
              poNo: firstRow.poNo,
              rowNumber: applyToAllItems ? null : firstRow.rowNumber,
              rowNumbers,
              applyToAll: applyToAllItems,
              applyToAllItems,
              updatedBy: actorName,
              updates: updatesObj,
            },
          }),
        });
        clearTimeout(timer);

        const rawText = await res.text();
        let json: any = null;
        try {
          json = JSON.parse(rawText);
        } catch {}

        if (json && json.success) {
          sheetSynced = true;
          syncNote = `Gravado diretamente na folha "${json.sheetName || json.sheet || sheetName}" via Google Apps Script (${json.updatedCount || json.count || targetRows.length} linha(s)).`;
        } else if (json && String(json.error || '').toLowerCase().includes('não reconhecida')) {
          // Nunca fazer fallback para a aba 'RDA' (updateRDA). Exigir Code.gs v3.1 na folha de Pemba.
          return {
            success: false,
            sheetSynced: false,
            syncNote: '',
            error:
              'A ação "updateRastreioRDA" não está ativa na folha de Gestão de Armazém Pemba (script ainda em v3.0). Atualize o Code.gs para v3.1 na folha de Pemba para gravar na aba "RASTREIO RDA".',
          };
        } else {
          remoteError = json?.error || `O Google Sheets devolveu erro (HTTP ${res.status}).`;
          return {
            success: false,
            sheetSynced: false,
            syncNote: '',
            error: `Folha Google Sheets indisponível ou recusou a alteração: ${remoteError}`,
          };
        }
      } catch (err: any) {
        const msg = err?.name === 'AbortError'
          ? 'Tempo limite excedido ao comunicar com o Google Sheets. Verifique a ligação à internet.'
          : 'Sem ligação ao Google Sheets. Verifique a internet e tente novamente.';
        return {
          success: false,
          sheetSynced: false,
          syncNote: '',
          error: msg,
        };
      }
    } else {
      syncNote = 'Guardado localmente (configure a ligação Google Sheets no painel de Administração).';
    }
  }

  // Persist locally in SQLite overrides so immediate reads always reflect the saved change
  for (const row of targetRows) {
    upsertOverride({
      rowKey: row.rowKey,
      rdaNo: row.rdaNo,
      poNo: row.poNo,
      rowNumber: row.rowNumber,
      status: formattedUpdates.status,
      entradaMaputo: formattedUpdates.entradaMaputo,
      entradaItaly: formattedUpdates.entradaItaly,
      entradaPemba: formattedUpdates.entradaPemba,
      updatedBy: actorName,
    });
  }

  invalidateTrackingSheetCache();

  return {
    success: true,
    sheetSynced,
    syncNote,
  };
}
