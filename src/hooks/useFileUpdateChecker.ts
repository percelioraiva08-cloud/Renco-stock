import { useState, useEffect, useCallback, useRef } from "react";
import { sheetsService } from "../services/sheetsService";
import { authService } from "../services/authService";
import { addDiagnosticLog } from "../services/userDiagnosticLogger";
import { SheetsDatabase, MasterFileStatus } from "../types";

// Assinatura da última versão do ficheiro mestre do servidor que ESTE dispositivo já aplicou (ou gravou)
const APPLIED_SIG_KEY = 'renco_applied_master_sig_v1';
const LOCAL_MUTATION_GRACE_MS = 12000;

const getAppliedMasterSig = (): string => {
  try {
    return localStorage.getItem(APPLIED_SIG_KEY) || localStorage.getItem('renco_diff_checksum_v1') || '';
  } catch {
    return '';
  }
};

const setAppliedMasterSig = (sig: string) => {
  try {
    if (sig) localStorage.setItem(APPLIED_SIG_KEY, sig);
  } catch {}
};

const serverSig = (s?: MasterFileStatus | null): string =>
  s ? String(s.contentHash || s.version || s.lastModified || '') : '';

// Sincronização e atualização ativa ativada para garantir sincronia entre servidor, Google Sheets e clientes
const MASTER_FILE_UPDATES_ENABLED = true;

export interface FileUpdateInfo {
  hasUpdate: boolean;
  serverStatus: MasterFileStatus | null;
  isChecking: boolean;
  isApplying: boolean;
  lastChecked: Date | null;
  checkForUpdates: (silent?: boolean) => Promise<boolean>;
  applyUpdate: () => Promise<SheetsDatabase | null>;
  dismissUpdate: () => void;
}

/**
 * Hook para deteção e aplicação 100% AUTOMÁTICA de melhorias e atualizações
 * feitas no ficheiro de stock permanente e dados do armazém (sem congelamento nem loops de re-render).
 */
