import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid,
} from 'recharts';
import { Activity, AlertTriangle, ChevronRight, Gauge } from 'lucide-react';
import { RdaTrackingGroup } from '../../types/rdaTracking';
import type { StageBottleneckId } from './RdaTrackingAnalytics';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';

export type RdaPhaseMttrId =
  | 'PHASE_PO'
  | 'PHASE_SUPPLIER_FIRST_WH'
  | 'PHASE_ITALY'
  | 'PHASE_MAPUTO'
  | 'PHASE_PEMBA_CLOSE';

export type MttrScopeMode = 'INCLUDING_OPEN' | 'COMPLETED_ONLY';

export interface RdaPhaseMttrMetric {
  id: RdaPhaseMttrId;
  stepNum: string;
  label: string;
  shortLabel: string;
  transitionHint: string;
  stageDrillDownId: StageBottleneckId;
  mttrDays: number;
  medianDays: number;
  p90Days: number;
  maxDays: number;
  completedCount: number;
  openCount: number;
  sampleCount: number;
  sharePct: number;
  color: string;
  textClass: string;
}

export interface RdaMttrAnalyticsResult {
  totalEvaluated: number;
  endToEndSampleCount: number;
  endToEndMttrDays: number | null;
  endToEndMedianDays: number | null;
  endToEndP90Days: number | null;
  sumOfPhaseMttrDays: number;
  bottleneckPhase: RdaPhaseMttrMetric | null;
  phases: RdaPhaseMttrMetric[];
}

function parseDateMs(val: string): number | null {
  if (!val) return null;
  const s = String(val).trim();
  const dm = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dm) {
    let year = Number(dm[3]);
    if (year < 100) year += 2000;
    const d = new Date(year, Number(dm[2]) - 1, Number(dm[1]));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  const ym = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ym) {
    const d = new Date(Number(ym[1]), Number(ym[2]) - 1, Number(ym[3]));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  return null;
}

function diffDays(startMs: number | null, endMs: number | null): number | null {
  if (startMs === null || endMs === null) return null;
  const days = Math.floor((endMs - startMs) / 86400000);
  return days >= 0 && days <= 1825 ? days : null;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const raw = lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  return Math.round(raw * 10) / 10;
}

function getLatestHub(
  italyMs: number | null,
  maputoMs: number | null,
  pembaMs: number | null
): 'PEMBA' | 'MAPUTO' | 'ITALY' | null {
  const candidates: Array<{ wh: 'PEMBA' | 'MAPUTO' | 'ITALY'; ms: number; prio: number }> = [];
  if (pembaMs !== null) candidates.push({ wh: 'PEMBA', ms: pembaMs, prio: 3 });
  if (maputoMs !== null) candidates.push({ wh: 'MAPUTO', ms: maputoMs, prio: 2 });
  if (italyMs !== null) candidates.push({ wh: 'ITALY', ms: italyMs, prio: 1 });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.ms !== a.ms ? b.ms - a.ms : b.prio - a.prio));
  return candidates[0].wh;
}

