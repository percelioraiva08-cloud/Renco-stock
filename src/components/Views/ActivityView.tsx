import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileText,
  Filter,
  Globe,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  User as UserIcon,
  Users,
  Warehouse,
  WifiOff,
  X,
} from 'lucide-react';
import { AppUser, SheetsDatabase, UserActivityLog, UserPresence, UserRole } from '../../types';
import { authService } from '../../services/authService';
import {
  canAccessActivityView,
  formatMaputoDateTime,
  translateRoleLabel,
} from '../../utils/authorUtils';
import {
  ActivityCategory,
  ActivityFeedItem,
  ALL_ACTIVITY_CATEGORIES,
  computeActivityStats,
  exportActivityToExcel,
  exportActivityToPDF,
  getActivityCategoryColors,
  getActivityCategoryLabel,
  getMaputoDayKey,
  mergeActivitySources,
  summarizeUserActivityByDay,
} from '../../utils/activityFeed';
import { useLanguage } from '../../i18n/LanguageContext';

interface ActivityViewProps {
  database: SheetsDatabase;
  currentUser: AppUser | null;
  onMarkViewed?: () => void;
}

type PeriodPreset = 'TODAY' | '7D' | '30D' | 'ALL' | 'CUSTOM';
type SortColumn = 'timestampMs' | 'userName' | 'categoryLabel' | 'details' | 'warehouse' | 'origin';

const STORAGE_LAST_SEEN_KEY = 'renco_activity_last_seen_ms_v1';

