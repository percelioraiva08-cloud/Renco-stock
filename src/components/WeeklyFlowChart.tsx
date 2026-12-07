import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import { EntradaRecord, SaidaRecord } from '../types';
import {
  TrendingUp,
  ArrowDownRight,
  ArrowUpRight,
  Activity,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  Droplet,
  Box,
  BarChart2,
} from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { isLubricantOrLitersItem } from '../utils/stockUtils';
import { useLanguage } from '../i18n/LanguageContext';
import { getActiveLocale, getShortWeekdayName } from '../i18n/formatters';

interface WeeklyFlowChartProps {
  entradas: EntradaRecord[];
  saidas: SaidaRecord[];
}

type MetricMode = 'all' | 'litros' | 'pecas' | 'operacoes';
type RangeMode = '7d' | '14d' | '30d' | 'all';

interface DayFlowData {
  dateKey: string; // YYYY-MM-DD
  timestamp: number;
  dayLabel: string; // e.g. Seg (11/09)
  fullDate: string;
  entradasVolume: number;
  entradasPecas: number;
  entradasLitros: number;
  saidasVolume: number;
  saidasPecas: number;
  saidasLitros: number;
  entradasOps: number;
  saidasOps: number;
  netVolume: number;
  netPecas: number;
  netLitros: number;
  entradasList: EntradaRecord[];
  saidasList: SaidaRecord[];
}

