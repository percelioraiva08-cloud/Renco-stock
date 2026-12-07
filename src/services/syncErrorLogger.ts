export interface SyncErrorLog {
  id: string;
  timestamp: string;
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'GERAL' | string;
  endpointUrl: string;
  errorMessage: string;
  errorDetails?: string;
  action?: 'FETCH_DB' | 'TEST_CONNECTION' | 'SUBMIT_FORM' | 'BATCH_SYNC' | 'SYNC' | string;
  httpStatus?: number | string;
}

const SYNC_ERROR_LOGS_STORAGE_KEY = 'renco_sync_error_logs_v1';

export function addSyncErrorLog(
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'GERAL' | string,
  errorMessage: string,
  options: {
    endpointUrl?: string;
    errorDetails?: string;
    action?: string;
    httpStatus?: number | string;
  } = {}
): SyncErrorLog {
  const whKey = (warehouse || 'GERAL').toUpperCase();
  const entry: SyncErrorLog = {
    id: `sync-err-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
    warehouse: whKey,
    endpointUrl: options.endpointUrl || '',
    errorMessage: errorMessage || 'Erro desconhecido de sincronização',
    errorDetails: options.errorDetails || '',
    action: options.action || 'SYNC',
    httpStatus: options.httpStatus,
  };

  try {
    const existing = getAllSyncErrorLogs();
    const updated = [entry, ...existing].slice(0, 200);
    localStorage.setItem(SYNC_ERROR_LOGS_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('[syncErrorLogger] Erro ao gravar log de erro no localStorage:', e);
  }

  return entry;
}

export function getAllSyncErrorLogs(): SyncErrorLog[] {
  try {
    const raw = localStorage.getItem(SYNC_ERROR_LOGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('[syncErrorLogger] Erro ao ler logs de erro:', e);
  }
  return [];
}

export function getSyncErrorLogsForWarehouse(warehouse: string, limit = 5): SyncErrorLog[] {
  const key = (warehouse || 'GERAL').toUpperCase();
  const all = getAllSyncErrorLogs();
  return all.filter((l) => (l.warehouse || '').toUpperCase() === key).slice(0, limit);
}

export function getLatest5SyncErrorLogsPerWarehouse(): Record<'PEMBA' | 'AFUNGI' | 'MAPUTO', SyncErrorLog[]> {
  const all = getAllSyncErrorLogs();
  const result: Record<'PEMBA' | 'AFUNGI' | 'MAPUTO', SyncErrorLog[]> = {
    PEMBA: [],
    AFUNGI: [],
    MAPUTO: [],
  };

  for (const log of all) {
    const wh = (log.warehouse || '').toUpperCase() as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
    if (result[wh] && result[wh].length < 5) {
      result[wh].push(log);
    }
  }

  return result;
}

export function clearSyncErrorLogs(warehouse?: string): void {
  try {
    if (!warehouse) {
      localStorage.removeItem(SYNC_ERROR_LOGS_STORAGE_KEY);
      return;
    }
    const key = warehouse.toUpperCase();
    const all = getAllSyncErrorLogs();
    const filtered = all.filter((l) => (l.warehouse || '').toUpperCase() !== key);
    localStorage.setItem(SYNC_ERROR_LOGS_STORAGE_KEY, JSON.stringify(filtered));
  } catch (e) {
    console.warn('[syncErrorLogger] Erro ao limpar logs:', e);
  }
}

export function exportSyncErrorLogsToJSON(): void {
  const logs = getAllSyncErrorLogs();
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(logs, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `RENCO_Sync_Error_Logs_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '_')}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}
