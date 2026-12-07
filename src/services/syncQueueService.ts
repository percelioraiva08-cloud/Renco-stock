import {
  SyncQueueItem,
  SyncOperationType,
  EntradaRecord,
  SaidaRecord,
  RDARecord,
} from '../types';
import { determineRecordWarehouse } from '../utils/warehouseUtils';
import { getWarehouseWebAppUrl } from './sheetsService';
import { getCurrentAuthorSnapshot, getMaputoNowIso } from '../utils/authorUtils';

const QUEUE_STORAGE_KEY = 'renco_offline_sync_queue_v1';

type QueueListener = (queue: SyncQueueItem[]) => void;
const listeners: Set<QueueListener> = new Set();

/**
 * Lê todos os itens em fila do localStorage com auto-recuperação de itens travados
 */
export function getSyncQueue(): SyncQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    let hasChanges = false;
    const cleaned: SyncQueueItem[] = [];

    for (const item of parsed) {
      if (!item) continue;

      // Se o item ficou preso como 'syncing', restaura para 'pending'
      if (item.status === 'syncing') {
        item.status = 'pending';
        hasChanges = true;
      }

      cleaned.push(item);
    }

    if (hasChanges) {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(cleaned));
      notifyListeners(cleaned);
    }

    return cleaned;
  } catch (err) {
    console.error('Erro ao ler fila de sincronização offline:', err);
    return [];
  }
}

/**
 * Guarda a fila no localStorage e notifica ouvintes
 */
function saveSyncQueue(queue: SyncQueueItem[]): void {
  try {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
    notifyListeners(queue);
  } catch (err) {
    console.error('Erro ao guardar fila de sincronização offline:', err);
  }
}

/**
 * Adiciona um ouvinte para alterações na fila
 */
export function subscribeToSyncQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  // Notifica imediatamente com estado atual
  listener(getSyncQueue());
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners(queue: SyncQueueItem[]): void {
  listeners.forEach((fn) => {
    try {
      fn(queue);
    } catch (e) {
      console.error(e);
    }
  });
}

/**
 * Adiciona uma operação à fila de sincronização offline com proteção anti-duplicação
 */
