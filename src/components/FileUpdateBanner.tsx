import React from 'react';
import { Sparkles, RefreshCw, X, ArrowDown, FileSpreadsheet, CheckCircle2 } from 'lucide-react';
import { MasterFileStatus } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface FileUpdateBannerProps {
  serverStatus: MasterFileStatus | null;
  isApplying: boolean;
  onApplyUpdate: () => void;
  onDismiss: () => void;
}

export const FileUpdateBanner: React.FC<FileUpdateBannerProps> = ({
  serverStatus,
  isApplying,
  onApplyUpdate,
  onDismiss,
}) => {
  const { t } = useLanguage();
  if (!serverStatus) return null;

  const author = serverStatus.updatedBy || 'Warehouse Manager (Percélio)';
  const itemCount = serverStatus.itemCount || 0;
  const fileName = serverStatus.fileName || 'Ficheiro Mestre';

  return (
    <aside
      id="file-update-available-banner"
      role="region"
      aria-label={t('shell.fileUpdateAvailable')}
      className="bg-linear-to-r from-blue-700 via-indigo-700 to-blue-800 text-white shadow-md border-b border-blue-600/60 sticky top-14 sm:top-16 z-30 transition-all duration-300 animate-in fade-in slide-in-from-top-2"
    >
      <div className="w-full px-3 sm:px-6 lg:px-8 py-2 sm:py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2">
        {/* Left: Icon & Description */}
        <div className="flex items-center gap-2 sm:gap-3 w-full sm:w-auto min-w-0">
          <div className="relative shrink-0 flex items-center justify-center w-8 h-8 rounded-full bg-amber-400 text-slate-950 font-black shadow-xs ring-2 ring-amber-300/60 animate-pulse">
            <Sparkles className="w-4 h-4 text-slate-950" />
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full ring-2 ring-blue-800" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider bg-amber-400/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-400/40">
                {t('shell.newFileVersion')}</span>
              <span className="text-[11px] sm:text-xs font-bold text-blue-100 truncate">
                {author} {t('shell.improvedStockData')}</span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-blue-200 truncate mt-0.5">
              <strong className="text-white font-mono">{itemCount.toLocaleString()} {t('cat.totalItems')}</strong> {t('shell.inSheetDot')} <span className="text-blue-100/90 italic">{fileName}</span>
            </p>
          </div>
        </div>

        {/* Right: Quick 1-tap Actions (Super prático no celular e PC) */}
        <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto justify-end shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-blue-600/40">
          <button
            type="button"
            id="apply-file-update-now-btn"
            onClick={onApplyUpdate}
            disabled={isApplying}
            title={t('shell.loadNewFileInstantly')}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-white font-bold text-xs shadow-sm hover:shadow transition transform active:scale-95 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isApplying ? 'animate-spin' : ''}`} />
            <span>{isApplying ? t('update.updating') : t('update.button')}</span>
            {!isApplying && (
              <span className="bg-emerald-700/60 text-[9px] px-1 py-0.2 rounded font-mono">
                {t('shell.oneClick')}</span>
            )}
          </button>

          <button
            type="button"
            id="dismiss-file-update-btn"
            onClick={onDismiss}
            title={t('shell.remindLater')}
            className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-blue-600/50 transition cursor-pointer"
            aria-label={t('shell.dismissWarning')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
