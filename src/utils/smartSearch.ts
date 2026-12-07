import { EquipamentoRecord, SaidaRecord, StockItem, WarehouseContext } from '../types';
import { determineRecordWarehouse, WarehouseId } from './warehouseUtils';
import { parseDateFlexible } from './rdaUtils';
import { parseNumericQty } from './stockUtils';

export type MatchTier = 'EXATO' | 'COMECA_POR' | 'CONTEM' | 'PARECIDO';

export interface HighlightSegment {
  text: string;
  match: boolean;
}

export interface SmartSearchOptions {
  activeWarehouse?: WarehouseContext | string;
  limit?: number;
  offset?: number;
  /** Se true, permite correspondência exata por Descrição normalizada além do Part Number */
  matchDescriptionExact?: boolean;
  /** Se true, inclui Cross Reference na correspondência exata (padrão: false — fica em CONTEM) */
  matchCrossRefExact?: boolean;
  /** Se false (padrão), Fleet Nº = "RENTAL" nunca preenche automaticamente sozinho */
  allowRentalAutoSelect?: boolean;
}

/**
 * Limpa saltos de linha e espaços extras deixados por leitores de código de barras ou colagem.
 */
export function cleanScannerInput(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).replace(/[\r\n\t]+/g, ' ').trim();
}

/**
 * Normaliza códigos (Part Number, Fleet Nº, Asset Nº, Matrícula, Série) para comparação:
 * - Maiúsculas
 * - Sem acentos (NFD)
 * - Remove marcadores "Nº" / "N°" / "N.º"
 * - Remove espaços, hífens, pontos, barras, underscores e pontuação comum
 * - PRESERVA zeros à esquerda ("0123" !== "123")
 */
export function normalizeSearchCode(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/N\s*\.?\s*[º°]/g, '')
    .replace(/[º°\s\-_./\\,;:#"'()[\]]+/g, '')
    .trim();
}

/**
 * Normaliza texto livre mantendo separação por palavras (maiúsculas, sem acentos, espaços colapsados).
 */
export function normalizeSearchWords(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function stripLeadingZeros(code: string): string {
  const stripped = code.replace(/^0+/, '');
  return stripped.length > 0 ? stripped : code ? '0' : '';
}

/**
 * Distância de Damerau-Levenshtein <= 1 (inserção, eliminação, substituição ou troca adjacente).
 * Também considera equivalente de zeros à esquerda (ex.: "00123" vs "123") como parecido quando não há exato.
 */
export function isSimilarCodeDistance1(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  if (a.length < 2 || b.length < 2) return false;

  // Diferença apenas nos zeros à esquerda ("0123" vs "123", "00123" vs "123")
  if (stripLeadingZeros(a) === stripLeadingZeros(b)) {
    return true;
  }

  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 1) return false;

  // Mesmo comprimento: 1 substituição OU 1 transposição adjacente
  if (lenA === lenB) {
    let diffs = 0;
    let firstDiff = -1;
    let secondDiff = -1;
    for (let i = 0; i < lenA; i++) {
      if (a[i] !== b[i]) {
        diffs++;
        if (diffs === 1) firstDiff = i;
        else if (diffs === 2) secondDiff = i;
        else return false;
      }
    }
    if (diffs === 1) return true;
    if (
      diffs === 2 &&
      secondDiff === firstDiff + 1 &&
      a[firstDiff] === b[secondDiff] &&
      a[secondDiff] === b[firstDiff]
    ) {
      return true;
    }
    return false;
  }

  // Diferença de comprimento = 1: exatamente 1 inserção/eliminação
  const shorter = lenA < lenB ? a : b;
  const longer = lenA < lenB ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < shorter.length && j < longer.length) {
    if (shorter[i] === longer[j]) {
      i++;
      j++;
    } else {
      if (skipped) return false;
      skipped = true;
      j++;
    }
  }
  return true;
}

/**
 * Divide um texto em segmentos para destacar a parte correspondente à pesquisa,
 * mesmo quando existem diferenças de maiúsculas, acentos, espaços ou hífens (ex.: "A123" em "A-12 / 3").
 */
export function splitHighlightSegments(text: string, query: string): HighlightSegment[] {
  if (!text) return [];
  const rawQuery = cleanScannerInput(query);
  if (!rawQuery) return [{ text, match: false }];

  // 1. Tenta correspondência direta insensível a acentos/maiúsculas
  const normChars: string[] = [];
  const normToOrigIdx: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const base = ch
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    for (let k = 0; k < base.length; k++) {
      const bc = base[k];
      if (/[A-Z0-9]/.test(bc)) {
        normChars.push(bc);
        normToOrigIdx.push(i);
      }
    }
  }

  const normText = normChars.join('');
  const normQ = normalizeSearchCode(rawQuery);

  if (normQ && normText) {
    const startNorm = normText.indexOf(normQ);
    if (startNorm !== -1) {
      const origStart = normToOrigIdx[startNorm];
      const origEnd = normToOrigIdx[startNorm + normQ.length - 1] + 1;
      const segments: HighlightSegment[] = [];
      if (origStart > 0) {
        segments.push({ text: text.slice(0, origStart), match: false });
      }
      segments.push({ text: text.slice(origStart, origEnd), match: true });
      if (origEnd < text.length) {
        segments.push({ text: text.slice(origEnd), match: false });
      }
      return segments;
    }
  }

  // 2. Fallback por palavras quando a query tem várias palavras separadas
  const words = rawQuery.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length > 0) {
    const lowerText = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    for (const w of words) {
      const wNorm = w
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      const idx = lowerText.indexOf(wNorm);
      if (idx !== -1 && lowerText.length === text.length) {
        const segments: HighlightSegment[] = [];
        if (idx > 0) segments.push({ text: text.slice(0, idx), match: false });
        segments.push({ text: text.slice(idx, idx + wNorm.length), match: true });
        if (idx + wNorm.length < text.length) segments.push({ text: text.slice(idx + wNorm.length), match: false });
        return segments;
      }
    }
  }

  return [{ text, match: false }];
}

