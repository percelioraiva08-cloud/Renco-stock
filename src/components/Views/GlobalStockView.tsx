import React, { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  ArrowLeftRight,
  Download,
  PackageCheck,
  AlertTriangle,
  Layers,
  Sparkles,
  TrendingUp,
  MapPin,
  CheckCircle2,
  Info,
} from 'lucide-react';
import { SheetsDatabase, StockItem } from '../../types';
import * as XLSX from 'xlsx';
import { useExchangeRate, getItemEurValuation, formatEur, formatEurCompact } from '../../utils/currencyService';
import { getTotalEur } from '../../utils/stockValues';
import { determineRecordWarehouse } from '../../utils/warehouseUtils';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

interface GlobalStockViewProps {
  database: SheetsDatabase;
  onOpenTransferModal: (partNumber?: string, defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  userRole?: string;
  userArmazemAcesso?: string;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
}

export interface ConsolidatedStockRow {
  partNumber: string;
  description: string;
  categoria: string;
  brand: string;
  unitM: string;
  stockPemba: number;
  stockAfungi: number;
  stockMaputo: number;
  totalStock: number;
  unitPriceMzn: number;
  unitPriceEur: number;
  totalValuationMzn: number;
  totalValuationEur: number;
  status: 'STOCK ZERO' | 'STOCK BAIXO' | 'STOCK NORMAL' | 'STOCK ÓTIMO' | 'Item não encontrado';
  notFound?: boolean;
}

export const GlobalStockView: React.FC<GlobalStockViewProps> = ({
  database,
  onOpenTransferModal,
  userRole,
  userArmazemAcesso,
  activeWarehouseContext = 'ALL',
}) => {
  const { t } = useLanguage();
  const canViewFinancials = userRole === 'ADMIN' || userRole === 'MANAGER';
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('TODOS');
  const [filterStatus, setFilterStatus] = useState('TODOS');
  const [filterWarehouse, setFilterWarehouse] = useState<'ALL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'MULTI' | 'TRANSFER_OPP'>('ALL');
  const currentExchangeRate = useExchangeRate();

  // Consolidação de Stock por Part Number / SKU (Pemba + Afungi + Maputo)
  const consolidatedList = useMemo<ConsolidatedStockRow[]>(() => {
    const map = new Map<string, ConsolidatedStockRow>();
    const stocks = Array.isArray(database.stocks) ? database.stocks : [];

    stocks.forEach((s) => {
      const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || s['DESCRICAO'] || '').trim().toUpperCase();
      const cat = String(s.CATEGORIA || 'SEM CATEGORIA').trim();
      const brand = String(s.BRAND || 'GENÉRICO').trim();
      const unitM = String(s['UN. M'] || s['UN'] || 'UN').trim();

      const key = pn && pn !== '-' && pn !== '--' ? `PN_${pn}` : `DESC_${desc}`;
      if (!key || key === 'PN_' || key === 'DESC_' || key === 'DESC_-') return;

      const qty = Number(s.STOCK || (s as any).QUANTIDADE || 0) || 0;
      const unitPriceMzn = Number(s['UNIT PRICE MZN'] || (s as any)['UNIT\n PRICE MZN'] || 0) || 0;
      const unitValEur = getTotalEur(s);

      const wh = determineRecordWarehouse(s, 'PEMBA');
      const isAfungi = wh === 'AFUNGI';
      const isMaputo = wh === 'MAPUTO';

      if (!map.has(key)) {
        map.set(key, {
          partNumber: pn && pn !== '-' && pn !== '--' ? pn : '',
          description: desc,
          categoria: cat,
          brand,
          unitM,
          stockPemba: !isAfungi && !isMaputo ? qty : 0,
          stockAfungi: isAfungi ? qty : 0,
          stockMaputo: isMaputo ? qty : 0,
          totalStock: qty,
          unitPriceMzn,
          unitPriceEur: qty > 0 ? unitValEur / qty : 0,
          totalValuationMzn: qty * unitPriceMzn,
          totalValuationEur: unitValEur,
          status: 'STOCK NORMAL',
        });
      } else {
        const existing = map.get(key)!;
        if (isAfungi) {
          existing.stockAfungi += qty;
        } else if (isMaputo) {
          existing.stockMaputo += qty;
        } else {
          existing.stockPemba += qty;
        }
        existing.totalStock = existing.stockPemba + existing.stockAfungi + existing.stockMaputo;
        if (unitPriceMzn > 0) existing.unitPriceMzn = unitPriceMzn;
        existing.totalValuationMzn = existing.totalStock * existing.unitPriceMzn;
        existing.totalValuationEur += unitValEur;
        if (existing.totalStock > 0) {
          existing.unitPriceEur = existing.totalValuationEur / existing.totalStock;
        }
      }
    });

    // Calcula status baseado no stock total
    const result: ConsolidatedStockRow[] = Array.from(map.values()).map((item) => {
      let st: 'STOCK ZERO' | 'STOCK BAIXO' | 'STOCK NORMAL' | 'STOCK ÓTIMO' = 'STOCK NORMAL';
      if (item.totalStock <= 0) st = 'STOCK ZERO';
      else if (item.totalStock < 5) st = 'STOCK BAIXO';
      else if (item.totalStock <= 15) st = 'STOCK NORMAL';
      else st = 'STOCK ÓTIMO';

      return {
        ...item,
        status: st,
      };
    });

    return result.sort((a, b) => a.description.localeCompare(b.description));
  }, [database.stocks]);

