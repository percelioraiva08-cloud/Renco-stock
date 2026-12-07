import React, { useState, useMemo, useEffect } from 'react';
import {
  Bell,
  AlertTriangle,
  AlertCircle,
  Plus,
  FileText,
  CheckCircle2,
  Search,
  Warehouse,
  Truck,
  Filter,
  ArrowRight,
  Boxes,
  ShieldAlert,
} from 'lucide-react';
import { StockItem, UserRole, WarehouseContext } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import {
  WarehouseId,
  determineRecordWarehouse,
  getWarehouseTheme,
} from '../../utils/warehouseUtils';

export interface AlertsViewProps {
  stocks: StockItem[];
  allStocks?: StockItem[];
  activeWarehouseContext?: WarehouseContext;
  onOpenRDA: () => void;
  onOpenTransferModal?: (partNumber?: string, defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  userRole: UserRole;
}

export const AlertsView: React.FC<AlertsViewProps> = ({
  stocks,
  allStocks,
  activeWarehouseContext,
  onOpenRDA,
  onOpenTransferModal,
  userRole,
}) => {
  const { t } = useLanguage();
  const isReadOnly = userRole === 'LEITOR';

  // Armazém selecionado para filtragem estrita dos alertas
  const [selectedWarehouse, setSelectedWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL'>(() => {
    if (activeWarehouseContext && activeWarehouseContext !== 'ALL') {
      return activeWarehouseContext as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
    }
    return 'ALL';
  });

  // Sincroniza com contexto ativo quando alterado globalmente
  useEffect(() => {
    if (activeWarehouseContext && activeWarehouseContext !== 'ALL') {
      setSelectedWarehouse(activeWarehouseContext as 'PEMBA' | 'AFUNGI' | 'MAPUTO');
    }
  }, [activeWarehouseContext]);

