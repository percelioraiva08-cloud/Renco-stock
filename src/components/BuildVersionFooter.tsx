import React, { useMemo } from 'react';
import { getRunningAppVersion, getRunningAppBuiltAt } from '../utils/appVersion';
import { getActiveLocale } from '../i18n/formatters';

interface BuildVersionFooterProps {
  variant?: 'inline' | 'floating';
}

function formatBuildTimestamp(iso: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(getActiveLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

/**
 * Pequeno rodapé discreto com a versão e a data/hora do build atual
 * para confirmação imediata de que a última atualização foi carregada.
 */
export const BuildVersionFooter: React.FC<BuildVersionFooterProps> = ({ variant = 'inline' }) => {
  const version = useMemo(() => getRunningAppVersion() || 'v3.9.3', []);
  const builtAtIso = useMemo(() => getRunningAppBuiltAt(), []);
  const builtAtLabel = useMemo(() => formatBuildTimestamp(builtAtIso), [builtAtIso]);

  if (variant === 'floating') {
    return (
      <footer
        id="app-build-version-footer"
        className="fixed bottom-2 inset-x-0 z-30 pointer-events-none flex justify-center px-3"
      >
        <div className="pointer-events-auto px-3 py-1 rounded-full bg-slate-900/75 text-slate-300 border border-white/10 backdrop-blur-md text-[10px] font-mono tracking-tight shadow-sm">
          <span>RENCO Stock</span>
          <span className="mx-1.5 text-slate-500">•</span>
          <span className="font-bold text-slate-100">{version}</span>
          {builtAtLabel && (
            <>
              <span className="mx-1.5 text-slate-500">•</span>
              <span>Build {builtAtLabel}</span>
            </>
          )}
        </div>
      </footer>
    );
  }

  return (
    <footer
      id="app-build-version-footer"
      className="w-full px-4 sm:px-6 py-2.5 border-t border-slate-200/70 dark:border-white/10 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2 bg-white/40 dark:bg-slate-950/30"
    >
      <span>RENCO Moçambique — Gestão de Stock</span>
      <span className="flex items-center gap-1.5">
        <span className="font-bold text-slate-700 dark:text-slate-200">{version}</span>
        {builtAtLabel && (
          <>
            <span className="text-slate-400">•</span>
            <span>Build {builtAtLabel}</span>
          </>
        )}
      </span>
    </footer>
  );
};
