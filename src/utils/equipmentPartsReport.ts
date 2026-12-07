import {
  EntradaRecord,
  EquipamentoRecord,
  RDARecord,
  SaidaRecord,
  SheetsDatabase,
  StockItem,
  WarehouseContext,
} from '../types';
import { parseDateFlexible } from './rdaUtils';
import { parseNumericQty } from './stockUtils';
import { getTotalEur } from './stockValues';
import { determineRecordWarehouse, WarehouseId } from './warehouseUtils';

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export type EntradaOrigin = 'RDA' | 'INVENTARIO' | 'AVULSA' | 'TRANSFERENCIA';

export type PartClassCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

export type RdaMatchType = 'EXACT_FLEET' | 'EXACT_ASSET' | 'APPROXIMATE' | 'NONE';

export type SaidaMatchType =
  | 'EXACT_KEY'
  | 'EXACT_FLEET'
  | 'EXACT_ASSET'
  | 'EXACT_PLATE'
  | 'EXACT_BRAND_MODEL'
  | 'NONE';

export interface EquipmentPartsFilters {
  /** Por defeito 'FILTERS' (descrição com FILTRO/FILTER ou CATEGORIA FILTERS); 'ALL' = todas */
  category: string;
  /** Filtro de armazém local do relatório ('ALL' respeita o contexto ativo) */
  warehouse: 'ALL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  project: string; // 'ALL' ou nome/código do projeto
  equipmentType: string; // 'ALL' ou tipo de equipamento
  /** Pesquisa exata por Fleet Nº, Asset Nº, Matrícula ou Série */
  equipmentExactQuery: string;
  /** Pesquisa por PN ou descrição */
  partQuery: string;
  /** Período YYYY-MM-DD (aplicado a data da RDA e data da saída; vazio = todo o histórico) */
  dateFrom: string;
  dateTo: string;
  rdaStatus: string; // 'ALL' ou estado específico
  origin: 'ALL' | EntradaOrigin;
  classes: PartClassCode[];
  /** Ligado por defeito: apenas associações exatas (desliga match aproximado em RDA) */
  exactOnly: boolean;
  /** Desligado por defeito: exclui RDAs com estado CANCELED */
  includeCanceledRda: boolean;
}

export const DEFAULT_EQUIPMENT_PARTS_FILTERS: EquipmentPartsFilters = {
  category: 'FILTERS',
  warehouse: 'ALL',
  project: 'ALL',
  equipmentType: 'ALL',
  equipmentExactQuery: '',
  partQuery: '',
  dateFrom: '',
  dateTo: '',
  rdaStatus: 'ALL',
  origin: 'ALL',
  classes: [],
  exactOnly: true,
  includeCanceledRda: false,
};

export interface IndexedEquipment {
  equipmentKey: string;
  record: EquipamentoRecord;
  label: string;
  fleetNo: string;
  fleetNorm: string;
  isRentalFleet: boolean;
  assetNo: string;
  assetNorm: string;
  plateNo: string;
  plateNorm: string;
  serialNo: string;
  serialNorm: string;
  typeEquipment: string;
  brand: string;
  model: string;
  brandModel: string;
  project: string;
  situation: string;
  company: string;
  warehouse: WarehouseId;
}

export interface EquipmentRdaDetail {
  id: string;
  rdaNo: string;
  rdaDate: string;
  rdaTimestamp: number;
  partKey: string;
  partNumber: string;
  description: string;
  qtyRequested: number;
  qtyReceived: number;
  qtyPending: number;
  isPending: boolean;
  poNo: string;
  supplier: string;
  status: string;
  matchType: RdaMatchType;
  warehouse: WarehouseId;
  project: string;
  requestor: string;
  currentStockQty: number;
  stockLocations: string;
}

export interface EquipmentSaidaDetail {
  id: string;
  date: string;
  timestamp: number;
  partKey: string;
  partNumber: string;
  description: string;
  qty: number;
  destinationEquipmentKey: string;
  destinationEquipmentLabel: string;
  relation: 'SAME_EQUIPMENT' | 'OTHER_EQUIPMENT';
  rdaNoRef?: string;
  workOrder: string;
  requestor: string;
  warehouse: WarehouseId;
  currentStockQty: number;
  stockLocations: string;
}

export interface EquipmentCompatibleStockItem {
  partKey: string;
  partNumber: string;
  description: string;
  unit: string;
  currentStockQty: number;
  stockLocations: string;
  stockStatus: string;
  stockEur: number;
  declaredText: string;
}

export interface EquipmentMaterialRow {
  partKey: string;
  partNumber: string;
  description: string;
  unit: string;
  hasRda: boolean;
  hasPendingRda: boolean;
  pendingRdaNumbers: string[];
  hasApplied: boolean;
  hasDirectStock: boolean;
  rdaCount: number;
  rdaNumbers: string[];
  qtyRequested: number;
  qtyReceived: number;
  qtyPending: number;
  qtyAppliedSameEquip: number;
  qtyDeviatedOtherEquip: number;
  applicationCount: number;
  lastRdaDate: string;
  lastAppliedDate: string;
  currentStockQty: number;
  hasStockRecord: boolean;
  stockStatus: string;
  stockLocations: string;
  stockEur: number;
}

export interface EquipmentReportRow {
  equipmentKey: string;
  label: string;
  fleetNo: string;
  assetNo: string;
  plateNo: string;
  serialNo: string;
  typeEquipment: string;
  brandModel: string;
  project: string;
  situation: string;
  warehouse: WarehouseId;
  rdaCount: number;
  /** Nº de linhas de RDA ainda não recebidas / pendentes para este equipamento */
  pendingRdaCount: number;
  /** True se existir alguma RDA ainda não recebida para este equipamento */
  hasPendingRda: boolean;
  qtyRequested: number;
  qtyReceived: number;
  qtyPending: number;
  qtyExitedSameEquip: number;
  qtyExitedOtherEquip: number;
  /** Saldo = Qtd Recebida - Saída para ESTE equipamento */
  balance: number;
  hasApproximateMatch: boolean;
  /** True se o equipamento tiver pelo menos 1 RDA ou 1 saída aplicada/desviada */
  hasMovement: boolean;
  /** Nº de PNs associados a este equipamento que têm STOCK ATUAL > 0 */
  inStockPartsCount: number;
  /** True se o equipamento tiver pelo menos 1 material associado com stock disponível (> 0) */
  hasMaterialInStock: boolean;
  /** Nº de PNs declarados diretamente na folha STOCK (Fleet/Asset) com stock > 0 */
  directStockPartsCount: number;
  /** Quantidade de PNs/materiais distintos ligados a este equipamento */
  distinctPartsCount: number;
  /** Soma do stock atual dos PNs distintos ligados a este equipamento */
  totalMaterialsCurrentStockQty: number;
  /** Lista consolidada de materiais (Stock Direto + RDA + Aplicado + Stock Atual) */
  materials: EquipmentMaterialRow[];
  /** Peças em stock (> 0) compatíveis por Marca & Modelo (quando não têm Fleet Nº específico) */
  compatibleStockItems: EquipmentCompatibleStockItem[];
  /** Itens em stock (> 0) deste equipamento ocultos pelo filtro de categoria atual */
  otherCategoriesStockCount: number;
  /** RDAs não recebidas deste equipamento ocultas pelo filtro de categoria atual */
  otherCategoriesPendingRdaCount: number;
  rdas: EquipmentRdaDetail[];
  saidas: EquipmentSaidaDetail[];
}

export interface DeviationRow {
  id: string;
  rdaNo: string;
  rdaDate: string;
  partKey: string;
  partNumber: string;
  description: string;
  qty: number;
  requestedEquipmentKey: string;
  requestedEquipmentLabel: string;
  destinationEquipmentKey: string;
  destinationEquipmentLabel: string;
  saidaDate: string;
  warehouse: WarehouseId;
  matchType: RdaMatchType;
}

export interface EquipmentWithoutRdaRow {
  equipmentKey: string;
  label: string;
  fleetNo: string;
  assetNo: string;
  plateNo: string;
  typeEquipment: string;
  brandModel: string;
  project: string;
  situation: string;
  company: string;
  warehouse: WarehouseId;
  hasSaidas: boolean;
  saidaCount: number;
  saidaQty: number;
  noMovementAtAll: boolean;
}

export interface PartStockWarehouseBreakdown {
  warehouse: WarehouseId;
  location: string;
  qty: number;
  eur: number;
  status: string;
}

export interface PartEquipmentUsage {
  equipmentKey: string;
  label: string;
  fleetNo: string;
  assetNo: string;
  qty: number;
  applicationCount: number;
  lastDate: string;
  lastTimestamp: number;
}

export interface PartEquipmentRdaSummary {
  equipmentKey: string;
  label: string;
  qtyRequested: number;
  qtyReceived: number;
  rdaCount: number;
  hasApproximate: boolean;
}

export interface PartReportRow {
  partKey: string;
  partNumber: string;
  description: string;
  category: string;
  unit: string;
  stockQty: number;
  stockEur: number;
  stockByWarehouse: PartStockWarehouseBreakdown[];
  appliedEquipments: PartEquipmentUsage[];
  rdaEquipments: PartEquipmentRdaSummary[];
  declaredCompatible: string[];
  origins: EntradaOrigin[];
  primaryOrigin: EntradaOrigin;
  classes: PartClassCode[];
  totalRequestedQty: number;
  totalReceivedQty: number;
  totalAppliedQty: number;
  totalGeneralConsumptionQty: number;
  hasAnyRda: boolean;
  hasRdaForEquipment: boolean;
  hasInventoryOrigin: boolean;
  hasStockRecord: boolean;
  lastAppliedDate: string;
  warehouses: WarehouseId[];
}

export interface StockToEquipmentRow {
  id: string;
  partKey: string;
  partNumber: string;
  description: string;
  originLabel: 'INVENTÁRIO' | 'SALDO INICIAL';
  qty: number;
  equipmentKey: string;
  equipmentLabel: string;
  date: string;
  timestamp: number;
  warehouse: WarehouseId;
  workOrder: string;
  requestor: string;
}

export interface MultiEquipmentPartRow {
  partKey: string;
  partNumber: string;
  description: string;
  category: string;
  equipmentCount: number;
  totalAppliedQty: number;
  stockQty: number;
  stockEur: number;
  equipments: PartEquipmentUsage[];
}

export interface HeatmapMatrixData {
  parts: Array<{
    partKey: string;
    partNumber: string;
    description: string;
    totalQty: number;
    totalApplications: number;
  }>;
  equipments: Array<{
    equipmentKey: string;
    label: string;
    totalQty: number;
    totalApplications: number;
  }>;
  cells: Record<string, { qty: number; applicationCount: number; lastDate: string }>; // key = `${partKey}__${equipmentKey}`
  maxQty: number;
  maxApplications: number;
}

export interface PartClassificationMeta {
  code: PartClassCode;
  shortLabel: string;
  description: string;
  color: string;
}

export const PART_CLASSIFICATIONS_META: Record<PartClassCode, PartClassificationMeta> = {
  A: {
    code: 'A',
    shortLabel: 'RDA + Aplicada',
    description: 'Requisitada por RDA e aplicada a equipamento',
    color: '#10b981',
  },
  B: {
    code: 'B',
    shortLabel: 'RDA Nunca Aplicada',
    description: 'Requisitada por RDA para equipamento mas nunca aplicada a nenhum equipamento',
    color: '#f59e0b',
  },
  C: {
    code: 'C',
    shortLabel: 'Inventário Sem Aplicação',
    description: 'Entrou por Inventário (ou saldo inicial) e nunca foi aplicada a equipamento',
    color: '#ef4444',
  },
  D: {
    code: 'D',
    shortLabel: 'Inventário Aplicada',
    description: 'Entrou por Inventário (ou saldo inicial) e foi aplicada a equipamento',
    color: '#3b82f6',
  },
  E: {
    code: 'E',
    shortLabel: 'Multi-Equipamento (≥2)',
    description: 'Aplicada a 2 ou mais equipamentos distintos',
    color: '#8b5cf6',
  },
  F: {
    code: 'F',
    shortLabel: 'Em Stock Sem Ligação',
    description: 'Em stock (>0) sem nenhuma ligação (nem RDA nem aplicação a equipamento)',
    color: '#64748b',
  },
  G: {
    code: 'G',
    shortLabel: 'Stock Zero c/ Histórico',
    description: 'Stock atual zero mas com histórico de aplicação a equipamento',
    color: '#06b6d4',
  },
};

export interface PartClassificationSummary {
  code: PartClassCode;
  shortLabel: string;
  description: string;
  color: string;
  pnCount: number;
  stockQty: number;
  stockEur: number;
  parts: PartReportRow[];
}

export interface DataQualityIssue {
  id: string;
  category:
    | 'RDA_NO_FLEET_ASSET'
    | 'RDA_RENTAL_FLEET'
    | 'EQUIPMENT_NOT_FOUND'
    | 'APPROXIMATE_MATCH'
    | 'SAIDA_NO_EQUIPMENT'
    | 'UNMATCHED_PN'
    | 'INVALID_DATE';
  source: 'RDA' | 'SAIDA' | 'ENTRADA';
  reference: string;
  partNumber: string;
  description: string;
  rawValue: string;
  detail: string;
  date: string;
  warehouse: WarehouseId;
}

export interface DataQualitySummary {
  totalIssues: number;
  counts: {
    rdasWithoutFleetOrAsset: number;
    rdasWithRentalFleet: number;
    equipmentNotFoundInBase: number;
    approximateMatches: number;
    saidasWithoutEquipment: number;
    unmatchedPartNumbers: number;
    invalidDates: number;
  };
  issues: DataQualityIssue[];
}

