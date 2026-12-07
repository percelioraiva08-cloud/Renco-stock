import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  UserPlus,
  Users,
  History,
  Settings2,
  ShieldCheck,
  Power,
  Trash2,
  Edit3,
  Copy,
  Check,
  X,
  Search,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Eye,
  EyeOff,
  ExternalLink,
  Link2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  TrackingAuditLog,
  TrackingConnectionTestResult,
  TrackingManager,
  TrackingScopeOptions,
  TrackingSheetConfigInfo,
} from '../../types/rdaTracking';
import {
  hasTrackingToken,
  rdaTrackingService,
} from '../../services/rdaTrackingService';
import { getOfficialAppsScriptCode } from '../../utils/appsScriptCode';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

interface RdaTrackingAdminViewProps {
  adminUsername: string;
  onOpenTrackingView?: () => void;
}

type AdminSubTab = 'managers' | 'logs' | 'sheets';

interface ManagerFormState {
  id?: string;
  name: string;
  email: string;
  phone: string;
  password: string;
  active: boolean;
  canUpdate: boolean;
  accessMode: 'ALL' | 'CUSTOM';
  allowedRdas: string[];
  allowedProjects: string[];
  allowedRequestors: string[];
}

const EMPTY_FORM: ManagerFormState = {
  name: '',
  email: '',
  phone: '',
  password: '',
  active: true,
  canUpdate: true,
  accessMode: 'ALL',
  allowedRdas: [],
  allowedProjects: [],
  allowedRequestors: [],
};

