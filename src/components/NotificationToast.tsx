import React, { useEffect, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, AlertTriangle, AlertCircle, X, Sparkles, RefreshCw } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export interface NotificationToastData {
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

interface NotificationToastProps {
  notification: NotificationToastData | null;
  onClose: () => void;
}

export const NotificationToast: React.FC<NotificationToastProps> = ({
  notification,
  onClose,
}) => {
  const { t } = useLanguage();
  const [isPaused, setIsPaused] = useState(false);
  const [progress, setProgress] = useState(100);
  const totalDuration = notification?.duration ?? (notification?.type === 'success' ? 4500 : 6500);
  const startTimeRef = useRef<number>(Date.now());
  const remainingTimeRef = useRef<number>(totalDuration);
  const animFrameRef = useRef<number | null>(null);

  // Reset e inicialização da contagem regressiva quando uma nova notificação chega
  useEffect(() => {
    if (!notification) {
      setProgress(100);
      return;
    }

    remainingTimeRef.current = totalDuration;
    startTimeRef.current = Date.now();
    setProgress(100);

    const updateTimer = () => {
      if (!isPaused) {
        const elapsed = Date.now() - startTimeRef.current;
        const remaining = Math.max(0, remainingTimeRef.current - elapsed);
        const percent = (remaining / totalDuration) * 100;
        setProgress(percent);

        if (remaining <= 0) {
          onClose();
          return;
        }
      }
      animFrameRef.current = requestAnimationFrame(updateTimer);
    };

    animFrameRef.current = requestAnimationFrame(updateTimer);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [notification, totalDuration, isPaused, onClose]);

  const handleMouseEnter = () => {
    setIsPaused(true);
    // Salva o tempo restante até agora
    const elapsed = Date.now() - startTimeRef.current;
    remainingTimeRef.current = Math.max(0, remainingTimeRef.current - elapsed);
  };

  const handleMouseLeave = () => {
    startTimeRef.current = Date.now();
    setIsPaused(false);
  };

  if (!notification) return null;

  const isSuccess = notification.type === 'success';
  const isWarning = notification.type === 'warning';
  const isError = notification.type === 'error';

  return (
    <div
      className="fixed top-4 right-4 sm:top-5 sm:right-6 z-50 pointer-events-none max-w-md w-[calc(100%-2rem)] sm:w-96"
      id="sync-toast-container"
    >
      <AnimatePresence mode="wait">
        {notification && (
          <motion.div
            key={notification.title + notification.message}
            initial={{ opacity: 0, y: -24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.92, transition: { duration: 0.2 } }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
            className={`pointer-events-auto relative overflow-hidden rounded-2xl border shadow-xl backdrop-blur-md transition-all ${
              isSuccess
                ? 'bg-white/95 border-emerald-300/80 text-slate-900 shadow-emerald-500/10'
                : isWarning
                ? 'bg-white/95 border-amber-300/80 text-slate-900 shadow-amber-500/10'
                : 'bg-white/95 border-rose-300/80 text-slate-900 shadow-rose-500/10'
            }`}
            role="status"
            aria-live="polite"
          >
            {/* Barra superior de acento colorido */}
            <div
              className={`h-1 w-full ${
                isSuccess
                  ? 'bg-emerald-500'
                  : isWarning
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
            />

            <div className="p-3.5 sm:p-4 flex items-start gap-3">
              {/* Ícone */}
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                  isSuccess
                    ? 'bg-emerald-100 text-emerald-700 ring-2 ring-emerald-200/60'
                    : isWarning
                    ? 'bg-amber-100 text-amber-700 ring-2 ring-amber-200/60'
                    : 'bg-rose-100 text-rose-700 ring-2 ring-rose-200/60'
                }`}
              >
                {isSuccess ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : isWarning ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <AlertCircle className="w-5 h-5" />
                )}
              </div>

              {/* Conteúdo textual */}
              <div className="flex-1 min-w-0 pr-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h4 className="text-xs sm:text-sm font-black text-slate-900 tracking-tight leading-snug">
                    {notification.title}
                  </h4>
                  <span
                    className={`text-[9px] font-black uppercase px-1.5 py-0.2 rounded font-mono ${
                      isSuccess
                        ? 'bg-emerald-100 text-emerald-800'
                        : isWarning
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {isSuccess
                      ? t('toast.completed')
                      : isWarning
                      ? t('toast.attention')
                      : t('toast.warning')}
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-slate-600 mt-1 leading-relaxed break-words">
                  {notification.message}
                </p>

                {/* Botão de ação opcional */}
                {notification.actionLabel && notification.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      notification.onAction?.();
                      onClose();
                    }}
                    className="mt-2 text-[11px] font-bold text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    {notification.actionLabel} →
                  </button>
                )}
              </div>

              {/* Botão fechar instantâneo */}
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition shrink-0 cursor-pointer -mr-1 -mt-1"
                aria-label={t('toast.closeNotification')}
                title={t('toast.closeNow')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Linha de progresso que esgota e indica que vai desaparecer após dar a informação */}
            <div className="h-0.5 w-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full transition-all ease-linear ${
                  isSuccess
                    ? 'bg-emerald-500/70'
                    : isWarning
                    ? 'bg-amber-500/70'
                    : 'bg-rose-500/70'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