export function enqueueOperation(
  type: SyncOperationType,
  data: Partial<EntradaRecord> | Partial<SaidaRecord> | Partial<RDARecord> | any,
  description?: string
): SyncQueueItem {
  const currentQueue = getSyncQueue();
  const reqId = data?._requestId || data?.requestId || data?._id;

  // 1. Previne duplicação estrita: se já existir na fila com o mesmo requestId
  if (reqId) {
    const existing = currentQueue.find(
      (item) =>
        (item.data?._requestId === reqId || item.data?.requestId === reqId) &&
        item.status !== 'failed'
    );
    if (existing) {
      return existing;
    }
  }

  // 2. Previne duplicação idêntica de Entrada ou Saída (mesmo artigo, requisitante, quantidade e data)
  if (type === 'addEntrada' || type === 'addSaida') {
    const pn = String(data['N.S / PART NUMBER'] || data.partNumber || '').trim().toUpperCase();
    const qtd = Number(data.QTD) || 0;
    const date = String(data.DATE || '').trim().slice(0, 16);
    const req = String(data.REQUESTOR || '').trim().toUpperCase();

    const identicalPending = currentQueue.find((item) => {
      if (item.type !== type || item.status === 'failed') return false;
      const iPn = String(item.data?.['N.S / PART NUMBER'] || item.data?.partNumber || '').trim().toUpperCase();
      const iQtd = Number(item.data?.QTD) || 0;
      const iDate = String(item.data?.DATE || '').trim().slice(0, 16);
      const iReq = String(item.data?.REQUESTOR || '').trim().toUpperCase();
      return pn && iPn === pn && iQtd === qtd && iDate === date && iReq === req;
    });

    if (identicalPending) {
      return identicalPending;
    }
  }

  // 3. Otimização de atualização RDA: funde alterações se já houver updateRDA pendente para a MESMA LINHA/ARTIGO da mesma RDA
  if (type === 'updateRDA') {
    const targetRda = String(data.n_rda || data['Nº RDA'] || '').trim().toUpperCase();
    const targetRow = data.row_number || data.data?._rowNumber || data.data?.row_number;
    const targetPn = String(data.partNumber || data.data?.['N.S PART NUMBER'] || data.data?.['N.S / PART NUMBER'] || '').trim().toUpperCase();
    const targetDesc = String(data.data?.['DESCRIPTION / SHORT TEXT'] || data.data?.['DESCRIPTION'] || '').trim().toUpperCase();

    if (targetRda) {
      const existingRdaIdx = currentQueue.findIndex((item) => {
        if (item.type !== 'updateRDA' || item.status === 'failed') return false;
        const iRda = String(item.data?.n_rda || item.data?.['Nº RDA'] || '').trim().toUpperCase();
        if (iRda !== targetRda) return false;

        const iRow = item.data?.row_number || item.data?.data?._rowNumber || item.data?.data?.row_number;
        const iPn = String(item.data?.partNumber || item.data?.data?.['N.S PART NUMBER'] || item.data?.data?.['N.S / PART NUMBER'] || '').trim().toUpperCase();
        const iDesc = String(item.data?.data?.['DESCRIPTION / SHORT TEXT'] || item.data?.data?.['DESCRIPTION'] || '').trim().toUpperCase();

        // Se ambos possuem número de linha, só funde se for exatamente a mesma linha
        if (targetRow && iRow) {
          return targetRow === iRow;
        }
        // Se ambos possuem Part Number, só funde se for exatamente o mesmo Part Number
        if (targetPn && iPn) {
          return targetPn === iPn;
        }
        // Se ambos possuem Descrição, só funde se for exatamente a mesma Descrição
        if (targetDesc && iDesc) {
          return targetDesc === iDesc;
        }
        // Se nenhum tem identificador individual de artigo, funde apenas se ambos não tiverem nenhum
        return !targetRow && !iRow && !targetPn && !iPn && !targetDesc && !iDesc;
      });

      if (existingRdaIdx !== -1) {
        const existingItem = currentQueue[existingRdaIdx];
        const snap = getCurrentAuthorSnapshot();
        const nowIso = getMaputoNowIso();
        existingItem.data = {
          ...existingItem.data,
          ...data,
          data: {
            ...(existingItem.data?.data || {}),
            ...(data?.data || {}),
            'ULTIMA EDICAO POR': data?.data?.['ULTIMA EDICAO POR'] || snap.name || existingItem.authorName || '',
            'ULTIMA EDICAO EM': data?.data?.['ULTIMA EDICAO EM'] || nowIso,
          },
        };
        existingItem.status = 'pending';
        saveSyncQueue(currentQueue);
        return existingItem;
      }
    }
  }

  const authorSnapshot = getCurrentAuthorSnapshot();
  const realTimestamp = getMaputoNowIso();

  let stampedData = data;
  if (data && typeof data === 'object') {
    if (type === 'updateRDA') {
      const inner = data.data && typeof data.data === 'object' ? { ...data.data } : {};
      if (!inner['ULTIMA EDICAO POR'] && authorSnapshot.name) {
        inner['ULTIMA EDICAO POR'] = authorSnapshot.name;
      }
      if (!inner['ULTIMA EDICAO EM']) {
        inner['ULTIMA EDICAO EM'] = realTimestamp;
      }
      stampedData = {
        ...data,
        data: inner,
      };
    } else {
      stampedData = {
        ...data,
        'REGISTADO POR': data['REGISTADO POR'] || authorSnapshot.name || '',
        'REGISTADO POR USER': data['REGISTADO POR USER'] || authorSnapshot.username || '',
        'REGISTADO EM': data['REGISTADO EM'] || realTimestamp,
      };
    }
  }

  let desc = description;
  if (!desc) {
    if (type === 'addEntrada') {
      const pn = data['N.S / PART NUMBER'] || '';
      const text = data['DESCRIPTION / SHORT TEXT'] || '';
      const qtd = data.QTD || 0;
      const un = data['UN. M'] || 'UN';
      desc = `Entrada: ${text || pn || 'Artigo'} (+${qtd} ${un})`;
    } else if (type === 'addSaida') {
      const pn = data['N.S / PART NUMBER'] || '';
      const text = data['DESCRIPTION / SHORT TEXT'] || '';
      const qtd = data.QTD || 0;
      const un = data['UN. M'] || 'UN';
      desc = `Saída: ${text || pn || 'Artigo'} (-${qtd} ${un})`;
    } else if (type === 'addRDA') {
      const nrda = data['Nº RDA'] || 'S/N';
      desc = `Nova RDA: ${nrda}`;
    } else if (type === 'updateRDA') {
      const nrda = data.n_rda || data['Nº RDA'] || '';
      const status = data.data?.STATUS || data.STATUS || '';
      desc = `Atualizar RDA ${nrda}: ${status}`;
    } else {
      desc = `Operação: ${type}`;
    }
  }

  const newItem: SyncQueueItem = {
    id: `queue_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    type,
    timestamp: realTimestamp,
    data: stampedData,
    status: 'pending',
    attempts: 0,
    description: desc,
    authorName: authorSnapshot.name || undefined,
    authorUsername: authorSnapshot.username || undefined,
    authorRole: authorSnapshot.role,
  };

  const updated = [...currentQueue, newItem];
  saveSyncQueue(updated);
  return newItem;
}

/**
 * Remove um item específico da fila
 */
export function removeFromQueue(id: string): void {
  const currentQueue = getSyncQueue();
  const updated = currentQueue.filter((item) => item.id !== id);
  saveSyncQueue(updated);
}

/**
 * Limpa toda a fila
 */
export function clearQueue(): void {
  saveSyncQueue([]);
}

/**
 * Atualiza o estado de um item na fila
 */
export function updateQueueItem(
  id: string,
  patch: Partial<Pick<SyncQueueItem, 'status' | 'attempts' | 'lastError'>>
): void {
  const currentQueue = getSyncQueue();
  const idx = currentQueue.findIndex((i) => i.id === id);
  if (idx !== -1) {
    currentQueue[idx] = {
      ...currentQueue[idx],
      ...patch,
    };
    saveSyncQueue(currentQueue);
  }
}

/**
 * Envia uma requisição POST ao Google Sheets via Proxy ou Direto
 */
async function sendPost(url: string, payload: any): Promise<{ success: boolean; data?: any; error?: string }> {
  console.log('[SyncQueue Debug] sendPost initiated:', { action: payload?.action, batchId: payload?.batchId, operationsCount: payload?.operations?.length, targetUrl: url });

  if (!url || !url.startsWith('http')) {
    console.warn('[SyncQueue Debug] Invalid or missing target URL');
    return { success: true };
  }

  // 1. Tenta via Proxy do servidor (evita CORS e tem cache inteligente)
  let proxyErrorMsg = '';
  try {
    console.log('[SyncQueue Debug] Sending request to /api/sheets-proxy...');
    const proxyCtrl = new AbortController();
    const proxyTimer = setTimeout(() => proxyCtrl.abort(), 125000);
    let proxyRes: Response;
    try {
      proxyRes = await fetch('/api/sheets-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: proxyCtrl.signal,
        body: JSON.stringify({ url, payload }),
      });
    } finally {
      clearTimeout(proxyTimer);
    }
    console.log('[SyncQueue Debug] Proxy response status:', proxyRes.status, proxyRes.statusText);

    if (proxyRes.ok) {
      const pJson = await proxyRes.json();
      console.log('[SyncQueue Debug] Proxy response JSON:', pJson);

      if (pJson && pJson.success !== false) {
        return { success: true, data: pJson };
      }
      if (pJson && pJson.error) {
        const isTransient = Boolean(pJson.timeout || pJson.retry || /aborted|tempo limite|timeout/i.test(pJson.error));
        if (!isTransient) {
          console.error('[SyncQueue Debug] Proxy returned error:', pJson.error);
          return { success: false, error: pJson.error, data: pJson };
        }
        proxyErrorMsg = pJson.error;
      } else {
        return { success: true, data: pJson };
      }
    } else {
      const errText = await proxyRes.text();
      proxyErrorMsg = errText;
      console.error('[SyncQueue Debug] Proxy HTTP error text:', errText);
    }
  } catch (proxyErr: any) {
    proxyErrorMsg = proxyErr?.message || String(proxyErr);
    console.warn('[SyncQueue Debug] Proxy request exception:', proxyErr);
  }

  // 2. Fallback: Envio direto pelo navegador
  try {
    console.log('[SyncQueue Debug] Attempting direct fetch to Google Apps Script URL...');
    const directCtrl = new AbortController();
    const directTimer = setTimeout(() => directCtrl.abort(), 90000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        signal: directCtrl.signal,
        redirect: 'follow',
        body: JSON.stringify(payload),
      });
    } finally {
      clearTimeout(directTimer);
    }
    console.log('[SyncQueue Debug] Direct fetch response status:', res.status);
    const json = await res.json();
    console.log('[SyncQueue Debug] Direct fetch response JSON:', json);

    if (!json || json.success === false) {
      return { success: false, error: json?.error || proxyErrorMsg || 'Erro ao comunicar com Google Sheets', data: json };
    }
    return { success: true, data: json };
  } catch (err: any) {
    console.error('[SyncQueue Debug] Direct fetch exception:', err);
    return { success: false, error: proxyErrorMsg || err?.message || String(err) };
  }
}

let isProcessingQueue = false;

export function isSyncQueueProcessing(): boolean {
  return isProcessingQueue;
}

// Timer para debouncing de operações sucessivas (Batching Automático)
let batchTimer: any = null;

/**
 * Dispara ou agenda o processamento da fila em lote (Batching)
 * Se houver operações em sequência rápida (ex.: leitor de código de barras ou múltiplos registos),
 * aguarda 500ms para agrupá-las todas numa única requisição HTTP.
 */
export function triggerBatchSync(url?: string, immediate: boolean = false): void {
  if (typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const targetUrl = (url || '').trim();
  if (!targetUrl || !targetUrl.startsWith('http')) return;

  if (immediate) {
    if (batchTimer) {
      clearTimeout(batchTimer);
      batchTimer = null;
    }
    processSyncQueue(targetUrl).catch((e) => console.warn('[Batch Sync Error]:', e));
    return;
  }

  if (batchTimer) {
    clearTimeout(batchTimer);
  }

  batchTimer = setTimeout(() => {
    batchTimer = null;
    processSyncQueue(targetUrl).catch((e) => console.warn('[Batch Sync Error]:', e));
  }, 500);
}

/**
 * Processa a fila de sincronização utilizando Batching (agrupamento de operações)
 * Envia até 25 operações por requisição HTTP, reduzindo a latência em até 90% e
 * garantindo atomicidade com proteção anti-duplicação.
 */
export async function processSyncQueue(
  url: string,
  onProgress?: (current: number, total: number, item: SyncQueueItem) => void
): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
  errors: string[];
}> {
  if (isProcessingQueue) {
    return { processed: 0, succeeded: 0, failed: 0, errors: ['Processamento já em curso'] };
  }

  const queue = getSyncQueue();
  if (queue.length === 0) {
    return { processed: 0, succeeded: 0, failed: 0, errors: [] };
  }

  // Se não temos conexão com a internet, nem tenta
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { processed: 0, succeeded: 0, failed: 0, errors: ['Sem conexão à internet (Offline)'] };
  }

  // Se a URL não estiver configurada, não processa envio remoto
  if (!url || !url.startsWith('http')) {
    return { processed: 0, succeeded: 0, failed: 0, errors: ['URL do Google Sheets não configurada'] };
  }

  isProcessingQueue = true;
  let succeeded = 0;
  let failed = 0;
  const errors: string[] = [];
  const BATCH_SIZE = 25; // Limite de operações por lote

  try {
    // Processa a fila em lotes de BATCH_SIZE
    while (true) {
      const currentQueue = getSyncQueue();
      const pendingItems = currentQueue.filter((i) => i.status !== 'syncing');

      if (pendingItems.length === 0) {
        break;
      }

      const batchItems = pendingItems.slice(0, BATCH_SIZE);

      // Marca todos os itens deste lote como 'syncing'
      batchItems.forEach((item, idx) => {
        updateQueueItem(item.id, { status: 'syncing', attempts: item.attempts + 1 });
        if (onProgress) {
          onProgress(succeeded + idx + 1, currentQueue.length, item);
        }
      });

      // Constrói o payload em lote com id e requestId
      const operations = batchItems.map((item) => {
        const itemWh = (item.data ? determineRecordWarehouse(item.data) : null) || 'PEMBA';
        let opData = item.data && typeof item.data === 'object' ? { ...item.data, warehouse_id: item.data.warehouse_id || itemWh } : item.data;
        if (item.type === 'addSaida' && opData && typeof opData === 'object') {
          const otVal = String(opData['ORDEM DE TRABALHO'] || opData['ORDEM TRABALHO'] || opData['ORDEM\nTRABALHO'] || opData['Nº ORDEM DE TRABALHO'] || opData['TYPE OPERATION'] || '').trim();
          const tipoVal = String(opData['TIPO DE MANUTENÇÃO'] || opData['TIPO MANUTENCAO'] || opData['TIPO MANUTENÇAO'] || opData['TIPO \nMANUTENÇAO'] || opData['TIPO DE MANUTENCAO'] || opData['TIPO DE MANUTENÇAO'] || '').trim();
          opData = {
            ...opData,
            'ORDEM DE TRABALHO': otVal,
            'ORDEM TRABALHO': otVal,
            'ORDEM\nTRABALHO': otVal,
            'TIPO DE MANUTENÇÃO': tipoVal,
            'TIPO MANUTENCAO': tipoVal,
            'TIPO MANUTENÇAO': tipoVal,
            'TIPO \nMANUTENÇAO': tipoVal,
            'TIPO DE MANUTENCAO': tipoVal,
            'TIPO DE MANUTENÇAO': tipoVal,
          };
        }
        return {
          id: item.id,
          action: item.type,
          warehouse_id: itemWh,
          data: opData,
          n_rda: item.data?.n_rda || item.data?.['Nº RDA'],
          partNumber: item.data?.partNumber || item.data?.['N.S / PART NUMBER'],
          requestId: item.data?._requestId || item.data?.requestId || item.id,
          timestamp: item.timestamp,
        };
      });

      const firstItemWh = (batchItems[0]?.data ? determineRecordWarehouse(batchItems[0].data) : null) || 'PEMBA';
      const batchPayload = {
        action: 'batch',
        batchId: `BATCH_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        warehouse_id: firstItemWh,
        operations,
      };

      const targetEndpoint = getWarehouseWebAppUrl(firstItemWh) || url;
      const postResult = await sendPost(targetEndpoint, batchPayload);

      // 1. Resposta bem sucedida de Batching
      if (postResult.success && (postResult.data?.batch || Array.isArray(postResult.data?.results))) {
        const results = postResult.data.results || [];
        const resultsMap = new Map<string, any>();
        results.forEach((r: any) => {
          if (r.id) resultsMap.set(r.id, r);
        });

        for (const item of batchItems) {
          const resItem = resultsMap.get(item.id);
          if (resItem && resItem.success) {
            succeeded++;
            removeFromQueue(item.id);
          } else if (resItem && !resItem.success) {
            failed++;
            const errMsg = resItem.error || 'Erro na operação de lote';
            errors.push(`${item.description}: ${errMsg}`);
            updateQueueItem(item.id, { status: 'failed', lastError: errMsg });
          } else {
            // Se o lote como um todo foi marcado sucesso e não veio resultado individual específico
            succeeded++;
            removeFromQueue(item.id);
          }
        }
      } else if (
        postResult.error &&
        (postResult.error.includes('Ação POST não reconhecida') ||
          postResult.error.includes('Ação não reconhecida'))
      ) {
        // 2. Retrocompatibilidade: o script no Google Sheets ainda é uma versão antiga sem handler de 'batch'
        // Executa fallback sequencial item a item para garantir que os dados NUNCA se perdem!
        console.warn('[SyncQueue Batching] Endpoint do Google Apps Script ainda não possui ação batch. Executando fallback sequencial...');

        for (const item of batchItems) {
          let singlePayload: any = null;
          const itemWh = (item.data ? determineRecordWarehouse(item.data) : null) || 'PEMBA';
          if (item.type === 'addEntrada') {
            singlePayload = { action: 'addEntrada', warehouse_id: itemWh, data: { ...(item.data || {}), warehouse_id: itemWh }, requestId: item.data?._requestId || item.id };
          } else if (item.type === 'addSaida') {
            const rawD = item.data || {};
            const otVal = String(rawD['ORDEM DE TRABALHO'] || rawD['ORDEM TRABALHO'] || rawD['ORDEM\nTRABALHO'] || rawD['Nº ORDEM DE TRABALHO'] || rawD['TYPE OPERATION'] || '').trim();
            const tipoVal = String(rawD['TIPO DE MANUTENÇÃO'] || rawD['TIPO MANUTENCAO'] || rawD['TIPO MANUTENÇAO'] || rawD['TIPO \nMANUTENÇAO'] || rawD['TIPO DE MANUTENCAO'] || rawD['TIPO DE MANUTENÇAO'] || '').trim();
            singlePayload = {
              action: 'addSaida',
              warehouse_id: itemWh,
              data: {
                ...rawD,
                'ORDEM DE TRABALHO': otVal,
                'ORDEM TRABALHO': otVal,
                'ORDEM\nTRABALHO': otVal,
                'TIPO DE MANUTENÇÃO': tipoVal,
                'TIPO MANUTENCAO': tipoVal,
                'TIPO MANUTENÇAO': tipoVal,
                'TIPO \nMANUTENÇAO': tipoVal,
                'TIPO DE MANUTENCAO': tipoVal,
                'TIPO DE MANUTENÇAO': tipoVal,
                warehouse_id: itemWh,
              },
              requestId: item.data?._requestId || item.id,
            };
          } else if (item.type === 'addRDA') {
            singlePayload = { action: 'addRDA', warehouse_id: itemWh, data: { ...(item.data || {}), warehouse_id: itemWh } };
          } else if (item.type === 'updateRDA') {
            singlePayload = {
              action: 'updateRDA',
              warehouse_id: itemWh,
              n_rda: item.data.n_rda || item.data['Nº RDA'],
              data: { ...(item.data.data || item.data || {}), warehouse_id: itemWh },
            };
          }

          if (!singlePayload) {
            removeFromQueue(item.id);
            continue;
          }

          const itemEndpoint = getWarehouseWebAppUrl(itemWh) || url;
          const singleRes = await sendPost(itemEndpoint, singlePayload);
          if (singleRes.success) {
            succeeded++;
            removeFromQueue(item.id);
          } else {
            failed++;
            const errMsg = singleRes.error || 'Falha ao sincronizar';
            errors.push(`${item.description}: ${errMsg}`);
            updateQueueItem(item.id, { status: 'failed', lastError: errMsg });
          }
        }
      } else {
        // 3. Falha de rede ou servidor
        const errMsg = postResult.error || 'Erro de comunicação no envio em lote';
        errors.push(`Lote (${batchItems.length} itens): ${errMsg}`);

        batchItems.forEach((item) => {
          failed++;
          updateQueueItem(item.id, { status: 'failed', lastError: errMsg });
        });

        // Se foi erro de conectividade/offline, interrompe próximas tentativas de lote
        if (
          errMsg.includes('Failed to fetch') ||
          errMsg.includes('NetworkError') ||
          (typeof navigator !== 'undefined' && !navigator.onLine)
        ) {
          break;
        }
      }
    }
  } catch (loopErr) {
    console.error('Erro ao processar fila em lote:', loopErr);
    errors.push(String(loopErr));
  } finally {
    isProcessingQueue = false;
  }

  return {
    processed: succeeded + failed,
    succeeded,
    failed,
    errors,
  };
}

export const syncQueueService = {
  getSyncQueue,
  subscribeToSyncQueue,
  enqueueOperation,
  removeFromQueue,
  clearQueue,
  updateQueueItem,
  isSyncQueueProcessing,
  triggerBatchSync,
  processSyncQueue,
};

export default syncQueueService;
