import React, { useState, useEffect } from 'react';
import {
  Activity,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  AlertTriangle,
  Server,
  Layers,
  ArrowUpRight,
  Trash2,
  Filter,
} from 'lucide-react';
import { syncQueueService } from '../services/syncQueueService';
import { SyncQueueItem } from '../types';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface SyncStatusDashboardProps {
  onTriggerSync?: () => void;
  isSyncing?: boolean;
}

export const SyncStatusDashboard: React.FC<SyncStatusDashboardProps> = ({ onTriggerSync, isSyncing }) => {
  const { t } = useLanguage();
  const [queueItems, setQueueItems] = useState<SyncQueueItem[]>([]);
  const [filterType, setFilterType] = useState<string>('ALL');

  useEffect(() => {
    const updateQueue = () => {
      setQueueItems(syncQueueService.getSyncQueue());
    };
    updateQueue();
    const unsubscribe = syncQueueService.subscribeToSyncQueue((q) => {
      setQueueItems(q);
    });
    const interval = setInterval(updateQueue, 3000);
    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  // Categorização por endpoint
  const stats = {
    entradas: { total: 0, succeeded: 0, failed: 0, pending: 0 },
    saidas: { total: 0, succeeded: 0, failed: 0, pending: 0 },
    rda: { total: 0, succeeded: 0, failed: 0, pending: 0 },
    stocks: { total: 0, succeeded: 0, failed: 0, pending: 0 },
    outros: { total: 0, succeeded: 0, failed: 0, pending: 0 },
  };

  queueItems.forEach((item) => {
    const t = item.type;
    let cat: keyof typeof stats = 'outros';
    if (t.toLowerCase().includes('entrada')) cat = 'entradas';
    else if (t.toLowerCase().includes('saida') || t.toLowerCase().includes('saída')) cat = 'saidas';
    else if (t.toLowerCase().includes('rda')) cat = 'rda';
    else if (t.toLowerCase().includes('stock')) cat = 'stocks';

    stats[cat].total++;
    if (item.status === 'failed') stats[cat].failed++;
    else if (item.status === 'syncing' || item.status === 'pending') stats[cat].pending++;
    else stats[cat].succeeded++;
  });

  // Contagem geral simulada para demonstração e histórico recente
  const totalOperations = queueItems.length;
  const failedCount = queueItems.filter((i) => i.status === 'failed').length;
  const pendingCount = queueItems.filter((i) => i.status === 'pending' || i.status === 'syncing').length;
  const succeededCount = totalOperations - failedCount - pendingCount;
  const successRate = totalOperations > 0 ? Math.round((Math.max(0, succeededCount) / totalOperations) * 100) : 100;

  const filteredItems = queueItems.filter((item) => {
    if (filterType === 'ALL') return true;
    if (filterType === 'FAILED') return item.status === 'failed';
    if (filterType === 'PENDING') return item.status === 'pending' || item.status === 'syncing';
    return item.type.toLowerCase().includes(filterType.toLowerCase());
  });

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl backdrop-blur-xl space-y-6">
      {/* Cabeçalho do Dashboard */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h3 className="text-lg font-bold text-white flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center border border-blue-500/30">
              <Activity className="w-5 h-5 animate-pulse" />
            </div>
            <span>{t('shell.syncStatusDashboardTitle')}</span>
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {t('shell.syncDashboardDesc')}</p>
        </div>

        {onTriggerSync && (
          <button
            type="button"
            onClick={onTriggerSync}
            disabled={isSyncing}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? t('shell.syncingQueue') : t('shell.processPendingQueue')}</span>
          </button>
        )}
      </div>

      {/* Cartões de Métricas Globais */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 shadow-inner">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t('shell.successRate')}</div>
          <div className="text-2xl font-black text-emerald-400 mt-1 flex items-center gap-2">
            <span>{successRate}%</span>
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">{t('shell.errorFreeOps')}</div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 shadow-inner">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t('shell.pendingInQueue')}</div>
          <div className="text-2xl font-black text-amber-400 mt-1 flex items-center gap-2">
            <span>{pendingCount}</span>
            <Clock className="w-5 h-5 text-amber-500" />
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">{t('shell.awaitingSend')}</div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 shadow-inner">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t('shell.errorsFailures')}</div>
          <div className="text-2xl font-black text-rose-400 mt-1 flex items-center gap-2">
            <span>{failedCount}</span>
            <XCircle className="w-5 h-5 text-rose-500" />
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">{t('shell.requiresAttention')}</div>
        </div>

        <div className="bg-slate-950/80 border border-slate-800/80 rounded-2xl p-4 shadow-inner">
          <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t('shell.totalInQueue')}</div>
          <div className="text-2xl font-black text-white mt-1 flex items-center gap-2">
            <span>{totalOperations}</span>
            <Layers className="w-5 h-5 text-blue-400" />
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">{t('shell.offlineOnlineLog')}</div>
        </div>
      </div>

      {/* Desagregação por Endpoints (Entradas, Saídas, RDAs, Stocks) */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
          <Server className="w-4 h-4 text-amber-500" />
          <span>{t('shell.statusByCategoryEndpoint')}</span>
        </h4>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Entradas */}
          <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-400">{t('shell.iconEntries')}</span>
              <span className="text-[10px] font-mono text-slate-400">{t('shell.totalColon')} {stats.entradas.total}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="text-emerald-400 font-medium">{t('shell.checkSuccessColon')} {stats.entradas.succeeded}</span>
              <span className="text-rose-400 font-medium">{t('shell.crossFailuresColon')} {stats.entradas.failed}</span>
            </div>
          </div>

          {/* Saídas */}
          <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-400">{t('shell.iconExits')}</span>
              <span className="text-[10px] font-mono text-slate-400">{t('shell.totalColon')} {stats.saidas.total}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="text-emerald-400 font-medium">{t('shell.checkSuccessColon')} {stats.saidas.succeeded}</span>
              <span className="text-rose-400 font-medium">{t('shell.crossFailuresColon')} {stats.saidas.failed}</span>
            </div>
          </div>

          {/* RDAs */}
          <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-purple-400">{t('shell.iconRdas')}</span>
              <span className="text-[10px] font-mono text-slate-400">{t('shell.totalColon')} {stats.rda.total}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="text-emerald-400 font-medium">{t('shell.checkSuccessColon')} {stats.rda.succeeded}</span>
              <span className="text-rose-400 font-medium">{t('shell.crossFailuresColon')} {stats.rda.failed}</span>
            </div>
          </div>

          {/* Stocks */}
          <div className="bg-slate-950/60 border border-slate-800/90 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-400">{t('shell.iconStocksOther')}</span>
              <span className="text-[10px] font-mono text-slate-400">{t('shell.totalColon')} {stats.stocks.total + stats.outros.total}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="text-emerald-400 font-medium">{t('shell.checkSuccessColon')} {stats.stocks.succeeded + stats.outros.succeeded}</span>
              <span className="text-rose-400 font-medium">{t('shell.crossFailuresColon')} {stats.stocks.failed + stats.outros.failed}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Registo de Atividade em Tempo Real da Fila */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-blue-400" />
            <span>{t('shell.queueOpsLogParen')}{filteredItems.length})</span>
          </h4>

          <div className="flex items-center gap-1.5">
            {['ALL', 'FAILED', 'PENDING', 'Entrada', 'Saida', 'RDA'].map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilterType(f)}
                className={`text-[10px] font-bold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  filterType === f
                    ? 'bg-blue-600 text-white border-blue-500 shadow'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-slate-700'
                }`}
              >
                {f === 'ALL' ? t('common.all') : f === 'FAILED' ? t('shell.withError') : f === 'PENDING' ? t('reports.rdaPending') : f}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden shadow-inner">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {t('shell.noSyncQueueOps')}</div>
          ) : (
            <div className="divide-y divide-slate-800/60 max-h-72 overflow-y-auto">
              {filteredItems.map((item) => (
                <div key={item.id} className="p-3.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-900/50 transition">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                      item.status === 'failed'
                        ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                        : item.status === 'syncing' || item.status === 'pending'
                        ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                        : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    }`}>
                      {item.status === 'failed' ? (
                        <XCircle className="w-4 h-4" />
                      ) : item.status === 'syncing' || item.status === 'pending' ? (
                        <Clock className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="font-bold text-white truncate flex items-center gap-2">
                        <span>{item.description || item.type}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-800 text-slate-400">
                          {item.type}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {item.lastError ? (
                          <span className="text-rose-400 font-medium">{t('shell.errorColon')} {item.lastError}</span>
                        ) : (
                          <span>ID: {item.id} {t('shell.dotAttemptsColon')} {item.attempts}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[10px] font-mono text-slate-400">
                      {new Date(item.timestamp).toLocaleTimeString(getActiveLocale())}
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase inline-block mt-1 ${
                      item.status === 'failed'
                        ? 'bg-rose-500/20 text-rose-300'
                        : item.status === 'pending'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                    }`}>
                      {item.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
