import React, { useState, useRef, useEffect } from 'react';
import { Building2, ChevronDown, Check, Sparkles, MapPin, Lock } from 'lucide-react';
import { ArmazemAccess, WarehouseContext } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface WarehouseSelectorProps {
  activeWarehouseContext?: WarehouseContext;
  setActiveWarehouseContext?: (ctx: WarehouseContext) => void;
  userArmazemAcesso?: ArmazemAccess;
  userRole?: string;
  variant?: 'compact' | 'pills' | 'dropdown';
  className?: string;
}

export const WAREHOUSE_OPTIONS: {
  key: WarehouseContext;
  label: string;
  labelKey: string;
  shortLabel: string;
  shortLabelKey?: string;
  icon: string;
  colorClass: string;
  bgBadge: string;
}[] = [
  {
    key: 'PEMBA',
    label: 'Armazém Pemba',
    labelKey: 'shell.warehousePemba',
    shortLabel: 'Pemba',
    icon: '🏛️',
    colorClass: 'text-blue-600 dark:text-blue-400',
    bgBadge: 'bg-blue-50 dark:bg-blue-950/60 text-blue-900 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
  {
    key: 'AFUNGI',
    label: 'Armazém Afungi',
    labelKey: 'shell.warehouseAfungi',
    shortLabel: 'Afungi',
    icon: '🌊',
    colorClass: 'text-purple-600 dark:text-purple-400',
    bgBadge: 'bg-purple-50 dark:bg-purple-950/60 text-purple-900 dark:text-purple-300 border-purple-200 dark:border-purple-800',
  },
  {
    key: 'MAPUTO',
    label: 'Armazém Maputo',
    labelKey: 'shell.warehouseMaputo',
    shortLabel: 'Maputo',
    icon: '🏙️',
    colorClass: 'text-emerald-600 dark:text-emerald-400',
    bgBadge: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  {
    key: 'ALL',
    label: 'Armazém Moçambique (Global)',
    labelKey: 'shell.warehouseMzGlobal',
    shortLabel: 'Armazém Moçambique',
    shortLabelKey: 'shell.warehouseMozambique',
    icon: '🇲🇿',
    colorClass: 'text-amber-600 dark:text-amber-400',
    bgBadge: 'bg-amber-500/20 text-amber-950 dark:text-amber-300 border-amber-500/40',
  },
];

export const WarehouseSelector: React.FC<WarehouseSelectorProps> = ({
  activeWarehouseContext = 'PEMBA',
  setActiveWarehouseContext,
  userArmazemAcesso = 'AMBOS',
  userRole = 'ADMIN',
  variant = 'compact',
  className = '',
}) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Fecha o menu flutuante ao clicar fora
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Verifica se o utilizador tem autorização multi-armazém
  const canSwitchWarehouse =
    userArmazemAcesso === 'AMBOS' ||
    userArmazemAcesso === 'TODOS' ||
    userRole === 'ADMIN' ||
    userRole === 'MANAGER';

  const currentOption =
    WAREHOUSE_OPTIONS.find((opt) => opt.key === activeWarehouseContext) || WAREHOUSE_OPTIONS[0];

  // Se o utilizador tiver acesso restrito a um único armazém
  if (!canSwitchWarehouse) {
    const singleLocKey: WarehouseContext =
      userArmazemAcesso === 'AFUNGI' ? 'AFUNGI' : userArmazemAcesso === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
    const singleOption = WAREHOUSE_OPTIONS.find((opt) => opt.key === singleLocKey) || WAREHOUSE_OPTIONS[0];

    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border shadow-xs ${singleOption.bgBadge} ${className}`}
        title={t('shell.fixedAccessTo', { warehouse: t(singleOption.labelKey) })}
      >
        <span>{singleOption.icon}</span>
        <span>{singleOption.shortLabelKey ? t(singleOption.shortLabelKey) : singleOption.shortLabel}</span>
        <Lock className="w-3 h-3 text-slate-400 shrink-0" />
      </div>
    );
  }

  // Varianta em Pills / Botões lado a lado
  if (variant === 'pills') {
    return (
      <div className={`inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 ${className}`}>
        {WAREHOUSE_OPTIONS.map((opt) => {
          const isActive = activeWarehouseContext === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              onClick={() => setActiveWarehouseContext && setActiveWarehouseContext(opt.key)}
              className={`px-2.5 py-1 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{opt.icon}</span>
              <span>{opt.shortLabelKey ? t(opt.shortLabelKey) : opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  // Varianta Padrão Compacta / Dropdown Customizado com Animação
  return (
    <div ref={dropdownRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        id="warehouse-selector-trigger-btn"
        onClick={() => setIsOpen(!isOpen)}
        className={`inline-flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl text-xs font-black border transition cursor-pointer shadow-2xs hover:shadow-xs ${currentOption.bgBadge}`}
        title={t('shell.switchWarehouseContext')}
      >
        <span className="flex items-center gap-1">
          <span>{currentOption.icon}</span>
          <span className="hidden sm:inline">{currentOption.shortLabelKey ? t(currentOption.shortLabelKey) : currentOption.shortLabel}</span>
          <span className="sm:hidden">{currentOption.key}</span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Menu Flutuante de Seleção */}
      {isOpen && (
        <div className="glass-popover absolute left-0 mt-1.5 w-52 rounded-2xl p-1.5 z-50 animate-in fade-in zoom-in-95">
          <div className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-200/70 dark:border-white/10 mb-1 flex items-center justify-between">
            <span>{t('shell.selectWarehouse')}</span>
            <Sparkles className="w-3 h-3 text-amber-500" />
          </div>

          <div className="space-y-0.5">
            {WAREHOUSE_OPTIONS.map((opt) => {
              const isSelected = activeWarehouseContext === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    if (setActiveWarehouseContext) setActiveWarehouseContext(opt.key);
                    setIsOpen(false);
                  }}
                  className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold text-left transition flex items-center justify-between cursor-pointer ${
                    isSelected
                      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-300 font-black'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-base">{opt.icon}</span>
                    <div className="flex flex-col">
                      <span className="leading-tight">{t(opt.labelKey)}</span>
                      <span className="text-[9px] text-slate-400 font-normal">
                        {opt.key === 'ALL' ? t('shell.allWarehouses') : t('shell.operationsIn', { location: opt.shortLabel })}
                      </span>
                    </div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
