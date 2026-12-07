import React, { useEffect, useMemo, useState } from 'react';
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
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Clock,
  Package,
  TrendingUp,
  Warehouse,
  CheckCircle2,
  Hourglass,
  Building2,
  FolderKanban,
  Layers,
  Truck,
} from 'lucide-react';
import { RdaTrackingGroup } from '../../types/rdaTracking';
import { RdaPhaseMttrPanel } from './RdaPhaseMttrPanel';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';

export type WarehouseSectorId =
  | 'TRANSIT_ITALY'
  | 'TRANSIT_MAPUTO'
  | 'PRE_TRANSIT'
  | 'DEST_PEMBA';

export type WarehouseHubFilter = 'ALL' | 'ITALY' | 'MAPUTO' | 'PEMBA';

export type SectorWarningMode = 'FIXED_5' | 'FIXED_10' | 'FIXED_15' | 'SECTOR_SLA' | 'SECTOR_AVG';

export interface SectorRdaEntry {
  group: RdaTrackingGroup;
  sectorId: WarehouseSectorId;
  sectorLabel: string;
  daysInSector: number;
  sinceDate: string;
  exceedsSla: boolean;
  isActiveInSector: boolean;
}

export interface SectorStagnationAlert {
  entry: SectorRdaEntry;
  thresholdDays: number;
  excessDays: number;
  severity: 'CRITICAL' | 'WARNING';
}

export interface WarehouseSectorMetric {
  id: WarehouseSectorId;
  stepNum: string;
  label: string;
  scopeHint: string;
  activeCount: number;
  historicalSampleCount: number;
  avgDays: number;
  medianDays: number;
  maxDays: number;
  slaTargetDays: number;
  withinSlaPct: number;
  overSlaCount: number;
  basis: 'ACTIVE' | 'HISTORICAL' | 'EMPTY';
  color: string;
  textClass: string;
  items: SectorRdaEntry[];
}

export interface WarehouseSectorAnalyticsResult {
  totalAnalyzed: number;
  overallAvgDays: number;
  slowestSector: WarehouseSectorMetric | null;
  sectors: WarehouseSectorMetric[];
}

export type StageBottleneckId =
  | 'WAITING_PO'
  | 'PRE_WAREHOUSE'
  | 'STUCK_ITALY'
  | 'STUCK_MAPUTO'
  | 'AT_PEMBA_OPEN';

export interface StageMetric {
  id: StageBottleneckId;
  label: string;
  shortLabel: string;
  description: string;
  activeCount: number;
  avgDwellDays: number;
  maxDwellDays: number;
  historicalSampleCount: number;
  historicalAvgDays: number;
  color: string;
  textClass: string;
  bgClass: string;
}

export interface StuckRdaItem {
  group: RdaTrackingGroup;
  stageId: StageBottleneckId;
  stageLabel: string;
  daysStuck: number;
  sinceDate: string;
  severity: 'CRITICAL' | 'WARNING' | 'NORMAL';
}

export interface EntityDelaySummary {
  name: string;
  activeCount: number;
  overdueCount: number;
  avgDays: number;
  maxDays: number;
}

