import React from 'react';
import {
  Smartphone,
  Download,
  Share,
  PlusSquare,
  CheckCircle2,
  X,
  Laptop,
  HelpCircle,
  ExternalLink,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useLanguage } from '../i18n/LanguageContext';

interface ModalPWAInstallProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ModalPWAInstall: React.FC<ModalPWAInstallProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (isInstallable) {
      const success = await install();
      if (success) {
        onClose();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg bg-white dark:bg-[#0f172a] rounded-2xl shadow-2xl border border-gray-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-slate-800/80 bg-linear-to-r from-blue-600 to-indigo-700 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-white shrink-0 shadow-inner">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black tracking-tight leading-tight">
                {t('pwa.title')}
              </h2>
              <p className="text-xs text-blue-100">
                {t('pwa.desc')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-sm text-gray-700 dark:text-slate-300">
          {/* Status Banner */}
          {isInstalled ? (
            <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div>
                <p className="font-bold text-emerald-900 dark:text-emerald-300 text-xs sm:text-sm">
                  {t('modals.pwaAlreadyInstalled')}</p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {t('modals.pwaRunningNativeMsg')}</p>
              </div>
            </div>
          ) : isInstallable ? (
            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Zap className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-bold text-xs sm:text-sm text-blue-900 dark:text-blue-200">
                  {t('modals.readyOneTapInstall')}</span>
              </div>
              <button
                onClick={handleInstallClick}
                className="w-full sm:w-auto px-4 py-2 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-black text-xs rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t('modals.installNow')}</span>
              </button>
            </div>
          ) : null}

          {/* Dúvida Frequente: Por que dá opção 'Adicionar como atalho'? */}
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
            <div className="flex items-start gap-2.5">
              <HelpCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 className="font-bold text-xs sm:text-sm text-amber-900 dark:text-amber-300">
                  {t('pwa.addShortcutQuery')}
                </h4>
                <p className="text-xs text-amber-800 dark:text-amber-200/90 leading-relaxed">
                  {t('pwa.installAdvice')}
                </p>
                <p className="text-[11px] text-amber-700 dark:text-amber-300/80 leading-relaxed">
                  {t('pwa.afterConfirm')}
                </p>
              </div>
            </div>
          </div>

          {/* Instruções Detalhadas para Android e iOS */}
          <div className="space-y-3 pt-1">
            <h4 className="font-extrabold text-xs uppercase tracking-wider text-gray-500 dark:text-slate-400">
              {t('pwa.stepByStep')}
            </h4>

            {/* Android (Google Chrome) */}
            <div className="p-3.5 rounded-xl border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-900/50 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-gray-900 dark:text-white">
                <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>{t('pwa.onAndroid')}</span>
              </div>
              <ol className="text-xs text-gray-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside pl-1 leading-relaxed">
                <li>
                  {t('pwa.chromeStepDots')}
                </li>
                <li>
                  {t('pwa.stepChrome1')}
                </li>
                <li>
                  {t('pwa.stepChrome2')}
                </li>
              </ol>
            </div>

            {/* iPhone / iPad (Safari) */}
            <div className="p-3.5 rounded-xl border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-900/50 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-gray-900 dark:text-white">
                <Share className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>{t('pwa.onIOS')}</span>
              </div>
              <ol className="text-xs text-gray-600 dark:text-slate-300 space-y-1.5 list-decimal list-inside pl-1 leading-relaxed">
                <li>
                  {t('pwa.openInSafari')}
                </li>
                <li>
                  {t('pwa.tapShare')}
                </li>
                <li>
                  {t('pwa.stepSafari')}
                </li>
              </ol>
            </div>

            {/* Computador (PC / Mac) */}
            <div className="p-3.5 rounded-xl border border-gray-200 dark:border-slate-800 bg-gray-50/70 dark:bg-slate-900/50 space-y-2">
              <div className="flex items-center gap-2 text-xs font-black text-gray-900 dark:text-white">
                <Laptop className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>{t('modals.onDesktopBrowser')}</span>
              </div>
              <p className="text-xs text-gray-600 dark:text-slate-300 leading-relaxed">
                {t('modals.desktopInstallStep')} <strong>{t('modals.install')}</strong> {t('b5.pwaDesktopHint')}</p>
            </div>
          </div>

          {/* Vantagens */}
          <div className="pt-1">
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2.5 rounded-lg bg-gray-100 dark:bg-slate-800/60 flex items-center gap-2 text-gray-700 dark:text-slate-300">
                <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                <span>{t('modals.instantOpen')}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-gray-100 dark:bg-slate-800/60 flex items-center gap-2 text-gray-700 dark:text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{t('modals.worksOffline')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-gray-100 dark:border-slate-800/80 bg-gray-50/90 dark:bg-slate-900/70 flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-200 dark:bg-slate-800 hover:bg-gray-300 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            {t('modals.understood')}</button>
        </div>
      </div>
    </div>
  );
};
