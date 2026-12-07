import React, { useState, useEffect } from 'react';
import { RefreshCw, Clock, AlertCircle, CheckCircle2, ArrowRight } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface SyncReminderProps {
  lastSyncTime?: string | null;
  onSync?: () => void;
  isSyncing?: boolean;
}

export const SyncReminder: React.FC<SyncReminderProps> = ({ lastSyncTime, onSync, isSyncing }) => {
  const { t } = useLanguage();
  const [elapsedMinutes, setElapsedMinutes] = useState<number>(0);
  const [timeFormatted, setTimeFormatted] = useState<string>('');

  useEffect(() => {
    const calculateElapsed = () => {
      if (!lastSyncTime) {
        setElapsedMinutes(9999);
        setTimeFormatted('Nunca');
        return;
      }
      const syncDate = new Date(lastSyncTime);
      if (isNaN(syncDate.getTime())) {
        setElapsedMinutes(9999);
        setTimeFormatted('Desconhecido');
        return;
      }

      const diffMs = Date.now() - syncDate.getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      setElapsedMinutes(diffMins);

      if (diffMins < 1) {
        setTimeFormatted('Agora mesmo');
      } else if (diffMins < 60) {
        setTimeFormatted(`há ${diffMins} min`);
      } else {
        const hours = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        setTimeFormatted(`há ${hours}h ${mins > 0 ? `${mins}m` : ''}`);
      }
    };

    calculateElapsed();
    const interval = setInterval(calculateElapsed, 30000); // atualiza a cada 30s
    return () => clearInterval(interval);
  }, [lastSyncTime]);

  // Se o tempo decorrido for superior a 60 minutos (1 hora) ou se nunca sincronizou
  const isStale = elapsedMinutes > 60;

  if (isStale) {
    return (
      <div className="bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-amber-600/5 border border-amber-500/30 rounded-2xl p-4 sm:p-5 shadow-lg backdrop-blur-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-in fade-in duration-300">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/40 shadow">
            <Clock className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-md border border-amber-500/20">
                {t('shell.syncReminder')}</span>
              <span className="text-xs text-slate-400 font-medium">({timeFormatted})</span>
            </div>
            <h3 className="text-sm font-bold text-white mt-1">
              {t('shell.lastSyncOverHour')}</h3>
            <p className="text-xs text-slate-300 mt-0.5">
              {t('shell.manualRefreshRecommended')}</p>
          </div>
        </div>

        {onSync && (
          <button
            type="button"
            onClick={onSync}
            disabled={isSyncing}
            className="w-full sm:w-auto px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-xl shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? t('shell.syncing') : t('inventory.syncNow')}</span>
          </button>
        )}
      </div>
    );
  }

  // Estado recente (<= 1 hora)
  return (
    <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl px-4 py-3 shadow-sm backdrop-blur-sm flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2.5 text-slate-300">
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shadow-sm shadow-emerald-500/50" />
        <span className="font-semibold text-white">{t('shell.syncedWithSheets')}</span>
        <span className="text-slate-400">{t('shell.dotUpdated')} {timeFormatted}</span>
      </div>

      {onSync && (
        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          className="text-slate-400 hover:text-amber-400 font-medium text-xs flex items-center gap-1 transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>{t('topbar.updateData')}</span>
        </button>
      )}
    </div>
  );
};
