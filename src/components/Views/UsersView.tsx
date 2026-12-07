import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  UserPlus,
  ShieldCheck,
  Shield,
  Trash2,
  Edit2,
  History,
  Search,
  Filter,
  Download,
  CheckCircle2,
  AlertCircle,
  X,
  Lock,
  User,
  Briefcase,
  Building,
  KeyRound,
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardList,
  LogIn,
  LogOut,
  Sparkles,
  AlertTriangle,
  Radio,
  Activity,
  Smartphone,
  Monitor,
  RefreshCw,
  Clock,
  Eye,
  EyeOff,
  Key,
  Copy,
  FileSpreadsheet,
} from 'lucide-react';
import { AppUser, UserRole, UserStatus, UserActivityLog, ActivityActionType, UserPresence, ArmazemAccess } from '../../types';
import { authService } from '../../services/authService';
import { UserOperationsModal } from './UserOperationsModal';
import { ModalUserDiagnostic } from '../ModalUserDiagnostic';
import { useLanguage } from '../../i18n/LanguageContext';
import { getActiveLocale } from '../../i18n/formatters';

interface UsersViewProps {
  currentUser: AppUser;
  onUserListChange?: () => void;
}

export const UsersView: React.FC<UsersViewProps> = ({ currentUser, onUserListChange }) => {
  const { t } = useLanguage();
  const [activeSubTab, setActiveSubTab] = useState<'users' | 'online' | 'history'>('users');
  const [users, setUsers] = useState<AppUser[]>(() => authService.getUsers());
  const [logs, setLogs] = useState<UserActivityLog[]>(() => authService.getAuditLogs());

  // Presenças em Tempo Real (Quem está Online)
  const [presences, setPresences] = useState<UserPresence[]>([]);
  const [isRefreshingPresences, setIsRefreshingPresences] = useState(false);
  const [selectedUserForModal, setSelectedUserForModal] = useState<AppUser | null>(null);

  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [copiedPasswordId, setCopiedPasswordId] = useState<string | null>(null);

  const togglePasswordVisibility = (userId: string) => {
    setRevealedPasswords((prev) => ({ ...prev, [userId]: !prev[userId] }));
  };

  const handleCopyPassword = (userId: string, pwd: string) => {
    navigator.clipboard.writeText(pwd || "123");
    setCopiedPasswordId(userId);
    setTimeout(() => setCopiedPasswordId(null), 2000);
  };


  // Filtros de Utilizadores
  const [searchUserTerm, setSearchUserTerm] = useState('');
  const [filterRole, setFilterRole] = useState<string>('TODOS');
  const [filterStatus, setFilterStatus] = useState<string>('TODOS');
  const [filterPresence, setFilterPresence] = useState<string>('TODOS');

  // Filtros de Histórico
  const [searchLogTerm, setSearchLogTerm] = useState('');
  const [selectedUserFilter, setSelectedUserFilter] = useState<string>('TODOS');
  const [selectedActionType, setSelectedActionType] = useState<string>('TODOS');

  // Atualização periódica de utilizadores online
  const loadOnlinePresences = async () => {
    try {
      const list = await authService.getOnlinePresences();
      setPresences(list);
    } catch (_) {}
  };

  useEffect(() => {
    loadOnlinePresences();
    const interval = setInterval(loadOnlinePresences, 8000);

    // Ouve atualizações de novos utilizadores criados ou sincronizados em tempo real
    const unsub = authService.subscribeToUserUpdates((freshList) => {
      setUsers(freshList);
    });

    return () => {
      clearInterval(interval);
      unsub();
    };
  }, []);

  const handleManualRefresh = async () => {
    setIsRefreshingPresences(true);
    await loadOnlinePresences();
    refreshData();
    setTimeout(() => setIsRefreshingPresences(false), 400);
  };

  // Modais de Criação, Edição e Diagnóstico
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isDiagnosticModalOpen, setIsDiagnosticModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);

  // Confirmação de Eliminação
  const [userToDelete, setUserToDelete] = useState<AppUser | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form State para Novo / Editar Utilizador
  const [formNome, setFormNome] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formFuncao, setFormFuncao] = useState<UserRole>('OPERADOR');
  const [formCargo, setFormCargo] = useState('');
  const [formDepartamento, setFormDepartamento] = useState('Armazém Pemba');
  const [formArmazemAcesso, setFormArmazemAcesso] = useState<ArmazemAccess>('PEMBA');
  const [formStatus, setFormStatus] = useState<UserStatus>('ATIVO');
  const [formError, setFormError] = useState<string | null>(null);

  // Atualizar dados
  const refreshData = () => {
    setUsers(authService.getUsers());
    setLogs(authService.getAuditLogs());
    if (onUserListChange) onUserListChange();
  };

  const handleOpenCreateModal = () => {
    setEditingUser(null);
    setFormNome('');
    setFormUsername('');
    setFormEmail('');
    setFormPassword('');
    setFormFuncao('OPERADOR');
    setFormCargo('Fiel de Armazém');
    setFormDepartamento('Armazém Pemba');
    setFormArmazemAcesso('PEMBA');
    setFormStatus('ATIVO');
    setFormError(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenEditModal = (user: AppUser) => {
    setEditingUser(user);
    setFormNome(user.nome);
    setFormUsername(user.username);
    setFormEmail(user.email || '');
    setFormPassword(user.password || '');
    setFormFuncao(user.funcao);
    setFormCargo(user.cargo || '');
    setFormDepartamento(user.departamento || 'Armazém Pemba');
    setFormArmazemAcesso(user.armazemAcesso || (user.funcao === 'ADMIN' || user.funcao === 'MANAGER' ? 'AMBOS' : 'PEMBA'));
    setFormStatus(user.status);
    setFormError(null);
    setIsCreateModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formNome.trim()) {
      setFormError(t('b4a.fullNameRequired'));
      return;
    }
    if (!formUsername.trim()) {
      setFormError(t('b4a.usernameRequired'));
      return;
    }

    if (editingUser) {
      // Atualizar conta existente
      const res = await authService.updateUser(
        editingUser.id,
        {
          nome: formNome,
          username: formUsername,
          email: formEmail,
          password: formPassword || '123',
          funcao: formFuncao,
          cargo: formCargo,
          departamento: formDepartamento,
          armazemAcesso: formArmazemAcesso,
          status: formStatus,
        },
        currentUser
      );

      if (!res.success) {
        setFormError(res.error || t('b4a.errUpdateUser'));
        return;
      }

      setFeedback({ type: 'success', message: `Conta de "${formNome}" atualizada com sucesso!` });
    } else {
      // Criar nova conta
      const res = await authService.createUser(
        {
          nome: formNome,
          username: formUsername,
          email: formEmail,
          password: formPassword || '123',
          funcao: formFuncao,
          cargo: formCargo,
          departamento: formDepartamento,
          armazemAcesso: formArmazemAcesso,
          status: formStatus,
        },
        currentUser
      );

      if (!res.success) {
        setFormError(res.error || t('b4a.errCreateUser'));
        return;
      }

      setFeedback({ type: 'success', message: `Nova conta criada para "${formNome}" com autorização ${formFuncao}!` });
    }

    setIsCreateModalOpen(false);
    refreshData();
  };

  const handleDeleteUserConfirm = async () => {
    if (!userToDelete) return;
    const res = await authService.deleteUser(userToDelete.id, currentUser);
    if (res.success) {
      setFeedback({ type: 'success', message: `Utilizador "${userToDelete.nome}" eliminado com sucesso.` });
      setUserToDelete(null);
      refreshData();
    } else {
      setFeedback({ type: 'error', message: res.error || t('b4a.errDeleteUser') });
      setUserToDelete(null);
    }
  };

  const handleViewUserHistory = (userId: string) => {
    const found = users.find((u) => u.id === userId);
    if (found) {
      setSelectedUserForModal(found);
    } else {
      setSelectedUserFilter(userId);
      setActiveSubTab('history');
    }
  };

  const handleExportHistory = () => {
    authService.exportAuditLogsToExcel(logs);
  };

  // Mapeamento de Presenças em Tempo Real
  const presenceMap = useMemo(() => {
    const map = new Map<string, UserPresence>();
    presences.forEach((p) => {
      if (p.userId) map.set(p.userId, p);
      if (p.username) map.set(p.username.toLowerCase(), p);
    });
    return map;
  }, [presences]);

  const onlineUsersList = useMemo(() => {
    return presences.filter((p) => p.status === 'ONLINE' || p.isOnline);
  }, [presences]);

  const onlineCount = onlineUsersList.length;
  const idleCount = useMemo(() => presences.filter((p) => p.status === 'AUSENTE').length, [presences]);

  // Filtragem de Utilizadores
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const matchSearch =
        u.nome.toLowerCase().includes(searchUserTerm.toLowerCase()) ||
        u.username.toLowerCase().includes(searchUserTerm.toLowerCase()) ||
        (u.email && u.email.toLowerCase().includes(searchUserTerm.toLowerCase())) ||
        (u.cargo && u.cargo.toLowerCase().includes(searchUserTerm.toLowerCase()));

      const matchRole = filterRole === 'TODOS' || u.funcao === filterRole;
      const matchStatus = filterStatus === 'TODOS' || u.status === filterStatus;

      const p = presenceMap.get(u.id) || presenceMap.get(u.username.toLowerCase());
      const isOnline = p?.status === 'ONLINE';
      const isIdle = p?.status === 'AUSENTE';

      let matchPresence = true;
      if (filterPresence === 'ONLINE') matchPresence = !!isOnline;
      else if (filterPresence === 'AUSENTE') matchPresence = !!isIdle;
      else if (filterPresence === 'OFFLINE') matchPresence = !isOnline && !isIdle;

      return matchSearch && matchRole && matchStatus && matchPresence;
    });
  }, [users, searchUserTerm, filterRole, filterStatus, filterPresence, presenceMap]);

  // Filtragem de Logs de Auditoria
  const filteredLogs = useMemo(() => {
    return logs.filter((log) => {
      const matchSearch =
        log.details.toLowerCase().includes(searchLogTerm.toLowerCase()) ||
        log.action.toLowerCase().includes(searchLogTerm.toLowerCase()) ||
        log.userName.toLowerCase().includes(searchLogTerm.toLowerCase());

      const matchUser = selectedUserFilter === 'TODOS' || log.userId === selectedUserFilter;
      const matchAction = selectedActionType === 'TODOS' || log.actionType === selectedActionType;

      return matchSearch && matchUser && matchAction;
    });
  }, [logs, searchLogTerm, selectedUserFilter, selectedActionType]);

  // Estatísticas Rápidas
  const totalUsers = users.length;
  const totalAdmins = users.filter((u) => u.funcao === 'ADMIN').length;
  const totalOperators = users.filter((u) => u.funcao === 'OPERADOR' || u.funcao === 'SUPERVISOR').length;
  const totalActive = users.filter((u) => u.status === 'ATIVO').length;

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'ADMIN':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200" title={t('b4a.generalAdminMaxRights')}>
            <ShieldCheck className="w-3 h-3 text-rose-600" />
            {t('b4a.roleAdminCaps')}</span>
        );
      case 'MANAGER':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-purple-100 text-purple-800 border border-purple-200" title={t('b4a.roleWmOps')}>
            <Briefcase className="w-3 h-3 text-purple-600" />
            {t('banner.badgeAdmin')}</span>
        );
      case 'SUPERVISOR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-blue-100 text-blue-800 border border-blue-200">
            <Shield className="w-3 h-3 text-blue-600" />
            {t('b4a.roleSupervisorCaps')}</span>
        );
      case 'OPERADOR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-amber-100 text-amber-800 border border-amber-200">
            <User className="w-3 h-3 text-amber-600" />
            {t('topbar.roleOperator')}</span>
        );
      case 'LEITOR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
            {t('b4a.roleViewerConsult')}</span>
        );
    }
  };

  const getActionIcon = (actionType: ActivityActionType) => {
    switch (actionType) {
      case 'ENTRADA':
        return <ArrowDownLeft className="w-4 h-4 text-emerald-600" />;
      case 'SAIDA':
        return <ArrowUpRight className="w-4 h-4 text-orange-600" />;
      case 'RDA':
        return <ClipboardList className="w-4 h-4 text-blue-600" />;
      case 'LOGIN':
        return <LogIn className="w-4 h-4 text-purple-600" />;
      case 'LOGOUT':
        return <LogOut className="w-4 h-4 text-gray-500" />;
      case 'USER_CREATE':
      case 'USER_UPDATE':
      case 'USER_DELETE':
        return <Users className="w-4 h-4 text-rose-600" />;
      default:
        return <History className="w-4 h-4 text-blue-500" />;
    }
  };

  return (
    <div className="w-full space-y-5">
      {/* Banner de Título & Gestão do Warehouse Manager */}
      <div className="bg-gradient-to-r from-[#0b1120] via-slate-900 to-slate-950 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black tracking-wider uppercase bg-amber-500 text-slate-950">
                {t('banner.badgeAdmin')}</span>
              <span className="text-xs text-slate-400">{t('users.projectPemba')}</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <ShieldCheck className="w-6 h-6 text-amber-500" />
              <span>{t('users.title')}</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
              {t('users.subtitle')}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              id="admin-create-user-btn"
              onClick={handleOpenCreateModal}
              className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-amber-500/20 transition flex items-center gap-2 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>{t('users.createUser')}</span>
            </button>

            <button
              onClick={() => setIsDiagnosticModalOpen(true)}
              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-amber-400 font-bold text-xs rounded-xl border border-amber-500/30 hover:border-amber-500/60 transition flex items-center gap-1.5 cursor-pointer shadow-sm"
              title={t('b4a.viewExportDiagLog')}
            >
              <Activity className="w-4 h-4 text-amber-400 animate-pulse" />
              <span>{t('b4a.accountDiagnostics')}</span>
            </button>

            <button
              onClick={handleExportHistory}
              className="px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
              title={t('users.exportLogs')}
            >
              <Download className="w-4 h-4 text-amber-400" />
              <span>{t('users.exportLogs')}</span>
            </button>
          </div>
        </div>

        {/* Separador de Navegação (SubTabs) */}
        <div className="flex items-center gap-2 sm:gap-3 mt-5 pt-4 border-t border-slate-800 text-xs font-bold flex-wrap">
          <button
            onClick={() => setActiveSubTab('users')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-2 cursor-pointer ${
              activeSubTab === 'users'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{t('users.tabUsers')}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                activeSubTab === 'users' ? 'bg-slate-950 text-amber-400' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {totalUsers}
            </span>
          </button>

          <button
            onClick={() => setActiveSubTab('online')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-2 cursor-pointer ${
              activeSubTab === 'online'
                ? 'bg-emerald-500 text-slate-950 shadow-md font-black'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <span className="relative flex h-2.5 w-2.5">
              {onlineCount > 0 && (
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              )}
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
            </span>
            <span>{t('users.tabOnline')}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                activeSubTab === 'online' ? 'bg-slate-950 text-emerald-400' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {onlineCount}
            </span>
          </button>

          <button
            onClick={() => setActiveSubTab('history')}
            className={`px-4 py-2 rounded-xl transition flex items-center gap-2 cursor-pointer ${
              activeSubTab === 'history'
                ? 'bg-amber-500 text-slate-950 shadow-md font-black'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/80'
            }`}
          >
            <History className="w-4 h-4" />
            <span>{t('b4a.auditMonitorTitle')}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                activeSubTab === 'history' ? 'bg-slate-950 text-amber-400' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {logs.length}
            </span>
          </button>
        </div>
      </div>

      {/* Alerta de Feedback */}
      {feedback && (
        <div
          className={`p-4 rounded-xl text-xs font-bold flex items-center justify-between gap-3 animate-in fade-in ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button onClick={() => setFeedback(null)} className="text-gray-400 hover:text-gray-600 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================
          SUBTAB 1: CONTAS DE UTILIZADORES
      ======================================================== */}
      {activeSubTab === 'users' && (
        <div className="space-y-4">
          {/* Métricas dos Utilizadores */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-gray-500 block">{t('b4a.totalAccounts')}</span>
              <span className="text-xl sm:text-2xl font-black text-gray-900">{totalUsers}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-rose-600 block">{t('b4a.warehouseManagers')}</span>
              <span className="text-xl sm:text-2xl font-black text-rose-700">{totalAdmins}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-amber-600 block">{t('b4a.storekeepersSup')}</span>
              <span className="text-xl sm:text-2xl font-black text-amber-700">{totalOperators}</span>
            </div>
            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-emerald-600 block">{t('b4a.activeAccounts')}</span>
              <span className="text-xl sm:text-2xl font-black text-emerald-700">{totalActive}</span>
            </div>
          </div>

          {/* Filtros e Pesquisa de Contas */}
          <div className="bg-white rounded-2xl p-4 border border-gray-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={searchUserTerm}
                onChange={(e) => setSearchUserTerm(e.target.value)}
                placeholder={t('b4a.searchUserPh')}
                className="w-full pl-9 pr-4 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white transition"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 text-xs">
                <Filter className="w-3.5 h-3.5 text-gray-400" />
                <span className="text-gray-500 text-[11px] font-medium">{t('b4a.levelColon')}</span>
                <select
                  value={filterRole}
                  onChange={(e) => setFilterRole(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-medium focus:outline-hidden"
                >
                  <option value="TODOS">{t('users.allLevels')}</option>
                  <option value="ADMIN">{t('b4a.roleAdminFull')}</option>
                  <option value="MANAGER">{t('b4a.roleWmManager')}</option>
                  <option value="SUPERVISOR">{t('b4a.supervisor')}</option>
                  <option value="OPERADOR">{t('topbar.roleOperatorLabel')}</option>
                  <option value="LEITOR">{t('shell.viewer')}</option>
                </select>
              </div>

              <div className="flex items-center gap-1 text-xs">
                <span className="text-gray-500 text-[11px] font-medium">{t('b4a.statusColon')}</span>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-medium focus:outline-hidden"
                >
                  <option value="TODOS">{t('users.allStates')}</option>
                  <option value="ATIVO">{t('b4a.activePlural')}</option>
                  <option value="INATIVO">{t('b4a.inactivePlural')}</option>
                </select>
              </div>

              <div className="flex items-center gap-1 text-xs">
                <span className="text-gray-500 text-[11px] font-medium">{t('b4a.presenceColon')}</span>
                <select
                  value={filterPresence}
                  onChange={(e) => setFilterPresence(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg text-gray-700 font-medium focus:outline-hidden font-bold"
                >
                  <option value="TODOS">{t('b4a.allPresences')}</option>
                  <option value="ONLINE">{t('b4a.emojiOnlineNowOpen')}{onlineCount})</option>
                  <option value="AUSENTE">{t('b4a.emojiAwayOpen')}{idleCount})</option>
                  <option value="OFFLINE">{t('b4a.emojiOffline')}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Tabela de Utilizadores */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">{t('b4a.userAndName')}</th>
                    <th className="py-3 px-4">{t('b4a.livePresence')}</th>
                    <th className="py-3 px-4">{t('b4a.authLevel')}</th>
                    <th className="py-3 px-4">{t('b4a.roleDept')}</th>
                    <th className="py-3 px-4">{t('audit.status')}</th>
                    <th className="py-3 px-4">{t('b4a.adminPasswordLabel')}</th>
                    <th className="py-3 px-4">{t('users.lastLogin')}</th>
                    <th className="py-3 px-4 text-right">{t('users.controlActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-gray-400">
                        {t('b4a.noUsersFound')}</td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const isMe = u.id === currentUser.id;
                      const presence = presenceMap.get(u.id) || presenceMap.get(u.username.toLowerCase());
                      const isOnline = presence?.status === 'ONLINE';
                      const isIdle = presence?.status === 'AUSENTE';

                      return (
                        <tr key={u.id} className="hover:bg-gray-50/60 transition">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <div className="relative shrink-0">
                                <div className="w-9 h-9 rounded-xl bg-slate-900 text-amber-400 font-black flex items-center justify-center text-xs shadow-xs overflow-hidden">
                                  {u.avatar ? (
                                    <img src={u.avatar} alt={u.nome} className="w-full h-full object-cover" />
                                  ) : (
                                    u.nome.slice(0, 2).toUpperCase()
                                  )}
                                </div>
                                {isOnline ? (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 border-2 border-white rounded-full animate-pulse" />
                                ) : isIdle ? (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-amber-400 border-2 border-white rounded-full" />
                                ) : (
                                  <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-gray-300 border-2 border-white rounded-full" />
                                )}
                              </div>
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <p className="font-bold text-gray-900 text-xs sm:text-sm">{u.nome}</p>
                                  {isMe && (
                                    <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                      {t('b4a.you')}</span>
                                  )}
                                </div>
                                <p className="text-[11px] text-gray-500 font-mono">@{u.username}</p>
                                {u.email && <p className="text-[10px] text-gray-400 truncate max-w-xs">{u.email}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            {isOnline ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                  {t('b4a.onlineNow')}</span>
                                <p className="text-[10px] text-gray-400 font-medium flex items-center gap-1">
                                  {presence?.device?.includes('Telemóvel') ? (
                                    <Smartphone className="w-3 h-3 text-amber-500" />
                                  ) : (
                                    <Monitor className="w-3 h-3 text-blue-500" />
                                  )}
                                  <span>{presence?.device || t('b4a.activeDevice')}</span>
                                </p>
                              </div>
                            ) : isIdle ? (
                              <div className="space-y-0.5">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                                  {t('b4a.away')}</span>
                                <p className="text-[10px] text-gray-400">{t('b4a.minutesAgo')}</p>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-400">
                                <span className="w-2 h-2 rounded-full bg-gray-300" />
                                {t('b4a.disconnected')}</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">{getRoleBadge(u.funcao)}</td>
                          <td className="py-3.5 px-4">
                            <p className="font-medium text-gray-800">{u.cargo || t('ops.unspecifiedMasc')}</p>
                            <p className="text-[10px] text-gray-400">{u.departamento || t('nav.dashboard')}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            {u.status === 'ATIVO' ? (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                {t('dynamic.status.active')}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
                                <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                                {t('ops.lockedMasc')}</span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-gray-500 text-[11px]">
                            {u.lastLogin ? new Date(u.lastLogin).toLocaleString(getActiveLocale()) : t('b4a.neverAccessed')}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Ver Todas as Operações deste Utilizador */}
                              <button
                                onClick={() => setSelectedUserForModal(u)}
                                className="px-2.5 py-1 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition cursor-pointer flex items-center gap-1 text-[11px] font-bold border border-blue-200"
                                title={`Ver todas as operações detalhadas de ${u.nome}`}
                              >
                                <History className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">{t('b4a.viewOperations')}</span>
                              </button>

                              {/* Editar Conta */}
                              <button
                                onClick={() => handleOpenEditModal(u)}
                                className="p-1.5 text-amber-600 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                                title={t('b4a.editAccountData')}
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>

                              {/* Eliminar Conta */}
                              <button
                                onClick={() => setUserToDelete(u)}
                                disabled={isMe}
                                className={`p-1.5 rounded-lg transition cursor-pointer ${
                                  isMe
                                    ? 'text-gray-300 cursor-not-allowed'
                                    : 'text-rose-600 hover:bg-rose-50'
                                }`}
                                title={isMe ? t('b4a.cannotDeleteOwnAccount') : t('b4a.deleteAccount')}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          SUBTAB 2: QUEM ESTÁ ONLINE AGORA (MONITORIZAÇÃO EM DIRETO)
      ======================================================== */}
      {activeSubTab === 'online' && (
        <div className="space-y-4">
          {/* Barra de Controlo & Estatísticas da Presença */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-gray-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-bold relative shrink-0">
                <Radio className="w-6 h-6 animate-pulse" />
                <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white animate-ping" />
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-black text-gray-900 flex items-center gap-2">
                  <span>{t('b4a.realtimeActiveUsers')}</span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                    {t('b4a.liveSignal')}</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  {t('b4a.livePresenceDesc')}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start md:self-auto shrink-0">
              <button
                onClick={handleManualRefresh}
                disabled={isRefreshingPresences}
                className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title={t('b4a.refreshUsersNow')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingPresences ? 'animate-spin text-amber-600' : 'text-gray-600'}`} />
                <span>{t('users.updateNow')}</span>
              </button>
            </div>
          </div>

          {/* Cartões Rápidos de Métricas de Presença */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-gradient-to-br from-emerald-50 to-emerald-100/50 p-4 rounded-2xl border border-emerald-200 shadow-xs">
              <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                {t('b4a.onlineNow')}</span>
              <span className="text-2xl sm:text-3xl font-black text-emerald-900 mt-1 block">{onlineCount}</span>
              <span className="text-[11px] text-emerald-700 font-medium mt-0.5 block">{t('b4a.usingAppNow')}</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-gray-500 tracking-wider flex items-center gap-1">
                <Smartphone className="w-3.5 h-3.5 text-amber-500" /> {t('b4a.onMobile')}</span>
              <span className="text-2xl sm:text-3xl font-black text-gray-900 mt-1 block">
                {presences.filter((p) => p.isOnline && p.device?.includes('Telemóvel')).length}
              </span>
              <span className="text-[11px] text-gray-400 font-medium mt-0.5 block">{t('b4a.fieldStorekeepers')}</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-gray-500 tracking-wider flex items-center gap-1">
                <Monitor className="w-3.5 h-3.5 text-blue-500" /> {t('b4a.onComputer')}</span>
              <span className="text-2xl sm:text-3xl font-black text-gray-900 mt-1 block">
                {presences.filter((p) => p.isOnline && !p.device?.includes('Telemóvel')).length}
              </span>
              <span className="text-[11px] text-gray-400 font-medium mt-0.5 block">{t('b4a.fixedWorkstation')}</span>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-xs">
              <span className="text-[10px] font-bold uppercase text-amber-600 tracking-wider flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-amber-500" /> {t('b4a.pausedAway')}</span>
              <span className="text-2xl sm:text-3xl font-black text-amber-700 mt-1 block">{idleCount}</span>
              <span className="text-[11px] text-gray-400 font-medium mt-0.5 block">{t('b4a.noSignal1to5m')}</span>
            </div>
          </div>

          {/* Grelha de Utilizadores Monitorizados */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-gray-500">
                {t('b4a.monitoredUsersOpen')}{presences.length})
              </h4>
              <span className="text-[11px] text-gray-400">
                {t('b4a.clickUserForOps')}</span>
            </div>

            {presences.length === 0 ? (
              <div className="bg-white rounded-2xl p-8 text-center border border-gray-200 shadow-xs">
                <div className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                  <Activity className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-gray-700">{t('b4a.startingPresence')}</h4>
                <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                  {t('b4a.livePresenceEmptyDesc')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {presences.map((p) => {
                  const isOnline = p.status === 'ONLINE';
                  const isIdle = p.status === 'AUSENTE';
                  const matchedUser = users.find((u) => u.id === p.userId || u.username.toLowerCase() === p.username.toLowerCase());
                  const userStats = authService.getUserOperationStats(p.userId, p.username);

                  return (
                    <div
                      key={p.userId || p.username}
                      className={`bg-white rounded-2xl p-4 border transition-all duration-200 shadow-xs flex flex-col justify-between ${
                        isOnline
                          ? 'border-emerald-300 ring-2 ring-emerald-500/20 shadow-emerald-500/5'
                          : isIdle
                          ? 'border-amber-200'
                          : 'border-gray-200 opacity-80'
                      }`}
                    >
                      {/* Topo do Card */}
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3">
                            <div className="relative shrink-0">
                              <div className="w-11 h-11 rounded-2xl bg-slate-900 text-amber-400 font-black flex items-center justify-center text-sm shadow-xs">
                                {p.nome.slice(0, 2).toUpperCase()}
                              </div>
                              {isOnline ? (
                                <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-emerald-500 border-2 border-white rounded-full animate-pulse" />
                              ) : isIdle ? (
                                <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-amber-400 border-2 border-white rounded-full" />
                              ) : (
                                <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-slate-400 border-2 border-white rounded-full" />
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <p className="font-bold text-gray-900 text-xs sm:text-sm truncate">{p.nome}</p>
                                {p.userId === currentUser.id && (
                                  <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[9px] font-bold">
                                    {t('b4a.you')}</span>
                                )}
                              </div>
                              <p className="text-[11px] text-gray-500 font-mono">@{p.username}</p>
                            </div>
                          </div>

                          <div className="shrink-0">{getRoleBadge(p.funcao)}</div>
                        </div>

                        {/* Status de Presença e Dispositivo */}
                        <div className="mt-3.5 pt-3 border-t border-gray-100 space-y-2 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-gray-400 font-medium">{t('b4a.currentStatusColon')}</span>
                            {isOnline ? (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                {t('b4a.onlineNow')}</span>
                            ) : isIdle ? (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                {t('b4a.awayPaused')}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md">
                                <span className="w-2 h-2 rounded-full bg-gray-400" />
                                {t('b4a.disconnected')}</span>
                            )}
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-gray-400 font-medium">{t('b4a.deviceColon')}</span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-800">
                              {p.device?.includes('Telemóvel') ? (
                                <Smartphone className="w-3.5 h-3.5 text-amber-500" />
                              ) : (
                                <Monitor className="w-3.5 h-3.5 text-blue-500" />
                              )}
                              {p.device || t('b4a.computer')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-gray-400 font-medium">{t('b4a.locationScreenColon')}</span>
                            <span className="text-[11px] font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded truncate max-w-[170px]">
                              {p.currentView || t('b4a.dashboard')}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-gray-400">
                            <span>{t('b4a.lastSignalColon')}</span>
                            <span className="font-mono text-gray-600">
                              {new Date(p.lastSeen).toLocaleTimeString(getActiveLocale())}
                            </span>
                          </div>
                        </div>

                        {/* Resumo de Operações Realizadas por este Utilizador */}
                        <div className="mt-3 pt-2.5 border-t border-gray-100 grid grid-cols-4 gap-1 text-center text-[10px]">
                          <div className="bg-gray-50 p-1.5 rounded-lg border border-gray-100">
                            <span className="text-gray-400 block font-bold">Total</span>
                            <span className="font-black text-gray-900 text-xs">{userStats.total}</span>
                          </div>
                          <div className="bg-emerald-50 p-1.5 rounded-lg border border-emerald-100">
                            <span className="text-emerald-700 block font-bold">{t('bottomNav.entrada')}</span>
                            <span className="font-black text-emerald-800 text-xs">{userStats.entradas}</span>
                          </div>
                          <div className="bg-orange-50 p-1.5 rounded-lg border border-orange-100">
                            <span className="text-orange-700 block font-bold">{t('bottomNav.saida')}</span>
                            <span className="font-black text-orange-800 text-xs">{userStats.saidas}</span>
                          </div>
                          <div className="bg-blue-50 p-1.5 rounded-lg border border-blue-100">
                            <span className="text-blue-700 block font-bold">RDAs</span>
                            <span className="font-black text-blue-800 text-xs">{userStats.rda}</span>
                          </div>
                        </div>
                      </div>

                      {/* Botão de Ação: Ver Todo o Histórico */}
                      <button
                        onClick={() => {
                          const targetUser = matchedUser || {
                            id: p.userId,
                            username: p.username,
                            nome: p.nome,
                            funcao: p.funcao,
                            cargo: p.cargo,
                            departamento: p.departamento,
                            status: 'ATIVO',
                            createdAt: p.lastSeen,
                          };
                          setSelectedUserForModal(targetUser);
                        }}
                        className="mt-3.5 w-full py-2 px-3 bg-slate-900 hover:bg-slate-800 text-amber-400 font-bold text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>{t('b4a.viewOpsHistoryOpen')}{userStats.total})</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================
          SUBTAB 3: MONITORIZAÇÃO DO HISTÓRICO (AUDITORIA)
      ======================================================== */}
      {activeSubTab === 'history' && (
        <div className="space-y-4">
          {/* Resumo Rápido de Atividades por Utilizador */}
          <div className="bg-white rounded-2xl p-4 border border-gray-200 shadow-xs space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-1">
              <span className="text-xs font-black uppercase tracking-wider text-gray-500">
                {t('b4a.userOpsSummary')}</span>
              <span className="text-[11px] text-gray-400">
                {t('b4a.clickUserForDetailedOps')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {users.map((u) => {
                const stats = authService.getUserOperationStats(u.id, u.username);
                const presence = presenceMap.get(u.id) || presenceMap.get(u.username.toLowerCase());
                const isOnline = presence?.status === 'ONLINE';

                return (
                  <div
                    key={u.id}
                    onClick={() => setSelectedUserForModal(u)}
                    className="p-3 rounded-xl border bg-gray-50/80 hover:bg-amber-50/60 hover:border-amber-300 transition flex flex-col justify-between cursor-pointer group"
                    title={`Ver todas as ${stats.total} operações de ${u.nome}`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-2">
                      <div className="flex items-center gap-1.5 truncate">
                        {isOnline ? (
                          <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 animate-pulse" />
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-gray-300 shrink-0" />
                        )}
                        <span className="font-bold text-gray-900 text-xs truncate group-hover:text-amber-900">
                          {u.nome}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-gray-500 font-bold bg-white px-1.5 py-0.5 rounded border border-gray-200 shrink-0">
                        {stats.total} ops
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-gray-500 pt-1 border-t border-gray-200/60">
                      <span>{t('b4a.inShortColon')} <strong className="text-emerald-700">{stats.entradas}</strong></span>
                      <span>{t('b4a.outShortColon')} <strong className="text-orange-700">{stats.saidas}</strong></span>
                      <span>RDA: <strong className="text-blue-700">{stats.rda}</strong></span>
                      <span className="text-amber-600 font-bold group-hover:underline">{t('b4a.viewArrow')}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Barra de Filtro de Histórico */}
          <div className="bg-white rounded-2xl p-4 border border-gray-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={searchLogTerm}
                onChange={(e) => setSearchLogTerm(e.target.value)}
                placeholder={t('b4a.searchActivityLogsPh')}
                className="w-full pl-9 pr-4 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white transition"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Filtro por Utilizador */}
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-gray-500 text-[11px] font-bold">{t('b4a.byUserColon')}</span>
                <select
                  value={selectedUserFilter}
                  onChange={(e) => setSelectedUserFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg text-gray-800 font-medium focus:outline-hidden max-w-[180px]"
                >
                  <option value="TODOS">{t('users.allUsers')}</option>
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.nome} ({u.username})
                    </option>
                  ))}
                </select>
              </div>

              {/* Filtro por Tipo de Ação */}
              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-gray-500 text-[11px] font-bold">{t('b4a.operationColon')}</span>
                <select
                  value={selectedActionType}
                  onChange={(e) => setSelectedActionType(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-gray-50 border border-gray-200 rounded-lg text-gray-800 font-medium focus:outline-hidden"
                >
                  <option value="TODOS">{t('userModal.allOperations')}</option>
                  <option value="ENTRADA">{t('userModal.entries')}</option>
                  <option value="SAIDA">{t('userModal.outputs')}</option>
                  <option value="RDA">{t('search.rdaRequests')}</option>
                  <option value="LOGIN">{t('userModal.logins')}</option>
                  <option value="USER_CREATE">{t('b4a.accountCreation')}</option>
                  <option value="USER_UPDATE">{t('b4a.accountChanges')}</option>
                  <option value="USER_DELETE">{t('b4a.accountDeletion')}</option>
                  <option value="EXCEL_IMPORT">{t('excel.title')}</option>
                </select>
              </div>

              {selectedUserFilter !== 'TODOS' && (
                <button
                  onClick={() => setSelectedUserFilter('TODOS')}
                  className="px-2 py-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline cursor-pointer"
                >
                  {t('b4a.clearUserFilter')}</button>
              )}
            </div>
          </div>

          {/* Timeline / Lista de Histórico */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-gray-900">
                  {t('b4a.chronoActionLog')}</h4>
                <p className="text-[11px] text-gray-500">
                  {t('common.showing')} {filteredLogs.length} {t('common.of')} {logs.length} {t('b4a.savedRecords')}</p>
              </div>

              <span className="text-[11px] font-bold text-gray-500 bg-gray-100 px-2.5 py-1 rounded-lg">
                {t('b4a.realtimeAudit')}</span>
            </div>

            <div className="divide-y divide-gray-100 max-h-[600px] overflow-y-auto">
              {filteredLogs.length === 0 ? (
                <div className="p-8 text-center text-gray-400 text-xs">
                  {t('b4a.noActivityRecords')}</div>
              ) : (
                filteredLogs.map((log) => (
                  <div key={log.id} className="p-4 hover:bg-gray-50/70 transition flex items-start gap-3.5">
                    <div className="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                      {getActionIcon(log.actionType)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-gray-900 text-xs">{log.userName}</span>
                          {getRoleBadge(log.userRole)}
                          <span className="text-[10px] font-bold text-gray-400">•</span>
                          <span className="text-[11px] font-bold text-gray-700">{log.action}</span>
                        </div>
                        <span className="text-[10px] font-mono text-gray-400 shrink-0">
                          {new Date(log.timestamp).toLocaleString(getActiveLocale())}
                        </span>
                      </div>

                      <p className="text-xs text-gray-600 mt-1 leading-relaxed bg-gray-50/80 p-2.5 rounded-xl border border-gray-100">
                        {log.details}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: CRIAR OU EDITAR UTILIZADOR
      ======================================================== */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex flex-col w-full h-[100dvh] bg-white dark:bg-slate-900 overflow-hidden animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 w-full h-full p-4 sm:p-6 lg:p-8 space-y-5 overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
                  {editingUser ? <Edit2 className="w-5 h-5" /> : <UserPlus className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-900">
                    {editingUser ? t('b4a.editUserAccount') : t('b4a.createNewUserAccount')}
                  </h3>
                  <p className="text-xs text-gray-500">{t('users.permissionsDesc')}</p>
                </div>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveUser} className="space-y-4">
              {/* Nome Completo */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  {t('rdaTracking.fullNameReq')}</label>
                <input
                  type="text"
                  value={formNome}
                  onChange={(e) => setFormNome(e.target.value)}
                  placeholder={t('b4a.exUserName')}
                  className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
                  required
                />
              </div>

              {/* Nome de Utilizador (Login) & Palavra-passe */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    {t('b4a.usernameLoginReq')}</label>
                  <input
                    type="text"
                    value={formUsername}
                    onChange={(e) => setFormUsername(e.target.value)}
                    placeholder={t('b4a.exUsername')}
                    className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white font-mono"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    {t('shell.passwordPin')}</label>
                  <input
                    type="text"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    placeholder={t('b4a.leaveBlank123')}
                    className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
                  />
                </div>
              </div>

              {/* Email (Opcional) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  {t('b4a.corpEmailOptional')}</label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder={t('b4a.exEmail')}
                  className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
                />
              </div>

              {/* Opção explícita de Administrador de Sistema (Admin: Sim / Não) */}
              <div className="bg-amber-50/70 border border-amber-200 p-3.5 rounded-2xl space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label className="block text-xs font-black text-slate-900 uppercase tracking-wider">
                      {t('b4a.sysAdminPrivilegesQ')}</label>
                    <p className="text-[10px] text-slate-600 mt-0.5">
                      {t('b4a.adminPrivilegeHelp')}</p>
                  </div>
                  <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shrink-0">
                    <button
                      type="button"
                      onClick={() => setFormFuncao('ADMIN')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                        formFuncao === 'ADMIN'
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {t('b4a.yesAdmin')}</button>
                    <button
                      type="button"
                      onClick={() => {
                        if (formFuncao === 'ADMIN') setFormFuncao('MANAGER');
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                        formFuncao !== 'ADMIN'
                          ? 'bg-slate-800 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {t('b4a.noNonAdmin')}</button>
                  </div>
                </div>
              </div>

              {/* Nível de Autorização (RBAC) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  {t('b4a.authLevelPerms')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormFuncao('ADMIN')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      formFuncao === 'ADMIN'
                        ? 'border-rose-500 bg-rose-50/80 text-rose-900 ring-2 ring-rose-500/20'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <ShieldCheck className="w-4 h-4 text-rose-600" />
                      <span>{t('b4a.roleSysAdminCaps')}</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t('b4a.adminFullControlDesc')}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormFuncao('MANAGER')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      formFuncao === 'MANAGER'
                        ? 'border-purple-500 bg-purple-50/80 text-purple-900 ring-2 ring-purple-500/20'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Briefcase className="w-4 h-4 text-purple-600" />
                      <span>{t('b4a.roleWmCaps')}</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t('b4a.wmNoAdminDesc')}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormFuncao('SUPERVISOR')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      formFuncao === 'SUPERVISOR'
                        ? 'border-blue-500 bg-blue-50/80 text-blue-900 ring-2 ring-blue-500/20'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Shield className="w-4 h-4 text-blue-600" />
                      <span>{t('b4a.roleOpsSupervisorCaps')}</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t('b4a.supervisorRoleDesc')}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormFuncao('OPERADOR')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      formFuncao === 'OPERADOR'
                        ? 'border-amber-500 bg-amber-50/80 text-amber-900 ring-2 ring-amber-500/20'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <User className="w-4 h-4 text-amber-600" />
                      <span>{t('b4a.roleStorekeeperCaps')}</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t('b4a.storekeeperRoleDesc')}</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setFormFuncao('LEITOR')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer col-span-1 sm:col-span-2 ${
                      formFuncao === 'LEITOR'
                        ? 'border-emerald-500 bg-emerald-50/80 text-emerald-900 ring-2 ring-emerald-500/20'
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      <Eye className="w-4 h-4 text-emerald-600" />
                      <span>{t('b4a.roleViewerCaps')}</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-1">
                      {t('b4a.viewerRoleDesc')}</p>
                  </button>
                </div>
              </div>

              {/* Cargo e Departamento */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    {t('b4a.profRoleFunction')}</label>
                  <input
                    type="text"
                    value={formCargo}
                    onChange={(e) => setFormCargo(e.target.value)}
                    placeholder={t('b4a.exRole2')}
                    className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
                  />
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    <span className="text-[10px] text-gray-400 font-medium">{t('b4a.shortcutsColon')}</span>
                    <button
                      type="button"
                      onClick={() => setFormCargo('Warehouse Manager')}
                      className="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[10px] font-bold rounded-md transition cursor-pointer"
                    >
                      {t('topbar.roleAdminLabel')}</button>
                    <button
                      type="button"
                      onClick={() => setFormCargo('Assistant Warehouse Manager')}
                      className="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[10px] font-bold rounded-md transition cursor-pointer"
                    >
                      {t('b4a.assistantWm')}</button>
                    <button
                      type="button"
                      onClick={() => setFormCargo('Storekeeper / Fiel de Armazém')}
                      className="px-2 py-0.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-[10px] font-bold rounded-md transition cursor-pointer"
                    >
                      {t('b4a.storekeeperPt')}</button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                    {t('b4a.department')}</label>
                  <input
                    type="text"
                    value={formDepartamento}
                    onChange={(e) => setFormDepartamento(e.target.value)}
                    placeholder={t('b4a.exPembaWarehouse')}
                    className="w-full px-3.5 py-2.5 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
                  />
                </div>
              </div>

              {/* Acesso ao Armazém / Unidade Operacional (Atribuição RBAC) */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                  {t('b4a.warehouseAccessLabel')}</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormArmazemAcesso('PEMBA')}
                    className={`p-2.5 rounded-xl border text-center transition cursor-pointer font-bold text-xs ${
                      formArmazemAcesso === 'PEMBA'
                        ? 'border-blue-500 bg-blue-50 text-blue-900 ring-2 ring-blue-500/20'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    🏛️ PEMBA
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormArmazemAcesso('AFUNGI')}
                    className={`p-2.5 rounded-xl border text-center transition cursor-pointer font-bold text-xs ${
                      formArmazemAcesso === 'AFUNGI'
                        ? 'border-purple-500 bg-purple-50 text-purple-900 ring-2 ring-purple-500/20'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    🌊 AFUNGI
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormArmazemAcesso('MAPUTO')}
                    className={`p-2.5 rounded-xl border text-center transition cursor-pointer font-bold text-xs ${
                      formArmazemAcesso === 'MAPUTO'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 ring-2 ring-emerald-500/20'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    🏙️ MAPUTO
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormArmazemAcesso('AMBOS')}
                    className={`p-2.5 rounded-xl border text-center transition cursor-pointer font-bold text-xs ${
                      formArmazemAcesso === 'AMBOS' || formArmazemAcesso === 'TODOS'
                        ? 'border-amber-500 bg-amber-50 text-amber-900 ring-2 ring-amber-500/20'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    {t('b4a.emojiAllGlobal')}</button>
                </div>
              </div>

              {/* Estado da Conta */}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
                  {t('rdaTracking.accountStatus')}</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="ATIVO"
                      checked={formStatus === 'ATIVO'}
                      onChange={() => setFormStatus('ATIVO')}
                      className="text-amber-500 focus:ring-amber-500"
                    />
                    <span className="text-xs font-medium text-emerald-800">{t('b4a.activeAllowLogin')}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="INATIVO"
                      checked={formStatus === 'INATIVO'}
                      onChange={() => setFormStatus('INATIVO')}
                      className="text-amber-500 focus:ring-amber-500"
                    />
                    <span className="text-xs font-medium text-rose-700">{t('b4a.blockedPreventAccess')}</span>
                  </label>
                </div>
              </div>

              {/* Botões do Modal */}
              <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition cursor-pointer"
                >
                  {t('common.cancel')}</button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  {editingUser ? t('b4a.saveChanges') : t('b4a.createAccount')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: CONFIRMAR ELIMINAÇÃO DE UTILIZADOR
      ======================================================== */}
      {userToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-gray-100 space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div>
              <h3 className="text-base font-black text-gray-900">{t('users.deleteModalTitle')}</h3>
              <p className="text-xs text-gray-600 mt-1">
                {t('b4a.confirmDeleteAccountPrefix')} <strong>"{userToDelete.nome}"</strong> (
                {userToDelete.username}{t('b4a.cannotBeUndoneSuffix')}</p>
            </div>

            <div className="p-3 bg-rose-50 rounded-xl text-left border border-rose-100 text-[11px] text-rose-800">
              {t('b4a.userAuditPreservedNote')}</div>

            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUserToDelete(null)}
                className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-100 rounded-xl transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                onClick={handleDeleteUserConfirm}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
              >
                {t('b4a.yesDeleteAccount')}</button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================
          MODAL: HISTÓRICO COMPLETO DE OPERAÇÕES DO UTILIZADOR
      ======================================================== */}
      {selectedUserForModal && (
        <UserOperationsModal
          user={selectedUserForModal}
          presence={
            presenceMap.get(selectedUserForModal.id) ||
            presenceMap.get(selectedUserForModal.username.toLowerCase())
          }
          allLogs={logs}
          onClose={() => setSelectedUserForModal(null)}
        />
      )}

      {/* ========================================================
          MODAL: DIAGNÓSTICO DE PERSISTÊNCIA E LOGS DE UTILIZADORES
      ======================================================== */}
      <ModalUserDiagnostic
        isOpen={isDiagnosticModalOpen}
        onClose={() => setIsDiagnosticModalOpen(false)}
      />
    </div>
  );
};
