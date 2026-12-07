import React, { useState, useEffect } from 'react';
import { X, Activity, Download, Trash2, RefreshCw, FileText, CheckCircle2, AlertTriangle, Database } from 'lucide-react';
import { getDiagnosticLogs, clearDiagnosticLogs, exportDiagnosticLogsToJSON, UserDiagnosticLog } from '../services/userDiagnosticLogger';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface ModalUserDiagnosticProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ModalUserDiagnostic: React.FC<ModalUserDiagnosticProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<UserDiagnosticLog[]>([]);
  const [searchTerm, setSearchTime] = useState('');

  const refreshLogs = () => {
    setLogs(getDiagnosticLogs());
  };

  useEffect(() => {
    if (isOpen) {
      refreshLogs();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleClear = () => {
    if (window.confirm('Deseja realmente limpar todo o histórico de logs de diagnóstico de utilizadores?')) {
      clearDiagnosticLogs();
      refreshLogs();
    }
  };

  const filteredLogs = logs.filter((log) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      log.source.toLowerCase().includes(term) ||
      log.action.toLowerCase().includes(term) ||
      log.details.toLowerCase().includes(term) ||
      log.usernames.some((u) => u.toLowerCase().includes(term))
    );
  });

  const getActionBadgeColor = (action: UserDiagnosticLog['action']) => {
    switch (action) {
      case 'CREATE':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
      case 'DELETE':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'UPDATE':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
      case 'SAVE':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'SYNC':
        return 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-5xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-100">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/80 border-b border-slate-700/80">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Activity className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">{t('b4b.userDiagLogTitle')}</h3>
              <p className="text-xs text-slate-400">{t('b4b.realtimeUserDiagSub')}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Action Controls & Toolbar */}
        <div className="p-4 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={refreshLogs}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              {t('b4a.refreshLogs')}</button>
            <button
              onClick={exportDiagnosticLogsToJSON}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {t('b4b.downloadJson')}</button>
            <button
              onClick={handleClear}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-400 border border-red-500/30 flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {t('b4b.clearLogs')}</button>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder={t('b4b.searchUserActionPh')}
              value={searchTerm}
              onChange={(e) => setSearchTime(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-700 rounded-lg text-slate-200 focus:outline-none focus:border-amber-500 w-64"
            />
            <span className="text-xs text-slate-400">
              {t('shell.totalColon')} <strong className="text-amber-400">{filteredLogs.length}</strong> {t('reports.records')}</span>
          </div>
        </div>

        {/* Logs Table / List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {filteredLogs.length === 0 ? (
            <div className="py-12 text-center text-slate-400">
              <Database className="w-10 h-10 mx-auto mb-2 opacity-40 text-slate-500" />
              <p className="text-sm">{t('b4b.noDiagEvents')}</p>
              <p className="text-xs text-slate-500">{t('b4b.opsAutoLoggedHere')}</p>
            </div>
          ) : (
            filteredLogs.map((log) => (
              <div
                key={log.id}
                className="p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-800/70 transition-colors"
              >
                <div className="flex items-start md:items-center gap-3">
                  <span className={`px-2 py-0.5 text-[10px] font-bold rounded-md border uppercase tracking-wider ${getActionBadgeColor(log.action)}`}>
                    {log.action}
                  </span>
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                      <span className="text-amber-400 font-mono">[{log.source}]</span>
                      <span>{log.details}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>{t('b4a.usersOpen')}{log.usersCount}):</span>
                      <span className="text-slate-300 font-mono">
                        {log.usernames.length > 0 ? log.usernames.map((u) => `@${u}`).join(', ') : t('b4b.noneMasc')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap self-end md:self-center">
                  {new Date(log.timestamp).toLocaleString(getActiveLocale())}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 bg-slate-900 border-t border-slate-800 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
          >
            {t('b4b.closeDiag')}</button>
        </div>

      </div>
    </div>
  );
};