export function useFileUpdateChecker(
  currentDatabase: SheetsDatabase,
  isOnline: boolean = true,
  onAutoUpdate?: (freshDb: SheetsDatabase, serverStatus?: MasterFileStatus | null) => void,
  autoApply: boolean = true
): FileUpdateInfo {
  const [hasUpdate, setHasUpdate] = useState(false);
  const [serverStatus, setServerStatus] = useState<MasterFileStatus | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const serverStatusRef = useRef<MasterFileStatus | null>(null);
  serverStatusRef.current = serverStatus;

  const dismissedVersionRef = useRef<string | number | null>(null);
  const lastCheckTimeRef = useRef<number>(0);
  const isCheckingRef = useRef<boolean>(false);
  const isApplyingRef = useRef<boolean>(false);

  const onAutoUpdateRef = useRef(onAutoUpdate);
  onAutoUpdateRef.current = onAutoUpdate;

  const currentDbRef = useRef(currentDatabase);
  currentDbRef.current = currentDatabase;

  const autoApplyRef = useRef(autoApply);
  autoApplyRef.current = autoApply;

  // Compara se o ficheiro no servidor é mais recente sem executar MD5 síncrono sobre 14MB na thread de UI
  const isServerNewer = useCallback(
    (status: MasterFileStatus, localDb: SheetsDatabase): boolean => {
      if (!status || !status.hasMaster || !MASTER_FILE_UPDATES_ENABLED) return false;

      // Janela de proteção após mutação local: nunca sobrescrever escritas otimistas ainda em persistência no servidor
      const lastLocalMutation = sheetsService.getLastLocalDbMutationMs();
      if (lastLocalMutation > 0 && Date.now() - lastLocalMutation < LOCAL_MUTATION_GRACE_MS) {
        return false;
      }

      // Se o servidor tiver 0 itens em todas as tabelas, não substitui uma base com dados
      const totalServerItems =
        Number(status.itemCount || 0) +
        Number(status.rdaCount || 0) +
        Number(status.entradasCount || 0) +
        Number(status.saidasCount || 0);
      if (totalServerItems === 0) return false;

      const localStocks = Array.isArray(localDb?.stocks) ? localDb.stocks.length : 0;

      // Verifica se este dispositivo já aplicou ou enviou exatamente esta versão/hash do servidor
      const sig = serverSig(status);
      if (sig && localStocks > 0 && sig === getAppliedMasterSig()) {
        return false;
      }

      if (status.contentHash && localDb?.contentHash && localStocks > 0 && localDb.contentHash === status.contentHash) {
        setAppliedMasterSig(status.contentHash);
        return false;
      }

      if (status.version && localDb?.fileVersion && localStocks > 0 && String(status.version) === String(localDb.fileVersion)) {
        if (sig) setAppliedMasterSig(sig);
        return false;
      }

      // Comparação de timestamps protegendo edições offline locais genuinamente mais recentes (> 2 min),
      // sem bloquear atualizações por pequena diferença de relógio quando o contentHash mudou.
      const serverTimeStr = status.lastSavedAt || status.lastModified;
      const localTimeStr = localDb?.lastSavedAt || localDb?.fixedAt || localDb?.lastSyncTime;
      const sTime = serverTimeStr ? new Date(serverTimeStr).getTime() : 0;
      const lTime = localTimeStr ? new Date(localTimeStr).getTime() : 0;

      const hasDifferentHash = Boolean(
        status.contentHash && localDb?.contentHash && status.contentHash !== localDb.contentHash
      );

      // Se os dados locais forem significativamente mais recentes (> 2 min) que o servidor, nunca substitui
      if (lTime > 0 && sTime > 0 && lTime - sTime > 120000) {
        return false;
      }

      // Se o hash mudou e o relógio local não está > 2 min à frente, aceita a nova versão do servidor
      if (hasDifferentHash) {
        return true;
      }

      // Sem hash distinto: só substitui se o servidor for estritamente mais recente (> 1.5s) ou se o cliente estiver vazio/sem data
      if (lTime > 0 && sTime > 0 && lTime >= sTime) {
        return false;
      }

      if (sTime > 0 && lTime > 0 && sTime - lTime > 1500) {
        return true;
      }

      if (localStocks === 0 || (sTime > 0 && !lTime)) {
        return true;
      }

      return false;
    },
    []
  );

  // Aplicar atualização (descarrega versão mais recente e atualiza o estado sem perda de dados)
  const applyUpdate = useCallback(async (targetStatus?: MasterFileStatus | null): Promise<SheetsDatabase | null> => {
    if (isApplyingRef.current) return null;
    isApplyingRef.current = true;
    setIsApplying(true);
    try {
      let statusBefore: MasterFileStatus | null = targetStatus || null;
      if (!statusBefore) {
        try {
          statusBefore = await sheetsService.fetchMasterDatabaseStatus(true);
        } catch {}
      }

      // Garante que uma mutação local iniciada durante o pedido não é revertida
      const lastLocalMutation = sheetsService.getLastLocalDbMutationMs();
      if (lastLocalMutation > 0 && Date.now() - lastLocalMutation < LOCAL_MUTATION_GRACE_MS) {
        return null;
      }

      // Descarrega a versão mais recente do ficheiro mestre a partir do servidor
      const freshDb = await sheetsService.fetchMasterDatabaseFromServer();
      if (
        freshDb &&
        ((freshDb.stocks && freshDb.stocks.length > 0) ||
          (freshDb.rda && freshDb.rda.length > 0) ||
          (freshDb.entradas && freshDb.entradas.length > 0))
      ) {
        // Verifica novamente após download pesado se o utilizador fez operação local entretanto
        const postMutation = sheetsService.getLastLocalDbMutationMs();
        if (postMutation > 0 && Date.now() - postMutation < LOCAL_MUTATION_GRACE_MS) {
          return null;
        }

        const effectiveStatus = statusBefore || targetStatus || serverStatusRef.current;
        if (effectiveStatus?.contentHash) {
          freshDb.contentHash = effectiveStatus.contentHash;
        }
        if (effectiveStatus?.version) {
          freshDb.fileVersion = effectiveStatus.version;
        }
        if (effectiveStatus?.lastSavedAt || effectiveStatus?.lastModified) {
          freshDb.lastSavedAt = effectiveStatus.lastSavedAt || effectiveStatus.lastModified;
        }

        sheetsService.saveDatabase(freshDb, false);
        setAppliedMasterSig(serverSig(effectiveStatus));
        setHasUpdate(false);

        authService.syncUsersWithServer().catch(() => {});

        if (onAutoUpdateRef.current) {
          onAutoUpdateRef.current(freshDb, effectiveStatus);
        }
        return freshDb;
      }
      return null;
    } catch (err: any) {
      const isNetwork = err?.name === 'TypeError' || String(err).includes('Failed to fetch');
      if (isNetwork) {
        console.warn("[AutoUpdate Offline] Sem ligação ao servidor. Mantendo dados locais com segurança.");
      } else {
        console.error("[AutoUpdate] Erro ao descarregar e aplicar dados:", err);
      }
      return null;
    } finally {
      isApplyingRef.current = false;
      setIsApplying(false);
    }
  }, []);

  const checkForUpdates = useCallback(async (silent: boolean = false): Promise<boolean> => {
    const now = Date.now();
    const minInterval = silent ? 15000 : 3000;
    if (now - lastCheckTimeRef.current < minInterval) {
      return false;
    }
    if (isCheckingRef.current || isApplyingRef.current) {
      return false;
    }

    lastCheckTimeRef.current = now;
    isCheckingRef.current = true;
    if (!silent) {
      setIsChecking(true);
    }

    try {
      const status = await sheetsService.fetchMasterDatabaseStatus();
      if (!silent) {
        setLastChecked(new Date());
      }

      const totalItems = (status?.itemCount || 0) + (status?.rdaCount || 0) + (status?.entradasCount || 0) + (status?.saidasCount || 0);
      if (status && status.hasMaster && totalItems > 0) {
        if (serverSig(status) !== serverSig(serverStatusRef.current)) {
          setServerStatus(status);
        }
        const newer = isServerNewer(status, currentDbRef.current);
        if (newer) {
          if (autoApplyRef.current) {
            await applyUpdate(status);
            return true;
          } else {
            setHasUpdate(true);
            return true;
          }
        } else {
          setHasUpdate((prev) => (prev ? false : prev));
          return false;
        }
      } else {
        setHasUpdate((prev) => (prev ? false : prev));
        return false;
      }
    } catch {
      return false;
    } finally {
      isCheckingRef.current = false;
      if (!silent) {
        setIsChecking(false);
      }
    }
  }, [isServerNewer, applyUpdate]);

  const checkForUpdatesRef = useRef(checkForUpdates);
  checkForUpdatesRef.current = checkForUpdates;

  // Dispensar notificação temporariamente
  const dismissUpdate = useCallback(() => {
    const curr = serverStatusRef.current;
    if (curr) {
      dismissedVersionRef.current = curr.version || curr.lastModified;
    }
    setHasUpdate(false);
  }, []);

  // Ciclo de verificação em segundo plano (SSE em tempo real + fallback silencioso a cada 30s)
  useEffect(() => {
    if (!isOnline) return;

    const initialTimer = setTimeout(() => {
      checkForUpdatesRef.current(true);
    }, 2500);

    // Sincronização Bidirecional em Tempo Real via Server-Sent Events (SSE)
    let eventSource: EventSource | null = null;
    try {
      if (typeof window !== "undefined" && "EventSource" in window) {
        eventSource = new EventSource("/api/master-database/events");
        eventSource.onmessage = (event) => {
          try {
            const status: MasterFileStatus = JSON.parse(event.data);
            const totalItems = (status?.itemCount || 0) + (status?.rdaCount || 0) + (status?.entradasCount || 0) + (status?.saidasCount || 0);
            if (status && status.hasMaster && totalItems > 0) {
              if (serverSig(status) !== serverSig(serverStatusRef.current)) {
                setServerStatus(status);
              }
              const newer = isServerNewer(status, currentDbRef.current);
              if (newer) {
                if (autoApplyRef.current) {
                  applyUpdate(status);
                } else {
                  setHasUpdate(true);
                }
              }
            }
          } catch (e) {
            console.warn("[SSE Parse Error]:", e);
          }
        };

        // Escuta atualizações de contas de utilizador em tempo real emitidas pelo servidor
        eventSource.addEventListener("users_updated", (event: any) => {
          try {
            const parsed = JSON.parse(event.data);
            if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
              addDiagnosticLog("useFileUpdateChecker", "SYNC", parsed.users, `SSE users_updated recebido com ${parsed.users.length} utilizadores`);
              authService.saveUsers(parsed.users, false);
            }
          } catch (e) {
            console.warn("[SSE Users Parse Error]:", e);
          }
        });

        eventSource.onerror = () => {
          // EventSource tenta reconectar automaticamente
        };
      }
    } catch (e) {
      console.warn("[SSE Connection Error]:", e);
    }

    // Ciclo de verificação silencioso de reserva a cada 60 segundos (SSE já garante atualização imediata)
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        checkForUpdatesRef.current(true);
      }
    }, 60000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        checkForUpdatesRef.current(true);
      }
    };

    const handleFocus = () => {
      checkForUpdatesRef.current(true);
    };

    const handlePageShow = () => {
      checkForUpdatesRef.current(true);
    };

    const handleOnline = () => {
      setTimeout(() => {
        checkForUpdatesRef.current(true);
      }, 1500);
    };

    window.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("online", handleOnline);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      if (eventSource) {
        try {
          eventSource.close();
        } catch {}
      }
      window.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("online", handleOnline);
    };
  }, [isOnline, isServerNewer, applyUpdate]);

  return {
    hasUpdate,
    serverStatus,
    isChecking,
    isApplying,
    lastChecked,
    checkForUpdates,
    applyUpdate,
    dismissUpdate,
  };
}