  // Lista de Categorias Únicas
  const categoriesList = useMemo(() => {
    const set = new Set<string>();
    consolidatedList.forEach((c) => set.add(c.categoria));
    return Array.from(set).sort();
  }, [consolidatedList]);

  // Filtragem da Lista Consolidada com Preservação de Pesquisa
  const { filteredList, missingSearchTokens, foundSearchCount } = useMemo(() => {
    const rawSearch = searchTerm.trim();
    const searchTokens = rawSearch.includes(',') || rawSearch.includes(';') || rawSearch.includes('\n')
      ? rawSearch.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean)
      : (rawSearch ? [rawSearch] : []);

    const tokenFoundMap = new Map<string, boolean>();
    searchTokens.forEach((tk) => tokenFoundMap.set(tk.toLowerCase(), false));

    const matchedList = consolidatedList.filter((item) => {
      let matchSearch = true;
      if (searchTokens.length > 0) {
        let matchedAny = false;
        const pnLower = item.partNumber.toLowerCase();
        const descLower = item.description.toLowerCase();
        const catLower = item.categoria.toLowerCase();
        const brandLower = item.brand.toLowerCase();

        searchTokens.forEach((tk) => {
          const tkLower = tk.toLowerCase();
          if (
            pnLower.includes(tkLower) ||
            descLower.includes(tkLower) ||
            catLower.includes(tkLower) ||
            brandLower.includes(tkLower)
          ) {
            matchedAny = true;
            tokenFoundMap.set(tkLower, true);
          }
        });
        matchSearch = matchedAny;
      }

      const matchCategory = filterCategory === 'TODOS' || item.categoria === filterCategory;
      const matchStatus = filterStatus === 'TODOS' || item.status === filterStatus;

      // Filtro por Disponibilidade em Armazém / Oportunidade de Transferência
      let matchWarehouse = true;
      if (filterWarehouse === 'PEMBA') {
        matchWarehouse = item.stockPemba > 0;
      } else if (filterWarehouse === 'AFUNGI') {
        matchWarehouse = item.stockAfungi > 0;
      } else if (filterWarehouse === 'MAPUTO') {
        matchWarehouse = item.stockMaputo > 0;
      } else if (filterWarehouse === 'MULTI') {
        const positiveCount = (item.stockPemba > 0 ? 1 : 0) + (item.stockAfungi > 0 ? 1 : 0) + (item.stockMaputo > 0 ? 1 : 0);
        matchWarehouse = positiveCount >= 2;
      } else if (filterWarehouse === 'TRANSFER_OPP') {
        const hasZero = item.stockPemba <= 0 || item.stockAfungi <= 0 || item.stockMaputo <= 0;
        matchWarehouse = hasZero && item.totalStock > 0;
      }

      return matchSearch && matchCategory && matchStatus && matchWarehouse;
    });

    // Identifica termos pesquisados não encontrados em nenhum armazém
    const missingTokens: string[] = [];
    if (searchTokens.length > 0) {
      searchTokens.forEach((tk) => {
        if (!tokenFoundMap.get(tk.toLowerCase())) {
          missingTokens.push(tk);
        }
      });
    }

    const missingRows: ConsolidatedStockRow[] = missingTokens.map((tk) => ({
      partNumber: tk,
      description: t('ops.itemNotFound'),
      categoria: '—',
      brand: '—',
      unitM: 'UN',
      stockPemba: 0,
      stockAfungi: 0,
      stockMaputo: 0,
      totalStock: 0,
      unitPriceMzn: 0,
      unitPriceEur: 0,
      totalValuationMzn: 0,
      totalValuationEur: 0,
      status: 'Item não encontrado',
      notFound: true,
    }));

    return {
      filteredList: [...matchedList, ...missingRows],
      missingSearchTokens: missingTokens,
      foundSearchCount: matchedList.length,
    };
  }, [consolidatedList, searchTerm, filterCategory, filterStatus, filterWarehouse]);

  // Estatísticas Globais das Três Bases (Pemba, Afungi, Maputo)
  const stats = useMemo(() => {
    let pembaTotal = 0;
    let afungiTotal = 0;
    let maputoTotal = 0;
    let valuationMzn = 0;
    let valuationEur = 0;
    let zeroCount = 0;
    let lowCount = 0;

    consolidatedList.forEach((item) => {
      pembaTotal += item.stockPemba;
      afungiTotal += item.stockAfungi;
      maputoTotal += item.stockMaputo;
      valuationMzn += item.totalValuationMzn;
      valuationEur += item.totalValuationEur;
      if (item.totalStock <= 0) zeroCount++;
      else if (item.totalStock < 5) lowCount++;
    });

    return {
      totalSkus: consolidatedList.length,
      pembaTotal,
      afungiTotal,
      maputoTotal,
      grandTotal: pembaTotal + afungiTotal + maputoTotal,
      valuationMzn,
      valuationEur,
      zeroCount,
      lowCount,
    };
  }, [consolidatedList]);

  // Exportação Excel Multiarmazém (Protegendo dados financeiros confidenciais)
  const handleExportExcel = () => {
    const exportData = filteredList.map((item, idx) => {
      const row: Record<string, any> = {
        'Nº': idx + 1,
        'PART NUMBER (P/N)': item.partNumber,
        'DESCRIÇÃO DO MATERIAL': item.description,
        'CATEGORIA': item.categoria,
        'MARCA': item.brand,
        'UNIDADE': item.unitM,
        'STOCK PEMBA': item.stockPemba,
        'STOCK AFUNGI': item.stockAfungi,
        'STOCK MAPUTO': item.stockMaputo,
        'STOCK COMBINADO (TOTAL)': item.totalStock,
      };

      if (canViewFinancials) {
        row['PREÇO UN. (EUR €)'] = Number(item.unitPriceEur.toFixed(2));
        row['VALORIZAÇÃO TOTAL (EUR €)'] = Number(item.totalValuationEur.toFixed(2));
        row['PREÇO UN. (MZN)'] = item.unitPriceMzn;
        row['VALORIZAÇÃO TOTAL (MZN)'] = item.totalValuationMzn;
      }

      row['ESTADO DO STOCK'] = item.status;
      return row;
    });

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'INVENTÁRIO_CONSOLIDADO');
    XLSX.writeFile(wb, `INVENTARIO_GLOBAL_MULTI_ARMAZEM_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-5">
      {/* Banner 'Gestão de Inventário & Stock Unificado' removido conforme solicitado */}

      {/* Cartões de Métricas Consolidadas */}
      <div className={`grid grid-cols-2 sm:grid-cols-3 ${canViewFinancials ? 'lg:grid-cols-4' : 'lg:grid-cols-4'} gap-3`}>
        <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase">
            <span>{t('b4a.totalItems')}</span>
            <Layers className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-slate-900">{stats.totalSkus.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.catalogedItems')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-blue-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-blue-700 uppercase">
            <span>{t('b4a.stockPemba')}</span>
            <MapPin className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-blue-700">{stats.pembaTotal.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.unitsPemba')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-purple-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-purple-700 uppercase">
            <span>{t('b4a.stockAfungi')}</span>
            <MapPin className="w-4 h-4 text-purple-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-purple-700">{stats.afungiTotal.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.unitsAfungi')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-emerald-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 uppercase">
            <span>{t('b4a.stockMaputo')}</span>
            <MapPin className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-emerald-700">{stats.maputoTotal.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.unitsMaputo')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-teal-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-teal-700 uppercase">
            <span>{t('b4a.totalAvailable')}</span>
            <PackageCheck className="w-4 h-4 text-teal-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-teal-700">{stats.grandTotal.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.all3Sites')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-rose-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-rose-700 uppercase">
            <span>{t('banner.metric.stockZero')}</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-rose-600">{stats.zeroCount.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.outOfStockItems')}</div>
        </div>

        <div className="bg-white rounded-2xl p-4 border border-amber-200 shadow-xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-700 uppercase">
            <span>{t('ops.lowStock')}</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-amber-600">{stats.lowCount.toLocaleString(getActiveLocale())}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">{t('b4a.belowMin')}</div>
        </div>

        {canViewFinancials && (
          <div className="bg-white rounded-2xl p-4 border border-emerald-200 shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 uppercase">
              <span>{t('b4a.globalValuation')}</span>
              <TrendingUp className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="mt-1.5 text-2xl font-black font-mono text-emerald-700" title={formatEur(stats.valuationEur)}>
              {formatEurCompact(stats.valuationEur)}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {stats.valuationMzn.toLocaleString(getActiveLocale(), { maximumFractionDigits: 0 })} MT
            </div>
          </div>
        )}
      </div>

      {/* Painel de Filtros e Pesquisa */}
      <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('b4a.searchPnDescCatPh')}
            className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white font-medium"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-500 text-[11px] font-medium">{t('ops.categoryColon')}</span>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium focus:outline-hidden"
            >
              <option value="TODOS">{t('b4a.allCategoriesOpen')}{categoriesList.length})</option>
              {categoriesList.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 text-xs">
            <span className="text-slate-500 text-[11px] font-medium">{t('b4a.statusColon')}</span>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-medium focus:outline-hidden"
            >
              <option value="TODOS">{t('users.allStates')}</option>
              <option value="STOCK ÓTIMO">{t('b4a.emojiOptimalStock')}</option>
              <option value="STOCK NORMAL">{t('b4a.emojiNormalStockYellow')}</option>
              <option value="STOCK BAIXO">{t('b4a.emojiLowStock')}</option>
              <option value="STOCK ZERO">{t('b4a.emojiZeroStock')}</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => onOpenTransferModal()}
            className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>{t('b4a.transferStock')}</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-lg border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
            title={t('b4a.exportConsolidatedTable')}
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('settings.exportExcelBtn')}</span>
          </button>
        </div>

        {/* Barra de Filtro Rápido por Armazém e Oportunidades de Transferência */}
        <div className="w-full flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100 text-xs">
          <span className="text-[11px] font-bold text-slate-500 mr-1">{t('b4a.availabilityColon')}</span>
          {[
            { id: 'ALL', label: `Todos (${consolidatedList.length})` },
            { id: 'PEMBA', label: `🏛️ Pemba (${consolidatedList.filter(i => i.stockPemba > 0).length})` },
            { id: 'AFUNGI', label: `🌊 Afungi (${consolidatedList.filter(i => i.stockAfungi > 0).length})` },
            { id: 'MAPUTO', label: `🏙️ Maputo (${consolidatedList.filter(i => i.stockMaputo > 0).length})` },
            { id: 'MULTI', label: `🔄 Multi-Armazém (${consolidatedList.filter(i => (i.stockPemba > 0 ? 1 : 0) + (i.stockAfungi > 0 ? 1 : 0) + (i.stockMaputo > 0 ? 1 : 0) >= 2).length})` },
            { id: 'TRANSFER_OPP', label: `⚡ Oportunidades de Transferência (${consolidatedList.filter(i => (i.stockPemba <= 0 || i.stockAfungi <= 0 || i.stockMaputo <= 0) && i.totalStock > 0).length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterWarehouse(tab.id as any)}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] transition cursor-pointer border ${
                filterWarehouse === tab.id
                  ? 'bg-amber-500 text-slate-950 border-amber-600 shadow-xs'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Aviso de Pesquisa Preservada e Itens Não Encontrados */}
      {missingSearchTokens.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200 animate-in fade-in">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
            <span>
              <strong>{t('ops.preservedSearchColon')}</strong> {t('ops.wereFound')} <strong>{foundSearchCount}</strong> {t('b4a.consolidatedItemsSuffix')}{' '}
              <strong>{missingSearchTokens.length}</strong> {missingSearchTokens.length === 1 ? t('ops.requestedItemNotFound') : t('ops.requestedItemsNotFound')} {t('b4a.across3SitesAnd')} {missingSearchTokens.length === 1 ? t('b4a.wasRecorded') : t('b4a.wereRecorded')} como <strong className="text-rose-700 dark:text-rose-400">{t('ops.itemNotFoundQuoted')}</strong> {t('b4a.noOmissionsNoSim')}</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {missingSearchTokens.map((tk) => (
              <span key={tk} className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[10px] font-mono font-bold">
                {tk}{t('ops.colonItemNotFound')}</span>
            ))}
          </div>
        </div>
      )}

      {/* Tabela de Inventário Consolidado */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] font-black uppercase tracking-wider">
                <th className="py-3.5 px-4">{t('b4a.pnOrSku')}</th>
                <th className="py-3.5 px-4">{t('saidas.materialDescription')}</th>
                <th className="py-3.5 px-4">{t('b4a.categoryBrand')}</th>
                <th className="py-3.5 px-4 text-center bg-blue-950/70 border-x border-slate-800">
                  {t('b4a.emojiStockPemba')}</th>
                <th className="py-3.5 px-4 text-center bg-purple-950/70 border-r border-slate-800">
                  {t('b4a.emojiStockAfungi')}</th>
                <th className="py-3.5 px-4 text-center bg-emerald-950/70 border-r border-slate-800">
                  {t('b4a.emojiStockMaputo')}</th>
                <th className="py-3.5 px-4 text-center bg-amber-950/70">
                  {t('b4a.emojiTotalStockMz')}</th>
                <th className="py-3.5 px-4 text-center">
                  {t('b4a.statusAlert')}</th>
                {canViewFinancials && (
                  <th className="py-3.5 px-4 text-right">{t('b4a.unitPriceEurParen')}</th>
                )}
                <th className="py-3.5 px-4 text-center">{t('b4a.transferActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={canViewFinancials ? 10 : 9} className="py-12 text-center text-slate-400">
                    {t('b4a.noItemsFoundFilters')}</td>
                </tr>
              ) : (
                filteredList.map((item, idx) => (
                  <tr key={item.partNumber || idx} className="hover:bg-slate-50 transition">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">
                      {item.partNumber ? (
                        <span className={`px-2 py-0.5 rounded text-xs border ${
                          item.status === 'Item não encontrado' || item.notFound
                            ? 'bg-rose-50 text-rose-900 border-rose-300 font-bold'
                            : 'bg-slate-100 text-slate-800 border-slate-200'
                        }`}>
                          {item.partNumber}
                        </span>
                      ) : (
                        <span className="text-slate-400 italic">{t('ops.noPn')}</span>
                      )}
                    </td>

                    <td className="py-3 px-4 font-bold text-slate-800 max-w-xs truncate">
                      {item.status === 'Item não encontrado' || item.notFound ? (
                        <span className="inline-flex items-center gap-1.5 text-rose-600 font-bold italic">
                          <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 text-[9px] font-black border border-rose-300">
                            {t('ops.notFoundUpper')}</span>
                          {t('ops.itemNotFound')}</span>
                      ) : (
                        item.description
                      )}
                    </td>

                    <td className="py-3 px-4 text-slate-600">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-[10px] block w-fit">
                        {item.categoria}
                      </span>
                    </td>

                    {/* Stock Pemba */}
                    <td className="py-3 px-4 text-center bg-blue-50/30 font-black text-blue-900 border-x border-slate-100">
                      {item.stockPemba > 0 ? (
                        <span className="px-2 py-1 bg-blue-100 text-blue-900 rounded-lg">
                          {item.stockPemba} {item.unitM}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-normal">0 {item.unitM}</span>
                      )}
                    </td>

                    {/* Stock Afungi */}
                    <td className="py-3 px-4 text-center bg-purple-50/30 font-black text-purple-900 border-r border-slate-100">
                      {item.stockAfungi > 0 ? (
                        <span className="px-2 py-1 bg-purple-100 text-purple-900 rounded-lg">
                          {item.stockAfungi} {item.unitM}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-normal">0 {item.unitM}</span>
                      )}
                    </td>

                    {/* Stock Maputo */}
                    <td className="py-3 px-4 text-center bg-emerald-50/30 font-black text-emerald-900 border-r border-slate-100">
                      {item.stockMaputo > 0 ? (
                        <span className="px-2 py-1 bg-emerald-100 text-emerald-900 rounded-lg">
                          {item.stockMaputo} {item.unitM}
                        </span>
                      ) : (
                        <span className="text-slate-300 font-normal">0 {item.unitM}</span>
                      )}
                    </td>

                    {/* Stock Total MZ */}
                    <td className="py-3 px-4 text-center bg-amber-50/30 font-black text-amber-950">
                      <span className="px-2.5 py-1 rounded-lg bg-amber-200/80 text-amber-950 font-black text-xs border border-amber-300">
                        {item.totalStock} {item.unitM}
                      </span>
                    </td>

                    {/* Estado / Alerta */}
                    <td className="py-3 px-4 text-center">
                      <span
                        className={`px-2 py-1 rounded-full font-black text-[10px] uppercase tracking-wider inline-flex items-center gap-1 ${
                          item.status === 'Item não encontrado' || item.notFound
                            ? 'bg-rose-50 text-rose-700 border border-rose-300'
                            : item.totalStock <= 0
                            ? 'bg-rose-100 text-rose-800 border border-rose-300'
                            : item.totalStock < 5
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : item.totalStock <= 15
                            ? 'bg-blue-100 text-blue-900 border border-blue-200'
                            : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                        }`}
                      >
                        {item.status === 'Item não encontrado' || item.notFound
                          ? t('ops.itemNotFound')
                          : item.totalStock <= 0
                          ? t('b4a.emojiCritical')
                          : item.totalStock < 5
                          ? t('b4a.emojiLow')
                          : item.totalStock <= 15
                          ? t('b4a.emojiNormal')
                          : t('b4a.emojiOptimal')}
                      </span>
                    </td>

                    {canViewFinancials && (
                      <td className="py-3 px-4 text-right font-mono">
                        {item.unitPriceEur > 0 ? (
                          <div className="font-black text-emerald-600 dark:text-emerald-400">
                            {formatEur(item.unitPriceEur)}
                          </div>
                        ) : (
                          <span className="text-slate-400">--</span>
                        )}
                      </td>
                    )}

                    <td className="py-3 px-4 text-center">
                      {item.status === 'Item não encontrado' || item.notFound ? (
                        <span className="text-slate-400 text-xs font-mono">--</span>
                      ) : (
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() =>
                              onOpenTransferModal(
                                item.partNumber,
                                item.stockPemba > 0
                                  ? 'PEMBA'
                                  : item.stockAfungi > 0
                                  ? 'AFUNGI'
                                  : 'MAPUTO'
                              )
                            }
                            className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[11px] rounded-lg shadow-xs transition flex items-center gap-1 cursor-pointer"
                            title={`Transferir ${item.partNumber} entre armazéns`}
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            <span>{t('b4a.transfer')}</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
