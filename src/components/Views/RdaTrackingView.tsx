import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  RefreshCw,
  Filter,
  X,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Calendar,
  CalendarDays,
  Package,
  ChevronRight,
  Lock,
  Save,
  Layers,
  FileText,
  Truck,
  ShieldCheck,
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  ArrowUpDown,
  Columns3,
  Table2,
  MapPin,
  Check,
  RotateCcw,
  BarChart3,
  Hourglass,
  Copy,
} from 'lucide-react';
import {
  RdaTrackingGroup,
  RdaTrackingRow,
  TrackingRdasResponse,
} from '../../types/rdaTracking';
import {
  hasTrackingToken,
  rdaTrackingService,
  getTrackingSessionProfile,
} from '../../services/rdaTrackingService';
import { getOfficialAppsScriptCode } from '../../utils/appsScriptCode';
import {
  computeTrackingAnalytics,
  RdaTrackingDashboardPanel,
  RdaTrackingBottlenecksPanel,
  StageBottleneckId,
} from './RdaTrackingAnalytics';
import { RdaTrackingTimeline } from './RdaTrackingTimeline';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';

interface RdaTrackingViewProps {
  /** True when rendered inside the isolated Responsável portal (no admin unlock needed) */
  isolatedMode?: boolean;
  /** Optional current admin username for inline verification when accessed from the main app */
  adminUsername?: string;
  /** Optional callback triggered if the session is revoked or expires */
  onSessionInvalidated?: (message: string) => void;
}

type WarehouseKey = 'ITALY' | 'MAPUTO' | 'PEMBA';
type WarehouseTab = 'ALL' | WarehouseKey | 'PENDING_ARRIVAL';
type LayoutMode = 'BY_DATE' | 'TABLE' | 'BOARD';
type SortOrder = 'DESC' | 'ASC';
type SortBasis = 'ARRIVAL_DATE' | 'RDA_DATE' | 'PREV_ENTREGA';
type WorkspaceSection = 'DASHBOARD' | 'IN_TRANSIT' | 'TRACKING' | 'BOTTLENECKS';

const WAREHOUSE_META: Record<
  WarehouseKey,
  {
    key: WarehouseKey;
    stepNum: string;
    label: string;
    shortLabel: string;
    roleLabel: string;
    field: 'entradaItaly' | 'entradaMaputo' | 'entradaPemba';
    textClass: string;
    subtleBgClass: string;
    activeBgClass: string;
    indicatorClass: string;
    nodeActiveClass: string;
    nodeReachedClass: string;
  }
> = {
  ITALY: {
    key: 'ITALY',
    stepNum: '01',
    label: 'W.H Italy',
    shortLabel: 'Italy',
    roleLabel: 'rdaTracking.transitPoint',
    field: 'entradaItaly',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    subtleBgClass: 'bg-indigo-50/70 dark:bg-indigo-950/30',
    activeBgClass: 'bg-indigo-50 dark:bg-indigo-950/45',
    indicatorClass: 'bg-indigo-600 dark:bg-indigo-400',
    nodeActiveClass: 'bg-indigo-600 text-white ring-4 ring-indigo-500/20',
    nodeReachedClass: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300',
  },
  MAPUTO: {
    key: 'MAPUTO',
    stepNum: '02',
    label: 'W.H Maputo',
    shortLabel: 'Maputo',
    roleLabel: 'rdaTracking.transitPoint',
    field: 'entradaMaputo',
    textClass: 'text-sky-700 dark:text-sky-300',
    subtleBgClass: 'bg-sky-50/70 dark:bg-sky-950/30',
    activeBgClass: 'bg-sky-50 dark:bg-sky-950/45',
    indicatorClass: 'bg-sky-600 dark:bg-sky-400',
    nodeActiveClass: 'bg-sky-600 text-white ring-4 ring-sky-500/20',
    nodeReachedClass: 'bg-sky-100 dark:bg-sky-900/60 text-sky-700 dark:text-sky-300',
  },
  PEMBA: {
    key: 'PEMBA',
    stepNum: '03',
    label: 'W.H Pemba',
    shortLabel: 'Pemba',
    roleLabel: 'rdaTracking.finalDestination',
    field: 'entradaPemba',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    subtleBgClass: 'bg-emerald-50/70 dark:bg-emerald-950/30',
    activeBgClass: 'bg-emerald-50 dark:bg-emerald-950/45',
    indicatorClass: 'bg-emerald-600 dark:bg-emerald-400',
    nodeActiveClass: 'bg-emerald-600 text-white ring-4 ring-emerald-500/20',
    nodeReachedClass: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300',
  },
};

