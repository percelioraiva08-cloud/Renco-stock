import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Save,
  Key,
  EyeOff,
  Eye,
  Lock,
  Camera,
  UserCheck,
  Settings,
  Database,
  Link,
  Shield,
  Users,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Download,
  AlertCircle,
  X,
  ExternalLink,
  CheckCircle2,
  HelpCircle,
  Activity,
  AlertTriangle,
  ChevronRight,
  FileSpreadsheet,
  RotateCcw,
  Truck,
  Plus,
  Search,
  Upload,
  CloudOff,
  Wifi,
  WifiOff,
  Sparkles,
  HardDrive,
  Clock,
  ShieldCheck,
  Server,
  Archive,
  Calendar,
  Globe,
  SlidersHorizontal,
  Sun,
  Moon,
  Share2,
  QrCode,
  Zap,
  Laptop,
  User,
  Network,
  HardDriveDownload,
  Sliders,
  ShieldAlert,
  Info,
  BookOpen,
  FileText,
} from 'lucide-react';
import { generateUserManualPdf } from '../../utils/userManualPdfExport';
import {
  getRunningAppVersion,
  checkAppVersion,
  applyAppUpdateAndReload,
} from '../../utils/appVersion';
import QRCode from 'qrcode';
import { authService } from '../../services/authService';
import { UserRole, UsuarioRecord, SyncQueueItem, SheetsDatabase, AppUser, UserActivityLog, EquipamentoRecord, EquipamentosMasterMeta } from '../../types';
import { sheetsService, WarehouseWebAppUrls, getSavedWarehouseWebAppUrls, saveWarehouseWebAppUrls, testConnection, saveToIndexedDB } from '../../services/sheetsService';
import { backupService, ServerBackupMetadata, BackupScheduleConfig } from '../../services/backupService';
import { useLanguage } from '../../i18n/LanguageContext';
import { getExchangeRate, setExchangeRate } from '../../utils/currencyService';
import { ThemeToggle } from '../ThemeToggle';
import { AvatarCreator } from '../AvatarCreator';
import { AdminShareModal } from '../AdminShareModal';
import { SyncStatusDashboard } from '../SyncStatusDashboard';
import { WarehouseSyncErrorLogsSection } from '../WarehouseSyncErrorLogsSection';
import { validateAppsScriptUrl, validateSpreadsheetId } from '../../utils/warehouseSyncValidator';
import { AppsScriptCodeModal } from '../AppsScriptCodeModal';
import { DatabasePromptModal } from '../DatabasePromptModal';
import { RealtimeSheetsDiagnosticPanel } from '../RealtimeSheetsDiagnosticPanel';
import { getActiveLocale } from '../../i18n/formatters';
import { DEFAULT_LANGUAGE, Language } from '../../i18n/types';