function resolveActiveWh(wh?: WarehouseContext | string): WarehouseId | null {
  const upper = String(wh || '').trim().toUpperCase();
  if (upper === 'PEMBA' || upper === 'AFUNGI' || upper === 'MAPUTO') return upper;
  return null;
}

export function getWarehouseDisplayLabel(wh: WarehouseId): string {
  if (wh === 'AFUNGI') return 'Afungi';
  if (wh === 'MAPUTO') return 'Maputo';
  return 'Pemba';
}

/* ============================================================================
 * 1. MOTOR DE PESQUISA PARA STOCKS (PART NUMBER / DESCRIÇÃO / CROSS-REF)
 * ============================================================================ */

export interface IndexedStockEntry {
  item: StockItem;
  idKey: string;
  pnRaw: string;
  pnNorm: string;
  descRaw: string;
  descNorm: string;
  descWordsNorm: string;
  brandRaw: string;
  brandNorm: string;
  crossRefNorms: string[];
  crossRefWordsNorm: string;
  locationRaw: string;
  warehouse: WarehouseId;
  stockQty: number;
}

export interface StockSearchResultItem {
  item: StockItem;
  tier: MatchTier;
  matchedBy: 'PN' | 'DESCRIPTION' | 'CROSS_REF' | 'BRAND' | 'SIMILAR';
  warehouse: WarehouseId;
  stockQty: number;
  otherWarehouses: Array<{ warehouse: WarehouseId; label: string; qty: number }>;
}

export interface StockSmartSearchResult {
  query: string;
  normalizedQuery: string;
  exactMatches: StockSearchResultItem[];
  tier2StartsWith: StockSearchResultItem[];
  tier3Contains: StockSearchResultItem[];
  tier4Similar: StockSearchResultItem[];
  /** Todos os resultados a mostrar (se >1 exato, mostra só os exatos; caso contrário, mostra exato + parecidos) */
  displayResults: StockSearchResultItem[];
  /** Paginado (padrão 50) */
  pageResults: StockSearchResultItem[];
  totalResults: number;
  hasMore: boolean;
  /** Preenchido APENAS quando existe exatamente 1 correspondência exata única */
  autoSelectItem: StockItem | null;
  hasMultipleExact: boolean;
  showNoExactWarning: boolean;
}

export interface StockSearchIndex {
  entries: IndexedStockEntry[];
  byPn: Map<string, IndexedStockEntry[]>;
  byDesc: Map<string, IndexedStockEntry[]>;
  byCrossRef: Map<string, IndexedStockEntry[]>;
  /** Mapa PN normalizado -> saldos agregados por armazém */
  pnWarehouses: Map<string, Map<WarehouseId, number>>;
  activeWarehouse: WarehouseId | null;
}

function getStockIdentityKey(item: StockItem, idx: number): string {
  return String(
    item._id ||
      `${determineRecordWarehouse(item, 'PEMBA')}_${item._rowNumber ?? idx}_${item['N.S / PART NUMBER'] || ''}_${
        item['DESCRIPTION / SHORT TEXT'] || ''
      }`
  );
}

function isValidStockRow(item: StockItem): boolean {
  if (!item || typeof item !== 'object') return false;
  const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim();
  const desc = String(
    item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || item['DESCRICAO'] || item['DESCRIÇÃO'] || ''
  ).trim();
  if (!pn && !desc) return false;
  const lower = desc.toLowerCase();
  if (lower === 'sem resultado' || lower === 'item não encontrado') return false;
  return true;
}

function splitCrossRefCodes(raw: unknown): string[] {
  const str = String(raw || '').trim();
  if (!str) return [];
  return str
    .split(/[,;|/\n]+/)
    .map((p) => normalizeSearchCode(p))
    .filter((p) => p.length >= 2);
}