export const RdaTrackingAdminView: React.FC<RdaTrackingAdminViewProps> = ({
  adminUsername,
  onOpenTrackingView,
}) => {
  const { t } = useLanguage();
  const [tokenReady, setTokenReady] = useState<boolean>(() => hasTrackingToken());
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockShowPass, setUnlockShowPass] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  const [subTab, setSubTab] = useState<AdminSubTab>('managers');
  const [managers, setManagers] = useState<TrackingManager[]>([]);
  const [logs, setLogs] = useState<TrackingAuditLog[]>([]);
  const [scopeOptions, setScopeOptions] = useState<TrackingScopeOptions>({
    source: '',
    sheetName: 'RASTREIO RDA',
    rdas: [],
    projects: [],
    requestors: [],
  });
  const [sheetConfig, setSheetConfig] = useState<TrackingSheetConfigInfo | null>(null);
  const [cfgSheetName, setCfgSheetName] = useState('RASTREIO RDA');
  const [cfgWebAppUrl, setCfgWebAppUrl] = useState('');
  const [savingCfg, setSavingCfg] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connTestResult, setConnTestResult] = useState<TrackingConnectionTestResult | null>(null);

  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  // Add/Edit Modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<ManagerFormState>(EMPTY_FORM);
  const [showFormPass, setShowFormPass] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [scopeTab, setScopeTab] = useState<'rdas' | 'projects' | 'requestors'>('rdas');
  const [scopeSearch, setScopeSearch] = useState('');

  // Delete confirmation modal
  const [pendingDelete, setPendingDelete] = useState<TrackingManager | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Log filters
  const [logSearch, setLogSearch] = useState('');

  const portalUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/rastreio-rda';
    return `${window.location.origin}/rastreio-rda`;
  }, []);

  const showToast = (type: 'success' | 'error', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  const loadAllAdminData = useCallback(async () => {
    if (!hasTrackingToken()) {
      setTokenReady(false);
      return;
    }
    setLoading(true);
    try {
      const [mgrs, auditLogs, opts, cfg] = await Promise.all([
        rdaTrackingService.listManagers(),
        rdaTrackingService.listAuditLogs(300),
        rdaTrackingService.getScopeOptions(false),
        rdaTrackingService.getSheetConfig(),
      ]);
      setManagers(mgrs);
      setLogs(auditLogs);
      setScopeOptions(opts);
      setSheetConfig(cfg);
      setCfgSheetName(cfg.sheetName || 'RASTREIO RDA');
    } catch (err: any) {
      if (err?.status === 401) {
        setTokenReady(false);
        return;
      }
      showToast('error', err?.message || t('rdaTracking.errLoadAdmin'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tokenReady) {
      loadAllAdminData();
    }
  }, [tokenReady, loadAllAdminData]);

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

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setShowFormPass(false);
    setScopeTab('rdas');
    setScopeSearch('');
    setIsFormOpen(true);
  };

  const openEditModal = (mgr: TrackingManager) => {
    setForm({
      id: mgr.id,
      name: mgr.name,
      email: mgr.email,
      phone: mgr.phone,
      password: '',
      active: mgr.active,
      canUpdate: mgr.canUpdate,
      accessMode: mgr.accessMode,
      allowedRdas: [...mgr.allowedRdas],
      allowedProjects: [...mgr.allowedProjects],
      allowedRequestors: [...mgr.allowedRequestors],
    });
    setShowFormPass(false);
    setScopeTab('rdas');
    setScopeSearch('');
    setIsFormOpen(true);
  };

  const toggleScopeItem = (field: 'allowedRdas' | 'allowedProjects' | 'allowedRequestors', value: string) => {
    setForm((prev) => {
      const exists = prev[field].includes(value);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((x) => x !== value) : [...prev[field], value],
      };
    });
  };

  const handleSaveManager = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('error', t('rdaTracking.enterResponsibleName'));
      return;
    }
    if (!form.email.trim() && !form.phone.trim()) {
      showToast('error', t('rdaTracking.enterEmailOrPhone'));
      return;
    }
    if (!form.id && form.password.trim().length < 4) {
      showToast('error', t('rdaTracking.pinMin4Error'));
      return;
    }
    if (form.accessMode === 'CUSTOM' && form.allowedRdas.length === 0 && form.allowedProjects.length === 0 && form.allowedRequestors.length === 0) {
      showToast('error', t('rdaTracking.selectAtLeastOneScope'));
      return;
    }

    setSavingForm(true);
    try {
      if (form.id) {
        const updated = await rdaTrackingService.updateManager(form.id, {
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password.trim() || undefined,
          active: form.active,
          canUpdate: form.canUpdate,
          accessMode: form.accessMode,
          allowedRdas: form.allowedRdas,
          allowedProjects: form.allowedProjects,
          allowedRequestors: form.allowedRequestors,
        });
        setManagers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        showToast('success', t('rdaTracking.responsibleUpdated', { name: updated.name }));
      } else {
        const created = await rdaTrackingService.createManager({
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          password: form.password.trim(),
          active: form.active,
          canUpdate: form.canUpdate,
          accessMode: form.accessMode,
          allowedRdas: form.allowedRdas,
          allowedProjects: form.allowedProjects,
          allowedRequestors: form.allowedRequestors,
        });
        setManagers((prev) => [created, ...prev]);
        showToast('success', t('rdaTracking.responsibleCreated', { name: created.name }));
      }
      setIsFormOpen(false);
    } catch (err: any) {
      showToast('error', err?.message || t('rdaTracking.errSaveResponsible'));
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleActive = async (mgr: TrackingManager) => {
    try {
      const updated = await rdaTrackingService.updateManager(mgr.id, { active: !mgr.active });
      setManagers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      showToast(
        'success',
        updated.active
          ? t('rdaTracking.accessReactivated', { name: updated.name })
          : t('rdaTracking.accessDeactivated', { name: updated.name })
      );
    } catch (err: any) {
      showToast('error', err?.message || t('rdaTracking.errToggleAccess'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await rdaTrackingService.deleteManager(pendingDelete.id);
      setManagers((prev) => prev.filter((m) => m.id !== pendingDelete.id));
      showToast('success', t('rdaTracking.responsibleRemoved', { name: pendingDelete.name }));
      setPendingDelete(null);
    } catch (err: any) {
      showToast('error', err?.message || t('rdaTracking.errRemoveResponsible'));
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyPortalLink = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      showToast('error', t('rdaTracking.errCopyLink'));
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(getOfficialAppsScriptCode('PEMBA'));
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      showToast('error', t('rdaTracking.errCopyScript'));
    }
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    try {
      const res = await rdaTrackingService.testSheetConnection();
      setConnTestResult(res);
      if (res.ok) {
        showToast('success', res.diagnostic);
      }
    } catch (err: any) {
      setConnTestResult({
        ok: false,
        mode: 'LOCAL_SYNC',
        scriptVersion: '',
        rastreioSupported: false,
        sheetName: cfgSheetName || 'RASTREIO RDA',
        rowCount: 0,
        diagnostic: err?.message || 'Erro ao testar ligação.',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveSheetConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const updated = await rdaTrackingService.saveSheetConfig({
        sheetName: cfgSheetName.trim() || 'RASTREIO RDA',
        webappUrl: cfgWebAppUrl.trim() !== '' ? cfgWebAppUrl.trim() : undefined,
      });
      setSheetConfig(updated);
      setCfgWebAppUrl('');
      showToast('success', t('rdaTracking.sheetConfigSaved'));
      await handleTestConnection();
    } catch (err: any) {
      showToast('error', err?.message || t('rdaTracking.errSaveConfig'));
    } finally {
      setSavingCfg(false);
    }
  };

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) =>
      [l.actorName, l.rdaNo, l.poNo, l.fieldName, l.oldValue, l.newValue]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [logs, logSearch]);

  const filteredScopeChoices = useMemo(() => {
    const q = scopeSearch.trim().toLowerCase();
    const list =
      scopeTab === 'rdas'
        ? scopeOptions.rdas
        : scopeTab === 'projects'
          ? scopeOptions.projects
          : scopeOptions.requestors;
    if (!q) return list.slice(0, 120);
    return list.filter((x) => x.toLowerCase().includes(q)).slice(0, 120);
  }, [scopeOptions, scopeTab, scopeSearch]);

  // Admin inline unlock gate
  if (!tokenReady) {
    return (
      <div className="max-w-md mx-auto my-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {t('rdaTracking.manageResponsibles')}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {t('rdaTracking.confirmYourAdminPassPrefix')}<strong className="text-slate-700 dark:text-slate-200">@{adminUsername}</strong>{t('rdaTracking.toManageResponsibles')}</p>
          </div>
        </div>

        {unlockError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{unlockError}</span>
          </div>
        )}

        <form onSubmit={handleAdminUnlock} className="space-y-3">
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={unlockShowPass ? 'text' : 'password'}
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              placeholder={t('rdaTracking.adminPassword')}
              className="w-full pl-9 pr-10 py-2.5 text-sm rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
              required
              autoFocus
            />
            <button
              type="button"
              onClick={() => setUnlockShowPass((v) => !v)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              {unlockShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="submit"
            disabled={isUnlocking}
            className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm transition cursor-pointer disabled:opacity-50"
          >
            {isUnlocking ? t('rdaTracking.authenticating') : t('rdaTracking.accessResponsiblesMgmt')}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Header Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              {t('rdaTracking.manageResponsibles')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('rdaTracking.controlAccessSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyPortalLink}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-500" /> : <Link2 className="w-4 h-4" />}
              <span>{copiedLink ? t('rdaTracking.linkCopied') : t('rdaTracking.copyAccessLink')}</span>
            </button>

            {onOpenTrackingView && (
              <button
                type="button"
                onClick={onOpenTrackingView}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 transition cursor-pointer whitespace-nowrap min-h-[40px]"
              >
                <ExternalLink className="w-4 h-4" />
                <span>{t('rdaTracking.viewTracking')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs transition cursor-pointer whitespace-nowrap min-h-[40px]"
            >
              <UserPlus className="w-4 h-4" />
              <span>{t('rdaTracking.addResponsible')}</span>
            </button>
          </div>
        </div>

        {/* Shareable Portal URL Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 text-xs">
          <div className="min-w-0">
            <span className="text-slate-500 dark:text-slate-400 font-medium">
              {t('rdaTracking.exclusiveLinkLabel')}{' '}
            </span>
            <span className="font-mono font-semibold text-slate-900 dark:text-amber-400 break-all">
              {portalUrl}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
            {t('rdaTracking.noRestAppAccess')}</span>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('managers')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[38px] ${
              subTab === 'managers'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{t('rdaTracking.responsiblesParen')}{managers.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('logs')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[38px] ${
              subTab === 'logs'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <History className="w-4 h-4" />
            <span>{t('rdaTracking.auditHistoryParen')}{logs.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('sheets')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap min-h-[38px] ${
              subTab === 'sheets'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            <span>{t('rdaTracking.googleSheetsConnection')}</span>
          </button>

          <button
            type="button"
            onClick={loadAllAdminData}
            disabled={loading}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            title={t('rdaTracking.reloadData')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{t('rdaTracking.refresh')}</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: MANAGERS LIST */}
      {subTab === 'managers' && (
        <div className="space-y-3">
          {managers.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
              <Users className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.noResponsiblesCreated')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {t('rdaTracking.addResponsiblesDesc')}</p>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{t('rdaTracking.addFirstResponsible')}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {managers.map((mgr) => (
                <div
                  key={mgr.id}
                  className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                    mgr.active
                      ? 'border-slate-200 dark:border-slate-800'
                      : 'border-rose-200 dark:border-rose-900/60 opacity-80'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {mgr.name}
                          </h3>
                          <span
                            className={`text-[11px] font-bold ${
                              mgr.active
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            · {mgr.active ? t('dynamic.status.active') : t('rdaTracking.disabled')}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                          {mgr.email && <span>{mgr.email}</span>}
                          {mgr.email && mgr.phone && <span aria-hidden="true">·</span>}
                          {mgr.phone && <span>{mgr.phone}</span>}
                        </div>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border shrink-0 whitespace-nowrap ${
                          mgr.canUpdate
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {mgr.canUpdate ? t('rdaTracking.viewAndUpdate') : t('rdaTracking.viewOnly')}
                      </span>
                    </div>

                    {/* Scope Summary */}
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 text-xs space-y-1">
                      <div className="font-semibold text-slate-700 dark:text-slate-300">
                        {t('rdaTracking.authorizedRdas')}{' '}
                        <span className="text-slate-900 dark:text-white">
                          {mgr.accessMode === 'ALL' ? t('rdaTracking.allSheetRdas') : t('rdaTracking.customSelection')}
                        </span>
                      </div>
                      {mgr.accessMode === 'CUSTOM' && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                          {mgr.allowedRdas.length > 0 && (
                            <div className="truncate">
                              <strong>{t('rdaTracking.rdaNoParen')}{mgr.allowedRdas.length}):</strong> {mgr.allowedRdas.slice(0, 6).join(', ')}
                              {mgr.allowedRdas.length > 6 ? ` +${mgr.allowedRdas.length - 6}` : ''}
                            </div>
                          )}
                          {mgr.allowedProjects.length > 0 && (
                            <div className="truncate">
                              <strong>{t('rdaTracking.projectsParen')}{mgr.allowedProjects.length}):</strong> {mgr.allowedProjects.join(', ')}
                            </div>
                          )}
                          {mgr.allowedRequestors.length > 0 && (
                            <div className="truncate">
                              <strong>{t('rdaTracking.requestorsParen')}{mgr.allowedRequestors.length}):</strong> {mgr.allowedRequestors.join(', ')}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-400 pt-1 tabular-nums">
                        {t('rdaTracking.lastAccess')}{' '}
                        {mgr.lastLoginAt
                          ? new Date(mgr.lastLoginAt).toLocaleString(getActiveLocale())
                          : t('rdaTracking.notSignedInYet')}
                      </div>
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => handleToggleActive(mgr)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[38px] ${
                        mgr.active
                          ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
                          : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{mgr.active ? t('rdaTracking.disableAccess') : t('rdaTracking.reactivateAccess')}</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(mgr)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer min-h-[38px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{t('common.edit')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(mgr)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer min-h-[38px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{t('rdaTracking.remove')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: AUDIT LOGS */}
      {subTab === 'logs' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.trackingAuditHistory')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('rdaTracking.auditLogDesc')}</p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder={t('rdaTracking.filterAuditPlaceholder')}
                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('rdaTracking.noAuditChangesYet')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">{t('rdaTracking.dateTime')}</th>
                    <th className="py-2.5 px-4">{t('dynamic.role.manager')}</th>
                    <th className="py-2.5 px-4">{t('rdaTracking.rdaNoPo')}</th>
                    <th className="py-2.5 px-4">Campo</th>
                    <th className="py-2.5 px-4">{t('rdaTracking.beforeAfter')}</th>
                    <th className="py-2.5 px-4">{t('rdaTracking.sheetsFile')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        {new Date(log.createdAt).toLocaleString(getActiveLocale())}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{log.actorName}</div>
                        <div className="text-[10px] text-slate-400">
                          {log.actorRole === 'ADMIN' ? t('rdaTracking.administrator') : t('rdaTracking.trackingResponsible')}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        <div className="font-bold text-slate-900 dark:text-white">{log.rdaNo}</div>
                        <div className="text-[10px] text-slate-500">
                          {log.scope === 'ALL_RDA_ITEMS'
                            ? t('rdaTracking.allRdaItems')
                            : log.poNo
                              ? `PO ${log.poNo}`
                              : log.rowNumber
                                ? `Linha #${log.rowNumber}`
                                : t('rdaTracking.singleItem')}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-700 dark:text-slate-200">
                        {log.fieldName}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="text-slate-400 line-through mr-1.5">
                          {log.oldValue || t('rdaTracking.emptyParen')}
                        </span>
                        <span className="text-slate-400 mr-1.5">→</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {log.newValue || t('rdaTracking.emptyParen')}
                        </span>
                      </td>
                      <td className="py-2.5 px-4">
                        <span
                          className={`text-[11px] font-semibold ${
                            log.sheetSynced
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                          title={log.syncNote}
                        >
                          {log.sheetSynced ? t('rdaTracking.synced') : t('rdaTracking.localPendingV31')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: GOOGLE SHEETS CONNECTION */}
      {subTab === 'sheets' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={handleSaveSheetConfig}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-500" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.sheetsBackendConfig')}</h3>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
              <div>
                <strong>{t('rdaTracking.activeMode')}</strong>{' '}
                <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                  {sheetConfig?.mode === 'SERVICE_ACCOUNT'
                    ? t('rdaTracking.googleServiceAccount')
                    : sheetConfig?.mode === 'APPS_SCRIPT'
                      ? t('rdaTracking.appsScriptSecureBackend')
                      : t('rdaTracking.localSyncedDb')}
                </span>
              </div>
              <div>
                <strong>{t('rdaTracking.configuredTab')}</strong> {sheetConfig?.sheetName || 'RASTREIO RDA'}
              </div>
              {sheetConfig?.webappUrlMasked && (
                <div className="text-[11px] text-slate-500 font-mono truncate">
                  {t('rdaTracking.endpointLabel')} {sheetConfig.webappUrlMasked}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('rdaTracking.sheetTabName')}</label>
              <input
                type="text"
                value={cfgSheetName}
                onChange={(e) => setCfgSheetName(e.target.value)}
                placeholder="RASTREIO RDA"
                className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('rdaTracking.dedicatedAppsScriptUrl')}</label>
              <input
                type="url"
                value={cfgWebAppUrl}
                onChange={(e) => setCfgWebAppUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingCfg}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {savingCfg ? t('rdaTracking.saving') : t('rdaTracking.saveConfig')}
              </button>
              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                <span>{testingConn ? t('rdaTracking.testing') : t('rdaTracking.testConnectionNow')}</span>
              </button>
            </div>

            {connTestResult && (
              <div
                className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                  connTestResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                    : 'bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold">
                  {connTestResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>
                    {connTestResult.ok
                      ? t('rdaTracking.directConnConfirmed', { version: connTestResult.scriptVersion || 'v3.1' })
                      : t('rdaTracking.actionNeededSheet', {
                          detected: connTestResult.scriptVersion
                            ? t('rdaTracking.detectedVersion', { version: connTestResult.scriptVersion })
                            : '',
                        })}
                  </span>
                </div>
                <p className="leading-relaxed">{connTestResult.diagnostic}</p>
              </div>
            )}
          </form>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('rdaTracking.directSyncPemba')}</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {t('rdaTracking.worksExclusivelyWithSheet')} <strong>{t('rdaTracking.pembaWarehouseMgmt')}</strong> {t('rdaTracking.finalDestParenPrefix')} <strong>Pemba</strong>{t('rdaTracking.andItsTab')} <strong>RASTREIO RDA</strong>{t('rdaTracking.noNeedInstallOtherSheets')} <strong>{t('rdaTracking.colKMaputo')}</strong>, <strong>{t('rdaTracking.colLItaly')}</strong>, <strong>{t('rdaTracking.colMPemba')}</strong> e <strong>{t('rdaTracking.colOStatus')}</strong> {t('rdaTracking.withoutTouchingFormulas')}</p>
            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 list-decimal pl-4">
              <li>{t('rdaTracking.clickButtonToCopyScript')} <strong>{t('rdaTracking.codeGsPembaTitle')}</strong>.</li>
              <li>Abra <strong>{t('rdaTracking.onlyPembaSheet')}</strong>{t('rdaTracking.goTo')} <strong>{t('rdaTracking.extensionsAppsScript')}</strong>{t('rdaTracking.replaceContentOf')} <code className="font-mono">Code.gs</code> {t('rdaTracking.andSave')}</li>
              <li>{t('rdaTracking.clickOn')} <strong>{t('rdaTracking.deployStepsShort')}</strong>.</li>
            </ol>
            <button
              type="button"
              onClick={handleCopyAppsScript}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-bold text-xs cursor-pointer"
            >
              {copiedScript ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              <span>{copiedScript ? t('rdaTracking.codeGsPembaCopied') : t('rdaTracking.copyCodeGsPembaFull')}</span>
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
              {t('rdaTracking.advancedServiceAccountHint')}<code className="font-mono">GOOGLE_SERVICE_ACCOUNT_JSON</code> + <code className="font-mono">RDA_TRACKING_SPREADSHEET_ID</code>{t('rdaTracking.noCredsExposed')}</p>
          </div>
        </div>
      )}

      {/* ADD / EDIT MANAGER MODAL */}
      {isFormOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setIsFormOpen(false)}
          >
          <div
            className="w-full sm:max-w-2xl max-h-[94dvh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {form.id ? t('rdaTracking.editResponsible') : t('rdaTracking.newResponsible')}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveManager} className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('rdaTracking.fullNameReq')}</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder={t('rdaTracking.namePlaceholder')}
                    required
                    className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                    placeholder="carlos@empresa.com"
                    className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white min-h-[42px]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('rdaTracking.phone')}</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
                    placeholder="+258 84 000 0000"
                    className="w-full px-3 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white min-h-[42px]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {form.id ? t('rdaTracking.newPasswordKeepHint') : t('rdaTracking.passwordOrPinReq')}
                  </label>
                  <div className="relative">
                    <input
                      type={showFormPass ? 'text' : 'password'}
                      value={form.password}
                      onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder={form.id ? t('rdaTracking.leaveEmptyNoChange') : t('rdaTracking.pinPlaceholder')}
                      required={!form.id}
                      minLength={form.id ? undefined : 4}
                      className="w-full pl-3 pr-10 py-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white min-h-[42px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowFormPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      {showFormPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {/* Permission Level & Active Toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('rdaTracking.permissionLevel')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, canUpdate: false }))}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                        !form.canUpdate
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t('rdaTracking.viewOnly')}</button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, canUpdate: true }))}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                        form.canUpdate
                          ? 'bg-amber-500 text-slate-950 border-amber-500'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t('rdaTracking.viewAndUpdate')}</button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    {t('rdaTracking.accountStatus')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, active: true }))}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                        form.active
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t('dynamic.status.active')}</button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, active: false }))}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer min-h-[40px] ${
                        !form.active
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {t('rdaTracking.disabled')}</button>
                  </div>
                </div>
              </div>

              {/* Exact RDA Scope Selection */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {t('rdaTracking.whichRdasCanSee')}</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, accessMode: 'ALL' }))}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      form.accessMode === 'ALL'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 border-slate-900 dark:border-white'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {t('rdaTracking.allRdas')}</button>
                  <button
                    type="button"
                    onClick={() => setForm((p) => ({ ...p, accessMode: 'CUSTOM' }))}
                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      form.accessMode === 'CUSTOM'
                        ? 'bg-amber-500 text-slate-950 border-amber-500'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {t('rdaTracking.selectByRdaProjectRequestor')}</button>
                </div>

                {form.accessMode === 'CUSTOM' && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
                    {/* Scope Category Tabs */}
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setScopeTab('rdas');
                          setScopeSearch('');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                          scopeTab === 'rdas'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {t('rdaTracking.byRdaNoParen')}{form.allowedRdas.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScopeTab('projects');
                          setScopeSearch('');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                          scopeTab === 'projects'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {t('rdaTracking.byProjectParen')}{form.allowedProjects.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setScopeTab('requestors');
                          setScopeSearch('');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap ${
                          scopeTab === 'requestors'
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {t('rdaTracking.byRequestorParen')}{form.allowedRequestors.length})
                      </button>
                    </div>

                    {/* Search inside options */}
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={scopeSearch}
                        onChange={(e) => setScopeSearch(e.target.value)}
                        placeholder={
                          scopeTab === 'rdas'
                            ? t('rdaTracking.searchRdaPlaceholder')
                            : scopeTab === 'projects'
                              ? t('rdaTracking.searchProjectPlaceholder')
                              : t('rdaTracking.searchRequestorPlaceholder')
                        }
                        className="w-full pl-8 pr-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                      />
                    </div>

                    {/* Checkboxes List */}
                    <div className="max-h-44 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5 pr-1">
                      {filteredScopeChoices.length === 0 ? (
                        <div className="col-span-full text-center py-4 text-xs text-slate-400">
                          {t('rdaTracking.noValueFound')}</div>
                      ) : (
                        filteredScopeChoices.map((val) => {
                          const field =
                            scopeTab === 'rdas'
                              ? 'allowedRdas'
                              : scopeTab === 'projects'
                                ? 'allowedProjects'
                                : 'allowedRequestors';
                          const checked = form[field].includes(val);
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => toggleScopeItem(field, val)}
                              className={`text-left px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition cursor-pointer truncate flex items-center gap-1.5 ${
                                checked
                                  ? 'bg-amber-500/20 border-amber-500 text-amber-900 dark:text-amber-200'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 ${
                                  checked
                                    ? 'bg-amber-500 border-amber-500 text-slate-950'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{val}</span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer min-h-[40px]"
                >
                  {t('common.cancel')}</button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50 min-h-[40px]"
                >
                  {savingForm ? t('rdaTracking.saving') : form.id ? t('rdaTracking.saveChanges') : t('rdaTracking.createResponsible')}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* DELETE CONFIRMATION MODAL */}
      {pendingDelete &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setPendingDelete(null)}
          >
            <div
              className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t('rdaTracking.removeResponsibleTitle')}</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('rdaTracking.confirmRemovePrefix')} <strong>{pendingDelete.name}</strong>{t('rdaTracking.removeSessionWarning')}</p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingDelete(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  {t('common.cancel')}</button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  disabled={deleting}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {deleting ? t('rdaTracking.removing') : t('rdaTracking.yesRemove')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
