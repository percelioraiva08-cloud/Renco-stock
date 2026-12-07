import React, { useState, useMemo } from 'react';
import {
  X,
  History,
  ArrowDownLeft,
  ArrowUpRight,
  ClipboardList,
  LogIn,
  LogOut,
  Users,
  Search,
  Filter,
  Download,
  Calendar,
  Clock,
  Smartphone,
  Monitor,
  ShieldCheck,
  Shield,
  User as UserIcon,
  CheckCircle2,
  FileSpreadsheet,
} from 'lucide-react';
import { AppUser, UserActivityLog, ActivityActionType, UserPresence, UserRole } from '../../types';
import { authService } from '../../services/authService';
import { useLanguage } from '../../i18n/LanguageContext';

interface UserOperationsModalProps {
  user: AppUser;
  presence?: UserPresence;
  allLogs: UserActivityLog[];
  onClose: () => void;
}

export const UserOperationsModal: React.FC<UserOperationsModalProps> = ({
  user,
  presence,
  allLogs,
  onClose,
}) => {
  const { t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedActionType, setSelectedActionType] = useState<string>('TODOS');

  // Filtrar logs apenas deste utilizador
  const userLogs = useMemo(() => {
    return allLogs.filter(
      (l) =>
        l.userId === user.id ||
        (user.username && l.userName.toLowerCase().includes(user.username.toLowerCase()))
    );
  }, [allLogs, user]);

  // Estatísticas de operações deste utilizador
  const stats = useMemo(() => {
    let entradas = 0;
    let saidas = 0;
    let rda = 0;
    let logins = 0;
    let gestao = 0;
    let imports = 0;

    userLogs.forEach((l) => {
      switch (l.actionType) {
        case 'ENTRADA':
          entradas++;
          break;
        case 'SAIDA':
          saidas++;
          break;
        case 'RDA':
          rda++;
          break;
        case 'LOGIN':
          logins++;
          break;
        case 'USER_CREATE':
        case 'USER_UPDATE':
        case 'USER_DELETE':
          gestao++;
          break;
        case 'EXCEL_IMPORT':
          imports++;
          break;
      }
    });

    return {
      total: userLogs.length,
      entradas,
      saidas,
      rda,
      logins,
      gestao,
      imports,
    };
  }, [userLogs]);

  // Filtrar pela busca e tipo de ação selecionado
  const filteredLogs = useMemo(() => {
    return userLogs.filter((log) => {
      const matchSearch =
        log.details.toLowerCase().includes(searchTerm.toLowerCase()) ||
        log.action.toLowerCase().includes(searchTerm.toLowerCase());
      const matchAction = selectedActionType === 'TODOS' || log.actionType === selectedActionType;
      return matchSearch && matchAction;
    });
  }, [userLogs, searchTerm, selectedActionType]);

  const handleExportExcel = () => {
    authService.exportUserAuditLogsToExcel(user, userLogs);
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

  const getRoleBadge = (role: UserRole) => {
    switch (role) {
      case 'ADMIN':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-rose-100 text-rose-800 border border-rose-200">
            <ShieldCheck className="w-3 h-3 text-rose-600" />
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
            <UserIcon className="w-3 h-3 text-amber-600" />
            {t('topbar.roleOperator')}</span>
        );
      case 'LEITOR':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
            {t('b4a.roleViewerConsult')}</span>
        );
    }
  };

  const isOnline = presence?.status === 'ONLINE';
  const isIdle = presence?.status === 'AUSENTE';

  return (
    <div className="fixed inset-0 z-50 flex flex-col w-full h-[100dvh] bg-white dark:bg-slate-900 overflow-hidden animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full flex flex-col overflow-hidden">
        {/* Cabeçalho do Perfil do Utilizador */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-950 text-white p-4 sm:p-6 lg:px-8 relative shrink-0">
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pr-8">
            <div className="flex items-center gap-3.5">
              <div className="relative">
                <div className="w-14 h-14 rounded-2xl bg-amber-500 text-slate-950 font-black text-lg flex items-center justify-center shadow-lg">
                  {user.nome.slice(0, 2).toUpperCase()}
                </div>
                {isOnline ? (
                  <span
                    className="absolute -bottom-1 -right-1 w-4 h-4 bg-emerald-500 border-2 border-slate-900 rounded-full animate-pulse"
                    title={t('b4b.onlineNowLower')}
                  />
                ) : isIdle ? (
                  <span
                    className="absolute -bottom-1 -right-1 w-4 h-4 bg-amber-400 border-2 border-slate-900 rounded-full"
                    title={t('b4a.away')}
                  />
                ) : (
                  <span
                    className="absolute -bottom-1 -right-1 w-4 h-4 bg-slate-500 border-2 border-slate-900 rounded-full"
                    title={t('b4a.disconnected')}
                  />
                )}
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg sm:text-xl font-black text-white">{user.nome}</h3>
                  {getRoleBadge(user.funcao)}
                  {isOnline && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                      {t('topbar.online').toUpperCase()}
                    </span>
                  )}
                  {isIdle && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      {t('status.pending').toUpperCase()}
                    </span>
                  )}
                  {!isOnline && !isIdle && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-400 border border-slate-700">
                      {t('topbar.offline').toUpperCase()}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-300 mt-1 flex-wrap font-medium">
                  <span className="text-amber-400 font-mono font-bold">@{user.username}</span>
                  <span>•</span>
                  <span>{user.cargo || t('b4a.storekeeperPt')}</span>
                  <span>•</span>
                  <span>{user.departamento || t('nav.dashboard')}</span>
                  {presence?.device && (
                    <>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1 text-slate-200">
                        {presence.device.includes('Telemóvel') ? (
                          <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Monitor className="w-3.5 h-3.5 text-blue-400" />
                        )}
                        {presence.device}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleExportExcel}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                title={t('userModal.export')}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{t('userModal.export')}</span>
              </button>
            </div>
          </div>

          {/* Cards de Métricas do Utilizador */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-4 pt-4 border-t border-slate-800 text-xs">
            <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60">
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">{t('reports.totalMovements')}</p>
              <p className="text-base font-black text-white mt-0.5">{stats.total}</p>
            </div>
            <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60">
              <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <ArrowDownLeft className="w-3 h-3" /> {t('table.input')}
              </p>
              <p className="text-base font-black text-emerald-400 mt-0.5">{stats.entradas}</p>
            </div>
            <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60">
              <p className="text-[10px] text-orange-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <ArrowUpRight className="w-3 h-3" /> {t('table.output')}
              </p>
              <p className="text-base font-black text-orange-400 mt-0.5">{stats.saidas}</p>
            </div>
            <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60">
              <p className="text-[10px] text-blue-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <ClipboardList className="w-3 h-3" /> {t('nav.rda')}
              </p>
              <p className="text-base font-black text-blue-400 mt-0.5">{stats.rda}</p>
            </div>
            <div className="bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60 col-span-2 sm:col-span-1">
              <p className="text-[10px] text-purple-400 font-bold uppercase tracking-wider flex items-center gap-1">
                <LogIn className="w-3 h-3" /> {t('userModal.logins')}
              </p>
              <p className="text-base font-black text-purple-300 mt-0.5">{stats.logins}</p>
            </div>
          </div>
        </div>

        {/* Filtros de Pesquisa nos Registos do Utilizador */}
        <div className="p-4 bg-gray-50 border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('userModal.searchPlaceholder')}
              className="w-full pl-9 pr-4 py-2 text-xs bg-white border border-gray-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-amber-500"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-bold text-gray-500">{t('common.filter')}:</span>
            <select
              value={selectedActionType}
              onChange={(e) => setSelectedActionType(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-xl font-medium text-gray-700 focus:outline-hidden"
            >
              <option value="TODOS">{t('userModal.allOperations')} ({userLogs.length})</option>
              <option value="ENTRADA">{t('table.input')} ({stats.entradas})</option>
              <option value="SAIDA">{t('table.output')} ({stats.saidas})</option>
              <option value="RDA">{t('nav.rda')} ({stats.rda})</option>
              <option value="LOGIN">{t('userModal.logins')} ({stats.logins})</option>
              {stats.gestao > 0 && <option value="USER_CREATE">{t('userModal.adminActions')} ({stats.gestao})</option>}
              {stats.imports > 0 && <option value="EXCEL_IMPORT">{t('excel.title')} ({stats.imports})</option>}
            </select>
          </div>
        </div>

        {/* Timeline Cronológica das Operações */}
        <div className="flex-1 overflow-y-auto p-4 divide-y divide-gray-100 space-y-3">
          {filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-gray-400 text-xs">
              {userLogs.length === 0
                ? t('userModal.noRecords')
                : t('userModal.noRecords')}
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div key={log.id} className="pt-3 first:pt-0 flex items-start gap-3 hover:bg-gray-50/80 p-2.5 rounded-2xl transition">
                <div className="w-8 h-8 rounded-xl bg-gray-100 flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                  {getActionIcon(log.actionType)}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-gray-900">{log.action}</span>
                      <span className="px-2 py-0.2 rounded text-[10px] font-black bg-gray-100 text-gray-700">
                        {log.actionType}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-gray-400 shrink-0">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-xs text-gray-600 mt-1.5 leading-relaxed bg-gray-50 p-2.5 rounded-xl border border-gray-100 font-sans">
                    {log.details}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Rodapé da Modal */}
        <div className="p-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-between text-xs shrink-0">
          <span className="text-gray-500 font-medium">
            {t('common.showing')} <strong>{filteredLogs.length}</strong> {t('common.of')} <strong>{userLogs.length}</strong> {t('recent.title')}
          </span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition cursor-pointer"
          >
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
};
