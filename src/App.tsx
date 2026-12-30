/**
 * RENCO Pemba - Gestão de Stock | Projeto 8900
 * Progressive Web Application (PWA) with Google Sheets 2-Way Sync & RBAC
 */
import React, { useState, useEffect, useCallback, useRef, useMemo, Suspense, lazy } from 'react';
import * as FramerMotion from 'framer-motion';
const motion = (FramerMotion as any).motion || {
  main: (props: any) => <main {...props} />,
  div: (props: any) => <div {...props} />,
  section: (props: any) => <section {...props} />,
  button: (props: any) => <button {...props} />,
};
const AnimatePresence: React.FC<{ children?: React.ReactNode; mode?: 'sync' | 'wait' | 'popLayout'; initial?: boolean }> =
  (FramerMotion as any).AnimatePresence || (({ children }) => <>{children}</>);
const useReducedMotionSafe: () => boolean | null =
  (FramerMotion as any).useReducedMotion || (() => false);
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';
import { BannerHero } from './components/BannerHero';
import { ActionCards } from './components/ActionCards';
import { StockCategorization } from './components/StockCategorization';
import { WeeklyFlowChart } from './components/WeeklyFlowChart';
import { RecentMovements } from './components/RecentMovements';
import { BottomNav } from './components/BottomNav';
import { OfflineQueueBanner } from './components/OfflineQueueBanner';
import { SectionErrorBoundary } from './components/SectionErrorBoundary';
import { GlobalDashboardMZ } from './components/Views/GlobalDashboardMZ';
import { LocalDashboard } from './components/Views/LocalDashboard';
import { SyncReminder } from './components/SyncReminder';
import { LoginView } from './components/Views/LoginView';
import { MaintenanceView } from './components/MaintenanceView';
import { PostLoginWarehouseSelectScreen } from './components/PostLoginWarehouseSelectScreen';
import { SyncVignette } from './components/SyncVignette';
import { NavigationLoader, RouteSuspenseFallback } from './components/NavigationLoader';
import { PersistentUpdateBanner } from './components/PersistentUpdateBanner';
import { BuildVersionFooter } from './components/BuildVersionFooter';

// Code-splitting e carregamento sob demanda (Lazy Loading) das vistas e módulos pesados
const InventoryView = lazy(() => import('./components/Views/InventoryView').then(m => ({ default: m.InventoryView })));
const EntradasView = lazy(() => import('./components/Views/EntradasView').then(m => ({ default: m.EntradasView })));
const SaidasView = lazy(() => import('./components/Views/SaidasView').then(m => ({ default: m.SaidasView })));
const RDAView = lazy(() => import('./components/Views/RDAView').then(m => ({ default: m.RDAView })));
const CreateRDAView = lazy(() => import('./components/Views/CreateRDAView').then(m => ({ default: m.CreateRDAView })));
const GlobalSearchView = lazy(() => import('./components/Views/GlobalSearchView').then(m => ({ default: m.GlobalSearchView })));
const GlobalStockView = lazy(() => import('./components/Views/GlobalStockView').then(m => ({ default: m.GlobalStockView })));
const StockVelocityView = lazy(() => import('./components/Views/StockVelocityView').then(m => ({ default: m.StockVelocityView })));
const StockParadoView = lazy(() => import('./components/Views/StockParadoView').then(m => ({ default: m.StockParadoView })));
const ReportsView = lazy(() => import('./components/Views/ReportsView').then(m => ({ default: m.ReportsView })));
const AlertsView = lazy(() => import('./components/Views/AlertsView').then(m => ({ default: m.AlertsView })));
const SettingsView = lazy(() => import('./components/Views/SettingsView').then(m => ({ default: m.SettingsView })));
const UsersView = lazy(() => import('./components/Views/UsersView').then(m => ({ default: m.UsersView })));
const PermissionsView = lazy(() => import('./components/Views/PermissionsView').then(m => ({ default: m.PermissionsView })));
const RequisitantesView = lazy(() => import('./components/Views/RequisitantesView').then(m => ({ default: m.RequisitantesView })));
const EquipamentosView = lazy(() => import('./components/Views/EquipamentosView').then(m => ({ default: m.EquipamentosView })));
const UserManualView = lazy(() => import('./components/Views/UserManualView').then(m => ({ default: m.UserManualView })));
const ActivityView = lazy(() => import('./components/Views/ActivityView').then(m => ({ default: m.ActivityView })));
const RdaTrackingView = lazy(() => import('./components/Views/RdaTrackingView').then(m => ({ default: m.RdaTrackingView })));
const RdaTrackingAdminView = lazy(() => import('./components/Views/RdaTrackingAdminView').then(m => ({ default: m.RdaTrackingAdminView })));
const RdaTrackingPortal = lazy(() => import('./components/Views/RdaTrackingPortal').then(m => ({ default: m.RdaTrackingPortal })));
const PoView = lazy(() => import('./components/Views/PoView').then(m => ({ default: m.PoView })));

// Modais carregados sob demanda
const ModalEntrada = lazy(() => import('./components/ModalEntrada').then(m => ({ default: m.ModalEntrada })));
const ModalSaida = lazy(() => import('./components/ModalSaida').then(m => ({ default: m.ModalSaida })));
const ModalRDA = lazy(() => import('./components/ModalRDA').then(m => ({ default: m.ModalRDA })));
const ModalImportExcel = lazy(() => import('./components/ModalImportExcel').then(m => ({ default: m.ModalImportExcel })));
const ModalImportEquipamentos = lazy(() => import('./components/ModalImportEquipamentos').then(m => ({ default: m.ModalImportEquipamentos })));
const ModalEditProfile = lazy(() => import('./components/ModalEditProfile').then(m => ({ default: m.ModalEditProfile })));
const ModalTransferenciaStock = lazy(() => import('./components/ModalTransferenciaStock').then(m => ({ default: m.ModalTransferenciaStock })));
const TransferenciaContextualModal = lazy(() => import('./components/TransferenciaContextualModal').then(m => ({ default: m.TransferenciaContextualModal })));
const AdminShareModal = lazy(() => import('./components/AdminShareModal').then(m => ({ default: m.AdminShareModal })));

// Carregamento entre abas gerido pelo componente global NavigationLoader + RouteSuspenseFallback

import { sheetsService, matchesRdaNumber, preserveTotalPriceEur } from './services/sheetsService';
import { syncQueueService } from './services/syncQueueService';
import { authService, SESSION_INACTIVITY_LIMIT_MINUTES } from './services/authService';
import {
  rdaTrackingService,
  getTrackingSessionProfile,
  subscribeTrackingSession,
} from './services/rdaTrackingService';
import { backupService } from './services/backupService';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useSyncQueue } from './hooks/useSyncQueue';
import { useFileUpdateChecker } from './hooks/useFileUpdateChecker';
import { useWarehouseGuard } from './hooks/useWarehouseGuard';
import { ActiveTab, UserRole, SheetsDatabase, EntradaRecord, SaidaRecord, RDARecord, RequisitanteRecord, AppUser, MasterFileStatus, StockItem, WarehouseContext, EquipamentoRecord, EquipamentosMasterMeta } from './types';
import { useLanguage } from './i18n/LanguageContext';
import { NotificationToast, NotificationToastData } from './components/NotificationToast';
import { getWarehouseFromRdaNumber } from './utils/rdaUtils';
import { determineRecordWarehouse } from './utils/warehouseUtils';
import { filterRequisitantesByArea } from './utils/requisitanteUtils';
import { sumTotalEur } from './utils/stockValues';
import { syncSaidasWithMasterEquipamentos } from './utils/equipmentImport';
import { canAccessActivityView, computeFieldDiffs } from './utils/authorUtils';
import { mergeActivitySources } from './utils/activityFeed';
import {
  checkAppVersion,
  applyAppUpdateAndReload,
  cleanupVersionQueryParam,
  VERSION_CHECK_INTERVAL_MS,
} from './utils/appVersion';

import { Trash2, RefreshCw, AlertTriangle } from 'lucide-react';

// Atualização automática a partir do Google Sheets (o servidor já sincroniza a cada 5 min e envia via SSE)
const SHEETS_STALE_MS = 15 * 60 * 1000;
const SHEETS_PERIODIC_SYNC_MS = 30 * 60 * 1000;
const LAST_SHEETS_SYNC_KEY = 'renco_last_sync_timestamp';
// Mudar este valor força uma limpeza única de todos os dados locais em todos os dispositivos
const LOCAL_DATA_RESET_FLAG = 'renco_local_data_reset_2026_11_v4_wh_fix';

export default function App() {
  const [isTrackingPortalRoute, setIsTrackingPortalRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isPortalUrl = /^\/rastreio(-rda)?\/?$/i.test(window.location.pathname);
    const activeTracking = getTrackingSessionProfile();
    return isPortalUrl || activeTracking?.role === 'RESPONSAVEL_RASTREIO';
  });

  useEffect(() => {
    const syncPortalRoute = () => {
      if (typeof window === 'undefined') return;
      const activeTracking = getTrackingSessionProfile();
      if (activeTracking?.role === 'RESPONSAVEL_RASTREIO') {
        if (window.location.pathname !== '/rastreio-rda') {
          window.history.replaceState(null, '', '/rastreio-rda');
        }
        setIsTrackingPortalRoute(true);
        return;
      }
      setIsTrackingPortalRoute(/^\/rastreio(-rda)?\/?$/i.test(window.location.pathname));
    };

    window.addEventListener('popstate', syncPortalRoute);
    const unsubTracking = subscribeTrackingSession((profile) => {
      if (profile?.role === 'RESPONSAVEL_RASTREIO') {
        if (typeof window !== 'undefined' && window.location.pathname !== '/rastreio-rda') {
          window.history.replaceState(null, '', '/rastreio-rda');
        }
        setIsTrackingPortalRoute(true);
      }
    });

    return () => {
      window.removeEventListener('popstate', syncPortalRoute);
      unsubTracking();
    };
  }, []);

  const handleOpenRdaTrackingPortal = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/rastreio-rda');
    }
    setIsTrackingPortalRoute(true);
  }, []);

  const handleLeaveRdaTrackingPortal = useCallback(() => {
    const activeTracking = getTrackingSessionProfile();
    if (activeTracking?.role === 'RESPONSAVEL_RASTREIO') return;
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', '/');
    }
    setIsTrackingPortalRoute(false);
  }, []);

  // Portal Isolado "RASTREIO DE RDA" (/rastreio-rda): não monta a app principal nem carrega dados de armazém.
  if (isTrackingPortalRoute) {
    return (
      <Suspense
        fallback={
          <div className="min-h-[100dvh] w-full bg-slate-950 flex items-center justify-center">
            <div className="w-7 h-7 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
          </div>
        }
      >
        <RdaTrackingPortal onBackToMainLogin={handleLeaveRdaTrackingPortal} />
      </Suspense>
    );
  }

  return <MainWarehouseApp onOpenRdaTrackingPortal={handleOpenRdaTrackingPortal} />;
}

