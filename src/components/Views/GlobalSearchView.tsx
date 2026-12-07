import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  Truck,
  ArrowRight,
  Filter,
  X,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
} from 'lucide-react';
import {
  SheetsDatabase,
  ActiveTab,
  StockItem,
  EntradaRecord,
  SaidaRecord,
  RDARecord,
  EquipamentoRecord,
  UserRole,
} from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { formatDateOnly } from '../../utils/dateUtils';
import {
  buildEquipamentoSearchIndex,
  buildStockSearchIndex,
  cleanScannerInput,
  MatchTier,
  rankRecordsByQuery,
  searchEquipamentosSmart,
  searchStocksSmart,
} from '../../utils/smartSearch';
import { ExactEquipmentCard, ExactStockCard, HighlightText } from '../SmartPicker';

interface GlobalSearchViewProps {
  database: SheetsDatabase;
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  setActiveTab: (tab: ActiveTab) => void;
  userRole?: UserRole | string;
}

const PAGE_STEP = 50;

const isValidDescRecord = (it: any): boolean => {
  const desc = String(it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || it['DESCRICAO'] || '').trim();
  if (!desc) return false;
  const lower = desc.toLowerCase();
  return (
    desc !== '-' &&
    desc !== '.' &&
    lower !== 'n/a' &&
    lower !== '#n/a' &&
    !lower.includes('sem descri') &&
    !lower.includes('sem descricao') &&
    lower !== 'sem resultado'
  );
};

interface RankedEntry<T> {
  item: T;
  tier: MatchTier;
  matchedQuery: string;
  notFound?: boolean;
}

