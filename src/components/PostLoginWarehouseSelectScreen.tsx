import React from 'react';
import { Building2, Globe, ShieldCheck, LogOut, ArrowRight, MapPin } from 'lucide-react';
import { AppUser, WarehouseContext } from '../types';
import { RencoLogo } from './RencoLogo';
import { WAREHOUSE_OPTIONS } from './WarehouseSelector';
import { useLanguage } from '../i18n/LanguageContext';

interface PostLoginWarehouseSelectScreenProps {
  currentUser: AppUser;
  onSelectWarehouse: (context: WarehouseContext) => void;
  onLogout: () => void;
}

export const PostLoginWarehouseSelectScreen: React.FC<PostLoginWarehouseSelectScreenProps> = ({
  currentUser,
  onSelectWarehouse,
  onLogout,
}) => {
  const { t } = useLanguage();

  const userAccess = currentUser.armazemAcesso || 'PEMBA';
  const isAdmin = currentUser.funcao === 'ADMIN';
  const isManager = currentUser.funcao === 'MANAGER';
  const hasGlobal = isAdmin || isManager || userAccess === 'AMBOS' || userAccess === 'TODOS';

  const availableOptions = WAREHOUSE_OPTIONS.filter((opt) => {
    if (hasGlobal) return true;
    if (userAccess === 'AFUNGI') return opt.key === 'AFUNGI';
    if (userAccess === 'MAPUTO') return opt.key === 'MAPUTO';
    return opt.key === 'PEMBA';
  });

  const getWarehouseCardStyle = (key: WarehouseContext) => {
    switch (key) {
      case 'PEMBA':
        return 'bg-blue-950/50 hover:bg-blue-900/60 border-blue-800/70 hover:border-blue-400 text-blue-100';
      case 'AFUNGI':
        return 'bg-purple-950/50 hover:bg-purple-900/60 border-purple-800/70 hover:border-purple-400 text-purple-100';
      case 'MAPUTO':
        return 'bg-emerald-950/50 hover:bg-emerald-900/60 border-emerald-800/70 hover:border-emerald-400 text-emerald-100';
      case 'ALL':
      default:
        return 'bg-amber-950/50 hover:bg-amber-900/60 border-amber-800/70 hover:border-amber-400 text-amber-100';
    }
  };

  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-br from-slate-950 via-[#0d1527] to-slate-900 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 lg:p-10 select-none relative overflow-x-hidden">
      {/* Background glow effects */}
      <div className="absolute top-1/4 -left-32 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 -right-32 w-80 h-80 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-5xl xl:max-w-6xl relative z-10 space-y-5 sm:space-y-6">
        {/* Header Adaptável */}
        <div className="text-center space-y-2.5">
          <div className="relative inline-flex items-center justify-center mb-1">
            <div className="absolute -inset-2 rounded-[28px] bg-gradient-to-tr from-amber-500/25 via-orange-500/15 to-amber-300/20 blur-xl opacity-75 pointer-events-none" />
            <div className="relative inline-flex items-center justify-center p-1.5 rounded-[24px] bg-gradient-to-b from-amber-400/30 via-white/10 to-orange-500/15 border border-amber-400/35 shadow-2xl shadow-amber-500/15 backdrop-blur-md">
              <RencoLogo
                size="xl"
                circle={false}
                className="border-amber-400/40 shadow-inner"
              />
            </div>
          </div>
          <h1 className="text-lg sm:text-2xl font-black uppercase tracking-wider text-white">
            {t('shell.selectWarehouseContextUpper')}</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {t('shell.authenticatedAs')} <strong className="text-white uppercase">{currentUser.nome}</strong> ({currentUser.funcao}{t('shell.selectWarehouseSuffix')}</p>
        </div>

        {/* Warehouse Cards Grid Responsivo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {availableOptions.map((opt) => {
            const cardStyle = getWarehouseCardStyle(opt.key);
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => onSelectWarehouse(opt.key)}
                className={`group relative p-4 sm:p-5 border rounded-2xl text-left transition-all duration-200 cursor-pointer shadow-lg hover:shadow-xl flex flex-col justify-between min-h-[130px] sm:min-h-[150px] space-y-3 uppercase tracking-wide ${cardStyle}`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center text-base shadow-inner group-hover:scale-105 transition-transform">
                    {opt.icon}
                  </div>
                  <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-white border border-white/20 flex items-center gap-1">
                    <span>{t('shell.accessUpper')}</span>
                    <ArrowRight className="w-2.5 h-2.5 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>

                <div>
                  <h3 className="text-xs sm:text-sm font-black text-white group-hover:text-amber-300 transition-colors">
                    {opt.label}
                  </h3>
                  <p className="text-[9px] sm:text-[10px] text-slate-300/80 mt-0.5 font-normal normal-case">
                    {opt.key === 'ALL'
                      ? t('shell.consolidatedAllWhDesc')
                      : `Gestão dedicada de stock e operações em ${opt.shortLabel}`}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer Logout Compacto */}
        <div className="pt-2 flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-800/80 uppercase">
          <span>{t('shell.secureSessionUpper')}</span>
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1 text-rose-400 hover:text-rose-300 font-bold transition cursor-pointer px-2.5 py-1 rounded-lg hover:bg-rose-500/10"
          >
            <LogOut className="w-3 h-3" />
            <span>{t('shell.signOutUpper')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