export function buildStockSearchIndex(
  stocks: StockItem[],
  options?: { activeWarehouse?: WarehouseContext | string; crossStocks?: StockItem[] }
): StockSearchIndex {
  const entries: IndexedStockEntry[] = [];
  const byPn = new Map<string, IndexedStockEntry[]>();
  const byDesc = new Map<string, IndexedStockEntry[]>();
  const byCrossRef = new Map<string, IndexedStockEntry[]>();
  const pnWarehouses = new Map<string, Map<WarehouseId, number>>();
  const activeWarehouse = resolveActiveWh(options?.activeWarehouse);

  const safeStocks = Array.isArray(stocks) ? stocks : [];
  for (let i = 0; i < safeStocks.length; i++) {
    const item = safeStocks[i];
    if (!isValidStockRow(item)) continue;

    const pnRaw = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim();
    const pnNorm = normalizeSearchCode(pnRaw);
    const descRaw = String(
      item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || item['DESCRICAO'] || item['DESCRIÇÃO'] || ''
    ).trim();
    const descNorm = normalizeSearchCode(descRaw);
    const descWordsNorm = normalizeSearchWords(descRaw);
    const brandRaw = String(item['BRAND'] || '').trim();
    const brandNorm = normalizeSearchWords(brandRaw);
    const crossRaw = String(item['CROSS REFERENCE'] || (item as any)['CROSS REF'] || '').trim();
    const crossRefNorms = splitCrossRefCodes(crossRaw);
    const crossRefWordsNorm = normalizeSearchWords(crossRaw);
    const locationRaw = String(item['LOCATION'] || '').trim();
    const warehouse = determineRecordWarehouse(item, 'PEMBA');
    const stockQty = parseNumericQty(item['STOCK'] ?? (item as any).QUANTIDADE);

    const entry: IndexedStockEntry = {
      item,
      idKey: getStockIdentityKey(item, i),
      pnRaw,
      pnNorm,
      descRaw,
      descNorm,
      descWordsNorm,
      brandRaw,
      brandNorm,
      crossRefNorms,
      crossRefWordsNorm,
      locationRaw,
      warehouse,
      stockQty,
    };
    entries.push(entry);

    if (pnNorm) {
      const list = byPn.get(pnNorm);
      if (list) list.push(entry);
      else byPn.set(pnNorm, [entry]);
    }
    if (descNorm) {
      const list = byDesc.get(descNorm);
      if (list) list.push(entry);
      else byDesc.set(descNorm, [entry]);
    }
    for (const cr of crossRefNorms) {
      const list = byCrossRef.get(cr);
      if (list) list.push(entry);
      else byCrossRef.set(cr, [entry]);
    }
  }

  // Constrói mapa de existências em todos os armazéns
  const poolForCross = Array.isArray(options?.crossStocks) && options.crossStocks.length > 0
    ? options.crossStocks
    : safeStocks;

  for (let i = 0; i < poolForCross.length; i++) {
    const item = poolForCross[i];
    if (!item || typeof item !== 'object') continue;
    const pnNorm = normalizeSearchCode(item['N.S / PART NUMBER'] || item['PART NUMBER']);
    if (!pnNorm) continue;
    const wh = determineRecordWarehouse(item, 'PEMBA');
    const qty = parseNumericQty(item['STOCK'] ?? (item as any).QUANTIDADE);
    let whMap = pnWarehouses.get(pnNorm);
    if (!whMap) {
      whMap = new Map<WarehouseId, number>();
      pnWarehouses.set(pnNorm, whMap);
    }
    whMap.set(wh, (whMap.get(wh) || 0) + qty);
  }

  return {
    entries,
    byPn,
    byDesc,
    byCrossRef,
    pnWarehouses,
    activeWarehouse,
  };
}

function getOtherWarehousesFromMap(
  pnWarehouses: Map<string, Map<WarehouseId, number>>,
  pnNorm: string,
  itemWh: WarehouseId
): Array<{ warehouse: WarehouseId; label: string; qty: number }> {
  if (!pnNorm) return [];
  const whMap = pnWarehouses.get(pnNorm);
  if (!whMap) return [];
  const res: Array<{ warehouse: WarehouseId; label: string; qty: number }> = [];
  (['PEMBA', 'AFUNGI', 'MAPUTO'] as WarehouseId[]).forEach((wh) => {
    if (wh === itemWh) return;
    const qty = whMap.get(wh) || 0;
    if (qty > 0) {
      res.push({ warehouse: wh, label: getWarehouseDisplayLabel(wh), qty });
    }
  });
  return res;
}

export function getStockOtherWarehouseNotes(
  index: StockSearchIndex,
  item: StockItem
): Array<{ warehouse: WarehouseId; label: string; qty: number }> {
  const pnNorm = normalizeSearchCode(item['N.S / PART NUMBER'] || item['PART NUMBER']);
  const itemWh = determineRecordWarehouse(item, 'PEMBA');
  return getOtherWarehousesFromMap(index.pnWarehouses, pnNorm, itemWh);
}

function sortStockResultEntries(
  items: StockSearchResultItem[],
  activeWh: WarehouseId | null
): StockSearchResultItem[] {
  return items.sort((a, b) => {
    // Prioridade PN exato vs Descrição exata dentro do mesmo tier
    if (a.tier === 'EXATO' && b.tier === 'EXATO' && a.matchedBy !== b.matchedBy) {
      if (a.matchedBy === 'PN') return -1;
      if (b.matchedBy === 'PN') return 1;
    }

    // 1. Armazém atual primeiro
    if (activeWh) {
      const aIn = a.warehouse === activeWh ? 0 : 1;
      const bIn = b.warehouse === activeWh ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;
    }

    // 2. Stock > 0 primeiro
    const aHasStock = a.stockQty > 0 ? 0 : 1;
    const bHasStock = b.stockQty > 0 ? 0 : 1;
    if (aHasStock !== bHasStock) return aHasStock - bHasStock;

    // 3. Ordem alfabética por PN e depois Descrição
    const aPn = String(a.item['N.S / PART NUMBER'] || '');
    const bPn = String(b.item['N.S / PART NUMBER'] || '');
    const pnCmp = aPn.localeCompare(bPn, undefined, { numeric: true, sensitivity: 'base' });
    if (pnCmp !== 0) return pnCmp;

    const aDesc = String(a.item['DESCRIPTION / SHORT TEXT'] || '');
    const bDesc = String(b.item['DESCRIPTION / SHORT TEXT'] || '');
    return aDesc.localeCompare(bDesc, undefined, { sensitivity: 'base' });
  });
}

