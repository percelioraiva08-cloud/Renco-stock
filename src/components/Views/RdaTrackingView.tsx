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
  RdaMaterialItem,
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
import {
  RdaTrackingTimeline,
  isSerProvStatus,
  resolveRdaDestination,
  formatDateDDMMYYYY,
  cleanTrackingText,
  computeRdaTrackingStatus,
  formatRdaCurrencyValue,
} from './RdaTrackingTimeline';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';
import { getCachedDatabase } from '../../services/sheetsService';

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

  // Independent Rastreio de RDA workspace sections (default: Operational Origin -> Destination Tracking)
  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSection>('TRACKING');
  const [bottleneckStageFilter, setBottleneckStageFilter] = useState<StageBottleneckId | 'ALL'>('ALL');

  // Origin -> Destination selector & chronological organization state
  const [warehouseTab, setWarehouseTab] = useState<WarehouseTab>('ALL');
  const [onlyActiveRdas, setOnlyActiveRdas] = useState<boolean>(true);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('TABLE');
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

  // Client-side fallback lookup of PURCHASE SITE, DESCRIPTION, and PART NUMBER from the synced RDA sheet cache
  const clientRdaSheetLookup = useMemo(() => {
    const byRdaPo = new Map<string, string>();
    const byRda = new Map<string, string>();
    const materialsByRdaPo = new Map<string, RdaMaterialItem[]>();
    const materialsByRda = new Map<string, RdaMaterialItem[]>();
    try {
      const db = getCachedDatabase('ALL');
      const rdaRows = Array.isArray(db?.rda) ? db.rda : [];
      const seenIds = new Set<string>();
      for (const rec of rdaRows) {
        if (!rec || typeof rec !== 'object') continue;
        const raw = rec as unknown as Record<string, unknown>;
        if (raw.deleted === true) continue;
        const recId = raw._id ? String(raw._id).trim() : '';
        if (recId) {
          if (seenIds.has(recId)) continue;
          seenIds.add(recId);
        }

        const rdaRaw = String(
          raw['Nº RDA'] ??
            raw['N° RDA'] ??
            raw['RDA Nº'] ??
            raw['N RDA'] ??
            raw['RDA NO'] ??
            raw['RDA'] ??
            raw['rdaNo'] ??
            ''
        ).trim();
        if (!rdaRaw) continue;
        const poRaw = String(
          raw['PO Nº'] ??
            raw['PO N°'] ??
            raw['PO NO'] ??
            raw['Nº PO'] ??
            raw['N° PO'] ??
            raw['PO'] ??
            raw['poNo'] ??
            ''
        ).trim();

        let site = '';
        let description = '';
        let partNumber = '';
        let qtdRequested: number | string | undefined = undefined;
        let unitM = '';
        let unitPriceMzn = 0;
        let totalPriceMzn = 0;
        let unitPriceEur = 0;
        let totalPriceEur = 0;

        const parseNumVal = (rawVal: unknown): number => {
          if (typeof rawVal === 'number') return Number.isFinite(rawVal) ? rawVal : 0;
          const s = String(rawVal ?? '').trim().replace(/[^\d,.\-]/g, '');
          if (!s) return 0;
          const lastComma = s.lastIndexOf(',');
          const lastDot = s.lastIndexOf('.');
          let norm = s;
          if (lastComma > lastDot) norm = s.replace(/\./g, '').replace(',', '.');
          else if (lastDot > lastComma) norm = s.replace(/,/g, '');
          const n = Number(norm);
          return Number.isFinite(n) ? n : 0;
        };

        for (const [k, v] of Object.entries(raw)) {
          if (v === null || v === undefined) continue;
          const normKey = k.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
          if (
            !site &&
            (normKey === 'PURCHASE SITE' ||
              normKey === 'LOCAL DE COMPRA' ||
              normKey === 'LOCAL DE AQUISIÇÃO' ||
              normKey === 'LOCAL DE AQUISICAO')
          ) {
            site = cleanTrackingText(String(v));
          } else if (
            !description &&
            (normKey === 'DESCRIPTION / SHORT TEXT' ||
              normKey === 'DESCRIPTION' ||
              normKey === 'DESCRIÇÃO' ||
              normKey === 'DESCRICAO' ||
              normKey === 'MATERIAL')
          ) {
            description = cleanTrackingText(String(v));
          } else if (
            !partNumber &&
            (normKey === 'N.S PART NUMBER' ||
              normKey === 'N.S / PART NUMBER' ||
              normKey === 'PART NUMBER' ||
              normKey === 'PN')
          ) {
            partNumber = cleanTrackingText(String(v));
          } else if (
            qtdRequested === undefined &&
            (normKey === 'QTD REQUESTED' || normKey === 'QTD')
          ) {
            const qtyStr = String(v).trim();
            if (qtyStr !== '') qtdRequested = typeof v === 'number' ? v : qtyStr;
          } else if (
            !unitM &&
            (normKey === 'UN. M' || normKey === 'UN M' || normKey === 'UN')
          ) {
            unitM = cleanTrackingText(String(v));
          } else if (!unitPriceMzn && normKey === 'UNIT PRICE MZN') {
            unitPriceMzn = parseNumVal(v);
          } else if (!totalPriceMzn && normKey === 'TOTAL PRICE MZN') {
            totalPriceMzn = parseNumVal(v);
          } else if (!unitPriceEur && normKey === 'UNIT PRICE EUR') {
            unitPriceEur = parseNumVal(v);
          } else if (!totalPriceEur && normKey === 'TOTAL PRICE EUR') {
            totalPriceEur = parseNumVal(v);
          }
        }

        const rdaKey = rdaRaw.toUpperCase();
        const poKey = poRaw.toUpperCase();

        if (site) {
          if (poKey) {
            const composite = `${rdaKey}|${poKey}`;
            if (!byRdaPo.has(composite)) byRdaPo.set(composite, site);
          }
          if (!byRda.has(rdaKey)) byRda.set(rdaKey, site);
        }

        if (description || partNumber || totalPriceMzn > 0 || totalPriceEur > 0) {
          const matItem: RdaMaterialItem = {
            description,
            partNumber,
            ...(poKey ? { poNo: poKey } : {}),
            ...(qtdRequested !== undefined ? { qtdRequested } : {}),
            ...(unitM ? { unitM } : {}),
            ...(site ? { purchaseSite: site } : {}),
            ...(unitPriceMzn > 0 ? { unitPriceMzn } : {}),
            ...(totalPriceMzn > 0 ? { totalPriceMzn } : {}),
            ...(unitPriceEur > 0 ? { unitPriceEur } : {}),
            ...(totalPriceEur > 0 ? { totalPriceEur } : {}),
          };
          const rdaList = materialsByRda.get(rdaKey) || [];
          rdaList.push(matItem);
          materialsByRda.set(rdaKey, rdaList);

          if (poKey) {
            const composite = `${rdaKey}|${poKey}`;
            const poList = materialsByRdaPo.get(composite) || [];
            poList.push(matItem);
            materialsByRdaPo.set(composite, poList);
          }
        }
      }
    } catch {
      // Ignore client cache errors; server-side enrichment remains authoritative
    }
    return { byRdaPo, byRda, materialsByRdaPo, materialsByRda };
  }, [data]);

  // Exclude all RDAs/items with status SER.PROV and attach PURCHASE SITE, DESCRIPTION, PART NUMBER from RDA sheet when missing
  const nonSerProvGroups = useMemo<RdaTrackingGroup[]>(() => {
    if (!data?.rdas) return [];
    const resolveClientPurchaseSite = (rdaNo?: string, poNo?: string): string => {
      const rdaKey = cleanTrackingText(rdaNo).toUpperCase();
      if (!rdaKey) return '';
      const poKey = cleanTrackingText(poNo).toUpperCase();
      if (poKey) {
        const exact = clientRdaSheetLookup.byRdaPo.get(`${rdaKey}|${poKey}`);
        if (exact) return exact;
      }
      return clientRdaSheetLookup.byRda.get(rdaKey) || '';
    };

    const resolveClientMaterials = (rdaNo?: string, poNo?: string): RdaMaterialItem[] => {
      const rdaKey = cleanTrackingText(rdaNo).toUpperCase();
      if (!rdaKey) return [];
      const poKey = cleanTrackingText(poNo).toUpperCase();
      if (poKey) {
        const exact = clientRdaSheetLookup.materialsByRdaPo.get(`${rdaKey}|${poKey}`);
        if (exact && exact.length > 0) return exact;
      }
      return clientRdaSheetLookup.materialsByRda.get(rdaKey) || [];
    };

    const result: RdaTrackingGroup[] = [];
    for (const g of data.rdas) {
      if (isSerProvStatus(g.status)) continue;
      const rawValidItems = (g.items || []).filter((it) => !isSerProvStatus(it.status));
      if (rawValidItems.length === 0) continue;

      const validItems = rawValidItems.map((it, idx) => {
        const existingSite = cleanTrackingText(it.purchaseSite);
        const fallbackSite =
          existingSite ||
          cleanTrackingText(g.purchaseSite) ||
          resolveClientPurchaseSite(it.rdaNo || g.rdaNo, it.poNo || g.poNo);

        const matchedMaterials =
          it.materialItems && it.materialItems.length > 0
            ? it.materialItems
            : resolveClientMaterials(it.rdaNo || g.rdaNo, it.poNo || g.poNo);

        const existingDesc = cleanTrackingText(it.description);
        const existingPn = cleanTrackingText(it.partNumber);
        const mappedMat =
          rawValidItems.length === 1
            ? matchedMaterials[0]
            : matchedMaterials[idx] || (matchedMaterials.length === 1 ? matchedMaterials[0] : undefined);

        return {
          ...it,
          ...(fallbackSite ? { purchaseSite: fallbackSite } : {}),
          ...(!existingDesc && mappedMat?.description ? { description: mappedMat.description } : {}),
          ...(!existingPn && mappedMat?.partNumber ? { partNumber: mappedMat.partNumber } : {}),
          ...(it.qtdRequested === undefined && rawValidItems.length === 1 && matchedMaterials.length === 1 && mappedMat?.qtdRequested !== undefined
            ? { qtdRequested: mappedMat.qtdRequested }
            : it.qtdRequested === undefined && rawValidItems.length > 1 && mappedMat?.qtdRequested !== undefined
              ? { qtdRequested: mappedMat.qtdRequested }
              : {}),
          ...(!it.unitM && mappedMat?.unitM ? { unitM: mappedMat.unitM } : {}),
          ...(!(it.unitPriceMzn && it.unitPriceMzn > 0) && mappedMat?.unitPriceMzn ? { unitPriceMzn: mappedMat.unitPriceMzn } : {}),
          ...(!(it.totalPriceMzn && it.totalPriceMzn > 0) && mappedMat?.totalPriceMzn ? { totalPriceMzn: mappedMat.totalPriceMzn } : {}),
          ...(!(it.unitPriceEur && it.unitPriceEur > 0) && mappedMat?.unitPriceEur ? { unitPriceEur: mappedMat.unitPriceEur } : {}),
          ...(!(it.totalPriceEur && it.totalPriceEur > 0) && mappedMat?.totalPriceEur ? { totalPriceEur: mappedMat.totalPriceEur } : {}),
          ...(rawValidItems.length === 1 && matchedMaterials.length > 0
            ? { materialItems: matchedMaterials }
            : {}),
        };
      });

      const groupPurchaseSite =
        cleanTrackingText(g.purchaseSite) ||
        validItems.map((it) => cleanTrackingText(it.purchaseSite)).find(Boolean) ||
        resolveClientPurchaseSite(g.rdaNo, g.poNo);

      const groupMaterialItems =
        g.materialItems && g.materialItems.length > 0
          ? g.materialItems
          : resolveClientMaterials(g.rdaNo);

      const fallbackMzn =
        (g.totalValueMzn && g.totalValueMzn > 0
          ? g.totalValueMzn
          : groupMaterialItems.reduce((acc, m) => acc + (Number(m.totalPriceMzn) || 0), 0)) ||
        validItems.reduce((acc, it) => acc + (Number(it.totalPriceMzn) || 0), 0);
      const fallbackEur =
        (g.totalValueEur && g.totalValueEur > 0
          ? g.totalValueEur
          : groupMaterialItems.reduce((acc, m) => acc + (Number(m.totalPriceEur) || 0), 0)) ||
        validItems.reduce((acc, it) => acc + (Number(it.totalPriceEur) || 0), 0);

      result.push({
        ...g,
        purchaseSite: groupPurchaseSite,
        ...(fallbackMzn > 0 ? { totalValueMzn: Math.round(fallbackMzn * 100) / 100 } : {}),
        ...(fallbackEur > 0 ? { totalValueEur: Math.round(fallbackEur * 100) / 100 } : {}),
        ...(groupMaterialItems.length > 0 ? { materialItems: groupMaterialItems } : {}),
        items: validItems,
        itemCount: validItems.length,
      });
    }
    return result;
  }, [data, clientRdaSheetLookup]);

  const eligibleSummary = useMemo(() => {
    const statusCounts: Record<string, number> = {};
    const projects = new Set<string>();
    const suppliers = new Set<string>();
    const requestors = new Set<string>();
    let overdueCount = 0;
    let highWaitingPoCount = 0;

    for (const g of nonSerProvGroups) {
      const stKey = cleanTrackingText(g.status) || 'SEM STATUS';
      statusCounts[stKey] = (statusCounts[stKey] || 0) + 1;
      if (g.isOverdue) overdueCount++;
      if (g.isHighWaitingPo) highWaitingPoCount++;
      if (cleanTrackingText(g.project)) projects.add(g.project);
      if (cleanTrackingText(g.supplierAprov)) suppliers.add(g.supplierAprov);
      if (cleanTrackingText(g.requestor)) requestors.add(g.requestor);
    }

    return {
      totalRdas: nonSerProvGroups.length,
      statusCounts,
      overdueCount,
      highWaitingPoCount,
      facets: {
        projects: Array.from(projects).sort((a, b) => a.localeCompare(b)),
        suppliers: Array.from(suppliers).sort((a, b) => a.localeCompare(b)),
        requestors: Array.from(requestors).sort((a, b) => a.localeCompare(b)),
      },
    };
  }, [nonSerProvGroups]);

  // Base filtered RDAs (excludes SER.PROV, respects active RDAs toggle + search & attribute filters)
  const baseFilteredGroups = useMemo(() => {
    if (nonSerProvGroups.length === 0) return [];
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59`).getTime() : null;
    const filteringCancelledExplicitly =
      statusFilter !== 'TODOS' && isCancelledStatus(statusFilter);

    return nonSerProvGroups.filter((g) => {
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
        const refMs =
          warehouseTab === 'PEMBA'
            ? parseDateMs(g.entradaPemba)
            : sortBasis === 'ARRIVAL_DATE'
              ? parseDateMs(g.entradaPemba) ?? parseDateMs(g.rdaDate)
              : sortBasis === 'PREV_ENTREGA'
                ? parseDateMs(g.prevEntrega)
                : parseDateMs(g.rdaDate);
        if (!refMs) return false;
        if (fromMs && refMs < fromMs) return false;
        if (toMs && refMs > toMs) return false;
      }

      if (q) {
        const destLabel = resolveRdaDestination(g.rdaNo, g.items[0]?.warehouseId);
        const haystack = [
          g.rdaNo,
          g.poNo,
          g.requestor,
          g.project,
          g.purchaseSite || '',
          g.supplierAprov,
          destLabel,
          g.assetNo,
          g.status,
          g.entradaPemba,
          g.prevEntrega,
          ...g.items.map(
            (i) =>
              `${i.poNo} ${i.description || ''} ${i.partNumber || ''} ${i.assetNo} ${i.purchaseSite || ''} ${i.supplierAprov}`
          ),
          ...(g.materialItems || []).map((m) => `${m.description} ${m.partNumber}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    nonSerProvGroups,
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
    return nonSerProvGroups.filter((g) => !isActiveRdaGroup(g)).length;
  }, [nonSerProvGroups]);

  const inTransitTotalCount = useMemo(() => {
    return nonSerProvGroups.filter((g) => !isReceivedStatus(g.status) && !isCancelledStatus(g.status))
      .length;
  }, [nonSerProvGroups]);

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

  // Dynamic KPI & Bottleneck Analytics (recalculates live from active non-SER.PROV scope)
  const analytics = useMemo(
    () => computeTrackingAnalytics(baseFilteredGroups),
    [baseFilteredGroups]
  );

  // Drill-down handlers connecting the KPI Dashboard directly to Operational Tracking & Bottlenecks Queue
  const handleDrillDownStage = useCallback((stageId: StageBottleneckId) => {
    setOnlyOverdue(false);
    setOnlyHighWaiting(false);
    setStatusFilter('TODOS');
    if (stageId === 'AT_PEMBA_OPEN') {
      setWarehouseTab('PEMBA');
      setLayoutMode('TABLE');
      setWorkspaceSection('TRACKING');
    } else if (stageId === 'STUCK_ITALY' || stageId === 'STUCK_MAPUTO') {
      setWarehouseTab('PENDING_ARRIVAL');
      setLayoutMode('TABLE');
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

  // Direct Origin -> Final Destination stats (no transit hubs)
  const warehouseStats = useMemo(() => {
    let pemba = 0;
    let pendingArrival = 0;
    let latestPembaMs: number | null = null;
    let latestPembaStr = '';

    for (const g of activeWorkspaceGroups) {
      const pembaMs = parseDateMs(g.entradaPemba);
      if (pembaMs !== null || isReceivedStatus(g.status)) {
        pemba++;
        if (pembaMs !== null && (latestPembaMs === null || pembaMs > latestPembaMs)) {
          latestPembaMs = pembaMs;
          latestPembaStr = formatDateDDMMYYYY(g.entradaPemba);
        }
      } else {
        pendingArrival++;
      }
    }

    return {
      all: activeWorkspaceGroups.length,
      pemba,
      maputo: 0,
      italy: 0,
      pendingArrival,
      latestPembaStr,
      latestMaputoStr: '',
      latestItalyStr: '',
    };
  }, [activeWorkspaceGroups]);

  // Filter strictly by Origin -> Destination stage + chronological sorting
  const organizedGroups = useMemo(() => {
    const subset = activeWorkspaceGroups.filter((g) => {
      if (warehouseTab === 'ALL') return true;
      const arrivedAtDest = Boolean(cleanTrackingText(g.entradaPemba)) || isReceivedStatus(g.status);
      if (warehouseTab === 'PEMBA') {
        return arrivedAtDest;
      }
      if (warehouseTab === 'PENDING_ARRIVAL') {
        return !arrivedAtDest;
      }
      return true;
    });

    const dir = sortOrder === 'DESC' ? -1 : 1;

    return [...subset].sort((a, b) => {
      const ea =
        warehouseTab === 'PEMBA'
          ? { ms: parseDateMs(a.entradaPemba) }
          : sortBasis === 'PREV_ENTREGA'
            ? { ms: parseDateMs(a.prevEntrega) }
            : sortBasis === 'RDA_DATE'
              ? { ms: parseDateMs(a.rdaDate) }
              : { ms: parseDateMs(a.entradaPemba) ?? parseDateMs(a.rdaDate) };
      const eb =
        warehouseTab === 'PEMBA'
          ? { ms: parseDateMs(b.entradaPemba) }
          : sortBasis === 'PREV_ENTREGA'
            ? { ms: parseDateMs(b.prevEntrega) }
            : sortBasis === 'RDA_DATE'
              ? { ms: parseDateMs(b.rdaDate) }
              : { ms: parseDateMs(b.entradaPemba) ?? parseDateMs(b.rdaDate) };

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
    const found = nonSerProvGroups.find((g) => g.rdaNo.trim().toUpperCase() === target);
    if (found) return found;
    if (selectedGroupSnapshot && selectedGroupSnapshot.rdaNo.trim().toUpperCase() === target) {
      return selectedGroupSnapshot;
    }
    return null;
  }, [selectedRdaNo, nonSerProvGroups, selectedGroupSnapshot]);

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
  const statusEntries = Object.entries(eligibleSummary.statusCounts).sort((a, b) => b[1] - a[1]);

  // Corporate Single-Elevation RDA Card (Origin -> Final Destination, zero transit hubs)
  const renderRdaCard = (group: RdaTrackingGroup, focusedWarehouse?: WarehouseKey | null) => {
    const computedStatus = computeRdaTrackingStatus(
      {
        status: group.status,
        poNo: group.poNo,
        poDate: group.poDate,
        prevEntrega: group.prevEntrega,
        entradaPemba: group.entradaPemba,
        prevVencida: group.prevVencida,
      },
      t
    );
    const originPurchaseSite = cleanTrackingText(group.purchaseSite);
    const destinationLabel = resolveRdaDestination(group.rdaNo, group.items[0]?.warehouseId);

    return (
      <button
        key={`${focusedWarehouse || warehouseTab}-${group.rdaNo}`}
        type="button"
        onClick={() => openDetail(group)}
        className="group text-left w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 p-4 transition-colors duration-150 cursor-pointer flex flex-col justify-between gap-3.5 focus-visible:outline-2 focus-visible:outline-slate-500"
      >
        {/* Header: Nº RDA + Quiet Metadata + Formal Status (single color) */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight font-mono tabular-nums">
                {group.rdaNo}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {group.itemCount} {group.itemCount === 1 ? 'linha' : 'linhas'}
              </span>
              {((group.totalValueMzn || 0) > 0 || (group.totalValueEur || 0) > 0) && (
                <>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                    {formatRdaCurrencyValue(group.totalValueMzn, group.totalValueEur)}
                  </span>
                </>
              )}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap mt-0.5 tabular-nums">
              <span className="font-mono">{formatDateDDMMYYYY(group.rdaDate)}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[160px]">{cleanTrackingText(group.requestor) || '—'}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[120px]">{cleanTrackingText(group.project) || '—'}</span>
            </div>
          </div>

          <span className={`text-xs font-semibold shrink-0 whitespace-nowrap ${computedStatus.toneClass}`}>
            {computedStatus.label}
          </span>
        </div>

        {/* Direct Origin -> Final Destination Line */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 py-3 border-y border-slate-100 dark:border-slate-800/80">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.origin')}
            </div>
            <div
              title={originPurchaseSite || t('rdaTracking.originNotSpecified')}
              className={`text-xs truncate mt-0.5 ${
                originPurchaseSite
                  ? 'font-semibold text-slate-900 dark:text-slate-100'
                  : 'font-normal text-slate-500 dark:text-slate-400'
              }`}
            >
              {originPurchaseSite || t('rdaTracking.originNotSpecified')}
            </div>
          </div>

          <svg
            aria-hidden="true"
            className="w-6 h-4 text-slate-400 dark:text-slate-500 shrink-0"
            viewBox="0 0 24 16"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <line
              x1="1"
              y1="8"
              x2="20"
              y2="8"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M16 4L21 8L16 12"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          <div className="min-w-0 text-right">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.finalDestination')}
            </div>
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
              {destinationLabel}
            </div>
          </div>
        </div>

        {/* Clean Key Dates & PO Summary */}
        <div className="grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.poNumberLabel')}
            </div>
            <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {cleanTrackingText(group.poNo) || '—'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.expectedDeliveryLabel')}
            </div>
            <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {formatDateDDMMYYYY(group.prevEntrega)}
            </div>
          </div>
          <div className="min-w-0 text-right">
            <div className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('rdaTracking.pembaEntryLabel')}
            </div>
            <div className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200 truncate mt-0.5">
              {formatDateDDMMYYYY(group.entradaPemba)}
            </div>
          </div>
        </div>

        {/* Footer Action Line */}
        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {t('rdaTracking.receiptConfirmationLabel')}:{' '}
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {computedStatus.receiptConfirmation}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 group-hover:text-slate-950 dark:group-hover:text-white transition-colors shrink-0 whitespace-nowrap">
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
      : sortBasis === 'PREV_ENTREGA'
        ? 'Previsão de entrega'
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
              <Truck className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
            ) : (
              <MapPin className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                {isInTransitTab
                  ? t('rdaTracking.inTransitFullTitle')
                  : t('rdaTracking.originToDestinationLines')}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t('rdaTracking.originToDestDesc')}
              </p>
            </div>
          </div>

          {isInTransitTab ? (
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
              {t('rdaTracking.excludesReceivedCancelled')} · {t('rdaTracking.excludingSerProv')}
            </span>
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
                {t('rdaTracking.activeOnly')}
              </button>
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

        {/* 3 Direct Origin -> Destination Segments Divided by Hairlines */}
        <div
          className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-slate-800"
          role="radiogroup"
          aria-label={t('rdaTracking.originToDestinationLines')}
        >
          {/* Segment 0: Todas */}
          <button
            type="button"
            role="radio"
            aria-checked={warehouseTab === 'ALL'}
            onClick={() => setWarehouseTab('ALL')}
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
                {t('rdaTracking.excludingSerProv')}
              </span>
            </div>
            {warehouseTab === 'ALL' && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-slate-900 dark:bg-white" />
            )}
          </button>

          {/* Segment 1: Origem / Em curso */}
          <button
            type="button"
            role="radio"
            aria-checked={warehouseTab === 'PENDING_ARRIVAL'}
            onClick={() => setWarehouseTab('PENDING_ARRIVAL')}
            className={`relative text-left px-4 py-3.5 transition-colors cursor-pointer ${
              warehouseTab === 'PENDING_ARRIVAL'
                ? 'bg-slate-900/5 dark:bg-white/5'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {t('rdaTracking.inCourseOrigin')}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                {warehouseStats.pendingArrival}
              </span>
              <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                {t('rdaTracking.receiptAwaitingArrival')}
              </span>
            </div>
            {warehouseTab === 'PENDING_ARRIVAL' && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-slate-900 dark:bg-white" />
            )}
          </button>

          {/* Segment 2: Destino Final (W.H Pemba) */}
          <button
            type="button"
            role="radio"
            aria-checked={warehouseTab === 'PEMBA'}
            onClick={() => setWarehouseTab('PEMBA')}
            className={`relative text-left px-4 py-3.5 transition-colors cursor-pointer ${
              warehouseTab === 'PEMBA'
                ? 'bg-slate-900/5 dark:bg-white/5'
                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              W.H Pemba · {t('rdaTracking.finalDestination')}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                {warehouseStats.pemba}
              </span>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {warehouseStats.latestPembaStr || t('rdaTracking.arrivedDestination')}
              </span>
            </div>
            {warehouseTab === 'PEMBA' && (
              <span className="absolute inset-x-0 bottom-0 h-[2px] bg-slate-900 dark:bg-white" />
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
            {/* 2-Way Layout Switcher: Linhas (Origem -> Destino) | Por Data */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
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
                <span>{t('rdaTracking.originToDestinationLines')}</span>
              </button>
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
              : `${t('common.all')} (${eligibleSummary.totalRdas})`}
          </button>

          {statusEntries
            .filter(([st]) =>
              !isSerProvStatus(st) &&
              (isInTransitTab ? !isReceivedStatus(st) && !isCancelledStatus(st) : true)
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

          {eligibleSummary.overdueCount > 0 && (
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
              <span>{t('rdaTracking.overduePrefix')}{eligibleSummary.overdueCount})</span>
            </button>
          )}

          {eligibleSummary.highWaitingPoCount > 0 && (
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
              <span>{t('rdaTracking.poWaitParen')}{eligibleSummary.highWaitingPoCount})</span>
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
                {eligibleSummary.facets.projects.map((p) => (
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
                {eligibleSummary.facets.suppliers.map((s) => (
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
                {eligibleSummary.facets.requestors.map((r) => (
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
      {!loading && data && organizedGroups.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-0.5 tabular-nums">
          <span>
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
            {' · '}
            {t('rdaTracking.excludingSerProv')}
            {warehouseTab === 'PEMBA' &&
              (isInTransitTab
                ? t('rdaTracking.dotInPembaToClose')
                : t('rdaTracking.dotCurrentLocPemba'))}
            {warehouseTab === 'PENDING_ARRIVAL' && ` · ${t('rdaTracking.inCourseOrigin')}`}
          </span>
          <span className="hidden sm:inline">{t('rdaTracking.selectRdaPrompt')}</span>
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

      {/* LAYOUT 2: ORIGIN -> DESTINATION LINES TABLE */}
      {!loading && data && (layoutMode === 'TABLE' || layoutMode === 'BOARD') && organizedGroups.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">{t('rdaTracking.rdaNumber')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.origin')}</th>
                  <th className="py-3 px-1 w-8 text-center" aria-hidden="true" />
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.destinationCol')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.poNumberLabel')}</th>
                  <th className="py-3 px-3 whitespace-nowrap text-right">{t('rdaTracking.expectedDeliveryLabel')}</th>
                  <th className="py-3 px-3 whitespace-nowrap">{t('rdaTracking.statusLabel')}</th>
                  <th className="py-3 px-4 whitespace-nowrap text-right">{t('rdaTracking.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {organizedGroups.map((group) => {
                  const originPurchaseSite = cleanTrackingText(group.purchaseSite);
                  const originMeta = [
                    cleanTrackingText(group.supplierAprov),
                    cleanTrackingText(group.requestor),
                    cleanTrackingText(group.project),
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const destinationLabel = resolveRdaDestination(group.rdaNo, group.items[0]?.warehouseId);
                  const computedStatus = computeRdaTrackingStatus(
                    {
                      status: group.status,
                      poNo: group.poNo,
                      poDate: group.poDate,
                      prevEntrega: group.prevEntrega,
                      entradaPemba: group.entradaPemba,
                      prevVencida: group.prevVencida,
                    },
                    t
                  );
                  return (
                    <tr
                      key={group.rdaNo}
                      onClick={() => openDetail(group)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                          {group.rdaNo}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {formatDateDDMMYYYY(group.rdaDate)} · {group.itemCount}{' '}
                          {group.itemCount === 1 ? 'linha' : 'linhas'}
                        </div>
                      </td>

                      {/* Origin (PURCHASE SITE from RDA sheet) */}
                      <td className="py-3 px-3 max-w-[230px]">
                        <div
                          title={originPurchaseSite || t('rdaTracking.originNotSpecified')}
                          className={`truncate ${
                            originPurchaseSite
                              ? 'font-semibold text-slate-900 dark:text-slate-100'
                              : 'font-normal text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {originPurchaseSite || t('rdaTracking.originNotSpecified')}
                        </div>
                        <div
                          title={originMeta || undefined}
                          className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5"
                        >
                          {originMeta || '—'}
                        </div>
                      </td>

                      {/* Arrow Origin -> Destination */}
                      <td className="py-3 px-1 text-center text-slate-400 dark:text-slate-500" aria-hidden="true">
                        <svg
                          className="w-5 h-4 mx-auto"
                          viewBox="0 0 24 16"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                        >
                          <line
                            x1="1"
                            y1="8"
                            x2="20"
                            y2="8"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                          />
                          <path
                            d="M16 4L21 8L16 12"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </td>

                      {/* Final Destination */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {destinationLabel}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {t('rdaTracking.pembaEntryLabel')}: {formatDateDDMMYYYY(group.entradaPemba)}
                        </div>
                      </td>

                      {/* PO */}
                      <td className="py-3 px-3 whitespace-nowrap font-mono tabular-nums">
                        <div className="font-medium text-slate-800 dark:text-slate-200 max-w-[140px] truncate">
                          {cleanTrackingText(group.poNo) || '—'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {formatDateDDMMYYYY(group.poDate)}
                        </div>
                      </td>

                      {/* Expected Delivery */}
                      <td className="py-3 px-3 whitespace-nowrap text-right font-mono tabular-nums">
                        <div className="text-slate-700 dark:text-slate-300">
                          {formatDateDDMMYYYY(group.prevEntrega)}
                        </div>
                      </td>

                      {/* Formal Status (single color) + Receipt Confirmation */}
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className={`font-semibold ${computedStatus.toneClass}`}>
                          {computedStatus.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {computedStatus.receiptConfirmation}
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white">
                          <span>
                            {canUpdate
                              ? !isReceivedStatus(group.status) && group.entradaPemba
                                ? t('common.close')
                                : t('rdaTracking.refresh')
                              : t('common.details')}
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
                <div className="col-span-2 sm:col-span-3">
                  <div className="text-[11px] text-slate-400">{t('table.description')}</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5 break-words">
                    {cleanTrackingText(activeItem.description) || '—'}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <div className="text-[11px] text-slate-400">{t('table.partNumber')}</div>
                  <div className="font-semibold font-mono text-slate-900 dark:text-white mt-0.5 break-words">
                    {cleanTrackingText(activeItem.partNumber) || '—'}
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
                      {t('rdaTracking.statusColO')}
                    </label>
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
                          ...(data?.availableStatuses || []).filter((st) => !isSerProvStatus(st)),
                          ...(editStatus && !isSerProvStatus(editStatus) ? [editStatus] : []),
                        ])
                      ).map((st) => (
                        <option key={st} value={st}>
                          {isReceivedStatus(st) ? `${st} — Recebido no Destino Final` : st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Entrada W.H Pemba (Destino Final) */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {t('rdaTracking.entryWhPembaColM')}
                      </label>
                      {canUpdate && (
                        <button
                          type="button"
                          onClick={() => setEditPemba(getTodayIso())}
                          disabled={saving}
                          className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t('common.today')}
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editPemba}
                      onChange={(e) => setEditPemba(e.target.value)}
                      disabled={!canUpdate || saving}
                      className="w-full px-3 py-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60 min-h-[44px]"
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
              {(() => {
                const groupMaterials = selectedGroup.materialItems || [];
                const showConsolidatedMaterialsTable =
                  groupMaterials.length > 1 && groupMaterials.length > selectedGroup.items.length;
                const totalItemsLabel = showConsolidatedMaterialsTable
                  ? groupMaterials.length
                  : selectedGroup.itemCount;

                return (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-amber-500" />
                      <span>
                        {t('rdaTracking.rdaItems')} {selectedGroup.rdaNo} ({totalItemsLabel})
                      </span>
                    </h3>

                    {/* Tracking Rows Selector (with Description & Part Number) */}
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      {selectedGroup.items.map((item, idx) => {
                        const isSelected = item.rowKey === activeItem.rowKey;
                        const itemOrigin =
                          cleanTrackingText(item.purchaseSite) ||
                          cleanTrackingText(selectedGroup.purchaseSite);
                        const itemDestination = resolveRdaDestination(
                          item.rdaNo || selectedGroup.rdaNo,
                          item.warehouseId
                        );
                        const itemDesc = cleanTrackingText(item.description);
                        const itemPartNumber = cleanTrackingText(item.partNumber);
                        const itemComputed = computeRdaTrackingStatus(
                          {
                            status: item.status || selectedGroup.status,
                            poNo: item.poNo || selectedGroup.poNo,
                            poDate: item.poDate || selectedGroup.poDate,
                            prevEntrega: item.prevEntrega || selectedGroup.prevEntrega,
                            entradaPemba: item.entradaPemba,
                            prevVencida: item.prevVencida,
                          },
                          t
                        );
                        return (
                          <button
                            key={item.rowKey}
                            type="button"
                            onClick={() => setSelectedRowKey(item.rowKey)}
                            className={`w-full text-left p-3.5 transition cursor-pointer ${
                              isSelected
                                ? 'bg-slate-50 dark:bg-slate-800/60'
                                : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-baseline gap-2 flex-wrap">
                                  <span className="font-mono text-slate-400 dark:text-slate-500 shrink-0">
                                    #{idx + 1} {t('rdaTracking.lineParenPrefix')}
                                    {item.rowNumber})
                                  </span>
                                  <span className="break-words">
                                    {itemDesc || t('common.noDescription')}
                                  </span>
                                </div>
                                <div className="text-[11px] flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {t('table.partNumber')}:{' '}
                                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                      {itemPartNumber || '—'}
                                    </span>
                                  </span>
                                  {item.qtdRequested ? (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700">·</span>
                                      <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                                        {t('table.quantity')}: {item.qtdRequested} {item.unitM || ''}
                                      </span>
                                    </>
                                  ) : null}
                                  {((item.totalPriceMzn || 0) > 0 || (item.totalPriceEur || 0) > 0) ? (
                                    <>
                                      <span className="text-slate-300 dark:text-slate-700">·</span>
                                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                                        {formatRdaCurrencyValue(item.totalPriceMzn, item.totalPriceEur)}
                                      </span>
                                    </>
                                  ) : null}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  <span className="font-medium">
                                    {itemOrigin || t('rdaTracking.originNotSpecified')}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-400">
                                    →
                                  </span>
                                  <span className="font-medium">{itemDestination}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
                                  <span>PO: {cleanTrackingText(item.poNo) || '—'}</span>
                                  <span>
                                    {t('rdaTracking.pembaEntryLabel')}:{' '}
                                    {formatDateDDMMYYYY(item.entradaPemba)}
                                  </span>
                                  <span>
                                    {t('rdaTracking.expectedDeliveryLabel')}:{' '}
                                    {formatDateDDMMYYYY(item.prevEntrega)}
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`text-[11px] font-semibold shrink-0 whitespace-nowrap ${itemComputed.toneClass}`}
                              >
                                {itemComputed.label}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Complete Material Lines from RDA Sheet when one tracking row covers multiple material items */}
                    {showConsolidatedMaterialsTable && (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-3 w-10">#</th>
                                <th className="py-2 px-3">{t('table.description')}</th>
                                <th className="py-2 px-3 whitespace-nowrap">{t('table.partNumber')}</th>
                                <th className="py-2 px-3 whitespace-nowrap text-right">
                                  {t('table.quantity')}
                                </th>
                                <th className="py-2 px-3 whitespace-nowrap text-right">
                                  {t('rdaTracking.rdaValueLabel')}
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                              {groupMaterials.map((mat, mIdx) => (
                                <tr
                                  key={`${selectedGroup.rdaNo}-mat-${mIdx}`}
                                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                                >
                                  <td className="py-2 px-3 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums align-top">
                                    {mIdx + 1}
                                  </td>
                                  <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100 break-words align-top">
                                    {cleanTrackingText(mat.description) || '—'}
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap align-top">
                                    {cleanTrackingText(mat.partNumber) || '—'}
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 text-right whitespace-nowrap tabular-nums align-top">
                                    {mat.qtdRequested !== undefined && String(mat.qtdRequested).trim() !== ''
                                      ? `${mat.qtdRequested}${mat.unitM ? ` ${mat.unitM}` : ''}`
                                      : '—'}
                                  </td>
                                  <td className="py-2 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 text-right whitespace-nowrap tabular-nums align-top">
                                    {formatRdaCurrencyValue(mat.totalPriceMzn, mat.totalPriceEur)}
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
              })()}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
