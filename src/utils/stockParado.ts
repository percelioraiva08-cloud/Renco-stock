import {
  EntradaRecord,
  RDARecord,
  SaidaRecord,
  SheetsDatabase,
  StockItem,
  UserRole,
} from '../types';
import { formatUnitaryRDANumber, parseDateFlexible } from './rdaUtils';
import { getTotalEur, parseEuNumber, sumTotalEur } from './stockValues';
import { determineRecordWarehouse, WarehouseId } from './warehouseUtils';

/**
 * Limites editáveis para classificação de Stock Parado (em dias)
 */
export const STOCK_PARADO_LIMITS = {
  ATENCAO_MIN: 90,   // 90–179 dias = ATENÇÃO
  PARADO_MIN: 180,   // 180–364 dias = PARADO
  CRITICO_MIN: 365,  // >= 365 dias = CRÍTICO
} as const;

export type StockParadoEstado = 'ATENCAO' | 'PARADO' | 'CRITICO' | 'SEM_SAIDAS';
export type StockParadoOrigem = 'RDA' | 'INVENTARIO' | 'AVULSA' | 'TRANSFERENCIA';

export const STOCK_PARADO_ESTADO_LABELS: Record<StockParadoEstado, string> = {
  ATENCAO: 'Atenção',
  PARADO: 'Parado',
  CRITICO: 'Crítico',
  SEM_SAIDAS: 'Sem saídas',
};

export const STOCK_PARADO_ORIGEM_LABELS: Record<StockParadoOrigem, string> = {
  RDA: 'RDA',
  INVENTARIO: 'Inventário',
  AVULSA: 'Avulsa',
  TRANSFERENCIA: 'Transferência',
};

export interface StockParadoMovementHistoryItem {
  id: string;
  tipo: 'ENTRADA' | 'SAIDA';
  dataStr: string;
  timestamp: number | null;
  dataValida: boolean;
  quantidade: number;
  unidade: string;
  origemOuTipo: string;
  rdaNo: string;
  requisitante: string;
  ignoradaNoCalculo: boolean;
  motivoIgnorada?: string;
}

export interface StockParadoItem {
  id: string;
  armazem: WarehouseId;
  partNumber: string;
  partNumberRaw: string;
  semPn: boolean;
  key: string;
  descricao: string;
  categoria: string;
  localizacao: string;
  quantidade: number;
  unidade: string;
  precoUnitarioEur: number | null;
  valorTotalEur: number;
  semValorEur: boolean;
  dataUltimaSaida: string;
  ultimaSaidaTs: number | null;
  nuncaSaiu: boolean;
  dataUltimaEntrada: string;
  ultimaEntradaTs: number | null;
  diasParados: number | null;
  origem: StockParadoOrigem;
  quantidadeEntradas: number;
  rdaNumbers: string[];
  rdaDisplay: string;
  estado: StockParadoEstado;
  historico: StockParadoMovementHistoryItem[];
}

export interface StockParadoQualityReport {
  itensSemPn: {
    armazem: WarehouseId;
    descricao: string;
    localizacao: string;
    stock: number;
  }[];
  entradasSemData: {
    armazem: WarehouseId;
    pn: string;
    descricao: string;
    dataOriginal: string;
    motivo: string;
  }[];
  saidasSemPn: {
    armazem: WarehouseId;
    descricao: string;
    data: string;
    tipoOperacao: string;
  }[];
  pnRepetidos: {
    armazem: WarehouseId;
    partNumber: string;
    ocorrencias: number;
    descricoes: string[];
  }[];
}

export interface StockParadoResult {
  items: StockParadoItem[];
  qualidade: StockParadoQualityReport;
  totalStockValorEurPorArmazem: Record<WarehouseId | 'ALL', number>;
  totalLinhasStockPositivo: number;
  linhasStockPositivoSemValor: number;
}

export interface CalcularStockParadoOptions {
  referenceDate?: Date;
  includeRecentWithoutExit?: boolean;
  limits?: {
    ATENCAO_MIN: number;
    PARADO_MIN: number;
    CRITICO_MIN: number;
  };
}