export function computePhaseMttrMetrics(
  groups: RdaTrackingGroup[],
  scopeMode: MttrScopeMode = 'INCLUDING_OPEN'
): RdaMttrAnalyticsResult {
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const includeOpen = scopeMode === 'INCLUDING_OPEN';

  const acc: Record<RdaPhaseMttrId, { completed: number[]; open: number[] }> = {
    PHASE_PO: { completed: [], open: [] },
    PHASE_SUPPLIER_FIRST_WH: { completed: [], open: [] },
    PHASE_ITALY: { completed: [], open: [] },
    PHASE_MAPUTO: { completed: [], open: [] },
    PHASE_PEMBA_CLOSE: { completed: [], open: [] },
  };

  const endToEndSamples: number[] = [];
  let totalEvaluated = 0;

  for (const g of groups) {
    const statusUpper = String(g.status || '').trim().toUpperCase();
    const isCancelled =
      statusUpper === 'CANCELED' ||
      statusUpper === 'CANCELLED' ||
      statusUpper === 'CANCELADO' ||
      statusUpper === 'CANCELADA';
    if (isCancelled) continue;

    totalEvaluated++;

    const isReceived =
      statusUpper === 'RECEIVED' ||
      statusUpper === 'RECEBIDO' ||
      statusUpper === 'RECEBIDA' ||
      statusUpper === 'RECEBIDO NO DESTINO FINAL';
    const rdaMs = parseDateMs(g.rdaDate);
    const poMs = parseDateMs(g.poDate);
    const italyMs = parseDateMs(g.entradaItaly);
    const maputoMs = parseDateMs(g.entradaMaputo);
    const pembaMs = parseDateMs(g.entradaPemba);
    const latestHub = getLatestHub(italyMs, maputoMs, pembaMs);

    const firstWhMs =
      [italyMs, maputoMs, pembaMs].filter((v): v is number => v !== null).sort((a, b) => a - b)[0] ??
      null;

    // Phase 01: RDA -> PO Issuance
    if (g.poNo || poMs !== null) {
      if (g.daysWaitingPo > 0 && g.daysWaitingPo <= 1825) {
        acc.PHASE_PO.completed.push(g.daysWaitingPo);
      } else {
        const d = diffDays(rdaMs, poMs);
        if (d !== null) acc.PHASE_PO.completed.push(d);
      }
    } else if (!isReceived) {
      const openWait =
        g.daysWaitingPo > 0 && g.daysWaitingPo <= 1825
          ? g.daysWaitingPo
          : diffDays(rdaMs, todayMs);
      if (openWait !== null) acc.PHASE_PO.open.push(openWait);
    }

    // Phase 02: PO Issuance -> First Warehouse Reception
    if (firstWhMs !== null) {
      const d = diffDays(poMs ?? rdaMs, firstWhMs);
      if (d !== null) acc.PHASE_SUPPLIER_FIRST_WH.completed.push(d);
    } else if (!isReceived && (g.poNo || poMs !== null)) {
      const d = diffDays(poMs ?? rdaMs, todayMs);
      if (d !== null) acc.PHASE_SUPPLIER_FIRST_WH.open.push(d);
    }

    // Phase 03: W.H Italy Consolidation -> Next Hub (Maputo or Pemba)
    if (italyMs !== null) {
      const nextAfterItaly = maputoMs ?? pembaMs;
      if (nextAfterItaly !== null) {
        const d = diffDays(italyMs, nextAfterItaly);
        if (d !== null) acc.PHASE_ITALY.completed.push(d);
      } else if (!isReceived && latestHub === 'ITALY') {
        const d = diffDays(italyMs, todayMs);
        if (d !== null) acc.PHASE_ITALY.open.push(d);
      }
    }

    // Phase 04: W.H Maputo Transit/Clearance -> W.H Pemba
    if (maputoMs !== null) {
      if (pembaMs !== null) {
        const d = diffDays(maputoMs, pembaMs);
        if (d !== null) acc.PHASE_MAPUTO.completed.push(d);
      } else if (!isReceived && latestHub === 'MAPUTO') {
        const d = diffDays(maputoMs, todayMs);
        if (d !== null) acc.PHASE_MAPUTO.open.push(d);
      }
    }

    // Phase 05: W.H Pemba Reception -> Final Closure (RECEIVED)
    if (pembaMs !== null) {
      if (isReceived) {
        // Turnaround from arrival or delay against forecast at final destination
        const prevRefMs = maputoMs ?? italyMs ?? poMs;
        const closeDays = g.prevVencida > 0 ? g.prevVencida : (diffDays(prevRefMs, pembaMs) ?? 0);
        if (closeDays >= 0 && closeDays <= 1825) {
          acc.PHASE_PEMBA_CLOSE.completed.push(Math.min(closeDays, 1825));
        }
      } else if (latestHub === 'PEMBA') {
        const d = diffDays(pembaMs, todayMs);
        if (d !== null) acc.PHASE_PEMBA_CLOSE.open.push(d);
      }
    }

    // End-to-End Resolution Time (RDA Date -> W.H Pemba Arrival)
    if (rdaMs !== null && pembaMs !== null) {
      const total = diffDays(rdaMs, pembaMs);
      if (total !== null) endToEndSamples.push(total);
    } else if (includeOpen && !isReceived && rdaMs !== null) {
      const elapsed = diffDays(rdaMs, todayMs);
      if (elapsed !== null) endToEndSamples.push(elapsed);
    }
  }

  const phaseConfigs: Array<{
    id: RdaPhaseMttrId;
    stepNum: string;
    label: string;
    shortLabel: string;
    transitionHint: string;
    stageDrillDownId: StageBottleneckId;
    color: string;
    textClass: string;
  }> = [
    {
      id: 'PHASE_PO',
      stepNum: '01',
      label: getActiveTranslation('rdaTracking.poIssuance'),
      shortLabel: getActiveTranslation('rdaTracking.rdaToPo'),
      transitionHint: 'Criação da RDA até emissão de PO',
      stageDrillDownId: 'WAITING_PO',
      color: '#f59e0b',
      textClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      id: 'PHASE_SUPPLIER_FIRST_WH',
      stepNum: '02',
      label: getActiveTranslation('rdaTracking.supplierToFirstPoint'),
      shortLabel: getActiveTranslation('rdaTracking.poToFirstPoint'),
      transitionHint: 'PO emitida até 1ª entrada registada',
      stageDrillDownId: 'PRE_WAREHOUSE',
      color: '#64748b',
      textClass: 'text-slate-700 dark:text-slate-300',
    },
    {
      id: 'PHASE_ITALY',
      stepNum: '03',
      label: getActiveTranslation('rdaTracking.transitWhItaly'),
      shortLabel: 'W.H Italy',
      transitionHint: getActiveTranslation('rdaTracking.mttrItalyHint'),
      stageDrillDownId: 'STUCK_ITALY',
      color: '#6366f1',
      textClass: 'text-indigo-700 dark:text-indigo-300',
    },
    {
      id: 'PHASE_MAPUTO',
      stepNum: '04',
      label: getActiveTranslation('rdaTracking.transitWhMaputo'),
      shortLabel: 'W.H Maputo',
      transitionHint: getActiveTranslation('rdaTracking.mttrMaputoHint'),
      stageDrillDownId: 'STUCK_MAPUTO',
      color: '#0ea5e9',
      textClass: 'text-sky-700 dark:text-sky-300',
    },
    {
      id: 'PHASE_PEMBA_CLOSE',
      stepNum: '05',
      label: getActiveTranslation('rdaTracking.destWhPemba'),
      shortLabel: 'W.H Pemba',
      transitionHint: 'Entrada em Pemba até conclusão RECEIVED',
      stageDrillDownId: 'AT_PEMBA_OPEN',
      color: '#10b981',
      textClass: 'text-emerald-700 dark:text-emerald-300',
    },
  ];

  const preliminary = phaseConfigs.map((cfg) => {
    const bucket = acc[cfg.id];
    const samples = includeOpen ? [...bucket.completed, ...bucket.open] : bucket.completed;
    return {
      ...cfg,
      mttrDays: mean(samples),
      medianDays: percentile(samples, 0.5),
      p90Days: percentile(samples, 0.9),
      maxDays: samples.length > 0 ? Math.max(...samples) : 0,
      completedCount: bucket.completed.length,
      openCount: bucket.open.length,
      sampleCount: samples.length,
    };
  });

  const sumOfPhaseMttrDays =
    Math.round(preliminary.reduce((sum, p) => sum + p.mttrDays, 0) * 10) / 10;

  const phases: RdaPhaseMttrMetric[] = preliminary.map((p) => ({
    ...p,
    sharePct:
      sumOfPhaseMttrDays > 0 ? Math.round((p.mttrDays / sumOfPhaseMttrDays) * 100) : 0,
  }));

  const activePhases = phases.filter((p) => p.sampleCount > 0 && p.mttrDays > 0);
  const bottleneckPhase =
    activePhases.length > 0
      ? [...activePhases].sort((a, b) => b.mttrDays - a.mttrDays)[0]
      : null;

  return {
    totalEvaluated,
    endToEndSampleCount: endToEndSamples.length,
    endToEndMttrDays: endToEndSamples.length > 0 ? mean(endToEndSamples) : null,
    endToEndMedianDays: endToEndSamples.length > 0 ? percentile(endToEndSamples, 0.5) : null,
    endToEndP90Days: endToEndSamples.length > 0 ? percentile(endToEndSamples, 0.9) : null,
    sumOfPhaseMttrDays,
    bottleneckPhase,
    phases,
  };
}