export function searchStocksSmart(
  indexOrStocks: StockSearchIndex | StockItem[],
  query: string,
  options?: SmartSearchOptions
): StockSmartSearchResult {
  const index = Array.isArray(indexOrStocks)
    ? buildStockSearchIndex(indexOrStocks, { activeWarehouse: options?.activeWarehouse })
    : indexOrStocks;

  const activeWh = resolveActiveWh(options?.activeWarehouse) || index.activeWarehouse;
  const cleaned = cleanScannerInput(query);
  const qNorm = normalizeSearchCode(cleaned);
  const qWords = normalizeSearchWords(cleaned);
  const limit = Math.max(1, options?.limit ?? 50);
  const offset = Math.max(0, options?.offset ?? 0);
  const matchDescExact = options?.matchDescriptionExact !== false;

  const toResult = (
    entry: IndexedStockEntry,
    tier: MatchTier,
    matchedBy: StockSearchResultItem['matchedBy']
  ): StockSearchResultItem => ({
    item: entry.item,
    tier,
    matchedBy,
    warehouse: entry.warehouse,
    stockQty: entry.stockQty,
    otherWarehouses: getOtherWarehousesFromMap(index.pnWarehouses, entry.pnNorm, entry.warehouse),
  });

  if (!qNorm && !qWords) {
    const allSorted = sortStockResultEntries(
      index.entries.map((e) => toResult(e, 'CONTEM', 'PN')),
      activeWh
    );
    const pageResults = allSorted.slice(offset, offset + limit);
    return {
      query: cleaned,
      normalizedQuery: '',
      exactMatches: [],
      tier2StartsWith: [],
      tier3Contains: allSorted,
      tier4Similar: [],
      displayResults: allSorted,
      pageResults,
      totalResults: allSorted.length,
      hasMore: offset + limit < allSorted.length,
      autoSelectItem: null,
      hasMultipleExact: false,
      showNoExactWarning: false,
    };
  }

  const seenIds = new Set<string>();
  const exactMatches: StockSearchResultItem[] = [];
  const tier2StartsWith: StockSearchResultItem[] = [];
  const tier3Contains: StockSearchResultItem[] = [];
  const tier4Similar: StockSearchResultItem[] = [];

  // NÍVEL 1: EXATO (O(1) via Map)
  if (qNorm) {
    const exactPnHits = index.byPn.get(qNorm);
    if (exactPnHits) {
      for (const entry of exactPnHits) {
        if (!seenIds.has(entry.idKey)) {
          seenIds.add(entry.idKey);
          exactMatches.push(toResult(entry, 'EXATO', 'PN'));
        }
      }
    }

    if (matchDescExact) {
      const exactDescHits = index.byDesc.get(qNorm);
      if (exactDescHits) {
        for (const entry of exactDescHits) {
          if (!seenIds.has(entry.idKey)) {
            seenIds.add(entry.idKey);
            exactMatches.push(toResult(entry, 'EXATO', 'DESCRIPTION'));
          }
        }
      }
    }

    if (options?.matchCrossRefExact) {
      const exactCrHits = index.byCrossRef.get(qNorm);
      if (exactCrHits) {
        for (const entry of exactCrHits) {
          if (!seenIds.has(entry.idKey)) {
            seenIds.add(entry.idKey);
            exactMatches.push(toResult(entry, 'EXATO', 'CROSS_REF'));
          }
        }
      }
    }
  }

  sortStockResultEntries(exactMatches, activeWh);

  const hasExact = exactMatches.length > 0;
  const hasMultipleExact = exactMatches.length > 1;
  const autoSelectItem = exactMatches.length === 1 ? exactMatches[0].item : null;

  // NÍVEL 2 (COMECA_POR) e NÍVEL 3 (CONTEM)
  // Se houver vários exatos, o utilizador deve escolher entre os exatos primeiro; caso contrário populamos também 2–4
  const queryWordTokens = qWords ? qWords.split(' ').filter(Boolean) : [];

  for (const entry of index.entries) {
    if (seenIds.has(entry.idKey)) continue;

    // Tier 2: Começa por (PN ou Descrição)
    if (
      (qNorm && entry.pnNorm.startsWith(qNorm)) ||
      (qWords && entry.descWordsNorm.startsWith(qWords)) ||
      (qNorm && entry.descNorm.startsWith(qNorm))
    ) {
      seenIds.add(entry.idKey);
      tier2StartsWith.push(
        toResult(entry, 'COMECA_POR', entry.pnNorm.startsWith(qNorm) ? 'PN' : 'DESCRIPTION')
      );
      continue;
    }

    // Tier 3: Contém (PN, Descrição, CrossRef, Marca ou todas as palavras da query na descrição/PN/marca)
    const pnContains = Boolean(qNorm && entry.pnNorm.includes(qNorm));
    const descContains = Boolean(
      (qWords && entry.descWordsNorm.includes(qWords)) || (qNorm && entry.descNorm.includes(qNorm))
    );
    const crContains = Boolean(
      qNorm && (entry.crossRefNorms.some((cr) => cr.includes(qNorm)) || entry.crossRefWordsNorm.includes(qWords))
    );
    const brandContains = Boolean(qWords && entry.brandNorm.includes(qWords));
    const multiWordMatch =
      queryWordTokens.length > 1 &&
      queryWordTokens.every(
        (tk) =>
          entry.descWordsNorm.includes(tk) ||
          entry.pnNorm.includes(tk) ||
          entry.brandNorm.includes(tk) ||
          entry.crossRefWordsNorm.includes(tk)
      );

    if (pnContains || descContains || crContains || brandContains || multiWordMatch) {
      seenIds.add(entry.idKey);
      const matchedBy: StockSearchResultItem['matchedBy'] = pnContains
        ? 'PN'
        : crContains
        ? 'CROSS_REF'
        : brandContains
        ? 'BRAND'
        : 'DESCRIPTION';
      tier3Contains.push(toResult(entry, 'CONTEM', matchedBy));
    }
  }

  sortStockResultEntries(tier2StartsWith, activeWh);
  sortStockResultEntries(tier3Contains, activeWh);

  // NÍVEL 4: PARECIDO (apenas quando NÃO há correspondência exata, erro de 1 carácter ou zeros à esquerda)
  if (!hasExact && qNorm.length >= 2) {
    for (const entry of index.entries) {
      if (seenIds.has(entry.idKey)) continue;
      const similarPn = entry.pnNorm ? isSimilarCodeDistance1(qNorm, entry.pnNorm) : false;
      const similarCr = !similarPn && entry.crossRefNorms.some((cr) => isSimilarCodeDistance1(qNorm, cr));
      if (similarPn || similarCr) {
        seenIds.add(entry.idKey);
        tier4Similar.push(toResult(entry, 'PARECIDO', 'SIMILAR'));
      }
    }
    sortStockResultEntries(tier4Similar, activeWh);
  }

  const displayResults = hasMultipleExact
    ? exactMatches
    : hasExact
    ? [...exactMatches, ...tier2StartsWith, ...tier3Contains]
    : [...tier2StartsWith, ...tier3Contains, ...tier4Similar];

  const pageResults = displayResults.slice(offset, offset + limit);

  return {
    query: cleaned,
    normalizedQuery: qNorm,
    exactMatches,
    tier2StartsWith,
    tier3Contains,
    tier4Similar,
    displayResults,
    pageResults,
    totalResults: displayResults.length,
    hasMore: offset + limit < displayResults.length,
    autoSelectItem,
    hasMultipleExact,
    showNoExactWarning: !hasExact && cleaned.length > 0,
  };
}