export const WeeklyFlowChart: React.FC<WeeklyFlowChartProps> = React.memo(({ entradas = [], saidas = [] }) => {
  const { t, language } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const safeEntradas = Array.isArray(entradas) ? entradas : [];
  const safeSaidas = Array.isArray(saidas) ? saidas : [];
  const [metricMode, setMetricMode] = useState<MetricMode>('all');
  const [rangeMode, setRangeMode] = useState<RangeMode>('all');

  // Parser robusto de quantidades
  const parseQty = (raw: any): number => {
    if (raw === null || raw === undefined || raw === '') return 0;
    if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
    const cleanStr = String(raw).trim().replace(/\s/g, '').replace(',', '.');
    const n = parseFloat(cleanStr);
    return isNaN(n) ? 0 : n;
  };

  // Parser robusto de datas com suporte a serial do Excel, DD/MM/YYYY, YYYY-MM-DD, ISO e fallbacks
  const parseRecordDate = (
    raw: any,
    fallbackStr?: string
  ): { date: Date; key: string; label: string; fullDate: string } | null => {
    let str = String(raw !== null && raw !== undefined ? raw : '').trim();
    if (
      !str ||
      str === '-' ||
      str === '.' ||
      str.toLowerCase() === 'n/a' ||
      str.toLowerCase() === 'null' ||
      str.toLowerCase() === 'undefined' ||
      str.toLowerCase() === 'received' ||
      str.toLowerCase().includes('sem resultado')
    ) {
      if (fallbackStr && typeof fallbackStr === 'string' && fallbackStr.trim()) {
        str = fallbackStr.trim();
      } else {
        str = new Date().toISOString().slice(0, 10);
      }
    }

    let d: Date | null = null;

    // 1. Data Serial do Excel (número comum exportado pelo Excel entre ~25000 e 75000)
    const numVal = Number(str);
    if (!isNaN(numVal) && numVal >= 25000 && numVal <= 75000 && !str.includes('/') && !str.includes('-') && !str.includes(':')) {
      const utcDays = numVal - 25569;
      const utcValue = utcDays * 86400 * 1000;
      const dateObj = new Date(utcValue);
      if (!isNaN(dateObj.getTime())) {
        d = new Date(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate());
      }
    }

    // 2. Formato DD/MM/YYYY ou DD-MM-YYYY ou DD.MM.YYYY
    if (!d) {
      const dmyMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
      if (dmyMatch) {
        const day = parseInt(dmyMatch[1], 10);
        const month = parseInt(dmyMatch[2], 10) - 1;
        let year = parseInt(dmyMatch[3], 10);
        if (year < 100) year += 2000;
        const testD = new Date(year, month, day);
        if (!isNaN(testD.getTime())) d = testD;
      }
    }

    // 3. Formato YYYY-MM-DD ou YYYY/MM/DD ou ISO
    if (!d) {
      const ymdMatch = str.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
      if (ymdMatch) {
        const year = parseInt(ymdMatch[1], 10);
        const month = parseInt(ymdMatch[2], 10) - 1;
        const day = parseInt(ymdMatch[3], 10);
        const testD = new Date(year, month, day);
        if (!isNaN(testD.getTime())) d = testD;
      }
    }

    // 4. Formato com Nome do Mês (ex: 15-set.-26, 10-jan-2026, 05/FEV/26)
    if (!d) {
      const monthMapPt: Record<string, number> = {
        jan: 0, fev: 1, mar: 2, abr: 3, mai: 4, jun: 5,
        jul: 6, ago: 7, set: 8, out: 9, nov: 10, dez: 11,
        january: 0, february: 1, march: 2, april: 3, may: 4, june: 5,
        july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
      };
      const textMatch = str.match(/^(\d{1,2})[./\s-]([a-zA-Z]{3,10})\.?[./\s-]?(\d{2,4})/);
      if (textMatch) {
        const day = parseInt(textMatch[1], 10);
        const monthStr = textMatch[2].toLowerCase();
        let year = parseInt(textMatch[3], 10);
        if (year < 100) year += 2000;
        const mIdx = monthMapPt[monthStr] !== undefined ? monthMapPt[monthStr] : monthMapPt[monthStr.slice(0, 3)];
        if (mIdx !== undefined) {
          const testD = new Date(year, mIdx, day);
          if (!isNaN(testD.getTime())) d = testD;
        }
      }
    }

    // 5. Fallback Date construtor nativo
    if (!d) {
      const testD = new Date(str);
      if (!isNaN(testD.getTime())) {
        d = new Date(testD.getFullYear(), testD.getMonth(), testD.getDate());
      }
    }

    if (!d || isNaN(d.getTime())) {
      d = new Date();
    }

    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const key = `${y}-${m}-${day}`;

    const dayName = getShortWeekdayName(d.getDay(), language);
    const label = `${dayName} (${day}/${m})`;
    const fullDate = d.toLocaleDateString(getActiveLocale(), { day: '2-digit', month: 'short', year: 'numeric' });

    return { date: d, key, label, fullDate };
  };

  // Agrupamento exclusivo a partir das folhas ENTRADAS e SAIDA
  const activeDaysData = useMemo<DayFlowData[]>(() => {
    const map = new Map<string, DayFlowData>();

    // 1. Processar todas as linhas da folha ENTRADAS
    safeEntradas.forEach((e) => {
      if (!e) return;
      const rawDate = e.DATE || (e as any).DATA || (e as any)['DATA RECEPÇÃO'] || (e as any)['RECEPTION DATE'] || (e as any)._createdAt || (e as any).createdAt;
      const parsed = parseRecordDate(rawDate);
      if (!parsed) return;
      const qty = parseQty(e.QTD !== undefined ? e.QTD : (e as any)['QUANTIDADE'] || 1);
      const hasInfo = Boolean(
        e['DESCRIPTION / SHORT TEXT'] ||
        e['BRAND'] ||
        e['N.S / PART NUMBER'] ||
        e['Nº RDA'] ||
        e['Nº PO']
      );
      if (qty <= 0 && !hasInfo) return;

      if (!map.has(parsed.key)) {
        map.set(parsed.key, {
          dateKey: parsed.key,
          timestamp: parsed.date.getTime(),
          dayLabel: parsed.label,
          fullDate: parsed.fullDate,
          entradasVolume: 0,
          entradasPecas: 0,
          entradasLitros: 0,
          saidasVolume: 0,
          saidasPecas: 0,
          saidasLitros: 0,
          entradasOps: 0,
          saidasOps: 0,
          netVolume: 0,
          netPecas: 0,
          netLitros: 0,
          entradasList: [],
          saidasList: [],
        });
      }

      const item = map.get(parsed.key)!;
      const isLiters = isLubricantOrLitersItem(e);
      if (isLiters) {
        item.entradasLitros += qty;
      } else {
        item.entradasPecas += qty;
      }
      item.entradasVolume += qty;
      item.entradasOps += 1;
      item.entradasList.push(e);
    });

    // 2. Processar todas as linhas da folha SAIDA
    safeSaidas.forEach((s) => {
      if (!s) return;
      const rawDate = s.DATE || (s as any).DATA || (s as any)._createdAt || (s as any).createdAt;
      const parsed = parseRecordDate(rawDate);
      if (!parsed) return;
      const qty = parseQty(s.QTD !== undefined ? s.QTD : (s as any)['QUANTIDADE'] || 1);
      const hasInfo = Boolean(
        s['DESCRIPTION / SHORT TEXT'] ||
        s['BRAND'] ||
        s['N.S / PART NUMBER'] ||
        s['ASSET Nº'] ||
        s['FLEET Nº']
      );
      if (qty <= 0 && !hasInfo) return;

      if (!map.has(parsed.key)) {
        map.set(parsed.key, {
          dateKey: parsed.key,
          timestamp: parsed.date.getTime(),
          dayLabel: parsed.label,
          fullDate: parsed.fullDate,
          entradasVolume: 0,
          entradasPecas: 0,
          entradasLitros: 0,
          saidasVolume: 0,
          saidasPecas: 0,
          saidasLitros: 0,
          entradasOps: 0,
          saidasOps: 0,
          netVolume: 0,
          netPecas: 0,
          netLitros: 0,
          entradasList: [],
          saidasList: [],
        });
      }

      const item = map.get(parsed.key)!;
      const isLiters = isLubricantOrLitersItem(s);
      if (isLiters) {
        item.saidasLitros += qty;
      } else {
        item.saidasPecas += qty;
      }
      item.saidasVolume += qty;
      item.saidasOps += 1;
      item.saidasList.push(s);
    });

    // 3. Dias com pelo menos 1 movimento (volume ou operação)
    const list = Array.from(map.values()).filter(
      (d) => d.entradasVolume > 0 || d.saidasVolume > 0 || d.entradasOps > 0 || d.saidasOps > 0
    );

    // 4. Calcular saldo líquido e arredondar valores
    list.forEach((d) => {
      d.entradasVolume = Math.round(d.entradasVolume * 100) / 100;
      d.entradasPecas = Math.round(d.entradasPecas * 100) / 100;
      d.entradasLitros = Math.round(d.entradasLitros * 100) / 100;

      d.saidasVolume = Math.round(d.saidasVolume * 100) / 100;
      d.saidasPecas = Math.round(d.saidasPecas * 100) / 100;
      d.saidasLitros = Math.round(d.saidasLitros * 100) / 100;

      d.netVolume = Math.round((d.entradasVolume - d.saidasVolume) * 100) / 100;
      d.netPecas = Math.round((d.entradasPecas - d.saidasPecas) * 100) / 100;
      d.netLitros = Math.round((d.entradasLitros - d.saidasLitros) * 100) / 100;
    });

    // 5. Ordenar cronologicamente (da data mais antiga para a mais recente)
    list.sort((a, b) => a.timestamp - b.timestamp);

    return list;
  }, [entradas, saidas]);

  // Fatiamento conforme o filtro de dias ativos selecionado
  const displayedChartData = useMemo<DayFlowData[]>(() => {
    if (activeDaysData.length === 0) return [];
    if (rangeMode === '7d') {
      return activeDaysData.slice(-7);
    }
    if (rangeMode === '14d') {
      return activeDaysData.slice(-14);
    }
    if (rangeMode === '30d') {
      return activeDaysData.slice(-30);
    }
    return activeDaysData;
  }, [activeDaysData, rangeMode]);

  // Totais calculados sobre os dias ativos exibidos no gráfico com separação estrita de Litros e Peças
  const totals = useMemo(() => {
    let allEntradasVol = 0;
    let allEntradasPecas = 0;
    let allEntradasLitros = 0;
    let allSaidasVol = 0;
    let allSaidasPecas = 0;
    let allSaidasLitros = 0;
    let allEntradasOps = 0;
    let allSaidasOps = 0;

    activeDaysData.forEach((d) => {
      allEntradasVol += d.entradasVolume;
      allEntradasPecas += d.entradasPecas;
      allEntradasLitros += d.entradasLitros;
      allSaidasVol += d.saidasVolume;
      allSaidasPecas += d.saidasPecas;
      allSaidasLitros += d.saidasLitros;
      allEntradasOps += d.entradasOps;
      allSaidasOps += d.saidasOps;
    });

    let displayedEntradasVol = 0;
    let displayedEntradasPecas = 0;
    let displayedEntradasLitros = 0;
    let displayedSaidasVol = 0;
    let displayedSaidasPecas = 0;
    let displayedSaidasLitros = 0;
    let displayedEntradasOps = 0;
    let displayedSaidasOps = 0;

    displayedChartData.forEach((d) => {
      displayedEntradasVol += d.entradasVolume;
      displayedEntradasPecas += d.entradasPecas;
      displayedEntradasLitros += d.entradasLitros;
      displayedSaidasVol += d.saidasVolume;
      displayedSaidasPecas += d.saidasPecas;
      displayedSaidasLitros += d.saidasLitros;
      displayedEntradasOps += d.entradasOps;
      displayedSaidasOps += d.saidasOps;
    });

    const isAll = rangeMode === 'all';
    const totalEntradasVol = isAll ? allEntradasVol : displayedEntradasVol;
    const totalEntradasPecas = isAll ? allEntradasPecas : displayedEntradasPecas;
    const totalEntradasLitros = isAll ? allEntradasLitros : displayedEntradasLitros;

    const totalSaidasVol = isAll ? allSaidasVol : displayedSaidasVol;
    const totalSaidasPecas = isAll ? allSaidasPecas : displayedSaidasPecas;
    const totalSaidasLitros = isAll ? allSaidasLitros : displayedSaidasLitros;

    const totalEntradasOps = isAll ? allEntradasOps : displayedEntradasOps;
    const totalSaidasOps = isAll ? allSaidasOps : displayedSaidasOps;

    const netVol = totalEntradasVol - totalSaidasVol;
    const netPecas = totalEntradasPecas - totalSaidasPecas;
    const netLitros = totalEntradasLitros - totalSaidasLitros;

    return {
      totalEntradasVol: Math.round(totalEntradasVol * 100) / 100,
      totalEntradasPecas: Math.round(totalEntradasPecas * 100) / 100,
      totalEntradasLitros: Math.round(totalEntradasLitros * 100) / 100,

      totalSaidasVol: Math.round(totalSaidasVol * 100) / 100,
      totalSaidasPecas: Math.round(totalSaidasPecas * 100) / 100,
      totalSaidasLitros: Math.round(totalSaidasLitros * 100) / 100,

      totalEntradasOps,
      totalSaidasOps,
      netVol: Math.round(netVol * 100) / 100,
      netPecas: Math.round(netPecas * 100) / 100,
      netLitros: Math.round(netLitros * 100) / 100,

      totalMovimentos: totalEntradasOps + totalSaidasOps,
      totalDiasAtivos: displayedChartData.length,
      allActiveDaysCount: activeDaysData.length,
      globalMovimentos: allEntradasOps + allSaidasOps,
    };
  }, [displayedChartData, activeDaysData, rangeMode]);

  // Formatador para o Tooltip Customizado com Peças (UN) e Lubrificantes (L)
  const CustomTooltip = ({ active, payload, label }: any) => {
  const { t } = useLanguage();
    if (active && payload && payload.length) {
      const dataItem: DayFlowData | undefined = payload[0]?.payload;
      if (!dataItem) return null;

      return (
        <div className="bg-slate-900/95 text-white p-2.5 rounded-xl shadow-xl border border-slate-700 text-xs space-y-2 backdrop-blur-md min-w-[210px]">
          <p className="font-bold text-slate-200 border-b border-slate-800 pb-1 flex items-center justify-between">
            <span>{label}</span>
            <span className="text-[10px] text-slate-400 font-normal">{dataItem.fullDate}</span>
          </p>

          {/* Entradas */}
          <div className="space-y-0.5 text-emerald-400">
            <div className="flex items-center justify-between font-bold text-[11px]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
                <span>{t('shell.entriesSheetColon')}</span>
              </span>
              <span>{dataItem.entradasOps} op.</span>
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-emerald-300/90 pl-3.5">
              <span>{t('shell.partsColon')} <strong>{dataItem.entradasPecas.toLocaleString(getActiveLocale())} UN</strong></span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Droplet className="w-2.5 h-2.5 text-cyan-400" />
                <span>{t('shell.oilsColon')} <strong>{dataItem.entradasLitros.toLocaleString(getActiveLocale())} L</strong></span>
              </span>
            </div>
          </div>

          {/* Saídas */}
          <div className="space-y-0.5 text-orange-400">
            <div className="flex items-center justify-between font-bold text-[11px]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-[#ea580c] inline-block" />
                <span>{t('shell.exitsSheetColon')}</span>
              </span>
              <span>{dataItem.saidasOps} op.</span>
            </div>
            <div className="flex items-center justify-between text-[10.5px] text-orange-300/90 pl-3.5">
              <span>{t('shell.partsColon')} <strong>{dataItem.saidasPecas.toLocaleString(getActiveLocale())} UN</strong></span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Droplet className="w-2.5 h-2.5 text-amber-400" />
                <span>{t('shell.oilsColon')} <strong>{dataItem.saidasLitros.toLocaleString(getActiveLocale())} L</strong></span>
              </span>
            </div>
          </div>

          {/* Balanço */}
          <div className="border-t border-slate-800 pt-1 flex items-center justify-between text-[10.5px] text-slate-300">
            <span className="font-medium">{t('shell.dailyBalanceColon')}</span>
            <div className="flex items-center gap-2 font-mono font-bold">
              <span className={dataItem.netPecas >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {dataItem.netPecas > 0 ? `+${dataItem.netPecas}` : dataItem.netPecas} UN
              </span>
              <span className={dataItem.netLitros >= 0 ? 'text-cyan-400' : 'text-rose-400'}>
                {dataItem.netLitros > 0 ? `+${dataItem.netLitros}` : dataItem.netLitros} L
              </span>
            </div>
          </div>
        </div>
      );
    }
    return null;
  };

  // Determina dados e chaves para as barras do Recharts conforme a métrica selecionada
  const chartConfig = useMemo(() => {
    switch (metricMode) {
      case 'litros':
        return {
          entradaKey: 'entradasLitros',
          saidaKey: 'saidasLitros',
          unitLabel: 'Litros (L)',
          entradaName: '📥 Entradas em Litros (L)',
          saidaName: '📤 Saídas em Litros (L)',
        };
      case 'pecas':
        return {
          entradaKey: 'entradasPecas',
          saidaKey: 'saidasPecas',
          unitLabel: 'Peças (UN)',
          entradaName: '📥 Entradas de Peças (UN)',
          saidaName: '📤 Saídas de Peças (UN)',
        };
      case 'operacoes':
        return {
          entradaKey: 'entradasOps',
          saidaKey: 'saidasOps',
          unitLabel: 'Operações',
          entradaName: '📥 Operações Entrada',
          saidaName: '📤 Operações Saída',
        };
      case 'all':
      default:
        return {
          entradaKey: 'entradasVolume',
          saidaKey: 'saidasVolume',
          unitLabel: 'Volume Geral (UN + L)',
          entradaName: '📥 Volume Entradas (UN + L)',
          saidaName: '📤 Volume Saídas (UN + L)',
        };
    }
  }, [metricMode]);

  return (
    <div
      id="dashboard-weekly-flow-panel"
      className="glass-panel rounded-2xl p-3.5 sm:p-4 space-y-3.5 transition-colors"
    >
      {/* Header do Painel */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-2.5 border-b border-gray-100 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Activity className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider">
              {t('reports.movementsSummary')}
            </h3>
            <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t('shell.emptyDaysHidden')}</span>
            </span>
            <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              {totals.totalDiasAtivos} {t('shell.daysParen')}{totals.allActiveDaysCount} {t('shell.withMovementClose')}</span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
            <span>{t('shell.strictlyBasedOnSheets')} <strong>{t('shell.entriesUpper')}</strong> e <strong>SAIDA</strong></span>
          </p>
        </div>

        {/* Controlos e Filtros */}
        <div className="flex flex-wrap items-center gap-1.5 self-start lg:self-auto">
          {/* Seletor de Alcance */}
          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 text-[11px]">
            <button
              type="button"
              onClick={() => setRangeMode('7d')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                rangeMode === '7d'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('shell.days7')}</button>
            <button
              type="button"
              onClick={() => setRangeMode('14d')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                rangeMode === '14d'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('shell.days14')}</button>
            <button
              type="button"
              onClick={() => setRangeMode('30d')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                rangeMode === '30d'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('shell.days30')}</button>
            <button
              type="button"
              onClick={() => setRangeMode('all')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                rangeMode === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('shell.allParen')}{totals.allActiveDaysCount})
            </button>
          </div>

          {/* Seletor de Métrica: Separando Peças e Litros */}
          <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 text-[11px]">
            <button
              type="button"
              onClick={() => setMetricMode('all')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                metricMode === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title={t('shell.globalVolumePartsLiters')}
            >
              {t('common.general')}</button>
            <button
              type="button"
              onClick={() => setMetricMode('litros')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer flex items-center gap-1 ${
                metricMode === 'litros'
                  ? 'bg-white text-cyan-700 shadow-2xs'
                  : 'text-slate-600 hover:text-cyan-700'
              }`}
              title={t('shell.viewLitersOnlyTooltip')}
            >
              <Droplet className="w-2.5 h-2.5 text-cyan-600" />
              <span>{t('shell.litersL')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('pecas')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer flex items-center gap-1 ${
                metricMode === 'pecas'
                  ? 'bg-white text-emerald-700 shadow-2xs'
                  : 'text-slate-600 hover:text-emerald-700'
              }`}
              title={t('shell.viewUnitsOnlyTooltip')}
            >
              <Box className="w-2.5 h-2.5 text-emerald-600" />
              <span>{t('shell.partsUn')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('operacoes')}
              className={`px-2 py-1 font-bold rounded-md transition cursor-pointer ${
                metricMode === 'operacoes'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('shell.operations')}</button>
          </div>
        </div>
      </div>

      {/* Layout Lado a Lado (estilo Fluxo Comparativo): Tamanho reduzido, 2 blocos iguais */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 sm:gap-4 w-full items-stretch pt-0.5">
        {/* BLOCO 1 (ESQUERDA): QUADRADOS DE ENTRADA, SAÍDA, SALDO E TOTAL */}
        <div className="w-full bg-slate-50/50 dark:bg-slate-800/20 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          {/* Topo do Card de Dados */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <h4 className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider truncate">
                {t('shell.movementsSummary')}</h4>
              <p className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400 truncate font-medium">
                {t('shell.totalsPartsLitersTx')}</p>
            </div>
            <span className="text-[9px] sm:text-[10px] font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-full border border-slate-200/80 dark:border-slate-700 shrink-0">
              {totals.totalMovimentos} {t('shell.operationsLower')}</span>
          </div>

          {/* 4 Quadrados Compactos (Grelha 2x2) */}
          <div className="grid grid-cols-2 gap-1.5 sm:gap-2.5 my-2 flex-1">
            {/* 1. ENTRADAS */}
            <div className="kpi-glass-card bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-500/20 rounded-xl p-2 sm:p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-emerald-800 dark:text-emerald-300 pb-1 border-b border-emerald-200/50 dark:border-emerald-800/30">
                <span className="flex items-center gap-1 text-[9.5px] sm:text-[11px] font-bold truncate">
                  <ArrowDownRight className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{t('bottomNav.entrada')}</span>
                </span>
                <span className="text-[8px] sm:text-[9px] bg-emerald-100/90 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 px-1.5 py-0.2 rounded-full font-bold">
                  {totals.totalEntradasOps} op.
                </span>
              </div>

              <div className="space-y-1 mt-1.5">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px]">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                    <Box className="w-2.5 h-2.5 text-emerald-600" />
                    <span>{t('shell.partsColon')}</span>
                  </span>
                  <span className="font-mono font-black text-emerald-900 dark:text-emerald-200">
                    {totals.totalEntradasPecas.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] font-medium text-slate-400">un</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] pt-0.5 border-t border-emerald-100 dark:border-emerald-900/30">
                  <span className="text-cyan-700 dark:text-cyan-400 font-semibold flex items-center gap-1">
                    <Droplet className="w-2.5 h-2.5 text-cyan-600" />
                    <span>{t('shell.litersColon')}</span>
                  </span>
                  <span className="font-mono font-black text-cyan-900 dark:text-cyan-200">
                    {totals.totalEntradasLitros.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] font-medium text-cyan-600">L</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 2. SAÍDAS */}
            <div className="kpi-glass-card bg-orange-50/70 dark:bg-orange-950/20 border border-orange-200/80 dark:border-orange-500/20 rounded-xl p-2 sm:p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-orange-800 dark:text-orange-300 pb-1 border-b border-orange-200/50 dark:border-orange-800/30">
                <span className="flex items-center gap-1 text-[9.5px] sm:text-[11px] font-bold truncate">
                  <ArrowUpRight className="w-3 h-3 text-orange-600 dark:text-orange-400 shrink-0" />
                  <span>{t('bottomNav.saida')}</span>
                </span>
                <span className="text-[8px] sm:text-[9px] bg-orange-100/90 dark:bg-orange-900/60 text-orange-800 dark:text-orange-200 px-1.5 py-0.2 rounded-full font-bold">
                  {totals.totalSaidasOps} op.
                </span>
              </div>

              <div className="space-y-1 mt-1.5">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px]">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                    <Box className="w-2.5 h-2.5 text-orange-600" />
                    <span>{t('shell.partsColon')}</span>
                  </span>
                  <span className="font-mono font-black text-orange-950 dark:text-orange-200">
                    {totals.totalSaidasPecas.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] font-medium text-slate-400">un</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] pt-0.5 border-t border-orange-100 dark:border-orange-900/30">
                  <span className="text-amber-800 dark:text-amber-400 font-semibold flex items-center gap-1">
                    <Droplet className="w-2.5 h-2.5 text-amber-600" />
                    <span>{t('shell.litersColon')}</span>
                  </span>
                  <span className="font-mono font-black text-amber-950 dark:text-amber-200">
                    {totals.totalSaidasLitros.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] font-medium text-amber-700">L</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 3. SALDO LÍQUIDO */}
            <div
              className={`kpi-glass-card rounded-xl p-2 sm:p-2.5 border flex flex-col justify-between ${
                totals.netVol >= 0
                  ? 'bg-blue-50/70 dark:bg-blue-950/20 border-blue-200/80 dark:border-blue-500/20 text-blue-900 dark:text-blue-200'
                  : 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-500/20 text-rose-900 dark:text-rose-200'
              }`}
            >
              <div className="flex items-center justify-between pb-1 border-b border-current/15">
                <span className="flex items-center gap-1 text-[9.5px] sm:text-[11px] font-bold truncate">
                  <TrendingUp className="w-3 h-3 shrink-0" />
                  <span>{t('shell.netBalance')}</span>
                </span>
                <span className="text-[8px] sm:text-[9px] bg-white/80 dark:bg-slate-800/80 px-1.5 py-0.2 rounded-full font-bold border border-current/20">
                  {totals.netVol > 0 ? `+${totals.netVol.toLocaleString(getActiveLocale())}` : totals.netVol.toLocaleString(getActiveLocale())}
                </span>
              </div>

              <div className="space-y-1 mt-1.5">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px]">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                    <Box className="w-2.5 h-2.5 text-blue-600" />
                    <span>{t('shell.partsBalanceColon')}</span>
                  </span>
                  <span className={`font-mono font-black ${totals.netPecas >= 0 ? 'text-blue-900 dark:text-blue-200' : 'text-rose-900 dark:text-rose-300'}`}>
                    {totals.netPecas > 0 ? `+${totals.netPecas.toLocaleString(getActiveLocale())}` : totals.netPecas.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] opacity-70 font-medium">un</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] pt-0.5 border-t border-current/10">
                  <span className="text-cyan-800 dark:text-cyan-300 font-semibold flex items-center gap-1">
                    <Droplet className="w-2.5 h-2.5 text-cyan-600" />
                    <span>{t('shell.litersBalanceColon')}</span>
                  </span>
                  <span className={`font-mono font-black ${totals.netLitros >= 0 ? 'text-blue-900 dark:text-blue-200' : 'text-rose-900 dark:text-rose-300'}`}>
                    {totals.netLitros > 0 ? `+${totals.netLitros.toLocaleString(getActiveLocale())}` : totals.netLitros.toLocaleString(getActiveLocale())}{' '}
                    <span className="text-[8px] text-cyan-700 font-medium">L</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 4. TOTAL REGISTOS */}
            <div className="kpi-glass-card bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10 rounded-xl p-2 sm:p-2.5 flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 pb-1 border-b border-slate-200/60 dark:border-slate-700/40">
                <span className="flex items-center gap-1 text-[9.5px] sm:text-[11px] font-bold truncate">
                  <Calendar className="w-3 h-3 text-slate-500 shrink-0" />
                  <span>{t('shell.totalRecords')}</span>
                </span>
                <span className="text-[8px] sm:text-[9px] bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-1.5 py-0.2 rounded-full font-bold border border-slate-200/60 dark:border-slate-600">
                  {totals.totalDiasAtivos} d
                </span>
              </div>

              <div className="space-y-1 mt-1.5">
                <div className="flex items-center justify-between text-[9px] sm:text-[10px]">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                    <Activity className="w-2.5 h-2.5 text-slate-500" />
                    <span>{t('shell.operationsColon')}</span>
                  </span>
                  <span className="font-mono font-black text-slate-900 dark:text-slate-200">
                    {totals.totalMovimentos}{' '}
                    <span className="text-[8px] font-medium text-slate-400">op.</span>
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] sm:text-[10px] pt-0.5 border-t border-slate-200/60 dark:border-slate-700/40">
                  <span className="text-slate-500 dark:text-slate-400 font-semibold flex items-center gap-1">
                    <Calendar className="w-2.5 h-2.5 text-slate-500" />
                    <span>{t('shell.activeDaysColon')}</span>
                  </span>
                  <span className="font-mono font-black text-slate-900 dark:text-slate-200">
                    {totals.totalDiasAtivos}{' '}
                    <span className="text-[8px] font-medium text-slate-400">/{totals.allActiveDaysCount}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Rodapé do Bloco de Dados */}
          <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[8px] sm:text-[10px] text-slate-500">
            <span>{t('shell.partsLubesSplitTitle')}</span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {totals.netVol >= 0 ? t('shell.positiveGlobalBalance') : t('shell.negativeGlobalBalance')}
            </span>
          </div>
        </div>

        {/* BLOCO 2 (DIREITA): GRÁFICO DE BARRAS RECHARTS */}
        <div className="w-full bg-slate-50/50 dark:bg-slate-800/20 rounded-xl sm:rounded-2xl p-2.5 sm:p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs flex flex-col justify-between">
          {/* Topo do Card de Gráfico */}
          <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-slate-700/60">
            <div className="flex items-center gap-2 min-w-0">
              <BarChart2 className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400 shrink-0" />
              <h4 className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider truncate">
                {t('shell.dailyStockFlow')}</h4>
              <p className="hidden sm:block text-[10px] text-slate-500 dark:text-slate-400 truncate font-medium">
                {t('shell.entriesVsExitsDay')}</p>
            </div>

            <span className="text-[9px] sm:text-[10px] font-bold text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-full border border-slate-200/80 dark:border-slate-700 shrink-0">
              {rangeMode === '7d' ? t('shell.days7') : rangeMode === '14d' ? t('shell.days14') : t('common.all')}
            </span>
          </div>

          {/* Gráfico Recharts com Altura Reduzida e Proporcional */}
          {displayedChartData.length > 0 ? (
            <div className="h-44 sm:h-52 w-full pt-1">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={displayedChartData}
                  margin={{ top: 6, right: 4, left: -22, bottom: 0 }}
                  barGap={2}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="dayLabel"
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tick={{ fill: '#64748b', fontSize: 9.5, fontWeight: 600 }}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={{ stroke: '#e2e8f0' }}
                    tick={{ fill: '#64748b', fontSize: 9.5 }}
                    allowDecimals={false}
                    width={24}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend
                    verticalAlign="top"
                    align="right"
                    wrapperStyle={{ paddingBottom: 4, fontSize: '9.5px' }}
                    formatter={(value) => {
                      if (value === chartConfig.entradaKey) {
                        return (
                          <span className="text-slate-700 dark:text-slate-300 font-bold mr-2 text-[10px]">
                            {chartConfig.entradaName}
                          </span>
                        );
                      }
                      return (
                        <span className="text-slate-700 dark:text-slate-300 font-bold text-[10px]">
                          {chartConfig.saidaName}
                        </span>
                      );
                    }}
                  />
                  <Bar
                    dataKey={chartConfig.entradaKey}
                    name={chartConfig.entradaKey}
                    fill={metricMode === 'litros' ? '#0891b2' : '#10b981'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey={chartConfig.saidaKey}
                    name={chartConfig.saidaKey}
                    fill={metricMode === 'litros' ? '#d97706' : '#ea580c'}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-8 text-center space-y-1 my-auto">
              <Activity className="w-5 h-5 text-slate-400 mx-auto" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('shell.noMovementsRecorded')}</p>
              <p className="text-[10px] text-slate-500 max-w-xs mx-auto">
                {t('shell.activeDaysOnlyHint')}</p>
            </div>
          )}

          {/* Rodapé do Bloco de Gráfico */}
          <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-[8px] sm:text-[10px] text-slate-500">
            <span>
              <strong className="text-emerald-600">Verde</strong> {t('shell.entriesVsParen')} <strong className="text-orange-500">{t('shell.orange')}</strong> {t('shell.exitsParen')}</span>
            <span>{totals.totalDiasAtivos} {t('shell.activeDaysLower')}</span>
          </div>
        </div>
      </div>

      {/* Rodapé Informativo do Gráfico */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-gray-100 text-[10.5px] text-slate-500">
        <span>
          💡 <strong>{t('shell.activeSeparationColon')}</strong> {t('shell.quantitiesIn')} <strong>{t('shell.litersL')}</strong> {t('shell.forLubricantsAnd')} <strong>{t('shell.partsUn')}</strong> {t('shell.forSpares')}</span>
        <span className="font-semibold text-slate-700">{t('shell.rencoPemba8900')}</span>
      </div>
    </div>
  );
});
