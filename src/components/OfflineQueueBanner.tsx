import React, { useState } from 'react';
import {
  CloudOff,
  RefreshCw,
  Clock,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  Trash2,
  ChevronDown,
  ChevronUp,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { SyncQueueItem } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface OfflineQueueBannerProps {
  queue: SyncQueueItem[];
  isOnline: boolean;
  isProcessing: boolean;
  onProcessQueue: () => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export const OfflineQueueBanner: React.FC<OfflineQueueBannerProps> = ({
  queue,
  isOnline,
  isProcessing,
  onProcessQueue,
  onRemoveItem,
  onClearAll,
}) => {
  const { t } = useLanguage();
  const [isExpanded, setIsExpanded] = useState(false);

  if (queue.length === 0) {
    return null;
  }

  const formatTime = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return iso;
    }
  };

  const getIcon = (type: string) => {
    switch (type) {
      case 'addEntrada':
        return <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
      case 'addSaida':
        return <ArrowUpRight className="w-3.5 h-3.5 text-orange-400 shrink-0" />;
      case 'addRDA':
      case 'updateRDA':
        return <FileText className="w-3.5 h-3.5 text-blue-400 shrink-0" />;
      default:
        return <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    }
  };

  return (
    <div className="rounded-xl border border-amber-300/80 bg-linear-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 backdrop-blur-md shadow-md p-3 sm:p-4 text-slate-800 transition-all">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            {isOnline ? (
              <RefreshCw className={`w-4 h-4 ${isProcessing ? 'animate-spin' : ''}`} />
            ) : (
              <CloudOff className="w-4 h-4" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-bold text-slate-900">
                {t('offline.queueTitle')}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                {queue.length} {queue.length === 1 ? t('offline.pendingRecord') : t('offline.pendingRecords')}
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                  isOnline
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {isOnline ? (
                  <>
                    <Wifi className="w-3 h-3" />
                    {t('offline.onlineBatch')}
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3 h-3" />
                    {t('offline.offlineSaved')}
                  </>
                )}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {isOnline
                ? t('offline.onlineDesc')
                : t('offline.offlineDesc')}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1.5 self-end sm:self-center">
          <button
            type="button"
            onClick={onProcessQueue}
            disabled={isProcessing || !isOnline}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white shadow-xs transition ${
              isProcessing || !isOnline
                ? 'bg-gray-400 cursor-not-allowed opacity-75'
                : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer active:scale-95'
            }`}
            title={!isOnline ? t('offline.offlineDesc') : t('offline.syncBatchBtn')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isProcessing ? 'animate-spin' : ''}`} />
            <span>{isProcessing ? t('offline.syncingBatch') : t('offline.syncBatchBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsExpanded(!isExpanded)}
            className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 transition cursor-pointer"
          >
            <span>{isExpanded ? t('offline.collapseQueue') : t('offline.viewQueue')}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Expanded items list */}
      {isExpanded && (
        <div className="mt-3 pt-3 border-t border-amber-200/80 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>{t('offline.pendingInLocal')}</span>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(t('offline.clearConfirm'))) {
                  onClearAll();
                }
              }}
              className="text-rose-600 hover:text-rose-800 flex items-center gap-1 cursor-pointer font-bold"
            >
              <Trash2 className="w-3 h-3" />
              <span>{t('offline.clearQueue')}</span>
            </button>
          </div>

          <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
            {queue.map((item, idx) => (
              <div
                key={item.id || idx}
                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white border border-amber-200/70 text-xs shadow-2xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {getIcon(item.type)}
                  <span className="font-semibold text-slate-900 truncate">
                    {item.description || item.type}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono shrink-0">
                    {formatTime(item.timestamp)}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                      item.status === 'syncing'
                        ? 'bg-blue-100 text-blue-700'
                        : item.status === 'failed'
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.status === 'syncing'
                      ? t('offline.syncingBatch')
                      : item.status === 'failed'
                      ? t('offline.failedRetry')
                      : t('offline.pending')}
                  </span>

                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    className="text-slate-400 hover:text-rose-600 p-1 rounded transition cursor-pointer"
                    title={t('offline.removeRecord')}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
