import React from 'react';
import { FilePlus, ArrowDownLeft, ArrowUpRight, ClipboardList } from 'lucide-react';
import { UserRole } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface ActionCardsProps {
  onOpenCreateRDA: () => void;
  onOpenEntrada: () => void;
  onOpenSaida: () => void;
  onOpenRDA: () => void;
  pendingRDA: number;
  userRole: UserRole;
}

export const ActionCards: React.FC<ActionCardsProps> = React.memo(({
  onOpenCreateRDA,
  onOpenEntrada,
  onOpenSaida,
  onOpenRDA,
  pendingRDA,
  userRole,
}) => {
  const { t } = useLanguage();
  const isReadOnly = userRole === 'LEITOR';

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-3.5 w-full">
      {/* 1. CRIAR RDA (Emitir Nova Requisição / Roxo) */}
      <button
        type="button"
        id="action-btn-create-rda"
        onClick={onOpenCreateRDA}
        disabled={isReadOnly}
        className={`w-full group bg-[#7c3aed]/90 dark:bg-[#7c3aed]/75 hover:bg-[#6d28d9] dark:hover:bg-[#7c3aed]/90 backdrop-blur-xl text-white rounded-2xl border border-purple-400/30 hover:border-purple-300/60 py-2 sm:py-3.5 px-1 sm:px-3 flex flex-col items-center justify-center text-center shadow-lg shadow-purple-950/20 hover:shadow-xl hover:shadow-purple-900/30 transition-all duration-200 ${
          isReadOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]'
        }`}
      >
        <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-white/15 group-hover:bg-white/25 border border-white/20 flex items-center justify-center mb-1 sm:mb-2 transition-colors shrink-0">
          <FilePlus className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white stroke-[2.8]" />
        </div>
        <h3 className="text-[10px] sm:text-base font-black uppercase tracking-tight sm:tracking-wider text-white leading-tight">
          {t('actions.createRda')}
        </h3>
        <p className="text-[8px] sm:text-[11px] text-purple-100 font-medium mt-0.5 opacity-90 leading-tight truncate max-w-full">
          {t('actions.createRdaSub')}
        </p>
      </button>

      {/* 2. REGISTAR ENTRADA (+ Stock / Verde) */}
      <button
        type="button"
        id="action-btn-entrada"
        onClick={onOpenEntrada}
        disabled={isReadOnly}
        className={`w-full group bg-[#047857]/90 dark:bg-[#047857]/75 hover:bg-[#065f46] dark:hover:bg-[#059669]/90 backdrop-blur-xl text-white rounded-2xl border border-emerald-400/30 hover:border-emerald-300/60 py-2 sm:py-3.5 px-1 sm:px-3 flex flex-col items-center justify-center text-center shadow-lg shadow-emerald-950/20 hover:shadow-xl hover:shadow-emerald-900/30 transition-all duration-200 ${
          isReadOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]'
        }`}
      >
        <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-white/15 group-hover:bg-white/25 border border-white/20 flex items-center justify-center mb-1 sm:mb-2 transition-colors shrink-0">
          <ArrowDownLeft className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white stroke-[2.8]" />
        </div>
        <h3 className="text-[10px] sm:text-base font-black uppercase tracking-tight sm:tracking-wider text-white leading-tight">
          {t('actions.registerEntrada')}
        </h3>
        <p className="text-[8px] sm:text-[11px] text-emerald-100 font-medium mt-0.5 opacity-90 leading-tight truncate max-w-full">
          {t('actions.registerEntradaSub')}
        </p>
      </button>

      {/* 3. REGISTAR SAÍDA (- Consumo / Laranja) */}
      <button
        type="button"
        id="action-btn-saida"
        onClick={onOpenSaida}
        disabled={isReadOnly}
        className={`w-full group bg-[#ea580c]/90 dark:bg-[#ea580c]/75 hover:bg-[#c2410c] dark:hover:bg-[#ea580c]/90 backdrop-blur-xl text-white rounded-2xl border border-orange-400/30 hover:border-orange-300/60 py-2 sm:py-3.5 px-1 sm:px-3 flex flex-col items-center justify-center text-center shadow-lg shadow-orange-950/20 hover:shadow-xl hover:shadow-orange-900/30 transition-all duration-200 ${
          isReadOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]'
        }`}
      >
        <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-white/15 group-hover:bg-white/25 border border-white/20 flex items-center justify-center mb-1 sm:mb-2 transition-colors shrink-0">
          <ArrowUpRight className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white stroke-[2.8]" />
        </div>
        <h3 className="text-[10px] sm:text-base font-black uppercase tracking-tight sm:tracking-wider text-white leading-tight">
          {t('actions.registerSaida')}
        </h3>
        <p className="text-[8px] sm:text-[11px] text-orange-100 font-medium mt-0.5 opacity-90 leading-tight truncate max-w-full">
          {t('actions.registerSaidaSub')}
        </p>
      </button>

      {/* 4. GESTÃO DE RDA (Lista & Compras / Azul) */}
      <button
        type="button"
        id="action-btn-rda"
        onClick={onOpenRDA}
        className="w-full group relative bg-[#1d4ed8]/90 dark:bg-[#1d4ed8]/75 hover:bg-[#1e40af] dark:hover:bg-[#2563eb]/90 backdrop-blur-xl text-white rounded-2xl border border-blue-400/30 hover:border-blue-300/60 py-2 sm:py-3.5 px-1 sm:px-3 flex flex-col items-center justify-center text-center shadow-lg shadow-blue-950/20 hover:shadow-xl hover:shadow-blue-900/30 transition-all duration-200 cursor-pointer hover:-translate-y-0.5 active:scale-[0.99]"
      >
        {/* Lime Pending Badge on Top-Right */}
        <div className="absolute top-1 right-1 sm:top-2 sm:right-2 bg-[#c8f542] text-slate-950 font-extrabold text-[7.5px] sm:text-xs px-1.5 sm:px-2 py-0.2 sm:py-0.5 rounded-full shadow-sm">
          {pendingRDA > 0 ? `${pendingRDA} ${t('actions.pending')}` : `2 ${t('actions.pending')}`}
        </div>

        <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-full bg-white/15 group-hover:bg-white/25 border border-white/20 flex items-center justify-center mb-1 sm:mb-2 transition-colors shrink-0">
          <ClipboardList className="w-3.5 h-3.5 sm:w-5 sm:h-5 text-white stroke-[2.3]" />
        </div>
        <h3 className="text-[10px] sm:text-base font-black uppercase tracking-tight sm:tracking-wider text-white leading-tight">
          {t('actions.manageRda')}
        </h3>
        <p className="text-[8px] sm:text-[11px] text-blue-100 font-medium mt-0.5 opacity-90 leading-tight truncate max-w-full">
          {t('actions.manageRdaSub')}
        </p>
      </button>
    </div>
  );
});