interface RdaPhaseMttrPanelProps {
  groups: RdaTrackingGroup[];
  onDrillDownStage: (stageId: StageBottleneckId) => void;
}

export const RdaPhaseMttrPanel: React.FC<RdaPhaseMttrPanelProps> = ({
  groups,
  onDrillDownStage,
}) => {
  const { t } = useLanguage();
  const [scopeMode, setScopeMode] = useState<MttrScopeMode>('INCLUDING_OPEN');
  const [comparisonMetric, setComparisonMetric] = useState<'P90' | 'MEDIAN'>('P90');

  const mttr = useMemo(
    () => computePhaseMttrMetrics(groups, scopeMode),
    [groups, scopeMode]
  );

  const chartData = useMemo(
    () =>
      mttr.phases.map((p) => ({
        id: p.id,
        stageDrillDownId: p.stageDrillDownId,
        name: p.shortLabel,
        fullLabel: p.label,
        mttrDays: p.mttrDays,
        secondaryDays: comparisonMetric === 'P90' ? p.p90Days : p.medianDays,
        medianDays: p.medianDays,
        p90Days: p.p90Days,
        maxDays: p.maxDays,
        completedCount: p.completedCount,
        openCount: p.openCount,
        sharePct: p.sharePct,
        color: p.color,
      })),
    [mttr.phases, comparisonMetric]
  );

  return (
    <section
      aria-label={t('rdaTracking.mttrByProcessPhase')}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Gauge className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{t('rdaTracking.mttrByPhaseTitle')}</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {mttr.totalEvaluated > 0 ? (
              <>
                {t('rdaTracking.endToEndMttr')}{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {mttr.endToEndMttrDays !== null ? `${mttr.endToEndMttrDays}d` : '—'}
                </strong>
                {mttr.endToEndMedianDays !== null && (
                  <> {t('rdaTracking.dotMedianP50')} {mttr.endToEndMedianDays}d · P90: {mttr.endToEndP90Days}d</>
                )}
                {mttr.bottleneckPhase && (
                  <>
                    {' '}{t('rdaTracking.dotMainBottleneck')}{' '}
                    <strong className="text-rose-600 dark:text-rose-400">
                      {mttr.bottleneckPhase.label} ({mttr.bottleneckPhase.mttrDays}d ·{' '}
                      {mttr.bottleneckPhase.sharePct}{t('rdaTracking.pctOfCycleClose')}</strong>
                  </>
                )}
              </>
            ) : (
              t('rdaTracking.notEnoughRecordsMttr')
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Scope Mode Switcher */}
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
            role="radiogroup"
            aria-label={t('rdaTracking.mttrScope')}
          >
            <button
              type="button"
              role="radio"
              aria-checked={scopeMode === 'INCLUDING_OPEN'}
              onClick={() => setScopeMode('INCLUDING_OPEN')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap min-h-[30px] ${
                scopeMode === 'INCLUDING_OPEN'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('rdaTracking.completedAndInProgress')}</button>
            <button
              type="button"
              role="radio"
              aria-checked={scopeMode === 'COMPLETED_ONLY'}
              onClick={() => setScopeMode('COMPLETED_ONLY')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap min-h-[30px] ${
                scopeMode === 'COMPLETED_ONLY'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('rdaTracking.completedOnly')}</button>
          </div>

          {/* Comparison Metric Switcher */}
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
            role="radiogroup"
            aria-label={t('rdaTracking.secondaryCompMetric')}
          >
            <button
              type="button"
              role="radio"
              aria-checked={comparisonMetric === 'P90'}
              onClick={() => setComparisonMetric('P90')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap min-h-[30px] ${
                comparisonMetric === 'P90'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('rdaTracking.mttrVsP90')}</button>
            <button
              type="button"
              role="radio"
              aria-checked={comparisonMetric === 'MEDIAN'}
              onClick={() => setComparisonMetric('MEDIAN')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap min-h-[30px] ${
                comparisonMetric === 'MEDIAN'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {t('rdaTracking.mttrVsMedian')}</button>
          </div>
        </div>
      </div>

      {mttr.totalEvaluated === 0 || mttr.sumOfPhaseMttrDays === 0 ? (
        <div className="p-8 text-center space-y-2">
          <Activity className="w-8 h-8 text-slate-400 mx-auto" />
          <div className="text-xs font-bold text-slate-900 dark:text-white">
            {t('rdaTracking.notEnoughTransitions')}</div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {t('rdaTracking.mttrEmptyHint')}</p>
        </div>
      ) : (
        <>
          {/* Proportional Phase Contribution Bar */}
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                {t('rdaTracking.phaseWeightInCycle')}{mttr.sumOfPhaseMttrDays}{t('rdaTracking.dAccumulated')}</span>
              <span className="text-slate-400 hidden sm:inline">
                {t('rdaTracking.clickPhaseToInspect')}</span>
            </div>

            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              {mttr.phases
                .filter((p) => p.sharePct > 0)
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onDrillDownStage(p.stageDrillDownId)}
                    style={{ width: `${Math.max(2, p.sharePct)}%`, backgroundColor: p.color }}
                    title={`${p.label}: MTTR ${p.mttrDays}d (${p.sharePct}%)`}
                    className="h-full hover:opacity-85 transition-opacity cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-500"
                    aria-label={`${p.label}: ${p.mttrDays} dias (${p.sharePct}%)`}
                  />
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {mttr.phases.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onDrillDownStage(p.stageDrillDownId)}
                  className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <span
                    className="w-2 h-2 rounded-xs shrink-0"
                    style={{ backgroundColor: p.color }}
                    aria-hidden="true"
                  />
                  <span className="font-medium">{p.shortLabel}</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                    {p.mttrDays}d ({p.sharePct}%)
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Two-Column Body: Grouped MTTR Bar Chart + High-Density Phase Table */}
          <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-100 dark:divide-slate-800">
            {/* Left: Interactive Recharts MTTR vs P90/Median Bar Chart */}
            <div className="xl:col-span-7 p-5">
              <div className="w-full h-[235px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 16, left: -10, bottom: 0 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="rgba(148,163,184,0.2)"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#94a3b8' }}
                      axisLine={false}
                      tickLine={false}
                      unit="d"
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                      contentStyle={{
                        backgroundColor: '#0f172a',
                        border: '1px solid #1e293b',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#f8fafc',
                      }}
                      formatter={(value: any, name: any, props: any) => {
                        const row = props?.payload;
                        if (name === 'mttrDays') {
                          return [
                            `${value} dias (${row?.sharePct ?? 0}% do ciclo · ${row?.completedCount ?? 0} concl. / ${row?.openCount ?? 0} em curso)`,
                            'MTTR (Média)',
                          ];
                        }
                        return [
                          `${value} ${t('common.days')} (${t('rdaTracking.maxLower')} ${row?.maxDays ?? 0}d)`,
                          comparisonMetric === 'P90' ? 'P90' : t('rdaTracking.medianP50'),
                        ];
                      }}
                    />
                    <Bar
                      dataKey="mttrDays"
                      name="mttrDays"
                      radius={[6, 6, 0, 0]}
                      barSize={26}
                      className="cursor-pointer"
                      onClick={(entry: any) => {
                        if (entry?.stageDrillDownId) {
                          onDrillDownStage(entry.stageDrillDownId as StageBottleneckId);
                        }
                      }}
                    >
                      {chartData.map((entry) => (
                        <Cell key={entry.id} fill={entry.color} />
                      ))}
                    </Bar>
                    <Bar
                      dataKey="secondaryDays"
                      name="secondaryDays"
                      fill="#94a3b8"
                      fillOpacity={0.35}
                      radius={[6, 6, 0, 0]}
                      barSize={14}
                      className="cursor-pointer"
                      onClick={(entry: any) => {
                        if (entry?.stageDrillDownId) {
                          onDrillDownStage(entry.stageDrillDownId as StageBottleneckId);
                        }
                      }}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                <span>{t('rdaTracking.mainBarMttr')}</span>
                <span>
                  {t('rdaTracking.secondaryBar')}{' '}
                  {comparisonMetric === 'P90' ? t('rdaTracking.p90Desc') : t('rdaTracking.medianP50')}
                </span>
              </div>
            </div>

            {/* Right: High-Density Phase MTTR Breakdown Table */}
            <div className="xl:col-span-5 divide-y divide-slate-100 dark:divide-slate-800/80">
              {mttr.phases.map((phase) => {
                const isBottleneck = mttr.bottleneckPhase?.id === phase.id;
                return (
                  <button
                    key={phase.id}
                    type="button"
                    onClick={() => onDrillDownStage(phase.stageDrillDownId)}
                    className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer flex items-center justify-between gap-3 text-xs group ${
                      isBottleneck
                        ? 'bg-rose-50/40 dark:bg-rose-950/15 hover:bg-rose-50/75 dark:hover:bg-rose-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`font-bold ${phase.textClass}`}>
                          {phase.stepNum}. {phase.label}
                        </span>
                        {isBottleneck && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>{t('rdaTracking.bottleneck')}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                        {phase.completedCount} {t('rdaTracking.conclDot')} {phase.openCount} {t('rdaTracking.inProgressP50')}{' '}
                        {phase.medianDays}d · P90 {phase.p90Days}d
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                      <div className="text-right">
                        <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {phase.sampleCount > 0 ? `${phase.mttrDays}d` : '—'}
                        </div>
                        <div className="text-[11px] text-slate-400">{phase.sharePct}{t('rdaTracking.pctCycle')}</div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
};
