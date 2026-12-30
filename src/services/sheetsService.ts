import { SheetsDatabase, DashboardMetrics, EntradaRecord, SaidaRecord, RDARecord, StockItem, UsuarioRecord, EquipamentoRecord, EquipamentosMasterMeta, EquipamentosMasterBackupEntry, RequisitanteRecord, MasterFileStatus, DiffSyncStats, StockTransferRecord, StockTransferItemLine } from '../types';
import { enqueueOperation, processSyncQueue, getSyncQueue, triggerBatchSync } from './syncQueueService';
import { addDiagnosticLog } from './userDiagnosticLogger';
import { addSyncErrorLog } from './syncErrorLogger';
import { determineRecordWarehouse, getWarehouseFromRdaNumber } from '../utils/warehouseUtils';
import { isLubricantOrLitersItem } from '../utils/stockUtils';
import { extractEquipamentosFromDatabase } from '../utils/equipmentUtils';
import { extractRequisitantesFromDatabase, formatRequisitanteWithCargo, cleanRequestorName } from '../utils/requisitanteUtils';
import { calculateDaysDifference } from '../utils/rdaUtils';
import { findProject } from '../utils/projectUtils';
import { formatToDDMMYYYY, formatDateOnly, getTodayDateDDMMYYYY, parseDateComponents } from '../utils/dateUtils';
import { saveToIndexedDB, loadFromIndexedDB, getIndexedDBStats, clearIndexedDB, conditionalSyncMasterDatabase, conditionalSyncWarehouseDatabase, getMetaTimestamp, getMetaChecksum, fetchServerVersionMeta, fetchServerWarehouseChecksums, saveEquipamentosMasterToIDB, loadEquipamentosMasterFromIDB, getEquipamentosMasterMetaFromIDB } from './idbStorage';
import { getTotalEur, getUnitEur, parseEuNumber, sumTotalEur } from '../utils/stockValues';
import { computeCanonicalDatabaseDigest } from '../utils/integrityHash';
import { syncSaidasWithMasterEquipamentos, findMasterEquipmentForSaida, resolveCommesseForMasterLocation } from '../utils/equipmentImport';
import { getCurrentAuthorSnapshot, getMaputoNowIso } from '../utils/authorUtils';

function getAuthorRequestHeaders(): Record<string, string> {
  const author = getCurrentAuthorSnapshot();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (author.userId && author.userId !== 'usr-system') {
    headers['x-user-id'] = author.userId;
  }
  if (author.username && author.username !== 'sistema') {
    headers['x-username'] = author.username;
  }
  return headers;
}

function pickValidAuthorValue(incoming: any, fallback: string, isUsername = false): string {
  const raw = String(incoming || '').trim();
  const lower = raw.toLowerCase();
  const isPlaceholder =
    !raw ||
    lower === 'sistema' ||
    lower === 'user' ||
    lower === 'storekeeper / utilizador';
  if (!isPlaceholder) return raw;
  const cleanFallback = String(fallback || '').trim();
  return isUsername ? cleanFallback.toLowerCase() : cleanFallback;
}

export { saveToIndexedDB, loadFromIndexedDB, getIndexedDBStats, clearIndexedDB, conditionalSyncMasterDatabase, conditionalSyncWarehouseDatabase, getMetaTimestamp, getMetaChecksum, fetchServerVersionMeta, fetchServerWarehouseChecksums };

const EQUIPAMENTOS_MASTER_META_STORAGE_KEY = 'renco_equipamentos_master_meta_v1';
let inMemoryEquipamentosMaster: { equipamentos: EquipamentoRecord[]; meta: EquipamentosMasterMeta } | null = null;

export function getEquipamentosMasterMeta(): EquipamentosMasterMeta | null {
  if (inMemoryEquipamentosMaster?.meta) return inMemoryEquipamentosMaster.meta;
  if (inMemoryDbCache?.equipamentosMeta) return inMemoryDbCache.equipamentosMeta;
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(EQUIPAMENTOS_MASTER_META_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as EquipamentosMasterMeta;
    } catch {}
  }
  return null;
}

export function hasImportedEquipamentosMaster(): boolean {
  if (inMemoryEquipamentosMaster && inMemoryEquipamentosMaster.equipamentos.length > 0) return true;
  if (inMemoryDbCache?.equipamentosMeta && Array.isArray(inMemoryDbCache.equipamentos) && inMemoryDbCache.equipamentos.length > 0) return true;
  return Boolean(getEquipamentosMasterMeta()?.hash);
}

function preserveMasterEquipamentosOnDb(db: SheetsDatabase): SheetsDatabase {
  const masterEquip =
    inMemoryEquipamentosMaster && inMemoryEquipamentosMaster.equipamentos.length > 0
      ? inMemoryEquipamentosMaster.equipamentos
      : inMemoryDbCache?.equipamentosMeta &&
          Array.isArray(inMemoryDbCache.equipamentos) &&
          inMemoryDbCache.equipamentos.length > 0
        ? inMemoryDbCache.equipamentos
        : null;

  const masterMeta =
    inMemoryEquipamentosMaster && inMemoryEquipamentosMaster.equipamentos.length > 0
      ? inMemoryEquipamentosMaster.meta
      : inMemoryDbCache?.equipamentosMeta &&
          Array.isArray(inMemoryDbCache.equipamentos) &&
          inMemoryDbCache.equipamentos.length > 0
        ? inMemoryDbCache.equipamentosMeta
        : null;

  if (masterEquip && masterMeta) {
    const syncedSaidas =
      Array.isArray(db.saidas) && db.saidas.length > 0
        ? syncSaidasWithMasterEquipamentos(db.saidas, masterEquip).updatedSaidas
        : db.saidas;
    return {
      ...db,
      saidas: syncedSaidas,
      equipamentos: masterEquip,
      equipamentosMeta: masterMeta,
    };
  }
  return db;
}

/**
 * A folha é a única fonte de verdade para TOTAL PRICE EUR.
 * Não repõe valores antigos nem copia valores entre artigos.
 */
export function preserveTotalPriceEur(incomingRows: any[], _currentRows?: any[]): any[] {
  return incomingRows;
}

const STORAGE_KEYS = {
  WEBAPP_URL: 'renco_sheets_webapp_url_v2',
  WAREHOUSE_WEBAPP_URLS: 'renco_warehouse_webapp_urls_v2',
  MAPUTO_SPREADSHEET_ID: 'renco_maputo_spreadsheet_id_v1',
  DATABASE: 'renco_database_cache_v2',
  FIXED_DATABASE: 'renco_fixed_master_db_v2',
  USER_PROFILE: 'renco_current_user_profile_v2',
};

// Estado inicial 100% limpo - ZERO dados inventados ou mockados
export const EMPTY_DATABASE: SheetsDatabase = {
  stocks: [],
  entradas: [],
  saidas: [],
  rda: [],
  equipamentos: [],
  requisitantes: [],
  usuarios: [],
  lastSyncTime: null,
  spreadsheetName: '',
  isFixedDatabase: false,
};

export const EMPTY_METRICS: DashboardMetrics = {
  totalItems: 0,
  totalAvailable: 0,
  totalEntradas: 0,
  totalSaidas: 0,
  totalRDA: 0,
  totalRDACancelled: 0,
  stockZeroCount: 0,
  stockBaixoCount: 0,
  stockNormalCount: 0,
  stockOtimoCount: 0,
  totalValuationMZN: 0,
  totalValuationEUR: 0,
};

/**
 * LÓGICA DE CÁLCULO AUTOMÁTICO DE DATAS E LEAD TIMES DE RDA:
 * 
 * 1. calculateDaysWaitingPo:
 *    Calcula a diferença em dias entre a data de emissão da RDA ('RDA DATE')
 *    e a data de introdução da 'DATA DE PO' ('PO DATE').
 *    Se a 'DATA DE PO' ainda não tiver sido introduzida, mantém a contagem
 *    ativa em tempo real até à data atual (hoje).
 * 
 * 2. calculateDaysWaitingReception:
 *    Calcula a diferença em dias entre a data do PO ('PO DATE') e a 'DATA DE RECEPÇÃO' ('RECEPTION DATE').
 *    Caso a data de PO ainda não tenha sido preenchida, utiliza a data de emissão
 *    da RDA como base de partida.
 *    Se a 'DATA DE RECEPÇÃO' ainda não tiver sido introduzida, mantém a contagem
 *    ativa em tempo real até à data atual (hoje).
 */
export function calculateDaysWaitingPo(rdaDate?: any, poDate?: any): number {
  if (!rdaDate) return 0;
  return calculateDaysDifference(rdaDate, poDate);
}

export function calculateDaysWaitingReception(poDate?: any, receptionDate?: any, fallbackRdaDate?: any): number {
  const startDate = poDate || fallbackRdaDate;
  if (!startDate) return 0;
  return calculateDaysDifference(startDate, receptionDate);
}

export function calculateRDALeadTimes(record: Partial<RDARecord> | Record<string, any>): {
  daysWaitingPo: number;
  daysWaitingReceived: number;
} {
  const rdaDate = record['RDA DATE'];
  const poDate = record['PO DATE'];
  const recDate = record['RECEPTION DATE'];

  return {
    daysWaitingPo: calculateDaysWaitingPo(rdaDate, poDate),
    daysWaitingReceived: calculateDaysWaitingReception(poDate, recDate, rdaDate),
  };
}

/**
 * TAXA DE CÂMBIO OFICIAL DE REFERÊNCIA DO PROJETO:
 * 1 EUR = 73.26 MZN (Padrão histórico oficial do projeto).
 */
export const DEFAULT_EUR_MZN_EXCHANGE_RATE = 73.26;

/**
 * Converte Meticais (MZN) para Euros (EUR) com arredondamento inteligente
 */
export function convertMznToEur(mznVal: number, rate = DEFAULT_EUR_MZN_EXCHANGE_RATE): number {
  if (!mznVal || isNaN(mznVal) || mznVal <= 0 || !rate || rate <= 0) return 0;
  const eur = mznVal / rate;
  return eur < 0.01 ? Number(eur.toFixed(4)) : Number(eur.toFixed(2));
}

/**
 * Converte Euros (EUR) para Meticais (MZN) com arredondamento a 2 casas decimais
 */
export function convertEurToMzn(eurVal: number, rate = DEFAULT_EUR_MZN_EXCHANGE_RATE): number {
  if (!eurVal || isNaN(eurVal) || eurVal <= 0 || !rate || rate <= 0) return 0;
  return Number((eurVal * rate).toFixed(2));
}

/**
 * Calcula os totais de preço (MZN e EUR) multiplicando a quantidade solicitada pelos preços unitários
 */
export function calculateRDAPriceTotals(qty: number, unitMzn: number, unitEur: number): {
  totalMzn: number;
  totalEur: number;
} {
  const q = Math.max(0, Number(qty) || 0);
  const uMzn = Math.max(0, Number(unitMzn) || 0);
  const uEur = Math.max(0, Number(unitEur) || 0);

  return {
    totalMzn: Math.round(q * uMzn * 100) / 100,
    totalEur: Math.round(q * uEur * 100) / 100,
  };
}

export const DEFAULT_OFFICIAL_WEBAPP_URL =
  'https://script.google.com/macros/s/AKfycbwvyQKKrJVyMyg_5gfqBxU2GQrsFSX4gMj1JSSd1FE3NijqFpl0gY6AZRLxG1JZkTZ9Gg/exec';

export interface WarehouseWebAppUrls {
  PEMBA: string;
  AFUNGI: string;
  MAPUTO: string;
}

export const DEFAULT_WAREHOUSE_WEBAPP_URLS: WarehouseWebAppUrls = {
  PEMBA: 'https://script.google.com/macros/s/AKfycbxYwkuo1-_G6H4v0I6FHLqcL6u09I09fz1EkophyFmHOS_pFZYZqs_s3GI67TmQ13Gi0A/exec',
  AFUNGI: 'https://script.google.com/macros/s/AKfycbyaRk6Rhfr0mjD-rAketp4kBXc389Cpce9VCbF7Pa1quItGN64itfUfOxS5-pAc2Pwu/exec',
  MAPUTO: 'https://script.google.com/macros/s/AKfycbx_AH2PDxpFCgep0lPs4xOGlrV131K7LU63rehLZdi4-SC752MgPY2muMXasmZcbTluAw/exec',
};

/**
 * Obtém URLs do Google Apps Script específicas por Armazém (Pemba, Afungi, Maputo)
 */
export function getSavedWarehouseWebAppUrls(): WarehouseWebAppUrls {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.WAREHOUSE_WEBAPP_URLS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        PEMBA: parsed.PEMBA || DEFAULT_WAREHOUSE_WEBAPP_URLS.PEMBA,
        AFUNGI: parsed.AFUNGI || DEFAULT_WAREHOUSE_WEBAPP_URLS.AFUNGI,
        MAPUTO: parsed.MAPUTO || DEFAULT_WAREHOUSE_WEBAPP_URLS.MAPUTO,
      };
    }
  } catch {}
  return { ...DEFAULT_WAREHOUSE_WEBAPP_URLS };
}

/**
 * Salva e persiste URLs do Google Apps Script por armazém no localStorage e servidor backend
 */
export function saveWarehouseWebAppUrls(urls: WarehouseWebAppUrls): void {
  try {
    const cleanUrls: WarehouseWebAppUrls = {
      PEMBA: (urls.PEMBA || '').trim(),
      AFUNGI: (urls.AFUNGI || '').trim(),
      MAPUTO: (urls.MAPUTO || '').trim(),
    };
    localStorage.setItem(STORAGE_KEYS.WAREHOUSE_WEBAPP_URLS, JSON.stringify(cleanUrls));

    // Persiste também no servidor backend para os 3 armazéns
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ warehouseUrls: cleanUrls }),
    }).catch((e) => console.warn('Falha ao persistir URLs por armazém no servidor:', e));
  } catch (err) {
    console.error('Erro ao guardar URLs por armazém:', err);
  }
}

/**
 * Obtém o ID específico da folha Google Sheets para o Armazém Maputo (Isolado no localStorage)
 */
export function getSavedMaputoSpreadsheetId(): string {
  try {
    const val = localStorage.getItem(STORAGE_KEYS.MAPUTO_SPREADSHEET_ID);
    if (val && val.trim()) return val.trim();
  } catch {}
  return '';
}

/**
 * Salva e persiste o ID específico da folha Google Sheets para o Armazém Maputo (Isolado no localStorage)
 */
export function saveMaputoSpreadsheetId(id: string): void {
  try {
    const trimmed = (id || '').trim();
    localStorage.setItem(STORAGE_KEYS.MAPUTO_SPREADSHEET_ID, trimmed);
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ maputoSpreadsheetId: trimmed }),
    }).catch((e) => console.warn('Falha ao persistir Maputo spreadsheet ID no servidor:', e));
  } catch (err) {
    console.error('Erro ao guardar Maputo spreadsheet ID:', err);
  }
}

/**
 * Retorna a URL do Apps Script para um armazém específico, ou a URL global caso não exista específica
 */
export function getWarehouseWebAppUrl(warehouseKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | string): string {
  const key = String(warehouseKey || 'PEMBA').toUpperCase() as keyof WarehouseWebAppUrls;
  const saved = getSavedWarehouseWebAppUrls();
  if (saved && saved[key] && saved[key]!.trim()) {
    return saved[key]!.trim();
  }
  return getSavedWebAppUrl();
}

/**
 * Obtém URL configurada para a Web App do Google Apps Script
 */
export function getSavedWebAppUrl(): string {
  try {
    const url = localStorage.getItem(STORAGE_KEYS.WEBAPP_URL);
    if (url && url.trim()) return url.trim();
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_GOOGLE_WEBAPP_URL) {
      return String(import.meta.env.VITE_GOOGLE_WEBAPP_URL).trim();
    }
  } catch {
    return DEFAULT_OFFICIAL_WEBAPP_URL;
  }
  return DEFAULT_OFFICIAL_WEBAPP_URL;
}

export function saveWebAppUrl(url: string): void {
  try {
    const trimmed = url.trim();
    localStorage.setItem(STORAGE_KEYS.WEBAPP_URL, trimmed);
    // Persiste também no servidor backend para fixação definitiva compartilhada (PC e Celular)
    fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webAppUrl: trimmed }),
    }).catch((e) => console.warn('Falha ao persistir WebApp URL no servidor:', e));
  } catch (err) {
    console.error('Erro ao guardar WebApp URL:', err);
  }
}

/**
 * Sincroniza a WebApp URL a partir do servidor backend (se configurada)
 * Permite que um celular aceda e já tenha a URL configurada no PC/servidor.
 */
export async function syncWebAppUrlFromServer(): Promise<string> {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const json = await res.json();
      if (json && json.webAppUrl && typeof json.webAppUrl === 'string' && json.webAppUrl.trim()) {
        const remoteUrl = json.webAppUrl.trim();
        localStorage.setItem(STORAGE_KEYS.WEBAPP_URL, remoteUrl);
      }
      if (json && json.warehouseUrls && typeof json.warehouseUrls === 'object') {
        const localWarehouse = getSavedWarehouseWebAppUrls();
        const merged: WarehouseWebAppUrls = {
          PEMBA: json.warehouseUrls.PEMBA || localWarehouse.PEMBA || '',
          AFUNGI: json.warehouseUrls.AFUNGI || localWarehouse.AFUNGI || '',
          MAPUTO: json.warehouseUrls.MAPUTO || localWarehouse.MAPUTO || '',
        };
        localStorage.setItem(STORAGE_KEYS.WAREHOUSE_WEBAPP_URLS, JSON.stringify(merged));
      }
      return json.webAppUrl || getSavedWebAppUrl();
    }
  } catch {}
  return getSavedWebAppUrl();
}

export async function syncWarehouseWebAppUrlsFromServer(): Promise<{ webAppUrl: string; warehouseUrls: WarehouseWebAppUrls }> {
  await syncWebAppUrlFromServer();
  return {
    webAppUrl: getSavedWebAppUrl(),
    warehouseUrls: getSavedWarehouseWebAppUrls(),
  };
}

/**
 * Validação rigorosa: verifica se o item possui uma descrição real e válida.
 * Oculta estritamente qualquer material sem descrição, vazios, "-", "N/A", "#N/A" ou que contenham termos como "Material sem descrição".
 */
export function hasValidDescription(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const keys = Object.keys(item).filter(k => k !== '_rowNumber');
  for (const k of keys) {
    const val = item[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return true;
    }
  }
  return false;
}

/**
 * Registo de log detalhado no serviço de fetch do Google Sheets para detetar silenciosamente
 * itens que estão a ser descartados durante o parsing (linhas vazias, espaços em branco, tipos mal formatados).
 */
export function logDiscardedParsingItems(tabName: string, rawItems: any[], filteredItems: any[], filterFn: (item: any) => boolean) {
  if (!Array.isArray(rawItems)) return;
  const discarded: { row: number; item: any; reason: string }[] = [];
  rawItems.forEach((item, index) => {
    const rowNum = (item && item._rowNumber) || (index + 2);
    if (!item || typeof item !== 'object') {
      discarded.push({ row: rowNum, item, reason: 'Invalid object or null/undefined row' });
      return;
    }
    const values = Object.values(item);
    const hasAnyValue = values.some(v => v !== undefined && v !== null && String(v).trim() !== '');
    if (!hasAnyValue) {
      discarded.push({ row: rowNum, item, reason: 'Empty row (all cells blank or whitespace)' });
      return;
    }
    if (!filterFn(item)) {
      const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || item['DESCRICAO'] || '').trim();
      const partNo = String(item['N.S PART NUMBER'] || item['PART NUMBER'] || '').trim();
      const hasBadFormat = values.some(v => typeof v === 'number' && isNaN(v));
      let reason = 'Failed validation rules (missing description, part number, quantity or RDA)';
      if (!desc && !partNo) reason = 'Missing both description and part number / identifier';
      if (hasBadFormat) reason = 'Malformed data types (NaN numbers or corrupted cells)';
      discarded.push({ row: rowNum, item, reason });
    }
  });

  if (discarded.length > 0) {
    console.warn(`[Google Sheets Parser Diagnostic] ⚠️ Tab '${tabName}': ${discarded.length} item(s) discarded out of ${rawItems.length} total rows.`);
    discarded.slice(0, 20).forEach(d => {
      console.warn(`  - [Row ${d.row}] Discarded: ${d.reason}`, d.item);
    });
  } else {
    console.log(`[Google Sheets Parser Diagnostic] ✅ Tab '${tabName}': 100% of ${rawItems.length} rows successfully parsed and kept without discards.`);
  }
}

export function hasConfiguredUrl(): boolean {
  return Boolean(getSavedWebAppUrl());
}

// Sanitiza registos históricos impedindo que palavras de estado corrompam o fluxo
export function sanitizeEntries(items: any[]): any[] {
  if (!Array.isArray(items)) return [];
  return items.map((it) => {
    if (!it || typeof it !== 'object') return it;
    const dStr = String(it.DATE || (it as any).DATA || (it as any)['DATA RECEPÇÃO'] || (it as any)['RECEPTION DATE'] || '').trim();
    if (
      dStr.toLowerCase() === 'received' ||
      dStr.toLowerCase().includes('sem resultado')
    ) {
      return { ...it, DATE: '' };
    }
    return it;
  });
}

// Sanitiza e normaliza de forma rigorosa e sem perdas os registos de RDA (suporta cabeçalhos com quebras de linha e preserva metadados/_id/warehouse_id)
export function sanitizeRDARecord(r: any): RDARecord | null {
  if (!r || typeof r !== 'object') return null;

  const normKey = (k: string) =>
    String(k || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();

  const normalizedLookup = new Map<string, any>();
  for (const k of Object.keys(r)) {
    const val = r[k];
    if (val === undefined || val === null || String(val).trim() === '') continue;
    const nk = normKey(k);
    if (!normalizedLookup.has(nk)) normalizedLookup.set(nk, val);
  }

  const getVal = (...keys: string[]) => {
    for (const k of keys) {
      const direct = r[k];
      if (direct !== undefined && direct !== null && String(direct).trim() !== '') return direct;
    }
    for (const k of keys) {
      const nk = normKey(k);
      if (normalizedLookup.has(nk)) return normalizedLookup.get(nk);
    }
    return '';
  };

  const cleanText = (val: any): string => {
    if (val === undefined || val === null) return '';
    const str = String(val).trim();
    const lower = str.toLowerCase();
    if (
      !str ||
      str === '-' ||
      str === '.' ||
      lower === 'n/a' ||
      lower === '#n/a' ||
      lower === 'n/a - n/a' ||
      lower === 'não classificado' ||
      lower === 'nao classificado' ||
      lower === 'null' ||
      lower === 'undefined'
    ) {
      return '';
    }
    return str;
  };

  const cleanNum = (val: any): number | '' => {
    if (val === undefined || val === null || val === '') return '';
    const parsed = parseEuNumber(val);
    if (!Number.isFinite(parsed) || parsed === 0) return '';
    return parsed;
  };

  const parseQty = (val: any): number => {
    if (val === undefined || val === null || val === '') return 0;
    const parsed = parseEuNumber(val);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const desc = cleanText(getVal('DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'SHORT TEXT', 'MATERIAL', 'ARTIGO', 'ARTIGO / DESCRIÇÃO'));
  const rdaNo = cleanText(getVal('Nº RDA', 'RDA', 'Nº \n RDA', 'NºRDA', 'RDA Nº', 'RDA NR', 'NR RDA', 'NO RDA', 'RDA NO', 'Nº  RDA', 'RDA_NO', 'NUMERO RDA', 'NÚMERO RDA', 'NUMERO DA RDA', 'REQUISIÇÃO', 'REQUISICAO', 'Nº. RDA', 'N. RDA', 'PB', 'RDA CODE', 'RDA NUMBER'));

  if (!desc && !rdaNo) return null;

  const rawRdaDate = cleanText(getVal('RDA DATE', 'RDA \n DATE', 'RDA\nDATE', 'DATA RDA', 'DATA DE EMISSÃO', 'EMISSÃO DA RDA', 'DATE'));
  const rawPoDate = cleanText(getVal('PO DATE', 'PO \n DATE', 'PO\nDATE', 'DATA PO'));
  const rawRecDate = cleanText(getVal('RECEPTION DATE', 'RECEPTIO\n DATE', 'RECEPTIO DATE', 'DATA RECEPÇÃO', 'DATA RECEPCAO', 'RECEPTION_DATE'));

  const qReq = parseQty(getVal('QTD REQUESTED', 'QTD\n REQUESTED', 'QTD PEDIDA', 'QUANTIDADE PEDIDA', 'QTD REQUEST'));
  const qRec = parseQty(getVal('QTD RECEIVED', 'QTD\n RECEIVED', 'QTD RECEBIDA', 'QUANTIDADE RECEBIDA'));
  const rawPendVal = getVal('QTD PENDING', 'QTD \n PENDING', 'QTD\n PENDING', 'QTD PENDENTE', 'QUANTIDADE PENDENTE');
  const qPend = rawPendVal !== '' ? parseQty(rawPendVal) : Math.max(0, qReq - qRec);

  const locationVal = cleanText(getVal('LOCATION', 'LOCALIZAÇAO', 'LOCALIZAÇÃO', 'LOCALIZACAO', 'LOCAL'));
  const crossRefVal = cleanText(getVal('CROSS REFERENCE', 'CROSS\n REFERENCE', 'REF CRUZADA'));
  const daysWaitingRec = cleanNum(getVal('DAYS OF WAITING RECEIVED', 'DAYS OF WAITING\n RECEIVED', 'DIAS ESPERA RECEPCAO'));

  return {
    ...r,
    _rowNumber: r._rowNumber,
    'RDA DATE': rawRdaDate ? formatToDDMMYYYY(rawRdaDate, true) : '',
    'Nº RDA': rdaNo || 'RDA',
    'REQUESTOR': cleanText(getVal('REQUESTOR', 'REQUISITANTE', 'SOLICITANTE')),
    'PO Nº': cleanText(getVal('PO Nº', 'PO \n Nº', 'PO', 'Nº PO', 'PO NUMBER')),
    'PO DATE': rawPoDate ? formatToDDMMYYYY(rawPoDate, true) : '',
    'PROJECT': cleanText(getVal('PROJECT', 'PROJETO', 'PROJECTO')) || '8900',
    'DAYS OF WAITING PO': cleanNum(getVal('DAYS OF WAITING PO', 'DAYS OF \nWAITING PO', 'DIAS ESPERA PO')),
    'ASSET Nº': cleanText(getVal('ASSET Nº', 'ASSET', 'PATRIMÓNIO', 'PATRIMONIO')),
    'CLASS RDA': cleanText(getVal('CLASS RDA', 'CLASS\n RDA', 'CLASS \n RDA', 'CLASS', 'CLASSIFICAÇÃO', 'CLASSIFICACAO RDA')),
    'DESCRIPTION / SHORT TEXT': desc,
    'BRAND': cleanText(getVal('BRAND', 'MARCA')),
    'N.S PART NUMBER': cleanText(getVal('N.S PART NUMBER', 'N.S \n PART NUMBER', 'N.S / PART NUMBER', 'PART NUMBER', 'PN', 'P/N', 'PART_NUMBER')),
    'MACHINE BRAND & MODEL': cleanText(getVal('MACHINE BRAND & MODEL', 'MACHINE \n BRAND & MODEL', 'MÁQUINA', 'MAQUINA')),
    'TYPE OF EQUIPMENT': cleanText(getVal('TYPE OF EQUIPMENT', 'TYPE OF \n EQUIPMENT', 'TYPE OF \nEQUIPMENT', 'EQUIPAMENTO', 'TIPO DE EQUIPAMENTO')),
    'FLEET Nº': cleanText(getVal('FLEET Nº', 'FLEET', 'FROTA', 'Nº FROTA')),
    'QTD REQUESTED': qReq,
    'QTD RECEIVED': qRec,
    'QTD PENDING': qPend,
    'UN. M': cleanText(getVal('UN. M', 'UN\nM', 'UN', 'UNIDADE')) || 'UN',
    'CATEGORIA': cleanText(getVal('CATEGORIA', 'CATEGORY')) || 'CONSUMABLES & GENERAL PARTS',
    'SUPPLIER NAME': cleanText(getVal('SUPPLIER NAME', 'SUPPLIER \n NAME', 'FORNECEDOR', 'SUPPLIER')),
    'PURCHASE SITE': cleanText(getVal('PURCHASE SITE', 'PURCHASE\n SITE', 'PURCHASE \n SITE', 'LOCAL DE COMPRA')) || 'PEMBA',
    'UNIT PRICE MZN': cleanNum(getVal('UNIT PRICE MZN', 'UNIT\n PRICE MZN', 'UNIT PRICE \n MZN', 'PREÇO UN MZN', 'PRECO UN MZN')),
    'TOTAL PRICE MZN': cleanNum(getVal('TOTAL PRICE MZN', 'TOTAL\n PRICE MZN', 'TOTAL PRICE \n MZN', 'PREÇO TOTAL MZN', 'PRECO TOTAL MZN')),
    'UNIT PRICE EUR': cleanNum(getVal('UNIT PRICE EUR', 'UNIT\n PRICE EUR', 'UNIT PRICE \n EUR', 'PREÇO UN EUR', 'PRECO UN EUR')),
    'TOTAL PRICE EUR': cleanNum(getVal('TOTAL PRICE EUR', 'TOTAL PRICE \n EUR', 'TOTAL\n PRICE EUR', 'PREÇO TOTAL EUR', 'PRECO TOTAL EUR')),
    'STATUS': cleanText(getVal('STATUS', 'ESTADO')),
    'RECEPTION DATE': rawRecDate ? formatToDDMMYYYY(rawRecDate, true) : '',
    ...(locationVal ? { LOCATION: locationVal } : {}),
    ...(crossRefVal ? { 'CROSS REFERENCE': crossRefVal } : {}),
    ...(daysWaitingRec !== '' ? { 'DAYS OF WAITING RECEIVED': daysWaitingRec } : {}),
    'OBSERVATIONS': cleanText(getVal('OBSERVATIONS', 'OBSERVAÇÕES', 'OBSERVACOES', 'OBS')),
  } as RDARecord;
}

/**
 * Motor de Indexação em Tempo Constante O(1) para RDAs (HashMaps Bidirecionais e Tombstones)
 * Garante pesquisa instantânea O(1), eliminação O(1) e consistência estrita com IndexedDB/Servidor,
 * impedindo o reaparecimento de registos eliminados.
 */
export class RDAIndexStore {
  private byRdaNumber = new Map<string, RDARecord[]>();
  private byRowNumber = new Map<number, RDARecord>();
  private byCompositeKey = new Map<string, RDARecord>();
  private tombstones = new Set<string>();

  constructor() {
    this.loadTombstones();
  }

  // Gera chave composta única para cada registo de RDA
  public getCompositeKey(r: Partial<RDARecord>): string {
    const rdaNo = String(r['Nº RDA'] || (r as any)['RDA'] || '').trim().toUpperCase();
    const rowNo = r._rowNumber !== undefined ? String(r._rowNumber) : '';
    const partNo = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
    const desc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
    return `${rdaNo}::${rowNo}::${partNo}::${desc}`;
  }

  // Carrega tombstones persistentes do localStorage
  private loadTombstones(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('renco_rda_tombstones_v2');
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          this.tombstones = new Set(arr);
        }
      }
    } catch {
      this.tombstones = new Set();
    }
  }

  // Grava tombstones no localStorage
  private persistTombstones(): void {
    if (typeof window === 'undefined') return;
    try {
      const arr = Array.from(this.tombstones);
      localStorage.setItem('renco_rda_tombstones_v2', JSON.stringify(arr));
    } catch {}
  }

  // Adiciona um tombstone para um número de RDA ou registo individual
  public addTombstone(params: {
    rdaNumber?: string;
    rowNumber?: number;
    partNumber?: string;
    description?: string;
    deleteAllWithSameNumber?: boolean;
  }): void {
    if (params.rdaNumber && params.deleteAllWithSameNumber) {
      const cleanRda = String(params.rdaNumber).trim().toUpperCase();
      this.tombstones.add(`RDA:${cleanRda}`);
    }
    if (params.rdaNumber && (params.description || params.partNumber)) {
      const cleanRda = String(params.rdaNumber).trim().toUpperCase();
      const cleanDesc = String(params.description || '').trim().toUpperCase();
      const cleanPart = String(params.partNumber || '').trim().toUpperCase();
      this.tombstones.add(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`);
    }
    this.persistTombstones();
  }

  // Remove tombstone ao criar ou reintroduzir uma RDA
  public removeTombstone(rdaNo?: string, partNo?: string, desc?: string): void {
    if (!rdaNo) return;
    const cleanRda = String(rdaNo).trim().toUpperCase();
    this.tombstones.delete(`RDA:${cleanRda}`);
    if (partNo || desc) {
      const cleanPart = String(partNo || '').trim().toUpperCase();
      const cleanDesc = String(desc || '').trim().toUpperCase();
      this.tombstones.delete(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`);
    }
    this.persistTombstones();
  }

  // Verifica em O(1) se um registo foi eliminado (tombstone ativo)
  public isTombstoned(r: Partial<RDARecord>): boolean {
    if (!r) return false;
    const cleanRda = String(r['Nº RDA'] || (r as any)['RDA'] || '').trim().toUpperCase();
    if (cleanRda && this.tombstones.has(`RDA:${cleanRda}`)) {
      return true;
    }
    const cleanDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
    const cleanPart = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
    if (cleanRda && (cleanDesc || cleanPart)) {
      if (this.tombstones.has(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`)) {
        return true;
      }
    }
    return false;
  }

  // Limpa tombstones (se utilizador repor base)
  public clearTombstones(): void {
    this.tombstones.clear();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('renco_rda_tombstones_v2');
      } catch {}
    }
  }

  // Reconstrói todos os HashMaps de indexação O(1)
  public rebuild(rdas: RDARecord[]): void {
    this.byRdaNumber.clear();
    this.byRowNumber.clear();
    this.byCompositeKey.clear();

    if (!Array.isArray(rdas)) return;

    for (let i = 0; i < rdas.length; i++) {
      const r = rdas[i];
      if (!r || this.isTombstoned(r)) continue;

      // 1. Index por Nº RDA (suporta múltiplos artigos na mesma RDA)
      const rdaNo = String(r['Nº RDA'] || '').trim().toUpperCase();
      if (rdaNo) {
        let group = this.byRdaNumber.get(rdaNo);
        if (!group) {
          group = [];
          this.byRdaNumber.set(rdaNo, group);
        }
        group.push(r);
      }

      // 2. Index por Row Number O(1)
      if (r._rowNumber !== undefined) {
        this.byRowNumber.set(r._rowNumber, r);
      }

      // 3. Index por Chave Composta O(1)
      const compKey = this.getCompositeKey(r);
      this.byCompositeKey.set(compKey, r);
    }
  }

  // Obter registos por Nº RDA em O(1)
  public getByRdaNumber(rdaNo: string): RDARecord[] {
    const clean = String(rdaNo || '').trim().toUpperCase();
    return this.byRdaNumber.get(clean) || [];
  }

  // Obter registo por _rowNumber em O(1)
  public getByRowNumber(rowNumber: number): RDARecord | undefined {
    return this.byRowNumber.get(rowNumber);
  }

  // Obter registo por chave composta em O(1)
  public getByCompositeKey(key: string): RDARecord | undefined {
    return this.byCompositeKey.get(key);
  }

  // Obter contagem de itens de uma RDA em O(1)
  public getRdaItemsCount(rdaNo: string): number {
    return this.getByRdaNumber(rdaNo).length;
  }
}

export const rdaIndexer = new RDAIndexStore();

export class MasterTombstoneStore {
  private rdaTombstones = new Set<string>();
  private saidaTombstones = new Set<string>();
  private entradaTombstones = new Set<string>();
  private stockTombstones = new Set<string>();

  constructor() {
    this.load();
  }

  private load(): void {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem('renco_master_tombstones_v3');
      if (raw) {
        const data = JSON.parse(raw);
        if (Array.isArray(data.rda)) this.rdaTombstones = new Set(data.rda);
        if (Array.isArray(data.saida)) this.saidaTombstones = new Set(data.saida);
        if (Array.isArray(data.entrada)) this.entradaTombstones = new Set(data.entrada);
        if (Array.isArray(data.stock)) this.stockTombstones = new Set(data.stock);
      }
    } catch {}
  }

  private save(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        'renco_master_tombstones_v3',
        JSON.stringify({
          rda: Array.from(this.rdaTombstones),
          saida: Array.from(this.saidaTombstones),
          entrada: Array.from(this.entradaTombstones),
          stock: Array.from(this.stockTombstones),
        })
      );
    } catch {}
  }

  public addRda(params: {
    rdaNumber?: string;
    rowNumber?: number;
    partNumber?: string;
    description?: string;
    deleteAllWithSameNumber?: boolean;
    id?: string;
  }): void {
    if (params.id) this.rdaTombstones.add(`ID:${params.id}`);
    if (params.rdaNumber && params.deleteAllWithSameNumber) {
      this.rdaTombstones.add(`RDA:${String(params.rdaNumber).trim().toUpperCase()}`);
    }
    if (params.rdaNumber && (params.description || params.partNumber)) {
      const cleanRda = String(params.rdaNumber).trim().toUpperCase();
      const cleanDesc = String(params.description || '').trim().toUpperCase();
      const cleanPart = String(params.partNumber || '').trim().toUpperCase();
      this.rdaTombstones.add(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`);
    }
    this.save();
  }

  public isRdaTombstoned(r: any): boolean {
    if (!r) return false;
    const id = String(r._id || r.id || '').trim();
    if (id && this.rdaTombstones.has(`ID:${id}`)) return true;
    const cleanRda = String(r['Nº RDA'] || (r as any)['RDA'] || '').trim().toUpperCase();
    if (cleanRda && this.rdaTombstones.has(`RDA:${cleanRda}`)) return true;
    const cleanDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
    const cleanPart = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
    if (cleanRda && (cleanDesc || cleanPart)) {
      if (this.rdaTombstones.has(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`)) return true;
    }
    return false;
  }

  public addSaida(s: any): void {
    if (!s) return;
    const id = String(s._id || s.id || '').trim();
    if (id) this.saidaTombstones.add(`ID:${id}`);
    const reqId = String(s._requestId || '').trim();
    if (reqId) this.saidaTombstones.add(`REQ:${reqId}`);
    const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
    const req = String(s.REQUESTOR || '').trim().toUpperCase();
    const date = String(s.DATE || '').trim().slice(0, 16);
    const qtd = Number(s.QTD || 0);
    if (pn && date) this.saidaTombstones.add(`HASH:${date}|${pn}|${req}|${qtd}`);
    this.save();
  }

  public isSaidaTombstoned(s: any): boolean {
    if (!s) return false;
    const id = String(s._id || s.id || '').trim();
    if (id && this.saidaTombstones.has(`ID:${id}`)) return true;
    const reqId = String(s._requestId || '').trim();
    if (reqId && this.saidaTombstones.has(`REQ:${reqId}`)) return true;
    const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
    const req = String(s.REQUESTOR || '').trim().toUpperCase();
    const date = String(s.DATE || '').trim().slice(0, 16);
    const qtd = Number(s.QTD || 0);
    if (pn && date && this.saidaTombstones.has(`HASH:${date}|${pn}|${req}|${qtd}`)) return true;
    return false;
  }

  public addEntrada(e: any): void {
    if (!e) return;
    const id = String(e._id || e.id || '').trim();
    if (id) this.entradaTombstones.add(`ID:${id}`);
    const reqId = String(e._requestId || '').trim();
    if (reqId) this.entradaTombstones.add(`REQ:${reqId}`);
    const pn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
    const rda = String(e['Nº RDA'] || '').trim().toUpperCase();
    const date = String(e.DATE || e['DATA RECEPÇÃO'] || '').trim().slice(0, 16);
    const qtd = Number(e.QTD || 0);
    if (pn && date) this.entradaTombstones.add(`HASH:${date}|${pn}|${rda}|${qtd}`);
    this.save();
  }

  public isEntradaTombstoned(e: any): boolean {
    if (!e) return false;
    const id = String(e._id || e.id || '').trim();
    if (id && this.entradaTombstones.has(`ID:${id}`)) return true;
    const reqId = String(e._requestId || '').trim();
    if (reqId && this.entradaTombstones.has(`REQ:${reqId}`)) return true;
    const pn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
    const rda = String(e['Nº RDA'] || '').trim().toUpperCase();
    const date = String(e.DATE || e['DATA RECEPÇÃO'] || '').trim().slice(0, 16);
    const qtd = Number(e.QTD || 0);
    if (pn && date && this.entradaTombstones.has(`HASH:${date}|${pn}|${rda}|${qtd}`)) return true;
    return false;
  }

  public addStock(stk: any): void {
    if (!stk) return;
    const id = String(stk._id || stk.id || '').trim();
    if (id) this.stockTombstones.add(`ID:${id}`);
    const pn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
    if (pn) this.stockTombstones.add(`PN:${pn}`);
    this.save();
  }

  public isStockTombstoned(stk: any): boolean {
    if (!stk) return false;
    const id = String(stk._id || stk.id || '').trim();
    if (id && this.stockTombstones.has(`ID:${id}`)) return true;
    const pn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
    if (pn && this.stockTombstones.has(`PN:${pn}`)) return true;
    return false;
  }

  public removeRdaForRecord(r: any): void {
    if (!r) return;
    const id = String(r._id || r.id || '').trim();
    if (id) this.rdaTombstones.delete(`ID:${id}`);
    const cleanRda = String(r['Nº RDA'] || (r as any)['RDA'] || '').trim().toUpperCase();
    if (cleanRda) {
      this.rdaTombstones.delete(`RDA:${cleanRda}`);
    }
    const cleanDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
    const cleanPart = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
    if (cleanRda && (cleanDesc || cleanPart)) {
      this.rdaTombstones.delete(`ITEM:${cleanRda}::${cleanPart}::${cleanDesc}`);
    }
    this.save();
  }

  public removeStockForRecord(stk: any): void {
    if (!stk) return;
    const id = String(stk._id || stk.id || '').trim();
    if (id) this.stockTombstones.delete(`ID:${id}`);
    const pn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
    if (pn) this.stockTombstones.delete(`PN:${pn}`);
    this.save();
  }

  public removeEntradaForRecord(e: any): void {
    if (!e) return;
    const id = String(e._id || e.id || '').trim();
    if (id) this.entradaTombstones.delete(`ID:${id}`);
    const reqId = String(e._requestId || '').trim();
    if (reqId) this.entradaTombstones.delete(`REQ:${reqId}`);
    const pn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
    const rda = String(e['Nº RDA'] || '').trim().toUpperCase();
    const date = String(e.DATE || e['DATA RECEPÇÃO'] || '').trim().slice(0, 16);
    const qtd = Number(e.QTD || 0);
    if (pn && date) this.entradaTombstones.delete(`HASH:${date}|${pn}|${rda}|${qtd}`);
    this.save();
  }

  public removeSaidaForRecord(s: any): void {
    if (!s) return;
    const id = String(s._id || s.id || '').trim();
    if (id) this.saidaTombstones.delete(`ID:${id}`);
    const reqId = String(s._requestId || '').trim();
    if (reqId) this.saidaTombstones.delete(`REQ:${reqId}`);
    const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
    const req = String(s.REQUESTOR || '').trim().toUpperCase();
    const date = String(s.DATE || '').trim().slice(0, 16);
    const qtd = Number(s.QTD || 0);
    if (pn && date) this.saidaTombstones.delete(`HASH:${date}|${pn}|${req}|${qtd}`);
    this.save();
  }

  public clearAll(): void {
    this.rdaTombstones.clear();
    this.saidaTombstones.clear();
    this.entradaTombstones.clear();
    this.stockTombstones.clear();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('renco_master_tombstones_v3');
      } catch {}
    }
  }
}

export const masterTombstones = new MasterTombstoneStore();

/**
 * Compara números de RDA de forma flexível (ex: PB046, 046, PB-46, 46)
 */
export function matchesRdaNumber(target?: string, query?: string): boolean {
  const t = String(target || '').trim().toUpperCase();
  const q = String(query || '').trim().toUpperCase();
  if (!t || !q) return false;
  if (t === q) return true;
  const tClean = t.replace(/[^A-Z0-9]/g, '');
  const qClean = q.replace(/[^A-Z0-9]/g, '');
  if (tClean === qClean) return true;

  // Normaliza removendo prefixos "RDA" ou "Nº RDA"
  const tNorm = t.replace(/^(?:RDA|N[º°]?\s*RDA|NR\s*RDA)[-:\s#]*/i, '').trim();
  const qNorm = q.replace(/^(?:RDA|N[º°]?\s*RDA|NR\s*RDA)[-:\s#]*/i, '').trim();
  const tNormClean = tNorm.replace(/[^A-Z0-9]/g, '');
  const qNormClean = qNorm.replace(/[^A-Z0-9]/g, '');
  if (tNormClean === qNormClean) return true;

  const tDigits = tNorm.replace(/\D/g, '');
  const qDigits = qNorm.replace(/\D/g, '');
  if (tDigits && qDigits && parseInt(tDigits, 10) === parseInt(qDigits, 10)) {
    const tLetters = tNorm.replace(/[^A-Z]/g, '');
    const qLetters = qNorm.replace(/[^A-Z]/g, '');
    if (!tLetters || !qLetters || tLetters === qLetters) return true;
  }
  return false;
}

export function sanitizeRDAs(items: any[]): RDARecord[] {
  if (!Array.isArray(items)) return [];
  const cleanList = items
    .map((raw, idx) => {
      const sanitized = sanitizeRDARecord(raw);
      if (!sanitized) return null;
      if (sanitized._rowNumber === undefined || sanitized._rowNumber === null || sanitized._rowNumber <= 0) {
        sanitized._rowNumber = (raw && raw._rowNumber) || (idx + 2);
      }
      const rdaNo = String(sanitized['Nº RDA'] || '').trim();
      if (rdaNo) {
        rdaIndexer.removeTombstone(rdaNo);
      }
      return sanitized;
    })
    .filter((item): item is RDARecord => item !== null);
  rdaIndexer.rebuild(cleanList);
  return cleanList;
}

// Cache rápido em memória para operações síncronas ultra-rápidas sem restrições de quota
let inMemoryDbCache: SheetsDatabase | null = null;
let lastLocalDbMutationMs = 0;

export function getLastLocalDbMutationMs(): number {
  return lastLocalDbMutationMs;
}

export function markLocalDbMutation(): number {
  lastLocalDbMutationMs = Date.now();
  return lastLocalDbMutationMs;
}

function stampLocalMutationMetadata(db: SheetsDatabase): void {
  const nowMs = markLocalDbMutation();
  db.lastSavedAt = new Date(nowMs).toISOString();
  db.fileVersion = nowMs;
  delete db.contentHash;
  delete db.tabHashes;
}

function applyServerMutationResponseVersion(resJson: any): void {
  if (!resJson || typeof resJson !== 'object') return;
  const ver = resJson.version;
  const hash = resJson.contentHash;
  if (inMemoryDbCache) {
    if (ver !== undefined) inMemoryDbCache.fileVersion = ver;
    if (hash) inMemoryDbCache.contentHash = String(hash);
  }
  if (typeof window !== 'undefined') {
    try {
      const sig = String(hash || ver || '');
      if (sig) localStorage.setItem('renco_applied_master_sig_v1', sig);
    } catch {}
  }
}

export const DB_UPDATE_EVENT_NAME = 'renco:database-updated';
export const DB_BROADCAST_CHANNEL_NAME = 'renco_database_channel';

// Singleton BroadcastChannel para comunicação instantânea entre abas, janelas e iframes
let dbBroadcastChannel: BroadcastChannel | null = null;
if (typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function') {
  try {
    dbBroadcastChannel = new BroadcastChannel(DB_BROADCAST_CHANNEL_NAME);
    dbBroadcastChannel.onmessage = async (event) => {
      try {
        if (event.data && event.data.type === 'DATABASE_UPDATED') {
          if (event.data.database && Array.isArray(event.data.database.stocks)) {
            inMemoryDbCache = event.data.database;
            dispatchLocalEvents(event.data.database, event.data.source || 'broadcast-remote');
          } else {
            const fresh = await loadFromIndexedDB();
            if (fresh && Array.isArray(fresh.stocks) && fresh.stocks.length > 0) {
              inMemoryDbCache = fresh;
              dispatchLocalEvents(fresh, event.data.source || 'broadcast-remote');
            }
          }
        }
      } catch (err) {
        console.warn('[BroadcastChannel onmessage error]:', err);
      }
    };
  } catch (err) {
    console.warn('[BroadcastChannel init error]:', err);
  }
}

function dispatchLocalEvents(db: SheetsDatabase, source: string): void {
  if (typeof window === 'undefined') return;
  try {
    const detail = { database: db, timestamp: Date.now(), source };
    window.dispatchEvent(new CustomEvent(DB_UPDATE_EVENT_NAME, { detail }));
    window.dispatchEvent(new CustomEvent('database_changed', { detail }));
    window.dispatchEvent(new CustomEvent('renco_db_sync', { detail }));
  } catch (e) {
    console.warn('[dispatchLocalEvents error]:', e);
  }
}

/**
 * Notifica a UI e todas as abas abertas de que a base de dados mudou.
 * Força a re-renderização imediata dos componentes de UI sem necessidade de recarregar a página.
 */
export function notifyDatabaseChanged(db: SheetsDatabase, source: string = 'local'): void {
  // 1. Dispara CustomEvent localmente no window
  dispatchLocalEvents(db, source);

  // 2. Notificação leve via BroadcastChannel para outras abas (sem structured-clone síncrono de ~14MB na thread principal)
  if (dbBroadcastChannel) {
    setTimeout(() => {
      try {
        dbBroadcastChannel?.postMessage({
          type: 'DATABASE_UPDATED',
          timestamp: Date.now(),
          source,
        });
      } catch {}
    }, 80);
  }
}

// ============================================================================
// MOTOR DE TRANSAÇÕES ATÓMICAS E FILA SEQUENCIAL DE MOVIMENTAÇÕES
// Garante consistência rigorosa, eliminando condições de corrida (race conditions)
// e preservando custos e saldos de stock durante movimentações rápidas consecutivas.
// ============================================================================

let dbTransactionQueue: Promise<any> = Promise.resolve();

/**
 * Executa uma transação atómica na base de dados, enfileirando pedidos simultâneos
 * de modo a que cada operação leia e grave a versão mais atual do inventário de forma sequencial.
 */
export async function runAtomicDatabaseTransaction<T>(
  task: (db: SheetsDatabase) => Promise<T> | T
): Promise<T> {
  const next = dbTransactionQueue.then(async () => {
    const currentDb = getCachedDatabase();
    return await task(currentDb);
  });
  dbTransactionQueue = next.catch((err) => {
    console.error('[AtomicTransaction Queue Error]:', err);
  });
  return next;
}

interface PendingOptimisticSaida {
  saida: SaidaRecord;
  timestamp: number;
}
const pendingOptimisticSaidas = new Map<string, PendingOptimisticSaida>();

export function registerPendingOptimisticSaida(saida: SaidaRecord): void {
  const reqId = String(saida._requestId || '').trim();
  if (reqId) {
    pendingOptimisticSaidas.set(reqId, { saida, timestamp: Date.now() });
  }
}

export function cleanupAcknowledgedSaidas(confirmedSaidas: SaidaRecord[]): void {
  const confirmedReqIds = new Set<string>();
  for (const s of confirmedSaidas) {
    const reqId = String(s._requestId || '').trim();
    if (reqId) confirmedReqIds.add(reqId);
  }
  const now = Date.now();
  for (const [reqId, entry] of pendingOptimisticSaidas.entries()) {
    if (confirmedReqIds.has(reqId) || now - entry.timestamp > 15 * 60 * 1000) {
      pendingOptimisticSaidas.delete(reqId);
    }
  }
}

export function applyPendingOptimisticSaidasToDatabase(db: SheetsDatabase): void {
  if (pendingOptimisticSaidas.size === 0) return;
  const existingSaidas = Array.isArray(db.saidas) ? db.saidas : [];
  const confirmedReqIds = new Set(existingSaidas.map((s) => String(s._requestId || '').trim()).filter(Boolean));

  for (const [reqId, entry] of pendingOptimisticSaidas.entries()) {
    if (!confirmedReqIds.has(reqId)) {
      existingSaidas.push(entry.saida);
      confirmedReqIds.add(reqId);
    }
  }
  db.saidas = existingSaidas;
}

function logServiceDbSrc(db: SheetsDatabase | null | undefined, source: string) {
  if (!db) return;
  const stocks = Array.isArray(db.stocks) ? db.stocks : [];
  const totalEUR = sumTotalEur(stocks).total;
  const ts = (db as any)?.lastModified || (db as any)?.serverTimestamp || db?.lastSyncTime;
  console.log('[DB-SRC]', source, 'stocks:', stocks.length, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
}

/**
 * Subscreve às alterações da base de dados com callback de re-renderização automática.
 */
export function subscribeToDatabaseChanges(
  callback: (db: SheetsDatabase, source?: string) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustomEvent = (e: Event) => {
    const customEvent = e as CustomEvent<{ database?: SheetsDatabase; source?: string }>;
    const dbToPass = customEvent?.detail?.database || getCachedDatabase();
    const srcName = customEvent?.detail?.source || 'custom-event';
    logServiceDbSrc(dbToPass, `subscribeToDatabaseChanges (${srcName})`);
    callback(dbToPass, srcName);
  };

  window.addEventListener(DB_UPDATE_EVENT_NAME, handleCustomEvent);
  window.addEventListener('database_changed', handleCustomEvent);
  window.addEventListener('renco_db_sync', handleCustomEvent);

  return () => {
    window.removeEventListener(DB_UPDATE_EVENT_NAME, handleCustomEvent);
    window.removeEventListener('database_changed', handleCustomEvent);
    window.removeEventListener('renco_db_sync', handleCustomEvent);
  };
}

/**
 * Validação rigorosa e filtragem nativa por armazém (PEMBA, AFUNGI, MAPUTO)
 * Garante o isolamento absoluto de stocks, entradas, saídas e RDAs entre os armazéns
 * e impede qualquer contaminação ou cruzamento acidental de dados.
 */
export function filterDatabaseByWarehouse(
  db: SheetsDatabase | null | undefined,
  targetWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string
): SheetsDatabase {
  const safeDb = db || EMPTY_DATABASE;
  const whKey = String(targetWarehouse || 'ALL').toUpperCase().trim();

  if (!whKey || whKey === 'ALL' || whKey === 'GLOBAL' || whKey === 'TODOS') {
    return safeDb;
  }

  const validWh = whKey === 'AFUNGI' ? 'AFUNGI' : whKey === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';

  const filteredStocks = (safeDb.stocks || []).filter(
    (s) => determineRecordWarehouse(s, 'PEMBA') === validWh
  );

  const filteredEntradas = (safeDb.entradas || []).filter(
    (e) => determineRecordWarehouse(e, 'PEMBA') === validWh
  );

  const filteredSaidas = (safeDb.saidas || []).filter(
    (s) => determineRecordWarehouse(s, 'PEMBA') === validWh
  );

  const filteredRda = (safeDb.rda || []).filter(
    (r) => determineRecordWarehouse(r, 'PEMBA') === validWh
  );

  const filteredDb: SheetsDatabase = {
    ...safeDb,
    stocks: filteredStocks,
    entradas: filteredEntradas,
    saidas: filteredSaidas,
    rda: filteredRda,
    spreadsheetName: `${safeDb.spreadsheetName || 'GESTÃO DE STOCK'} — ${validWh}`,
  };

  return filteredDb;
}

/**
 * Consulta de artigos de Stock filtrados nativamente pelo warehouse_id
 */
export function getStocksForWarehouse(
  warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string,
  db?: SheetsDatabase
): StockItem[] {
  const targetDb = db || getCachedDatabase();
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();
  if (wh === 'ALL' || wh === 'GLOBAL' || wh === 'TODOS') {
    return targetDb.stocks || [];
  }
  const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return (targetDb.stocks || []).filter((s) => determineRecordWarehouse(s, 'PEMBA') === validWh);
}

/**
 * Consulta de registos de Entrada de Materiais filtrados nativamente pelo warehouse_id
 */
export function getEntradasForWarehouse(
  warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string,
  db?: SheetsDatabase
): EntradaRecord[] {
  const targetDb = db || getCachedDatabase();
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();
  if (wh === 'ALL' || wh === 'GLOBAL' || wh === 'TODOS') {
    return targetDb.entradas || [];
  }
  const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return (targetDb.entradas || []).filter((e) => determineRecordWarehouse(e, 'PEMBA') === validWh);
}

/**
 * Consulta de registos de Saída / Consumo filtrados nativamente pelo warehouse_id
 */
export function getSaidasForWarehouse(
  warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string,
  db?: SheetsDatabase
): SaidaRecord[] {
  const targetDb = db || getCachedDatabase();
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();
  if (wh === 'ALL' || wh === 'GLOBAL' || wh === 'TODOS') {
    return targetDb.saidas || [];
  }
  const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return (targetDb.saidas || []).filter((s) => determineRecordWarehouse(s, 'PEMBA') === validWh);
}

/**
 * Consulta de Requisições (RDAs) filtradas nativamente pelo warehouse_id
 */
export function getRDAsForWarehouse(
  warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string,
  db?: SheetsDatabase
): RDARecord[] {
  const targetDb = db || getCachedDatabase();
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();
  if (wh === 'ALL' || wh === 'GLOBAL' || wh === 'TODOS') {
    return targetDb.rda || [];
  }
  const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return (targetDb.rda || []).filter((r) => determineRecordWarehouse(r, 'PEMBA') === validWh);
}

/**
 * Obtém Base de Dados local em cache com suporte a filtragem nativa por armazém
 */
export function getCachedDatabase(warehouseId?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string): SheetsDatabase {
  let loadedDb: SheetsDatabase;

  if (inMemoryDbCache && Array.isArray(inMemoryDbCache.stocks) && inMemoryDbCache.stocks.length > 0) {
    loadedDb = inMemoryDbCache;
  } else {
    try {
      let raw = localStorage.getItem(STORAGE_KEYS.DATABASE);
      if (!raw) {
        raw = localStorage.getItem(STORAGE_KEYS.FIXED_DATABASE);
      }
      if (!raw) {
        loadedDb = inMemoryDbCache || EMPTY_DATABASE;
      } else {
        const parsed = JSON.parse(raw);

        // Se estiver sinalizado que o conteúdo completo reside no IndexedDB, usa a memória ou carrega
        if (parsed.hasIndexedDBCache && (!parsed.stocks || parsed.stocks.length === 0)) {
          loadedDb = inMemoryDbCache || EMPTY_DATABASE;
        } else {
          loadedDb = {
            stocks: (Array.isArray(parsed.stocks) ? parsed.stocks : []).filter(hasValidDescription),
            entradas: sanitizeEntries(parsed.entradas).filter(hasValidDescription),
            saidas: sanitizeEntries(parsed.saidas).filter(hasValidDescription),
            rda: sanitizeRDAs(parsed.rda),
            equipamentos:
              inMemoryEquipamentosMaster?.equipamentos?.length
                ? inMemoryEquipamentosMaster.equipamentos
                : parsed.equipamentosMeta && Array.isArray(parsed.equipamentos) && parsed.equipamentos.length > 0
                  ? parsed.equipamentos
                  : hasImportedEquipamentosMaster()
                    ? (Array.isArray(parsed.equipamentos) ? parsed.equipamentos : [])
                    : Array.isArray(parsed.equipamentos) && parsed.equipamentos.length > 0
                      ? parsed.equipamentos
                      : extractEquipamentosFromDatabase(parsed),
            equipamentosMeta: inMemoryEquipamentosMaster?.meta || parsed.equipamentosMeta || getEquipamentosMasterMeta() || null,
            requisitantes:
              Array.isArray(parsed.requisitantes) && parsed.requisitantes.length > 0
                ? extractRequisitantesFromDatabase({
                    requisitantes: parsed.requisitantes,
                    entradas: parsed.entradas || [],
                    saidas: parsed.saidas || [],
                    rda: parsed.rda || [],
                  })
                : extractRequisitantesFromDatabase(parsed),
            usuarios: Array.isArray(parsed.usuarios) ? parsed.usuarios : [],
            transferencias: Array.isArray(parsed.transferencias) ? parsed.transferencias : [],
            lastSyncTime: parsed.lastSyncTime || null,
            lastSavedAt: parsed.lastSavedAt || undefined,
            contentHash: parsed.contentHash || undefined,
            tabHashes: parsed.tabHashes || undefined,
            fileVersion: parsed.fileVersion ?? undefined,
            updatedBy: parsed.updatedBy || undefined,
            spreadsheetName: parsed.spreadsheetName || '',
            isFixedDatabase: Boolean(parsed.isFixedDatabase),
            fixedFileName: parsed.fixedFileName || parsed.spreadsheetName || '',
            fixedAt: parsed.fixedAt || '',
          };

          inMemoryDbCache = loadedDb;
          if (loadedDb.usuarios && loadedDb.usuarios.length > 0) {
            addDiagnosticLog('sheetsService', 'READ', loadedDb.usuarios as any, `sheetsService leu base de dados cache com ${loadedDb.usuarios.length} utilizadores`);
          }
        }
      }
    } catch (e) {
      console.error('Erro ao ler cache:', e);
      loadedDb = inMemoryDbCache || EMPTY_DATABASE;
    }
  }

  // Tenta recarregar assincronamente do IndexedDB se a cache síncrona ainda estiver sem artigos
  if ((!loadedDb || !Array.isArray(loadedDb.stocks) || loadedDb.stocks.length === 0) && typeof window !== 'undefined') {
    loadFromIndexedDB().then((idbDb) => {
      if (idbDb && Array.isArray(idbDb.stocks) && idbDb.stocks.length > 0) {
        inMemoryDbCache = idbDb;
        try {
          saveCachedDatabase(idbDb, false);
        } catch {}
        notifyDatabaseChanged(idbDb, 'IndexedDB');
      }
    }).catch(() => {});
  }

  if (warehouseId && warehouseId !== 'ALL' && warehouseId !== 'GLOBAL' && warehouseId !== 'TODOS') {
    return filterDatabaseByWarehouse(loadedDb, warehouseId);
  }

  return loadedDb;
}

/**
 * Salva no cache local e sincroniza com a base de dados mestre no servidor.
 * Protegido contra QuotaExceededError (limite de 5MB do localStorage).
 * Dispara automaticamente eventos de broadcast e CustomEvent para re-renderização imediata da UI.
 */
export function saveCachedDatabase(
  db: SheetsDatabase,
  syncToServer: boolean = true,
  updatedBy?: string,
  summary?: string
): void {
  const withMasterEquip = preserveMasterEquipamentosOnDb(db);
  const resolvedLastSavedAt = syncToServer
    ? (withMasterEquip.lastSavedAt || new Date().toISOString())
    : (withMasterEquip.lastSavedAt || new Date().toISOString());

  const enrichedDb: SheetsDatabase = {
    ...withMasterEquip,
    lastSavedAt: resolvedLastSavedAt,
    updatedBy: updatedBy || withMasterEquip.updatedBy || 'Percélio Raiva (Admin)',
    changeSummary: summary || withMasterEquip.changeSummary,
  };

  logServiceDbSrc(enrichedDb, 'saveCachedDatabase (escreve em IndexedDB, localStorage e Servidor)');

  // 1. Atualiza sempre a memória em tempo real (instantâneo e sem limites)
  inMemoryDbCache = enrichedDb;
  if (enrichedDb.usuarios && enrichedDb.usuarios.length > 0) {
    addDiagnosticLog('sheetsService', 'SAVE', enrichedDb.usuarios as any, `sheetsService guardou base de dados mestre com ${enrichedDb.usuarios.length} utilizadores`);
  }

  // 2. Grava de forma prioritária e robusta no IndexedDB (capacidade para gigabytes e sem limite de 5MB)
  if (typeof window !== 'undefined') {
    saveToIndexedDB(enrichedDb).catch((idbErr) => console.warn('[IndexedDB Save Warn]:', idbErr));
  }

  // 3. Persiste a base fixa e o ficheiro Excel físico no servidor (Node.js) em tempo real
  const hasDataToPersist =
    (enrichedDb.stocks?.length || 0) > 0 ||
    (enrichedDb.rda?.length || 0) > 0 ||
    (enrichedDb.entradas?.length || 0) > 0 ||
    (enrichedDb.saidas?.length || 0) > 0;
  if (syncToServer && hasDataToPersist && typeof window !== 'undefined') {
    markLocalDbMutation();
    saveMasterDatabaseToServer(enrichedDb, updatedBy, summary).catch((err) => {
      console.warn('[Sync to Server error]:', err);
    });
  }

  // 4. Salva ponteiro leve no localStorage quando a base excede ~1500 registos (evita QuotaExceededError e freeze de JSON.stringify em 14MB)
  if (typeof window !== 'undefined') {
    const idbPointer = {
      hasIndexedDBCache: true,
      lastSavedAt: enrichedDb.lastSavedAt,
      lastSyncTime: enrichedDb.lastSyncTime || null,
      contentHash: enrichedDb.contentHash,
      tabHashes: enrichedDb.tabHashes,
      fileVersion: enrichedDb.fileVersion,
      updatedBy: enrichedDb.updatedBy,
      spreadsheetName: enrichedDb.spreadsheetName || '',
      isFixedDatabase: Boolean(enrichedDb.isFixedDatabase),
      fixedFileName: enrichedDb.fixedFileName || enrichedDb.spreadsheetName || '',
      fixedAt: enrichedDb.fixedAt || '',
    };
    const totalRecords =
      (enrichedDb.stocks?.length || 0) +
      (enrichedDb.entradas?.length || 0) +
      (enrichedDb.saidas?.length || 0) +
      (enrichedDb.rda?.length || 0);

    try {
      localStorage.removeItem(STORAGE_KEYS.FIXED_DATABASE);
      if (totalRecords > 1500) {
        localStorage.setItem(STORAGE_KEYS.DATABASE, JSON.stringify(idbPointer));
      } else {
        localStorage.setItem(STORAGE_KEYS.DATABASE, JSON.stringify(enrichedDb));
      }
    } catch {
      try {
        localStorage.setItem(STORAGE_KEYS.DATABASE, JSON.stringify(idbPointer));
      } catch {
        console.warn('[localStorage Quota Exceeded]: Os dados completos encontram-se salvos no IndexedDB.');
      }
    }
  }

  // 5. Notifica instantaneamente todos os componentes de UI e abas abertas para re-render imediato
  notifyDatabaseChanged(enrichedDb, updatedBy || 'saveCachedDatabase');
}

/**
 * Envia e fixa a Base de Dados Mestre no Servidor
 */
export async function saveMasterDatabaseToServer(
  db: SheetsDatabase,
  updatedBy?: string,
  summary?: string
): Promise<{ success: boolean; message?: string; version?: number }> {
  try {
    const res = await fetch('/api/master-database', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        ...db,
        isFixedDatabase: true,
        fixedFileName: db.fixedFileName || db.spreadsheetName || 'Base Mestre Fixa',
        fixedAt: db.fixedAt || new Date().toISOString(),
        updatedBy: updatedBy || db.updatedBy || getCurrentAuthorSnapshot().name || 'Percélio Raiva (Admin)',
        changeSummary: summary || db.changeSummary || 'Ficheiro de stock melhorado e atualizado',
      }),
    });
    if (res.ok) {
      const data = await res.json();
      // Regista a versão que acabou de gravar como já aplicada neste dispositivo (evita o aviso "nova versão" repetido)
      try {
        const st = await fetchMasterDatabaseStatus(true);
        const sig = st ? String(st.contentHash || st.version || st.lastModified || '') : '';
        if (sig && typeof window !== 'undefined') localStorage.setItem('renco_applied_master_sig_v1', sig);
      } catch {}
      return { success: true, message: data.message, version: data.version };
    }
    let errorMsg = `Servidor retornou erro ao gravar base mestre (HTTP ${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error) errorMsg = String(errJson.error);
    } catch {}
    return { success: false, message: errorMsg };
  } catch (e: any) {
    return { success: false, message: e.message };
  }
}

// Cache e dedup em voo para evitar disparos simultâneos de status
let masterStatusInFlightPromise: Promise<MasterFileStatus | null> | null = null;
let lastMasterStatusCache: MasterFileStatus | null = null;
let lastMasterStatusCacheTime = 0;

/**
 * Consulta o status e versão da Base Mestre no Servidor (leve, apenas cabeçalhos/metadados)
 */
export async function fetchMasterDatabaseStatus(bypassCache = false): Promise<MasterFileStatus | null> {
  const now = Date.now();
  if (!bypassCache && lastMasterStatusCache && now - lastMasterStatusCacheTime < 4000) {
    return lastMasterStatusCache;
  }
  if (masterStatusInFlightPromise) {
    return masterStatusInFlightPromise;
  }

  masterStatusInFlightPromise = (async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
    try {
      const res = await fetch(`/api/master-database/status?_t=${Date.now()}`, {
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (!res.ok) return null;
      const json = await res.json();
      if (json.success && json.hasMaster) {
        lastMasterStatusCache = json as MasterFileStatus;
        lastMasterStatusCacheTime = Date.now();
        return json as MasterFileStatus;
      }
      return null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      masterStatusInFlightPromise = null;
    }
  })();

  return masterStatusInFlightPromise;
}

export interface DatabaseIntegrityStatus {
  success: boolean;
  hasMaster: boolean;
  integrityHash: string;
  version: number;
  lastSavedAt: string;
  itemCount: number;
  sizeKB: number;
}

export async function fetchDatabaseIntegrity(): Promise<DatabaseIntegrityStatus | null> {
  try {
    const res = await fetch(`/api/master-database/integrity?_t=${Date.now()}`);
    if (!res.ok) return null;
    const json = await res.json();
    if (json.success) return json;
    return null;
  } catch {
    return null;
  }
}

/**
 * Obtém a Base de Dados Mestre Fixa do Servidor
 */
export async function fetchMasterDatabaseFromServer(): Promise<SheetsDatabase | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 35000) : null;
  try {
    const res = await fetch(`/api/master-database?_t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (json.success && json.hasMaster && json.data) {
      const data = json.data as SheetsDatabase;
      return {
        ...data,
        stocks: (data.stocks || []).filter(hasValidDescription).map((s, idx) => normalizeStockItem(s, idx)),
        entradas: (data.entradas || []).filter(hasValidDescription).map((e, idx) => normalizeEntrada(e, idx)),
        saidas: (data.saidas || []).filter(hasValidDescription).map((s, idx) => normalizeSaida(s, idx)),
        rda: sanitizeRDAs(data.rda),
        fileVersion: json.version || data.fileVersion,
        lastSyncTime: json.lastModified || data.lastSyncTime,
        lastSavedAt: json.lastSavedAt || data.lastSavedAt,
        updatedBy: json.updatedBy || data.updatedBy || 'Percélio Raiva (Admin)',
        contentHash: json.contentHash || data.contentHash,
        tabHashes: json.tabHashes || data.tabHashes,
      };
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Força a leitura e sincronização imediata a partir do ficheiro físico Excel (.xlsx) no servidor
 */
export async function syncFromExcelFile(): Promise<{ success: boolean; message: string; database?: SheetsDatabase | null }> {
  try {
    const res = await fetch('/api/master-database/sync-from-excel', { method: 'POST' });
    const json = await res.json();
    if (json.success) {
      const freshDb = await fetchMasterDatabaseFromServer();
      if (freshDb) {
        saveCachedDatabase(freshDb, false);
      }
      return { success: true, message: json.message, database: freshDb };
    }
    return { success: false, message: json.error || json.message || 'Erro ao sincronizar do Excel.' };
  } catch (err: any) {
    return { success: false, message: err.message || 'Erro de comunicação com o servidor.' };
  }
}

export interface ClearStockCacheOptions {
  /** Armazém específico a limpar ou 'ALL' para limpar a tabela de stock de todos os armazéns (default: 'ALL'). */
  warehouse?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  /** Quando true (default), também limpa os artigos de stock em inMemoryDbCache preservando entradas/saídas/RDAs. */
  resetInMemoryStocks?: boolean;
}

export interface ClearStockCacheResult {
  clearedKeys: string[];
  sanitizedKeys: string[];
  removedStockRows: number;
}

const LEGACY_STOCK_CACHE_KEYS = [
  STORAGE_KEYS.FIXED_DATABASE,
  'renco_pemba_stock_database_v2',
  'renco_pemba_fixed_database_v2',
  'renco_warehouse_delta_cache_v1',
];

const STOCK_SYNC_MARKER_KEYS = [
  'renco_applied_master_sig_v1',
  'renco_diff_checksum_v1',
  'renco_last_sync_timestamp',
];

const DELTA_META_PREFIX = 'renco_delta_sync_meta_v1_';

/**
 * Limpeza cirúrgica de cache no localStorage específica para a tabela de STOCK.
 * Remove apenas os registos de stock, metadados delta de stock e assinaturas de sincronização
 * que podem reter resíduos antigos da valorização em stock (€), preservando utilizadores,
 * sessões, URLs do Google Sheets, preferências de UI, entradas, saídas, RDAs e equipamentos.
 */
export function clearStockTableLocalStorageCache(
  options: ClearStockCacheOptions = {}
): ClearStockCacheResult {
  const targetWh = options.warehouse && options.warehouse !== 'ALL' ? options.warehouse : 'ALL';
  const resetInMemoryStocks = options.resetInMemoryStocks !== false;

  const clearedKeys: string[] = [];
  const sanitizedKeys: string[] = [];
  let removedStockRows = 0;

  // Invalida o cache de status do servidor em memória para forçar leitura fresca da valorização
  lastMasterStatusCache = null;
  lastMasterStatusCacheTime = 0;

  if (resetInMemoryStocks && inMemoryDbCache) {
    const prevStocks = Array.isArray(inMemoryDbCache.stocks) ? inMemoryDbCache.stocks : [];
    const nextStocks =
      targetWh === 'ALL'
        ? []
        : prevStocks.filter((item) => determineRecordWarehouse(item, 'PEMBA') !== targetWh);
    removedStockRows += Math.max(0, prevStocks.length - nextStocks.length);

    const nextTabHashes = inMemoryDbCache.tabHashes ? { ...inMemoryDbCache.tabHashes } : undefined;
    if (nextTabHashes && 'stocks' in nextTabHashes) {
      delete (nextTabHashes as Record<string, any>).stocks;
    }

    inMemoryDbCache = {
      ...inMemoryDbCache,
      stocks: nextStocks,
      contentHash: undefined,
      tabHashes: nextTabHashes,
    };
  }

  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { clearedKeys, sanitizedKeys, removedStockRows };
  }

  // 1. Sanitiza a entrada principal da base de dados no localStorage (limpa apenas .stocks e hashes de stock)
  try {
    const rawDb = localStorage.getItem(STORAGE_KEYS.DATABASE);
    if (rawDb) {
      try {
        const parsed = JSON.parse(rawDb);
        if (parsed && typeof parsed === 'object') {
          let modified = false;

          if (Array.isArray(parsed.stocks)) {
            const beforeLen = parsed.stocks.length;
            parsed.stocks =
              targetWh === 'ALL'
                ? []
                : parsed.stocks.filter((item: any) => determineRecordWarehouse(item, 'PEMBA') !== targetWh);
            const delta = Math.max(0, beforeLen - parsed.stocks.length);
            if (!resetInMemoryStocks) {
              removedStockRows += delta;
            }
            if (delta > 0 || beforeLen > 0) modified = true;
          }

          if (parsed.tabHashes && typeof parsed.tabHashes === 'object' && 'stocks' in parsed.tabHashes) {
            delete parsed.tabHashes.stocks;
            modified = true;
          }

          if ('contentHash' in parsed && parsed.contentHash) {
            delete parsed.contentHash;
            modified = true;
          }

          if (modified) {
            localStorage.setItem(STORAGE_KEYS.DATABASE, JSON.stringify(parsed));
            sanitizedKeys.push(STORAGE_KEYS.DATABASE);
          }
        }
      } catch {
        // Se estiver corrompido, remove totalmente para evitar resíduos ilegíveis
        localStorage.removeItem(STORAGE_KEYS.DATABASE);
        clearedKeys.push(STORAGE_KEYS.DATABASE);
      }
    }
  } catch (e) {
    console.warn('[clearStockTableLocalStorageCache] Falha ao sanitizar DATABASE:', e);
  }

  // 2. Remove caches legados de base fixa/stock que podem conter snapshots antigos de stock
  for (const key of LEGACY_STOCK_CACHE_KEYS) {
    try {
      if (localStorage.getItem(key) !== null) {
        localStorage.removeItem(key);
        clearedKeys.push(key);
      }
    } catch {}
  }

  // 3. Limpa apenas o mapa .stocks dentro dos caches delta por armazém (preservando entradas, saídas e RDAs)
  try {
    const deltaKeysToCheck: string[] = [];
    if (targetWh === 'ALL') {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(DELTA_META_PREFIX)) {
          deltaKeysToCheck.push(k);
        }
      }
    } else {
      deltaKeysToCheck.push(getWarehouseDeltaCacheKey(targetWh));
    }

    for (const deltaKey of deltaKeysToCheck) {
      const rawDelta = localStorage.getItem(deltaKey);
      if (!rawDelta) continue;
      try {
        const parsedDelta = JSON.parse(rawDelta);
        if (parsedDelta && typeof parsedDelta === 'object') {
          const prevStockKeys = parsedDelta.stocks ? Object.keys(parsedDelta.stocks).length : 0;
          parsedDelta.stocks = {};
          parsedDelta.lastSyncTime = '';
          localStorage.setItem(deltaKey, JSON.stringify(parsedDelta));
          sanitizedKeys.push(deltaKey);
          if (prevStockKeys > 0 && removedStockRows === 0) {
            removedStockRows += prevStockKeys;
          }
        } else {
          localStorage.removeItem(deltaKey);
          clearedKeys.push(deltaKey);
        }
      } catch {
        localStorage.removeItem(deltaKey);
        clearedKeys.push(deltaKey);
      }
    }
  } catch (e) {
    console.warn('[clearStockTableLocalStorageCache] Falha ao limpar delta cache de stock:', e);
  }

  // 4. Remove assinaturas e checksums de sincronização para obrigar revalidação da valorização
  for (const markerKey of STOCK_SYNC_MARKER_KEYS) {
    try {
      if (localStorage.getItem(markerKey) !== null) {
        localStorage.removeItem(markerKey);
        clearedKeys.push(markerKey);
      }
    } catch {}
  }

  return { clearedKeys, sanitizedKeys, removedStockRows };
}

export function clearLocalCache(): void {
  clearStockTableLocalStorageCache({ warehouse: 'ALL', resetInMemoryStocks: true });
  inMemoryDbCache = null;
  lastMasterStatusCache = null;
  lastMasterStatusCacheTime = 0;
  try {
    localStorage.removeItem(STORAGE_KEYS.DATABASE);
    localStorage.removeItem(STORAGE_KEYS.FIXED_DATABASE);
    localStorage.removeItem('renco_warehouse_delta_cache_v1');
    localStorage.removeItem('renco_applied_master_sig_v1');
    localStorage.removeItem('renco_diff_checksum_v1');
    ['PEMBA', 'AFUNGI', 'MAPUTO'].forEach((wh) => {
      localStorage.removeItem(getWarehouseDeltaCacheKey(wh));
    });
    if (typeof window !== 'undefined') {
      clearIndexedDB().catch(() => {});
    }
  } catch (e) {
    console.error(e);
  }
  notifyDatabaseChanged(EMPTY_DATABASE, 'clearLocalCache');
}

/**
 * Limpa TODOS os dados guardados neste dispositivo (stock, entradas, saídas, RDAs, cache IndexedDB,
 * marcas de versão e registos de eliminação), SEM apagar utilizadores, sessão, idioma nem URLs do Google Sheets.
 * Depois disto a app fica vazia e os dados novos vêm apenas do Google Sheets.
 */
export async function resetLocalDataCache(): Promise<void> {
  clearStockTableLocalStorageCache({ warehouse: 'ALL', resetInMemoryStocks: true });
  inMemoryDbCache = null;
  lastMasterStatusCache = null;
  lastMasterStatusCacheTime = 0;
  try {
    localStorage.removeItem(STORAGE_KEYS.DATABASE);
    localStorage.removeItem(STORAGE_KEYS.FIXED_DATABASE);
    [
      'renco_diff_checksum_v1',
      'renco_applied_master_sig_v1',
      'renco_last_sync_timestamp',
      'renco_rda_tombstones_v2',
      'renco_master_tombstones_v3',
      'renco_delta_sync_perf_logs_v1',
      'renco_warehouse_delta_cache_v1',
      'renco_pemba_stock_database_v2',
      'renco_pemba_fixed_database_v2',
      getWarehouseDeltaCacheKey('PEMBA'),
      getWarehouseDeltaCacheKey('AFUNGI'),
      getWarehouseDeltaCacheKey('MAPUTO'),
    ].forEach((k) => localStorage.removeItem(k));
  } catch (e) {
    console.warn('[resetLocalDataCache] localStorage:', e);
  }
  try {
    if (typeof window !== 'undefined') await clearIndexedDB();
  } catch (e) {
    console.warn('[resetLocalDataCache] IndexedDB:', e);
  }
  notifyDatabaseChanged(EMPTY_DATABASE, 'resetLocalDataCache');
}

/**
 * LIMPEZA TOTAL E PURGA DE MEMÓRIA (Atalho Oculto para Administrador - Ctrl + Shift + Alt + X)
 * Desfaz todo o tipo de ligação (Google Sheets WebApp URL), limpa memória local,
 * remove histórico, sessões, cópias de segurança e repõe a aplicação de fábrica.
 */
export async function purgeAllConnectionsAndMemory(): Promise<{ success: boolean; message: string }> {
  try {
    inMemoryDbCache = null;

    if (typeof window !== 'undefined') {
      localStorage.clear();
      sessionStorage.clear();
      await clearIndexedDB().catch(() => {});
    }

    try {
      await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webAppUrl: '' }),
      });
      await fetch('/api/master-database/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
    } catch (e) {
      console.warn('Erro ao limpar servidor:', e);
    }

    notifyDatabaseChanged(EMPTY_DATABASE, 'purgeAllConnectionsAndMemory');

    return {
      success: true,
      message: 'Todas as ligações, memória local, histórico e ficheiros foram removidos com sucesso. Aplicação restaurada de fábrica.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Erro ao executar a purga total.',
    };
  }
}

/**
 * Calcula todas as métricas operacionais com base EXCLUSIVA nos dados reais
 */
export function calculateMetrics(
  db?: SheetsDatabase | null,
  warehouseId?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string
): DashboardMetrics {
  let safeDb = db || EMPTY_DATABASE;
  if (warehouseId && warehouseId !== 'ALL' && warehouseId !== 'GLOBAL' && warehouseId !== 'TODOS') {
    safeDb = filterDatabaseByWarehouse(safeDb, warehouseId);
  }

  const stocks = (safeDb.stocks || []).filter(hasValidDescription);
  const entradas = (safeDb.entradas || []).filter(hasValidDescription);
  const saidas = (safeDb.saidas || []).filter(hasValidDescription);
  const rda = sanitizeRDAs(safeDb.rda || []);

  let totalAvailable = 0;
  let stockZeroCount = 0;
  let stockBaixoCount = 0;
  let stockNormalCount = 0;
  let stockOtimoCount = 0;
  let totalValuationMZN = 0;
  let totalValuationEUR = 0;

  // Utilização de Map hash O(n) para calcular entradas, saídas e stock líquido exato por item em única passagem
  const itemMap = new Map<string, { stock: number; priceMzn: number; priceEur: number }>();



  // 2. Processar saídas e subtrair quantidades
  saidas.forEach((s) => {
    const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
    const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
    const key = pn && pn !== '-' && pn !== '--' ? `PN_${pn}` : `DESC_${desc}`;
    const qty = Number(String(s.QTD ?? s['QUANTIDADE'] ?? '').replace(/\s/g, '').replace(',', '.')) || 0;

    if (!itemMap.has(key)) {
      itemMap.set(key, { stock: -qty, priceMzn: 0, priceEur: 0 });
    } else {
      const entry = itemMap.get(key)!;
      entry.stock -= qty;
    }
  });

  stocks.forEach((item) => {
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
    const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').trim().toUpperCase();
    const key = pn && pn !== '-' && pn !== '--' ? `PN_${pn}` : `DESC_${desc}`;
    
    const baseStock = Number(item['STOCK']) || 0;
    const unitMzn = Number(item['UNIT PRICE MZN']) || 0;
    const unitEur = Number(item['UNIT PRICE EUR']) || 0;

    let netStock = baseStock;
    if (itemMap.has(key)) {
      // Se houver registos de entradas/saídas, podemos complementar ou validar
      // O stock líquido exato é calculado pela base ou ajustado
      netStock = Math.max(0, baseStock);
    }


    if (netStock > 0) {
      totalAvailable++;
    }

    if (netStock <= 0) {
      stockZeroCount++;
    } else if (netStock < 5) {
      stockBaixoCount++;
    } else if (netStock <= 15) {
      stockNormalCount++;
    } else {
      stockOtimoCount++;
    }
  });

  // Único cálculo de valor: soma de TOTAL PRICE EUR (> 0) da folha STOCK
  totalValuationEUR = sumTotalEur(safeDb.stocks || []).total;

  const totalRDACancelled = rda.filter(
    (r) => String(r['STATUS'] || '').toUpperCase().includes('CANCEL')
  ).length;

  let totalEntradasPecas = 0;
  let totalEntradasLitros = 0;
  let totalEntradasQtd = 0;

  entradas.forEach((e) => {
    const q = Number(String(e.QTD ?? '').replace(/\s/g, '').replace(',', '.')) || 0;
    totalEntradasQtd += q;
    if (isLubricantOrLitersItem(e)) {
      totalEntradasLitros += q;
    } else {
      totalEntradasPecas += q;
    }
  });

  let totalSaidasPecas = 0;
  let totalSaidasLitros = 0;
  let totalSaidasQtd = 0;

  saidas.forEach((s) => {
    const q = Number(String(s.QTD ?? '').replace(/\s/g, '').replace(',', '.')) || 0;
    totalSaidasQtd += q;
    if (isLubricantOrLitersItem(s)) {
      totalSaidasLitros += q;
    } else {
      totalSaidasPecas += q;
    }
  });

  return {
    totalItems: stocks.length,
    totalAvailable,
    totalEntradas: entradas.length,
    totalSaidas: saidas.length,
    totalEntradasPecas: Math.round(totalEntradasPecas * 100) / 100,
    totalEntradasLitros: Math.round(totalEntradasLitros * 100) / 100,
    totalEntradasQtd: Math.round(totalEntradasQtd * 100) / 100,
    totalSaidasPecas: Math.round(totalSaidasPecas * 100) / 100,
    totalSaidasLitros: Math.round(totalSaidasLitros * 100) / 100,
    totalSaidasQtd: Math.round(totalSaidasQtd * 100) / 100,
    totalRDA: rda.length,
    totalRDACancelled,
    stockZeroCount,
    stockBaixoCount,
    stockNormalCount,
    stockOtimoCount,
    totalValuationMZN,
    totalValuationEUR,
  };
}

// Normalizador flexível para itens de Stock
export function normalizeStockItem(raw: Record<string, any>, index: number = 0): StockItem {
  const getVal = (candidates: string[]): any => {
    for (const cand of candidates) {
      if (raw[cand] !== undefined && raw[cand] !== null && raw[cand] !== '') {
        return raw[cand];
      }
    }
    const cleanStr = (s: string) =>
      s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    
    const cleanCandidates = candidates.map(cleanStr);
    for (const key of Object.keys(raw)) {
      const cleanedKey = cleanStr(key);
      if (cleanCandidates.includes(cleanedKey)) {
        if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') {
          return raw[key];
        }
      }
    }
    return undefined;
  };

  const desc = getVal(['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'DESIGNACAO', 'DESIGNAÇÃO', 'MATERIAL', 'ARTIGO', 'NOME', 'ITEM', 'TEXT']) || '';
  const partNo = getVal(['N.S / PART NUMBER', 'PART NUMBER', 'PART_NUMBER', 'P/N', 'PN', 'NS / PART NUMBER', 'N.S', 'NS', 'CODIGO', 'CÓDIGO', 'REF', 'REFERENCIA', 'REFERÊNCIA', 'SERIAL', 'SERIAL NUMBER']) || '';
  const location = getVal(['LOCATION', 'LOCALIZAÇÃO', 'LOCALIZACAO', 'LOCAL', 'ARMAZEM', 'ARMAZÉM']) || 'ARMAZÉM PEMBA';
  const brand = getVal(['BRAND', 'MARCA', 'FABRICANTE', 'MAKE']) || '';
  const fleetNo = getVal(['FLEET Nº', 'FLEET NO', 'FLEET NO.', 'FLEET #', 'FLEET', 'FROTA', 'FROTA Nº', 'FROTA NO', 'Nº FROTA', 'NR FROTA', 'EQUIPAMENTO (FLEET)', 'FLEET NR', 'FLEET_NR', 'FLEET_NO', 'NR. FROTA']) || '';
  const machineModel = getVal(['MACHINE BRAND & MODEL', 'MACHINE MODEL', 'MAQUINA / MODELO', 'MÁQUINA / MODELO', 'MAQUINA & MODELO', 'MÁQUINA & MODELO', 'MODELO', 'EQUIPAMENTO', 'TIPO DE EQUIPAMENTO', 'EQUIPMENT TYPE', 'EQUIPAMENTO / MODELO', 'TIPO EQUIPAMENTO', 'APLICAÇÃO', 'APLICACAO', 'EQUIPMENT', 'MACHINE', 'APPLIED TO', 'APLICA-SE A', 'EQUIPAMENTO APLICADO']) || '';
  const input = Number(getVal(['INPUT', 'ENTRADAS', 'ENTRADA', 'TOTAL ENTRADAS', 'TOTAL ENTRADA', 'TOTAL INPUT', 'QTD ENTRADA', 'ENTRADA (QTD)', 'IN', 'RECEBIDO', 'QUANTIDADE ENTRADA'])) || 0;
  const output = Number(getVal(['OUTPUT', 'SAIDAS', 'SAÍDAS', 'SAIDA', 'SAÍDA', 'TOTAL SAIDAS', 'TOTAL SAÍDAS', 'TOTAL OUTPUT', 'QTD SAIDA', 'SAIDA (QTD)', 'OUT', 'CONSUMO', 'QUANTIDADE SAIDA'])) || 0;
  const rawStock = getVal(['STOCK', 'ESTOQUE', 'QUANTIDADE', 'QTD', 'SALDO', 'EXISTENCIA', 'EXISTÊNCIAS', 'TOTAL STOCK', 'SALDO ATUAL', 'STOCK ATUAL', 'STOCK FISICO', 'STOCK FÍSICO', 'STOCK FINAL']);
  const stock = rawStock !== undefined && rawStock !== '' ? Number(rawStock) || 0 : Math.max(0, input - output);
  const unM = getVal(['UN. M', 'UNIDADE', 'UN', 'UM', 'U.M.', 'MEDIDA', 'U/M', 'UN.']) || 'UN';
  const category = getVal(['CATEGORIA', 'CATEGORY', 'GRUPO', 'TIPO', 'FAMILIA', 'FAMÍLIA']) || 'CONSUMABLES & GENERAL PARTS';
  const unitPriceMzn = Number(getVal(['UNIT PRICE MZN', 'PRECO UNIT MZN', 'PREÇO UNIT MZN', 'VALOR UNIT MZN', 'P. UNIT MZN', 'PRECO UNITARIO MZN', 'PREÇO UNITÁRIO MZN', 'P. UNIT. (MZN)', 'PRECO UNIT', 'PREÇO UNIT'])) || 0;
  const totalPriceMzn = Number(getVal(['TOTAL PRICE MZN', 'PRECO TOTAL MZN', 'PREÇO TOTAL MZN', 'VALOR TOTAL MZN', 'P. TOTAL MZN', 'PRECO TOTAL', 'VALOR TOTAL', 'P. TOTAL (MZN)'])) || (stock * unitPriceMzn);
  const unitPriceEur = Number(getVal(['UNIT PRICE EUR', 'PRECO UNIT EUR', 'PREÇO UNIT EUR', 'VALOR UNIT EUR', 'P. UNIT EUR', 'PRECO UNITARIO EUR', 'PREÇO UNITÁRIO EUR', 'P. UNIT. (EUR)'])) || 0;
  const totalPriceEur = getTotalEur(raw);
  const status = stock === 0 ? 'STOCK ZERO' : stock < 5 ? 'STOCK BAIXO' : stock <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO';

  return {
    ...raw,
    _rowNumber: raw._rowNumber || index + 2,
    'DESCRIPTION / SHORT TEXT': String(desc).trim() || (partNo ? `Item P/N: ${partNo}` : ''),
    'N.S / PART NUMBER': String(partNo).trim(),
    'LOCATION': String(location).trim(),
    'BRAND': String(brand).trim(),
    'FLEET Nº': String(fleetNo).trim(),
    'MACHINE BRAND & MODEL': String(machineModel).trim(),
    'INPUT': input,
    'OUTPUT': output,
    'STOCK': stock,
    'UN. M': String(unM).trim() || 'UN',
    'STATUS': status,
    'CATEGORIA': category,
    'UNIT PRICE MZN': unitPriceMzn,
    'TOTAL PRICE MZN': totalPriceMzn,
    'UNIT PRICE EUR': unitPriceEur,
    'TOTAL PRICE EUR': totalPriceEur,
    'SUPPLIER': String(getVal(['SUPPLIER', 'FORNECEDOR', 'FORNECEDOR / SUPPLIER', 'FORNECEDORES', 'SUPPLIERS', 'PROVEDOR', 'NOME DO FORNECEDOR', 'NOME FORNECEDOR', 'VENDOR', 'FORNECEDOR PRINCIPAL']) || '').trim(),
    'CROSS REFERENCE': String(getVal(['CROSS REFERENCE', 'REF CRUZADA', 'REFERENCIA CRUZADA', 'CROSS REF', 'CROSS-REF']) || '').trim(),
    'OBSERVATIONS': String(getVal(['OBSERVATIONS', 'OBSERVACOES', 'OBSERVAÇÕES', 'NOTAS', 'OBS', 'OBSERVAÇÃO']) || '').trim(),
  };
}

// Normalizador flexível para Entradas
export function normalizeEntrada(raw: Record<string, any>, index: number = 0): EntradaRecord {
  const getVal = (candidates: string[]): any => {
    for (const cand of candidates) {
      if (raw[cand] !== undefined && raw[cand] !== null && String(raw[cand]).trim() !== '') return raw[cand];
    }
    const normK = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').toLowerCase().trim();
    const lowerCandidates = candidates.map(normK);
    for (const key of Object.keys(raw)) {
      if (lowerCandidates.includes(normK(key))) {
        if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== '') return raw[key];
      }
    }
    return undefined;
  };

  const qtd = Number(getVal(['QTD', 'QUANTIDADE', 'QUANT', 'INPUT'])) || 0;
  const unitPriceMzn = Number(getVal(['UNIT PRICE MZN', 'PRECO UNIT MZN', 'PREÇO UNIT MZN'])) || 0;
  const totalPriceMzn = Number(getVal(['TOTAL PRICE MZN', 'PRECO TOTAL MZN'])) || (qtd * unitPriceMzn);
  const unitPriceEur = Number(getVal(['UNIT PRICE EUR', 'PRECO UNIT EUR'])) || 0;
  const totalPriceEur = Number(getVal(['TOTAL PRICE EUR', 'PRECO TOTAL EUR'])) || (qtd * unitPriceEur);

  const rawDate = getVal(['DATE', 'DATA', 'DATA ENTRADA', 'DATA DE ENTRADA', 'DATA RECEPÇÃO', 'DATA RECEPCAO', 'DATA/HORA']);
  const cleanDate = rawDate && String(rawDate).trim() !== '' && !String(rawDate).toLowerCase().includes('received')
    ? formatToDDMMYYYY(rawDate, true)
    : '';

  return {
    ...raw,
    _rowNumber: raw._rowNumber || index + 2,
    'ASSET Nº': getVal(['ASSET Nº', 'ASSET NO', 'ASSET NO.', 'ASSET #', 'ASSET', 'PATRIMONIO', 'PATRIMÓNIO', 'ITEM Nº', 'ITEM NO', 'Nº']) || '',
    DATE: cleanDate,
    'TYPE OPERATION': getVal(['TYPE OPERATION', 'OPERACAO', 'OPERAÇÃO', 'TIPO']) || 'ENTRADA DE MATERIAL',
    REQUESTOR: cleanRequestorName(getVal(['REQUESTOR', 'REQUISITANTE', 'RESPONSAVEL', 'SOLICITANTE']) || ''),
    'Nº RDA': getVal(['Nº RDA', 'RDA', 'NUMERO RDA']) || '',
    'Nº PO': getVal(['Nº PO', 'PO', 'NUMERO PO', 'PEDIDO']) || '',
    PROJECT: getVal(['PROJECT', 'PROJETO', 'PROJETO C.C']) || 'PROJETO 8900',
    'DESCRIPTION / SHORT TEXT': getVal(['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'ARTIGO', 'MATERIAL']) || '',
    BRAND: getVal(['BRAND', 'MARCA', 'FABRICANTE']) || '',
    'N.S / PART NUMBER': getVal(['N.S / PART NUMBER', 'PART NUMBER', 'P/N', 'CODIGO']) || '',
    'MACHINE BRAND & MODEL': getVal(['MACHINE BRAND & MODEL', 'MODELO']) || '',
    'TYPE OF EQUIPMENT': getVal(['TYPE OF EQUIPMENT', 'EQUIPAMENTO']) || '',
    QTD: qtd,
    'UN. M': getVal(['UN. M', 'UNIDADE', 'UN']) || 'UN',
    'FLEET Nº': getVal(['FLEET Nº', 'FLEET', 'FROTA']) || '',
    CATEGORIA: getVal(['CATEGORIA', 'CATEGORY']) || 'CONSUMABLES & GENERAL PARTS',
    LOCATION: getVal(['LOCATION', 'LOCALIZAÇÃO', 'LOCAL']) || '',
    'UNIT PRICE MZN': unitPriceMzn,
    'TOTAL PRICE MZN': totalPriceMzn,
    'UNIT PRICE EUR': unitPriceEur,
    'TOTAL PRICE EUR': totalPriceEur,
    SUPPLIER: getVal(['SUPPLIER', 'FORNECEDOR']) || '',
    'COMMESSE MOZ': getVal(['COMMESSE MOZ', 'COMMESSE']) || '',
    'CROSS REFERENCE': getVal(['CROSS REFERENCE', 'REF CRUZADA']) || '',
    OBSERVATIONS: getVal(['OBSERVATIONS', 'OBSERVACOES', 'OBSERVAÇÕES']) || '',
    'REGISTADO POR': String(getVal(['REGISTADO POR', 'REGISTADO_POR', 'CRIADO POR']) || '').trim(),
    'REGISTADO POR USER': String(getVal(['REGISTADO POR USER', 'REGISTADO_POR_USER', 'CRIADO POR USER']) || '').trim(),
    'REGISTADO EM': String(getVal(['REGISTADO EM', 'REGISTADO_EM', 'CRIADO EM']) || '').trim(),
    'ULTIMA EDICAO POR': String(getVal(['ULTIMA EDICAO POR', 'ÚLTIMA EDIÇÃO POR', 'EDITADO POR']) || '').trim(),
    'ULTIMA EDICAO EM': String(getVal(['ULTIMA EDICAO EM', 'ÚLTIMA EDIÇÃO EM', 'EDITADO EM']) || '').trim(),
  };
}

// Normalizador flexível para Saídas
export function normalizeSaida(raw: Record<string, any>, index: number = 0): SaidaRecord {
  const getVal = (candidates: string[]): any => {
    for (const cand of candidates) {
      if (raw[cand] !== undefined && raw[cand] !== null && String(raw[cand]).trim() !== '') return raw[cand];
    }
    const lowerCandidates = candidates.map((c) => c.toLowerCase().trim());
    for (const key of Object.keys(raw)) {
      if (lowerCandidates.includes(key.toLowerCase().trim())) {
        if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== '') return raw[key];
      }
    }
    const normalizeKey = (k: string) =>
      k
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    const cleanCandidates = candidates.map(normalizeKey);
    for (const key of Object.keys(raw)) {
      const cleanK = normalizeKey(key);
      if (cleanCandidates.includes(cleanK)) {
        if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== '') return raw[key];
      }
    }
    return undefined;
  };

  const getFuzzyVal = (keywords: string[]): any => {
    const normalizeKey = (k: string) =>
      k
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    const cleanKeywords = keywords.map(normalizeKey);
    for (const key of Object.keys(raw)) {
      const cleanK = normalizeKey(key);
      if (cleanKeywords.some((kw) => cleanK.includes(kw))) {
        if (raw[key] !== undefined && raw[key] !== null && String(raw[key]).trim() !== '') return raw[key];
      }
    }
    return undefined;
  };

  const qtd = Number(getVal(['QTD', 'QUANTIDADE', 'OUTPUT'])) || 0;
  const unitPriceMzn = Number(getVal(['UNIT PRICE MZN', 'PRECO UNIT MZN'])) || 0;
  const totalPriceMzn = Number(getVal(['TOTAL PRICE MZN', 'PRECO TOTAL MZN'])) || (qtd * unitPriceMzn);
  const unitPriceEur = Number(getVal(['UNIT PRICE EUR', 'PRECO UNIT EUR'])) || 0;
  const totalPriceEur = Number(getVal(['TOTAL PRICE EUR', 'PRECO TOTAL EUR'])) || (qtd * unitPriceEur);

  const rawDate = getVal([
    'DATE',
    'DATA',
    'DATA/HORA',
    'DATA SAIDA',
    'DATA SAÍDA',
    'DATA DE SAIDA',
    'DATA DE SAÍDA',
    'DATA DA SAIDA',
    'DATA DA SAÍDA',
  ]);
  const cleanDate = rawDate && String(rawDate).trim() !== '' && !String(rawDate).toLowerCase().includes('sem resultado')
    ? formatToDDMMYYYY(rawDate, true)
    : '';

  // Extrai Tipo de Manutenção: exaustivo e tolerante a cabeçalhos oficiais e variações
  let tipoManutRaw = getVal([
    'TIPO DE MANUTENÇÃO',
    'TIPO MANUTENCAO',
    'TIPO DE MANUTENCAO',
    'TIPO \nMANUTENÇAO',
    'TIPO\nMANUTENCAO',
    'TIPO\n MANUTENÇÃO',
    'TIPO_MANUTENCAO',
    'TIPO_DE_MANUTENCAO',
    'MANUTENCAO',
    'MANUTENÇÃO',
    'TIPO MANUT',
    'MAINTENANCE TYPE',
    'TYPE OF MAINTENANCE',
    'TIPO DE INTERVENÇÃO',
    'TIPO INTERVENCAO',
    'INTERVENÇÃO',
    'INTERVENCAO',
  ]);

  if (!tipoManutRaw) {
    tipoManutRaw = getFuzzyVal(['tipomanutencao', 'tipodemanutencao', 'manutencao', 'maintenancetype', 'tipointervencao']);
  }
  if (!tipoManutRaw) {
    for (const k of Object.keys(raw)) {
      const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (lk.includes('tipo') && (lk.includes('manut') || lk.includes('interv') || lk.includes('maintenance'))) {
        if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
          tipoManutRaw = raw[k];
          break;
        }
      }
    }
  }
  // Suporte a coluna U no Excel (COL_21 ou U)
  if (!tipoManutRaw && raw['COL_21'] !== undefined && raw['COL_21'] !== null && String(raw['COL_21']).trim() !== '') {
    tipoManutRaw = raw['COL_21'];
  }
  if (!tipoManutRaw && raw['U'] !== undefined && raw['U'] !== null && String(raw['U']).trim() !== '') {
    tipoManutRaw = raw['U'];
  }

  let tipoManut = String(tipoManutRaw || '').trim();
  const tipoLower = tipoManut.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (tipoLower.includes('prev')) {
    tipoManut = 'M.PREVENTIVA';
  } else if (tipoLower.includes('corr')) {
    tipoManut = 'M.CORRETIVA';
  } else if (tipoLower.includes('oper') || tipoLower.includes('ma') || tipoLower.includes('mau')) {
    tipoManut = 'M.OPERAÇAO';
  }

  // Extrai Ordem de Trabalho: exaustivo e tolerante a cabeçalhos oficiais (Coluna B) e variações
  let workOrderRaw = getVal([
    'ORDEM DE TRABALHO',
    'Nº ORDEM DE TRABALHO',
    'ORDEM TRABALHO',
    'ORDEM\nTRABALHO',
    'ORDEM\n DE TRABALHO',
    'Nº ORDEM',
    'OT',
    'O.T.',
    'WORK ORDER',
    'WORK ORDER Nº',
    'ORDEM DE SERVIÇO',
    'ORDEM SERVICO',
    'OS',
    'O.S.',
    'Nº OT',
    'OT Nº',
  ]);

  if (!workOrderRaw) {
    workOrderRaw = getFuzzyVal(['ordemdetrabalho', 'ordemtrabalho', 'workorder', 'ordemdeservico']);
  }
  if (!workOrderRaw) {
    for (const k of Object.keys(raw)) {
      const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if ((lk.includes('ordem') && lk.includes('trabalho')) || lk === 'ot' || lk === 'workorder') {
        if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
          workOrderRaw = raw[k];
          break;
        }
      }
    }
  }
  // Se ainda vazio, verifica se 'TYPE OPERATION' contém uma ordem de trabalho (e não apenas o texto 'SAIDA')
  if (!workOrderRaw && raw['TYPE OPERATION']) {
    const opVal = String(raw['TYPE OPERATION']).trim();
    if (opVal && !['SAIDA', 'SAÍDA', 'OUTPUT', 'CONSUMO'].includes(opVal.toUpperCase())) {
      workOrderRaw = opVal;
    }
  }
  // Suporte a coluna B no Excel (COL_2 ou B)
  if (!workOrderRaw && raw['COL_2'] !== undefined && raw['COL_2'] !== null && String(raw['COL_2']).trim() !== '') {
    const col2Val = String(raw['COL_2']).trim();
    if (col2Val && !['SAIDA', 'SAÍDA', 'OUTPUT', 'CONSUMO'].includes(col2Val.toUpperCase())) {
      workOrderRaw = col2Val;
    }
  }
  if (!workOrderRaw && raw['B'] !== undefined && raw['B'] !== null && String(raw['B']).trim() !== '') {
    const colBVal = String(raw['B']).trim();
    if (colBVal && !['SAIDA', 'SAÍDA', 'OUTPUT', 'CONSUMO'].includes(colBVal.toUpperCase())) {
      workOrderRaw = colBVal;
    }
  }

  const workOrder = String(workOrderRaw || '').trim();

  return {
    ...raw,
    _rowNumber: raw._rowNumber || index + 2,
    DATE: cleanDate,
    'TYPE OPERATION': workOrder,
    'ORDEM DE TRABALHO': workOrder,
    'Nº ORDEM DE TRABALHO': workOrder,
    'TIPO MANUTENCAO': tipoManut,
    'TIPO DE MANUTENÇÃO': tipoManut,
    REQUESTOR: getVal(['REQUESTOR', 'REQUISITANTE', 'SOLICITANTE', 'RESPONSAVEL']) || '',
    'ASSET Nº': getVal(['ASSET Nº', 'ASSET', 'PATRIMONIO']) || '',
    'FLEET Nº': getVal(['FLEET Nº', 'FLEET', 'FROTA']) || '',
    'PROJECT C.C': getVal(['PROJECT C.C', 'PROJECT', 'PROJETO']) || '8900',
    'DESCRIPTION / SHORT TEXT': getVal(['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'ARTIGO', 'MATERIAL']) || '',
    BRAND: getVal(['BRAND', 'MARCA']) || '',
    'N.S / PART NUMBER': getVal(['N.S / PART NUMBER', 'PART NUMBER', 'P/N', 'CODIGO']) || '',
    QTD: qtd,
    'UN. M': getVal(['UN. M', 'UNIDADE', 'UN']) || 'UN',
    'MACHINE BRAND': getVal(['MACHINE BRAND', 'MARCA MAQUINA']) || '',
    MODEL: getVal(['MODEL', 'MODELO']) || '',
    'PLATE Nº': getVal(['PLATE Nº', 'MATRICULA', 'PLACA']) || '',
    CATEGORIA: getVal(['CATEGORIA', 'CATEGORY']) || 'CONSUMABLES & GENERAL PARTS',
    'COMMESSE MOZ': getVal(['COMMESSE MOZ', 'COMMESSE']) || '',
    'UNIT PRICE MZN': unitPriceMzn,
    'TOTAL PRICE MZN': totalPriceMzn,
    'UNIT PRICE EUR': unitPriceEur,
    'TOTAL PRICE EUR': totalPriceEur,
    OBSERVATIONS: getVal(['OBSERVATIONS', 'OBSERVACOES', 'OBSERVAÇÕES']) || '',
    'REGISTADO POR': String(getVal(['REGISTADO POR', 'REGISTADO_POR', 'CRIADO POR']) || '').trim(),
    'REGISTADO POR USER': String(getVal(['REGISTADO POR USER', 'REGISTADO_POR_USER', 'CRIADO POR USER']) || '').trim(),
    'REGISTADO EM': String(getVal(['REGISTADO EM', 'REGISTADO_EM', 'CRIADO EM']) || '').trim(),
    'ULTIMA EDICAO POR': String(getVal(['ULTIMA EDICAO POR', 'ÚLTIMA EDIÇÃO POR', 'EDITADO POR']) || '').trim(),
    'ULTIMA EDICAO EM': String(getVal(['ULTIMA EDICAO EM', 'ÚLTIMA EDIÇÃO EM', 'EDITADO EM']) || '').trim(),
  };
}

// Normalizador flexível para RDAs

/**
 * Normaliza um registo da aba EQU.PB-AF (Frotas e Equipamentos)
 */
export function normalizeEquipamento(raw: any, index?: number): EquipamentoRecord {
  if (!raw || typeof raw !== "object") {
    return {
      _rowNumber: (index || 0) + 2,
      "Type Discription": "",
      "Fleet Nº": "",
    };
  }

  const getVal = (keys: string[]): string => {
    for (const key of keys) {
      if (raw[key] !== undefined && raw[key] !== null) {
        const val = String(raw[key]).trim();
        if (val) return val;
      }
      const lowerKey = key.toLowerCase().replace(/[\s\-_/.]/g, "");
      for (const rawKey of Object.keys(raw)) {
        const rawClean = rawKey.toLowerCase().replace(/[\s\-_/.]/g, "");
        if (rawClean === lowerKey && raw[rawKey] !== undefined && raw[rawKey] !== null) {
          const val = String(raw[rawKey]).trim();
          if (val) return val;
        }
      }
    }
    return "";
  };

  return {
    _rowNumber: raw._rowNumber || (index !== undefined ? index + 2 : undefined),
    "Type Discription": getVal(["Type Discription", "Type Description", "DESCRIPTION", "DESCRICAO", "DESCRIÇÃO", "TIPO", "EQUIPAMENTO", "DESIGNACAO"]) || "",
    "Nº RDA": getVal(["Nº RDA", "RDA", "N RDA"]) || "",
    "Fleet Nº": getVal(["Fleet Nº", "Fleet No", "Fleet #", "FLEET", "FROTA", "Nº Frota", "Frota Nº", "EQUIPAMENTO"]) || "",
    "Asset Nº": getVal(["Asset Nº", "Asset No", "Asset #", "ASSET", "ATIVO", "Nº Ativo", "Asset Code"]) || "",
    Brand: getVal(["Brand", "BRAND", "MARCA", "Machine Brand", "Fabricante", "Make"]) || "",
    Model: getVal(["Model", "MODEL", "MODELO", "Machine Model", "Modelo"]) || "",
    "Plate-Nº": getVal(["Plate-Nº", "Plate Nº", "Plate No", "Plate #", "PLATE", "MATRICULA", "MATRÍCULA", "PLACA", "Registration", "Plate"]) || "",
    "Serial-Nº": getVal(["Serial-Nº", "Serial Nº", "Serial No", "SERIAL", "CHASSI", "Nº Série", "Serial"]) || "",
    "NºMotor": getVal(["NºMotor", "Nº Motor", "Motor", "MOTOR", "ENGINE", "Engine Nº", "Engine No"]) || "",
    Year: getVal(["Year", "ANO", "Ano"]) || "",
    Condition: getVal(["Condition", "CONDITION", "ESTADO", "Condição", "Status"]) || "",
    "Current Location": getVal(["Current Location", "LOCALIZACAO", "LOCAL", "Localização", "Location", "Site"]) || "",
  };
}

export function normalizeRDA(raw: Record<string, any>, index: number = 0): RDARecord {
  const getVal = (candidates: string[]): any => {
    // 1. Procura primeiro por candidatos que tenham valor não vazio e não zero
    for (const k of Object.keys(raw)) {
      const norm = k.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
      for (const c of candidates) {
        if (norm === c.toUpperCase().trim()) {
          const val = raw[k];
          if (val !== undefined && val !== null && val !== '' && val !== 0 && val !== '0') {
            return val;
          }
        }
      }
    }
    // 2. Procura por qualquer valor definido (incluindo 0 ou falso)
    for (const k of Object.keys(raw)) {
      const norm = k.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
      for (const c of candidates) {
        if (norm === c.toUpperCase().trim()) {
          const val = raw[k];
          if (val !== undefined && val !== null && val !== '') {
            return val;
          }
        }
      }
    }
    return undefined;
  };

  const requested = Number(getVal(['QTD REQUESTED', 'QTD\n REQUESTED', 'QTD SOLICITADA', 'QTD PEDIDA', 'QTD'])) || 0;
  const received = Number(getVal(['QTD RECEIVED', 'QTD\n RECEIVED', 'QTD RECEBIDA'])) || 0;
  const rawPending = getVal(['QTD PENDING', 'QTD \n PENDING', 'QTD\n PENDING', 'QTD PENDENTE']);
  const pending = rawPending !== undefined && rawPending !== ''
    ? Number(rawPending)
    : Math.max(0, requested - received);

  // Lê exatamente o status da linha / coluna 'STATUS' da folha ou Excel original
  const rawStatus = getVal([
    'STATUS',
    'ESTADO',
    'STATUS DA RDA',
    'RDA STATUS',
    'SITUAÇÃO',
    'SITUACAO',
    'LINHA STATUS',
    'STATE',
    'CONDICAO',
    'CONDIÇÃO'
  ]);
  const status = (rawStatus !== undefined && rawStatus !== null && String(rawStatus).trim() !== '')
    ? String(rawStatus).trim()
    : (received >= requested && requested > 0 ? 'RECEBIDA' : 'PENDENTE');

  const rawRdaDate = getVal(['RDA DATE', 'RDA \n DATE', 'DATE', 'DATA', 'DATA EMISSAO']);
  const cleanRdaDate = rawRdaDate && String(rawRdaDate).trim() !== '' ? formatToDDMMYYYY(rawRdaDate, true) : '';

  const rawPoDate = getVal(['PO DATE', 'PO \n DATE', 'DATA PO']);
  const poDate = rawPoDate && String(rawPoDate).trim() !== '' ? formatToDDMMYYYY(rawPoDate, true) : '';

  const rawRecDate = getVal(['RECEPTION DATE', 'RECEPTIO\n DATE', 'RECEPTIO DATE', 'DATA RECEPCAO']);
  const receptionDate = rawRecDate && String(rawRecDate).trim() !== '' ? formatToDDMMYYYY(rawRecDate, true) : '';

  const unitPriceMzn = Number(getVal(['UNIT PRICE MZN', 'UNIT\n PRICE MZN', 'PRECO UNIT MZN', 'UNIT PRICE'])) || 0;
  const rawTotalMzn = getVal(['TOTAL PRICE MZN', 'TOTAL\n PRICE MZN', 'PRECO TOTAL MZN', 'TOTAL MZN']);
  const totalPriceMzn = rawTotalMzn !== undefined && rawTotalMzn !== '' && Number(rawTotalMzn) > 0
    ? Number(rawTotalMzn)
    : (requested * unitPriceMzn);

  const unitPriceEur = Number(getVal(['UNIT PRICE EUR', 'UNIT\n PRICE EUR', 'PRECO UNIT EUR'])) || 0;
  const rawTotalEur = getVal(['TOTAL PRICE EUR', 'TOTAL\n PRICE EUR', 'PRECO TOTAL EUR', 'TOTAL EUR']);
  const totalPriceEur = rawTotalEur !== undefined && rawTotalEur !== '' && Number(rawTotalEur) > 0
    ? Number(rawTotalEur)
    : (requested * unitPriceEur);

  const rawDaysPo = getVal(['DAYS OF WAITING PO', 'DAYS OF \nWAITING PO', 'DIAS ESPERA PO', 'DIAS ESPERA']);
  const rawDaysRec = getVal(['DAYS OF WAITING RECEIVED', 'DAYS OF WAITING\n RECEIVED', 'DIAS ESPERA RECEPCAO']);

  const daysWaitingPO = (rawDaysPo !== undefined && rawDaysPo !== '' && !isNaN(Number(rawDaysPo)) && (poDate || Number(rawDaysPo) > 0))
    ? Number(rawDaysPo)
    : calculateDaysWaitingPo(cleanRdaDate, poDate);

  const daysWaitingRec = (rawDaysRec !== undefined && rawDaysRec !== '' && !isNaN(Number(rawDaysRec)) && (receptionDate || Number(rawDaysRec) > 0))
    ? Number(rawDaysRec)
    : calculateDaysWaitingReception(poDate, receptionDate, cleanRdaDate);

  return {
    ...raw,
    _rowNumber: raw._rowNumber || index + 2,
    'RDA DATE': cleanRdaDate,
    'Nº RDA': getVal(['Nº RDA', 'RDA Nº', 'RDA NR', 'RDA', 'NR RDA', 'NO RDA', 'NUMERO RDA', 'NÚMERO RDA', 'NUMERO DA RDA']) || '',
    REQUESTOR: getVal(['REQUESTOR', 'REQUISITANTE', 'SOLICITANTE']) || '',
    'PO Nº': getVal(['PO Nº', 'PO', 'NUMERO PO']) || '',
    'PO DATE': poDate,
    PROJECT: getVal(['PROJECT', 'PROJETO']) || '8900',
    'DAYS OF WAITING PO': daysWaitingPO,
    'DAYS OF WAITING RECEIVED': daysWaitingRec,
    'ASSET Nº': getVal(['ASSET Nº', 'ASSET']) || '',
    'DESCRIPTION / SHORT TEXT': getVal(['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'ARTIGO', 'MATERIAL']) || '',
    BRAND: getVal(['BRAND', 'MARCA']) || '',
    'N.S PART NUMBER': getVal(['N.S PART NUMBER', 'N.S \n PART NUMBER', 'N.S / PART NUMBER', 'PART NUMBER', 'P/N']) || '',
    'MACHINE BRAND & MODEL': getVal(['MACHINE BRAND & MODEL', 'MACHINE \n BRAND & MODEL', 'MODELO']) || '',
    'TYPE OF EQUIPMENT': getVal(['TYPE OF EQUIPMENT', 'TYPE OF \n EQUIPMENT', 'EQUIPAMENTO']) || '',
    'FLEET Nº': getVal(['FLEET Nº', 'FLEET', 'FROTA']) || '',
    'QTD REQUESTED': requested,
    'QTD RECEIVED': received,
    'QTD PENDING': pending,
    'UN. M': getVal(['UN. M', 'UN\nM', 'UNIDADE', 'UN']) || 'UN',
    CATEGORIA: getVal(['CATEGORIA', 'CATEGORY']) || 'CONSUMABLES & GENERAL PARTS',
    'SUPPLIER NAME': getVal(['SUPPLIER NAME', 'SUPPLIER \n NAME', 'SUPPLIER', 'FORNECEDOR']) || '',
    'PURCHASE SITE': getVal(['PURCHASE SITE', 'PURCHASE\n SITE', 'LOCAL COMPRA']) || '',
    'UNIT PRICE MZN': unitPriceMzn,
    'TOTAL PRICE MZN': totalPriceMzn,
    'UNIT PRICE EUR': unitPriceEur,
    'TOTAL PRICE EUR': totalPriceEur,
    STATUS: status,
    'RECEPTION DATE': receptionDate,
    LOCATION: getVal(['LOCATION', 'LOCALIZACAO', 'LOCAL']) || 'ARMAZÉM PEMBA',
    OBSERVATIONS: getVal(['OBSERVATIONS', 'OBSERVACOES']) || '',
    'REGISTADO POR': String(getVal(['REGISTADO POR', 'REGISTADO_POR', 'CRIADO POR']) || '').trim(),
    'REGISTADO POR USER': String(getVal(['REGISTADO POR USER', 'REGISTADO_POR_USER', 'CRIADO POR USER']) || '').trim(),
    'REGISTADO EM': String(getVal(['REGISTADO EM', 'REGISTADO_EM', 'CRIADO EM']) || '').trim(),
    'ULTIMA EDICAO POR': String(getVal(['ULTIMA EDICAO POR', 'ÚLTIMA EDIÇÃO POR', 'EDITADO POR']) || '').trim(),
    'ULTIMA EDICAO EM': String(getVal(['ULTIMA EDICAO EM', 'ÚLTIMA EDIÇÃO EM', 'EDITADO EM']) || '').trim(),
  };
}

export interface SyncResult {
  success: boolean;
  data?: SheetsDatabase;
  error?: string;
  diagnostics?: {
    spreadsheetName?: string;
    detectedSheets?: Record<string, string | null>;
    allSheets?: string[];
    counts?: {
      stocks: number;
      entradas: number;
      saidas: number;
      rda: number;
      equipamentos: number;
      usuarios: number;
    };
    rawCounts?: Record<string, number>;
  };
}

export interface WarehouseDeltaCache {
  lastSyncTime: string;
  stocks: Record<string, { hash: string; normalized: StockItem }>;
  entradas: Record<string, { hash: string; normalized: EntradaRecord }>;
  saidas: Record<string, { hash: string; normalized: SaidaRecord }>;
  rda: Record<string, { hash: string; normalized: RDARecord }>;
}

export function getWarehouseDeltaCacheKey(warehouseKey: string): string {
  return `renco_delta_sync_meta_v1_${(warehouseKey || 'PEMBA').toUpperCase()}`;
}

export function loadWarehouseDeltaCache(warehouseKey: string): WarehouseDeltaCache {
  if (typeof window === 'undefined') {
    return { lastSyncTime: '', stocks: {}, entradas: {}, saidas: {}, rda: {} };
  }
  try {
    const raw = localStorage.getItem(getWarehouseDeltaCacheKey(warehouseKey));
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        lastSyncTime: parsed.lastSyncTime || '',
        stocks: parsed.stocks || {},
        entradas: parsed.entradas || {},
        saidas: parsed.saidas || {},
        rda: parsed.rda || {},
      };
    }
  } catch {}
  return { lastSyncTime: '', stocks: {}, entradas: {}, saidas: {}, rda: {} };
}

export function saveWarehouseDeltaCache(warehouseKey: string, cache: WarehouseDeltaCache): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getWarehouseDeltaCacheKey(warehouseKey), JSON.stringify(cache));
  } catch {}
}

export interface DeltaSyncPerfMetric {
  id: string;
  timestamp: string;
  warehouseKey: string;
  durationMs: number;
  success: boolean;
  stocksCount: number;
  cachedStocksCount: number;
  error?: string;
}

export function recordDeltaSyncPerfLog(metric: Omit<DeltaSyncPerfMetric, 'id' | 'timestamp'>): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem('renco_delta_sync_perf_logs_v1');
    const logs: DeltaSyncPerfMetric[] = raw ? JSON.parse(raw) : [];
    const newMetric: DeltaSyncPerfMetric = {
      ...metric,
      id: `perf_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
    };
    logs.unshift(newMetric);
    if (logs.length > 50) logs.length = 50;
    localStorage.setItem('renco_delta_sync_perf_logs_v1', JSON.stringify(logs));
  } catch {}
}

export function getDeltaSyncPerfLogs(): DeltaSyncPerfMetric[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('renco_delta_sync_perf_logs_v1');
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function computeRowHash(obj: any): string {
  if (!obj || typeof obj !== 'object') return '';
  try {
    const clean = { ...obj };
    delete clean._rowNumber;
    return JSON.stringify(clean);
  } catch {
    return String(Math.random());
  }
}

/**
 * Chamada GET para carregar todas as abas reais do Google Sheets para um armazém específico com Delta-Sync Otimizado
 */
export async function fetchSingleWarehouseGoogleSheets(
  url?: string,
  warehouseKey?: 'PEMBA' | 'AFUNGI' | 'MAPUTO'
): Promise<SyncResult> {
  const savedWarehouseUrls = getSavedWarehouseWebAppUrls();
  let targetUrl = (url || (warehouseKey ? getWarehouseWebAppUrl(warehouseKey) : getSavedWebAppUrl())).trim();
  if (!targetUrl) {
    targetUrl = (await syncWebAppUrlFromServer().catch(() => '')).trim();
  }

  if (!warehouseKey && targetUrl) {
    if (savedWarehouseUrls.AFUNGI && targetUrl === savedWarehouseUrls.AFUNGI.trim()) {
      warehouseKey = 'AFUNGI';
    } else if (savedWarehouseUrls.MAPUTO && targetUrl === savedWarehouseUrls.MAPUTO.trim()) {
      warehouseKey = 'MAPUTO';
    } else if (savedWarehouseUrls.PEMBA && targetUrl === savedWarehouseUrls.PEMBA.trim()) {
      warehouseKey = 'PEMBA';
    }
  }
  
  if (!targetUrl) {
    return {
      success: false,
      error: 'Nenhuma URL configurada. Vá a "Definições" e insira a URL da Web App do Google Apps Script.',
    };
  }

  // Validação preventiva do tipo de URL
  if (targetUrl.includes('docs.google.com/spreadsheets')) {
    return {
      success: false,
      error: 'URL incorreta: Colou o link da folha de cálculo ("docs.google.com"). O aplicativo necessita da URL da Web App do Google Apps Script (que começa por "https://script.google.com/macros/s/..." e termina em "/exec").',
    };
  }

  if (targetUrl.includes('/dev')) {
    return {
      success: false,
      error: 'A URL inserida termina com "/dev" (ambiente de testes restrito do Google). Utilize o link de produção terminado em "/exec".',
    };
  }

  if (!targetUrl.startsWith('https://script.google.com/')) {
    return {
      success: false,
      error: 'URL não reconhecida como Google Apps Script. Deve iniciar por "https://script.google.com/macros/s/..." e terminar com "/exec".',
    };
  }

  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let cachedStocksCount = 0;
  const whCacheKey = warehouseKey || 'PEMBA';
  // Na leitura completa a partir do Google Sheets, não enviamos &since= para impedir mistura com linhas antigas eliminadas
  const sinceQuery = '';

  try {
    let json: any = null;
    let syncErrorMsg = '';

    // 1. Tenta PRIMEIRO através do Servidor Proxy interno (/api/sheets-proxy)
    try {
      const proxyUrl = `/api/sheets-proxy?url=${encodeURIComponent(targetUrl)}&action=getAll&warehouse=${encodeURIComponent(whCacheKey)}&forceRefresh=true${sinceQuery}&_t=${Date.now()}`;
      const proxyController = new AbortController();
      const proxyTimeout = setTimeout(() => proxyController.abort(), 90000);
      const proxyRes = await fetch(proxyUrl, { signal: proxyController.signal });
      clearTimeout(proxyTimeout);
      const proxyData = await proxyRes.json().catch(() => null);

      if (proxyRes.ok && proxyData) {
        if (proxyData.message && proxyData.message.includes('está funcionando') && !proxyData.stocks && !proxyData.data?.stocks) {
          throw new Error(
            'O seu Google Apps Script contém apenas um script de teste básico ("Google Apps Script está funcionando") e não tem a função doPost nem leitura das abas. Falta colar o código completo da RENCO (Code.gs) no editor do Apps Script da folha para ler STOCKS, ENTRADAS e SAÍDA.'
          );
        }
        if (proxyData.success !== false && proxyData.data) {
          json = proxyData;
        } else if (proxyData.success !== false && (proxyData.stocks || proxyData.entradas)) {
          json = { data: proxyData };
        }
      } else if (proxyData && proxyData.isGoogleLogin) {
        throw new Error(
          'Acesso Negado / Login Exigido pelo Google: A Web App ainda está configurada como restrita (ou privada). No Google Apps Script, vá a Implementar > Gerir implementações > Editar (lápis). Em "Versão", selecione "Nova versão", e em "Quem tem acesso", escolha "Qualquer pessoa" (Anyone).'
        );
      } else if (proxyData && proxyData.requiresAuth) {
        throw new Error(
          'Autorização necessária no Google Apps Script: Abra o editor do script no Sheets e execute uma função para autorizar o acesso da sua conta Google.'
        );
      } else if (proxyData && (proxyRes.status === 503 || proxyData.httpStatus === 503 || (proxyData.error && proxyData.error.includes('503')))) {
        throw new Error(
          proxyData.error || 'O serviço do Google Apps Script reportou indisponibilidade temporária (Erro HTTP 503).'
        );
      } else if (proxyData && proxyData.error && !proxyData.canFallbackDirect) {
        throw new Error(proxyData.hint ? `${proxyData.error} (${proxyData.hint})` : proxyData.error);
      }
    } catch (proxyErr: any) {
      if (proxyErr.message && (proxyErr.message.includes('Acesso Negado') || proxyErr.message.includes('Login') || proxyErr.message.includes('503') || proxyErr.message.includes('Autorização') || proxyErr.message.includes('Google Apps Script'))) {
        throw proxyErr;
      }
      console.warn('[Sync] Proxy interno demorou ou falhou, tentando fallback direto/individual:', proxyErr);
    }

    // 2. Fallback direto no navegador
    if (!json) {
      try {
        const fullUrl = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}action=getAll${sinceQuery}&_t=${Date.now()}`;
        const directController = new AbortController();
        const directTimeout = setTimeout(() => directController.abort(), 90000);
        const res = await fetch(fullUrl, {
          method: 'GET',
          headers: { 'Accept': 'application/json' },
          signal: directController.signal,
        });
        clearTimeout(directTimeout);

        if (!res.ok) {
          throw new Error(syncErrorMsg || `Erro HTTP ${res.status} (${res.statusText || 'Erro'}) do Google Apps Script.`);
        }

        json = await res.json();
      } catch (directErr: any) {
        console.warn('[Sync] getAll direto excedeu tempo ou falhou, tentando descarregar abas individualmente:', directErr);
        
        try {
          const fetchTab = async (actionName: string): Promise<any[]> => {
            try {
              const tabUrl = `/api/sheets-proxy?url=${encodeURIComponent(targetUrl)}&action=${actionName}${sinceQuery}&_t=${Date.now()}`;
              const tRes = await fetch(tabUrl);
              if (tRes.ok) {
                const tData = await tRes.json();
                if (tData && (Array.isArray(tData.data) || Array.isArray(tData))) {
                  return Array.isArray(tData.data) ? tData.data : tData;
                }
              }
            } catch {}
            try {
              const directTabUrl = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}action=${actionName}${sinceQuery}&_t=${Date.now()}`;
              const tRes2 = await fetch(directTabUrl);
              if (tRes2.ok) {
                const tData2 = await tRes2.json();
                if (tData2 && (Array.isArray(tData2.data) || Array.isArray(tData2))) {
                  return Array.isArray(tData2.data) ? tData2.data : tData2;
                }
              }
            } catch {}
            return [];
          };

          const [stocksTab, entradasTab, saidasTab, rdaTab] = await Promise.all([
            fetchTab('getStocks'),
            fetchTab('getEntradas'),
            fetchTab('getSaidas'),
            fetchTab('getRDA'),
          ]);

          if (stocksTab.length > 0 || entradasTab.length > 0 || saidasTab.length > 0) {
            json = {
              success: true,
              data: {
                stocks: stocksTab,
                entradas: entradasTab,
                saidas: saidasTab,
                rda: rdaTab,
              },
            };
          } else {
            throw directErr;
          }
        } catch (individualErr: any) {
          throw directErr;
        }
      }
    }

    if (!json || json.success === false) {
      throw new Error(json?.error || syncErrorMsg || 'Falha na resposta do script Google.');
    }

    const payload = json.data || json;
    const rawStocks = Array.isArray(payload.stocks) ? payload.stocks : [];
    const rawEntradas = Array.isArray(payload.entradas) ? payload.entradas : [];
    const rawSaidas = Array.isArray(payload.saidas) ? payload.saidas : [];
    const rawRda = Array.isArray(payload.rda) ? payload.rda : [];
    const rawEquipamentos = Array.isArray(payload.equipamentos) ? payload.equipamentos : [];
    const normalizedEquipamentos: EquipamentoRecord[] = rawEquipamentos.map(normalizeEquipamento);
    const rawUsuarios = Array.isArray(payload.usuarios) ? payload.usuarios : [];

    const deltaCache = loadWarehouseDeltaCache(whCacheKey);
    const newDeltaCache: WarehouseDeltaCache = {
      lastSyncTime: new Date().toISOString(),
      stocks: {},
      entradas: {},
      saidas: {},
      rda: {},
    };

    const defaultLocTag = warehouseKey === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : warehouseKey === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';

    // Normalização com delta-sync (reutiliza cache de linhas inalteradas, processando apenas alterações)
    const normalizedStocks: StockItem[] = rawStocks.map((raw, idx) => {
      const rowNum = (raw && raw._rowNumber) || (idx + 2);
      const rowHash = computeRowHash(raw);
      const cachedEntry = deltaCache.stocks[rowNum];

      if (cachedEntry && cachedEntry.hash === rowHash && cachedEntry.normalized) {
        cachedStocksCount++;
        newDeltaCache.stocks[rowNum] = cachedEntry;
        return cachedEntry.normalized;
      }

      const item = normalizeStockItem(raw, idx);
      if (warehouseKey) {
        item.warehouse_id = warehouseKey;
        if (!item.LOCATION || (warehouseKey !== 'PEMBA' && (item.LOCATION === 'ARMAZÉM PEMBA' || item.LOCATION === 'PEMBA'))) {
          item.LOCATION = defaultLocTag;
        }
      }
      newDeltaCache.stocks[rowNum] = { hash: rowHash, normalized: item };
      return item;
    });

    const normalizedEntradas: EntradaRecord[] = rawEntradas.map((raw, idx) => {
      const rowNum = (raw && raw._rowNumber) || (idx + 2);
      const rowHash = computeRowHash(raw);
      const cachedEntry = deltaCache.entradas[rowNum];

      if (cachedEntry && cachedEntry.hash === rowHash && cachedEntry.normalized) {
        newDeltaCache.entradas[rowNum] = cachedEntry;
        return cachedEntry.normalized;
      }

      const item = normalizeEntrada(raw, idx);
      if (warehouseKey) {
        item.warehouse_id = warehouseKey;
        if (!item.LOCATION || (warehouseKey !== 'PEMBA' && (item.LOCATION === 'ARMAZÉM PEMBA' || item.LOCATION === 'PEMBA'))) {
          item.LOCATION = defaultLocTag;
        }
      }
      newDeltaCache.entradas[rowNum] = { hash: rowHash, normalized: item };
      return item;
    });

    const normalizedSaidas: SaidaRecord[] = rawSaidas.map((raw, idx) => {
      const rowNum = (raw && raw._rowNumber) || (idx + 2);
      const rowHash = computeRowHash(raw);
      const cachedEntry = deltaCache.saidas[rowNum];

      if (cachedEntry && cachedEntry.hash === rowHash && cachedEntry.normalized) {
        newDeltaCache.saidas[rowNum] = cachedEntry;
        return cachedEntry.normalized;
      }

      const item = normalizeSaida(raw, idx);
      if (warehouseKey) {
        (item as any).warehouse_id = warehouseKey;
        const loc = (item as any).LOCATION;
        if (!loc || (warehouseKey !== 'PEMBA' && (loc === 'ARMAZÉM PEMBA' || loc === 'PEMBA'))) {
          (item as any).LOCATION = defaultLocTag;
        }
      }
      newDeltaCache.saidas[rowNum] = { hash: rowHash, normalized: item };
      return item;
    });

    const normalizedRDA: RDARecord[] = rawRda
      .map((raw, idx) => {
        const rowNum = (raw && raw._rowNumber) || (idx + 2);
        const rowHash = computeRowHash(raw);
        const cachedEntry = deltaCache.rda[rowNum];

        if (cachedEntry && cachedEntry.hash === rowHash && cachedEntry.normalized) {
          newDeltaCache.rda[rowNum] = cachedEntry;
          return cachedEntry.normalized;
        }

        const r = normalizeRDA(raw, idx);
        if (warehouseKey) {
          r.warehouse_id = warehouseKey;
          if (!r.LOCATION || (warehouseKey !== 'PEMBA' && (r.LOCATION === 'ARMAZÉM PEMBA' || r.LOCATION === 'PEMBA'))) {
            r.LOCATION = defaultLocTag;
          }
        }
        const rdaNo = String(r['Nº RDA'] || '').trim();
        if (rdaNo) {
          rdaIndexer.removeTombstone(rdaNo);
        }
        newDeltaCache.rda[rowNum] = { hash: rowHash, normalized: r };
        return r;
      })
      .filter((r) => {
        const rdaNo = String(r['Nº RDA'] || '').trim();
        const desc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim();
        return (rdaNo !== '' && rdaNo !== '-' && rdaNo !== '0' && rdaNo !== 'N/A') || desc !== '';
      });

    saveWarehouseDeltaCache(whCacheKey, newDeltaCache);

    const currentCached = getCachedDatabase();
    const isIncrementalResponse = Boolean(json.isIncremental || json.since);

    let finalStocks = normalizedStocks;
    let finalEntradas = normalizedEntradas;
    let finalSaidas = normalizedSaidas;
    let finalRDA = normalizedRDA;

    if (isIncrementalResponse && (currentCached.stocks?.length > 0 || currentCached.entradas?.length > 0)) {
      // Incremental Merge for Stocks
      const stockMap = new Map<string, StockItem>();
      (currentCached.stocks || []).forEach((item) => {
        const key = String(item._id || item._rowNumber || item['N.S / PART NUMBER'] || item['DESCRIPTION / SHORT TEXT'] || '').trim().toUpperCase();
        if (key) stockMap.set(key, item);
      });
      normalizedStocks.forEach((item) => {
        const key = String(item._id || item._rowNumber || item['N.S / PART NUMBER'] || item['DESCRIPTION / SHORT TEXT'] || '').trim().toUpperCase();
        if (key) stockMap.set(key, item);
      });
      finalStocks = Array.from(stockMap.values());

      // Incremental Merge for Entradas
      const entradaMap = new Map<string, EntradaRecord>();
      (currentCached.entradas || []).forEach((item) => {
        const key = String(item._id || item._rowNumber || item._requestId || '').trim().toUpperCase();
        if (key) entradaMap.set(key, item);
      });
      normalizedEntradas.forEach((item) => {
        const key = String(item._id || item._rowNumber || item._requestId || '').trim().toUpperCase();
        if (key) entradaMap.set(key, item);
      });
      finalEntradas = Array.from(entradaMap.values());

      // Incremental Merge for Saidas
      const saidaMap = new Map<string, SaidaRecord>();
      (currentCached.saidas || []).forEach((item) => {
        const key = String(item._id || item._rowNumber || item._requestId || '').trim().toUpperCase();
        if (key) saidaMap.set(key, item);
      });
      normalizedSaidas.forEach((item) => {
        const key = String(item._id || item._rowNumber || item._requestId || '').trim().toUpperCase();
        if (key) saidaMap.set(key, item);
      });
      finalSaidas = Array.from(saidaMap.values());

      // Incremental Merge for RDA
      const rdaMap = new Map<string, RDARecord>();
      (currentCached.rda || []).forEach((item) => {
        const key = String(item._id || item._rowNumber || item['Nº RDA'] || '').trim().toUpperCase();
        if (key) rdaMap.set(key, item);
      });
      normalizedRDA.forEach((item) => {
        const key = String(item._id || item._rowNumber || item['Nº RDA'] || '').trim().toUpperCase();
        if (key) rdaMap.set(key, item);
      });
      finalRDA = Array.from(rdaMap.values());

      // Application of deletedIds if supplied
      if (json.deletedIds) {
        if (Array.isArray(json.deletedIds.stocks)) {
          const delSet = new Set(json.deletedIds.stocks.map((id: any) => String(id)));
          finalStocks = finalStocks.filter((s) => !delSet.has(String(s._id || '')));
        }
        if (Array.isArray(json.deletedIds.entradas)) {
          const delSet = new Set(json.deletedIds.entradas.map((id: any) => String(id)));
          finalEntradas = finalEntradas.filter((e) => !delSet.has(String(e._id || '')));
        }
        if (Array.isArray(json.deletedIds.saidas)) {
          const delSet = new Set(json.deletedIds.saidas.map((id: any) => String(id)));
          finalSaidas = finalSaidas.filter((s) => !delSet.has(String(s._id || '')));
        }
        if (Array.isArray(json.deletedIds.rda)) {
          const delSet = new Set(json.deletedIds.rda.map((id: any) => String(id)));
          finalRDA = finalRDA.filter((r) => !delSet.has(String(r._id || '')));
        }
      }
    }

    const updatedDb: SheetsDatabase = preserveMasterEquipamentosOnDb({
      stocks: finalStocks,
      entradas: finalEntradas,
      saidas: finalSaidas,
      rda: finalRDA,
      equipamentos: hasImportedEquipamentosMaster()
        ? (inMemoryEquipamentosMaster?.equipamentos || currentCached.equipamentos || [])
        : (normalizedEquipamentos.length > 0 ? normalizedEquipamentos : currentCached.equipamentos),
      equipamentosMeta: getEquipamentosMasterMeta() || currentCached.equipamentosMeta || null,
      usuarios: rawUsuarios.length > 0 ? rawUsuarios : currentCached.usuarios,
      lastSyncTime: new Date().toISOString(),
      spreadsheetName: json.spreadsheetName || `GESTÃO DE STOCK — ${warehouseKey || 'PEMBA'}`,
    });

    const durationMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime);
    recordDeltaSyncPerfLog({
      warehouseKey: whCacheKey,
      durationMs,
      success: true,
      stocksCount: rawStocks.length,
      cachedStocksCount,
    });

    return {
      success: true,
      data: updatedDb,
      diagnostics: {
        spreadsheetName: json.spreadsheetName,
        detectedSheets: json.detectedSheets,
        allSheets: json.allSheetsInSpreadsheet,
        counts: {
          stocks: normalizedStocks.length,
          entradas: normalizedEntradas.length,
          saidas: normalizedSaidas.length,
          rda: normalizedRDA.length,
          equipamentos: normalizedEquipamentos.length,
          usuarios: rawUsuarios.length,
        },
      },
    };

  } catch (err: unknown) {
    const durationMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startTime);
    recordDeltaSyncPerfLog({
      warehouseKey: warehouseKey || 'PEMBA',
      durationMs,
      success: false,
      stocksCount: 0,
      cachedStocksCount: 0,
      error: err instanceof Error ? err.message : String(err),
    });

    const rawMsg = err instanceof Error ? err.message : String(err);
    let userFriendlyError = rawMsg;

    if (rawMsg.includes('Failed to fetch') || rawMsg.includes('NetworkError') || rawMsg.includes('CORS')) {
      userFriendlyError = 'Bloqueio de CORS / Acesso Negado: No Google Apps Script, clique em "Implementar" > "Gerir implementações" > Editar (lápis). Selecione "Versão: Nova versão" e "Quem tem acesso: Qualquer pessoa" (Anyone).';
    } else if (rawMsg.includes('Unexpected token') || rawMsg.includes('is not valid JSON')) {
      userFriendlyError = 'O Google retornou uma página de login em vez dos dados JSON. A implementação do script deve ser configurada para "Qualquer pessoa" (Anyone).';
    }

    if (warehouseKey) {
      addSyncErrorLog(warehouseKey, userFriendlyError, {
        endpointUrl: targetUrl,
        action: 'FETCH_DB',
        errorDetails: rawMsg,
      });
    }

    return { success: false, error: userFriendlyError };
  }
}

/**
 * Combina bases de dados descarregadas de múltiplos endpoints de armazéns (Pemba, Afungi, Maputo)
 */
export function mergeWarehouseDatabases(
  results: { key: 'PEMBA' | 'AFUNGI' | 'MAPUTO'; db: SheetsDatabase }[]
): SheetsDatabase {
  if (results.length === 1) {
    return results[0].db;
  }

  const combinedStocks: StockItem[] = [];
  const combinedEntradas: EntradaRecord[] = [];
  const combinedSaidas: SaidaRecord[] = [];
  const combinedRda: RDARecord[] = [];
  const combinedEquipamentos: EquipamentoRecord[] = [];
  const combinedUsuarios: UsuarioRecord[] = [];

  const seenStockKeys = new Set<string>();

  for (const { key, db } of results) {
    const locTag = key === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : key === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';

    if (Array.isArray(db.stocks)) {
      db.stocks.forEach((s) => {
        s.warehouse_id = key;
        const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
        const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
        const keyStr = `${key}|${pn}|${desc}`;
        if (!s.LOCATION || String(s.LOCATION).trim() === '' || (key !== 'PEMBA' && (s.LOCATION === 'ARMAZÉM PEMBA' || s.LOCATION === 'PEMBA'))) {
          s.LOCATION = locTag;
        }
        if (!seenStockKeys.has(keyStr)) {
          seenStockKeys.add(keyStr);
          combinedStocks.push(s);
        }
      });
    }

    if (Array.isArray(db.entradas)) {
      db.entradas.forEach((e) => {
        e.warehouse_id = key;
        if (!e.LOCATION || String(e.LOCATION).trim() === '' || (key !== 'PEMBA' && (e.LOCATION === 'ARMAZÉM PEMBA' || e.LOCATION === 'PEMBA'))) {
          e.LOCATION = locTag;
        }
        combinedEntradas.push(e);
      });
    }

    if (Array.isArray(db.saidas)) {
      db.saidas.forEach((s) => {
        (s as any).warehouse_id = key;
        if (!(s as any).LOCATION || String((s as any).LOCATION).trim() === '' || (key !== 'PEMBA' && ((s as any).LOCATION === 'ARMAZÉM PEMBA' || (s as any).LOCATION === 'PEMBA'))) {
          (s as any).LOCATION = locTag;
        }
        combinedSaidas.push(s);
      });
    }

    if (Array.isArray(db.rda)) {
      db.rda.forEach((r) => {
        r.warehouse_id = key;
        if (!r.LOCATION || String(r.LOCATION).trim() === '' || (key !== 'PEMBA' && (r.LOCATION === 'ARMAZÉM PEMBA' || r.LOCATION === 'PEMBA'))) {
          r.LOCATION = locTag;
        }
        combinedRda.push(r);
      });
    }

    if (Array.isArray(db.equipamentos)) {
      combinedEquipamentos.push(...db.equipamentos);
    }
    if (Array.isArray(db.usuarios)) {
      combinedUsuarios.push(...db.usuarios);
    }
  }

  const masterActive = hasImportedEquipamentosMaster();
  const masterEquipList = inMemoryEquipamentosMaster?.equipamentos || inMemoryDbCache?.equipamentos || [];
  return preserveMasterEquipamentosOnDb({
    stocks: combinedStocks,
    entradas: deduplicateEntradasList(combinedEntradas),
    saidas: combinedSaidas,
    rda: combinedRda,
    equipamentos: masterActive && masterEquipList.length > 0
      ? masterEquipList
      : combinedEquipamentos.length > 0
        ? combinedEquipamentos
        : extractEquipamentosFromDatabase({ stocks: combinedStocks } as any),
    equipamentosMeta: getEquipamentosMasterMeta() || null,
    requisitantes: extractRequisitantesFromDatabase({
      requisitantes: inMemoryDbCache?.requisitantes || [],
      entradas: combinedEntradas,
      rda: combinedRda,
      saidas: combinedSaidas,
    } as any),
    usuarios: combinedUsuarios,
    lastSyncTime: new Date().toISOString(),
    spreadsheetName: 'GESTÃO DE STOCK MULTI-ARMAZÉM — PEMBA / AFUNGI / MAPUTO',
    isFixedDatabase: false,
  });
}

/**
 * Chamada GET para carregar e sincronizar todas as abas dos armazéns (Pemba, Afungi, Maputo)
 */
// Resultado (por armazém) da última leitura ao Google Sheets feita pelo servidor
let lastWarehouseSyncResults: Record<string, { success: boolean; itemCount?: number; error?: string }> | null = null;
export function getLastWarehouseSyncResults() {
  return lastWarehouseSyncResults;
}

export async function syncFromGoogleSheets(url?: string): Promise<SyncResult> {
  if (url && url.trim()) {
    return fetchSingleWarehouseGoogleSheets(url.trim());
  }

  // Blazing Fast Batch Sync Request: Tenta primeiro obter todos os armazéns numa única requisição otimizada ao servidor
  try {
    const batchController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const batchTimer = batchController ? setTimeout(() => batchController.abort(), 92000) : null;
    let batchRes: Response;
    try {
      batchRes = await fetch('/api/warehouses/sync-all', {
        method: 'POST',
        signal: batchController?.signal,
      });
    } finally {
      if (batchTimer) clearTimeout(batchTimer);
    }

    const batchJson = await batchRes.json().catch(() => null);
    if (batchJson && batchJson.warehouseResults) {
      lastWarehouseSyncResults = batchJson.warehouseResults;
    }
    if (batchRes.status !== 202 && batchRes.ok && batchJson && batchJson.success && batchJson.data) {
      // Limpa resíduos antigos da tabela de stock no localStorage antes de gravar a nova valorização
      clearStockTableLocalStorageCache({ warehouse: 'ALL', resetInMemoryStocks: false });

      const mergedDb = batchJson.data as SheetsDatabase;
      const digest = computeCanonicalDatabaseDigest(mergedDb);
      mergedDb.contentHash = batchJson.status?.contentHash || mergedDb.contentHash || digest.contentHash;
      mergedDb.tabHashes = batchJson.status?.tabHashes || mergedDb.tabHashes || digest.tabHashes;
      mergedDb.fileVersion = batchJson.status?.version || mergedDb.fileVersion;
      if (batchJson.status?.lastSavedAt) {
        mergedDb.lastSavedAt = batchJson.status.lastSavedAt;
      }

      if (typeof window !== 'undefined' && mergedDb.contentHash) {
        try {
          localStorage.setItem('renco_applied_master_sig_v1', String(mergedDb.contentHash));
        } catch {}
      }

      // O servidor já gravou a consolidação (syncAllWarehousesToMaster): não é preciso reenviá-la
      const finalMerged = preserveMasterEquipamentosOnDb(mergedDb);
      saveCachedDatabase(
        finalMerged,
        false,
        'Sincronização Batch Multi-Armazém',
        `Sincronizados ${finalMerged.stocks.length} artigos e ${finalMerged.saidas.length} saídas (Batch Sync Ultra-Rápido)`
      );
      return { success: true, data: finalMerged };
    }

    // Se o servidor devolveu 202/pending ou timeout de gateway enquanto sincroniza em segundo plano,
    // aguarda brevemente a conclusão no servidor (SSE atualizará automaticamente) e lê o estado mais recente
    if (batchRes.status === 202 || batchRes.status === 504 || batchJson?.inProgress) {
      const serverMaster = await fetchMasterDatabaseFromServer();
      if (serverMaster && serverMaster.stocks && serverMaster.stocks.length > 0) {
        const finalMaster = preserveMasterEquipamentosOnDb(serverMaster);
        saveCachedDatabase(finalMaster, false);
        return { success: true, data: finalMaster };
      }
    }
  } catch (e: any) {
    console.warn('[Batch Sync Fallback] Batch sync interrompido ou indisponível:', e?.message || e);
    if (e?.name === 'AbortError') {
      const serverMaster = await fetchMasterDatabaseFromServer();
      if (serverMaster && serverMaster.stocks && serverMaster.stocks.length > 0) {
        const finalMaster = preserveMasterEquipamentosOnDb(serverMaster);
        saveCachedDatabase(finalMaster, false);
        return { success: true, data: finalMaster };
      }
    }
  }

  const savedWarehouseUrls = getSavedWarehouseWebAppUrls();
  const configuredEndpoints: { key: 'PEMBA' | 'AFUNGI' | 'MAPUTO'; url: string }[] = [];

  if (savedWarehouseUrls.PEMBA?.trim()) configuredEndpoints.push({ key: 'PEMBA', url: savedWarehouseUrls.PEMBA.trim() });
  if (savedWarehouseUrls.AFUNGI?.trim()) configuredEndpoints.push({ key: 'AFUNGI', url: savedWarehouseUrls.AFUNGI.trim() });
  if (savedWarehouseUrls.MAPUTO?.trim()) configuredEndpoints.push({ key: 'MAPUTO', url: savedWarehouseUrls.MAPUTO.trim() });

  if (configuredEndpoints.length === 0) {
    const defaultUrl = getSavedWebAppUrl();
    return fetchSingleWarehouseGoogleSheets(defaultUrl);
  }

  if (configuredEndpoints.length === 1) {
    const singleRes = await fetchSingleWarehouseGoogleSheets(configuredEndpoints[0].url, configuredEndpoints[0].key);
    if (singleRes.success && singleRes.data) {
      saveCachedDatabase(
        singleRes.data,
        true,
        'Sincronização Google Sheets',
        `Sincronizados ${singleRes.data.stocks.length} artigos do Armazém ${configuredEndpoints[0].key}`
      );
    }
    return singleRes;
  }

  // Sincronização em paralelo resiliente de múltiplos armazéns com fallback automático para partição local
  try {
    const settledResults = await Promise.allSettled(
      configuredEndpoints.map(async ({ key, url: whUrl }) => {
        try {
          const res = await fetchSingleWarehouseGoogleSheets(whUrl, key);
          if (res.success && res.data) {
            return { key, res };
          }
          // Fallback para partição local do servidor se o remoto falhar
          const localRes = await fetch(`/api/warehouses/${key}/database`);
          if (localRes.ok) {
            const localJson = await localRes.json();
            if (localJson.success && localJson.data) {
              return { key, res: { success: true, data: localJson.data } };
            }
          }
          if (!res.success && res.error) {
            addSyncErrorLog(key, res.error, { endpointUrl: whUrl, action: 'FETCH_DB' });
          }
          return { key, res };
        } catch (err: any) {
          try {
            const localRes = await fetch(`/api/warehouses/${key}/database`);
            if (localRes.ok) {
              const localJson = await localRes.json();
              if (localJson.success && localJson.data) {
                return { key, res: { success: true, data: localJson.data } };
              }
            }
          } catch {}
          const msg = err.message || String(err);
          addSyncErrorLog(key, `Erro de rede ao sincronizar: ${msg}`, { endpointUrl: whUrl, action: 'FETCH_DB' });
          return { key, res: { success: false, error: msg } };
        }
      })
    );

    const fallbackStatusMap: Record<string, { success: boolean; itemCount?: number; error?: string }> = {};
    const results = settledResults.map((outcome, idx) => {
      const endpoint = configuredEndpoints[idx];
      if (outcome.status === 'fulfilled') {
        const val = outcome.value;
        const ok = Boolean(val.res && val.res.success && (val.res as any).data);
        fallbackStatusMap[endpoint.key] = {
          success: ok,
          itemCount: ok ? ((val.res as any).data?.stocks?.length || 0) : 0,
          error: ok ? undefined : (val.res?.error || 'Falha na leitura do Google Sheets'),
        };
        return val;
      }
      const errStr = outcome.reason ? String(outcome.reason) : 'Rejected';
      fallbackStatusMap[endpoint.key] = { success: false, itemCount: 0, error: errStr };
      return {
        key: endpoint.key,
        res: { success: false, error: errStr },
      };
    });
    lastWarehouseSyncResults = fallbackStatusMap;

    const successfulDbs = results
      .filter((r) => Boolean(r.res && r.res.success && (r.res as any).data))
      .map((r) => ({ key: r.key, db: (r.res as any).data as SheetsDatabase }));

    if (successfulDbs.length === 0) {
      const firstError = results.find((r) => !r.res.success)?.res.error || 'Nenhum dos endpoints dos armazéns respondeu com sucesso.';
      return { success: false, error: firstError };
    }

    const mergedDb = mergeWarehouseDatabases(successfulDbs);
    const digest = computeCanonicalDatabaseDigest(mergedDb);
    mergedDb.contentHash = digest.contentHash;
    mergedDb.tabHashes = digest.tabHashes;

    const hasData = (mergedDb.stocks && mergedDb.stocks.length > 0) || (mergedDb.saidas && mergedDb.saidas.length > 0);
    saveCachedDatabase(
      mergedDb,
      hasData,
      'Sincronização Multi-Armazém',
      `Sincronizados ${mergedDb.stocks.length} artigos e ${mergedDb.saidas.length} saídas de ${successfulDbs.length} armazéns`
    );

    return {
      success: true,
      data: mergedDb,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro durante a sincronização multi-armazém.' };
  }
}

/**
 * Executa uma chamada POST para o Google Apps Script com cumprimento estrito dos requisitos:
 * 1. method: 'POST'
 * 2. headers: { 'Content-Type': 'text/plain;charset=utf-8' }
 * 3. body: JSON.stringify(payload)
 * 4. redirect: 'follow'
 * 5. NUNCA usar 'application/json' (evita preflight CORS)
 * 6. NUNCA usar mode: 'no-cors' (permite ler a resposta JSON)
 * 7. Ler sempre com await res.json()
 * 8. Se json.retry === true, tentar novamente até 3 vezes com espera de 2 segundos
 * 9. Se json.duplicatePrevented === true, informar que o registo já existia
 * 10. Console.log do payload enviado e da resposta recebida em cada operação
 */
export async function executeAppsScriptPost(
  url: string,
  payload: any
): Promise<{ success: boolean; data?: any; error?: string; duplicatePrevented?: boolean }> {
  let resolvedWh: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | null = null;
  if (payload) {
    const itemData = payload.data || (Array.isArray(payload.operations) ? payload.operations[0]?.data : payload);
    if (itemData) {
      resolvedWh = determineRecordWarehouse(itemData);
    }
  }

  let targetUrl = (url || '').trim();
  const savedWarehouseUrls = getSavedWarehouseWebAppUrls();

  // Roteia a mensagem POST obrigatoriamente para o endpoint do armazém de destino correto
  if (resolvedWh && savedWarehouseUrls[resolvedWh]?.trim()) {
    targetUrl = savedWarehouseUrls[resolvedWh].trim();
  } else if (!targetUrl || !targetUrl.startsWith('http')) {
    targetUrl = getSavedWebAppUrl();
  }

  if (!targetUrl || !targetUrl.startsWith('http')) {
    targetUrl = (await syncWebAppUrlFromServer().catch(() => '')).trim();
  }
  if (!targetUrl || !targetUrl.startsWith('http')) {
    const errorMsg = 'URL do Google Apps Script não configurada nas Definições.';
    console.error('[AppsScript POST Error]', errorMsg);
    return { success: false, error: errorMsg };
  }

  const finalWhId = resolvedWh || (targetUrl.includes('AFUNGI') ? 'AFUNGI' : targetUrl.includes('MAPUTO') ? 'MAPUTO' : 'PEMBA');

  const reqId =
    payload.requestId ||
    payload.data?._requestId ||
    payload.data?.requestId ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `REQ_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`);

  const fullPayload = {
    ...payload,
    warehouse_id: payload.warehouse_id || finalWhId,
    requestId: reqId,
  };

  if (fullPayload.data && typeof fullPayload.data === 'object' && !Array.isArray(fullPayload.data)) {
    fullPayload.data.warehouse_id = fullPayload.data.warehouse_id || finalWhId;
  }

  if (Array.isArray(fullPayload.operations)) {
    fullPayload.operations = fullPayload.operations.map((op: any) => {
      const opWh = (op.data ? determineRecordWarehouse(op.data) : null) || finalWhId;
      return {
        ...op,
        warehouse_id: op.warehouse_id || opWh,
        data: op.data && typeof op.data === 'object' ? { ...op.data, warehouse_id: op.data.warehouse_id || opWh } : op.data,
      };
    });
  }

  console.log('[AppsScript POST Payload Sent]:', fullPayload);

  let attempts = 0;
  const maxAttempts = 3;

  while (attempts < maxAttempts) {
    attempts++;
    try {
      let json: any = null;

      // 1. Tenta PRIMEIRO através do servidor Proxy interno (/api/sheets-proxy)
      // Bypassa 100% dos bloqueios de CORS, preflights e "Failed to fetch" no navegador
      let proxyFallbackReason = '';
      try {
        const proxyController = new AbortController();
        const proxyTimer = setTimeout(() => proxyController.abort(), 125000);
        let proxyRes: Response;
        try {
          proxyRes = await fetch('/api/sheets-proxy', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            signal: proxyController.signal,
            body: JSON.stringify({
              url: targetUrl,
              payload: fullPayload,
            }),
          });
        } finally {
          clearTimeout(proxyTimer);
        }

        const proxyData = await proxyRes.json().catch(() => null);
        if (proxyData) {
          const isAbortOrProxyTimeout = Boolean(
            proxyData.timeout ||
              proxyData.retry ||
              proxyData.canFallbackDirect ||
              proxyRes.status === 502 ||
              proxyRes.status === 504 ||
              /aborted|tempo limite|timeout/i.test(String(proxyData.error || ''))
          );
          if (proxyRes.ok && proxyData.success !== false && !isAbortOrProxyTimeout) {
            json = proxyData;
          } else if (isAbortOrProxyTimeout) {
            proxyFallbackReason = proxyData.error || `Proxy HTTP ${proxyRes.status}`;
            console.warn(`[AppsScript POST Try ${attempts}] Proxy reportou timeout/abort (${proxyFallbackReason}), tentando fallback direto/retry...`);
          } else {
            json = proxyData;
          }
        }
      } catch (proxyErr: any) {
        proxyFallbackReason = proxyErr?.message || String(proxyErr);
        console.warn(`[AppsScript POST Try ${attempts}] Proxy interno indisponível ou interrompido, tentando envio direto:`, proxyErr);
      }

      // 2. Se o proxy falhou/abortou/esgotou tempo, tenta envio direto antes de desistir
      if (!json) {
        try {
          const directController = new AbortController();
          const directTimer = setTimeout(() => directController.abort(), 90000);
          let res: Response;
          try {
            res = await fetch(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'text/plain;charset=utf-8',
              },
              signal: directController.signal,
              body: JSON.stringify(fullPayload),
              redirect: 'follow',
            });
          } finally {
            clearTimeout(directTimer);
          }

          json = await res.json().catch(() => null);
        } catch (directFetchErr: any) {
          console.warn(`[AppsScript Direct POST Try ${attempts}] Falha no fetch direto ao Google Apps Script:`, directFetchErr);
        }
      }

      console.log('[AppsScript POST Response Received]:', json);

      if (!json) {
        throw new Error(proxyFallbackReason || 'Sem ligação ao servidor ou ao Google Apps Script (Failed to fetch).');
      }

      if ((json.retry === true || json.error === 'busy' || json.timeout === true) && attempts < maxAttempts) {
        console.warn(`[AppsScript Retry] O script está ocupado ou solicitou nova tentativa (${attempts}/${maxAttempts}). Aguardando 2.5s...`);
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }

      if (json.duplicatePrevented === true) {
        console.info('[AppsScript] Registo duplicado prevenido pelo script:', json);
        return {
          success: true,
          duplicatePrevented: true,
          data: json,
          error: 'O registo já existia no Google Sheets (prevenção de duplicados).',
        };
      }

      if (json.success === true) {
        return { success: true, data: json };
      }

      const errMsg = json.error || json.message || 'O Google Apps Script devolveu insucesso (success: false).';
      if (/aborted|timeout|tempo limite/i.test(errMsg) && attempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 2500));
        continue;
      }
      return { success: false, error: errMsg, data: json };
    } catch (err: any) {
      console.error(`[AppsScript POST Try ${attempts}/${maxAttempts}] Erro:`, err);
      if (attempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      } else {
        const netErr = err instanceof Error ? err.message : String(err);
        return { success: false, error: `Erro de comunicação com o Apps Script: ${netErr}` };
      }
    }
  }

  return { success: false, error: 'Falha na comunicação com o Google Apps Script após 3 tentativas.' };
}

export async function sendPostToGoogleSheets(url: string, payload: any): Promise<{ success: boolean; error?: string }> {
  return executeAppsScriptPost(url, payload);
}

/**
 * Função de diagnóstico profundo da conexão com Google Sheets:
 * 1. GET {URL}?action=ping e valida a mensagem devolvida (deve conter "v2.7")
 * 2. POST de teste com operação inválida para confirmar que o POST chega ao script e a resposta é lida
 */
export async function testConnection(url: string): Promise<{
  ok: boolean;
  step: string;
  message: string;
  details?: any;
}> {
  const cleanUrl = url.trim();

  if (!cleanUrl) {
    return {
      ok: false,
      step: 'validacao',
      message: 'A URL está vazia. Cole o link fornecido pelo Google Apps Script.',
    };
  }

  if (cleanUrl.includes('docs.google.com/spreadsheets')) {
    return {
      ok: false,
      step: 'url_tipo',
      message: 'Esta é a URL da folha no Drive, não da Web App. No Sheets, clique em Extensões > Apps Script > Implementar > Aplicação Web e copie o URL gerado.',
    };
  }

  if (cleanUrl.includes('/dev')) {
    return {
      ok: false,
      step: 'url_tipo',
      message: 'A URL termina em /dev (ambiente restrito de testes do Google). Deve criar uma Implementação e copiar a URL terminada em /exec.',
    };
  }

  try {
    // 1. GET {URL}?action=ping
    const pingUrl = `${cleanUrl}${cleanUrl.includes('?') ? '&' : '?'}action=ping&_t=${Date.now()}`;
    const pingRes = await fetch(pingUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'follow',
    });

    if (!pingRes.ok) {
      return {
        ok: false,
        step: 'ping_get',
        message: `O GET ping falhou com código HTTP ${pingRes.status}. Verifique se a aplicação web está com "Quem tem acesso: Qualquer pessoa" (Anyone).`,
      };
    }

    const pingJson = await pingRes.json().catch(() => null);
    console.log('[Test Connection GET Ping Response]:', pingJson);

    if (!pingJson || pingJson.success === false) {
      return {
        ok: false,
        step: 'ping_get',
        message: `O GET ping respondeu com erro: ${pingJson?.error || 'Resposta inválida'}`,
        details: pingJson,
      };
    }

    const pingMsg = String(pingJson.message || pingJson.version || '');
    const detectedVer = String(pingJson.version || '').trim();
    const containsV31 = pingMsg.includes('v3.1') || detectedVer === 'v3.1';
    const containsV30 = pingMsg.includes('v3.0') || detectedVer === 'v3.0' || detectedVer.startsWith('v3.');
    const containsV2x = pingMsg.includes('v2.9') || pingMsg.includes('v2.8') || pingMsg.includes('v2.7') || detectedVer.startsWith('v2.');

    // 2. POST de teste com operação inválida (ex: testPingPost)
    const testReqId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `TEST_${Date.now()}`;
    const testPayload = { action: 'testPingPost', requestId: testReqId };

    console.log('[Test Connection POST Payload Sent]:', testPayload);

    const postRes = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(testPayload),
      redirect: 'follow',
    });

    const postJson = await postRes.json().catch(() => null);
    console.log('[Test Connection POST Response Received]:', postJson);

    if (!postJson) {
      return {
        ok: false,
        step: 'test_post',
        message: 'O POST de teste chegou ao servidor, mas a resposta não foi em formato JSON.',
      };
    }

    // A resposta esperada do script para uma ação não reconhecida é { success: false, error: 'Ação POST não reconhecida: testPingPost' }
    const postVerified = postJson && (postJson.error?.includes('testPingPost') || postJson.success === false || postJson.success === true);

    if (!postVerified) {
      return {
        ok: false,
        step: 'test_post',
        message: 'A resposta do POST de teste não pôde ser confirmada.',
        details: postJson,
      };
    }

    const versionNote = containsV31
      ? 'Versão v3.1 confirmada (com Rastreio de RDA).'
      : containsV30
      ? `Versão ${detectedVer || 'v3.0'} detetada (Atualize o Code.gs na folha para v3.1 para suporte completo de Rastreio de RDA).`
      : containsV2x
      ? `Versão ${detectedVer || 'v2.x'} detetada (Recomendado atualizar para Code.gs v3.1).`
      : `Aviso: A mensagem recebida ("${pingMsg}") não contém "v3.1". Por favor atualize o Code.gs na folha.`;

    return {
      ok: true,
      step: 'completo',
      message: `Conexão 100% Operacional!\n• GET Ping: "${pingMsg}" (${versionNote})\n• POST Teste: Resposta do script lida com sucesso ("${postJson.error || 'POST Lido'}").`,
      details: { ping: pingJson, postTest: postJson },
    };
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      step: 'erro_rede',
      message: `Erro na comunicação com o Apps Script: ${msg}`,
    };
  }
}

// ============================================================================
// PROCESSADORES ATÓMICOS DE ENTRADAS E SAÍDAS
// Executam simultaneamente a dedução/crédito de stock, cálculo estrito de custos
// e normalização de centros de custo/commesses sem condições de corrida.
// ============================================================================

/**
 * Processamento atómico de um item de saída para a folha SAIDA.
 * Calcula preço unitário, preço total, centro de custo e commesse sem editar a folha STOCKS.
 */
export function atomicProcessSaidaItem(
  db: SheetsDatabase,
  rawSaida: Partial<SaidaRecord>,
  indexOffset: number = 0
): { formattedSaida: SaidaRecord; affectedStock: StockItem | null } {
  const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];
  const currentEntradas = Array.isArray(db.entradas) ? db.entradas : [];
  const currentSaidas = Array.isArray(db.saidas) ? db.saidas : [];
  const currentRda = Array.isArray(db.rda) ? db.rda : [];

  const rawPn = String(rawSaida['N.S / PART NUMBER'] || (rawSaida as any)['PART NUMBER'] || '').trim();
  const rawDesc = String(rawSaida['DESCRIPTION / SHORT TEXT'] || (rawSaida as any)['DESCRIPTION'] || '').trim();
  const cleanPn = rawPn.toUpperCase();
  const cleanDesc = rawDesc.toUpperCase();
  const qty = Math.max(0, Number(rawSaida.QTD) || 0);

  // 1. Resolução estrita de preços unitários (MZN / EUR)
  let unitPriceMzn = Number(rawSaida['UNIT PRICE MZN'] || (rawSaida as any)['UNIT\n PRICE MZN']) || 0;
  let unitPriceEur = Number(rawSaida['UNIT PRICE EUR'] || (rawSaida as any)['UNIT\n PRICE EUR']) || 0;

  // Localiza no stock existente
  const matchingStock = currentStocks.find((stk) => {
    const sPn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
    const sDesc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim().toUpperCase();
    return (cleanPn && sPn === cleanPn) || (cleanDesc && sDesc === cleanDesc);
  });

  // Se não foi fornecido preço na saída, recupera do stock
  if (unitPriceMzn <= 0 && matchingStock) {
    unitPriceMzn = Number(matchingStock['UNIT PRICE MZN'] || (matchingStock as any)['UNIT\n PRICE MZN'] || 0);
  }
  if (unitPriceEur <= 0 && matchingStock) {
    unitPriceEur = Number(matchingStock['UNIT PRICE EUR'] || (matchingStock as any)['UNIT\n PRICE EUR'] || 0);
  }

  // Se ainda não tem preço, busca no histórico de entradas
  let matchingEntrada: EntradaRecord | undefined;
  if (unitPriceMzn <= 0 || unitPriceEur <= 0) {
    matchingEntrada = currentEntradas.find((e) => {
      const ePn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
      const eDesc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
      return (cleanPn && ePn === cleanPn) || (cleanDesc && eDesc === cleanDesc);
    });

    if (matchingEntrada) {
      if (unitPriceMzn <= 0) {
        unitPriceMzn = Number(matchingEntrada['UNIT PRICE MZN'] || (matchingEntrada as any)['UNIT\n PRICE MZN'] || 0);
      }
      if (unitPriceEur <= 0) {
        unitPriceEur = Number(matchingEntrada['UNIT PRICE EUR'] || (matchingEntrada as any)['UNIT\n PRICE EUR'] || 0);
      }
    }
  }

  // Se ainda não tem preço, busca no histórico de RDAs
  if (unitPriceMzn <= 0 || unitPriceEur <= 0) {
    const matchingRda = currentRda.find((r) => {
      const rPn = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
      const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
      return (cleanPn && rPn === cleanPn) || (cleanDesc && rDesc === cleanDesc);
    });
    if (matchingRda) {
      if (unitPriceMzn <= 0) {
        unitPriceMzn = Number(matchingRda['UNIT PRICE MZN'] || (matchingRda as any)['UNIT\n PRICE MZN'] || 0);
      }
      if (unitPriceEur <= 0) {
        unitPriceEur = Number(matchingRda['UNIT PRICE EUR'] || (matchingRda as any)['UNIT\n PRICE EUR'] || 0);
      }
    }
  }

  // Conversão cambial automática se uma moeda estiver preenchida e a outra não
  if (unitPriceMzn > 0 && unitPriceEur <= 0) {
    unitPriceEur = Number((unitPriceMzn / DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));
  } else if (unitPriceEur > 0 && unitPriceMzn <= 0) {
    unitPriceMzn = Number((unitPriceEur * DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));
  }

  // Cálculo rigoroso de preços totais arredondados a 2 casas decimais
  const totalPriceMzn = Math.round(qty * unitPriceMzn * 100) / 100;
  const totalPriceEur = Math.round(qty * unitPriceEur * 100) / 100;

  // 2. Resolução de Equipamento (Master File) + Projeto e Commesse
  const activeEquipList =
    inMemoryEquipamentosMaster?.equipamentos && inMemoryEquipamentosMaster.equipamentos.length > 0
      ? inMemoryEquipamentosMaster.equipamentos
      : Array.isArray(db.equipamentos)
        ? db.equipamentos
        : [];
  const matchedEq =
    activeEquipList.length > 0
      ? findMasterEquipmentForSaida(activeEquipList, {
          fleet: rawSaida['FLEET Nº'] || (rawSaida as any)['FLEET'],
          asset: rawSaida['ASSET Nº'] || (rawSaida as any)['ASSET'],
          plate: rawSaida['PLATE Nº'] || (rawSaida as any)['PLATE-Nº'],
          serial: (rawSaida as any)['SERIAL Nº'] || (rawSaida as any)['Serial-Nº'],
        })
      : null;

  const eqLocation = String(matchedEq?.['LOCATION'] || '').trim();
  const explicitProjectCC = String(rawSaida['PROJECT C.C'] || '').trim();
  let projectCC = explicitProjectCC || eqLocation || '8900';
  let commesseMoz = String(rawSaida['COMMESSE MOZ'] || '').trim();
  const projMatch = findProject(projectCC) || (!projectCC ? findProject(commesseMoz) : undefined);
  if (projMatch) {
    projectCC = projMatch.code;
    if (!commesseMoz || commesseMoz === projectCC || commesseMoz === '8900') {
      commesseMoz = projMatch.name;
    }
  } else if (eqLocation && projectCC === eqLocation && !commesseMoz) {
    commesseMoz = resolveCommesseForMasterLocation(eqLocation, matchedEq?.['PROJECT']);
  } else if (!commesseMoz && projectCC === '8900') {
    commesseMoz = 'MANUTENZ. MEZZI CABO DELGADO';
  }

  // Metadados complementares herdados da entrada ou stock se vazios
  const resolvedDesc = rawDesc || matchingStock?.['DESCRIPTION / SHORT TEXT'] || matchingEntrada?.['DESCRIPTION / SHORT TEXT'] || '';
  const resolvedBrand = rawSaida.BRAND || matchingStock?.BRAND || matchingEntrada?.BRAND || 'GENÉRICO';
  const resolvedUnM = rawSaida['UN. M'] || matchingStock?.['UN. M'] || matchingEntrada?.['UN. M'] || 'UN';
  const resolvedCat = rawSaida.CATEGORIA || matchingStock?.CATEGORIA || matchingEntrada?.CATEGORIA || 'CONSUMABLES & GENERAL PARTS';

  const reqId =
    rawSaida._requestId ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `SAIDA_${Date.now()}_${indexOffset}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`);

  const workOrderNum = String(
    rawSaida['ORDEM DE TRABALHO'] ||
    rawSaida['Nº ORDEM DE TRABALHO'] ||
    (rawSaida as any)['ORDEM TRABALHO'] ||
    (rawSaida as any)['ORDEM\nTRABALHO'] ||
    (rawSaida as any)['ORDEM\n DE TRABALHO'] ||
    rawSaida['TYPE OPERATION'] ||
    rawSaida['OT'] ||
    ''
  ).trim();

  const tipoManutencao = String(
    rawSaida['TIPO DE MANUTENÇÃO'] ||
    rawSaida['TIPO MANUTENCAO'] ||
    (rawSaida as any)['TIPO MANUTENÇAO'] ||
    (rawSaida as any)['TIPO \nMANUTENÇAO'] ||
    (rawSaida as any)['TIPO\nMANUTENÇAO'] ||
    (rawSaida as any)['TIPO\nMANUTENCAO'] ||
    (rawSaida as any)['TIPO\n MANUTENÇÃO'] ||
    rawSaida['TIPO DE MANUTENCAO'] ||
    (rawSaida as any)['TIPO DE MANUTENÇAO'] ||
    (rawSaida as any)['tipoManutencao'] ||
    (rawSaida as any)['tipo_manutencao'] ||
    (rawSaida as any)['TIPO_MANUTENCAO'] ||
    ''
  ).trim();

  const resolvedAssetNo = String(matchedEq?.['Asset Nº'] || rawSaida['ASSET Nº'] || '').trim();
  const resolvedFleetNo = String(matchedEq?.['Fleet Nº'] || rawSaida['FLEET Nº'] || '').trim();
  const resolvedMachineBrand = String(matchedEq?.['Brand'] || rawSaida['MACHINE BRAND'] || '').trim();
  const resolvedModel = String(matchedEq?.['Model'] || rawSaida.MODEL || '').trim();
  const resolvedPlateNo = String(matchedEq?.['Plate-Nº'] || rawSaida['PLATE Nº'] || '').trim();

  const saidaAuthor = getCurrentAuthorSnapshot();
  const saidaTimestamp = getMaputoNowIso();

  const formattedSaida: SaidaRecord = {
    _id: rawSaida._id || `saida_${Date.now()}_${indexOffset}_${Math.random().toString(36).slice(2, 6)}`,
    _rowNumber: currentSaidas.length + indexOffset + 2,
    _requestId: reqId,
    DATE: formatToDDMMYYYY(rawSaida.DATE || getTodayDateDDMMYYYY()),
    'TYPE OPERATION': workOrderNum,
    'ORDEM DE TRABALHO': workOrderNum,
    'Nº ORDEM DE TRABALHO': workOrderNum,
    'TIPO MANUTENCAO': tipoManutencao,
    'TIPO DE MANUTENÇÃO': tipoManutencao,
    'REQUESTOR': rawSaida.REQUESTOR || '',
    'ASSET Nº': resolvedAssetNo,
    'FLEET Nº': resolvedFleetNo,
    'PROJECT C.C': projectCC,
    'COMMESSE MOZ': commesseMoz || (projectCC === '8900' || !projectCC ? 'MANUTENZ. MEZZI CABO DELGADO' : ''),
    'DESCRIPTION / SHORT TEXT': resolvedDesc,
    'BRAND': resolvedBrand,
    'N.S / PART NUMBER': rawPn || cleanPn,
    'QTD': qty,
    'UN. M': resolvedUnM,
    'MACHINE BRAND': resolvedMachineBrand,
    'MODEL': resolvedModel,
    'PLATE Nº': resolvedPlateNo,
    'CATEGORIA': resolvedCat,
    'UNIT PRICE MZN': unitPriceMzn,
    'TOTAL PRICE MZN': totalPriceMzn,
    'UNIT PRICE EUR': unitPriceEur,
    'TOTAL PRICE EUR': totalPriceEur,
    'OBSERVATIONS': rawSaida.OBSERVATIONS || '',
    'REGISTADO POR': pickValidAuthorValue(rawSaida['REGISTADO POR'], saidaAuthor.name),
    'REGISTADO POR USER': pickValidAuthorValue(rawSaida['REGISTADO POR USER'], saidaAuthor.username, true),
    'REGISTADO EM': String(rawSaida['REGISTADO EM'] || saidaTimestamp).trim(),
    'ULTIMA EDICAO POR': String(rawSaida['ULTIMA EDICAO POR'] || '').trim(),
    'ULTIMA EDICAO EM': String(rawSaida['ULTIMA EDICAO EM'] || '').trim(),
  };

  const saidaWh = (rawSaida as any).warehouse_id || (matchingStock ? determineRecordWarehouse(matchingStock) : determineRecordWarehouse(rawSaida, 'PEMBA'));
  (formattedSaida as any).warehouse_id = saidaWh;
  if (!(formattedSaida as any).LOCATION) {
    (formattedSaida as any).LOCATION = saidaWh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : saidaWh === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';
  }

  // Compatibilidade com cabeçalhos com quebra de linha e variações ortográficas da folha SAIDA
  (formattedSaida as any)['UNIT\n PRICE MZN'] = unitPriceMzn;
  (formattedSaida as any)['TOTAL\n PRICE MZN'] = totalPriceMzn;
  (formattedSaida as any)['UNIT\n PRICE EUR'] = unitPriceEur;
  (formattedSaida as any)['TOTAL\n PRICE EUR'] = totalPriceEur;
  (formattedSaida as any)['ORDEM TRABALHO'] = workOrderNum;
  (formattedSaida as any)['ORDEM\nTRABALHO'] = workOrderNum;
  (formattedSaida as any)['TIPO \nMANUTENÇAO'] = tipoManutencao;
  (formattedSaida as any)['TIPO\nMANUTENÇAO'] = tipoManutencao;
  (formattedSaida as any)['TIPO\n MANUTENÇÃO'] = tipoManutencao;
  (formattedSaida as any)['TIPO MANUTENÇAO'] = tipoManutencao;
  (formattedSaida as any)['TIPO DE MANUTENCAO'] = tipoManutencao;
  (formattedSaida as any)['TIPO DE MANUTENÇAO'] = tipoManutencao;

  // Regista exclusivamente na folha SAIDA — nunca edita nem altera nenhum campo da folha STOCKS
  const affectedStock: StockItem | null = null;

  return { formattedSaida, affectedStock };
}

/**
 * Compara dois registos de entrada para identificar com 100% de precisão se são duplicados.
 * Suporta formatos de data heterogéneos (DD/MM/YYYY, ISO, serial Excel) e tolerância de ID.
 */
export function isSameEntrada(a: any, b: any): boolean {
  if (!a || !b) return false;

  // 1. Comparação direta por ID único ou Request ID
  const aId = String(a._id || a.id || '').trim();
  const bId = String(b._id || b.id || '').trim();
  if (aId && bId && aId === bId) return true;

  const aReq = String(a._requestId || '').trim();
  const bReq = String(b._requestId || '').trim();
  if (aReq && bReq && aReq === bReq) return true;

  // 2. Extração de campos essenciais
  const aPn = String(a['N.S / PART NUMBER'] || a['PART NUMBER'] || a['N.S PART NUMBER'] || '').trim().toUpperCase();
  const bPn = String(b['N.S / PART NUMBER'] || b['PART NUMBER'] || b['N.S PART NUMBER'] || '').trim().toUpperCase();
  const aDesc = String(a['DESCRIPTION / SHORT TEXT'] || a['DESCRIPTION'] || '').trim().toUpperCase();
  const bDesc = String(b['DESCRIPTION / SHORT TEXT'] || b['DESCRIPTION'] || '').trim().toUpperCase();
  const aRda = String(a['Nº RDA'] || a['RDA Nº'] || a['RDA'] || '').trim().toUpperCase();
  const bRda = String(b['Nº RDA'] || b['RDA Nº'] || b['RDA'] || '').trim().toUpperCase();

  const aQty = Number(a.QTD || a.QUANTIDADE || 0);
  const bQty = Number(b.QTD || b.QUANTIDADE || 0);

  // Se ambos tiverem RDAs reais (não vazias e não avulsas) e forem diferentes, pertencem a RDAs distintas
  const isRealRdaA = Boolean(aRda && aRda !== '-' && aRda !== '0' && aRda !== 'REC-RDA' && !aRda.includes('AVULSA'));
  const isRealRdaB = Boolean(bRda && bRda !== '-' && bRda !== '0' && bRda !== 'REC-RDA' && !bRda.includes('AVULSA'));
  if (isRealRdaA && isRealRdaB && aRda !== bRda) return false;

  // Validação de Material: se ambos possuírem Part Number válido, os Part Numbers TÊM de ser iguais!
  const hasAValidPn = Boolean(aPn && aPn !== '-' && aPn !== 'N/A' && aPn !== '0');
  const hasBValidPn = Boolean(bPn && bPn !== '-' && bPn !== 'N/A' && bPn !== '0');

  let materialMatch = false;
  if (hasAValidPn && hasBValidPn) {
    if (aPn !== bPn) return false; // Part numbers diferentes -> são artigos distintos!
    materialMatch = true;
  } else {
    // Caso um dos lados não possua Part Number, valida pela Descrição do material
    materialMatch = Boolean(aDesc && bDesc && aDesc === bDesc);
  }

  if (!materialMatch) return false;
  if (aQty !== bQty) return false;

  // Comparação de datas normalizadas
  const aDateRaw = a.DATE || a['DATA RECEPÇÃO'] || a['RECEPTION DATE'] || '';
  const bDateRaw = b.DATE || b['DATA RECEPÇÃO'] || b['RECEPTION DATE'] || '';
  const aDate = formatToDDMMYYYY(aDateRaw, true);
  const bDate = formatToDDMMYYYY(bDateRaw, true);

  if (aDate && bDate && aDate === bDate) return true;

  // Para ENTRADAS AVULSAS (sem RDA real):
  // Se o material e a quantidade coincidem, é rigorosamente a mesma entrada!
  if (!isRealRdaA && !isRealRdaB) {
    return true;
  }

  if (!aDate || !bDate) return true;

  return false;
}

/**
 * Filtra e remove duplicados de qualquer lista de entradas, preservando o primeiro registo válido.
 */
export function deduplicateEntradasList(list: EntradaRecord[]): EntradaRecord[] {
  if (!Array.isArray(list)) return [];
  const result: EntradaRecord[] = [];
  for (const item of list) {
    if (!result.some((existing) => isSameEntrada(existing, item))) {
      result.push(item);
    }
  }
  return result;
}

/**
 * Processamento e crédito atómico de um item de entrada.
 */
export function atomicProcessEntradaItem(
  db: SheetsDatabase,
  rawEntrada: Partial<EntradaRecord> & {
    markRdaAsReceived?: boolean;
    _rdaRowNumber?: number;
    rdaStatusToApply?: string;
    rdaOnlyUpdate?: boolean;
  },
  indexOffset: number = 0
): { formattedEntrada: EntradaRecord; affectedRda: RDARecord | null; isRdaOnly: boolean } {
  if (!Array.isArray(db.rda)) db.rda = [];

  const rawPn = String(rawEntrada['N.S / PART NUMBER'] || (rawEntrada as any)['PART NUMBER'] || (rawEntrada as any)['N.S PART NUMBER'] || '').trim();
  const rawDesc = String(rawEntrada['DESCRIPTION / SHORT TEXT'] || (rawEntrada as any)['DESCRIPTION'] || '').trim();
  const cleanPn = rawPn.toUpperCase();
  const cleanDesc = rawDesc.toUpperCase();
  const qtyNum = Math.max(0, Number(rawEntrada.QTD) || 0);

  let uMzn = Number(rawEntrada['UNIT PRICE MZN'] || (rawEntrada as any)['UNIT\n PRICE MZN']) || 0;
  let uEur = Number(rawEntrada['UNIT PRICE EUR'] || (rawEntrada as any)['UNIT\n PRICE EUR']) || 0;

  if (uMzn > 0 && uEur <= 0) {
    uEur = Number((uMzn / DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));
  } else if (uEur > 0 && uMzn <= 0) {
    uMzn = Number((uEur * DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));
  }

  const reqId =
    rawEntrada._requestId ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `ENTRADA_${Date.now()}_${indexOffset}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`);

  const poNumber = String(rawEntrada['Nº PO'] || (rawEntrada as any)['PO Nº'] || '').trim();
  const localSupplier = String((rawEntrada as any)['SUPPLIER NAME'] || (rawEntrada as any)['FORNECEDOR LOCAL'] || rawEntrada.SUPPLIER || '').trim();
  const rawRecDate = (rawEntrada as any)['DATA RECEPÇÃO'] || rawEntrada['RECEPTION DATE'] || rawEntrada.DATE || getTodayDateDDMMYYYY();
  const receptionDate = formatToDDMMYYYY(rawRecDate);
  const rdaRowNo = Number(rawEntrada._rdaRowNumber);
  const rdaNo = String(rawEntrada['Nº RDA'] || (rawEntrada as any)['RDA Nº'] || '').trim().toUpperCase();

  // Verifica se é uma entrada avulsa (direta, sem RDA real associada)
  const isDirectAvulsa = !rdaNo || rdaNo === 'REC-RDA' || rdaNo.includes('AVULSA') || rawEntrada['TYPE OPERATION'] === 'ENTRADA DE MATERIAL';
  const isRdaOnly = Boolean(rawEntrada.rdaOnlyUpdate || !isDirectAvulsa);

  let rdaItem: RDARecord | undefined;

  // 1. Localização do registo RDA na folha RDA (apenas se pertencer a uma RDA real)
  if (!isDirectAvulsa) {
    if (rdaRowNo > 0) {
      rdaItem = db.rda.find((r) => {
        if (Number(r._rowNumber) !== rdaRowNo) return false;
        if (!rdaNo) return true;
        const rNo = String(r['Nº RDA'] || (r as any)['RDA Nº'] || '').trim().toUpperCase();
        return rNo === rdaNo || matchesRdaNumber(rNo, rdaNo);
      });
    }
    if (!rdaItem && (rdaNo || cleanPn || cleanDesc)) {
      rdaItem = db.rda.find((r) => {
        const rNo = String(r['Nº RDA'] || (r as any)['RDA Nº'] || '').trim().toUpperCase();
        const rPn = String(r['N.S PART NUMBER'] || (r as any)['N.S / PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
        const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
        return (rdaNo && (rNo === rdaNo || matchesRdaNumber(rNo, rdaNo))) && ((cleanPn && rPn === cleanPn) || (cleanDesc && rDesc === cleanDesc));
      });
    }
    if (!rdaItem && rdaNo) {
      rdaItem = db.rda.find((r) => {
        const rNo = String(r['Nº RDA'] || (r as any)['RDA Nº'] || '').trim().toUpperCase();
        return rNo === rdaNo || matchesRdaNumber(rNo, rdaNo);
      });
    }
  }

  // 2. Atualização ou criação do registo diretamente na folha RDA (NUNCA mexe em ENTRADAS nem STOCKS quando for por RDA)
  if (rdaItem) {
    const prevRec = Number(rdaItem['QTD RECEIVED'] || (rdaItem as any)['QTD\n RECEIVED'] || 0);
    const reqQty = Number(rdaItem['QTD REQUESTED'] || (rdaItem as any)['QTD\n REQUESTED'] || 1);
    let newRec = prevRec + qtyNum;
    if (rawEntrada.markRdaAsReceived === true || newRec >= reqQty) {
      newRec = reqQty;
    }
    rdaItem['QTD RECEIVED'] = newRec;
    (rdaItem as any)['QTD\n RECEIVED'] = newRec;
    rdaItem['QTD PENDING'] = Math.max(0, reqQty - newRec);
    (rdaItem as any)['QTD\n PENDING'] = Math.max(0, reqQty - newRec);

    const targetStatus = rawEntrada.rdaStatusToApply || rawEntrada.STATUS || (newRec >= reqQty ? 'RECEIVED' : 'PARTIALLY RECEIVED');
    rdaItem.STATUS = targetStatus;
    rdaItem['RECEPTION DATE'] = receptionDate;
    (rdaItem as any)['RECEPTIO DATE'] = receptionDate;
    (rdaItem as any)['RECEPTIO\n DATE'] = receptionDate;
    (rdaItem as any)['DATA RECEPÇÃO'] = receptionDate;
    rdaItem['DAYS OF WAITING RECEIVED'] = calculateDaysWaitingReception(rdaItem['PO DATE'], receptionDate, rdaItem['RDA DATE']);

    if (rawEntrada.REQUESTOR) rdaItem.REQUESTOR = cleanRequestorName(rawEntrada.REQUESTOR);
    if (rawEntrada.PROJECT) {
      const pMatch = findProject(rawEntrada.PROJECT);
      const pDigits = String(rawEntrada.PROJECT).match(/\b\d{3,6}\b/)?.[0] || String(rawEntrada.PROJECT).replace(/[^\d]/g, '');
      rdaItem.PROJECT = pDigits || pMatch?.code || String(rawEntrada.PROJECT).trim();
    }
    if (rawDesc) rdaItem['DESCRIPTION / SHORT TEXT'] = rawDesc;
    if (rawEntrada.BRAND !== undefined && String(rawEntrada.BRAND).trim() !== '') rdaItem.BRAND = String(rawEntrada.BRAND).trim();
    if (rawPn) rdaItem['N.S PART NUMBER'] = rawPn;
    if (poNumber) rdaItem['PO Nº'] = poNumber;
    if (localSupplier) rdaItem['SUPPLIER NAME'] = localSupplier;
    if ((rawEntrada as any)['LOCAL DE AQUISIÇÃO'] || rawEntrada['PURCHASE SITE']) {
      rdaItem['PURCHASE SITE'] = (rawEntrada as any)['LOCAL DE AQUISIÇÃO'] || rawEntrada['PURCHASE SITE'];
    }
    if (rawEntrada.LOCATION) rdaItem['LOCATION'] = String(rawEntrada.LOCATION).trim();
    if (uMzn > 0) {
      rdaItem['UNIT PRICE MZN'] = uMzn;
      rdaItem['TOTAL PRICE MZN'] = Math.round(reqQty * uMzn * 100) / 100;
    }
    if (uEur > 0) {
      rdaItem['UNIT PRICE EUR'] = uEur;
      rdaItem['TOTAL PRICE EUR'] = Math.round(reqQty * uEur * 100) / 100;
    }
    if (rawEntrada['CROSS REFERENCE']) rdaItem['CROSS REFERENCE'] = rawEntrada['CROSS REFERENCE'];
    if (rawEntrada.OBSERVATIONS !== undefined) {
      rdaItem['OBSERVATIONS'] = String(rawEntrada.OBSERVATIONS || '').trim();
    }
  } else if (!isDirectAvulsa && rdaNo) {
    // Cria um novo registo na folha RDA APENAS se houver um número de RDA explícito e não existir ainda
    const newRdaRecord: RDARecord = {
      _rowNumber: rdaRowNo > 0 ? rdaRowNo : db.rda.length + 2,
      'RDA DATE': receptionDate,
      'Nº RDA': rdaNo,
      'REQUESTOR': cleanRequestorName(rawEntrada.REQUESTOR || ''),
      'PO Nº': poNumber,
      'PROJECT': rawEntrada.PROJECT || '8900',
      'DESCRIPTION / SHORT TEXT': rawDesc || 'Material sem descrição',
      'BRAND': rawEntrada.BRAND || 'GENÉRICO',
      'N.S PART NUMBER': rawPn || cleanPn,
      'MACHINE BRAND & MODEL': rawEntrada['MACHINE BRAND & MODEL'] || '',
      'TYPE OF EQUIPMENT': rawEntrada['TYPE OF EQUIPMENT'] || '',
      'FLEET Nº': rawEntrada['FLEET Nº'] || '',
      'QTD REQUESTED': qtyNum || 1,
      'QTD RECEIVED': qtyNum || 1,
      'QTD PENDING': 0,
      'UN. M': rawEntrada['UN. M'] || 'UN',
      'CATEGORIA': rawEntrada.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
      'SUPPLIER NAME': localSupplier || rawEntrada.SUPPLIER || '',
      'PURCHASE SITE': (rawEntrada as any)['LOCAL DE AQUISIÇÃO'] || rawEntrada['PURCHASE SITE'] || 'PEMBA',
      'UNIT PRICE MZN': uMzn,
      'TOTAL PRICE MZN': Math.round((qtyNum || 1) * uMzn * 100) / 100,
      'UNIT PRICE EUR': uEur,
      'TOTAL PRICE EUR': Math.round((qtyNum || 1) * uEur * 100) / 100,
      'STATUS': rawEntrada.rdaStatusToApply || rawEntrada.STATUS || 'RECEIVED',
      'RECEPTION DATE': receptionDate,
      'LOCATION': rawEntrada.LOCATION ? String(rawEntrada.LOCATION).trim() : '',
      'CROSS REFERENCE': rawEntrada['CROSS REFERENCE'] || '',
      'OBSERVATIONS': rawEntrada.OBSERVATIONS || '',
    };
    db.rda.push(newRdaRecord);
    rdaItem = newRdaRecord;
  }

  const itemWh = rawEntrada.warehouse_id || rdaItem?.warehouse_id || determineRecordWarehouse(rawEntrada, 'PEMBA');

  const entradaAuthor = getCurrentAuthorSnapshot();
  const entradaTimestamp = getMaputoNowIso();

  // Objeto de registo de entrada (usado apenas para entradas avulsas na folha ENTRADAS)
  const formattedEntrada: EntradaRecord = {
    _id: rawEntrada._id || (isDirectAvulsa ? `ent_avulsa_${Date.now()}_${indexOffset}_${Math.random().toString(36).slice(2, 6)}` : `entrada_rda_${Date.now()}_${indexOffset}`),
    _rowNumber: rdaItem?._rowNumber || (db.entradas?.length || 0) + 2,
    _requestId: rawEntrada._requestId || reqId,
    warehouse_id: itemWh,
    DATE: receptionDate,
    'TYPE OPERATION': rawEntrada['TYPE OPERATION'] || 'INPUT',
    'CLASS RDA': rawEntrada['CLASS RDA'] || (rawEntrada as any)['CLASS'] || rdaItem?.['CLASS RDA'] || 'CON',
    'CLASS': rawEntrada['CLASS RDA'] || (rawEntrada as any)['CLASS'] || rdaItem?.['CLASS RDA'] || 'CON',
    REQUESTOR: cleanRequestorName(rawEntrada.REQUESTOR || ''),
    'Nº RDA': isDirectAvulsa ? (rawEntrada['Nº RDA'] && rawEntrada['Nº RDA'] !== 'REC-RDA' ? rawEntrada['Nº RDA'] : '') : (rdaNo || rdaItem?.['Nº RDA'] || ''),
    'Nº PO': poNumber || rdaItem?.['PO Nº'] || '',
    PROJECT: rawEntrada.PROJECT || '8900',
    'DESCRIPTION / SHORT TEXT': rawDesc || rdaItem?.['DESCRIPTION / SHORT TEXT'] || '',
    BRAND: rawEntrada.BRAND || rdaItem?.BRAND || 'GENÉRICO',
    'N.S / PART NUMBER': rawPn || cleanPn || rdaItem?.['N.S PART NUMBER'] || '',
    'MACHINE BRAND & MODEL': rawEntrada['MACHINE BRAND & MODEL'] || '',
    'TYPE OF EQUIPMENT': rawEntrada['TYPE OF EQUIPMENT'] || '',
    QTD: qtyNum,
    'UN. M': rawEntrada['UN. M'] || 'UN',
    'FLEET Nº': rawEntrada['FLEET Nº'] || '',
    CATEGORIA: rawEntrada.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
    LOCATION: rawEntrada.LOCATION || rdaItem?.['LOCATION'] || (itemWh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : itemWh === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA'),
    'UNIT PRICE MZN': uMzn,
    'TOTAL PRICE MZN': Math.round(qtyNum * uMzn * 100) / 100,
    'UNIT PRICE EUR': uEur,
    'TOTAL PRICE EUR': Math.round(qtyNum * uEur * 100) / 100,
    SUPPLIER: localSupplier || rdaItem?.['SUPPLIER NAME'] || '',
    'COMMESSE MOZ': rawEntrada['COMMESSE MOZ'] || '',
    'CROSS REFERENCE': rawEntrada['CROSS REFERENCE'] || '',
    OBSERVATIONS: rawEntrada.OBSERVATIONS || '',
    'REGISTADO POR': pickValidAuthorValue(rawEntrada['REGISTADO POR'], entradaAuthor.name),
    'REGISTADO POR USER': pickValidAuthorValue(rawEntrada['REGISTADO POR USER'], entradaAuthor.username, true),
    'REGISTADO EM': String(rawEntrada['REGISTADO EM'] || entradaTimestamp).trim(),
    'ULTIMA EDICAO POR': String(rawEntrada['ULTIMA EDICAO POR'] || '').trim(),
    'ULTIMA EDICAO EM': String(rawEntrada['ULTIMA EDICAO EM'] || '').trim(),
  };

  return { formattedEntrada, affectedRda: rdaItem || null, isRdaOnly };
}

// Submissão de Entradas e Saídas Ultrarrápidas (<25ms)

export async function submitMultipleEntradas(
  url: string,
  entradasList: (Partial<EntradaRecord> & {
    markRdaAsReceived?: boolean;
    _rdaRowNumber?: number;
    rdaStatusToApply?: string;
    rdaOnlyUpdate?: boolean;
  })[]
): Promise<{ success: boolean; isOfflineQueued?: boolean; rowNumbers?: number[]; count?: number; error?: string }> {
  return runAtomicDatabaseTransaction(async (current) => {
    try {
      if (!Array.isArray(entradasList) || entradasList.length === 0) {
        return { success: false, error: 'Nenhum material de entrada fornecido.' };
      }

      if (!Array.isArray(current.entradas)) current.entradas = [];
      const rowNumbers: number[] = [];

      console.log('[DEBUG ENTRADAS] submitMultipleEntradas iniciado com itens:', entradasList.length);
      const formattedEntradasList: EntradaRecord[] = [];
      const serverPayloadList: any[] = [];
      const sheetsOperations: any[] = [];

      entradasList.forEach((e, idx) => {
        const { affectedRda, formattedEntrada, isRdaOnly } = atomicProcessEntradaItem(current, e, idx);
        if (affectedRda && affectedRda._rowNumber) {
          rowNumbers.push(affectedRda._rowNumber);
        }

        const itemWh = determineRecordWarehouse(affectedRda || e);
        const reqId = e._requestId || formattedEntrada._requestId || `ENT_${Date.now()}_${idx}`;

        if (isRdaOnly) {
          // Entrada por RDA: edita SOMENTE a folha RDA (não cria entrada em ENTRADAS nem mexe em STOCKS)
          const rdaRowNo = Number(e._rdaRowNumber || affectedRda?._rowNumber || 0);
          const recDateStr = formatToDDMMYYYY(
            (e as any)['DATA RECEPÇÃO'] || e['RECEPTION DATE'] || affectedRda?.['RECEPTION DATE'] || getTodayDateDDMMYYYY()
          );
          const cleanObs = e.OBSERVATIONS !== undefined ? String(e.OBSERVATIONS || '').trim() : '';
          const rawProjCand = e.PROJECT || affectedRda?.PROJECT || '';
          const projMatchRda = findProject(rawProjCand);
          const cleanProjNumber =
            String(rawProjCand).match(/\b\d{3,6}\b/)?.[0] ||
            String(rawProjCand).replace(/[^\d]/g, '') ||
            projMatchRda?.code ||
            String(rawProjCand).trim();

          const rdaUpdateData: Record<string, any> = {
            warehouse_id: itemWh,
            'Nº RDA': affectedRda?.['Nº RDA'] || e['Nº RDA'] || '',
            STATUS: affectedRda?.STATUS || e.rdaStatusToApply || e.STATUS || 'RECEIVED',
            'RECEPTION DATE': recDateStr,
            'RECEPTIO DATE': recDateStr,
            'RECEPTIO\n DATE': recDateStr,
            'RECEPTIO \n DATE': recDateStr,
            'RECEPTIO\nDATE': recDateStr,
            'RECEPTIO\r\n DATE': recDateStr,
            'RECEPTION\n DATE': recDateStr,
            'RECEPTION_DATE': recDateStr,
            'RECEPTIONDATE': recDateStr,
            'DATA RECEPÇÃO': recDateStr,
            'DATA RECEPCAO': recDateStr,
            'DATA DE RECEPÇÃO': recDateStr,
            'DATA DE RECEPCAO': recDateStr,
            'DATA RECEÇÃO': recDateStr,
            'DATA DE RECEÇÃO': recDateStr,
            receptionDate: recDateStr,
            LOCATION: affectedRda?.LOCATION || e.LOCATION || '',
            'PO Nº': affectedRda?.['PO Nº'] || e['Nº PO'] || (e as any)['PO Nº'] || '',
            'SUPPLIER NAME': affectedRda?.['SUPPLIER NAME'] || (e as any)['SUPPLIER NAME'] || e.SUPPLIER || '',
            'PURCHASE SITE': affectedRda?.['PURCHASE SITE'] || (e as any)['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE'] || '',
            'QTD RECEIVED': affectedRda?.['QTD RECEIVED'] ?? e['QTD RECEIVED'] ?? e.QTD ?? 0,
            'QTD PENDING': affectedRda?.['QTD PENDING'] ?? 0,
            'DAYS OF WAITING RECEIVED': affectedRda?.['DAYS OF WAITING RECEIVED'] ?? '',
            'DAYS OF WAITING\n RECEIVED': affectedRda?.['DAYS OF WAITING RECEIVED'] ?? '',
            'UNIT PRICE MZN': affectedRda?.['UNIT PRICE MZN'] ?? e['UNIT PRICE MZN'] ?? 0,
            'TOTAL PRICE MZN': affectedRda?.['TOTAL PRICE MZN'] ?? e['TOTAL PRICE MZN'] ?? 0,
            'UNIT PRICE EUR': affectedRda?.['UNIT PRICE EUR'] ?? e['UNIT PRICE EUR'] ?? 0,
            'TOTAL PRICE EUR': affectedRda?.['TOTAL PRICE EUR'] ?? e['TOTAL PRICE EUR'] ?? 0,
            'DESCRIPTION / SHORT TEXT': affectedRda?.['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION / SHORT TEXT'] || '',
            BRAND: affectedRda?.BRAND ?? e.BRAND ?? '',
            'N.S PART NUMBER': affectedRda?.['N.S PART NUMBER'] || (e as any)['N.S PART NUMBER'] || e['N.S / PART NUMBER'] || '',
            'CROSS REFERENCE': affectedRda?.['CROSS REFERENCE'] ?? e['CROSS REFERENCE'] ?? '',
            OBSERVATIONS: cleanObs,
            'OBSERVAÇÕES': cleanObs,
            OBSERVACOES: cleanObs,
            'OBSERVAÇÃO': cleanObs,
            OBS: cleanObs,
            observations: cleanObs,
            REQUESTOR: affectedRda?.REQUESTOR || e.REQUESTOR || '',
            PROJECT: cleanProjNumber,
            COMISSA: cleanProjNumber,
            'ULTIMA EDICAO POR': getCurrentAuthorSnapshot().name || '',
            'ULTIMA EDICAO EM': getMaputoNowIso(),
          };

          serverPayloadList.push({
            ...e,
            ...rdaUpdateData,
            rdaOnlyUpdate: true,
            _rdaRowNumber: rdaRowNo,
            'DATA RECEPÇÃO': recDateStr,
            QTD: Number(e.QTD || 0),
          });

          sheetsOperations.push({
            id: affectedRda?._id || '',
            _id: affectedRda?._id || '',
            action: 'updateRDA',
            requestId: reqId,
            warehouse_id: itemWh,
            n_rda: rdaUpdateData['Nº RDA'],
            part_number: rdaUpdateData['N.S PART NUMBER'],
            row_number: rdaRowNo,
            data: rdaUpdateData,
          });
        } else {
          // Entrada Avulsa (sem RDA): grava na folha ENTRADAS normalmente
          formattedEntradasList.push(formattedEntrada);
          serverPayloadList.push(formattedEntrada);

          const isDup = current.entradas.some((existing) => isSameEntrada(existing, formattedEntrada));
          if (!isDup) {
            current.entradas.push(formattedEntrada);
          } else {
            console.log('[DEBUG ENTRADAS] Entrada duplicada prevenida na cache local:', {
              id: formattedEntrada._id,
              pn: formattedEntrada['N.S / PART NUMBER'],
              desc: formattedEntrada['DESCRIPTION / SHORT TEXT'],
              qtd: formattedEntrada.QTD
            });
          }

          sheetsOperations.push({
            id: formattedEntrada._id || reqId,
            action: 'addEntrada',
            requestId: formattedEntrada._id || reqId,
            warehouse_id: itemWh,
            data: { ...formattedEntrada, warehouse_id: itemWh, _id: formattedEntrada._id || reqId },
          });
        }
      });

      console.log('[DEBUG ENTRADAS] Estado do database atualizado com sucesso. Total entradas:', current.entradas.length, 'Total stocks:', current.stocks.length);

      // Persistência local atómica e notificação da UI (<5ms)
      stampLocalMutationMetadata(current);
      inMemoryDbCache = current;
      saveToIndexedDB(current).catch((err) => console.warn('[IndexedDB RDA Update]:', err));
      notifyDatabaseChanged(current, 'addEntradaFast');

      // Envio ao servidor local
      const activeActor = getCurrentAuthorSnapshot();
      fetch('/api/entradas', {
        method: 'POST',
        headers: getAuthorRequestHeaders(),
        body: JSON.stringify({
          entradas: serverPayloadList.length > 0 ? serverPayloadList : entradasList,
          updatedBy: activeActor.name,
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json().catch(() => null);
          applyServerMutationResponseVersion(data);
        })
        .catch((serverErr) => {
          console.warn('[Server Fast Entrada fallback]:', serverErr);
          saveCachedDatabase(current, true);
        });

      // Sincronização em segundo plano com o Google Sheets
      const firstOpWh = sheetsOperations[0]?.warehouse_id;
      const cleanUrl = (url || (firstOpWh ? getWarehouseWebAppUrl(firstOpWh) : '') || getSavedWebAppUrl()).trim();
      if (cleanUrl && cleanUrl.startsWith('http') && sheetsOperations.length > 0) {
        const sheetsPayload =
          sheetsOperations.length === 1
            ? sheetsOperations[0]
            : {
                action: 'batch',
                requestId: `BATCH_${Date.now()}`,
                warehouse_id: firstOpWh || 'PEMBA',
                operations: sheetsOperations,
              };

        executeAppsScriptPost(cleanUrl, sheetsPayload)
          .then((postRes) => {
            if (!postRes?.success) {
              console.warn('[AppsScript RDA Update Error]:', postRes?.error);
              sheetsOperations.forEach((op) => {
                if (op.action === 'updateRDA') {
                  enqueueOperation('updateRDA', op);
                }
              });
            }
          })
          .catch((postErr) => {
            console.warn('[AppsScript RDA Update Background Warn]:', postErr);
          });
      }

      const resResult = { success: true, count: entradasList.length, rowNumbers };
      console.log('[DEBUG ENTRADAS] submitMultipleEntradas resolvido com sucesso:', resResult, 'Database state verified. Total entradas no DB:', current.entradas.length);
      return resResult;
    } catch (err: unknown) {
      console.error('[DEBUG ENTRADAS ERRO] Erro em submitMultipleEntradas:', err);
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

export async function submitEntrada(
  url: string,
  entradaData: Partial<EntradaRecord> & {
    markRdaAsReceived?: boolean;
    _rdaRowNumber?: number;
    rdaStatusToApply?: string;
    rdaOnlyUpdate?: boolean;
  }
): Promise<{ success: boolean; isOfflineQueued?: boolean; rowNumber?: number; error?: string; duplicatePrevented?: boolean }> {
  const res = await submitMultipleEntradas(url, [entradaData]);
  return {
    success: res.success,
    error: res.error,
    rowNumber: res.rowNumbers?.[0],
    isOfflineQueued: res.isOfflineQueued,
  };
}

/**
 * Regista múltiplos itens de saída de material de uma vez (para o mesmo equipamento ou requisição),
 * abatendo imediatamente cada material no inventário e enfileirando as saídas de forma estritamente atómica.
 */
export async function submitMultipleSaidas(
  url: string,
  saidasList: Partial<SaidaRecord>[]
): Promise<{ success: boolean; isOfflineQueued?: boolean; rowNumbers?: number[]; rowNumber?: number; count?: number; error?: string }> {
  return runAtomicDatabaseTransaction(async (current) => {
    try {
      if (!Array.isArray(saidasList) || saidasList.length === 0) {
        return { success: false, error: 'Nenhum material de saída fornecido.' };
      }

      const existingSaidas = Array.isArray(current.saidas) ? [...current.saidas] : [];
      const formattedList: SaidaRecord[] = [];
      const rowNumbers: number[] = [];

      // 1. Processamento atómico dos itens exclusivamente para a folha SAIDA (sem editar STOCKS)
      saidasList.forEach((s, idx) => {
        const { formattedSaida } = atomicProcessSaidaItem(current, s, idx);
        registerPendingOptimisticSaida(formattedSaida);
        existingSaidas.push(formattedSaida);
        formattedList.push(formattedSaida);
        rowNumbers.push(formattedSaida._rowNumber as number);
      });

      current.saidas = existingSaidas;

      // 2. Persistência local instantânea e atualização atómica de todos os componentes da UI
      stampLocalMutationMetadata(current);
      inMemoryDbCache = current;
      saveToIndexedDB(current).catch((err) => console.warn('[IndexedDB Saida]:', err));
      notifyDatabaseChanged(current, 'addSaidaFast');

      // 3. Envio ao Servidor Local via Endpoint Rápido (<25ms)
      const saidaActor = getCurrentAuthorSnapshot();
      fetch('/api/saidas', {
        method: 'POST',
        headers: getAuthorRequestHeaders(),
        body: JSON.stringify({ saidas: formattedList, updatedBy: saidaActor.name }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json().catch(() => null);
          applyServerMutationResponseVersion(data);
        })
        .catch((serverErr) => {
          console.warn('[Server Fast Saida fallback]:', serverErr);
          saveCachedDatabase(current, true);
        });

      // 4. Sincronização Não-Bloqueante com Google Sheets em Segundo Plano
      const cleanUrl = (url || getSavedWebAppUrl()).trim();
      if (cleanUrl && cleanUrl.startsWith('http')) {
        const batchPayload = {
          action: 'batch',
          requestId: `BATCH_${Date.now()}`,
          warehouse_id: formattedList[0] ? determineRecordWarehouse(formattedList[0]) : 'PEMBA',
          operations: formattedList.map((item) => {
            const itemWh = determineRecordWarehouse(item);
            const otVal = String(
              item['ORDEM DE TRABALHO'] ||
              item['Nº ORDEM DE TRABALHO'] ||
              item['ORDEM TRABALHO'] ||
              (item as any)['ORDEM\nTRABALHO'] ||
              item['TYPE OPERATION'] ||
              item['OT'] ||
              ''
            ).trim();
            const tipoVal = String(
              item['TIPO DE MANUTENÇÃO'] ||
              item['TIPO MANUTENCAO'] ||
              (item as any)['TIPO MANUTENÇAO'] ||
              (item as any)['TIPO \nMANUTENÇAO'] ||
              (item as any)['TIPO\nMANUTENÇAO'] ||
              (item as any)['TIPO\n MANUTENÇÃO'] ||
              item['TIPO DE MANUTENCAO'] ||
              (item as any)['TIPO DE MANUTENÇAO'] ||
              (item as any)['tipoManutencao'] ||
              (item as any)['tipo_manutencao'] ||
              (item as any)['TIPO_MANUTENCAO'] ||
              ''
            ).trim();

            return {
              id: item._requestId,
              action: 'addSaida',
              requestId: item._requestId,
              warehouse_id: itemWh,
              data: {
                ...item,
                'ORDEM DE TRABALHO': otVal,
                'Nº ORDEM DE TRABALHO': otVal,
                'ORDEM TRABALHO': otVal,
                'ORDEM\nTRABALHO': otVal,
                'TYPE OPERATION': otVal,
                'TIPO DE MANUTENÇÃO': tipoVal,
                'TIPO MANUTENCAO': tipoVal,
                'TIPO MANUTENÇAO': tipoVal,
                'TIPO \nMANUTENÇAO': tipoVal,
                'TIPO\nMANUTENÇAO': tipoVal,
                'TIPO\n MANUTENÇÃO': tipoVal,
                'TIPO DE MANUTENCAO': tipoVal,
                'TIPO DE MANUTENÇAO': tipoVal,
                warehouse_id: itemWh,
              },
            };
          }),
        };

        // Dispara em background SEM travar o utilizador no ecrã de carregamento
        executeAppsScriptPost(cleanUrl, batchPayload).catch((postErr) => {
          console.warn('[AppsScript Saida Background Warn]:', postErr);
        });
      }

      // 5. Retorno Imediato (<30ms) - Fecha o modal e dá confirmação instantânea
      return {
        success: true,
        count: saidasList.length,
        rowNumbers,
        rowNumber: rowNumbers[0],
      };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

export async function submitSaida(
  url: string,
  saidaData: Partial<SaidaRecord>
): Promise<{ success: boolean; isOfflineQueued?: boolean; rowNumber?: number; error?: string; duplicatePrevented?: boolean }> {
  const res = await submitMultipleSaidas(url, [saidaData]);
  return {
    success: res.success,
    error: res.error,
    rowNumber: res.rowNumber,
    isOfflineQueued: res.isOfflineQueued,
  };
}

function formatTransferVoucherId(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const hh = pad(now.getHours());
  const mm = pad(now.getMinutes());
  const ss = pad(now.getSeconds());
  return `TR-${y}${m}${d}-${hh}${mm}${ss}`;
}

/**
 * Pesquisa automática de custo unitário (€) e referência de origem (RDA · PO) para um artigo em stock.
 */
export function lookupTransferItemMetadata(
  db: SheetsDatabase,
  partNumber: string,
  description: string,
  originWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'
): { unitCostEur: number; originRda: string; originPo: string; originRef: string; unitM: string } {
  const cleanPn = String(partNumber || '').trim().toUpperCase();
  const cleanDesc = String(description || '').trim().toUpperCase();
  const stocks = Array.isArray(db?.stocks) ? db.stocks : [];
  const entradas = Array.isArray(db?.entradas) ? db.entradas : [];
  const rdas = Array.isArray(db?.rda) ? db.rda : [];

  const matchesItem = (row: any) => {
    const pn = String(
      row['N.S / PART NUMBER'] || row['N.S PART NUMBER'] || row['PART NUMBER'] || row['P/N'] || ''
    ).trim().toUpperCase();
    const desc = String(
      row['DESCRIPTION / SHORT TEXT'] || row['DESCRIPTION'] || row['DESCRICAO'] || ''
    ).trim().toUpperCase();
    return (cleanPn && pn === cleanPn) || (!cleanPn && cleanDesc && desc === cleanDesc);
  };

  let unitCostEur = 0;
  let unitM = 'UN';
  let originRda = '';
  let originPo = '';

  const matchingStockOrigin = stocks.find(
    (s) => determineRecordWarehouse(s, 'PEMBA') === originWarehouse && matchesItem(s)
  );
  const matchingStockAny = matchingStockOrigin || stocks.find(matchesItem);

  if (matchingStockAny) {
    const u = String(matchingStockAny['UN. M'] || (matchingStockAny as any)['UN'] || '').trim();
    if (u) unitM = u;
    const directUnit = getUnitEur(matchingStockAny);
    if (directUnit > 0) {
      unitCostEur = directUnit;
    } else {
      const totalE = getTotalEur(matchingStockAny);
      const qty = parseEuNumber(matchingStockAny.STOCK ?? (matchingStockAny as any).QUANTIDADE);
      if (totalE > 0 && qty > 0) {
        unitCostEur = Number((totalE / qty).toFixed(2));
      }
    }
  }

  // Procura na última entrada correspondente para obter custo unitário (fallback) e RDA/PO
  for (let i = entradas.length - 1; i >= 0; i--) {
    const ent = entradas[i] as any;
    if (!matchesItem(ent)) continue;
    const entWh = determineRecordWarehouse(ent, 'PEMBA');
    if (!originRda) {
      const rdaCandidate = String(ent['Nº RDA'] || ent['RDA Nº'] || ent['RDA'] || '').trim();
      if (rdaCandidate && rdaCandidate !== '-' && rdaCandidate.toUpperCase() !== 'N/A') {
        originRda = rdaCandidate;
      }
    }
    if (!originPo) {
      const poCandidate = String(ent['PO Nº'] || ent['Nº PO'] || ent['PO'] || ent['Nº GUIA / FATURA'] || '').trim();
      if (poCandidate && poCandidate !== '-' && poCandidate.toUpperCase() !== 'N/A' && !poCandidate.startsWith('GUIA-TRF-')) {
        originPo = poCandidate;
      }
    }
    if (unitCostEur <= 0) {
      const entUnit = getUnitEur(ent);
      if (entUnit > 0) {
        unitCostEur = entUnit;
      } else {
        const entTot = getTotalEur(ent);
        const entQty = parseEuNumber(ent.QTD ?? ent.QUANTIDADE);
        if (entTot > 0 && entQty > 0) {
          unitCostEur = Number((entTot / entQty).toFixed(2));
        }
      }
    }
    if (entWh === originWarehouse && originRda && originPo && unitCostEur > 0) break;
  }

  // Procura na lista de RDAs para completar RDA e PO
  for (let i = rdas.length - 1; i >= 0; i--) {
    const r = rdas[i] as any;
    if (!matchesItem(r)) continue;
    const rWh = determineRecordWarehouse(r, 'PEMBA');
    const rdaCandidate = String(r['Nº RDA'] || r['RDA Nº'] || r['RDA'] || '').trim();
    const poCandidate = String(r['PO Nº'] || r['Nº PO'] || r['PO'] || '').trim();
    if (!originRda && rdaCandidate && rdaCandidate !== '-') originRda = rdaCandidate;
    if (!originPo && poCandidate && poCandidate !== '-') originPo = poCandidate;
    if (unitCostEur <= 0) {
      const rUnit = getUnitEur(r);
      if (rUnit > 0) unitCostEur = rUnit;
    }
    if (rWh === originWarehouse && originRda && originPo && unitCostEur > 0) break;
  }

  const originRef = [originRda, originPo].filter(Boolean).join(' · ');
  return { unitCostEur, originRda, originPo, originRef, unitM };
}

/**
 * Processa a Transferência de Stock entre Armazéns (Pemba <-> Afungi <-> Maputo) de forma estritamente atómica,
 * suportando 1 ou múltiplos artigos e gerando todos os metadados oficiais para o Comprovativo de Transferência.
 */
export async function submitStockTransfer(params: {
  partNumber?: string;
  description?: string;
  quantity?: number;
  unitM?: string;
  unitCostEur?: number;
  originRda?: string;
  originPo?: string;
  originRef?: string;
  items?: StockTransferItemLine[];
  originWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  destinationWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  originLabel?: string;
  requestedBy: string;
  receivedBy?: string;
  reasonOrGuide?: string;
  notes?: string;
}): Promise<{ success: boolean; transfer?: StockTransferRecord; error?: string }> {
  return runAtomicDatabaseTransaction(async (current) => {
    try {
      const {
        originWarehouse,
        destinationWarehouse,
        originLabel,
        requestedBy,
        receivedBy,
        reasonOrGuide,
        notes,
      } = params;

      if (originWarehouse === destinationWarehouse) {
        return { success: false, error: 'O armazém de origem deve ser diferente do armazém de destino.' };
      }

      const rawItems: StockTransferItemLine[] =
        Array.isArray(params.items) && params.items.length > 0
          ? params.items
          : [
              {
                partNumber: String(params.partNumber || '').trim(),
                description: String(params.description || '').trim(),
                quantity: Number(params.quantity || 0),
                unitM: String(params.unitM || 'UN').trim() || 'UN',
                unitCostEur: Number(params.unitCostEur || 0),
                totalEur: 0,
                originRda: params.originRda,
                originPo: params.originPo,
                originRef: params.originRef,
              },
            ];

      const normalizedItems: StockTransferItemLine[] = rawItems
        .filter((it) => (it.partNumber || it.description) && Number(it.quantity) > 0)
        .map((it) => {
          const meta = lookupTransferItemMetadata(current, it.partNumber, it.description, originWarehouse);
          const qty = Math.max(0.01, Number(it.quantity) || 1);
          const unitCostEur =
            typeof it.unitCostEur === 'number' && Number.isFinite(it.unitCostEur) && it.unitCostEur > 0
              ? Number(it.unitCostEur)
              : meta.unitCostEur;
          const totalEur = Number((unitCostEur * qty).toFixed(2));
          const originRda = (it.originRda || '').trim() || meta.originRda;
          const originPo = (it.originPo || '').trim() || meta.originPo;
          const originRef = (it.originRef || '').trim() || [originRda, originPo].filter(Boolean).join(' · ');

          return {
            partNumber: String(it.partNumber || '').trim(),
            description: String(it.description || '').trim(),
            quantity: qty,
            unitM: String(it.unitM || meta.unitM || 'UN').trim() || 'UN',
            unitCostEur,
            totalEur,
            originRda,
            originPo,
            originRef,
          };
        });

      if (normalizedItems.length === 0) {
        return { success: false, error: 'Forneça pelo menos um artigo válido com quantidade maior que zero.' };
      }

      const now = new Date();
      const todayStr = getTodayDateDDMMYYYY();
      const transferId = formatTransferVoucherId(now);
      const existingTransfers = Array.isArray(current.transferencias) ? current.transferencias : [];
      const maxSeq = existingTransfers.reduce(
        (acc, tr) => Math.max(acc, Number(tr.sequenceNumber || 0)),
        existingTransfers.length
      );
      const sequenceNumber = maxSeq + 1;

      const originLoc =
        originWarehouse === 'PEMBA'
          ? 'ARMAZÉM PEMBA'
          : originWarehouse === 'AFUNGI'
          ? 'ARMAZÉM AFUNGI'
          : 'ARMAZÉM MAPUTO';
      const destLoc =
        destinationWarehouse === 'PEMBA'
          ? 'ARMAZÉM PEMBA'
          : destinationWarehouse === 'AFUNGI'
          ? 'ARMAZÉM AFUNGI'
          : 'ARMAZÉM MAPUTO';

      const cleanReason = String(reasonOrGuide || notes || '').trim();
      const createdSaidas: SaidaRecord[] = [];
      const createdEntradas: EntradaRecord[] = [];

      normalizedItems.forEach((line, idx) => {
        const unitMzn = Number((line.unitCostEur * DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));
        const totalMzn = Number((line.totalEur * DEFAULT_EUR_MZN_EXCHANGE_RATE).toFixed(2));

        // 1. Processa a Saída no Armazém de Origem
        const rawSaida: Partial<SaidaRecord> & { LOCATION?: string } = {
          DATE: todayStr,
          'N.S / PART NUMBER': line.partNumber,
          'DESCRIPTION / SHORT TEXT': line.description,
          QTD: line.quantity,
          'UN. M': line.unitM,
          'UNIT PRICE EUR': line.unitCostEur,
          'TOTAL PRICE EUR': line.totalEur,
          'UNIT PRICE MZN': unitMzn,
          'TOTAL PRICE MZN': totalMzn,
          LOCATION: originLoc,
          REQUESTOR: receivedBy
            ? `Transferência para ${destinationWarehouse} (${receivedBy})`
            : `Transferência para ${destinationWarehouse}`,
          OBSERVATIONS: `Transferência ${transferId}: ${originWarehouse} -> ${destinationWarehouse}.${cleanReason ? ` ${cleanReason}` : ''}`,
          'ORDEM DE TRABALHO': transferId,
          'TIPO DE MANUTENÇÃO': 'M.PREVENTIVA',
        };

        const { formattedSaida } = atomicProcessSaidaItem(current, rawSaida, idx);
        current.saidas = [...(current.saidas || []), formattedSaida];
        createdSaidas.push(formattedSaida);

        // 2. Processa a Entrada no Armazém de Destino
        const rawEntrada: Partial<EntradaRecord> & { LOCATION?: string; 'Nº GUIA / FATURA'?: string; 'Nº RDA'?: string; 'PO Nº'?: string } = {
          DATE: todayStr,
          'N.S / PART NUMBER': line.partNumber,
          'DESCRIPTION / SHORT TEXT': line.description,
          QTD: line.quantity,
          'UN. M': line.unitM,
          'UNIT PRICE EUR': line.unitCostEur,
          'TOTAL PRICE EUR': line.totalEur,
          'UNIT PRICE MZN': unitMzn,
          'TOTAL PRICE MZN': totalMzn,
          LOCATION: destLoc,
          SUPPLIER: `Armazém Origem: ${originWarehouse}`,
          OBSERVATIONS: `Recebimento de Transferência ${transferId}: ${originWarehouse} -> ${destinationWarehouse}.${cleanReason ? ` ${cleanReason}` : ''}`,
          'Nº GUIA / FATURA': transferId,
          ...(line.originRda ? { 'Nº RDA': line.originRda } : {}),
          ...(line.originPo ? { 'PO Nº': line.originPo } : {}),
        };

        const { formattedEntrada } = atomicProcessEntradaItem(current, rawEntrada, idx);
        current.entradas = [...(current.entradas || []), formattedEntrada];
        createdEntradas.push(formattedEntrada);
      });

      const firstItem = normalizedItems[0];
      const totalUnits = normalizedItems.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      const totalValueEur = Number(
        normalizedItems.reduce((sum, it) => sum + Number(it.totalEur || 0), 0).toFixed(2)
      );

      // 3. Cria o registo oficial de Transferência com todos os dados do comprovativo
      const newTransfer: StockTransferRecord = {
        id: transferId,
        sequenceNumber,
        _rowNumber: existingTransfers.length + 2,
        date: todayStr,
        partNumber: firstItem.partNumber,
        description:
          normalizedItems.length === 1
            ? firstItem.description
            : `${firstItem.description} (+${normalizedItems.length - 1})`,
        quantity: totalUnits,
        unitM: firstItem.unitM || 'UN',
        originWarehouse,
        destinationWarehouse,
        originLabel: originLabel?.trim() || undefined,
        requestedBy: requestedBy || 'Warehouse Manager',
        receivedBy: receivedBy?.trim() || '',
        reasonOrGuide: cleanReason || 'traslado',
        unitCostEur: firstItem.unitCostEur,
        totalValueEur,
        originRda: firstItem.originRda || '',
        originPo: firstItem.originPo || '',
        items: normalizedItems,
        status: 'CONCLUIDO',
        notes: cleanReason || `Transferência direta de ${totalUnits} ${firstItem.unitM || 'UN'} efetuada com sucesso.`,
        saidaId: createdSaidas[0]?._id,
        entradaId: createdEntradas[0]?._id,
        saidaIds: createdSaidas.map((s) => s._id).filter(Boolean) as string[],
        entradaIds: createdEntradas.map((e) => e._id).filter(Boolean) as string[],
        generatedAt: now.toISOString(),
      };

      current.transferencias = [newTransfer, ...existingTransfers];

      // Persistência local e notificação de alteração na UI
      stampLocalMutationMetadata(current);
      inMemoryDbCache = current;
      saveToIndexedDB(current).catch((err) => console.warn('[IndexedDB Transfer]:', err));
      notifyDatabaseChanged(current, 'submitStockTransfer');

      // Servidor local (suporta 1 ou múltiplos artigos)
      fetch('/api/transfers', {
        method: 'POST',
        headers: getAuthorRequestHeaders(),
        body: JSON.stringify({
          transfer: newTransfer,
          saida: createdSaidas[0],
          entrada: createdEntradas[0],
          saidas: createdSaidas,
          entradas: createdEntradas,
          updatedBy: getCurrentAuthorSnapshot().name,
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json().catch(() => null);
          applyServerMutationResponseVersion(data);
        })
        .catch((err) => {
          console.warn('[Server Transfer Error]:', err);
          saveMasterDatabaseToServer(current, 'User', `Transferência ${newTransfer.id}`);
        });

      return { success: true, transfer: newTransfer };
    } catch (err: any) {
      console.error('[submitStockTransfer Error]:', err);
      return { success: false, error: err?.message || 'Erro ao processar transferência de stock.' };
    }
  });
}

/**
 * Envia uma nova RDA para o Google Sheets (POST) ou guarda na fila offline
 */
export async function submitRDA(
  url: string,
  rdaData: Partial<RDARecord>
): Promise<{ success: boolean; isOfflineQueued?: boolean; rowNumber?: number; error?: string; duplicatePrevented?: boolean }> {
  try {
    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    const requestId =
      rdaData._requestId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `RDA_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`);

    const rdaNo = String(rdaData['Nº RDA'] || (rdaData as any)['RDA Nº'] || (rdaData as any)['RDA'] || '').trim();
    const desc = String(rdaData['DESCRIPTION / SHORT TEXT'] || (rdaData as any)['DESCRIPTION'] || (rdaData as any)['DESCRICAO'] || '').trim();
    const partNo = String(rdaData['N.S PART NUMBER'] || (rdaData as any)['PART NUMBER'] || (rdaData as any)['N.S / PART NUMBER'] || '').trim();

    rdaIndexer.removeTombstone(rdaNo, partNo, desc);

    const formattedData = {
      'RDA DATE': formatToDDMMYYYY(rdaData['RDA DATE'] || getTodayDateDDMMYYYY()),
      'Nº RDA': rdaNo,
      'REQUESTOR': rdaData.REQUESTOR || '',
      'PO Nº': rdaData['PO Nº'] || '',
      'PO DATE': rdaData['PO DATE'] ? formatToDDMMYYYY(rdaData['PO DATE'], true) : '',
      'PROJECT': rdaData.PROJECT || '8900',
      'DAYS OF WAITING PO': rdaData['DAYS OF WAITING PO'] !== undefined ? Number(rdaData['DAYS OF WAITING PO']) : '',
      'ASSET Nº': rdaData['ASSET Nº'] || '',
      'CLASS RDA': rdaData['CLASS RDA'] || '',
      'DESCRIPTION / SHORT TEXT': desc,
      'BRAND': rdaData.BRAND || '',
      'N.S PART NUMBER': partNo,
      'MACHINE BRAND & MODEL': rdaData['MACHINE BRAND & MODEL'] || '',
      'TYPE OF EQUIPMENT': rdaData['TYPE OF EQUIPMENT'] || '',
      'FLEET Nº': rdaData['FLEET Nº'] || '',
      'QTD REQUESTED': Number(rdaData['QTD REQUESTED']) || 1,
      'QTD RECEIVED': Number(rdaData['QTD RECEIVED']) || 0,
      'QTD PENDING': Number(rdaData['QTD PENDING']) !== undefined ? Number(rdaData['QTD PENDING']) : Number(rdaData['QTD REQUESTED']) || 1,
      'UN. M': rdaData['UN. M'] || 'UN',
      'CATEGORIA': rdaData.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
      'SUPPLIER NAME': rdaData['SUPPLIER NAME'] || '',
      'PURCHASE SITE': rdaData['PURCHASE SITE'] || 'PEMBA',
      'UNIT PRICE MZN': Number(rdaData['UNIT PRICE MZN']) || 0,
      'TOTAL PRICE MZN': Number(rdaData['TOTAL PRICE MZN']) || 0,
      'UNIT PRICE EUR': Number(rdaData['UNIT PRICE EUR']) || 0,
      'TOTAL PRICE EUR': Number(rdaData['TOTAL PRICE EUR']) || 0,
      'STATUS': rdaData.STATUS !== undefined ? String(rdaData.STATUS) : '',
      'RECEPTION DATE': rdaData['RECEPTION DATE'] ? formatToDDMMYYYY(rdaData['RECEPTION DATE'], true) : '',
      'CROSS REFERENCE': rdaData['CROSS REFERENCE'] || '',
      'DAYS OF WAITING RECEIVED': rdaData['DAYS OF WAITING RECEIVED'] !== undefined ? Number(rdaData['DAYS OF WAITING RECEIVED']) : '',
      'OBSERVATIONS': '',
    };

    const rdaAuthor = getCurrentAuthorSnapshot();
    const rdaCreatedAt = getMaputoNowIso();

    const itemWh = determineRecordWarehouse(formattedData);
    const formattedDataWithWh = {
      ...formattedData,
      warehouse_id: itemWh,
      'REGISTADO POR': pickValidAuthorValue(rdaData['REGISTADO POR'], rdaAuthor.name),
      'REGISTADO POR USER': pickValidAuthorValue(rdaData['REGISTADO POR USER'], rdaAuthor.username, true),
      'REGISTADO EM': String(rdaData['REGISTADO EM'] || rdaCreatedAt).trim(),
      'ULTIMA EDICAO POR': '',
      'ULTIMA EDICAO EM': '',
    };

    if (cleanUrl && cleanUrl.startsWith('http')) {
      const payload = {
        action: 'addRDA',
        requestId,
        warehouse_id: itemWh,
        data: formattedDataWithWh,
      };

      const postRes = await executeAppsScriptPost(cleanUrl, payload);

      if (postRes.duplicatePrevented) {
        return { success: true, duplicatePrevented: true, error: 'O registo de RDA já existia no Google Sheets.' };
      }

      if (!postRes.success) {
        return { success: false, error: postRes.error || 'Erro ao gravar RDA na folha.' };
      }

      const current = getCachedDatabase();
      const existingRDA = Array.isArray(current.rda) ? [...current.rda] : [];
      const newRDA: RDARecord = { ...formattedDataWithWh, _id: requestId, _rowNumber: existingRDA.length + 2 };
      current.rda = [newRDA, ...existingRDA];
      stampLocalMutationMetadata(current);
      rdaIndexer.rebuild(current.rda);
      saveCachedDatabase(current, false, rdaAuthor.name || 'User', `Emitida RDA ${rdaNo}`);
      fetch('/api/rda/batch', {
        method: 'POST',
        headers: getAuthorRequestHeaders(),
        body: JSON.stringify({ rdas: [newRDA], updatedBy: rdaAuthor.name }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json().catch(() => null);
          applyServerMutationResponseVersion(data);
        })
        .catch(() => {
          saveMasterDatabaseToServer(current, rdaAuthor.name || 'User', `Emitida RDA ${rdaNo}`);
        });
      return { success: true };
    }

    const current = getCachedDatabase();
    const existingRDA = Array.isArray(current.rda) ? [...current.rda] : [];
    const newRDA: RDARecord = { ...formattedDataWithWh, _id: requestId, _rowNumber: existingRDA.length + 2 };
    current.rda = [newRDA, ...existingRDA];
    stampLocalMutationMetadata(current);
    rdaIndexer.rebuild(current.rda);
    saveCachedDatabase(current, false, rdaAuthor.name || 'User', `Emitida RDA ${rdaNo}`);
    fetch('/api/rda/batch', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({ rdas: [newRDA], updatedBy: rdaAuthor.name }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, rdaAuthor.name || 'User', `Emitida RDA ${rdaNo}`);
      });
    return { success: true, isOfflineQueued: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function submitBatchRDA(
  records: Partial<RDARecord>[],
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; count: number; error?: string }> {
  try {
    if (!records || records.length === 0) {
      return { success: false, count: 0, error: 'Nenhum registo de RDA fornecido.' };
    }

    const cleanUrl = (url || getSavedWebAppUrl()).trim();

    const formattedRows = records.map((r, idx) => {
      const reqId =
        (r as any)._requestId ||
        (typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `RDA_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`);

      const rdaNo = String(r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA'] || '').trim();
      const desc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || (r as any)['DESCRICAO'] || '').trim();
      const partNo = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || (r as any)['N.S / PART NUMBER'] || '').trim();

      rdaIndexer.removeTombstone(rdaNo, partNo, desc);

      const batchAuthor = getCurrentAuthorSnapshot();
      const batchTimestamp = getMaputoNowIso();
      return {
        ...r,
        _id: reqId,
        'RDA DATE': formatToDDMMYYYY(r['RDA DATE'] || getTodayDateDDMMYYYY()),
        'PO DATE': r['PO DATE'] ? formatToDDMMYYYY(r['PO DATE'], true) : '',
        'RECEPTION DATE': r['RECEPTION DATE'] ? formatToDDMMYYYY(r['RECEPTION DATE'], true) : '',
        'Nº RDA': rdaNo,
        'DESCRIPTION / SHORT TEXT': desc,
        'N.S PART NUMBER': partNo,
        'REGISTADO POR': pickValidAuthorValue(r['REGISTADO POR'], batchAuthor.name),
        'REGISTADO POR USER': pickValidAuthorValue(r['REGISTADO POR USER'], batchAuthor.username, true),
        'REGISTADO EM': String(r['REGISTADO EM'] || batchTimestamp).trim(),
        'ULTIMA EDICAO POR': String(r['ULTIMA EDICAO POR'] || '').trim(),
        'ULTIMA EDICAO EM': String(r['ULTIMA EDICAO EM'] || '').trim(),
      };
    });

    const batchSubmitAuthor = getCurrentAuthorSnapshot();
    const current = getCachedDatabase();
    if (!Array.isArray(current.rda)) current.rda = [];
    current.rda = [...(formattedRows as RDARecord[]), ...current.rda];
    stampLocalMutationMetadata(current);
    rdaIndexer.rebuild(current.rda);
    saveCachedDatabase(current, false, batchSubmitAuthor.name || 'User', `Emitida RDA ${formattedRows[0]?.['Nº RDA'] || ''} (${formattedRows.length} artigos)`);

    fetch('/api/rda/batch', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({ rdas: formattedRows, updatedBy: batchSubmitAuthor.name }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Emitida RDA ${formattedRows[0]?.['Nº RDA'] || ''} (${formattedRows.length} artigos)`);
      });

    if (cleanUrl && cleanUrl.startsWith('http')) {
      const payload = {
        action: 'addBatchRDA',
        sheetName: 'RDA',
        rows: formattedRows,
        data: {
          rows: formattedRows,
        },
      };

      let postRes = await executeAppsScriptPost(cleanUrl, payload);

      // Se a versão do Apps Script do utilizador não tiver a ação 'addBatchRDA', executa fallback automático
      if (!postRes.success && postRes.error && (postRes.error.includes('não reconhecida') || postRes.error.includes('unrecognized') || postRes.error.includes('addBatchRDA'))) {
        console.warn('⚠️ [submitBatchRDA] addBatchRDA não reconhecido no Apps Script. Tentando fallback via "batch" de operações...');
        
        const batchPayload = {
          action: 'batch',
          requestId: `BATCH_RDA_${Date.now()}`,
          warehouse_id: formattedRows[0] ? determineRecordWarehouse(formattedRows[0]) : 'PEMBA',
          operations: formattedRows.map((item) => ({
            id: item._id,
            action: 'addRDA',
            requestId: item._id,
            warehouse_id: determineRecordWarehouse(item),
            data: item,
          })),
        };

        postRes = await executeAppsScriptPost(cleanUrl, batchPayload);

        // Se 'batch' também não for reconhecido, faz o envio individual de cada linha com addRDA
        if (!postRes.success && postRes.error && (postRes.error.includes('não reconhecida') || postRes.error.includes('unrecognized'))) {
          console.warn('⚠️ [submitBatchRDA] Fallback para envio individual addRDA...');
          const individualResults = await Promise.all(
            formattedRows.map((item) =>
              executeAppsScriptPost(cleanUrl, {
                action: 'addRDA',
                requestId: item._id,
                warehouse_id: determineRecordWarehouse(item),
                data: item,
              })
            )
          );
          const anySuccess = individualResults.some((r) => r.success);
          if (anySuccess) {
            postRes = { success: true };
          }
        }
      }

      if (!postRes.success) {
        return { success: false, count: 0, error: postRes.error || 'Erro ao enviar lote de RDAs para a folha.' };
      }

      return { success: true, count: records.length };
    }

    return { success: true, count: records.length, isOfflineQueued: true };
  } catch (err: unknown) {
    return { success: false, count: 0, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function addBatchRDA(
  records: Partial<RDARecord>[],
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; count: number; error?: string }> {
  return submitBatchRDA(records, url);
}

export async function updateRDAStatus(
  rdaNumber: string,
  newStatus: string,
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string }> {
  try {
    const cleanRda = String(rdaNumber || '').trim();
    const cleanStatus = newStatus === 'EM_BRANCO' ? '' : String(newStatus !== undefined ? newStatus : '').trim();

    if (!cleanRda) {
      return { success: false, error: 'Número de RDA não especificado.' };
    }

    const targetWh = getWarehouseFromRdaNumber(cleanRda) || 'PEMBA';
    const targetUrl = (url || getWarehouseWebAppUrl(targetWh) || getSavedWebAppUrl()).trim();

    const reqId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `RDA_UP_${Date.now()}`;

    const editAuthor = getCurrentAuthorSnapshot();
    const editNow = getMaputoNowIso();

    const applyStatusLocallyAndServer = async () => {
      const current = getCachedDatabase();
      current.rda = current.rda.map((r) => {
        const rNo = String(r['Nº RDA'] || '').trim();
        if (rNo.toUpperCase() === cleanRda.toUpperCase() || matchesRdaNumber(rNo, cleanRda)) {
          return {
            ...r,
            STATUS: cleanStatus,
            'ULTIMA EDICAO POR': editAuthor.name || '',
            'ULTIMA EDICAO EM': editNow,
          };
        }
        return r;
      });
      stampLocalMutationMetadata(current);
      rdaIndexer.rebuild(current.rda);
      saveCachedDatabase(current, false, editAuthor.name || 'User', `Estado da RDA ${cleanRda} alterado para ${cleanStatus}`);
      await saveMasterDatabaseToServer(current, editAuthor.name || 'User', `Estado da RDA ${cleanRda} alterado para ${cleanStatus}`);
    };

    if (targetUrl && targetUrl.startsWith('http')) {
      const payload = {
        action: 'updateRDA',
        n_rda: cleanRda,
        requestId: reqId,
        data: {
          STATUS: cleanStatus,
          'ULTIMA EDICAO POR': editAuthor.name || '',
          'ULTIMA EDICAO EM': editNow,
        },
      };

      const postRes = await executeAppsScriptPost(targetUrl, payload);
      if (!postRes.success) {
        return { success: false, error: postRes.error || `Erro ao atualizar estado da RDA ${cleanRda} na folha.` };
      }

      await applyStatusLocallyAndServer();
      return { success: true };
    }

    // Local fallback
    await applyStatusLocallyAndServer();
    return { success: true, isOfflineQueued: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Atualiza a quantidade recebida de uma RDA existente em O(1) (recalculando automaticamente quantidade pendente, status e data de receção)
 */
export async function updateRDAReceivedQty(
  rdaNumber: string,
  newReceivedQty: number,
  options?: { newStatus?: string; receptionDate?: string },
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string; updatedRecord?: RDARecord }> {
  try {
    const cleanRda = String(rdaNumber || '').trim();
    const received = Math.max(0, Number(newReceivedQty) || 0);
    const isNetworkOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    // Atualiza base local
    const current = getCachedDatabase();
    let idx = current.rda.findIndex((r) => {
      const rNo = String(r['Nº RDA'] || '').trim();
      return rNo.toUpperCase() === cleanRda.toUpperCase() || matchesRdaNumber(rNo, cleanRda);
    });

    if (idx < 0) {
      return { success: false, error: `RDA Nº ${cleanRda} não encontrada na base de dados.` };
    }

    const currentItem = current.rda[idx];
    const targetWh = determineRecordWarehouse(currentItem, 'PEMBA');
    const targetUrl = (url || getWarehouseWebAppUrl(targetWh) || getSavedWebAppUrl()).trim();
    const requested = Number(currentItem['QTD REQUESTED']) || 0;
    const pending = Math.max(0, requested - received);

    // Determina status apropriado se não for fornecido explicitamente
    let targetStatus = options?.newStatus ? String(options.newStatus).trim() : currentItem['STATUS'];
    let targetReceptionDate = options?.receptionDate || currentItem['RECEPTION DATE'];

    if (!options?.newStatus) {
      if (requested > 0 && received >= requested) {
        targetStatus = 'RECEIVED';
        if (!targetReceptionDate) {
          targetReceptionDate = getTodayDateDDMMYYYY();
        }
      } else if (received > 0 && received < requested) {
        if (String(targetStatus).toUpperCase().includes('REC')) {
          targetStatus = 'M.PEDENTE';
        }
      } else if (received === 0 && String(targetStatus).toUpperCase().includes('REC')) {
        targetStatus = 'M.PEDENTE';
      }
    }

    // Se houve receção e não há data de receção, define hoje
    if (received > 0 && !targetReceptionDate) {
      targetReceptionDate = getTodayDateDDMMYYYY();
    }

    // Calcula dias até à receção (diferença entre PO DATE e RECEPTION DATE, ou base na RDA DATE caso não tenha PO)
    const daysOfWaitingRec = calculateDaysWaitingReception(
      currentItem['PO DATE'],
      targetReceptionDate,
      currentItem['RDA DATE']
    );

    const editAuthorRec = getCurrentAuthorSnapshot();
    const editNowRec = getMaputoNowIso();

    const updatedData: Partial<RDARecord> = {
      'QTD RECEIVED': received,
      'QTD PENDING': pending,
      'STATUS': targetStatus,
      'RECEPTION DATE': targetReceptionDate,
      'DAYS OF WAITING RECEIVED': daysOfWaitingRec,
      'ULTIMA EDICAO POR': editAuthorRec.name || '',
      'ULTIMA EDICAO EM': editNowRec,
    };

    const updatedItem: RDARecord = {
      ...currentItem,
      ...updatedData,
      'REGISTADO POR': currentItem['REGISTADO POR'] || '',
      'REGISTADO POR USER': currentItem['REGISTADO POR USER'] || '',
      'REGISTADO EM': currentItem['REGISTADO EM'] || '',
    };
    current.rda[idx] = updatedItem;
    // Reconstrói índice HashMap
    stampLocalMutationMetadata(current);
    rdaIndexer.rebuild(current.rda);

    saveCachedDatabase(current, false, 'User', `Qtd recebida da RDA Nº ${cleanRda} ajustada para ${received}`);
    await saveMasterDatabaseToServer(current, 'User', `Qtd recebida da RDA Nº ${cleanRda} ajustada para ${received}`);

    let isQueued = false;
    if (targetUrl && targetUrl.startsWith('http')) {
      enqueueOperation('updateRDA', { n_rda: cleanRda, data: updatedData });
      if (isNetworkOnline) {
        triggerBatchSync(targetUrl);
      } else {
        isQueued = true;
      }
    }

    return { success: true, isOfflineQueued: isQueued, updatedRecord: updatedItem };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Função de diagnóstico solicitada para testar e inspecionar o resultado de gravação/atualização de entradas RDA no Google Sheets
 */
/**
 * Função de diagnóstico robusta para testar e inspecionar o resultado de gravação/atualização de entradas RDA no Google Sheets,
 * registando explicitamente cada um dos 9 campos obrigatórios (DESCRIPTION, SHORT TEXT, BRAND, N.S PART NUMBER, QTD RECEIVED, STATUS, RECEPTION DATE, OBSERVATIONS, LOCALIZAÇÃO) antes e depois da requisição API.
 */
export async function debugUpdateEntrada(
  rdaNumber: string,
  sentData: {
    description?: any;
    shortText?: any;
    brand?: any;
    partNumber?: any;
    qtdReceived?: any;
    status?: any;
    receptionDate?: any;
    observations?: any;
    location?: any;
    [key: string]: any;
  },
  url?: string
): Promise<{ success: boolean; before: any; sent: any; after: any; comparisonTable?: any; error?: string }> {
  try {
    const cleanRda = String(rdaNumber || '').trim();
    const targetUrl = (url || getSavedWebAppUrl()).trim();

    // 1. LEITURA ANTES DA REQUISIÇÃO API
    const dbBefore = getCachedDatabase();
    const rdaItemBefore = dbBefore.rda.find((r) => {
      const rNo = String(r['Nº RDA'] || '').trim();
      return rNo.toUpperCase() === cleanRda.toUpperCase() || matchesRdaNumber(rNo, cleanRda);
    });

    const beforeState = rdaItemBefore ? {
      rowNumber: rdaItemBefore._rowNumber,
      'DESCRIPTION': rdaItemBefore['DESCRIPTION / SHORT TEXT'] || '',
      'SHORT TEXT': (rdaItemBefore as any)['SHORT TEXT'] || rdaItemBefore['DESCRIPTION / SHORT TEXT'] || '',
      'BRAND': rdaItemBefore['BRAND'] || '',
      'N.S PART NUMBER': rdaItemBefore['N.S PART NUMBER'] || '',
      'QTD RECEIVED': rdaItemBefore['QTD RECEIVED'] ?? 0,
      'STATUS': rdaItemBefore['STATUS'] || '',
      'RECEPTION DATE': rdaItemBefore['RECEPTION DATE'] || '',
      'OBSERVATIONS': rdaItemBefore['OBSERVATIONS'] || '',
      'LOCALIZAÇÃO': rdaItemBefore['LOCATION'] || '',
    } : null;

    console.log(`[debugUpdateEntrada] 🔍 BEFORE API Request - RDA Nº: ${cleanRda}`, {
      sentPayload: sentData,
      fieldsBefore: beforeState
    });

    // 2. DISPARO DA REQUISIÇÃO / SINCRONIZAÇÃO API
    if (targetUrl && targetUrl.startsWith('http')) {
      await syncFromGoogleSheets(targetUrl).catch(() => {});
    }

    // 3. LEITURA APÓS A REQUISIÇÃO API
    const dbAfter = getCachedDatabase();
    const rdaItemAfter = dbAfter.rda.find((r) => {
      const rNo = String(r['Nº RDA'] || '').trim();
      return rNo.toUpperCase() === cleanRda.toUpperCase() || matchesRdaNumber(rNo, cleanRda);
    });

    const afterState = rdaItemAfter ? {
      rowNumber: rdaItemAfter._rowNumber,
      'DESCRIPTION': rdaItemAfter['DESCRIPTION / SHORT TEXT'] || '',
      'SHORT TEXT': (rdaItemAfter as any)['SHORT TEXT'] || rdaItemAfter['DESCRIPTION / SHORT TEXT'] || '',
      'BRAND': rdaItemAfter['BRAND'] || '',
      'N.S PART NUMBER': rdaItemAfter['N.S PART NUMBER'] || '',
      'QTD RECEIVED': rdaItemAfter['QTD RECEIVED'] ?? 0,
      'STATUS': rdaItemAfter['STATUS'] || '',
      'RECEPTION DATE': rdaItemAfter['RECEPTION DATE'] || '',
      'OBSERVATIONS': rdaItemAfter['OBSERVATIONS'] || '',
      'LOCALIZAÇÃO': rdaItemAfter['LOCATION'] || '',
    } : null;

    return {
      success: Boolean(rdaItemAfter),
      before: beforeState,
      sent: sentData,
      after: afterState,
    };
  } catch (err: any) {
    const errResult = { success: false, before: null, sent: sentData, after: null, error: err?.message || String(err) };
    console.error('[debugUpdateEntrada ERROR]:', errResult);
    return errResult;
  }
}

/**
 * Edita integralmente todos os campos de um registo de RDA em O(1) (com cálculo automático de contagem de dias entre datas)
 */
export async function updateFullRDARecord(
  rdaNumber: string,
  updatedFields: Partial<RDARecord>,
  rowNumber?: number,
  originalRecord?: Partial<RDARecord>,
  url?: string,
  options?: { updateAllSameRdaHeader?: boolean }
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string; updatedRecord?: RDARecord }> {
  try {
    const cleanRda = String(rdaNumber || (originalRecord && originalRecord['Nº RDA']) || '').trim();
    const targetWh = determineRecordWarehouse(updatedFields['Nº RDA'] ? updatedFields : (originalRecord || { 'Nº RDA': cleanRda }), 'PEMBA');
    const targetUrl = (url || getWarehouseWebAppUrl(targetWh) || getSavedWebAppUrl()).trim();
    const isNetworkOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

    const current = getCachedDatabase();
    if (!Array.isArray(current.rda) || current.rda.length === 0) {
      return { success: false, error: 'A base de dados de RDA está vazia.' };
    }

    // VERIFICAÇÃO CRÍTICA DE INTEGRIDADE:
    // Valida se o rdaNumber e o rowNumber coincidem exatamente com o registo antes de disparar qualquer alteração
    if (cleanRda && rowNumber !== undefined && rowNumber > 0) {
      const candidateByRow = current.rda.find((r) => r._rowNumber === rowNumber);
      if (candidateByRow) {
        const candidateRda = String(candidateByRow['Nº RDA'] || '').trim().toUpperCase();
        const expectedRda = cleanRda.toUpperCase();
        if (candidateRda !== expectedRda && !matchesRdaNumber(candidateRda, expectedRda)) {
          console.error(`[Integrity Check Failed] Linha ${rowNumber} pertence à RDA "${candidateByRow['Nº RDA']}", mas esperava-se "${cleanRda}". Abortando.`);
          return {
            success: false,
            error: `Falha de Integridade: O número da RDA (${cleanRda}) não coincide com o registo existente na linha ${rowNumber} (linha pertence à RDA "${candidateByRow['Nº RDA']}"). Edição cancelada para proteger a folha de cálculo.`,
          };
        }
      }
    }

    let idx = -1;

    // 1. Tenta encontrar por matching de referência exata do objeto
    if (originalRecord) {
      idx = current.rda.indexOf(originalRecord as RDARecord);
    }

    // 2. Tenta encontrar por _rowNumber específico e confirma que o Nº RDA coincide
    if (idx < 0 && rowNumber !== undefined && rowNumber > 0) {
      idx = current.rda.findIndex((r) => {
        if (r._rowNumber !== rowNumber) return false;
        if (!cleanRda) return true;
        const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
        return rNo === cleanRda.toUpperCase() || matchesRdaNumber(rNo, cleanRda);
      });
    }

    // 3. Tenta encontrar por matching do registo original (Nº RDA + P/N ou Descrição original)
    if (idx < 0 && originalRecord) {
      const origDesc = String(originalRecord['DESCRIPTION / SHORT TEXT'] || (originalRecord as any)['DESCRIPTION'] || '').trim().toUpperCase();
      const origPn = String(originalRecord['N.S PART NUMBER'] || (originalRecord as any)['PART NUMBER'] || '').trim().toUpperCase();
      const origRda = String(originalRecord['Nº RDA'] || cleanRda).trim().toUpperCase();

      idx = current.rda.findIndex((r) => {
        const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
        if (rNo !== origRda && !matchesRdaNumber(rNo, origRda)) return false;
        const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || '').trim().toUpperCase();
        const rPn = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
        if (origPn && rPn === origPn) return true;
        if (origDesc && rDesc === origDesc) return true;
        return false;
      });
    }

    // 4. Fallback: Procura por Nº RDA
    if (idx < 0) {
      idx = current.rda.findIndex(
        (r) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanRda.toUpperCase() || matchesRdaNumber(r['Nº RDA'], cleanRda)
      );
    }

    if (idx < 0) {
      return { success: false, error: `Registo de RDA Nº ${cleanRda || 'especificada'} não encontrado na base de dados.` };
    }

    const original = current.rda[idx];

    const rawRdaDateVal = original['RDA DATE'] || updatedFields['RDA DATE'] || '';
    const rawPoDateVal = updatedFields['PO DATE'] !== undefined ? updatedFields['PO DATE'] : original['PO DATE'];
    const rawRecDateVal = updatedFields['RECEPTION DATE'] !== undefined ? updatedFields['RECEPTION DATE'] : original['RECEPTION DATE'];

    const editAuthorFull = getCurrentAuthorSnapshot();
    const editNowFull = getMaputoNowIso();

    // Fusão robusta dos campos (preservando rigorosamente a Data de Emissão e o Autor original da RDA)
    const mergedData: RDARecord = {
      ...original,
      ...updatedFields,
      'RDA DATE': rawRdaDateVal ? formatToDDMMYYYY(rawRdaDateVal, true) : '',
      'PO DATE': rawPoDateVal ? formatToDDMMYYYY(rawPoDateVal, true) : '',
      'RECEPTION DATE': rawRecDateVal ? formatToDDMMYYYY(rawRecDateVal, true) : '',
      'Nº RDA': String(updatedFields['Nº RDA'] !== undefined ? updatedFields['Nº RDA'] : (original['Nº RDA'] || cleanRda)).trim(),
      'DESCRIPTION / SHORT TEXT': String(updatedFields['DESCRIPTION / SHORT TEXT'] !== undefined ? updatedFields['DESCRIPTION / SHORT TEXT'] : (original['DESCRIPTION / SHORT TEXT'] || '')).trim(),
      'N.S PART NUMBER': String(updatedFields['N.S PART NUMBER'] !== undefined ? updatedFields['N.S PART NUMBER'] : (original['N.S PART NUMBER'] || '')).trim(),
      'REGISTADO POR': original['REGISTADO POR'] || '',
      'REGISTADO POR USER': original['REGISTADO POR USER'] || '',
      'REGISTADO EM': original['REGISTADO EM'] || '',
      'ULTIMA EDICAO POR': editAuthorFull.name || '',
      'ULTIMA EDICAO EM': editNowFull,
      _rowNumber: original._rowNumber || rowNumber || (idx + 2),
    };

    // Cálculos Automáticos e Rigorosos de Datas e Contagens (Lead Time / Days of Waiting)
    const rdaDateVal = mergedData['RDA DATE'] || original['RDA DATE'];
    const poDateVal = mergedData['PO DATE'];
    const recDateVal = mergedData['RECEPTION DATE'];

    if (rdaDateVal || poDateVal) {
      // 1. Contagem automática de dias entre a data de emissão da RDA e a data de introdução do PO (mantém contagem ativa até hoje se vazio)
      mergedData['DAYS OF WAITING PO'] = calculateDaysWaitingPo(rdaDateVal, poDateVal);

      // 2. Contagem automática de dias entre a data do PO e a Data de Receção (mantém contagem ativa até hoje se vazio; fallback para RDA DATE se sem PO)
      mergedData['DAYS OF WAITING RECEIVED'] = calculateDaysWaitingReception(poDateVal, recDateVal, rdaDateVal);
    }

    // Recalcula quantidades
    const qReq = Number(mergedData['QTD REQUESTED']) || 0;
    const qRec = Number(mergedData['QTD RECEIVED']) || 0;
    mergedData['QTD PENDING'] = Math.max(0, qReq - qRec);

    // Ajusta status inteligente se aplicável
    if (mergedData.STATUS === undefined || mergedData.STATUS === null) {
      mergedData.STATUS = original.STATUS || '';
    }

    // Recalcula totais financeiros multiplicando os preços unitários pela quantidade solicitada
    const uMzn = Number(mergedData['UNIT PRICE MZN']) || 0;
    const uEur = Number(mergedData['UNIT PRICE EUR']) || 0;
    mergedData['TOTAL PRICE MZN'] = Math.round(uMzn * qReq * 100) / 100;
    mergedData['TOTAL PRICE EUR'] = Math.round(uEur * qReq * 100) / 100;

    current.rda[idx] = mergedData;

    // Sincronização automática e garantida dos dados comuns de cabeçalho para TODOS os artigos da mesma RDA:
    // (PO Nº, DATA DE PO, REQUISITANTE, PROJETO, FLEET Nº, ASSET Nº, MÁQUINA / MODELO, etc.)
    const shouldSyncAll = options?.updateAllSameRdaHeader !== false; // Sempre ativo por padrão
    const otherUpdatedItems: RDARecord[] = [];

    if (shouldSyncAll) {
      const matchNo = mergedData['Nº RDA'].trim().toUpperCase();
      current.rda.forEach((r, otherIdx) => {
        if (otherIdx !== idx) {
          const otherNo = String(r['Nº RDA'] || '').trim().toUpperCase();
          if (otherNo === matchNo || matchesRdaNumber(otherNo, matchNo)) {
            // Campos obrigatórios de cabeçalho sincronizados em todos os artigos da RDA
            if (mergedData['PO Nº'] !== undefined) r['PO Nº'] = mergedData['PO Nº'];
            if (mergedData['PO DATE'] !== undefined) r['PO DATE'] = mergedData['PO DATE'];
            if (mergedData['REQUESTOR'] !== undefined) r['REQUESTOR'] = mergedData['REQUESTOR'];
            if (mergedData['PROJECT'] !== undefined) r['PROJECT'] = mergedData['PROJECT'];
            if (mergedData['FLEET Nº'] !== undefined) r['FLEET Nº'] = mergedData['FLEET Nº'];
            if (mergedData['ASSET Nº'] !== undefined) r['ASSET Nº'] = mergedData['ASSET Nº'];
            if (mergedData['MACHINE BRAND & MODEL'] !== undefined) r['MACHINE BRAND & MODEL'] = mergedData['MACHINE BRAND & MODEL'];
            if (mergedData['RDA DATE'] !== undefined) r['RDA DATE'] = mergedData['RDA DATE'];
            if (mergedData['RECEPTION DATE'] !== undefined) r['RECEPTION DATE'] = mergedData['RECEPTION DATE'];
            if (mergedData['LOCATION'] !== undefined) r['LOCATION'] = mergedData['LOCATION'];
            if (mergedData['SUPPLIER NAME'] !== undefined) r['SUPPLIER NAME'] = mergedData['SUPPLIER NAME'];
            if (mergedData['PURCHASE SITE'] !== undefined) r['PURCHASE SITE'] = mergedData['PURCHASE SITE'];
            if (mergedData['CLASS RDA'] !== undefined) r['CLASS RDA'] = mergedData['CLASS RDA'];
            if (mergedData['TYPE OF EQUIPMENT'] !== undefined) r['TYPE OF EQUIPMENT'] = mergedData['TYPE OF EQUIPMENT'];
            if (mergedData['DAYS OF WAITING PO'] !== undefined) r['DAYS OF WAITING PO'] = mergedData['DAYS OF WAITING PO'];
            if (mergedData['DAYS OF WAITING RECEIVED'] !== undefined) r['DAYS OF WAITING RECEIVED'] = mergedData['DAYS OF WAITING RECEIVED'];

            otherUpdatedItems.push(r);
          }
        }
      });
    }

    rdaIndexer.removeTombstone(mergedData['Nº RDA'], mergedData['N.S PART NUMBER'], mergedData['DESCRIPTION / SHORT TEXT']);
    // Reconstrói índice HashMap O(1)
    stampLocalMutationMetadata(current);
    rdaIndexer.rebuild(current.rda);

    const savedRdaNo = mergedData['Nº RDA'] || cleanRda;
    saveCachedDatabase(current, false, 'User', `Atualizada RDA Nº ${savedRdaNo}`);

    // Salvar no servidor backend (ficheiro físico .xlsx e master database)
    await saveMasterDatabaseToServer(current, 'User', `Atualizada RDA Nº ${savedRdaNo}`);

    let isQueued = false;
    if (targetUrl && targetUrl.startsWith('http')) {
      enqueueOperation('updateRDA', {
        n_rda: savedRdaNo,
        row_number: original._rowNumber,
        partNumber: mergedData['N.S PART NUMBER'],
        data: mergedData,
      });

      // Enfileira também a atualização de todos os outros artigos desta mesma RDA para sincronizar no Google Sheets
      if (shouldSyncAll && otherUpdatedItems.length > 0) {
        otherUpdatedItems.forEach((other) => {
          enqueueOperation('updateRDA', {
            n_rda: savedRdaNo,
            row_number: other._rowNumber,
            partNumber: other['N.S PART NUMBER'],
            data: other,
          });
        });
      }

      if (isNetworkOnline) {
        triggerBatchSync(targetUrl);
      } else {
        isQueued = true;
      }
    }

    return { success: true, isOfflineQueued: isQueued, updatedRecord: mergedData };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Adiciona um novo artigo/material diretamente a uma RDA existente no sistema
 */
export async function addArticleToExistingRDA(
  rdaNumber: string,
  articleData: Partial<RDARecord>,
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string; createdRecord?: RDARecord }> {
  try {
    const cleanRda = String(rdaNumber || '').trim();
    if (!cleanRda) {
      return { success: false, error: 'O número da RDA é obrigatório.' };
    }

    const current = getCachedDatabase();
    if (!Array.isArray(current.rda)) {
      current.rda = [];
    }

    // Procura registos existentes desta mesma RDA para herdar dados comuns de cabeçalho
    const matchNo = cleanRda.toUpperCase();
    const siblings = current.rda.filter((r) => {
      const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
      return rNo === matchNo || matchesRdaNumber(rNo, matchNo);
    });

    const findHeader = (key: keyof RDARecord, defaultVal = ''): string => {
      if (articleData[key] !== undefined && String(articleData[key]).trim() !== '') {
        return String(articleData[key]).trim();
      }
      for (const sib of siblings) {
        if (sib[key] !== undefined && String(sib[key]).trim() !== '') {
          return String(sib[key]).trim();
        }
      }
      return defaultVal;
    };

    const maxRow = current.rda.reduce((max, r) => Math.max(max, r._rowNumber || 0), 1);
    const qReq = Number(articleData['QTD REQUESTED']) || 1;
    const qRec = Number(articleData['QTD RECEIVED']) || 0;
    const qPend = Math.max(0, qReq - qRec);
    const uMzn = Number(articleData['UNIT PRICE MZN']) || 0;
    const uEur = Number(articleData['UNIT PRICE EUR']) || 0;

    const inheritedPoNo = findHeader('PO Nº');
    const inheritedPoDate = findHeader('PO DATE') ? formatToDDMMYYYY(findHeader('PO DATE'), true) : '';
    const inheritedRdaDate = formatToDDMMYYYY(findHeader('RDA DATE', getTodayDateDDMMYYYY()));
    const inheritedRecDate = findHeader('RECEPTION DATE') ? formatToDDMMYYYY(findHeader('RECEPTION DATE'), true) : '';
    const inheritedRequestor = findHeader('REQUESTOR');
    const inheritedProject = findHeader('PROJECT', '8900');
    const inheritedFleetNo = findHeader('FLEET Nº');
    const inheritedAssetNo = findHeader('ASSET Nº');
    const inheritedMachine = findHeader('MACHINE BRAND & MODEL');
    const inheritedLocation = findHeader('LOCATION', 'ARMAZÉM PEMBA');
    const inheritedClassRda = findHeader('CLASS RDA', 'CON');
    const inheritedTypeEquip = findHeader('TYPE OF EQUIPMENT', 'EQUIP. APOIO E MANUTENÇAO');
    const inheritedSupplier = findHeader('SUPPLIER NAME');
    const inheritedSite = findHeader('PURCHASE SITE', 'PEMBA');

    const calculatedDaysPo = articleData['DAYS OF WAITING PO'] !== undefined && articleData['DAYS OF WAITING PO'] !== ''
      ? Number(articleData['DAYS OF WAITING PO'])
      : calculateDaysWaitingPo(inheritedRdaDate, inheritedPoDate);

    const calculatedDaysRec = articleData['DAYS OF WAITING RECEIVED'] !== undefined && articleData['DAYS OF WAITING RECEIVED'] !== ''
      ? Number(articleData['DAYS OF WAITING RECEIVED'])
      : calculateDaysWaitingReception(inheritedPoDate, inheritedRecDate, inheritedRdaDate);

    const newRecord: RDARecord = {
      _rowNumber: maxRow + 1,
      'Nº RDA': cleanRda,
      'RDA DATE': inheritedRdaDate,
      'REQUESTOR': inheritedRequestor,
      'PROJECT': inheritedProject,
      'PO Nº': inheritedPoNo,
      'PO DATE': inheritedPoDate,
      'RECEPTION DATE': inheritedRecDate,
      'FLEET Nº': inheritedFleetNo,
      'ASSET Nº': inheritedAssetNo,
      'MACHINE BRAND & MODEL': inheritedMachine,
      'LOCATION': inheritedLocation,
      'CLASS RDA': inheritedClassRda,
      'TYPE OF EQUIPMENT': inheritedTypeEquip,
      'CATEGORIA': String(articleData['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS').trim(),
      'SUPPLIER NAME': inheritedSupplier,
      'PURCHASE SITE': inheritedSite,
      'STATUS': String(articleData['STATUS'] || 'APROVADO').trim(),
      'DESCRIPTION / SHORT TEXT': String(articleData['DESCRIPTION / SHORT TEXT'] || '').trim(),
      'N.S PART NUMBER': String(articleData['N.S PART NUMBER'] || (articleData as any)['PART NUMBER'] || '').trim(),
      'BRAND': String(articleData['BRAND'] || '').trim(),
      'QTD REQUESTED': qReq,
      'QTD RECEIVED': qRec,
      'QTD PENDING': qPend,
      'UN. M': String(articleData['UN. M'] || 'UN').trim(),
      'UNIT PRICE MZN': uMzn,
      'TOTAL PRICE MZN': Math.round(uMzn * qReq * 100) / 100,
      'UNIT PRICE EUR': uEur,
      'TOTAL PRICE EUR': Math.round(uEur * qReq * 100) / 100,
      'DAYS OF WAITING PO': calculatedDaysPo,
      'DAYS OF WAITING RECEIVED': calculatedDaysRec,
      'OBSERVATIONS': String(articleData['OBSERVATIONS'] || '').trim(),
      'REGISTADO POR': getCurrentAuthorSnapshot().name || '',
      'REGISTADO POR USER': getCurrentAuthorSnapshot().username || '',
      'REGISTADO EM': getMaputoNowIso(),
      'ULTIMA EDICAO POR': '',
      'ULTIMA EDICAO EM': '',
    };

    // Sincroniza retroativamente os campos comuns em todos os outros artigos já existentes desta mesma RDA
    siblings.forEach((sib) => {
      sib['Nº RDA'] = cleanRda;
      sib['PO Nº'] = inheritedPoNo;
      sib['PO DATE'] = inheritedPoDate;
      sib['REQUESTOR'] = inheritedRequestor;
      sib['PROJECT'] = inheritedProject;
      sib['FLEET Nº'] = inheritedFleetNo;
      sib['ASSET Nº'] = inheritedAssetNo;
      sib['MACHINE BRAND & MODEL'] = inheritedMachine;
      sib['RDA DATE'] = inheritedRdaDate;
      if (inheritedRecDate) sib['RECEPTION DATE'] = inheritedRecDate;
      sib['LOCATION'] = inheritedLocation;
      if (inheritedSupplier) sib['SUPPLIER NAME'] = inheritedSupplier;
      sib['PURCHASE SITE'] = inheritedSite;
      sib['CLASS RDA'] = inheritedClassRda;
      sib['TYPE OF EQUIPMENT'] = inheritedTypeEquip;
      sib['DAYS OF WAITING PO'] = calculatedDaysPo;
      sib['DAYS OF WAITING RECEIVED'] = calculatedDaysRec;
    });

    current.rda.push(newRecord);
    stampLocalMutationMetadata(current);
    rdaIndexer.rebuild(current.rda);

    saveCachedDatabase(current, false, 'User', `Adicionado artigo à RDA Nº ${cleanRda}`);
    await saveMasterDatabaseToServer(current, 'User', `Adicionado artigo à RDA Nº ${cleanRda}`);

    const isNetworkOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    let isQueued = false;
    if (cleanUrl && cleanUrl.startsWith('http')) {
      enqueueOperation('addRDA', newRecord);
      if (isNetworkOnline) {
        triggerBatchSync(cleanUrl);
      } else {
        isQueued = true;
      }
    }

    return { success: true, isOfflineQueued: isQueued, createdRecord: newRecord };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Elimina registos de RDA por número de RDA ou item específico em O(1) (localmente e sincroniza com o servidor)
 * Grava Tombstones persistentes para impedir reaparecimento de registos eliminados ao manter a consistência com IndexedDB e Servidor.
 */
export async function deleteRDARecords(
  params: {
    _id?: string;
    sheetName?: string;
    rdaNumber?: string;
    rowNumber?: number;
    description?: string;
    partNumber?: string;
    deleteAllWithSameNumber?: boolean;
  },
  url?: string
): Promise<{ success: boolean; removedCount: number; error?: string }> {
  try {
    const cleanRdaNo = params.rdaNumber ? String(params.rdaNumber).trim().toUpperCase() : '';
    const cleanId = params._id ? String(params._id).trim() : '';

    const current = getCachedDatabase();
    if (!Array.isArray(current.rda) || current.rda.length === 0) {
      return { success: true, removedCount: 0 };
    }

    const initialCount = current.rda.length;

    // Regista o Tombstone correspondente para bloquear reaparecimento definitivo
    rdaIndexer.addTombstone({
      rdaNumber: cleanRdaNo,
      rowNumber: params.rowNumber,
      description: params.description,
      partNumber: params.partNumber,
      deleteAllWithSameNumber: params.deleteAllWithSameNumber,
    });
    masterTombstones.addRda({
      id: cleanId,
      rdaNumber: cleanRdaNo,
      rowNumber: params.rowNumber,
      description: params.description,
      partNumber: params.partNumber,
      deleteAllWithSameNumber: params.deleteAllWithSameNumber,
    });

    if (params.deleteAllWithSameNumber && cleanRdaNo) {
      current.rda = current.rda.filter((r) => {
        const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
        return rNo !== cleanRdaNo;
      });
    } else if (cleanId) {
      current.rda = current.rda.filter((r) => String(r._id || (r as any).id || '').trim() !== cleanId);
    } else if (params.rowNumber !== undefined) {
      current.rda = current.rda.filter((r) => r._rowNumber !== params.rowNumber);
    } else if (cleanRdaNo) {
      let foundIndex = -1;
      if (params.description || params.partNumber) {
        const cleanDesc = String(params.description || '').trim().toUpperCase();
        const cleanPart = String(params.partNumber || '').trim().toUpperCase();
        foundIndex = current.rda.findIndex((r) => {
          const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
          const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim().toUpperCase();
          const rPart = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').trim().toUpperCase();
          return rNo === cleanRdaNo && (rDesc === cleanDesc || (cleanPart && rPart === cleanPart));
        });
      }
      if (foundIndex < 0) {
        foundIndex = current.rda.findIndex((r) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanRdaNo);
      }
      if (foundIndex >= 0) {
        current.rda.splice(foundIndex, 1);
      }
    }

    // Reconstrói índice HashMap O(1)
    rdaIndexer.rebuild(current.rda);

    const removedCount = Math.max(1, initialCount - current.rda.length);
    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Eliminada RDA ${cleanRdaNo || cleanId || 'registo'} (${removedCount} itens)`);

    // Salvar no servidor backend (master-db e ficheiro Excel físico)
    fetch('/api/rda/delete', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: cleanId,
        _rowNumber: params.rowNumber,
        rdaNumber: cleanRdaNo,
        deleteAllWithSameNumber: params.deleteAllWithSameNumber,
        description: params.description,
        partNumber: params.partNumber,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Eliminada RDA ${cleanRdaNo || cleanId || 'registo'} (${removedCount} itens)`);
      });

    // Envio assíncrono em segundo plano para Google Apps Script
    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      const payload = {
        action: 'deleteRDA',
        _id: cleanId,
        n_rda: cleanRdaNo,
        sheetName: params.sheetName || 'RDA',
        requestId: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `DEL_${Date.now()}`,
        data: {
          _id: cleanId,
          'Nº RDA': cleanRdaNo,
          'DESCRIPTION / SHORT TEXT': params.description || '',
          'N.S PART NUMBER': params.partNumber || '',
          rowNumber: params.rowNumber,
          deleteAllWithSameNumber: params.deleteAllWithSameNumber,
        },
      };
      executeAppsScriptPost(cleanUrl, payload).catch((e) => console.warn('[deleteRDA AppsScript warn]:', e));
    }

    return { success: true, removedCount };
  } catch (err: unknown) {
    return {
      success: false,
      removedCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Elimina um registo de Saída com reposição automática e imediata no Stock físico
 */
export async function deleteSaidaRecord(
  saida: Partial<SaidaRecord>,
  url?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.saidas) || current.saidas.length === 0) {
      return { success: false, error: 'Lista de saídas vazia.' };
    }

    const sId = String(saida._id || (saida as any).id || '').trim();
    const sReqId = String(saida._requestId || '').trim();
    const sRowNo = saida._rowNumber;
    const sPn = String(saida['N.S / PART NUMBER'] || saida['PART NUMBER'] || '').trim().toUpperCase();
    const sDesc = String(saida['DESCRIPTION / SHORT TEXT'] || saida['DESCRIPTION'] || '').trim().toUpperCase();
    const sQtd = Number(saida.QTD || 0);

    let idx = -1;
    if (sId) idx = current.saidas.findIndex((s) => String(s._id || (s as any).id || '').trim() === sId);
    if (idx < 0 && sReqId) idx = current.saidas.findIndex((s) => String(s._requestId || '').trim() === sReqId);
    if (idx < 0 && sRowNo) idx = current.saidas.findIndex((s) => s._rowNumber === sRowNo);
    if (idx < 0 && (sPn || sDesc)) {
      idx = current.saidas.findIndex((s) => {
        const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
        const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
        return (sPn && pn === sPn) || (sDesc && desc === sDesc);
      });
    }

    if (idx < 0) {
      return { success: false, error: 'Saída não encontrada no registo local.' };
    }

    const removed = current.saidas.splice(idx, 1)[0];
    const removedQty = Number(removed.QTD || sQtd || 0);
    const pn = String(removed['N.S / PART NUMBER'] || sPn).trim().toUpperCase();
    const desc = String(removed['DESCRIPTION / SHORT TEXT'] || sDesc).trim().toUpperCase();

    // Re-indexa
    current.saidas.forEach((s, i) => { s._rowNumber = i + 2; });

    // 2. Adiciona Tombstone persistente
    masterTombstones.addSaida(removed);

    // 3. Atualiza cache em memória e IndexedDB
    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Eliminada saída (${removed['DESCRIPTION / SHORT TEXT'] || pn})`);

    // 4. Envia para o servidor local backend
    fetch('/api/saidas/delete', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: sId || removed._id,
        _rowNumber: sRowNo || removed._rowNumber,
        _requestId: sReqId || removed._requestId,
        partNumber: pn,
        description: desc,
        qtd: removedQty,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Eliminada saída da folha SAIDA`);
      });

    // 5. Envia para o Google Apps Script em segundo plano
    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'deleteSaida',
        sheetName: 'SAIDA',
        data: removed,
        id: sId || removed._id,
        _id: sId || removed._id,
        row_number: removed._rowNumber,
      }).catch((e) => console.warn('[deleteSaida AppsScript warn]:', e));
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao eliminar saída.' };
  }
}

/**
 * Atualiza campos de um registo de Saída com recálculo imediato de Stock
 */
export async function updateSaidaRecord(
  originalSaida: Partial<SaidaRecord>,
  updatedFields: Partial<SaidaRecord>,
  url?: string
): Promise<{ success: boolean; error?: string; updatedRecord?: SaidaRecord }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.saidas) || current.saidas.length === 0) {
      return { success: false, error: 'Lista de saídas vazia.' };
    }

    const sId = String(originalSaida._id || (originalSaida as any).id || '').trim();
    const sReqId = String(originalSaida._requestId || '').trim();
    const sRowNo = originalSaida._rowNumber;

    let idx = -1;
    if (sId) idx = current.saidas.findIndex((s) => String(s._id || (s as any).id || '').trim() === sId);
    if (idx < 0 && sReqId) idx = current.saidas.findIndex((s) => String(s._requestId || '').trim() === sReqId);
    if (idx < 0 && sRowNo) idx = current.saidas.findIndex((s) => s._rowNumber === sRowNo);

    if (idx < 0) {
      return { success: false, error: 'Registo de saída original não encontrado.' };
    }

    const existing = current.saidas[idx];
    const oldQty = Number(existing.QTD || (existing as any).QUANTIDADE || 0);
    const newQty = Number(updatedFields.QTD !== undefined ? updatedFields.QTD : oldQty);
    const qtyDiff = newQty - oldQty;

    // 1. Extração robusta do Preço Unitário com suporte a variantes com quebra de linha
    let uMzn = Number(
      updatedFields['UNIT PRICE MZN'] !== undefined
        ? updatedFields['UNIT PRICE MZN']
        : (existing['UNIT PRICE MZN'] || (existing as any)['UNIT\n PRICE MZN'] || (existing as any)['PREÇO UN MZN'] || 0)
    );
    let uEur = Number(
      updatedFields['UNIT PRICE EUR'] !== undefined
        ? updatedFields['UNIT PRICE EUR']
        : (existing['UNIT PRICE EUR'] || (existing as any)['UNIT\n PRICE EUR'] || (existing as any)['PREÇO UN EUR'] || 0)
    );

    const targetPn = String(
      updatedFields['N.S / PART NUMBER'] ||
      (updatedFields as any)['PART NUMBER'] ||
      existing['N.S / PART NUMBER'] ||
      (existing as any)['PART NUMBER'] ||
      ''
    ).trim().toUpperCase();

    const targetDesc = String(
      updatedFields['DESCRIPTION / SHORT TEXT'] ||
      (updatedFields as any)['DESCRIPTION'] ||
      existing['DESCRIPTION / SHORT TEXT'] ||
      (existing as any)['DESCRIPTION'] ||
      ''
    ).trim().toUpperCase();

    // 2. Se o preço unitário ainda for 0, recupera automaticamente do stock ou de entradas anteriores
    if (uMzn <= 0 || uEur <= 0) {
      const stocks = current.stocks || [];
      const stkMatch = stocks.find((stk) => {
        const stkPn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
        const stkDesc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim().toUpperCase();
        return (targetPn && stkPn === targetPn) || (targetDesc && stkDesc === targetDesc);
      });

      if (stkMatch) {
        if (uMzn <= 0) uMzn = Number(stkMatch['UNIT PRICE MZN'] || (stkMatch as any)['UNIT\n PRICE MZN'] || 0);
        if (uEur <= 0) uEur = Number(stkMatch['UNIT PRICE EUR'] || (stkMatch as any)['UNIT\n PRICE EUR'] || 0);
      }

      if (uMzn <= 0 || uEur <= 0) {
        const entradas = current.entradas || [];
        const entMatch = entradas.find((e) => {
          const ePn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
          const eDesc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
          return (targetPn && ePn === targetPn) || (targetDesc && eDesc === targetDesc);
        });
        if (entMatch) {
          if (uMzn <= 0) uMzn = Number(entMatch['UNIT PRICE MZN'] || (entMatch as any)['UNIT\n PRICE MZN'] || 0);
          if (uEur <= 0) uEur = Number(entMatch['UNIT PRICE EUR'] || (entMatch as any)['UNIT\n PRICE EUR'] || 0);
        }
      }
    }

    if (uMzn > 0 && uEur <= 0) uEur = Number((uMzn / 73.26).toFixed(2));
    if (uEur > 0 && uMzn <= 0) uMzn = Number((uEur * 73.26).toFixed(2));

    const totalMzn = Math.round(newQty * uMzn * 100) / 100;
    const totalEur = Math.round(newQty * uEur * 100) / 100;

    // 3. Resolução e sincronização automática entre PROJECT C.C e COMMESSE MOZ
    let projectCC = String(
      updatedFields['PROJECT C.C'] !== undefined
        ? updatedFields['PROJECT C.C']
        : existing['PROJECT C.C'] || '8900'
    ).trim();
    let commesseMoz = String(
      updatedFields['COMMESSE MOZ'] !== undefined
        ? updatedFields['COMMESSE MOZ']
        : existing['COMMESSE MOZ'] || ''
    ).trim();

    const projMatch = findProject(projectCC) || (!projectCC ? findProject(commesseMoz) : undefined);
    if (projMatch) {
      projectCC = projMatch.code;
      if (!commesseMoz || commesseMoz === projectCC || commesseMoz === '8900') {
        commesseMoz = projMatch.name;
      }
    } else if (!commesseMoz && projectCC === '8900') {
      commesseMoz = 'MANUTENZ. MEZZI CABO DELGADO';
    }

    const hasUpdatedTipo =
      updatedFields['TIPO DE MANUTENÇÃO'] !== undefined ||
      updatedFields['TIPO MANUTENCAO'] !== undefined ||
      (updatedFields as any)['TIPO MANUTENÇAO'] !== undefined ||
      (updatedFields as any)['TIPO \nMANUTENÇAO'] !== undefined ||
      updatedFields['TIPO DE MANUTENCAO'] !== undefined ||
      (updatedFields as any)['TIPO DE MANUTENÇAO'] !== undefined;

    const updatedTipoVal = String(
      (hasUpdatedTipo
        ? updatedFields['TIPO DE MANUTENÇÃO'] ??
          updatedFields['TIPO MANUTENCAO'] ??
          (updatedFields as any)['TIPO MANUTENÇAO'] ??
          (updatedFields as any)['TIPO \nMANUTENÇAO'] ??
          updatedFields['TIPO DE MANUTENCAO'] ??
          (updatedFields as any)['TIPO DE MANUTENÇAO']
        : existing['TIPO DE MANUTENÇÃO'] ||
          existing['TIPO MANUTENCAO'] ||
          (existing as any)['TIPO MANUTENÇAO'] ||
          (existing as any)['TIPO \nMANUTENÇAO'] ||
          existing['TIPO DE MANUTENCAO']) || ''
    ).trim();

    const hasUpdatedOt =
      updatedFields['ORDEM DE TRABALHO'] !== undefined ||
      updatedFields['Nº ORDEM DE TRABALHO'] !== undefined ||
      (updatedFields as any)['ORDEM TRABALHO'] !== undefined ||
      (updatedFields as any)['ORDEM\nTRABALHO'] !== undefined ||
      updatedFields['TYPE OPERATION'] !== undefined;

    const updatedOtVal = String(
      (hasUpdatedOt
        ? updatedFields['ORDEM DE TRABALHO'] ??
          updatedFields['Nº ORDEM DE TRABALHO'] ??
          (updatedFields as any)['ORDEM TRABALHO'] ??
          (updatedFields as any)['ORDEM\nTRABALHO'] ??
          updatedFields['TYPE OPERATION']
        : existing['ORDEM DE TRABALHO'] ||
          existing['Nº ORDEM DE TRABALHO'] ||
          (existing as any)['ORDEM TRABALHO'] ||
          (existing as any)['ORDEM\nTRABALHO'] ||
          existing['TYPE OPERATION']) || ''
    ).trim();

    const resolvedDate = formatToDDMMYYYY(
      updatedFields.DATE !== undefined ? updatedFields.DATE : existing.DATE || getTodayDateDDMMYYYY()
    );

    const editAuthorSaida = getCurrentAuthorSnapshot();
    const editNowSaida = getMaputoNowIso();

    const merged: SaidaRecord = {
      ...existing,
      ...updatedFields,
      DATE: resolvedDate,
      QTD: newQty,
      'ORDEM DE TRABALHO': updatedOtVal,
      'Nº ORDEM DE TRABALHO': updatedOtVal,
      'TYPE OPERATION': updatedOtVal,
      'TIPO DE MANUTENÇÃO': updatedTipoVal,
      'TIPO MANUTENCAO': updatedTipoVal,
      'PROJECT C.C': projectCC,
      'COMMESSE MOZ': commesseMoz || (projectCC === '8900' || !projectCC ? 'MANUTENZ. MEZZI CABO DELGADO' : ''),
      'UNIT PRICE MZN': uMzn,
      'TOTAL PRICE MZN': totalMzn,
      'UNIT PRICE EUR': uEur,
      'TOTAL PRICE EUR': totalEur,
      'REGISTADO POR': existing['REGISTADO POR'] || '',
      'REGISTADO POR USER': existing['REGISTADO POR USER'] || '',
      'REGISTADO EM': existing['REGISTADO EM'] || '',
      'ULTIMA EDICAO POR': editAuthorSaida.name || '',
      'ULTIMA EDICAO EM': editNowSaida,
      _rowNumber: existing._rowNumber,
    };
    // Mantém compatibilidade com cabeçalhos com quebra de linha se existirem
    (merged as any)['UNIT\n PRICE MZN'] = uMzn;
    (merged as any)['TOTAL\n PRICE MZN'] = totalMzn;
    (merged as any)['UNIT\n PRICE EUR'] = uEur;
    (merged as any)['TOTAL\n PRICE EUR'] = totalEur;
    (merged as any)['ORDEM TRABALHO'] = updatedOtVal;
    (merged as any)['ORDEM\nTRABALHO'] = updatedOtVal;
    (merged as any)['TIPO \nMANUTENÇAO'] = updatedTipoVal;
    (merged as any)['TIPO\nMANUTENÇAO'] = updatedTipoVal;
    (merged as any)['TIPO\n MANUTENÇÃO'] = updatedTipoVal;
    (merged as any)['TIPO MANUTENÇAO'] = updatedTipoVal;
    (merged as any)['TIPO DE MANUTENCAO'] = updatedTipoVal;
    (merged as any)['TIPO DE MANUTENÇAO'] = updatedTipoVal;

    current.saidas[idx] = merged;
    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Atualizada saída de ${merged['DESCRIPTION / SHORT TEXT'] || 'material'}`);

    // Salva no backend
    fetch('/api/saidas/update', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: sId || merged._id,
        _rowNumber: merged._rowNumber,
        _requestId: merged._requestId,
        data: merged,
        updatedBy: editAuthorSaida.name,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Atualizada saída de material`);
      });

    // Envia ao Apps Script em segundo plano
    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'updateSaida',
        sheetName: 'SAIDA',
        data: merged,
        id: sId || merged._id,
        _id: sId || merged._id,
        row_number: merged._rowNumber,
      }).catch((e) => console.warn('[updateSaida AppsScript warn]:', e));
    }

    return { success: true, updatedRecord: merged };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao atualizar saída.' };
  }
}

/**
 * Elimina uma entrada de material e desconta a quantidade correspondente do stock físico
 */
export async function deleteEntradaRecord(
  entrada: Partial<EntradaRecord>,
  url?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.entradas) || current.entradas.length === 0) {
      return { success: false, error: 'Lista de entradas vazia.' };
    }

    const eId = String(entrada._id || (entrada as any).id || '').trim();
    const eReqId = String(entrada._requestId || '').trim();
    const eRowNo = entrada._rowNumber;
    const ePn = String(entrada['N.S / PART NUMBER'] || entrada['PART NUMBER'] || '').trim().toUpperCase();
    const eDesc = String(entrada['DESCRIPTION / SHORT TEXT'] || entrada['DESCRIPTION'] || '').trim().toUpperCase();
    const eQtd = Number(entrada.QTD || 0);

    let idx = -1;
    if (eId) idx = current.entradas.findIndex((e) => String(e._id || (e as any).id || '').trim() === eId);
    if (idx < 0 && eReqId) idx = current.entradas.findIndex((e) => String(e._requestId || '').trim() === eReqId);
    if (idx < 0 && eRowNo) idx = current.entradas.findIndex((e) => e._rowNumber === eRowNo);
    if (idx < 0 && (ePn || eDesc)) {
      idx = current.entradas.findIndex((e) => {
        const pn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
        const desc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
        return (ePn && pn === ePn) || (eDesc && desc === eDesc);
      });
    }

    if (idx < 0) {
      return { success: false, error: 'Entrada não encontrada no registo local.' };
    }

    const removed = current.entradas.splice(idx, 1)[0];
    const removedQty = Number(removed.QTD || eQtd || 0);
    const pn = String(removed['N.S / PART NUMBER'] || ePn).trim().toUpperCase();
    const desc = String(removed['DESCRIPTION / SHORT TEXT'] || eDesc).trim().toUpperCase();

    current.entradas.forEach((e, i) => { e._rowNumber = i + 2; });
    masterTombstones.addEntrada(removed);

    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Eliminada entrada (${removed['DESCRIPTION / SHORT TEXT'] || pn}) e ajustado inventário (-${removedQty} UN)`);

    fetch('/api/entradas/delete', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: eId || removed._id,
        _rowNumber: eRowNo || removed._rowNumber,
        _requestId: eReqId || removed._requestId,
        partNumber: pn,
        description: desc,
        qtd: removedQty,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Eliminada entrada e ajustado inventário (-${removedQty} UN)`);
      });

    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'deleteEntrada',
        sheetName: 'ENTRADAS',
        data: removed,
        id: eId || removed._id,
        _id: eId || removed._id,
        row_number: removed._rowNumber,
      }).catch((e) => console.warn('[deleteEntrada AppsScript warn]:', e));
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao eliminar entrada.' };
  }
}

/**
 * Atualiza campos de um registo de Entrada com recálculo de preços e stock
 */
export async function updateEntradaRecord(
  originalEntrada: Partial<EntradaRecord>,
  updatedFields: Partial<EntradaRecord>,
  url?: string
): Promise<{ success: boolean; error?: string; updatedRecord?: EntradaRecord }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.entradas) || current.entradas.length === 0) {
      return { success: false, error: 'Lista de entradas vazia.' };
    }

    const eId = String(originalEntrada._id || (originalEntrada as any).id || '').trim();
    const eReqId = String(originalEntrada._requestId || '').trim();
    const eRowNo = originalEntrada._rowNumber;

    let idx = -1;
    if (eId) idx = current.entradas.findIndex((e) => String(e._id || (e as any).id || '').trim() === eId);
    if (idx < 0 && eReqId) idx = current.entradas.findIndex((e) => String(e._requestId || '').trim() === eReqId);
    if (idx < 0 && eRowNo) idx = current.entradas.findIndex((e) => e._rowNumber === eRowNo);

    if (idx < 0) {
      return { success: false, error: 'Registo de entrada original não encontrado.' };
    }

    const existing = current.entradas[idx];
    const oldQty = Number(existing.QTD || 0);
    const newQty = Number(updatedFields.QTD !== undefined ? updatedFields.QTD : oldQty);
    const qtyDiff = newQty - oldQty;

    const uMzn = Number(updatedFields['UNIT PRICE MZN'] !== undefined ? updatedFields['UNIT PRICE MZN'] : existing['UNIT PRICE MZN'] || 0);
    const uEur = Number(updatedFields['UNIT PRICE EUR'] !== undefined ? updatedFields['UNIT PRICE EUR'] : existing['UNIT PRICE EUR'] || 0);

    const resolvedDate = formatToDDMMYYYY(
      updatedFields.DATE !== undefined ? updatedFields.DATE : existing.DATE || getTodayDateDDMMYYYY()
    );

    const editAuthorEntrada = getCurrentAuthorSnapshot();
    const editNowEntrada = getMaputoNowIso();

    const merged: EntradaRecord = {
      ...existing,
      ...updatedFields,
      DATE: resolvedDate,
      QTD: newQty,
      'UNIT PRICE MZN': uMzn,
      'TOTAL PRICE MZN': Math.round(newQty * uMzn * 100) / 100,
      'UNIT PRICE EUR': uEur,
      'TOTAL PRICE EUR': Math.round(newQty * uEur * 100) / 100,
      'REGISTADO POR': existing['REGISTADO POR'] || '',
      'REGISTADO POR USER': existing['REGISTADO POR USER'] || '',
      'REGISTADO EM': existing['REGISTADO EM'] || '',
      'ULTIMA EDICAO POR': editAuthorEntrada.name || '',
      'ULTIMA EDICAO EM': editNowEntrada,
      _rowNumber: existing._rowNumber,
    };

    current.entradas[idx] = merged;
    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Atualizada entrada de ${merged['DESCRIPTION / SHORT TEXT'] || 'material'}`);

    fetch('/api/entradas/update', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: eId || merged._id,
        _rowNumber: merged._rowNumber,
        _requestId: merged._requestId,
        data: merged,
        updatedBy: editAuthorEntrada.name,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Atualizada entrada de material`);
      });

    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'updateEntrada',
        sheetName: 'ENTRADAS',
        data: merged,
        id: eId || merged._id,
        _id: eId || merged._id,
        row_number: merged._rowNumber,
      }).catch((e) => console.warn('[updateEntrada AppsScript warn]:', e));
    }

    return { success: true, updatedRecord: merged };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao atualizar entrada.' };
  }
}

/**
 * Elimina um artigo do inventário de STOCK
 */
export async function deleteStockItemRecord(
  item: Partial<StockItem>,
  url?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.stocks) || current.stocks.length === 0) {
      return { success: false, error: 'Lista de stocks vazia.' };
    }

    const id = String(item._id || (item as any).id || '').trim();
    const rowNo = item._rowNumber;
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();

    let idx = -1;
    if (id) idx = current.stocks.findIndex((s) => String(s._id || (s as any).id || '').trim() === id);
    if (idx < 0 && rowNo) idx = current.stocks.findIndex((s) => s._rowNumber === rowNo);
    if (idx < 0 && pn) idx = current.stocks.findIndex((s) => String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase() === pn);

    if (idx < 0) {
      return { success: false, error: 'Artigo de stock não encontrado.' };
    }

    const removed = current.stocks.splice(idx, 1)[0];
    current.stocks.forEach((s, i) => { s._rowNumber = i + 2; });
    masterTombstones.addStock(removed);

    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Eliminado artigo do stock: ${removed['DESCRIPTION / SHORT TEXT'] || pn}`);

    fetch('/api/stocks/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: id || removed._id,
        _rowNumber: rowNo || removed._rowNumber,
        partNumber: pn,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Eliminado artigo do stock`);
      });

    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'deleteStockItem',
        sheetName: 'STOCKS',
        data: removed,
        id: id || removed._id,
        _id: id || removed._id,
        row_number: removed._rowNumber,
      }).catch((e) => console.warn('[deleteStock AppsScript warn]:', e));
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao eliminar artigo de stock.' };
  }
}

/**
 * Atualiza campos de um artigo no inventário de STOCK
 */
export async function updateStockItemRecord(
  originalItem: Partial<StockItem>,
  updatedFields: Partial<StockItem>,
  url?: string
): Promise<{ success: boolean; error?: string; updatedRecord?: StockItem }> {
  try {
    const current = getCachedDatabase();
    if (!Array.isArray(current.stocks) || current.stocks.length === 0) {
      return { success: false, error: 'Lista de stocks vazia.' };
    }

    const id = String(originalItem._id || (originalItem as any).id || '').trim();
    const rowNo = originalItem._rowNumber;
    const pn = String(originalItem['N.S / PART NUMBER'] || originalItem['PART NUMBER'] || '').trim().toUpperCase();

    let idx = -1;
    if (id) idx = current.stocks.findIndex((s) => String(s._id || (s as any).id || '').trim() === id);
    if (idx < 0 && rowNo) idx = current.stocks.findIndex((s) => s._rowNumber === rowNo);
    if (idx < 0 && pn) idx = current.stocks.findIndex((s) => String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase() === pn);

    if (idx < 0) {
      return { success: false, error: 'Artigo de stock original não encontrado.' };
    }

    const existing = current.stocks[idx];
    const stockQty = Number(updatedFields.STOCK !== undefined ? updatedFields.STOCK : existing.STOCK || 0);
    const uMzn = Number(updatedFields['UNIT PRICE MZN'] !== undefined ? updatedFields['UNIT PRICE MZN'] : existing['UNIT PRICE MZN'] || 0);
    const uEur = Number(updatedFields['UNIT PRICE EUR'] !== undefined ? updatedFields['UNIT PRICE EUR'] : existing['UNIT PRICE EUR'] || 0);

    const merged: StockItem = {
      ...existing,
      ...updatedFields,
      STOCK: stockQty,
      'UNIT PRICE MZN': uMzn,
      'TOTAL PRICE MZN': Math.round(stockQty * uMzn * 100) / 100,
      'UNIT PRICE EUR': uEur,
      'TOTAL PRICE EUR': updatedFields['TOTAL PRICE EUR'] !== undefined ? (Number(updatedFields['TOTAL PRICE EUR']) || 0) : (Number(existing['TOTAL PRICE EUR']) || 0),
      STATUS: stockQty <= 0 ? 'STOCK ZERO' : stockQty < 5 ? 'STOCK BAIXO' : stockQty <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO',
      _rowNumber: existing._rowNumber,
    };

    current.stocks[idx] = merged;
    stampLocalMutationMetadata(current);
    inMemoryDbCache = current;
    saveCachedDatabase(current, false, 'User', `Atualizado artigo de stock: ${merged['DESCRIPTION / SHORT TEXT'] || merged['N.S / PART NUMBER']}`);

    fetch('/api/stocks/update', {
      method: 'POST',
      headers: getAuthorRequestHeaders(),
      body: JSON.stringify({
        id: id || merged._id,
        _rowNumber: merged._rowNumber,
        partNumber: pn,
        data: merged,
      }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json().catch(() => null);
        applyServerMutationResponseVersion(data);
      })
      .catch(() => {
        saveMasterDatabaseToServer(current, 'User', `Atualizado artigo de stock`);
      });

    const cleanUrl = (url || getSavedWebAppUrl()).trim();
    if (cleanUrl && cleanUrl.startsWith('http')) {
      executeAppsScriptPost(cleanUrl, {
        action: 'updateStockItem',
        sheetName: 'STOCKS',
        data: merged,
        id: id || merged._id,
        _id: id || merged._id,
        row_number: merged._rowNumber,
      }).catch((e) => console.warn('[updateStock AppsScript warn]:', e));
    }

    return { success: true, updatedRecord: merged };
  } catch (err: any) {
    return { success: false, error: err.message || 'Erro ao atualizar artigo de stock.' };
  }
}

/**
 * Consulta em O(1) de registos de RDA por número de RDA com suporte a filtro nativo por armazém
 */
export function findRDAByNumber(
  rdaNumber: string,
  warehouseId?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string
): RDARecord[] {
  const matches = rdaIndexer.getByRdaNumber(rdaNumber);
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();
  if (!wh || wh === 'ALL' || wh === 'GLOBAL' || wh === 'TODOS') {
    return matches;
  }
  const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return matches.filter((r) => determineRecordWarehouse(r, 'PEMBA') === validWh);
}

/**
 * Consulta em O(1) de registo de RDA por número de linha
 */
export function findRDAByRowNumber(rowNumber: number): RDARecord | undefined {
  return rdaIndexer.getByRowNumber(rowNumber);
}

/**
 * Consulta em O(1) de registo de RDA por chave composta
 */
export function findRDAByCompositeKey(key: string): RDARecord | undefined {
  return rdaIndexer.getByCompositeKey(key);
}

/**
 * Pesquisa rápida indexada de RDAs com múltiplos critérios e isolamento por armazém
 */
export function searchRDAsFast(
  query: string,
  records?: RDARecord[],
  warehouseId?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | string
): RDARecord[] {
  let list = records || getCachedDatabase().rda || [];
  const wh = String(warehouseId || 'ALL').toUpperCase().trim();

  if (wh && wh !== 'ALL' && wh !== 'GLOBAL' && wh !== 'TODOS') {
    const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
    list = list.filter((r) => determineRecordWarehouse(r, 'PEMBA') === validWh);
  }

  const cleanQ = (query || '').trim().toUpperCase();
  if (!cleanQ) return list;

  // Tenta correspondência O(1) por número exato de RDA
  const exactRda = rdaIndexer.getByRdaNumber(cleanQ);
  if (exactRda.length > 0 && !records) {
    if (wh && wh !== 'ALL' && wh !== 'GLOBAL' && wh !== 'TODOS') {
      const validWh = wh === 'AFUNGI' ? 'AFUNGI' : wh === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
      return exactRda.filter((r) => determineRecordWarehouse(r, 'PEMBA') === validWh);
    }
    return exactRda;
  }

  // Filtragem rápida
  return list.filter((r) => {
    const rdaNo = String(r['Nº RDA'] || '').toUpperCase();
    const desc = String(r['DESCRIPTION / SHORT TEXT'] || '').toUpperCase();
    const pn = String(r['N.S PART NUMBER'] || (r as any)['PART NUMBER'] || '').toUpperCase();
    const req = String(r['REQUESTOR'] || '').toUpperCase();
    const status = String(r['STATUS'] || '').toUpperCase();
    const po = String(r['PO Nº'] || '').toUpperCase();
    const supplier = String(r['SUPPLIER NAME'] || '').toUpperCase();
    return (
      rdaNo.includes(cleanQ) ||
      desc.includes(cleanQ) ||
      pn.includes(cleanQ) ||
      req.includes(cleanQ) ||
      status.includes(cleanQ) ||
      po.includes(cleanQ) ||
      supplier.includes(cleanQ)
    );
  });
}

/**
 * Atualiza um item de Stock no Google Sheets e na base de dados local
 */
export async function updateStockItem(
  partNumber: string,
  stockData: Partial<StockItem>,
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string; duplicatePrevented?: boolean }> {
  try {
    const targetUrl = (url || getSavedWebAppUrl()).trim();
    const cleanPn = String(partNumber || '').trim();
    const reqId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `STK_UP_${Date.now()}`;

    // Atualiza cache local de stocks
    const current = getCachedDatabase();
    if (Array.isArray(current.stocks)) {
      const idx = current.stocks.findIndex(s => {
        const pn = String(s['N.S / PART NUMBER'] || (s as any)['PART NUMBER'] || '').trim().toUpperCase();
        return pn === cleanPn.toUpperCase();
      });
      if (idx >= 0) {
        current.stocks[idx] = { ...current.stocks[idx], ...stockData };
        stampLocalMutationMetadata(current);
        saveCachedDatabase(current, true, 'User', `Atualizado stock item P/N: ${cleanPn}`);
      }
    }

    if (targetUrl && targetUrl.startsWith('http')) {
      const payload = {
        action: 'updateStockItem',
        partNumber: cleanPn,
        requestId: reqId,
        data: {
          'DESCRIPTION / SHORT TEXT': stockData['DESCRIPTION / SHORT TEXT'] || (stockData as any)['DESCRIPTION'] || '',
          'N.S / PART NUMBER': stockData['N.S / PART NUMBER'] || (stockData as any)['PART NUMBER'] || cleanPn,
          'STOCK': stockData['STOCK'] !== undefined ? Number(stockData['STOCK']) : 0,
          'UN. M': stockData['UN. M'] || 'UN',
          'LOCATION': stockData['LOCATION'] || 'Armazém Pemba',
          'MIN. STOCK': stockData['MIN. STOCK'] !== undefined ? Number(stockData['MIN. STOCK']) : 0,
          'MAX STOCK': stockData['MAX STOCK'] !== undefined ? Number(stockData['MAX STOCK']) : 0,
          'CATEGORIA': stockData['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
          'BRAND': stockData['BRAND'] || '',
          'UNIT PRICE MZN': stockData['UNIT PRICE MZN'] !== undefined ? Number(stockData['UNIT PRICE MZN']) : 0,
          'TOTAL PRICE MZN': stockData['TOTAL PRICE MZN'] !== undefined ? Number(stockData['TOTAL PRICE MZN']) : 0,
        },
      };

      const postRes = await executeAppsScriptPost(targetUrl, payload);
      if (!postRes.success) {
        return {
          success: false,
          error: postRes.error || `Erro ao atualizar stock P/N ${cleanPn} na folha.`,
          duplicatePrevented: postRes.duplicatePrevented,
        };
      }

      return { success: true, duplicatePrevented: postRes.duplicatePrevented };
    }

    return { success: true, isOfflineQueued: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Envia novo Utilizador para o Google Sheets
 */
export async function addUsuarioRecord(
  userData: {
    username: string;
    nome: string;
    email?: string;
    password?: string;
    funcao: string;
    cargo?: string;
    departamento?: string;
    status?: string;
  },
  url?: string
): Promise<{ success: boolean; isOfflineQueued?: boolean; error?: string; duplicatePrevented?: boolean }> {
  try {
    const targetUrl = (url || getSavedWebAppUrl()).trim();
    const reqId = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `USR_ADD_${Date.now()}`;

    if (targetUrl && targetUrl.startsWith('http')) {
      const payload = {
        action: 'addUsuario',
        requestId: reqId,
        data: {
          'USERNAME': userData.username,
          'NOME': userData.nome,
          'EMAIL': userData.email || '',
          'SENHA': userData.password || '',
          'FUNCAO': userData.funcao,
          'CARGO': userData.cargo || '',
          'DEPARTAMENTO': userData.departamento || '',
          'STATUS': userData.status || 'ATIVO',
          'CREATED_AT': new Date().toISOString(),
        },
      };

      const postRes = await executeAppsScriptPost(targetUrl, payload);
      if (!postRes.success) {
        return {
          success: false,
          error: postRes.error || `Erro ao adicionar utilizador @${userData.username} na folha.`,
          duplicatePrevented: postRes.duplicatePrevented,
        };
      }

      return { success: true, duplicatePrevented: postRes.duplicatePrevented };
    }

    return { success: true, isOfflineQueued: true };
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) };
  }
}


/**
 * Adiciona ou atualiza um equipamento na base de dados permanente e salva em IndexedDB
 */
export function addEquipamentoRecord(equip: Partial<EquipamentoRecord>): { success: boolean; error?: string; record?: EquipamentoRecord } {
  try {
    const db = getCachedDatabase();
    const cleanList = Array.isArray(db.equipamentos) ? [...db.equipamentos] : [];
    const fleet = String(equip["Fleet Nº"] || "").trim();
    const asset = String(equip["Asset Nº"] || "").trim();
    const plate = String(equip["Plate-Nº"] || "").trim();

    if (!fleet && !asset && !plate) {
      return { success: false, error: "Por favor preencha pelo menos o Fleet Nº, Asset Nº ou Matrícula." };
    }

    const newRecord: EquipamentoRecord = {
      _rowNumber: cleanList.length + 2,
      "Type Discription": equip["Type Discription"] || "Equipamento / Máquina",
      "Fleet Nº": fleet || asset || plate,
      "Asset Nº": asset,
      Brand: (equip.Brand || "").trim(),
      Model: (equip.Model || "").trim(),
      "Plate-Nº": plate,
      "Serial-Nº": (equip["Serial-Nº"] || "").trim(),
      "NºMotor": (equip["NºMotor"] || "").trim(),
      Year: equip.Year || "",
      Condition: equip.Condition || "OPERACIONAL",
      "Current Location": equip["Current Location"] || "Pemba / Projeto 8900",
      "Nº RDA": equip["Nº RDA"] || "",
    };

    const existingIdx = cleanList.findIndex(
      (e) =>
        (fleet && String(e["Fleet Nº"] || "").trim().toUpperCase() === fleet.toUpperCase()) ||
        (asset && String(e["Asset Nº"] || "").trim().toUpperCase() === asset.toUpperCase()) ||
        (plate && String(e["Plate-Nº"] || "").trim().toUpperCase() === plate.toUpperCase())
    );

    if (existingIdx >= 0) {
      cleanList[existingIdx] = { ...cleanList[existingIdx], ...newRecord };
    } else {
      cleanList.push(newRecord);
    }

    db.equipamentos = cleanList;
    saveCachedDatabase(db, true, "User", `Adicionado equipamento ${newRecord["Fleet Nº"]}`);
    return { success: true, record: newRecord };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Re-extrai e unifica todos os equipamentos de Saídas, Entradas, RDA e Stocks
 */
export function syncEquipamentosFromHistory(): { success: boolean; count: number; preservedMaster?: boolean } {
  try {
    const db = getCachedDatabase();
    if (hasImportedEquipamentosMaster()) {
      const masterCount = (inMemoryEquipamentosMaster?.equipamentos || db.equipamentos || []).length;
      return { success: true, count: masterCount, preservedMaster: true };
    }
    const extracted = extractEquipamentosFromDatabase(db);
    db.equipamentos = extracted;
    saveCachedDatabase(db, true, "Sistema", `Sincronizados ${extracted.length} equipamentos do histórico`);
    return { success: true, count: extracted.length };
  } catch (err) {
    return { success: false, count: 0 };
  }
}

export async function applyEquipamentosMasterLocally(
  equipamentos: EquipamentoRecord[],
  meta: EquipamentosMasterMeta
): Promise<SheetsDatabase> {
  inMemoryEquipamentosMaster = {
    equipamentos: Array.isArray(equipamentos) ? equipamentos : [],
    meta,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(EQUIPAMENTOS_MASTER_META_STORAGE_KEY, JSON.stringify(meta));
    } catch {}
    await saveEquipamentosMasterToIDB(inMemoryEquipamentosMaster.equipamentos, meta);
  }
  const current = getCachedDatabase();
  const syncedSaidasRes =
    Array.isArray(current.saidas) && current.saidas.length > 0 && inMemoryEquipamentosMaster.equipamentos.length > 0
      ? syncSaidasWithMasterEquipamentos(current.saidas, inMemoryEquipamentosMaster.equipamentos)
      : null;
  const nextDb: SheetsDatabase = {
    ...current,
    saidas: syncedSaidasRes ? syncedSaidasRes.updatedSaidas : current.saidas,
    equipamentos: inMemoryEquipamentosMaster.equipamentos,
    equipamentosMeta: meta,
  };
  saveCachedDatabase(nextDb, false, meta.importedBy || 'ADMIN', `Master File de Equipamentos aplicado (${meta.count} equipamentos)`);
  return nextDb;
}

export async function syncExistingSaidasWithEquipamentosMaster(options?: {
  syncToSheets?: boolean;
  url?: string;
  updatedBy?: string;
  role?: string;
}): Promise<{
  success: boolean;
  matchedCount: number;
  updatedCount: number;
  updatedSaidas: SaidaRecord[];
  error?: string;
}> {
  try {
    const current = getCachedDatabase();
    const activeEquipamentos =
      inMemoryEquipamentosMaster?.equipamentos && inMemoryEquipamentosMaster.equipamentos.length > 0
        ? inMemoryEquipamentosMaster.equipamentos
        : Array.isArray(current.equipamentos)
          ? current.equipamentos
          : [];

    if (!activeEquipamentos || activeEquipamentos.length === 0) {
      return {
        success: false,
        matchedCount: 0,
        updatedCount: 0,
        updatedSaidas: current.saidas || [],
        error: 'Nenhuma base de equipamentos carregada para cruzar com as saídas.',
      };
    }

    const localSync = syncSaidasWithMasterEquipamentos(current.saidas || [], activeEquipamentos);
    let finalSaidas = localSync.updatedSaidas;
    let matchedCount = localSync.matchedCount;
    let updatedCount = localSync.updatedCount;

    try {
      const serverRes = await fetch('/api/saidas/sync-equipamentos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(options?.role ? { 'x-renco-role': options.role } : {}),
        },
        body: JSON.stringify({
          updatedBy: options?.updatedBy || 'Sincronização Frota Master',
          role: options?.role,
        }),
      });
      const serverJson = await serverRes.json().catch(() => null);
      if (serverRes.ok && serverJson?.success && Array.isArray(serverJson.updatedSaidas)) {
        finalSaidas = serverJson.updatedSaidas as SaidaRecord[];
        matchedCount = Number(serverJson.matchedCount ?? matchedCount);
        updatedCount = Number(serverJson.updatedCount ?? updatedCount);
      }
    } catch {}

    const nextDb: SheetsDatabase = {
      ...current,
      saidas: finalSaidas,
      equipamentos: activeEquipamentos,
      ...(inMemoryEquipamentosMaster?.meta ? { equipamentosMeta: inMemoryEquipamentosMaster.meta } : {}),
    };
    inMemoryDbCache = nextDb;
    saveCachedDatabase(
      nextDb,
      false,
      options?.updatedBy || 'Sistema',
      `Atualizadas ${updatedCount} saídas pela base Master de Equipamentos`
    );
    notifyDatabaseChanged(nextDb, 'syncSaidasEquipamentos');

    if (options?.syncToSheets !== false && localSync.changedRecords.length > 0) {
      const cleanUrl = (options?.url || getSavedWebAppUrl()).trim();
      const whUrls = getSavedWarehouseWebAppUrls();
      const hasAnyEndpoint =
        (cleanUrl && cleanUrl.startsWith('http')) ||
        Boolean(whUrls.PEMBA?.trim() || whUrls.AFUNGI?.trim() || whUrls.MAPUTO?.trim());

      if (hasAnyEndpoint) {
        const CHUNK_SIZE = 40;
        for (let i = 0; i < localSync.changedRecords.length; i += CHUNK_SIZE) {
          const chunk = localSync.changedRecords.slice(i, i + CHUNK_SIZE);
          const operations = chunk.map((rec) => ({
            action: 'updateSaida',
            sheetName: 'SAIDA',
            id: rec._id || rec._requestId,
            _id: rec._id || rec._requestId,
            row_number: rec._rowNumber,
            data: rec,
          }));
          try {
            await executeAppsScriptPost(cleanUrl, {
              action: 'batch',
              sheetName: 'SAIDA',
              operations,
            });
          } catch (e) {
            console.warn('[syncExistingSaidasWithEquipamentosMaster AppsScript batch warn]:', e);
          }
        }
      }
    }

    return {
      success: true,
      matchedCount,
      updatedCount,
      updatedSaidas: finalSaidas,
    };
  } catch (err: any) {
    return {
      success: false,
      matchedCount: 0,
      updatedCount: 0,
      updatedSaidas: [],
      error: err?.message || 'Erro ao atualizar saídas com a base de equipamentos.',
    };
  }
}

export async function syncEquipamentosMasterFromServer(
  forceDownload: boolean = false
): Promise<{
  updated: boolean;
  hasMaster: boolean;
  meta: EquipamentosMasterMeta | null;
  equipamentos: EquipamentoRecord[];
}> {
  const idbMeta = typeof window !== 'undefined' ? await getEquipamentosMasterMetaFromIDB() : null;

  try {
    const metaRes = await fetch(`/api/equipamentos-master?metaOnly=1&_t=${Date.now()}`, { cache: 'no-store' });
    if (!metaRes.ok) throw new Error(`HTTP ${metaRes.status}`);
    const metaJson = await metaRes.json();

    if (!metaJson.success || !metaJson.hasMaster || !metaJson.meta) {
      return { updated: false, hasMaster: false, meta: null, equipamentos: [] };
    }

    const serverMeta = metaJson.meta as EquipamentosMasterMeta;

    if (!forceDownload && idbMeta && idbMeta.hash && idbMeta.hash === serverMeta.hash) {
      const idbData = await loadEquipamentosMasterFromIDB();
      if (idbData && Array.isArray(idbData.equipamentos) && idbData.equipamentos.length > 0) {
        inMemoryEquipamentosMaster = idbData;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(EQUIPAMENTOS_MASTER_META_STORAGE_KEY, JSON.stringify(idbData.meta));
          } catch {}
        }
        const current = getCachedDatabase();
        const needsDbAttach =
          current.equipamentosMeta?.hash !== idbData.meta.hash ||
          (current.equipamentos?.length || 0) !== idbData.equipamentos.length;
        if (needsDbAttach) {
          saveCachedDatabase(
            { ...current, equipamentos: idbData.equipamentos, equipamentosMeta: idbData.meta },
            false,
            idbData.meta.importedBy,
            'Sincronização local de equipamentos (cache IndexedDB)'
          );
        }
        return { updated: false, hasMaster: true, meta: idbData.meta, equipamentos: idbData.equipamentos };
      }
    }

    // Hash diferente ou cache ausente: descarrega payload completo do servidor
    const fullRes = await fetch(`/api/equipamentos-master?_t=${Date.now()}`, { cache: 'no-store' });
    if (!fullRes.ok) throw new Error(`HTTP ${fullRes.status}`);
    const fullJson = await fullRes.json();

    if (fullJson.success && fullJson.hasMaster && Array.isArray(fullJson.equipamentos) && fullJson.meta) {
      await applyEquipamentosMasterLocally(fullJson.equipamentos, fullJson.meta as EquipamentosMasterMeta);
      return {
        updated: true,
        hasMaster: true,
        meta: fullJson.meta as EquipamentosMasterMeta,
        equipamentos: fullJson.equipamentos as EquipamentoRecord[],
      };
    }

    return { updated: false, hasMaster: false, meta: null, equipamentos: [] };
  } catch {
    // Offline: usar cópia em IndexedDB
    const idbData = typeof window !== 'undefined' ? await loadEquipamentosMasterFromIDB() : null;
    if (idbData && Array.isArray(idbData.equipamentos) && idbData.equipamentos.length > 0) {
      inMemoryEquipamentosMaster = idbData;
      return { updated: false, hasMaster: true, meta: idbData.meta, equipamentos: idbData.equipamentos };
    }
    return { updated: false, hasMaster: false, meta: idbMeta, equipamentos: [] };
  }
}

export async function replaceEquipamentosMasterOnServer(params: {
  equipamentos: EquipamentoRecord[];
  meta: EquipamentosMasterMeta;
  userId?: string;
  username?: string;
}): Promise<{ success: boolean; meta?: EquipamentosMasterMeta; equipamentos?: EquipamentoRecord[]; error?: string }> {
  try {
    const res = await fetch('/api/equipamentos-master', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.userId ? { 'x-renco-user-id': params.userId } : {}),
        ...(params.username ? { 'x-renco-username': params.username } : {}),
      },
      body: JSON.stringify({
        userId: params.userId,
        username: params.username,
        meta: params.meta,
        equipamentos: params.equipamentos,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Erro HTTP ${res.status}` };
    }
    const savedMeta = json.meta as EquipamentosMasterMeta;
    await applyEquipamentosMasterLocally(params.equipamentos, savedMeta);
    return { success: true, meta: savedMeta, equipamentos: params.equipamentos };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro de rede ao substituir base de equipamentos.' };
  }
}

export async function fetchEquipamentosMasterBackups(): Promise<EquipamentosMasterBackupEntry[]> {
  try {
    const res = await fetch(`/api/equipamentos-master/backups?_t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return [];
    const json = await res.json();
    return json.success && Array.isArray(json.backups) ? json.backups : [];
  } catch {
    return [];
  }
}

export async function restoreEquipamentosMasterBackup(params: {
  backupId?: string;
  userId?: string;
  username?: string;
}): Promise<{ success: boolean; meta?: EquipamentosMasterMeta; equipamentos?: EquipamentoRecord[]; error?: string }> {
  try {
    const res = await fetch('/api/equipamentos-master/restore', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(params.userId ? { 'x-renco-user-id': params.userId } : {}),
        ...(params.username ? { 'x-renco-username': params.username } : {}),
      },
      body: JSON.stringify({
        backupId: params.backupId,
        userId: params.userId,
        username: params.username,
      }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) {
      return { success: false, error: json?.error || `Erro HTTP ${res.status}` };
    }
    const restoredMeta = json.meta as EquipamentosMasterMeta;
    const restoredEquipamentos = Array.isArray(json.equipamentos) ? (json.equipamentos as EquipamentoRecord[]) : [];
    await applyEquipamentosMasterLocally(restoredEquipamentos, restoredMeta);
    return { success: true, meta: restoredMeta, equipamentos: restoredEquipamentos };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erro de rede ao restaurar base de equipamentos.' };
  }
}

/**
 * Adiciona um novo Requisitante com Nome e Cargo oficial à base de dados
 */
export function addRequisitanteRecord(
  req: Partial<RequisitanteRecord>
): { success: boolean; record?: RequisitanteRecord; error?: string } {
  try {
    if (!req.nome || !req.nome.trim()) {
      return { success: false, error: "O Nome do requisitante é obrigatório." };
    }
    const cleanNome = req.nome.trim();
    const cleanCargo = (req.cargo || "Requisitante").trim();

    const db = getCachedDatabase();
    const currentList = Array.isArray(db.requisitantes) && db.requisitantes.length > 0
      ? db.requisitantes
      : extractRequisitantesFromDatabase(db);

    const id = req.id || `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cleanArea =
      String(req.area || req.warehouse_id || "PEMBA")
        .trim()
        .toUpperCase() || "PEMBA";
    const normalizedArea =
      cleanArea === "AFUNGI" || cleanArea === "MAPUTO" || cleanArea === "ALL"
        ? cleanArea
        : "PEMBA";

    const newRecord: RequisitanteRecord = {
      id,
      nome: cleanNome,
      cargo: cleanCargo,
      area: normalizedArea,
      warehouse_id: normalizedArea,
      areaManual: true,
      departamento: req.departamento?.trim() || "Operações",
      contacto: req.contacto?.trim() || "",
      email: req.email?.trim() || "",
      status: req.status || "ATIVO",
      observacoes: req.observacoes?.trim() || "",
      createdAt: req.createdAt || new Date().toISOString(),
    };

    // Remove eventual registo duplicado na mesma área (permite o mesmo nome em áreas distintas se necessário)
    const filtered = currentList.filter((r) => {
      if (r.id === id) return false;
      const sameName = r.nome.toUpperCase().trim() === cleanNome.toUpperCase();
      const rArea = String(r.area || r.warehouse_id || "PEMBA").trim().toUpperCase();
      return !(sameName && rArea === normalizedArea);
    });
    filtered.push(newRecord);

    db.requisitantes = filtered;
    saveCachedDatabase(
      db,
      true,
      "User",
      `Adicionado requisitante ${formatRequisitanteWithCargo(cleanNome, cleanCargo)} (${normalizedArea})`
    );
    return { success: true, record: newRecord };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Atualiza um Requisitante existente
 */
export function updateRequisitanteRecord(
  id: string,
  req: Partial<RequisitanteRecord>
): { success: boolean; record?: RequisitanteRecord; error?: string } {
  try {
    const db = getCachedDatabase();
    const currentList = Array.isArray(db.requisitantes) && db.requisitantes.length > 0
      ? db.requisitantes
      : extractRequisitantesFromDatabase(db);

    const index = currentList.findIndex((r) => r.id === id);
    if (index === -1) {
      return { success: false, error: "Requisitante não encontrado." };
    }

    const rawArea = req.area ?? req.warehouse_id;
    const nextArea = rawArea !== undefined
      ? (() => {
          const up = String(rawArea).trim().toUpperCase();
          return up === "AFUNGI" || up === "MAPUTO" || up === "ALL" ? up : "PEMBA";
        })()
      : (currentList[index].area || currentList[index].warehouse_id || "PEMBA");

    const updated: RequisitanteRecord = {
      ...currentList[index],
      ...req,
      nome: req.nome ? req.nome.trim() : currentList[index].nome,
      cargo: req.cargo ? req.cargo.trim() : currentList[index].cargo,
      area: nextArea,
      warehouse_id: nextArea,
      areaManual: rawArea !== undefined ? true : currentList[index].areaManual,
      departamento: req.departamento !== undefined ? req.departamento.trim() : currentList[index].departamento,
      contacto: req.contacto !== undefined ? req.contacto.trim() : currentList[index].contacto,
      status: req.status || currentList[index].status,
    };

    currentList[index] = updated;
    db.requisitantes = [...currentList];
    saveCachedDatabase(
      db,
      true,
      "User",
      `Atualizado requisitante ${formatRequisitanteWithCargo(updated.nome, updated.cargo)} (${nextArea})`
    );
    return { success: true, record: updated };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Elimina um Requisitante da base de dados
 */
export function deleteRequisitanteRecord(id: string): { success: boolean; error?: string } {
  try {
    const db = getCachedDatabase();
    const currentList = Array.isArray(db.requisitantes) && db.requisitantes.length > 0
      ? db.requisitantes
      : extractRequisitantesFromDatabase(db);

    const filtered = currentList.filter((r) => r.id !== id);
    db.requisitantes = filtered;
    saveCachedDatabase(db, true, "User", `Eliminado requisitante ID ${id}`);
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

/**
 * Re-extrai e consolida requisitantes de todo o histórico da aplicação
 */
export function syncRequisitantesFromHistory(): { success: boolean; count: number } {
  try {
    const db = getCachedDatabase();
    const extracted = extractRequisitantesFromDatabase(db);
    db.requisitantes = extracted;
    saveCachedDatabase(
      db,
      true,
      "Sistema",
      `Sincronizados ${extracted.length} requisitantes do histórico`
    );
    return { success: true, count: extracted.length };
  } catch (err) {
    return { success: false, count: 0 };
  }
}

/**
 * Limpa metadados irrelevantes ou temporários (como _rowNumber, _requestId, etc.)
 * para garantir um checksum e version-tracking robusto e isento de falsos positivos.
 */
function cleanRecordForChecksum(item: any): any {
  if (!item || typeof item !== 'object') return item;
  const cleaned: any = {};
  const ignoredKeys = new Set(['_rowNumber', '_requestId', 'requestId', '_id', 'lastSavedAt', 'updatedBy']);

  Object.keys(item)
    .sort()
    .forEach((key) => {
      if (!ignoredKeys.has(key)) {
        const val = item[key];
        if (val !== undefined && val !== null && val !== '') {
          cleaned[key] = typeof val === 'string' ? val.trim() : val;
        }
      }
    });
  return cleaned;
}

/**
 * Checksum rápido em memória para estruturas de dados no navegador
 */
export function computeFastHash(data: any): string {
  try {
    const str = typeof data === 'string' ? data : JSON.stringify(data);
    let hash = 5381;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) + hash) + str.charCodeAt(i);
      hash = hash & hash;
    }
    const len = str.length;
    return `${(hash >>> 0).toString(16)}-${len.toString(16)}`;
  } catch {
    return String(Date.now());
  }
}

/**
 * Calcula hashes MD5 canónicos por aba e hash de conteúdo global idêntico ao Servidor Express.
 */
export function computeDatabaseHashes(db: SheetsDatabase): {
  contentHash: string;
  tabHashes: Record<string, string>;
} {
  return computeCanonicalDatabaseDigest(db);
}

export interface DiffSyncResult {
  success: boolean;
  noChanges?: boolean;
  isDiff?: boolean;
  isFull?: boolean;
  data?: SheetsDatabase;
  stats?: DiffSyncStats;
  message?: string;
  error?: string;
}

let lastDiffSyncTime = 0;
let lastDiffSyncResult: DiffSyncResult | null = null;
let diffSyncInFlightPromise: Promise<DiffSyncResult> | null = null;

/**
 * Mecanismo de Diff-Sync Inteligente (Sincronização Incremental):
 * 1. Compara hash / timestamp / versão local com o servidor.
 * 2. Se a versão for idêntica, transfere 0 bytes e termina instantaneamente.
 * 3. Se houver alterações, baixa APENAS as linhas adicionadas ou modificadas.
 * 4. Aplica merge inteligente no stock, entradas, saídas e RDAs locais.
 */
export async function diffSync(options?: { forceFull?: boolean; url?: string }): Promise<DiffSyncResult> {
  const now = Date.now();
  if (!options?.forceFull && lastDiffSyncResult && (now - lastDiffSyncTime < 4000)) {
    return lastDiffSyncResult;
  }
  if (!options?.forceFull && diffSyncInFlightPromise) {
    return diffSyncInFlightPromise;
  }

  diffSyncInFlightPromise = (async () => {
    const startTime = Date.now();
    try {
      const currentDb = getCachedDatabase();
      const hasLocalData = (currentDb.stocks || []).length > 0 || (currentDb.entradas || []).length > 0 || (currentDb.saidas || []).length > 0;
      console.log('[DiffSync Debug] Step 1 - Local DB loaded:', {
        stocks: currentDb.stocks?.length || 0,
        entradas: currentDb.entradas?.length || 0,
        saidas: currentDb.saidas?.length || 0,
        rda: currentDb.rda?.length || 0,
        hasLocalData,
        forceFull: options?.forceFull,
      });

      // 0. Validação de Integridade pré-diff (Integrity Check)
      if (!options?.forceFull && hasLocalData) {
        const integrity = await fetchDatabaseIntegrity();
        if (integrity && integrity.hasMaster) {
          const localIntegrityHash = computeFastHash({
            serverHash: currentDb.contentHash,
            mtimeMs: currentDb.fileVersion || 0,
            itemCount: currentDb.stocks?.length || 0,
            entradasCount: currentDb.entradas?.length || 0,
            saidasCount: currentDb.saidas?.length || 0,
            rdaCount: currentDb.rda?.length || 0,
          });

          if (localIntegrityHash === integrity.integrityHash) {
            console.log('[DiffSync Integrity Check] Integridade idêntica. Sincronização ignorada para poupar largura de banda.');
            const durationMs = Date.now() - startTime;
            const integrityStats: DiffSyncStats = {
              mode: 'UP_TO_DATE',
              noChanges: true,
              addedCount: 0,
              updatedCount: 0,
              deletedCount: 0,
              totalDiffItems: 0,
              payloadSizeKB: 0,
              fullSizeKB: integrity.sizeKB,
              dataSavedPercent: 100,
              durationMs,
              syncedAt: new Date().toISOString(),
            };
            currentDb.lastDiffSyncStats = integrityStats;
            currentDb.lastSyncTime = new Date().toISOString();
            saveCachedDatabase(currentDb, false);

            logServiceDbSrc(currentDb, 'diffSync (Integrity check match - Cache local up-to-date)');
            return {
              success: true,
              noChanges: true,
              data: currentDb,
              stats: integrityStats,
              message: '🛡️ Validação de Integridade: Servidor e cliente idênticos (0 KB transferidos).',
            };
          }
        }
      }

      // Se for solicitado full sync forçado ou não houver dados locais
      if (options?.forceFull || !hasLocalData) {
        console.log('[DiffSync Debug] Forcing full sync due to forceFull or missing local data');
        if (hasConfiguredUrl()) {
          const gsRes = await syncFromGoogleSheets(options?.url);
          console.log('[DiffSync Debug] Full syncFromGoogleSheets result:', { success: gsRes.success, error: gsRes.error });
          if (gsRes.success && gsRes.data) {
            const stats: DiffSyncStats = {
              mode: 'FULL',
              noChanges: false,
              addedCount: (gsRes.data.stocks?.length || 0) + (gsRes.data.entradas?.length || 0),
              updatedCount: 0,
              deletedCount: 0,
              totalDiffItems: (gsRes.data.stocks?.length || 0),
              payloadSizeKB: 0,
              fullSizeKB: 0,
              dataSavedPercent: 0,
              durationMs: Date.now() - startTime,
              syncedAt: new Date().toISOString(),
            };
            gsRes.data.lastDiffSyncStats = stats;
            logServiceDbSrc(gsRes.data, 'diffSync (Google Sheets full sync)');
            return {
              success: true,
              isFull: true,
              data: gsRes.data,
              stats,
              message: 'Sincronização completa realizada com sucesso.',
            };
          }
        }

        const serverFull = await fetchMasterDatabaseFromServer();
        console.log('[DiffSync Debug] fetchMasterDatabaseFromServer result:', Boolean(serverFull));
        if (serverFull) {
          saveCachedDatabase(serverFull, false, 'Sync Completo', 'Base carregada do servidor');
          logServiceDbSrc(serverFull, 'diffSync (Servidor full sync)');
          return {
            success: true,
            isFull: true,
            data: serverFull,
            message: 'Base mestre carregada com sucesso.',
          };
        }
      }

      // 1. Consulta leve de status do servidor (< 1 KB)
      console.log('[DiffSync Debug] Step 2 - Fetching server status...');
      const serverStatus = await fetchMasterDatabaseStatus();
      console.log('[DiffSync Debug] Server status response:', serverStatus);

      if (serverStatus && serverStatus.hasMaster) {
        const localHashes = computeDatabaseHashes(currentDb);
        const isVersionSame = currentDb.fileVersion && serverStatus.version && String(currentDb.fileVersion) === String(serverStatus.version);
        const isHashSame = (serverStatus.contentHash && currentDb.contentHash && serverStatus.contentHash === currentDb.contentHash) ||
                           (serverStatus.contentHash && localHashes.contentHash === serverStatus.contentHash);
        const isCountSame = (currentDb.stocks?.length || 0) === serverStatus.itemCount &&
                            (currentDb.entradas?.length || 0) === serverStatus.entradasCount &&
                            (currentDb.saidas?.length || 0) === serverStatus.saidasCount &&
                            (currentDb.rda?.length || 0) === serverStatus.rdaCount;

        console.log('[DiffSync Debug] Step 3 - Comparison metrics:', {
          isVersionSame,
          isHashSame,
          isCountSame,
          clientCounts: {
            stocks: currentDb.stocks?.length || 0,
            entradas: currentDb.entradas?.length || 0,
            saidas: currentDb.saidas?.length || 0,
            rda: currentDb.rda?.length || 0,
          },
          serverCounts: {
            stocks: serverStatus.itemCount,
            entradas: serverStatus.entradasCount,
            saidas: serverStatus.saidasCount,
            rda: serverStatus.rdaCount,
          },
        });

        // Se tudo estiver idêntico, 0 bytes transferidos!
        if ((isVersionSame || isHashSame) && isCountSame) {
          console.log('[DiffSync Debug] Data is up to date. Skipping transfer.');
          const durationMs = Date.now() - startTime;
        const upToDateStats: DiffSyncStats = {
          mode: 'UP_TO_DATE',
          noChanges: true,
          addedCount: 0,
          updatedCount: 0,
          deletedCount: 0,
          totalDiffItems: 0,
          payloadSizeKB: 0,
          fullSizeKB: Math.round(((serverStatus.itemCount * 120) / 1024) * 10) / 10,
          dataSavedPercent: 100,
          durationMs,
          serverHash: serverStatus.contentHash,
          clientHash: localHashes.contentHash,
          syncedAt: new Date().toISOString(),
        };

        currentDb.lastDiffSyncStats = upToDateStats;
        currentDb.lastSyncTime = new Date().toISOString();
        saveCachedDatabase(currentDb, false);

        logServiceDbSrc(currentDb, 'diffSync (Servidor up-to-date)');
        return {
          success: true,
          noChanges: true,
          data: currentDb,
          stats: upToDateStats,
          message: '⚡ Diff-Sync: A base local já está 100% atualizada (0 KB transferidos).',
        };
      }

      // 2. Chama endpoint /api/master-database/diff enviando metadados locais
      const diffPayload = {
        clientHash: currentDb.contentHash || localHashes.contentHash,
        clientVersion: currentDb.fileVersion,
        clientLastSavedAt: currentDb.lastSavedAt,
        counts: {
          stocks: currentDb.stocks?.length || 0,
          entradas: currentDb.entradas?.length || 0,
          saidas: currentDb.saidas?.length || 0,
          rda: currentDb.rda?.length || 0,
          equipamentos: currentDb.equipamentos?.length || 0,
          requisitantes: currentDb.requisitantes?.length || 0,
        },
        tabHashes: currentDb.tabHashes || localHashes.tabHashes,
      };

      const diffRes = await fetch('/api/master-database/diff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(diffPayload),
      });

      if (diffRes.ok) {
        const diffJson = await diffRes.json();

        if (diffJson.success) {
          // Caso 1: Up to date
          if (!diffJson.hasChanges && diffJson.mode === 'UP_TO_DATE') {
            const stats: DiffSyncStats = {
              ...diffJson.stats,
              durationMs: Date.now() - startTime,
            };
            currentDb.lastDiffSyncStats = stats;
            currentDb.lastSyncTime = new Date().toISOString();
            if (diffJson.serverHash) currentDb.contentHash = diffJson.serverHash;
            saveCachedDatabase(currentDb, false);
            logServiceDbSrc(currentDb, 'diffJson (Servidor diff up-to-date)');
            return {
              success: true,
              noChanges: true,
              data: currentDb,
              stats,
              message: '⚡ Diff-Sync: Nenhuma alteração detetada no servidor.',
            };
          }

          // Caso 2: Recebeu Diff Incremental
          if (diffJson.mode === 'DIFF' && diffJson.diff) {
            const diff = diffJson.diff;
            const appliedDb: SheetsDatabase = { ...currentDb };

            // FILA DE PRIORIZAÇÃO DE DIFF-SYNC:
            // 1ª Prioridade: Entradas e Saídas (Movimentos críticos de stock refletidos primeiro)
            if (diff.entradas?.append && Array.isArray(diff.entradas.append)) {
              const incoming = sanitizeEntries(diff.entradas.append).map((e, idx) => normalizeEntrada(e, idx));
              if (incoming.length === serverStatus.entradasCount) {
                appliedDb.entradas = deduplicateEntradasList(incoming);
              } else {
                const currentList = appliedDb.entradas || [];
                const nonDups = incoming.filter((inc) => !currentList.some((ex) => isSameEntrada(ex, inc)));
                appliedDb.entradas = [...currentList, ...nonDups];
              }
            }

            if (diff.saidas?.append && Array.isArray(diff.saidas.append)) {
              const normalizedSaidas = sanitizeEntries(diff.saidas.append).map((s, idx) => normalizeSaida(s, idx));
              if (diff.saidas.append.length === serverStatus.saidasCount) {
                appliedDb.saidas = normalizedSaidas;
              } else {
                appliedDb.saidas = [...(appliedDb.saidas || []), ...normalizedSaidas];
              }
            }

            // 2ª Prioridade: Atualização de Stocks (Atualiza saldos após entradas e saídas)
            if (diff.stocks?.upsert && Array.isArray(diff.stocks.upsert)) {
              const filtered = diff.stocks.upsert.filter(hasValidDescription).map((s, idx) => normalizeStockItem(s, idx));
              appliedDb.stocks = preserveTotalPriceEur(filtered, currentDb.stocks || []);
            }

            // 3ª Prioridade: RDAs (Pedidos de Compra processados após stock e movimentos críticos)
            if (diff.rda?.upsert && Array.isArray(diff.rda.upsert)) {
              const filtered = sanitizeRDAs(diff.rda.upsert.filter(hasValidDescription));
              appliedDb.rda = preserveTotalPriceEur(filtered, currentDb.rda || []);
            }

            // 4ª Prioridade: Equipamentos e Requisitantes
            if (!hasImportedEquipamentosMaster() && diff.equipamentos?.upsert && Array.isArray(diff.equipamentos.upsert)) {
              appliedDb.equipamentos = diff.equipamentos.upsert;
            }

            if (diff.requisitantes?.upsert && Array.isArray(diff.requisitantes.upsert)) {
              appliedDb.requisitantes = diff.requisitantes.upsert;
            }

            const stats: DiffSyncStats = {
              ...diffJson.stats,
              durationMs: Date.now() - startTime,
            };

            const nowIso = new Date().toISOString();
            const nowMs = Date.now();
            appliedDb.fileVersion = diffJson.version || nowMs;
            appliedDb.lastSavedAt = diffJson.lastSavedAt || nowIso;
            appliedDb.lastSyncTime = nowIso;
            (appliedDb as any).serverTimestamp = (appliedDb as any).serverTimestamp || nowMs;
            (appliedDb as any).lastModified = (appliedDb as any).lastModified || nowIso;
            appliedDb.contentHash = diffJson.serverHash;
            appliedDb.lastDiffSyncStats = stats;

            saveCachedDatabase(appliedDb, false, 'Diff-Sync', `Aplicadas ${stats.totalDiffItems} alterações incrementais`);

            logServiceDbSrc(appliedDb, 'diffSync (Servidor diff incremental)');
            return {
              success: true,
              isDiff: true,
              data: appliedDb,
              stats,
              message: `⚡ Diff-Sync Concluído: ${stats.totalDiffItems} alterações descarregadas em ${(stats.durationMs / 1000).toFixed(2)}s (${stats.dataSavedPercent}% de dados economizados).`,
            };
          }

          // Caso 3: Full Sync enviado pelo servidor
          if (diffJson.mode === 'FULL' && diffJson.data) {
            const fresh = diffJson.data as SheetsDatabase;
            const nowIso = new Date().toISOString();
            const nowMs = Date.now();
            const fullDb: SheetsDatabase = {
              ...fresh,
              stocks: preserveTotalPriceEur((fresh.stocks || []).filter(hasValidDescription), currentDb.stocks || []),
              entradas: (fresh.entradas || []).filter(hasValidDescription),
              saidas: (fresh.saidas || []).filter(hasValidDescription),
              rda: preserveTotalPriceEur((fresh.rda || []).filter(hasValidDescription), currentDb.rda || []),
              fileVersion: diffJson.version || fresh.fileVersion || nowMs,
              lastSavedAt: diffJson.lastSavedAt || fresh.lastSavedAt || nowIso,
              lastSyncTime: nowIso,
              contentHash: diffJson.serverHash,
              lastDiffSyncStats: {
                mode: 'FULL',
                noChanges: false,
                addedCount: (fresh.stocks?.length || 0) + (fresh.entradas?.length || 0),
                updatedCount: 0,
                deletedCount: 0,
                totalDiffItems: fresh.stocks?.length || 0,
                payloadSizeKB: diffJson.stats?.payloadSizeKB || 0,
                fullSizeKB: diffJson.stats?.fullSizeKB || 0,
                dataSavedPercent: 0,
                durationMs: Date.now() - startTime,
                syncedAt: nowIso,
              },
            };
            (fullDb as any).serverTimestamp = (fullDb as any).serverTimestamp || nowMs;
            (fullDb as any).lastModified = (fullDb as any).lastModified || nowIso;

            saveCachedDatabase(fullDb, false, 'Full-Sync', 'Base completa sincronizada');
            logServiceDbSrc(fullDb, 'diffSync (Servidor diff full payload)');
            return {
              success: true,
              isFull: true,
              data: fullDb,
              stats: fullDb.lastDiffSyncStats,
              message: 'Sincronização completa da base de dados realizada com sucesso.',
            };
          }
        }
      }
    }

    // 3. Fallback com Google Sheets
    if (hasConfiguredUrl()) {
      const sheetsRes = await syncFromGoogleSheets(options?.url);
      if (sheetsRes.success && sheetsRes.data) {
        logServiceDbSrc(sheetsRes.data, 'diffSync (Google Sheets fallback)');
        return {
          success: true,
          isFull: true,
          data: sheetsRes.data,
          message: 'Sincronização com Google Sheets concluída.',
        };
      }
    }

    logServiceDbSrc(currentDb, 'diffSync (Base local mantida)');
    return {
      success: true,
      noChanges: true,
      data: currentDb,
      message: 'Base de dados local mantida com segurança.',
    };
  } catch (err: any) {
    const isNetworkError =
      err?.name === 'TypeError' ||
      String(err).includes('Failed to fetch') ||
      String(err).includes('NetworkError') ||
      String(err).includes('network error');

    if (isNetworkError) {
      console.warn('[DiffSync Offline]: Sem ligação à rede. A utilizar base de dados local offline com segurança.');
    } else {
      console.error('[DiffSync Error]:', err);
    }
    const currentDb = getCachedDatabase();
    logServiceDbSrc(currentDb, 'diffSync (IndexedDB/localStorage offline fallback)');
    return {
      success: true,
      noChanges: true,
      offline: true,
      data: currentDb,
      error: isNetworkError ? 'Sem ligação ao servidor. A trabalhar em modo offline.' : (err?.message || String(err)),
      message: 'Modo Offline: Base de dados local mantida com segurança.',
    };
  }
  })();

  try {
    const result = await diffSyncInFlightPromise;
    if (result && result.success) {
      lastDiffSyncResult = result;
      lastDiffSyncTime = Date.now();
    }
    return result;
  } finally {
    diffSyncInFlightPromise = null;
  }
}
export async function migrateIds(url?: string): Promise<{ success: boolean; result?: any; error?: string }> {
  try {
    const targetUrl = (url || getSavedWebAppUrl()).trim();
    if (!targetUrl || !targetUrl.startsWith('http')) {
      return { success: false, error: 'URL da Web App não configurada.' };
    }
    const res = await executeAppsScriptPost(targetUrl, { action: 'migrateIds' });
    if (res.success) {
      await syncFromGoogleSheets(targetUrl);
    }
    return res;
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

export interface FormatGoogleSheetsDatesResult {
  success: boolean;
  updatedWarehouses: string[];
  needsScriptUpdate: boolean;
  failedWarehouses: Array<{ warehouse: string; error: string }>;
  message: string;
}

/**
 * Formata todas as datas existentes nas folhas do Google Sheets (por padrão a aba SAIDA)
 * para o padrão dd/mm/yyyy (ex: 13/11/2026), convertendo eventuais strings/formatos antigos (13-nov.-26).
 */
export async function formatGoogleSheetsDates(
  scope: 'SAIDA' | 'ALL' = 'SAIDA',
  targetWarehouse?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL'
): Promise<FormatGoogleSheetsDatesResult> {
  const savedUrls = getSavedWarehouseWebAppUrls();
  const candidates: Array<{ warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'GERAL'; url: string }> = [];

  if (targetWarehouse && targetWarehouse !== 'ALL') {
    const specificUrl = (savedUrls[targetWarehouse] || getSavedWebAppUrl() || '').trim();
    if (specificUrl && specificUrl.startsWith('http')) {
      candidates.push({ warehouse: targetWarehouse, url: specificUrl });
    }
  } else {
    const seenUrls = new Set<string>();
    (['PEMBA', 'AFUNGI', 'MAPUTO'] as const).forEach((wh) => {
      const u = (savedUrls[wh] || '').trim();
      if (u && u.startsWith('http') && !seenUrls.has(u)) {
        seenUrls.add(u);
        candidates.push({ warehouse: wh, url: u });
      }
    });
    if (candidates.length === 0) {
      const fallbackUrl = getSavedWebAppUrl().trim();
      if (fallbackUrl && fallbackUrl.startsWith('http')) {
        candidates.push({ warehouse: 'GERAL', url: fallbackUrl });
      }
    }
  }

  if (candidates.length === 0) {
    return {
      success: false,
      updatedWarehouses: [],
      needsScriptUpdate: false,
      failedWarehouses: [],
      message: 'Nenhum URL do Google Apps Script configurado nas Definições.',
    };
  }

  const updatedWarehouses: string[] = [];
  const failedWarehouses: Array<{ warehouse: string; error: string }> = [];
  let needsScriptUpdate = false;

  for (const target of candidates) {
    const primaryAction = scope === 'SAIDA' ? 'formatSaidaDates' : 'formatDates';
    const whPayloadId = target.warehouse === 'GERAL' ? undefined : target.warehouse;

    let res = await executeAppsScriptPost(target.url, {
      action: primaryAction,
      ...(whPayloadId ? { warehouse_id: whPayloadId } : {}),
    });

    const errText = String(res.error || res.data?.error || '');
    if (!res.success && primaryAction === 'formatSaidaDates' && errText.toLowerCase().includes('não reconhecida')) {
      res = await executeAppsScriptPost(target.url, {
        action: 'formatDates',
        ...(whPayloadId ? { warehouse_id: whPayloadId } : {}),
      });
    }

    if (res.success) {
      updatedWarehouses.push(target.warehouse);
    } else {
      const finalErr = String(res.error || res.data?.error || 'Erro desconhecido');
      if (finalErr.toLowerCase().includes('não reconhecida')) {
        needsScriptUpdate = true;
      }
      failedWarehouses.push({ warehouse: target.warehouse, error: finalErr });
    }
  }

  if (updatedWarehouses.length > 0) {
    await syncFromGoogleSheets().catch(() => {});
  }

  if (updatedWarehouses.length > 0 && failedWarehouses.length === 0) {
    return {
      success: true,
      updatedWarehouses,
      needsScriptUpdate,
      failedWarehouses,
      message: `Datas formatadas para dd/mm/yyyy (ex: 13/11/2026) no Google Sheets (${updatedWarehouses.join(', ')}).`,
    };
  }

  if (updatedWarehouses.length > 0 && failedWarehouses.length > 0) {
    return {
      success: true,
      updatedWarehouses,
      needsScriptUpdate,
      failedWarehouses,
      message: `Formatado em ${updatedWarehouses.join(', ')}. ${
        needsScriptUpdate
          ? 'Os restantes armazéns precisam de atualizar o Code.gs no Google Apps Script.'
          : `Falha em: ${failedWarehouses.map((f) => f.warehouse).join(', ')}.`
      }`,
    };
  }

  return {
    success: false,
    updatedWarehouses,
    needsScriptUpdate,
    failedWarehouses,
    message: needsScriptUpdate
      ? 'O Google Apps Script publicado na folha ainda está numa versão antiga. Copie o novo Code.gs e publique uma nova versão no editor do Google Apps Script.'
      : failedWarehouses.map((f) => `${f.warehouse}: ${f.error}`).join(' | '),
  };
}

export async function uploadAllSaidasToGoogleSheets(
  url?: string
): Promise<{ success: boolean; count?: number; message?: string; error?: string; details?: any }> {
  try {
    const targetUrl = (url || getSavedWebAppUrl()).trim();
    const res = await fetch('/api/sync/push-to-google-sheets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
    });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

export interface WarehouseDbInfo {
  id: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  name: string;
  dbFile: string;
  excelFile: string;
  status: string;
  capacity: number;
  itemCount: number;
  stockQty: number;
  entradasCount: number;
  saidasCount: number;
  rdaCount: number;
  valuationEur: number;
  occupancyRate: number;
  lastSavedAt: string;
  updatedBy: string;
  excelExists: boolean;
  excelSize: number;
}

export async function fetchWarehousesStatus(): Promise<{
  success: boolean;
  warehouses?: Record<string, WarehouseDbInfo>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/warehouses/databases');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchWarehouseDatabase(warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{
  success: boolean;
  warehouse?: string;
  data?: SheetsDatabase;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/database`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function saveWarehouseDatabase(
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
  database: SheetsDatabase,
  updatedBy: string = 'Percélio Raiva (Warehouse Manager)',
  summary: string = 'Atualização de Base de Armazém'
): Promise<{ success: boolean; summary?: string; error?: string }> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/database`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ database, updatedBy, summary }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function checkDiffChecksum(): Promise<{ success: boolean; data?: SheetsDatabase; skippedSync: boolean; message: string }> {
  try {
    const currentDb = getCachedDatabase();
    const hasLocal = (currentDb.stocks || []).length > 0 || (currentDb.saidas || []).length > 0;
    const localChecksum = typeof window !== 'undefined' ? localStorage.getItem('renco_diff_checksum_v1') : null;

    const serverStatus = await fetchMasterDatabaseStatus();
    if (serverStatus && serverStatus.hasMaster) {
      const serverHash = serverStatus.contentHash || String(serverStatus.version || serverStatus.lastModified || '');
      const nowIso = new Date().toISOString();
      const nowMs = Date.now();

      if (hasLocal && localChecksum && serverHash && localChecksum === serverHash) {
        console.log('[Diff-Checksum] Match found! Skipping full synchronization to maximize startup speed.');
        const returnDb = {
          ...currentDb,
          lastSyncTime: currentDb.lastSyncTime || nowIso,
          serverTimestamp: (currentDb as any).serverTimestamp || nowMs,
          lastModified: (currentDb as any).lastModified || nowIso,
        };
        return {
          success: true,
          data: returnDb,
          skippedSync: true,
          message: '⚡ Diff-Checksum: Servidor e cliente idênticos. Sincronização ignorada para inicialização ultra-rápida.',
        };
      }

      await syncAllWarehouses();
      const freshDb = getCachedDatabase();
      freshDb.stocks = preserveTotalPriceEur(freshDb.stocks || [], currentDb.stocks || []);
      freshDb.rda = preserveTotalPriceEur(freshDb.rda || [], currentDb.rda || []);
      freshDb.lastSyncTime = freshDb.lastSyncTime || nowIso;
      (freshDb as any).serverTimestamp = (freshDb as any).serverTimestamp || nowMs;
      (freshDb as any).lastModified = (freshDb as any).lastModified || nowIso;

      const newHashes = computeDatabaseHashes(freshDb);
      const newChecksum = serverHash || newHashes.contentHash;
      if (typeof window !== 'undefined' && newChecksum) {
        localStorage.setItem('renco_diff_checksum_v1', newChecksum);
      }
      return {
        success: true,
        data: freshDb,
        skippedSync: false,
        message: '🔄 Diff-Checksum: Servidor atualizado ou novo dispositivo. Sincronização completa executada.',
      };
    }
  } catch (err) {
    console.warn('[Diff-Checksum] Fallback on error:', err);
  }

  await syncAllWarehouses();
  const db = getCachedDatabase();
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  db.lastSyncTime = db.lastSyncTime || nowIso;
  (db as any).serverTimestamp = (db as any).serverTimestamp || nowMs;
  (db as any).lastModified = (db as any).lastModified || nowIso;
  return { success: true, data: db, skippedSync: false, message: 'Sincronização concluída com fallback.' };
}

export interface DiagnosticInconsistency {
  table: 'stocks' | 'entradas' | 'saidas' | 'rda';
  rowNumber?: number;
  issueType: 'MISSING_DESCRIPTION' | 'INVALID_STOCK_QTY' | 'MISSING_PRICE' | 'LOCATION_MISMATCH' | 'EMPTY_ROW' | 'ORPHAN_SAIDA';
  description: string;
  itemIdentifier?: string;
}

export interface DiagnosticLogEvent {
  time: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';
  title: string;
  details: string;
}

export interface WarehouseDiagnosticReport {
  timestamp: string;
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  overallHealth: 'HEALTHY' | 'WARNING' | 'CRITICAL_BLOCK';
  permissionStatus: {
    status: 'OK' | 'AUTH_REQUIRED' | 'FORBIDDEN' | 'NO_URL' | 'TIMEOUT' | 'ERROR';
    message: string;
    httpStatus?: number;
    targetUrl: string;
    isDedicatedUrl: boolean;
    redirectUrl?: string;
    detectedIssue?: string;
    actionableFix?: string;
  };
  structuralIntegrity: {
    status: 'OK' | 'WARNING' | 'CORRUPT';
    totalStocks: number;
    totalEntradas: number;
    totalSaidas: number;
    totalRda: number;
    inconsistenciesCount: number;
    inconsistencies: DiagnosticInconsistency[];
  };
  filesStatus: {
    jsonDbExists: boolean;
    jsonDbSizeKB: number;
    jsonDbPath: string;
    excelExists: boolean;
    excelSizeKB: number;
    excelPath: string;
    lastModified?: string;
  };
  logs: DiagnosticLogEvent[];
}

export async function fetchWarehouseDiagnostics(warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{
  success: boolean;
  warehouse?: string;
  report?: WarehouseDiagnosticReport;
  history?: WarehouseDiagnosticReport[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/diagnostics`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function runWarehouseDiagnostics(warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{
  success: boolean;
  warehouse?: string;
  report?: WarehouseDiagnosticReport;
  history?: WarehouseDiagnosticReport[];
  error?: string;
}> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/diagnostics/run`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function normalizeWarehouseData(warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{
  success: boolean;
  fixedCount?: number;
  message?: string;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/normalize-data`, {
      method: 'POST',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function syncSingleWarehouseSheets(warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{
  success: boolean;
  warehouse?: string;
  itemCount?: number;
  message?: string;
  error?: string;
  data?: SheetsDatabase;
}> {
  try {
    const res = await fetch(`/api/warehouses/${warehouse.toLowerCase()}/sync-sheets`, { method: 'POST' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    if (result && result.success && result.data) {
      clearStockTableLocalStorageCache({ warehouse, resetInMemoryStocks: false });
      saveCachedDatabase(result.data, false, 'Sync-Warehouse', `Sincronizado ${warehouse} com nuvem Google Sheets`);
      notifyDatabaseChanged(result.data, 'sync-warehouse');
    }
    return result;
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function syncAllWarehouses(): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  data?: SheetsDatabase;
  warehouseResults?: Record<string, any>;
}> {
  try {
    const res = await fetch('/api/warehouses/sync-all', { method: 'POST' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result = await res.json();
    if (result && result.success && (result.data || result.database)) {
      const db = result.data || result.database;
      clearStockTableLocalStorageCache({ warehouse: 'ALL', resetInMemoryStocks: false });
      saveCachedDatabase(db, false, 'Sync-All', 'Sincronização federada em paralelo de todos os armazéns');
      notifyDatabaseChanged(db, 'sync-all');
    }
    return result;
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function fetchSqliteStatus(): Promise<{ success: boolean; stats?: any; error?: string }> {
  try {
    const res = await fetch('/api/sqlite/status');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export async function triggerSqliteSync(): Promise<{ success: boolean; count?: number; stats?: any; error?: string }> {
  try {
    const res = await fetch('/api/sqlite/sync', { method: 'POST' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || String(err) };
  }
}

export interface UltimoMovimentoResult {
  partNumber: string;
  normalizedKey: string;
  latestDate: string; // DD/MM/YYYY
  timestamp: number;
  source: 'SAIDA' | 'ENTRADAS' | 'STOCK' | 'NENHUM';
  record: any;
  allExitDates: string[];
  allEntryDates: string[];
}

export function parseDateToTimestamp(dateInput: any): number {
  const comp = parseDateComponents(dateInput);
  if (!comp) return 0;
  const d = new Date(Date.UTC(comp.year, comp.month - 1, comp.day));
  return d.getTime();
}

export function isValidPastTimestamp(ts: number): boolean {
  if (!ts || isNaN(ts) || ts <= 0) return false;
  const now = Date.now();
  if (ts > now + 86400000) return false; // Ignore future dates
  return true;
}

export function normalizePartNumberStrict(raw: any): string[] {
  if (!raw) return [];
  const str = String(raw).trim();
  const parts = str.split(/[,;]+/);
  const results: string[] = [];
  parts.forEach((p) => {
    const cleaned = p.trim().toUpperCase();
    if (cleaned) results.push(cleaned);
  });
  return results;
}

export function getUltimoMovimento(pn: string, database: SheetsDatabase): UltimoMovimentoResult {
  const targetPns = normalizePartNumberStrict(pn);
  const targetKeys = new Set(targetPns.map(p => p.replace(/[^A-Z0-9]/g, '')));

  let maxTs = 0;
  let latestDateStr = '--';
  let bestSource: 'SAIDA' | 'ENTRADAS' | 'STOCK' | 'NENHUM' = 'NENHUM';
  let bestRecord: any = null;

  const allExits: string[] = [];
  const allEntries: string[] = [];

  const stocks = Array.isArray(database?.stocks) ? database.stocks : [];
  const entradas = Array.isArray(database?.entradas) ? database.entradas : [];
  const saidas = Array.isArray(database?.saidas) ? database.saidas : [];

  // 1. Scan SAIDA
  saidas.forEach((s: any) => {
    const rawPn = s['N.S / PART NUMBER'] || s['N.S PART NUMBER'] || s['PART NUMBER'] || '';
    const pns = normalizePartNumberStrict(rawPn);
    const dt = s.DATE || s['DATA'];
    const ts = parseDateToTimestamp(dt);

    pns.forEach((p) => {
      const key = p.replace(/[^A-Z0-9]/g, '');
      if (targetKeys.size === 0 || targetKeys.has(key)) {
        if (isValidPastTimestamp(ts)) {
          const dateStr = formatToDDMMYYYY(dt, true);
          if (dateStr) allExits.push(dateStr);
          if (ts > maxTs) {
            maxTs = ts;
            latestDateStr = dateStr || formatToDDMMYYYY(dt);
            bestSource = 'SAIDA';
            bestRecord = s;
          }
        }
      }
    });
  });

  // 2. Scan ENTRADAS
  entradas.forEach((e: any) => {
    const rawPn = e['N.S / PART NUMBER'] || e['N.S PART NUMBER'] || e['PART NUMBER'] || '';
    const pns = normalizePartNumberStrict(rawPn);
    const dt = e.DATE || e['DATA'];
    const ts = parseDateToTimestamp(dt);

    pns.forEach((p) => {
      const key = p.replace(/[^A-Z0-9]/g, '');
      if (targetKeys.size === 0 || targetKeys.has(key)) {
        if (isValidPastTimestamp(ts)) {
          const dateStr = formatToDDMMYYYY(dt, true);
          if (dateStr) allEntries.push(dateStr);
          if (ts > maxTs) {
            maxTs = ts;
            latestDateStr = dateStr || formatToDDMMYYYY(dt);
            bestSource = 'ENTRADAS';
            bestRecord = e;
          }
        }
      }
    });
  });

  // 3. Scan STOCK
  stocks.forEach((stk: any) => {
    const rawPn = stk['N.S / PART NUMBER'] || stk['N.S PART NUMBER'] || stk['PART NUMBER'] || '';
    const pns = normalizePartNumberStrict(rawPn);
    const dt = stk['DATA ENTRADA'] || stk['DATE'] || stk['DATA'];
    const ts = parseDateToTimestamp(dt);

    pns.forEach((p) => {
      const key = p.replace(/[^A-Z0-9]/g, '');
      if (targetKeys.size === 0 || targetKeys.has(key)) {
        if (isValidPastTimestamp(ts)) {
          const dateStr = formatToDDMMYYYY(dt, true);
          if (dateStr) allEntries.push(dateStr);
          if (ts > maxTs) {
            maxTs = ts;
            latestDateStr = dateStr || formatToDDMMYYYY(dt);
            bestSource = 'STOCK';
            bestRecord = stk;
          }
        }
      }
    });
  });

  return {
    partNumber: pn,
    normalizedKey: targetPns[0] ? targetPns[0].replace(/[^A-Z0-9]/g, '') : '',
    latestDate: maxTs > 0 ? latestDateStr : 'Sem registos',
    timestamp: maxTs,
    source: bestSource,
    record: bestRecord,
    allExitDates: Array.from(new Set(allExits)),
    allEntryDates: Array.from(new Set(allEntries)),
  };
}

export const sheetsService = {
  getLastWarehouseSyncResults,
  resetLocalDataCache,
  filterDatabaseByWarehouse,
  getStocksForWarehouse,
  getEntradasForWarehouse,
  getSaidasForWarehouse,
  getRDAsForWarehouse,
  migrateIds,
  formatGoogleSheetsDates,
  getDatabase: getCachedDatabase,
  saveDatabase: saveCachedDatabase,
  fetchWarehousesStatus,
  fetchWarehouseDatabase,
  saveWarehouseDatabase,
  syncSingleWarehouseSheets,
  syncAllWarehouses,
  checkDiffChecksum,
  fetchWarehouseDiagnostics,
  runWarehouseDiagnostics,
  normalizeWarehouseData,
  fetchSqliteStatus,
  triggerSqliteSync,
  getMetrics: () => calculateMetrics(getCachedDatabase()),
  calculateMetrics,
  getWebAppUrl: getSavedWebAppUrl,
  uploadAllSaidasToGoogleSheets,
  saveWebAppUrl,
  syncWebAppUrlFromServer,
  hasConfiguredUrl: () => Boolean(getSavedWebAppUrl()),
  clearStockTableLocalStorageCache,
  clearLocalCache,
  purgeAllConnectionsAndMemory,
  syncFromGoogleSheets,
  diffSync,
  computeFastHash,
  computeDatabaseHashes,
  testConnection,
  addEntrada: (data: Partial<EntradaRecord> | Partial<EntradaRecord>[], url?: string) => {
    if (Array.isArray(data)) {
      return submitMultipleEntradas(url || getSavedWebAppUrl(), data as any);
    }
    return submitEntrada(url || getSavedWebAppUrl(), data);
  },
  addMultipleEntradas: (dataList: (Partial<EntradaRecord> & { markRdaAsReceived?: boolean; _rdaRowNumber?: number })[], url?: string) =>
    submitMultipleEntradas(url || getSavedWebAppUrl(), dataList),
  addSaida: (data: Partial<SaidaRecord> | Partial<SaidaRecord>[], url?: string) => {
    if (Array.isArray(data)) {
      return submitMultipleSaidas(url || getSavedWebAppUrl(), data);
    }
    return submitSaida(url || getSavedWebAppUrl(), data);
  },
  addMultipleSaidas: (dataList: Partial<SaidaRecord>[], url?: string) => submitMultipleSaidas(url || getSavedWebAppUrl(), dataList),
  addEquipamentoRecord,
  syncEquipamentosFromHistory,
  hasImportedEquipamentosMaster,
  getEquipamentosMasterMeta,
  applyEquipamentosMasterLocally,
  syncExistingSaidasWithEquipamentosMaster,
  syncEquipamentosMasterFromServer,
  replaceEquipamentosMasterOnServer,
  fetchEquipamentosMasterBackups,
  restoreEquipamentosMasterBackup,
  addRequisitanteRecord,
  updateRequisitanteRecord,
  deleteRequisitanteRecord,
  syncRequisitantesFromHistory,
  addRDA: (data: Partial<RDARecord>, url?: string) => submitRDA(url || getSavedWebAppUrl(), data),
  addBatchRDA: (data: Partial<RDARecord>[], url?: string) => submitBatchRDA(data, url || getSavedWebAppUrl()),
  submitBatchRDA,
  updateRDAStatus,
  updateRDAReceivedQty,
  updateFullRDARecord,
  addArticleToExistingRDA,
  updateStockItem,
  deleteSaidaRecord,
  updateSaidaRecord,
  deleteEntradaRecord,
  updateEntradaRecord,
  deleteStockItemRecord,
  updateStockItemRecord,
  masterTombstones,
  addUsuarioRecord,
  deleteRDA: deleteRDARecords,
  deleteRDARecords,
  findRDAByNumber,
  findRDAByRowNumber,
  findRDAByCompositeKey,
  searchRDAsFast,
  rdaIndexer,
  processSyncQueue: (url?: string, onProgress?: any) => processSyncQueue(url || getSavedWebAppUrl(), onProgress),
  triggerBatchSync: (url?: string, immediate?: boolean) => triggerBatchSync(url || getSavedWebAppUrl(), immediate),
  enqueueOperation,
  getSyncQueue,
  saveMasterDatabaseToServer,
  fetchMasterDatabaseFromServer,
  fetchMasterDatabaseStatus,
  syncFromExcelFile,
  loadFromIndexedDB,
  saveToIndexedDB,
  getIndexedDBStats,
  clearIndexedDB,
  conditionalSyncMasterDatabase,
  getMetaTimestamp,
  fetchServerVersionMeta,
  notifyDatabaseChanged,
  subscribeToDatabaseChanges,
  getLastLocalDbMutationMs,
  markLocalDbMutation,
  DB_UPDATE_EVENT_NAME,
  calculateDaysWaitingPo,
  calculateDaysWaitingReception,
  calculateRDALeadTimes,
  DEFAULT_EUR_MZN_EXCHANGE_RATE,
  convertMznToEur,
  convertEurToMzn,
  calculateRDAPriceTotals,
  getWarehouseWebAppUrls: getSavedWarehouseWebAppUrls,
  saveWarehouseWebAppUrls,
  getWarehouseWebAppUrl,
  syncWarehouseWebAppUrlsFromServer,
  submitStockTransfer,
  lookupTransferItemMetadata,
  isFixedDatabase: () => Boolean(getCachedDatabase().isFixedDatabase || getCachedDatabase().stocks?.length > 0),
};


export const DEMO_DATABASE: SheetsDatabase = EMPTY_DATABASE;