  // Filtros de estado e pesquisa rápida
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ZERO' | 'BAIXO'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const isValidDesc = (it: any) => {
    const desc = String(it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || it['DESCRICAO'] || '').trim();
    if (!desc) return false;
    const lower = desc.toLowerCase();
    return (
      desc !== '-' &&
      desc !== '.' &&
      lower !== 'n/a' &&
      lower !== '#n/a' &&
      !lower.includes('sem descri') &&
      !lower.includes('sem descricao')
    );
  };

  // Base completa de stocks para permitir alternar entre armazéns sem perda de dados
  const baseStocks = useMemo(() => {
    const source = (allStocks && allStocks.length > 0) ? allStocks : stocks;
    return Array.isArray(source) ? source : [];
  }, [allStocks, stocks]);

  // Classificação dos artigos com tagging rigoroso de armazém de proveniência
  const categorizedStocks = useMemo(() => {
    return baseStocks.filter(isValidDesc).map((item) => {
      const warehouse = determineRecordWarehouse(item, 'PEMBA');
      const qty = Number(item['STOCK']) || 0;
      const s = String(item['STOCK STATUS'] || item['STATUS'] || '').toUpperCase();
      const isZero = s.includes('ZERO') || qty <= 0;
      const isBaixo = !isZero && (s.includes('BAIXO') || (qty > 0 && qty < 5));

      return {
        item,
        warehouse,
        qty,
        isZero,
        isBaixo,
        isCritical: isZero || isBaixo,
      };
    });
  }, [baseStocks]);

  // Contagem de alertas por armazém para os seletores
  const warehouseCounts = useMemo(() => {
    const counts = {
      PEMBA: { zero: 0, baixo: 0, total: 0 },
      AFUNGI: { zero: 0, baixo: 0, total: 0 },
      MAPUTO: { zero: 0, baixo: 0, total: 0 },
      ALL: { zero: 0, baixo: 0, total: 0 },
    };

    categorizedStocks.forEach(({ warehouse, isZero, isBaixo }) => {
      if (isZero) {
        counts[warehouse].zero += 1;
        counts[warehouse].total += 1;
        counts.ALL.zero += 1;
        counts.ALL.total += 1;
      } else if (isBaixo) {
        counts[warehouse].baixo += 1;
        counts[warehouse].total += 1;
        counts.ALL.baixo += 1;
        counts.ALL.total += 1;
      }
    });

    return counts;
  }, [categorizedStocks]);

  // Filtragem de artigos pelo armazém e termos de pesquisa
  const filteredCriticalList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return categorizedStocks.filter(({ item, warehouse, isZero, isBaixo }) => {
      // 1. Filtro estrito de Armazém
      if (selectedWarehouse !== 'ALL' && warehouse !== selectedWarehouse) {
        return false;
      }

      // 2. Apenas itens críticos (Zero ou Baixo)
      if (!isZero && !isBaixo) {
        return false;
      }

      // 3. Filtro de Tipo de Alerta
      if (statusFilter === 'ZERO' && !isZero) return false;
      if (statusFilter === 'BAIXO' && !isBaixo) return false;

      // 4. Pesquisa textual
      if (q) {
        const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').toLowerCase();
        const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').toLowerCase();
        const brand = String(item['BRAND'] || '').toLowerCase();
        const loc = String(item['LOCATION'] || '').toLowerCase();
        const matchText = desc.includes(q) || pn.includes(q) || brand.includes(q) || loc.includes(q);
        if (!matchText) return false;
      }

      return true;
    });
  }, [categorizedStocks, selectedWarehouse, statusFilter, searchQuery]);

  // Separação em Stock Zero e Stock Baixo para a visualização
  const stockZeroItems = useMemo(
    () => filteredCriticalList.filter((c) => c.isZero).map((c) => c.item),
    [filteredCriticalList]
  );

  const stockBaixoItems = useMemo(
    () => filteredCriticalList.filter((c) => c.isBaixo).map((c) => c.item),
    [filteredCriticalList]
  );

  const totalFilteredAlerts = stockZeroItems.length + stockBaixoItems.length;
  const currentWarehouseTotal = warehouseCounts[selectedWarehouse].total;

  const getWarehouseLabel = (wh: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL') => {
    switch (wh) {
      case 'PEMBA':
        return t('shell.warehousePembaFull');
      case 'AFUNGI':
        return t('shell.warehouseAfungiFull');
      case 'MAPUTO':
        return t('shell.warehouseMaputoFull');
      case 'ALL':
      default:
        return t('shell.allWarehousesConsolidated');
    }
  };

  return (
    <div className="space-y-4">
      {/* ─────────────────────────────────────────────────────────────
          1. CABEÇALHO DA CENTRAL DE ALERTAS
      ───────────────────────────────────────────────────────────── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/60 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4 animate-bounce" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>{t('alerts.title')}</span>
                {selectedWarehouse !== 'ALL' && (
                  <span className={`px-2 py-0.5 rounded text-[10px] font-black border ${getWarehouseTheme(selectedWarehouse).badgeClass}`}>
                    {selectedWarehouse}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t('shell.alertsSubtitle')} {getWarehouseLabel(selectedWarehouse)}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto">
          <span className="px-3 py-1 rounded-xl text-xs font-black bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 flex items-center gap-1.5 shadow-2xs">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
            <span>{currentWarehouseTotal} {t('alerts.activeAlerts')}</span>
          </span>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          2. BARRA DE FILTROS POR ARMAZÉM (ISOLAMENTO OPERACIONAL)
      ───────────────────────────────────────────────────────────── */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Abas Segmentadas de Armazém com Contadores Vivos */}
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200/80 dark:border-slate-700/80 overflow-x-auto text-[11px] font-bold">
            {(['PEMBA', 'AFUNGI', 'MAPUTO', 'ALL'] as const).map((whKey) => {
              const isActive = selectedWarehouse === whKey;
              const count = warehouseCounts[whKey].total;
              const zeroCount = warehouseCounts[whKey].zero;

              const label =
                whKey === 'PEMBA'
                  ? '🏛️ Pemba'
                  : whKey === 'AFUNGI'
                  ? '🌊 Afungi'
                  : whKey === 'MAPUTO'
                  ? '🏙️ Maputo'
                  : '🇲ℤ Todos os Armazéns';

              return (
                <button
                  key={whKey}
                  type="button"
                  onClick={() => setSelectedWarehouse(whKey)}
                  className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-2 shrink-0 ${
                    isActive
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-black'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black ${
                      zeroCount > 0
                        ? 'bg-rose-500 text-white'
                        : count > 0
                        ? 'bg-amber-500 text-white'
                        : 'bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Seletor de Tipo de Alerta: Todos | Stock Zero | Stock Baixo */}
          <div className="flex items-center gap-1 text-[11px] font-bold shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                statusFilter === 'ALL'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-2xs font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t('shell.allParen')}{currentWarehouseTotal})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('ZERO')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                statusFilter === 'ZERO'
                  ? 'bg-rose-600 text-white shadow-2xs font-black'
                  : 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40'
              }`}
            >
              <AlertCircle className="w-3.5 h-3.5" />
              <span>{t('shell.zeroStockParen')}{warehouseCounts[selectedWarehouse].zero})</span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('BAIXO')}
              className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                statusFilter === 'BAIXO'
                  ? 'bg-amber-600 text-white shadow-2xs font-black'
                  : 'text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t('shell.lowStockParen')}{warehouseCounts[selectedWarehouse].baixo})</span>
            </button>
          </div>
        </div>

        {/* Linha Secundária: Campo de Pesquisa Rápida */}
        <div className="relative w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={`Filtrar alertas críticos de ${selectedWarehouse === 'ALL' ? 'Moçambique' : selectedWarehouse} por P/N, descrição, marca ou localização...`}
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500/50 text-slate-900 dark:text-white placeholder-slate-400"
          />
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          3. CARTÕES DE SÍNTESE DO ARMAZÉM SELECIONADO
      ───────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Card 1: Stock Zero */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200/80 dark:border-rose-900/50 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider block">
              {t('shell.zeroStockOut')}</span>
            <span className="text-xl sm:text-2xl font-black text-rose-700 dark:text-rose-300 mt-0.5 block font-mono">
              {warehouseCounts[selectedWarehouse].zero}
            </span>
            <span className="text-[10px] text-slate-400">{t('shell.immediateDowntimeRisk')}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center border border-rose-100 dark:border-rose-900/40">
            <AlertCircle className="w-5 h-5" />
          </div>
        </div>

        {/* Card 2: Stock Baixo */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900/50 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider block">
              {t('shell.lowStockLt5')}</span>
            <span className="text-xl sm:text-2xl font-black text-amber-700 dark:text-amber-300 mt-0.5 block font-mono">
              {warehouseCounts[selectedWarehouse].baixo}
            </span>
            <span className="text-[10px] text-slate-400">{t('shell.belowSafetyMargin')}</span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center border border-amber-100 dark:border-amber-900/40">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        {/* Card 3: Unidade Operacional */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              {t('shell.unitInFocus')}</span>
            <span className="text-sm font-black text-slate-900 dark:text-white mt-0.5 block">
              {selectedWarehouse === 'ALL' ? t('shell.mozambiqueAll') : `Armazém ${selectedWarehouse}`}
            </span>
            <span className="text-[10px] text-slate-400">
              {selectedWarehouse === 'PEMBA'
                ? t('shell.supportCenter8900')
                : selectedWarehouse === 'AFUNGI'
                ? t('shell.palmaWorksite')
                : selectedWarehouse === 'MAPUTO'
                ? t('shell.southLogisticsHub')
                : t('shell.threeIntegratedUnits')}
            </span>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center border border-slate-200 dark:border-slate-700">
            <Warehouse className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          4. LISTAGEM DE ARTIGOS CRÍTICOS OU ESTADO VAZIO
      ───────────────────────────────────────────────────────────── */}
      {totalFilteredAlerts === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 text-center border border-slate-200/80 dark:border-slate-800 space-y-3">
          <div className="w-12 h-12 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto border border-emerald-200 dark:border-emerald-800">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            {selectedWarehouse === 'ALL'
              ? t('shell.noCriticalAlertsMz')
              : `Nenhum alerta crítico ativo no Armazém de ${selectedWarehouse}`}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {searchQuery
              ? t('shell.noCriticalMatchFilter')
              : `Todos os materiais cadastrados no Armazém de ${selectedWarehouse === 'ALL' ? 'Moçambique' : selectedWarehouse} possuem margem segura de stock.`}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Seção Stock Zero (Urgência Máxima) */}
          {stockZeroItems.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 animate-pulse" />
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-rose-700 dark:text-rose-400">
                    {t('alerts.zeroHeader')} ({stockZeroItems.length})
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400">
                  {selectedWarehouse === 'ALL' ? t('shell.consolidated') : selectedWarehouse}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {stockZeroItems.map((item, idx) => {
                  const wh = determineRecordWarehouse(item, 'PEMBA');
                  const theme = getWarehouseTheme(wh);
                  const pn = item['N.S / PART NUMBER'] || (item as any)['PART NUMBER'] || '';
                  const desc = item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || 'Material';

                  return (
                    <div
                      key={item._id || `${pn}_zero_${idx}`}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border-2 border-rose-200 dark:border-rose-900/60 shadow-xs flex flex-col justify-between space-y-3 hover:border-rose-300 dark:hover:border-rose-800 transition"
                    >
                      <div>
                        {/* Linha Superior: Armazém de Origem e Localização Física */}
                        <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded text-[9.5px] font-black border ${theme.badgeClass}`}>
                              {wh}
                            </span>
                            <span className="text-[10.5px] text-slate-500 font-mono">
                              📍 {item['LOCATION'] || `Armazém ${wh}`}
                            </span>
                          </div>
                          <span className="text-[9.5px] font-black text-rose-700 dark:text-rose-300 bg-rose-100 dark:bg-rose-950/80 px-2 py-0.5 rounded-full border border-rose-200 dark:border-rose-900/60 uppercase">
                            {t('alerts.exhausted')}
                          </span>
                        </div>

                        {/* Detalhes do Artigo */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <h5 className="font-bold text-xs text-slate-900 dark:text-white leading-tight truncate" title={desc}>
                              {desc}
                            </h5>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                              P/N: <span className="font-bold text-slate-700 dark:text-slate-300">{pn || '--'}</span> • {t('table.brand')}: {item['BRAND'] || '--'}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono block">
                              0 {item['UN. M'] || 'UN'}
                            </span>
                            <span className="text-[9px] text-slate-400 uppercase">{t('table.stock')}</span>
                          </div>
                        </div>

                        <div className="mt-2 text-[10.5px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-2">
                          <span>
                            {t('inventory.equipmentModel')}: <strong className="text-slate-700 dark:text-slate-300">{item['MACHINE BRAND & MODEL'] || t('common.general')}</strong>
                          </span>
                          {item.CATEGORIA && (
                            <span>{t('shell.dotCatColon')} <span className="text-slate-500">{item.CATEGORIA}</span></span>
                          )}
                        </div>
                      </div>

                      {/* Botões de Ação Imediata */}
                      {!isReadOnly && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={onOpenRDA}
                            className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs transition cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t('alerts.createRDA')}</span>
                          </button>

                          {onOpenTransferModal && (
                            <button
                              type="button"
                              onClick={() => onOpenTransferModal(pn, wh === 'PEMBA' ? 'AFUNGI' : 'PEMBA')}
                              className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5 text-blue-600" />
                              <span>{t('shell.requestTransfer')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Seção Stock Baixo (Abaixo da Margem de Segurança) */}
          {stockBaixoItems.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <h4 className="text-xs font-black uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    {t('alerts.lowHeader')} ({stockBaixoItems.length})
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                  {selectedWarehouse === 'ALL' ? t('shell.consolidated') : selectedWarehouse}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {stockBaixoItems.map((item, idx) => {
                  const wh = determineRecordWarehouse(item, 'PEMBA');
                  const theme = getWarehouseTheme(wh);
                  const pn = item['N.S / PART NUMBER'] || (item as any)['PART NUMBER'] || '';
                  const desc = item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || 'Material';

                  return (
                    <div
                      key={item._id || `${pn}_baixo_${idx}`}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-900/50 shadow-xs flex flex-col justify-between space-y-3 hover:border-amber-300 dark:hover:border-amber-800 transition"
                    >
                      <div>
                        {/* Linha Superior: Armazém de Origem e Localização Física */}
                        <div className="flex items-center justify-between gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded text-[9.5px] font-black border ${theme.badgeClass}`}>
                              {wh}
                            </span>
                            <span className="text-[10.5px] text-slate-500 font-mono">
                              📍 {item['LOCATION'] || `Armazém ${wh}`}
                            </span>
                          </div>
                          <span className="text-[9.5px] font-black text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/80 px-2 py-0.5 rounded-full border border-amber-200 dark:border-amber-900/60 uppercase">
                            {t('alerts.belowMin')}
                          </span>
                        </div>

                        {/* Detalhes do Artigo */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <h5 className="font-bold text-xs text-slate-900 dark:text-white leading-tight truncate" title={desc}>
                              {desc}
                            </h5>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                              P/N: <span className="font-bold text-slate-700 dark:text-slate-300">{pn || '--'}</span> • {t('table.brand')}: {item['BRAND'] || '--'}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="text-xl font-black text-amber-600 dark:text-amber-400 font-mono block">
                              {item['STOCK']} {item['UN. M'] || 'UN'}
                            </span>
                            <span className="text-[9px] text-slate-400 uppercase">{t('shell.criticalMargin')}</span>
                          </div>
                        </div>

                        <div className="mt-2 text-[10.5px] text-slate-600 dark:text-slate-400 flex flex-wrap gap-2">
                          <span>
                            {t('inventory.equipmentModel')}: <strong className="text-slate-700 dark:text-slate-300">{item['MACHINE BRAND & MODEL'] || t('common.general')}</strong>
                          </span>
                          {item.CATEGORIA && (
                            <span>{t('shell.dotCatColon')} <span className="text-slate-500">{item.CATEGORIA}</span></span>
                          )}
                        </div>
                      </div>

                      {/* Botões de Ação Imediata */}
                      {!isReadOnly && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={onOpenRDA}
                            className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-amber-900 dark:text-amber-200 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/70 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-800 rounded-lg transition cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>{t('alerts.requestRestock')}</span>
                          </button>

                          {onOpenTransferModal && (
                            <button
                              type="button"
                              onClick={() => onOpenTransferModal(pn, wh === 'PEMBA' ? 'AFUNGI' : 'PEMBA')}
                              className="w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700 transition cursor-pointer"
                            >
                              <Truck className="w-3.5 h-3.5 text-blue-600" />
                              <span>{t('shell.requestTransfer')}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