/* ============================================================================
 * 2. MOTOR DE PESQUISA PARA EQUIPAMENTOS (FLEET / ASSET / MATRÍCULA / SÉRIE)
 * ============================================================================ */

export interface IndexedEquipamentoEntry {
  item: EquipamentoRecord;
  idKey: string;
  fleetRaw: string;
  fleetNorm: string;
  isRentalFleet: boolean;
  assetRaw: string;
  assetNorm: string;
  plateRaw: string;
  plateNorm: string;
  serialRaw: string;
  serialNorm: string;
  keyNorm: string;
  typeWordsNorm: string;
  brandModelWordsNorm: string;
  projectRaw: string;
  warehouse: WarehouseId | null;
  isWarningSituation: boolean;
}

export interface EquipamentoSearchResultItem {
  item: EquipamentoRecord;
  tier: MatchTier;
  matchedBy: 'FLEET' | 'ASSET' | 'PLATE' | 'SERIAL' | 'KEY' | 'DESCRIPTION' | 'SIMILAR';
}

export interface EquipamentoSmartSearchResult {
  query: string;
  normalizedQuery: string;
  exactMatches: EquipamentoSearchResultItem[];
  tier2StartsWith: EquipamentoSearchResultItem[];
  tier3Contains: EquipamentoSearchResultItem[];
  tier4Similar: EquipamentoSearchResultItem[];
  displayResults: EquipamentoSearchResultItem[];
  pageResults: EquipamentoSearchResultItem[];
  totalResults: number;
  hasMore: boolean;
  /** Preenchido APENAS quando há 1 correspondência exata única (e não é Fleet genérico "RENTAL") */
  autoSelectItem: EquipamentoRecord | null;
  hasMultipleExact: boolean;
  showNoExactWarning: boolean;
}

export interface EquipamentoSearchIndex {
  entries: IndexedEquipamentoEntry[];
  byFleet: Map<string, IndexedEquipamentoEntry[]>;
  byAsset: Map<string, IndexedEquipamentoEntry[]>;
  byPlate: Map<string, IndexedEquipamentoEntry[]>;
  bySerial: Map<string, IndexedEquipamentoEntry[]>;
  byKey: Map<string, IndexedEquipamentoEntry[]>;
  activeWarehouse: WarehouseId | null;
}

function getEquipIdentityKey(eq: EquipamentoRecord, idx: number): string {
  return String(
    eq.equipmentKey ||
      eq._id ||
      `eq_${idx}_${eq['Fleet Nº'] || ''}_${eq['Asset Nº'] || ''}_${eq['Plate-Nº'] || ''}_${eq['Serial-Nº'] || ''}`
  );
}

function resolveEquipWarehouse(eq: EquipamentoRecord): WarehouseId | null {
  const p = String(eq.PROJECT || eq.warehouse_id || eq['Current Location'] || '').toUpperCase();
  if (p.includes('AFUNGI') || p.includes('PALMA')) return 'AFUNGI';
  if (p.includes('MAPUTO') || p.includes('MPT')) return 'MAPUTO';
  if (p.includes('PEMBA') || p.includes('8900')) return 'PEMBA';
  return null;
}

function isEquipWarningSituation(eq: EquipamentoRecord): boolean {
  const s = String(eq['ACTUAL SITUATION'] || eq.Condition || eq['EQUIP. CONDITION'] || '').toUpperCase();
  return s.includes('DEMOB') || s.includes('DISMISSAL') || s.includes('BRAKE DOWN') || s.includes('BREAK DOWN');
}