export interface ExecutiveSummary {
  totalEquipmentsInScope: number;
  equipmentsWithRda: number;
  equipmentsWithoutRda: number;
  equipmentsWithoutRdaOrSaida: number;
  totalQtyRequested: number;
  totalQtyReceived: number;
  totalQtyPending: number;
  totalQtyExited: number;
  totalQtyExitedToEquip: number;
  totalQtyGeneralConsumption: number;
  totalDeviationsCount: number;
  totalDeviatedQty: number;
  stockItemsWithEquipLink: number;
  stockItemsWithoutEquipLink: number;
  totalStockQty: number;
  totalStockEur: number;
  stockLinesWithoutEur: number;
  totalPartsCount: number;
}

export interface ReportFilterOptions {
  categories: string[];
  projects: string[];
  equipmentTypes: string[];
  rdaStatuses: string[];
  situations: string[];
  equipments: Array<{ key: string; label: string; fleetNo: string; assetNo: string; plateNo: string }>;
}

export interface EquipmentPartsReportResult {
  generatedAt: string;
  activeWarehouseContext: WarehouseContext | string;
  totalInputRows: number;
  summary: ExecutiveSummary;
  byEquipment: EquipmentReportRow[];
  deviations: DeviationRow[];
  equipmentsWithoutRda: EquipmentWithoutRdaRow[];
  byPart: PartReportRow[];
  stockToEquipment: StockToEquipmentRow[];
  multiEquipmentParts: MultiEquipmentPartRow[];
  heatmapMatrix: HeatmapMatrixData;
  classifications: PartClassificationSummary[];
  dataQuality: DataQualitySummary;
  filterOptions: ReportFilterOptions;
}

// ============================================================================
// PURE NORMALIZATION & CLASSIFICATION HELPERS
// ============================================================================

const INVALID_TOKENS = new Set([
  '',
  '-',
  '--',
  '---',
  'NA',
  'N/A',
  'NONE',
  'NULL',
  'UNDEFINED',
  '0',
  'SEM',
  'S/N',
  'SN',
]);

export function stripAccentsUpper(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

/**
 * Normalização estrita de códigos (Fleet Nº, Asset Nº, Matrícula, Série, PN):
 * Maiúsculas, sem acentos, sem espaços, sem hífens ou pontuação.
 * Preserva zeros à esquerda e nunca usa "contém" (COM1 !== COM10).
 */
export function normalizeExactCode(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const cleaned = stripAccentsUpper(raw)
    .replace(/N\s*\.?\s*[º°]/g, '')
    .replace(/[º°\s\-_./\\,;:#"'()[\]]+/g, '')
    .trim();
  return cleaned;
}

export function isInvalidRawCode(raw: unknown): boolean {
  const s = stripAccentsUpper(raw);
  if (INVALID_TOKENS.has(s)) return true;
  const norm = normalizeExactCode(raw);
  return !norm || INVALID_TOKENS.has(norm);
}

export function normalizeDescriptionKey(raw: unknown): string {
  return stripAccentsUpper(raw)
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function resolvePartKey(pnRaw: unknown, descRaw: unknown): {
  partKey: string;
  partNumber: string;
  description: string;
  hasValidPn: boolean;
} {
  const pnClean = String(pnRaw ?? '').trim();
  const descClean = String(descRaw ?? '').trim();
  const pnNorm = isInvalidRawCode(pnClean) ? '' : normalizeExactCode(pnClean);

  if (pnNorm) {
    return {
      partKey: pnNorm,
      partNumber: pnClean,
      description: descClean,
      hasValidPn: true,
    };
  }

  const descNorm = normalizeDescriptionKey(descClean);
  return {
    partKey: descNorm ? `DESC:${descNorm}` : '',
    partNumber: '',
    description: descClean,
    hasValidPn: false,
  };
}

export function isFilterPart(categoryRaw: unknown, descriptionRaw: unknown): boolean {
  const cat = stripAccentsUpper(categoryRaw);
  if (cat === 'FILTERS' || cat.includes('FILTR') || cat.includes('FILTER')) {
    return true;
  }
  const desc = stripAccentsUpper(descriptionRaw);
  if (/\bFILTR[OA]?S?\b|\bFILTERS?\b/.test(desc)) {
    return true;
  }
  return false;
}

export function matchesCategoryFilter(
  filterCategory: string,
  categoryRaw: unknown,
  descriptionRaw: unknown
): boolean {
  const fc = stripAccentsUpper(filterCategory);
  if (!fc || fc === 'ALL' || fc === 'TODAS') return true;
  if (fc === 'FILTERS' || fc === 'FILTROS') {
    return isFilterPart(categoryRaw, descriptionRaw);
  }
  const cat = stripAccentsUpper(categoryRaw);
  if (cat === fc) return true;
  if (fc === 'LUBRICANTS' && (cat.includes('LUBRI') || /\bOLEO\b|\bOIL\b|\bLUBRIFIC/.test(stripAccentsUpper(descriptionRaw)))) {
    return true;
  }
  return cat === fc;
}

export function isExcludedSaidaOperation(saida: SaidaRecord): boolean {
  const op = stripAccentsUpper(saida['TYPE OPERATION'] || (saida as any)['TIPO OPERACAO'] || '');
  if (!op) return false;
  return (
    op.includes('TRANSFER') ||
    op.includes('TRANSF') ||
    op.includes('AJUST') ||
    op.includes('ADJUST') ||
    op.includes('INVENT')
  );
}

export function isCanceledRda(rda: RDARecord): boolean {
  const st = stripAccentsUpper(rda['STATUS'] || '');
  return st === 'CANCELED' || st === 'CANCELLED' || st === 'CANCELADO' || st === 'CANCELADA';
}

export function evaluateRdaPending(
  statusRaw: unknown,
  qtyReq: number,
  qtyRec: number,
  rawPending: unknown
): { qtyPending: number; isPending: boolean } {
  const st = stripAccentsUpper(statusRaw);
  const isCanceled =
    st === 'CANCELED' || st === 'CANCELLED' || st === 'CANCELADO' || st === 'CANCELADA';
  if (isCanceled) {
    return { qtyPending: 0, isPending: false };
  }

  const isReceivedStatus =
    st.includes('RECEIVED') ||
    st.includes('RECEB') ||
    st.includes('CONCLU') ||
    st.includes('ENTREG') ||
    st.includes('FINALIZ');

  const hasRawPending =
    rawPending !== undefined && rawPending !== null && String(rawPending).trim() !== '';
  const parsedRawPending = hasRawPending ? Math.max(0, parseNumericQty(rawPending)) : 0;
  const calcDiff = Math.max(0, Math.round((qtyReq - qtyRec) * 100) / 100);

  const qtyPending = isReceivedStatus
    ? parsedRawPending > 0
      ? parsedRawPending
      : 0
    : parsedRawPending > 0
    ? parsedRawPending
    : calcDiff;

  const isExplicitWaitingStatus =
    st.includes('PEND') ||
    st.includes('PEDENTE') ||
    st.includes('WAIT') ||
    st.includes('ESPERA') ||
    st.includes('STANDBY') ||
    st.includes('APROV') ||
    st.includes('OPEN') ||
    st.includes('ABERT') ||
    st.includes('PARCIAL') ||
    st.includes('PARTIAL');

  const isPending =
    qtyPending > 0 || (!isReceivedStatus && (calcDiff > 0 || isExplicitWaitingStatus));

  return { qtyPending, isPending };
}

export function classifyEntradaOrigin(entrada: EntradaRecord): EntradaOrigin {
  const op = stripAccentsUpper(entrada['TYPE OPERATION'] || '');
  if (op.includes('TRANSFER') || op.includes('TRANSF')) {
    return 'TRANSFERENCIA';
  }
  if (
    op.includes('INVENT') ||
    op.includes('SALDO INICIAL') ||
    op.includes('STOCK INICIAL') ||
    op.includes('INICIAL')
  ) {
    return 'INVENTARIO';
  }
  const rdaNo = String(
    entrada['Nº RDA'] || (entrada as any)['RDA Nº'] || (entrada as any)['RDA'] || ''
  ).trim();
  if (!isInvalidRawCode(rdaNo)) {
    return 'RDA';
  }
  return 'AVULSA';
}

function formatDateIsoShort(d: Date | null, fallbackRaw?: unknown): string {
  if (d && !isNaN(d.getTime())) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy}`;
  }
  return String(fallbackRaw ?? '').trim();
}

function determineEquipmentWarehouse(eq: EquipamentoRecord): WarehouseId {
  const rawWh = stripAccentsUpper(eq.warehouse_id || eq.PROJECT || eq['Current Location'] || eq.LOCATION || '');
  if (rawWh.includes('AFUNGI') || rawWh.includes('PALMA') || rawWh.includes('LNG') || rawWh.includes('9500')) {
    return 'AFUNGI';
  }
  if (rawWh.includes('MAPUTO') || rawWh.includes('MHL') || rawWh.includes('SEDE')) {
    return 'MAPUTO';
  }
  return determineRecordWarehouse(eq as any, 'PEMBA');
}

// ============================================================================
// EQUIPMENT INDEX (O(N) construction, O(1) exact lookups, RENTAL-safe)
// ============================================================================

export interface EquipmentLookupIndex {
  list: IndexedEquipment[];
  byKey: Map<string, IndexedEquipment>;
  byFleetUnique: Map<string, IndexedEquipment>;
  byAssetUnique: Map<string, IndexedEquipment>;
  byPlateUnique: Map<string, IndexedEquipment>;
  bySerialUnique: Map<string, IndexedEquipment>;
  byBrandModelExactUnique: Map<string, IndexedEquipment>;
  duplicateFleets: Set<string>;
  approxCandidates: Array<{
    eq: IndexedEquipment;
    brandTokens: string[];
    modelTokens: string[];
    allTokens: Set<string>;
  }>;
}

function tokenizeAlphaNum(raw: string): string[] {
  return stripAccentsUpper(raw)
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

export function buildEquipmentLookupIndex(equipamentos: EquipamentoRecord[]): EquipmentLookupIndex {
  const safeList = Array.isArray(equipamentos) ? equipamentos : [];

  // Pass 1: count occurrences of normalized Fleet Nº, Asset Nº, Plate Nº, Serial Nº, Brand+Model
  const fleetCounts = new Map<string, number>();
  const assetCounts = new Map<string, number>();
  const plateCounts = new Map<string, number>();
  const serialCounts = new Map<string, number>();
  const brandModelCounts = new Map<string, number>();

  for (const eq of safeList) {
    if (!eq || (eq as any)._deleted === true || (eq as any)._deleted === 'true') continue;
    const f = normalizeExactCode(eq['Fleet Nº']);
    if (f && !INVALID_TOKENS.has(f) && f !== 'RENTAL') {
      fleetCounts.set(f, (fleetCounts.get(f) || 0) + 1);
    }
    const a = normalizeExactCode(eq['Asset Nº']);
    if (a && !INVALID_TOKENS.has(a)) {
      assetCounts.set(a, (assetCounts.get(a) || 0) + 1);
    }
    const p = normalizeExactCode(eq['Plate-Nº']);
    if (p && !INVALID_TOKENS.has(p)) {
      plateCounts.set(p, (plateCounts.get(p) || 0) + 1);
    }
    const s = normalizeExactCode(eq['Serial-Nº']);
    if (s && !INVALID_TOKENS.has(s)) {
      serialCounts.set(s, (serialCounts.get(s) || 0) + 1);
    }
    const bm = normalizeExactCode(`${eq.Brand || ''} ${eq.Model || ''}`);
    if (bm && bm.length >= 4) {
      brandModelCounts.set(bm, (brandModelCounts.get(bm) || 0) + 1);
    }
  }

  const duplicateFleets = new Set<string>();
  fleetCounts.forEach((cnt, f) => {
    if (cnt > 1) duplicateFleets.add(f);
  });

  const list: IndexedEquipment[] = [];
  const byKey = new Map<string, IndexedEquipment>();
  const byFleetUnique = new Map<string, IndexedEquipment>();
  const byAssetUnique = new Map<string, IndexedEquipment>();
  const byPlateUnique = new Map<string, IndexedEquipment>();
  const bySerialUnique = new Map<string, IndexedEquipment>();
  const byBrandModelExactUnique = new Map<string, IndexedEquipment>();
  const approxCandidates: EquipmentLookupIndex['approxCandidates'] = [];

  for (let i = 0; i < safeList.length; i++) {
    const eq = safeList[i];
    if (!eq || (eq as any)._deleted === true || (eq as any)._deleted === 'true') continue;

    const fleetNo = String(eq['Fleet Nº'] || '').trim();
    const fleetNorm = isInvalidRawCode(fleetNo) ? '' : normalizeExactCode(fleetNo);
    const isRentalFleet = fleetNorm === 'RENTAL';
    const assetNo = String(eq['Asset Nº'] || '').trim();
    const assetNorm = isInvalidRawCode(assetNo) ? '' : normalizeExactCode(assetNo);
    const plateNo = String(eq['Plate-Nº'] || '').trim();
    const plateNorm = isInvalidRawCode(plateNo) ? '' : normalizeExactCode(plateNo);
    const serialNo = String(eq['Serial-Nº'] || '').trim();
    const serialNorm = isInvalidRawCode(serialNo) ? '' : normalizeExactCode(serialNo);
    const itemNo = String(eq.ITEM || '').trim();

    // Regra obrigatória de equipmentKey:
    // Fleet Nº se for único e não for "RENTAL"; senão Asset Nº + Série + Matrícula + ITEM.
    let equipmentKey = '';
    const existingKey = String(eq.equipmentKey || '').trim();
    if (existingKey && normalizeExactCode(existingKey) !== 'RENTAL' && !byKey.has(existingKey)) {
      equipmentKey = existingKey;
    } else if (fleetNorm && !isRentalFleet && (fleetCounts.get(fleetNorm) || 0) === 1) {
      equipmentKey = fleetNo.toUpperCase();
    } else {
      const comp = [assetNo, serialNo, plateNo, itemNo]
        .map((v) => v.toUpperCase().trim())
        .filter(Boolean)
        .join('|');
      equipmentKey = comp ? `COMP:${comp}` : `ROW:${eq._rowNumber ?? i + 1}`;
      // Garantir unicidade mesmo se houver linhas totalmente duplicadas
      if (byKey.has(equipmentKey)) {
        equipmentKey = `${equipmentKey}#${i + 1}`;
      }
    }

    const typeEquipment = String(eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '').trim();
    const brand = String(eq.Brand || '').trim();
    const model = String(eq.Model || '').trim();
    const brandModel = [brand, model].filter(Boolean).join(' ');
    const project = String(eq.PROJECT || '').trim();
    const situation = String(eq['ACTUAL SITUATION'] || eq.Condition || '').trim();
    const company = String(eq.COMPANY || '').trim();
    const warehouse = determineEquipmentWarehouse(eq);

    // Label legível e inequívoco (para RENTAL inclui Asset/Matrícula/Série)
    const primaryCode =
      !isRentalFleet && fleetNo
        ? fleetNo
        : [isRentalFleet ? 'RENTAL' : '', assetNo || plateNo || serialNo || (itemNo ? `ITEM ${itemNo}` : '')]
            .filter(Boolean)
            .join(' · ') || equipmentKey;
    const label = [primaryCode, typeEquipment || brandModel].filter(Boolean).join(' — ');

    const indexed: IndexedEquipment = {
      equipmentKey,
      record: eq,
      label,
      fleetNo,
      fleetNorm,
      isRentalFleet,
      assetNo,
      assetNorm,
      plateNo,
      plateNorm,
      serialNo,
      serialNorm,
      typeEquipment,
      brand,
      model,
      brandModel,
      project,
      situation,
      company,
      warehouse,
    };

    list.push(indexed);
    byKey.set(equipmentKey, indexed);
    byKey.set(normalizeExactCode(equipmentKey), indexed);

    if (fleetNorm && !isRentalFleet && (fleetCounts.get(fleetNorm) || 0) === 1) {
      byFleetUnique.set(fleetNorm, indexed);
    }
    if (assetNorm && (assetCounts.get(assetNorm) || 0) === 1) {
      byAssetUnique.set(assetNorm, indexed);
    }
    if (plateNorm && (plateCounts.get(plateNorm) || 0) === 1) {
      byPlateUnique.set(plateNorm, indexed);
    }
    if (serialNorm && (serialCounts.get(serialNorm) || 0) === 1) {
      bySerialUnique.set(serialNorm, indexed);
    }
    const bmExact = normalizeExactCode(`${brand} ${model}`);
    if (bmExact && bmExact.length >= 4 && (brandModelCounts.get(bmExact) || 0) === 1) {
      byBrandModelExactUnique.set(bmExact, indexed);
    }

    const brandTokens = tokenizeAlphaNum(brand);
    const modelTokens = tokenizeAlphaNum(model);
    if (brandTokens.length > 0 || modelTokens.length > 0) {
      approxCandidates.push({
        eq: indexed,
        brandTokens,
        modelTokens,
        allTokens: new Set([...brandTokens, ...modelTokens]),
      });
    }
  }

  return {
    list,
    byKey,
    byFleetUnique,
    byAssetUnique,
    byPlateUnique,
    bySerialUnique,
    byBrandModelExactUnique,
    duplicateFleets,
    approxCandidates,
  };
}

