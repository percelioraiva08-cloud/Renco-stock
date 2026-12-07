import React, { useState, useMemo } from 'react';
import {
  Zap,
  TrendingUp,
  TrendingDown,
  Gauge,
  AlertTriangle,
  Clock,
  Search,
  Filter,
  Download,
  Building2,
  Boxes,
  ArrowRightLeft,
  FileSpreadsheet,
  Layers,
  Sparkles,
  Info,
  CheckCircle2,
  XCircle,
  BarChart2,
  Activity,
  MapPin,
  ShieldAlert,
  HelpCircle,
  RefreshCw,
  Coins,
  Settings2,
  Calculator,
  Sliders,
  X,
  ChevronRight,
  PieChart as PieChartIcon,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import * as XLSX from 'xlsx';
import {
  SheetsDatabase,
  StockCategory,
  STOCK_CATEGORIES,
  StockItem,
} from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { getActiveLocale } from '../../i18n/formatters';
import {
  getVelocityConfig,
  subscribeVelocityConfig,
  StockVelocityConfig,
} from '../../utils/velocityConfig';
import {
  calculateStockForecasting,
  DEFAULT_FORECAST_PARAMS,
  ForecastingParameters,
  ForecastItemResult,
  StockDiagnosticStatus,
} from '../../utils/stockForecasting';

interface StockVelocityViewProps {
  database: SheetsDatabase;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  onOpenRDA?: (defaultPartNumber?: string) => void;
  onOpenTransferModal?: (partNumber?: string, origin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  onSync?: () => void;
  isSyncing?: boolean;
}

// Formatador numérico
const fmtNum = (val: number, decimals: number = 2) =>
  new Intl.NumberFormat(getActiveLocale(), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val || 0);

const fmtCurrencyMzn = (val: number) =>
  new Intl.NumberFormat(getActiveLocale(), {
    style: 'currency',
    currency: 'MZN',
    maximumFractionDigits: 0,
  }).format(val || 0);

const LOCATION_HEX: Record<string, string> = {
  PEMBA: '#10b981',
  AFUNGI: '#3b82f6',
  MAPUTO: '#8b5cf6',
  OUTROS: '#64748b',
};

export const StockVelocityView: React.FC<StockVelocityViewProps> = ({
  database,
  activeWarehouseContext = 'ALL',
  onOpenRDA,
  onOpenTransferModal,
  onSync,
  isSyncing,
}) => {
  const { t } = useLanguage();

  // Estados dos Parâmetros de Previsão Preditiva (Ajustáveis pelo utilizador em tempo real)
  const [forecastParams, setForecastParams] = useState<ForecastingParameters>(DEFAULT_FORECAST_PARAMS);
  const [showParamsDrawer, setShowParamsDrawer] = useState<boolean>(false);

  // Item Selecionado para Modal de Explicação dos Cálculos / Raciocínio (2-3 exemplos)
  const [selectedExampleItem, setSelectedExampleItem] = useState<ForecastItemResult | null>(null);

  // Estados de Filtro
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('TODAS');
  const [selectedLocation, setSelectedLocation] = useState<string>(
    activeWarehouseContext === 'ALL' ? 'TODOS' : activeWarehouseContext
  );
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('TODOS');
  const [selectedAbcXyzFilter, setSelectedAbcXyzFilter] = useState<string>('TODOS');
  const [onlyCritical, setOnlyCritical] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<
    'status' | 'dailyConsumptionRate' | 'currentStock' | 'minStock' | 'rop' | 'excessLimit' | 'cv'
  >('status');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Configuração Ativa de Parâmetros de Rotação (Personalizada nas Definições)
  const [velocityConfig, setVelocityConfig] = useState<StockVelocityConfig>(() => getVelocityConfig());

  React.useEffect(() => {
    const unsub = subscribeVelocityConfig((fresh) => {
      setVelocityConfig(fresh);
    });
    return unsub;
  }, []);

  // CÁLCULO PREDITIVO COMPLETO SEGUNDO A METODOLOGIA DE 5 PASSOS
  const forecastItems = useMemo<ForecastItemResult[]>(() => {
    return calculateStockForecasting(
      database.stocks,
      database.saidas,
      selectedLocation === 'TODOS' ? 'TODOS' : selectedLocation,
      forecastParams
    );
  }, [database.stocks, database.saidas, selectedLocation, forecastParams]);

  // Items Filtrados para Apresentação
  const filteredItems = useMemo(() => {
    return forecastItems.filter((item) => {
      // Filtro de Contexto de Armazém Global
      if (
        activeWarehouseContext !== 'ALL' &&
        selectedLocation === 'TODOS' &&
        item.location !== activeWarehouseContext
      ) {
        return false;
      }

      // Filtro de Categoria
      if (selectedCategory !== 'TODAS' && item.category !== selectedCategory) {
        return false;
      }

      // Filtro por Estado Diagnóstico
      if (selectedStatusFilter !== 'TODOS' && item.status !== selectedStatusFilter) {
        return false;
      }

      // Filtro por Matriz ABC/XYZ
      if (selectedAbcXyzFilter !== 'TODOS' && item.abcXyzMatrix !== selectedAbcXyzFilter) {
        return false;
      }

      // Filtro de Materiais Críticos (Nível de Serviço 99%)
      if (onlyCritical && item.effectiveZ < 2.0) {
        return false;
      }

      // Filtro de Busca por Texto
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesPn = item.partNumber.toLowerCase().includes(q);
        const matchesDesc = item.description.toLowerCase().includes(q);
        const matchesBrand = item.brand.toLowerCase().includes(q);
        if (!matchesPn && !matchesDesc && !matchesBrand) return false;
      }

      return true;
    });
  }, [
    forecastItems,
    activeWarehouseContext,
    selectedLocation,
    selectedCategory,
    selectedStatusFilter,
    selectedAbcXyzFilter,
    onlyCritical,
    searchQuery,
  ]);

  // Ordenação de Dados
  const sortedItems = useMemo(() => {
    return [...filteredItems].sort((a, b) => {
      let valA: any = a[sortBy];
      let valB: any = b[sortBy];

      if (typeof valA === 'string') {
        valA = valA.toLowerCase();
        valB = valB.toLowerCase();
      }

      if (sortOrder === 'asc') {
        return valA > valB ? 1 : -1;
      } else {
        return valA < valB ? 1 : -1;
      }
    });
  }, [filteredItems, sortBy, sortOrder]);

  // Métricas do Dashboard Preditivo
  const metrics = useMemo(() => {
    const totalSkus = filteredItems.length;

    let rupturaCount = 0;
    let baixoCount = 0;
    let normalCount = 0;
    let altoCount = 0;
    let excessivoCount = 0;
    let semMovimentoCount = 0;

    let excessValuationMzn = 0;
    let totalOutputsQty = 0;

    filteredItems.forEach((item) => {
      totalOutputsQty += item.totalCleanOutputs;
      if (item.status === 'RUPTURA') rupturaCount++;
      if (item.status === 'BAIXO') baixoCount++;
      if (item.status === 'NORMAL') normalCount++;
      if (item.status === 'ALTO') altoCount++;
      if (item.status === 'EXCESSIVO') {
        excessivoCount++;
        excessValuationMzn += (item.currentStock - item.maxStock) * item.unitPriceMzn;
      }
      if (item.status === 'SEM_MOVIMENTO') semMovimentoCount++;
    });

    return {
      totalSkus,
      rupturaCount,
      baixoCount,
      normalCount,
      altoCount,
      excessivoCount,
      semMovimentoCount,
      excessValuationMzn,
      totalOutputsQty,
    };
  }, [filteredItems]);

  // Seleção de 2 a 3 itens representativos como exemplos práticos
  const exampleItems = useMemo(() => {
    if (forecastItems.length === 0) return [];

    // Pegar 1 item com alto movimento (A/X ou A/Z), 1 com rutura/baixo, 1 sem movimento
    const fastItem = forecastItems.find((i) => i.abcClass === 'A' && i.dailyConsumptionRate > 0) || forecastItems[0];
    const lowOrRupture = forecastItems.find((i) => i.status === 'RUPTURA' || i.status === 'BAIXO') || forecastItems[1] || forecastItems[0];
    const deadOrExcess = forecastItems.find((i) => i.status === 'EXCESSIVO' || i.status === 'SEM_MOVIMENTO') || forecastItems[2] || forecastItems[0];

    // Evitar duplicados
    const unique = new Map<string, ForecastItemResult>();
    [fastItem, lowOrRupture, deadOrExcess].forEach((it) => {
      if (it) unique.set(it.partNumber, it);
    });

    return Array.from(unique.values());
  }, [forecastItems]);

  // Dados para Gráfico: Distribuição Diagnóstica de Stock
  const statusDistributionPieData = useMemo(() => {
    return [
      { name: '🔴 Ruptura / Crítico', value: metrics.rupturaCount, color: '#ef4444' },
      { name: '🟠 Baixo (Encomendar)', value: metrics.baixoCount, color: '#f59e0b' },
      { name: '🟢 Normal (Saudável)', value: metrics.normalCount, color: '#10b981' },
      { name: '🟡 Alto (Sobre-estocado)', value: metrics.altoCount, color: '#eab308' },
      { name: '🔵 Excessivo', value: metrics.excessivoCount, color: '#3b82f6' },
      { name: '⚪ Sem Movimento (>180d)', value: metrics.semMovimentoCount, color: '#94a3b8' },
    ].filter((d) => d.value > 0);
  }, [metrics]);

  // Exportação Detalhada para Excel
  const handleExportExcel = () => {
    const excelRows = sortedItems.map((i) => ({
      'Part Number': i.partNumber,
      Descrição: i.description,
      Marca: i.brand,
      Categoria: i.category,
      Armazém: i.location,
      Unidade: i.unitM,
      'Stock Atual': i.currentStock,
      'Preço Unitário (MZN)': i.unitPriceMzn,
      'Valorização Stock (MZN)': i.totalValuationMzn,

      'Consumo Médio Diário (d)': Number(i.dailyConsumptionRate.toFixed(3)),
      'Desvio Padrão (σ)': Number(i.stdDevDaily.toFixed(3)),
      'Coeficiente Variação (CV)': Number(i.cv.toFixed(2)),
      'Matriz ABC/XYZ': i.abcXyzMatrix,
      Tendência: `${i.trend} (${i.trendPercentage > 0 ? '+' : ''}${i.trendPercentage}%)`,
      'Outliers Excluídos (>3σ)': i.outlierCount,

      'Fator Nível Serviço (Z)': i.effectiveZ === 2.33 ? '99% (Crítico)' : '95%',
      'Lead Time (Dias)': i.leadTimeDays,
      'Ciclo Reposição (Dias)': i.replenishmentCycleDays,

      'Stock de Segurança (SS)': i.safetyStock,
      'STOCK MÍNIMO': i.minStock,
      'PONTO DE REPOSIÇÃO (ROP)': i.rop,
      'STOCK NORMAL': i.normalStock,
      'STOCK MÁXIMO': i.maxStock,
      'LIMITE EXCESSIVO': i.excessLimit,

      'Estado Diagnóstico': i.statusLabel,
      'Dias sem Saídas': i.daysSinceLastMovement === 999 ? 'Sem Movimento' : i.daysSinceLastMovement,
      'Explicação dos Cálculos': i.calculationReasoning,
    }));

    const ws = XLSX.utils.json_to_sheet(excelRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Previsão_Niveis_Stock');
    XLSX.writeFile(wb, `Previsao_Niveis_Stock_RENCO_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* HEADER PRINCIPAL */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 p-6 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl shadow-xl border border-slate-700/50">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 text-[11px] font-black tracking-wider uppercase rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5">
              <Calculator className="w-3.5 h-3.5 text-emerald-400" />
              {t('b4a.sizingForecastTitle')}</span>
            <span className="text-xs text-slate-400 font-mono">{t('b4a.method5Steps')}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-3">
            {t('b4a.predictiveSizingTitle')}</h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            {t('b4a.predictiveAutoDesc')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => setShowParamsDrawer(true)}
            className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition flex items-center gap-2 cursor-pointer"
          >
            <Sliders className="w-4 h-4" />
            <span>{t('b4a.adjustParams')}</span>
          </button>

          {onSync && (
            <button
              onClick={onSync}
              disabled={isSyncing}
              className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-600 transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-400' : ''}`} />
              <span>{isSyncing ? t('shell.syncing') : t('rdaTracking.refresh')}</span>
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30 transition flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t('b4a.exportToExcel')}</span>
          </button>
        </div>
      </div>

      {/* PAINEL DE RESUMO DOS PARÂMETROS CALCULADOS ATIVOS */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 rounded-2xl text-xs text-indigo-900 dark:text-indigo-200">
        <div className="flex items-center gap-3 flex-wrap">
          <Settings2 className="w-4.5 h-4.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span className="font-bold">{t('b4a.activeCalcParams')}</span>
          <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-300 font-mono">
            {t('b4a.leadTimeShort')} <strong>{forecastParams.leadTimeDays} dias</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-300 font-mono">
            {t('b4a.replenishCycleShort')} <strong>{forecastParams.replenishmentCycleDays} dias</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-300 font-mono">
            {t('b4a.serviceLevelZColon')} <strong>{forecastParams.serviceLevelZ === 1.65 ? '95% (1.65)' : '99% (2.33)'}</strong>
          </span>
          <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-300 font-mono">
            {t('b4a.histWindowShort')} <strong>{forecastParams.analysisWindowDays} dias</strong>
          </span>
        </div>
        <button
          onClick={() => setShowParamsDrawer(true)}
          className="text-indigo-700 dark:text-indigo-300 hover:underline font-bold text-[11px] shrink-0 cursor-pointer"
        >
          {t('b4a.changeValues')}</button>
      </div>

      {/* CARDS KPI DE DIAGNÓSTICO */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        {/* KPI 🔴 RUPTURA */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-rose-200 dark:border-rose-900/50 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider">
              {t('b4a.emojiStockoutCrit')}</span>
            <AlertTriangle className="w-4 h-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.rupturaCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1">{t('b4a.belowMinCap')}</div>
        </div>

        {/* KPI 🟠 BAIXO */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-amber-200 dark:border-amber-900/50 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">
              {t('b4a.emojiLowStock')}</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.baixoCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1">{t('ops.betweenMinRop')}</div>
        </div>

        {/* KPI 🟢 NORMAL */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-emerald-200 dark:border-emerald-900/50 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
              {t('b4a.emojiNormalStockGreen')}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.normalCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1">{t('ops.betweenRopMax')}</div>
        </div>

        {/* KPI 🟡 ALTO */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-yellow-200 dark:border-yellow-900/50 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-yellow-600 dark:text-yellow-400 uppercase tracking-wider">
              {t('b4a.emojiHighStock')}</span>
            <Gauge className="w-4 h-4 text-yellow-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.altoCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1">{t('b4a.betweenMaxExcess')}</div>
        </div>

        {/* KPI 🔵 EXCESSIVO */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-blue-200 dark:border-blue-900/50 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">
              {t('b4a.emojiStockExcessive')}</span>
            <Coins className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.excessivoCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-blue-600 dark:text-blue-400 font-medium truncate mt-1">
            {fmtCurrencyMzn(metrics.excessValuationMzn)}
          </div>
        </div>

        {/* KPI ⚪ SEM MOVIMENTO */}
        <div className="p-4 bg-white dark:bg-[#0e172a] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              {t('b4a.emojiNoMov')}</span>
            <Info className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white tabular-nums">
            {metrics.semMovimentoCount} <span className="text-xs text-slate-400 font-normal">SKUs</span>
          </div>
          <div className="text-[10px] text-slate-400 mt-1">{t('ops.noExitsOver180d')}</div>
        </div>
      </div>

      {/* SECÇÃO DE EXEMPLOS PRÁTICOS ILUSTRATIVOS (2-3 ITENS) */}
      <div className="bg-white dark:bg-[#0e172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4.5 h-4.5 text-amber-500" />
              {t('b4a.practicalExamplesTitle')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('b4a.detailedStatsNote')}</p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
            {t('b4a.statisticalAuditability')}</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {exampleItems.map((ex, idx) => (
            <div
              key={ex.partNumber}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131f38]/50 space-y-3 relative hover:border-indigo-400 transition"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  {t('b4a.exampleNum')}{idx + 1} ({ex.abcXyzMatrix})
                </span>
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md ${ex.statusBadgeBg} ${ex.statusBadgeText}`}>
                  {ex.statusIcon} {ex.status}
                </span>
              </div>

              <div>
                <div className="font-mono font-bold text-sm text-slate-900 dark:text-white">{ex.partNumber}</div>
                <div className="text-xs text-slate-600 dark:text-slate-300 line-clamp-1">{ex.description}</div>
              </div>

              <div className="space-y-1.5 text-xs bg-white dark:bg-[#091020] p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 font-mono text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('b4a.avgConsumptionD')}</span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400">{ex.dailyConsumptionRate.toFixed(3)} un/dia</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('b4a.stdDevSigma')}</span>
                  <span>{ex.stdDevDaily.toFixed(3)} (CV: {ex.cv.toFixed(2)})</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-rose-600 font-semibold">{t('b4a.minStockSsColon')}</span>
                  <span className="font-bold text-rose-600">{ex.minStock} {ex.unitM}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-amber-600 font-semibold">{t('b4a.ropColon')}</span>
                  <span className="font-bold text-amber-600">{ex.rop} {ex.unitM}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-emerald-600 font-semibold">{t('b4a.normalStockColon')}</span>
                  <span className="font-bold text-emerald-600">{ex.normalStock} {ex.unitM}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-700 dark:text-slate-300">{t('b4a.maxStockColon')}</span>
                  <span className="font-bold">{ex.maxStock} {ex.unitM}</span>
                </div>
                <div className="flex justify-between text-blue-600">
                  <span>{t('b4a.excessiveLimitColon')}</span>
                  <span className="font-bold">{ex.excessLimit} {ex.unitM}</span>
                </div>
              </div>

              <button
                onClick={() => setSelectedExampleItem(ex)}
                className="w-full py-1.5 px-3 text-xs font-bold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg transition text-center cursor-pointer flex items-center justify-center gap-1"
              >
                <Info className="w-3.5 h-3.5" />
                <span>{t('b4a.viewFullReasoning')}</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* FILTROS E CONTROLES DA TABELA */}
      <div className="bg-white dark:bg-[#0e172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Boxes className="w-4.5 h-4.5 text-blue-500" />
              {t('b4a.predictiveLevelsByItem')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('b4a.compareStockThresholds')}</p>
          </div>

          <button
            onClick={() => setOnlyCritical(!onlyCritical)}
            className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition flex items-center gap-2 cursor-pointer ${
              onlyCritical
                ? 'bg-rose-500 text-white border-rose-600 shadow-md'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{onlyCritical ? t('b4a.onlyCriticalZ99') : t('b4a.filterCriticalZ99')}</span>
          </button>
        </div>

        {/* Inputs de Filtro */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Busca por Texto */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('b4a.pnOrDescPh')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Filtro Estado Diagnóstico */}
          <div>
            <select
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="TODOS">{t('b4a.allDiagStates')}</option>
              <option value="RUPTURA">{t('b4a.emojiStockoutCrit')}</option>
              <option value="BAIXO">{t('b4a.emojiLowOrder')}</option>
              <option value="NORMAL">{t('b4a.emojiNormalHealthy')}</option>
              <option value="ALTO">{t('b4a.emojiHighOverstock')}</option>
              <option value="EXCESSIVO">{t('b4a.emojiExcessive')}</option>
              <option value="SEM_MOVIMENTO">{t('b4a.emojiNoMov180')}</option>
            </select>
          </div>

          {/* Filtro Armazém */}
          <div>
            <select
              value={selectedLocation}
              onChange={(e) => setSelectedLocation(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="TODOS">{t('b4a.allWarehousesMz')}</option>
              <option value="PEMBA">{t('nav.dashboard')}</option>
              <option value="AFUNGI">{t('shell.warehouseAfungi')}</option>
              <option value="MAPUTO">{t('shell.warehouseMaputo')}</option>
            </select>
          </div>

          {/* Filtro Categoria */}
          <div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full py-2 px-3 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="TODAS">{t('cat.allCategories')}</option>
              {STOCK_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Ordenação */}
          <div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="w-full py-2 px-3 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer font-medium"
            >
              <option value="status">{t('b4a.sortByDiagStatus')}</option>
              <option value="dailyConsumptionRate">{t('b4a.sortByDailyCons')}</option>
              <option value="currentStock">{t('b4a.sortByCurrentStock')}</option>
              <option value="minStock">{t('b4a.sortByMinStock')}</option>
              <option value="rop">{t('b4a.sortByRop')}</option>
              <option value="excessLimit">{t('b4a.sortByExcessLimit')}</option>
            </select>
          </div>
        </div>

        {/* TABELA PREDITIVA PRINCIPAL */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-[#131f38] text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <th className="py-3 px-4">{t('b4a.pnOrItem')}</th>
                <th className="py-3 px-3">{t('ops.warehouse')}</th>
                <th className="py-3 px-3 text-center">{t('b4a.abcXyzMatrix')}</th>
                <th className="py-3 px-3 text-right">{t('table.stock')}</th>
                <th className="py-3 px-3 text-right">{t('b4a.dailyConsumptionD')}</th>
                <th className="py-3 px-3 text-center text-rose-600 dark:text-rose-400">{t('b4a.minStock')}</th>
                <th className="py-3 px-3 text-center text-amber-600 dark:text-amber-400">{t('b4a.ropOrder')}</th>
                <th className="py-3 px-3 text-center text-emerald-600 dark:text-emerald-400">{t('ops.normalStock')}</th>
                <th className="py-3 px-3 text-center text-slate-700 dark:text-slate-300">{t('b4a.maxStock')}</th>
                <th className="py-3 px-3 text-center text-blue-600 dark:text-blue-400">{t('b4a.excessiveLimit')}</th>
                <th className="py-3 px-3 text-center">{t('audit.status')}</th>
                <th className="py-3 px-3 text-center">{t('table.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
              {sortedItems.length > 0 ? (
                sortedItems.map((item, idx) => (
                  <tr
                    key={`${item.partNumber}__${item.location}__${idx}`}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    {/* Part Number & Descrição */}
                    <td className="py-3 px-4">
                      <div className="font-mono font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        {item.effectiveZ === 2.33 && (
                          <span
                            title={t('b4a.criticalMaterialZ99')}
                            className="w-2 h-2 rounded-full bg-rose-500 shrink-0 inline-block"
                          />
                        )}
                        <span>{item.partNumber}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 max-w-xs">
                        {item.description}
                      </div>
                    </td>

                    {/* Armazém */}
                    <td className="py-3 px-3 font-semibold text-slate-800 dark:text-slate-200">
                      {item.location}
                    </td>

                    {/* Matriz ABC / XYZ */}
                    <td className="py-3 px-3 text-center">
                      <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
                        {item.abcXyzMatrix}
                      </span>
                    </td>

                    {/* Stock Atual */}
                    <td className="py-3 px-3 text-right font-black text-slate-900 dark:text-white tabular-nums">
                      {item.currentStock} <span className="text-[10px] font-normal text-slate-400">{item.unitM}</span>
                    </td>

                    {/* Consumo Diário */}
                    <td className="py-3 px-3 text-right font-mono font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                      {item.dailyConsumptionRate.toFixed(3)}
                    </td>

                    {/* Mínimo */}
                    <td className="py-3 px-3 text-center font-bold text-rose-600 dark:text-rose-400 tabular-nums bg-rose-500/5">
                      {item.minStock}
                    </td>

                    {/* ROP */}
                    <td className="py-3 px-3 text-center font-bold text-amber-600 dark:text-amber-400 tabular-nums bg-amber-500/5">
                      {item.rop}
                    </td>

                    {/* Normal */}
                    <td className="py-3 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400 tabular-nums bg-emerald-500/5">
                      {item.normalStock}
                    </td>

                    {/* Máximo */}
                    <td className="py-3 px-3 text-center font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                      {item.maxStock}
                    </td>

                    {/* Limite Excessivo */}
                    <td className="py-3 px-3 text-center font-bold text-blue-600 dark:text-blue-400 tabular-nums bg-blue-500/5">
                      {item.excessLimit}
                    </td>

                    {/* Estado Diagnóstico */}
                    <td className="py-3 px-3 text-center">
                      <span
                        className={`px-2.5 py-1 text-[10px] font-bold rounded-lg ${item.statusBadgeBg} ${item.statusBadgeText}`}
                      >
                        {item.statusIcon} {item.status}
                      </span>
                    </td>

                    {/* Ações */}
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => setSelectedExampleItem(item)}
                          title={t('b4a.viewFormulas')}
                          className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                        {onOpenRDA && (item.status === 'RUPTURA' || item.status === 'BAIXO') && (
                          <button
                            onClick={() => onOpenRDA(item.partNumber)}
                            title={t('b4a.requestReplenishRda')}
                            className="px-2 py-1 text-[10px] font-bold rounded bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
                          >
                            {t('bottomNav.rda')}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-slate-400 text-xs">
                    {t('b4a.noMaterialCriteria')}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
          <span>{t('common.showing')} {sortedItems.length} {t('common.of')} {forecastItems.length} {t('b4a.analyzedMaterials')}</span>
          <span className="font-mono text-[11px]">{t('b4a.coherenceFormula')}</span>
        </div>
      </div>

      {/* PERGUNTA DE FECHO / INTERATIVIDADE NO FINAL */}
      <div className="p-5 bg-gradient-to-r from-indigo-900 via-slate-900 to-slate-900 rounded-2xl text-white shadow-lg border border-indigo-700/50 flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-emerald-400" />
            {t('b4a.exportOrAdjustPrompt')}</h3>
          <p className="text-xs text-slate-300">
            {t('b4a.adjustParamsAnytimeNote')}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowParamsDrawer(true)}
            className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
          >
            {t('b4a.adjustParams')}</button>
          <button
            onClick={handleExportExcel}
            className="px-4 py-2 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition cursor-pointer flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t('b4a.exportExcel')}</span>
          </button>
        </div>
      </div>

      {/* MODAL / DRAWER DE EXPLICAÇÃO DO RACIOCÍNIO DE CÁLCULO */}
      {selectedExampleItem && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#0e172a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 space-y-5 shadow-2xl relative">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Calculator className="w-5 h-5 text-indigo-500" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('b4a.predictiveCalcExplanation')}</h3>
              </div>
              <button
                onClick={() => setSelectedExampleItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 font-mono text-xs">
                <div className="font-bold text-slate-900 dark:text-white">PN: {selectedExampleItem.partNumber}</div>
                <div className="text-slate-500">{selectedExampleItem.description}</div>
              </div>

              {/* Raciocínio */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  {t('b4a.appliedFormulasTitle')}</div>
                <p className="font-mono text-slate-600 dark:text-slate-300 leading-relaxed text-[11px]">
                  {selectedExampleItem.calculationReasoning}
                </p>
              </div>

              {/* Etapas */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">{t('b4a.stepBreakdownColon')}</div>
                <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                  <li>
                    <strong>{t('b4a.cleanupColon')}</strong> {t('b4a.purifiedConsumptionNote')} {selectedExampleItem.outlierCount}.
                  </li>
                  <li>
                    <strong>{t('b4a.demandColon')}</strong> {t('b4a.avgDailyConsumptionEq')} {selectedExampleItem.dailyConsumptionRate.toFixed(3)} {t('b4a.unDaySigmaEq')} {selectedExampleItem.stdDevDaily.toFixed(3)}. CV = {selectedExampleItem.cv.toFixed(2)}.
                  </li>
                  <li>
                    <strong>{t('b4a.classificationColon')}</strong> {t('b4a.matrix')} {selectedExampleItem.abcXyzMatrix} {t('ops.classParen')} {selectedExampleItem.abcClass} {t('b4a.byVolumeClass')} {selectedExampleItem.xyzClass} {t('b4a.byCvVariabilityClose')}</li>
                  <li>
                    <strong>{t('b4a.safetyStockSsColon')}</strong> SS = Z × σ × √(LT) = {selectedExampleItem.effectiveZ} × {selectedExampleItem.stdDevDaily.toFixed(3)} × √({selectedExampleItem.leadTimeDays}) = {selectedExampleItem.safetyStock} un.
                  </li>
                  <li>
                    <strong>{t('b4a.levelsColon')}</strong> {t('b4a.minEq')} {selectedExampleItem.minStock} {t('b4a.unRopEq')} {selectedExampleItem.rop} {t('b4a.unNormalEq')} {selectedExampleItem.normalStock} {t('b4a.unMaxEq')} {selectedExampleItem.maxStock} {t('b4a.unExcessiveGt')} {selectedExampleItem.excessLimit} un.
                  </li>
                </ol>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                onClick={() => setSelectedExampleItem(null)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
              >
                {t('common.close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* DRAWER / MODAL DE AJUSTE DE PARÂMETROS */}
      {showParamsDrawer && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-end">
          <div className="bg-white dark:bg-[#0e172a] border-l border-slate-200 dark:border-slate-800 h-full max-w-md w-full p-6 space-y-6 shadow-2xl flex flex-col justify-between overflow-y-auto">
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-indigo-500" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {t('b4a.predictiveParams')}</h3>
                </div>
                <button
                  onClick={() => setShowParamsDrawer(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4 text-xs">
                {/* Lead Time */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 dark:text-slate-200">
                    {t('b4a.procurementLeadTime')}</label>
                  <input
                    type="number"
                    min="1"
                    max="180"
                    value={forecastParams.leadTimeDays}
                    onChange={(e) =>
                      setForecastParams({
                        ...forecastParams,
                        leadTimeDays: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-400">{t('b4a.leadTimeHelp')}</p>
                </div>

                {/* Ciclo de Reposição */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 dark:text-slate-200">
                    {t('b4a.replenishCycleFull')}</label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={forecastParams.replenishmentCycleDays}
                    onChange={(e) =>
                      setForecastParams({
                        ...forecastParams,
                        replenishmentCycleDays: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <p className="text-[11px] text-slate-400">{t('b4a.usualPurchaseCycleHelp')}</p>
                </div>

                {/* Nível de Serviço Z */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 dark:text-slate-200">
                    {t('b4a.zFactorLabel')}</label>
                  <select
                    value={forecastParams.serviceLevelZ}
                    onChange={(e) =>
                      setForecastParams({
                        ...forecastParams,
                        serviceLevelZ: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value={1.65}>{t('b4a.serviceLevel95')}</option>
                    <option value={1.96}>{t('b4a.serviceLevel975')}</option>
                    <option value={2.33}>{t('b4a.serviceLevel99')}</option>
                  </select>
                  <p className="text-[11px] text-slate-400">{t('b4a.criticalPartsAutoZ99')}</p>
                </div>

                {/* Janela Histórica */}
                <div className="space-y-1">
                  <label className="font-bold text-slate-800 dark:text-slate-200">
                    {t('b4a.histWindowDaysLabel')}</label>
                  <select
                    value={forecastParams.analysisWindowDays}
                    onChange={(e) =>
                      setForecastParams({
                        ...forecastParams,
                        analysisWindowDays: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-[#131f38] border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                  >
                    <option value={90}>{t('b4a.last90Days3m')}</option>
                    <option value={180}>{t('b4a.last180dRec')}</option>
                    <option value={365}>{t('b4a.last365Days')}</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                onClick={() => setForecastParams(DEFAULT_FORECAST_PARAMS)}
                className="px-3 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                {t('b4a.restoreDefault')}</button>
              <button
                onClick={() => setShowParamsDrawer(false)}
                className="px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer"
              >
                {t('b4a.applyRecalculate')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StockVelocityView;