export function buildEquipamentoSearchIndex(
  equipamentos: EquipamentoRecord[],
  options?: { activeWarehouse?: WarehouseContext | string }
): EquipamentoSearchIndex {
  const entries: IndexedEquipamentoEntry[] = [];
  const byFleet = new Map<string, IndexedEquipamentoEntry[]>();
  const byAsset = new Map<string, IndexedEquipamentoEntry[]>();
  const byPlate = new Map<string, IndexedEquipamentoEntry[]>();
  const bySerial = new Map<string, IndexedEquipamentoEntry[]>();
  const byKey = new Map<string, IndexedEquipamentoEntry[]>();
  const activeWarehouse = resolveActiveWh(options?.activeWarehouse);

  const safeList = Array.isArray(equipamentos) ? equipamentos : [];
  for (let i = 0; i < safeList.length; i++) {
    const eq = safeList[i];
    if (!eq || typeof eq !== 'object') continue;

    const fleetRaw = String(eq['Fleet Nº'] || '').trim();
    const fleetNorm = normalizeSearchCode(fleetRaw);
    const assetRaw = String(eq['Asset Nº'] || '').trim();
    const assetNorm = normalizeSearchCode(assetRaw);
    const plateRaw = String(eq['Plate-Nº'] || '').trim();
    const plateNorm = normalizeSearchCode(plateRaw);
    const serialRaw = String(eq['Serial-Nº'] || '').trim();
    const serialNorm = normalizeSearchCode(serialRaw);
    const keyNorm = normalizeSearchCode(eq.equipmentKey);
    const typeWordsNorm = normalizeSearchWords(`${eq['TYPE EQUIPMENT'] || ''} ${eq['Type Discription'] || ''}`);
    const brandModelWordsNorm = normalizeSearchWords(`${eq.Brand || ''} ${eq.Model || ''} ${eq.COMPANY || ''} ${eq.PROJECT || ''}`);

    const entry: IndexedEquipamentoEntry = {
      item: eq,
      idKey: getEquipIdentityKey(eq, i),
      fleetRaw,
      fleetNorm,
      isRentalFleet: fleetNorm === 'RENTAL',
      assetRaw,
      assetNorm,
      plateRaw,
      plateNorm,
      serialRaw,
      serialNorm,
      keyNorm,
      typeWordsNorm,
      brandModelWordsNorm,
      projectRaw: String(eq.PROJECT || '').trim(),
      warehouse: resolveEquipWarehouse(eq),
      isWarningSituation: isEquipWarningSituation(eq),
    };
    entries.push(entry);

    const pushTo = (map: Map<string, IndexedEquipamentoEntry[]>, k: string) => {
      if (!k) return;
      const arr = map.get(k);
      if (arr) arr.push(entry);
      else map.set(k, [entry]);
    };

    pushTo(byFleet, fleetNorm);
    pushTo(byAsset, assetNorm);
    pushTo(byPlate, plateNorm);
    pushTo(bySerial, serialNorm);
    pushTo(byKey, keyNorm);
  }

  return {
    entries,
    byFleet,
    byAsset,
    byPlate,
    bySerial,
    byKey,
    activeWarehouse,
  };
}

function sortEquipamentoResults(
  list: EquipamentoSearchResultItem[],
  activeWh: WarehouseId | null
): EquipamentoSearchResultItem[] {
  return list.sort((a, b) => {
    if (activeWh) {
      const aWh = resolveEquipWarehouse(a.item) === activeWh ? 0 : 1;
      const bWh = resolveEquipWarehouse(b.item) === activeWh ? 0 : 1;
      if (aWh !== bWh) return aWh - bWh;
    }

    const aWarn = isEquipWarningSituation(a.item) ? 1 : 0;
    const bWarn = isEquipWarningSituation(b.item) ? 1 : 0;
    if (aWarn !== bWarn) return aWarn - bWarn;

    const aCode = String(a.item['Fleet Nº'] || a.item['Asset Nº'] || '');
    const bCode = String(b.item['Fleet Nº'] || b.item['Asset Nº'] || '');
    const cmp = aCode.localeCompare(bCode, undefined, { numeric: true, sensitivity: 'base' });
    if (cmp !== 0) return cmp;

    return String(a.item['Asset Nº'] || '').localeCompare(String(b.item['Asset Nº'] || ''), undefined, { numeric: true });
  });
}

