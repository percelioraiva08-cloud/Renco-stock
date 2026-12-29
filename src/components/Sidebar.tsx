import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import {
  motion,
  useMotionValue,
  useMotionTemplate,
  animate,
  useReducedMotion,
} from 'framer-motion';
import {
  LayoutGrid,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  FileSpreadsheet,
  Search,
  BarChart2,
  Bell,
  Settings,
  X,
  CloudOff,
  RefreshCw,
  Users,
  UserCheck,
  LogOut,
  Zap,
  BookOpen,
  Clock,
  Truck,
  Activity,
  PanelLeftClose,
  PanelLeftOpen,
  Radar,
  UserCog,
  FileCheck2,
} from 'lucide-react';
import { ActiveTab, UserRole, AppUser } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { ThemeToggle } from './ThemeToggle';
import { canAccessActivityView } from '../utils/authorUtils';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  isSyncing: boolean;
  isOnline: boolean;
  hasSheetsConfig: boolean;
  lastSyncTime: string | null;
  pendingRDA: number;
  alertCount: number;
  userRole: UserRole;
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
  onOpenEntrada: () => void;
  onOpenSaida: () => void;
  queueCount?: number;
  onProcessQueue?: () => void;
  onLogout?: () => void;
  currentUser?: AppUser | null;
  userName?: string;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  unreadActivityCount?: number;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'renco_sidebar_collapsed_v1';

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isSyncing,
  isOnline,
  hasSheetsConfig,
  lastSyncTime,
  pendingRDA,
  alertCount,
  userRole,
  mobileOpen,
  setMobileOpen,
  onOpenEntrada,
  onOpenSaida,
  queueCount = 0,
  onProcessQueue,
  onLogout,
  currentUser,
  userName,
  activeWarehouseContext = 'PEMBA',
  unreadActivityCount = 0,
}) => {
  const { t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();

  // Preferência local de menu recolhível no desktop (estado exclusivamente visual)
  const [desktopCollapsed, setDesktopCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleDesktopCollapsed = useCallback(() => {
    setDesktopCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  }, []);

  // Quando aberto em mobile drawer mostra sempre labels completas
  const isCompact = desktopCollapsed && !mobileOpen;

  // Tooltip lima flutuante quando recolhido (nunca cortada por overflow-y-auto)
  const [hoveredTooltip, setHoveredTooltip] = useState<{ label: string; top: number; left: number } | null>(null);

  const showCollapsedTooltip = useCallback(
    (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, label: string) => {
      if (!isCompact) return;
      const rect = e.currentTarget.getBoundingClientRect();
      setHoveredTooltip({
        label,
        top: rect.top + rect.height / 2,
        left: rect.right + 12,
      });
    },
    [isCompact]
  );

  const hideCollapsedTooltip = useCallback(() => {
    setHoveredTooltip(null);
  }, []);

  useEffect(() => {
    if (!isCompact) {
      setHoveredTooltip(null);
    }
  }, [isCompact]);

  // Refs e MotionValues para a pílula única deslizante com clip-path inset em 2 fases
  const navContainerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Partial<Record<ActiveTab, HTMLElement | null>>>({});
  const firstRunRef = useRef(true);
  const prevTabRef = useRef<ActiveTab>(activeTab);

  const topInset = useMotionValue(0);
  const bottomInset = useMotionValue(0);
  const leftInset = useMotionValue(0);
  const rightInset = useMotionValue(0);
  const pillOpacity = useMotionValue(0);

  const clipPath = useMotionTemplate`inset(${topInset}px ${rightInset}px ${bottomInset}px ${leftInset}px round 12px)`;

  const getEdges = useCallback((tab: ActiveTab) => {
    const container = navContainerRef.current;
    const activeEl = itemRefs.current[tab];
    if (!container || !activeEl) return null;

    const boxRect = container.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    if (boxRect.height <= 0 || boxRect.width <= 0 || elRect.height <= 0) return null;

    return {
      top: Math.max(0, elRect.top - boxRect.top),
      bottom: Math.max(0, boxRect.bottom - elRect.bottom),
      left: Math.max(0, elRect.left - boxRect.left),
      right: Math.max(0, boxRect.right - elRect.right),
    };
  }, []);

  const snapPillToActive = useCallback(() => {
    const to = getEdges(activeTab);
    if (!to) {
      pillOpacity.set(0);
      return;
    }
    topInset.set(to.top);
    bottomInset.set(to.bottom);
    leftInset.set(to.left);
    rightInset.set(to.right);
    pillOpacity.set(1);
  }, [activeTab, getEdges, topInset, bottomInset, leftInset, rightInset, pillOpacity]);

  useLayoutEffect(() => {
    const to = getEdges(activeTab);
    if (!to) {
      pillOpacity.set(0);
      return;
    }

    const tabChanged = prevTabRef.current !== activeTab;
    prevTabRef.current = activeTab;

    leftInset.set(to.left);
    rightInset.set(to.right);
    pillOpacity.set(1);

    let stop: (() => void) | undefined;

    if (firstRunRef.current || !tabChanged) {
      topInset.set(to.top);
      bottomInset.set(to.bottom);
      firstRunRef.current = false;
    } else if (prefersReducedMotion) {
      topInset.set(to.top);
      bottomInset.set(to.bottom);
      pillOpacity.set(0.35);
      const fade = animate(pillOpacity, 1, { duration: 0.18, ease: 'easeOut' });
      stop = () => fade.stop();
    } else {
      const movingDown = to.top > topInset.get();
      const lead = movingDown ? bottomInset : topInset;
      const trail = movingDown ? topInset : bottomInset;
      const leadTo = movingDown ? to.bottom : to.top;
      const trailTo = movingDown ? to.top : to.bottom;

      // Fase 1 (borda da frente ~0.36s power3.out) + Fase 2 (borda de trás ~0.55s power3.inOut)
      const a = animate(lead, leadTo, { duration: 0.36, ease: [0.215, 0.61, 0.355, 1] });
      const b = animate(trail, trailTo, { duration: 0.55, ease: [0.645, 0.045, 0.355, 1] });
      stop = () => {
        a.stop();
        b.stop();
      };
    }

    return () => stop?.();
  }, [
    activeTab,
    isCompact,
    userRole,
    mobileOpen,
    activeWarehouseContext,
    prefersReducedMotion,
    getEdges,
    topInset,
    bottomInset,
    leftInset,
    rightInset,
    pillOpacity,
  ]);

  useEffect(() => {
    const container = navContainerRef.current;
    if (!container) return;

    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        snapPillToActive();
      });
      ro.observe(container);
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) snapPillToActive();
      });
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [snapPillToActive]);

  const setItemRef = (tab: ActiveTab) => (el: HTMLElement | null) => {
    itemRefs.current[tab] = el;
  };

  const handleNavClick = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileOpen(false);
  };

  const formatLastSync = (iso: string | null) => {
    if (!iso) return t('topbar.syncing');
    try {
      const d = new Date(iso);
      return `${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch {
      return 'OK';
    }
  };

  const dashboardLabel =
    activeWarehouseContext === 'AFUNGI'
      ? 'Dashboard Afungi'
      : activeWarehouseContext === 'MAPUTO'
      ? 'Dashboard Maputo'
      : activeWarehouseContext === 'ALL'
      ? 'Dashboard Global MZ'
      : 'Dashboard Pemba';

  const displayName =
    currentUser?.nome?.trim() ||
    userName?.trim() ||
    currentUser?.username?.trim() ||
    (userRole === 'ADMIN'
      ? t('topbar.roleAdminLabel')
      : userRole === 'OPERADOR'
      ? t('topbar.roleOperatorLabel')
      : userRole);

  const userInitials = (() => {
    const parts = displayName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return displayName.slice(0, 2).toUpperCase() || 'US';
  })();

  const navBtnClass = (tab: ActiveTab) =>
    `relative z-10 w-full flex items-center ${
      isCompact ? 'justify-center px-2 py-2.5' : 'justify-between px-3.5 py-2.5'
    } text-xs rounded-xl transition-colors duration-200 text-left cursor-pointer ${
      activeTab === tab
        ? 'lime-nav-active text-[#0f172a] font-bold'
        : 'text-[#334155] dark:text-[#cbd5e1] hover:text-[#0f172a] dark:hover:text-white hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]'
    }`;

  return (
    <>
      {/* Overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-40 backdrop-blur-xs transition-opacity lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Tooltip lima flutuante quando recolhido no desktop */}
      {isCompact && hoveredTooltip && (
        <div
          className="hidden lg:flex fixed z-[70] pointer-events-none items-center -translate-y-1/2"
          style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
          role="tooltip"
        >
          <span className="w-2 h-2 rotate-45 bg-[#c8f542] -mr-1 shrink-0" />
          <span className="glass-pill-lime px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold tracking-tight shadow-xl whitespace-nowrap border border-black/10">
            {hoveredTooltip.label}
          </span>
        </div>
      )}

      <aside
        id="app-sidebar"
        className={`fixed top-0 bottom-0 left-0 z-50 lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] lg:z-30 lg:translate-x-0 shrink-0 glass-nav text-slate-700 dark:text-slate-300 flex flex-col border-r border-slate-200/80 dark:border-white/10 transition-[width,transform] duration-300 ease-out ${
          isCompact ? 'w-72 lg:w-[68px]' : 'w-72 lg:w-[264px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Cabeçalho compacto da Sidebar (sem ícone duplicado — o ícone principal fica na barra superior) */}
        <div
          className={`${isCompact ? 'py-2.5 px-2 justify-center' : 'px-3.5 py-2.5 justify-between gap-2'} border-b border-slate-200/70 dark:border-white/10 flex items-center bg-white/40 dark:bg-white/[0.03]`}
        >
          {!isCompact && (
            <div className="flex flex-col min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white leading-tight tracking-wider">RENCO</span>
              <span className="text-[9.5px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-widest leading-none">{t('shell.mozambique8900')}</span>
            </div>
          )}

          <div className="flex items-center gap-1">
            {/* Botão recolher / expandir no Desktop */}
            <button
              type="button"
              id="toggle-desktop-sidebar-btn"
              onClick={toggleDesktopCollapsed}
              onMouseEnter={(e) => showCollapsedTooltip(e, 'Expandir menu')}
              onMouseLeave={hideCollapsedTooltip}
              title={isCompact ? t('shell.expandMenu') : t('shell.collapseMenu')}
              aria-label={isCompact ? t('shell.expandMenu') : t('shell.collapseMenu')}
              className="hidden lg:inline-flex items-center justify-center p-1.5 rounded-xl btn-glass-secondary text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer"
            >
              {isCompact ? <PanelLeftOpen className="w-[22px] h-[22px]" /> : <PanelLeftClose className="w-[22px] h-[22px]" />}
            </button>

            {/* Botão fechar no Mobile */}
            <button
              id="close-mobile-sidebar-btn"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-xl hover:bg-slate-200/60 dark:hover:bg-white/10 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Groups */}
        <div
          className="flex-1 overflow-y-auto overflow-x-hidden py-3 no-scrollbar"
          onScroll={hideCollapsedTooltip}
        >
          <div ref={navContainerRef} className="relative">
            {/* PÍLULA ÚNICA DESLIZANTE (LIMA #d4f542) COM ANIMAÇÃO CLIP-PATH EM 2 FASES */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0"
              style={
                prefersReducedMotion
                  ? undefined
                  : { filter: 'drop-shadow(0 6px 16px rgba(212, 245, 66, 0.3))' }
              }
            >
              <motion.div
                className="absolute inset-0 bg-[#d4f542]"
                style={{
                  clipPath,
                  opacity: pillOpacity,
                }}
              />
            </div>

            <div className="relative z-10 space-y-4">
            {/* PRINCIPAL */}
            <div>
              {!isCompact && (
                <div className="px-5 py-1 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                  {t('nav.mainNavigation')}
                </div>
              )}
              <nav className={`space-y-0.5 ${isCompact ? 'px-2' : 'px-2.5'}`}>
                <button
                  ref={setItemRef('dashboard')}
                  id="nav-dashboard"
                  onClick={() => handleNavClick('dashboard')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, dashboardLabel)}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, dashboardLabel)}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('dashboard')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <LayoutGrid className="w-[22px] h-[22px] shrink-0" />
                    {!isCompact && <span className="truncate">{dashboardLabel}</span>}
                  </div>
                </button>

                <button
                  ref={setItemRef('inventory')}
                  id="nav-inventory"
                  onClick={() => handleNavClick('inventory')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.inventory'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.inventory'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('inventory')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Boxes className="w-[22px] h-[22px] shrink-0" />
                    {!isCompact && <span className="truncate">{t('nav.inventory')}</span>}
                  </div>
                </button>

                <div ref={setItemRef('entradas')} className="relative flex items-center rounded-xl">
                  <button
                    id="nav-entradas"
                    onClick={() => handleNavClick('entradas')}
                    onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.entradas'))}
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) => showCollapsedTooltip(e, t('nav.entradas'))}
                    onBlur={hideCollapsedTooltip}
                    className={`${navBtnClass('entradas')} flex-1`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ArrowDownLeft className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'entradas' ? '' : 'text-emerald-500 dark:text-emerald-400'}`} />
                      {!isCompact && <span className="truncate">{t('nav.entradas')}</span>}
                    </div>
                  </button>
                  {!isCompact && userRole !== 'LEITOR' && (
                    <button
                      id="sidebar-quick-entrada-btn"
                      onClick={onOpenEntrada}
                      title={t('actions.registerEntrada')}
                      className={`relative z-10 mr-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded-lg transition cursor-pointer shrink-0 ${
                        activeTab === 'entradas'
                          ? 'bg-slate-950/15 text-slate-950 hover:bg-slate-950/25'
                          : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500 hover:text-white'
                      }`}
                    >
                      {t('sidebar.quickEntrada')}
                    </button>
                  )}
                </div>

                <div ref={setItemRef('saidas')} className="relative flex items-center rounded-xl">
                  <button
                    id="nav-saidas"
                    onClick={() => handleNavClick('saidas')}
                    onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.saidas'))}
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) => showCollapsedTooltip(e, t('nav.saidas'))}
                    onBlur={hideCollapsedTooltip}
                    className={`${navBtnClass('saidas')} flex-1`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ArrowUpRight className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'saidas' ? '' : 'text-orange-500 dark:text-orange-400'}`} />
                      {!isCompact && <span className="truncate">{t('nav.saidas')}</span>}
                    </div>
                  </button>
                  {!isCompact && userRole !== 'LEITOR' && (
                    <button
                      id="sidebar-quick-saida-btn"
                      onClick={onOpenSaida}
                      title={t('actions.registerSaida')}
                      className={`relative z-10 mr-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded-lg transition cursor-pointer shrink-0 ${
                        activeTab === 'saidas'
                          ? 'bg-slate-950/15 text-slate-950 hover:bg-slate-950/25'
                          : 'bg-orange-500/20 text-orange-600 dark:text-orange-400 hover:bg-orange-500 hover:text-white'
                      }`}
                    >
                      {t('sidebar.quickSaida')}
                    </button>
                  )}
                </div>
              </nav>
            </div>

            {/* DOCUMENTAÇÃO */}
            <div>
              {!isCompact && (
                <div className="px-5 py-1 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                  {t('nav.analysis')}
                </div>
              )}
              <nav className={`space-y-0.5 ${isCompact ? 'px-2' : 'px-2.5'}`}>
                <button
                  ref={setItemRef('rda')}
                  id="nav-rda"
                  onClick={() => handleNavClick('rda')}
                  onMouseEnter={(e) =>
                    showCollapsedTooltip(
                      e,
                      pendingRDA > 0 ? `${t('nav.rda')} (${pendingRDA})` : t('nav.rda')
                    )
                  }
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) =>
                    showCollapsedTooltip(
                      e,
                      pendingRDA > 0 ? `${t('nav.rda')} (${pendingRDA})` : t('nav.rda')
                    )
                  }
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('rda')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="relative shrink-0">
                      <FileText className="w-[22px] h-[22px] shrink-0" />
                      {pendingRDA > 0 && (
                        <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-950" />
                      )}
                    </span>
                    {!isCompact && <span className="truncate">{t('nav.rda')}</span>}
                  </div>
                  {!isCompact && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {pendingRDA > 0 && (
                        <span
                          className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums ${
                            activeTab === 'rda'
                              ? 'bg-slate-950 text-[#c8f542]'
                              : 'bg-amber-400 text-slate-950'
                          }`}
                        >
                          {pendingRDA}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                          activeTab === 'rda'
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-blue-500/20 text-blue-600 dark:text-blue-300'
                        }`}
                      >
                        {t('bottomNav.rda')}</span>
                    </div>
                  )}
                </button>

                {userRole === 'ADMIN' && activeWarehouseContext === 'PEMBA' && (
                  <button
                    ref={setItemRef('rda-tracking')}
                    id="nav-rda-tracking"
                    onClick={() => handleNavClick('rda-tracking')}
                    onMouseEnter={(e) => showCollapsedTooltip(e, 'Rastreio de RDA (Pemba)')}
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) => showCollapsedTooltip(e, 'Rastreio de RDA (Pemba)')}
                    onBlur={hideCollapsedTooltip}
                    className={navBtnClass('rda-tracking')}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Radar className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'rda-tracking' ? '' : 'text-sky-500 dark:text-sky-400'}`} />
                      {!isCompact && <span className="truncate">{t('shell.rdaTrackingTitle')}</span>}
                    </div>
                    {!isCompact && (
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded border shrink-0 ${
                          activeTab === 'rda-tracking'
                            ? 'bg-slate-950/15 text-slate-950 border-slate-950/20'
                            : 'bg-sky-500/20 text-sky-600 dark:text-sky-300 border-sky-500/30'
                        }`}
                      >
                        PEMBA
                      </span>
                    )}
                  </button>
                )}

                <button
                  ref={setItemRef('po')}
                  id="nav-po"
                  onClick={() => handleNavClick('po')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.po'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.po'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('po')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileCheck2 className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'po' ? '' : 'text-indigo-500 dark:text-indigo-400'}`} />
                    {!isCompact && <span className="truncate">{t('nav.po')}</span>}
                  </div>
                  {!isCompact && (
                    <span
                      className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded border shrink-0 ${
                        activeTab === 'po'
                          ? 'bg-slate-950/15 text-slate-950 border-slate-950/20'
                          : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border-indigo-500/30'
                      }`}
                    >
                      PDF
                    </span>
                  )}
                </button>

                <button
                  ref={setItemRef('create-rda')}
                  id="nav-create-rda"
                  onClick={() => handleNavClick('create-rda')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.createRda'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.createRda'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('create-rda')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileSpreadsheet className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'create-rda' ? '' : 'text-emerald-500 dark:text-emerald-400'}`} />
                    {!isCompact && <span className="truncate">{t('nav.createRda')}</span>}
                  </div>
                  {!isCompact && (
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 text-[9px] font-black uppercase rounded border ${
                          activeTab === 'create-rda'
                            ? 'bg-slate-950/15 text-slate-950 border-slate-950/20'
                            : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        + Excel
                      </span>
                    </div>
                  )}
                </button>

                <button
                  ref={setItemRef('requisitantes')}
                  id="nav-requisitantes"
                  onClick={() => handleNavClick('requisitantes')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.requisitantes'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.requisitantes'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('requisitantes')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserCheck className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'requisitantes' ? '' : 'text-orange-500 dark:text-orange-400'}`} />
                    {!isCompact && <span className="truncate">{t('nav.requisitantes')}</span>}
                  </div>
                </button>

                <button
                  ref={setItemRef('equipamentos')}
                  id="nav-equipamentos"
                  onClick={() => handleNavClick('equipamentos')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, 'Equipamentos')}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, 'Equipamentos')}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('equipamentos')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Truck className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'equipamentos' ? '' : 'text-amber-500 dark:text-amber-400'}`} />
                    {!isCompact && <span className="truncate">{t('shell.equipment')}</span>}
                  </div>
                  {!isCompact && (
                    <span
                      className={`px-1.5 py-0.2 text-[9px] font-black rounded uppercase border shrink-0 ${
                        activeTab === 'equipamentos'
                          ? 'bg-slate-950/15 text-slate-950 border-slate-950/20'
                          : 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/30'
                      }`}
                    >
                      FROTA
                    </span>
                  )}
                </button>

                <button
                  ref={setItemRef('search')}
                  id="nav-search"
                  onClick={() => handleNavClick('search')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.search'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.search'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('search')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Search className="w-[22px] h-[22px] shrink-0" />
                    {!isCompact && <span className="truncate">{t('nav.search')}</span>}
                  </div>
                </button>

                <button
                  ref={setItemRef('stock_velocity')}
                  id="nav-stock-velocity"
                  onClick={() => handleNavClick('stock_velocity')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, 'Rotação de Stock (Velocidade)')}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, 'Rotação de Stock (Velocidade)')}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('stock_velocity')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Zap className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'stock_velocity' ? '' : 'text-emerald-500 dark:text-emerald-400'}`} />
                    {!isCompact && <span className="truncate">{t('shell.stockVelocityTitle')}</span>}
                  </div>
                  {!isCompact && (
                    <span
                      className={`px-1.5 py-0.2 text-[9px] font-black rounded uppercase shrink-0 ${
                        activeTab === 'stock_velocity'
                          ? 'bg-slate-950/15 text-slate-950'
                          : 'bg-emerald-500 text-slate-950'
                      }`}
                    >
                      FSN
                    </span>
                  )}
                </button>

                <button
                  ref={setItemRef('stock_parado')}
                  id="nav-stock-parado"
                  onClick={() => handleNavClick('stock_parado')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, 'Stock Parado')}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, 'Stock Parado')}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('stock_parado')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Clock className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'stock_parado' ? '' : 'text-amber-500 dark:text-amber-400'}`} />
                    {!isCompact && <span className="truncate">{t('shell.idleStock')}</span>}
                  </div>
                  {!isCompact && (
                    <span
                      className={`px-1.5 py-0.2 text-[9px] font-black rounded uppercase border shrink-0 ${
                        activeTab === 'stock_parado'
                          ? 'bg-slate-950/15 text-slate-950 border-slate-950/20'
                          : 'bg-amber-500/20 text-amber-600 dark:text-amber-300 border-amber-500/30'
                      }`}
                    >
                      IDLE
                    </span>
                  )}
                </button>

                <button
                  ref={setItemRef('reports')}
                  id="nav-reports"
                  onClick={() => handleNavClick('reports')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.reports'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.reports'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('reports')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BarChart2 className="w-[22px] h-[22px] shrink-0" />
                    {!isCompact && <span className="truncate">{t('nav.reports')}</span>}
                  </div>
                </button>

                <button
                  ref={setItemRef('alerts')}
                  id="nav-alerts"
                  onClick={() => handleNavClick('alerts')}
                  onMouseEnter={(e) =>
                    showCollapsedTooltip(
                      e,
                      alertCount > 0 ? `${t('nav.alerts')} (${alertCount})` : t('nav.alerts')
                    )
                  }
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) =>
                    showCollapsedTooltip(
                      e,
                      alertCount > 0 ? `${t('nav.alerts')} (${alertCount})` : t('nav.alerts')
                    )
                  }
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('alerts')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="relative shrink-0">
                      <Bell className="w-[22px] h-[22px] shrink-0" />
                      {alertCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-950" />
                      )}
                    </span>
                    {!isCompact && <span className="truncate">{t('nav.alerts')}</span>}
                  </div>
                  {!isCompact && alertCount > 0 && (
                    <span
                      className={`px-2 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums shrink-0 ${
                        activeTab === 'alerts'
                          ? 'bg-slate-950 text-[#c8f542]'
                          : 'bg-amber-400 text-slate-950'
                      }`}
                    >
                      {alertCount}
                    </span>
                  )}
                </button>
              </nav>
            </div>

            {/* SISTEMA */}
            <div>
              {!isCompact && (
                <div className="px-5 py-1 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold tracking-wider">
                  {t('nav.settings')}
                </div>
              )}
              <nav className={`space-y-0.5 ${isCompact ? 'px-2' : 'px-2.5'}`}>
                {canAccessActivityView(userRole) && (
                  <button
                    ref={setItemRef('activity')}
                    id="nav-activity"
                    onClick={() => handleNavClick('activity')}
                    onMouseEnter={(e) =>
                      showCollapsedTooltip(
                        e,
                        unreadActivityCount > 0
                          ? `${t('nav.activity')} (${unreadActivityCount > 99 ? '99+' : unreadActivityCount})`
                          : t('nav.activity')
                      )
                    }
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) =>
                      showCollapsedTooltip(
                        e,
                        unreadActivityCount > 0
                          ? `${t('nav.activity')} (${unreadActivityCount > 99 ? '99+' : unreadActivityCount})`
                          : t('nav.activity')
                      )
                    }
                    onBlur={hideCollapsedTooltip}
                    className={navBtnClass('activity')}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="relative shrink-0">
                        <Activity className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'activity' ? '' : 'text-indigo-500 dark:text-indigo-400'}`} />
                        {unreadActivityCount > 0 && (
                          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#c8f542] ring-2 ring-white dark:ring-slate-950" />
                        )}
                      </span>
                      {!isCompact && <span className="truncate">{t('nav.activity')}</span>}
                    </div>
                    {!isCompact && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {unreadActivityCount > 0 && (
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded-full tabular-nums ${
                              activeTab === 'activity'
                                ? 'bg-slate-950 text-[#c8f542]'
                                : 'bg-[#c8f542] text-slate-950'
                            }`}
                          >
                            {unreadActivityCount > 99 ? '99+' : unreadActivityCount} novo
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-black ${
                            activeTab === 'activity'
                              ? 'bg-slate-950/15 text-slate-950'
                              : 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-300'
                          }`}
                        >
                          ADMIN
                        </span>
                      </div>
                    )}
                  </button>
                )}

                {userRole === 'ADMIN' && (
                  <button
                    ref={setItemRef('users')}
                    id="nav-users"
                    onClick={() => handleNavClick('users')}
                    onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.users'))}
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) => showCollapsedTooltip(e, t('nav.users'))}
                    onBlur={hideCollapsedTooltip}
                    className={navBtnClass('users')}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Users className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'users' ? '' : 'text-amber-500'}`} />
                      {!isCompact && <span className="truncate">{t('nav.users')}</span>}
                    </div>
                    {!isCompact && (
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9px] font-black shrink-0 ${
                          activeTab === 'users'
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        ADMIN
                      </span>
                    )}
                  </button>
                )}

                {userRole === 'ADMIN' && activeWarehouseContext === 'PEMBA' && (
                  <button
                    ref={setItemRef('rda-tracking-admin')}
                    id="nav-rda-tracking-admin"
                    onClick={() => handleNavClick('rda-tracking-admin')}
                    onMouseEnter={(e) => showCollapsedTooltip(e, 'Responsáveis Rastreio (Pemba)')}
                    onMouseLeave={hideCollapsedTooltip}
                    onFocus={(e) => showCollapsedTooltip(e, 'Responsáveis Rastreio (Pemba)')}
                    onBlur={hideCollapsedTooltip}
                    className={navBtnClass('rda-tracking-admin')}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserCog className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'rda-tracking-admin' ? '' : 'text-sky-500 dark:text-sky-400'}`} />
                      {!isCompact && <span className="truncate">{t('shell.trackingResponsiblesNav')}</span>}
                    </div>
                    {!isCompact && (
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9px] font-black shrink-0 ${
                          activeTab === 'rda-tracking-admin'
                            ? 'bg-slate-950/15 text-slate-950'
                            : 'bg-sky-500/20 text-sky-600 dark:text-sky-300'
                        }`}
                      >
                        PEMBA
                      </span>
                    )}
                  </button>
                )}

                <button
                  ref={setItemRef('manual')}
                  id="nav-manual"
                  onClick={() => handleNavClick('manual')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, 'Manual do Utilizador')}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, 'Manual do Utilizador')}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('manual')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <BookOpen className={`w-[22px] h-[22px] shrink-0 ${activeTab === 'manual' ? '' : 'text-orange-500 dark:text-orange-400'}`} />
                    {!isCompact && <span className="truncate">{t('shell.userManual')}</span>}
                  </div>
                  {!isCompact && (
                    <span
                      className={`px-1.5 py-0.2 text-[9px] font-extrabold rounded uppercase shrink-0 ${
                        activeTab === 'manual'
                          ? 'bg-slate-950/15 text-slate-950'
                          : 'bg-orange-500 text-slate-950'
                      }`}
                    >
                      GUIA
                    </span>
                  )}
                </button>

                <button
                  ref={setItemRef('settings')}
                  id="nav-settings"
                  onClick={() => handleNavClick('settings')}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('nav.settings'))}
                  onMouseLeave={hideCollapsedTooltip}
                  onFocus={(e) => showCollapsedTooltip(e, t('nav.settings'))}
                  onBlur={hideCollapsedTooltip}
                  className={navBtnClass('settings')}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Settings className="w-[22px] h-[22px] shrink-0" />
                    {!isCompact && <span className="truncate">{t('nav.settings')}</span>}
                  </div>
                </button>
              </nav>
            </div>
            </div>
          </div>
        </div>

        {/* Bottom User Card & Status */}
        <div
          className={`border-t border-slate-200/70 dark:border-white/10 bg-white/40 dark:bg-white/[0.03] ${
            isCompact ? 'p-2 flex flex-col items-center gap-2' : 'p-3.5 space-y-2.5'
          }`}
        >
          {isCompact ? (
            <>
              <div
                onMouseEnter={(e) => showCollapsedTooltip(e, displayName)}
                onMouseLeave={hideCollapsedTooltip}
                className={`relative w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs text-white shrink-0 ${
                  userRole === 'ADMIN' ? 'bg-rose-600' : 'bg-blue-600'
                }`}
              >
                {userInitials}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white dark:ring-slate-950 ${
                    isSyncing
                      ? 'bg-amber-400'
                      : isOnline && hasSheetsConfig
                      ? 'bg-[#c8f542]'
                      : 'bg-rose-500'
                  }`}
                />
              </div>

              {queueCount > 0 && (
                <button
                  onClick={onProcessQueue}
                  onMouseEnter={(e) =>
                    showCollapsedTooltip(e, `${t('sidebar.offlineQueue')} (${queueCount})`)
                  }
                  onMouseLeave={hideCollapsedTooltip}
                  className="relative p-2 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-600 dark:text-amber-300 hover:bg-amber-500/30 transition cursor-pointer"
                >
                  <CloudOff className="w-[22px] h-[22px]" />
                  <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-slate-950" />
                </button>
              )}

              {onLogout && (
                <button
                  onClick={onLogout}
                  onMouseEnter={(e) => showCollapsedTooltip(e, t('topbar.logout'))}
                  onMouseLeave={hideCollapsedTooltip}
                  title={t('topbar.logout')}
                  className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                >
                  <LogOut className="w-[22px] h-[22px]" />
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs text-white shrink-0 overflow-hidden shadow-xs ${
                      userRole === 'ADMIN' ? 'bg-rose-600' : 'bg-blue-600'
                    }`}
                  >
                    {userInitials}
                  </div>
                  <div className="flex-1 overflow-hidden">
                    <p
                      title={displayName}
                      className="text-xs font-bold text-slate-900 dark:text-white truncate"
                    >
                      {displayName}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {isSyncing
                        ? t('topbar.syncing')
                        : hasSheetsConfig
                        ? isOnline
                          ? t('topbar.online')
                          : t('topbar.offline')
                        : t('settings.fixedDbActive')}
                    </p>
                  </div>
                </div>

                {onLogout && (
                  <button
                    onClick={onLogout}
                    title={t('topbar.logout')}
                    className="p-1.5 rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer shrink-0"
                  >
                    <LogOut className="w-[22px] h-[22px]" />
                  </button>
                )}
              </div>

              {/* Seletor de Tema: Dia ou Noite */}
              <div className="px-2.5 py-1.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
                <span className="text-[11px] text-slate-600 dark:text-slate-400 font-bold">
                  {t('theme.appearanceTitle')}
                </span>
                <ThemeToggle variant="pill" />
              </div>

              {/* Connection Status Pill */}
              <div className="px-2.5 py-1.5 rounded-xl bg-slate-100/80 dark:bg-white/[0.05] border border-slate-200/80 dark:border-white/10 text-[10px] flex items-center justify-between">
                <div className="flex items-center gap-2 truncate">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isSyncing
                        ? 'bg-amber-400 animate-ping'
                        : isOnline && hasSheetsConfig
                        ? 'bg-[#c8f542]'
                        : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-slate-600 dark:text-slate-400 truncate">
                    {isSyncing
                      ? t('topbar.syncing')
                      : hasSheetsConfig
                      ? isOnline
                        ? t('sidebar.sheetsOk')
                        : t('sidebar.sheetsOffline')
                      : t('sidebar.sheetsNotConfigured')}
                  </span>
                </div>
                <span className="text-slate-500 text-[9px] shrink-0 font-mono">
                  {formatLastSync(lastSyncTime)}
                </span>
              </div>

              {/* Offline Sync Queue Pill (if items in queue) */}
              {queueCount > 0 && (
                <button
                  onClick={onProcessQueue}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/30 transition text-[11px] font-bold cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <CloudOff className="w-4 h-4 text-amber-500 dark:text-amber-400 animate-pulse" />
                    <span>{t('sidebar.offlineQueue')}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.2 bg-amber-400 text-slate-950 text-[10px] font-extrabold rounded-full">
                      {queueCount}
                    </span>
                    {isOnline && <RefreshCw className="w-3 h-3 text-amber-500 dark:text-amber-400" />}
                  </div>
                </button>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
};