export const ActivityView: React.FC<ActivityViewProps> = ({
  database,
  currentUser,
  onMarkViewed,
}) => {
  const { t } = useLanguage();
  const canView = canAccessActivityView(currentUser?.funcao);
  const canExport = String(currentUser?.funcao || '').toUpperCase() !== 'LEITOR';

  const [auditLogs, setAuditLogs] = useState<UserActivityLog[]>([]);
  const [totalServerLogs, setTotalServerLogs] = useState<number>(0);
  const [hasMoreFromServer, setHasMoreFromServer] = useState<boolean>(false);
  const [nextServerCursor, setNextServerCursor] = useState<number | null>(null);
  const [loadingMoreServer, setLoadingMoreServer] = useState<boolean>(false);
  const [forbiddenError, setForbiddenError] = useState<boolean>(false);

  const [onlinePresences, setOnlinePresences] = useState<UserPresence[]>([]);
  const [usersDirectory, setUsersDirectory] = useState<AppUser[]>(() => authService.getUsers());
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>('');

  // Marca temporal para destacar linhas com badge "novo"
  const [newAfterMs, setNewAfterMs] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(STORAGE_LAST_SEEN_KEY) || 0);
      return saved > 0 ? saved : Date.now() - 5 * 60 * 1000;
    } catch {
      return Date.now() - 5 * 60 * 1000;
    }
  });

  // Filtros
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('30D');
  const [customFrom, setCustomFrom] = useState<string>('');
  const [customTo, setCustomTo] = useState<string>('');
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [userDropdownOpen, setUserDropdownOpen] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<ActivityCategory | 'ALL'>('ALL');
  const [selectedWarehouse, setSelectedWarehouse] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Ordenação & Paginação
  const [sortColumn, setSortColumn] = useState<SortColumn>('timestampMs');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Expansão e Drawer de Utilizador
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});
  const [focusedUserKey, setFocusedUserKey] = useState<{
    key: string;
    name: string;
    role: string;
  } | null>(null);

  const fetchFeedData = useCallback(async (silent = false) => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    if (!silent) setIsRefreshing(true);
    try {
      const [auditRes, presences] = await Promise.all([
        authService.fetchAuditLogsPaginated({ limit: 2000, cursor: 0 }),
        authService.getOnlinePresences(),
      ]);

      if (auditRes.forbidden) {
        setForbiddenError(true);
        setAuditLogs([]);
      } else {
        setForbiddenError(false);
        setAuditLogs((prev) => {
          // Se o utilizador já carregou páginas extra, preservar e mesclar com as 2000 mais recentes
          const map = new Map<string, UserActivityLog>();
          auditRes.logs.forEach((l) => map.set(l.id, l));
          prev.forEach((l) => {
            if (!map.has(l.id)) map.set(l.id, l);
          });
          return Array.from(map.values());
        });
        setTotalServerLogs(auditRes.total);
        setHasMoreFromServer(auditRes.hasMore);
        setNextServerCursor(auditRes.nextCursor);
      }
      setOnlinePresences(presences || []);
      setUsersDirectory(authService.getUsers());
      setLastUpdatedAt(formatMaputoDateTime(new Date()));
    } catch (err) {
      console.warn('Erro ao atualizar feed de atividade:', err);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [canView]);

  const handleLoadOlderFromServer = async () => {
    if (!hasMoreFromServer || nextServerCursor === null || loadingMoreServer) return;
    setLoadingMoreServer(true);
    try {
      const res = await authService.fetchAuditLogsPaginated({
        limit: 1000,
        cursor: nextServerCursor,
      });
      if (res.success) {
        setAuditLogs((prev) => {
          const map = new Map<string, UserActivityLog>();
          prev.forEach((l) => map.set(l.id, l));
          res.logs.forEach((l) => {
            if (!map.has(l.id)) map.set(l.id, l);
          });
          return Array.from(map.values());
        });
        setHasMoreFromServer(res.hasMore);
        setNextServerCursor(res.nextCursor);
      }
    } finally {
      setLoadingMoreServer(false);
    }
  };

  // Carga inicial + marca vista como lida + polling a cada 15 segundos
  useEffect(() => {
    fetchFeedData(false);
    onMarkViewed?.();
    const timer = setInterval(() => {
      fetchFeedData(true);
    }, 15000);

    return () => {
      clearInterval(timer);
      try {
        localStorage.setItem(STORAGE_LAST_SEEN_KEY, String(Date.now()));
      } catch {
        // Ignorar
      }
    };
  }, [fetchFeedData, onMarkViewed]);

  const acknowledgeNewItems = () => {
    const now = Date.now();
    setNewAfterMs(now);
    try {
      localStorage.setItem(STORAGE_LAST_SEEN_KEY, String(now));
    } catch {
      // Ignorar
    }
    onMarkViewed?.();
  };

  // Unificação deduplicada das duas fontes: (a) auditoria + (b) folhas ENTRADAS, SAIDA, RDA
  const mergedFeed = useMemo<ActivityFeedItem[]>(() => {
    if (!canView || forbiddenError) return [];
    return mergeActivitySources({
      auditLogs,
      entradas: database.entradas || [],
      saidas: database.saidas || [],
      rda: database.rda || [],
      users: usersDirectory,
      newAfterMs,
    });
  }, [
    canView,
    forbiddenError,
    auditLogs,
    database.entradas,
    database.saidas,
    database.rda,
    usersDirectory,
    newAfterMs,
  ]);

  // Lista única de utilizadores presentes no feed + diretório
  const availableUsers = useMemo(() => {
    const map = new Map<string, { key: string; name: string; username: string; role: string }>();
    usersDirectory.forEach((u) => {
      const k = (u.username || u.nome).toLowerCase();
      map.set(k, {
        key: k,
        name: u.nome,
        username: u.username,
        role: u.funcao,
      });
    });
    mergedFeed.forEach((item) => {
      const k = (item.userUsername || item.userName || item.userId).toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          key: k,
          name: item.userName,
          username: item.userUsername,
          role: item.userRole,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [usersDirectory, mergedFeed]);

  // Estatísticas globais (antes da paginação, sobre todos os registos do feed)
  const globalStats = useMemo(() => computeActivityStats(mergedFeed), [mergedFeed]);

  // Filtragem
  const filteredItems = useMemo(() => {
    const nowMs = Date.now();
    const todayKey = getMaputoDayKey(nowMs);
    const sevenDaysMs = nowMs - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysMs = nowMs - 30 * 24 * 60 * 60 * 1000;

    const fromMs = customFrom ? Date.parse(`${customFrom}T00:00:00+02:00`) : 0;
    const toMs = customTo ? Date.parse(`${customTo}T23:59:59.999+02:00`) : Number.MAX_SAFE_INTEGER;
    const q = searchQuery.trim().toLowerCase();

    return mergedFeed.filter((item) => {
      // Período
      if (periodPreset === 'TODAY') {
        if (getMaputoDayKey(item.timestampMs) !== todayKey) return false;
      } else if (periodPreset === '7D') {
        if (item.timestampMs < sevenDaysMs) return false;
      } else if (periodPreset === '30D') {
        if (item.timestampMs < thirtyDaysMs) return false;
      } else if (periodPreset === 'CUSTOM') {
        if (customFrom && !isNaN(fromMs) && item.timestampMs < fromMs) return false;
        if (customTo && !isNaN(toMs) && item.timestampMs > toMs) return false;
      }

      // Multi-utilizador
      if (selectedUsers.length > 0) {
        const uKey = (item.userUsername || item.userName || item.userId).toLowerCase();
        const nameKey = item.userName.toLowerCase();
        if (!selectedUsers.includes(uKey) && !selectedUsers.includes(nameKey)) return false;
      }

      // Tipo
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;

      // Armazém
      if (selectedWarehouse !== 'ALL') {
        if (!item.warehouse.toUpperCase().includes(selectedWarehouse.toUpperCase())) return false;
      }

      // Pesquisa PN / RDA / Fleet / Descrição / Requisitante / Detalhe
      if (q) {
        const haystack = [
          item.pn,
          item.rdaNumber,
          item.fleetNo,
          item.description,
          item.requestor,
          item.project,
          item.details,
          item.action,
          item.userName,
          item.userUsername,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    mergedFeed,
    periodPreset,
    customFrom,
    customTo,
    selectedUsers,
    selectedCategory,
    selectedWarehouse,
    searchQuery,
  ]);

  // Ordenação
  const sortedItems = useMemo(() => {
    const arr = [...filteredItems];
    const dir = sortDirection === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      if (sortColumn === 'timestampMs') {
        return (a.timestampMs - b.timestampMs) * dir;
      }
      const va = String((a as any)[sortColumn] || '').toLowerCase();
      const vb = String((b as any)[sortColumn] || '').toLowerCase();
      return va.localeCompare(vb) * dir;
    });
    return arr;
  }, [filteredItems, sortColumn, sortDirection]);

  // Paginação
  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedItems.slice(start, start + pageSize);
  }, [sortedItems, safePage, pageSize]);

  useEffect(() => {
    setCurrentPage(1);
  }, [periodPreset, customFrom, customTo, selectedUsers, selectedCategory, selectedWarehouse, searchQuery, pageSize]);

  const handleSort = (col: SortColumn) => {
    if (sortColumn === col) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortDirection(col === 'timestampMs' ? 'desc' : 'asc');
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleUserSelection = (userKey: string) => {
    setSelectedUsers((prev) =>
      prev.includes(userKey) ? prev.filter((k) => k !== userKey) : [...prev, userKey]
    );
  };

  const resetFilters = () => {
    setPeriodPreset('30D');
    setCustomFrom('');
    setCustomTo('');
    setSelectedUsers([]);
    setSelectedCategory('ALL');
    setSelectedWarehouse('ALL');
    setSearchQuery('');
  };

  const openUserActivityDrawer = (item: { userUsername?: string; userName: string; userRole: string }) => {
    const key = (item.userUsername || item.userName).toLowerCase();
    setFocusedUserKey({
      key,
      name: item.userName,
      role: item.userRole,
    });
  };

  const focusedUserDays = useMemo(() => {
    if (!focusedUserKey) return [];
    return summarizeUserActivityByDay(mergedFeed, focusedUserKey.key);
  }, [mergedFeed, focusedUserKey]);

  const activeUsersNow = useMemo(() => {
    return onlinePresences.filter((p) => p.status === 'ONLINE' || p.status === 'AUSENTE');
  }, [onlinePresences]);

  const newItemsCount = useMemo(
    () => mergedFeed.filter((item) => item.isNew).length,
    [mergedFeed]
  );

  // Guard de permissão RBAC
  if (!canView || forbiddenError) {
    return (
      <div className="max-w-2xl mx-auto my-12 p-8 bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl shadow-sm text-center">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">
          {t('b4a.restrictedGlobalAudit')}</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {t('b4a.onlyAdminAuditDesc')} <strong>{t('ops.recordedBy')}</strong>.
        </p>
      </div>
    );
  }

  const renderSortIcon = (col: SortColumn) => {
    if (sortColumn !== col) return <ArrowUpDown className="w-3.5 h-3.5 opacity-40" />;
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
    );
  };

  return (
    <div className="space-y-5 pb-12">
      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-5 shadow-sm">
        <div className="flex items-start gap-3.5">
          <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                {t('b4a.globalActivityAudit')}</h1>
              {newItemsCount > 0 && (
                <button
                  onClick={acknowledgeNewItems}
                  title={t('b4a.clickMarkAllSeen')}
                  className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:opacity-85 transition"
                >
                  {newItemsCount} novo{newItemsCount > 1 ? 's' : ''} {t('b4a.dotMarkRead')}</button>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              {t('b4a.immutableAuditDesc')}{lastUpdatedAt && (
                <span className="ml-2 text-slate-400 dark:text-slate-500 tabular-nums">
                  {t('b4a.lastReadColon')} {lastUpdatedAt}
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => fetchFeedData(false)}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1e2f4f] transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            {t('rdaTracking.refresh')}</button>

          {canExport && (
            <>
              <button
                onClick={() => exportActivityToExcel(sortedItems)}
                disabled={sortedItems.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                {t('b4a.exportExcel')}</button>
              <button
                onClick={() =>
                  exportActivityToPDF(
                    sortedItems,
                    `Filtro: ${periodPreset} | Armazém: ${selectedWarehouse} | Tipo: ${
                      selectedCategory === 'ALL' ? 'Todos' : getActivityCategoryLabel(selectedCategory)
                    }`
                  )
                }
                disabled={sortedItems.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white transition disabled:opacity-40"
              >
                <FileText className="w-3.5 h-3.5" />
                {t('ops.exportPdf')}</button>
            </>
          )}
        </div>
      </div>

      {/* Cartões de Resumo no Topo */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* 1. Operações Hoje & Total */}
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-4 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('b4a.opsToday')}</span>
            <Clock className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-3">
            <div className="text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
              {globalStats.todayOperations}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              {globalStats.totalOperations} {t('b4a.loadedInHistory')}{totalServerLogs > auditLogs.length ? ` (${totalServerLogs} no arquivo servidor)` : ''}
            </p>
          </div>
          {hasMoreFromServer && (
            <button
              onClick={handleLoadOlderFromServer}
              disabled={loadingMoreServer}
              className="mt-3 w-full py-1.5 px-2.5 text-xs font-semibold rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition"
            >
              {loadingMoreServer ? t('common.loading') : t('b4a.loadOlderHistory')}
            </button>
          )}
        </div>

        {/* 2. Ranking de Utilizadores */}
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('b4a.userRanking')}</span>
            <Users className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {globalStats.userRanking.slice(0, 5).map((u, idx) => (
              <button
                key={u.userKey}
                onClick={() =>
                  openUserActivityDrawer({
                    userUsername: u.userUsername,
                    userName: u.userName,
                    userRole: u.userRole,
                  })
                }
                className="w-full flex items-center justify-between text-left px-2 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-[#172642] transition text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-4 h-4 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center font-bold text-[10px] shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {u.userName}
                  </span>
                  <span className="text-[10px] text-slate-400 shrink-0">
                    {translateRoleLabel(u.userRole)}
                  </span>
                </div>
                <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums ml-2 shrink-0">
                  {u.count}
                </span>
              </button>
            ))}
            {globalStats.userRanking.length === 0 && (
              <p className="text-xs text-slate-400">{t('b4a.noOpsRecorded')}</p>
            )}
          </div>
        </div>

        {/* 3. Operações por Tipo */}
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('b4a.opsByType')}</span>
            <Filter className="w-4 h-4 text-violet-500" />
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {globalStats.byCategory.slice(0, 6).map((cat) => {
              const colors = getActivityCategoryColors(cat.category);
              const active = selectedCategory === cat.category;
              return (
                <button
                  key={cat.category}
                  onClick={() =>
                    setSelectedCategory(active ? 'ALL' : cat.category)
                  }
                  className={`w-full flex items-center justify-between px-2 py-1 rounded-lg text-xs transition ${
                    active
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 ring-1 ring-indigo-400'
                      : 'hover:bg-slate-50 dark:hover:bg-[#172642]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${colors.dot}`} />
                    <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                      {cat.label}
                    </span>
                  </span>
                  <span className="font-bold text-slate-800 dark:text-white tabular-nums ml-2">
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 4. Utilizadores Ativos Agora */}
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('b4a.activeUsersNow')}</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 tabular-nums">
              {activeUsersNow.length}
            </span>
          </div>
          <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
            {activeUsersNow.map((p) => (
              <button
                key={p.userId}
                onClick={() =>
                  openUserActivityDrawer({
                    userUsername: p.username,
                    userName: p.nome,
                    userRole: p.funcao,
                  })
                }
                className="w-full flex items-center justify-between px-2 py-1 rounded-lg hover:bg-slate-50 dark:hover:bg-[#172642] text-xs transition text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      p.status === 'ONLINE' ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                  />
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {p.nome}
                  </span>
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[110px]">
                  {p.currentView || p.device || p.status}
                </span>
              </button>
            ))}
            {activeUsersNow.length === 0 && (
              <p className="text-xs text-slate-400 py-2">{t('b4a.noActiveUsers')}</p>
            )}
          </div>
        </div>
      </div>

      {/* Destaques: Últimas Edições (Âmbar) & Últimas Eliminações (Vermelho) */}
      {(globalStats.latestEdits.length > 0 || globalStats.latestDeletions.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-xs uppercase tracking-wider">
                <Edit3 className="w-4 h-4" />
                {t('b4a.latestEditsTitle')}</div>
              <button
                onClick={() => setSelectedCategory(selectedCategory === 'EDIT' ? 'ALL' : 'EDIT')}
                className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
              >
                {selectedCategory === 'EDIT' ? t('b4a.viewAllFem') : t('b4a.filterEdits')}
              </button>
            </div>
            <div className="space-y-1.5">
              {globalStats.latestEdits.slice(0, 3).map((ed) => (
                <div
                  key={ed.id}
                  onClick={() => {
                    setExpandedRowIds((prev) => ({ ...prev, [ed.id]: true }));
                    setSelectedCategory('EDIT');
                  }}
                  className="cursor-pointer bg-white/80 dark:bg-[#101b30]/80 border border-amber-200/80 dark:border-amber-800/40 rounded-xl px-3 py-2 text-xs hover:border-amber-400 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {ed.userName} · {ed.action}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatMaputoDateTime(ed.timestamp)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {ed.details}
                  </p>
                </div>
              ))}
              {globalStats.latestEdits.length === 0 && (
                <p className="text-xs text-amber-700/70 dark:text-amber-300/70">{t('b4a.noRecentEdits')}</p>
              )}
            </div>
          </div>

          <div className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 rounded-2xl p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div className="flex items-center gap-2 text-rose-800 dark:text-rose-300 font-bold text-xs uppercase tracking-wider">
                <Trash2 className="w-4 h-4" />
                {t('b4a.latestDeletesTitle')}</div>
              <button
                onClick={() => setSelectedCategory(selectedCategory === 'DELETE' ? 'ALL' : 'DELETE')}
                className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:underline"
              >
                {selectedCategory === 'DELETE' ? t('b4a.viewAllFem') : t('b4a.filterDeletes')}
              </button>
            </div>
            <div className="space-y-1.5">
              {globalStats.latestDeletions.slice(0, 3).map((del) => (
                <div
                  key={del.id}
                  onClick={() => {
                    setExpandedRowIds((prev) => ({ ...prev, [del.id]: true }));
                    setSelectedCategory('DELETE');
                  }}
                  className="cursor-pointer bg-white/80 dark:bg-[#101b30]/80 border border-rose-200/80 dark:border-rose-800/40 rounded-xl px-3 py-2 text-xs hover:border-rose-400 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {del.userName} · {del.action}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                      {formatMaputoDateTime(del.timestamp)}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                    {del.details}
                  </p>
                </div>
              ))}
              {globalStats.latestDeletions.length === 0 && (
                <p className="text-xs text-rose-700/70 dark:text-rose-300/70">{t('b4a.noDeletionsRecorded')}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Barra de Filtros */}
      <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          {/* Pesquisa PN / RDA / Fleet */}
          <div className="xl:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('b4a.globalSearchPh')}
              className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Período */}
          <div>
            <select
              value={periodPreset}
              onChange={(e) => setPeriodPreset(e.target.value as PeriodPreset)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="TODAY">{t('b4a.periodToday')}</option>
              <option value="7D">{t('b4a.periodLast7d')}</option>
              <option value="30D">{t('b4a.periodLast30d')}</option>
              <option value="ALL">{t('b4a.periodAllHistory')}</option>
              <option value="CUSTOM">{t('b4a.periodCustom')}</option>
            </select>
          </div>

          {/* Tipo */}
          <div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value as ActivityCategory | 'ALL')}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">{t('b4a.typeAllOps')}</option>
              {ALL_ACTIVITY_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {getActivityCategoryLabel(cat)}
                </option>
              ))}
            </select>
          </div>

          {/* Armazém */}
          <div>
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">{t('b4a.warehouseAll')}</option>
              <option value="PEMBA">Pemba</option>
              <option value="AFUNGI">Afungi</option>
              <option value="MAPUTO">Maputo</option>
            </select>
          </div>
        </div>

        {/* Linha 2 de filtros: Datas custom + Multi-seleção utilizadores */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* Multi-utilizador */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setUserDropdownOpen((o) => !o)}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1d2e4c]"
              >
                <Users className="w-3.5 h-3.5 text-indigo-500" />
                {t('b4a.usersOpen')}{selectedUsers.length === 0 ? t('common.all') : `${selectedUsers.length} selec.`})
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              {userDropdownOpen && (
                <div className="absolute left-0 mt-1.5 w-64 max-h-64 overflow-y-auto z-30 bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#2a4066] rounded-xl shadow-xl p-2 space-y-1">
                  <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100 dark:border-[#233758] mb-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase">
                      {t('b4a.selectMultiple')}</span>
                    <button
                      onClick={() => setSelectedUsers([])}
                      className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold hover:underline"
                    >
                      {t('common.clear')}</button>
                  </div>
                  {availableUsers.map((u) => {
                    const checked = selectedUsers.includes(u.key);
                    return (
                      <label
                        key={u.key}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-[#172642] cursor-pointer text-xs"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleUserSelection(u.key)}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200 flex-1">
                          {u.name}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {translateRoleLabel(u.role)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {periodPreset === 'CUSTOM' && (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <Calendar className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 text-xs"
                  />
                  <span className="text-slate-400">{t('b4a.until')}</span>
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-slate-800 dark:text-slate-100 text-xs"
                  />
                </div>
              </div>
            )}

            {(selectedUsers.length > 0 ||
              selectedCategory !== 'ALL' ||
              selectedWarehouse !== 'ALL' ||
              searchQuery ||
              periodPreset !== '30D') && (
              <button
                onClick={resetFilters}
                className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline px-2 py-1"
              >
                {t('b4a.resetFilters')}</button>
            )}
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {t('common.showing')} <strong className="text-slate-800 dark:text-white">{sortedItems.length}</strong>{' '}
            {t('b4a.filteredOps')}</div>
        </div>
      </div>

      {/* Estado de Carregamento */}
      {isLoading ? (
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-6 space-y-3">
          {[1, 2, 3, 4, 5].map((n) => (
            <div
              key={n}
              className="h-12 rounded-xl bg-slate-100 dark:bg-[#16233b] opacity-75"
            />
          ))}
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl p-12 text-center">
          <ShieldAlert className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {t('b4a.noOpsFoundFilters')}</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {t('b4a.adjustFiltersHint')}</p>
        </div>
      ) : (
        <>
          {/* Tabela Desktop */}
          <div className="hidden md:block bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#14223d] border-b border-slate-200 dark:border-[#233758] text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="w-8 px-3 py-3" />
                    <th
                      onClick={() => handleSort('timestampMs')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('b4a.dateTimeLower')} {renderSortIcon('timestampMs')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('userName')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('banner.user')} {renderSortIcon('userName')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('categoryLabel')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('movements.type')} {renderSortIcon('categoryLabel')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('details')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('b4a.detail')} {renderSortIcon('details')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('warehouse')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('ops.warehouse')} {renderSortIcon('warehouse')}
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort('origin')}
                      className="px-3 py-3 cursor-pointer select-none hover:text-slate-800 dark:hover:text-white"
                    >
                      <div className="flex items-center gap-1">
                        {t('rdaTracking.origin')} {renderSortIcon('origin')}
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1e3152] text-xs">
                  {paginatedItems.map((item) => {
                    const colors = getActivityCategoryColors(item.category);
                    const isExpanded = !!expandedRowIds[item.id];
                    const hasExpandableDetails =
                      Boolean(item.changes && item.changes.length > 0) ||
                      Boolean(item.deletedData) ||
                      Boolean(
                        item.pn ||
                          item.fleetNo ||
                          item.rdaNumber ||
                          item.project ||
                          item.requestor ||
                          item.serverTime
                      );

                    return (
                      <React.Fragment key={item.id}>
                        <tr
                          onClick={() => hasExpandableDetails && toggleExpand(item.id)}
                          className={`transition ${
                            hasExpandableDetails ? 'cursor-pointer' : ''
                          } ${
                            item.category === 'DELETE'
                              ? 'bg-rose-50/40 dark:bg-rose-950/10 hover:bg-rose-50/80 dark:hover:bg-rose-950/20'
                              : item.category === 'EDIT'
                              ? 'bg-amber-50/35 dark:bg-amber-950/10 hover:bg-amber-50/70 dark:hover:bg-amber-950/20'
                              : 'hover:bg-slate-50/90 dark:hover:bg-[#172642]'
                          }`}
                        >
                          <td className="px-3 py-3 text-slate-400">
                            {hasExpandableDetails && (
                              <ChevronRight
                                className={`w-4 h-4 transition-transform ${
                                  isExpanded ? 'rotate-90 text-indigo-600 dark:text-indigo-400' : ''
                                }`}
                              />
                            )}
                          </td>

                          {/* Data e hora */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums flex items-center gap-1.5">
                              {formatMaputoDateTime(item.timestamp)}
                              {item.isNew && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-500 text-white uppercase">
                                  novo
                                </span>
                              )}
                            </div>
                            {item.serverTime && (
                              <div className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                                {t('b4a.servShortColon')} {formatMaputoDateTime(item.serverTime)}
                              </div>
                            )}
                          </td>

                          {/* Utilizador */}
                          <td className="px-3 py-3">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openUserActivityDrawer(item);
                              }}
                              className="text-left group"
                            >
                              <div className="font-semibold text-indigo-700 dark:text-indigo-300 group-hover:underline">
                                {item.userName}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {translateRoleLabel(item.userRole as UserRole)}
                                {item.userUsername ? ` · @${item.userUsername}` : ''}
                              </div>
                            </button>
                          </td>

                          {/* Tipo */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${colors.badge}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
                              {item.categoryLabel}
                            </span>
                          </td>

                          {/* Detalhe */}
                          <td className="px-3 py-3 max-w-md">
                            <div className="font-medium text-slate-800 dark:text-slate-100 line-clamp-2">
                              {item.details}
                            </div>
                            {item.changes && item.changes.length > 0 && (
                              <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-0.5 font-medium">
                                {item.changes.length} {t('b4a.fieldsChangedClick')}</div>
                            )}
                            {item.deletedData && (
                              <div className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5 font-medium">
                                {t('b4a.deletedRecordPreserved')}</div>
                            )}
                          </td>

                          {/* Armazém */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold text-[11px]">
                              <Warehouse className="w-3 h-3 opacity-60" />
                              {item.warehouse}
                            </span>
                          </td>

                          {/* Origem */}
                          <td className="px-3 py-3 whitespace-nowrap">
                            {item.origin === 'offline' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[11px]">
                                <WifiOff className="w-3 h-3" />
                                {t('topbar.offline')}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold text-[11px]">
                                <Globe className="w-3 h-3" />
                                {t('topbar.online')}</span>
                            )}
                          </td>
                        </tr>

                        {/* Linha expansível */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90 dark:bg-[#0d1628]">
                            <td colSpan={7} className="px-6 py-4 border-t border-slate-200/70 dark:border-[#1e3152]">
                              <div className="space-y-3">
                                {/* Chips de metadados técnicos */}
                                <div className="flex flex-wrap gap-2 text-[11px]">
                                  {item.pn && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>PN:</strong> {item.pn}
                                    </span>
                                  )}
                                  {item.description && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>{t('ops.descriptionColon')}</strong> {item.description}
                                    </span>
                                  )}
                                  {item.quantity !== undefined && item.quantity !== '' && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066] tabular-nums">
                                      <strong>{t('ops.qtyColon')}</strong> {item.quantity} {item.unitM || ''}
                                    </span>
                                  )}
                                  {item.fleetNo && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>Fleet Nº:</strong> {item.fleetNo}
                                    </span>
                                  )}
                                  {item.rdaNumber && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>{t('b4a.rdaNumColon')}</strong> {item.rdaNumber}
                                    </span>
                                  )}
                                  {item.project && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>{t('b4a.projectColon')}</strong> {item.project}
                                    </span>
                                  )}
                                  {item.requestor && (
                                    <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066]">
                                      <strong>{t('ops.requestorColon')}</strong> {item.requestor}
                                    </span>
                                  )}
                                  <span className="px-2 py-1 rounded-lg bg-white dark:bg-[#16233b] border border-slate-200 dark:border-[#2a4066] text-slate-500">
                                    <strong>{t('b4a.sourceColon')}</strong>{' '}
                                    {item.source === 'merged'
                                      ? t('b4a.auditPlusSheet')
                                      : item.source === 'sheet'
                                      ? t('b4a.googleMasterSheet')
                                      : t('b4a.auditLog')}
                                  </span>
                                </div>

                                {/* Diferenças Antes -> Depois */}
                                {item.changes && item.changes.length > 0 && (
                                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/50 bg-white dark:bg-[#101b30] overflow-hidden">
                                    <div className="px-3 py-2 bg-amber-50 dark:bg-amber-950/30 text-[11px] font-bold text-amber-800 dark:text-amber-300 uppercase tracking-wider">
                                      {t('b4a.changesBeforeAfter')}</div>
                                    <table className="w-full text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-100 dark:border-[#233758] text-slate-500 text-[11px]">
                                          <th className="px-3 py-1.5 text-left">Campo</th>
                                          <th className="px-3 py-1.5 text-left">Antes</th>
                                          <th className="px-3 py-1.5 text-left">{t('b4a.after')}</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 dark:divide-[#1e3152]">
                                        {item.changes.map((diff, i) => (
                                          <tr key={i}>
                                            <td className="px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">
                                              {diff.field}
                                            </td>
                                            <td className="px-3 py-1.5 text-rose-600 dark:text-rose-400 line-through">
                                              {String(diff.before ?? '—')}
                                            </td>
                                            <td className="px-3 py-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                                              {String(diff.after ?? '—')}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                )}

                                {/* Snapshot do registo eliminado */}
                                {item.deletedData && (
                                  <div className="rounded-xl border border-rose-200 dark:border-rose-800/50 bg-white dark:bg-[#101b30] overflow-hidden">
                                    <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/30 text-[11px] font-bold text-rose-800 dark:text-rose-300 uppercase tracking-wider">
                                      {t('b4a.deletedRecordData')}</div>
                                    <div className="p-3 grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                                      {Object.entries(item.deletedData)
                                        .filter(([k, v]) => !k.startsWith('_') && !k.includes('\n') && v !== '' && v !== undefined && v !== null)
                                        .map(([k, v]) => (
                                          <div
                                            key={k}
                                            className="p-2 rounded-lg bg-slate-50 dark:bg-[#16233b] border border-slate-100 dark:border-[#233758]"
                                          >
                                            <div className="text-[10px] font-semibold text-slate-400 uppercase">
                                              {k}
                                            </div>
                                            <div className="font-medium text-slate-800 dark:text-slate-100 break-words">
                                              {String(v)}
                                            </div>
                                          </div>
                                        ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cartões Telemóvel */}
          <div className="md:hidden space-y-3">
            {paginatedItems.map((item) => {
              const colors = getActivityCategoryColors(item.category);
              const isExpanded = !!expandedRowIds[item.id];
              return (
                <div
                  key={item.id}
                  onClick={() => toggleExpand(item.id)}
                  className={`bg-white dark:bg-[#101b30] border rounded-2xl p-4 shadow-sm space-y-2.5 ${
                    item.category === 'DELETE'
                      ? 'border-rose-300 dark:border-rose-800'
                      : item.category === 'EDIT'
                      ? 'border-amber-300 dark:border-amber-800'
                      : 'border-slate-200 dark:border-[#233758]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold ${colors.badge}`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
                      {item.categoryLabel}
                    </span>
                    <div className="text-right">
                      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                        {formatMaputoDateTime(item.timestamp)}
                      </div>
                      {item.isNew && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[9px] font-bold rounded bg-emerald-500 text-white uppercase">
                          novo
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-xs font-medium text-slate-800 dark:text-slate-100">
                    {item.details}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#1e3152] text-[11px]">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openUserActivityDrawer(item);
                      }}
                      className="font-semibold text-indigo-600 dark:text-indigo-400"
                    >
                      {item.userName} ({translateRoleLabel(item.userRole)})
                    </button>
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold">
                        {item.warehouse}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded font-semibold ${
                          item.origin === 'offline'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        }`}
                      >
                        {item.origin === 'offline' ? t('topbar.offline') : t('topbar.online')}
                      </span>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-[#1e3152] text-[11px]">
                      {item.changes && item.changes.length > 0 && (
                        <div className="space-y-1 bg-amber-50/80 dark:bg-amber-950/20 p-2.5 rounded-xl">
                          <div className="font-bold text-amber-800 dark:text-amber-300">
                            {t('rdaTracking.beforeAfter')}</div>
                          {item.changes.map((c, idx) => (
                            <div key={idx}>
                              <strong>{c.field}:</strong>{' '}
                              <span className="line-through text-rose-600">{String(c.before ?? '—')}</span>{' '}
                              →{' '}
                              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {String(c.after ?? '—')}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      {item.deletedData && (
                        <div className="space-y-1 bg-rose-50/80 dark:bg-rose-950/20 p-2.5 rounded-xl">
                          <div className="font-bold text-rose-800 dark:text-rose-300">
                            {t('b4a.deletedData')}</div>
                          {Object.entries(item.deletedData)
                            .filter(([k, v]) => !k.startsWith('_') && !k.includes('\n') && v !== '' && v !== undefined)
                            .slice(0, 10)
                            .map(([k, v]) => (
                              <div key={k}>
                                <strong>{k}:</strong> {String(v)}
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Paginação */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl px-4 py-3 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 tabular-nums">
              <span>{t('b4a.page')} {safePage} {t('common.of')} {totalPages}</span>
              <span>·</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-slate-200 dark:border-[#2a4066] bg-slate-50 dark:bg-[#16233b] text-xs"
              >
                <option value={25}>{t('b4a.perPage25')}</option>
                <option value={50}>{t('b4a.perPage50')}</option>
                <option value={100}>{t('b4a.perPage100')}</option>
                <option value={200}>{t('b4a.perPage200')}</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage(1)}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#16233b]"
                title={t('ops.firstPage')}
              >
                <ChevronsLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#16233b]"
                title={t('ops.previous')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#16233b]"
                title={t('ops.next')}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={safePage >= totalPages}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-[#2a4066] disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-[#16233b]"
                title={t('ops.lastPage')}
              >
                <ChevronsRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </>
      )}

      {/* Drawer / Modal de Atividade Resumida por Dia ao clicar no nome de um Utilizador */}
      {focusedUserKey && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-xl bg-white dark:bg-[#101b30] h-full shadow-2xl border-l border-slate-200 dark:border-[#233758] flex flex-col">
            <div className="p-5 border-b border-slate-200 dark:border-[#233758] flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
                  <UserIcon className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {focusedUserKey.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {translateRoleLabel(focusedUserKey.role)} {t('b4a.dotDailySummary')}</p>
                </div>
              </div>
              <button
                onClick={() => setFocusedUserKey(null)}
                className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-[#172642] text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {focusedUserDays.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  {t('b4a.noOpsForUser')}</p>
              ) : (
                focusedUserDays.map((day) => (
                  <div
                    key={day.dayKey}
                    className="border border-slate-200 dark:border-[#233758] rounded-2xl overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#14223d] flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800 dark:text-white tabular-nums">
                        {day.dayLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 tabular-nums">
                        {day.total} op.
                      </span>
                    </div>
                    <div className="px-4 py-2 flex flex-wrap gap-1.5 border-b border-slate-100 dark:border-[#1e3152]">
                      {Object.entries(day.byCategory).map(([label, cnt]) => (
                        <span
                          key={label}
                          className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#16233b] text-slate-700 dark:text-slate-300 font-semibold"
                        >
                          {label}: {cnt}
                        </span>
                      ))}
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#1e3152]">
                      {day.items.map((it) => (
                        <div key={it.id} className="px-4 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-800 dark:text-slate-100">
                              {it.categoryLabel}
                            </span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatMaputoDateTime(it.timestamp)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {it.details}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-[#233758] flex items-center justify-between bg-slate-50 dark:bg-[#0d1628]">
              <button
                onClick={() => {
                  setSelectedUsers([focusedUserKey.key]);
                  setFocusedUserKey(null);
                }}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white transition"
              >
                {t('b4a.filterMainTableUser')}</button>
              <button
                onClick={() => setFocusedUserKey(null)}
                className="px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-[#2a4066] text-slate-600 dark:text-slate-300"
              >
                {t('common.close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