export function searchEquipamentosSmart(
  indexOrList: EquipamentoSearchIndex | EquipamentoRecord[],
  query: string,
  options?: SmartSearchOptions
): EquipamentoSmartSearchResult {
  const index = Array.isArray(indexOrList)
    ? buildEquipamentoSearchIndex(indexOrList, { activeWarehouse: options?.activeWarehouse })
    : indexOrList;

  const activeWh = resolveActiveWh(options?.activeWarehouse) || index.activeWarehouse;
  const cleaned = cleanScannerInput(query);
  const qNorm = normalizeSearchCode(cleaned);
  const qWords = normalizeSearchWords(cleaned);
  const limit = Math.max(1, options?.limit ?? 50);
  const offset = Math.max(0, options?.offset ?? 0);

  if (!qNorm && !qWords) {
    const allSorted = sortEquipamentoResults(
      index.entries.map((e) => ({ item: e.item, tier: 'CONTEM' as MatchTier, matchedBy: 'FLEET' as const })),
      activeWh
    );
    return {
      query: cleaned,
      normalizedQuery: '',
      exactMatches: [],
      tier2StartsWith: [],
      tier3Contains: allSorted,
      tier4Similar: [],
      displayResults: allSorted,
      pageResults: allSorted.slice(offset, offset + limit),
      totalResults: allSorted.length,
      hasMore: offset + limit < allSorted.length,
      autoSelectItem: null,
      hasMultipleExact: false,
      showNoExactWarning: false,
    };
  }

  const seenIds = new Set<string>();
  const exactMatches: EquipamentoSearchResultItem[] = [];
  const tier2StartsWith: EquipamentoSearchResultItem[] = [];
  const tier3Contains: EquipamentoSearchResultItem[] = [];
  const tier4Similar: EquipamentoSearchResultItem[] = [];

  // NÍVEL 1: EXATO (O(1) via Map em Fleet, Asset, Plate, Serial, Key)
  if (qNorm) {
    const addExactFrom = (map: Map<string, IndexedEquipamentoEntry[]>, matchedBy: EquipamentoSearchResultItem['matchedBy']) => {
      const hits = map.get(qNorm);
      if (!hits) return;
      for (const entry of hits) {
        if (!seenIds.has(entry.idKey)) {
          seenIds.add(entry.idKey);
          exactMatches.push({ item: entry.item, tier: 'EXATO', matchedBy });
        }
      }
    };

    addExactFrom(index.byFleet, 'FLEET');
    addExactFrom(index.byAsset, 'ASSET');
    addExactFrom(index.byPlate, 'PLATE');
    addExactFrom(index.bySerial, 'SERIAL');
    addExactFrom(index.byKey, 'KEY');
  }

  sortEquipamentoResults(exactMatches, activeWh);

  const hasExact = exactMatches.length > 0;
  const hasMultipleExact = exactMatches.length > 1;
  // Se a pesquisa for exatamente "RENTAL" e houver Fleet genérico RENTAL, nunca seleciona sozinho salvo indicação explícita
  const isRentalQuery = qNorm === 'RENTAL';
  const autoSelectItem =
    exactMatches.length === 1 && (!isRentalQuery || options?.allowRentalAutoSelect === true)
      ? exactMatches[0].item
      : null;

  const queryTokens = qWords ? qWords.split(' ').filter(Boolean) : [];

  for (const entry of index.entries) {
    if (seenIds.has(entry.idKey)) continue;

    // Tier 2: Começa por (Fleet, Asset, Plate ou Serial)
    if (
      qNorm &&
      (entry.fleetNorm.startsWith(qNorm) ||
        entry.assetNorm.startsWith(qNorm) ||
        entry.plateNorm.startsWith(qNorm) ||
        entry.serialNorm.startsWith(qNorm))
    ) {
      seenIds.add(entry.idKey);
      const matchedBy: EquipamentoSearchResultItem['matchedBy'] = entry.fleetNorm.startsWith(qNorm)
        ? 'FLEET'
        : entry.assetNorm.startsWith(qNorm)
        ? 'ASSET'
        : entry.plateNorm.startsWith(qNorm)
        ? 'PLATE'
        : 'SERIAL';
      tier2StartsWith.push({ item: entry.item, tier: 'COMECA_POR', matchedBy });
      continue;
    }

    // Tier 3: Contém (códigos, marca, modelo, tipo, empresa, projeto)
    const codeContains = Boolean(
      qNorm &&
        (entry.fleetNorm.includes(qNorm) ||
          entry.assetNorm.includes(qNorm) ||
          entry.plateNorm.includes(qNorm) ||
          entry.serialNorm.includes(qNorm))
    );
    const textContains = Boolean(
      qWords &&
        (entry.typeWordsNorm.includes(qWords) ||
          entry.brandModelWordsNorm.includes(qWords) ||
          (queryTokens.length > 1 &&
            queryTokens.every(
              (tk) =>
                entry.fleetNorm.includes(tk) ||
                entry.assetNorm.includes(tk) ||
                entry.plateNorm.includes(tk) ||
                entry.typeWordsNorm.includes(tk) ||
                entry.brandModelWordsNorm.includes(tk)
            )))
    );

    if (codeContains || textContains) {
      seenIds.add(entry.idKey);
      tier3Contains.push({
        item: entry.item,
        tier: 'CONTEM',
        matchedBy: codeContains ? 'FLEET' : 'DESCRIPTION',
      });
    }
  }

  sortEquipamentoResults(tier2StartsWith, activeWh);
  sortEquipamentoResults(tier3Contains, activeWh);

  // NÍVEL 4: PARECIDO (apenas quando NÃO há correspondência exata)
  if (!hasExact && qNorm.length >= 2) {
    for (const entry of index.entries) {
      if (seenIds.has(entry.idKey)) continue;
      if (
        (entry.fleetNorm && isSimilarCodeDistance1(qNorm, entry.fleetNorm)) ||
        (entry.assetNorm && isSimilarCodeDistance1(qNorm, entry.assetNorm)) ||
        (entry.plateNorm && isSimilarCodeDistance1(qNorm, entry.plateNorm)) ||
        (entry.serialNorm && isSimilarCodeDistance1(qNorm, entry.serialNorm))
      ) {
        seenIds.add(entry.idKey);
        tier4Similar.push({ item: entry.item, tier: 'PARECIDO', matchedBy: 'SIMILAR' });
      }
    }
    sortEquipamentoResults(tier4Similar, activeWh);
  }

  const displayResults = hasMultipleExact
    ? exactMatches
    : hasExact
    ? [...exactMatches, ...tier2StartsWith, ...tier3Contains]
    : [...tier2StartsWith, ...tier3Contains, ...tier4Similar];

  const pageResults = displayResults.slice(offset, offset + limit);

  return {
    query: cleaned,
    normalizedQuery: qNorm,
    exactMatches,
    tier2StartsWith,
    tier3Contains,
    tier4Similar,
    displayResults,
    pageResults,
    totalResults: displayResults.length,
    hasMore: offset + limit < displayResults.length,
    autoSelectItem,
    hasMultipleExact,
    showNoExactWarning: !hasExact && cleaned.length > 0,
  };
}

/* ============================================================================
 * 3. ÚLTIMA SAÍDA EXATA DO EQUIPAMENTO (NUNCA MISTURA COM1 COM COM10)
 * ============================================================================ */

export interface LastSaidaMatchResult {
  lastSaida: SaidaRecord | null;
  matchCount: number;
  summaryText: string;
}

