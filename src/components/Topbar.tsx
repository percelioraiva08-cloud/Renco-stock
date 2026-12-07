import React, { useState } from 'react';
import {
  Search,
  RefreshCw,
  ChevronDown,
  Shield,
  User,
  ExternalLink,
  Menu,
  CloudOff,
  Users,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { ActiveTab, UserRole, AppUser } from '../types';
import { RencoLogo } from './RencoLogo';
import { useLanguage } from '../i18n/LanguageContext';
import { ThemeToggle } from './ThemeToggle';
import { WarehouseSelector } from './WarehouseSelector';
import { useTheme } from '../theme/ThemeContext';

interface TopbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncTime: string | null;
  onSync?: () => void;
  hasSheetsConfig: boolean;
  userRole: UserRole;
  setUserRole: (role: UserRole) => void;
  userName: string;
  userEmail: string;
  currentUser?: AppUser | null;
  alertCount: number;
  onOpenProfile?: () => void;
  onOpenAlerts: () => void;
  onOpenSettings: () => void;
  onOpenUsers?: () => void;
  onOpenPermissions?: () => void;
  onLogout?: () => void;
  onToggleMobileSidebar: () => void;
  onOpenImportExcel?: () => void;
  queueCount?: number;
  onProcessQueue?: () => void;
  hasUpdateAvailable?: boolean;
  isApplyingUpdate?: boolean;
  onApplyUpdate?: () => void;
  hasAppUpdate?: boolean;
  isUpdatingApp?: boolean;
  onForceAppUpdate?: () => void;
  isDesktopScreen?: boolean;
  desktopDenseMode?: boolean;
  onToggleDesktopDenseMode?: () => void;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  setActiveWarehouseContext?: (ctx: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL') => void;
  userArmazemAcesso?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'AMBOS' | 'TODOS';
}

export const Topbar: React.FC<TopbarProps> = ({
  activeTab,
  setActiveTab,
  searchTerm,
  setSearchTerm,
  isOnline,
  isSyncing,
  lastSyncTime,
  onSync,
  hasSheetsConfig,
  userRole,
  setUserRole,
  userName,
  userEmail,
  currentUser,
  alertCount,
  onOpenProfile,
  onOpenAlerts,
  onOpenSettings,
  onOpenUsers,
  onOpenPermissions,
  onLogout,
  onToggleMobileSidebar,
  queueCount = 0,
  onProcessQueue,
  hasUpdateAvailable = false,
  isApplyingUpdate = false,
  onApplyUpdate,
  hasAppUpdate = false,
  isUpdatingApp = false,
  onForceAppUpdate,
  isDesktopScreen = false,
  desktopDenseMode = true,
  onToggleDesktopDenseMode,
  activeWarehouseContext = 'PEMBA',
  setActiveWarehouseContext,
  userArmazemAcesso = 'AMBOS',
}) => {
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const { t } = useLanguage();

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchTerm.trim()) {
      setActiveTab('search');
    }
  };

  return (
    <header className="h-14 sm:h-16 glass-nav border-b border-slate-200/80 dark:border-white/10 px-3 sm:px-5 lg:px-6 w-full flex items-center justify-between sticky top-0 z-40 gap-1.5 sm:gap-2 transition-colors">
      {/* Left: Mobile menu toggle + Small Round Renco Logo + Dashboard title & subtitle */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <button
          id="mobile-sidebar-toggle-btn"
          onClick={onToggleMobileSidebar}
          className="lg:hidden p-1.5 text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white rounded-xl btn-glass-secondary shrink-0 transition cursor-pointer"
          aria-label={t('common.openMenu')}
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          {/* Small Round Circular RENCO Logo */}
          <RencoLogo circle={true} size="md" className="shrink-0 shadow-xs" />

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h1 className="text-xs sm:text-base lg:text-lg font-black text-gray-900 dark:text-white leading-tight truncate">
                {activeWarehouseContext === 'AFUNGI'
                  ? t('shell.warehouseAfungi')
                  : activeWarehouseContext === 'MAPUTO'
                  ? t('shell.warehouseMaputo')
                  : activeWarehouseContext === 'ALL'
                  ? t('shell.warehouseMozambique')
                  : t('shell.warehousePemba')}
              </h1>

              {/* Seletor de Armazém Contextual no TopBar */}
              <WarehouseSelector
                activeWarehouseContext={activeWarehouseContext}
                setActiveWarehouseContext={setActiveWarehouseContext}
                userArmazemAcesso={userArmazemAcesso}
                userRole={userRole}
                variant="compact"
              />
            </div>

            <p className="text-[9px] sm:text-xs text-gray-500 dark:text-slate-400 font-medium truncate max-w-[130px] sm:max-w-none">
              <span className="text-[#ea580c] font-bold">RENCO</span> | 8900 •{' '}
              <span className="text-blue-600 dark:text-blue-400 font-bold uppercase">
                {userRole === 'ADMIN' ? 'ADMIN' : userRole}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Center: Rounded Pill Search Input (Desktop) */}
      <div className="hidden md:flex flex-1 max-w-md mx-3 lg:mx-6">
        <div className="relative w-full">
          <Search className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            id="global-search-input"
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder={t('topbar.searchPlaceholder')}
            className="w-full pl-10 pr-8 py-2 text-xs bg-white/70 dark:bg-white/[0.06] hover:bg-white/90 dark:hover:bg-white/[0.09] focus:bg-white dark:focus:bg-white/[0.1] text-gray-800 dark:text-slate-100 rounded-2xl border border-slate-200/80 dark:border-white/10 focus:border-[#c8f542]/70 focus:ring-2 focus:ring-[#c8f542]/20 outline-none transition placeholder-gray-400 dark:placeholder-slate-400 backdrop-blur-md"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 hover:text-gray-700 dark:text-slate-400 dark:hover:text-slate-200 font-bold"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Right: Offline Queue Indicator, Sheets OK Pill, Theme Toggle, Notification Bell, User Avatar */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {/* Offline Queue Badge Pill (if items queued) */}
        {queueCount > 0 && (
          <button
            id="topbar-offline-queue-btn"
            onClick={onProcessQueue}
            title={`${queueCount} ${t('offline.pendingRecords')}`}
            className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-full border border-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-[10px] sm:text-xs font-bold text-amber-900 dark:text-amber-300 shadow-xs transition cursor-pointer animate-pulse"
          >
            <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="hidden sm:inline">{t('offline.queueTitle')}</span>
            <span className="bg-amber-500 text-white text-[9px] font-extrabold px-1.5 py-0.2 rounded-full">
              {queueCount}
            </span>
          </button>
        )}

        {/* Botão Sempre Visível para Atualizar App & Limpar Cache do Service Worker */}
        {onForceAppUpdate && (
          <button
            type="button"
            id="topbar-force-app-update-btn"
            onClick={onForceAppUpdate}
            disabled={isUpdatingApp}
            title={t('topbar.forceAppUpdateTooltip')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl text-[10px] sm:text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60 whitespace-nowrap ${
              hasAppUpdate || hasUpdateAvailable
                ? 'btn-lime-primary animate-pulse'
                : 'border border-emerald-300/80 dark:border-emerald-700/70 bg-emerald-50/90 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isUpdatingApp ? 'animate-spin' : ''}`} />
            <span>
              {isUpdatingApp ? t('settings.updating') : t('topbar.forceAppUpdateBtn')}
            </span>
            {(hasAppUpdate || hasUpdateAvailable) && (
              <span className="bg-slate-950 text-[#c8f542] text-[9px] font-black px-1.5 py-0.2 rounded-full uppercase">
                {t('common.new')}
              </span>
            )}
          </button>
        )}

        {/* Sheets Status Pill / Restricted Indicator / Atualizar Dados */}
        {userRole === 'ADMIN' ? (
          <button
            id="sheets-status-topbar-btn"
            onClick={hasSheetsConfig ? onSync : onOpenSettings}
            title={!isOnline ? t('topbar.offlineTooltip') : hasSheetsConfig ? t('topbar.syncedSheetsTooltip') : t('topbar.configureSheetsTooltip')}
            disabled={isSyncing || isApplyingUpdate}
            className={`inline-flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold shadow-xs transition cursor-pointer ${
              !isOnline
                ? 'border-amber-300/60 dark:border-amber-500/30 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                : 'btn-glass-secondary text-gray-700 dark:text-slate-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isSyncing || isApplyingUpdate ? 'bg-amber-400 animate-spin' : isOnline ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
            />
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing || isApplyingUpdate ? 'animate-spin text-amber-600' : isOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
            <span className="hidden sm:inline">{!isOnline ? t('topbar.offline') : t('topbar.sheetsOk')}</span>
            <span className="sm:hidden text-[10px] font-bold">{!isOnline ? 'OFF' : 'OK'}</span>
            <span className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.2 rounded uppercase ${!isOnline ? 'bg-amber-200 text-amber-900' : 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'}`}>
              {!isOnline ? 'OFFLINE' : 'ADMIN'}
            </span>
          </button>
        ) : (
          <button
            type="button"
            id="sheets-status-topbar-badge"
            onClick={onApplyUpdate}
            disabled={isApplyingUpdate}
            title={t('topbar.updateBadgeTooltip')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl btn-glass-secondary text-[10px] sm:text-xs text-gray-600 dark:text-slate-300 shadow-2xs cursor-pointer transition"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <RefreshCw className={`w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
            <span className="font-semibold text-gray-700 dark:text-slate-300 hidden sm:inline">
              {isApplyingUpdate ? t('topbar.updatingData') : t('topbar.updateData')}
            </span>
            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded uppercase bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300">
              {userRole}
            </span>
          </button>
        )}

        {/* Botões de Idioma, Tema, Modo Denso e Notificações removidos da barra superior conforme solicitado */}

        {/* User Profile & Role Dropdown */}
        <div className="relative">
          <button
            id="user-profile-menu-btn"
            onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
            className="flex items-center gap-1.5 py-1 px-1.5 sm:px-2 rounded-xl btn-glass-secondary transition cursor-pointer"
          >
            <div className="w-7 h-7 rounded-full bg-[#B8D3E6] text-blue-900 font-bold text-xs flex items-center justify-center shadow-xs overflow-hidden border border-blue-200 dark:border-white/20">
              {currentUser?.avatar ? (
                <img src={currentUser.avatar} alt={userName} className="w-full h-full object-cover" />
              ) : (
                <span className="text-[11px] font-black font-mono">{(userName || "Percélio Raiva").slice(0, 2).toUpperCase()}</span>
              )}
            </div>
            <span className="hidden sm:inline text-xs font-bold text-gray-800 dark:text-slate-200">
              {userName.split(' ')[0] || 'Percélio'}
            </span>
            <ChevronDown className="w-3 h-3 text-gray-400 dark:text-slate-400 hidden sm:block" />
          </button>

          {/* Profile Dropdown */}
          {profileDropdownOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setProfileDropdownOpen(false)}
              />
              <div className="absolute right-0 mt-2 w-64 glass-popover rounded-2xl py-2 z-50 animate-in fade-in zoom-in-95 text-gray-800 dark:text-slate-200">
                <div className="px-4 py-2 border-b border-gray-100 dark:border-white/10">
                  <p className="text-xs font-bold text-gray-900 dark:text-white">{userName || 'Percélio Raiva'}</p>
                  <p className="text-[11px] text-gray-500 dark:text-slate-400 truncate">{userEmail}</p>
                  <div className="mt-1 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                    <span className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 rounded">
                      {userRole === 'ADMIN' ? t('topbar.roleAdminLabel') : userRole === 'OPERADOR' ? t('topbar.roleOperatorLabel') : userRole}
                    </span>
                  </div>
                </div>

                {/* Edição de Perfil & Criação de Avatares Industriais */}
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenProfile();
                      setProfileDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2 text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between cursor-pointer border-b border-gray-100 dark:border-slate-800 transition"
                  >
                    <div className="flex items-center gap-2">
                      <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{t('topbar.editProfile')}</span>
                    </div>
                    <span className="text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 px-1.5 py-0.5 rounded font-black tracking-wider">
                      🔧⚓⛑️
                    </span>
                  </button>
                )}

                
                {/* Seleção Rápida de Tema Dia / Noite */}
                <div className="px-4 py-2 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-700 dark:text-slate-300">{t('theme.appearanceTitle')}</span>
                  <ThemeToggle variant="pill" />
                </div>

                <div className="py-1">
                  <p className="px-4 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-slate-500">
                    {t('topbar.changeRole')}
                  </p>
                  <button
                    onClick={() => {
                      setUserRole('ADMIN');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full text-left px-4 py-1.5 text-xs flex items-center justify-between hover:bg-gray-50 dark:hover:bg-slate-800 ${
                      userRole === 'ADMIN' ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    <span>🛡️ {t('topbar.roleAdminLabel')}</span>
                    {userRole === 'ADMIN' && <span className="text-xs">✓</span>}
                  </button>
                  <button
                    onClick={() => {
                      setUserRole('OPERADOR');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full text-left px-4 py-1.5 text-xs flex items-center justify-between hover:bg-gray-50 dark:hover:bg-slate-800 ${
                      userRole === 'OPERADOR' ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    <span>📦 {t('topbar.roleOperatorLabel')}</span>
                    {userRole === 'OPERADOR' && <span className="text-xs">✓</span>}
                  </button>
                  <button
                    onClick={() => {
                      setUserRole('LEITOR');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full text-left px-4 py-1.5 text-xs flex items-center justify-between hover:bg-gray-50 dark:hover:bg-slate-800 ${
                      userRole === 'LEITOR' ? 'font-bold text-blue-600 dark:text-blue-400' : 'text-gray-700 dark:text-slate-300'
                    }`}
                  >
                    <span>👀 {t('topbar.roleReaderLabel')}</span>
                    {userRole === 'LEITOR' && <span className="text-xs">✓</span>}
                  </button>
                </div>

                <div className="border-t border-gray-100 dark:border-slate-800 pt-1 mt-1 space-y-0.5">
                  {userRole === 'ADMIN' && onOpenUsers && (
                    <button
                      onClick={() => {
                        onOpenUsers();
                        setProfileDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-1.5 text-xs text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center gap-2 font-bold cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>{t('users.title')}</span>
                    </button>
                  )}

                  {userRole === 'ADMIN' && onOpenPermissions && (
                    <button
                      onClick={() => {
                        onOpenPermissions();
                        setProfileDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-1.5 text-xs text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/40 flex items-center gap-2 font-bold cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                      <span>{t('shell.permissionsMgmt')}</span>
                    </button>
                  )}

                  {onForceAppUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileDropdownOpen(false);
                        onForceAppUpdate();
                      }}
                      disabled={isUpdatingApp}
                      className="w-full text-left px-4 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-center gap-2 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 ${isUpdatingApp ? 'animate-spin' : ''}`} />
                      <span>{isUpdatingApp ? t('settings.updating') : t('topbar.forceAppUpdateMenuLabel')}</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      onOpenSettings();
                      setProfileDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-1.5 text-xs text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <span>⚙️ {t('nav.settings')}</span>
                  </button>

                  {onLogout && (
                    <button
                      onClick={() => {
                        setProfileDropdownOpen(false);
                        onLogout();
                      }}
                      className="w-full text-left px-4 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 font-medium cursor-pointer border-t border-gray-100 dark:border-slate-800 mt-1"
                    >
                      <LogOut className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                      <span>{t('topbar.logout')}</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
};
