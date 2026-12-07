import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertTriangle,
  CheckCircle2,
  Boxes,
  Tag,
  ChevronDown,
  ChevronUp,
  Database,
  Flame,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import { StockItem, WarehouseContext } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { determineRecordWarehouse } from '../utils/warehouseUtils';

interface StockCategorizationProps {
  stocks?: StockItem[];
  onViewAll: () => void;
  onFilterStatus?: (status: string) => void;
  onFilterCategory?: (category: string) => void;
}

export const StockCategorization: React.FC<StockCategorizationProps> = React.memo(({
  stocks = [],
  onViewAll,
  onFilterStatus,
  onFilterCategory,
}) => {
  const { t } = useLanguage();
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [armazemSelecionado, setArmazemSelecionado] = useState<WarehouseContext | 'ALL' | 'SEM_ARMAZEM'>('ALL');

  // 1. Filtragem estrita: retira EXCLUSIVAMENTE da folha STOCKS e descarta qualquer linha sem descrição
  const validStocks = useMemo(() => {
    return (stocks || []).filter((s) => {
      const desc = String(
        s['DESCRIPTION / SHORT TEXT'] ||
        s['DESCRIPTION'] ||
        s['DESCRICAO'] ||
        s['DESCRIÇÃO'] ||
        s['SHORT TEXT'] ||
        ''
      ).trim();
      if (!desc) return false;
      const lower = desc.toLowerCase();
      return (
        desc !== '-' &&
        desc !== '.' &&
        lower !== 'n/a' &&
        lower !== '#n/a' &&
        lower !== 'na' &&
        lower !== 'nan' &&
        lower !== 'null' &&
        lower !== 'undefined' &&
        !lower.includes('sem descri') &&
        !lower.includes('sem descricao') &&
        lower !== 'sem resultado'
      );
    });
  }, [stocks]);

  // Função segura para determinar o armazém de cada item (normalização com trim() e toLowerCase())
  const getStockWarehouse = useMemo(() => {
    return (s: StockItem): 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'SEM_ARMAZEM' => {
      const loc = String(s['LOCATION'] || s['LOCALIZAÇÃO'] || s['armazem'] || s['ARMAZÉM'] || '').trim().toLowerCase();
      const whId = String(s.warehouse_id || '').trim().toLowerCase();
      const rda = String(s['Nº RDA'] || s['RDA'] || s['RDA Nº'] || '').trim();

      if (!loc && !whId && !rda) {
        return 'SEM_ARMAZEM';
      }

      if (whId.includes('afungi') || loc.includes('afungi') || loc.includes('palma')) return 'AFUNGI';
      if (whId.includes('maputo') || loc.includes('maputo') || loc.includes('mhl') || loc.includes('barloworld') || loc.includes('sede')) return 'MAPUTO';
      if (whId.includes('pemba') || loc.includes('pemba') || loc.includes('projeto 8900') || loc.includes('central pemba')) return 'PEMBA';

      const detected = determineRecordWarehouse(s, 'PEMBA');
      return detected;
    };
  }, []);

  // 2. Filtragem dos itens pelo armazém escolhido ANTES de agrupar e calcular totais
  const filteredStocks = useMemo(() => {
    console.log(`📦 [StockCategorization] Filtrando por armazém: "${armazemSelecionado}" | Total stock bruto: ${validStocks.length}`);
    return validStocks.filter((s) => {
      const wh = getStockWarehouse(s);
      if (armazemSelecionado === 'ALL') {
        return true;
      }
      return wh === armazemSelecionado;
    });
  }, [validStocks, armazemSelecionado, getStockWarehouse]);

  // 3. Contadores e Métricas de Status exclusivamente do armazém selecionado
  const stats = useMemo(() => {
    let stockZero = 0;
    let stockBaixo = 0;
    let stockNormal = 0;
    let stockOtimo = 0;

    filteredStocks.forEach((s) => {
      const st = String(s['STATUS'] || (s as any)['STOCK STATUS'] || '').toUpperCase().trim();
      const qty = Number(s['STOCK']);

      if (st.includes('ZERO') || (!isNaN(qty) && qty <= 0)) {
        stockZero++;
      } else if (st.includes('BAIXO') || (!isNaN(qty) && qty < 5)) {
        stockBaixo++;
      } else if (st.includes('NORMAL')) {
        stockNormal++;
      } else if (st.includes('ÓTIMO') || st.includes('OTIMO') || (!isNaN(qty) && qty > 15)) {
        stockOtimo++;
      } else {
        if (qty <= 0) stockZero++;
        else if (qty < 5) stockBaixo++;
        else stockNormal++;
      }
    });

    const total = filteredStocks.length;
    const pctZero = total > 0 ? Math.round((stockZero / total) * 100) : 0;
    const pctBaixo = total > 0 ? Math.round((stockBaixo / total) * 100) : 0;
    const pctNormal = total > 0 ? Math.round((stockNormal / total) * 100) : 0;
    const pctOtimo = total > 0 ? Math.round((stockOtimo / total) * 100) : 0;

    return {
      total,
      stockZero,
      stockBaixo,
      stockNormal,
      stockOtimo,
      pctZero,
      pctBaixo,
      pctNormal,
      pctOtimo,
    };
  }, [filteredStocks]);

  // 4. Agrupamento por Categoria com base EXCLUSIVA no armazém selecionado (Categorias sem itens mostram 0)
  const categoriesList = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        filterKey: string;
        total: number;
        stockZero: number;
        stockBaixo: number;
        stockNormal: number;
        stockOtimo: number;
        totalQty: number;
      }
    >();

    filteredStocks.forEach((s) => {
      const rawCat = String(s['CATEGORIA'] || '').trim();
      let displayName = rawCat;
      let filterKey = rawCat;

      if (!rawCat || rawCat === '-' || rawCat.toUpperCase() === '#N/A' || rawCat.toLowerCase() === 'n/a') {
        displayName = 'NÃO CLASSIFICADO';
        filterKey = '#N/A';
      } else {
        displayName = rawCat.toUpperCase();
        filterKey = rawCat.toUpperCase();
      }

      if (!map.has(displayName)) {
        map.set(displayName, {
          name: displayName,
          filterKey,
          total: 0,
          stockZero: 0,
          stockBaixo: 0,
          stockNormal: 0,
          stockOtimo: 0,
          totalQty: 0,
        });
      }

      const entry = map.get(displayName)!;
      entry.total++;

      const qty = Number(s['STOCK']) || 0;
      entry.totalQty += qty;

      const st = String(s['STATUS'] || (s as any)['STOCK STATUS'] || '').toUpperCase().trim();
      if (st.includes('ZERO') || qty <= 0) {
        entry.stockZero++;
      } else if (st.includes('BAIXO') || qty < 5) {
        entry.stockBaixo++;
      } else if (st.includes('NORMAL')) {
        entry.stockNormal++;
      } else {
        entry.stockOtimo++;
      }
    });

    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredStocks]);

  const displayedCategories = showAllCategories
    ? categoriesList
    : categoriesList.slice(0, 6);

  return (
    <div className="glass-panel rounded-2xl p-2.5 sm:p-3 space-y-2.5">
      {/* Header Compacto de Linha Única */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Boxes className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <h3 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider truncate">
            {t('stockCat.title')}
            {armazemSelecionado !== 'ALL' && (
              <span className="ml-1 text-indigo-600 dark:text-indigo-400 font-mono">
                ({armazemSelecionado === 'SEM_ARMAZEM' ? t('shell.noWarehouse') : armazemSelecionado})
              </span>
            )}
          </h3>
          <span className="text-[9px] font-bold text-indigo-600 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/80 border border-indigo-100 dark:border-indigo-800 px-1.5 py-0.2 rounded-md font-mono shrink-0">
            {t('shell.stocksSheetUpper')}</span>
        </div>

        <button
          id="view-all-stocks-btn"
          onClick={onViewAll}
          className="inline-flex items-center gap-1 text-[10px] btn-lime-primary px-2.5 py-1 cursor-pointer shrink-0"
        >
          <Database className="w-3 h-3" />
          <span>{t('stockCat.viewArtigos')}</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>

      {/* Seletor de Armazém no Topo da Categorização */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-1">
          <Building2 className="w-3.5 h-3.5 text-indigo-500" />
          <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-tight">
            {t('shell.warehouseColon')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
          {[
            { key: 'ALL', label: t('common.all'), icon: '🌐' },
            { key: 'PEMBA', label: 'Pemba', icon: '🏛️' },
            { key: 'AFUNGI', label: 'Afungi', icon: '🌊' },
            { key: 'MAPUTO', label: 'Maputo', icon: '🏙️' },
            { key: 'SEM_ARMAZEM', label: t('shell.noWarehouse'), icon: '📦' },
          ].map((wh) => (
            <button
              key={wh.key}
              type="button"
              onClick={() => {
                console.log(`🏢 [StockCategorization] Selecionou armazém: ${wh.key}`);
                setArmazemSelecionado(wh.key as any);
              }}
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition flex items-center gap-1 cursor-pointer ${
                armazemSelecionado === wh.key
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{wh.icon}</span>
              <span>{wh.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 4 Cards de Status Ultracompactos */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2">
        {/* Card 1: ZERO */}
        <div
          id="stock-status-zero-card"
          onClick={() => {
            console.log('🔥 [StockCategorization] Clicou status: STOCK ZERO');
            if (onFilterStatus) onFilterStatus('STOCK ZERO');
          }}
          className="kpi-glass-card p-2 sm:p-2.5 rounded-2xl bg-rose-50/70 hover:bg-rose-100/70 dark:bg-rose-950/30 dark:hover:bg-rose-900/40 border border-rose-200/70 dark:border-rose-500/25 cursor-pointer flex flex-col justify-between min-h-[52px]"
          title={t('shell.filterZeroStock')}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <Flame className="w-3 h-3 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="text-[10px] font-extrabold text-rose-900 dark:text-rose-300 uppercase">
                ZERO
              </span>
            </div>
            <span className="text-[9px] font-bold text-rose-600 dark:text-rose-300 font-mono bg-rose-100/80 dark:bg-rose-900/60 px-1 py-0.2 rounded">
              {stats.pctZero}%
            </span>
          </div>

          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-rose-100 leading-tight">
              {stats.stockZero.toLocaleString()}
            </span>
            <span className="text-[10px] font-semibold text-rose-700 dark:text-rose-300">
              {t('alerts.exhausted')}</span>
          </div>

          <div className="w-full bg-rose-200/80 dark:bg-rose-900/50 h-0.5 rounded-full overflow-hidden mt-1">
            <div
              className="progress-bar-reveal bg-rose-500 h-full rounded-full transition-all duration-700 ease-out"
              style={{ width: `${stats.pctZero}%` }}
            />
          </div>
        </div>

        {/* Card 2: BAIXO */}
        <div
          id="stock-status-baixo-card"
          onClick={() => {
            console.log('⚠️ [StockCategorization] Clicou status: STOCK BAIXO');
            if (onFilterStatus) onFilterStatus('STOCK BAIXO');
          }}
          className="kpi-glass-card p-2 sm:p-2.5 rounded-2xl bg-amber-50/70 hover:bg-amber-100/70 dark:bg-amber-950/30 dark:hover:bg-amber-900/40 border border-amber-200/70 dark:border-amber-500/25 cursor-pointer flex flex-col justify-between min-h-[52px]"
          title={t('shell.filterLowStock')}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-[10px] font-extrabold text-amber-900 dark:text-amber-300 uppercase">
                BAIXO
              </span>
            </div>
            <span className="text-[9px] font-bold text-amber-600 dark:text-amber-300 font-mono bg-amber-100/80 dark:bg-amber-900/60 px-1 py-0.2 rounded">
              {stats.pctBaixo}%
            </span>
          </div>

          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-amber-100 leading-tight">
              {stats.stockBaixo.toLocaleString()}
            </span>
            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              {t('shell.ltMin')}</span>
          </div>

          <div className="w-full bg-amber-200/80 dark:bg-amber-900/50 h-0.5 rounded-full overflow-hidden mt-1">
            <div
              className="progress-bar-reveal bg-amber-500 h-full rounded-full transition-all duration-700 ease-out"
              style={{ width: `${stats.pctBaixo}%` }}
            />
          </div>
        </div>

        {/* Card 3: NORMAL */}
        <div
          id="stock-status-normal-card"
          onClick={() => {
            console.log('✅ [StockCategorization] Clicou status: STOCK NORMAL');
            if (onFilterStatus) onFilterStatus('STOCK NORMAL');
          }}
          className="kpi-glass-card p-2 sm:p-2.5 rounded-2xl bg-emerald-50/70 hover:bg-emerald-100/70 dark:bg-emerald-950/30 dark:hover:bg-emerald-900/40 border border-emerald-200/70 dark:border-emerald-500/25 cursor-pointer flex flex-col justify-between min-h-[52px]"
          title={t('shell.filterNormalStock')}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="text-[10px] font-extrabold text-emerald-900 dark:text-emerald-300 uppercase">
                NORMAL
              </span>
            </div>
            <span className="text-[9px] font-bold text-emerald-600 dark:text-emerald-300 font-mono bg-emerald-100/80 dark:bg-emerald-900/60 px-1 py-0.2 rounded">
              {stats.pctNormal}%
            </span>
          </div>

          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-emerald-100 leading-tight">
              {stats.stockNormal.toLocaleString()}
            </span>
            <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              {t('shell.safe')}</span>
          </div>

          <div className="w-full bg-emerald-200/80 dark:bg-emerald-900/50 h-0.5 rounded-full overflow-hidden mt-1">
            <div
              className="progress-bar-reveal bg-emerald-500 h-full rounded-full transition-all duration-700 ease-out"
              style={{ width: `${stats.pctNormal}%` }}
            />
          </div>
        </div>

        {/* Card 4: ÓTIMO */}
        <div
          id="stock-status-otimo-card"
          onClick={() => {
            console.log('🛡️ [StockCategorization] Clicou status: STOCK ÓTIMO');
            if (onFilterStatus) onFilterStatus('STOCK ÓTIMO');
          }}
          className="kpi-glass-card p-2 sm:p-2.5 rounded-2xl bg-teal-50/70 hover:bg-teal-100/70 dark:bg-teal-950/30 dark:hover:bg-teal-900/40 border border-teal-200/70 dark:border-teal-500/25 cursor-pointer flex flex-col justify-between min-h-[52px]"
          title={t('shell.filterOptimalStock')}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-teal-600 dark:text-teal-400 shrink-0" />
              <span className="text-[10px] font-extrabold text-teal-900 dark:text-teal-300 uppercase">
                {t('shell.optimalUpper')}</span>
            </div>
            <span className="text-[9px] font-bold text-teal-600 dark:text-teal-300 font-mono bg-teal-100/80 dark:bg-teal-900/60 px-1 py-0.2 rounded">
              {stats.pctOtimo}%
            </span>
          </div>

          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-base sm:text-lg font-mono font-black text-slate-900 dark:text-teal-100 leading-tight">
              {stats.stockOtimo.toLocaleString()}
            </span>
            <span className="text-[10px] font-semibold text-teal-700 dark:text-teal-300">
              Alto
            </span>
          </div>

          <div className="w-full bg-teal-200/80 dark:bg-teal-900/50 h-0.5 rounded-full overflow-hidden mt-1">
            <div
              className="progress-bar-reveal bg-teal-500 h-full rounded-full transition-all duration-700 ease-out"
              style={{ width: `${stats.pctOtimo}%` }}
            />
          </div>
        </div>
      </div>

      {/* Secção de Categorias Ultracompacta */}
      <div className="pt-1.5 space-y-1.5 border-t border-slate-100 dark:border-slate-800">
        <div className="flex justify-between items-center">
          <span className="text-[10px] font-black text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1">
            <Tag className="w-3 h-3 text-indigo-500" />
            {t('shell.categoriesInStocksSheet')}{categoriesList.length})
          </span>
          <span className="text-[9px] text-slate-400 font-medium">
            {t('cat.tapToFilter')}</span>
        </div>

        {/* Grid de Cartões de Categoria */}
        {displayedCategories.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
            {t('shell.noStockCategories')}</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-1.5">
            {displayedCategories.map((cat) => {
              const activeCount = cat.stockBaixo + cat.stockNormal + cat.stockOtimo;
              const activePct = cat.total > 0 ? Math.round((activeCount / cat.total) * 100) : 0;
              const zeroPct = cat.total > 0 ? Math.round((cat.stockZero / cat.total) * 100) : 0;

              const shortName = cat.name.length > 8 ? cat.name.slice(0, 5) + '...' : cat.name;

              return (
                <div
                  key={cat.name}
                  id={`cat-card-${cat.filterKey}`}
                  onClick={() => {
                    console.log(`🏷️ [StockCategorization] Categoria clicada: "${cat.name}" (filterKey: "${cat.filterKey}") | Total itens: ${cat.total}`);
                    if (onFilterCategory) onFilterCategory(cat.filterKey);
                  }}
                  className="kpi-glass-card p-2 sm:p-2.5 rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/60 dark:bg-white/[0.04] hover:bg-indigo-50/50 dark:hover:bg-white/[0.08] cursor-pointer flex flex-col justify-between space-y-1 min-h-[52px]"
                  title={`${cat.name}: ${cat.total} itens`}
                >
                  <div className="flex justify-between items-center gap-1">
                    <span className="text-[10px] font-extrabold text-slate-800 dark:text-slate-200 truncate" title={cat.name}>
                      {shortName}
                    </span>
                    <span className="text-[9px] font-mono font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 px-1 py-0.2 rounded-full">
                      {cat.total}
                    </span>
                  </div>

                  {/* Barra Bi-color */}
                  <div className="w-full bg-slate-200 dark:bg-slate-700 h-0.5 rounded-full overflow-hidden flex">
                    <div
                      className="progress-bar-reveal bg-emerald-500 h-full transition-all duration-700 ease-out"
                      style={{ width: `${activePct}%` }}
                    />
                    <div
                      className="progress-bar-reveal bg-rose-500 h-full transition-all duration-700 ease-out"
                      style={{ width: `${zeroPct}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[9px] font-bold">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {activeCount}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {cat.stockZero}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {categoriesList.length > 6 && (
          <div className="mt-1 text-center">
            <button
              type="button"
              onClick={() => setShowAllCategories(!showAllCategories)}
              className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-slate-200 btn-glass-secondary px-3 py-1 rounded-full cursor-pointer shadow-2xs"
            >
              <span>
                {showAllCategories
                  ? t('shell.showFewerCategories')
                  : `Ver todas as ${categoriesList.length} categorias`}
              </span>
              {showAllCategories ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
