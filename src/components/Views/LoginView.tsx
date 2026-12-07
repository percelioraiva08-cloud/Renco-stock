import React, { useState, useRef, useEffect } from 'react';
import {
  Lock,
  User,
  ShieldCheck,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  UserCheck,
  Search,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Radar,
} from 'lucide-react';
import { RencoLogo } from '../RencoLogo';
import { authService } from '../../services/authService';
import { rdaTrackingService } from '../../services/rdaTrackingService';
import { AppUser } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { LanguageSelector } from '../LanguageSelector';

interface LoginViewProps {
  onLoginSuccess: (user: AppUser) => void;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  onOpenRdaTrackingPortal?: () => void;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  maintenanceMode = false,
  maintenanceMessage,
  onOpenRdaTrackingPortal,
}) => {
  const { t } = useLanguage();
  
  const [allUsers, setAllUsers] = useState<AppUser[]>([]);
  const [isUsersLoading, setIsUsersLoading] = useState(true);

  const [selectedUser, setSelectedUser] = useState<AppUser | null>(null);
  const [username, setUsername] = useState<string>('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const rememberMe = true; // Sempre ativo em background, sem exibir checkbox
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  
  // Toggle for user dropdown list
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  // Carrega os utilizadores com sincronização imediata com o servidor e escuta em tempo real
  useEffect(() => {
    const updateUsersList = (freshList?: AppUser[]) => {
      try {
        const source = freshList || authService.getUsers();
        const users = source.filter((u) => u.status !== 'INATIVO');
        setAllUsers(users);
        if (users.length > 0) {
          const lastUser = authService.getLastUsername();
          setSelectedUser((prev) => {
            if (prev && users.some((u) => u.id === prev.id || u.username === prev.username)) {
              return prev;
            }
            const matchLast = lastUser ? users.find((u) => u.username.toLowerCase() === lastUser.toLowerCase()) : null;
            const nonMaster = users.find((u) => u.username !== 'admin' && u.username !== 'praiva');
            const target = matchLast || nonMaster || users[0];
            setUsername(target.username);
            return target;
          });
        }
      } catch (err) {
        console.warn('Erro ao carregar utilizadores:', err);
      } finally {
        setIsUsersLoading(false);
      }
    };

    // 1. Carrega de imediato do armazenamento local
    updateUsersList();

    // 2. Busca do servidor de imediato
    authService.syncUsersWithServer().then((fresh) => {
      if (fresh && fresh.length > 0) updateUsersList(fresh);
    }).catch(() => {});

    // 3. Ouve atualizações de novos utilizadores criados
    const unsub = authService.subscribeToUserUpdates((fresh) => {
      updateUsersList(fresh);
    });

    return () => unsub();
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredUsers = allUsers.filter((u) => {
    const isSearchActive = searchQuery.trim().length > 0;
    // Administrador visível apenas se houver pesquisa explícita ou se for o próprio
    if (u.funcao === 'ADMIN' && !isSearchActive) return false;

    return (
      (u.nome && u.nome.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.username && u.username.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (u.funcao && u.funcao.toLowerCase().includes(searchQuery.toLowerCase()))
    );
  });

  // Foco automático imediato no campo de palavra-passe para facilitar o acesso rápido
  useEffect(() => {
    if (!isUsersLoading) {
      const timer = setTimeout(() => {
        passwordInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [isUsersLoading, selectedUser]);

  const handleSelectUser = (u: AppUser) => {
    setSelectedUser(u);
    setUsername(u.username);
    setPassword('');
    setErrorMessage(null);
    setIsDropdownOpen(false);
    setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 50);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const targetUser = username.trim() || selectedUser?.username;
    if (!targetUser) {
      setErrorMessage(t('login.errorUsername'));
      return;
    }
    if (!password) {
      setErrorMessage(t('login.errorPassword'));
      return;
    }

    setIsLoading(true);
    setTimeout(() => {
      const result = authService.login(targetUser, password, rememberMe);
      setIsLoading(false);

      if (result.success && result.user) {
        if (maintenanceMode && result.user.funcao !== 'ADMIN') {
          setErrorMessage(
            maintenanceMessage && maintenanceMessage.trim() !== ''
              ? maintenanceMessage
              : t('shell.maintenanceMessage')
          );
          return;
        }
        if (result.user.funcao === 'ADMIN') {
          void rdaTrackingService.loginAdmin(result.user.username, password).catch(() => {});
        }
        onLoginSuccess(result.user);
      } else {
        setErrorMessage(result.error || t('login.invalidCredentials'));
      }
    }, 200);
  };

  const getRoleBadge = (funcao: string) => {
    switch (funcao) {
      case 'ADMIN':
        return { label: 'Admin', bg: 'bg-amber-500/15 text-amber-300 border-amber-500/40' };
      case 'MANAGER':
        return { label: 'Manager', bg: 'bg-blue-500/15 text-blue-300 border-blue-500/40' };
      case 'SUPERVISOR':
        return { label: t('b4a.supervisor'), bg: 'bg-orange-500/15 text-orange-300 border-orange-500/40' };
      case 'OPERADOR':
        return { label: t('topbar.roleOperatorLabel'), bg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' };
      case 'LEITOR':
        return { label: t('shell.viewer'), bg: 'bg-purple-500/15 text-purple-300 border-purple-300' };
      default:
        return { label: funcao, bg: 'bg-slate-500/15 text-slate-300 border-slate-500/40' };
    }
  };

  const currentBadge = selectedUser ? getRoleBadge(selectedUser.funcao) : { label: t('banner.user'), bg: 'bg-slate-500/15 text-slate-300' };

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-br from-slate-950 via-[#0d1527] to-slate-900 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-8 select-none relative overflow-x-hidden">
      {/* Floating Language Selector at top-right */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
        <LanguageSelector variant="compact" />
      </div>

      {/* Elementos visuais de fundo subtis */}
      <div className="absolute top-1/4 -left-32 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md lg:max-w-lg relative z-10">
        {/* Cabeçalho da Marca */}
        <div className="text-center mb-5">
          <div className="relative inline-flex items-center justify-center mb-3">
            <div className="absolute -inset-2 rounded-[30px] bg-gradient-to-tr from-amber-500/30 via-orange-500/20 to-amber-300/25 blur-xl opacity-80 pointer-events-none" />
            <div className="relative inline-flex items-center justify-center p-1.5 rounded-[26px] bg-gradient-to-b from-amber-400/30 via-white/10 to-orange-500/15 border border-amber-400/35 shadow-2xl shadow-amber-500/20 backdrop-blur-md">
              <RencoLogo
                size="2xl"
                circle={false}
                className="border-amber-400/40 shadow-inner"
              />
            </div>
          </div>
          <div className="flex flex-col items-center justify-center">
            <h1 className="text-xl sm:text-2xl font-black tracking-wider text-white leading-tight">
              RENCO
            </h1>
            <span className="text-xs sm:text-sm font-extrabold tracking-widest text-amber-500 uppercase -mt-0.5">
              {t('shell.mozambiqueUpper')}</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1 font-medium">
            {t('login.subtitle')} • <span className="text-amber-400 font-bold">WORKSHOP</span>
          </p>
        </div>

        {/* Caixa de Autenticação (Mais compacta) */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-4 sm:p-5 shadow-2xl backdrop-blur-xl space-y-3.5">
          <div className="border-b border-slate-800 pb-2.5 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-bold text-white flex items-center gap-1.5 uppercase tracking-wide">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-500" />
                <span>{t('login.accessTitle')}</span>
              </h2>
            </div>
          </div>

          {/* Alerta de Erro */}
          {errorMessage && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-start gap-1.5 animate-in fade-in">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Estado de Carregamento com Spinner Suave */}
          {isUsersLoading ? (
            <div className="py-8 flex flex-col items-center justify-center space-y-2.5 animate-in fade-in">
              <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-[11px] font-medium text-slate-400">{t('shell.loadingProfiles')}</p>
            </div>
          ) : (
            <>
              {/* Seletor Super Compacto de Utilizador com Dropdown Ocultável */}
              <div className="space-y-1 relative" ref={dropdownRef}>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                  <span>{t('banner.user')}</span>
                  <span className="text-[9px] text-amber-400 font-normal">{t('shell.switchProfile')}</span>
                </label>

                {/* Cartão Super Compacto Clicável */}
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                  className="w-full py-2 px-2.5 bg-slate-950/90 border border-slate-700/80 hover:border-amber-500/60 rounded-xl text-left transition flex items-center justify-between gap-2 cursor-pointer shadow-xs group"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-amber-500 text-slate-950 font-black text-[10px] flex items-center justify-center shrink-0 shadow-xs">
                      {selectedUser?.nome ? selectedUser.nome.slice(0, 2).toUpperCase() : 'RC'}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate group-hover:text-amber-400 transition">
                        {selectedUser?.nome || username || t('shell.selectDots')}
                      </div>
                      <div className="text-[9px] text-slate-400 truncate">
                        @{selectedUser?.username || username || 'user'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className={`text-[8px] px-1.5 py-0.5 rounded font-semibold border ${currentBadge.bg}`}>
                      {currentBadge.label}
                    </span>
                    {isDropdownOpen ? (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                    )}
                  </div>
                </button>

                {/* Menu Dropdown Ocultável com Teclado/Pesquisa */}
                {isDropdownOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-slate-950 border border-slate-700 rounded-2xl shadow-2xl z-50 p-2 space-y-1.5 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150">
                    {/* Campo de Pesquisa Compacto */}
                    <div className="relative px-0.5 pt-0.5">
                      <Search className="absolute left-3 top-3 w-3 h-3 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={t('shell.searchUserPlaceholder')}
                        className="w-full pl-8 pr-2.5 py-1.5 bg-slate-900 border border-slate-700 rounded-xl text-[11px] text-white placeholder-slate-500 focus:outline-hidden focus:ring-1 focus:ring-amber-500"
                        autoFocus
                      />
                    </div>

                    {/* Lista de Utilizadores Compacta */}
                    <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                      {filteredUsers.length === 0 ? (
                        <div className="p-2.5 text-center text-[11px] text-slate-500">
                          {t('shell.noUserFound')}</div>
                      ) : (
                        filteredUsers.map((u) => {
                          const isCurrent = selectedUser?.username === u.username;
                          const badge = getRoleBadge(u.funcao);
                          return (
                            <button
                              key={u.id || u.username}
                              type="button"
                              onClick={() => handleSelectUser(u)}
                              className={`w-full text-left p-2 rounded-xl border transition cursor-pointer flex items-center justify-between gap-2 ${
                                isCurrent
                                  ? 'bg-amber-500/20 border-amber-500/80 text-white'
                                  : 'bg-slate-900/40 border-slate-800/60 hover:bg-slate-800/80 text-slate-300'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-6 h-6 rounded-md bg-slate-800 text-slate-200 font-bold text-[9px] flex items-center justify-center shrink-0">
                                  {u.nome ? u.nome.slice(0, 2).toUpperCase() : 'RC'}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[11px] font-bold text-white truncate">{u.nome}</div>
                                  <div className="text-[9px] text-slate-400 truncate">@{u.username}</div>
                                </div>
                              </div>
                              <span className={`text-[8px] px-1 py-0.5 rounded font-medium border ${badge.bg}`}>
                                {badge.label}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Formulário de Palavra-passe */}
              <form onSubmit={handleSubmit} className="space-y-3 pt-1.5 border-t border-slate-800">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[10px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <KeyRound className="w-3 h-3 text-amber-500" />
                      <span>{t('shell.passwordPin')}</span>
                    </label>
                  </div>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                      <Lock className="w-3.5 h-3.5" />
                    </div>
                    <input
                      ref={passwordInputRef}
                      id="login-password-input"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('login.passwordPlaceholder')}
                      className="w-full pl-9 pr-10 py-2 bg-slate-950/90 border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition shadow-inner"
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white cursor-pointer"
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <button
                  id="login-submit-btn"
                  type="submit"
                  disabled={isLoading}
                  className="w-full py-2.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-xl shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 text-xs uppercase tracking-wider"
                >
                  {isLoading ? (
                    <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <LogIn className="w-3.5 h-3.5" />
                      <span>{t('login.enterWarehouse')}</span>
                    </>
                  )}
                </button>


              </form>

              {onOpenRdaTrackingPortal && (
                <div className="pt-2.5 border-t border-slate-800/80">
                  <button
                    type="button"
                    id="open-rda-tracking-portal-btn"
                    onClick={onOpenRdaTrackingPortal}
                    className="w-full py-2.5 px-3.5 bg-slate-950/90 hover:bg-slate-800/90 border border-slate-700/80 hover:border-sky-500/50 text-slate-200 hover:text-white font-bold rounded-xl flex items-center justify-center gap-2 transition cursor-pointer text-[11px]"
                  >
                    <Radar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span>{t('shell.exclusiveRdaAccess')}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Rodapé Informativo */}
        <div className="mt-4 text-center text-[10px] text-slate-500 space-y-0.5">
          <p>{t('login.secureSystem')}</p>
          <p className="text-[8px] text-slate-500/70 pt-0.5 tracking-wide font-normal">
            {t('login.developer')} <span className="text-slate-400 font-medium">Percélio Raiva</span>
          </p>
        </div>
      </div>
    </div>
  );
};