export function findLastSaidaForEquipment(
  saidas: SaidaRecord[],
  target:
    | Partial<EquipamentoRecord>
    | { fleetNo?: string; assetNo?: string; plateNo?: string; equipmentKey?: string }
    | null
    | undefined
): LastSaidaMatchResult {
  if (!Array.isArray(saidas) || saidas.length === 0 || !target) {
    return { lastSaida: null, matchCount: 0, summaryText: 'Nunca registou saídas' };
  }

  const eq = target as any;
  const targetKey = normalizeSearchCode(eq.equipmentKey);
  const targetAsset = normalizeSearchCode(eq['Asset Nº'] ?? eq.assetNo);
  const targetPlate = normalizeSearchCode(eq['Plate-Nº'] ?? eq.plateNo);
  const targetFleetRaw = normalizeSearchCode(eq['Fleet Nº'] ?? eq.fleetNo);
  const targetFleet = targetFleetRaw && targetFleetRaw !== 'RENTAL' ? targetFleetRaw : '';

  if (!targetKey && !targetAsset && !targetPlate && !targetFleet) {
    return { lastSaida: null, matchCount: 0, summaryText: 'Nunca registou saídas' };
  }

  const matched: SaidaRecord[] = [];
  for (let i = 0; i < saidas.length; i++) {
    const s = saidas[i];
    if (!s) continue;

    const sKey = normalizeSearchCode((s as any).equipmentKey);
    const sAsset = normalizeSearchCode(s['ASSET Nº']);
    const sPlate = normalizeSearchCode(s['PLATE Nº']);
    const sFleetRaw = normalizeSearchCode(s['FLEET Nº']);
    const sFleet = sFleetRaw && sFleetRaw !== 'RENTAL' ? sFleetRaw : '';

    // 1. Chave única de equipamento
    if (targetKey && sKey) {
      if (targetKey === sKey) {
        matched.push(s);
      }
      continue;
    }

    // 2. Igualdade exata normalizada por Asset Nº (desde que não haja conflito explícito de Fleet não-rental)
    if (targetAsset && sAsset) {
      if (targetAsset === sAsset) {
        matched.push(s);
      }
      continue;
    }

    // 3. Igualdade exata normalizada por Matrícula
    if (targetPlate && sPlate) {
      if (targetPlate === sPlate) {
        matched.push(s);
      }
      continue;
    }

    // 4. Igualdade exata normalizada por Fleet Nº (nunca RENTAL, nunca .includes()!)
    if (targetFleet && sFleet && targetFleet === sFleet) {
      // Se ambos possuem Asset diferente conhecido, evita misturar duplicados
      if (targetAsset && sAsset && targetAsset !== sAsset) {
        continue;
      }
      matched.push(s);
    }
  }

  if (matched.length === 0) {
    return { lastSaida: null, matchCount: 0, summaryText: 'Nunca registou saídas' };
  }

  matched.sort((a, b) => {
    const da = parseDateFlexible(a['DATE'])?.getTime() || 0;
    const db = parseDateFlexible(b['DATE'])?.getTime() || 0;
    if (db !== da) return db - da;
    return (Number(b._rowNumber) || 0) - (Number(a._rowNumber) || 0);
  });

  const last = matched[0];
  const dText = String(last['DATE'] || 'Sem data').trim();
  const descText = String(last['DESCRIPTION / SHORT TEXT'] || 'Material').trim();
  const qtdText = last['QTD'] || 1;
  return {
    lastSaida: last,
    matchCount: matched.length,
    summaryText: `${dText} (-${qtdText}x ${descText})`,
  };
}

/* ============================================================================
 * 4. RANKING GENÉRICO EM 4 NÍVEIS PARA OUTRAS LISTAS (ENTRADAS, SAÍDAS, RDA)
 * ============================================================================ */

export function rankRecordsByQuery<T>(
  records: T[],
  query: string,
  getCodeFields: (record: T) => unknown[],
  getTextFields: (record: T) => unknown[]
): Array<{ item: T; tier: MatchTier }> {
  const cleaned = cleanScannerInput(query);
  const qNorm = normalizeSearchCode(cleaned);
  const qWords = normalizeSearchWords(cleaned);
  if (!qNorm && !qWords) return [];

  const tier1: Array<{ item: T; tier: MatchTier }> = [];
  const tier2: Array<{ item: T; tier: MatchTier }> = [];
  const tier3: Array<{ item: T; tier: MatchTier }> = [];
  const tier4: Array<{ item: T; tier: MatchTier }> = [];

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const codes = getCodeFields(rec).map(normalizeSearchCode).filter(Boolean);
    const texts = getTextFields(rec).map(normalizeSearchWords).filter(Boolean);
    const textNormCodes = getTextFields(rec).map(normalizeSearchCode).filter(Boolean);

    if (qNorm && codes.some((c) => c === qNorm)) {
      tier1.push({ item: rec, tier: 'EXATO' });
      continue;
    }

    if (
      (qNorm && (codes.some((c) => c.startsWith(qNorm)) || textNormCodes.some((t) => t.startsWith(qNorm)))) ||
      (qWords && texts.some((t) => t.startsWith(qWords)))
    ) {
      tier2.push({ item: rec, tier: 'COMECA_POR' });
      continue;
    }

    if (
      (qNorm && (codes.some((c) => c.includes(qNorm)) || textNormCodes.some((t) => t.includes(qNorm)))) ||
      (qWords && texts.some((t) => t.includes(qWords)))
    ) {
      tier3.push({ item: rec, tier: 'CONTEM' });
      continue;
    }

    if (qNorm.length >= 2 && codes.some((c) => isSimilarCodeDistance1(qNorm, c))) {
      tier4.push({ item: rec, tier: 'PARECIDO' });
    }
  }

  return tier1.length > 0 ? [...tier1, ...tier2, ...tier3] : [...tier2, ...tier3, ...tier4];
}