export interface TrackingAnalyticsResult {
  totalInScope: number;
  activeInTransitCount: number;
  inTransitItemsCount: number;
  deliveredPembaCount: number;
  overdueCount: number;
  highWaitingPoCount: number;
  avgLeadTimeToPemba: number | null;
  avgCurrentStagnation: number;
  primaryBottleneck: StageMetric | null;
  stages: StageMetric[];
  stuckItems: StuckRdaItem[];
  topSuppliers: EntityDelaySummary[];
  topProjects: EntityDelaySummary[];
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

function isReceivedStatus(status: string): boolean {
  const s = String(status || '').trim().toUpperCase();
  return (
    s === 'RECEIVED' ||
    s === 'RECEBIDO' ||
    s === 'RECEBIDA' ||
    s === 'RECEBIDO NO DESTINO FINAL'
  );
}

function isClosedStatus(status: string): boolean {
  const s = String(status || '').trim().toUpperCase();
  return (
    isReceivedStatus(s) ||
    s === 'CANCELED' ||
    s === 'CANCELLED' ||
    s === 'CANCELADO' ||
    s === 'CANCELADA'
  );
}

function getLatestLocation(group: RdaTrackingGroup): {
  warehouse: 'PEMBA' | 'MAPUTO' | 'ITALY' | null;
  ms: number | null;
  dateStr: string;
} {
  const candidates: Array<{
    warehouse: 'PEMBA' | 'MAPUTO' | 'ITALY';
    ms: number;
    dateStr: string;
    priority: number;
  }> = [];
  const p = parseDateMs(group.entradaPemba);
  if (p !== null) candidates.push({ warehouse: 'PEMBA', ms: p, dateStr: group.entradaPemba, priority: 3 });
  const m = parseDateMs(group.entradaMaputo);
  if (m !== null) candidates.push({ warehouse: 'MAPUTO', ms: m, dateStr: group.entradaMaputo, priority: 2 });
  const i = parseDateMs(group.entradaItaly);
  if (i !== null) candidates.push({ warehouse: 'ITALY', ms: i, dateStr: group.entradaItaly, priority: 1 });

  if (candidates.length === 0) return { warehouse: null, ms: null, dateStr: '' };
  candidates.sort((a, b) => (b.ms !== a.ms ? b.ms - a.ms : b.priority - a.priority));
  return { warehouse: candidates[0].warehouse, ms: candidates[0].ms, dateStr: candidates[0].dateStr };
}

export function computeTrackingAnalytics(groups: RdaTrackingGroup[]): TrackingAnalyticsResult {
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const stageAcc: Record<
    StageBottleneckId,
    {
      activeDwells: number[];
      historicalDurations: number[];
    }
  > = {
    WAITING_PO: { activeDwells: [], historicalDurations: [] },
    PRE_WAREHOUSE: { activeDwells: [], historicalDurations: [] },
    STUCK_ITALY: { activeDwells: [], historicalDurations: [] },
    STUCK_MAPUTO: { activeDwells: [], historicalDurations: [] },
    AT_PEMBA_OPEN: { activeDwells: [], historicalDurations: [] },
  };

  const leadTimesToPemba: number[] = [];
  const stuckItems: StuckRdaItem[] = [];

  const supplierAcc = new Map<string, { days: number[]; overdue: number; active: number }>();
  const projectAcc = new Map<string, { days: number[]; overdue: number; active: number }>();

  let deliveredPembaCount = 0;
  let overdueCount = 0;
  let highWaitingPoCount = 0;
  let activeInTransitCount = 0;
  let inTransitItemsCount = 0;

  for (const g of groups) {
    const statusUpper = String(g.status || '').trim().toUpperCase();
    const isCancelled =
      statusUpper === 'CANCELED' ||
      statusUpper === 'CANCELLED' ||
      statusUpper === 'CANCELADO' ||
      statusUpper === 'CANCELADA';
    const isReceived = isReceivedStatus(statusUpper);
    if (!isCancelled) {
      if (Array.isArray(g.items) && g.items.length > 0) {
        inTransitItemsCount += g.items.filter((it) => !isClosedStatus(it.status)).length;
      } else if (!isReceived) {
        inTransitItemsCount += g.itemCount || 1;
      }
    }
    const rdaMs = parseDateMs(g.rdaDate);
    const poMs = parseDateMs(g.poDate);
    const italyMs = parseDateMs(g.entradaItaly);
    const maputoMs = parseDateMs(g.entradaMaputo);
    const pembaMs = parseDateMs(g.entradaPemba);
    const latest = getLatestLocation(g);

    if (isReceived || pembaMs !== null) {
      deliveredPembaCount++;
    }
    if (g.isOverdue) overdueCount++;
    if (g.isHighWaitingPo) highWaitingPoCount++;

    // Historical completed transitions (helps reveal structural bottlenecks even when items move on)
    if (g.daysWaitingPo > 0 && g.daysWaitingPo <= 1825) {
      stageAcc.WAITING_PO.historicalDurations.push(g.daysWaitingPo);
    } else if (rdaMs !== null && poMs !== null) {
      const d = diffDays(rdaMs, poMs);
      if (d !== null) stageAcc.WAITING_PO.historicalDurations.push(d);
    }

    const firstWhMs =
      [italyMs, maputoMs, pembaMs].filter((v): v is number => v !== null).sort((a, b) => a - b)[0] ??
      null;
    if (poMs !== null && firstWhMs !== null) {
      const d = diffDays(poMs, firstWhMs);
      if (d !== null) stageAcc.PRE_WAREHOUSE.historicalDurations.push(d);
    }

    if (italyMs !== null) {
      const nextAfterItaly = maputoMs ?? pembaMs;
      if (nextAfterItaly !== null) {
        const d = diffDays(italyMs, nextAfterItaly);
        if (d !== null) stageAcc.STUCK_ITALY.historicalDurations.push(d);
      }
    }

    if (maputoMs !== null && pembaMs !== null) {
      const d = diffDays(maputoMs, pembaMs);
      if (d !== null) stageAcc.STUCK_MAPUTO.historicalDurations.push(d);
    }

    if (rdaMs !== null && pembaMs !== null) {
      const totalLead = diffDays(rdaMs, pembaMs);
      if (totalLead !== null) leadTimesToPemba.push(totalLead);
    }

    // Active / Non-Closed RDAs: determine exact current stagnation stage & days stopped there
    if (!isClosedStatus(g.status) && !isCancelled) {
      activeInTransitCount++;
      let stageId: StageBottleneckId;
      let stageLabel: string;
      let daysStuck = 0;
      let sinceDate = '';

      if (latest.warehouse === 'PEMBA' && pembaMs !== null) {
        stageId = 'AT_PEMBA_OPEN';
        stageLabel = 'W.H Pemba (por fechar)';
        daysStuck = diffDays(pembaMs, todayMs) ?? 0;
        sinceDate = g.entradaPemba;
      } else if (latest.warehouse === 'MAPUTO' && maputoMs !== null) {
        stageId = 'STUCK_MAPUTO';
        stageLabel = 'Em trânsito · W.H Maputo';
        daysStuck = diffDays(maputoMs, todayMs) ?? 0;
        sinceDate = g.entradaMaputo;
      } else if (latest.warehouse === 'ITALY' && italyMs !== null) {
        stageId = 'STUCK_ITALY';
        stageLabel = 'Em trânsito · W.H Italy';
        daysStuck = diffDays(italyMs, todayMs) ?? 0;
        sinceDate = g.entradaItaly;
      } else if (g.poNo || poMs !== null) {
        stageId = 'PRE_WAREHOUSE';
        stageLabel = 'Trânsito / Sem Entrada W.H';
        daysStuck = diffDays(poMs ?? rdaMs, todayMs) ?? g.daysWaitingPo ?? 0;
        sinceDate = g.poDate || g.rdaDate;
      } else {
        stageId = 'WAITING_PO';
        stageLabel = 'A aguardar emissão de PO';
        daysStuck =
          g.daysWaitingPo > 0
            ? g.daysWaitingPo
            : (diffDays(rdaMs, todayMs) ?? 0);
        sinceDate = g.rdaDate;
      }

      stageAcc[stageId].activeDwells.push(daysStuck);
      const severity: 'CRITICAL' | 'WARNING' | 'NORMAL' =
        g.isOverdue || daysStuck >= 30
          ? 'CRITICAL'
          : g.isHighWaitingPo || daysStuck >= 14
            ? 'WARNING'
            : 'NORMAL';

      stuckItems.push({
        group: g,
        stageId,
        stageLabel,
        daysStuck,
        sinceDate,
        severity,
      });

      const supName = g.supplierAprov?.trim() || 'Sem fornecedor';
      const supEntry = supplierAcc.get(supName) || { days: [], overdue: 0, active: 0 };
      supEntry.active++;
      supEntry.days.push(daysStuck);
      if (g.isOverdue) supEntry.overdue++;
      supplierAcc.set(supName, supEntry);

      const projName = g.project?.trim() || 'Sem projeto';
      const projEntry = projectAcc.get(projName) || { days: [], overdue: 0, active: 0 };
      projEntry.active++;
      projEntry.days.push(daysStuck);
      if (g.isOverdue) projEntry.overdue++;
      projectAcc.set(projName, projEntry);
    }
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const maxVal = (arr: number[]) => (arr.length === 0 ? 0 : Math.max(...arr));

  const stageConfigs: Array<{
    id: StageBottleneckId;
    label: string;
    shortLabel: string;
    description: string;
    color: string;
    textClass: string;
    bgClass: string;
  }> = [
    {
      id: 'WAITING_PO',
      label: getActiveTranslation('rdaTracking.waitingPo'),
      shortLabel: getActiveTranslation('rdaTracking.poWait'),
      description: getActiveTranslation('rdaTracking.rdasWithoutPoDesc'),
      color: '#f59e0b',
      textClass: 'text-amber-700 dark:text-amber-400',
      bgClass: 'bg-amber-500/12',
    },
    {
      id: 'PRE_WAREHOUSE',
      label: getActiveTranslation('rdaTracking.supplierNoEntry'),
      shortLabel: getActiveTranslation('rdaTracking.noEntryShort'),
      description: getActiveTranslation('rdaTracking.poIssuedNoWarehouse'),
      color: '#64748b',
      textClass: 'text-slate-700 dark:text-slate-300',
      bgClass: 'bg-slate-500/12',
    },
    {
      id: 'STUCK_ITALY',
      label: getActiveTranslation('rdaTracking.whItalyTransit'),
      shortLabel: 'W.H Italy',
      description: getActiveTranslation('rdaTracking.transitPointItalyDesc'),
      color: '#6366f1',
      textClass: 'text-indigo-700 dark:text-indigo-300',
      bgClass: 'bg-indigo-500/12',
    },
    {
      id: 'STUCK_MAPUTO',
      label: getActiveTranslation('rdaTracking.whMaputoTransit'),
      shortLabel: 'W.H Maputo',
      description: getActiveTranslation('rdaTracking.transitPointMaputoDesc'),
      color: '#0ea5e9',
      textClass: 'text-sky-700 dark:text-sky-300',
      bgClass: 'bg-sky-500/12',
    },
    {
      id: 'AT_PEMBA_OPEN',
      label: getActiveTranslation('rdaTracking.whPembaFinalDest'),
      shortLabel: 'W.H Pemba',
      description: getActiveTranslation('rdaTracking.inPembaNoReceivedYet'),
      color: '#10b981',
      textClass: 'text-emerald-700 dark:text-emerald-300',
      bgClass: 'bg-emerald-500/12',
    },
  ];

  const stages: StageMetric[] = stageConfigs.map((cfg) => {
    const acc = stageAcc[cfg.id];
    const activeAvg = avg(acc.activeDwells);
    const histAvg = avg(acc.historicalDurations);
    return {
      ...cfg,
      activeCount: acc.activeDwells.length,
      avgDwellDays: activeAvg,
      maxDwellDays: maxVal(acc.activeDwells),
      historicalSampleCount: acc.historicalDurations.length,
      historicalAvgDays: histAvg > 0 ? histAvg : activeAvg,
    };
  });

  // Identify primary pre-destination bottleneck (excludes Pemba if already arrived, unless all are there)
  const preDestStages = stages.filter((s) => s.id !== 'AT_PEMBA_OPEN' && s.activeCount > 0);
  const candidateStages = preDestStages.length > 0 ? preDestStages : stages.filter((s) => s.activeCount > 0);
  const primaryBottleneck =
    candidateStages.length > 0
      ? [...candidateStages].sort((a, b) => {
          // Prioritize weighted impact: avg days * log2(count + 1)
          const scoreA = a.avgDwellDays * Math.log2(a.activeCount + 1);
          const scoreB = b.avgDwellDays * Math.log2(b.activeCount + 1);
          return scoreB - scoreA;
        })[0]
      : null;

  stuckItems.sort((a, b) => {
    if (b.daysStuck !== a.daysStuck) return b.daysStuck - a.daysStuck;
    return b.group.prevVencida - a.group.prevVencida;
  });

  const toEntitySummary = (map: Map<string, { days: number[]; overdue: number; active: number }>) =>
    Array.from(map.entries())
      .map(([name, stats]) => ({
        name,
        activeCount: stats.active,
        overdueCount: stats.overdue,
        avgDays: avg(stats.days),
        maxDays: maxVal(stats.days),
      }))
      .sort((a, b) => {
        if (b.overdueCount !== a.overdueCount) return b.overdueCount - a.overdueCount;
        if (b.avgDays !== a.avgDays) return b.avgDays - a.avgDays;
        return b.activeCount - a.activeCount;
      })
      .slice(0, 6);

  return {
    totalInScope: groups.length,
    activeInTransitCount,
    inTransitItemsCount,
    deliveredPembaCount,
    overdueCount,
    highWaitingPoCount,
    avgLeadTimeToPemba: leadTimesToPemba.length > 0 ? avg(leadTimesToPemba) : null,
    avgCurrentStagnation: avg(stuckItems.map((s) => s.daysStuck)),
    primaryBottleneck,
    stages,
    stuckItems,
    topSuppliers: toEntitySummary(supplierAcc),
    topProjects: toEntitySummary(projectAcc),
  };
}

// ============================================================================
// TRANSIT CHECKPOINT & DESTINATION DWELL-TIME ENGINE
// (W.H Italy [Trânsito] · W.H Maputo [Trânsito] · Sem Entrada · W.H Pemba [Destino Final])
// ============================================================================

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw = sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.round(raw * 10) / 10;
}

export function computeWarehouseSectorMetrics(
  groups: RdaTrackingGroup[],
  hubFilter: WarehouseHubFilter = 'ALL'
): WarehouseSectorAnalyticsResult {
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const sectorConfigs: Array<{
    id: WarehouseSectorId;
    stepNum: string;
    label: string;
    scopeHint: string;
    slaTargetDays: number;
    color: string;
    textClass: string;
  }> = [
    {
      id: 'TRANSIT_ITALY',
      stepNum: '01',
      label: 'W.H Italy',
      scopeHint: getActiveTranslation('rdaTracking.scopeHintItaly'),
      slaTargetDays: 5,
      color: '#6366f1',
      textClass: 'text-indigo-700 dark:text-indigo-300',
    },
    {
      id: 'TRANSIT_MAPUTO',
      stepNum: '02',
      label: 'W.H Maputo',
      scopeHint: getActiveTranslation('rdaTracking.scopeHintMaputo'),
      slaTargetDays: 8,
      color: '#0ea5e9',
      textClass: 'text-sky-700 dark:text-sky-300',
    },
    {
      id: 'PRE_TRANSIT',
      stepNum: '03',
      label: getActiveTranslation('rdaTracking.noWhEntry'),
      scopeHint: getActiveTranslation('rdaTracking.transitPoint'),
      slaTargetDays: 10,
      color: '#f59e0b',
      textClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      id: 'DEST_PEMBA',
      stepNum: '04',
      label: 'W.H Pemba',
      scopeHint: getActiveTranslation('rdaTracking.finalDestination'),
      slaTargetDays: 7,
      color: '#10b981',
      textClass: 'text-emerald-700 dark:text-emerald-300',
    },
  ];

  const slaById: Record<WarehouseSectorId, number> = {
    TRANSIT_ITALY: 5,
    TRANSIT_MAPUTO: 8,
    PRE_TRANSIT: 10,
    DEST_PEMBA: 7,
  };

  const acc: Record<
    WarehouseSectorId,
    {
      activeDwells: number[];
      historicalDwells: number[];
      items: SectorRdaEntry[];
    }
  > = {
    TRANSIT_ITALY: { activeDwells: [], historicalDwells: [], items: [] },
    TRANSIT_MAPUTO: { activeDwells: [], historicalDwells: [], items: [] },
    PRE_TRANSIT: { activeDwells: [], historicalDwells: [], items: [] },
    DEST_PEMBA: { activeDwells: [], historicalDwells: [], items: [] },
  };

  let totalAnalyzed = 0;

  for (const g of groups) {
    const statusUpper = String(g.status || '').trim().toUpperCase();
    const isCancelled =
      statusUpper === 'CANCELED' ||
      statusUpper === 'CANCELLED' ||
      statusUpper === 'CANCELADO' ||
      statusUpper === 'CANCELADA';
    if (isCancelled) continue;

    const rdaMs = parseDateMs(g.rdaDate);
    const poMs = parseDateMs(g.poDate);
    const italyMs = parseDateMs(g.entradaItaly);
    const maputoMs = parseDateMs(g.entradaMaputo);
    const pembaMs = parseDateMs(g.entradaPemba);
    const latest = getLatestLocation(g);

    if (hubFilter === 'ITALY' && italyMs === null) continue;
    if (hubFilter === 'MAPUTO' && maputoMs === null) continue;
    if (hubFilter === 'PEMBA' && pembaMs === null) continue;

    totalAnalyzed++;

    const isReceived = isReceivedStatus(statusUpper);

    // Collect historical completed-leg transit durations for Italy & Maputo checkpoints
    if (italyMs !== null) {
      const nextAfterItaly = maputoMs ?? pembaMs;
      if (nextAfterItaly !== null) {
        const d = diffDays(italyMs, nextAfterItaly);
        if (d !== null) acc.TRANSIT_ITALY.historicalDwells.push(d);
      }
    }
    if (maputoMs !== null && pembaMs !== null) {
      const d = diffDays(maputoMs, pembaMs);
      if (d !== null) acc.TRANSIT_MAPUTO.historicalDwells.push(d);
    }
    if (g.daysWaitingPo > 0 && g.daysWaitingPo <= 1825 && (poMs !== null || latest.ms !== null)) {
      acc.PRE_TRANSIT.historicalDwells.push(g.daysWaitingPo);
    } else if (rdaMs !== null && poMs !== null) {
      const d = diffDays(rdaMs, poMs);
      if (d !== null) acc.PRE_TRANSIT.historicalDwells.push(d);
    }

    // Assign each RDA strictly by its current physical transit checkpoint or final destination
    let sectorId: WarehouseSectorId;
    let daysInSector = 0;
    let sinceDate = '';

    if (isReceived || (latest.warehouse === 'PEMBA' && pembaMs !== null)) {
      sectorId = 'DEST_PEMBA';
      if (!isReceived && pembaMs !== null) {
        daysInSector = diffDays(pembaMs, todayMs) ?? 0;
        sinceDate = g.entradaPemba;
      } else {
        const prevHubMs = maputoMs ?? italyMs ?? poMs ?? rdaMs;
        const turnaround =
          pembaMs !== null && prevHubMs !== null ? diffDays(prevHubMs, pembaMs) : null;
        daysInSector = turnaround ?? (g.prevVencida > 0 ? g.prevVencida : 0);
        sinceDate = g.entradaPemba || g.entradaMaputo || g.rdaDate;
        if (turnaround !== null) {
          acc.DEST_PEMBA.historicalDwells.push(turnaround);
        }
      }
    } else if (latest.warehouse === 'MAPUTO' && maputoMs !== null) {
      sectorId = 'TRANSIT_MAPUTO';
      daysInSector = diffDays(maputoMs, todayMs) ?? 0;
      sinceDate = g.entradaMaputo;
    } else if (latest.warehouse === 'ITALY' && italyMs !== null) {
      sectorId = 'TRANSIT_ITALY';
      daysInSector = diffDays(italyMs, todayMs) ?? 0;
      sinceDate = g.entradaItaly;
    } else {
      sectorId = 'PRE_TRANSIT';
      if (!g.poNo && poMs === null && g.daysWaitingPo > 0) {
        daysInSector = g.daysWaitingPo;
      } else {
        daysInSector = diffDays(poMs ?? rdaMs, todayMs) ?? g.daysWaitingPo ?? 0;
      }
      sinceDate = g.poDate || g.rdaDate;
    }

    const sectorLabelMap: Record<WarehouseSectorId, string> = {
      TRANSIT_ITALY: 'W.H Italy (Trânsito)',
      TRANSIT_MAPUTO: 'W.H Maputo (Trânsito)',
      PRE_TRANSIT: 'Sem Entrada W.H',
      DEST_PEMBA: 'W.H Pemba (Destino)',
    };

    acc[sectorId].activeDwells.push(daysInSector);
    acc[sectorId].items.push({
      group: g,
      sectorId,
      sectorLabel: sectorLabelMap[sectorId],
      daysInSector,
      sinceDate,
      exceedsSla: daysInSector > slaById[sectorId],
      isActiveInSector: !isReceived,
    });
  }

  const avg = (arr: number[]) =>
    arr.length === 0 ? 0 : Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10;

  const sectors: WarehouseSectorMetric[] = sectorConfigs.map((cfg) => {
    const bucket = acc[cfg.id];
    bucket.items.sort((a, b) => {
      if (b.daysInSector !== a.daysInSector) return b.daysInSector - a.daysInSector;
      return b.group.prevVencida - a.group.prevVencida;
    });

    const hasActive = bucket.activeDwells.length > 0;
    const hasHist = bucket.historicalDwells.length > 0;
    const sample = hasActive ? bucket.activeDwells : bucket.historicalDwells;
    const basis: 'ACTIVE' | 'HISTORICAL' | 'EMPTY' = hasActive
      ? 'ACTIVE'
      : hasHist
        ? 'HISTORICAL'
        : 'EMPTY';

    const overSlaCount = sample.filter((d) => d > cfg.slaTargetDays).length;
    const withinSlaPct =
      sample.length > 0
        ? Math.round(((sample.length - overSlaCount) / sample.length) * 100)
        : 100;

    return {
      ...cfg,
      activeCount: bucket.activeDwells.length,
      historicalSampleCount: bucket.historicalDwells.length,
      avgDays: avg(sample),
      medianDays: computeMedian(sample),
      maxDays: sample.length > 0 ? Math.max(...sample) : 0,
      withinSlaPct,
      overSlaCount,
      basis,
      items: bucket.items,
    };
  });

  const nonEmptySectors = sectors.filter((s) => s.basis !== 'EMPTY');
  const allActiveValues = sectors.flatMap((s) => s.items.map((i) => i.daysInSector));
  const slowestSector =
    nonEmptySectors.length > 0
      ? [...nonEmptySectors].sort((a, b) => b.avgDays - a.avgDays)[0]
      : null;

  return {
    totalAnalyzed,
    overallAvgDays: avg(allActiveValues),
    slowestSector,
    sectors,
  };
}

// ============================================================================
// DYNAMIC KPI & BOTTLENECK DASHBOARD PANEL
// ============================================================================

interface RdaTrackingDashboardPanelProps {
  analytics: TrackingAnalyticsResult;
  groups: RdaTrackingGroup[];
  onDrillDownStage: (stageId: StageBottleneckId) => void;
  onDrillDownOverdue: () => void;
  onFilterSupplier: (supplier: string) => void;
  onFilterProject: (project: string) => void;
  onOpenRda: (group: RdaTrackingGroup) => void;
  onOpenBottlenecksTab: () => void;
  onOpenInTransitTab?: () => void;
}

export const RdaTrackingDashboardPanel: React.FC<RdaTrackingDashboardPanelProps> = ({
  analytics,
  groups,
  onDrillDownStage,
  onDrillDownOverdue,
  onFilterSupplier,
  onFilterProject,
  onOpenRda,
  onOpenBottlenecksTab,
  onOpenInTransitTab,
}) => {
  const { t } = useLanguage();
  const [chartMetric, setChartMetric] = useState<'AVG_DAYS' | 'ACTIVE_COUNT'>('AVG_DAYS');
  const [sectorHubFilter, setSectorHubFilter] = useState<WarehouseHubFilter>('ALL');
  const [selectedSectorId, setSelectedSectorId] = useState<WarehouseSectorId | null>(null);
  const [warningMode, setWarningMode] = useState<SectorWarningMode>('FIXED_5');
  const [showAllSectorAlerts, setShowAllSectorAlerts] = useState<boolean>(false);

  const sectorAnalytics = useMemo(
    () => computeWarehouseSectorMetrics(groups, sectorHubFilter),
    [groups, sectorHubFilter]
  );

  // Automatic stagnation warning computation across all warehouse sectors
  const getSectorWarningThreshold = (sector: WarehouseSectorMetric): number => {
    if (warningMode === 'FIXED_5') return 5;
    if (warningMode === 'FIXED_10') return 10;
    if (warningMode === 'FIXED_15') return 15;
    if (warningMode === 'SECTOR_AVG') return sector.avgDays > 0 ? sector.avgDays : sector.slaTargetDays;
    return sector.slaTargetDays;
  };

  const warningModeLabel =
    warningMode === 'FIXED_5'
      ? '5 dias'
      : warningMode === 'FIXED_10'
        ? '10 dias'
        : warningMode === 'FIXED_15'
          ? '15 dias'
          : warningMode === 'SECTOR_AVG'
            ? 'a média do ponto'
            : 'a meta de referência';

  const sectorStagnationAlerts = useMemo<SectorStagnationAlert[]>(() => {
    const alerts: SectorStagnationAlert[] = [];
    for (const sector of sectorAnalytics.sectors) {
      const threshold =
        warningMode === 'FIXED_5'
          ? 5
          : warningMode === 'FIXED_10'
            ? 10
            : warningMode === 'FIXED_15'
              ? 15
              : warningMode === 'SECTOR_AVG'
                ? sector.avgDays > 0
                  ? sector.avgDays
                  : sector.slaTargetDays
                : sector.slaTargetDays;

      for (const entry of sector.items) {
        if (!entry.isActiveInSector) continue;
        if (entry.daysInSector > threshold) {
          const excessDays = Math.round((entry.daysInSector - threshold) * 10) / 10;
          const severity: 'CRITICAL' | 'WARNING' =
            entry.group.isOverdue || entry.daysInSector >= Math.max(threshold * 2, threshold + 10)
              ? 'CRITICAL'
              : 'WARNING';
          alerts.push({
            entry,
            thresholdDays: threshold,
            excessDays,
            severity,
          });
        }
      }
    }
    return alerts.sort((a, b) => {
      if (b.excessDays !== a.excessDays) return b.excessDays - a.excessDays;
      return b.entry.daysInSector - a.entry.daysInSector;
    });
  }, [sectorAnalytics.sectors, warningMode]);

  const alertCountBySector = useMemo(() => {
    const map: Record<WarehouseSectorId, number> = {
      TRANSIT_ITALY: 0,
      TRANSIT_MAPUTO: 0,
      PRE_TRANSIT: 0,
      DEST_PEMBA: 0,
    };
    for (const a of sectorStagnationAlerts) {
      map[a.entry.sectorId]++;
    }
    return map;
  }, [sectorStagnationAlerts]);

  const selectedSector = useMemo(
    () =>
      selectedSectorId
        ? sectorAnalytics.sectors.find((s) => s.id === selectedSectorId) || null
        : null,
    [sectorAnalytics.sectors, selectedSectorId]
  );

  const sectorChartData = useMemo(
    () =>
      sectorAnalytics.sectors.map((s) => ({
        id: s.id,
        name: s.label,
        avgDays: s.avgDays,
        medianDays: s.medianDays,
        slaTargetDays: s.slaTargetDays,
        activeCount: s.activeCount,
        color: s.color,
      })),
    [sectorAnalytics.sectors]
  );

  const chartData = useMemo(
    () =>
      analytics.stages.map((s) => ({
        id: s.id,
        name: s.shortLabel,
        fullName: s.label,
        avgDays: s.avgDwellDays,
        historicalDays: s.historicalAvgDays,
        activeCount: s.activeCount,
        maxDays: s.maxDwellDays,
        color: s.color,
      })),
    [analytics.stages]
  );

  const maxStageCount = Math.max(...analytics.stages.map((s) => s.activeCount), 1);

  return (
    <div className="space-y-5">
      {/* 1. PRIMARY BOTTLENECK DIAGNOSIS BANNER (SINGLE FOCAL ANCHOR) */}
      {analytics.primaryBottleneck ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
              <Hourglass className="w-4 h-4 shrink-0" />
              <span>{t('rdaTracking.mainHoldPoint')}</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white tracking-tight text-balance">
              {analytics.primaryBottleneck.label}{' '}
              <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                · {analytics.primaryBottleneck.avgDwellDays} {t('rdaTracking.daysOnAverage')}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl leading-relaxed tabular-nums">
              {analytics.primaryBottleneck.description}{t('rdaTracking.dotThereAre')}{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {analytics.primaryBottleneck.activeCount} {t('rdaTracking.activeRdasPlural')}</strong>{' '}
              {t('rdaTracking.inThisStageNowMax')}{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {analytics.primaryBottleneck.maxDwellDays} dias
              </strong>{' '}
              {t('rdaTracking.heldClose')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onDrillDownStage(analytics.primaryBottleneck!.id)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer whitespace-nowrap min-h-[42px]"
            >
              <span>{t('rdaTracking.inspectStageRdas')}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onOpenBottlenecksTab}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-semibold text-xs transition cursor-pointer whitespace-nowrap min-h-[42px]"
            >
              <span>{t('rdaTracking.priorityQueue')}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div className="text-xs text-slate-600 dark:text-slate-300">
            {t('rdaTracking.noActiveBottlenecks')}</div>
        </div>
      )}

      {/* 2. 5-COLUMN EXECUTIVE KPI STRIP (SINGLE-ELEVATION WITH HAIRLINE DIVIDERS) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 divide-x divide-slate-100 dark:divide-slate-800">
        <button
          type="button"
          onClick={onOpenInTransitTab || onOpenBottlenecksTab}
          className="col-span-2 sm:col-span-1 text-left p-4 sm:p-5 bg-indigo-50/45 dark:bg-indigo-950/20 hover:bg-indigo-50/85 dark:hover:bg-indigo-950/35 transition-colors cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
              <Truck className="w-3.5 h-3.5 shrink-0" />
              <span>{t('rdaTracking.inTransitTitle')}</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-indigo-500/70 group-hover:translate-x-0.5 transition-transform shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-2xl sm:text-3xl font-extrabold text-indigo-700 dark:text-indigo-300 font-mono tabular-nums tracking-tight">
              {analytics.inTransitItemsCount}
            </span>
            <span className="text-xs font-semibold text-indigo-600/80 dark:text-indigo-400/80">
              {analytics.inTransitItemsCount === 1 ? 'item' : 'itens'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
            {analytics.activeInTransitCount}{' '}
            {analytics.activeInTransitCount === 1 ? t('bottomNav.rda') : 'RDAs'} {t('rdaTracking.withoutReceivedStatus')}</div>
        </button>

        <button
          type="button"
          onClick={onOpenBottlenecksTab}
          className="text-left p-4 sm:p-5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('rdaTracking.activeRdasInProgress')}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums tracking-tight">
            {analytics.activeInTransitCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {t('rdaTracking.currentAverageOf')} {analytics.avgCurrentStagnation} {t('rdaTracking.daysInStage')}</div>
        </button>

        <button
          type="button"
          onClick={onDrillDownOverdue}
          className="text-left p-4 sm:p-5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {t('rdaTracking.withOverdueEta')}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-rose-600 dark:text-rose-400 font-mono tabular-nums tracking-tight">
            {analytics.overdueCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {analytics.highWaitingPoCount} {t('rdaTracking.poWaitGe15')}</div>
        </button>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t('rdaTracking.avgTimeToPemba')}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums tracking-tight">
            {analytics.avgLeadTimeToPemba !== null ? `${analytics.avgLeadTimeToPemba}d` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {t('rdaTracking.fromIssueToArrival')}</div>
        </div>

        <button
          type="button"
          onClick={() => onDrillDownStage('AT_PEMBA_OPEN')}
          className="text-left p-4 sm:p-5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {t('rdaTracking.deliveredInWhPemba')}</div>
          <div className="mt-1.5 text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums tracking-tight">
            {analytics.deliveredPembaCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {analytics.totalInScope > 0
              ? t('rdaTracking.pctOfAnalyzed', { pct: Math.round((analytics.deliveredPembaCount / analytics.totalInScope) * 100) })
              : t('rdaTracking.noRecords')}
          </div>
        </button>
      </div>

      {/* 2B. TRANSIT CHECKPOINTS & FINAL DESTINATION LOCATION PANEL */}
      <section
        aria-label={t('rdaTracking.currentLocAndDwell')}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        {/* Panel Header & Location Scope Switcher */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{t('rdaTracking.currentLocHeader')}</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {sectorAnalytics.totalAnalyzed > 0 ? (
                <>
                  {t('rdaTracking.transitPointsGlobalAvgPrefix')}{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {sectorAnalytics.overallAvgDays} dias
                  </strong>{' '}
                  em {sectorAnalytics.totalAnalyzed} RDAs
                  {sectorAnalytics.slowestSector && (
                    <>
                      {' '}{t('rdaTracking.dotLongestDwellIn')}{' '}
                      <strong className={sectorAnalytics.slowestSector.textClass}>
                        {sectorAnalytics.slowestSector.label} ({sectorAnalytics.slowestSector.avgDays}d)
                      </strong>
                    </>
                  )}
                </>
              ) : (
                t('rdaTracking.noRdasForPoint')
              )}
            </p>
          </div>

          <div
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 shrink-0 self-start lg:self-auto overflow-x-auto max-w-full"
            role="radiogroup"
            aria-label={t('rdaTracking.filterByCheckpoint')}
          >
            {(
              [
                { id: 'ALL', label: t('common.all') },
                { id: 'ITALY', label: t('rdaTracking.whItalyTransit') },
                { id: 'MAPUTO', label: t('rdaTracking.whMaputoTransit') },
                { id: 'PEMBA', label: t('rdaTracking.whPembaDest') },
              ] as Array<{ id: WarehouseHubFilter; label: string }>
            ).map((hub) => (
              <button
                key={hub.id}
                type="button"
                role="radio"
                aria-checked={sectorHubFilter === hub.id}
                onClick={() => {
                  setSectorHubFilter(hub.id);
                  setSelectedSectorId(null);
                }}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[32px] ${
                  sectorHubFilter === hub.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {hub.label}
              </button>
            ))}
          </div>
        </div>

        {/* Automatic Retention Warning Indicator Band */}
        <div
          role="region"
          aria-label={t('rdaTracking.retentionIndicatorTitle')}
          className={`border-b border-slate-100 dark:border-slate-800 ${
            sectorStagnationAlerts.length > 0
              ? 'bg-amber-50/70 dark:bg-amber-950/20'
              : 'bg-emerald-50/40 dark:bg-emerald-950/15'
          }`}
        >
          <div className="px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              {sectorStagnationAlerts.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  {sectorStagnationAlerts.length > 0 ? (
                    <>
                      <span className="text-rose-700 dark:text-rose-400">
                        {t('rdaTracking.retentionAlert')} {sectorStagnationAlerts.length}{' '}
                        {sectorStagnationAlerts.length === 1
                          ? t('rdaTracking.materialHeld')
                          : t('rdaTracking.materialsHeld')}{' '}
                        {t('rdaTracking.above')} {warningModeLabel}
                      </span>
                      <span className="text-slate-400 font-normal" aria-hidden="true">·</span>
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        {sectorAnalytics.sectors
                          .filter((s) => alertCountBySector[s.id] > 0)
                          .map((s) => `${s.label}: ${alertCountBySector[s.id]}`)
                          .join(' · ')}
                      </span>
                    </>
                  ) : (
                    <span className="text-emerald-800 dark:text-emerald-300">
                      {t('rdaTracking.noDwellWarningsAbove')} {warningModeLabel}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('rdaTracking.retentionHighlightDesc')}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {t('rdaTracking.warningAbove')}</span>
              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-white/80 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full"
                role="radiogroup"
                aria-label={t('rdaTracking.dwellWarningLimit')}
              >
                {(
                  [
                    { id: 'FIXED_5', label: '> 5d' },
                    { id: 'FIXED_10', label: '> 10d' },
                    { id: 'FIXED_15', label: '> 15d' },
                    { id: 'SECTOR_SLA', label: t('rdaTracking.gtTarget') },
                    { id: 'SECTOR_AVG', label: t('rdaTracking.gtAverage') },
                  ] as Array<{ id: SectorWarningMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={warningMode === opt.id}
                    onClick={() => {
                      setWarningMode(opt.id);
                      setShowAllSectorAlerts(false);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[30px] ${
                      warningMode === opt.id
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Highlighted List of Materials Exceeding the Sector Threshold */}
          {sectorStagnationAlerts.length > 0 && (
            <div className="border-t border-amber-200/70 dark:border-amber-900/40 bg-white/85 dark:bg-slate-900/80 divide-y divide-slate-100 dark:divide-slate-800/80">
              {(showAllSectorAlerts
                ? sectorStagnationAlerts.slice(0, 20)
                : sectorStagnationAlerts.slice(0, 4)
              ).map((alert) => (
                <button
                  key={`${alert.entry.sectorId}-${alert.entry.group.rdaNo}`}
                  type="button"
                  onClick={() => onOpenRda(alert.entry.group)}
                  className="w-full text-left px-5 py-2.5 hover:bg-amber-50/70 dark:hover:bg-amber-950/30 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        alert.severity === 'CRITICAL'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                    <span className="font-mono font-extrabold text-slate-900 dark:text-white tabular-nums">
                      {alert.entry.group.rdaNo}
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {alert.entry.sectorLabel}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">·</span>
                    <span className="text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                      {alert.entry.group.supplierAprov || t('rdaTracking.noSupplier')} {t('rdaTracking.dotProj')}{' '}
                      {alert.entry.group.project || '—'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 font-mono tabular-nums pl-6 sm:pl-0">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Desde {alert.entry.sinceDate || '—'}
                    </span>
                    <span
                      className={`font-extrabold ${
                        alert.severity === 'CRITICAL'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {alert.entry.daysInSector}d (+{alert.excessDays}d)
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </div>
                </button>
              ))}

              {sectorStagnationAlerts.length > 4 && (
                <div className="px-5 py-2 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                    {t('common.showing')} {showAllSectorAlerts ? Math.min(20, sectorStagnationAlerts.length) : 4} {t('common.of')}{' '}
                    {sectorStagnationAlerts.length} {t('rdaTracking.materialsInAlert')}</span>
                  <button
                    type="button"
                    onClick={() => setShowAllSectorAlerts((v) => !v)}
                    className="font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {showAllSectorAlerts
                      ? t('rdaTracking.showLess')
                      : `Ver mais avisos (${sectorStagnationAlerts.length})`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4-Column Hairline-Divided Sector Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800">
          {sectorAnalytics.sectors.map((sector) => {
            const isSelected = selectedSectorId === sector.id;
            const sectorThreshold = getSectorWarningThreshold(sector);
            const sectorAlertCount = alertCountBySector[sector.id];
            const isOverTarget = sector.basis !== 'EMPTY' && sector.avgDays > sector.slaTargetDays;
            const isSlowest = sectorAnalytics.slowestSector?.id === sector.id && sector.avgDays > 0;
            const barWidthPct = Math.min(
              100,
              Math.round((sector.avgDays / Math.max(sector.slaTargetDays * 2, 1)) * 100)
            );

            return (
              <button
                key={sector.id}
                type="button"
                onClick={() =>
                  setSelectedSectorId((prev) => (prev === sector.id ? null : sector.id))
                }
                aria-expanded={isSelected}
                className={`relative text-left p-4 sm:p-5 transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'bg-slate-50 dark:bg-slate-800/50'
                    : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/30'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`font-bold truncate ${sector.textClass}`}>
                      {sector.stepNum}. {sector.label}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {sector.activeCount} {sector.activeCount === 1 ? t('bottomNav.rda') : 'RDAs'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {sector.scopeHint}
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline gap-2 flex-wrap">
                    <span className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white font-mono tabular-nums tracking-tight">
                      {sector.basis === 'EMPTY' ? '—' : `${sector.avgDays}d`}
                    </span>
                    {sector.basis !== 'EMPTY' && (
                      <span
                        className={`text-[11px] font-semibold tabular-nums ${
                          isOverTarget
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {isOverTarget
                          ? `Acima da meta (${sector.slaTargetDays}d)`
                          : `Dentro da meta (≤${sector.slaTargetDays}d)`}
                      </span>
                    )}
                  </div>

                  {sectorAlertCount > 0 && (
                    <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>
                        {sectorAlertCount}{' '}
                        {sectorAlertCount === 1 ? t('rdaTracking.materialInAlert') : t('rdaTracking.materialsInAlert')} (&gt;
                        {sectorThreshold}d)
                      </span>
                    </div>
                  )}

                  {/* Subtle progress gauge relative to 2x SLA */}
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: sector.basis === 'EMPTY' ? '0%' : `${Math.max(6, barWidthPct)}%`,
                        backgroundColor: isOverTarget || sectorAlertCount > 0 ? '#e11d48' : sector.color,
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/70">
                  <span className="truncate">
                    {sector.basis === 'EMPTY' ? (
                      t('rdaTracking.noRecords')
                    ) : (
                      <>
                        {t('rdaTracking.medAbbr')} <strong className="text-slate-700 dark:text-slate-300">{sector.medianDays}d</strong>
                        {' · '}{t('rdaTracking.maxAbbr')} <strong className="text-slate-700 dark:text-slate-300">{sector.maxDays}d</strong>
                        {sector.basis === 'HISTORICAL' ? t('rdaTracking.dotHist') : ''}
                      </>
                    )}
                  </span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400 shrink-0">
                    {isSelected ? t('rdaTracking.hide') : isSlowest ? t('rdaTracking.longestWait') : t('rdaTracking.viewRdas')}
                  </span>
                </div>

                {isSelected && (
                  <span
                    className="absolute inset-x-0 bottom-0 h-[3px]"
                    style={{ backgroundColor: sector.color }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Comparison Chart: Média vs Meta SLA por Setor */}
        {sectorAnalytics.totalAnalyzed > 0 && (
          <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-7 w-full h-[180px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={sectorChartData}
                  margin={{ top: 8, right: 16, left: -12, bottom: 0 }}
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
                    formatter={(value: any, name: any) => [
                      `${value} dias`,
                      name === 'avgDays' ? 'Permanência média' : 'Meta de referência',
                    ]}
                  />
                  <Bar
                    dataKey="avgDays"
                    name="avgDays"
                    radius={[6, 6, 0, 0]}
                    barSize={28}
                    className="cursor-pointer"
                    onClick={(entry: any) => {
                      if (entry?.id) {
                        const id = entry.id as WarehouseSectorId;
                        setSelectedSectorId((prev) => (prev === id ? null : id));
                      }
                    }}
                  >
                    {sectorChartData.map((entry) => (
                      <Cell key={entry.id} fill={entry.color} />
                    ))}
                  </Bar>
                  <Bar
                    dataKey="slaTargetDays"
                    name="slaTargetDays"
                    fill="#94a3b8"
                    fillOpacity={0.35}
                    radius={[6, 6, 0, 0]}
                    barSize={14}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="lg:col-span-5 divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {sectorAnalytics.sectors.map((s) => (
                <div
                  key={s.id}
                  className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 tabular-nums"
                >
                  <div className="min-w-0">
                    <span className={`font-semibold ${s.textClass}`}>{s.label}</span>
                    <span className="text-slate-400"> {t('rdaTracking.dotTarget')} {s.slaTargetDays}d</span>
                  </div>
                  <div className="font-mono text-right shrink-0">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {s.basis === 'EMPTY' ? '—' : `${s.withinSlaPct}% na meta`}
                    </span>
                    {s.overSlaCount > 0 && (
                      <span className="text-rose-600 dark:text-rose-400 font-semibold">
                        {' '}· {s.overSlaCount} acima
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Inline Expandable Drill-Down List for Selected Sector */}
        {selectedSector && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
            <div className="px-5 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.rdasIn')} {selectedSector.label} ({selectedSector.items.length})
              </div>
              <button
                type="button"
                onClick={() => setSelectedSectorId(null)}
                className="text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                {t('rdaTracking.closeList')}</button>
            </div>

            {selectedSector.items.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('rdaTracking.noRdaAtPointFilter')}</div>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {selectedSector.items.slice(0, 15).map((entry) => {
                  const threshold = getSectorWarningThreshold(selectedSector);
                  const isWarned = entry.isActiveInSector && entry.daysInSector > threshold;
                  const excess = Math.round((entry.daysInSector - threshold) * 10) / 10;

                  return (
                    <button
                      key={entry.group.rdaNo}
                      type="button"
                      onClick={() => onOpenRda(entry.group)}
                      className={`w-full text-left px-5 py-3 transition-colors cursor-pointer flex items-center justify-between gap-3 text-xs ${
                        isWarned
                          ? 'bg-rose-50/50 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/35'
                          : 'hover:bg-white dark:hover:bg-slate-900/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isWarned && (
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          )}
                          <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {entry.group.rdaNo}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            {entry.group.requestor || t('rdaTracking.noRequestor')} {t('rdaTracking.dotProj')} {entry.group.project || '—'}
                          </span>
                          {isWarned && (
                            <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                              {t('rdaTracking.dotWarningPlus')}{excess}{t('rdaTracking.dAbove')} {threshold}d)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                          {entry.group.supplierAprov || t('rdaTracking.noSupplier')} {t('rdaTracking.dotSince')} {entry.sinceDate || '—'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums">
                        <span
                          className={`font-extrabold ${
                            isWarned || entry.exceedsSla
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {entry.daysInSector}d
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2C. MEAN TIME TO RESOLUTION (MTTR) BY RDA LIFECYCLE PHASE */}
      <RdaPhaseMttrPanel groups={groups} onDrillDownStage={onDrillDownStage} />

      {/* 3. TWO-COLUMN ANALYTICS CHARTS: STAGE DELAY BAR CHART + CORRIDOR STAGNATION BREAKDOWN */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Interactive Recharts Dwell-Time / Volume Comparison */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-amber-500" />
                <span>{t('rdaTracking.whereMaterialsTakeLongest')}</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('rdaTracking.clickBarToFilter')}</p>
            </div>

            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setChartMetric('AVG_DAYS')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  chartMetric === 'AVG_DAYS'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t('rdaTracking.avgDaysHeld')}</button>
              <button
                type="button"
                onClick={() => setChartMetric('ACTIVE_COUNT')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  chartMetric === 'ACTIVE_COUNT'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {t('rdaTracking.heldRdaCount')}</button>
            </div>
          </div>

          <div className="w-full h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 8, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148,163,184,0.2)" />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  unit={chartMetric === 'AVG_DAYS' ? 'd' : ''}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={96}
                  tick={{ fontSize: 11, fill: '#94a3b8', fontWeight: 600 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(148,163,184,0.1)' }}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #1e293b',
                    borderRadius: '12px',
                    fontSize: '12px',
                    color: '#f8fafc',
                  }}
                  formatter={(value: any, _name: any, props: any) => {
                    const row = props?.payload;
                    if (chartMetric === 'AVG_DAYS') {
                      return [`${value} ${t('common.days')} (${t('rdaTracking.maxLower')} ${row?.maxDays ?? 0}d · ${row?.activeCount ?? 0} RDAs)`, t('rdaTracking.avgDwellLabel')];
                    }
                    return [`${value} RDAs (${t('rdaTracking.medAbbr')} ${row?.avgDays ?? 0} ${t('common.days')})`, t('rdaTracking.heldMaterialsLabel')];
                  }}
                />
                <Bar
                  dataKey={chartMetric === 'AVG_DAYS' ? 'avgDays' : 'activeCount'}
                  radius={[0, 6, 6, 0]}
                  barSize={26}
                  className="cursor-pointer"
                  onClick={(entry: any) => {
                    if (entry?.id) onDrillDownStage(entry.id as StageBottleneckId);
                  }}
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Stage-by-Stage Corridor Breakdown (Clickable Funnel Rows) */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Warehouse className="w-4 h-4 text-amber-500" />
              <span>{t('rdaTracking.flowByStageToFinal')}</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t('rdaTracking.heldVolumeSummary')}</p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {analytics.stages.map((stage) => {
              const pct = Math.max(4, Math.round((stage.activeCount / maxStageCount) * 100));
              const isWorst = analytics.primaryBottleneck?.id === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onDrillDownStage(stage.id)}
                  className="w-full text-left py-2.5 first:pt-1 last:pb-0 hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-bold truncate ${stage.textClass}`}>
                        {stage.label}
                      </span>
                      {isWorst && (
                        <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 shrink-0">
                          {t('rdaTracking.dotBiggestBottleneck')}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {stage.activeCount}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {stage.avgDwellDays}{t('rdaTracking.dAvg')}</span>
                      {stage.maxDwellDays > 0 && (
                        <span className="hidden sm:inline text-[11px] text-slate-400">
                          {t('rdaTracking.maxParenPrefix')} {stage.maxDwellDays}d)
                        </span>
                      )}
                      <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: stage.activeCount > 0 ? `${pct}%` : '0%',
                        backgroundColor: stage.color,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. SUPPLIERS & PROJECTS WITH MOST DELAYS + TOP STUCK RDAS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Top Suppliers Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-amber-500" />
              <span>{t('rdaTracking.slowestSuppliers')}</span>
            </h3>
            <span className="text-[11px] text-slate-400">{t('rdaTracking.clickToFilter')}</span>
          </div>
          {analytics.topSuppliers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">{t('rdaTracking.noActiveData')}</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {analytics.topSuppliers.map((sup) => (
                <button
                  key={sup.name}
                  type="button"
                  onClick={() => sup.name !== 'Sem fornecedor' && onFilterSupplier(sup.name)}
                  className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {sup.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {sup.activeCount} {sup.activeCount === 1 ? t('rdaTracking.activeRdaSingular') : t('rdaTracking.activeRdasPlural')}
                      {sup.overdueCount > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          {' '}· {sup.overdueCount} {t('rdaTracking.overduePluralOpt')}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold text-slate-900 dark:text-white">{sup.avgDays}{t('rdaTracking.dAvg')}</div>
                    <div className="text-[11px] text-slate-400">{t('rdaTracking.maxLower')} {sup.maxDays}d</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Top Projects Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-amber-500" />
              <span>{t('rdaTracking.projectsWithHeldMaterials')}</span>
            </h3>
            <span className="text-[11px] text-slate-400">{t('rdaTracking.clickToFilter')}</span>
          </div>
          {analytics.topProjects.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">{t('rdaTracking.noActiveData')}</div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {analytics.topProjects.map((proj) => (
                <button
                  key={proj.name}
                  type="button"
                  onClick={() => proj.name !== 'Sem projeto' && onFilterProject(proj.name)}
                  className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">
                      {t('rdaTracking.project')} {proj.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {proj.activeCount} {proj.activeCount === 1 ? t('rdaTracking.activeRdaSingular') : t('rdaTracking.activeRdasPlural')}
                      {proj.overdueCount > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold">
                          {' '}· {proj.overdueCount} {t('rdaTracking.overduePluralOpt')}</span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold text-slate-900 dark:text-white">{proj.avgDays}{t('rdaTracking.dAvg')}</div>
                    <div className="text-[11px] text-slate-400">{t('rdaTracking.maxLower')} {proj.maxDays}d</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 5. TOP 8 LONGEST-STUCK RDAS ACTION LIST */}
      {analytics.stuckItems.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.longestHeldRdasTitle')}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('rdaTracking.sortedByLongestDwell')}</p>
            </div>
            <button
              type="button"
              onClick={onOpenBottlenecksTab}
              className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('rdaTracking.viewAllParen')}{analytics.stuckItems.length})
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-5 whitespace-nowrap">{t('modal.nRDA')}</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">{t('rdaTracking.currentStageHeldAt')}</th>
                  <th className="py-2.5 px-3 whitespace-nowrap">{t('rdaTracking.supplierProject')}</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">Desde</th>
                  <th className="py-2.5 px-3 whitespace-nowrap text-right">{t('rdaTracking.dwellTime')}</th>
                  <th className="py-2.5 px-5 whitespace-nowrap text-right">{t('rdaTracking.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {analytics.stuckItems.slice(0, 8).map((item) => (
                  <tr
                    key={item.group.rdaNo}
                    onClick={() => onOpenRda(item.group)}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-5 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {item.group.rdaNo}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.group.requestor || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {item.stageLabel}
                      </span>
                      {item.group.isOverdue && (
                        <div className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                          {t('rdaTracking.overdueEtaPlus')}{item.group.prevVencida}d
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 max-w-[220px]">
                      <div className="text-slate-800 dark:text-slate-200 truncate">
                        {item.group.supplierAprov || '—'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {t('rdaTracking.projAbbr')} {item.group.project || '—'} · PO {item.group.poNo || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.sinceDate || '—'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-right font-mono tabular-nums">
                      <span
                        className={`font-extrabold ${
                          item.severity === 'CRITICAL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : item.severity === 'WARNING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {item.daysStuck} dias
                      </span>
                    </td>
                    <td className="py-3 px-5 whitespace-nowrap text-right">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                        <span>Abrir</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// DEDICATED PRIORITY QUEUE: MATERIAIS PARADOS & GARGALOS
// ============================================================================

interface RdaTrackingBottlenecksPanelProps {
  analytics: TrackingAnalyticsResult;
  initialStageFilter?: StageBottleneckId | 'ALL';
  onOpenRda: (group: RdaTrackingGroup) => void;
}

export const RdaTrackingBottlenecksPanel: React.FC<RdaTrackingBottlenecksPanelProps> = ({
  analytics,
  initialStageFilter = 'ALL',
  onOpenRda,
}) => {
  const { t } = useLanguage();
  const [stageFilter, setStageFilter] = useState<StageBottleneckId | 'ALL'>(initialStageFilter);
  const [minDays, setMinDays] = useState<number>(0);

  useEffect(() => {
    setStageFilter(initialStageFilter);
  }, [initialStageFilter]);

  const filtered = useMemo(() => {
    return analytics.stuckItems.filter((item) => {
      if (stageFilter !== 'ALL' && item.stageId !== stageFilter) return false;
      if (minDays > 0 && item.daysStuck < minDays) return false;
      return true;
    });
  }, [analytics.stuckItems, stageFilter, minDays]);

  return (
    <div className="space-y-4">
      {/* Stage & Threshold Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStageFilter('ALL')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap tabular-nums min-h-[36px] ${
              stageFilter === 'ALL'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t('rdaTracking.allStagesParen')}{analytics.stuckItems.length})
          </button>

          {analytics.stages.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStageFilter(s.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap tabular-nums min-h-[36px] ${
                stageFilter === s.id
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                  : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {s.shortLabel} ({s.activeCount})
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {t('rdaTracking.heldForColon')}</span>
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            {[
              { label: t('common.all'), val: 0 },
              { label: '7d+', val: 7 },
              { label: '15d+', val: 15 },
              { label: '30d+', val: 30 },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => setMinDays(opt.val)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                  minDays === opt.val
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Priority Queue List */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <Package className="w-9 h-9 text-slate-400 mx-auto" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t('rdaTracking.noHeldMaterialCriteria')}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('rdaTracking.tryLowerDaysHint')}</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800/80">
          {filtered.map((item) => (
            <button
              key={item.group.rdaNo}
              type="button"
              onClick={() => onOpenRda(item.group)}
              className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white tabular-nums">
                    {item.group.rdaNo}
                  </span>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {item.stageLabel}
                  </span>
                  <span className="text-xs text-slate-400 tabular-nums">
                    · {item.group.itemCount} {item.group.itemCount === 1 ? 'linha' : 'linhas'}
                  </span>
                  {item.group.isOverdue && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400 tabular-nums">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {t('rdaTracking.overdueEtaPlus')}{item.group.prevVencida}d
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                  <span>{item.group.requestor || t('rdaTracking.noRequestor')}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t('rdaTracking.projAbbr')} {item.group.project || '—'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.group.supplierAprov || t('rdaTracking.noSupplier')}</span>
                  {item.group.poNo && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">PO {item.group.poNo}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                <div className="text-left sm:text-right font-mono tabular-nums">
                  <div
                    className={`text-sm font-extrabold flex items-center sm:justify-end gap-1 ${
                      item.severity === 'CRITICAL'
                        ? 'text-rose-600 dark:text-rose-400'
                        : item.severity === 'WARNING'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{item.daysStuck} {t('rdaTracking.daysHeld')}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Desde {item.sinceDate || '—'} {t('rdaTracking.dotEta')} {item.group.prevEntrega || '—'}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
