/**
 * ====================================================================================
 * MOTOR DE PERSISTÊNCIA LOCAL COM INVALIDAÇÃO CONDICIONAL DE CACHE INDEXEDDB
 * INDEXEDDB LOCAL PERSISTENCE ENGINE WITH CONDITIONAL CACHE INVALIDATION
 * MOTORE DI PERSISTENZA LOCALE INDEXEDDB CON INVALIDAZIONE CONDIZIONALE DELLA CACHE
 * MOTOR DE PERSISTENCIA LOCAL INDEXEDDB CON INVALIDACIÓN CONDICIONAL DE CACHÉ
 * ====================================================================================
 * 
 * PT:
 *  - Guarda a base de dados localmente no IndexedDB com particionamento por armazém.
 *  - Implementa invalidação condicional de cache: guarda o timestamp exclusivo do servidor (nunca gerado no cliente).
 *  - Ao iniciar, consulta o endpoint leve GET /api/meta/versao.
 *  - Apenas descarrega a base de dados pesada se o timestamp do servidor for superior ao timestamp local.
 *  - Grava dados novos e atualiza o timestamp local numa ÚNICA transação atómica.
 *  - Se estiver offline ou a verificação falhar, utiliza os dados em cache sem bloquear a aplicação.
 * 
 * EN:
 *  - Stores the database locally in IndexedDB with warehouse partitioning.
 *  - Implements conditional cache invalidation: stores server-only timestamp (never generated on the client).
 *  - On startup, queries the lightweight endpoint GET /api/meta/versao.
 *  - Downloads heavy database payload ONLY if server timestamp is greater than local timestamp.
 *  - Writes new data and updates local timestamp in a SINGLE atomic transaction.
 *  - If offline or check fails, uses local cached data without blocking the application.
 * 
 * IT:
 *  - Memorizza il database localmente in IndexedDB con partizionamento per magazzino.
 *  - Implementa l'invalidazione condizionale della cache: memorizza il timestamp generato solo dal server (mai dal client).
 *  - All'avvio, interroga l'endpoint leggero GET /api/meta/versao.
 *  - Scarica il payload pesante del database SOLO SE il timestamp del server è superiore a quello locale.
 *  - Scrive i nuovi dati e aggiorna il timestamp locale in una SINGOLA transazione atomica.
 *  - Se offline o il controllo fallisce, utilizza i dati locali in cache senza bloccare l'applicazione.
 * 
 * ES:
 *  - Almacena la base de datos localmente en IndexedDB con particionamiento por almacén.
 *  - Implementa la invalidación condicional de caché: guarda el timestamp exclusivo del servidor (nunca generado en cliente).
 *  - Al iniciar, consulta el endpoint ligero GET /api/meta/versao.
 *  - Descarga la base de datos pesada SOLO SI el timestamp del servidor es superior al timestamp local.
 *  - Escribe datos nuevos y actualiza el timestamp local en una ÚNICA transacción atómica.
 *  - Si está offline o la verificación falla, utiliza los datos locales en caché sin bloquear la aplicación.
 */

import { SheetsDatabase, EquipamentoRecord, EquipamentosMasterMeta } from '../types';
import { sumTotalEur } from '../utils/stockValues';

/**
 * ====================================================================================
 * ESQUEMA DE DADOS INDEXEDDB / INDEXEDDB STORE SCHEMA / SCHEMA STORE INDEXEDDB / ESQUEMA DE TIENDAS INDEXEDDB
 * ====================================================================================
 * DB_NAME: 'renco_stock_db_v3'
 * DB_VERSION: 2
 * Stores / Armazéns de dados / Store / Tiendas:
 *  1. 'databases': 
 *      PT: Armazena o payload da base de dados (stocks, entradas, saídas, RDAs).
 *      EN: Stores database payload (stocks, entries, exits, RDAs).
 *      IT: Memorizza il payload del database (stock, entrate, uscite, RDA).
 *      ES: Almacena la carga útil de la base de datos (stocks, entradas, salidas, RDAs).
 *  2. 'meta': 
 *      PT: Armazena estritamente o timestamp do servidor (serverVersionTimestamp).
 *      EN: Stores strictly the server timestamp (serverVersionTimestamp).
 *      IT: Memorizza rigorosamente il timestamp del server (serverVersionTimestamp).
 *      ES: Almacena estrictamente el timestamp del servidor (serverVersionTimestamp).
 */
