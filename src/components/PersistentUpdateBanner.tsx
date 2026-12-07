import React from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface PersistentUpdateBannerProps {
  visible: boolean;
  version?: string;
  isUpdating?: boolean;
  onUpdateNow: () => void;
}

/**
 * Notificação persistente na parte inferior do ecrã quando o Service Worker
 * ou o servidor deteta uma nova versão disponível.
 * Sem botão de fechar para garantir que o utilizador não ignore a atualização.
 */
export const PersistentUpdateBanner: React.FC<PersistentUpdateBannerProps> = ({
  visible,
  version,
  isUpdating = false,
  onUpdateNow,
}) => {
  const { t } = useLanguage();

  if (!visible) return null;

  return (
    <div
      id="persistent-sw-update-banner"
      role="alert"
      aria-live="assertive"
      className="fixed bottom-20 lg:bottom-5 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[95] sm:w-full sm:max-w-xl pointer-events-auto"
    >
      <div className="bg-slate-950/95 dark:bg-slate-900/98 text-white border-2 border-[#c8f542] rounded-2xl shadow-2xl shadow-slate-950/60 backdrop-blur-md px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#c8f542]/15 border border-[#c8f542]/50 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-[#c8f542]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-black tracking-tight text-white">
                {t('swUpdate.title')}
              </span>
              {version && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-white/10 text-[#c8f542] border border-[#c8f542]/30">
                  {version}
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-300 leading-snug mt-0.5">
              {t('swUpdate.description')}
            </p>
          </div>
        </div>

        <button
          id="persistent-sw-update-now-btn"
          type="button"
          onClick={onUpdateNow}
          disabled={isUpdating}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#c8f542] hover:bg-[#d7ff62] active:scale-[0.98] disabled:opacity-65 text-slate-950 text-xs sm:text-sm font-black shadow-lg shadow-[#c8f542]/20 transition cursor-pointer shrink-0 whitespace-nowrap"
        >
          <RefreshCw className={`w-4 h-4 shrink-0 ${isUpdating ? 'animate-spin' : ''}`} />
          <span>{isUpdating ? t('settings.updating') : t('swUpdate.updateNowBtn')}</span>
        </button>
      </div>
    </div>
  );
};
