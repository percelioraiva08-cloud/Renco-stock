import React, { useRef, useLayoutEffect } from 'react';
import { motion, useMotionValue, useMotionTemplate, animate } from 'framer-motion';
import {
  LayoutGrid,
  Boxes,
  FilePlus,
  PlusCircle,
  MinusCircle,
  ClipboardList,
  Truck,
  Search,
  BarChart2,
  Settings,
  Activity,
} from 'lucide-react';
import { ActiveTab, UserRole } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { canAccessActivityView } from '../utils/authorUtils';

interface BottomNavProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenEntrada: () => void;
  onOpenSaida: () => void;
  onOpenRDA: () => void;
  onOpenCreateRDA?: () => void;
  userRole?: UserRole | string;
  unreadActivityCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  setActiveTab,
  onOpenEntrada,
  onOpenSaida,
  onOpenRDA,
  onOpenCreateRDA,
  userRole,
  unreadActivityCount = 0,
}) => {
  const { t } = useLanguage();

  const boxRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const L = useMotionValue(0);
  const R = useMotionValue(0);
  const pillOpacity = useMotionValue(0);
  const firstRun = useRef(true);
  const clip = useMotionTemplate`inset(6px ${R}px 6px ${L}px round 18px)`;

  const edgesFor = (id: string) => {
    const box = boxRef.current;
    const el = itemRefs.current[id];
    if (!box || !el || box.offsetWidth === 0 || el.offsetWidth === 0) return null;
    return { l: el.offsetLeft, r: box.offsetWidth - el.offsetLeft - el.offsetWidth };
  };

  useLayoutEffect(() => {
    const to = edgesFor(activeTab);
    if (!to) {
      pillOpacity.set(0);
      return;
    }
    pillOpacity.set(1);

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let stop: (() => void) | undefined;

    if (firstRun.current || reduce) {
      L.set(to.l);
      R.set(to.r);
      firstRun.current = false;
    } else {
      const fwd = to.l > L.get(); // a mover para a direita?
      const lead = fwd ? R : L;
      const trail = fwd ? L : R;
      const leadTo = fwd ? to.r : to.l;
      const trailTo = fwd ? to.l : to.r;
      const a = animate(lead, leadTo, { duration: 0.36, ease: [0.215, 0.61, 0.355, 1] });
      const b = animate(trail, trailTo, { duration: 0.55, ease: [0.645, 0.045, 0.355, 1] });
      stop = () => {
        a.stop();
        b.stop();
      };
    }

    itemRefs.current[activeTab]?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: reduce ? 'auto' : 'smooth',
    });

    return () => stop?.();
  }, [activeTab]);

  // Recalcular sem animação ao redimensionar a janela
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const to = edgesFor(activeTab);
      if (to) {
        L.set(to.l);
        R.set(to.r);
        pillOpacity.set(1);
      }
    });
    if (boxRef.current) ro.observe(boxRef.current);
    return () => ro.disconnect();
  }, [activeTab]);

  const setItemRef = (tabId: string) => (el: HTMLButtonElement | null) => {
    itemRefs.current[tabId] = el;
  };

  const btnClass = (tab: ActiveTab) =>
    `relative z-10 flex-1 shrink-0 min-w-[66px] sm:min-w-[78px] flex flex-col items-center justify-center py-2.5 px-2 sm:px-3 transition-colors duration-200 cursor-pointer ${
      activeTab === tab
        ? 'text-[#0f172a] dark:text-[#0f172a] font-bold'
        : 'text-[#334155] dark:text-[#cbd5e1] hover:text-[#0f172a] dark:hover:text-white font-semibold'
    }`;

  return (
    <nav
      id="bottom-navigation-bar"
      className="lg:hidden fixed bottom-2 left-2 right-2 sm:bottom-3 sm:left-4 sm:right-4 z-40 glass-raw bg-white/70 dark:bg-slate-900/70 backdrop-blur-xl border border-white/20 rounded-3xl shadow-[0_14px_40px_-10px_rgba(15,23,42,0.22)] dark:shadow-[0_18px_48px_-10px_rgba(0,0,0,0.65)] px-1.5 select-none overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden transition-colors"
    >
      <div
        ref={boxRef}
        className="relative flex items-center justify-between w-full min-w-max"
      >
        {/* PÍLULA ÚNICA AMARELO-LIMA DESLIZANTE (ESTICA E RECOLHE EM 2 FASES) */}
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 bg-[#d4f542] pointer-events-none"
          style={{ clipPath: clip, opacity: pillOpacity }}
        />

        {/* 1. Início */}
        <button
          ref={setItemRef('dashboard')}
          type="button"
          id="bottom-nav-inicio"
          onClick={() => setActiveTab('dashboard')}
          className={btnClass('dashboard')}
        >
          <LayoutGrid className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.home')}
          </span>
        </button>

        {/* 2. Stock */}
        <button
          ref={setItemRef('inventory')}
          type="button"
          id="bottom-nav-stock"
          onClick={() => setActiveTab('inventory')}
          className={btnClass('inventory')}
        >
          <Boxes className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.stock')}
          </span>
        </button>

        {/* 3. Emitir RDA (Criar RDA) */}
        <button
          ref={setItemRef('create-rda')}
          type="button"
          id="bottom-nav-create-rda"
          onClick={() => {
            if (onOpenCreateRDA) onOpenCreateRDA();
            else setActiveTab('create-rda');
          }}
          className={btnClass('create-rda')}
        >
          <FilePlus className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.createRda')}
          </span>
        </button>

        {/* 4. Entrada */}
        <button
          ref={setItemRef('entradas')}
          type="button"
          id="bottom-nav-entrada"
          onClick={() => {
            setActiveTab('entradas');
            onOpenEntrada();
          }}
          className={btnClass('entradas')}
        >
          <PlusCircle className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.entrada')}
          </span>
        </button>

        {/* 5. Saída */}
        <button
          ref={setItemRef('saidas')}
          type="button"
          id="bottom-nav-saida"
          onClick={() => {
            setActiveTab('saidas');
            onOpenSaida();
          }}
          className={btnClass('saidas')}
        >
          <MinusCircle className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.saida')}
          </span>
        </button>

        {/* 6. Lista RDA */}
        <button
          ref={setItemRef('rda')}
          type="button"
          id="bottom-nav-rda"
          onClick={() => setActiveTab('rda')}
          className={btnClass('rda')}
        >
          <ClipboardList className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.rda')}
          </span>
        </button>

        {/* 7. Equipamento */}
        <button
          ref={setItemRef('equipamentos')}
          type="button"
          id="bottom-nav-equipamento"
          onClick={() => setActiveTab('equipamentos')}
          className={btnClass('equipamentos')}
        >
          <Truck className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.equipamento')}
          </span>
        </button>

        {/* 8. Buscar */}
        <button
          ref={setItemRef('search')}
          type="button"
          id="bottom-nav-buscar"
          onClick={() => setActiveTab('search')}
          className={btnClass('search')}
        >
          <Search className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.search')}
          </span>
        </button>

        {/* 8. Relatórios */}
        <button
          ref={setItemRef('reports')}
          type="button"
          id="bottom-nav-relatorios"
          onClick={() => setActiveTab('reports')}
          className={btnClass('reports')}
        >
          <BarChart2 className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.reports')}
          </span>
        </button>

        {/* 9. Definições */}
        <button
          ref={setItemRef('settings')}
          type="button"
          id="bottom-nav-definicoes"
          onClick={() => setActiveTab('settings')}
          className={btnClass('settings')}
        >
          <Settings className="w-4.5 h-4.5 sm:w-5 sm:h-5 mb-0.5 shrink-0" />
          <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
            {t('bottomNav.settings')}
          </span>
        </button>

        {/* 10. Atividade (apenas ADMIN) */}
        {canAccessActivityView(userRole) && (
          <button
            ref={setItemRef('activity')}
            type="button"
            id="bottom-nav-activity"
            onClick={() => setActiveTab('activity')}
            className={btnClass('activity')}
          >
            <span className="relative mb-0.5 shrink-0">
              <Activity className="w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0" />
              {unreadActivityCount > 0 && (
                <span
                  className={`absolute -top-1.5 -right-2.5 z-20 px-1 min-w-[15px] h-3.5 rounded-full text-[8.5px] font-extrabold flex items-center justify-center tabular-nums ring-1 ring-white dark:ring-slate-900 ${
                    activeTab === 'activity'
                      ? 'bg-[#0f172a] text-[#d4f542]'
                      : 'bg-[#d4f542] text-[#0f172a]'
                  }`}
                >
                  {unreadActivityCount > 99 ? '99+' : unreadActivityCount}
                </span>
              )}
            </span>
            <span className="text-[10px] sm:text-[11px] leading-tight whitespace-nowrap text-center">
              {t('nav.activity')}
            </span>
          </button>
        )}
      </div>
    </nav>
  );
};