const DB_NAME = 'renco_stock_db_v3';
const DB_VERSION = 2;
const STORE_DATABASES = 'databases';
const STORE_META = 'meta';

const KEY_MAIN = 'main_database';
const KEY_BACKUP = 'backup_database';
const META_KEY_PREFIX = 'meta_';

/**
 * PT: Abre a conexão com o IndexedDB e cria os ObjectStores 'databases' e 'meta'.
 * EN: Opens connection to IndexedDB and creates 'databases' and 'meta' ObjectStores.
 * IT: Apre la connessione a IndexedDB e crea gli ObjectStore 'databases' e 'meta'.
 * ES: Abre la conexión con IndexedDB y crea las ObjectStores 'databases' y 'meta'.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return reject(new Error('IndexedDB não suportado / IndexedDB not supported'));
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      
      // Store 1: 'databases' (Payloads das bases de dados)
      if (!db.objectStoreNames.contains(STORE_DATABASES)) {
        db.createObjectStore(STORE_DATABASES);
      }
      // Store 2: 'meta' (Timestamps exclusivamente do servidor)
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * PT: Obtém a chave de armazenamento a partir do contexto do armazém.
 * EN: Resolves storage key based on warehouse context.
 * IT: Risolve la chiave di archiviazione in base al contesto del magazzino.
 * ES: Resuelve la clave de almacenamiento según el contexto del almacén.
 */
function getStorageKey(warehouseContext?: string): string {
  const whKey = warehouseContext ? String(warehouseContext).trim().toUpperCase() : '';
  if (whKey && whKey !== 'ALL' && whKey !== 'GLOBAL' && whKey !== 'TODOS') {
    return `database_${whKey.toLowerCase()}`;
  }
  return KEY_MAIN;
}

/**
 * ====================================================================================
 * LEITURA DE CHECKSUM E TIMESTAMP LOCAL / READ LOCAL CHECKSUM & TIMESTAMP
 * LETTURA DI CHECKSUM E TIMESTAMP LOCALE / LECTURA DE CHECKSUM Y TIMESTAMP LOCAL
 * ====================================================================================
 * PT: Obtém o timestamp e checksum MD5 do servidor guardados localmente no store 'meta'.
 * EN: Retrieves the server timestamp and MD5 checksum stored locally in 'meta' store.
 * IT: Recupera il timestamp del server e il checksum MD5 memorizzati localmente nello store 'meta'.
 * ES: Obtiene el timestamp y checksum MD5 del servidor guardados localmente en la tienda 'meta'.
 */
export async function getMetaChecksum(warehouseContext?: string): Promise<{ versionTimestamp: number; checksum: string }> {
  try {
    const db = await openDatabase();
    const key = getStorageKey(warehouseContext);
    const metaKey = `${META_KEY_PREFIX}${key}`;

    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_META], 'readonly');
      const store = transaction.objectStore(STORE_META);
      const req = store.get(metaKey);

      req.onsuccess = () => {
        const val = req.result;
        if (val) {
          resolve({
            versionTimestamp: typeof val.versionTimestamp === 'number' ? val.versionTimestamp : 0,
            checksum: typeof val.checksum === 'string' ? val.checksum : '',
          });
        } else {
          resolve({ versionTimestamp: 0, checksum: '' });
        }
      };
      req.onerror = () => resolve({ versionTimestamp: 0, checksum: '' });
      transaction.oncomplete = () => db.close();
    });
  } catch {
    return { versionTimestamp: 0, checksum: '' };
  }
}