const EMPTY_PN_VALUES = new Set([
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
  'S/N',
]);

/**
 * Normaliza Part Number: trim, maiúsculas e remoção de espaços duplicados.
 * Retorna '' se vazio ou placeholder inválido.
 */
export function normalizePartNumber(raw: any): string {
  if (raw === undefined || raw === null) return '';
  const cleaned = String(raw).trim().toUpperCase().replace(/\s+/g, ' ');
  if (EMPTY_PN_VALUES.has(cleaned)) return '';
  return cleaned;
}

/**
 * Normaliza texto livre (descrição) para chave alternativa quando não há PN.
 */
export function normalizeTextKey(raw: any): string {
  if (raw === undefined || raw === null) return '';
  return String(raw).trim().toUpperCase().replace(/\s+/g, ' ');
}

function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function formatDatePt(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function toDayStartMs(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function parseRawNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val).trim().replace(/\s/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function extractStockQuantity(row: any): number {
  const raw =
    row?.['STOCK'] ??
    row?.['STOCK FÍSICO'] ??
    row?.['STOCK FISICO'] ??
    row?.['QTD'] ??
    row?.['QUANTIDADE'] ??
    row?.['SALDO'] ??
    row?.['stock'];
  return parseRawNumber(raw);
}

function extractRawPn(row: any): string {
  return String(
    row?.['N.S / PART NUMBER'] ??
      row?.['N.S PART NUMBER'] ??
      row?.['PART NUMBER'] ??
      row?.['N/S'] ??
      ''
  ).trim();
}

function extractRawDescription(row: any): string {
  return String(
    row?.['DESCRIPTION / SHORT TEXT'] ??
      row?.['DESCRIPTION'] ??
      row?.['DESCRICAO'] ??
      row?.['DESCRIÇÃO'] ??
      ''
  ).trim();
}

function extractRawRda(row: any): string {
  return String(
    row?.['Nº RDA'] ??
      row?.['RDA Nº'] ??
      row?.['RDA NR'] ??
      row?.['RDA'] ??
      row?.['NR RDA'] ??
      ''
  ).trim();
}

/**
 * Analisa data via parseDateFlexible (rdaUtils.ts) validando:
 * - overflow de calendário (ex.: 32/13/2025 ou 31/02/2025)
 * - datas no futuro (> hoje)
 * - datas inválidas ou vazias
 */
export function parseValidPastDate(
  rawDate: any,
  todayEndMs: number
): { date: Date | null; timestamp: number | null; reason?: string } {
  if (rawDate === undefined || rawDate === null) {
    return { date: null, timestamp: null, reason: 'Data ausente' };
  }
  const str = String(rawDate).trim();
  if (!str || str === '-' || str === '--' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') {
    return { date: null, timestamp: null, reason: 'Data ausente' };
  }

  const parsed = parseDateFlexible(rawDate);
  if (!parsed || isNaN(parsed.getTime())) {
    return { date: null, timestamp: null, reason: 'Formato de data inválido' };
  }

  // Verificar overflow de calendário em strings dd/mm/yyyy ou yyyy-mm-dd
  if (typeof rawDate === 'string') {
    const dmY = str.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (dmY) {
      const day = Number(dmY[1]);
      const month = Number(dmY[2]);
      const year = Number(dmY[3]);
      if (
        month < 1 ||
        month > 12 ||
        day < 1 ||
        day > 31 ||
        parsed.getDate() !== day ||
        parsed.getMonth() !== month - 1 ||
        parsed.getFullYear() !== year
      ) {
        return { date: null, timestamp: null, reason: 'Data inexistente no calendário' };
      }
    } else {
      const ymD = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
      if (ymD) {
        const year = Number(ymD[1]);
        const month = Number(ymD[2]);
        const day = Number(ymD[3]);
        if (
          month < 1 ||
          month > 12 ||
          day < 1 ||
          day > 31 ||
          parsed.getDate() !== day ||
          parsed.getMonth() !== month - 1 ||
          parsed.getFullYear() !== year
        ) {
          return { date: null, timestamp: null, reason: 'Data inexistente no calendário' };
        }
      }
    }
  }

  const ts = parsed.getTime();
  if (parsed.getFullYear() < 2000) {
    return { date: null, timestamp: null, reason: 'Ano anterior a 2000 inválido' };
  }
  if (ts > todayEndMs) {
    return { date: null, timestamp: null, reason: 'Data no futuro ignorada' };
  }

  return { date: parsed, timestamp: ts };
}

/**
 * Verifica se a saída é de um tipo não-consumo que deve ser ignorado no cálculo
 * (TRANSFER*, AJUSTE, INVENTÁRIO).
 */
export function isIgnoredSaidaOperation(typeOpRaw: any): boolean {
  const op = stripAccents(String(typeOpRaw || '').toUpperCase().trim());
  if (!op) return false;
  return (
    op.startsWith('TRANSFER') ||
    op.includes('TRANSFER') ||
    op.includes('AJUSTE') ||
    op.includes('INVENTARIO')
  );
}

function classifyEntradaOrigin(
  entry: EntradaRecord,
  rdaSet: Set<string>
): { origem: StockParadoOrigem; validRdaNo: string | null } {
  const op = stripAccents(String(entry?.['TYPE OPERATION'] || '').toUpperCase().trim());
  const rawRda = extractRawRda(entry);
  const unitRda = formatUnitaryRDANumber(rawRda).normalized;
  const rawRdaUpper = rawRda.toUpperCase().replace(/\s+/g, ' ');
  const hasValidRdaInSheet =
    (unitRda !== '' && rdaSet.has(unitRda)) ||
    (rawRdaUpper !== '' && rdaSet.has(rawRdaUpper));

  const validRdaNo = hasValidRdaInSheet ? unitRda || rawRdaUpper : null;

  if (op.includes('INVENTARIO')) {
    return { origem: 'INVENTARIO', validRdaNo };
  }
  if (op.includes('TRANSFER')) {
    return { origem: 'TRANSFERENCIA', validRdaNo };
  }
  if (hasValidRdaInSheet) {
    return { origem: 'RDA', validRdaNo };
  }
  // Sem RDA válida ou TYPE OPERATION = "ENTRADA DE MATERIAL"
  return { origem: 'AVULSA', validRdaNo: null };
}

interface IndexedEntradaBucket {
  count: number;
  latestValidTs: number | null;
  earliestOrderKey: number;
  firstEntradaTs: number | null;
  firstEntradaIndex: number;
  firstOrigem: StockParadoOrigem;
  rdaNumbers: Set<string>;
  history: StockParadoMovementHistoryItem[];
}

interface IndexedSaidaBucket {
  latestValidConsumptionTs: number | null;
  history: StockParadoMovementHistoryItem[];
}

/**
 * Verifica se o perfil do utilizador pode visualizar preços/valores em Euro (€).
 * Apenas ADMIN e MANAGER têm acesso.
 */
export function canUserViewEuroValues(userRole?: UserRole | string): boolean {
  const role = String(userRole || '').toUpperCase().trim();
  return role === 'ADMIN' || role === 'MANAGER';
}

/**
 * Função única e otimizada (Maps O(N), sem loops aninhados) para calcular
 * a lista completa de Stock Parado e o painel de Qualidade dos Dados.
 */
export function calcularStockParado(
  database: SheetsDatabase,
  options: CalcularStockParadoOptions = {}
): StockParadoResult {
  const refDate = options.referenceDate ? new Date(options.referenceDate) : new Date();
  const todayStartMs = toDayStartMs(refDate);
  const todayEndMs = todayStartMs + 86400000 - 1;
  const limits = options.limits || STOCK_PARADO_LIMITS;
  const includeRecentWithoutExit = Boolean(options.includeRecentWithoutExit);

  const stocks: StockItem[] = Array.isArray(database?.stocks) ? database.stocks : [];
  const entradas: EntradaRecord[] = Array.isArray(database?.entradas) ? database.entradas : [];
  const saidas: SaidaRecord[] = Array.isArray(database?.saidas) ? database.saidas : [];
  const rdas: RDARecord[] = Array.isArray(database?.rda) ? database.rda : [];

  const qualidade: StockParadoQualityReport = {
    itensSemPn: [],
    entradasSemData: [],
    saidasSemPn: [],
    pnRepetidos: [],
  };

  // 1. Indexar Nºs de RDA válidos (O(R))
  const rdaSet = new Set<string>();
  for (let i = 0; i < rdas.length; i++) {
    const rawRda = extractRawRda(rdas[i]);
    if (!rawRda) continue;
    const { normalized } = formatUnitaryRDANumber(rawRda);
    if (normalized) rdaSet.add(normalized);
    const upper = rawRda.toUpperCase().replace(/\s+/g, ' ');
    if (upper && !EMPTY_PN_VALUES.has(upper)) rdaSet.add(upper);
  }

  // 2. Indexar ENTRADAS num Map por (armazem + PN/Descrição) (O(E))
  const entradasMap = new Map<string, IndexedEntradaBucket>();
  for (let i = 0; i < entradas.length; i++) {
    const ent = entradas[i];
    if (!ent || String((ent as any)._deleted) === 'true') continue;

    const wh = determineRecordWarehouse(ent, 'PEMBA');
    const rawPn = extractRawPn(ent);
    const pnNorm = normalizePartNumber(rawPn);
    const descRaw = extractRawDescription(ent);
    const descNorm = normalizeTextKey(descRaw);

    const rawDateVal =
      ent['DATE'] ?? ent['DATA RECEPÇÃO'] ?? ent['RECEPTION DATE'] ?? (ent as any)['DATA'];
    const parsedDate = parseValidPastDate(rawDateVal, todayEndMs);

    if (!parsedDate.timestamp) {
      qualidade.entradasSemData.push({
        armazem: wh,
        pn: pnNorm || 'SEM PN',
        descricao: descRaw || 'Sem descrição',
        dataOriginal: String(rawDateVal ?? '').trim() || '(vazia)',
        motivo: parsedDate.reason || 'Data inválida',
      });
    }

    const key = pnNorm
      ? `${wh}::PN:${pnNorm}`
      : descNorm
      ? `${wh}::DESC:${descNorm}`
      : '';
    if (!key) continue;

    const { origem, validRdaNo } = classifyEntradaOrigin(ent, rdaSet);
    const ts = parsedDate.timestamp;
    const qty = parseRawNumber(ent['QTD'] ?? (ent as any)['QUANTIDADE']);
    const unit = String(ent['UN. M'] || (ent as any)['UN'] || 'UN').trim();
    const requestor = String(ent['REQUESTOR'] || (ent as any)['SUPPLIER'] || '—').trim();

    let bucket = entradasMap.get(key);
    if (!bucket) {
      bucket = {
        count: 0,
        latestValidTs: null,
        earliestOrderKey: ts ?? Number.MAX_SAFE_INTEGER,
        firstEntradaTs: ts,
        firstEntradaIndex: i,
        firstOrigem: origem,
        rdaNumbers: new Set<string>(),
        history: [],
      };
      entradasMap.set(key, bucket);
    }

    bucket.count += 1;
    if (validRdaNo) {
      bucket.rdaNumbers.add(validRdaNo);
    }

    if (ts !== null) {
      if (bucket.latestValidTs === null || ts > bucket.latestValidTs) {
        bucket.latestValidTs = ts;
      }
      // Determinar primeira entrada cronologicamente (com desempate por índice)
      const shouldReplaceFirst =
        bucket.firstEntradaTs === null ||
        ts < bucket.firstEntradaTs ||
        (ts === bucket.firstEntradaTs && i < bucket.firstEntradaIndex);
      if (shouldReplaceFirst) {
        bucket.firstEntradaTs = ts;
        bucket.firstEntradaIndex = i;
        bucket.firstOrigem = origem;
      }
    }

    bucket.history.push({
      id: String(ent._id || `ent-${i}`),
      tipo: 'ENTRADA',
      dataStr: ts ? formatDatePt(ts) : `Inválida (${String(rawDateVal ?? '—')})`,
      timestamp: ts,
      dataValida: ts !== null,
      quantidade: qty,
      unidade: unit,
      origemOuTipo: `${STOCK_PARADO_ORIGEM_LABELS[origem]}${ent['TYPE OPERATION'] ? ` (${ent['TYPE OPERATION']})` : ''}`,
      rdaNo: validRdaNo || extractRawRda(ent) || '—',
      requisitante: requestor,
      ignoradaNoCalculo: ts === null,
      motivoIgnorada: ts === null ? parsedDate.reason : undefined,
    });
  }

  // 3. Indexar SAÍDAS num Map por (armazem + PN/Descrição) (O(O))
  const saidasMap = new Map<string, IndexedSaidaBucket>();
  for (let i = 0; i < saidas.length; i++) {
    const sai = saidas[i];
    if (!sai || String((sai as any)._deleted) === 'true') continue;

    const wh = determineRecordWarehouse(sai, 'PEMBA');
    const rawPn = extractRawPn(sai);
    const pnNorm = normalizePartNumber(rawPn);
    const descRaw = extractRawDescription(sai);
    const descNorm = normalizeTextKey(descRaw);
    const rawDateVal = sai['DATE'] ?? (sai as any)['DATA'];
    const typeOp = String(sai['TYPE OPERATION'] || '').trim();

    if (!pnNorm) {
      qualidade.saidasSemPn.push({
        armazem: wh,
        descricao: descRaw || 'Sem descrição',
        data: String(rawDateVal ?? '—').trim() || '—',
        tipoOperacao: typeOp || '—',
      });
    }

    const key = pnNorm
      ? `${wh}::PN:${pnNorm}`
      : descNorm
      ? `${wh}::DESC:${descNorm}`
      : '';
    if (!key) continue;

    const parsedDate = parseValidPastDate(rawDateVal, todayEndMs);
    const ts = parsedDate.timestamp;
    const ignoredOp = isIgnoredSaidaOperation(typeOp);
    const ignorada = ts === null || ignoredOp;

    let motivoIgnorada: string | undefined;
    if (ignoredOp) {
      motivoIgnorada = `Operação ignorada (${typeOp})`;
    } else if (ts === null) {
      motivoIgnorada = parsedDate.reason || 'Data inválida';
    }

    let bucket = saidasMap.get(key);
    if (!bucket) {
      bucket = {
        latestValidConsumptionTs: null,
        history: [],
      };
      saidasMap.set(key, bucket);
    }

    if (!ignorada && ts !== null) {
      if (bucket.latestValidConsumptionTs === null || ts > bucket.latestValidConsumptionTs) {
        bucket.latestValidConsumptionTs = ts;
      }
    }

    bucket.history.push({
      id: String(sai._id || `sai-${i}`),
      tipo: 'SAIDA',
      dataStr: ts ? formatDatePt(ts) : `Inválida (${String(rawDateVal ?? '—')})`,
      timestamp: ts,
      dataValida: ts !== null,
      quantidade: parseRawNumber(sai['QTD'] ?? (sai as any)['QUANTIDADE']),
      unidade: String(sai['UN. M'] || (sai as any)['UN'] || 'UN').trim(),
      origemOuTipo: typeOp || 'Consumo',
      rdaNo: '—',
      requisitante: String(sai['REQUESTOR'] || '—').trim(),
      ignoradaNoCalculo: ignorada,
      motivoIgnorada,
    });
  }

  // 4. Processar STOCK (apenas itens com STOCK > 0) em O(S)
  const positiveStocksForValuation: Record<WarehouseId, StockItem[]> = {
    PEMBA: [],
    AFUNGI: [],
    MAPUTO: [],
  };
  const positiveStocksAll: StockItem[] = [];
  const pnOccurrences = new Map<
    string,
    { armazem: WarehouseId; partNumber: string; count: number; descricoes: Set<string> }
  >();

  const items: StockParadoItem[] = [];

  for (let i = 0; i < stocks.length; i++) {
    const stk = stocks[i];
    if (!stk || String((stk as any)._deleted) === 'true') continue;

    const qty = extractStockQuantity(stk);
    if (qty <= 0) continue;

    const wh = determineRecordWarehouse(stk, 'PEMBA');
    positiveStocksForValuation[wh].push(stk);
    positiveStocksAll.push(stk);

    const rawPn = extractRawPn(stk);
    const pnNorm = normalizePartNumber(rawPn);
    const descRaw = extractRawDescription(stk) || 'Sem Descrição';
    const descNorm = normalizeTextKey(descRaw);
    const semPn = pnNorm === '';
    const loc = String(stk['LOCATION'] || (stk as any)['LOCALIZAÇÃO'] || '—').trim();

    if (semPn) {
      qualidade.itensSemPn.push({
        armazem: wh,
        descricao: descRaw,
        localizacao: loc,
        stock: qty,
      });
    } else {
      const occKey = `${wh}::${pnNorm}`;
      const existingOcc = pnOccurrences.get(occKey);
      if (existingOcc) {
        existingOcc.count += 1;
        existingOcc.descricoes.add(descRaw);
      } else {
        pnOccurrences.set(occKey, {
          armazem: wh,
          partNumber: pnNorm,
          count: 1,
          descricoes: new Set([descRaw]),
        });
      }
    }

    const lookupKey = pnNorm
      ? `${wh}::PN:${pnNorm}`
      : descNorm
      ? `${wh}::DESC:${descNorm}`
      : `${wh}::ROW:${i}`;

    const entBucket = entradasMap.get(lookupKey);
    const saiBucket = saidasMap.get(lookupKey);

    const ultimaSaidaTs = saiBucket?.latestValidConsumptionTs ?? null;
    const ultimaEntradaTs = entBucket?.latestValidTs ?? null;
    const nuncaSaiu = ultimaSaidaTs === null;

    let ultimoMovTs: number | null = null;
    if (ultimaSaidaTs !== null && ultimaEntradaTs !== null) {
      ultimoMovTs = Math.max(ultimaSaidaTs, ultimaEntradaTs);
    } else if (ultimaSaidaTs !== null) {
      ultimoMovTs = ultimaSaidaTs;
    } else if (ultimaEntradaTs !== null) {
      ultimoMovTs = ultimaEntradaTs;
    }

    const diasParados: number | null =
      ultimoMovTs !== null
        ? Math.max(0, Math.floor((todayStartMs - toDayStartMs(new Date(ultimoMovTs))) / 86400000))
        : null;

    // Se teve saída recente (< ATENCAO_MIN), NÃO é stock parado
    if (!nuncaSaiu && diasParados !== null && diasParados < limits.ATENCAO_MIN) {
      continue;
    }

    // Se nunca saiu mas teve entrada recente (< ATENCAO_MIN), exclui por defeito (a menos que ativado)
    if (
      nuncaSaiu &&
      !includeRecentWithoutExit &&
      diasParados !== null &&
      diasParados < limits.ATENCAO_MIN
    ) {
      continue;
    }

    // Classificação por estado
    let estado: StockParadoEstado;
    if (nuncaSaiu) {
      estado = 'SEM_SAIDAS';
    } else if (diasParados !== null && diasParados >= limits.CRITICO_MIN) {
      estado = 'CRITICO';
    } else if (diasParados !== null && diasParados >= limits.PARADO_MIN) {
      estado = 'PARADO';
    } else {
      estado = 'ATENCAO';
    }

    // Origem de entrada
    const quantidadeEntradas = entBucket?.count ?? 0;
    const origem: StockParadoOrigem =
      quantidadeEntradas === 0 ? 'INVENTARIO' : entBucket!.firstOrigem;
    const rdaNumbers = entBucket ? Array.from(entBucket.rdaNumbers) : [];

    // Valorização em EUR: estritamente via utils/stockValues.ts
    const valorTotalEur = getTotalEur(stk);
    const semValorEur = valorTotalEur <= 0;
    const rawUnitPrice = parseEuNumber(stk['UNIT PRICE EUR'] ?? (stk as any).unitPriceEur);
    const precoUnitarioEur = rawUnitPrice > 0 ? rawUnitPrice : null;

    // Histórico combinado ordenado do mais recente para o mais antigo
    const combinedHistory: StockParadoMovementHistoryItem[] = [
      ...(entBucket?.history || []),
      ...(saiBucket?.history || []),
    ].sort((a, b) => {
      if (a.timestamp === null && b.timestamp === null) return 0;
      if (a.timestamp === null) return 1;
      if (b.timestamp === null) return -1;
      return b.timestamp - a.timestamp;
    });

    items.push({
      id: String(stk._id || `${wh}-${pnNorm || descNorm}-${i}`),
      armazem: wh,
      partNumber: pnNorm || 'SEM PN',
      partNumberRaw: rawPn,
      semPn,
      key: lookupKey,
      descricao: descRaw,
      categoria: String(stk['CATEGORIA'] || (stk as any)['CATEGORY'] || 'SEM CATEGORIA').trim(),
      localizacao: loc,
      quantidade: qty,
      unidade: String(stk['UN. M'] || (stk as any)['UN'] || 'UN').trim(),
      precoUnitarioEur,
      valorTotalEur,
      semValorEur,
      dataUltimaSaida: nuncaSaiu ? 'Nunca saiu' : formatDatePt(ultimaSaidaTs!),
      ultimaSaidaTs,
      nuncaSaiu,
      dataUltimaEntrada: ultimaEntradaTs !== null ? formatDatePt(ultimaEntradaTs) : '—',
      ultimaEntradaTs,
      diasParados,
      origem,
      quantidadeEntradas,
      rdaNumbers,
      rdaDisplay: rdaNumbers.length > 0 ? rdaNumbers.join(', ') : '—',
      estado,
      historico: combinedHistory,
    });
  }

  // Registar PNs repetidos na folha STOCK
  pnOccurrences.forEach((occ) => {
    if (occ.count > 1) {
      qualidade.pnRepetidos.push({
        armazem: occ.armazem,
        partNumber: occ.partNumber,
        ocorrencias: occ.count,
        descricoes: Array.from(occ.descricoes),
      });
    }
  });
  qualidade.pnRepetidos.sort((a, b) => b.ocorrencias - a.ocorrencias);

  // Totais do Stock positivo para cálculo rigoroso da % parada
  const allValuation = sumTotalEur(positiveStocksAll);
  const totalStockValorEurPorArmazem: Record<WarehouseId | 'ALL', number> = {
    ALL: allValuation.total,
    PEMBA: sumTotalEur(positiveStocksForValuation.PEMBA).total,
    AFUNGI: sumTotalEur(positiveStocksForValuation.AFUNGI).total,
    MAPUTO: sumTotalEur(positiveStocksForValuation.MAPUTO).total,
  };

  // Ordenação por defeito: valor € (maior primeiro) e depois dias parados (maior primeiro)
  items.sort((a, b) => {
    if (b.valorTotalEur !== a.valorTotalEur) {
      return b.valorTotalEur - a.valorTotalEur;
    }
    const dA = a.diasParados ?? -1;
    const dB = b.diasParados ?? -1;
    return dB - dA;
  });

  return {
    items,
    qualidade,
    totalStockValorEurPorArmazem,
    totalLinhasStockPositivo: allValuation.totalLinhas,
    linhasStockPositivoSemValor: allValuation.linhasSemValor,
  };
}