function MainWarehouseApp({ onOpenRdaTrackingPortal }: { onOpenRdaTrackingPortal: () => void }) {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();
  const prefersReducedMotion = useReducedMotionSafe();

  // User Authentication & Session - Restaura automaticamente do sessionStorage dentro do limite de inatividade
  const [currentUser, setCurrentUser] = useState<AppUser | null>(() => authService.getCurrentSession());
  const [showWarehouseSelectorScreen, setShowWarehouseSelectorScreen] = useState<boolean>(() => {
    const restored = authService.getCurrentSession();
    if (!restored) return false;
    const savedWh = authService.getSessionWarehouseContext();
    if (savedWh === 'PEMBA' || savedWh === 'AFUNGI' || savedWh === 'MAPUTO' || savedWh === 'ALL') {
      return false;
    }
    const access = restored.armazemAcesso || 'PEMBA';
    const hasGlobal = restored.funcao === 'ADMIN' || restored.funcao === 'MANAGER' || access === 'AMBOS' || access === 'TODOS';
    return hasGlobal;
  });

  // Modo de Manutenção
  const [maintenanceMode, setMaintenanceMode] = useState<boolean>(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState<string>('');
  const [isCheckingMaintenance, setIsCheckingMaintenance] = useState<boolean>(false);

  const checkMaintenanceStatus = useCallback(async (silent: boolean = false) => {
    if (!silent) {
      setIsCheckingMaintenance(true);
    }
    try {
      const res = await fetch('/api/config');
      const data = await res.json();
      if (data && data.success) {
        const nextMode = !!data.maintenanceMode;
        const nextMsg = data.maintenanceMessage || '';
        setMaintenanceMode((prev) => (prev === nextMode ? prev : nextMode));
        setMaintenanceMessage((prev) => (prev === nextMsg ? prev : nextMsg));
      }
    } catch (e) {
    } finally {
      if (!silent) {
        setIsCheckingMaintenance(false);
      }
    }
  }, []);

  useEffect(() => {
    checkMaintenanceStatus(true);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      checkMaintenanceStatus(true);
    }, 60000);
    return () => clearInterval(interval);
  }, [checkMaintenanceStatus]);

  // Navigation and RBAC states
  const [activeTab, setActiveTabState] = useState<ActiveTab>('dashboard');
  const [isRouteTransitioning, setIsRouteTransitioning] = useState(false);
  const [isSuspenseLoading, setIsSuspenseLoading] = useState(false);
  const routeNavStartedAtRef = useRef<number>(0);
  const tabNavRafRef = useRef<number | null>(null);
  const warehouseNavRafRef = useRef<number | null>(null);
  const [userRole, setUserRole] = useState<UserRole>(() => currentUser?.funcao || 'ADMIN');
  const [userName, setUserName] = useState(() => currentUser?.nome || 'Percélio Raiva');
  const [userEmail, setUserEmail] = useState(() => currentUser?.email || 'percelio.raiva@renco.it');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [globalSearchTerm, setGlobalSearchTerm] = useState('');
  const [inventoryFilterStatus, setInventoryFilterStatus] = useState<string>('TODOS');
  const [inventoryFilterCategory, setInventoryFilterCategory] = useState<string>('TODAS');
  const [rdaStatusFilter, setRdaStatusFilter] = useState<string>('TODOS');
  const [rdaCategoryFilter, setRdaCategoryFilter] = useState<string>('TODAS');

  // Estados de Multi-Armazém (Pemba / Afungi / Maputo)
  const [activeWarehouseContext, setActiveWarehouseContextState] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL'>(() => {
    const savedWh = authService.getSessionWarehouseContext();
    if (savedWh === 'PEMBA' || savedWh === 'AFUNGI' || savedWh === 'MAPUTO' || savedWh === 'ALL') {
      return savedWh;
    }
    return 'PEMBA';
  });
  const activeWarehouseContextRef = useRef(activeWarehouseContext);
  activeWarehouseContextRef.current = activeWarehouseContext;
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferDefaultPn, setTransferDefaultPn] = useState('');
  const [transferDefaultOrigin, setTransferDefaultOrigin] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>('PEMBA');

  // Estado do Modal de Partilha da Aplicação (Exclusivo Administrador)
  const [isAdminShareModalOpen, setIsAdminShareModalOpen] = useState(false);

  // Estado do Modal Oculto de Purga Total e Reposição de Fábrica (Exclusivo Administrador: Ctrl + Shift + Alt + X)
  const [isPurgeModalOpen, setIsPurgeModalOpen] = useState(false);
  const [isPurging, setIsPurging] = useState(false);
  const [unreadActivityCount, setUnreadActivityCount] = useState<number>(0);

  // Controlo de Versão da Aplicação (consulta /version.json no servidor vs versão em execução + Service Worker)
  const [swUpdateDetected, setSwUpdateDetected] = useState<boolean>(() =>
    Boolean(typeof window !== 'undefined' && (window as any).__RENCO_SW_UPDATE_WAITING__)
  );
  const [hasAppUpdate, setHasAppUpdate] = useState<boolean>(() =>
    Boolean(typeof window !== 'undefined' && (window as any).__RENCO_SW_UPDATE_WAITING__)
  );
  const [isUpdatingApp, setIsUpdatingApp] = useState<boolean>(false);
  const [serverAppVersion, setServerAppVersion] = useState<string>('');
  const [appUpdateLoopBlocked, setAppUpdateLoopBlocked] = useState<boolean>(false);

  // Escuta de atalhos de teclado globais para Administrador:
  // - Ctrl + Shift + S ou Alt + S: Modal de Partilha
  // - Ctrl + Shift + Alt + X ou Ctrl + Shift + Alt + Delete: Purga Total de Fábrica (Remoção total de ligações e memórias)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (userRole !== 'ADMIN') return;

      if (
        (e.ctrlKey && e.shiftKey && (e.key === 'S' || e.key === 's')) ||
        (e.altKey && (e.key === 's' || e.key === 'S'))
      ) {
        e.preventDefault();
        setIsAdminShareModalOpen((prev) => !prev);
      } else if (
        (e.ctrlKey && e.shiftKey && e.altKey && (e.key === 'X' || e.key === 'x')) ||
        (e.ctrlKey && e.shiftKey && e.altKey && (e.key === 'Delete' || e.key === 'Backspace'))
      ) {
        e.preventDefault();
        setIsPurgeModalOpen(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [userRole]);

  const isAuthenticated = Boolean(currentUser);
  const currentUserRef = useRef<AppUser | null>(currentUser);
  currentUserRef.current = currentUser;
  const activeTabRef = useRef<ActiveTab>(activeTab);
  activeTabRef.current = activeTab;

  // Navegação centralizada instantânea (sem atraso artificial de 380ms em cada clique)
  const setActiveTab = useCallback((next: React.SetStateAction<ActiveTab>) => {
    const resolved = typeof next === 'function' ? next(activeTabRef.current) : next;
    if (resolved === activeTabRef.current) return;
    setActiveTabState(resolved);
  }, []);

  // Troca de contexto de armazém (Pemba / Afungi / Maputo / Global MZ) imediata
  const setActiveWarehouseContext = useCallback(
    (next: React.SetStateAction<'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL'>) => {
      const resolved = typeof next === 'function' ? next(activeWarehouseContextRef.current) : next;
      if (resolved === activeWarehouseContextRef.current) return;
      setActiveWarehouseContextState(resolved);
    },
    []
  );

  // Encerra o estado de transição assim que o chunk lazy termina de carregar
  useEffect(() => {
    if (!isRouteTransitioning || isSuspenseLoading) return;
    setIsRouteTransitioning(false);
  }, [isRouteTransitioning, isSuspenseLoading, activeTab, activeWarehouseContext]);

  useEffect(() => {
    return () => {
      if (tabNavRafRef.current !== null) {
        window.cancelAnimationFrame(tabNavRafRef.current);
      }
      if (warehouseNavRafRef.current !== null) {
        window.cancelAnimationFrame(warehouseNavRafRef.current);
      }
    };
  }, []);

  // Sincronização contínua de utilizadores com preservação absoluta de todas as contas (intervalo fixo, não recria a cada alteração)
  useEffect(() => {
    authService.syncUsersWithServer();
    authService.syncAuditLogsWithServer();

    const syncInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      authService.syncUsersWithServer();
    }, 60000);

    const handleWindowFocus = () => {
      authService.syncUsersWithServer();
    };
    window.addEventListener('focus', handleWindowFocus);

    const handleSessionTerminated = () => {
      setCurrentUser(null);
      setShowWarehouseSelectorScreen(false);
    };
    window.addEventListener('renco_session_terminated', handleSessionTerminated);

    const unsub = authService.subscribeToUserUpdates((freshUsers) => {
      const active = currentUserRef.current;
      if (active) {
        const found = freshUsers.find(
          (u) => u.id === active.id || u.username.toLowerCase() === active.username.toLowerCase()
        );
        if (!found || found.status === 'INATIVO') {
          authService.logout(found?.status === 'INATIVO' ? 'utilizador desativado no servidor' : 'utilizador apagado no servidor');
          return;
        }
        if (
          found.funcao !== active.funcao ||
          found.nome !== active.nome ||
          found.email !== active.email ||
          found.avatar !== active.avatar ||
          found.armazemAcesso !== active.armazemAcesso ||
          found.cargo !== active.cargo
        ) {
          setUserRole(found.funcao);
          setUserName(found.nome);
          if (found.email) setUserEmail(found.email);
          setCurrentUser(found);
        }
      }
    });

    return () => {
      clearInterval(syncInterval);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('renco_session_terminated', handleSessionTerminated);
      unsub();
    };
  }, []);

  // Heartbeat de presença em tempo real (intervalo estável: só recria em login/logout, nunca ao mudar de aba)
  useEffect(() => {
    if (!isAuthenticated) return;

    authService.sendHeartbeat(activeTabRef.current);

    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      authService.sendHeartbeat(activeTabRef.current);
    }, 45000);

    return () => clearInterval(timer);
  }, [isAuthenticated]);

  const handleLogout = useCallback((reasonArg?: unknown) => {
    const reason = typeof reasonArg === 'string' && reasonArg.trim() ? reasonArg : 'logout manual';
    authService.logout(reason);
    void rdaTrackingService.logout().catch(() => {});
    setCurrentUser(null);
    setShowWarehouseSelectorScreen(false);
    setActiveTab('dashboard');
  }, []);

  const handleLoginSuccess = useCallback((user: AppUser) => {
    setCurrentUser(user);
    setUserRole(user.funcao);
    setUserName(user.nome);
    setUserEmail(user.email || '');

    const userAccess = user.armazemAcesso || 'PEMBA';
    const isAdmin = user.funcao === 'ADMIN';
    const isManager = user.funcao === 'MANAGER';
    const hasGlobal = isAdmin || isManager || userAccess === 'AMBOS' || userAccess === 'TODOS';

    let allowed: WarehouseContext[] = [];
    if (hasGlobal) {
      allowed = ['PEMBA', 'AFUNGI', 'MAPUTO', 'ALL'];
    } else if (userAccess === 'AFUNGI') {
      allowed = ['AFUNGI'];
    } else if (userAccess === 'MAPUTO') {
      allowed = ['MAPUTO'];
    } else {
      allowed = ['PEMBA'];
    }

    if (allowed.length === 1) {
      // Se o utilizador tiver acesso a APENAS UM armazém: entra diretamente no dashboard desse armazém, sem mostrar o seletor e sem passar pelo dashboard global.
      setActiveWarehouseContext(allowed[0]);
      authService.setSessionWarehouseContext(allowed[0]);
      setShowWarehouseSelectorScreen(false);
      setActiveTab('dashboard');
    } else {
      // Se o utilizador tiver acesso a VÁRIOS armazéns ou acesso GLOBAL (administrador): mostra um ecrã de seleção após o login.
      setShowWarehouseSelectorScreen(true);
    }
  }, []);

  // Guarda em sessionStorage o armazém ativo para sobreviver a recarregamentos da página
  useEffect(() => {
    if (isAuthenticated && !showWarehouseSelectorScreen) {
      authService.setSessionWarehouseContext(activeWarehouseContext);
    }
  }, [isAuthenticated, showWarehouseSelectorScreen, activeWarehouseContext]);

  // Database State - Starts strictly clean / 0
  const [database, setDatabase] = useState<SheetsDatabase>(() => sheetsService.getDatabase());
  const [metrics, setMetrics] = useState(() => sheetsService.getMetrics());
  const [isSyncing, setIsSyncing] = useState(false);
  const [isManualSyncing, setIsManualSyncing] = useState(false);
  const [webAppUrl, setWebAppUrl] = useState(() => sheetsService.getWebAppUrl());
  const [isInitialSyncing, setIsInitialSyncing] = useState<boolean>(true);

  // Função auxiliar de registo de diagnóstico [DB-SRC]
  const logDbSrc = useCallback((db: SheetsDatabase, source: string) => {
    const stocks = Array.isArray(db?.stocks) ? db.stocks : [];
    const totalEUR = sumTotalEur(stocks).total;
    const ts = (db as any)?.lastModified || (db as any)?.serverTimestamp || db?.lastSyncTime;
    console.log('[DB-SRC]', source, 'stocks:', stocks.length, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
  }, []);

  // Ref e função centralizada para aplicar atualizações na Base de Dados prevenindo condições de corrida
  const dbVersionRef = useRef<number>(0);
  const appliedSignatureRef = useRef<string>('');
  const appliedContentHashRef = useRef<string>('');

  const applyDatabase = useCallback((db: SheetsDatabase, source: string, force: boolean = false) => {
    if (!db || !Array.isArray(db.stocks) || db.stocks.length === 0) {
      return;
    }

    const rawTs =
      (db as any).lastModified ??
      (db as any).serverTimestamp ??
      db.lastSyncTime ??
      (db as any).lastSync ??
      db.fileVersion ??
      db.lastSavedAt;

    let ts = 0;
    if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
      ts = rawTs;
    } else if (typeof rawTs === 'string' && rawTs.trim()) {
      const parsed = Date.parse(rawTs);
      if (!isNaN(parsed)) ts = parsed;
      else {
        const num = Number(rawTs);
        if (!isNaN(num)) ts = num;
      }
    }

    const effectiveTs = ts > 0 ? ts : Date.now();
    const incomingHash = String(db.contentHash || '').trim();
    const hashChanged = Boolean(incomingHash && incomingHash !== appliedContentHashRef.current);
    const dbSig = `${incomingHash}|${db.fileVersion || ''}|${db.stocks.length}|${db.entradas?.length || 0}|${db.saidas?.length || 0}|${db.rda?.length || 0}|${effectiveTs}`;

    if (!force && !hashChanged && dbSig === appliedSignatureRef.current) {
      return;
    }

    if (!force && !hashChanged && effectiveTs < dbVersionRef.current) {
      console.log('[DB] Ignorado por timestamp antigo:', source, effectiveTs, '<', dbVersionRef.current);
      return;
    }

    dbVersionRef.current = effectiveTs;
    appliedSignatureRef.current = dbSig;
    if (incomingHash) {
      appliedContentHashRef.current = incomingHash;
    }

    logDbSrc(db, source);
    console.log('[DB] aplicado', source, db.stocks.length, new Date().toISOString());
    const next = { ...db };
    setDatabase(next);
    setMetrics(sheetsService.calculateMetrics(next));
  }, [logDbSrc]);

  // Hook Guard de Segurança RBAC para Contexto e Isolamento de Armazém
  const warehouseGuard = useWarehouseGuard({
    currentUser,
    activeWarehouseContext,
    setActiveWarehouseContext,
  });

  const effectiveContext = warehouseGuard.effectiveWarehouseContext;

  // Rastreio de RDA é exclusivo do Armazém Pemba (destino final: Pemba)
  useEffect(() => {
    if (
      effectiveContext !== 'PEMBA' &&
      (activeTab === 'rda-tracking' || activeTab === 'rda-tracking-admin')
    ) {
      setActiveTabState('dashboard');
    }
  }, [effectiveContext, activeTab]);

  // Pré-caching otimizado de Base de Dados e Métricas por Armazém (Mudança instantânea <1ms)
  const warehouseContextCache = React.useMemo(() => {
    const stocks = Array.isArray(database?.stocks) ? database.stocks : [];
    const entradas = Array.isArray(database?.entradas) ? database.entradas : [];
    const saidas = Array.isArray(database?.saidas) ? database.saidas : [];
    const rda = Array.isArray(database?.rda) ? database.rda : [];

    const pembaStocks: typeof stocks = [];
    const afungiStocks: typeof stocks = [];
    const maputoStocks: typeof stocks = [];

    for (let i = 0; i < stocks.length; i++) {
      const s = stocks[i];
      const wh = determineRecordWarehouse(s, 'PEMBA');
      if (wh === 'AFUNGI') afungiStocks.push(s);
      else if (wh === 'MAPUTO') maputoStocks.push(s);
      else pembaStocks.push(s);
    }

    const pembaEntradas: typeof entradas = [];
    const afungiEntradas: typeof entradas = [];
    const maputoEntradas: typeof entradas = [];

    for (let i = 0; i < entradas.length; i++) {
      const e = entradas[i];
      const wh = determineRecordWarehouse(e, 'PEMBA');
      if (wh === 'AFUNGI') afungiEntradas.push(e);
      else if (wh === 'MAPUTO') maputoEntradas.push(e);
      else pembaEntradas.push(e);
    }

    const pembaSaidas: typeof saidas = [];
    const afungiSaidas: typeof saidas = [];
    const maputoSaidas: typeof saidas = [];

    for (let i = 0; i < saidas.length; i++) {
      const s = saidas[i];
      const wh = determineRecordWarehouse(s, 'PEMBA');
      if (wh === 'AFUNGI') afungiSaidas.push(s);
      else if (wh === 'MAPUTO') maputoSaidas.push(s);
      else pembaSaidas.push(s);
    }

    const pembaRda: typeof rda = [];
    const afungiRda: typeof rda = [];
    const maputoRda: typeof rda = [];

    for (let i = 0; i < rda.length; i++) {
      const r = rda[i];
      const wh = determineRecordWarehouse(r, 'PEMBA');
      if (wh === 'AFUNGI') {
        afungiRda.push(r);
      } else if (wh === 'MAPUTO') {
        maputoRda.push(r);
      } else {
        pembaRda.push(r);
      }
    }

    const allRequisitantes = database.requisitantes || [];
    const dbPemba = {
      ...database,
      stocks: pembaStocks,
      entradas: pembaEntradas,
      saidas: pembaSaidas,
      rda: pembaRda,
      requisitantes: filterRequisitantesByArea(allRequisitantes, 'PEMBA'),
    };
    const dbAfungi = {
      ...database,
      stocks: afungiStocks,
      entradas: afungiEntradas,
      saidas: afungiSaidas,
      rda: afungiRda,
      requisitantes: filterRequisitantesByArea(allRequisitantes, 'AFUNGI'),
    };
    const dbMaputo = {
      ...database,
      stocks: maputoStocks,
      entradas: maputoEntradas,
      saidas: maputoSaidas,
      rda: maputoRda,
      requisitantes: filterRequisitantesByArea(allRequisitantes, 'MAPUTO'),
    };

    return {
      PEMBA: { db: dbPemba, metrics: sheetsService.calculateMetrics(dbPemba) },
      AFUNGI: { db: dbAfungi, metrics: sheetsService.calculateMetrics(dbAfungi) },
      MAPUTO: { db: dbMaputo, metrics: sheetsService.calculateMetrics(dbMaputo) },
      ALL: { db: database, metrics: sheetsService.calculateMetrics(database) },
    };
  }, [database]);

  const { filteredDatabase, filteredMetrics } = React.useMemo(() => {
    const cached = warehouseContextCache[effectiveContext] || warehouseContextCache['PEMBA'];
    return {
      filteredDatabase: cached.db,
      filteredMetrics: cached.metrics,
    };
  }, [warehouseContextCache, effectiveContext]);

  // Offline Sync Queue Management Hook
  const {
    queue: syncQueue,
    queueCount,
    isProcessing: isProcessingQueue,
    syncResult: queueSyncResult,
    processQueue: handleProcessSyncQueue,
    removeItem: handleRemoveQueueItem,
    clearAll: handleClearQueue,
  } = useSyncQueue(isOnline, webAppUrl);

  const [syncFeedback, setSyncFeedback] = useState<NotificationToastData | null>(null);

  // Efeito para notificação flutuante quando a fila offline terminar de processar
  useEffect(() => {
    if (queueSyncResult?.message) {
      setSyncFeedback({
        type: queueSyncResult.failed > 0 ? 'warning' : 'success',
        title: queueSyncResult.failed > 0 ? t('shell.partialOfflineSync') : t('shell.queueSyncCompleted'),
        message: queueSyncResult.message,
      });
    }
  }, [queueSyncResult]);

  // Modals state
  const [isEntradaModalOpen, setIsEntradaModalOpen] = useState(false);
  const [selectedRdaForEntrada, setSelectedRdaForEntrada] = useState<RDARecord | null>(null);
  const [isSaidaModalOpen, setIsSaidaModalOpen] = useState(false);
  const [isRDAModalOpen, setIsRDAModalOpen] = useState(false);
  const [lastAddedSaidaRow, setLastAddedSaidaRow] = useState<number | undefined>(undefined);
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [isEditProfileModalOpen, setIsEditProfileModalOpen] = useState(false);
  const [isImportEquipamentosModalOpen, setIsImportEquipamentosModalOpen] = useState(false);
  const [importEquipamentosMode, setImportEquipamentosMode] = useState<'upload' | 'restore'>('upload');
  const [importEquipamentosInitialFile, setImportEquipamentosInitialFile] = useState<File | null>(null);

  // Proteção contra perda de trabalho: deteta apenas formulários abertos ou fila offline pendente
  // (sincronização de leitura em segundo plano nunca deve bloquear atualização da aplicação)
  const hasUnsavedWork = Boolean(
    isEntradaModalOpen ||
      isSaidaModalOpen ||
      isRDAModalOpen ||
      isTransferModalOpen ||
      isExcelModalOpen ||
      queueCount > 0 ||
      isProcessingQueue
  );
  const hasUnsavedWorkRef = useRef(hasUnsavedWork);
  hasUnsavedWorkRef.current = hasUnsavedWork;
  const hasAppUpdateRef = useRef(hasAppUpdate);
  hasAppUpdateRef.current = hasAppUpdate;
  const swUpdateDetectedRef = useRef(swUpdateDetected);
  swUpdateDetectedRef.current = swUpdateDetected;
  const serverAppVersionRef = useRef(serverAppVersion);
  serverAppVersionRef.current = serverAppVersion;
  const appUpdateLoopBlockedRef = useRef(appUpdateLoopBlocked);
  appUpdateLoopBlockedRef.current = appUpdateLoopBlocked;
  const lastActivityAtRef = useRef<number>(authService.getLastActivityTimestamp() || Date.now());

  // Evento beforeunload APENAS quando houver formulários abertos ou dados por sincronizar (e sem bypass ativo de atualização)
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (typeof window !== 'undefined' && (window as any).__rencoBypassBeforeUnload) {
        return;
      }
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedWork]);

  const handleForceAppRefresh = useCallback(
    (reasonArg?: unknown, explicitTargetVersion?: string) => {
      const reason =
        typeof reasonArg === 'string' && reasonArg.trim()
          ? reasonArg
          : 'atualização solicitada pelo utilizador';

      if (hasUnsavedWorkRef.current) {
        console.log('[SESSION] motivo: reload adiado - formulário aberto ou fila offline pendente');
        setSyncFeedback({
          type: 'warning',
          title: t('shell.pendingOpDetected'),
          message:
            t('shell.pendingFormBeforeUpdate'),
        });
        return;
      }

      const targetVer = explicitTargetVersion || serverAppVersionRef.current || '';
      setAppUpdateLoopBlocked(false);
      setIsUpdatingApp(true);
      setTimeout(() => setIsUpdatingApp(false), 4000);
      void applyAppUpdateAndReload(targetVer, reason, { unregisterSw: true, isManual: true });
    },
    []
  );

  // Botão manual sempre acessível para limpar cache/Service Worker e forçar atualização da app
  const handleManualForceAppUpdate = useCallback(() => {
    setAppUpdateLoopBlocked(false);
    setIsUpdatingApp(true);
    setTimeout(() => setIsUpdatingApp(false), 4000);
    const targetVer =
      serverAppVersionRef.current || `sw-refresh-${Date.now().toString(36)}`;
    void applyAppUpdateAndReload(
      targetVer,
      'atualização manual e limpeza de cache do Service Worker pelo utilizador',
      { unregisterSw: true, isManual: true }
    );
  }, []);

  // Verificação real da versão do servidor (/version.json): ao arrancar, ao voltar ao foco e a cada 10 minutos
  useEffect(() => {
    cleanupVersionQueryParam();
    let mounted = true;
    let isCheckingVersion = false;

    const verifyVersion = async () => {
      if (isCheckingVersion) return;
      isCheckingVersion = true;
      try {
        const result = await checkAppVersion();
        if (!mounted) return;

        if (result.justUpdatedTo) {
          setSyncFeedback({
            type: 'success',
            title: `App atualizada para ${result.justUpdatedTo}`,
            message: t('shell.appLatestVersion'),
          });
        }

        if (result.loopBlocked) {
          setAppUpdateLoopBlocked(true);
          setHasAppUpdate(false);
          setServerAppVersion(result.serverVersion || '');
          return;
        }

        if (result.hasUpdate && result.serverVersion) {
          if (result.shouldAutoRetryOnce && !hasUnsavedWorkRef.current) {
            void applyAppUpdateAndReload(
              result.serverVersion,
              'nova tentativa automática para concluir atualização da versão'
            );
            return;
          }
          setAppUpdateLoopBlocked(false);
          setHasAppUpdate(true);
          setServerAppVersion(result.serverVersion);
        } else {
          setAppUpdateLoopBlocked(false);
          if (result.decision === 'atualizada') {
            setSwUpdateDetected(false);
            setHasAppUpdate(false);
            try {
              (window as any).__RENCO_SW_UPDATE_WAITING__ = false;
            } catch {}
          } else if (!swUpdateDetectedRef.current) {
            setHasAppUpdate(false);
          }
          if (result.serverVersion) {
            setServerAppVersion(result.serverVersion);
          }
        }
      } finally {
        isCheckingVersion = false;
      }
    };

    void verifyVersion();

    // Verificar imediatamente se já existe um Service Worker em espera antes da montagem do React
    if (typeof window !== 'undefined') {
      if ((window as any).__RENCO_SW_UPDATE_WAITING__) {
        setSwUpdateDetected(true);
        setHasAppUpdate(true);
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration('/')
          .then((reg) => {
            if (mounted && reg && reg.waiting) {
              setSwUpdateDetected(true);
              setHasAppUpdate(true);
            }
          })
          .catch(() => {});
      }
    }

    const onWindowFocus = () => {
      void verifyVersion();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void verifyVersion();
      }
    };
    const onSwUpdateWaiting = () => {
      setSwUpdateDetected(true);
      setHasAppUpdate(true);
      setAppUpdateLoopBlocked(false);
      void verifyVersion();
    };

    const onSwUpToDate = () => {
      setSwUpdateDetected(false);
      setHasAppUpdate(false);
      setAppUpdateLoopBlocked(false);
    };

    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('renco:sw-update-available', onSwUpdateWaiting);
    window.addEventListener('renco:sw-up-to-date', onSwUpToDate);

    const versionInterval = setInterval(() => {
      void verifyVersion();
    }, VERSION_CHECK_INTERVAL_MS);

    return () => {
      mounted = false;
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('renco:sw-update-available', onSwUpdateWaiting);
      window.removeEventListener('renco:sw-up-to-date', onSwUpToDate);
      clearInterval(versionInterval);
    };
  }, []);

  // Atualiza hora da última atividade na navegação entre abas
  useEffect(() => {
    if (!isAuthenticated) return;
    lastActivityAtRef.current = Date.now();
    authService.touchSessionActivity(true);
  }, [isAuthenticated, activeTab]);

  // Monitor de inatividade (expiração 60 min + atualização automática após 5 min inativo sem operações pendentes)
  useEffect(() => {
    if (!isAuthenticated) return;

    const recordUserActivity = () => {
      lastActivityAtRef.current = Date.now();
      authService.touchSessionActivity(false);
    };

    const checkSessionAndIdleUpdate = () => {
      if (authService.isSessionExpired()) {
        handleLogout(`expiração por inatividade (${SESSION_INACTIVITY_LIMIT_MINUTES} min)`);
        return;
      }

      const idleMs = Date.now() - lastActivityAtRef.current;
      if (
        hasAppUpdateRef.current &&
        !appUpdateLoopBlockedRef.current &&
        !hasUnsavedWorkRef.current &&
        idleMs >= 5 * 60 * 1000
      ) {
        handleForceAppRefresh('atualização da app (inatividade > 5 min sem operações pendentes)');
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkSessionAndIdleUpdate();
      }
    };

    window.addEventListener('click', recordUserActivity, { passive: true });
    window.addEventListener('keydown', recordUserActivity, { passive: true });
    window.addEventListener('touchstart', recordUserActivity, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    const idleInterval = setInterval(checkSessionAndIdleUpdate, 30000);

    return () => {
      window.removeEventListener('click', recordUserActivity);
      window.removeEventListener('keydown', recordUserActivity);
      window.removeEventListener('touchstart', recordUserActivity);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(idleInterval);
    };
  }, [isAuthenticated, handleLogout, handleForceAppRefresh]);

  // Abertura do Modal de Entrada com suporte a pré-seleção de RDA Pendente
  const handleOpenEntrada = useCallback((preselectedRda?: RDARecord) => {
    setSelectedRdaForEntrada(preselectedRda || null);
    setIsEntradaModalOpen(true);
  }, []);

  // Callback disparado AUTOMATICAMENTE assim que uma nova versão/atualização for detetada (sem precisar de clique)
  const handleAutoUpdateApplied = useCallback((freshDb: SheetsDatabase, serverStatus?: MasterFileStatus | null) => {
    if (freshDb && freshDb.stocks && freshDb.stocks.length > 0) {
      applyDatabase(freshDb, 'handleAutoUpdateApplied', true);
      try {
        if ("vibrate" in navigator) navigator.vibrate([25, 40, 25]);
      } catch {}
      setSyncFeedback({
        type: "success",
        title: t('shell.realtimeSyncFileApp'),
        message: t("app.toastSyncedMaster", { stocks: (freshDb.stocks || []).length, saidas: (freshDb.saidas || []).length, rdas: (freshDb.rda || []).length }),
      });
    }
  }, [applyDatabase]);

  // Hook de deteção e aplicação 100% AUTOMÁTICA de melhorias e dados do servidor
  const fileUpdate = useFileUpdateChecker(database, isOnline, handleAutoUpdateApplied, true);

  // Aplicar atualização do ficheiro com 1 clique (prático tanto no celular como no PC)
  const handleApplyFileUpdate = useCallback(async () => {
    try {
      const updated = await fileUpdate.applyUpdate();
      if (updated && updated.stocks && updated.stocks.length > 0) {
        applyDatabase(updated, 'handleApplyFileUpdate');
        try {
          if ('vibrate' in navigator) navigator.vibrate([30, 50, 30]);
        } catch {}
        setSyncFeedback({
          type: 'success',
          title: t('shell.cacheClearedTitle'),
          message: t("app.toastCacheCleared", { stocks: (updated.stocks || []).length }),
        });
      } else {
        const serverStatus = fileUpdate.serverStatus;
        if (!serverStatus || (serverStatus.itemCount || 0) === 0) {
          setSyncFeedback({
            type: 'warning',
            title: t('settings.emptyServerFileTitle'),
            message: t('settings.emptyServerFileDesc'),
          });
        } else {
          setSyncFeedback({
            type: 'error',
            title: t('app.downloadUpdateFailed'),
            message: t('app.downloadUpdateFailedDesc'),
          });
        }
      }
    } catch (err: any) {
      setSyncFeedback({
        type: 'error',
        title: t('app.downloadUpdateError'),
        message: err?.message || t('app.downloadUpdateFailedDesc'),
      });
    }
  }, [fileUpdate, t]);

  // Detetor de ecrã Desktop (> 1024px) e Modo de Layout Denso Estilo Excel
  const [screenWidth, setScreenWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1200
  );
  const isDesktopScreen = screenWidth > 1024;

  const [desktopDenseMode, setDesktopDenseMode] = useState<boolean>(true);

  useEffect(() => {
    try {
      localStorage.setItem('renco_desktop_dense_mode', 'true');
    } catch {}
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setScreenWidth(window.innerWidth);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const toggleDesktopDenseMode = useCallback(() => {
    setDesktopDenseMode(true);
    try {
      localStorage.setItem('renco_desktop_dense_mode', 'true');
    } catch {}
  }, []);
  useEffect(() => {
    let isMounted = true;
    async function loadMasterDatabase() {
      // Inicia sincronização de URLs em paralelo sem bloquear o carregamento inicial
      const urlsPromise = sheetsService.syncWarehouseWebAppUrlsFromServer().catch(() => {});

      // 1. Limpeza ÚNICA de todos os dados locais deste dispositivo (nunca apaga utilizadores nem URLs)
      try {
        if (!localStorage.getItem(LOCAL_DATA_RESET_FLAG)) {
          await sheetsService.resetLocalDataCache();
          localStorage.removeItem(LAST_SHEETS_SYNC_KEY);
          localStorage.setItem(LOCAL_DATA_RESET_FLAG, new Date().toISOString());
          if (isMounted) {
            const emptyDb = sheetsService.getDatabase();
            setDatabase(emptyDb);
            setMetrics(sheetsService.calculateMetrics(emptyDb));
          }
        }
      } catch (err) {
        console.warn('[Arranque] Falha na limpeza local:', err);
      }

      // 2. FONTE DE DADOS RÁPIDA: Hidrata primeiro do IndexedDB local e consulta apenas /status (~1KB)
      try {
        let currentLocal = sheetsService.getDatabase();
        if (!currentLocal || !Array.isArray(currentLocal.stocks) || currentLocal.stocks.length === 0) {
          const idbDb = await sheetsService.loadFromIndexedDB().catch(() => null);
          if (idbDb && Array.isArray(idbDb.stocks) && idbDb.stocks.length > 0) {
            currentLocal = idbDb;
            if (isMounted) {
              applyDatabase(idbDb, 'IndexedDB (arranque instantâneo)', false);
            }
          }
        }

        const localCount = currentLocal?.stocks?.length || 0;
        const appliedSig = (() => {
          try {
            return localStorage.getItem('renco_applied_master_sig_v1') || '';
          } catch {
            return '';
          }
        })();

        // Verifica status ultraleve (~1KB) e equipamentos em paralelo antes de decidir se descarrega a base completa
        const [serverStatus, eqMaster] = await Promise.all([
          sheetsService.fetchMasterDatabaseStatus().catch(() => null),
          sheetsService.syncEquipamentosMasterFromServer().catch(() => ({ hasMaster: false, equipamentos: [], meta: undefined })),
        ]);

        const serverSig = serverStatus
          ? String(serverStatus.contentHash || serverStatus.version || serverStatus.lastModified || '')
          : '';
        const localMatchesServer =
          localCount > 0 &&
          Boolean(serverSig) &&
          (serverSig === appliedSig ||
            (serverStatus?.contentHash && currentLocal?.contentHash === serverStatus.contentHash) ||
            (serverStatus?.version && currentLocal?.fileVersion && String(serverStatus.version) === String(currentLocal.fileVersion)));

        let serverDb: SheetsDatabase | null = null;
        if (!localMatchesServer) {
          serverDb = await sheetsService.fetchMasterDatabaseFromServer();
          if (serverDb && Array.isArray(serverDb.stocks) && serverDb.stocks.length > 0) {
            const parseTs = (val: any) => {
              if (!val) return 0;
              if (typeof val === 'number' && Number.isFinite(val)) return val;
              const p = Date.parse(String(val));
              return isNaN(p) ? 0 : p;
            };
            const sTime = parseTs(serverDb.lastSavedAt || serverDb.lastSyncTime || serverDb.fileVersion);
            const lTime = parseTs(currentLocal?.lastSavedAt || currentLocal?.lastSyncTime || currentLocal?.fixedAt);
            const hashChanged = Boolean(serverDb.contentHash && currentLocal?.contentHash && serverDb.contentHash !== currentLocal.contentHash);

            if (localCount === 0 || !currentLocal || hashChanged || !lTime || (sTime > 0 && sTime > lTime + 1500)) {
              if (isMounted) {
                const sigToStore = serverDb.contentHash || serverSig;
                if (sigToStore) {
                  try {
                    localStorage.setItem('renco_applied_master_sig_v1', String(sigToStore));
                  } catch {}
                }
                applyDatabase(serverDb, 'Servidor Master (arranque)', true);
                sheetsService.saveDatabase(serverDb, false);
              }
            }
          }
        }

        if (isMounted && eqMaster && eqMaster.hasMaster) {
          setDatabase((prev) => ({
            ...prev,
            equipamentos: eqMaster.equipamentos,
            equipamentosMeta: eqMaster.meta,
          }));
        }

        // 2.2 Só aciona leitura do Google Sheets no cliente se não houver dados locais ou se a base tiver > 15 min
        // (o servidor já executa sincronização automática com o Google Sheets a cada 5 min e notifica via SSE)
        const updatedLocal = sheetsService.getDatabase()?.stocks?.length || localCount;
        const lastSync = Number(localStorage.getItem(LAST_SHEETS_SYNC_KEY) || 0);
        const serverSavedIso = serverDb?.lastSavedAt || serverStatus?.lastSavedAt || serverStatus?.lastModified;
        const serverSavedMs = serverSavedIso ? Date.parse(String(serverSavedIso)) : 0;
        const newestSyncMs = Math.max(lastSync || 0, Number.isFinite(serverSavedMs) ? serverSavedMs : 0);
        const isStale = !newestSyncMs || Date.now() - newestSyncMs >= SHEETS_STALE_MS;

        if (updatedLocal === 0) {
          await urlsPromise;
          const gs = await sheetsService.syncFromGoogleSheets();
          if (isMounted && gs.success && gs.data && Array.isArray(gs.data.stocks) && gs.data.stocks.length > 0) {
            if (gs.data.contentHash) {
              try {
                localStorage.setItem('renco_applied_master_sig_v1', String(gs.data.contentHash));
              } catch {}
            }
            applyDatabase(gs.data, 'Google Sheets (arranque)', true);
            try {
              localStorage.setItem(LAST_SHEETS_SYNC_KEY, Date.now().toString());
            } catch {}
          } else {
            console.warn('[Arranque] Google Sheets não devolveu dados.', gs?.error);
          }
        } else if (isStale) {
          void urlsPromise.then(() =>
            sheetsService.syncFromGoogleSheets().then((gs) => {
              if (isMounted && gs.success && gs.data && Array.isArray(gs.data.stocks) && gs.data.stocks.length > 0) {
                if (gs.data.contentHash) {
                  try {
                    localStorage.setItem('renco_applied_master_sig_v1', String(gs.data.contentHash));
                  } catch {}
                }
                applyDatabase(gs.data, 'Google Sheets (atualização automática)', true);
                try {
                  localStorage.setItem(LAST_SHEETS_SYNC_KEY, Date.now().toString());
                } catch {}
              }
            })
          ).catch((e) => {
            console.warn('[Arranque] Falha na atualização em segundo plano do Google Sheets:', e);
          });
        }
      } catch (err) {
        console.warn('[Arranque] Falha ao ler o Google Sheets ou Servidor:', err);
      }

      if (isMounted) {
        setIsInitialSyncing(false);
      }
    }
    loadMasterDatabase();

    // Se o Google Sheets demorar muito, abre a app com os dados locais (modo offline)
    const safetyTimer = setTimeout(() => {
      if (isMounted) {
        setIsInitialSyncing(false);
      }
    }, 20000);

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
    };
  }, [applyDatabase]);

  // Escuta instantânea de eventos de broadcast / CustomEvents disparados por qualquer atualização na base de dados (RDA, stock, entradas/saídas)
  useEffect(() => {
    const unsubscribe = sheetsService.subscribeToDatabaseChanges((freshDb) => {
      if (freshDb && Array.isArray(freshDb.stocks)) {
        applyDatabase(freshDb, 'subscribeToDatabaseChanges');
      }
    });
    return unsubscribe;
  }, [applyDatabase]);

  // Sincroniza a URL do Google Sheets a partir do servidor para garantir fixação automática no celular e PC
  useEffect(() => {
    let isMounted = true;
    async function syncConfig() {
      try {
        const url = await sheetsService.syncWebAppUrlFromServer();
        if (isMounted && url) {
          setWebAppUrl(url);
        }
      } catch (err) {
        console.warn('Erro ao sincronizar URL da WebApp:', err);
      }
    }
    syncConfig();
    return () => {
      isMounted = false;
    };
  }, []);

  // Monitor e Agendador de Backup Periódico da Base de Dados Local para o Servidor
  const databaseRef = React.useRef(database);
  databaseRef.current = database;
  const userNameRef = React.useRef(userName);
  userNameRef.current = userName;

  useEffect(() => {
    const cleanup = backupService.initScheduledBackupClient(
      () => databaseRef.current,
      () => userNameRef.current || 'Warehouse Manager'
    );
    return cleanup;
  }, []);

  const markActivityViewed = useCallback(() => {
    try {
      localStorage.setItem('renco_activity_last_seen_ms_v1', String(Date.now()));
    } catch {}
    setUnreadActivityCount(0);
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !canAccessActivityView(userRole)) {
      setUnreadActivityCount(0);
      return;
    }

    if (activeTab === 'activity') {
      markActivityViewed();
    }

    let cancelled = false;
    let lastActivitySig = '';
    const pollUnreadActivity = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const res = await authService.fetchAuditLogsPaginated({ limit: 400, cursor: 0 });
        if (cancelled || !res.success) return;
        let lastSeenMs = 0;
        try {
          lastSeenMs = Number(localStorage.getItem('renco_activity_last_seen_ms_v1') || 0);
        } catch {}
        if (!lastSeenMs) {
          lastSeenMs = Date.now() - 5 * 60 * 1000;
        }
        if (activeTabRef.current === 'activity') {
          setUnreadActivityCount((prev) => (prev === 0 ? prev : 0));
          return;
        }
        const curEnt = databaseRef.current?.entradas || [];
        const curSai = databaseRef.current?.saidas || [];
        const curRda = databaseRef.current?.rda || [];
        const nextSig = `${res.logs[0]?.id || ''}|${res.logs.length}|${lastSeenMs}|${curEnt.length}|${curSai.length}|${curRda.length}`;
        if (nextSig === lastActivitySig) {
          return;
        }
        lastActivitySig = nextSig;

        const merged = mergeActivitySources({
          auditLogs: res.logs,
          entradas: curEnt,
          saidas: curSai,
          rda: curRda,
          users: authService.getUsers(),
          newAfterMs: lastSeenMs,
        });
        const unread = merged.filter((m) => m.timestampMs > lastSeenMs).length;
        setUnreadActivityCount((prev) => (prev === unread ? prev : unread));
      } catch {
        // Silencioso em polling de fundo
      }
    };

    void pollUnreadActivity();
    const timer = setInterval(() => {
      void pollUnreadActivity();
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isAuthenticated, userRole, activeTab, markActivityViewed]);

  // Restauro de cópia de segurança ou reposição forçada a partir do painel de diagnóstico
  const handleRestoreDatabase = useCallback((restoredDb: SheetsDatabase) => {
    sheetsService.saveDatabase(restoredDb, false);
    applyDatabase(restoredDb, 'handleRestoreDatabase', true);
    try {
      localStorage.setItem(LAST_SHEETS_SYNC_KEY, Date.now().toString());
      if (restoredDb.contentHash) {
        localStorage.setItem('renco_applied_master_sig_v1', String(restoredDb.contentHash));
      }
    } catch {}
    authService.logActivity({
      userId: currentUserRef.current?.id,
      userName: currentUserRef.current?.nome || userNameRef.current,
      userUsername: currentUserRef.current?.username,
      userRole: currentUserRef.current?.funcao || userRole,
      warehouse: activeWarehouseContext,
      origin: isOnline ? 'online' : 'offline',
      action: 'Restauro de Base de Dados',
      actionType: 'BACKUP_RESTORE',
      target: restoredDb.fixedFileName || restoredDb.spreadsheetName || 'Backup',
      details: `Base de dados restaurada com ${(restoredDb.stocks || []).length} artigos, ${(restoredDb.entradas || []).length} entradas e ${(restoredDb.saidas || []).length} saídas.`,
      metadata: {
        quantity: (restoredDb.stocks || []).length,
        description: restoredDb.spreadsheetName || restoredDb.fixedFileName,
      },
    });
    setSyncFeedback({
      type: 'success',
      title: t('app.backupRestoredTitle'),
      message: `${t('app.backupRestoredDesc')} (${(restoredDb.stocks || []).length} ${t('cat.totalItems')}).`,
    });
  }, [t, applyDatabase, activeWarehouseContext, isOnline, userRole]);

  // Handle direct Excel Multi-Sheet Import & Fixation (Restrito estritamente ao Warehouse Manager)
  const handleOpenImportExcel = useCallback(() => {
    if (userRole !== 'ADMIN') {
      setSyncFeedback({
        type: 'error',
        title: t('modal.restrictedAccess'),
        message: t('settings.restrictedAdmin'),
      });
      return;
    }
    setIsExcelModalOpen(true);
  }, [userRole, t]);

  const handleImportExcelSuccess = (importedDb: SheetsDatabase, summaryMessage: string) => {
    if (userRole !== 'ADMIN') {
      setSyncFeedback({
        type: 'error',
        title: t('modal.restrictedAccess'),
        message: t('settings.restrictedAdmin'),
      });
      return;
    }

    const adminName = currentUser?.nome || userName || 'Percélio Raiva (Warehouse Manager)';
    const summary = summaryMessage || `Base Mestre atualizada com ${(importedDb.stocks || []).length} artigos`;

    // Guarda na cache do telemóvel e fixa no servidor Express (/data/master_stock_database.json)
    // Isso atualiza a versão no servidor imediatamente, notificando todos os utilizadores no celular e no PC!
    sheetsService.saveDatabase(importedDb, true, adminName, summary);
    applyDatabase(importedDb, 'handleImportExcelSuccess', true);

    // Registo de auditoria
    authService.logActivity({
      userId: currentUser?.id,
      userName: currentUser?.nome,
      userUsername: currentUser?.username,
      userRole: currentUser?.funcao,
      warehouse: activeWarehouseContext,
      origin: isOnline ? 'online' : 'offline',
      action: 'Importação de Ficheiro Excel',
      actionType: 'EXCEL_IMPORT',
      target: importedDb.spreadsheetName || importedDb.fixedFileName || 'Excel',
      details: `Base Mestre "${importedDb.spreadsheetName || importedDb.fixedFileName || 'Excel'}" importada com ${importedDb.stocks?.length || 0} artigos de stock permanente.`,
      metadata: {
        quantity: importedDb.stocks?.length || 0,
        description: summaryMessage,
      },
    });

    setSyncFeedback({
      type: 'success',
      title: t('app.fixedSavedTitle'),
      message: `${summaryMessage}. ${t('app.fixedSavedDesc')}`,
    });
  };

  // Abertura e atualização do Master File de Equipamentos (exclusivo ADMIN)
  const handleOpenImportEquipamentos = useCallback(
    (mode: 'upload' | 'restore' = 'upload', preselectedFile?: File) => {
      if (userRole !== 'ADMIN') {
        setSyncFeedback({
          type: 'error',
          title: t('modal.restrictedAccess'),
          message: t('shell.onlyAdminReplaceEquip'),
        });
        return;
      }
      setImportEquipamentosMode(mode);
      setImportEquipamentosInitialFile(preselectedFile || null);
      setIsImportEquipamentosModalOpen(true);
    },
    [userRole, t]
  );

  const handleEquipamentosMasterReplaced = useCallback(
    (meta: EquipamentosMasterMeta, nextEquipamentos: EquipamentoRecord[], summaryText: string) => {
      let saidasUpdatedCount = 0;
      setDatabase((prev) => {
        const synced = syncSaidasWithMasterEquipamentos(prev.saidas || [], nextEquipamentos);
        saidasUpdatedCount = synced.updatedCount;
        return {
          ...prev,
          saidas: synced.updatedSaidas,
          equipamentos: nextEquipamentos,
          equipamentosMeta: meta,
        };
      });
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome || userName,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao || userRole,
        warehouse: activeWarehouseContext,
        origin: isOnline ? 'online' : 'offline',
        action: 'Atualização da Base de Equipamentos',
        actionType: 'EXCEL_IMPORT',
        target: meta.fileName,
        details: `${meta.count} equipamentos ativos (${meta.fileName})${summaryText ? ` • ${summaryText}` : ''}${saidasUpdatedCount > 0 ? ` • ${saidasUpdatedCount} saídas atualizadas` : ''}.`,
        metadata: {
          quantity: meta.count,
          description: meta.fileName,
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.equipDbUpdated'),
        message: `${meta.count} equipamentos ativos a partir de "${meta.fileName}"${summaryText ? ` (${summaryText})` : ''}${saidasUpdatedCount > 0 ? ` — ${saidasUpdatedCount} saídas atualizadas com Fleet/Asset/Matrícula e PROJECT C.C (Location).` : '.'}`,
      });
    },
    [currentUser, userName, userRole, activeWarehouseContext, isOnline]
  );

  const handleSyncSaidasWithEquipamentos = useCallback(async () => {
    const res = await sheetsService.syncExistingSaidasWithEquipamentosMaster({
      syncToSheets: true,
      url: webAppUrl,
      updatedBy: currentUser?.nome || userName || 'Utilizador',
      role: userRole,
    });
    if (res.success && Array.isArray(res.updatedSaidas)) {
      setDatabase((prev) => ({
        ...prev,
        saidas: res.updatedSaidas,
      }));
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome || userName,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao || userRole,
        warehouse: activeWarehouseContext,
        origin: isOnline ? 'online' : 'offline',
        action: 'Atualização de Saídas pela Base de Equipamentos',
        actionType: 'EDIT',
        target: 'Master Equipamentos -> Saídas',
        details: `${res.updatedCount} saídas atualizadas (${res.matchedCount} correspondências com Master File; PROJECT C.C ← Location).`,
        metadata: {
          quantity: res.updatedCount,
        },
      });
    }
    return {
      success: res.success,
      matchedCount: res.matchedCount,
      updatedCount: res.updatedCount,
      error: res.error,
    };
  }, [webAppUrl, currentUser, userName, userRole]);

  // Constantes para Ciclo de Atualização Automática
  // Configuração: Atualização periódica a cada 5 minutos e imediata ao voltar à aba (mín. 2 min)
  const THREE_HOURS_MS = SHEETS_PERIODIC_SYNC_MS;
  const LAST_SYNC_KEY = 'renco_last_sync_timestamp';
  const MIN_REENTRY_SYNC_INTERVAL_MS = SHEETS_STALE_MS;

  const isSyncingRef = useRef(false);
  const initialSyncExecutedRef = useRef(false);

  // Sync function com Diff-Sync Inteligente (Compara hash e timestamp e transfere apenas alterações)
  const handleSync = useCallback(async (silentArg: any = false, forceFullArg: any = false) => {
    // Os botões chamam onSync com o evento do clique como 1º argumento: só "true" a sério conta como silencioso
    const silent = silentArg === true;
    void forceFullArg; // mantido por compatibilidade: a leitura é sempre feita a partir do Google Sheets
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    setIsSyncing(true);
    if (!silent) {
      setIsManualSyncing(true);
    }
    const syncSafetyTimer = setTimeout(() => {
      if (isSyncingRef.current) {
        console.warn('[handleSync] Libertação preventiva de bloqueio de sincronização após 110s.');
        isSyncingRef.current = false;
        setIsSyncing(false);
        setIsManualSyncing(false);
      }
    }, 110000);
    try {
      // 1. Processa imediatamente qualquer operação em fila pendente
      if (webAppUrl) {
        syncQueueService.triggerBatchSync(webAppUrl, true);
      }

      // 2. Limpa resíduos antigos da tabela de stock no localStorage antes de sincronizar
      sheetsService.clearStockTableLocalStorageCache({ resetInMemoryStocks: false });

      // 3. Executa leitura completa e atualizada diretamente do Google Sheets
      const gs = await sheetsService.syncFromGoogleSheets();
      const res: any = { success: gs.success, data: gs.data, error: gs.error, isFull: true };
      if (res.success) {
        try {
          localStorage.setItem(LAST_SHEETS_SYNC_KEY, Date.now().toString());
        } catch {}

        if (res.data) {
          const eqSync = await sheetsService.syncEquipamentosMasterFromServer();
          const finalDb = eqSync.hasMaster
            ? {
                ...res.data,
                saidas: syncSaidasWithMasterEquipamentos(res.data.saidas || [], eqSync.equipamentos).updatedSaidas,
                equipamentos: eqSync.equipamentos,
                equipamentosMeta: eqSync.meta,
              }
            : res.data;
          applyDatabase(finalDb, 'handleSync (Google Sheets)', true);
        }

        if (!silent) {
          if (res.noChanges) {
            setSyncFeedback({
              type: 'success',
              title: t('shell.diffSyncUpToDate'),
              message: res.message || t('shell.localDbAlreadyLatest'),
            });
          } else if (res.isDiff && res.stats) {
            setSyncFeedback({
              type: 'success',
              title: t('shell.diffSyncDone'),
              message: t("app.toastSyncDiff", { diff: res.stats.totalDiffItems, sec: (res.stats.durationMs / 1000).toFixed(2), saved: res.stats.dataSavedPercent }),
            });
          } else {
            const stockCount = (res.data?.stocks || []).length;
            const entradasCount = (res.data?.entradas || []).length;
            const saidasCount = (res.data?.saidas || []).length;
            authService.logActivity({
              userId: currentUserRef.current?.id,
              userName: currentUserRef.current?.nome || userNameRef.current,
              userUsername: currentUserRef.current?.username,
              userRole: currentUserRef.current?.funcao || userRole,
              warehouse: activeWarehouseContext,
              origin: 'online',
              action: 'Sincronização Manual com Google Sheets',
              actionType: 'MANUAL_SYNC',
              target: 'Google Sheets Master',
              details: `Sincronização manual concluída (${stockCount} artigos de stock, ${entradasCount} entradas, ${saidasCount} saídas).`,
              metadata: {
                quantity: stockCount,
              },
            });
            setSyncFeedback({
              type: 'success',
              title: t('app.syncSuccessTitle'),
              message: t("app.toastSyncCompleted", { stocks: stockCount, entradas: entradasCount, saidas: saidasCount }),
            });
          }
        }
        if (!silent) {
          const wr = (sheetsService as any).getLastWarehouseSyncResults?.() as Record<string, { success: boolean; error?: string }> | null;
          const failed = wr ? Object.entries(wr).filter(([, v]) => v && v.success === false) : [];
          if (failed.length > 0) {
            setSyncFeedback({
              type: 'error',
              title: t('shell.sheetsNotReadAllWh'),
              message:
                failed.map(([k, v]) => `${k}: ${v.error || 'erro desconhecido'}`).join(' • ') +
                ' — os valores desses armazéns vêm do ficheiro antigo guardado no servidor.',
            });
          }
        }
      } else {
        if (!silent) {
          setSyncFeedback({
            type: 'error',
            title: t('shell.diffSyncFailed'),
            message: res.error || t('shell.checkNetworkOrWebApp'),
          });
        }
      }
    } catch (err: unknown) {
      if (!silent) {
        setSyncFeedback({
          type: 'error',
          title: t('app.connectionErrorTitle'),
          message: err instanceof Error ? err.message : String(err),
        });
      }
    } finally {
      clearTimeout(syncSafetyTimer);
      isSyncingRef.current = false;
      setIsSyncing(false);
      setIsManualSyncing(false);
    }
  }, [t, webAppUrl, userRole, applyDatabase, activeWarehouseContext]);

  const handleSyncRef = useRef(handleSync);
  handleSyncRef.current = handleSync;
  const fileUpdateRef = useRef(fileUpdate);
  fileUpdateRef.current = fileUpdate;
  const lastReentryTimeRef = useRef(0);

  // Sincronização e atualização periódica a cada 3 Horas (3 em 3 horas) e 100% AUTOMÁTICA ao sair e voltar a entrar
  useEffect(() => {
    if (!isOnline) return;

    const performAutoSync = (reason: string) => {
      // Só renova se a aba estiver visível e passaram pelo menos 2 minutos desde a última leitura ao Google Sheets
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const last = Number(localStorage.getItem(LAST_SHEETS_SYNC_KEY) || 0);
        if (last && Date.now() - last < SHEETS_STALE_MS) return;
      } catch {}
      console.log(`[AutoUpdate] Atualização automática executada (${reason})...`);
      if (!isSyncingRef.current) {
        handleSyncRef.current(true);
      }
    };

    // 1. Ciclo de Atualização Periódica com Google Sheets (5 em 5 minutos)
    const threeHoursInterval = setInterval(() => {
      performAutoSync('Ciclo programado de 5 em 5 minutos');
    }, THREE_HOURS_MS);

    // 2. Verificação de salvaguarda (caso o dispositivo tenha sido suspenso/bloqueado e ultrapassado 3h)
    const timeCheckInterval = setInterval(() => {
      try {
        const lastSync = localStorage.getItem(LAST_SYNC_KEY);
        if (lastSync) {
          const elapsed = Date.now() - Number(lastSync);
          if (elapsed >= THREE_HOURS_MS) {
            performAutoSync('Mais de 3 horas decorridas desde a última atualização');
          }
        }
      } catch {}
    }, 2 * 60 * 1000);

    // 3. Na reentrada na aba, faz verificação ultraleve (/status) em vez de disparar sync pesado do Google Sheets
    const handleReentry = (eventName: string) => {
      const now = Date.now();
      if (now - lastReentryTimeRef.current < 30000) return;
      lastReentryTimeRef.current = now;
      fileUpdateRef.current.checkForUpdates(true).catch(() => {});
      performAutoSync(`Reentrada detetada: ${eventName}`);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        handleReentry('Visibilidade (aba/app reaberta)');
      }
    };

    const handleFocus = () => {
      handleReentry('Foco na Janela');
    };

    const handlePageShow = () => {
      handleReentry('PageShow / Navegação');
    };

    const handleOnline = () => {
      handleReentry('Ligação à Internet restabelecida');
    };

    window.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);

    return () => {
      clearInterval(threeHoursInterval);
      clearInterval(timeCheckInterval);
      window.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('online', handleOnline);
    };
  }, [isOnline]);



  // Save new Google Apps Script Web App URL
  const handleSaveUrl = (url: string) => {
    if (userRole !== 'ADMIN') {
      setSyncFeedback({
        type: 'error',
        title: t('app.restrictedTitle'),
        message: t('app.restrictedSheetsUrl'),
      });
      return;
    }
    sheetsService.saveWebAppUrl(url);
    setWebAppUrl(url);
  };

  // Clear cache action
  const handleClearCache = () => {
    if (userRole !== 'ADMIN') {
      setSyncFeedback({
        type: 'error',
        title: t('app.restrictedTitle'),
        message: t('app.restrictedClearDb'),
      });
      return;
    }
    if (window.confirm(t('app.confirmClearCache'))) {
      sheetsService.clearLocalCache();
      const emptyDb = sheetsService.getDatabase();
      logDbSrc(emptyDb, 'handleClearCache');
      setDatabase(emptyDb);
      setMetrics(sheetsService.calculateMetrics(emptyDb));
      setWebAppUrl('');
    }
  };

  // Handle new Entrada submission (suporta entrada avulsa ou atualização direta na folha RDA)
  const handleAddEntrada = async (
    recordOrList:
      | (Partial<EntradaRecord> & { markRdaAsReceived?: boolean; _rdaRowNumber?: number; rdaStatusToApply?: string; rdaOnlyUpdate?: boolean })
      | (Partial<EntradaRecord> & { markRdaAsReceived?: boolean; _rdaRowNumber?: number; rdaStatusToApply?: string; rdaOnlyUpdate?: boolean })[]
  ) => {
    const isArray = Array.isArray(recordOrList);
    const firstRecord = isArray ? recordOrList[0] : recordOrList;
    const isRdaOnlyMode = Boolean(
      (firstRecord as any)?.rdaOnlyUpdate ||
        (firstRecord?.['Nº RDA'] &&
          firstRecord['Nº RDA'] !== 'REC-RDA' &&
          !String(firstRecord['Nº RDA']).includes('AVULSA') &&
          firstRecord['TYPE OPERATION'] !== 'ENTRADA DE MATERIAL')
    );

    const result = isArray
      ? await sheetsService.addMultipleEntradas(recordOrList as any, webAppUrl)
      : await sheetsService.addEntrada(recordOrList as EntradaRecord, webAppUrl);

    if (result.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));

      // Registo de auditoria
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const entryOrigin: 'online' | 'offline' = result.isOfflineQueued || !isOnline ? 'offline' : 'online';
      const entryWarehouse = determineRecordWarehouse(firstRecord, fallbackWh);

      if (isRdaOnlyMode) {
        const count = isArray ? recordOrList.length : 1;
        const rdaNo = firstRecord?.['Nº RDA'] || 'RDA';
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: entryWarehouse,
          origin: entryOrigin,
          action: 'Atualização na Folha RDA',
          actionType: 'RDA_STATUS',
          target: rdaNo,
          details: `Atualizados ${count} item(ns) da RDA ${rdaNo} apenas na folha RDA (Status, Data de Recepção e Localização; sem alterações em Entradas nem Stock).`,
          metadata: {
            pn: firstRecord?.['N.S / PART NUMBER'],
            description: firstRecord?.['DESCRIPTION / SHORT TEXT'],
            quantity: Number(firstRecord?.['QTD'] || count),
            rdaNumber: rdaNo,
            project: firstRecord?.['PROJECT'],
            requestor: (firstRecord as any)?.['REQUESTOR'],
          },
        });
      } else if (isArray) {
        const count = recordOrList.length;
        const first = recordOrList[0];
        const rdaNo = first?.['Nº RDA'] || 'RDA';
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: entryWarehouse,
          origin: entryOrigin,
          action: 'Recepção de Materiais de RDA',
          actionType: 'ENTRADA',
          target: rdaNo,
          details: `Entrada em lote: ${count} materiais da RDA ${rdaNo} recebidos e adicionados ao inventário.`,
          metadata: {
            pn: first?.['N.S / PART NUMBER'],
            description: first?.['DESCRIPTION / SHORT TEXT'],
            quantity: count,
            rdaNumber: rdaNo,
            project: first?.['PROJECT'],
          },
        });
      } else {
        const itemDesc = recordOrList['DESCRIPTION / SHORT TEXT'] || 'Material';
        const itemQtd = recordOrList['QTD'] || 1;
        const partNo = recordOrList['N.S / PART NUMBER'] || '';
        const supplier = recordOrList['SUPPLIER'] || '';
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: entryWarehouse,
          origin: entryOrigin,
          action: 'Registo de Entrada de Material',
          actionType: 'ENTRADA',
          target: partNo || itemDesc,
          details: `Entrada: ${itemQtd}x ${itemDesc} ${partNo ? `(P/N: ${partNo})` : ''} ${supplier ? `Fornecedor: ${supplier}` : ''}.`,
          metadata: {
            pn: partNo,
            description: itemDesc,
            quantity: Number(itemQtd),
            rdaNumber: recordOrList['Nº RDA'],
            project: recordOrList['PROJECT'],
          },
        });
      }

      if (result.isOfflineQueued) {
        setSyncFeedback({
          type: 'warning',
          title: t('offline.offlineSaved'),
          message: isRdaOnlyMode
            ? t('shell.rdaSavedOfflineQueue')
            : t('offline.offlineDesc'),
        });
      } else if (isRdaOnlyMode) {
        const rdaNo = firstRecord?.['Nº RDA'] || '';
        setSyncFeedback({
          type: 'success',
          title: `Folha RDA ${rdaNo} Atualizada com Sucesso!`,
          message: t('shell.rdaUpdatedOnlyRdaSheet'),
        });
      } else {
        const isFixed = Boolean(updated.isFixedDatabase || (updated.stocks && updated.stocks.length > 0));
        setSyncFeedback({
          type: 'success',
          title: t('modal.entrySuccess'),
          message: isFixed
            ? t('modal.entrySaved')
            : t('modal.entrySaved'),
        });
      }
    }
    return result;
  };

  // Handle new Saida submission
  const handleAddSaida = async (recordOrRecords: Partial<SaidaRecord> | Partial<SaidaRecord>[]) => {
    const result = await sheetsService.addSaida(recordOrRecords as any, webAppUrl);
    if (result.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));

      const isArray = Array.isArray(recordOrRecords);
      const itemsCount = isArray ? recordOrRecords.length : 1;
      const targetRow = result.rowNumber || (result as any).rowNumbers?.[0] || updated.saidas.length + 1;
      setLastAddedSaidaRow(targetRow);

      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const firstRec = isArray ? recordOrRecords[0] : recordOrRecords;
      const saidaWarehouse = determineRecordWarehouse(firstRec, fallbackWh);
      const saidaOrigin: 'online' | 'offline' = result.isOfflineQueued || !isOnline ? 'offline' : 'online';

      // Registo de auditoria
      if (isArray) {
        const fleet = recordOrRecords[0]?.["FLEET Nº"] || "";
        const req = recordOrRecords[0]?.["REQUESTOR"] || "";
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: saidaWarehouse,
          origin: saidaOrigin,
          action: "Registo de Saída Múltipla de Materiais",
          actionType: "SAIDA",
          target: fleet || req || "Saída Múltipla",
          details: `Registo de saída de ${itemsCount} materiais para o equipamento ${fleet || "Geral"} (Requisitante: ${req || "N/A"}).`,
          metadata: {
            pn: recordOrRecords[0]?.["N.S / PART NUMBER"],
            description: recordOrRecords[0]?.["DESCRIPTION / SHORT TEXT"],
            quantity: itemsCount,
            fleetNo: fleet,
            project: recordOrRecords[0]?.["PROJECT C.C"],
            requestor: req,
          },
        });
      } else {
        const saidaDesc = (recordOrRecords as any)["DESCRIPTION / SHORT TEXT"] || "Material";
        const saidaPn = (recordOrRecords as any)["N.S / PART NUMBER"] || "";
        const saidaQtd = (recordOrRecords as any)["QTD"] || 1;
        const saidaReq = (recordOrRecords as any)["REQUESTOR"] || "";
        const saidaProj = (recordOrRecords as any)["PROJECT C.C"] || "";
        const saidaFleet = (recordOrRecords as any)["FLEET Nº"] || "";
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: saidaWarehouse,
          origin: saidaOrigin,
          action: "Registo de Saída de Material",
          actionType: "SAIDA",
          target: saidaPn || saidaDesc,
          details: `Saída na Última Fila (Linha ${targetRow}): ${saidaQtd}x ${saidaDesc} ${saidaReq ? `(Requisitante: ${saidaReq})` : ""} ${saidaProj ? `(Projeto: ${saidaProj})` : ""}.`,
          metadata: {
            pn: saidaPn,
            description: saidaDesc,
            quantity: Number(saidaQtd),
            fleetNo: saidaFleet,
            project: saidaProj,
            requestor: saidaReq,
          },
        });
      }

      // Mudar automaticamente para a página SAIDA para ver a nova saída na última fila
      setActiveTab("saidas");

      if (result.isOfflineQueued) {
        setSyncFeedback({
          type: "warning",
          title: t("offline.offlineSaved"),
          message: t("offline.offlineDesc"),
        });
      } else {
        setSyncFeedback({
          type: "success",
          title: t("modal.outputSuccess"),
          message: isArray
            ? t("app.toastMultiOutOk", { count: itemsCount })
            : t('shell.exitSavedSaidaOnly'),
        });
      }
    }
    return result;
  };

  // Handle new RDA submission
  const handleAddRDA = async (record: Partial<RDARecord>) => {
    const result = await sheetsService.addRDA(record as RDARecord);
    if (result.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));

      // Notificar o Service Worker para enviar alerta imediato de nova RDA ao Administrador (Pemba, Afungi, Maputo)
      if (typeof window !== 'undefined' && 'navigator' in window && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'NEW_RDA_CREATED',
          rdaNo: record['Nº RDA'] || (record as any)['Nº RDA'] || '',
          warehouse: record.warehouse_id || activeWarehouseContext || 'PEMBA',
          requestor: record['REQUESTOR'] || (record as any).requestor || '',
          description: record['DESCRIPTION / SHORT TEXT'] || (record as any).description || t('shell.material'),
        });
      }

      // Registo de auditoria
      const rdaDesc = record['DESCRIPTION / SHORT TEXT'] || 'Material';
      const rdaQtd = record['QTD REQUESTED'] || 1;
      const rdaUn = record['UN. M'] || 'UN';
      const rdaNo = record['Nº RDA'] || '';
      const rdaReq = record['REQUESTOR'] || '';
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const rdaWh = record.warehouse_id || determineRecordWarehouse(record, fallbackWh);
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: rdaWh,
        origin: result.isOfflineQueued || !isOnline ? 'offline' : 'online',
        action: 'Criação de Requisição RDA',
        actionType: 'RDA',
        target: rdaNo || rdaDesc,
        details: `RDA ${rdaNo ? `Nº ${rdaNo} ` : ''}criada: ${rdaQtd} ${rdaUn} de ${rdaDesc} ${rdaReq ? `(Requisitante: ${rdaReq})` : ''}.`,
        metadata: {
          pn: record['N.S / PART NUMBER'],
          description: rdaDesc,
          quantity: Number(rdaQtd),
          fleetNo: (record as any)['FLEET Nº'],
          rdaNumber: rdaNo,
          project: record['PROJECT'],
          requestor: rdaReq,
        },
      });

      if (result.isOfflineQueued) {
        setSyncFeedback({
          type: 'warning',
          title: t('offline.offlineSaved'),
          message: t('offline.offlineDesc'),
        });
      } else {
        setSyncFeedback({
          type: 'success',
          title: t('modal.rdaSuccess'),
          message: t('modal.rdaSaved'),
        });
      }
    }
    return result;
  };

  // Handler para criação completa de RDA a partir da aba dedicada Criar RDA
  const handleCreateRDAFromView = async (
    records: Partial<RDARecord>[],
    rdaSummary: any
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const result = await sheetsService.submitBatchRDA(records, webAppUrl);
      if (result.success) {
        const updated = sheetsService.getDatabase();
        setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
        setMetrics(sheetsService.calculateMetrics(updated));

        // Notificar o Service Worker para enviar alerta imediato de lote de RDA ao Administrador
        if (typeof window !== 'undefined' && 'navigator' in window && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'NEW_RDA_CREATED',
            rdaNo: rdaSummary.rdaNumber || records[0]?.['Nº RDA'] || 'Múltiplas',
            warehouse: rdaSummary.purchaseSite || activeWarehouseContext || 'PEMBA',
            requestor: rdaSummary.requestor || 'Operador',
            description: `${records.length} itens de material • RDA em Lote`,
          });
        }

        // Registo de auditoria
        authService.logActivity({
          userId: currentUser?.id,
          userName: currentUser?.nome,
          userUsername: currentUser?.username,
          userRole: currentUser?.funcao,
          warehouse: rdaSummary.purchaseSite || (effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext),
          origin: !isOnline ? 'offline' : 'online',
          action: 'Emissão de RDA com Ficheiro Excel',
          actionType: 'RDA',
          target: rdaSummary.rdaNumber,
          details: `RDA Nº ${rdaSummary.rdaNumber} emitida com ${records.length} materiais (${rdaSummary.requestor} • ${rdaSummary.purchaseSite}). Ficheiro Excel gerado automaticamente.`,
          metadata: {
            pn: records[0]?.['N.S / PART NUMBER'],
            description: records[0]?.['DESCRIPTION / SHORT TEXT'],
            quantity: records.length,
            rdaNumber: rdaSummary.rdaNumber,
            project: rdaSummary.project || records[0]?.['PROJECT'],
            requestor: rdaSummary.requestor,
          },
        });

        setSyncFeedback({
          type: 'success',
          title: t('app.rdaCreatedTitle'),
          message: t("app.toastRdaCreated", { rda: rdaSummary.rdaNumber, count: records.length }),
        });
      }
      return result;
    } catch (err: any) {
      return { success: false, error: err.message || t('shell.errProcessNewRda') };
    }
  };

  // Handle updating RDA Status (e.g. RECEIVED, M.PENDENTE, SER.PROV, STANDBY, etc.)
  const handleUpdateRDAStatus = async (rdaNumber: string, newStatus: string) => {
    const matchedRda = (databaseRef.current?.rda || []).find((r) => matchesRdaNumber(r['Nº RDA'], rdaNumber));
    const prevStatus = matchedRda?.['STATUS'] || '—';

    const result = await sheetsService.updateRDAStatus(rdaNumber, newStatus);
    if (result.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        rda: [...(updated.rda || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));

      const statusLabel = newStatus || '(Em Branco)';
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;

      // Registo de auditoria
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: matchedRda ? determineRecordWarehouse(matchedRda, fallbackWh) : fallbackWh,
        origin: result.isOfflineQueued || !isOnline ? 'offline' : 'online',
        action: 'Alteração de Estado de RDA',
        actionType: 'RDA_STATUS',
        target: rdaNumber,
        changes: [{ field: 'STATUS', before: prevStatus, after: statusLabel }],
        details: `RDA Nº ${rdaNumber} atualizada para estado "${statusLabel}".`,
        metadata: {
          pn: matchedRda?.['N.S / PART NUMBER'],
          description: matchedRda?.['DESCRIPTION / SHORT TEXT'],
          rdaNumber,
          project: matchedRda?.['PROJECT'],
          requestor: matchedRda?.['REQUESTOR'],
        },
      });

      if (result.isOfflineQueued) {
        setSyncFeedback({
          type: 'warning',
          title: t('app.rdaStatusChangedOffline', `Estado da RDA ${rdaNumber} Alterado (Offline)`).replace('{0}', rdaNumber),
          message: t("app.toastRdaStatusQueued", { status: statusLabel }),
        });
      }
    }
    return result;
  };

  // Handle updating RDA Received Quantity (and recalculating pending / status / dates)
  const handleUpdateRDAReceivedQty = async (
    rdaNumber: string,
    newReceivedQty: number,
    options?: { newStatus?: string; receptionDate?: string }
  ) => {
    const matchedRda = (databaseRef.current?.rda || []).find((r) => matchesRdaNumber(r['Nº RDA'], rdaNumber));
    const prevQty = matchedRda?.['QTD RECEIVED'] ?? 0;

    const result = await sheetsService.updateRDAReceivedQty(rdaNumber, newReceivedQty, options);
    if (result.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        rda: [...(updated.rda || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));

      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const diffs: Array<{ field: string; before: any; after: any }> = [
        { field: 'QTD RECEIVED', before: prevQty, after: newReceivedQty },
      ];
      if (options?.newStatus && matchedRda && options.newStatus !== matchedRda['STATUS']) {
        diffs.push({ field: 'STATUS', before: matchedRda['STATUS'] || '—', after: options.newStatus });
      }

      // Registo de auditoria
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: matchedRda ? determineRecordWarehouse(matchedRda, fallbackWh) : fallbackWh,
        origin: result.isOfflineQueued || !isOnline ? 'offline' : 'online',
        action: 'Ajuste de Quantidade Recebida da RDA',
        actionType: 'RDA_QTY',
        target: rdaNumber,
        changes: diffs,
        details: `RDA Nº ${rdaNumber}: Quantidade recebida ajustada para ${newReceivedQty} unidades.`,
        metadata: {
          pn: matchedRda?.['N.S / PART NUMBER'],
          description: matchedRda?.['DESCRIPTION / SHORT TEXT'],
          quantity: newReceivedQty,
          rdaNumber,
          project: matchedRda?.['PROJECT'],
          requestor: matchedRda?.['REQUESTOR'],
        },
      });

      if (result.isOfflineQueued) {
        setSyncFeedback({
          type: 'warning',
          title: t('app.rdaQtyAdjustedOffline', `Qtd da RDA ${rdaNumber} Ajustada (Offline)`).replace('{0}', rdaNumber),
          message: t("app.toastQtyQueued", { qty: newReceivedQty }),
        });
      }
    }
    return result;
  };

  // Handle full RDA record update (todos os campos editados, com verificação de integridade rdaNumber + rowNumber)
  const handleUpdateFullRDA = (updatedRecord: RDARecord, rdaNumber?: string, rowNumber?: number) => {
    const cleanRdaNo = String(rdaNumber || updatedRecord['Nº RDA'] || '').trim();
    const targetRow = rowNumber !== undefined ? rowNumber : updatedRecord._rowNumber;

    // Captura versão anterior para calcular diferenças (antes -> depois)
    const beforeRda = (databaseRef.current?.rda || []).find((r) =>
      (targetRow !== undefined && targetRow > 0 && r._rowNumber === targetRow) ||
      (updatedRecord._id && r._id === updatedRecord._id) ||
      (cleanRdaNo && matchesRdaNumber(r['Nº RDA'], cleanRdaNo) &&
        String(r['DESCRIPTION / SHORT TEXT'] || '').trim() === String(updatedRecord['DESCRIPTION / SHORT TEXT'] || '').trim())
    );

    // Verificação de Integridade rigorosa: garante que rdaNumber e rowNumber pertencem exatamente ao mesmo registo
    if (cleanRdaNo && targetRow !== undefined && targetRow > 0) {
      const currentDb = sheetsService.getDatabase();
      const existingAtRow = (currentDb.rda || []).find((r) => r._rowNumber === targetRow);
      if (existingAtRow) {
        const existingRdaNo = String(existingAtRow['Nº RDA'] || '').trim().toUpperCase();
        if (existingRdaNo !== cleanRdaNo.toUpperCase() && !matchesRdaNumber(existingRdaNo, cleanRdaNo)) {
          console.error(`[handleUpdateFullRDA Integridade] Incoerência: RDA "${cleanRdaNo}" != "${existingRdaNo}" na linha ${targetRow}`);
          setSyncFeedback({
            type: 'error',
            title: t('shell.editIntegrityErrorTitle'),
            message: t("app.toastRdaIntegrityErr", { clean: cleanRdaNo, row: targetRow, existing: existingRdaNo }),
          });
          return { success: false, error: t('shell.integrityMismatchRda') };
        }
      }
    }

    const updated = sheetsService.getDatabase();
    setDatabase({
      ...updated,
      rda: [...(updated.rda || [])],
      stocks: [...(updated.stocks || [])],
    });
    setMetrics(sheetsService.calculateMetrics(updated));

    const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
    const rdaDiffs = computeFieldDiffs(beforeRda, updatedRecord);
    authService.logActivity({
      userId: currentUser?.id,
      userName: currentUser?.nome,
      userUsername: currentUser?.username,
      userRole: currentUser?.funcao,
      warehouse: determineRecordWarehouse(updatedRecord, fallbackWh),
      origin: !isOnline ? 'offline' : 'online',
      action: 'Edição Completa de RDA',
      actionType: 'EDIT',
      target: cleanRdaNo || updatedRecord._id,
      changes: rdaDiffs,
      details: `RDA Nº ${updatedRecord['Nº RDA'] || ''} (Linha ${targetRow || 'N/A'}) editada (${rdaDiffs.length} campo(s) alterado(s)).`,
      metadata: {
        pn: updatedRecord['N.S / PART NUMBER'],
        description: updatedRecord['DESCRIPTION / SHORT TEXT'],
        quantity: Number(updatedRecord['QTD REQUESTED'] || 0),
        rdaNumber: cleanRdaNo,
        project: updatedRecord['PROJECT'],
        requestor: updatedRecord['REQUESTOR'],
      },
    });
    setSyncFeedback({
      type: 'success',
      title: t('shell.excelSavedTitle'),
      message: `A RDA ${updatedRecord['Nº RDA'] || ''} (${updatedRecord['DESCRIPTION / SHORT TEXT'] || 'Material'}) foi validada com sucesso e sincronizada com o ficheiro principal.`,
    });
    return { success: true };
  };

  // Handlers para Gestão de Requisitantes
  const handleAddRequisitante = (req: Partial<RequisitanteRecord>) => {
    const res = sheetsService.addRequisitanteRecord(req);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: activeWarehouseContext,
        origin: !isOnline ? 'offline' : 'online',
        action: 'Registo de Requisitante',
        actionType: 'USER_CREATE',
        target: res.record?.nome || res.record?.id,
        details: `Requisitante registado: ${res.record?.nome} (${res.record?.cargo}).`,
        metadata: {
          requestor: res.record?.nome,
        },
      });
    }
    return res;
  };

  const handleUpdateRequisitante = (id: string, req: Partial<RequisitanteRecord>) => {
    const beforeReq = (databaseRef.current?.requisitantes || []).find((r) => r.id === id);
    const res = sheetsService.updateRequisitanteRecord(id, req);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: activeWarehouseContext,
        origin: !isOnline ? 'offline' : 'online',
        action: 'Atualização de Requisitante',
        actionType: 'EDIT',
        target: res.record?.nome || id,
        changes: computeFieldDiffs(beforeReq as any, res.record as any),
        details: `Requisitante atualizado: ${res.record?.nome} (${res.record?.cargo}).`,
        metadata: {
          requestor: res.record?.nome,
        },
      });
    }
    return res;
  };

  const handleDeleteRequisitante = (id: string) => {
    const beforeReq = (databaseRef.current?.requisitantes || []).find((r) => r.id === id);
    const res = sheetsService.deleteRequisitanteRecord(id);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: activeWarehouseContext,
        origin: !isOnline ? 'offline' : 'online',
        action: 'Eliminação de Requisitante',
        actionType: 'DELETE',
        target: beforeReq?.nome || id,
        deletedData: beforeReq ? { ...beforeReq } : { id },
        details: `Requisitante ${beforeReq?.nome || id} eliminado.`,
        metadata: {
          requestor: beforeReq?.nome,
        },
      });
    }
    return res;
  };

  const handleDeleteRDA = async (params: {
    rdaNumber?: string;
    rowNumber?: number;
    description?: string;
    partNumber?: string;
    deleteAllWithSameNumber?: boolean;
  }) => {
    const deletedSnapshot = (databaseRef.current?.rda || []).find((r) =>
      (params.rowNumber !== undefined && params.rowNumber > 0 && r._rowNumber === params.rowNumber) ||
      (params.rdaNumber && matchesRdaNumber(r['Nº RDA'], params.rdaNumber))
    );
    const res = await sheetsService.deleteRDARecords(params);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        rda: [...(updated.rda || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: deletedSnapshot ? determineRecordWarehouse(deletedSnapshot, fallbackWh) : fallbackWh,
        origin: !isOnline ? 'offline' : 'online',
        action: 'Eliminação de RDA',
        actionType: 'DELETE',
        target: params.rdaNumber || deletedSnapshot?.['Nº RDA'] || params.partNumber,
        deletedData: deletedSnapshot ? { ...deletedSnapshot } : { ...params, removedCount: res.removedCount },
        details: `RDA ${params.rdaNumber || ''} (${res.removedCount} registo(s)) eliminada do sistema.`,
        metadata: {
          pn: params.partNumber || deletedSnapshot?.['N.S / PART NUMBER'],
          description: params.description || deletedSnapshot?.['DESCRIPTION / SHORT TEXT'],
          quantity: deletedSnapshot?.['QTD REQUESTED'] !== undefined ? Number(deletedSnapshot['QTD REQUESTED']) || undefined : undefined,
          rdaNumber: params.rdaNumber || deletedSnapshot?.['Nº RDA'],
          project: deletedSnapshot?.['PROJECT'],
          requestor: deletedSnapshot?.['REQUESTOR'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.rdaDeletedTitle'),
        message: t('app.toastRdaDeleted', { rda: params.rdaNumber || '' }),
      });
    }
    return res;
  };

  // Handlers para Eliminação e Edição de Saídas com Ajuste Automático de Stock
  const handleDeleteSaida = async (saida: Partial<SaidaRecord>) => {
    const res = await sheetsService.deleteSaidaRecord(saida, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        saidas: [...(updated.saidas || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(saida, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Eliminação de Saída de Material',
        actionType: 'DELETE',
        target: saida['N.S / PART NUMBER'] || saida._id || saida['DESCRIPTION / SHORT TEXT'],
        deletedData: { ...saida },
        details: `Saída de ${saida['DESCRIPTION / SHORT TEXT'] || saida['N.S / PART NUMBER'] || 'Material'} eliminada. Stock reposto.`,
        metadata: {
          pn: saida['N.S / PART NUMBER'],
          description: saida['DESCRIPTION / SHORT TEXT'],
          quantity: saida['QTD'],
          fleetNo: saida['FLEET Nº'],
          project: saida['PROJECT C.C'],
          requestor: saida['REQUESTOR'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.exitDeletedTitle'),
        message: t('shell.exitDeletedReturnedMsg'),
      });
    }
    return res;
  };

  const handleUpdateSaida = async (originalSaida: Partial<SaidaRecord>, updatedFields: Partial<SaidaRecord>) => {
    const res = await sheetsService.updateSaidaRecord(originalSaida, updatedFields, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        saidas: [...(updated.saidas || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const mergedUpdated = { ...originalSaida, ...updatedFields };
      const diffs = computeFieldDiffs(originalSaida, mergedUpdated);
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(mergedUpdated, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Edição de Saída de Material',
        actionType: 'EDIT',
        target: originalSaida['N.S / PART NUMBER'] || originalSaida._id || originalSaida['DESCRIPTION / SHORT TEXT'],
        changes: diffs,
        details: `Saída de ${originalSaida['DESCRIPTION / SHORT TEXT'] || 'Material'} atualizada (${diffs.length} alteração(ões)).`,
        metadata: {
          pn: mergedUpdated['N.S / PART NUMBER'],
          description: mergedUpdated['DESCRIPTION / SHORT TEXT'],
          quantity: mergedUpdated['QTD'],
          fleetNo: mergedUpdated['FLEET Nº'],
          project: mergedUpdated['PROJECT C.C'],
          requestor: mergedUpdated['REQUESTOR'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.exitUpdatedTitle'),
        message: t('shell.exitSyncedMsg'),
      });
    }
    return res;
  };

  // Handlers para Eliminação e Edição de Entradas com Ajuste de Stock
  const handleDeleteEntrada = async (entrada: Partial<EntradaRecord>) => {
    const res = await sheetsService.deleteEntradaRecord(entrada, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        entradas: [...(updated.entradas || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(entrada, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Eliminação de Entrada de Material',
        actionType: 'DELETE',
        target: entrada['N.S / PART NUMBER'] || entrada._id || entrada['DESCRIPTION / SHORT TEXT'],
        deletedData: { ...entrada },
        details: `Entrada de ${entrada['DESCRIPTION / SHORT TEXT'] || entrada['N.S / PART NUMBER'] || 'Material'} eliminada.`,
        metadata: {
          pn: entrada['N.S / PART NUMBER'],
          description: entrada['DESCRIPTION / SHORT TEXT'],
          quantity: entrada['QTD'],
          rdaNumber: entrada['Nº RDA'],
          project: entrada['PROJECT'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.entryDeletedTitle'),
        message: t('shell.entryDeletedDeductedMsg'),
      });
    }
    return res;
  };

  const handleUpdateEntrada = async (originalEntrada: Partial<EntradaRecord>, updatedFields: Partial<EntradaRecord>) => {
    const res = await sheetsService.updateEntradaRecord(originalEntrada, updatedFields, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        entradas: [...(updated.entradas || [])],
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const mergedUpdated = { ...originalEntrada, ...updatedFields };
      const diffs = computeFieldDiffs(originalEntrada, mergedUpdated);
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(mergedUpdated, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Edição de Entrada de Material',
        actionType: 'EDIT',
        target: originalEntrada['N.S / PART NUMBER'] || originalEntrada._id || originalEntrada['DESCRIPTION / SHORT TEXT'],
        changes: diffs,
        details: `Entrada de ${originalEntrada['DESCRIPTION / SHORT TEXT'] || 'Material'} atualizada (${diffs.length} alteração(ões)).`,
        metadata: {
          pn: mergedUpdated['N.S / PART NUMBER'],
          description: mergedUpdated['DESCRIPTION / SHORT TEXT'],
          quantity: mergedUpdated['QTD'],
          rdaNumber: mergedUpdated['Nº RDA'],
          project: mergedUpdated['PROJECT'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.entryUpdatedTitle'),
        message: t('shell.entryUpdatedMsg'),
      });
    }
    return res;
  };

  // Handlers para Eliminação e Edição de Artigos de Stock
  const handleDeleteStock = async (stockItem: Partial<StockItem>) => {
    const res = await sheetsService.deleteStockItemRecord(stockItem, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(stockItem, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Eliminação de Artigo de Stock',
        actionType: 'DELETE',
        target: stockItem['N.S / PART NUMBER'] || stockItem._id || stockItem['DESCRIPTION / SHORT TEXT'],
        deletedData: { ...stockItem },
        details: `Artigo ${stockItem['DESCRIPTION / SHORT TEXT'] || stockItem['N.S / PART NUMBER']} removido do inventário.`,
        metadata: {
          pn: stockItem['N.S / PART NUMBER'],
          description: stockItem['DESCRIPTION / SHORT TEXT'],
          quantity: stockItem['STOCK'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.itemRemovedTitle'),
        message: t('shell.itemRemovedMsg'),
      });
    }
    return res;
  };

  const handleUpdateStock = async (originalItem: Partial<StockItem>, updatedFields: Partial<StockItem>) => {
    const res = await sheetsService.updateStockItemRecord(originalItem, updatedFields, webAppUrl);
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
      });
      setMetrics(sheetsService.calculateMetrics(updated));
      const fallbackWh = effectiveContext === 'ALL' ? 'PEMBA' : effectiveContext;
      const mergedUpdated = { ...originalItem, ...updatedFields };
      const diffs = computeFieldDiffs(originalItem, mergedUpdated);
      authService.logActivity({
        userId: currentUser?.id,
        userName: currentUser?.nome,
        userUsername: currentUser?.username,
        userRole: currentUser?.funcao,
        warehouse: determineRecordWarehouse(mergedUpdated, fallbackWh),
        origin: !isOnline ? 'offline' : 'online',
        action: 'Edição de Artigo de Stock',
        actionType: 'EDIT',
        target: originalItem['N.S / PART NUMBER'] || originalItem._id || originalItem['DESCRIPTION / SHORT TEXT'],
        changes: diffs,
        details: `Artigo ${originalItem['DESCRIPTION / SHORT TEXT'] || originalItem['N.S / PART NUMBER']} atualizado no inventário (${diffs.length} alteração(ões)).`,
        metadata: {
          pn: mergedUpdated['N.S / PART NUMBER'],
          description: mergedUpdated['DESCRIPTION / SHORT TEXT'],
          quantity: mergedUpdated['STOCK'],
        },
      });
      setSyncFeedback({
        type: 'success',
        title: t('shell.itemUpdatedTitle'),
        message: t('shell.stockItemUpdatedMsg'),
      });
    }
    return res;
  };

  const handleSyncRequisitantesFromHistory = () => {
    const res = sheetsService.syncRequisitantesFromHistory();
    if (res.success) {
      const updated = sheetsService.getDatabase();
      setDatabase({
        ...updated,
        stocks: [...(updated.stocks || [])],
        entradas: [...(updated.entradas || [])],
        saidas: [...(updated.saidas || [])],
        rda: [...(updated.rda || [])],
      });
    }
    return res;
  };

  // Pending RDAs & Alerts for badges (contagem por Nº de RDA único)
  const pendingRDACount = useMemo(() => {
    const set = new Set<string>();
    (database.rda || []).forEach((r, idx) => {
      const st = String(r['STATUS'] || '').toUpperCase();
      if (!['RECEBIDAS', 'RECEBIDA', 'CANCELADA'].includes(st)) {
        const rdaNo = String(
          r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA'] || (r as any)['RDA NR'] || (r as any)['NR RDA'] || ''
        ).trim().toUpperCase();
        set.add(rdaNo || `ITEM_${idx}`);
      }
    });
    return set.size;
  }, [database.rda]);

  const totalAlertCount = metrics.stockZeroCount + metrics.stockBaixoCount;

  const handleOpenTransferModal = useCallback(
    (partNumber?: string, origin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => {
      setTransferDefaultPn(partNumber || '');
      if (origin) {
        setTransferDefaultOrigin(origin);
      } else if (effectiveContext !== 'ALL') {
        setTransferDefaultOrigin(effectiveContext as 'PEMBA' | 'AFUNGI' | 'MAPUTO');
      } else {
        setTransferDefaultOrigin('PEMBA');
      }
      setIsTransferModalOpen(true);
    },
    [effectiveContext]
  );

  const handleOpenSaidaModal = useCallback(() => setIsSaidaModalOpen(true), []);
  const handleOpenCreateRdaTab = useCallback(() => setActiveTab('create-rda'), []);
  const handleOpenRdaTab = useCallback(() => setActiveTab('rda'), []);

  // Se Modo de Manutenção estiver ativo e o utilizador não for Administrador, exibe o ecrã de Manutenção com a grande exclamação
  if (maintenanceMode && currentUser?.funcao !== 'ADMIN') {
    return (
      <MaintenanceView
        maintenanceMessage={maintenanceMessage}
        onAdminLoginSuccess={handleLoginSuccess}
        onCheckStatus={checkMaintenanceStatus}
        isCheckingStatus={isCheckingMaintenance}
      />
    );
  }

  const persistentUpdateBanner = (
    <PersistentUpdateBanner
      visible={swUpdateDetected || (hasAppUpdate && !appUpdateLoopBlocked)}
      version={serverAppVersion || undefined}
      isUpdating={isUpdatingApp}
      onUpdateNow={handleManualForceAppUpdate}
    />
  );

  // Se o utilizador não tiver sessão iniciada, mostra a tela de Login Seguro
  if (!currentUser) {
    return (
      <>
        <LoginView
          onLoginSuccess={handleLoginSuccess}
          maintenanceMode={maintenanceMode}
          maintenanceMessage={maintenanceMessage}
          onOpenRdaTrackingPortal={onOpenRdaTrackingPortal}
        />
        <BuildVersionFooter variant="floating" />
        {persistentUpdateBanner}
      </>
    );
  }

  // Se o utilizador tem acesso a múltiplos armazéns ou global, mostra o ecrã de seleção após o login
  if (showWarehouseSelectorScreen) {
    return (
      <>
        <PostLoginWarehouseSelectScreen
          currentUser={currentUser}
          onSelectWarehouse={(context) => {
            setActiveWarehouseContext(context);
            authService.setSessionWarehouseContext(context);
            setShowWarehouseSelectorScreen(false);
            setActiveTab('dashboard');
          }}
          onLogout={() => handleLogout('logout manual')}
        />
        <BuildVersionFooter variant="floating" />
        {persistentUpdateBanner}
      </>
    );
  }

  // Identidade de fundo dinâmica por armazém ativo para distinção visual imediata (Pemba azul, Afungi roxo, Maputo verde)
  const warehouseBgClass =
    effectiveContext === 'AFUNGI'
      ? 'bg-gradient-to-br from-purple-50 via-slate-100 to-fuchsia-50/70 dark:from-[#0b0716] dark:via-[#110a24] dark:to-[#070a14]'
      : effectiveContext === 'MAPUTO'
      ? 'bg-gradient-to-br from-emerald-50 via-slate-100 to-teal-50/70 dark:from-[#051410] dark:via-[#081c16] dark:to-[#070b14]'
      : effectiveContext === 'ALL'
      ? 'bg-gradient-to-br from-slate-100 via-blue-50/40 to-amber-50/50 dark:from-[#070b14] dark:via-[#0d1224] dark:to-[#081018]'
      : 'bg-gradient-to-br from-slate-100 via-blue-50/60 to-sky-50/50 dark:from-[#060a14] dark:via-[#0b1326] dark:to-[#070c18]';

  const warehouseOrbPrimary =
    effectiveContext === 'AFUNGI'
      ? 'bg-purple-600/20 dark:bg-purple-500/25'
      : effectiveContext === 'MAPUTO'
      ? 'bg-emerald-500/20 dark:bg-emerald-500/25'
      : effectiveContext === 'ALL'
      ? 'bg-blue-500/18 dark:bg-blue-500/20'
      : 'bg-blue-600/18 dark:bg-blue-500/25';

  const warehouseOrbSecondary =
    effectiveContext === 'AFUNGI'
      ? 'bg-fuchsia-500/15 dark:bg-violet-400/18'
      : effectiveContext === 'MAPUTO'
      ? 'bg-teal-400/15 dark:bg-emerald-400/16'
      : effectiveContext === 'ALL'
      ? 'bg-purple-500/14 dark:bg-purple-500/18'
      : 'bg-sky-500/15 dark:bg-cyan-400/16';

  const warehouseOrbTertiary =
    effectiveContext === 'ALL'
      ? 'bg-emerald-500/14 dark:bg-emerald-500/18'
      : 'bg-[#c8f542]/10 dark:bg-[#c8f542]/[0.06]';

  if (isInitialSyncing) {
    return <SyncVignette visible={true} />;
  }

  return (
    <div className={`relative min-h-screen ${warehouseBgClass} flex flex-col text-slate-800 dark:text-slate-100 font-sans transition-colors duration-300 overflow-x-clip`}>
      {/* Fundo gradiente desfocado com identidade visual do armazém ativo */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div
          className={`absolute -top-32 -left-24 w-[460px] h-[460px] rounded-full blur-[120px] transition-colors duration-700 ${warehouseOrbPrimary}`}
        />
        <div
          className={`absolute top-1/3 -right-28 w-[420px] h-[420px] rounded-full blur-[130px] transition-colors duration-700 ${warehouseOrbSecondary}`}
        />
        <div
          className={`absolute -bottom-32 left-1/3 w-[380px] h-[380px] rounded-full blur-[130px] transition-colors duration-700 ${warehouseOrbTertiary}`}
        />
      </div>

      {/* Topbar a toda a largura desde o início (esquerda) até à direita */}
      <Topbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        searchTerm={globalSearchTerm}
        setSearchTerm={setGlobalSearchTerm}
        isSyncing={isSyncing}
        isOnline={isOnline}
        hasSheetsConfig={Boolean(webAppUrl)}
        lastSyncTime={database.lastSyncTime}
        onSync={userRole === 'ADMIN' ? handleSync : undefined}
        onOpenImportExcel={userRole === 'ADMIN' ? handleOpenImportExcel : undefined}
        userRole={userRole}
        setUserRole={setUserRole}
        userName={userName}
        userEmail={userEmail}
        currentUser={currentUser}
        alertCount={totalAlertCount}
        onOpenProfile={() => setIsEditProfileModalOpen(true)}
        onOpenAlerts={() => setActiveTab('alerts')}
        onOpenSettings={() => setActiveTab('settings')}
        onOpenUsers={() => setActiveTab('users')}
        onOpenPermissions={() => setActiveTab('permissions')}
        onLogout={handleLogout}
        onToggleMobileSidebar={() => setMobileSidebarOpen(!mobileSidebarOpen)}
        queueCount={queueCount}
        onProcessQueue={handleProcessSyncQueue}
        hasUpdateAvailable={hasAppUpdate}
        isApplyingUpdate={fileUpdate.isApplying}
        onApplyUpdate={handleApplyFileUpdate}
        hasAppUpdate={hasAppUpdate}
        isUpdatingApp={isUpdatingApp}
        onForceAppUpdate={handleManualForceAppUpdate}
        isDesktopScreen={isDesktopScreen}
        desktopDenseMode={desktopDenseMode}
        onToggleDesktopDenseMode={toggleDesktopDenseMode}
        activeWarehouseContext={effectiveContext}
        setActiveWarehouseContext={setActiveWarehouseContext}
        userArmazemAcesso={currentUser?.armazemAcesso || 'AMBOS'}
      />

      {/* Corpo abaixo da barra superior: Sidebar à esquerda + Conteúdo à direita */}
      <div className="relative z-10 flex-1 flex min-w-0">
        {/* Sidebar Navigation */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isSyncing={isSyncing}
          isOnline={isOnline}
          hasSheetsConfig={Boolean(webAppUrl)}
          lastSyncTime={database.lastSyncTime || database.lastSync || null}
          pendingRDA={pendingRDACount}
          alertCount={totalAlertCount}
          userRole={userRole}
          mobileOpen={mobileSidebarOpen}
          setMobileOpen={setMobileSidebarOpen}
          onOpenEntrada={() => setIsEntradaModalOpen(true)}
          onOpenSaida={() => setIsSaidaModalOpen(true)}
          queueCount={queueCount}
          onProcessQueue={handleProcessSyncQueue}
          onLogout={handleLogout}
          currentUser={currentUser}
          userName={userName}
          activeWarehouseContext={effectiveContext}
          unreadActivityCount={unreadActivityCount}
        />

        {/* Main Content Area */}
        <div className={`relative z-10 flex-1 flex flex-col min-w-0 pb-16 lg:pb-0 ${isDesktopScreen && desktopDenseMode ? 'desktop-dense-layout' : ''}`}>

        {/* Faixa Estática de Nova Versão Disponível (sem animate-pulse nem animate-spin) */}
        {appUpdateLoopBlocked ? (
          <div className="bg-amber-950 text-amber-100 px-4 py-2 border-b border-amber-800 flex items-center justify-between gap-3 text-xs z-40">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{t('shell.closeAndReopenApp')}</span>
            </div>
            <button
              type="button"
              onClick={() => setAppUpdateLoopBlocked(false)}
              className="px-2.5 py-1 bg-amber-800 hover:bg-amber-700 text-amber-100 font-semibold text-[11px] rounded-md transition cursor-pointer shrink-0"
            >
              {t('common.close')}</button>
          </div>
        ) : (
          hasAppUpdate && (
            <div className="bg-slate-900 dark:bg-slate-800 text-slate-100 px-4 py-2 border-b border-slate-700/80 flex items-center justify-between gap-3 text-xs z-40">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>
                  {t('shell.newVersionAvailable')}{serverAppVersion ? ` (${serverAppVersion})` : ''}.
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleForceAppRefresh('atualização solicitada pelo utilizador')}
                className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] rounded-md transition cursor-pointer shrink-0"
              >
                {t('shell.updateNow')}</button>
            </div>
          )
        )}

        {/* Área dinâmica de conteúdo da página (loader restringe-se apenas a esta zona) */}
        <div className="relative flex-1 flex flex-col min-h-[calc(100dvh-4rem)]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.main
            key={`${effectiveContext}-${activeTab}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.12 : 0.2, ease: 'easeOut' }}
            className={`flex-1 w-full max-w-none ${
              isDesktopScreen && desktopDenseMode
                ? 'p-2 sm:p-2.5 lg:p-2.5 xl:p-3.5 space-y-2.5'
                : 'p-3 sm:p-4 lg:p-6 xl:p-8 space-y-4'
            }`}
          >
          {/* Offline Sync Queue Banner (sempre visível no topo quando houver fila pendente) */}
          <OfflineQueueBanner
            queue={syncQueue}
            isOnline={isOnline}
            isProcessing={isProcessingQueue}
            onProcessQueue={handleProcessSyncQueue}
            onRemoveItem={handleRemoveQueueItem}
            onClearAll={handleClearQueue}
          />

          {/* TAB: DASHBOARD DINÂMICO (Global MZ vs Local Pemba/Afungi/Maputo) */}
          {activeTab === 'dashboard' && (
            <div className="space-y-4">
              <BannerHero
                metrics={filteredMetrics}
                lastSyncTime={database.lastSyncTime || null}
                userName={userName}
                userRole={userRole}
                warehouseContext={effectiveContext}
                hideMetrics={effectiveContext === 'ALL'}
                onOpenSettings={() => setActiveTab('settings')}
                onSync={handleSync}
                onOpenImportExcel={userRole === 'ADMIN' ? handleOpenImportExcel : undefined}
                isSyncing={isSyncing}
                hasSheetsConfig={Boolean(webAppUrl)}
                isOnline={isOnline}
                queueCount={queueCount}
                isFixedDatabase={Boolean(database.isFixedDatabase)}
                fixedFileName={database.fixedFileName || 'Arquivo Fixo Armazém'}
                hasUpdateAvailable={fileUpdate.hasUpdate}
                isApplyingUpdate={fileUpdate.isApplying}
                onApplyUpdate={handleApplyFileUpdate}
              />

              {/* Se o contexto for ALL (Gestor/Admin com Visão Consolidada Nacional) -> Renderiza DASHBOARD GLOBAL MZ */}
              {effectiveContext === 'ALL' ? (
                <SectionErrorBoundary fallbackTitle={t("err.loadGlobalDash")}>
                  <GlobalDashboardMZ
                    database={database}
                    userRole={userRole}
                    userName={userName}
                    activeWarehouseContext={effectiveContext}
                    setActiveWarehouseContext={setActiveWarehouseContext}
                    onNavigateTab={setActiveTab}
                    onOpenTransferModal={handleOpenTransferModal}
                    onSync={userRole === 'ADMIN' ? handleSync : undefined}
                    isSyncing={isSyncing}
                  />
                </SectionErrorBoundary>
              ) : (
                /* Se o contexto for um armazém específico (PEMBA, AFUNGI ou MAPUTO) -> Renderiza DASHBOARD LOCAL parametrizado */
                <SectionErrorBoundary fallbackTitle={t("err.loadLocalDash", { site: effectiveContext })}>
                  <LocalDashboard
                    warehouseName={effectiveContext as 'PEMBA' | 'AFUNGI' | 'MAPUTO'}
                    database={filteredDatabase}
                    userRole={userRole}
                    userName={userName}
                    onOpenEntrada={handleOpenEntrada}
                    onOpenSaida={handleOpenSaidaModal}
                    onOpenCreateRDA={handleOpenCreateRdaTab}
                    onOpenRDA={handleOpenRdaTab}
                    onNavigateTab={setActiveTab}
                    onOpenTransferModal={handleOpenTransferModal}
                    onSync={userRole === 'ADMIN' ? handleSync : undefined}
                    isSyncing={isSyncing}
                    onFilterStatus={(status) => {
                      console.log('🎯 [Dashboard] Clicou status:', status);
                      setInventoryFilterStatus(status);
                      setActiveTab('inventory');
                    }}
                    onFilterCategory={(cat) => {
                      console.log('🎯 [Dashboard] Clicou categoria:', cat);
                      setInventoryFilterCategory(cat);
                      setActiveTab('inventory');
                    }}
                  />
                </SectionErrorBoundary>
              )}
            </div>
          )}

          {/* Vistas Secundárias Carregadas sob Demanda com Code-Splitting */}
          <Suspense fallback={<RouteSuspenseFallback onPendingChange={setIsSuspenseLoading} />}>
            {/* TAB: STOCK INVENTÁRIO */}
            {activeTab === 'inventory' && (
              <SectionErrorBoundary fallbackTitle={t("err.loadInventory")}>
              <InventoryView
                stocks={filteredDatabase?.stocks || []}
                allStocks={database?.stocks || []}
                saidas={database?.saidas || []}
                entradas={database?.entradas || []}
                rda={database?.rda || []}
                equipamentos={database?.equipamentos || []}
                activeWarehouseContext={effectiveContext}
                onOpenTransferModal={handleOpenTransferModal}
                isSyncing={isSyncing}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                userRole={userRole}
                initialFilterStatus={inventoryFilterStatus}
                initialFilterCategory={inventoryFilterCategory}
                hasUpdateAvailable={fileUpdate.hasUpdate}
                isApplyingUpdate={fileUpdate.isApplying}
                onApplyUpdate={handleApplyFileUpdate}
                userName={userName}
                onUpdateStock={handleUpdateStock}
                onDeleteStock={handleDeleteStock}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: ESTOQUE UNIFICADO MULTI-ARMAZÉM (GLOBAL) */}
          {activeTab === 'global_stock' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadGlobalStock")}>
              <GlobalStockView
                database={database}
                activeWarehouseContext={effectiveContext}
                onOpenTransferModal={(partNumber, defaultOrigin) => {
                  setTransferDefaultPn(partNumber || '');
                  setTransferDefaultOrigin(defaultOrigin || 'PEMBA');
                  setIsTransferModalOpen(true);
                }}
                userRole={userRole}
                userArmazemAcesso={currentUser?.armazemAcesso || 'AMBOS'}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: VELOCIDADE DE ROTAÇÃO DE STOCK (FSN) */}
          {activeTab === 'stock_velocity' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadVelocity")}>
              <StockVelocityView
                database={database}
                activeWarehouseContext={activeWarehouseContext}
                onOpenRDA={(partNumber) => {
                  setActiveTab('create-rda');
                }}
                onOpenTransferModal={(partNumber, origin) => {
                  setTransferDefaultPn(partNumber || '');
                  setTransferDefaultOrigin(origin || 'PEMBA');
                  setIsTransferModalOpen(true);
                }}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: STOCK PARADO (CRUZAMENTO STOCK × ENTRADAS × SAÍDAS × RDA) */}
          {activeTab === 'stock_parado' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadIdleStock")}>
              <StockParadoView
                database={database}
                userRole={userRole}
                activeWarehouseContext={effectiveContext}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: ENTRADAS */}
          {activeTab === 'entradas' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadEntradas")}>
              <EntradasView
                entradas={filteredDatabase?.entradas || []}
                stocks={filteredDatabase?.stocks || []}
                rda={filteredDatabase?.rda || []}
                onOpenEntrada={handleOpenEntrada}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
                userRole={userRole}
                onUpdateEntrada={handleUpdateEntrada}
                onDeleteEntrada={handleDeleteEntrada}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: SAÍDAS */}
          {activeTab === 'saidas' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadSaidas")}>
              <SaidasView
                saidas={filteredDatabase?.saidas || []}
                stocks={filteredDatabase?.stocks || []}
                entradas={filteredDatabase?.entradas || []}
                rda={filteredDatabase?.rda || []}
                equipamentos={database?.equipamentos || []}
                onOpenSaida={() => setIsSaidaModalOpen(true)}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                onSyncSaidasWithEquipamentos={handleSyncSaidasWithEquipamentos}
                isSyncing={isSyncing}
                userRole={userRole}
                activeWarehouseContext={effectiveContext}
                lastAddedRow={lastAddedSaidaRow}
                onUpdateSaida={handleUpdateSaida}
                onDeleteSaida={handleDeleteSaida}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: RDAS & COMPRAS */}
          {activeTab === 'rda' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadRda")}>
              <RDAView
                rdas={filteredDatabase?.rda || []}
                filteredDatabase={filteredDatabase}
                activeWarehouseContext={effectiveContext}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
                userRole={userRole}
                onOpenImportExcel={userRole === 'ADMIN' ? handleOpenImportExcel : undefined}
                onOpenEntrada={handleOpenEntrada}
                onUpdateFullRDA={handleUpdateFullRDA}
                onUpdateStatus={handleUpdateRDAStatus}
                onUpdateReceivedQty={handleUpdateRDAReceivedQty}
                onDeleteRDA={handleDeleteRDA}
                initialStatusFilter={rdaStatusFilter}
                initialCategoryFilter={rdaCategoryFilter}
                onNavigateToCreateRda={() => setActiveTab('create-rda')}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: RASTREIO DE RDA (EXCLUSIVO ARMAZÉM PEMBA — DESTINO FINAL: PEMBA) */}
          {activeTab === 'rda-tracking' && currentUser && (
            userRole === 'ADMIN' ? (
              effectiveContext === 'PEMBA' ? (
                <SectionErrorBoundary fallbackTitle={t("err.loadRdaTracking")}>
                  <RdaTrackingView
                    isolatedMode={false}
                    adminUsername={currentUser.username || 'admin'}
                  />
                </SectionErrorBoundary>
              ) : (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('shell.exclusiveModulePemba')}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t('shell.rdaTrackingPembaOnlyMsg')}</p>
                  <button
                    type="button"
                    onClick={() => setActiveWarehouseContext('PEMBA')}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer"
                  >
                    {t('shell.switchToPemba')}</button>
                </div>
              )
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
                  <span className="text-xl">🔒</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('app.restrictedTitle')}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('shell.rdaModuleRestrictedMsg')}</p>
              </div>
            )
          )}

          {/* TAB: GERIR RESPONSÁVEIS DE RASTREIO (EXCLUSIVO ADMIN — ARMAZÉM PEMBA) */}
          {activeTab === 'rda-tracking-admin' && currentUser && (
            userRole === 'ADMIN' ? (
              effectiveContext === 'PEMBA' ? (
                <SectionErrorBoundary fallbackTitle={t("err.loadRdaAdmin")}>
                  <RdaTrackingAdminView
                    adminUsername={currentUser.username || 'admin'}
                    onOpenTrackingView={() => setActiveTab('rda-tracking')}
                  />
                </SectionErrorBoundary>
              ) : (
                <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {t('shell.exclusiveMgmtPemba')}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t('shell.rdaSheetPembaExclusive')}</p>
                  <button
                    type="button"
                    onClick={() => setActiveWarehouseContext('PEMBA')}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer"
                  >
                    {t('shell.switchToPemba')}</button>
                </div>
              )
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
                  <span className="text-xl">🔒</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('shell.restrictedToAdmin')}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('shell.rdaResponsiblesAdminOnly')}</p>
              </div>
            )
          )}

          {/* TAB: PO (LEITURA DE PO EM PDF E ACTUALIZAÇÃO DE RDA / RASTREIO) */}
          {activeTab === 'po' && currentUser && (
            <SectionErrorBoundary fallbackTitle={t('po.title')}>
              <PoView
                userRole={userRole}
                onPoConfirmed={() => {
                  void handleApplyFileUpdate();
                }}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: CRIAR RDA & GERADOR EXCEL */}
          {activeTab === 'create-rda' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadCreateRda")}>
              <CreateRDAView
                existingStocks={database?.stocks || []}
                existingEquipamentos={database?.equipamentos || []}
                existingRequisitantes={database?.requisitantes || []}
                existingRDAs={database?.rda || []}
                existingSaidas={database?.saidas || []}
                currentUserName={currentUser?.nome || userName || 'Percélio Raiva'}
                userRole={userRole}
                activeWarehouseContext={effectiveContext}
                onNavigateToRdaList={() => setActiveTab('rda')}
                onSubmitRDA={handleCreateRDAFromView}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: REQUISITANTES (Gestão Central com Nome e Cargo Oficial) */}
          {activeTab === 'requisitantes' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadRequisitantes")}>
              <RequisitantesView
                requisitantes={database?.requisitantes || []}
                saidas={database?.saidas || []}
                entradas={database?.entradas || []}
                rdas={database?.rda || []}
                userRole={userRole}
                activeWarehouseContext={effectiveContext}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
                onAddRequisitante={handleAddRequisitante}
                onUpdateRequisitante={handleUpdateRequisitante}
                onDeleteRequisitante={handleDeleteRequisitante}
                onSyncFromHistory={handleSyncRequisitantesFromHistory}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: EQUIPAMENTOS (Base Master de Equipamentos - Somente Leitura + Upload ADMIN) */}
          {activeTab === 'equipamentos' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadEquipments")}>
              <EquipamentosView
                equipamentos={database?.equipamentos || []}
                equipamentosMeta={database?.equipamentosMeta || null}
                saidas={database?.saidas || []}
                requisitantes={database?.requisitantes || []}
                activeWarehouseContext={effectiveContext}
                currentUserName={currentUser?.nome || userName}
                userRole={userRole}
                onOpenImportModal={userRole === 'ADMIN' ? handleOpenImportEquipamentos : undefined}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: PESQUISA GLOBAL */}
          {activeTab === 'search' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadGlobalSearch")}>
              <GlobalSearchView
                database={database}
                searchTerm={globalSearchTerm}
                setSearchTerm={setGlobalSearchTerm}
                setActiveTab={setActiveTab}
                userRole={userRole}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: RELATÓRIOS & GRÁFICOS */}
          {activeTab === 'reports' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadReports")}>
              <ReportsView
                database={filteredDatabase}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                isSyncing={isSyncing}
                userRole={userRole}
                activeWarehouseContext={effectiveContext}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: CENTRAL DE ALERTAS */}
          {activeTab === 'alerts' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadAlerts")}>
              <AlertsView
                stocks={filteredDatabase?.stocks || []}
                allStocks={database?.stocks || []}
                activeWarehouseContext={effectiveContext}
                onOpenRDA={() => setIsRDAModalOpen(true)}
                onOpenTransferModal={handleOpenTransferModal}
                userRole={userRole}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: MANUAL COMPLETO & GUIA VISUAL ILUSTRADO */}
          {activeTab === 'manual' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadManual")}>
              <UserManualView
                onOpenEntrada={() => setIsEntradaModalOpen(true)}
                onOpenSaida={() => setIsSaidaModalOpen(true)}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: CONFIGURAÇÕES & GOOGLE SHEETS */}
          {activeTab === 'settings' && (
            <SectionErrorBoundary fallbackTitle={t("err.loadSettings")}>
              <SettingsView
                database={database}
                webAppUrl={webAppUrl}
                onSaveUrl={handleSaveUrl}
                onSync={userRole === 'ADMIN' ? handleSync : undefined}
                onOpenImportExcel={userRole === 'ADMIN' ? handleOpenImportExcel : undefined}
                onClearCache={handleClearCache}
                onRestoreDatabase={handleRestoreDatabase}
                isSyncing={isSyncing}
                userRole={userRole}
                users={database?.usuarios || []}
                currentUser={currentUser}
                onUpdateUserProfile={(updatedUser) => {
                  setCurrentUser(updatedUser);
                  setUserName(updatedUser.nome);
                  setUserRole(updatedUser.funcao);
                  if (updatedUser.email) setUserEmail(updatedUser.email);
                }}
                isOnline={isOnline}
                syncQueue={syncQueue}
                onProcessQueue={handleProcessSyncQueue}
                onClearQueue={handleClearQueue}
                onRemoveQueueItem={handleRemoveQueueItem}
                isProcessingQueue={isProcessingQueue}
                hasUpdateAvailable={hasAppUpdate}
                isApplyingUpdate={isUpdatingApp}
                onApplyUpdate={handleManualForceAppUpdate}
                onOpenShareModal={() => setIsAdminShareModalOpen(true)}
                equipamentos={database?.equipamentos || []}
                equipamentosMeta={database?.equipamentosMeta || null}
                onOpenImportEquipamentos={userRole === 'ADMIN' ? handleOpenImportEquipamentos : undefined}
              />
            </SectionErrorBoundary>
          )}

          {/* TAB: GESTÃO DE UTILIZADORES & AUDITORIA (EXCLUSIVO WAREHOUSE MANAGER) */}
          {activeTab === 'users' && currentUser && (
            userRole === 'ADMIN' ? (
              <SectionErrorBoundary fallbackTitle={t("err.loadUsers")}>
                <UsersView
                  currentUser={currentUser}
                  onUserListChange={() => {
                    const freshSession = authService.getCurrentSession();
                    if (freshSession) {
                      setCurrentUser(freshSession);
                      setUserRole(freshSession.funcao);
                      setUserName(freshSession.nome);
                      setUserEmail(freshSession.email || '');
                    }
                  }}
                />
              </SectionErrorBoundary>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
                  <span className="text-xl">🔒</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('modal.restrictedAccess')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('settings.restrictedAdmin')}
                </p>
              </div>
            )
          )}

          {/* TAB: ATIVIDADE GLOBAL & AUDITORIA (EXCLUSIVO ADMIN) */}
          {activeTab === 'activity' && currentUser && (
            canAccessActivityView(userRole) ? (
              <SectionErrorBoundary fallbackTitle={t("err.loadActivity")}>
                <ActivityView
                  database={database}
                  currentUser={currentUser}
                  onMarkViewed={markActivityViewed}
                />
              </SectionErrorBoundary>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
                  <span className="text-xl">🔒</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('shell.restrictedToAdmin')}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('shell.activityAdminOnly')}</p>
              </div>
            )
          )}

          {/* TAB: GESTÃO DE PERMISSÕES (EXCLUSIVO ADMINISTRADOR) */}
          {activeTab === 'permissions' && currentUser && (
            userRole === 'ADMIN' ? (
              <SectionErrorBoundary fallbackTitle={t("err.loadPermissions")}>
                <PermissionsView />
              </SectionErrorBoundary>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-2xl p-8 border border-slate-200 dark:border-slate-800 text-center space-y-3 max-w-md mx-auto my-12 shadow-sm">
                <div className="w-12 h-12 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-900">
                  <span className="text-xl">🔒</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('shell.restrictedToAdmin')}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {t('shell.permissionsAdminOnly')}</p>
              </div>
            )
          )}
          </Suspense>
          </motion.main>
        </AnimatePresence>
          <NavigationLoader visible={!isInitialSyncing && !isManualSyncing && (isRouteTransitioning || isSuspenseLoading)} />
        </div>
          <BuildVersionFooter variant="inline" />
        </div>
      </div>

      {/* Bottom Navigation Bar ("incluindo os botoes de baixo") */}
      <BottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenEntrada={() => setIsEntradaModalOpen(true)}
        onOpenSaida={() => setIsSaidaModalOpen(true)}
        onOpenRDA={() => setIsRDAModalOpen(true)}
        onOpenCreateRDA={() => setActiveTab('create-rda')}
        userRole={userRole}
        unreadActivityCount={unreadActivityCount}
      />

      {/* Modals com Lazy Loading */}
      <Suspense fallback={<RouteSuspenseFallback onPendingChange={setIsSuspenseLoading} />}>
        {isExcelModalOpen && userRole === 'ADMIN' && (
          <ModalImportExcel
          isOpen={isExcelModalOpen}
          onClose={() => setIsExcelModalOpen(false)}
          currentDatabase={database}
          onImportSuccess={handleImportExcelSuccess}
          userRole={userRole}
          initialWarehouse={activeWarehouseContext === 'ALL' ? 'PEMBA' : (activeWarehouseContext as any)}
        />
      )}

      {isImportEquipamentosModalOpen && userRole === 'ADMIN' && (
        <ModalImportEquipamentos
          isOpen={isImportEquipamentosModalOpen}
          onClose={() => {
            setIsImportEquipamentosModalOpen(false);
            setImportEquipamentosInitialFile(null);
          }}
          currentEquipamentos={database?.equipamentos || []}
          currentMeta={database?.equipamentosMeta || null}
          userRole={userRole}
          currentUser={currentUser}
          initialMode={importEquipamentosMode}
          initialFile={importEquipamentosInitialFile}
          onReplaced={handleEquipamentosMasterReplaced}
        />
      )}

      {isEntradaModalOpen && (
        <ModalEntrada
          isOpen={isEntradaModalOpen}
          onClose={() => {
            setIsEntradaModalOpen(false);
            setSelectedRdaForEntrada(null);
          }}
          onSubmit={handleAddEntrada}
          existingStocks={filteredDatabase.stocks}
          allStocks={database.stocks}
          existingEquipamentos={filteredDatabase.equipamentos}
          existingRequisitantes={filteredDatabase.requisitantes}
          existingRDAs={database.rda}
          initialRDA={selectedRdaForEntrada}
          requestorDefault={userName}
          activeWarehouseContext={effectiveContext}
          userRole={userRole}
        />
      )}

      {isSaidaModalOpen && (
        <ModalSaida
          isOpen={isSaidaModalOpen}
          onClose={() => setIsSaidaModalOpen(false)}
          onSubmit={handleAddSaida}
          existingStocks={filteredDatabase.stocks}
          allStocks={database.stocks}
          existingEquipamentos={filteredDatabase.equipamentos}
          existingRequisitantes={filteredDatabase.requisitantes}
          existingSaidas={filteredDatabase.saidas}
          requestorDefault=""
          totalSaidasCount={filteredDatabase.saidas.length}
          activeWarehouseContext={effectiveContext}
          userRole={userRole}
        />
      )}

      {isTransferModalOpen && (
        <TransferenciaContextualModal
          isOpen={isTransferModalOpen}
          onClose={() => setIsTransferModalOpen(false)}
          database={database}
          activeWarehouseContext={effectiveContext}
          defaultPartNumber={transferDefaultPn}
          defaultOrigin={transferDefaultOrigin}
          currentUserNome={currentUser?.nome || userName}
          userRole={userRole}
          onTransferSuccess={() => {
            const fresh = sheetsService.getDatabase();
            setDatabase({
              ...fresh,
              stocks: [...(fresh.stocks || [])],
              entradas: [...(fresh.entradas || [])],
              saidas: [...(fresh.saidas || [])],
              rda: [...(fresh.rda || [])],
              transferencias: [...(fresh.transferencias || [])],
            });
            setMetrics(sheetsService.calculateMetrics(fresh));
          }}
        />
      )}

      {isRDAModalOpen && (
        <ModalRDA
          isOpen={isRDAModalOpen}
          onClose={() => setIsRDAModalOpen(false)}
          onSubmit={handleAddRDA}
          existingRequisitantes={database.requisitantes}
          requestorDefault={userName}
          activeWarehouseContext={effectiveContext}
        />
      )}

      {isEditProfileModalOpen && (
        <ModalEditProfile
          isOpen={isEditProfileModalOpen}
          onClose={() => setIsEditProfileModalOpen(false)}
          currentUser={currentUser}
          onUpdateUser={(updatedUser) => {
            setCurrentUser(updatedUser);
            setUserName(updatedUser.nome);
            setUserRole(updatedUser.funcao);
            if (updatedUser.email) setUserEmail(updatedUser.email);
          }}
        />
      )}

      {/* Notificação Toast Flutuante de Sincronização & Atualização (apenas aparece como notificação e desaparece após dar a informação) */}
      <NotificationToast
        notification={
          syncFeedback
            ? {
                ...syncFeedback,
                actionLabel:
                  syncFeedback.actionLabel ||
                  (syncFeedback.type !== 'success' ? t('app.viewDiagnostic') : undefined),
                onAction:
                  syncFeedback.onAction ||
                  (syncFeedback.type !== 'success'
                    ? () => {
                        setActiveTab('settings');
                        setSyncFeedback(null);
                      }
                    : undefined),
              }
            : null
        }
        onClose={() => setSyncFeedback(null)}
      />

        {isAdminShareModalOpen && (
          <AdminShareModal
            isOpen={isAdminShareModalOpen}
            onClose={() => setIsAdminShareModalOpen(false)}
            userRole={userRole}
            userName={userName}
          />
        )}
      </Suspense>

      {/* Modal Oculto de Purga Total e Reposição de Fábrica (Exclusivo Administrador: Ctrl + Shift + Alt + X) */}
      {isPurgeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-md animate-fade-in">
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-rose-200 dark:border-rose-900/50 space-y-5">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="p-3 bg-rose-100 dark:bg-rose-950/60 rounded-xl">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-bold text-base text-slate-900 dark:text-white uppercase tracking-wider">
                  {t('shell.factoryPurgeTitle')}</h3>
                <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold">
                  {t('shell.adminHiddenShortcut')}</p>
              </div>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2 bg-rose-50 dark:bg-rose-950/30 p-3.5 rounded-xl border border-rose-200/60 dark:border-rose-900/40">
              <p className="font-bold text-rose-900 dark:text-rose-200">
                {t('shell.purgeActionWillDelete')}</p>
              <ul className="list-disc list-inside space-y-1 font-medium text-slate-700 dark:text-slate-300">
                <li>{t('shell.purgeAllSheetsLinks')}</li>
                <li>{t('shell.purgeAllCache')}</li>
                <li>{t('shell.purgeAllAuditHistory')}</li>
                <li>{t('shell.backendMemoryFiles')}</li>
              </ul>
              <p className="text-[11px] text-rose-700 dark:text-rose-300 font-bold pt-1">
                {t('shell.irreversibleFactoryWarning')}</p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsPurgeModalOpen(false)}
                disabled={isPurging}
                className="px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                onClick={async () => {
                  setIsPurging(true);
                  try {
                    await sheetsService.purgeAllConnectionsAndMemory();
                    authService.clearDiagnosticLogs();
                    if (typeof window !== 'undefined') {
                      console.log('[SESSION] motivo: purga total de fábrica');
                      localStorage.clear();
                      sessionStorage.clear();
                      window.location.reload();
                    }
                  } catch (e) {
                    console.error('Erro ao purgar:', e);
                  } finally {
                    setIsPurging(false);
                  }
                }}
                disabled={isPurging}
                className="px-4 py-2.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
              >
                {isPurging ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('shell.purgingAll')}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('shell.confirmFactoryPurge')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <SyncVignette visible={isManualSyncing} />
      {persistentUpdateBanner}
    </div>
  );
}