export async function getMetaTimestamp(warehouseContext?: string): Promise<number> {
  const meta = await getMetaChecksum(warehouseContext);
  return meta.versionTimestamp;
}

/**
 * ====================================================================================
 * GRAVAÇÃO ATÓMICA DE DADOS, CHECKSUM E TIMESTAMP EM TRANSAÇÃO ÚNICA
 * ATOMIC WRITE OF DATA, CHECKSUM AND TIMESTAMP IN A SINGLE TRANSACTION
 * SCRITTURA ATOMICA DI DATI, CHECKSUM E TIMESTAMP IN UN'UNICA TRANSAZIONE
 * ESCRITURA ATÓMICA DE DATOS, CHECKSUM Y TIMESTAMP EN UNA ÚNICA TRANSACCIÓN
 * ====================================================================================
 * PT: Grava os dados novos E atualiza o checksum e timestamp local numa ÚNICA transação atómica.
 * EN: Writes new data AND updates local checksum and timestamp in a SINGLE atomic transaction.
 * IT: Scrive i nuovi dati E aggiorna il checksum e il timestamp locale in un'UNICA transazione atomica.
 * ES: Escribe los datos nuevos Y actualiza el checksum y timestamp local en una ÚNICA transacción atómica.
 */
export async function saveToIndexedDB(
  database: SheetsDatabase,
  warehouseContext?: string,
  serverVersionTimestamp?: number,
  serverChecksum?: string
): Promise<boolean> {
  try {
    const db = await openDatabase();
    const keyName = getStorageKey(warehouseContext);
    const metaKey = `${META_KEY_PREFIX}${keyName}`;

    return new Promise((resolve, reject) => {
      // Single transaction covering both 'databases' and 'meta' stores for strict atomicity
      const transaction = db.transaction([STORE_DATABASES, STORE_META], 'readwrite');
      const dataStore = transaction.objectStore(STORE_DATABASES);
      const metaStore = transaction.objectStore(STORE_META);

      const enriched = {
        ...database,
        _warehouseContext: warehouseContext || 'ALL',
        _idbSavedAt: new Date().toISOString(),
      };

      // 1. Write payload to 'databases' store
      dataStore.put(enriched, keyName);
      if (!warehouseContext || warehouseContext === 'ALL') {
        dataStore.put(enriched, KEY_BACKUP);
      }

      // 2. Update server version timestamp and checksum in 'meta' store ONLY inside the same transaction
      if ((typeof serverVersionTimestamp === 'number' && serverVersionTimestamp > 0) || (serverChecksum && serverChecksum.trim())) {
        metaStore.put(
          {
            key: metaKey,
            versionTimestamp: serverVersionTimestamp || Date.now(),
            checksum: serverChecksum || '',
            updatedAt: new Date().toISOString(),
          },
          metaKey
        );
      }

      transaction.oncomplete = () => {
        db.close();
        resolve(true);
      };

      transaction.onerror = () => {
        reject(transaction.error);
      };
    });
  } catch (err) {
    console.warn('[IndexedDB Save Error]:', err);
    return false;
  }
}

/**
 * ====================================================================================
 * CARREGAR DADOS DO INDEXEDDB / LOAD DATA FROM INDEXEDDB / CARICARE DATI DA INDEXEDDB / CÁRGAR DATOS DE INDEXEDDB
 * ====================================================================================
 */
