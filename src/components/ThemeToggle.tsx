import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../theme/ThemeContext';
import { useLanguage } from '../i18n/LanguageContext';

interface ThemeToggleProps {
  variant?: 'compact' | 'pill' | 'switch' | 'expanded';
  className?: string;
  showLabels?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  variant = 'compact',
  className = '',
  showLabels = false,
}) => {
  const { theme, isDark, toggleTheme, setTheme } = useTheme();
  const { t } = useLanguage();

  if (variant === 'pill') {
    return (
      <div
        className={`inline-flex items-center p-1 bg-gray-100 dark:bg-slate-800/90 rounded-full border border-gray-200 dark:border-slate-700/80 shadow-2xs ${className}`}
        role="group"
        aria-label={t('theme.appearanceTitle')}
      >
        <button
          type="button"
          onClick={() => setTheme('light')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
            !isDark
              ? 'bg-amber-400 text-slate-950 shadow-xs ring-1 ring-amber-500/30'
              : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
          }`}
          title={t('theme.switchToDay')}
        >
          <Sun className="w-3.5 h-3.5 text-amber-900 dark:text-amber-400" />
          <span>{t('theme.day')}</span>
        </button>

        <button
          type="button"
          onClick={() => setTheme('dark')}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold transition-all cursor-pointer ${
            isDark
              ? 'bg-blue-600 text-white shadow-xs ring-1 ring-blue-400/40'
              : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
          }`}
          title={t('theme.switchToNight')}
        >
          <Moon className="w-3.5 h-3.5 text-blue-200" />
          <span>{t('theme.night')}</span>
        </button>
      </div>
    );
  }

  if (variant === 'expanded') {
    return (
      <div className={`grid grid-cols-2 gap-2.5 sm:gap-3 ${className}`}>
        <button
          type="button"
          onClick={() => setTheme('light')}
          className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
            !isDark
              ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/20 shadow-sm ring-2 ring-amber-500/20'
              : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-gray-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300 flex items-center justify-center font-bold">
              <Sun className="w-5 h-5" />
            </div>
            {!isDark && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-400 text-slate-950">
                {t('theme.active')}
              </span>
            )}
          </div>
          <div>
            <h5 className="font-black text-sm text-gray-900 dark:text-white flex items-center gap-1">
              <span>☀️ {t('theme.dayMode')}</span>
              <span className="text-xs text-gray-500 dark:text-slate-400 font-medium">({t('theme.light')})</span>
            </h5>
            <p className="text-[11px] text-gray-600 dark:text-slate-400 mt-0.5 leading-tight">
              {t('theme.dayDesc')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTheme('dark')}
          className={`p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between ${
            isDark
              ? 'border-blue-500 bg-blue-950/20 dark:bg-blue-950/40 shadow-sm ring-2 ring-blue-500/20'
              : 'border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:border-gray-300 dark:hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 flex items-center justify-center font-bold">
              <Moon className="w-5 h-5" />
            </div>
            {isDark && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-blue-500 text-white">
                {t('theme.active')}
              </span>
            )}
          </div>
          <div>
            <h5 className="font-black text-sm text-gray-900 dark:text-white flex items-center gap-1">
              <span>🌙 {t('theme.nightMode')}</span>
              <span className="text-xs text-blue-400 font-medium">({t('theme.darkSoftBlue')})</span>
            </h5>
            <p className="text-[11px] text-gray-600 dark:text-slate-400 mt-0.5 leading-tight">
              {t('theme.nightDesc')}
            </p>
          </div>
        </button>
      </div>
    );
  }

  // Compact variant for Topbar
  return (
    <button
      type="button"
      id="theme-toggle-btn"
      onClick={toggleTheme}
      title={isDark ? t('theme.switchToDay') : t('theme.switchToNight')}
      aria-label={isDark ? t('theme.switchToDay') : t('theme.switchToNight')}
      className={`relative inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-full border transition-all duration-200 cursor-pointer text-xs font-bold shadow-2xs select-none ${
        isDark
          ? 'border-blue-500/40 bg-slate-800/90 text-blue-300 hover:bg-slate-800 hover:border-blue-400'
          : 'border-amber-300 bg-amber-50/90 text-amber-900 hover:bg-amber-100 hover:border-amber-400'
      } ${className}`}
    >
      <span className="relative flex items-center justify-center">
        {isDark ? (
          <Moon className="w-3.5 h-3.5 text-blue-400 shrink-0 transition-transform rotate-0" />
        ) : (
          <Sun className="w-3.5 h-3.5 text-amber-600 shrink-0 transition-transform rotate-0" />
        )}
      </span>
      <span className="hidden sm:inline text-[11px]">
        {isDark ? t('theme.night') : t('theme.day')}
      </span>
    </button>
  );
};