const TIER_ORDER: Record<MatchTier, number> = {
  EXATO: 0,
  COMECA_POR: 1,
  CONTEM: 2,
  PARECIDO: 3,
};

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  database,
  searchTerm,
  setSearchTerm,
  setActiveTab,
  userRole,
}) => {
  const { t } = useLanguage();
  const cleanedSearch = cleanScannerInput(searchTerm);
  const query = cleanedSearch.toLowerCase();

  // Filtro por tipo de registo ('ALL', 'STOCKS', 'ENTRADAS', 'SAIDAS', 'RDA', 'FROTA')
  const [selectedFilterType, setSelectedFilterType] = useState<string>('ALL');

  // Paginação progressiva (50 itens iniciais por secção)
  const [limits, setLimits] = useState({
    stocks: PAGE_STEP,
    entradas: PAGE_STEP,
    saidas: PAGE_STEP,
    rdas: PAGE_STEP,
    equipamentos: PAGE_STEP,
  });

  useEffect(() => {
    setLimits({
      stocks: PAGE_STEP,
      entradas: PAGE_STEP,
      saidas: PAGE_STEP,
      rdas: PAGE_STEP,
      equipamentos: PAGE_STEP,
    });
  }, [searchTerm, selectedFilterType]);

  const safeStocks = useMemo(
    () => (Array.isArray(database?.stocks) ? database.stocks.filter(isValidDescRecord) : []),
    [database?.stocks]
  );
  const safeEntradas = useMemo(
    () => (Array.isArray(database?.entradas) ? database.entradas.filter(isValidDescRecord) : []),
    [database?.entradas]
  );
  const safeSaidas = useMemo(
    () => (Array.isArray(database?.saidas) ? database.saidas.filter(isValidDescRecord) : []),
    [database?.saidas]
  );
  const safeRda = useMemo(
    () => (Array.isArray(database?.rda) ? database.rda.filter(isValidDescRecord) : []),
    [database?.rda]
  );
  const safeEquipamentos = useMemo(
    () => (Array.isArray(database?.equipamentos) ? database.equipamentos : []),
    [database?.equipamentos]
  );

  const stockIndex = useMemo(() => buildStockSearchIndex(safeStocks), [safeStocks]);
  const equipIndex = useMemo(() => buildEquipamentoSearchIndex(safeEquipamentos), [safeEquipamentos]);

  const results = useMemo(() => {
    if (!query) {
      return {
        stocks: [] as RankedEntry<StockItem>[],
        entradas: [] as RankedEntry<EntradaRecord>[],
        saidas: [] as RankedEntry<SaidaRecord>[],
        rdas: [] as RankedEntry<RDARecord>[],
        equipamentos: [] as RankedEntry<EquipamentoRecord>[],
        missingTokens: [] as string[],
        isMultiToken: false,
        hasAnyExact: false,
        hasNoExactForSingleQuery: false,
        uniqueExactStock: null as StockItem | null,
        uniqueExactEquip: null as EquipamentoRecord | null,
      };
    }

    const rawTokens =
      searchTerm.includes(',') || searchTerm.includes(';') || searchTerm.includes('\n')
        ? searchTerm
            .split(/[,;\n]+/)
            .map((tk) => cleanScannerInput(tk))
            .filter(Boolean)
        : [cleanedSearch].filter(Boolean);

    const isMultiToken = rawTokens.length > 1;
    const tokenFoundMap = new Map<string, boolean>();
    rawTokens.forEach((tk) => tokenFoundMap.set(tk.toLowerCase(), false));

    const stockSeen = new Set<StockItem>();
    const entradaSeen = new Set<EntradaRecord>();
    const saidaSeen = new Set<SaidaRecord>();
    const rdaSeen = new Set<RDARecord>();
    const equipSeen = new Set<EquipamentoRecord>();

    const stocksAgg: RankedEntry<StockItem>[] = [];
    const entradasAgg: RankedEntry<EntradaRecord>[] = [];
    const saidasAgg: RankedEntry<SaidaRecord>[] = [];
    const rdasAgg: RankedEntry<RDARecord>[] = [];
    const equipAgg: RankedEntry<EquipamentoRecord>[] = [];

    let uniqueExactStock: StockItem | null = null;
    let uniqueExactEquip: EquipamentoRecord | null = null;

    rawTokens.forEach((tk) => {
      const tkLower = tk.toLowerCase();
      let tkMatchedAny = false;

      const stockRes = searchStocksSmart(stockIndex, tk, {
        limit: safeStocks.length || 5000,
        matchCrossRefExact: false,
      });
      if (!isMultiToken && stockRes.exactMatches.length === 1) {
        uniqueExactStock = stockRes.exactMatches[0].item;
      }
      if (stockRes.displayResults.length > 0) {
        tkMatchedAny = true;
        stockRes.displayResults.forEach((r) => {
          if (!stockSeen.has(r.item)) {
            stockSeen.add(r.item);
            stocksAgg.push({ item: r.item, tier: r.tier, matchedQuery: tk });
          }
        });
      }

      const entradaRes = rankRecordsByQuery(
        safeEntradas,
        tk,
        (e) => [e['N.S / PART NUMBER'], e['FLEET Nº'], e['Nº RDA']],
        (e) => [e['DESCRIPTION / SHORT TEXT'], e['CROSS REFERENCE'], e['FORNECEDOR']]
      );
      if (entradaRes.length > 0) {
        tkMatchedAny = true;
        entradaRes.forEach((r) => {
          if (!entradaSeen.has(r.item)) {
            entradaSeen.add(r.item);
            entradasAgg.push({ item: r.item, tier: r.tier, matchedQuery: tk });
          }
        });
      }

      const saidaRes = rankRecordsByQuery(
        safeSaidas,
        tk,
        (s) => [s['N.S / PART NUMBER'], s['FLEET Nº'], s['PLATE Nº'], s['ORDEM DE TRABALHO']],
        (s) => [s['DESCRIPTION / SHORT TEXT'], s['PROJECT C.C']]
      );
      if (saidaRes.length > 0) {
        tkMatchedAny = true;
        saidaRes.forEach((r) => {
          if (!saidaSeen.has(r.item)) {
            saidaSeen.add(r.item);
            saidasAgg.push({ item: r.item, tier: r.tier, matchedQuery: tk });
          }
        });
      }

      const rdaRes = rankRecordsByQuery(
        safeRda,
        tk,
        (r) => [r['Nº RDA'], r['PO Nº'], r['N.S / PART NUMBER']],
        (r) => [r['DESCRIPTION / SHORT TEXT'], r['EQUIPAMENTO']]
      );
      if (rdaRes.length > 0) {
        tkMatchedAny = true;
        rdaRes.forEach((r) => {
          if (!rdaSeen.has(r.item)) {
            rdaSeen.add(r.item);
            rdasAgg.push({ item: r.item, tier: r.tier, matchedQuery: tk });
          }
        });
      }

      const equipRes = searchEquipamentosSmart(equipIndex, tk, {
        limit: safeEquipamentos.length || 5000,
      });
      if (!isMultiToken && equipRes.exactMatches.length === 1) {
        uniqueExactEquip = equipRes.exactMatches[0].item;
      }
      if (equipRes.displayResults.length > 0) {
        tkMatchedAny = true;
        equipRes.displayResults.forEach((r) => {
          if (!equipSeen.has(r.item)) {
            equipSeen.add(r.item);
            equipAgg.push({ item: r.item, tier: r.tier, matchedQuery: tk });
          }
        });
      }

      if (tkMatchedAny) {
        tokenFoundMap.set(tkLower, true);
      }
    });

    if (isMultiToken) {
      stocksAgg.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
      entradasAgg.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
      saidasAgg.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
      rdasAgg.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
      equipAgg.sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier]);
    }

    const missingTokens = rawTokens.filter((tk) => !tokenFoundMap.get(tk.toLowerCase()));
    const missingStockItems: RankedEntry<StockItem>[] = missingTokens.map((tk, idx) => ({
      item: {
        _id: `search-missing-${tk}-${idx}`,
        'N.S / PART NUMBER': tk,
        'DESCRIPTION / SHORT TEXT': 'Item não encontrado',
        STATUS: 'Item não encontrado',
        STOCK: 0,
        'UN. M': 'UN',
        BRAND: '—',
      } as unknown as StockItem,
      tier: 'PARECIDO',
      matchedQuery: tk,
      notFound: true,
    }));

    const hasAnyExact =
      stocksAgg.some((x) => x.tier === 'EXATO') ||
      entradasAgg.some((x) => x.tier === 'EXATO') ||
      saidasAgg.some((x) => x.tier === 'EXATO') ||
      rdasAgg.some((x) => x.tier === 'EXATO') ||
      equipAgg.some((x) => x.tier === 'EXATO');

    const realMatchesCount =
      stocksAgg.length +
      entradasAgg.length +
      saidasAgg.length +
      rdasAgg.length +
      equipAgg.length;

    return {
      stocks: [...stocksAgg, ...missingStockItems],
      entradas: entradasAgg,
      saidas: saidasAgg,
      rdas: rdasAgg,
      equipamentos: equipAgg,
      missingTokens,
      isMultiToken,
      hasAnyExact,
      hasNoExactForSingleQuery: !isMultiToken && realMatchesCount > 0 && !hasAnyExact,
      uniqueExactStock,
      uniqueExactEquip,
    };
  }, [
    query,
    searchTerm,
    cleanedSearch,
    stockIndex,
    equipIndex,
    safeStocks.length,
    safeEquipamentos.length,
    safeEntradas,
    safeSaidas,
    safeRda,
  ]);

  const totalMatches =
    results.stocks.length +
    results.entradas.length +
    results.saidas.length +
    results.rdas.length +
    results.equipamentos.length;

  return (
    <div className="space-y-5 animate-in fade-in">
      {/* Search Input Box & Filter Badges */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 lg:p-6 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Search className="w-5 h-5 text-blue-600" />
              <span>{t('search.title')}</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('search.subtitle')}
            </p>
          </div>

          {/* Filtros rápidos por Tipo de Registo */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1 mr-1">
              <Filter className="w-3 h-3" />
              <span>{t('b4a.filterColon')}</span>
            </span>
            {[
              { id: 'ALL', label: t('common.all'), count: totalMatches },
              { id: 'STOCKS', label: t('bottomNav.stock'), count: results.stocks.length },
              { id: 'ENTRADAS', label: t('bottomNav.entrada'), count: results.entradas.length },
              { id: 'SAIDAS', label: t('bottomNav.saida'), count: results.saidas.length },
              { id: 'RDA', label: t('bottomNav.rda'), count: results.rdas.length },
              { id: 'FROTA', label: t('perm.cat.fleet'), count: results.equipamentos.length },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFilterType(f.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                  selectedFilterType === f.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded-full tabular-nums ${
                    selectedFilterType === f.id
                      ? 'bg-blue-800 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                // Evita acionar submissão se leitor de código de barras enviar Enter
                e.preventDefault();
                const cleaned = cleanScannerInput(searchTerm);
                if (cleaned !== searchTerm) setSearchTerm(cleaned);
              }
            }}
            placeholder={t('search.placeholder')}
            className="w-full pl-11 pr-10 py-3 text-sm bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-750 focus:bg-white dark:focus:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-blue-500 outline-none transition font-medium text-slate-900 dark:text-white"
            autoFocus
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer p-1"
              title={t('rdaTracking.clearSearch')}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Results Header */}
      {query && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-2">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {t('search.foundPrefix')}{' '}
            <strong className="text-slate-900 dark:text-white tabular-nums">{totalMatches}</strong>{' '}
            {t('search.foundSuffix')} "
            <span className="font-semibold text-blue-600 dark:text-blue-400">{cleanedSearch}</span>"
            {selectedFilterType !== 'ALL' && (
              <span className="ml-1 text-slate-500">{t('b4a.parActiveFilter')} {selectedFilterType})</span>
            )}
          </p>

          {results.hasAnyExact && !results.isMultiToken && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('b4a.exactMatchTop')}</span>
          )}
        </div>
      )}

      {/* Aviso quando não existe correspondência exata na pesquisa única */}
      {results.hasNoExactForSingleQuery && (
        <div className="bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl px-4 py-2.5 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>
            {t('ops.noExactMatchFor')} <strong className="font-mono">"{cleanedSearch}"</strong>{t('ops.similarItemsDot')}</span>
        </div>
      )}

      {/* Aviso de Pesquisa Preservada e Itens Não Encontrados */}
      {results.missingTokens && results.missingTokens.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200 animate-in fade-in">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>
              <strong>{t('ops.preservedSearchColon')}</strong>{' '}
              <strong>{results.missingTokens.length}</strong>{' '}
              {results.missingTokens.length === 1
                ? t('ops.requestedItemNotFound')
                : t('ops.requestedItemsNotFound')}{' '}
              e{' '}
              {results.missingTokens.length === 1 ? t('ops.isRegistered') : t('ops.areRegistered')} {t('ops.inResultAs')}{' '}
              <strong className="text-rose-700 dark:text-rose-400">{t('ops.itemNotFoundQuoted')}</strong> {t('b4a.noOmissionsNoInvention')}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {results.missingTokens.map((tk) => (
              <span
                key={tk}
                className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[10px] font-mono font-bold"
              >
                {tk}{t('ops.colonItemNotFound')}</span>
            ))}
          </div>
        </div>
      )}

      {/* Cartões de confirmação exata única quando aplicável */}
      {query && !results.isMultiToken && (results.uniqueExactStock || results.uniqueExactEquip) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {results.uniqueExactStock && (selectedFilterType === 'ALL' || selectedFilterType === 'STOCKS') && (
            <ExactStockCard item={results.uniqueExactStock} stockIndex={stockIndex} userRole={userRole} />
          )}
          {results.uniqueExactEquip && (selectedFilterType === 'ALL' || selectedFilterType === 'FROTA') && (
            <ExactEquipmentCard equipamento={results.uniqueExactEquip} saidas={safeSaidas} />
          )}
        </div>
      )}

      {/* Results Sections */}
      {!query ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center border border-slate-200/80 dark:border-slate-800 text-slate-500 text-xs space-y-2">
          <Search className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="font-semibold text-slate-700 dark:text-slate-200">{t('search.typeTerm')}</div>
          <p className="text-slate-400 max-w-sm mx-auto">
            {t('search.typeTermDesc')}
          </p>
        </div>
      ) : totalMatches === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center border border-slate-200/80 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs">
          {t('search.noResults')} "{cleanedSearch}".
        </div>
      ) : (
        <div className="space-y-4">
          {/* STOCKS results */}
          {(selectedFilterType === 'ALL' || selectedFilterType === 'STOCKS') && results.stocks.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Boxes className="w-4 h-4 text-blue-600" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                    {t('search.itemsInStock')} ({results.stocks.length})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('inventory')}
                  className="text-xs text-blue-600 dark:text-blue-400 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {t('search.viewInInventory')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {results.stocks.slice(0, limits.stocks).map((entry, idx) => {
                  const { item, tier, matchedQuery, notFound } = entry;
                  const isNotFound = notFound || item['DESCRIPTION / SHORT TEXT'] === 'Item não encontrado';
                  const isExact = !isNotFound && tier === 'EXATO';
                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        isNotFound
                          ? 'bg-rose-50/70 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60'
                          : isExact
                          ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700'
                      }`}
                    >
                      <div className="overflow-hidden min-w-0">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                          {isExact && (
                            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Exato
                            </span>
                          )}
                          {isNotFound ? (
                            <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-bold italic">
                              <span className="px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 text-[9px] font-black border border-rose-300 dark:border-rose-800">
                                {t('ops.notFoundUpper')}</span>
                              {t('ops.itemNotFound')}</span>
                          ) : (
                            <HighlightText
                              text={String(item['DESCRIPTION / SHORT TEXT'] || '')}
                              query={matchedQuery}
                              className="truncate"
                            />
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                          P/N: <HighlightText text={String(item['N.S / PART NUMBER'] || '')} query={matchedQuery} />
                          {item['BRAND'] ? (
                            <>
                              {' • '}
                              <HighlightText text={String(item['BRAND'] || '')} query={matchedQuery} />
                            </>
                          ) : null}
                          {item['CROSS REFERENCE'] ? (
                            <>
                              {' • Ref: '}
                              <HighlightText text={String(item['CROSS REFERENCE'] || '')} query={matchedQuery} />
                            </>
                          ) : null}
                        </div>
                      </div>
                      <span
                        className={`font-extrabold text-sm px-2.5 py-1 rounded-lg border shrink-0 tabular-nums ${
                          isNotFound
                            ? 'text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-900/50 border-rose-300 dark:border-rose-800 text-xs font-mono font-bold'
                            : 'text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {isNotFound ? t('ops.itemNotFound') : `${item['STOCK']} ${item['UN. M'] || 'UN'}`}
                      </span>
                    </div>
                  );
                })}
              </div>
              {results.stocks.length > limits.stocks && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setLimits((prev) => ({ ...prev, stocks: prev.stocks + PAGE_STEP }))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, results.stocks.length - limits.stocks)} {t('common.of')} {results.stocks.length - limits.stocks})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ENTRADAS results */}
          {(selectedFilterType === 'ALL' || selectedFilterType === 'ENTRADAS') && results.entradas.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <ArrowDownLeft className="w-4 h-4 text-emerald-600" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                    {t('search.materialEntries')} ({results.entradas.length})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('entradas')}
                  className="text-xs text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {t('search.viewInEntradas')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {results.entradas.slice(0, limits.entradas).map(({ item, tier, matchedQuery }, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      tier === 'EXATO'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        {tier === 'EXATO' && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Exato
                          </span>
                        )}
                        <HighlightText
                          text={String(item['DESCRIPTION / SHORT TEXT'] || '')}
                          query={matchedQuery}
                          className="truncate"
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatDateOnly(item['DATE'])}
                        {item['N.S / PART NUMBER'] ? (
                          <>
                            {' • P/N: '}
                            <HighlightText text={String(item['N.S / PART NUMBER'])} query={matchedQuery} className="font-mono" />
                          </>
                        ) : null}
                        {' • '}
                        {t('table.fleet')}: <HighlightText text={String(item['FLEET Nº'] || 'N/A')} query={matchedQuery} />
                      </div>
                    </div>
                    <span className="font-extrabold text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 shrink-0 tabular-nums">
                      +{item['QTD']} {item['UN. M']}
                    </span>
                  </div>
                ))}
              </div>
              {results.entradas.length > limits.entradas && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setLimits((prev) => ({ ...prev, entradas: prev.entradas + PAGE_STEP }))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, results.entradas.length - limits.entradas)} {t('common.of')} {results.entradas.length - limits.entradas})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* SAIDAS results */}
          {(selectedFilterType === 'ALL' || selectedFilterType === 'SAIDAS') && results.saidas.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <ArrowUpRight className="w-4 h-4 text-orange-600" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                    {t('search.materialOutputs')} ({results.saidas.length})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('saidas')}
                  className="text-xs text-orange-600 dark:text-orange-400 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {t('search.viewInSaidas')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {results.saidas.slice(0, limits.saidas).map(({ item, tier, matchedQuery }, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      tier === 'EXATO'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        {tier === 'EXATO' && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Exato
                          </span>
                        )}
                        <HighlightText
                          text={String(item['DESCRIPTION / SHORT TEXT'] || '')}
                          query={matchedQuery}
                          className="truncate"
                        />
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {formatDateOnly(item['DATE'])}
                        {item['N.S / PART NUMBER'] ? (
                          <>
                            {' • P/N: '}
                            <HighlightText text={String(item['N.S / PART NUMBER'])} query={matchedQuery} className="font-mono" />
                          </>
                        ) : null}
                        {item['FLEET Nº'] ? (
                          <>
                            {t('b4a.bulletFleet')}
                            <HighlightText text={String(item['FLEET Nº'])} query={matchedQuery} className="font-mono" />
                          </>
                        ) : null}
                        {' • OT: '}
                        <HighlightText text={String(item['ORDEM DE TRABALHO'] || 'N/A')} query={matchedQuery} />
                      </div>
                    </div>
                    <span className="font-extrabold text-xs text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/60 px-2.5 py-1 rounded-lg border border-orange-200 dark:border-orange-800 shrink-0 tabular-nums">
                      -{item['QTD']} {item['UN. M']}
                    </span>
                  </div>
                ))}
              </div>
              {results.saidas.length > limits.saidas && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setLimits((prev) => ({ ...prev, saidas: prev.saidas + PAGE_STEP }))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, results.saidas.length - limits.saidas)} {t('common.of')} {results.saidas.length - limits.saidas})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* RDA results */}
          {(selectedFilterType === 'ALL' || selectedFilterType === 'RDA') && results.rdas.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-purple-600" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                    {t('search.rdaRequests')} ({results.rdas.length})
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('rda')}
                  className="text-xs text-purple-600 dark:text-purple-400 font-bold flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {t('search.viewInRda')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {results.rdas.slice(0, limits.rdas).map(({ item, tier, matchedQuery }, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      tier === 'EXATO'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        {tier === 'EXATO' && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Exato
                          </span>
                        )}
                        <span className="truncate">
                          RDA: <HighlightText text={String(item['Nº RDA'] || '')} query={matchedQuery} /> •{' '}
                          <HighlightText text={String(item['DESCRIPTION / SHORT TEXT'] || '')} query={matchedQuery} />
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        PO: <HighlightText text={String(item['PO Nº'] || 'N/A')} query={matchedQuery} /> • P/N:{' '}
                        <HighlightText text={String(item['N.S / PART NUMBER'] || 'N/A')} query={matchedQuery} className="font-mono" /> {t('b4a.bulletQtyReq')}{' '}
                        {item['QTD']}
                      </div>
                    </div>
                    <span className="font-bold text-[10px] text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/60 px-2.5 py-1 rounded-lg border border-purple-200 dark:border-purple-800 shrink-0">
                      {item['STATUS'] || t('rda.badgePending')}
                    </span>
                  </div>
                ))}
              </div>
              {results.rdas.length > limits.rdas && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setLimits((prev) => ({ ...prev, rdas: prev.rdas + PAGE_STEP }))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, results.rdas.length - limits.rdas)} {t('common.of')} {results.rdas.length - limits.rdas})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Frota / Equipamentos results */}
          {(selectedFilterType === 'ALL' || selectedFilterType === 'FROTA') && results.equipamentos.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-indigo-600" />
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase">
                    {t('search.fleetEquipments')} ({results.equipamentos.length})
                  </h4>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {results.equipamentos.slice(0, limits.equipamentos).map(({ item, tier, matchedQuery }, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      tier === 'EXATO'
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800/70'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="overflow-hidden min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                        {tier === 'EXATO' && (
                          <span className="inline-flex items-center gap-0.5 text-[9.5px] font-bold uppercase text-emerald-700 dark:text-emerald-400 shrink-0">
                            <CheckCircle2 className="w-3 h-3" />
                            Exato
                          </span>
                        )}
                        <span className="truncate">
                          Fleet: <HighlightText text={String(item['Fleet Nº'] || '')} query={matchedQuery} /> (
                          <HighlightText text={String(item['Brand'] || '')} query={matchedQuery} />{' '}
                          <HighlightText text={String(item['Model'] || '')} query={matchedQuery} />)
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                        Plate: <HighlightText text={String(item['Plate-Nº'] || 'N/A')} query={matchedQuery} /> • Asset:{' '}
                        <HighlightText text={String(item['Asset Nº'] || 'N/A')} query={matchedQuery} />
                        {item['Serial-Nº'] ? (
                          <>
                            {t('b4a.bulletSerial')}
                            <HighlightText text={String(item['Serial-Nº'])} query={matchedQuery} />
                          </>
                        ) : null}
                      </div>
                    </div>
                    <span className="font-bold text-[10px] text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 rounded-lg border border-indigo-200 dark:border-indigo-800 shrink-0">
                      {item['ACTUAL SITUATION'] || item['Condition'] || t('b4a.operationalCaps')}
                    </span>
                  </div>
                ))}
              </div>
              {results.equipamentos.length > limits.equipamentos && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setLimits((prev) => ({ ...prev, equipamentos: prev.equipamentos + PAGE_STEP }))}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, results.equipamentos.length - limits.equipamentos)} {t('common.of')} {results.equipamentos.length - limits.equipamentos})
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