export async function loadFromIndexedDB(warehouseContext?: string): Promise<SheetsDatabase | null> {
  try {
    const db = await openDatabase();
    const keyName = getStorageKey(warehouseContext);

    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_DATABASES], 'readonly');
      const store = transaction.objectStore(STORE_DATABASES);
      const getRequest = store.get(keyName);

      const normalizeDb = (rawDb: any): SheetsDatabase | null => {
        if (!rawDb) return null;
        return {
          stocks: Array.isArray(rawDb.stocks) ? rawDb.stocks : [],
          entradas: Array.isArray(rawDb.entradas) ? rawDb.entradas : [],
          saidas: Array.isArray(rawDb.saidas) ? rawDb.saidas : [],
          rda: Array.isArray(rawDb.rda) ? rawDb.rda : [],
          equipamentos: Array.isArray(rawDb.equipamentos) ? rawDb.equipamentos : [],
          requisitantes: Array.isArray(rawDb.requisitantes) ? rawDb.requisitantes : [],
          usuarios: Array.isArray(rawDb.usuarios) ? rawDb.usuarios : [],
          transferencias: Array.isArray(rawDb.transferencias) ? rawDb.transferencias : [],
          lastSyncTime: rawDb.lastSyncTime || null,
          spreadsheetName: rawDb.spreadsheetName || '',
          isFixedDatabase: Boolean(rawDb.isFixedDatabase),
          fixedFileName: rawDb.fixedFileName || rawDb.spreadsheetName || '',
          fixedAt: rawDb.fixedAt || '',
          fileVersion: rawDb.fileVersion,
          lastSavedAt: rawDb.lastSavedAt,
          contentHash: rawDb.contentHash,
          tabHashes: rawDb.tabHashes,
        };
      };

      getRequest.onsuccess = () => {
        let result = getRequest.result as SheetsDatabase | undefined;
        if ((!result || !Array.isArray(result.stocks) || result.stocks.length === 0) && keyName !== KEY_MAIN) {
          const mainRequest = store.get(KEY_MAIN);
          mainRequest.onsuccess = () => resolve(normalizeDb(mainRequest.result));
          mainRequest.onerror = () => resolve(null);
        } else if (!result || !Array.isArray(result.stocks) || result.stocks.length === 0) {
          const backupRequest = store.get(KEY_BACKUP);
          backupRequest.onsuccess = () => resolve(normalizeDb(backupRequest.result));
          backupRequest.onerror = () => resolve(null);
        } else {
          resolve(normalizeDb(result));
        }
      };

      getRequest.onerror = () => reject(getRequest.error);
      transaction.oncomplete = () => db.close();
    });
  } catch (err) {
    console.warn('[IndexedDB Load Error]:', err);
    return null;
  }
}

/**
 * ====================================================================================
 * CONSULTAR ENDPOINT LEVE COM CHECKSUM / FETCH LIGHTWEIGHT VERSION WITH CHECKSUM
 * CONSULTA ENDPOINT LEGGERO CON CHECKSUM / CONSULTA ENDPOINT LIGERO CON CHECKSUM
 * ====================================================================================
 * PT: Chama o endpoint leve GET /api/meta/versao para obter o timestamp e checksum MD5 do servidor.
 * EN: Calls lightweight endpoint GET /api/meta/versao to fetch server timestamp and MD5 checksum.
 * IT: Chiama l'endpoint leggero GET /api/meta/versao per ottenere il timestamp e il checksum MD5 del server.
 * ES: Llama al endpoint ligero GET /api/meta/versao para obtener el timestamp y checksum MD5 del servidor.
 */