interface SettingsViewProps {
  database: SheetsDatabase;
  webAppUrl: string;
  onSaveUrl: (url: string) => void;
  onSync: () => void;
  onOpenImportExcel?: () => void;
  onClearCache: () => void;
  onRestoreDatabase?: (restoredDb: SheetsDatabase) => void;
  isSyncing: boolean;
  userRole: UserRole;
  users: UsuarioRecord[];
  currentUser?: AppUser | null;
  onUpdateUserProfile?: (updatedUser: AppUser) => void;
  isOnline?: boolean;
  syncQueue?: SyncQueueItem[];
  onProcessQueue?: () => void;
  onClearQueue?: () => void;
  onRemoveQueueItem?: (id: string) => void;
  isProcessingQueue?: boolean;
  hasUpdateAvailable?: boolean;
  isApplyingUpdate?: boolean;
  onApplyUpdate?: () => void;
  onOpenShareModal?: () => void;
  equipamentos?: EquipamentoRecord[];
  equipamentosMeta?: EquipamentosMasterMeta | null;
  onOpenImportEquipamentos?: (mode?: 'upload' | 'restore', preselectedFile?: File) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  database,
  webAppUrl,
  onSaveUrl,
  onSync,
  onOpenImportExcel,
  onClearCache,
  onRestoreDatabase,
  isSyncing,
  userRole,
  users,
  currentUser,
  onUpdateUserProfile,
  isOnline = true,
  syncQueue = [],
  onProcessQueue,
  onClearQueue,
  onRemoveQueueItem,
  isProcessingQueue = false,
  hasUpdateAvailable = false,
  isApplyingUpdate = false,
  onApplyUpdate,
  onOpenShareModal,
  equipamentos,
  equipamentosMeta,
  onOpenImportEquipamentos,
}) => {
  const { t, language, setLanguage, supportedLanguages } = useLanguage();
  const isAdmin = userRole === 'ADMIN';

  // Active Category
  const [activeCategory, setActiveCategory] = useState<string>('system');

  // Modal de partilha interno
  const [internalShareModalOpen, setInternalShareModalOpen] = useState(false);

  // Lista viva de utilizadores
  const [registeredUsers, setRegisteredUsers] = useState<AppUser[]>(() => authService.getUsers());

  useEffect(() => {
    const unsub = authService.subscribeToUserUpdates((fresh) => {
      setRegisteredUsers(fresh);
    });
    return unsub;
  }, []);

  // --- Estados do Perfil do Utilizador ---
  const [profileUser, setProfileUser] = useState<AppUser | null>(() => currentUser || authService.getCurrentSession());
  const [profileNome, setProfileNome] = useState(() => (currentUser || authService.getCurrentSession())?.nome || "Percélio Raiva");
  const [profileEmail, setProfileEmail] = useState(() => (currentUser || authService.getCurrentSession())?.email || "percelio.raiva@renco.it");
  const [profileCargo, setProfileCargo] = useState(() => (currentUser || authService.getCurrentSession())?.cargo || "");
  const [profileAvatar, setProfileAvatar] = useState(() => (currentUser || authService.getCurrentSession())?.avatar || "");
  const [profilePassword, setProfilePassword] = useState("");
  const [profileConfirmPassword, setProfileConfirmPassword] = useState("");
  const [showProfilePassword, setShowProfilePassword] = useState(false);
  const [showProfileConfirmPassword, setShowProfileConfirmPassword] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isAvatarCreatorOpen, setIsAvatarCreatorOpen] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // --- RBAC Test Simulation State (Admin only) ---
  const [simulatedRole, setSimulatedRole] = useState<UserRole>(userRole);

  // --- Verificação real de versão e atualização da aplicação (/version.json + Service Worker) ---
  const runningAppVersion = useMemo(() => {
    const raw = getRunningAppVersion();
    if (!raw) return 'v3.9.0';
    return raw === 'dev' ? 'v3.9.0-dev' : raw;
  }, []);
  const [isCheckingAppUpdate, setIsCheckingAppUpdate] = useState(false);
  const [isForcingReload, setIsForcingReload] = useState(false);
  const [lastVersionCheckTime, setLastVersionCheckTime] = useState<string | null>(null);
  const [versionCheckFeedback, setVersionCheckFeedback] = useState<{
    status: 'up_to_date' | 'update_available' | 'offline';
    serverVersion?: string;
    message: string;
  } | null>(null);

  const handleCheckAppUpdate = async () => {
    setIsCheckingAppUpdate(true);
    try {
      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/');
          if (reg) await reg.update();
        } catch {}
      }
      const result = await checkAppVersion();
      setLastVersionCheckTime(
        new Date().toLocaleTimeString(getActiveLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );

      if (result.decision === 'offline_ou_erro' || result.decision === 'versao_indisponivel') {
        setVersionCheckFeedback({
          status: 'offline',
          message:
            t('b4a.versionServerUnreachable'),
        });
      } else if (result.hasUpdate && result.serverVersion) {
        setVersionCheckFeedback({
          status: 'update_available',
          serverVersion: result.serverVersion,
          message: `Nova versão disponível no servidor: ${result.serverVersion} (em execução: ${runningAppVersion}).`,
        });
      } else {
        setVersionCheckFeedback({
          status: 'up_to_date',
          serverVersion: result.serverVersion || runningAppVersion,
          message: `O sistema está na versão mais recente publicada pelo servidor (${result.serverVersion || runningAppVersion}).`,
        });
      }
    } finally {
      setIsCheckingAppUpdate(false);
    }
  };

  const handleForceAppReload = async () => {
    setIsForcingReload(true);
    const safetyReset = setTimeout(() => setIsForcingReload(false), 4000);
    try {
      const targetVer =
        versionCheckFeedback?.serverVersion || `${runningAppVersion}-${Date.now().toString(36)}`;
      await applyAppUpdateAndReload(targetVer, 'atualização manual e limpeza de cache nas definições', {
        unregisterSw: true,
        isManual: true,
      });
    } finally {
      clearTimeout(safetyReset);
      setIsForcingReload(false);
    }
  };

  // Estado para Taxa de Câmbio (EUR € / MZN)
  const [exchangeRateInput, setExchangeRateInput] = useState<string>(() => String(getExchangeRate()));
  const [isSavingCurrency, setIsSavingCurrency] = useState(false);
  const [currencyFeedback, setCurrencyFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const handleSaveExchangeRate = (e: React.FormEvent) => {
    e.preventDefault();
    const rate = parseFloat(exchangeRateInput.replace(',', '.'));
    if (isNaN(rate) || rate <= 0) {
      setCurrencyFeedback({ type: 'error', message: t('b4a.validExchangeRateErr') });
      return;
    }
    setIsSavingCurrency(true);
    const ok = setExchangeRate(rate);
    setIsSavingCurrency(false);
    if (ok) {
      setCurrencyFeedback({
        type: 'success',
        message: `Taxa de câmbio gravada com sucesso: 1 EUR = ${rate.toFixed(2)} MZN.`,
      });
    } else {
      setCurrencyFeedback({ type: 'error', message: t('b4a.errSaveExchange') });
    }
    setTimeout(() => setCurrencyFeedback(null), 4000);
  };

  useEffect(() => {
    if (currentUser) {
      setProfileUser(currentUser);
      setProfileNome(currentUser.nome || "Percélio Raiva");
      setProfileEmail(currentUser.email || "percelio.raiva@renco.it");
      setProfileCargo(currentUser.cargo || "");
      setProfileAvatar(currentUser.avatar || "");
    }
  }, [currentUser]);

  // Handler de salvamento do perfil
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileNome.trim()) {
      setProfileFeedback({ type: "error", message: t('modals.displayNameEmptyErr') });
      return;
    }

    if (profilePassword || profileConfirmPassword) {
      if (profilePassword !== profileConfirmPassword) {
        setProfileFeedback({ type: "error", message: t('modals.passwordMismatch') });
        return;
      }
      if (profilePassword.length < 3) {
        setProfileFeedback({ type: "error", message: t('b4a.passwordMin3') });
        return;
      }
    }

    setIsSavingProfile(true);
    setProfileFeedback(null);

    try {
      const activeUserId = profileUser?.id || "usr-admin-master";
      const result = await authService.updateProfile(activeUserId, {
        nome: profileNome.trim(),
        avatar: profileAvatar,
        email: profileEmail.trim(),
        cargo: profileCargo.trim(),
        password: profilePassword.trim() ? profilePassword.trim() : undefined,
      });

      if (result.success && result.user) {
        setProfileUser(result.user);
        setProfilePassword("");
        setProfileConfirmPassword("");
        if (onUpdateUserProfile) {
          onUpdateUserProfile(result.user);
        }
        setProfileFeedback({
          type: "success",
          message: profilePassword
            ? t('b4a.profilePasswordSaved')
            : t('b4a.profileSavedDevice'),
        });
        setTimeout(() => setProfileFeedback(null), 6000);
      } else {
        setProfileFeedback({ type: "error", message: result.error || t('b4a.errUpdateProfile') });
      }
    } catch (err: any) {
      setProfileFeedback({ type: "error", message: err?.message || t('b4a.errUnexpectedProfile') });
    } finally {
      setIsSavingProfile(false);
    }
  };

  // --- Google Sheets URL State ---
  const [inputUrl, setInputUrl] = useState(webAppUrl || '');
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    setInputUrl(webAppUrl || '');
  }, [webAppUrl]);

  const handleTestConnection = async () => {
    const target = inputUrl.trim();
    if (!target) {
      setConnResult({ ok: false, message: t('b4a.enterAppsScriptUrlFirst') });
      return;
    }
    setIsTestingConn(true);
    setConnResult(null);
    try {
      const res = await testConnection(target);
      setConnResult({ ok: res.ok, message: res.message });
    } catch (err: any) {
      setConnResult({ ok: false, message: err?.message || t('b4a.connectionFailed') });
    } finally {
      setIsTestingConn(false);
    }
  };

  // --- Warehouse Apps Script URLs State ---
  const [warehouseUrls, setWarehouseUrls] = useState<WarehouseWebAppUrls>(() => getSavedWarehouseWebAppUrls());
  const [testingWarehouse, setTestingWarehouse] = useState<string | null>(null);
  const [warehouseConnResults, setWarehouseConnResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [warehouseSaveMsg, setWarehouseSaveMsg] = useState<string | null>(null);

  const handleSaveWarehouseUrls = () => {
    saveWarehouseWebAppUrls(warehouseUrls);
    setWarehouseSaveMsg('URLs dos armazéns guardados com sucesso!');
    setTimeout(() => setWarehouseSaveMsg(null), 4000);
  };

  const [singleWarehouseSaveMsgs, setSingleWarehouseSaveMsgs] = useState<Record<string, string>>({});

  const handleSaveSingleWarehouseUrl = (whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO', url: string) => {
    const trimmed = url.trim();
    const val = validateAppsScriptUrl(trimmed);
    if (!val.isValid && trimmed) {
      alert(`Aviso: ${val.message}`);
    }
    const updated = { ...warehouseUrls, [whKey]: trimmed };
    setWarehouseUrls(updated);
    saveWarehouseWebAppUrls(updated);
    setSingleWarehouseSaveMsgs(prev => ({ ...prev, [whKey]: `URL do Armazém ${whKey} guardado individualmente com sucesso!` }));
    setTimeout(() => {
      setSingleWarehouseSaveMsgs(prev => ({ ...prev, [whKey]: '' }));
    }, 4000);
  };


  const handleTestWarehouseConnection = async (whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO', url: string) => {
    if (!url.trim()) {
      setWarehouseConnResults(prev => ({ ...prev, [whKey]: { ok: false, message: t('b4a.enterUrlForWarehouse') } }));
      return;
    }
    setTestingWarehouse(whKey);
    try {
      const res = await testConnection(url.trim());
      setWarehouseConnResults(prev => ({ ...prev, [whKey]: { ok: res.ok, message: res.message } }));
    } catch (err: any) {
      setWarehouseConnResults(prev => ({ ...prev, [whKey]: { ok: false, message: err?.message || t('b4a.connectionFailed') } }));
    } finally {
      setTestingWarehouse(null);
    }
  };

  const [isCodeModalOpen, setIsCodeModalOpen] = useState(false);
  const [isPromptModalOpen, setIsPromptModalOpen] = useState(false);
  const [selectedWarehouseName, setSelectedWarehouseName] = useState('Maputo');
  const [isFormattingSheetsDates, setIsFormattingSheetsDates] = useState(false);
  const [formatDatesResult, setFormatDatesResult] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
    needsScriptUpdate?: boolean;
  } | null>(null);

  const handleCopyScriptSnippet = (whName: string) => {
    setSelectedWarehouseName(whName);
    setIsCodeModalOpen(true);
  };

  const handleFormatAllSheetsSaidaDates = async (targetWh: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' = 'ALL') => {
    if (isFormattingSheetsDates) return;
    setIsFormattingSheetsDates(true);
    setFormatDatesResult(null);
    try {
      const res = await sheetsService.formatGoogleSheetsDates('SAIDA', targetWh);
      setFormatDatesResult({
        type: res.success && !res.needsScriptUpdate ? 'success' : res.needsScriptUpdate ? 'warning' : 'error',
        text: res.message,
        needsScriptUpdate: res.needsScriptUpdate,
      });
    } catch (err: any) {
      setFormatDatesResult({
        type: 'error',
        text: err?.message || t('b4a.errFormatDates'),
      });
    } finally {
      setIsFormattingSheetsDates(false);
    }
  };

  // --- Modo de Manutenção (Exclusivo Administrador) ---
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  const [isSavingMaintenance, setIsSavingMaintenance] = useState(false);
  const [maintenanceFeedback, setMaintenanceFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
      .then((data) => {
        if (data && data.success) {
          setMaintenanceMode(!!data.maintenanceMode);
          setMaintenanceMessage(data.maintenanceMessage || '');
        }
      })
      .catch(() => {});
  }, []);

  const handleToggleMaintenance = async (newMode: boolean, customMsg?: string) => {
    setIsSavingMaintenance(true);
    setMaintenanceFeedback(null);
    const msgToSend = customMsg !== undefined ? customMsg : maintenanceMessage;
    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maintenanceMode: newMode,
          maintenanceMessage: msgToSend,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMaintenanceMode(data.maintenanceMode);
        setMaintenanceMessage(data.maintenanceMessage || '');
        setMaintenanceFeedback({
          type: 'success',
          message: data.maintenanceMode
            ? t('b4a.maintEnabledToast')
            : t('b4a.maintDisabledToast'),
        });
        setTimeout(() => setMaintenanceFeedback(null), 5000);
      } else {
        setMaintenanceFeedback({ type: 'error', message: data.error || t('b4a.errUpdateMaint') });
      }
    } catch (err: any) {
      setMaintenanceFeedback({ type: 'error', message: 'Erro de comunicação com o servidor: ' + err.message });
    } finally {
      setIsSavingMaintenance(false);
    }
  };

  // --- SQLite Relational Engine State ---
  const [sqliteStats, setSqliteStats] = useState<any>(null);
  const [isTestingSqlite, setIsTestingSqlite] = useState(false);
  const [sqliteFeedback, setSqliteFeedback] = useState<string | null>(null);

  const loadSqliteStats = useCallback(async () => {
    setIsTestingSqlite(true);
    try {
      const res = await sheetsService.fetchSqliteStatus();
      if (res.success && res.stats) {
        setSqliteStats(res.stats);
      }
    } catch (_) {}
    finally {
      setIsTestingSqlite(false);
    }
  }, []);

  useEffect(() => {
    loadSqliteStats();
  }, [loadSqliteStats]);

  const handleSyncSqliteAction = async () => {
    setIsTestingSqlite(true);
    setSqliteFeedback(null);
    try {
      const res = await sheetsService.triggerSqliteSync();
      if (res.success) {
        setSqliteStats(res.stats);
        setSqliteFeedback(`Base de dados relacional SQLite sincronizada com sucesso (${res.count} registos atualizados)!`);
      } else {
        setSqliteFeedback(`Erro ao sincronizar com SQLite: ${res.error}`);
      }
    } catch (err: any) {
      setSqliteFeedback(`Erro de comunicação com o servidor SQLite: ${err.message}`);
    } finally {
      setIsTestingSqlite(false);
      setTimeout(() => setSqliteFeedback(null), 5000);
    }
  };

  // --- Backups State ---
  const [backups, setBackups] = useState<ServerBackupMetadata[]>([]);
  const [isLoadingBackups, setIsLoadingBackups] = useState(false);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [backupMsg, setBackupMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isRestoringBackupId, setIsRestoringBackupId] = useState<string | null>(null);

  // Estados de Frequência e Agendamento Automático
  const [backupConfig, setBackupConfig] = useState<BackupScheduleConfig>({
    enabled: true,
    intervalHours: 6,
    maxBackups: 30,
  });
  const [isSavingBackupConfig, setIsSavingBackupConfig] = useState(false);
  const [backupConfigFeedback, setBackupConfigFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Estados de Filtro, Pesquisa e Modal de Restauro
  const [backupSearch, setBackupSearch] = useState('');
  const [backupTypeFilter, setBackupTypeFilter] = useState<'ALL' | 'SCHEDULED' | 'MANUAL'>('ALL');
  const [backupToRestore, setBackupToRestore] = useState<ServerBackupMetadata | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  // --- Audit Logs State ---
  const [auditLogs, setAuditLogs] = useState<UserActivityLog[]>(() => authService.getAuditLogs());
  const [auditWarehouseFilter, setAuditWarehouseFilter] = useState<string>('TODOS');
  const [auditUserFilter, setAuditUserFilter] = useState<string>('TODOS');
  const [auditSearch, setAuditSearch] = useState<string>('');

  useEffect(() => {
    if (activeCategory === 'audit') {
      setAuditLogs(authService.getAuditLogs());
    }
  }, [activeCategory]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((log) => {
      if (auditWarehouseFilter !== 'TODOS') {
        const text = `${log.action} ${log.details} ${log.target || ''}`.toUpperCase();
        if (!text.includes(auditWarehouseFilter)) {
          return false;
        }
      }
      if (auditUserFilter !== 'TODOS') {
        if (log.userName !== auditUserFilter && log.userId !== auditUserFilter) {
          return false;
        }
      }
      if (auditSearch.trim()) {
        const q = auditSearch.trim().toLowerCase();
        const combined = `${log.userName} ${log.action} ${log.details} ${log.actionType}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditWarehouseFilter, auditUserFilter, auditSearch]);

  const loadBackups = async () => {
    setIsLoadingBackups(true);
    try {
      const data = await backupService.fetchBackups();
      setBackups(data.backups || []);
      if (data.config) {
        setBackupConfig(data.config);
      }
    } catch {
      setBackups([]);
    } finally {
      setIsLoadingBackups(false);
    }
  };

  useEffect(() => {
    loadBackups();
  }, []);

  // Escuta de evento de novo backup gerado em background
  useEffect(() => {
    const onBackupDone = () => {
      loadBackups();
    };
    window.addEventListener('backup_completed', onBackupDone);
    return () => window.removeEventListener('backup_completed', onBackupDone);
  }, []);

  const handleSaveBackupConfig = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingBackupConfig(true);
    setBackupConfigFeedback(null);
    try {
      const updated = await backupService.saveBackupConfig(backupConfig);
      setBackupConfig(updated);
      setBackupConfigFeedback({
        type: 'success',
        message: `Frequência de backup atualizada: a cada ${updated.intervalHours}h (${updated.enabled ? 'Ativo' : 'Pausado'}).`,
      });
      setTimeout(() => setBackupConfigFeedback(null), 4000);
    } catch (err: any) {
      setBackupConfigFeedback({
        type: 'error',
        message: err?.message || t('rdaTracking.errSaveConfig'),
      });
    } finally {
      setIsSavingBackupConfig(false);
    }
  };

  const handleCreateBackup = async () => {
    setIsCreatingBackup(true);
    setBackupMsg(null);
    try {
      const author = currentUser?.nome || 'Warehouse Manager';
      const stocksCount = (database.stocks || []).length;
      const saidasCount = (database.saidas || []).length;
      const res = await backupService.createBackup({
        database,
        type: 'MANUAL',
        author: `${author} (Dispositivo Local)`,
        notes: `Cópia manual da base local (${stocksCount} stocks, ${saidasCount} saídas)`,
      });
      if (res.success) {
        setBackupMsg({ type: 'success', text: `Cópia de segurança criada no servidor com sucesso! (${stocksCount} artigos salvaguardados).` });
        loadBackups();
      } else {
        setBackupMsg({ type: 'error', text: res.message || t('b4a.errCreateBackup') });
      }
    } catch {
      setBackupMsg({ type: 'error', text: t('b4a.errBackupServerComm') });
    } finally {
      setIsCreatingBackup(false);
      setTimeout(() => setBackupMsg(null), 5000);
    }
  };

  const handleConfirmRestore = async () => {
    if (!backupToRestore) return;
    setIsRestoring(true);
    try {
      const res = await backupService.restoreBackup(backupToRestore.id);
      if (res.success && res.database && onRestoreDatabase) {
        onRestoreDatabase(res.database);
        setBackupMsg({
          type: 'success',
          text: `Cópia de segurança de ${new Date(backupToRestore.timestamp).toLocaleString(getActiveLocale())} restaurada com sucesso! (${(res.database.stocks || []).length} artigos carregados).`,
        });
        setBackupToRestore(null);
        loadBackups();
      } else {
        alert(res.message || 'Erro ao restaurar backup.');
      }
    } catch (err: any) {
      alert('Erro ao restaurar cópia de segurança: ' + err.message);
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDeleteBackup = async (b: ServerBackupMetadata) => {
    if (!confirm(`Eliminar o backup de ${new Date(b.timestamp).toLocaleString(getActiveLocale())} (${b.fileName})?`)) return;
    try {
      const res = await backupService.deleteBackup(b.id);
      if (res.success) {
        setBackupMsg({ type: 'success', text: t('b4a.backupDeletedSuccess') });
        loadBackups();
        setTimeout(() => setBackupMsg(null), 3000);
      } else {
        alert(res.message || 'Erro ao eliminar cópia de segurança.');
      }
    } catch {
      alert('Erro ao eliminar backup.');
    }
  };

  // Backups filtrados
  const filteredBackups = useMemo(() => {
    return backups.filter((b) => {
      if (backupTypeFilter !== 'ALL' && b.type !== backupTypeFilter) return false;
      if (backupSearch.trim()) {
        const q = backupSearch.trim().toLowerCase();
        const dStr = new Date(b.timestamp).toLocaleString(getActiveLocale()).toLowerCase();
        const combined = `${b.fileName} ${b.author} ${b.notes || ''} ${dStr} ${b.type}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }
      return true;
    });
  }, [backups, backupTypeFilter, backupSearch]);

  const backupStats = useMemo(() => {
    const totalCount = backups.length;
    const scheduledCount = backups.filter((b) => b.type === 'SCHEDULED').length;
    const manualCount = backups.filter((b) => b.type === 'MANUAL').length;
    const totalBytes = backups.reduce((acc, b) => acc + (b.fileSize || 0), 0);
    return { totalCount, scheduledCount, manualCount, totalBytes };
  }, [backups]);

  // Share URL
  const OFFICIAL_SHARE_URL = 'https://ais-pre-hcf2jtsk72354srjig6xmo-672632512376.europe-west2.run.app';
  const [selectedShareUrlType, setSelectedShareUrlType] = useState<'official' | 'local'>('official');
  const activeShareUrl = selectedShareUrlType === 'official' ? OFFICIAL_SHARE_URL : (typeof window !== 'undefined' ? window.location.origin : OFFICIAL_SHARE_URL);
  const [inlineQrCodeUrl, setInlineQrCodeUrl] = useState<string>('');

  useEffect(() => {
    if (!isAdmin) return;
    QRCode.toDataURL(activeShareUrl, { width: 200, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => setInlineQrCodeUrl(url))
      .catch(() => {});
  }, [activeShareUrl, isAdmin]);

  // Navigation Items for App Sidebar (Admin-only options hidden for non-admins)
  const navItems = useMemo(() => {
    const base = [
      { id: 'system', label: t('b4a.systemCloud'), icon: <Server className="w-4 h-4" /> },
      { id: 'accounts', label: t('b4a.accountProfile'), icon: <User className="w-4 h-4" /> },
      { id: 'network', label: t('b4a.networkSync'), icon: <Network className="w-4 h-4" /> },
      { id: 'storage', label: t('b4a.storageBackups'), icon: <HardDriveDownload className="w-4 h-4" /> },
      { id: 'preferences', label: t('b4a.prefsExchange'), icon: <Sliders className="w-4 h-4" /> },
      { id: 'diagnostics', label: t('b4a.diagnosticsLogs'), icon: <Activity className="w-4 h-4" /> },
      { id: 'about', label: t('b4a.appUpdateAbout'), icon: <Laptop className="w-4 h-4" /> },
    ];

    if (isAdmin) {
      base.splice(5, 0,
        { id: 'users', label: t('b4a.userManagement'), icon: <Users className="w-4 h-4" /> },
        { id: 'permissions', label: t('shell.permissionsMgmt'), icon: <Shield className="w-4 h-4" /> },
        { id: 'rbac', label: t('topbar.changeRole'), icon: <UserCheck className="w-4 h-4" /> },
        { id: 'audit', label: t('b4a.auditHistory'), icon: <FileText className="w-4 h-4" /> }
      );
    }
    return base;
  }, [isAdmin, t]);

  return (
    <div className="w-full min-h-[calc(100dvh-5rem)] flex flex-col bg-transparent p-0">
      {/* App Settings Shell Window */}
      <div className="flex-1 w-full flex flex-col lg:flex-row bg-white dark:bg-slate-900 rounded-xl sm:rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden">
        
        {/* Left Sidebar (Desktop) / Horizontal Scroll Strip (Mobile & Tablet) */}
        <div className="w-full lg:w-64 xl:w-72 bg-slate-50/90 dark:bg-slate-950/80 backdrop-blur-md border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 p-2.5 sm:p-3 flex flex-col shrink-0">
          <div className="px-2 sm:px-3 py-2 mb-2 flex items-center justify-between lg:justify-start gap-2.5 border-b border-slate-200/60 dark:border-slate-800/80 pb-2.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
                <Settings className="w-4.5 h-4.5 animate-spin-slow" />
              </div>
              <div>
                <h2 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">{t('b4a.appSettings')}</h2>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">Renco Armazém</p>
              </div>
            </div>
            <span className="lg:hidden flex items-center gap-1.5 text-[10px] font-medium text-slate-500">
              <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {isOnline ? t('topbar.online') : t('topbar.offline')}
            </span>
          </div>

          {/* Seletor rápido de idioma nas Definições (sempre acessível em qualquer separador) */}
          <div className="px-2 pb-2.5 mb-2 border-b border-slate-200/60 dark:border-slate-800/80">
            <label
              htmlFor="settings-sidebar-language-select"
              className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5"
            >
              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>{t('settings.languageSectionTitle')}</span>
            </label>
            <select
              id="settings-sidebar-language-select"
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
              aria-label={t('settings.languageSectionTitle')}
              className="w-full text-xs font-semibold px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer transition"
            >
              {supportedLanguages.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.flag} {opt.nativeLabel} ({opt.code.toUpperCase()})
                </option>
              ))}
            </select>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-y-auto flex-1 py-0.5 lg:py-1 pb-1 lg:pb-0">
            {navItems.map((item) => {
              const isActive = activeCategory === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveCategory(item.id)}
                  className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2 rounded-xl text-xs font-medium transition cursor-pointer select-none text-left relative whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-2xs font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className={isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Quick System Status Footer in Sidebar (Desktop) */}
          <div className="hidden lg:flex mt-auto pt-3 border-t border-slate-200/60 dark:border-slate-800/80 px-2 items-center justify-between text-[10px] text-slate-500">
            <span className="flex items-center gap-1.5 font-medium">
              <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {isOnline ? t('b4a.onlineServer') : t('topbar.offline')}
            </span>
            <span className="font-mono truncate max-w-[110px]" title={runningAppVersion}>
              {runningAppVersion}
            </span>
          </div>
        </div>

        {/* Right Main Content Pane (App Settings Pages) */}
        <div className="flex-1 min-w-0 p-3.5 sm:p-5 lg:p-6 overflow-y-auto bg-slate-50/40 dark:bg-slate-900/40 space-y-5">

          {/* =========================================================================
              1. SISTEMA & NUVEM
              ========================================================================= */}
          {activeCategory === 'system' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Server className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.systemCloudConn')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.appsScriptIntro')}</p>
              </div>

              {/* Card -1: Modo de Manutenção (Exclusivo Administrador) */}
              {isAdmin && (
                <div className={`p-4 sm:p-5 rounded-2xl border transition-all shadow-sm ${
                  maintenanceMode
                    ? 'bg-amber-500/10 dark:bg-amber-950/30 border-amber-500/50'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                }`}>
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className={`p-3 rounded-xl shrink-0 ${
                        maintenanceMode ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30 animate-pulse' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}>
                        <AlertTriangle className="w-6 h-6 stroke-[2.2]" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                            {t('b4a.systemMaintMode')}</h3>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            maintenanceMode
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          }`}>
                            {maintenanceMode ? t('b4a.systemOutOfServiceCaps') : t('b4a.disabledNormal')}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xl">
                          {t('b4a.maintModeScreenNote')} <strong>{t('b4a.onlyAdminCanLogin')}</strong>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isSavingMaintenance}
                      onClick={() => handleToggleMaintenance(!maintenanceMode)}
                      className={`px-5 py-2.5 rounded-xl text-xs font-black transition shadow-md flex items-center gap-2 shrink-0 cursor-pointer ${
                        maintenanceMode
                          ? 'bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/40'
                          : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                      }`}
                    >
                      <ShieldAlert className="w-4 h-4" />
                      <span>{maintenanceMode ? t('b4a.disableMaint') : t('b4a.enableMaintMode')}</span>
                    </button>
                  </div>

                  {maintenanceFeedback && (
                    <div className={`mt-3 p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                      maintenanceFeedback.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400' : 'bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400'
                    }`}>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{maintenanceFeedback.message}</span>
                    </div>
                  )}

                  {maintenanceMode && (
                    <div className="mt-4 pt-4 border-t border-amber-500/20 space-y-3">
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                        {t('b4a.customMaintMsgLabel')}</label>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <textarea
                          value={maintenanceMessage}
                          onChange={(e) => setMaintenanceMessage(e.target.value)}
                          placeholder={t('shell.maintenanceMessage')}
                          rows={2}
                          className="flex-1 text-xs p-3 bg-white dark:bg-slate-950 border border-amber-500/30 rounded-xl font-medium text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-amber-500"
                        />
                        <button
                          type="button"
                          disabled={isSavingMaintenance}
                          onClick={() => handleToggleMaintenance(true, maintenanceMessage)}
                          className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl transition cursor-pointer self-end shrink-0"
                        >
                          {t('b4a.saveMessage')}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Card 0.5: Base de Equipamentos (Master File - Exclusivo ADMIN) */}
              {isAdmin && (
                <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 rounded-2xl border border-blue-200 dark:border-blue-800/70 shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs shrink-0">
                        <Truck className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap uppercase tracking-wider">
                          <span>{t('b4a.equipmentBase')}</span>
                          <span className="text-[9px] bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 rounded-full font-bold">
                            {t('b4a.adminOnlyBadge')}</span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          {t('b4a.replaceEquipDbDesc')}</p>
                      </div>
                    </div>

                    {onOpenImportEquipamentos && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenImportEquipamentos('restore')}
                          className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                          <span>{t('b4a.restorePrevVersion')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenImportEquipamentos('upload')}
                          className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-xs flex items-center gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>{t('b4a.replaceEquipDbBtn')}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {(() => {
                    const effectiveMeta = equipamentosMeta ?? database.equipamentosMeta ?? null;
                    const count = (equipamentos ?? database.equipamentos ?? []).length;
                    return (
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">{t('b4a.numEquipment')}</span>
                          <span className="font-bold text-slate-900 dark:text-white">{count}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">{t('b4a.file')}</span>
                          <span className="font-bold text-slate-900 dark:text-white truncate block" title={effectiveMeta?.fileName || '—'}>
                            {effectiveMeta?.fileName || t('b4a.defaultSite')}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">{t('b4a.fileDate')}</span>
                          <span className="font-bold text-slate-900 dark:text-white">{effectiveMeta?.fileDate || '—'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">{t('b4a.importedAt')}</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {effectiveMeta?.importedAt ? new Date(effectiveMeta.importedAt).toLocaleString(getActiveLocale()) : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">{t('b4a.importedBy')}</span>
                          <span className="font-bold text-slate-900 dark:text-white truncate block">{effectiveMeta?.importedBy || '—'}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {onOpenImportEquipamentos && (
                    <label
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const f = e.dataTransfer.files?.[0];
                        if (f) onOpenImportEquipamentos('upload', f);
                      }}
                      className="flex flex-col sm:flex-row items-center justify-between gap-2 p-3 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/70 dark:bg-slate-950/60 cursor-pointer transition text-xs text-slate-600 dark:text-slate-300"
                    >
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>
                          {t('b4a.dragFileHere')} <strong>{t('b4a.excelFormats')}</strong> {t('b4a.orClickPreview')}</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-blue-600/10 text-blue-700 dark:text-blue-300 font-bold text-[11px] shrink-0">
                        {t('b4a.chooseFile')}</span>
                      <input
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) onOpenImportEquipamentos('upload', f);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              )}

              {/* Card: Base de Dados Relacional SQL Nativa (SQLite) */}
              <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent dark:from-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-800/80 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 bg-emerald-600 text-white rounded-xl shadow-xs shrink-0 font-bold">
                      <Database className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <span>{t('b4a.nativeSqlEngineTitle')}</span>
                        <span className="text-[9px] bg-emerald-600 text-white font-mono px-2 py-0.5 rounded-full font-bold uppercase tracking-wider">{t('b4a.autonomousFast')}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {t('b4a.sqlEngineDesc')}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={loadSqliteStats}
                      disabled={isTestingSqlite}
                      className="px-3 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isTestingSqlite ? 'animate-spin text-emerald-400' : ''}`} />
                      <span>{isTestingSqlite ? t('rdaTracking.verifying') : t('b4a.sqlStatus')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSyncSqliteAction}
                      disabled={isTestingSqlite}
                      className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition cursor-pointer shadow-xs"
                    >
                      {t('b4a.syncWithSqlite')}</button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-white/80 dark:bg-slate-950/80 p-3 rounded-xl border border-emerald-100 dark:border-emerald-950 font-mono">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.sqlEngineColon')}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">{sqliteStats?.engine || 'SQLite3 (WAL Mode)'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.totalSqlRecords')}</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 truncate block">{sqliteStats?.totalRecords !== undefined ? `${sqliteStats.totalRecords} itens` : t('dynamic.status.active')}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.diskSizeColon')}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200 truncate block">{sqliteStats?.dbSizeMB !== undefined ? `${sqliteStats.dbSizeMB} MB` : t('dynamic.status.active')}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.serverStatusColon')}</span>
                    <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>ONLINE</span>
                    </span>
                  </div>
                </div>

                {sqliteFeedback && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 rounded-xl text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{sqliteFeedback}</span>
                  </div>
                )}
              </div>

              {/* Card 0: Prompt para Criação de Base de Dados IA */}
              <div className="p-4 bg-gradient-to-r from-blue-600/10 via-indigo-600/5 to-transparent dark:from-blue-950/30 rounded-2xl border border-blue-200 dark:border-blue-800/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-blue-600 text-white rounded-xl shadow-xs shrink-0 mt-0.5 sm:mt-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                      <span>{t('b4a.aiDbPromptTitle')}</span>
                      <span className="text-[9px] bg-blue-600 text-white font-mono px-2 py-0.5 rounded-full font-bold">ChatGPT / Gemini / Claude</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {t('b4a.aiPromptDbDesc')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPromptModalOpen(true)}
                  className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-md flex items-center justify-center gap-2 shrink-0 border border-blue-500"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{t('b4a.viewCopyAiPrompt')}</span>
                </button>
              </div>


              {/* Card 1.5: URLs do Google Apps Script por Armazém (Pemba, Afungi, Maputo) */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.appsScriptUrlsByWh')}</h3>
                    <p className="text-[11px] text-slate-500">{t('b4a.perWarehouseEndpointIntro')}</p>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                    {t('b4a.multiWarehouse')}</span>
                </div>

                <div className="space-y-3 pt-1">
                  {(['PEMBA', 'AFUNGI', 'MAPUTO'] as const).map((whKey) => {
                    const whNames: Record<string, string> = { PEMBA: 'Pemba', AFUNGI: 'Afungi', MAPUTO: 'Maputo' };
                    const whName = whNames[whKey];
                    const res = warehouseConnResults[whKey];
                    const isTesting = testingWarehouse === whKey;

                    return (
                      <div key={whKey} className="p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-blue-600" />
                            {t('ops.warehouse')} {whName}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleCopyScriptSnippet(whName)}
                              className="px-2.5 py-1 bg-slate-200/70 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded text-[10px] font-bold transition cursor-pointer flex items-center gap-1"
                              title={t('b4a.copyScriptTooltip')}
                            >
                              <Copy className="w-3 h-3" />
                              <span>{t('b4a.copyScript')}</span>
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="url"
                            value={warehouseUrls[whKey] || ''}
                            onChange={(e) => setWarehouseUrls(prev => ({ ...prev, [whKey]: e.target.value }))}
                            placeholder={`https://script.google.com/macros/s/.../exec (${whName})`}
                            disabled={!isAdmin}
                            className="flex-1 text-xs px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-800 dark:text-slate-200 outline-none focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleTestWarehouseConnection(whKey, warehouseUrls[whKey] || '')}
                              disabled={isTesting || !warehouseUrls[whKey]?.trim()}
                              className="px-3 py-1.5 bg-slate-200/80 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${isTesting ? 'animate-spin' : ''}`} />
                              <span>{isTesting ? t('rdaTracking.testing') : t('b4a.test')}</span>
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleSaveSingleWarehouseUrl(whKey, warehouseUrls[whKey] || '')}
                                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 shadow-xs"
                              >
                                <Save className="w-3.5 h-3.5" />
                                <span>{t('ops.savePt')}</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {singleWarehouseSaveMsgs[whKey] && (
                          <div className="p-2 rounded bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 text-[11px] font-medium flex items-center gap-1.5 mt-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{singleWarehouseSaveMsgs[whKey]}</span>
                          </div>
                        )}

                        {(() => {
                          const val = validateAppsScriptUrl(warehouseUrls[whKey] || '');
                          if (!warehouseUrls[whKey]?.trim()) return null;
                          return (
                            <div className={`text-[10px] font-medium flex items-center gap-1 mt-1 ${val.isValid ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                              {val.isValid ? <Check className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                              <span>{val.message}</span>
                            </div>
                          );
                        })()}

                        {res && (
                          <div className={`p-2 rounded text-[11px] font-medium flex items-center gap-1.5 ${
                            res.ok
                              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200'
                              : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200'
                          }`}>
                            {res.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />}
                            <span>{res.message}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isAdmin && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {warehouseSaveMsg ? (
                        <span className="text-xs font-medium text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {warehouseSaveMsg}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">{t('b4a.endpointsSavedSecurely')}</span>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleFormatAllSheetsSaidaDates('ALL')}
                          disabled={isFormattingSheetsDates}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                          title={t('b4a.formatOutDatesTooltip')}
                        >
                          <Calendar className={`w-3.5 h-3.5 ${isFormattingSheetsDates ? 'animate-pulse' : ''}`} />
                          <span>{isFormattingSheetsDates ? t('b4a.formattingDates') : t('b4a.formatOutDatesBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveWarehouseUrls}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{t('b4a.saveWarehouseUrls')}</span>
                        </button>
                      </div>
                    </div>

                    {formatDatesResult && (
                      <div
                        className={`p-2.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 border ${
                          formatDatesResult.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900'
                            : formatDatesResult.type === 'warning'
                            ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900'
                            : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {formatDatesResult.type === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                          )}
                          <span>{formatDatesResult.text}</span>
                        </div>
                        {formatDatesResult.needsScriptUpdate && (
                          <button
                            type="button"
                            onClick={() => handleCopyScriptSnippet('Pemba / Afungi / Maputo')}
                            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded text-[11px] font-bold shrink-0 cursor-pointer"
                          >
                            {t('ops.viewCopyCodeGs')}</button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>


              {/* Card 2: Sync Status Dashboard */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.realtimeSyncStatus')}</h3>
                  <button
                    type="button"
                    onClick={onSync}
                    disabled={isSyncing}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{isSyncing ? t('b4a.syncing') : t('inventory.syncNow')}</span>
                  </button>
                </div>
                <SyncStatusDashboard onTriggerSync={onSync} isSyncing={isSyncing} />
              </div>
            </div>
          )}

          {/* =========================================================================
              2. CONTA & PERFIL
              ========================================================================= */}
          {activeCategory === 'accounts' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <User className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.operatorAccountProfile')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.manageCredsDesc')}</p>
              </div>

              {/* Form de Perfil */}
              <div className="w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 lg:p-6 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="relative group self-start sm:self-auto shrink-0">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-xl overflow-hidden shadow-md">
                      {profileAvatar ? (
                        <img src={profileAvatar} alt={profileNome} className="w-full h-full object-cover" />
                      ) : (
                        profileNome ? profileNome.charAt(0).toUpperCase() : 'P'
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsAvatarCreatorOpen(true)}
                      className="absolute -bottom-1 -right-1 p-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-sm transition cursor-pointer"
                      title={t('modals.createIndustrialAvatar')}
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{profileNome}</h3>
                    <p className="text-xs text-slate-500 truncate">{profileCargo || (profileUser?.funcao === 'ADMIN' ? t('b4a.roleWmAdminFull') : t('b4a.warehouseOperator'))}</p>
                    <button
                      type="button"
                      onClick={() => setIsAvatarCreatorOpen(true)}
                      className="mt-1.5 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{t('modals.industrialAvatarStudio')}</span>
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('b4a.displayName')}</label>
                      <input
                        type="text"
                        value={profileNome}
                        onChange={(e) => setProfileNome(e.target.value)}
                        required
                        className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('b4a.roleFunction')}</label>
                      <input
                        type="text"
                        value={profileCargo}
                        onChange={(e) => setProfileCargo(e.target.value)}
                        placeholder={t('b4a.exRole1')}
                        className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('b4a.newPasswordOpt')}</label>
                      <div className="relative">
                        <input
                          type={showProfilePassword ? "text" : "password"}
                          value={profilePassword}
                          onChange={(e) => setProfilePassword(e.target.value)}
                          placeholder={t('modals.min3Chars')}
                          className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfilePassword(!showProfilePassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showProfilePassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('modals.confirmNewPassword')}</label>
                      <div className="relative">
                        <input
                          type={showProfileConfirmPassword ? "text" : "password"}
                          value={profileConfirmPassword}
                          onChange={(e) => setProfileConfirmPassword(e.target.value)}
                          placeholder={t('b4a.repeatNewPassword')}
                          className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white pr-9"
                        />
                        <button
                          type="button"
                          onClick={() => setShowProfileConfirmPassword(!showProfileConfirmPassword)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                        >
                          {showProfileConfirmPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  {profileFeedback && (
                    <div className={`p-2.5 rounded-lg text-xs font-medium flex items-center gap-2 ${
                      profileFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200'
                    }`}>
                      {profileFeedback.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
                      <span>{profileFeedback.message}</span>
                    </div>
                  )}

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      disabled={isSavingProfile}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingProfile ? t('rdaTracking.saving') : t('rdaTracking.saveChanges')}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* Partilha para Administradores */}
              {isAdmin && (
                <div className="w-full bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.officialAppShare')}</h3>
                      <p className="text-[11px] text-slate-500">{t('b4a.shareAppDesc')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInternalShareModalOpen(true)}
                      className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs shrink-0 w-full sm:w-auto"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>{t('b4a.openSharePanel')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              3. REDE & SINCRONIZAÇÃO
              ========================================================================= */}
          {activeCategory === 'network' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Network className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.networkSync')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.checkNetworkSyncDesc')}</p>
              </div>

              {/* Fila de Sync */}
              {syncQueue && syncQueue.length > 0 && (
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-xs font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      <span>{syncQueue.length} {t('b4a.pendingOfflineOps')}</span>
                    </div>
                    {onProcessQueue && (
                      <button
                        type="button"
                        onClick={onProcessQueue}
                        disabled={isProcessingQueue}
                        className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                      >
                        {isProcessingQueue ? t('b4a.processing') : t('b4a.processQueue')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Log de Erros */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs">
                <WarehouseSyncErrorLogsSection />
              </div>
            </div>
          )}

          {/* =========================================================================
              4. ARMAZENAMENTO & BACKUPS
              ========================================================================= */}
          {activeCategory === 'storage' && (
            <div className="space-y-5 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <HardDriveDownload className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <span>{t('b4a.localDbBackups')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('b4a.backupScheduleIntro')}</p>
              </div>

              {/* Feedback Geral de Backups */}
              {backupMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2.5 border shadow-xs animate-in fade-in ${
                    backupMsg.type === 'success'
                      ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 border-emerald-300 dark:border-emerald-800'
                      : 'bg-rose-50 text-rose-900 dark:bg-rose-950/40 dark:text-rose-200 border-rose-300 dark:border-rose-800'
                  }`}
                >
                  {backupMsg.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  )}
                  <span>{backupMsg.text}</span>
                </div>
              )}

              {/* CARD 1: Frequência de Backups Automáticos da Base Local para o Servidor */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/80 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold shrink-0">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                        {t('b4a.autoBackupFreq')}</h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('b4a.autoSyncLocalDbDesc')}</p>
                    </div>
                  </div>

                  {/* Toggle Ativar / Desativar */}
                  <label className="flex items-center gap-2 cursor-pointer self-start sm:self-auto select-none">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {backupConfig.enabled ? t('dynamic.status.active') : t('b4a.paused')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={backupConfig.enabled}
                      onClick={() => setBackupConfig((prev) => ({ ...prev, enabled: !prev.enabled }))}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        backupConfig.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                          backupConfig.enabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </label>
                </div>

                <form onSubmit={handleSaveBackupConfig} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {/* Seletor de Frequência */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span>{t('b4a.autoBackupInterval')}</span>
                      </label>
                      <select
                        value={backupConfig.intervalHours}
                        onChange={(e) => setBackupConfig((prev) => ({ ...prev, intervalHours: Number(e.target.value) }))}
                        className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                      >
                        <option value={1}>{t('b4a.every1h')}</option>
                        <option value={2}>{t('b4a.every2h')}</option>
                        <option value={4}>{t('b4a.every4h')}</option>
                        <option value={6}>{t('b4a.every6h')}</option>
                        <option value={12}>{t('b4a.every12h')}</option>
                        <option value={24}>{t('b4a.every24h')}</option>
                      </select>
                      <p className="mt-1 text-[10.5px] text-slate-400">
                        {t('b4a.bgBackupNote')}</p>
                    </div>

                    {/* Seletor de Retenção Máxima */}
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                        <Archive className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        <span>{t('b4a.maxServerRetention')}</span>
                      </label>
                      <select
                        value={backupConfig.maxBackups}
                        onChange={(e) => setBackupConfig((prev) => ({ ...prev, maxBackups: Number(e.target.value) }))}
                        className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 outline-none"
                      >
                        <option value={10}>{t('b4a.keepLast10')}</option>
                        <option value={20}>{t('b4a.keepLast20')}</option>
                        <option value={30}>{t('b4a.keepLast30')}</option>
                        <option value={50}>{t('b4a.keepLast50')}</option>
                      </select>
                      <p className="mt-1 text-[10.5px] text-slate-400">
                        {t('b4a.oldBackupsRecycled')}</p>
                    </div>
                  </div>

                  {/* Painel de Estado Informativo */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-slate-50 dark:bg-slate-950/70 rounded-xl border border-slate-200/80 dark:border-slate-800">
                    <div className="space-y-0.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                        {t('b4a.lastLocalBackup')}</span>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {backupConfig.lastRun
                          ? new Date(backupConfig.lastRun).toLocaleString(getActiveLocale())
                          : t('b4a.awaitingFirstRun')}
                      </p>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                        {t('b4a.nextScheduledRun')}</span>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        {!backupConfig.enabled
                          ? t('b4a.paused')
                          : backupConfig.nextRun
                          ? new Date(backupConfig.nextRun).toLocaleString(getActiveLocale())
                          : `Em ${backupConfig.intervalHours}h`}
                      </p>
                    </div>

                    <div className="space-y-0.5">
                      <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                        {t('b4a.dataSourceColon')}</span>
                      <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <HardDrive className="w-3 h-3" />
                        <span>{t('b4a.localBaseToServer')}</span>
                      </p>
                    </div>
                  </div>

                  {/* Feedback de Gravação de Config */}
                  {backupConfigFeedback && (
                    <div
                      className={`p-2.5 rounded-lg text-xs font-medium flex items-center gap-2 ${
                        backupConfigFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      {backupConfigFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span>{backupConfigFeedback.message}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={isSavingBackupConfig}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isSavingBackupConfig ? t('rdaTracking.saving') : t('b4a.saveBackupFreq')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleCreateBackup}
                      disabled={isCreatingBackup}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      title={t('b4a.forceBackupTooltip')}
                    >
                      <Archive className={`w-3.5 h-3.5 ${isCreatingBackup ? 'animate-spin' : ''}`} />
                      <span>{isCreatingBackup ? t('b4a.uploadingLocalDb') : t('b4a.backupLocalNow')}</span>
                    </button>
                  </div>
                </form>
              </div>

              {/* CARD 2: Lista de Backups Disponíveis para Restauro */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide flex items-center gap-2">
                      <Server className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>{t('b4a.availableBackups')}</span>
                      <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-blue-300">
                        {backupStats.totalCount} {backupStats.totalCount === 1 ? t('b4a.copySingular') : t('b4a.copyPlural')}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('b4a.restoreAnyVersionNote')}</p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={loadBackups}
                      disabled={isLoadingBackups}
                      className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
                      title={t('b4a.refreshBackupsList')}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingBackups ? 'animate-spin' : ''}`} />
                      <span>{t('rdaTracking.refresh')}</span>
                    </button>
                  </div>
                </div>

                {/* Barra de Filtros e Pesquisa */}
                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between">
                  {/* Campo de Pesquisa */}
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={backupSearch}
                      onChange={(e) => setBackupSearch(e.target.value)}
                      placeholder={t('b4a.searchDateAuthorFilePh')}
                      className="w-full text-xs pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder-slate-400 outline-none focus:ring-1 focus:ring-blue-500"
                    />
                    {backupSearch && (
                      <button
                        type="button"
                        onClick={() => setBackupSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Filtro por Tipo */}
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setBackupTypeFilter('ALL')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition cursor-pointer ${
                        backupTypeFilter === 'ALL'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      {t('shell.allParen')}{backupStats.totalCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBackupTypeFilter('SCHEDULED')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition cursor-pointer flex items-center gap-1 ${
                        backupTypeFilter === 'SCHEDULED'
                          ? 'bg-emerald-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      <span>{t('b4a.automaticPlural')}</span>
                      <span className="text-[9px] opacity-80">({backupStats.scheduledCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBackupTypeFilter('MANUAL')}
                      className={`px-2.5 py-1 text-[11px] font-bold rounded-md transition cursor-pointer flex items-center gap-1 ${
                        backupTypeFilter === 'MANUAL'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      <span>{t('b4a.manuals')}</span>
                      <span className="text-[9px] opacity-80">({backupStats.manualCount})</span>
                    </button>
                  </div>
                </div>

                {/* Tabela de Backups Disponíveis */}
                {filteredBackups.length > 0 ? (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100/80 dark:bg-slate-900 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px] border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="p-3">{t('b4a.dateAndTime')}</th>
                          <th className="p-3">{t('movements.type')}</th>
                          <th className="p-3">{t('b4a.dbContents')}</th>
                          <th className="p-3">{t('excel.size')}</th>
                          <th className="p-3">{t('b4a.authorDevice')}</th>
                          <th className="p-3 text-right">{t('b4a.restoreActions')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                        {filteredBackups.map((b) => (
                          <tr key={b.id} className="hover:bg-blue-50/40 dark:hover:bg-slate-800/50 transition">
                            {/* Data & Hora */}
                            <td className="p-3 whitespace-nowrap">
                              <div className="flex flex-col">
                                <span className="font-bold text-slate-900 dark:text-white">
                                  {new Date(b.timestamp).toLocaleDateString(getActiveLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' })}
                                </span>
                                <span className="text-[10px] font-mono text-slate-500">
                                  {new Date(b.timestamp).toLocaleTimeString(getActiveLocale())}
                                </span>
                              </div>
                            </td>

                            {/* Tipo (Badge) */}
                            <td className="p-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold uppercase tracking-wider ${
                                  b.type === 'SCHEDULED'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800'
                                    : 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-300/80 dark:border-blue-800'
                                }`}
                              >
                                {b.type === 'SCHEDULED' ? (
                                  <>
                                    <Clock className="w-2.5 h-2.5" />
                                    <span>{t('b4a.automatic')}</span>
                                  </>
                                ) : (
                                  <>
                                    <User className="w-2.5 h-2.5" />
                                    <span>{t('b4a.manual')}</span>
                                  </>
                                )}
                              </span>
                            </td>

                            {/* Conteúdo da Base */}
                            <td className="p-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700">
                                  {b.totalStocks} stocks
                                </span>
                                {b.totalSaidas !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                                    {b.totalSaidas} {t('b4a.outboundsLower')}</span>
                                )}
                                {b.totalEntradas !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-100 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 border border-blue-200 dark:border-blue-800">
                                    {b.totalEntradas} entradas
                                  </span>
                                )}
                                {b.totalRda !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 border border-purple-200 dark:border-purple-800">
                                    {b.totalRda} RDAs
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Tamanho */}
                            <td className="p-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {(b.fileSize / 1024).toFixed(1)} KB
                            </td>

                            {/* Autor & Notas */}
                            <td className="p-3 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs truncate" title={b.notes || b.fileName}>
                              <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{b.author || t('b4a.system')}</div>
                              {b.notes && <div className="text-[10px] text-slate-400 truncate">{b.notes}</div>}
                            </td>

                            {/* Ações */}
                            <td className="p-3 text-right whitespace-nowrap">
                              <div className="flex items-center justify-end gap-1.5">
                                {/* Botão Restaurar */}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => setBackupToRestore(b)}
                                    className="px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 dark:hover:bg-emerald-900/80 border border-emerald-300 dark:border-emerald-700 rounded-lg transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                    title={t('b4a.restoreDbVersion')}
                                  >
                                    <RotateCcw className="w-3 h-3 text-emerald-700 dark:text-emerald-300" />
                                    <span>{t('settings.restore')}</span>
                                  </button>
                                )}

                                {/* Botão Descarregar */}
                                <button
                                  type="button"
                                  onClick={() => backupService.downloadBackup(b.id)}
                                  className="p-1.5 text-slate-600 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                                  title={t('b4a.downloadBackupJson')}
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>

                                {/* Botão Eliminar */}
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteBackup(b)}
                                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition cursor-pointer"
                                    title={t('b4a.deleteBackup')}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 space-y-2">
                    <Archive className="w-8 h-8 text-slate-400 mx-auto" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                      {backupSearch || backupTypeFilter !== 'ALL'
                        ? t('b4a.noBackupsFound')
                        : t('b4a.noBackupsOnServer')}
                    </p>
                    <button
                      type="button"
                      onClick={handleCreateBackup}
                      disabled={isCreatingBackup}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1 shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('b4a.createFirstBackup')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* CARD 3: Limpeza de Cache Local */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                      {t('b4a.deviceCacheCleanup')}</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('b4a.resetBrowserCacheDesc')}</p>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={onClearCache}
                      className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs self-start sm:self-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('b4a.clearLocalCache')}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* MODAL DE CONFIRMAÇÃO DE RESTAURO */}
              {backupToRestore && (
                <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
                  <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-sm">
                        <RotateCcw className="w-5 h-5" />
                        <span>{t('b4a.confirmBackupRestore')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setBackupToRestore(null)}
                        disabled={isRestoring}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-1 rounded-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="space-y-3 text-xs">
                      <p className="text-slate-700 dark:text-slate-300">
                        {t('b4a.confirmRestoreBackupDesc')}</p>

                      <div className="bg-slate-50 dark:bg-slate-950 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('b4a.backupDateColon')}</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {new Date(backupToRestore.timestamp).toLocaleString(getActiveLocale())}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('b4a.typeColon')}</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {backupToRestore.type === 'SCHEDULED' ? t('b4a.automaticScheduled') : t('b4a.manualUser')}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('b4a.stockItemsColon')}</span>
                          <span className="font-bold text-emerald-600">{backupToRestore.totalStocks} itens</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('b4a.movementsColon')}</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            {backupToRestore.totalSaidas || 0} {t('b4a.outboundsMidDot')} {backupToRestore.totalEntradas || 0} {t('b4a.inboundsMidDot')} {backupToRestore.totalRda || 0} RDAs
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">{t('b4a.fileColon')}</span>
                          <span className="font-mono text-[10.5px] text-slate-600 dark:text-slate-400">
                            {backupToRestore.fileName}
                          </span>
                        </div>
                      </div>

                      <div className="p-3 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 rounded-xl border border-amber-200 dark:border-amber-800 flex items-start gap-2">
                        <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <span className="text-[11px] leading-relaxed">
                          <strong>{t('b4a.autoSafeguardColon')}</strong> {t('b4a.backupBeforeRestoreInfo')}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setBackupToRestore(null)}
                        disabled={isRestoring}
                        className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition cursor-pointer"
                      >
                        {t('common.cancel')}</button>
                      <button
                        type="button"
                        onClick={handleConfirmRestore}
                        disabled={isRestoring}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 ${isRestoring ? 'animate-spin' : ''}`} />
                        <span>{isRestoring ? t('b4a.restoring') : t('b4a.confirmAndRestore')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* =========================================================================
              5. PREFERÊNCIAS & CÂMBIO
              ========================================================================= */}
          {activeCategory === 'preferences' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sliders className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.prefsExchange')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.appearanceExchangeDesc')}</p>
              </div>

              {/* Card Idioma da Aplicação */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Globe className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                        {t('settings.languageSectionTitle')}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('settings.languageSectionDesc')}
                      </p>
                    </div>
                  </div>

                  {/* Campo select direto de idioma */}
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="settings-language-select"
                      className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap"
                    >
                      {t('settings.languageSelectLabel')}:
                    </label>
                    <select
                      id="settings-language-select"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as Language)}
                      aria-label={t('settings.languageSectionTitle')}
                      className="text-xs font-bold px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                    >
                      {supportedLanguages.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.flag} {opt.nativeLabel} ({opt.code.toUpperCase()})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Cartões de seleção rápida por idioma */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {supportedLanguages.map((opt) => {
                    const isSelected = language === opt.code;
                    const isDefault = opt.code === DEFAULT_LANGUAGE;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setLanguage(opt.code)}
                        aria-pressed={isSelected}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          isSelected
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 dark:border-blue-500 ring-1 ring-blue-500/30 shadow-2xs'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-lg leading-none shrink-0" aria-hidden="true">
                            {opt.flag}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-xs font-bold truncate ${
                                  isSelected ? 'text-blue-700 dark:text-blue-300' : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {opt.nativeLabel}
                              </span>
                              {isDefault && (
                                <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                  {t('settings.languageDefaultBadge')}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {t(opt.descriptionKey)}
                            </p>
                          </div>
                        </div>

                        {isSelected ? (
                          <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono font-bold text-slate-400 uppercase shrink-0">
                            {opt.code}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>{t('settings.languageSavedNote')}</span>
                </p>
              </div>

              {/* Card Aparência */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.visualAppearance')}</h3>
                  <p className="text-[11px] text-slate-500">{t('b4a.toggleThemeDesc')}</p>
                </div>
                <ThemeToggle variant="pill" />
              </div>

              {/* Card Taxa de Câmbio */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.officialExchangeRateLabel')}</h3>
                  <p className="text-[11px] text-slate-500">{t('b4a.exchangeRateHelp')}</p>
                </div>

                <form onSubmit={handleSaveExchangeRate} className="flex items-center gap-2 max-w-sm">
                  <input
                    type="text"
                    value={exchangeRateInput}
                    onChange={(e) => setExchangeRateInput(e.target.value)}
                    placeholder="73.26"
                    className="flex-1 text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-white font-bold"
                  />
                  <button
                    type="submit"
                    disabled={isSavingCurrency}
                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer shadow-xs"
                  >
                    {isSavingCurrency ? t('rdaTracking.saving') : t('rdaTracking.refresh')}
                  </button>
                </form>

                {currencyFeedback && (
                  <div className={`p-2 rounded text-xs font-medium ${currencyFeedback.type === 'success' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`}>
                    {currencyFeedback.message}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =========================================================================
              6. GESTÃO DE UTILIZADORES (Admin Only)
              ========================================================================= */}
          {activeCategory === 'users' && isAdmin && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.userMgmtAdminOnly')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.operatorsControlDesc')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px]">
                    <tr>
                      <th className="p-3">{t('dynamic.role.operator')}</th>
                      <th className="p-3">Email</th>
                      <th className="p-3">{t('b4a.roleCol')}</th>
                      <th className="p-3">{t('audit.status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {registeredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                        <td className="p-3 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-blue-500 text-white flex items-center justify-center font-bold text-xs">
                            {u.nome.charAt(0)}
                          </div>
                          <span>{u.nome}</span>
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-400 font-mono text-[11px]">{u.email}</td>
                        <td className="p-3">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            u.funcao === 'ADMIN' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                          }`}>
                            {u.funcao}
                          </span>
                        </td>
                        <td className="p-3 text-emerald-600 font-semibold">{t('dynamic.status.active')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* =========================================================================
              7. GESTÃO DE PERMISSÕES (Admin Only)
              ========================================================================= */}
          {activeCategory === 'permissions' && isAdmin && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.rbacTitle')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.rbacSubtitle')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.systemPrivileges')}</h3>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{t('b4a.roleWmAdmin')}</span>
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded font-bold text-[10px]">{t('b4a.fullAccessDesc')}</span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{t('b4a.roleStorekeeperOp')}</span>
                    <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-bold text-[10px]">{t('b4a.wmOpsDesc')}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              8. MUDAR PERFIL - TESTE RBAC (Admin Only)
              ========================================================================= */}
          {activeCategory === 'rbac' && isAdmin && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-blue-600" />
                  <span>{t('topbar.changeRole')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.simRolesRealtimeDesc')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-4">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.activeSimProfile')}</h3>
                  <p className="text-[11px] text-slate-500">{t('b4a.simulateRolesDesc')}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSimulatedRole('ADMIN')}
                    className={`w-full justify-center px-4 py-2.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-2 ${
                      simulatedRole === 'ADMIN' ? 'bg-amber-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    <span>{t('b4a.simAsAdmin')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulatedRole('OPERADOR')}
                    className={`w-full justify-center px-4 py-2.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-2 ${
                      simulatedRole === 'OPERADOR' ? 'bg-blue-600 text-white shadow-xs' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <User className="w-4 h-4 shrink-0" />
                    <span>{t('b4a.simAsOperator')}</span>
                  </button>
                </div>

                <div className="p-3 bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-lg text-xs text-blue-800 dark:text-blue-300">
                  {t('b4a.rbacTestModeActive')} <strong>{simulatedRole}</strong>.
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              HISTÓRICO DE AUDITORIA GLOBAL (Admin Only)
              ========================================================================= */}
          {activeCategory === 'audit' && isAdmin && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileText className="w-5 h-5 text-blue-600" />
                    <span>{t('b4a.globalAuditHistory')}</span>
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.activityLogSubtitle')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAuditLogs(authService.getAuditLogs())}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 self-start sm:self-auto"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('b4a.refreshLogs')}</span>
                </button>
              </div>

              {/* Filtros */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('ops.filterByWarehouse')}</label>
                  <select
                    value={auditWarehouseFilter}
                    onChange={(e) => setAuditWarehouseFilter(e.target.value)}
                    className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                  >
                    <option value="TODOS">{t('b4a.allWarehouses')}</option>
                    <option value="PEMBA">Pemba</option>
                    <option value="AFUNGI">Afungi</option>
                    <option value="MAPUTO">Maputo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('b4a.filterByUser')}</label>
                  <select
                    value={auditUserFilter}
                    onChange={(e) => setAuditUserFilter(e.target.value)}
                    className="w-full text-xs px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                  >
                    <option value="TODOS">{t('users.allUsers')}</option>
                    {registeredUsers.map((u) => (
                      <option key={u.id} value={u.nome}>{u.nome} (@{u.username})</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">{t('b4a.textSearch')}</label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder={t('b4a.searchDetailsActionPh')}
                      className="w-full text-xs pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Tabela de Auditoria */}
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xs">
                <div className="max-h-[60vh] overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px] sticky top-0">
                      <tr>
                        <th className="p-3">{t('rdaTracking.dateTime')}</th>
                        <th className="p-3">{t('banner.user')}</th>
                        <th className="p-3">Papel</th>
                        <th className="p-3">{t('rdaTracking.action')}</th>
                        <th className="p-3">{t('common.details')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredAuditLogs.length > 0 ? (
                        filteredAuditLogs.map((log) => (
                          <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                            <td className="p-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              {log.userName || t('b4a.system')}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                                log.userRole === 'ADMIN' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                              }`}>
                                {log.userRole || t('b4a.operatorCaps')}
                              </span>
                            </td>
                            <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {log.action}
                            </td>
                            <td className="p-3 text-slate-600 dark:text-slate-300 max-w-md">
                              {log.details}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-slate-400 italic">
                            {t('b4a.noAuditRecords')}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =========================================================================
              9. DIAGNÓSTICO & LOGS
              ========================================================================= */}
          {activeCategory === 'diagnostics' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Activity className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.diagnosticsLogs')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.perfMonitorDesc')}</p>
              </div>

              {/* Painel de Diagnóstico em Tempo Real Google Sheets vs Cache Local */}
              <RealtimeSheetsDiagnosticPanel
                database={database}
                onSync={onSync}
                isSyncing={isSyncing}
                onForceResetDatabase={onRestoreDatabase}
              />

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-2xs space-y-3">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide">{t('b4a.generalWarehouseStats')}</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">{t('settings.stockItems')}</div>
                    <div className="text-lg font-mono font-bold text-slate-900 dark:text-white">{database?.stocks?.length || 0}</div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">{t('bottomNav.entrada')}</div>
                    <div className="text-lg font-mono font-bold text-emerald-600">{database?.entradas?.length || 0}</div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">{t('bottomNav.saida')}</div>
                    <div className="text-lg font-mono font-bold text-orange-600">{database?.saidas?.length || 0}</div>
                  </div>
                  <div className="p-3 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 uppercase font-bold">RDAs</div>
                    <div className="text-lg font-mono font-bold text-blue-600">{database?.rda?.length || 0}</div>
                  </div>
                </div>
              </div>


              {/* Secção de Logs de Erros de Sincronização por Armazém */}
              <WarehouseSyncErrorLogsSection />
            </div>
          )}

          {/* =========================================================================
              10. APP UPDATE & SOBRE
              ========================================================================= */}
          {activeCategory === 'about' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Laptop className="w-5 h-5 text-blue-600" />
                  <span>{t('b4a.updateAboutSystem')}</span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t('b4a.versionInfoDesc')}</p>
              </div>

              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold text-xl shadow-md shrink-0">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">RENCO Industrial Pro — App Edition</h3>
                    <p className="text-xs text-slate-500 font-mono truncate">
                      {t('b4a.runningVersionColon')} {runningAppVersion} {t('b4a.licensedRenco')}</p>
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    {hasUpdateAvailable || versionCheckFeedback?.status === 'update_available' ? (
                      <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
                    ) : versionCheckFeedback?.status === 'offline' ? (
                      <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5 sm:mt-0" />
                    ) : (
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {hasUpdateAvailable || versionCheckFeedback?.status === 'update_available'
                          ? t('b4a.newVersionAvailable')
                          : versionCheckFeedback?.status === 'offline'
                            ? t('b4a.errVersionServer')
                            : t('b4a.systemUpToDate')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {versionCheckFeedback?.message ||
                          (lastVersionCheckTime
                            ? `Última verificação às ${lastVersionCheckTime}`
                            : t('b4a.checkUpdatesHint'))}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCheckAppUpdate}
                      disabled={isCheckingAppUpdate || isForcingReload || isApplyingUpdate}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition cursor-pointer shadow-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isCheckingAppUpdate ? 'animate-spin' : ''}`} />
                      <span>{isCheckingAppUpdate ? t('rdaTracking.verifying') : t('b4a.checkUpdates')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleForceAppReload}
                      disabled={isForcingReload || isApplyingUpdate}
                      className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 rounded-lg text-xs font-bold transition cursor-pointer shadow-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RotateCcw className={`w-3.5 h-3.5 ${isForcingReload || isApplyingUpdate ? 'animate-spin' : ''}`} />
                      <span>
                        {hasUpdateAvailable || versionCheckFeedback?.status === 'update_available'
                          ? t('b4a.installUpdate')
                          : t('b4a.clearCacheReload')}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Card de Documentação e Download do Manual do Utilizador em PDF */}
                <div className="p-4 bg-gradient-to-r from-orange-500/10 via-amber-500/5 to-transparent dark:from-orange-950/30 dark:to-slate-900 rounded-xl border border-orange-200 dark:border-orange-900/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="p-2.5 bg-orange-600 text-white rounded-xl shadow-xs shrink-0 mt-0.5 sm:mt-0">
                      <BookOpen className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-2">
                        <span>{t('b4a.userManualOfficialPdf')}</span>
                        <span className="text-[9px] bg-orange-600 text-white font-mono px-2 py-0.5 rounded-full font-bold">{t('b4a.pdfA4')}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {t('b4a.officialManualDesc')}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => generateUserManualPdf()}
                    className="w-full sm:w-auto px-4 py-2 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white rounded-xl text-xs font-extrabold transition cursor-pointer shadow-md flex items-center justify-center gap-2 shrink-0 border border-orange-500"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t('b4a.downloadManualPdf')}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>

      </div>

      {/* Modal de Criação de Avatares Industriais */}
      {isAvatarCreatorOpen && (
        <div className="fixed inset-0 z-50 bg-white dark:bg-slate-900 flex flex-col w-full h-[100dvh] overflow-hidden animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 w-full h-full flex flex-col overflow-hidden">
            <div className="px-4 py-3.5 sm:px-6 lg:px-8 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-900 dark:to-blue-950/20 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate">
                    {t('modals.industrialAvatarStudio')}</h3>
                  <p className="text-[11px] sm:text-xs text-gray-500 dark:text-slate-400 truncate">
                    {t('b4a.departmentsExamples')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAvatarCreatorOpen(false)}
                className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-slate-300 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 lg:p-8 overflow-y-auto flex-1 min-h-0">
              <AvatarCreator
                currentAvatar={profileAvatar}
                userName={profileNome}
                userRole={profileCargo || (profileUser?.funcao === 'ADMIN' ? 'Warehouse Manager' : 'Oficina & Cais')}
                onSelectAvatar={(dataUrl, config) => {
                  setProfileAvatar(dataUrl);
                  setIsAvatarCreatorOpen(false);
                  setProfileFeedback({
                    type: "success",
                    message: config?.name
                      ? `Avatar industrial "${config.name}" aplicado! Clique em Guardar Alterações para salvar no perfil.`
                      : t('b4a.avatarAppliedToast'),
                  });
                }}
                onCancel={() => setIsAvatarCreatorOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal de Partilha da Aplicação */}
      <AdminShareModal
        isOpen={internalShareModalOpen}
        onClose={() => setInternalShareModalOpen(false)}
        userRole={userRole}
        userName={profileNome}
      />

      {/* Modal de Código Apps Script */}
      <AppsScriptCodeModal
        isOpen={isCodeModalOpen}
        onClose={() => setIsCodeModalOpen(false)}
        warehouseName={selectedWarehouseName}
      />

      {/* Modal de Prompt de IA para Criação de Base de Dados */}
      <DatabasePromptModal
        isOpen={isPromptModalOpen}
        onClose={() => setIsPromptModalOpen(false)}
      />
    </div>
  );
};
