import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Trash2,
  Download,
  CheckCircle2,
  Bug,
  ChevronDown,
  ChevronUp,
  Clock,
  Globe,
  Building2,
  ExternalLink,
} from 'lucide-react';
import {
  getLatest5SyncErrorLogsPerWarehouse,
  clearSyncErrorLogs,
  exportSyncErrorLogsToJSON,
  SyncErrorLog,
  addSyncErrorLog,
} from '../services/syncErrorLogger';
import { useLanguage } from '../i18n/LanguageContext';
import { getActiveLocale } from '../i18n/formatters';

interface WarehouseSyncErrorLogsSectionProps {
  isAdmin?: boolean;
}

const WAREHOUSES = [
  {
    key: 'PEMBA' as const,
    nameKey: 'syncLogs.pembaName',
    badgeKey: 'syncLogs.pembaBadge',
    badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  },
  {
    key: 'AFUNGI' as const,
    nameKey: 'syncLogs.afungiName',
    badgeKey: 'syncLogs.afungiBadge',
    badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300 border-purple-200 dark:border-purple-800',
  },
  {
    key: 'MAPUTO' as const,
    nameKey: 'syncLogs.maputoName',
    badgeKey: 'syncLogs.maputoBadge',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  },
];

export const WarehouseSyncErrorLogsSection: React.FC<WarehouseSyncErrorLogsSectionProps> = ({ isAdmin }) => {
  const { t } = useLanguage();
  const [logsByWh, setLogsByWh] = useState<Record<'PEMBA' | 'AFUNGI' | 'MAPUTO', SyncErrorLog[]>>({
    PEMBA: [],
    AFUNGI: [],
    MAPUTO: [],
  });
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'ALL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO'>('ALL');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadLogs = () => {
    const data = getLatest5SyncErrorLogsPerWarehouse();
    setLogsByWh(data);
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleClear = (whKey?: string) => {
    clearSyncErrorLogs(whKey);
    loadLogs();
    setFeedback(whKey ? t('syncLogs.whLogsCleared', { wh: whKey }) : t('b4b.allSyncErrCleared'));
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleExport = () => {
    exportSyncErrorLogsToJSON();
    setFeedback(t('b4b.errJsonDownloaded'));
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleSimulateError = (whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => {
    addSyncErrorLog(whKey, 'Simulação de falha de ligação ao endpoint de teste (HTTP 500 / Timeout)', {
      endpointUrl: `https://script.google.com/macros/s/fake-${whKey.toLowerCase()}-script-id/exec`,
      action: 'TEST_CONNECTION',
      errorDetails: 'Conexão interrompida pelo servidor do Google Apps Script ou tempo limite atingido (Network Timeout).',
      httpStatus: 500,
    });
    loadLogs();
    setFeedback(t('syncLogs.testLogSimulated', { wh: whKey }));
    setTimeout(() => setFeedback(null), 4000);
  };

  const totalErrors = (logsByWh.PEMBA?.length || 0) + (logsByWh.AFUNGI?.length || 0) + (logsByWh.MAPUTO?.length || 0);

  return (
    <div className="bg-white dark:bg-slate-800/90 rounded-2xl border border-rose-200/80 dark:border-rose-900/50 p-4 sm:p-5 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-700/60 pb-3.5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center font-bold shrink-0">
            <Bug className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span>{t('b4b.lastSyncErrLogs')}</span>
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                  {totalErrors} {totalErrors === 1 ? t('common.error') : t('b4b.recordedErrors')}
                </span>
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('b4b.last5ErrorsDesc')}</p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
          <button
            type="button"
            onClick={loadLogs}
            className="p-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-700/80 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
            title={t('b4b.refreshLogsList')}
          >
            <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden sm:inline">{t('rdaTracking.refresh')}</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            disabled={totalErrors === 0}
            className="p-2 text-xs font-semibold text-purple-700 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/50 hover:bg-purple-100 dark:hover:bg-purple-900/60 border border-purple-200 dark:border-purple-800 rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            title={t('b4b.downloadAllErrLogsTooltip')}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('b4b.exportJson')}</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => handleClear()}
              disabled={totalErrors === 0}
              className="p-2 text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded-xl transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              title={t('b4b.clearAllErrLogs')}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('b4b.clearAll')}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-2.5 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs rounded-xl flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Tabs Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveTab('ALL')}
          className={`px-3 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
            activeTab === 'ALL'
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-2xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{t('shell.allParen')}{totalErrors})</span>
        </button>

        {WAREHOUSES.map((wh) => {
          const count = logsByWh[wh.key]?.length || 0;
          return (
            <button
              key={wh.key}
              type="button"
              onClick={() => setActiveTab(wh.key)}
              className={`px-3 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                activeTab === wh.key
                  ? 'bg-purple-600 text-white dark:bg-purple-500 shadow-2xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>{wh.key} ({count})</span>
            </button>
          );
        })}
      </div>

      {/* Grid of Warehouses or List */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
        {WAREHOUSES.filter((wh) => activeTab === 'ALL' || activeTab === wh.key).map((wh) => {
          const logs = logsByWh[wh.key] || [];

          return (
            <div
              key={wh.key}
              className="p-3.5 bg-slate-50/80 dark:bg-slate-900/80 rounded-xl border border-slate-200 dark:border-slate-700/80 flex flex-col justify-between space-y-3"
            >
              <div>
                {/* Warehouse Card Header */}
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-200 dark:border-slate-700/60">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      📍 {t(wh.nameKey)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded-full border ${wh.badgeClass}`}>
                      {t(wh.badgeKey)}
                    </span>
                    <span
                      className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded-full border ${
                        logs.length > 0
                          ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950 dark:text-rose-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300'
                      }`}
                    >
                      {logs.length} {logs.length === 1 ? t('common.error') : t('syncLogs.errorsPlural')}
                    </span>
                  </div>
                </div>

                {/* Log List for this Warehouse */}
                <div className="mt-2.5 space-y-2">
                  {logs.length === 0 ? (
                    <div className="p-3 bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 rounded-lg text-center text-xs space-y-1">
                      <CheckCircle2 className="w-5 h-5 mx-auto text-emerald-600 dark:text-emerald-400" />
                      <div className="font-semibold">{t('b4b.noSyncErrors')}</div>
                      <div className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                        {t('b4b.whEndpointHealthyDesc')}</div>
                    </div>
                  ) : (
                    logs.map((log, idx) => {
                      const isExpanded = expandedLogId === log.id;
                      const formattedDate = new Date(log.timestamp).toLocaleString(getActiveLocale(), {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      });

                      return (
                        <div
                          key={log.id || idx}
                          className="bg-white dark:bg-slate-800 rounded-lg border border-rose-200 dark:border-rose-900/60 overflow-hidden shadow-2xs"
                        >
                          <div
                            onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                            className="p-2.5 cursor-pointer hover:bg-rose-50/50 dark:hover:bg-slate-700/50 transition flex items-start justify-between gap-2"
                          >
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-mono font-bold text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/80 px-1.5 py-0.2 rounded border border-rose-200 dark:border-rose-800">
                                  #{idx + 1} • {log.action || 'SYNC'}
                                </span>
                                <span className="text-[10px] font-medium text-slate-400 flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  <span>{formattedDate}</span>
                                </span>
                              </div>

                              <div className="text-xs font-bold text-slate-900 dark:text-white leading-tight line-clamp-2">
                                {log.errorMessage}
                              </div>

                              {log.endpointUrl && (
                                <div className="text-[10px] font-mono text-slate-400 truncate">
                                  🌐 {log.endpointUrl}
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                            >
                              {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            </button>
                          </div>

                          {/* Expanded Details */}
                          {isExpanded && (
                            <div className="p-2.5 bg-slate-50 dark:bg-slate-900/90 border-t border-slate-100 dark:border-slate-700 text-[11px] font-mono space-y-1.5 animate-in fade-in">
                              <div className="text-slate-500 font-bold uppercase text-[9px]">{t('b4b.errorDetailsColon')}</div>
                              <div className="text-rose-800 dark:text-rose-300 bg-white dark:bg-slate-950 p-2 rounded border border-rose-100 dark:border-rose-900/60 whitespace-pre-wrap break-all text-[10px]">
                                {log.errorDetails || log.errorMessage}
                              </div>
                              {log.endpointUrl && (
                                <div className="pt-1 flex items-center justify-between">
                                  <span className="text-[10px] text-slate-400">{t('b4b.targetEndpointColon')}</span>
                                  <a
                                    href={log.endpointUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[10px] text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1"
                                  >
                                    <span>{t('b4b.openEndpoint')}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Warehouse Card Footer Actions */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleSimulateError(wh.key)}
                    className="text-[10px] font-semibold text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 transition"
                    title={t('b4b.simTestErrTooltip')}
                  >
                    {t('b4b.plusSimTestErr')}</button>
                )}

                {logs.length > 0 && isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleClear(wh.key)}
                    className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline ml-auto"
                  >
                    {t('b4b.clearLogsOpen')}{wh.key})
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