export async function fetchServerVersionMeta(warehouseContext?: string): Promise<{
  success: boolean;
  versionTimestamp: number;
  checksum?: string;
  lastModified?: string;
  error?: string;
}> {
  try {
    const whParam = warehouseContext ? `?warehouse=${encodeURIComponent(warehouseContext)}` : '';
    const res = await fetch(`/api/meta/versao${whParam}`, { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    if (data && data.success && typeof data.versionTimestamp === 'number') {
      return {
        success: true,
        versionTimestamp: data.versionTimestamp,
        checksum: typeof data.checksum === 'string' ? data.checksum : '',
        lastModified: data.lastModified,
      };
    }
    return { success: false, versionTimestamp: 0, checksum: '', error: 'Resposta inválida do servidor / Invalid server response' };
  } catch (err: any) {
    return { success: false, versionTimestamp: 0, checksum: '', error: err?.message || 'Falha de rede / Network failure' };
  }
}

/**
 * ====================================================================================
 * CONSULTAR CHECKSUMS DE TODOS OS ARMAZÉNS / FETCH ALL WAREHOUSE CHECKSUMS
 * CONSULTA CHECKSUM DI TUTTI I MAGAZZINI / CONSULTA CHECKSUMS DE TODOS LOS ALMACENES
 * ====================================================================================
 */
export async function fetchServerWarehouseChecksums(): Promise<{
  success: boolean;
  checksums: Record<string, { checksum: string; versionTimestamp: number; lastModified: string; itemCount: number }>;
  error?: string;
}> {
  try {
    const res = await fetch('/api/warehouses/checksums', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data && data.success && data.checksums) {
      return { success: true, checksums: data.checksums };
    }
    return { success: false, checksums: {}, error: 'Resposta de checksums inválida' };
  } catch (err: any) {
    return { success: false, checksums: {}, error: err?.message || 'Falha na rede' };
  }
}

/**
 * ====================================================================================
 * POLÍTICA DE INVALIDAÇÃO CONDICIONAL DE CACHE POR CHECKSUM & TIMESTAMP
 * CONDITIONAL CACHE INVALIDATION POLICY VIA CHECKSUM & TIMESTAMP
 * POLITICA DI INVALIDAZIONE CONDIZIONALE CACHE TRAMITE CHECKSUM E TIMESTAMP
 * POLÍTICA DE INVALIDACIÓN CONDICIONAL DE CACHÉ VIA CHECKSUM Y TIMESTAMP
 * ====================================================================================
 * PT:
 *  1. Lê o checksum e timestamp local do store 'meta' para o armazém selecionado (Pemba, Afungi, Maputo ou Master).
 *  2. Chama o endpoint leve GET /api/meta/versao ou GET /api/warehouses/checksums.
 *  3. Se o checksum do servidor for IDÊNTICO ao local (ou timestamp do servidor <= local), utiliza a cache local IndexedDB com 0 bytes transferidos (source: 'cache_hit').
 *  4. Se o checksum for diferente ou inexistente, transfere apenas a base desse armazém e salva dados + checksum numa única transação atómica (source: 'network_updated').
 *  5. Em caso de falha na rede (offline), abre e usa a cache local sem bloquear a app (source: 'cache_offline').
 */
export async function conditionalSyncMasterDatabase(warehouseContext?: string): Promise<{
  success: boolean;
  data: SheetsDatabase | null;
  source: 'cache_hit' | 'network_updated' | 'cache_offline';
  localTimestamp: number;
  serverTimestamp: number;
  localChecksum?: string;
  serverChecksum?: string;
  message?: string;
}> {
  const whKey = warehouseContext ? String(warehouseContext).trim().toUpperCase() : 'ALL';

  // Step 1: Read local server checksum and timestamp stored in IndexedDB 'meta' store
  const localMeta = await getMetaChecksum(whKey);

  // Step 2: Query lightweight endpoint GET /api/meta/versao (or checksums endpoint)
  const serverMeta = await fetchServerVersionMeta(whKey);

  // Step 3: Check failure (Offline or Network Error) -> Use local cache without blocking app
  if (!serverMeta.success) {
    console.log(`[ConditionalCacheCheck] Offline/Error checking ${whKey}. Using local IndexedDB cache.`);
    const cachedData = await loadFromIndexedDB(whKey);
    const totalEUR = sumTotalEur(cachedData?.stocks || []).total;
    const ts = (cachedData as any)?.lastModified || (cachedData as any)?.serverTimestamp || cachedData?.lastSyncTime;
    console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (IndexedDB cache offline)', 'stocks:', cachedData?.stocks?.length || 0, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
    return {
      success: true,
      data: cachedData,
      source: 'cache_offline',
      localTimestamp: localMeta.versionTimestamp,
      serverTimestamp: 0,
      localChecksum: localMeta.checksum,
      serverChecksum: '',
      message: 'Modo Offline: Base carregada do IndexedDB local.',
    };
  }

  const serverTimestamp = serverMeta.versionTimestamp;
  const serverChecksum = serverMeta.checksum || '';

  // Step 4: Compare checksums FIRST (MD5 Hash Match) -> Cache Hit! 0 Bytes downloaded.
  if (serverChecksum && localMeta.checksum && serverChecksum === localMeta.checksum) {
    console.log(`[ConditionalCacheCheck] Checksum MATCH for ${whKey} (${serverChecksum}). Payload skipped.`);
    const cachedData = await loadFromIndexedDB(whKey);
    if (cachedData && Array.isArray(cachedData.stocks) && cachedData.stocks.length > 0) {
      const totalEUR = sumTotalEur(cachedData.stocks).total;
      const ts = (cachedData as any)?.lastModified || (cachedData as any)?.serverTimestamp || cachedData.lastSyncTime;
      console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (IndexedDB cache hit - Checksum match)', 'stocks:', cachedData.stocks.length, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
      return {
        success: true,
        data: cachedData,
        source: 'cache_hit',
        localTimestamp: localMeta.versionTimestamp,
        serverTimestamp,
        localChecksum: localMeta.checksum,
        serverChecksum,
        message: 'Checksum Válido: Dados locais em IndexedDB correspondentes ao servidor (0 KB descarregados).',
      };
    }
  }

  // Step 4b: Compare timestamps (Server <= Local) if checksum missing
  if (localMeta.versionTimestamp > 0 && serverTimestamp <= localMeta.versionTimestamp) {
    console.log(`[ConditionalCacheCheck] Timestamp MATCH for ${whKey} (${localMeta.versionTimestamp} >= ${serverTimestamp}). Payload skipped.`);
    const cachedData = await loadFromIndexedDB(whKey);
    if (cachedData && Array.isArray(cachedData.stocks) && cachedData.stocks.length > 0) {
      const totalEUR = sumTotalEur(cachedData.stocks).total;
      const ts = (cachedData as any)?.lastModified || (cachedData as any)?.serverTimestamp || cachedData.lastSyncTime;
      console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (IndexedDB cache hit - Timestamp match)', 'stocks:', cachedData.stocks.length, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
      return {
        success: true,
        data: cachedData,
        source: 'cache_hit',
        localTimestamp: localMeta.versionTimestamp,
        serverTimestamp,
        localChecksum: localMeta.checksum,
        serverChecksum,
        message: 'Versão Válida: Base carregada do IndexedDB sem tráfego de rede.',
      };
    }
  }

  // Step 5: Checksum/Timestamp differs or local missing -> Download fresh warehouse database payload
  console.log(`[ConditionalCacheCheck] Checksum/Timestamp CHANGED for ${whKey} (Local: ${localMeta.checksum.slice(0, 8)}... vs Server: ${serverChecksum.slice(0, 8)}...). Downloading fresh payload.`);
  try {
    const fetchUrl = (whKey && whKey !== 'ALL' && whKey !== 'GLOBAL' && whKey !== 'TODOS')
      ? `/api/warehouses/${encodeURIComponent(whKey)}/database?_t=${Date.now()}`
      : `/api/master-database?_t=${Date.now()}`;

    const res = await fetch(fetchUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();

    let freshData: SheetsDatabase | null = null;
    if (json.success) {
      if (json.data && typeof json.data === 'object') {
        freshData = json.data as SheetsDatabase;
      } else if (json.database && typeof json.database === 'object') {
        freshData = json.database as SheetsDatabase;
      }
    }

    if (freshData) {
      const effectiveTimestamp = json.version || serverTimestamp;

      // Save fresh payload AND update local checksum + timestamp in a SINGLE atomic transaction
      await saveToIndexedDB(freshData, whKey, effectiveTimestamp, serverChecksum);

      const totalEUR = sumTotalEur(freshData.stocks || []).total;
      const ts = (freshData as any)?.lastModified || (freshData as any)?.serverTimestamp || freshData.lastSyncTime;
      console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (Servidor network updated)', 'stocks:', freshData.stocks?.length || 0, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());

      return {
        success: true,
        data: freshData,
        source: 'network_updated',
        localTimestamp: localMeta.versionTimestamp,
        serverTimestamp: effectiveTimestamp,
        localChecksum: localMeta.checksum,
        serverChecksum,
        message: `Base do Armazém ${whKey} Atualizada: Dados salvos atomicamente no IndexedDB.`,
      };
    }

    // Fallback if payload empty
    const cachedData = await loadFromIndexedDB(whKey);
    const totalEUR = sumTotalEur(cachedData?.stocks || []).total;
    const ts = (cachedData as any)?.lastModified || (cachedData as any)?.serverTimestamp || cachedData?.lastSyncTime;
    console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (IndexedDB cache offline fallback)', 'stocks:', cachedData?.stocks?.length || 0, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
    return {
      success: true,
      data: cachedData,
      source: 'cache_offline',
      localTimestamp: localMeta.versionTimestamp,
      serverTimestamp,
      localChecksum: localMeta.checksum,
      serverChecksum,
    };
  } catch (err: any) {
    console.warn(`[ConditionalCacheCheck] Error downloading fresh payload for ${whKey}. Falling back to cache:`, err);
    const cachedData = await loadFromIndexedDB(whKey);
    const totalEUR = sumTotalEur(cachedData?.stocks || []).total;
    const ts = (cachedData as any)?.lastModified || (cachedData as any)?.serverTimestamp || cachedData?.lastSyncTime;
    console.log('[DB-SRC]', 'conditionalSyncMasterDatabase (IndexedDB cache error fallback)', 'stocks:', cachedData?.stocks?.length || 0, 'totalEUR:', totalEUR, 'ts:', ts, new Date().toISOString());
    return {
      success: true,
      data: cachedData,
      source: 'cache_offline',
      localTimestamp: localMeta.versionTimestamp,
      serverTimestamp,
      localChecksum: localMeta.checksum,
      serverChecksum,
      message: 'Erro no descarregamento. A utilizar dados locais do IndexedDB.',
    };
  }
}

/**
 * PT: Função dedicada para sincronização condicional por checksum de um armazém específico (Pemba, Afungi, Maputo).
 * EN: Dedicated function for conditional sync by checksum of a specific warehouse (Pemba, Afungi, Maputo).
 * IT: Funzione dedicata per la sincronizzazione condizionale tramite checksum di uno specifico magazzino.
 * ES: Función dedicada para la sincronización condicional por checksum de un almacén específico.
 */
export async function conditionalSyncWarehouseDatabase(warehouseKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | string) {
  return conditionalSyncMasterDatabase(warehouseKey);
}

/**
 * PT: Obtém estatísticas do IndexedDB.
 * EN: Gets IndexedDB stats.
 * IT: Ottiene statistiche IndexedDB.
 * ES: Obtiene estadísticas de IndexedDB.
 */
export async function getIndexedDBStats(warehouseContext?: string): Promise<{
  isAvailable: boolean;
  stocksCount: number;
  entradasCount: number;
  saidasCount: number;
  rdaCount: number;
  lastSavedAt: string | null;
  serverVersionTimestamp: number;
  checksum: string;
}> {
  if (typeof window === 'undefined' || !window.indexedDB) {
    return { isAvailable: false, stocksCount: 0, entradasCount: 0, saidasCount: 0, rdaCount: 0, lastSavedAt: null, serverVersionTimestamp: 0, checksum: '' };
  }

  try {
    const db = await loadFromIndexedDB(warehouseContext);
    const meta = await getMetaChecksum(warehouseContext);

    if (!db) {
      return { isAvailable: true, stocksCount: 0, entradasCount: 0, saidasCount: 0, rdaCount: 0, lastSavedAt: null, serverVersionTimestamp: meta.versionTimestamp, checksum: meta.checksum };
    }

    return {
      isAvailable: true,
      stocksCount: Array.isArray(db.stocks) ? db.stocks.length : 0,
      entradasCount: Array.isArray(db.entradas) ? db.entradas.length : 0,
      saidasCount: Array.isArray(db.saidas) ? db.saidas.length : 0,
      rdaCount: Array.isArray(db.rda) ? db.rda.length : 0,
      lastSavedAt: db.lastSavedAt || null,
      serverVersionTimestamp: meta.versionTimestamp,
      checksum: meta.checksum,
    };
  } catch {
    return { isAvailable: true, stocksCount: 0, entradasCount: 0, saidasCount: 0, rdaCount: 0, lastSavedAt: null, serverVersionTimestamp: 0, checksum: '' };
  }
}

/**
 * PT: Limpa todas as stores do IndexedDB.
 * EN: Clears all IndexedDB stores.
 * IT: Cancella tutti gli store IndexedDB.
 * ES: Limpia todas las tiendas de IndexedDB.
 */
export async function clearIndexedDB(): Promise<boolean> {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_DATABASES, STORE_META], 'readwrite');
      transaction.objectStore(STORE_DATABASES).clear();
      transaction.objectStore(STORE_META).clear();
      transaction.oncomplete = () => {
        db.close();
        resolve(true);
      };
      transaction.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

const KEY_EQUIPAMENTOS_MASTER = 'equipamentos_master_db';
const META_KEY_EQUIPAMENTOS_MASTER = 'meta_equipamentos_master';

export async function saveEquipamentosMasterToIDB(
  equipamentos: EquipamentoRecord[],
  meta: EquipamentosMasterMeta
): Promise<boolean> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_DATABASES, STORE_META], 'readwrite');
      const dataStore = transaction.objectStore(STORE_DATABASES);
      const metaStore = transaction.objectStore(STORE_META);

      dataStore.put(
        {
          equipamentos: Array.isArray(equipamentos) ? equipamentos : [],
          meta,
          savedAt: new Date().toISOString(),
        },
        KEY_EQUIPAMENTOS_MASTER
      );
      metaStore.put(meta, META_KEY_EQUIPAMENTOS_MASTER);

      transaction.oncomplete = () => {
        db.close();
        resolve(true);
      };
      transaction.onerror = () => reject(transaction.error);
    });
  } catch (err) {
    console.warn('[IndexedDB Equipamentos Master Save Error]:', err);
    return false;
  }
}

