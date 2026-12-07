import React, { useState, useMemo } from 'react';
import { X, Copy, Check, FileText, Terminal } from 'lucide-react';
import {
  getOfficialAppsScriptCode,
  isPembaAppsScriptTarget,
} from '../utils/appsScriptCode';
import { useLanguage } from '../i18n/LanguageContext';

interface AppsScriptCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  warehouseName?: string;
}

export const AppsScriptCodeModal: React.FC<AppsScriptCodeModalProps> = ({
  isOpen,
  onClose,
  warehouseName = 'Armazém Pemba',
}) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);

  const isPemba = useMemo(() => isPembaAppsScriptTarget(warehouseName), [warehouseName]);
  const scriptCode = useMemo(() => getOfficialAppsScriptCode(warehouseName), [warehouseName]);
  const versionTag = isPemba ? 'v3.1' : 'v3.0';

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(scriptCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
  };

  const handleDownload = () => {
    const blob = new Blob([scriptCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = isPemba
      ? 'Code_GoogleAppsScript_PEMBA_v3.1_RastreioRDA.gs'
      : `Code_GoogleAppsScript_${warehouseName.replace(/\s+/g, '_')}_v3.0.gs`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-50 to-blue-50/40 dark:from-slate-900 dark:to-blue-950/20">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-600 text-white shadow-xs">
              <Terminal className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {t('b4b.officialAppsScriptOpen')}{versionTag}) — {isPemba ? t('rdaTracking.pembaWarehouseMgmt') : warehouseName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isPemba
                  ? t('b4b.pembaExclusiveScriptNote')
                  : t('b4b.standardScriptNote')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content / Code Preview */}
        <div className="p-4 sm:p-5 flex-1 overflow-y-auto bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800 text-slate-400">
            <span>
              {t('b4b.fileCodeGsOpen')}{isPemba ? t('b4b.v31PembaExclusive') : `v3.0 — Armazém ${warehouseName}`})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownload}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{t('b4b.downloadGs')}</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="px-3.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? t('b4b.copiedClipboard') : t('b4b.copyAllCode')}</span>
              </button>
            </div>
          </div>

          <pre className="overflow-x-auto p-2 bg-slate-900/80 rounded-xl border border-slate-800 max-h-[50vh] select-all">
            <code>{scriptCode}</code>
          </pre>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between text-xs text-slate-500">
          <span>
            {isPemba
              ? t('b4b.pastePembaScriptInstr')
              : `Instruções: Cole em Extensões > Apps Script na folha do Armazém ${warehouseName} e clique em Implementar > Nova versão.`}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-xl font-bold transition cursor-pointer"
          >
            {t('common.close')}</button>
        </div>
      </div>
    </div>
  );
};