// ============================================================================
// RDA & SAÍDA → EQUIPMENT RESOLVERS
// ============================================================================

export interface RdaEquipmentResolution {
  equipment: IndexedEquipment | null;
  matchType: RdaMatchType;
  rawFleet: string;
  rawAsset: string;
  rawMachineText: string;
  isRentalFleet: boolean;
  missingFleetAndAsset: boolean;
  unmatchedExplicitCode: boolean;
}

export function resolveRdaToEquipment(
  rda: RDARecord,
  index: EquipmentLookupIndex,
  exactOnly: boolean
): RdaEquipmentResolution {
  const rawFleet = String(rda['FLEET Nº'] || (rda as any)['FLEET'] || '').trim();
  const rawAsset = String(rda['ASSET Nº'] || (rda as any)['ASSET'] || '').trim();
  const rawMachineText = String(rda['MACHINE BRAND & MODEL'] || '').trim();

  const fleetNorm = isInvalidRawCode(rawFleet) ? '' : normalizeExactCode(rawFleet);
  const assetNorm = isInvalidRawCode(rawAsset) ? '' : normalizeExactCode(rawAsset);
  const isRentalFleet = fleetNorm === 'RENTAL';
  const missingFleetAndAsset = !fleetNorm && !assetNorm;

  // (1) FLEET Nº igual (nunca RENTAL sozinho)
  if (fleetNorm && !isRentalFleet) {
    const hit = index.byFleetUnique.get(fleetNorm);
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_FLEET',
        rawFleet,
        rawAsset,
        rawMachineText,
        isRentalFleet: false,
        missingFleetAndAsset: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // (2) ASSET Nº igual (também resolve equipamentos RENTAL quando têm Asset Nº único)
  if (assetNorm) {
    const hit = index.byAssetUnique.get(assetNorm);
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_ASSET',
        rawFleet,
        rawAsset,
        rawMachineText,
        isRentalFleet,
        missingFleetAndAsset: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // Também tentar placa/matrícula exata caso o utilizador tenha colocado a matrícula em FLEET Nº ou ASSET Nº
  if (fleetNorm && !isRentalFleet) {
    const hitPlate = index.byPlateUnique.get(fleetNorm);
    if (hitPlate) {
      return {
        equipment: hitPlate,
        matchType: 'EXACT_FLEET',
        rawFleet,
        rawAsset,
        rawMachineText,
        isRentalFleet: false,
        missingFleetAndAsset: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // (3) Só se não houver 1 nem 2 E exactOnly === false: texto de "MACHINE BRAND & MODEL" parecido
  if (!exactOnly && rawMachineText && missingFleetAndAsset) {
    const queryTokens = tokenizeAlphaNum(rawMachineText);
    if (queryTokens.length >= 2) {
      const qSet = new Set(queryTokens);
      let bestEq: IndexedEquipment | null = null;
      let bestScore = 0;
      let secondScore = 0;

      for (const cand of index.approxCandidates) {
        let brandHits = 0;
        let modelHits = 0;
        for (const bt of cand.brandTokens) {
          if (qSet.has(bt)) brandHits++;
        }
        for (const mt of cand.modelTokens) {
          if (qSet.has(mt)) modelHits++;
        }
        // Exigir correspondência em marca E modelo (ou >=2 tokens exatos do modelo)
        if ((brandHits >= 1 && modelHits >= 1) || modelHits >= 2) {
          const score = brandHits * 2 + modelHits * 3;
          if (score > bestScore) {
            secondScore = bestScore;
            bestScore = score;
            bestEq = cand.eq;
          } else if (score > secondScore) {
            secondScore = score;
          }
        }
      }

      if (bestEq && bestScore >= 4 && bestScore > secondScore) {
        return {
          equipment: bestEq,
          matchType: 'APPROXIMATE',
          rawFleet,
          rawAsset,
          rawMachineText,
          isRentalFleet,
          missingFleetAndAsset,
          unmatchedExplicitCode: false,
        };
      }
    }
  }

  const hasExplicitNonRentalCode = (Boolean(fleetNorm) && !isRentalFleet) || Boolean(assetNorm);
  return {
    equipment: null,
    matchType: 'NONE',
    rawFleet,
    rawAsset,
    rawMachineText,
    isRentalFleet,
    missingFleetAndAsset,
    unmatchedExplicitCode: hasExplicitNonRentalCode,
  };
}

export interface SaidaEquipmentResolution {
  equipment: IndexedEquipment | null;
  matchType: SaidaMatchType;
  rawFleet: string;
  rawAsset: string;
  rawPlate: string;
  rawMachineBrand: string;
  isGeneralConsumption: boolean;
  unmatchedExplicitCode: boolean;
}

/**
 * Saída → equipamento: FLEET Nº, ASSET Nº, PLATE Nº e MACHINE BRAND,
 * SEMPRE com igualdade normalizada (maiúsculas, sem espaços, hífens nem acentos).
 * NUNCA por "contém" (COM1 não pode apanhar COM10).
 */
export function resolveSaidaToEquipment(
  saida: SaidaRecord,
  index: EquipmentLookupIndex
): SaidaEquipmentResolution {
  const rawEqKey = String((saida as any).equipmentKey || '').trim();
  const rawFleet = String(saida['FLEET Nº'] || '').trim();
  const rawAsset = String(saida['ASSET Nº'] || '').trim();
  const rawPlate = String(saida['PLATE Nº'] || '').trim();
  const rawMachineBrand = String(saida['MACHINE BRAND'] || '').trim();
  const rawModel = String(saida['MODEL'] || '').trim();

  const fleetNorm = isInvalidRawCode(rawFleet) ? '' : normalizeExactCode(rawFleet);
  const assetNorm = isInvalidRawCode(rawAsset) ? '' : normalizeExactCode(rawAsset);
  const plateNorm = isInvalidRawCode(rawPlate) ? '' : normalizeExactCode(rawPlate);
  const machineBrandNorm = isInvalidRawCode(rawMachineBrand) ? '' : normalizeExactCode(rawMachineBrand);
  const combinedBrandModelNorm = normalizeExactCode(`${rawMachineBrand} ${rawModel}`);

  const isRentalFleet = fleetNorm === 'RENTAL';

  // 0. Chave explícita gravada na saída (nunca RENTAL puro)
  if (rawEqKey && normalizeExactCode(rawEqKey) !== 'RENTAL') {
    const hit = index.byKey.get(rawEqKey) || index.byKey.get(normalizeExactCode(rawEqKey));
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_KEY',
        rawFleet,
        rawAsset,
        rawPlate,
        rawMachineBrand,
        isGeneralConsumption: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // 1. FLEET Nº (igualdade exata normalizada, exceto RENTAL)
  if (fleetNorm && !isRentalFleet) {
    const hit =
      index.byFleetUnique.get(fleetNorm) ||
      index.byAssetUnique.get(fleetNorm) ||
      index.byPlateUnique.get(fleetNorm);
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_FLEET',
        rawFleet,
        rawAsset,
        rawPlate,
        rawMachineBrand,
        isGeneralConsumption: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // 2. ASSET Nº (resolve também RENTAL quando Asset Nº é único)
  if (assetNorm) {
    const hit = index.byAssetUnique.get(assetNorm) || index.bySerialUnique.get(assetNorm);
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_ASSET',
        rawFleet,
        rawAsset,
        rawPlate,
        rawMachineBrand,
        isGeneralConsumption: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // 3. PLATE Nº (igualdade exata normalizada)
  if (plateNorm) {
    const hit = index.byPlateUnique.get(plateNorm);
    if (hit) {
      return {
        equipment: hit,
        matchType: 'EXACT_PLATE',
        rawFleet,
        rawAsset,
        rawPlate,
        rawMachineBrand,
        isGeneralConsumption: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  // 4. MACHINE BRAND (apenas igualdade exata normalizada contra Fleet/Asset/Plate ou Brand+Model único)
  if (machineBrandNorm && machineBrandNorm !== 'RENTAL') {
    const hitCode =
      index.byFleetUnique.get(machineBrandNorm) ||
      index.byAssetUnique.get(machineBrandNorm) ||
      index.byPlateUnique.get(machineBrandNorm) ||
      index.byBrandModelExactUnique.get(machineBrandNorm) ||
      (combinedBrandModelNorm ? index.byBrandModelExactUnique.get(combinedBrandModelNorm) : undefined);

    if (hitCode) {
      return {
        equipment: hitCode,
        matchType: 'EXACT_BRAND_MODEL',
        rawFleet,
        rawAsset,
        rawPlate,
        rawMachineBrand,
        isGeneralConsumption: false,
        unmatchedExplicitCode: false,
      };
    }
  }

  const hasAnyEquipmentCode =
    (Boolean(fleetNorm) && !isRentalFleet) || Boolean(assetNorm) || Boolean(plateNorm);
  const isGeneralConsumption = !fleetNorm && !assetNorm && !plateNorm && !machineBrandNorm;

  return {
    equipment: null,
    matchType: 'NONE',
    rawFleet,
    rawAsset,
    rawPlate,
    rawMachineBrand,
    isGeneralConsumption,
    unmatchedExplicitCode: hasAnyEquipmentCode || isRentalFleet,
  };
}

/**
 * Cruza uma linha de STOCK com equipamentos:
 * 1) Ligação DIRETA por códigos exatos em FLEET Nº / ASSET Nº (suporta listas separadas por , / ; & +)
 *    com igualdade exata normalizada (COM1 nunca apanha COM10; RENTAL sozinho é ignorado).
 * 2) Compatibilidade por Marca & Modelo (apenas se não houver código direto e se ambos marca e modelo coincidirem).
 */
export function resolveStockToEquipments(
  stock: StockItem,
  index: EquipmentLookupIndex
): {
  directEquipments: IndexedEquipment[];
  compatibleEquipments: IndexedEquipment[];
  declaredText: string;
} {
  const rawFleet = String(stock['FLEET Nº'] || '').trim();
  const rawAsset = String((stock as any)['ASSET Nº'] || '').trim();
  const rawMachine = String(stock['MACHINE BRAND & MODEL'] || '').trim();
  const rawCrossRef = String(stock['CROSS REFERENCE'] || '').trim();
  const declaredText = [rawFleet, rawAsset, rawMachine, rawCrossRef].filter(Boolean).join(' · ');

  const directMap = new Map<string, IndexedEquipment>();
  const codeSources = [rawFleet, rawAsset, rawCrossRef].filter(Boolean);

  for (const src of codeSources) {
    const tokens = src.split(/[,;/&\n+]+/);
    for (const rawTok of tokens) {
      const norm = isInvalidRawCode(rawTok) ? '' : normalizeExactCode(rawTok);
      if (!norm || norm === 'RENTAL') continue;
      const hit =
        index.byFleetUnique.get(norm) ||
        index.byAssetUnique.get(norm) ||
        index.byPlateUnique.get(norm) ||
        index.bySerialUnique.get(norm);
      if (hit) {
        directMap.set(hit.equipmentKey, hit);
      }
    }
  }

  const directEquipments = Array.from(directMap.values());
  const compatibleEquipments: IndexedEquipment[] = [];

  if (directEquipments.length === 0 && rawMachine && !isInvalidRawCode(rawMachine)) {
    const qTokens = tokenizeAlphaNum(rawMachine);
    if (qTokens.length >= 2) {
      const qSet = new Set(qTokens);
      for (const cand of index.approxCandidates) {
        if (cand.brandTokens.length === 0 || cand.modelTokens.length === 0) continue;
        let brandHits = 0;
        let modelHits = 0;
        for (const bt of cand.brandTokens) {
          if (qSet.has(bt)) brandHits++;
        }
        for (const mt of cand.modelTokens) {
          if (qSet.has(mt)) modelHits++;
        }
        // Exigir marca E modelo exatos (todos os tokens do modelo ou >=2 tokens)
        if (
          brandHits >= 1 &&
          modelHits >= 1 &&
          (modelHits === cand.modelTokens.length || modelHits >= 2)
        ) {
          compatibleEquipments.push(cand.eq);
        }
      }
    }
  }

  return { directEquipments, compatibleEquipments, declaredText };
}

// ============================================================================
// MAIN PURE REPORT COMPUTATION ENGINE (O(N) via Maps)
// ============================================================================

function matchesWarehouse(
  recordWh: WarehouseId,
  activeContext: WarehouseContext | string,
  filterWh: EquipmentPartsFilters['warehouse']
): boolean {
  const ctx = String(activeContext || 'ALL').toUpperCase();
  if (ctx !== 'ALL' && ctx !== '' && recordWh !== ctx) {
    return false;
  }
  if (filterWh && filterWh !== 'ALL' && recordWh !== filterWh) {
    return false;
  }
  return true;
}

function matchesEquipmentExactSearch(eq: IndexedEquipment, query: string): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const qNorm = normalizeExactCode(trimmed);
  const qUpper = stripAccentsUpper(trimmed);
  if (!qNorm && !qUpper) return true;

  // 1. Igualdade exata por Fleet, Asset, Matrícula, Série ou Chave
  if (
    qNorm &&
    (eq.fleetNorm === qNorm ||
      eq.assetNorm === qNorm ||
      eq.plateNorm === qNorm ||
      eq.serialNorm === qNorm ||
      normalizeExactCode(eq.equipmentKey) === qNorm)
  ) {
    return true;
  }

  // 2. Pesquisa amigável na barra de filtros (permite pesquisar por marca, modelo, tipo ou prefixo)
  const haystacks = [
    eq.fleetNorm,
    eq.assetNorm,
    eq.plateNorm,
    eq.serialNorm,
    stripAccentsUpper(eq.label),
    stripAccentsUpper(eq.brandModel),
    stripAccentsUpper(eq.typeEquipment),
    stripAccentsUpper(eq.project),
  ];
  return haystacks.some(
    (h) => (qNorm.length >= 2 && h.includes(qNorm)) || (qUpper.length >= 2 && h.includes(qUpper))
  );
}

function matchesPartSearch(partNumber: string, description: string, partQuery: string): boolean {
  const q = stripAccentsUpper(partQuery);
  if (!q) return true;
  const qCode = normalizeExactCode(q);
  const pnNorm = normalizeExactCode(partNumber);
  const descUpper = stripAccentsUpper(description);
  return (
    (qCode.length > 0 && pnNorm.includes(qCode)) ||
    descUpper.includes(q)
  );
}

export function computeEquipmentPartsReport(
  database: Partial<SheetsDatabase> | null | undefined,
  filters: EquipmentPartsFilters = DEFAULT_EQUIPMENT_PARTS_FILTERS,
  activeWarehouseContext: WarehouseContext | string = 'ALL'
): EquipmentPartsReportResult {
  const rawRdas = Array.isArray(database?.rda) ? database!.rda : [];
  const rawSaidas = Array.isArray(database?.saidas) ? database!.saidas : [];
  const rawEntradas = Array.isArray(database?.entradas) ? database!.entradas : [];
  const rawStocks = Array.isArray(database?.stocks) ? database!.stocks : [];
  const rawEquipamentos = Array.isArray(database?.equipamentos) ? database!.equipamentos : [];

  const totalInputRows =
    rawRdas.length +
    rawSaidas.length +
    rawEntradas.length +
    rawStocks.length +
    rawEquipamentos.length;

  const dateFromObj = filters.dateFrom ? parseDateFlexible(filters.dateFrom) : null;
  const dateToObj = filters.dateTo ? parseDateFlexible(filters.dateTo) : null;
  const dateFromTs = dateFromObj
    ? new Date(dateFromObj.getFullYear(), dateFromObj.getMonth(), dateFromObj.getDate(), 0, 0, 0).getTime()
    : null;
  const dateToTs = dateToObj
    ? new Date(dateToObj.getFullYear(), dateToObj.getMonth(), dateToObj.getDate(), 23, 59, 59, 999).getTime()
    : null;

  const isDateInRange = (d: Date | null): boolean => {
    if (dateFromTs === null && dateToTs === null) return true;
    if (!d) return false;
    const ts = d.getTime();
    if (dateFromTs !== null && ts < dateFromTs) return false;
    if (dateToTs !== null && ts > dateToTs) return false;
    return true;
  };

  // 1. Indexar TODOS os equipamentos (O(E))
  const equipIndex = buildEquipmentLookupIndex(rawEquipamentos);

  // Opções de filtros dinâmicas
  const optCategories = new Set<string>(['FILTERS']);
  const optProjects = new Set<string>();
  const optEquipTypes = new Set<string>();
  const optRdaStatuses = new Set<string>();
  const optSituations = new Set<string>();

  for (const eq of equipIndex.list) {
    if (eq.project) optProjects.add(eq.project);
    if (eq.typeEquipment) optEquipTypes.add(eq.typeEquipment);
    if (eq.situation) optSituations.add(eq.situation);
  }

  // Equipamentos que pertencem ao escopo de filtros de projeto/tipo/pesquisa
  const eqMatchesNonWarehouseFilters = (eq: IndexedEquipment): boolean => {
    if (filters.project !== 'ALL' && stripAccentsUpper(eq.project) !== stripAccentsUpper(filters.project)) {
      return false;
    }
    if (
      filters.equipmentType !== 'ALL' &&
      stripAccentsUpper(eq.typeEquipment) !== stripAccentsUpper(filters.equipmentType)
    ) {
      return false;
    }
    if (filters.equipmentExactQuery.trim() && !matchesEquipmentExactSearch(eq, filters.equipmentExactQuery)) {
      return false;
    }
    return true;
  };

  // Equipamentos que pertencem ao escopo de filtros de armazém/projeto/tipo/pesquisa
  const inScopeEquipKeys = new Set<string>();
  const eqMatchesFilters = (eq: IndexedEquipment): boolean => {
    if (!matchesWarehouse(eq.warehouse, activeWarehouseContext, filters.warehouse)) return false;
    return eqMatchesNonWarehouseFilters(eq);
  };

  for (const eq of equipIndex.list) {
    if (eqMatchesFilters(eq)) {
      inScopeEquipKeys.add(eq.equipmentKey);
    }
  }

  // Mapa global de STOCK ATUAL por partKey (respeitando o armazém ativo, sem esconder stock por categoria)
  interface StockSnapshot {
    qty: number;
    eur: number;
    unit: string;
    locations: Set<string>;
    status: string;
    hasRecord: boolean;
  }
  const stockSnapshotByPartKey = new Map<string, StockSnapshot>();
  for (const s of rawStocks) {
    if (!s || (s as any)._deleted === true || (s as any)._deleted === 'true') continue;
    const wh = determineRecordWarehouse(s as any, 'PEMBA');
    if (!matchesWarehouse(wh, activeWarehouseContext, filters.warehouse)) continue;
    const desc = String(s['DESCRIPTION / SHORT TEXT'] || '').trim();
    const pn = String(s['N.S / PART NUMBER'] || '').trim();
    const pk = resolvePartKey(pn, desc);
    if (!pk.partKey) continue;
    const qty = Math.max(0, parseNumericQty(s['STOCK']));
    const eur = getTotalEur(s);
    const loc = String(s['LOCATION'] || '').trim();
    const locLabel = loc ? `${wh} (${loc})` : wh;
    const prev = stockSnapshotByPartKey.get(pk.partKey);
    if (prev) {
      prev.qty = Math.round((prev.qty + qty) * 100) / 100;
      prev.eur = Math.round((prev.eur + eur) * 100) / 100;
      prev.locations.add(locLabel);
      if (prev.qty > 0 && prev.status === 'STOCK ZERO') {
        prev.status = String(s['STATUS'] || 'STOCK NORMAL').trim();
      }
    } else {
      stockSnapshotByPartKey.set(pk.partKey, {
        qty,
        eur,
        unit: String(s['UN. M'] || 'UN').trim() || 'UN',
        locations: new Set([locLabel]),
        status: String(s['STATUS'] || (qty <= 0 ? 'STOCK ZERO' : 'STOCK NORMAL')).trim(),
        hasRecord: true,
      });
    }
  }

  const getStockInfoForPart = (partKey: string) => {
    const snap = stockSnapshotByPartKey.get(partKey);
    if (!snap) {
      return {
        qty: 0,
        eur: 0,
        unit: 'UN',
        locations: 'Sem registo em stock',
        status: 'SEM STOCK',
        hasRecord: false,
      };
    }
    return {
      qty: snap.qty,
      eur: snap.eur,
      unit: snap.unit,
      locations: Array.from(snap.locations).join(' | '),
      status: snap.qty <= 0 ? 'STOCK ZERO' : snap.status || 'STOCK NORMAL',
      hasRecord: true,
    };
  };

  // 2. Indexar STOCKS por partKey (O(S))
  interface PartAccumulator {
    partKey: string;
    partNumber: string;
    description: string;
    category: string;
    unit: string;
    stockRows: StockItem[];
    stockQty: number;
    stockEur: number;
    stockLinesWithoutEur: number;
    stockByWarehouseMap: Map<string, PartStockWarehouseBreakdown>;
    declaredCompatibleSet: Set<string>;
    originsSet: Set<EntradaOrigin>;
    hasEntradaRecord: boolean;
    hasStockRecord: boolean;
    warehousesSet: Set<WarehouseId>;
    appliedByEquip: Map<string, PartEquipmentUsage>;
    rdaByEquip: Map<string, PartEquipmentRdaSummary>;
    directStockEquipKeys: Set<string>;
    totalRequestedQty: number;
    totalReceivedQty: number;
    totalAppliedQty: number;
    totalGeneralConsumptionQty: number;
    hasAnyRda: boolean;
    hasRdaForEquipment: boolean;
    lastAppliedDate: string;
    lastAppliedTs: number;
  }

  const partsMap = new Map<string, PartAccumulator>();
  const stockPnSet = new Set<string>();

  // Mapas de Stock Direto e Stock Compatível ligados a cada equipamento
  interface EquipDirectStockEntry {
    partKey: string;
    partNumber: string;
    description: string;
  }
  const equipDirectStockMap = new Map<string, Map<string, EquipDirectStockEntry>>();
  const equipCompatibleStockMap = new Map<string, Map<string, EquipmentCompatibleStockItem>>();
  // Contadores de itens em stock (>0) e RDAs não recebidas noutras categorias (quando category !== 'ALL')
  const otherCatStockByEquip = new Map<string, Set<string>>();
  const otherCatPendingRdaByEquip = new Map<string, number>();

  const getOrCreatePart = (
    partKey: string,
    partNumber: string,
    description: string,
    category: string,
    unit: string
  ): PartAccumulator => {
    let acc = partsMap.get(partKey);
    if (!acc) {
      acc = {
        partKey,
        partNumber,
        description,
        category,
        unit,
        stockRows: [],
        stockQty: 0,
        stockEur: 0,
        stockLinesWithoutEur: 0,
        stockByWarehouseMap: new Map(),
        declaredCompatibleSet: new Set(),
        originsSet: new Set(),
        hasEntradaRecord: false,
        hasStockRecord: false,
        warehousesSet: new Set(),
        appliedByEquip: new Map(),
        rdaByEquip: new Map(),
        directStockEquipKeys: new Set(),
        totalRequestedQty: 0,
        totalReceivedQty: 0,
        totalAppliedQty: 0,
        totalGeneralConsumptionQty: 0,
        hasAnyRda: false,
        hasRdaForEquipment: false,
        lastAppliedDate: '',
        lastAppliedTs: 0,
      };
      partsMap.set(partKey, acc);
    } else {
      if (!acc.partNumber && partNumber) acc.partNumber = partNumber;
      if (!acc.description && description) acc.description = description;
      if (!acc.category && category) acc.category = category;
      if (!acc.unit && unit) acc.unit = unit;
    }
    return acc;
  };

  for (const s of rawStocks) {
    if (!s || (s as any)._deleted === true || (s as any)._deleted === 'true') continue;
    const cat = String(s['CATEGORIA'] || '').trim();
    if (cat) optCategories.add(cat.toUpperCase());

    const wh = determineRecordWarehouse(s as any, 'PEMBA');
    if (!matchesWarehouse(wh, activeWarehouseContext, filters.warehouse)) continue;

    const desc = String(s['DESCRIPTION / SHORT TEXT'] || '').trim();
    const pn = String(s['N.S / PART NUMBER'] || '').trim();
    const pk = resolvePartKey(pn, desc);
    if (!pk.partKey) continue;

    const qty = Math.max(0, parseNumericQty(s['STOCK']));
    const stockEqMatch = resolveStockToEquipments(s, equipIndex);

    // Se a categoria atual oculta este item de stock, registar o aviso para o equipamento
    if (!matchesCategoryFilter(filters.category, cat, desc)) {
      if (qty > 0 && matchesPartSearch(pn, desc, filters.partQuery)) {
        for (const eq of [...stockEqMatch.directEquipments, ...stockEqMatch.compatibleEquipments]) {
          let set = otherCatStockByEquip.get(eq.equipmentKey);
          if (!set) {
            set = new Set<string>();
            otherCatStockByEquip.set(eq.equipmentKey, set);
          }
          set.add(pk.partKey);
        }
      }
      continue;
    }
    if (!matchesPartSearch(pn, desc, filters.partQuery)) continue;

    stockPnSet.add(pk.partKey);
    const acc = getOrCreatePart(
      pk.partKey,
      pk.partNumber,
      pk.description,
      cat || 'OUTROS',
      String(s['UN. M'] || 'UN').trim()
    );
    acc.hasStockRecord = true;
    acc.stockRows.push(s);
    acc.warehousesSet.add(wh);

    const eur = getTotalEur(s); // REGRA ABSOLUTA: só "TOTAL PRICE EUR" > 0 (e 0 se stock <= 0)
    acc.stockQty += qty;
    acc.stockEur = Math.round((acc.stockEur + eur) * 100) / 100;
    if (qty > 0 && eur <= 0) {
      acc.stockLinesWithoutEur += 1;
    }

    const loc = String(s['LOCATION'] || '').trim() || '—';
    const whLocKey = `${wh}|${loc}`;
    const existingWhLoc = acc.stockByWarehouseMap.get(whLocKey);
    if (existingWhLoc) {
      existingWhLoc.qty += qty;
      existingWhLoc.eur = Math.round((existingWhLoc.eur + eur) * 100) / 100;
    } else {
      acc.stockByWarehouseMap.set(whLocKey, {
        warehouse: wh,
        location: loc,
        qty,
        eur,
        status: String(s['STATUS'] || (qty <= 0 ? 'STOCK ZERO' : 'STOCK NORMAL')).trim(),
      });
    }

    // Equipamentos compatíveis declarados no stock
    const declaredCandidates = [
      s['FLEET Nº'],
      s['MACHINE BRAND & MODEL'],
      s['CROSS REFERENCE'],
    ];
    for (const c of declaredCandidates) {
      const txt = String(c || '').trim();
      if (txt && !isInvalidRawCode(txt)) {
        acc.declaredCompatibleSet.add(txt);
      }
    }

    // Associar Stock Direto (Fleet/Asset) ao equipamento
    for (const eq of stockEqMatch.directEquipments) {
      acc.directStockEquipKeys.add(eq.equipmentKey);
      if (eqMatchesNonWarehouseFilters(eq)) {
        inScopeEquipKeys.add(eq.equipmentKey);
      }
      let eqMap = equipDirectStockMap.get(eq.equipmentKey);
      if (!eqMap) {
        eqMap = new Map<string, EquipDirectStockEntry>();
        equipDirectStockMap.set(eq.equipmentKey, eqMap);
      }
      if (!eqMap.has(pk.partKey)) {
        eqMap.set(pk.partKey, {
          partKey: pk.partKey,
          partNumber: pk.partNumber,
          description: pk.description,
        });
      }
    }

    // Associar Stock Compatível (Marca & Modelo com stock > 0) ao equipamento
    if (qty > 0 && stockEqMatch.compatibleEquipments.length > 0) {
      const stInfo = getStockInfoForPart(pk.partKey);
      for (const eq of stockEqMatch.compatibleEquipments) {
        let compMap = equipCompatibleStockMap.get(eq.equipmentKey);
        if (!compMap) {
          compMap = new Map<string, EquipmentCompatibleStockItem>();
          equipCompatibleStockMap.set(eq.equipmentKey, compMap);
        }
        if (!compMap.has(pk.partKey)) {
          compMap.set(pk.partKey, {
            partKey: pk.partKey,
            partNumber: pk.partNumber,
            description: pk.description,
            unit: stInfo.unit,
            currentStockQty: stInfo.qty,
            stockLocations: stInfo.locations,
            stockStatus: stInfo.status,
            stockEur: stInfo.eur,
            declaredText: stockEqMatch.declaredText,
          });
        }
      }
    }
  }

  // Qualidade dos dados
  const dqIssues: DataQualityIssue[] = [];
  const dqCounts = {
    rdasWithoutFleetOrAsset: 0,
    rdasWithRentalFleet: 0,
    equipmentNotFoundInBase: 0,
    approximateMatches: 0,
    saidasWithoutEquipment: 0,
    unmatchedPartNumbers: 0,
    invalidDates: 0,
  };

  // 3. Processar ENTRADAS para determinar Origem (RDA / INVENTÁRIO / AVULSA / TRANSFERÊNCIA) (O(En))
  for (let i = 0; i < rawEntradas.length; i++) {
    const e = rawEntradas[i];
    if (!e || (e as any)._deleted === true || (e as any)._deleted === 'true') continue;
    const cat = String(e['CATEGORIA'] || '').trim();
    if (cat) optCategories.add(cat.toUpperCase());

    const wh = determineRecordWarehouse(e as any, 'PEMBA');
    if (!matchesWarehouse(wh, activeWarehouseContext, filters.warehouse)) continue;

    const desc = String(e['DESCRIPTION / SHORT TEXT'] || '').trim();
    const pn = String(e['N.S / PART NUMBER'] || '').trim();
    if (!matchesCategoryFilter(filters.category, cat, desc)) continue;
    if (!matchesPartSearch(pn, desc, filters.partQuery)) continue;

    const pk = resolvePartKey(pn, desc);
    if (!pk.partKey) continue;

    const rawDate = e['DATA RECEPÇÃO'] || e['RECEPTION DATE'] || e['DATE'];
    const parsedDate = parseDateFlexible(rawDate);
    if (rawDate && String(rawDate).trim() && !parsedDate) {
      dqCounts.invalidDates += 1;
      dqIssues.push({
        id: `dq-ent-date-${i}`,
        category: 'INVALID_DATE',
        source: 'ENTRADA',
        reference: String(e['Nº RDA'] || e['Nº PO'] || `Linha ${e._rowNumber || i + 1}`),
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: String(rawDate),
        detail: 'Data de entrada inválida ou não reconhecida',
        date: String(rawDate),
        warehouse: wh,
      });
    }

    const origin = classifyEntradaOrigin(e);
    const acc = getOrCreatePart(
      pk.partKey,
      pk.partNumber,
      pk.description,
      cat || 'OUTROS',
      String(e['UN. M'] || 'UN').trim()
    );
    acc.hasEntradaRecord = true;
    acc.originsSet.add(origin);
    acc.warehousesSet.add(wh);
  }

  // Regra: se o item está em stock sem nenhum registo de entrada, a origem é INVENTÁRIO
  partsMap.forEach((acc) => {
    if (acc.hasStockRecord && !acc.hasEntradaRecord) {
      acc.originsSet.add('INVENTARIO');
    }
  });

  // Estruturas de trabalho por equipamento e para cruzamento RDA → Saída
  interface WorkingRdaItem {
    id: string;
    rdaNo: string;
    rdaDate: string;
    timestamp: number;
    partKey: string;
    partNumber: string;
    description: string;
    qtyRequested: number;
    qtyReceived: number;
    qtyPending: number;
    status: string;
    equipmentKey: string | null;
    equipmentLabel: string;
    matchType: RdaMatchType;
    warehouse: WarehouseId;
    project: string;
    requestor: string;
    remainingForAllocation: number;
  }

  interface WorkingSaidaItem {
    id: string;
    date: string;
    timestamp: number;
    partKey: string;
    partNumber: string;
    description: string;
    qty: number;
    equipmentKey: string | null;
    equipmentLabel: string;
    workOrder: string;
    requestor: string;
    warehouse: WarehouseId;
    remainingQty: number;
  }

  const rdasByPart = new Map<string, WorkingRdaItem[]>();
  const saidasByPart = new Map<string, WorkingSaidaItem[]>();

  // Equipamento accumulator map
  const equipAccMap = new Map<string, EquipmentReportRow>();
  const getOrCreateEquipRow = (eq: IndexedEquipment): EquipmentReportRow => {
    let row = equipAccMap.get(eq.equipmentKey);
    if (!row) {
      row = {
        equipmentKey: eq.equipmentKey,
        label: eq.label,
        fleetNo: eq.fleetNo,
        assetNo: eq.assetNo,
        plateNo: eq.plateNo,
        serialNo: eq.serialNo,
        typeEquipment: eq.typeEquipment,
        brandModel: eq.brandModel,
        project: eq.project,
        situation: eq.situation,
        warehouse: eq.warehouse,
        rdaCount: 0,
        pendingRdaCount: 0,
        hasPendingRda: false,
        qtyRequested: 0,
        qtyReceived: 0,
        qtyPending: 0,
        qtyExitedSameEquip: 0,
        qtyExitedOtherEquip: 0,
        balance: 0,
        hasApproximateMatch: false,
        hasMovement: false,
        inStockPartsCount: 0,
        hasMaterialInStock: false,
        directStockPartsCount: 0,
        distinctPartsCount: 0,
        totalMaterialsCurrentStockQty: 0,
        materials: [],
        compatibleStockItems: [],
        otherCategoriesStockCount: 0,
        otherCategoriesPendingRdaCount: 0,
        rdas: [],
        saidas: [],
      };
      equipAccMap.set(eq.equipmentKey, row);
    }
    return row;
  };

  // Track equipments that received ANY RDA or Saída (for Section D)
  const equipWithRdaSet = new Set<string>();
  const equipSaidaSummaryMap = new Map<string, { count: number; qty: number }>();

  let totalQtyRequested = 0;
  let totalQtyReceived = 0;
  let totalQtyPending = 0;

  // 4. Processar RDAs (O(R))
  for (let i = 0; i < rawRdas.length; i++) {
    const r = rawRdas[i];
    if (!r || (r as any)._deleted === true || (r as any)._deleted === 'true') continue;

    const status = String(r['STATUS'] || '').trim().toUpperCase();
    if (status) optRdaStatuses.add(status);
    if (!filters.includeCanceledRda && isCanceledRda(r)) continue;
    if (filters.rdaStatus !== 'ALL' && status !== stripAccentsUpper(filters.rdaStatus)) continue;

    const cat = String(r['CATEGORIA'] || '').trim();
    if (cat) optCategories.add(cat.toUpperCase());

    const wh = determineRecordWarehouse(r as any, 'PEMBA');
    if (!matchesWarehouse(wh, activeWarehouseContext, filters.warehouse)) continue;

    const desc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim();
    const pn = String(r['N.S PART NUMBER'] || (r as any)['N.S / PART NUMBER'] || '').trim();
    if (!matchesCategoryFilter(filters.category, cat, desc)) {
      if (matchesPartSearch(pn, desc, filters.partQuery)) {
        const qReqOther = Math.max(0, parseNumericQty(r['QTD REQUESTED']));
        const qRecOther = Math.max(0, parseNumericQty(r['QTD RECEIVED']));
        const pendOther = evaluateRdaPending(status, qReqOther, qRecOther, r['QTD PENDING']);
        if (pendOther.isPending) {
          const resOther = resolveRdaToEquipment(r, equipIndex, filters.exactOnly);
          if (resOther.equipment) {
            otherCatPendingRdaByEquip.set(
              resOther.equipment.equipmentKey,
              (otherCatPendingRdaByEquip.get(resOther.equipment.equipmentKey) || 0) + 1
            );
          }
        }
      }
      continue;
    }
    if (!matchesPartSearch(pn, desc, filters.partQuery)) continue;

    const rdaDateRaw = r['RDA DATE'] || (r as any)['DATE'];
    const parsedDate = parseDateFlexible(rdaDateRaw);
    if (rdaDateRaw && String(rdaDateRaw).trim() && !parsedDate) {
      dqCounts.invalidDates += 1;
      dqIssues.push({
        id: `dq-rda-date-${i}`,
        category: 'INVALID_DATE',
        source: 'RDA',
        reference: String(r['Nº RDA'] || `Linha ${r._rowNumber || i + 1}`),
        partNumber: pn,
        description: desc,
        rawValue: String(rdaDateRaw),
        detail: 'Data de RDA inválida ou não reconhecida',
        date: String(rdaDateRaw),
        warehouse: wh,
      });
    }
    if (!isDateInRange(parsedDate)) continue;

    const pk = resolvePartKey(pn, desc);
    if (!pk.partKey) continue;

    const resEq = resolveRdaToEquipment(r, equipIndex, filters.exactOnly);
    const rdaNo = String(r['Nº RDA'] || '').trim() || `RDA#${r._rowNumber || i + 1}`;
    const rdaDateFmt = formatDateIsoShort(parsedDate, rdaDateRaw);

    // Qualidade dos dados da RDA
    if (resEq.missingFleetAndAsset) {
      dqCounts.rdasWithoutFleetOrAsset += 1;
      dqIssues.push({
        id: `dq-rda-nofleet-${i}`,
        category: 'RDA_NO_FLEET_ASSET',
        source: 'RDA',
        reference: rdaNo,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: resEq.rawMachineText || '—',
        detail: 'RDA sem Fleet Nº nem Asset Nº preenchido',
        date: rdaDateFmt,
        warehouse: wh,
      });
    }
    if (resEq.isRentalFleet) {
      dqCounts.rdasWithRentalFleet += 1;
      dqIssues.push({
        id: `dq-rda-rental-${i}`,
        category: 'RDA_RENTAL_FLEET',
        source: 'RDA',
        reference: rdaNo,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: `FLEET: ${resEq.rawFleet}${resEq.rawAsset ? ` / ASSET: ${resEq.rawAsset}` : ''}`,
        detail: resEq.equipment
          ? 'RDA com Fleet "RENTAL" (resolvido via Asset Nº)'
          : 'RDA com Fleet "RENTAL" sem Asset Nº válido para identificar o equipamento',
        date: rdaDateFmt,
        warehouse: wh,
      });
    }
    if (resEq.unmatchedExplicitCode) {
      dqCounts.equipmentNotFoundInBase += 1;
      dqIssues.push({
        id: `dq-rda-noeq-${i}`,
        category: 'EQUIPMENT_NOT_FOUND',
        source: 'RDA',
        reference: rdaNo,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: [resEq.rawFleet, resEq.rawAsset].filter(Boolean).join(' / '),
        detail: 'Código de equipamento na RDA não existe na base de equipamentos',
        date: rdaDateFmt,
        warehouse: wh,
      });
    }
    if (resEq.matchType === 'APPROXIMATE' && resEq.equipment) {
      dqCounts.approximateMatches += 1;
      dqIssues.push({
        id: `dq-rda-approx-${i}`,
        category: 'APPROXIMATE_MATCH',
        source: 'RDA',
        reference: rdaNo,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: `${resEq.rawMachineText} → ${resEq.equipment.label}`,
        detail: 'Associação aproximada por texto de Marca/Modelo (sem Fleet/Asset exato)',
        date: rdaDateFmt,
        warehouse: wh,
      });
    }
    if (pk.hasValidPn && !stockPnSet.has(pk.partKey)) {
      dqCounts.unmatchedPartNumbers += 1;
      dqIssues.push({
        id: `dq-rda-nopn-${i}`,
        category: 'UNMATCHED_PN',
        source: 'RDA',
        reference: rdaNo,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: pk.partNumber,
        detail: 'Part Number da RDA não encontrado na folha STOCK',
        date: rdaDateFmt,
        warehouse: wh,
      });
    }

    // Se houver filtro de equipamento ativo (projeto/tipo/pesquisa exata), filtrar RDAs fora do equipamento
    const hasEquipFilter =
      filters.project !== 'ALL' ||
      filters.equipmentType !== 'ALL' ||
      filters.equipmentExactQuery.trim().length > 0;
    if (hasEquipFilter) {
      if (!resEq.equipment || !inScopeEquipKeys.has(resEq.equipment.equipmentKey)) {
        continue;
      }
    }

    const qtyReq = Math.max(0, parseNumericQty(r['QTD REQUESTED']));
    const qtyRec = Math.max(0, parseNumericQty(r['QTD RECEIVED']));
    const pendEval = evaluateRdaPending(status, qtyReq, qtyRec, r['QTD PENDING']);
    const qtyPend = pendEval.qtyPending;
    const isPendingRda = pendEval.isPending;

    totalQtyRequested += qtyReq;
    totalQtyReceived += qtyRec;
    totalQtyPending += qtyPend;

    const acc = getOrCreatePart(
      pk.partKey,
      pk.partNumber,
      pk.description,
      cat || 'OUTROS',
      String(r['UN. M'] || 'UN').trim()
    );
    acc.hasAnyRda = true;
    acc.totalRequestedQty += qtyReq;
    acc.totalReceivedQty += qtyRec;
    acc.warehousesSet.add(wh);

    const workRda: WorkingRdaItem = {
      id: String(r._id || `rda-${i}`),
      rdaNo,
      rdaDate: rdaDateFmt,
      timestamp: parsedDate ? parsedDate.getTime() : 0,
      partKey: pk.partKey,
      partNumber: pk.partNumber,
      description: pk.description,
      qtyRequested: qtyReq,
      qtyReceived: qtyRec,
      qtyPending: qtyPend,
      status: status || '—',
      equipmentKey: resEq.equipment ? resEq.equipment.equipmentKey : null,
      equipmentLabel: resEq.equipment ? resEq.equipment.label : '',
      matchType: resEq.matchType,
      warehouse: wh,
      project: String(r['PROJECT'] || '').trim(),
      requestor: String(r['REQUESTOR'] || '').trim(),
      remainingForAllocation: Math.max(qtyReq, qtyRec),
    };

    const pRdaList = rdasByPart.get(pk.partKey);
    if (pRdaList) pRdaList.push(workRda);
    else rdasByPart.set(pk.partKey, [workRda]);

    if (resEq.equipment) {
      acc.hasRdaForEquipment = true;
      equipWithRdaSet.add(resEq.equipment.equipmentKey);

      const eqRdaSummary = acc.rdaByEquip.get(resEq.equipment.equipmentKey);
      if (eqRdaSummary) {
        eqRdaSummary.qtyRequested += qtyReq;
        eqRdaSummary.qtyReceived += qtyRec;
        eqRdaSummary.rdaCount += 1;
        if (resEq.matchType === 'APPROXIMATE') eqRdaSummary.hasApproximate = true;
      } else {
        acc.rdaByEquip.set(resEq.equipment.equipmentKey, {
          equipmentKey: resEq.equipment.equipmentKey,
          label: resEq.equipment.label,
          qtyRequested: qtyReq,
          qtyReceived: qtyRec,
          rdaCount: 1,
          hasApproximate: resEq.matchType === 'APPROXIMATE',
        });
      }

      // Se o equipamento recebeu RDA neste armazém e cumpre projeto/tipo/pesquisa, garantir que fica no escopo!
      if (eqMatchesNonWarehouseFilters(resEq.equipment)) {
        inScopeEquipKeys.add(resEq.equipment.equipmentKey);
      }

      const stInfo = getStockInfoForPart(workRda.partKey);
      const eqRow = getOrCreateEquipRow(resEq.equipment);
      eqRow.rdaCount += 1;
      if (isPendingRda) eqRow.pendingRdaCount += 1;
      eqRow.qtyRequested += qtyReq;
      eqRow.qtyReceived += qtyRec;
      eqRow.qtyPending += qtyPend;
      if (resEq.matchType === 'APPROXIMATE') eqRow.hasApproximateMatch = true;
      eqRow.rdas.push({
        id: workRda.id,
        rdaNo: workRda.rdaNo,
        rdaDate: workRda.rdaDate,
        rdaTimestamp: workRda.timestamp,
        partKey: workRda.partKey,
        partNumber: workRda.partNumber,
        description: workRda.description,
        qtyRequested: qtyReq,
        qtyReceived: qtyRec,
        qtyPending: qtyPend,
        isPending: isPendingRda,
        poNo: String(r['PO Nº'] || '').trim(),
        supplier: String(r['SUPPLIER NAME'] || '').trim(),
        status: workRda.status,
        matchType: resEq.matchType,
        warehouse: wh,
        project: workRda.project,
        requestor: workRda.requestor,
        currentStockQty: stInfo.qty,
        stockLocations: stInfo.locations,
      });
    }
  }

  // 5. Processar SAÍDAS (excluindo TRANSFERÊNCIA, AJUSTE e INVENTÁRIO) (O(O))
  let totalQtyExited = 0;
  let totalQtyExitedToEquip = 0;
  let totalQtyGeneralConsumption = 0;

  for (let i = 0; i < rawSaidas.length; i++) {
    const s = rawSaidas[i];
    if (!s || (s as any)._deleted === true || (s as any)._deleted === 'true') continue;
    if (isExcludedSaidaOperation(s)) continue;

    const cat = String(s['CATEGORIA'] || '').trim();
    if (cat) optCategories.add(cat.toUpperCase());

    const wh = determineRecordWarehouse(s as any, 'PEMBA');
    if (!matchesWarehouse(wh, activeWarehouseContext, filters.warehouse)) continue;

    const desc = String(s['DESCRIPTION / SHORT TEXT'] || '').trim();
    const pn = String(s['N.S / PART NUMBER'] || '').trim();
    if (!matchesCategoryFilter(filters.category, cat, desc)) continue;
    if (!matchesPartSearch(pn, desc, filters.partQuery)) continue;

    const parsedDate = parseDateFlexible(s['DATE']);
    if (s['DATE'] && String(s['DATE']).trim() && !parsedDate) {
      dqCounts.invalidDates += 1;
      dqIssues.push({
        id: `dq-sai-date-${i}`,
        category: 'INVALID_DATE',
        source: 'SAIDA',
        reference: String(s['ORDEM DE TRABALHO'] || s['Nº ORDEM DE TRABALHO'] || `Linha ${s._rowNumber || i + 1}`),
        partNumber: pn,
        description: desc,
        rawValue: String(s['DATE']),
        detail: 'Data de saída inválida ou não reconhecida',
        date: String(s['DATE']),
        warehouse: wh,
      });
    }
    if (!isDateInRange(parsedDate)) continue;

    const pk = resolvePartKey(pn, desc);
    if (!pk.partKey) continue;

    const qty = Math.max(0, parseNumericQty(s['QTD']));
    if (qty <= 0) continue;

    const resEq = resolveSaidaToEquipment(s, equipIndex);
    const dateFmt = formatDateIsoShort(parsedDate, s['DATE']);
    const workOrder = String(s['ORDEM DE TRABALHO'] || s['Nº ORDEM DE TRABALHO'] || '').trim();
    const requestor = String(s['REQUESTOR'] || '').trim();

    if (resEq.isGeneralConsumption) {
      dqCounts.saidasWithoutEquipment += 1;
      dqIssues.push({
        id: `dq-sai-noeq-${i}`,
        category: 'SAIDA_NO_EQUIPMENT',
        source: 'SAIDA',
        reference: workOrder || `Linha ${s._rowNumber || i + 1}`,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: 'Consumo geral',
        detail: 'Saída registada sem equipamento (conta como consumo geral)',
        date: dateFmt,
        warehouse: wh,
      });
    } else if (resEq.unmatchedExplicitCode) {
      dqCounts.equipmentNotFoundInBase += 1;
      dqIssues.push({
        id: `dq-sai-notfound-${i}`,
        category: 'EQUIPMENT_NOT_FOUND',
        source: 'SAIDA',
        reference: workOrder || `Linha ${s._rowNumber || i + 1}`,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: [resEq.rawFleet, resEq.rawAsset, resEq.rawPlate].filter(Boolean).join(' / '),
        detail: 'Equipamento indicado na saída não foi encontrado na base de equipamentos',
        date: dateFmt,
        warehouse: wh,
      });
    }

    if (pk.hasValidPn && !stockPnSet.has(pk.partKey)) {
      dqCounts.unmatchedPartNumbers += 1;
      dqIssues.push({
        id: `dq-sai-nopn-${i}`,
        category: 'UNMATCHED_PN',
        source: 'SAIDA',
        reference: workOrder || `Linha ${s._rowNumber || i + 1}`,
        partNumber: pk.partNumber,
        description: pk.description,
        rawValue: pk.partNumber,
        detail: 'Part Number da saída não encontrado na folha STOCK',
        date: dateFmt,
        warehouse: wh,
      });
    }

    const hasEquipFilter =
      filters.project !== 'ALL' ||
      filters.equipmentType !== 'ALL' ||
      filters.equipmentExactQuery.trim().length > 0;

    // Nota: guardamos TODAS as saídas do partKey em saidasByPart para poder detetar desvios
    // de RDAs de um equipamento A que saíram para um equipamento B mesmo quando se filtra por A!
    const workSaida: WorkingSaidaItem = {
      id: String(s._id || `saida-${i}`),
      date: dateFmt,
      timestamp: parsedDate ? parsedDate.getTime() : 0,
      partKey: pk.partKey,
      partNumber: pk.partNumber,
      description: pk.description,
      qty,
      equipmentKey: resEq.equipment ? resEq.equipment.equipmentKey : null,
      equipmentLabel: resEq.equipment ? resEq.equipment.label : '',
      workOrder,
      requestor,
      warehouse: wh,
      remainingQty: qty,
    };

    const pSaidaList = saidasByPart.get(pk.partKey);
    if (pSaidaList) pSaidaList.push(workSaida);
    else saidasByPart.set(pk.partKey, [workSaida]);

    // Filtragem de estatísticas globais quando há filtro de equipamento ativo
    if (hasEquipFilter) {
      if (!resEq.equipment || !inScopeEquipKeys.has(resEq.equipment.equipmentKey)) {
        continue;
      }
    }

    totalQtyExited += qty;

    const acc = getOrCreatePart(
      pk.partKey,
      pk.partNumber,
      pk.description,
      cat || 'OUTROS',
      String(s['UN. M'] || 'UN').trim()
    );
    acc.warehousesSet.add(wh);

    if (resEq.equipment) {
      // Se o equipamento recebeu saída neste armazém e cumpre projeto/tipo/pesquisa, garantir que fica no escopo!
      if (eqMatchesNonWarehouseFilters(resEq.equipment)) {
        inScopeEquipKeys.add(resEq.equipment.equipmentKey);
      }

      totalQtyExitedToEquip += qty;
      acc.totalAppliedQty += qty;

      const ts = parsedDate ? parsedDate.getTime() : 0;
      if (ts >= acc.lastAppliedTs) {
        acc.lastAppliedTs = ts;
        acc.lastAppliedDate = dateFmt;
      }

      const eqUsage = acc.appliedByEquip.get(resEq.equipment.equipmentKey);
      if (eqUsage) {
        eqUsage.qty += qty;
        eqUsage.applicationCount += 1;
        if (ts >= eqUsage.lastTimestamp) {
          eqUsage.lastTimestamp = ts;
          eqUsage.lastDate = dateFmt;
        }
      } else {
        acc.appliedByEquip.set(resEq.equipment.equipmentKey, {
          equipmentKey: resEq.equipment.equipmentKey,
          label: resEq.equipment.label,
          fleetNo: resEq.equipment.fleetNo,
          assetNo: resEq.equipment.assetNo,
          qty,
          applicationCount: 1,
          lastDate: dateFmt,
          lastTimestamp: ts,
        });
      }

      const eqSum = equipSaidaSummaryMap.get(resEq.equipment.equipmentKey);
      if (eqSum) {
        eqSum.count += 1;
        eqSum.qty += qty;
      } else {
        equipSaidaSummaryMap.set(resEq.equipment.equipmentKey, { count: 1, qty });
      }
    } else {
      // Sem equipamento válido na base -> consumo geral (NÃO conta como aplicação a equipamento)
      totalQtyGeneralConsumption += qty;
      acc.totalGeneralConsumptionQty += qty;
    }
  }

  // 6. Cruzamento RDA → Saída (Mesmo Equipamento vs Desvio para Outro Equipamento) — O(R + O) por PN
  const deviations: DeviationRow[] = [];
  let totalDeviatedQty = 0;

  const allPartKeysWithMovements = new Set<string>([
    ...rdasByPart.keys(),
    ...saidasByPart.keys(),
  ]);

  allPartKeysWithMovements.forEach((partKey) => {
    const pRdas = (rdasByPart.get(partKey) || [])
      .filter((r) => r.equipmentKey !== null)
      .sort((a, b) => a.timestamp - b.timestamp);

    const pSaidas = (saidasByPart.get(partKey) || [])
      .filter((s) => s.equipmentKey !== null)
      .sort((a, b) => a.timestamp - b.timestamp);

    // Agrupar RDAs por equipmentKey para acesso O(1)
    const rdasByEquipLocal = new Map<string, WorkingRdaItem[]>();
    for (const r of pRdas) {
      if (!r.equipmentKey) continue;
      const list = rdasByEquipLocal.get(r.equipmentKey);
      if (list) list.push(r);
      else rdasByEquipLocal.set(r.equipmentKey, [r]);
    }

    // Passo 1: Alocar saídas que foram para o MESMO equipamento da RDA
    for (const s of pSaidas) {
      if (!s.equipmentKey) continue;
      const eqObj = equipIndex.byKey.get(s.equipmentKey);
      if (!eqObj) continue;

      const sameEquipRdas = rdasByEquipLocal.get(s.equipmentKey);
      let matchedRdaNo: string | undefined;

      if (sameEquipRdas && sameEquipRdas.length > 0) {
        for (const r of sameEquipRdas) {
          if (s.remainingQty <= 0) break;
          if (r.remainingForAllocation <= 0) continue;
          const alloc = Math.min(s.remainingQty, r.remainingForAllocation);
          r.remainingForAllocation -= alloc;
          s.remainingQty -= alloc;
          if (!matchedRdaNo) matchedRdaNo = r.rdaNo;
        }
      }

      // Registar saída aplicada diretamente a este equipamento (se estiver no escopo)
      if (inScopeEquipKeys.has(eqObj.equipmentKey)) {
        const stInfo = getStockInfoForPart(s.partKey);
        const eqRow = getOrCreateEquipRow(eqObj);
        eqRow.qtyExitedSameEquip += s.qty;
        eqRow.saidas.push({
          id: `${s.id}-same`,
          date: s.date,
          timestamp: s.timestamp,
          partKey: s.partKey,
          partNumber: s.partNumber,
          description: s.description,
          qty: s.qty,
          destinationEquipmentKey: eqObj.equipmentKey,
          destinationEquipmentLabel: eqObj.label,
          relation: 'SAME_EQUIPMENT',
          rdaNoRef: matchedRdaNo,
          workOrder: s.workOrder,
          requestor: s.requestor,
          warehouse: s.warehouse,
          currentStockQty: stInfo.qty,
          stockLocations: stInfo.locations,
        });
      }
    }

    // Passo 2: Saídas remanescentes (que foram para equipamento B sem RDA aberta de B)
    // cruzam contra RDAs abertas de equipamento A (A !== B) -> DESVIO RDA → SAÍDA!
    for (const s of pSaidas) {
      if (s.remainingQty <= 0 || !s.equipmentKey) continue;
      const destEquipKey = s.equipmentKey;
      const destEquipLabel = s.equipmentLabel;

      for (const r of pRdas) {
        if (s.remainingQty <= 0) break;
        if (!r.equipmentKey || r.equipmentKey === destEquipKey) continue;
        if (r.remainingForAllocation <= 0) continue;
        // Só considerar desvio se a saída ocorreu no mesmo dia ou após a RDA (ou se uma das datas faltar)
        if (r.timestamp > 0 && s.timestamp > 0 && s.timestamp < r.timestamp - 86400000) {
          continue;
        }

        const deviatedQty = Math.min(s.remainingQty, r.remainingForAllocation);
        r.remainingForAllocation -= deviatedQty;
        s.remainingQty -= deviatedQty;
        totalDeviatedQty += deviatedQty;

        deviations.push({
          id: `dev-${r.id}-${s.id}`,
          rdaNo: r.rdaNo,
          rdaDate: r.rdaDate,
          partKey: r.partKey,
          partNumber: r.partNumber,
          description: r.description,
          qty: deviatedQty,
          requestedEquipmentKey: r.equipmentKey,
          requestedEquipmentLabel: r.equipmentLabel,
          destinationEquipmentKey: destEquipKey,
          destinationEquipmentLabel: destEquipLabel,
          saidaDate: s.date,
          warehouse: s.warehouse,
          matchType: r.matchType,
        });

        const reqEqObj = equipIndex.byKey.get(r.equipmentKey);
        if (reqEqObj && inScopeEquipKeys.has(reqEqObj.equipmentKey)) {
          const stInfo = getStockInfoForPart(s.partKey);
          const reqEqRow = getOrCreateEquipRow(reqEqObj);
          reqEqRow.qtyExitedOtherEquip += deviatedQty;
          reqEqRow.saidas.push({
            id: `${s.id}-dev-${r.id}`,
            date: s.date,
            timestamp: s.timestamp,
            partKey: s.partKey,
            partNumber: s.partNumber,
            description: s.description,
            qty: deviatedQty,
            destinationEquipmentKey: destEquipKey,
            destinationEquipmentLabel: destEquipLabel,
            relation: 'OTHER_EQUIPMENT',
            rdaNoRef: r.rdaNo,
            workOrder: s.workOrder,
            requestor: s.requestor,
            warehouse: s.warehouse,
            currentStockQty: stInfo.qty,
            stockLocations: stInfo.locations,
          });
        }
      }
    }
  });

  // Garantir que TODOS os equipamentos no escopo entram em byEquipment (incluindo os sem RDA nem saídas!)
  for (const eq of equipIndex.list) {
    if (!inScopeEquipKeys.has(eq.equipmentKey)) continue;
    getOrCreateEquipRow(eq);
  }

  // Calcular saldo, consolidar materiais + Stock Atual em cada equipamento e ordenar
  const byEquipment: EquipmentReportRow[] = [];
  equipAccMap.forEach((row) => {
    if (!inScopeEquipKeys.has(row.equipmentKey)) return;

    row.hasMovement =
      row.rdaCount > 0 || row.qtyExitedSameEquip > 0 || row.qtyExitedOtherEquip > 0;
    row.balance = Math.round((row.qtyReceived - row.qtyExitedSameEquip) * 100) / 100;
    row.rdas.sort((a, b) => b.rdaTimestamp - a.rdaTimestamp);
    row.saidas.sort((a, b) => b.timestamp - a.timestamp);

    // Consolidar todos os materiais ligados a este equipamento (Stock Direto + RDA + Aplicado + Stock Atual)
    const matMap = new Map<
      string,
      EquipmentMaterialRow & {
        lastRdaTs: number;
        lastAppliedTs: number;
        rdaSet: Set<string>;
        pendingRdaSet: Set<string>;
      }
    >();

    const getOrCreateMat = (partKey: string, partNumber: string, description: string) => {
      let m = matMap.get(partKey);
      if (!m) {
        const stInfo = getStockInfoForPart(partKey);
        m = {
          partKey,
          partNumber,
          description,
          unit: stInfo.unit,
          hasRda: false,
          hasPendingRda: false,
          pendingRdaNumbers: [],
          hasApplied: false,
          hasDirectStock: false,
          rdaCount: 0,
          rdaNumbers: [],
          qtyRequested: 0,
          qtyReceived: 0,
          qtyPending: 0,
          qtyAppliedSameEquip: 0,
          qtyDeviatedOtherEquip: 0,
          applicationCount: 0,
          lastRdaDate: '',
          lastAppliedDate: '',
          currentStockQty: stInfo.qty,
          hasStockRecord: stInfo.hasRecord,
          stockStatus: stInfo.status,
          stockLocations: stInfo.locations,
          stockEur: stInfo.eur,
          lastRdaTs: 0,
          lastAppliedTs: 0,
          rdaSet: new Set<string>(),
          pendingRdaSet: new Set<string>(),
        };
        matMap.set(partKey, m);
      } else {
        if (!m.partNumber && partNumber) m.partNumber = partNumber;
        if (!m.description && description) m.description = description;
      }
      return m;
    };

    // 1) Stock declarado diretamente para este equipamento (Fleet/Asset na folha STOCK)
    const directStockEntries = equipDirectStockMap.get(row.equipmentKey);
    if (directStockEntries) {
      directStockEntries.forEach((entry) => {
        const m = getOrCreateMat(entry.partKey, entry.partNumber, entry.description);
        m.hasDirectStock = true;
      });
    }

    // 2) Materiais requisitados por RDA
    for (const r of row.rdas) {
      const m = getOrCreateMat(r.partKey, r.partNumber, r.description);
      m.hasRda = true;
      if (r.isPending) {
        m.hasPendingRda = true;
        if (r.rdaNo) m.pendingRdaSet.add(r.rdaNo);
      }
      m.rdaCount += 1;
      if (r.rdaNo) m.rdaSet.add(r.rdaNo);
      m.qtyRequested = Math.round((m.qtyRequested + r.qtyRequested) * 100) / 100;
      m.qtyReceived = Math.round((m.qtyReceived + r.qtyReceived) * 100) / 100;
      m.qtyPending = Math.round((m.qtyPending + r.qtyPending) * 100) / 100;
      if (r.rdaTimestamp >= m.lastRdaTs) {
        m.lastRdaTs = r.rdaTimestamp;
        m.lastRdaDate = r.rdaDate;
      }
    }

    // 3) Materiais aplicados via Saída
    for (const sai of row.saidas) {
      const m = getOrCreateMat(sai.partKey, sai.partNumber, sai.description);
      if (sai.relation === 'SAME_EQUIPMENT') {
        m.hasApplied = true;
        m.qtyAppliedSameEquip = Math.round((m.qtyAppliedSameEquip + sai.qty) * 100) / 100;
        m.applicationCount += 1;
        if (sai.timestamp >= m.lastAppliedTs) {
          m.lastAppliedTs = sai.timestamp;
          m.lastAppliedDate = sai.date;
        }
      } else {
        m.qtyDeviatedOtherEquip = Math.round((m.qtyDeviatedOtherEquip + sai.qty) * 100) / 100;
      }
    }

    const materials: EquipmentMaterialRow[] = Array.from(matMap.values())
      .map(({ lastRdaTs: _a, lastAppliedTs: _b, rdaSet, pendingRdaSet, ...clean }) => ({
        ...clean,
        rdaNumbers: Array.from(rdaSet),
        pendingRdaNumbers: Array.from(pendingRdaSet),
      }))
      .sort(
        (a, b) =>
          Number(b.hasPendingRda) - Number(a.hasPendingRda) ||
          Number(b.currentStockQty > 0) - Number(a.currentStockQty > 0) ||
          b.qtyRequested + b.qtyAppliedSameEquip - (a.qtyRequested + a.qtyAppliedSameEquip) ||
          a.partNumber.localeCompare(b.partNumber)
      );

    // Peças compatíveis por Marca & Modelo (apenas as que ainda não estão em materials)
    const compMap = equipCompatibleStockMap.get(row.equipmentKey);
    const compatibleStockItems: EquipmentCompatibleStockItem[] = compMap
      ? Array.from(compMap.values())
          .filter((item) => !matMap.has(item.partKey) && item.currentStockQty > 0)
          .sort((a, b) => b.currentStockQty - a.currentStockQty || a.partNumber.localeCompare(b.partNumber))
      : [];

    row.materials = materials;
    row.compatibleStockItems = compatibleStockItems;
    row.distinctPartsCount = materials.length;
    row.inStockPartsCount = materials.filter((m) => m.currentStockQty > 0).length;
    row.directStockPartsCount = materials.filter((m) => m.hasDirectStock && m.currentStockQty > 0).length;
    row.hasMaterialInStock = row.inStockPartsCount > 0;
    row.hasPendingRda = row.pendingRdaCount > 0 || row.qtyPending > 0;
    row.totalMaterialsCurrentStockQty =
      Math.round(materials.reduce((sum, m) => sum + m.currentStockQty, 0) * 100) / 100;
    row.otherCategoriesStockCount = otherCatStockByEquip.get(row.equipmentKey)?.size || 0;
    row.otherCategoriesPendingRdaCount = otherCatPendingRdaByEquip.get(row.equipmentKey) || 0;

    byEquipment.push(row);
  });

  byEquipment.sort(
    (a, b) =>
      Number(b.hasMovement || b.hasMaterialInStock) - Number(a.hasMovement || a.hasMaterialInStock) ||
      Number(b.hasPendingRda) - Number(a.hasPendingRda) ||
      b.qtyRequested - a.qtyRequested ||
      b.totalMaterialsCurrentStockQty - a.totalMaterialsCurrentStockQty ||
      b.qtyExitedSameEquip - a.qtyExitedSameEquip ||
      a.label.localeCompare(b.label)
  );

  // 7. Secção D: Equipamentos SEM RDA (e subgrupo sem RDA nem saídas)
  const equipmentsWithoutRda: EquipmentWithoutRdaRow[] = [];
  let equipmentsWithoutRdaOrSaida = 0;

  for (const eq of equipIndex.list) {
    if (!inScopeEquipKeys.has(eq.equipmentKey)) continue;
    if (equipWithRdaSet.has(eq.equipmentKey)) continue;

    const saiSum = equipSaidaSummaryMap.get(eq.equipmentKey);
    const hasSaidas = Boolean(saiSum && saiSum.count > 0);
    const noMovementAtAll = !hasSaidas;
    if (noMovementAtAll) equipmentsWithoutRdaOrSaida += 1;

    equipmentsWithoutRda.push({
      equipmentKey: eq.equipmentKey,
      label: eq.label,
      fleetNo: eq.fleetNo,
      assetNo: eq.assetNo,
      plateNo: eq.plateNo,
      typeEquipment: eq.typeEquipment,
      brandModel: eq.brandModel,
      project: eq.project,
      situation: eq.situation || '—',
      company: eq.company,
      warehouse: eq.warehouse,
      hasSaidas,
      saidaCount: saiSum?.count || 0,
      saidaQty: saiSum?.qty || 0,
      noMovementAtAll,
    });
  }

  // 8. Secção E (Por Peça) + Classificações A–G + Secção F (Do Stock p/ Equipamento) + Secção G (Multi-Equipamento)
  const allPartRows: PartReportRow[] = [];
  const stockToEquipment: StockToEquipmentRow[] = [];
  const multiEquipmentParts: MultiEquipmentPartRow[] = [];

  let stockItemsWithEquipLink = 0;
  let stockItemsWithoutEquipLink = 0;
  let totalStockQty = 0;
  let totalStockEur = 0;
  let stockLinesWithoutEur = 0;

  partsMap.forEach((acc) => {
    const origins = Array.from(acc.originsSet);
    if (origins.length === 0) {
      if (acc.hasAnyRda) origins.push('RDA');
      else if (acc.hasStockRecord) origins.push('INVENTARIO');
      else origins.push('AVULSA');
    }

    const primaryOrigin: EntradaOrigin = origins.includes('RDA')
      ? 'RDA'
      : origins.includes('INVENTARIO')
      ? 'INVENTARIO'
      : origins.includes('AVULSA')
      ? 'AVULSA'
      : 'TRANSFERENCIA';

    // Filtro por Origem
    if (filters.origin !== 'ALL' && !origins.includes(filters.origin)) {
      return;
    }

    const appliedEquipments = Array.from(acc.appliedByEquip.values()).sort(
      (a, b) => b.qty - a.qty || b.lastTimestamp - a.lastTimestamp
    );
    const rdaEquipments = Array.from(acc.rdaByEquip.values()).sort(
      (a, b) => b.qtyRequested - a.qtyRequested
    );

    const hasAppliedToEquip = appliedEquipments.length > 0;
    const hasInventoryOrigin =
      acc.originsSet.has('INVENTARIO') || (acc.hasStockRecord && !acc.hasEntradaRecord);
    const hasAnyLink = acc.hasAnyRda || hasAppliedToEquip;

    // Classificação A–G (um PN pode pertencer a várias classes)
    const classes: PartClassCode[] = [];
    // A = requisitado por RDA e aplicado a equipamento
    if (acc.hasAnyRda && hasAppliedToEquip) classes.push('A');
    // B = requisitado por RDA para um equipamento mas NUNCA aplicado a nenhum equipamento
    if (acc.hasRdaForEquipment && !hasAppliedToEquip) classes.push('B');
    // C = entrou por INVENTÁRIO e nunca foi aplicado a nenhum equipamento
    if (hasInventoryOrigin && !hasAppliedToEquip) classes.push('C');
    // D = entrou por INVENTÁRIO e foi aplicado a algum equipamento
    if (hasInventoryOrigin && hasAppliedToEquip) classes.push('D');
    // E = aplicado a 2 ou mais equipamentos
    if (appliedEquipments.length >= 2) classes.push('E');
    // F = em stock sem nenhuma ligação (nem RDA nem aplicação a equipamento)
    if (acc.hasStockRecord && acc.stockQty > 0 && !hasAnyLink) classes.push('F');
    // G = stock zero com histórico de aplicação
    if (acc.stockQty <= 0 && hasAppliedToEquip) classes.push('G');

    // Filtro por Classificações A–G (se selecionadas)
    if (filters.classes.length > 0) {
      const hasMatchClass = filters.classes.some((c) => classes.includes(c));
      if (!hasMatchClass) return;
    }

    // Se há filtro de equipamento ativo, manter peças ligadas por RDA, aplicação OU stock direto do equipamento
    const hasEquipFilter =
      filters.project !== 'ALL' ||
      filters.equipmentType !== 'ALL' ||
      filters.equipmentExactQuery.trim().length > 0;
    let hasDirectStockInScope = false;
    if (hasEquipFilter && acc.directStockEquipKeys.size > 0) {
      acc.directStockEquipKeys.forEach((k) => {
        if (inScopeEquipKeys.has(k)) hasDirectStockInScope = true;
      });
    }
    if (hasEquipFilter && !hasAnyLink && !hasDirectStockInScope) {
      return;
    }

    const row: PartReportRow = {
      partKey: acc.partKey,
      partNumber: acc.partNumber,
      description: acc.description,
      category: acc.category,
      unit: acc.unit,
      stockQty: Math.round(acc.stockQty * 100) / 100,
      stockEur: Math.round(acc.stockEur * 100) / 100,
      stockByWarehouse: Array.from(acc.stockByWarehouseMap.values()),
      appliedEquipments,
      rdaEquipments,
      declaredCompatible: Array.from(acc.declaredCompatibleSet),
      origins,
      primaryOrigin,
      classes,
      totalRequestedQty: acc.totalRequestedQty,
      totalReceivedQty: acc.totalReceivedQty,
      totalAppliedQty: acc.totalAppliedQty,
      totalGeneralConsumptionQty: acc.totalGeneralConsumptionQty,
      hasAnyRda: acc.hasAnyRda,
      hasRdaForEquipment: acc.hasRdaForEquipment,
      hasInventoryOrigin,
      hasStockRecord: acc.hasStockRecord,
      lastAppliedDate: acc.lastAppliedDate,
      warehouses: Array.from(acc.warehousesSet),
    };

    allPartRows.push(row);

    if (acc.hasStockRecord) {
      if (hasAnyLink) stockItemsWithEquipLink += 1;
      else stockItemsWithoutEquipLink += 1;
      totalStockQty += row.stockQty;
      totalStockEur = Math.round((totalStockEur + row.stockEur) * 100) / 100;
      stockLinesWithoutEur += acc.stockLinesWithoutEur;
    }

    // Secção G: Multi-equipamento (>=2 equipamentos)
    if (appliedEquipments.length >= 2) {
      multiEquipmentParts.push({
        partKey: row.partKey,
        partNumber: row.partNumber,
        description: row.description,
        category: row.category,
        equipmentCount: appliedEquipments.length,
        totalAppliedQty: row.totalAppliedQty,
        stockQty: row.stockQty,
        stockEur: row.stockEur,
        equipments: appliedEquipments,
      });
    }

    // Secção F: Do Stock (Inventário / Saldo Inicial) para o Equipamento
    if (hasInventoryOrigin && hasAppliedToEquip) {
      const originLabel: 'INVENTÁRIO' | 'SALDO INICIAL' = acc.hasEntradaRecord
        ? 'INVENTÁRIO'
        : 'SALDO INICIAL';
      const pSaidas = saidasByPart.get(acc.partKey) || [];
      for (const s of pSaidas) {
        if (!s.equipmentKey || !inScopeEquipKeys.has(s.equipmentKey)) continue;
        stockToEquipment.push({
          id: `ste-${s.id}`,
          partKey: row.partKey,
          partNumber: row.partNumber,
          description: row.description,
          originLabel,
          qty: s.qty,
          equipmentKey: s.equipmentKey,
          equipmentLabel: s.equipmentLabel,
          date: s.date,
          timestamp: s.timestamp,
          warehouse: s.warehouse,
          workOrder: s.workOrder,
          requestor: s.requestor,
        });
      }
    }
  });

  allPartRows.sort(
    (a, b) => b.totalAppliedQty - a.totalAppliedQty || b.totalRequestedQty - a.totalRequestedQty || b.stockQty - a.stockQty
  );
  multiEquipmentParts.sort((a, b) => b.equipmentCount - a.equipmentCount || b.totalAppliedQty - a.totalAppliedQty);
  stockToEquipment.sort((a, b) => b.timestamp - a.timestamp);
  deviations.sort((a, b) => b.qty - a.qty);

  // 9. Secção H: Agregação das Classificações A–G
  const classOrder: PartClassCode[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  const classifications: PartClassificationSummary[] = classOrder.map((code) => {
    const meta = PART_CLASSIFICATIONS_META[code];
    const matching = allPartRows.filter((p) => p.classes.includes(code));
    let clsStockQty = 0;
    let clsStockEur = 0;
    for (const p of matching) {
      clsStockQty += p.stockQty;
      clsStockEur = Math.round((clsStockEur + p.stockEur) * 100) / 100;
    }
    return {
      code,
      shortLabel: meta.shortLabel,
      description: meta.description,
      color: meta.color,
      pnCount: matching.length,
      stockQty: Math.round(clsStockQty * 100) / 100,
      stockEur: clsStockEur,
      parts: matching,
    };
  });

  // 10. Mapa de Calor PN × Equipamento (top 20 peças multi-equipamento × top 15 equipamentos)
  const topMultiParts = multiEquipmentParts.slice(0, 20);
  const equipTotalsForHeatmap = new Map<
    string,
    { label: string; totalQty: number; totalApplications: number }
  >();
  const heatmapCells: Record<string, { qty: number; applicationCount: number; lastDate: string }> = {};
  let maxQty = 0;
  let maxApplications = 0;

  for (const mp of topMultiParts) {
    for (const u of mp.equipments) {
      const prev = equipTotalsForHeatmap.get(u.equipmentKey);
      if (prev) {
        prev.totalQty += u.qty;
        prev.totalApplications += u.applicationCount;
      } else {
        equipTotalsForHeatmap.set(u.equipmentKey, {
          label: u.label,
          totalQty: u.qty,
          totalApplications: u.applicationCount,
        });
      }
      heatmapCells[`${mp.partKey}__${u.equipmentKey}`] = {
        qty: u.qty,
        applicationCount: u.applicationCount,
        lastDate: u.lastDate,
      };
      if (u.qty > maxQty) maxQty = u.qty;
      if (u.applicationCount > maxApplications) maxApplications = u.applicationCount;
    }
  }

  const heatmapEquipments = Array.from(equipTotalsForHeatmap.entries())
    .map(([equipmentKey, info]) => ({
      equipmentKey,
      label: info.label,
      totalQty: info.totalQty,
      totalApplications: info.totalApplications,
    }))
    .sort((a, b) => b.totalApplications - a.totalApplications || b.totalQty - a.totalQty)
    .slice(0, 15);

  const heatmapMatrix: HeatmapMatrixData = {
    parts: topMultiParts.map((p) => ({
      partKey: p.partKey,
      partNumber: p.partNumber || p.description.slice(0, 20),
      description: p.description,
      totalQty: p.totalAppliedQty,
      totalApplications: p.equipments.reduce((sum, u) => sum + u.applicationCount, 0),
    })),
    equipments: heatmapEquipments,
    cells: heatmapCells,
    maxQty,
    maxApplications,
  };

  // Equipamentos em escopo com RDA
  let equipmentsWithRdaCount = 0;
  inScopeEquipKeys.forEach((k) => {
    if (equipWithRdaSet.has(k)) equipmentsWithRdaCount += 1;
  });

  const summary: ExecutiveSummary = {
    totalEquipmentsInScope: inScopeEquipKeys.size,
    equipmentsWithRda: equipmentsWithRdaCount,
    equipmentsWithoutRda: equipmentsWithoutRda.length,
    equipmentsWithoutRdaOrSaida,
    totalQtyRequested: Math.round(totalQtyRequested * 100) / 100,
    totalQtyReceived: Math.round(totalQtyReceived * 100) / 100,
    totalQtyPending: Math.round(totalQtyPending * 100) / 100,
    totalQtyExited: Math.round(totalQtyExited * 100) / 100,
    totalQtyExitedToEquip: Math.round(totalQtyExitedToEquip * 100) / 100,
    totalQtyGeneralConsumption: Math.round(totalQtyGeneralConsumption * 100) / 100,
    totalDeviationsCount: deviations.length,
    totalDeviatedQty: Math.round(totalDeviatedQty * 100) / 100,
    stockItemsWithEquipLink,
    stockItemsWithoutEquipLink,
    totalStockQty: Math.round(totalStockQty * 100) / 100,
    totalStockEur,
    stockLinesWithoutEur,
    totalPartsCount: allPartRows.length,
  };

  const dataQuality: DataQualitySummary = {
    totalIssues: dqIssues.length,
    counts: dqCounts,
    issues: dqIssues,
  };

  const filterOptions: ReportFilterOptions = {
    categories: Array.from(optCategories).sort(),
    projects: Array.from(optProjects).sort(),
    equipmentTypes: Array.from(optEquipTypes).sort(),
    rdaStatuses: Array.from(optRdaStatuses).sort(),
    situations: Array.from(optSituations).sort(),
    equipments: equipIndex.list
      .filter(
        (e) =>
          matchesWarehouse(e.warehouse, activeWarehouseContext, filters.warehouse) ||
          inScopeEquipKeys.has(e.equipmentKey)
      )
      .map((e) => ({
        key: e.equipmentKey,
        label: e.label,
        fleetNo: e.fleetNo,
        assetNo: e.assetNo,
        plateNo: e.plateNo,
      }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };

  return {
    generatedAt: new Date().toISOString(),
    activeWarehouseContext,
    totalInputRows,
    summary,
    byEquipment,
    deviations,
    equipmentsWithoutRda,
    byPart: allPartRows,
    stockToEquipment,
    multiEquipmentParts,
    heatmapMatrix,
    classifications,
    dataQuality,
    filterOptions,
  };
}