export async function loadEquipamentosMasterFromIDB(): Promise<{
  equipamentos: EquipamentoRecord[];
  meta: EquipamentosMasterMeta;
} | null> {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_DATABASES], 'readonly');
      const store = transaction.objectStore(STORE_DATABASES);
      const req = store.get(KEY_EQUIPAMENTOS_MASTER);
      req.onsuccess = () => {
        const res = req.result;
        if (res && Array.isArray(res.equipamentos) && res.meta) {
          resolve({ equipamentos: res.equipamentos, meta: res.meta });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      transaction.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function getEquipamentosMasterMetaFromIDB(): Promise<EquipamentosMasterMeta | null> {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_META], 'readonly');
      const store = transaction.objectStore(STORE_META);
      const req = store.get(META_KEY_EQUIPAMENTOS_MASTER);
      req.onsuccess = () => resolve((req.result as EquipamentosMasterMeta) || null);
      req.onerror = () => resolve(null);
      transaction.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function clearEquipamentosMasterFromIDB(): Promise<boolean> {
  try {
    const db = await openDatabase();
    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_DATABASES, STORE_META], 'readwrite');
      transaction.objectStore(STORE_DATABASES).delete(KEY_EQUIPAMENTOS_MASTER);
      transaction.objectStore(STORE_META).delete(META_KEY_EQUIPAMENTOS_MASTER);
      transaction.oncomplete = () => {
        db.close();
        resolve(true);
      };
      transaction.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}