function isCancelledStatus(status: string): boolean {
  const s = String(status || '').trim().toUpperCase();
  return s === 'CANCELED' || s === 'CANCELLED' || s === 'CANCELADO' || s === 'CANCELADA';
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

function isActiveRdaGroup(group: RdaTrackingGroup): boolean {
  return !isCancelledStatus(group.status);
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function ddmmyyyyToIso(val: string): string {
  if (!val) return '';
  const s = String(val).trim();
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  return '';
}

function isoToDdmmyyyy(val: string): string {
  if (!val) return '';
  const m = String(val).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return val;
  return `${m[3]}/${m[2]}/${m[1]}`;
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

function formatDateHeading(dateStr: string): string {
  const ms = parseDateMs(dateStr);
  if (!ms) return dateStr || getActiveTranslation('rdaTracking.noDateRecorded');

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.round((todayStart - ms) / 86400000);

  const d = new Date(ms);
  const weekday = d.toLocaleDateString(getActiveLocale(), { weekday: 'short' }).replace('.', '');
  const monthName = d.toLocaleDateString(getActiveLocale(), { month: 'long' });
  const day = String(d.getDate()).padStart(2, '0');
  const year = d.getFullYear();

  const fullLabel = `${day} de ${monthName} de ${year} (${weekday})`;
  if (diffDays === 0) return `Hoje · ${fullLabel}`;
  if (diffDays === 1) return `Ontem · ${fullLabel}`;
  return fullLabel;
}

function getLatestWarehouseArrival(group: RdaTrackingGroup): {
  warehouse: WarehouseKey | null;
  dateStr: string;
  ms: number | null;
} {
  const candidates: Array<{
    warehouse: WarehouseKey;
    dateStr: string;
    ms: number;
    priority: number;
  }> = [];

  const pembaMs = parseDateMs(group.entradaPemba);
  if (pembaMs !== null) {
    candidates.push({ warehouse: 'PEMBA', dateStr: group.entradaPemba, ms: pembaMs, priority: 3 });
  }
  const maputoMs = parseDateMs(group.entradaMaputo);
  if (maputoMs !== null) {
    candidates.push({ warehouse: 'MAPUTO', dateStr: group.entradaMaputo, ms: maputoMs, priority: 2 });
  }
  const italyMs = parseDateMs(group.entradaItaly);
  if (italyMs !== null) {
    candidates.push({ warehouse: 'ITALY', dateStr: group.entradaItaly, ms: italyMs, priority: 1 });
  }

  if (candidates.length === 0) {
    return { warehouse: null, dateStr: '', ms: null };
  }

  // Chronologically latest entry; tie-breaker favors downstream hub: Pemba > Maputo > Italy
  candidates.sort((a, b) => {
    if (b.ms !== a.ms) return b.ms - a.ms;
    return b.priority - a.priority;
  });

  return {
    warehouse: candidates[0].warehouse,
    dateStr: candidates[0].dateStr,
    ms: candidates[0].ms,
  };
}

function getEffectiveDateForGroup(
  group: RdaTrackingGroup,
  warehouseTab: WarehouseTab,
  sortBasis: SortBasis
): { dateStr: string; ms: number | null; label: string } {
  if (warehouseTab === 'PEMBA') {
    return {
      dateStr: group.entradaPemba,
      ms: parseDateMs(group.entradaPemba),
      label: getActiveTranslation('rdaTracking.entryWhPemba'),
    };
  }
  if (warehouseTab === 'MAPUTO') {
    return {
      dateStr: group.entradaMaputo,
      ms: parseDateMs(group.entradaMaputo),
      label: getActiveTranslation('rdaTracking.entryWhMaputo'),
    };
  }
  if (warehouseTab === 'ITALY') {
    return {
      dateStr: group.entradaItaly,
      ms: parseDateMs(group.entradaItaly),
      label: getActiveTranslation('rdaTracking.entryWhItaly'),
    };
  }
  if (warehouseTab === 'PENDING_ARRIVAL') {
    if (sortBasis === 'PREV_ENTREGA' && group.prevEntrega) {
      return {
        dateStr: group.prevEntrega,
        ms: parseDateMs(group.prevEntrega),
        label: getActiveTranslation('rdaTracking.expectedDelivery'),
      };
    }
    return {
      dateStr: group.rdaDate,
      ms: parseDateMs(group.rdaDate),
      label: getActiveTranslation('rda.date'),
    };
  }

  if (sortBasis === 'RDA_DATE') {
    return { dateStr: group.rdaDate, ms: parseDateMs(group.rdaDate), label: getActiveTranslation('rda.date') };
  }
  if (sortBasis === 'PREV_ENTREGA') {
    return {
      dateStr: group.prevEntrega,
      ms: parseDateMs(group.prevEntrega),
      label: getActiveTranslation('rdaTracking.expectedDelivery'),
    };
  }
  const latest = getLatestWarehouseArrival(group);
  if (latest.ms !== null && latest.warehouse) {
    return {
      dateStr: latest.dateStr,
      ms: latest.ms,
      label: `Entrada ${WAREHOUSE_META[latest.warehouse].label}`,
    };
  }
  return { dateStr: '', ms: null, label: getActiveTranslation('rdaTracking.noWarehouseEntry') };
}

function getStatusVisual(status: string): {
  label: string;
  textClass: string;
  chipClass: string;
} {
  const s = String(status || '').trim().toUpperCase();
  if (isReceivedStatus(s)) {
    return {
      label: getActiveTranslation('dynamic.status.receivedFinal'),
      textClass: 'text-emerald-700 dark:text-emerald-400',
      chipClass: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (s === 'SER.PROV') {
    return {
      label: 'SER.PROV',
      textClass: 'text-sky-700 dark:text-sky-400',
      chipClass: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
    };
  }
  if (s === 'IN TRANSIT') {
    return {
      label: 'IN TRANSIT',
      textClass: 'text-indigo-700 dark:text-indigo-400',
      chipClass: 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300',
    };
  }
  if (s === 'APROVADO') {
    return {
      label: getActiveTranslation('rdaTracking.statusApproved'),
      textClass: 'text-teal-700 dark:text-teal-400',
      chipClass: 'bg-teal-500/12 text-teal-700 dark:text-teal-300',
    };
  }
  if (s === 'STANDBY') {
    return {
      label: 'STANDBY',
      textClass: 'text-violet-700 dark:text-violet-400',
      chipClass: 'bg-violet-500/12 text-violet-700 dark:text-violet-300',
    };
  }
  if (s === 'M.PEDENTE' || s === 'PENDING') {
    return {
      label: s,
      textClass: 'text-amber-700 dark:text-amber-400',
      chipClass: 'bg-amber-500/14 text-amber-800 dark:text-amber-300',
    };
  }
  if (s === 'CANCELED' || s === 'CANCELLED') {
    return {
      label: s,
      textClass: 'text-rose-700 dark:text-rose-400',
      chipClass: 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
    };
  }
  return {
    label: s || getActiveTranslation('rdaTracking.noStatus'),
    textClass: 'text-slate-600 dark:text-slate-400',
    chipClass: 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
  };
}

export const RdaTrackingView: React.FC<RdaTrackingViewProps> = ({
  isolatedMode = false,
  adminUsername = 'admin',
  onSessionInvalidated,
}) => {
  const { t } = useLanguage();
  const [tokenReady, setTokenReady] = useState<boolean>(() => hasTrackingToken());
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockShowPass, setUnlockShowPass] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  const [data, setData] = useState<TrackingRdasResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [copiedScriptV31, setCopiedScriptV31] = useState<boolean>(false);
  const [showSyncGuide, setShowSyncGuide] = useState<boolean>(false);

  // Independent Rastreio de RDA workspace sections (KPI Dashboard | Operational Tracking | Bottlenecks Queue)
  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSection>('DASHBOARD');
  const [bottleneckStageFilter, setBottleneckStageFilter] = useState<StageBottleneckId | 'ALL'>('ALL');

  // Most-recent location selector & chronological organization state
  const [warehouseTab, setWarehouseTab] = useState<WarehouseTab>('ALL');
  const [onlyActiveRdas, setOnlyActiveRdas] = useState<boolean>(true);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('BY_DATE');
  const [sortOrder, setSortOrder] = useState<SortOrder>('DESC');
  const [sortBasis, setSortBasis] = useState<SortBasis>('ARRIVAL_DATE');

  // Search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('TODOS');
  const [projectFilter, setProjectFilter] = useState<string>('TODOS');
  const [supplierFilter, setSupplierFilter] = useState<string>('TODOS');
  const [requestorFilter, setRequestorFilter] = useState<string>('TODOS');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [onlyOverdue, setOnlyOverdue] = useState<boolean>(false);
  const [onlyHighWaiting, setOnlyHighWaiting] = useState<boolean>(false);
  const [showFilters, setShowFilters] = useState<boolean>(false);

  // Selected RDA slide-over inspection & edit state
  const [selectedRdaNo, setSelectedRdaNo] = useState<string | null>(null);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [selectedGroupSnapshot, setSelectedGroupSnapshot] = useState<RdaTrackingGroup | null>(null);
  const drawerBodyRef = useRef<HTMLDivElement | null>(null);

  const [editStatus, setEditStatus] = useState<string>('');
  const [editMaputo, setEditMaputo] = useState<string>('');
  const [editItaly, setEditItaly] = useState<string>('');
  const [editPemba, setEditPemba] = useState<string>('');

  const [saving, setSaving] = useState<boolean>(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string>('');
  const [saveErrorMsg, setSaveErrorMsg] = useState<string>('');
  const [showScopePrompt, setShowScopePrompt] = useState<boolean>(false);

  const loadRdas = useCallback(
    async (forceRefresh = false, silent = false) => {
      if (!hasTrackingToken()) {
        setTokenReady(false);
        return;
      }
      if (!silent) {
        if (forceRefresh) setRefreshing(true);
        else setLoading(true);
      }
      setErrorMsg('');
      try {
        const res = await rdaTrackingService.fetchRdas(forceRefresh);
        setData(res);
      } catch (err: any) {
        if (err?.status === 401) {
          setTokenReady(false);
          onSessionInvalidated?.(err.message || 'Sessão encerrada.');
          return;
        }
        setErrorMsg(err?.message || t('rdaTracking.errLoadData'));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onSessionInvalidated]
  );

  useEffect(() => {
    if (tokenReady) {
      loadRdas(false, false);
    }
  }, [tokenReady, loadRdas]);

  useEffect(() => {
    if (!tokenReady || !autoRefresh) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (selectedRdaNo) return;
      loadRdas(true, true);
    }, 60000);
    return () => clearInterval(interval);
  }, [tokenReady, autoRefresh, selectedRdaNo, loadRdas]);

  useEffect(() => {
    if (!tokenReady) return;
    const hb = setInterval(async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      const profile = await rdaTrackingService.checkSession();
      if (!profile) {
        setTokenReady(false);
        onSessionInvalidated?.('O seu acesso foi desativado ou a sessão expirou.');
      }
    }, 15000);
    return () => clearInterval(hb);
  }, [tokenReady, onSessionInvalidated]);

  // Close drawer with Escape key & lock background scroll while drawer is open
  useEffect(() => {
    if (!selectedRdaNo) return;
    const prevOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedRdaNo(null);
        setSelectedRowKey(null);
        setSelectedGroupSnapshot(null);
        setShowScopePrompt(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [selectedRdaNo]);

  // Reset drawer internal scroll to top whenever opening a different RDA
  useEffect(() => {
    if (selectedRdaNo && drawerBodyRef.current) {
      drawerBodyRef.current.scrollTop = 0;
    }
  }, [selectedRdaNo]);

  const handleAdminUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPassword.trim()) return;
    setIsUnlocking(true);
    setUnlockError('');
    try {
      await rdaTrackingService.loginAdmin(adminUsername, unlockPassword.trim());
      setUnlockPassword('');
      setTokenReady(true);
    } catch (err: any) {
      setUnlockError(err?.message || 'Palavra-passe de Administrador incorreta.');
    } finally {
      setIsUnlocking(false);
    }
  };

  // Base filtered RDAs (respects active RDAs toggle + search & attribute filters)
  const baseFilteredGroups = useMemo(() => {
    if (!data?.rdas) return [];
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;
    const filteringCancelledExplicitly =
      statusFilter !== 'TODOS' && isCancelledStatus(statusFilter);

    return data.rdas.filter((g) => {
      if (onlyActiveRdas && !filteringCancelledExplicitly && !isActiveRdaGroup(g)) {
        return false;
      }
      if (statusFilter !== 'TODOS') {
        const gSt = g.status || 'SEM STATUS';
        if (gSt !== statusFilter) return false;
      }
      if (projectFilter !== 'TODOS' && g.project !== projectFilter) return false;
      if (supplierFilter !== 'TODOS' && g.supplierAprov !== supplierFilter) return false;
      if (requestorFilter !== 'TODOS' && g.requestor !== requestorFilter) return false;
      if (onlyOverdue && !g.isOverdue) return false;
      if (onlyHighWaiting && !g.isHighWaitingPo) return false;

      if (fromMs || toMs) {
        const latest = getLatestWarehouseArrival(g);
        const refMs =
          warehouseTab === 'PEMBA'
            ? parseDateMs(g.entradaPemba)
            : warehouseTab === 'MAPUTO'
              ? parseDateMs(g.entradaMaputo)
              : warehouseTab === 'ITALY'
                ? parseDateMs(g.entradaItaly)
                : sortBasis === 'ARRIVAL_DATE'
                  ? latest.ms ?? parseDateMs(g.rdaDate)
                  : parseDateMs(g.rdaDate);
        if (!refMs) return false;
        if (fromMs && refMs < fromMs) return false;
        if (toMs && refMs > toMs) return false;
      }

      if (q) {
        const haystack = [
          g.rdaNo,
          g.poNo,
          g.requestor,
          g.project,
          g.supplierAprov,
          g.assetNo,
          g.status,
          g.entradaPemba,
          g.entradaMaputo,
          g.entradaItaly,
          ...g.items.map((i) => `${i.poNo} ${i.description || ''} ${i.assetNo} ${i.supplierAprov}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    data,
    onlyActiveRdas,
    searchQuery,
    statusFilter,
    projectFilter,
    supplierFilter,
    requestorFilter,
    dateFrom,
    dateTo,
    onlyOverdue,
    onlyHighWaiting,
    warehouseTab,
    sortBasis,
  ]);

  const cancelledTotalCount = useMemo(() => {
    if (!data?.rdas) return 0;
    return data.rdas.filter((g) => !isActiveRdaGroup(g)).length;
  }, [data]);

  const inTransitTotalCount = useMemo(() => {
    if (!data?.rdas) return 0;
    return data.rdas.filter((g) => !isReceivedStatus(g.status) && !isCancelledStatus(g.status))
      .length;
  }, [data]);

  const isInTransitTab = workspaceSection === 'IN_TRANSIT';

  // Operational dataset: in Material em Trânsito tab, always exclude closed/received and cancelled RDAs
  const activeWorkspaceGroups = useMemo(() => {
    if (workspaceSection === 'IN_TRANSIT') {
      return baseFilteredGroups.filter(
        (g) => !isReceivedStatus(g.status) && !isCancelledStatus(g.status)
      );
    }
    return baseFilteredGroups;
  }, [baseFilteredGroups, workspaceSection]);

  // Dynamic KPI & Bottleneck Analytics (recalculates live from active search/project/supplier/requestor scope)
  const analytics = useMemo(
    () => computeTrackingAnalytics(baseFilteredGroups),
    [baseFilteredGroups]
  );

  // Drill-down handlers connecting the KPI Dashboard directly to Operational Tracking & Bottlenecks Queue
  const handleDrillDownStage = useCallback((stageId: StageBottleneckId) => {
    setOnlyOverdue(false);
    setOnlyHighWaiting(false);
    setStatusFilter('TODOS');
    if (stageId === 'STUCK_ITALY') {
      setWarehouseTab('ITALY');
      setLayoutMode('BY_DATE');
      setWorkspaceSection('TRACKING');
    } else if (stageId === 'STUCK_MAPUTO') {
      setWarehouseTab('MAPUTO');
      setLayoutMode('BY_DATE');
      setWorkspaceSection('TRACKING');
    } else if (stageId === 'AT_PEMBA_OPEN') {
      setWarehouseTab('PEMBA');
      setLayoutMode('BY_DATE');
      setWorkspaceSection('TRACKING');
    } else {
      setBottleneckStageFilter(stageId);
      setWorkspaceSection('BOTTLENECKS');
    }
  }, []);

  const handleDrillDownOverdue = useCallback(() => {
    setOnlyOverdue(true);
    setWarehouseTab('ALL');
    setWorkspaceSection('TRACKING');
  }, []);

  const handleFilterSupplier = useCallback((supplier: string) => {
    setSupplierFilter((prev) => (prev === supplier ? 'TODOS' : supplier));
  }, []);

  const handleFilterProject = useCallback((project: string) => {
    setProjectFilter((prev) => (prev === project ? 'TODOS' : project));
  }, []);

  // Most-recent location stats (each RDA counted strictly once in its latest warehouse)
  const warehouseStats = useMemo(() => {
    let pemba = 0;
    let maputo = 0;
    let italy = 0;
    let pendingArrival = 0;

    let latestPembaMs: number | null = null;
    let latestPembaStr = '';
    let latestMaputoMs: number | null = null;
    let latestMaputoStr = '';
    let latestItalyMs: number | null = null;
    let latestItalyStr = '';

    for (const g of activeWorkspaceGroups) {
      const latest = getLatestWarehouseArrival(g);
      if (latest.warehouse === 'PEMBA' && latest.ms !== null) {
        pemba++;
        if (latestPembaMs === null || latest.ms > latestPembaMs) {
          latestPembaMs = latest.ms;
          latestPembaStr = latest.dateStr;
        }
      } else if (latest.warehouse === 'MAPUTO' && latest.ms !== null) {
        maputo++;
        if (latestMaputoMs === null || latest.ms > latestMaputoMs) {
          latestMaputoMs = latest.ms;
          latestMaputoStr = latest.dateStr;
        }
      } else if (latest.warehouse === 'ITALY' && latest.ms !== null) {
        italy++;
        if (latestItalyMs === null || latest.ms > latestItalyMs) {
          latestItalyMs = latest.ms;
          latestItalyStr = latest.dateStr;
        }
      } else {
        pendingArrival++;
      }
    }

    return {
      all: activeWorkspaceGroups.length,
      pemba,
      maputo,
      italy,
      pendingArrival,
      latestPembaStr,
      latestMaputoStr,
      latestItalyStr,
    };
  }, [activeWorkspaceGroups]);

  // Filter strictly by most recent warehouse location + chronological sorting by entry date at that location
  const organizedGroups = useMemo(() => {
    const subset = activeWorkspaceGroups.filter((g) => {
      if (warehouseTab === 'ALL') return true;
      const latest = getLatestWarehouseArrival(g);
      if (warehouseTab === 'PENDING_ARRIVAL') {
        return latest.warehouse === null;
      }
      return latest.warehouse === warehouseTab;
    });

    const dir = sortOrder === 'DESC' ? -1 : 1;

    return [...subset].sort((a, b) => {
      const ea = getEffectiveDateForGroup(a, warehouseTab, sortBasis);
      const eb = getEffectiveDateForGroup(b, warehouseTab, sortBasis);

      if (ea.ms !== null && eb.ms === null) return -1;
      if (ea.ms === null && eb.ms !== null) return 1;

      if (ea.ms !== null && eb.ms !== null && ea.ms !== eb.ms) {
        return (ea.ms - eb.ms) * dir;
      }

      const ra = parseDateMs(a.rdaDate) ?? 0;
      const rb = parseDateMs(b.rdaDate) ?? 0;
      if (ra !== rb) return (ra - rb) * dir;
      return b.rdaNo.localeCompare(a.rdaNo, undefined, { numeric: true });
    });
  }, [activeWorkspaceGroups, warehouseTab, sortBasis, sortOrder]);

  // Chronological date buckets for BY_DATE layout
  const dateSections = useMemo(() => {
    const buckets = new Map<
      string,
      {
        key: string;
        dateStr: string;
        ms: number | null;
        title: string;
        groups: RdaTrackingGroup[];
      }
    >();

    for (const g of organizedGroups) {
      const eff = getEffectiveDateForGroup(g, warehouseTab, sortBasis);
      const key = eff.ms !== null ? `${eff.ms}` : 'NO_DATE';
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = {
          key,
          dateStr: eff.dateStr,
          ms: eff.ms,
          title:
            eff.ms !== null
              ? formatDateHeading(eff.dateStr)
              : warehouseTab === 'ALL' && sortBasis === 'ARRIVAL_DATE'
                ? t('rdaTracking.noRecordedWarehouseEntry')
                : t('rdaTracking.noDateRecorded'),
          groups: [],
        };
        buckets.set(key, bucket);
      }
      bucket.groups.push(g);
    }

    return Array.from(buckets.values());
  }, [organizedGroups, warehouseTab, sortBasis]);

  // 3-Warehouse Board Columns grouped strictly by each RDA's most recent location
  const warehouseBoardColumns = useMemo(() => {
    const dir = sortOrder === 'DESC' ? -1 : 1;
    const sortByField = (
      list: RdaTrackingGroup[],
      field: 'entradaItaly' | 'entradaMaputo' | 'entradaPemba'
    ) =>
      [...list].sort((a, b) => {
        const ma = parseDateMs(a[field]) ?? 0;
        const mb = parseDateMs(b[field]) ?? 0;
        if (ma !== mb) return (ma - mb) * dir;
        return b.rdaNo.localeCompare(a.rdaNo, undefined, { numeric: true });
      });

    return [
      {
        meta: WAREHOUSE_META.ITALY,
        items: sortByField(
          activeWorkspaceGroups.filter((g) => getLatestWarehouseArrival(g).warehouse === 'ITALY'),
          'entradaItaly'
        ),
      },
      {
        meta: WAREHOUSE_META.MAPUTO,
        items: sortByField(
          activeWorkspaceGroups.filter((g) => getLatestWarehouseArrival(g).warehouse === 'MAPUTO'),
          'entradaMaputo'
        ),
      },
      {
        meta: WAREHOUSE_META.PEMBA,
        items: sortByField(
          activeWorkspaceGroups.filter((g) => getLatestWarehouseArrival(g).warehouse === 'PEMBA'),
          'entradaPemba'
        ),
      },
    ];
  }, [activeWorkspaceGroups, sortOrder]);

  const selectedGroup: RdaTrackingGroup | null = useMemo(() => {
    if (!selectedRdaNo) return null;
    const target = selectedRdaNo.trim().toUpperCase();
    if (data?.rdas) {
      const found = data.rdas.find((g) => g.rdaNo.trim().toUpperCase() === target);
      if (found) return found;
    }
    if (selectedGroupSnapshot && selectedGroupSnapshot.rdaNo.trim().toUpperCase() === target) {
      return selectedGroupSnapshot;
    }
    return null;
  }, [selectedRdaNo, data, selectedGroupSnapshot]);

  const activeItem: RdaTrackingRow | null = useMemo(() => {
    if (!selectedGroup) return null;
    if (selectedRowKey) {
      const found = selectedGroup.items.find((i) => i.rowKey === selectedRowKey);
      if (found) return found;
    }
    return selectedGroup.items[0] || null;
  }, [selectedGroup, selectedRowKey]);

  useEffect(() => {
    if (!activeItem) return;
    setEditStatus(activeItem.status || '');
    setEditMaputo(ddmmyyyyToIso(activeItem.entradaMaputo));
    setEditItaly(ddmmyyyyToIso(activeItem.entradaItaly));
    setEditPemba(ddmmyyyyToIso(activeItem.entradaPemba));
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    setShowScopePrompt(false);
  }, [
    activeItem?.rowKey,
    activeItem?.status,
    activeItem?.entradaMaputo,
    activeItem?.entradaItaly,
    activeItem?.entradaPemba,
  ]);

  const openDetail = (group: RdaTrackingGroup) => {
    const items = group.items || [];
    let defaultItem = items[0] || null;
    if (items.length > 1) {
      if (warehouseTab === 'PEMBA' && !defaultItem?.entradaPemba) {
        defaultItem = items.find((i) => Boolean(i.entradaPemba)) || defaultItem;
      } else if (warehouseTab === 'MAPUTO' && !defaultItem?.entradaMaputo) {
        defaultItem = items.find((i) => Boolean(i.entradaMaputo)) || defaultItem;
      } else if (warehouseTab === 'ITALY' && !defaultItem?.entradaItaly) {
        defaultItem = items.find((i) => Boolean(i.entradaItaly)) || defaultItem;
      } else if (
        defaultItem &&
        !defaultItem.entradaPemba &&
        !defaultItem.entradaMaputo &&
        !defaultItem.entradaItaly
      ) {
        defaultItem =
          items.find((i) => Boolean(i.entradaPemba || i.entradaMaputo || i.entradaItaly)) ||
          defaultItem;
      }
    }
    setSelectedGroupSnapshot(group);
    setSelectedRdaNo(group.rdaNo);
    setSelectedRowKey(defaultItem?.rowKey || null);
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    setShowScopePrompt(false);
  };

  const closeDetail = () => {
    setSelectedRdaNo(null);
    setSelectedRowKey(null);
    setSelectedGroupSnapshot(null);
    setShowScopePrompt(false);
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
  };

  const hasUnsavedChanges = useMemo(() => {
    if (!activeItem) return false;
    return (
      editStatus !== (activeItem.status || '') ||
      isoToDdmmyyyy(editMaputo) !== (activeItem.entradaMaputo || '') ||
      isoToDdmmyyyy(editItaly) !== (activeItem.entradaItaly || '') ||
      isoToDdmmyyyy(editPemba) !== (activeItem.entradaPemba || '')
    );
  }, [activeItem, editStatus, editMaputo, editItaly, editPemba]);

  const executeSave = async (
    applyToAllItems: boolean,
    override?: { status?: string; entradaPemba?: string }
  ) => {
    if (!selectedGroup || !activeItem) return;
    setShowScopePrompt(false);
    setSaving(true);
    setSaveErrorMsg('');
    setSaveSuccessMsg('');
    const targetStatus = override?.status ?? editStatus;
    const targetPemba = override?.entradaPemba ?? editPemba;
    try {
      const res = await rdaTrackingService.updateRdaTracking({
        rdaNo: selectedGroup.rdaNo,
        poNo: activeItem.poNo,
        rowNumber: activeItem.rowNumber,
        applyToAllItems,
        status: targetStatus,
        entradaMaputo: isoToDdmmyyyy(editMaputo),
        entradaItaly: isoToDdmmyyyy(editItaly),
        entradaPemba: isoToDdmmyyyy(targetPemba),
      });

      setSaveSuccessMsg(
        res.syncNote
          ? `${res.message} · ${res.syncNote}`
          : res.message || 'Estado atualizado com sucesso'
      );
      await loadRdas(true, true);
    } catch (err: any) {
      if (err?.status === 401) {
        setTokenReady(false);
        onSessionInvalidated?.(err.message || 'Sessão encerrada.');
        return;
      }
      setSaveErrorMsg(err?.message || 'Erro ao guardar alterações. Verifique a ligação à internet.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    if (!selectedGroup || !activeItem) return;
    if (!hasUnsavedChanges) {
      setSaveSuccessMsg('Não existem alterações pendentes para guardar.');
      return;
    }
    if (selectedGroup.itemCount > 1) {
      setShowScopePrompt(true);
    } else {
      executeSave(false);
    }
  };

  const handleCloseAsReceived = () => {
    if (!selectedGroup || !activeItem || !canUpdate || saving) return;
    const pembaDateIso = editPemba || ddmmyyyyToIso(activeItem.entradaPemba) || getTodayIso();
    setEditStatus('RECEIVED');
    setEditPemba(pembaDateIso);
    if (selectedGroup.itemCount > 1) {
      setShowScopePrompt(true);
    } else {
      executeSave(false, {
        status: 'RECEIVED',
        entradaPemba: pembaDateIso,
      });
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('TODOS');
    setProjectFilter('TODOS');
    setSupplierFilter('TODOS');
    setRequestorFilter('TODOS');
    setDateFrom('');
    setDateTo('');
    setOnlyOverdue(false);
    setOnlyHighWaiting(false);
    setWarehouseTab('ALL');
  };

  const activeFiltersCount = [
    statusFilter !== 'TODOS',
    projectFilter !== 'TODOS',
    supplierFilter !== 'TODOS',
    requestorFilter !== 'TODOS',
    Boolean(dateFrom),
    Boolean(dateTo),
    onlyOverdue,
    onlyHighWaiting,
    warehouseTab !== 'ALL',
  ].filter(Boolean).length;

  // Admin inline unlock gate when accessed from main app without tracking token
  if (!tokenReady && !isolatedMode) {
    return (
      <div className="max-w-md mx-auto my-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t('rdaTracking.sessionVerification')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {t('rdaTracking.confirmAdminPassPrefix')}<strong className="text-slate-700 dark:text-slate-200">@{adminUsername}</strong>{t('rdaTracking.toOpenRdaTracking')}</p>
          </div>
        </div>

        {unlockError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{unlockError}</span>
          </div>
        )}

        <form onSubmit={handleAdminUnlock} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {t('rdaTracking.adminPassword')}</label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={unlockShowPass ? 'text' : 'password'}
                value={unlockPassword}
                onChange={(e) => setUnlockPassword(e.target.value)}
                placeholder={t('rdaTracking.enterPassword')}
                className="w-full pl-9 pr-10 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500 min-h-[44px]"
                required
                autoFocus
              />
              <button
                type="button"
                onClick={() => setUnlockShowPass((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label={t('rdaTracking.togglePasswordVis')}
              >
                {unlockShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            disabled={isUnlocking}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm transition cursor-pointer disabled:opacity-50 min-h-[44px]"
          >
            {isUnlocking ? t('rdaTracking.verifying') : t('rdaTracking.unlockRdaTracking')}
          </button>
        </form>
      </div>
    );
  }

  const profile = getTrackingSessionProfile();
  const canUpdate = data?.canUpdate ?? profile?.canUpdate ?? false;
  const statusEntries = Object.entries(data?.statusCounts || {}).sort((a, b) => b[1] - a[1]);

  // Sleek Single-Elevation RDA Card with Connected 3-Stop Transit Track (Zero Nested Cards)
  const renderRdaCard = (group: RdaTrackingGroup, focusedWarehouse?: WarehouseKey | null) => {
    const st = getStatusVisual(group.status);
    const latest = getLatestWarehouseArrival(group);
    const currentWh: WarehouseKey | null =
      focusedWarehouse ||
      (warehouseTab === 'PEMBA' || warehouseTab === 'MAPUTO' || warehouseTab === 'ITALY'
        ? warehouseTab
        : latest.warehouse);

    const cardSurfaceClass = group.isOverdue
      ? 'border-rose-300 dark:border-rose-500/50 bg-white dark:bg-slate-900 hover:border-rose-400 dark:hover:border-rose-400'
      : group.isHighWaitingPo
        ? 'border-amber-300 dark:border-amber-500/50 bg-white dark:bg-slate-900 hover:border-amber-400 dark:hover:border-amber-400'
        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700';

    const stops: WarehouseKey[] = ['ITALY', 'MAPUTO', 'PEMBA'];

    return (
      <button
        key={`${focusedWarehouse || warehouseTab}-${group.rdaNo}`}
        type="button"
        onClick={() => openDetail(group)}
        className={`group text-left w-full rounded-xl border p-4 transition-colors duration-150 cursor-pointer flex flex-col justify-between gap-3.5 focus-visible:outline-2 focus-visible:outline-amber-500 ${cardSurfaceClass}`}
      >
        {/* Header: Direct Lead (Nº RDA + Quiet Metadata + Semantic Status) */}
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight font-mono tabular-nums">
                  {group.rdaNo}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {group.itemCount} {group.itemCount === 1 ? 'linha' : 'linhas'}
                </span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
                <span>{t('bottomNav.rda')} {group.rdaDate || '—'}</span>
                <span aria-hidden="true">·</span>
                <span>{t('rdaTracking.projAbbr')} {group.project || '—'}</span>
                {group.assetNo && group.assetNo !== 'N/A' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="truncate max-w-[140px]">Asset {group.assetNo}</span>
                  </>
                )}
              </div>
            </div>

            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold tracking-tight shrink-0 whitespace-nowrap ${st.chipClass}`}
            >
              {st.label}
            </span>
          </div>

          {/* Unboxed Risk Line (only when overdue or high waiting PO) */}
          {(group.isOverdue || group.isHighWaitingPo) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs font-semibold tabular-nums">
              {group.isOverdue && (
                <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('rdaTracking.overdueEtaColonPlus')}{group.prevVencida}d</span>
                </span>
              )}
              {group.isHighWaitingPo && (
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('rdaTracking.poWaitColon')} {group.daysWaitingPo}d</span>
                </span>
              )}
            </div>
          )}
        </div>

        {/* Clean 2x2 Key Logistics Metadata (Hairline top divider, no inner boxes) */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">{t('rdaTracking.requestorEn')}</div>
            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {group.requestor || '—'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">{t('inv.supplier')}</div>
            <div className="font-semibold text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {group.supplierAprov || '—'}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">{t('rdaTracking.poNoDate')}</div>
            <div className="font-medium text-slate-800 dark:text-slate-200 truncate font-mono tabular-nums mt-0.5">
              {group.poNo || '—'}
              {group.poDate ? ` · ${group.poDate}` : ''}
            </div>
          </div>

          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.etaPoWaitCol')}</div>
            <div className="font-medium text-slate-800 dark:text-slate-200 truncate tabular-nums mt-0.5">
              <span>{group.prevEntrega || '—'}</span>
              <span className="text-slate-400"> · </span>
              <span className={group.isHighWaitingPo ? 'text-amber-700 dark:text-amber-400 font-bold' : ''}>
                {group.daysWaitingPo}d
              </span>
            </div>
          </div>
        </div>

        {/* Connected 3-Stop Corridor Track (W.H Italy — W.H Maputo — W.H Pemba) */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80">
          <div className="relative grid grid-cols-3 gap-2">
            {/* Connecting Rail */}
            <div
              className="absolute top-[11px] left-[16%] right-[16%] h-px bg-slate-200 dark:bg-slate-800 pointer-events-none"
              aria-hidden="true"
            />
            {stops.map((whKey) => {
              const meta = WAREHOUSE_META[whKey];
              const dateVal = group[meta.field];
              const isArrived = Boolean(dateVal);
              const isLatest = latest.warehouse === whKey && isArrived;
              const isCurrent = currentWh === whKey && isArrived;

              return (
                <div key={whKey} className="relative flex flex-col items-center text-center min-w-0">
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold transition-transform z-10 ${
                      isLatest || isCurrent
                        ? meta.nodeActiveClass
                        : isArrived
                          ? meta.nodeReachedClass
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {isArrived ? <Check className="w-3.5 h-3.5" /> : meta.stepNum}
                  </div>
                  <span
                    className={`mt-1.5 text-[11px] font-semibold truncate max-w-full ${
                      isLatest || isCurrent
                        ? meta.textClass
                        : isArrived
                          ? 'text-slate-700 dark:text-slate-300'
                          : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {meta.shortLabel}
                  </span>
                  <span
                    className={`text-[11px] font-mono tabular-nums truncate max-w-full ${
                      isArrived
                        ? 'font-semibold text-slate-900 dark:text-white'
                        : 'text-slate-400 dark:text-slate-600'
                    }`}
                  >
                    {dateVal || '—'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Action Line */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <span className="text-slate-500 dark:text-slate-400 truncate tabular-nums">
            {isReceivedStatus(group.status) ? (
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('rdaTracking.closedReceivedFinal')}</span>
              </span>
            ) : group.entradaPemba ? (
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {t('rdaTracking.inPembaReadyClose')}</span>
            ) : latest.warehouse ? (
              <>
                {t('rdaTracking.currentLocColon')}{' '}
                <strong className={WAREHOUSE_META[latest.warehouse].textClass}>
                  {WAREHOUSE_META[latest.warehouse].label}
                </strong>
              </>
            ) : (
              t('rdaTracking.noRecordedEntry')
            )}
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors shrink-0 whitespace-nowrap">
            <span>
              {canUpdate
                ? !isReceivedStatus(group.status) && group.entradaPemba
                  ? t('common.close')
                  : t('rdaTracking.refresh')
                : t('common.details')}
            </span>
            <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </button>
    );
  };

  const dateFilterLabel =
    warehouseTab === 'PEMBA'
      ? 'Entrada W.H Pemba'
      : warehouseTab === 'MAPUTO'
        ? 'Entrada W.H Maputo'
        : warehouseTab === 'ITALY'
          ? 'Entrada W.H Italy'
          : sortBasis === 'ARRIVAL_DATE'
            ? 'Data Entrada / RDA'
            : 'Data RDA';

  return (
    <div className="w-full space-y-5">
      {/* 1. CLEAN PAGE HEADER STRIP */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight text-balance">
              {t('rdaTracking.rdaTrackingPemba')}</h1>
            <span className="px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
              {t('rdaTracking.finalDestPemba')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <span>
              {data ? `${data.totalRdas} RDAs · ${data.totalLines} linhas` : t('rdaTracking.loadingSheet')}
            </span>
            {data?.fetchedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {t('rdaTracking.updatedAt')}{' '}
                  {new Date(data.fetchedAt).toLocaleTimeString(getActiveLocale(), {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span
              className={
                canUpdate
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }
            >
              {canUpdate ? t('rdaTracking.editingAuthorized') : t('rdaTracking.readOnly')}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px] ${
              autoRefresh
                ? 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                : 'bg-transparent border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
            title={t('rdaTracking.autoRefresh60s')}
          >
            {t('rdaTracking.auto60s')} {autoRefresh ? t('rdaTracking.on') : t('rdaTracking.off')}
          </button>
          <button
            type="button"
            onClick={() => loadRdas(true, false)}
            disabled={refreshing || loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? t('settings.updating') : t('rdaTracking.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Admin-only sync notice with 1-click Code.gs v3.1 copy & reconnect */}
      {data?.warning && !isolatedMode && (
        <div className="px-4 py-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span className="leading-relaxed">{data.warning}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(getOfficialAppsScriptCode('PEMBA'));
                    setCopiedScriptV31(true);
                    setShowSyncGuide(true);
                    setTimeout(() => setCopiedScriptV31(false), 3000);
                  } catch {
                    setShowSyncGuide(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold text-[11px] hover:opacity-90 transition cursor-pointer whitespace-nowrap"
              >
                {copiedScriptV31 ? <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedScriptV31 ? t('rdaTracking.codeGsPembaCopied') : t('rdaTracking.copyCodeGsPemba')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSyncGuide((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white/70 dark:bg-slate-900/60 text-amber-900 dark:text-amber-200 font-semibold text-[11px] hover:bg-white dark:hover:bg-slate-900 transition cursor-pointer whitespace-nowrap"
              >
                {showSyncGuide ? t('rdaTracking.hideSteps') : t('rdaTracking.howToUpdate')}
              </button>
              <button
                type="button"
                onClick={() => loadRdas(true, false)}
                disabled={refreshing || loading}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                <span>{t('rdaTracking.testAndReconnect')}</span>
              </button>
            </div>
          </div>

          {showSyncGuide && (
            <ol className="text-[11px] text-amber-900/90 dark:text-amber-200/90 space-y-1 list-decimal pl-5 pt-2 border-t border-amber-200/70 dark:border-amber-800/50">
              <li>Abra <strong>{t('rdaTracking.onlyPembaSheet')}</strong> {t('rdaTracking.inSheetsClick')} <strong>{t('rdaTracking.extensionsAppsScript')}</strong>.</li>
              <li>{t('rdaTracking.inFile')} <code className="font-mono font-semibold">Code.gs</code>{t('rdaTracking.selectAllPrefix')}<strong>Ctrl+A</strong>{t('rdaTracking.pasteCode')} <strong>v3.1 (Pemba)</strong> {t('rdaTracking.copiedAndSave')}<strong>Ctrl+S</strong>).</li>
              <li>{t('rdaTracking.clickOn')} <strong>{t('rdaTracking.deployStepsLong')}</strong>.</li>
              <li>{t('rdaTracking.comeBackAndClick')} <strong>{t('rdaTracking.testAndReconnect')}</strong> {t('rdaTracking.warningDisappearsNote')}</li>
            </ol>
          )}
        </div>
      )}

      {/* INDEPENDENT MODULE SUB-NAVIGATION (DASHBOARD KPI | MATERIAL EM TRÂNSITO | RASTREIO | MATERIAIS PARADOS) */}
      <nav
        aria-label={t('rdaTracking.areasTitle')}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
      >
        <div className="grid grid-cols-2 sm:inline-flex items-center gap-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={workspaceSection === 'DASHBOARD'}
            onClick={() => setWorkspaceSection('DASHBOARD')}
            className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap min-h-[42px] ${
              workspaceSection === 'DASHBOARD'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            <span>{t('rdaTracking.kpiDashboard')}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceSection === 'IN_TRANSIT'}
            onClick={() => {
              if (isReceivedStatus(statusFilter) || isCancelledStatus(statusFilter)) {
                setStatusFilter('TODOS');
              }
              setWorkspaceSection('IN_TRANSIT');
            }}
            className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap tabular-nums min-h-[42px] ${
              workspaceSection === 'IN_TRANSIT'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Truck className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('rdaTracking.inTransitTitle')}</span>
            <span
              className={
                workspaceSection === 'IN_TRANSIT'
                  ? 'opacity-90'
                  : 'text-indigo-600 dark:text-indigo-400'
              }
            >
              ({inTransitTotalCount})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceSection === 'TRACKING'}
            onClick={() => setWorkspaceSection('TRACKING')}
            className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap tabular-nums min-h-[42px] ${
              workspaceSection === 'TRACKING'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span>{t('rdaTracking.tracking')}</span>
            <span className="opacity-70">({baseFilteredGroups.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={workspaceSection === 'BOTTLENECKS'}
            onClick={() => {
              setBottleneckStageFilter('ALL');
              setWorkspaceSection('BOTTLENECKS');
            }}
            className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap tabular-nums min-h-[42px] ${
              workspaceSection === 'BOTTLENECKS'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Hourglass className="w-4 h-4 shrink-0" />
            <span className="truncate">{t('rdaTracking.heldMaterials')}</span>
            <span
              className={
                workspaceSection === 'BOTTLENECKS'
                  ? 'opacity-75'
                  : analytics.overdueCount > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'opacity-70'
              }
            >
              ({analytics.stuckItems.length})
            </span>
          </button>
        </div>

        {/* Dynamic Scope Filters (always live on Dashboard & Bottlenecks tabs) */}
        {workspaceSection !== 'TRACKING' && workspaceSection !== 'IN_TRANSIT' && (
          <div className="flex flex-wrap items-center gap-2 px-1 sm:px-2">
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              aria-label={t('rdaTracking.filterByProject')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 min-h-[36px] max-w-[165px]"
            >
              <option value="TODOS">{t('rdaTracking.allProjects')}</option>
              {(data?.facets.projects || []).map((p) => (
                <option key={p} value={p}>
                  {t('rdaTracking.projAbbr')} {p}
                </option>
              ))}
            </select>

            <select
              value={supplierFilter}
              onChange={(e) => setSupplierFilter(e.target.value)}
              aria-label={t('rdaTracking.filterBySupplier')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 min-h-[36px] max-w-[180px]"
            >
              <option value="TODOS">{t('rdaTracking.allSuppliersShort')}</option>
              {(data?.facets.suppliers || []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={requestorFilter}
              onChange={(e) => setRequestorFilter(e.target.value)}
              aria-label={t('rdaTracking.filterByRequestor')}
              className="hidden md:block px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 min-h-[36px] max-w-[165px]"
            >
              <option value="TODOS">{t('rdaTracking.allRequestorsShort')}</option>
              {(data?.facets.requestors || []).map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {(activeFiltersCount > 0 || searchQuery) && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer whitespace-nowrap min-h-[36px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('common.clear')}</span>
              </button>
            )}
          </div>
        )}
      </nav>

      {/* Global Error State */}
      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => loadRdas(true, false)}
            className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer shrink-0"
          >
            {t('rdaTracking.tryAgain')}</button>
        </div>
      )}

      {/* TAB 1: DYNAMIC KPI & BOTTLENECK DASHBOARD */}
      {workspaceSection === 'DASHBOARD' && (
        loading && !data ? (
          <div className="space-y-4">
            <div className="h-28 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-24 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
              <div className="xl:col-span-7 h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
              <div className="xl:col-span-5 h-72 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
            </div>
          </div>
        ) : (
          <RdaTrackingDashboardPanel
            analytics={analytics}
            groups={baseFilteredGroups}
            onDrillDownStage={handleDrillDownStage}
            onDrillDownOverdue={handleDrillDownOverdue}
            onFilterSupplier={handleFilterSupplier}
            onFilterProject={handleFilterProject}
            onOpenRda={openDetail}
            onOpenBottlenecksTab={() => {
              setBottleneckStageFilter('ALL');
              setWorkspaceSection('BOTTLENECKS');
            }}
            onOpenInTransitTab={() => {
              if (isReceivedStatus(statusFilter) || isCancelledStatus(statusFilter)) {
                setStatusFilter('TODOS');
              }
              setWarehouseTab('ALL');
              setWorkspaceSection('IN_TRANSIT');
            }}
          />
        )
      )}

      {/* TAB 3: DEDICATED STUCK MATERIALS / BOTTLENECK PRIORITY QUEUE */}
      {workspaceSection === 'BOTTLENECKS' && (
        loading && !data ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-20 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
              />
            ))}
          </div>
        ) : (
          <RdaTrackingBottlenecksPanel
            key={bottleneckStageFilter}
            analytics={analytics}
            initialStageFilter={bottleneckStageFilter}
            onOpenRda={openDetail}
          />
        )
      )}

      {/* TAB 2 & IN_TRANSIT: OPERATIONAL TRACKING & MATERIAL EM TRÂNSITO */}
      {(workspaceSection === 'TRACKING' || workspaceSection === 'IN_TRANSIT') && (
        <>
      {/* 2. UNIFIED LOGISTICS CORRIDOR SELECTOR (SINGLE-ELEVATION STRIP, HAIRLINE DIVIDERS) */}
      <section
        aria-label={
          isInTransitTab
            ? t('rdaTracking.inTransitNotReceivedDesc')
            : t('rdaTracking.latestLocActiveRdas')
        }
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        {/* Strip Top Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {isInTransitTab ? (
              <Truck className="w-4 h-4 text-indigo-500 shrink-0" />
            ) : (
              <MapPin className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                {isInTransitTab
                  ? t('rdaTracking.inTransitFullTitle')
                  : onlyActiveRdas
                    ? t('rdaTracking.latestLocActiveTitle')
                    : t('rdaTracking.latestLocAllTitle')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isInTransitTab
                  ? t('rdaTracking.inTransitListDesc')
                  : t('rdaTracking.filterLatestWarehouseDesc')}
              </p>
            </div>
          </div>

          {isInTransitTab ? (
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap shrink-0">
              {t('rdaTracking.excludesReceivedCancelled')}</span>
          ) : (
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setOnlyActiveRdas(true);
                  if (isCancelledStatus(statusFilter)) setStatusFilter('TODOS');
                }}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  onlyActiveRdas
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t('rdaTracking.activeOnly')}</button>
              <button
                type="button"
                onClick={() => setOnlyActiveRdas(false)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  !onlyActiveRdas
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                Todas{cancelledTotalCount > 0 ? ` (+${cancelledTotalCount} canc.)` : ''}
              </button>
            </div>
          )}
        </div>

        {/* 5 Corridor Segments Divided by Hairlines */}
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800"
          role="radiogroup"
          aria-label={t('rdaTracking.selectLatestLocation')}
        >
          {/* Segment 0: Todas Ativas / Todo Material em Trânsito */}
          <button
            type="button"
            role="radio"
            aria-checked={warehouseTab === 'ALL'}
            onClick={() => {
              setWarehouseTab('ALL');
              if (layoutMode === 'BOARD') setLayoutMode('BY_DATE');
            }}
            className={`relative text-left px-4 py-3.5 transition-colors cursor-pointer ${
              warehouseTab === 'ALL'
                ? 'bg-slate-900/5 dark:bg-white/5'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {isInTransitTab
                ? t('rdaTracking.allMaterialInTransit')
                : onlyActiveRdas
                  ? t('rdaTracking.allActive')
                  : t('rdaTracking.allRdas')}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                {warehouseStats.all}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                {isInTransitTab ? t('rdaTracking.notReceived') : t('rdaTracking.global')}
              </span>
            </div>
            {warehouseTab === 'ALL' && (
              <span className="absolute inset-x-0 bottom-0 h-[3px] bg-slate-900 dark:bg-white" />
            )}
          </button>

          {/* Segments 1..3: Entrada W.H Italy -> W.H Maputo -> W.H Pemba */}
          {(['ITALY', 'MAPUTO', 'PEMBA'] as WarehouseKey[]).map((key) => {
            const meta = WAREHOUSE_META[key];
            const isSelected = warehouseTab === key;
            const count =
              key === 'ITALY'
                ? warehouseStats.italy
                : key === 'MAPUTO'
                  ? warehouseStats.maputo
                  : warehouseStats.pemba;
            const latestDate =
              key === 'ITALY'
                ? warehouseStats.latestItalyStr
                : key === 'MAPUTO'
                  ? warehouseStats.latestMaputoStr
                  : warehouseStats.latestPembaStr;
            const segmentRoleLabel =
              isInTransitTab && key === 'PEMBA' ? t('rdaTracking.readyToClose') : t(meta.roleLabel);

            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  setWarehouseTab(key);
                  if (layoutMode === 'BOARD') setLayoutMode('BY_DATE');
                }}
                className={`relative text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  isSelected
                    ? meta.activeBgClass
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-[11px] font-bold truncate ${meta.textClass}`}>
                    {meta.stepNum}. {meta.label} · {segmentRoleLabel}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                    {count}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                    {latestDate || t('rdaTracking.noEntries')}
                  </span>
                </div>
                {isSelected && (
                  <span className={`absolute inset-x-0 bottom-0 h-[3px] ${meta.indicatorClass}`} />
                )}
              </button>
            );
          })}

          {/* Segment 4: Sem Entrada W.H */}
          <button
            type="button"
            role="radio"
            aria-checked={warehouseTab === 'PENDING_ARRIVAL'}
            onClick={() => {
              setWarehouseTab('PENDING_ARRIVAL');
              if (layoutMode === 'BOARD') setLayoutMode('BY_DATE');
            }}
            className={`relative text-left px-4 py-3.5 transition-colors cursor-pointer col-span-2 sm:col-span-1 ${
              warehouseTab === 'PENDING_ARRIVAL'
                ? 'bg-amber-50 dark:bg-amber-950/35'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400 truncate">
              {t('rdaTracking.noWhEntry')}</div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                {warehouseStats.pendingArrival}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t('rdaTracking.waiting')}</span>
            </div>
            {warehouseTab === 'PENDING_ARRIVAL' && (
              <span className="absolute inset-x-0 bottom-0 h-[3px] bg-amber-500" />
            )}
          </button>
        </div>
      </section>

      {/* 3. WORKSPACE TOOLBAR (SEARCH + LAYOUT MODES + CHRONOLOGICAL SORT + FILTERS) */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('rdaTracking.searchRdaFullPlaceholder')}
              className="w-full pl-10 pr-9 py-2.5 text-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-amber-500 min-h-[44px]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label={t('rdaTracking.clearSearch')}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Controls Group */}
          <div className="flex flex-wrap items-center gap-2">
            {/* 3-Way Layout Switcher: Por Data | Tabela | 3 Armazéns */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setLayoutMode('BY_DATE')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[34px] ${
                  layoutMode === 'BY_DATE'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>{t('rdaTracking.byDate')}</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('TABLE')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[34px] ${
                  layoutMode === 'TABLE'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>{t('rdaTracking.table')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setLayoutMode('BOARD');
                  setWarehouseTab('ALL');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 min-h-[34px] ${
                  layoutMode === 'BOARD'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>{t('rdaTracking.threeWarehouses')}</span>
              </button>
            </div>

            {warehouseTab === 'ALL' && layoutMode !== 'BOARD' && (
              <select
                value={sortBasis}
                onChange={(e) => setSortBasis(e.target.value as SortBasis)}
                aria-label={t('rdaTracking.sortCriteria')}
                className="px-3 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 min-h-[44px] cursor-pointer"
              >
                <option value="ARRIVAL_DATE">{t('rdaTracking.byWhEntry')}</option>
                <option value="RDA_DATE">{t('rdaTracking.byRdaDate')}</option>
                <option value="PREV_ENTREGA">{t('rdaTracking.byEta')}</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => setSortOrder((prev) => (prev === 'DESC' ? 'ASC' : 'DESC'))}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-amber-500/60 transition cursor-pointer whitespace-nowrap shrink-0 min-h-[44px]"
              title={t('rdaTracking.invertChronoOrder')}
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-amber-500" />
              <span>{sortOrder === 'DESC' ? t('rdaTracking.newest') : t('rdaTracking.oldest')}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold border transition cursor-pointer whitespace-nowrap shrink-0 min-h-[44px] ${
                showFilters || activeFiltersCount > 0
                  ? 'bg-amber-500/12 border-amber-500/40 text-amber-800 dark:text-amber-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>{t('cat.filters')}{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
            </button>

            {(activeFiltersCount > 0 || searchQuery) && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer whitespace-nowrap shrink-0 min-h-[44px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('common.clear')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Interactive Status & Priority Filter Row */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => {
              setStatusFilter('TODOS');
              setOnlyOverdue(false);
              setOnlyHighWaiting(false);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums min-h-[34px] ${
              statusFilter === 'TODOS' && !onlyOverdue && !onlyHighWaiting
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            {isInTransitTab
              ? t('rdaTracking.allInTransitCount', { count: inTransitTotalCount })
              : `${t('common.all')} (${data?.totalRdas ?? 0})`}
          </button>

          {statusEntries
            .filter(([st]) =>
              isInTransitTab ? !isReceivedStatus(st) && !isCancelledStatus(st) : true
            )
            .map(([st, count]) => {
              const active = statusFilter === st;
              const vis = getStatusVisual(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    const next = active ? 'TODOS' : st;
                    setStatusFilter(next);
                    if (next !== 'TODOS' && isCancelledStatus(next)) {
                      setOnlyActiveRdas(false);
                    }
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums min-h-[34px] ${
                    active
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span>{vis.label}</span>
                  <span className="ml-1.5 opacity-65">{count}</span>
                </button>
              );
            })}

          {(data?.overdueCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setOnlyOverdue((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums min-h-[34px] ${
                onlyOverdue
                  ? 'bg-rose-600 text-white'
                  : 'bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{t('rdaTracking.overduePrefix')}{data?.overdueCount})</span>
            </button>
          )}

          {(data?.highWaitingPoCount ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => setOnlyHighWaiting((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums min-h-[34px] ${
                onlyHighWaiting
                  ? 'bg-amber-600 text-white'
                  : 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{t('rdaTracking.poWaitParen')}{data?.highWaitingPoCount})</span>
            </button>
          )}
        </div>

        {/* Collapsible Advanced Filters Panel */}
        {showFilters && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t('rda.status')}</label>
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  if (isCancelledStatus(e.target.value)) setOnlyActiveRdas(false);
                }}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              >
                <option value="TODOS">
                  {isInTransitTab ? t('rdaTracking.allInTransit') : t('rdaTracking.allStatuses')}
                </option>
                {statusEntries
                  .filter(([st]) =>
                    isInTransitTab ? !isReceivedStatus(st) && !isCancelledStatus(st) : true
                  )
                  .map(([st, count]) => (
                    <option key={st} value={st}>
                      {getStatusVisual(st).label} ({count})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t('rdaTracking.projectEn')}</label>
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              >
                <option value="TODOS">{t('rdaTracking.allProjects')}</option>
                {(data?.facets.projects || []).map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t('rdaTracking.supplierEn')}</label>
              <select
                value={supplierFilter}
                onChange={(e) => setSupplierFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              >
                <option value="TODOS">{t('rdaTracking.allSuppliers')}</option>
                {(data?.facets.suppliers || []).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t('rdaTracking.requestorEn')}</label>
              <select
                value={requestorFilter}
                onChange={(e) => setRequestorFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              >
                <option value="TODOS">{t('rdaTracking.allRequestors')}</option>
                {(data?.facets.requestors || []).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {dateFilterLabel} {t('rdaTracking.fromParen')}</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {dateFilterLabel} {t('rdaTracking.toParen')}</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white min-h-[40px]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-56 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 animate-pulse space-y-3"
            >
              <div className="flex justify-between">
                <div className="h-5 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
                <div className="h-5 w-16 bg-slate-200 dark:bg-slate-800 rounded" />
              </div>
              <div className="h-3.5 w-2/3 bg-slate-100 dark:bg-slate-800/70 rounded" />
              <div className="grid grid-cols-2 gap-3 pt-3">
                <div className="h-9 bg-slate-100 dark:bg-slate-800/60 rounded" />
                <div className="h-9 bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-3">
                <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
                <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
                <div className="h-10 bg-slate-100 dark:bg-slate-800/60 rounded" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State */}
      {!loading && data && layoutMode !== 'BOARD' && organizedGroups.length === 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <Package className="w-9 h-9 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {warehouseTab === 'PEMBA'
              ? t('rdaTracking.noActiveRdaPemba')
              : warehouseTab === 'MAPUTO'
                ? t('rdaTracking.noActiveRdaMaputo')
                : warehouseTab === 'ITALY'
                  ? t('rdaTracking.noActiveRdaItaly')
                  : t('rdaTracking.noRdaFound')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {data.totalRdas === 0
              ? !isolatedMode && data.source === 'SHEETS_RDA_SYNC'
                ? t('rdaTracking.sheetTabNotFound', { sheet: data.sheetName || 'RASTREIO RDA' })
                : isolatedMode
                  ? t('rdaTracking.noRdasAvailableYet')
                  : t('rdaTracking.sheetTabEmpty', { sheet: data.sheetName || 'RASTREIO RDA' })
              : warehouseTab !== 'ALL'
                ? t('rdaTracking.noLatestWarehouseExplain')
                : t('rdaTracking.noRdaMatchesFilters')}
          </p>
          {(activeFiltersCount > 0 || searchQuery) && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
            >
              {t('rdaTracking.viewAllRdas')}</button>
          )}
        </div>
      )}

      {/* Quiet Summary Context Line */}
      {!loading &&
        data &&
        (layoutMode === 'BOARD' ? activeWorkspaceGroups.length > 0 : organizedGroups.length > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-0.5 tabular-nums">
            <span>
              {layoutMode === 'BOARD' ? (
                <>
                  {isInTransitTab
                    ? t('rdaTracking.inTransitByCurrentLoc')
                    : onlyActiveRdas
                      ? t('rdaTracking.latestLocActiveParen')
                      : t('rdaTracking.latestLocAllParen')}{' '}
                  ·{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {t('rdaTracking.italyParen')}{warehouseStats.italy})
                  </strong>{' '}
                  ·{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {t('rdaTracking.maputoParen')}{warehouseStats.maputo})
                  </strong>{' '}
                  ·{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {t('rdaTracking.pembaParen')}{warehouseStats.pemba})
                  </strong>
                </>
              ) : (
                <>
                  {t('common.showing')}{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {organizedGroups.length}
                  </strong>{' '}
                  {t('common.of')} {warehouseStats.all}{' '}
                  {isInTransitTab
                    ? t('rdaTracking.rdasInTransitNotReceived')
                    : onlyActiveRdas
                      ? t('rdaTracking.activeRdasPlural')
                      : 'RDAs'}
                  {warehouseTab === 'PEMBA' &&
                    (isInTransitTab
                      ? t('rdaTracking.dotInPembaToClose')
                      : t('rdaTracking.dotCurrentLocPemba'))}
                  {warehouseTab === 'MAPUTO' && t('rdaTracking.dotCurrentLocMaputo')}
                  {warehouseTab === 'ITALY' && t('rdaTracking.dotCurrentLocItaly')}
                  {warehouseTab === 'PENDING_ARRIVAL' && t('rdaTracking.dotNoWarehouseEntry')}
                  {warehouseTab === 'ALL' &&
                    sortBasis === 'ARRIVAL_DATE' &&
                    t('rdaTracking.dotSortedChronoLatest')}
                </>
              )}
            </span>
            <span className="hidden sm:inline">
              {t('rdaTracking.selectRdaPrompt')}</span>
          </div>
        )}

      {/* LAYOUT 1: CHRONOLOGICAL BY ENTRY DATE (POR DATA) */}
      {!loading && data && layoutMode === 'BY_DATE' && dateSections.length > 0 && (
        <div className="space-y-6">
          {dateSections.map((section) => {
            const activeMeta =
              warehouseTab === 'PEMBA' || warehouseTab === 'MAPUTO' || warehouseTab === 'ITALY'
                ? WAREHOUSE_META[warehouseTab]
                : null;

            return (
              <section key={section.key} className="space-y-3">
                <div className="flex items-center gap-3 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <CalendarDays
                    className={`w-4 h-4 shrink-0 ${
                      activeMeta
                        ? activeMeta.textClass
                        : section.ms !== null
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {section.title}
                    </h3>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      · {section.groups.length} {section.groups.length === 1 ? t('bottomNav.rda') : 'RDAs'}
                      {activeMeta ? ` · ${activeMeta.label}` : ''}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {section.groups.map((group) => renderRdaCard(group))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* LAYOUT 2: HIGH-DENSITY LOGISTICS TABLE (TABELA) */}
      {!loading && data && layoutMode === 'TABLE' && organizedGroups.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">{t('modal.nRDA')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.poNoDate')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.requestorProject')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('inv.supplier')}</th>
                  <th className="py-3 px-3 whitespace-nowrap text-indigo-700 dark:text-indigo-300">
                    W.H Italy
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-sky-700 dark:text-sky-300">
                    W.H Maputo
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-emerald-700 dark:text-emerald-300">
                    W.H Pemba
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap text-right">{t('rdaTracking.etaOverdueCol')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rda.status')}</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">{t('rdaTracking.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {organizedGroups.map((group) => {
                  const st = getStatusVisual(group.status);
                  const latest = getLatestWarehouseArrival(group);
                  return (
                    <tr
                      key={group.rdaNo}
                      onClick={() => openDetail(group)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {group.rdaNo}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {group.rdaDate || '—'} · {group.itemCount}{' '}
                          {group.itemCount === 1 ? 'linha' : 'linhas'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="font-medium text-slate-800 dark:text-slate-200 max-w-[140px] truncate">
                          {group.poNo || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {group.poDate || t('rdaTracking.noPo')}
                          {group.isHighWaitingPo && (
                            <span className="ml-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                              ({group.daysWaitingPo}d)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[180px]">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {group.requestor || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {t('rdaTracking.projAbbr')} {group.project || '—'}
                          {group.assetNo && group.assetNo !== 'N/A' ? ` · ${group.assetNo}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-[170px]">
                        <div className="text-slate-700 dark:text-slate-300 truncate">
                          {group.supplierAprov || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <span
                          className={
                            latest.warehouse === 'ITALY'
                              ? 'font-bold text-indigo-700 dark:text-indigo-300'
                              : group.entradaItaly
                                ? 'text-slate-700 dark:text-slate-300'
                                : 'text-slate-400 dark:text-slate-600'
                          }
                        >
                          {group.entradaItaly || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <span
                          className={
                            latest.warehouse === 'MAPUTO'
                              ? 'font-bold text-sky-700 dark:text-sky-300'
                              : group.entradaMaputo
                                ? 'text-slate-700 dark:text-slate-300'
                                : 'text-slate-400 dark:text-slate-600'
                          }
                        >
                          {group.entradaMaputo || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <span
                          className={
                            latest.warehouse === 'PEMBA'
                              ? 'font-bold text-emerald-700 dark:text-emerald-300'
                              : group.entradaPemba
                                ? 'text-slate-700 dark:text-slate-300'
                                : 'text-slate-400 dark:text-slate-600'
                          }
                        >
                          {group.entradaPemba || '—'}
                        </span>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">
                          {group.prevEntrega || '—'}
                        </div>
                        {group.isOverdue && (
                          <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                            +{group.prevVencida}{t('rdaTracking.dLate')}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${st.chipClass}`}
                        >
                          {st.label}
                        </span>
                        {!isReceivedStatus(group.status) && group.entradaPemba && (
                          <div className="text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                            {t('rdaTracking.readyToClose')}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-400">
                          <span>
                            {canUpdate
                              ? !isReceivedStatus(group.status) && group.entradaPemba
                                ? t('common.close')
                                : t('rdaTracking.refresh')
                              : 'Ver'}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LAYOUT 3: 3-WAREHOUSE MOST-RECENT LOCATION BOARD (ITALY | MAPUTO | PEMBA) */}
      {!loading && data && layoutMode === 'BOARD' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          {warehouseBoardColumns.map(({ meta, items }) => (
            <div
              key={meta.key}
              className="rounded-2xl bg-slate-100/70 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 overflow-hidden"
            >
              <div
                className={`px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 ${meta.subtleBgClass}`}
              >
                <div className="min-w-0">
                  <div className={`text-sm font-bold flex items-center gap-2 ${meta.textClass}`}>
                    <span>
                      {meta.stepNum}. {meta.label} ({t(meta.roleLabel)})
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('rdaTracking.whereMaterialIsNow')} {sortOrder === 'DESC' ? t('rdaTracking.newestLower') : t('rdaTracking.oldestLower')}
                  </p>
                </div>
                <span className="text-lg font-extrabold text-slate-900 dark:text-white tabular-nums shrink-0">
                  {items.length}
                </span>
              </div>

              <div className="p-3">
                {items.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-slate-400 dark:text-slate-500">
                    {t('rdaTracking.noRdasLatestIn')} {meta.label}.
                  </div>
                ) : (
                  <div className="space-y-3 max-h-[72vh] overflow-y-auto pr-0.5">
                    {items.map((group) => renderRdaCard(group, meta.key))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
        </>
      )}

      {/* 4. SLIDE-OVER INSPECTION & UPDATE DRAWER (Portaled to document.body so viewport anchoring never breaks on long lists) */}
      {selectedGroup &&
        activeItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-stretch sm:justify-end"
            onClick={closeDetail}
          >
            <div
              className="w-full sm:max-w-2xl lg:max-w-3xl h-[94dvh] sm:h-[100dvh] bg-white dark:bg-slate-900 border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-none shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white font-mono tabular-nums">
                      {selectedGroup.rdaNo}
                    </h2>
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                        getStatusVisual(activeItem.status || selectedGroup.status).chipClass
                      }`}
                    >
                      {getStatusVisual(activeItem.status || selectedGroup.status).label}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {selectedGroup.itemCount}{' '}
                      {selectedGroup.itemCount === 1 ? 'item' : 'itens'}
                    </span>
                    {selectedGroup.itemCount > 1 && (() => {
                      const recCount = selectedGroup.items.filter((it) =>
                        isReceivedStatus(it.status)
                      ).length;
                      if (recCount > 0 && recCount < selectedGroup.itemCount) {
                        return (
                          <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 tabular-nums">
                            {recCount}/{selectedGroup.itemCount} recebidos
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {selectedGroup.requestor || t('rdaTracking.noRequestor')} {t('rdaTracking.dotProj')}{' '}
                    {selectedGroup.project || '—'} · {selectedGroup.supplierAprov || t('rdaTracking.noSupplier')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeDetail}
                  className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                  aria-label={t('rdaTracking.closePanel')}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Scrollable Body */}
              <div ref={drawerBodyRef} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* 1. Dedicated Visual Logistics Timeline (Origem -> Pontos de Trânsito -> Destino Final) */}
              <RdaTrackingTimeline group={selectedGroup} item={activeItem} />

              {/* 2. Read-only Sheet Reference Data (Clean 4-column Key/Value Grid) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 py-4 border-y border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <div className="text-[11px] text-slate-400">{t('rda.date')}</div>
                  <div className="font-semibold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {activeItem.rdaDate || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">{t('rdaTracking.poNoDate')}</div>
                  <div className="font-semibold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5 truncate">
                    {activeItem.poNo || '—'} {activeItem.poDate ? `· ${activeItem.poDate}` : ''}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">{t('rdaTracking.assetNo')}</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                    {activeItem.assetNo || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">{t('rdaTracking.expectedDelivery')}</div>
                  <div className="font-semibold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {activeItem.prevEntrega || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> {t('rdaTracking.poWait')}</div>
                  <div
                    className={`font-bold tabular-nums mt-0.5 ${
                      activeItem.daysWaitingPo >= 15
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {activeItem.daysWaitingPo} dias
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> {t('rdaTracking.overdueEta')}</div>
                  <div
                    className={`font-bold tabular-nums mt-0.5 ${
                      activeItem.prevVencida > 0
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {activeItem.prevVencida > 0 ? `+${activeItem.prevVencida} dias` : t('rdaTracking.onSchedule')}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">{t('rdaTracking.requestorEn')}</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                    {activeItem.requestor || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">{t('inv.supplier')}</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                    {activeItem.supplierAprov || '—'}
                  </div>
                </div>
              </div>

              {/* Standardized Closure Banner / 1-Click Closure Action */}
              {isReceivedStatus(activeItem.status) ? (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                        {t('rdaTracking.rdaClosedBanner')}</div>
                      <div className="text-[11px] text-emerald-700/90 dark:text-emerald-300/80 mt-0.5 tabular-nums">
                        {activeItem.entradaPemba
                          ? `Entrada confirmada em W.H Pemba: ${activeItem.entradaPemba}`
                          : t('rdaTracking.closedAsReceivedMsg')}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                canUpdate &&
                !isCancelledStatus(activeItem.status) && (
                  <div
                    className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      activeItem.entradaPemba || editPemba
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/35 border-emerald-300 dark:border-emerald-700/70'
                        : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            activeItem.entradaPemba || editPemba
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span>
                          {activeItem.entradaPemba || editPemba
                            ? t('rdaTracking.arrivedAtFinalDestPemba')
                            : t('rdaTracking.closeRdaConfirmPemba')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {activeItem.entradaPemba || editPemba
                          ? t('rdaTracking.canCloseReceivedHint')
                          : t('rdaTracking.closeReceivedTooltip')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCloseAsReceived}
                      disabled={saving}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[42px]"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{t('rdaTracking.closeReceivedBtn')}</span>
                    </button>
                  </div>
                )
              )}

              {/* 3. Update Status & Warehouse Arrival Dates Form (with Quick "Hoje" buttons) */}
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-amber-500" />
                    <span>{t('rdaTracking.updateStatusAndEntries')}</span>
                  </h3>
                  {!canUpdate && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Lock className="w-3.5 h-3.5" />
                      {t('rdaTracking.readOnly')}</span>
                  )}
                </div>

                {saveSuccessMsg && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{saveSuccessMsg}</span>
                  </div>
                )}

                {saveErrorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{saveErrorMsg}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                      {t('rdaTracking.statusColO')}</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      disabled={!canUpdate || saving}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60 min-h-[44px]"
                    >
                      <option value="">{t('rdaTracking.selectStatusDash')}</option>
                      {Array.from(
                        new Set([
                          'RECEIVED',
                          ...(data?.availableStatuses || []),
                          ...(editStatus ? [editStatus] : []),
                        ])
                      ).map((st) => (
                        <option key={st} value={st}>
                          {isReceivedStatus(st) ? `${st} — Recebido no Destino Final` : st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Entrada W.H Italy */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        {t('rdaTracking.entryWhItalyColL')}</label>
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => setEditItaly(getTodayIso())}
                          disabled={saving}
                          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t('common.today')}</button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editItaly}
                      onChange={(e) => setEditItaly(e.target.value)}
                      disabled={!canUpdate || saving}
                      className={`w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border text-slate-900 dark:text-white disabled:opacity-60 min-h-[44px] ${
                        warehouseTab === 'ITALY'
                          ? 'border-indigo-500 ring-1 ring-indigo-500/40'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>

                  {/* Entrada W.H Maputo */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                        {t('rdaTracking.entryWhMaputoColK')}</label>
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => setEditMaputo(getTodayIso())}
                          disabled={saving}
                          className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t('common.today')}</button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editMaputo}
                      onChange={(e) => setEditMaputo(e.target.value)}
                      disabled={!canUpdate || saving}
                      className={`w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border text-slate-900 dark:text-white disabled:opacity-60 min-h-[44px] ${
                        warehouseTab === 'MAPUTO'
                          ? 'border-sky-500 ring-1 ring-sky-500/40'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>

                  {/* Entrada W.H Pemba */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                        {t('rdaTracking.entryWhPembaColM')}</label>
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => setEditPemba(getTodayIso())}
                          disabled={saving}
                          className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t('common.today')}</button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editPemba}
                      onChange={(e) => setEditPemba(e.target.value)}
                      disabled={!canUpdate || saving}
                      className={`w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border text-slate-900 dark:text-white disabled:opacity-60 min-h-[44px] ${
                        warehouseTab === 'PEMBA'
                          ? 'border-emerald-500 ring-1 ring-emerald-500/40'
                          : 'border-slate-200 dark:border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                {canUpdate && (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {t('rdaTracking.rowHash')}{activeItem.rowNumber}
                      {activeItem.poNo ? ` · PO ${activeItem.poNo}` : ''}
                      {activeItem.description ? ` · ${activeItem.description.slice(0, 48)}` : ''}
                    </p>
                    <button
                      type="button"
                      onClick={handleSaveClick}
                      disabled={saving || !hasUnsavedChanges}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer disabled:opacity-50 min-h-[44px] whitespace-nowrap shrink-0"
                    >
                      <Save className="w-4 h-4" />
                      <span>{saving ? t('rdaTracking.savingToSheet') : t('rdaTracking.saveChanges')}</span>
                    </button>
                  </div>
                )}

                {/* Multi-line Scope Prompt */}
                {showScopePrompt && selectedGroup.itemCount > 1 && (
                  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <Layers className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                          {t('rdaTracking.applyToAllPrefix')} {selectedGroup.itemCount} {t('rdaTracking.itemsOfRdaOrOnlyThis')}</h4>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          {t('rdaTracking.currentItemRow')}{activeItem.rowNumber}
                          {activeItem.poNo ? ` · PO ${activeItem.poNo}` : ''}.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={() => executeSave(true)}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer min-h-[42px]"
                      >
                        {t('rdaTracking.allThe')} {selectedGroup.itemCount} itens
                      </button>
                      <button
                        type="button"
                        onClick={() => executeSave(false)}
                        className="flex-1 py-2.5 px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold text-xs cursor-pointer min-h-[42px]"
                      >
                        {t('rdaTracking.onlyRowHash')}{activeItem.rowNumber}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowScopePrompt(false)}
                        className="py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer min-h-[42px]"
                      >
                        {t('common.cancel')}</button>
                    </div>
                  </div>
                )}
              </div>

              {/* 4. All Line Items Inside This RDA */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-amber-500" />
                  <span>
                    {t('rdaTracking.rdaItems')} {selectedGroup.rdaNo} ({selectedGroup.itemCount})
                  </span>
                </h3>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                  {selectedGroup.items.map((item, idx) => {
                    const isSelected = item.rowKey === activeItem.rowKey;
                    const itemSt = getStatusVisual(item.status);
                    return (
                      <button
                        key={item.rowKey}
                        type="button"
                        onClick={() => setSelectedRowKey(item.rowKey)}
                        className={`w-full text-left p-3.5 transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-50/80 dark:bg-amber-950/30'
                            : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-slate-400 dark:text-slate-500">
                                #{idx + 1} {t('rdaTracking.lineParenPrefix')}{item.rowNumber})
                              </span>
                              <span>{item.description || `PO ${item.poNo || '—'}`}</span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                              <span>PO {item.poNo || '—'}</span>
                              <span>·</span>
                              <span>Asset {item.assetNo || '—'}</span>
                              <span>·</span>
                              <span>{item.supplierAprov || '—'}</span>
                              {item.qtdRequested ? (
                                <>
                                  <span>·</span>
                                  <span>
                                    {t('table.quantity')} {item.qtdRequested} {item.unitM || ''}
                                  </span>
                                </>
                              ) : null}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
                              <span
                                className={
                                  item.entradaItaly
                                    ? 'text-indigo-700 dark:text-indigo-300 font-semibold'
                                    : ''
                                }
                              >
                                {t('rdaTracking.italyColon')} {item.entradaItaly || '—'}
                              </span>
                              <span
                                className={
                                  item.entradaMaputo
                                    ? 'text-sky-700 dark:text-sky-300 font-semibold'
                                    : ''
                                }
                              >
                                {t('rdaTracking.maputoColon')} {item.entradaMaputo || '—'}
                              </span>
                              <span
                                className={
                                  item.entradaPemba
                                    ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                                    : ''
                                }
                              >
                                {t('rdaTracking.pembaColon')} {item.entradaPemba || '—'}
                              </span>
                              <span>{t('rdaTracking.etaColon')} {item.prevEntrega || '—'}</span>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 whitespace-nowrap ${itemSt.chipClass}`}
                          >
                            {itemSt.label}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
