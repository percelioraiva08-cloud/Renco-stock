import React, { useState, useRef, useEffect } from 'react';
import { Globe, Check, ChevronDown, CheckCircle2, Sparkles } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { Language } from '../i18n/types';

interface LanguageSelectorProps {
  variant?: 'compact' | 'full' | 'dropdown' | 'sidebar' | 'settings';
  className?: string;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  variant = 'compact',
  className = '',
}) => {
  const { language, setLanguage, currentLanguage, supportedLanguages, t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [lastChanged, setLastChanged] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectLanguage = (code: Language, nativeLabel: string) => {
    setLanguage(code);
    setLastChanged(nativeLabel);
    setTimeout(() => setLastChanged(null), 3500);
  };

  if (variant === 'settings') {
    return (
      <div className={`space-y-4 ${className}`}>
        {lastChanged && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 text-xs flex items-center justify-between animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-bold">
                {t('common.success')}: {currentLanguage.flag} {lastChanged} {t('common.active')}!
              </span>
            </div>
            <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-emerald-600 text-white font-bold">
              {language.toUpperCase()}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {supportedLanguages.map((lang) => {
            const isSelected = lang.code === language;
            const localizedLabel = t(lang.labelKey);
            const localizedDesc = t(lang.descriptionKey);
            return (
              <button
                key={lang.code}
                type="button"
                id={`settings-lang-btn-${lang.code}`}
                onClick={() => handleSelectLanguage(lang.code, lang.nativeLabel)}
                className={`relative flex flex-col justify-between p-4 rounded-2xl border-2 text-left transition-all cursor-pointer group ${
                  isSelected
                    ? 'bg-amber-500/10 dark:bg-amber-500/20 border-amber-500 text-amber-950 dark:text-amber-100 shadow-md ring-2 ring-amber-500/30'
                    : 'bg-white dark:bg-slate-800/80 border-gray-200 dark:border-slate-700 hover:border-amber-400/80 text-gray-700 dark:text-slate-200 hover:bg-gray-50/80 dark:hover:bg-slate-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-2.5">
                    <span className="text-3xl leading-none drop-shadow-xs">{lang.flag}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-700 text-gray-600 dark:text-slate-300 font-bold">
                        {lang.region}
                      </span>
                      {isSelected ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-500 text-slate-950 shadow-2xs">
                          <Check className="w-3 h-3 stroke-[3]" />
                          <span>{t('languageSelector.activeBadge')}</span>
                        </span>
                      ) : (
                        <span className="w-4 h-4 rounded-full border border-gray-300 dark:border-slate-600 group-hover:border-amber-500 flex items-center justify-center transition" />
                      )}
                    </div>
                  </div>

                  <h5 className="text-sm font-black tracking-tight leading-tight text-gray-900 dark:text-white">
                    {lang.nativeLabel}
                  </h5>
                  <p className="text-xs font-semibold text-gray-500 dark:text-slate-400 mt-0.5">
                    {localizedLabel} ({lang.code.toUpperCase()})
                  </p>

                  <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                    {localizedDesc}
                  </p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-gray-100 dark:border-slate-700/60 flex items-center justify-between text-[11px]">
                  <span className="font-mono text-[10px] text-gray-400 dark:text-slate-500">
                    {t('languageSelector.codeLabel')}:{' '}
                    <strong className="text-gray-700 dark:text-slate-300">{lang.code}</strong>
                  </span>
                  <span
                    className={`font-bold transition ${
                      isSelected
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-gray-400 group-hover:text-amber-600 dark:group-hover:text-amber-400'
                    }`}
                  >
                    {isSelected
                      ? t('languageSelector.selected')
                      : t('languageSelector.select')}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/80 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="text-xs font-bold text-gray-900 dark:text-white">
                {t('languageSelector.livePreviewTitle', {
                  language: `${currentLanguage.nativeLabel} ${currentLanguage.flag}`,
                })}
              </span>
            </div>
            <span className="text-[10px] text-slate-500 dark:text-slate-400">
              {t('languageSelector.savedInBrowser')}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
              <p className="text-[10px] text-gray-400 uppercase font-mono">
                {t('languageSelector.previewNav')}:
              </p>
              <p className="font-bold text-gray-800 dark:text-slate-100 truncate mt-0.5">
                {t('nav.inventory')}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
              <p className="text-[10px] text-gray-400 uppercase font-mono">
                {t('languageSelector.previewAction')}:
              </p>
              <p className="font-bold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">
                {t('actions.registerEntrada')}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
              <p className="text-[10px] text-gray-400 uppercase font-mono">
                {t('languageSelector.previewStatus')}:
              </p>
              <p className="font-bold text-blue-600 dark:text-blue-400 truncate mt-0.5">
                {t('status.stockNormal')}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
              <p className="text-[10px] text-gray-400 uppercase font-mono">
                {t('languageSelector.previewSearch')}:
              </p>
              <p className="font-bold text-gray-700 dark:text-slate-300 truncate mt-0.5">
                {t('common.search')}...
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'full') {
    return (
      <div className={`grid grid-cols-2 sm:grid-cols-4 gap-2.5 ${className}`}>
        {supportedLanguages.map((lang) => {
          const isSelected = lang.code === language;
          return (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleSelectLanguage(lang.code, lang.nativeLabel)}
              className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                isSelected
                  ? 'bg-amber-500/10 dark:bg-amber-500/20 border-amber-500 text-amber-950 dark:text-amber-200 font-bold shadow-xs ring-1 ring-amber-500/50'
                  : 'bg-white dark:bg-slate-800/80 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <span className="text-2xl shrink-0">{lang.flag}</span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold leading-tight truncate">{lang.nativeLabel}</p>
                <p className="text-[10px] text-gray-400 dark:text-slate-400 uppercase font-mono tracking-wider">
                  {t(lang.labelKey)} ({lang.code})
                </p>
              </div>
              {isSelected && <Check className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />}
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'sidebar') {
    return (
      <div className={`relative ${className}`} ref={containerRef}>
        <div className="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-900 dark:bg-[#101b30] border border-slate-800 dark:border-[#203456]">
          <div className="flex items-center gap-1.5 text-[11px] text-gray-400 font-bold">
            <Globe className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('languageSelector.label')}</span>
          </div>
          <div className="flex items-center gap-1">
            {supportedLanguages.map((lang) => {
              const isSelected = lang.code === language;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handleSelectLanguage(lang.code, lang.nativeLabel)}
                  title={`${lang.nativeLabel} (${t(lang.labelKey)})`}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase transition cursor-pointer flex items-center gap-1 ${
                    isSelected
                      ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                      : 'text-gray-400 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <span className="text-[11px] leading-none">{lang.flag}</span>
                  <span>{lang.code}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      <button
        type="button"
        id="language-selector-btn"
        onClick={() => setIsOpen(!isOpen)}
        className="h-8 sm:h-9 px-2 sm:px-2.5 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-gray-300/80 dark:border-slate-700 text-gray-800 dark:text-slate-200 flex items-center gap-1.5 transition-all text-xs font-semibold cursor-pointer shadow-2xs select-none"
        title={t('languageSelector.tooltip')}
        aria-label={t('languageSelector.tooltip')}
      >
        <span className="text-sm leading-none">{currentLanguage.flag}</span>
        <span className="font-mono text-[11px] font-bold uppercase">{currentLanguage.code}</span>
        <ChevronDown className="w-3 h-3 text-gray-400 dark:text-slate-400" />
      </button>

      {isOpen && (
        <div
          className="absolute right-0 mt-1.5 w-52 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-gray-200 dark:border-slate-800 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100"
          role="menu"
        >
          <div className="px-3 py-1.5 text-[10px] font-bold text-gray-400 dark:text-slate-500 uppercase tracking-wider border-b border-gray-100 dark:border-slate-800 mb-1 flex items-center justify-between">
            <span>{t('languageSelector.menuHeading')}</span>
            <Globe className="w-3 h-3 text-amber-500" />
          </div>
          {supportedLanguages.map((lang) => {
            const isSelected = lang.code === language;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => {
                  handleSelectLanguage(lang.code, lang.nativeLabel);
                  setIsOpen(false);
                }}
                className={`w-full px-3 py-2 text-xs flex items-center justify-between text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 font-bold'
                    : 'text-gray-700 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-lg leading-none">{lang.flag}</span>
                  <div>
                    <span className="block leading-tight font-semibold">{lang.nativeLabel}</span>
                    <span className="text-[10px] text-gray-400 dark:text-slate-500 block font-normal leading-tight">
                      {t(lang.labelKey)} ({lang.region})
                    </span>
                  </div>
                </div>
                {isSelected && <Check className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
