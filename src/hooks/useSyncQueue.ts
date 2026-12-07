import { useState, useEffect, useCallback } from 'react';
import { SyncQueueItem } from '../types';
import {
  getSyncQueue,
  subscribeToSyncQueue,
  processSyncQueue as executeProcessQueue,
  removeFromQueue as deleteFromQueue,
  clearQueue as emptyQueue,
} from '../services/syncQueueService';
import { sheetsService } from '../services/sheetsService';

export function useSyncQueue(isOnline: boolean, webAppUrl: string) {
  const [queue, setQueue] = useState<SyncQueueItem[]>(() => getSyncQueue());
  const [isProcessing, setIsProcessing] = useState(false);
  const [syncResult, setSyncResult] = useState<{
    succeeded: number;
    failed: number;
    message?: string;
  } | null>(null);

  // Subscrever a alterações na fila (quando itens são adicionados/removidos)
  useEffect(() => {
    const unsubscribe = subscribeToSyncQueue((updatedQueue) => {
      setQueue([...updatedQueue]);
    });
    return unsubscribe;
  }, []);

  // Processa a fila manualmente ou automaticamente
  const processQueue = useCallback(async () => {
    const currentQueue = getSyncQueue();
    if (currentQueue.length === 0 || isProcessing) return;

    if (!isOnline) {
      console.log('[Offline Queue] Dispositivo offline, aguardando conexão para processar fila.');
      return;
    }

    const targetUrl = webAppUrl || sheetsService.getWebAppUrl();
    if (!targetUrl) {
      console.log('[Offline Queue] URL do Google Sheets não configurada.');
      return;
    }

    setIsProcessing(true);
    try {
      const res = await executeProcessQueue(targetUrl);
      if (res.succeeded > 0) {
        setSyncResult({
          succeeded: res.succeeded,
          failed: res.failed,
          message: `${res.succeeded} ${res.succeeded === 1 ? 'operação sincronizada' : 'operações sincronizadas'} com sucesso!`,
        });
        setTimeout(() => setSyncResult(null), 5000);
      } else if (res.failed > 0) {
        setSyncResult({
          succeeded: 0,
          failed: res.failed,
          message: `Falha ao sincronizar ${res.failed} ${res.failed === 1 ? 'registo' : 'registos'}.`,
        });
        setTimeout(() => setSyncResult(null), 5000);
      }
      return res;
    } catch (err) {
      console.error('[Offline Queue] Erro no processamento:', err);
    } finally {
      setIsProcessing(false);
    }
  }, [isOnline, webAppUrl, isProcessing]);

  // Gatilho automático: assim que ficar ONLINE, se houver fila pendente, processa automaticamente!
  useEffect(() => {
    if (isOnline && queue.length > 0 && !isProcessing) {
      const timer = setTimeout(() => {
        processQueue();
      }, 1500); // 1.5s delay de estabilidade após restabelecimento de rede
      return () => clearTimeout(timer);
    }
  }, [isOnline, queue.length, isProcessing, processQueue]);

  const removeItem = useCallback((id: string) => {
    deleteFromQueue(id);
  }, []);

  const clearAll = useCallback(() => {
    emptyQueue();
  }, []);

  return {
    queue,
    queueCount: queue.length,
    isProcessing,
    syncResult,
    processQueue,
    removeItem,
    clearAll,
  };
}
