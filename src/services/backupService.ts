import { SheetsDatabase } from '../types';

export interface ServerBackupMetadata {
  id: string;
  timestamp: string;
  type: 'SCHEDULED' | 'MANUAL';
  author: string;
  totalStocks: number;
  totalEntradas: number;
  totalSaidas: number;
  totalRda: number;
  fileSize: number;
  fileName: string;
  notes?: string;
}

export interface BackupScheduleConfig {
  enabled: boolean;
  intervalHours: number;
  maxBackups: number;
  lastRun?: string;
  nextRun?: string;
}

const CLIENT_STORAGE_KEYS = {
  LAST_SCHEDULED_RUN: 'renco_last_scheduled_backup_run',
  CLIENT_CONFIG: 'renco_backup_client_config',
};

async function safeResponseJson<T = any>(res: Response): Promise<{ ok: boolean; data: T | null; status: number; error?: string }> {
  try {
    const text = await res.text();
    if (!text || !text.trim()) {
      return { ok: res.ok, data: null, status: res.status };
    }
    try {
      const data = JSON.parse(text);
      return { ok: res.ok, data, status: res.status };
    } catch {
      return {
        ok: false,
        data: null,
        status: res.status,
        error: `Resposta não-JSON do servidor (HTTP ${res.status}).`,
      };
    }
  } catch (err: any) {
    return { ok: false, data: null, status: res.status, error: err?.message || 'Falha de rede.' };
  }
}

class BackupService {
  /**
   * Obtém a lista de todas as cópias de segurança guardadas no servidor
   */
  async fetchBackups(): Promise<{ backups: ServerBackupMetadata[]; config: BackupScheduleConfig }> {
    try {
      const res = await fetch(`/api/backups?_t=${Date.now()}`);
      const parsed = await safeResponseJson(res);
      if (!parsed.ok || !parsed.data) {
        throw new Error(parsed.error || `Erro ao obter backups: HTTP ${res.status}`);
      }
      return {
        backups: parsed.data.backups || [],
        config: parsed.data.config || { enabled: true, intervalHours: 6, maxBackups: 30 },
      };
    } catch (err: any) {
      console.warn('[BackupService] Falha ao ligar ao servidor de backups:', err);
      return {
        backups: [],
        config: { enabled: true, intervalHours: 6, maxBackups: 30 },
      };
    }
  }

  /**
   * Obtém as configurações atuais de agendamento de backup
   */
  async fetchBackupConfig(): Promise<BackupScheduleConfig> {
    try {
      const res = await fetch(`/api/backups/config?_t=${Date.now()}`);
      const parsed = await safeResponseJson(res);
      if (parsed.ok && parsed.data?.config) {
        return parsed.data.config;
      }
    } catch (err) {
      console.warn('[BackupService] Erro ao obter config:', err);
    }
    return { enabled: true, intervalHours: 6, maxBackups: 30 };
  }

  /**
   * Atualiza a frequência e estado do backup agendado
   */
  async saveBackupConfig(config: Partial<BackupScheduleConfig>): Promise<BackupScheduleConfig> {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { enabled: true, intervalHours: 6, maxBackups: 30, ...config };
      }
      const res = await fetch('/api/backups/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const parsed = await safeResponseJson(res);
      if (parsed.ok && parsed.data?.config) {
        try {
          localStorage.setItem(CLIENT_STORAGE_KEYS.CLIENT_CONFIG, JSON.stringify(parsed.data.config));
        } catch {}
        return parsed.data.config;
      }
    } catch (err) {
      console.warn('[BackupService] Erro ao salvar config:', err);
    }
    return { enabled: true, intervalHours: 6, maxBackups: 30, ...config };
  }

  /**
   * Cria uma cópia de segurança no servidor (Manual ou Agendada)
   */
  async createBackup(params?: {
    database?: SheetsDatabase;
    type?: 'SCHEDULED' | 'MANUAL';
    author?: string;
    notes?: string;
  }): Promise<{ success: boolean; backup?: ServerBackupMetadata; message?: string }> {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, message: 'Dispositivo em modo offline. O backup será efetuado quando recuperar a ligação.' };
      }

      const payload: any = {
        type: params?.type || 'MANUAL',
        author: params?.author || 'Warehouse Manager (Percélio)',
        notes: params?.notes || (params?.type === 'SCHEDULED' ? 'Cópia de segurança automática periódica' : 'Cópia manual efetuada pelo Warehouse Manager'),
      };

      // Envia a base de dados local atual do utilizador para que o servidor guarde o snapshot real do dispositivo
      if (params?.database && (Array.isArray(params.database.stocks) || Array.isArray(params.database.entradas) || Array.isArray(params.database.saidas) || Array.isArray(params.database.rda))) {
        payload.database = params.database;
      }

      const res = await fetch('/api/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        return {
          success: false,
          message: `Servidor devolveu resposta não-JSON (HTTP ${res.status}).`,
        };
      }

      if (!res.ok || !data || !data.success) {
        return { success: false, message: data?.error || 'Erro ao processar backup no servidor.' };
      }

      try {
        localStorage.setItem(CLIENT_STORAGE_KEYS.LAST_SCHEDULED_RUN, new Date().toISOString());
        window.dispatchEvent(new CustomEvent('backup_completed', { detail: { backup: data.backup } }));
      } catch {}

      return {
        success: true,
        backup: data.backup,
        message: data.message || 'Cópia de segurança guardada no servidor com sucesso!',
      };
    } catch (err: any) {
      console.warn('[BackupService] Aviso na comunicação de backup:', err?.message || err);
      return { success: false, message: err?.message || 'Falha de comunicação com o servidor.' };
    }
  }

  /**
   * Restaura uma cópia de segurança selecionada, substituindo a base mestre
   */
  async restoreBackup(backupId: string): Promise<{ success: boolean; database?: SheetsDatabase; message?: string }> {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, message: 'Ligação de rede necessária para restaurar backups.' };
      }
      const res = await fetch(`/api/backups/${encodeURIComponent(backupId)}/restore`, {
        method: 'POST',
      });

      const text = await res.text();
      let data: any = null;
      try {
        data = JSON.parse(text);
      } catch {
        return { success: false, message: `Erro ao comunicar com o servidor (HTTP ${res.status}).` };
      }

      if (!res.ok || !data || !data.success) {
        return { success: false, message: data?.error || 'Falha ao restaurar cópia de segurança.' };
      }

      return {
        success: true,
        database: data.database,
        message: data.message || 'Cópia de segurança restaurada com sucesso!',
      };
    } catch (err: any) {
      console.warn('[BackupService] Erro ao restaurar backup:', err);
      return { success: false, message: err?.message || 'Erro ao comunicar com o servidor.' };
    }
  }

  /**
   * Elimina um ficheiro de backup do servidor
   */
  async deleteBackup(backupId: string): Promise<{ success: boolean; message?: string }> {
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, message: 'Modo offline.' };
      }
      const res = await fetch(`/api/backups/${encodeURIComponent(backupId)}`, {
        method: 'DELETE',
      });
      const parsed = await safeResponseJson(res);
      const data = parsed.data;
      return {
        success: res.ok && Boolean(data?.success),
        message: data?.message || (res.ok ? 'Cópia eliminada com sucesso.' : (parsed.error || 'Erro ao eliminar cópia.')),
      };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Erro ao eliminar cópia.' };
    }
  }

  /**
   * Descarrega o ficheiro JSON da cópia de segurança
   */
  downloadBackup(backupId: string): void {
    const url = `/api/backups/${encodeURIComponent(backupId)}/download`;
    const link = document.createElement('a');
    link.href = url;
    link.download = `${backupId}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  /**
   * Inicializa o monitor de backup agendado no cliente (executa em background enquanto a app estiver aberta)
   */
  initScheduledBackupClient(
    getDatabase: () => SheetsDatabase | undefined,
    getAuthor: () => string
  ): () => void {
    const checkAndRunBackup = async () => {
      try {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;

        const config = await this.fetchBackupConfig();
        if (!config.enabled) return;

        const db = getDatabase();
        if (!db || !Array.isArray(db.stocks) || db.stocks.length === 0) return;

        let lastRunTime = 0;
        try {
          const raw = localStorage.getItem(CLIENT_STORAGE_KEYS.LAST_SCHEDULED_RUN);
          if (raw) lastRunTime = new Date(raw).getTime();
        } catch {}

        if (config.lastRun) {
          const serverLast = new Date(config.lastRun).getTime();
          if (serverLast > lastRunTime) lastRunTime = serverLast;
        }

        const now = Date.now();
        const intervalMs = (config.intervalHours || 6) * 3600 * 1000;

        // Se já passou o tempo do intervalo
        if (now - lastRunTime >= intervalMs) {
          console.log('[BackupService] Disparando backup agendado da base de dados local para o servidor...');
          const author = getAuthor() || 'Warehouse Manager';
          await this.createBackup({
            database: db,
            type: 'SCHEDULED',
            author: `${author} (Cópia Automática Local)`,
            notes: `Backup automático da base local para o servidor a cada ${config.intervalHours}h`,
          });
        }
      } catch (err) {
        console.warn('[BackupService Scheduler Client]:', err);
      }
    };

    // Executa primeira verificação 12 segundos após arranque da app
    const initialTimer = setTimeout(checkAndRunBackup, 12000);

    // Verifica a cada 10 minutos
    const intervalTimer = setInterval(checkAndRunBackup, 10 * 60 * 1000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalTimer);
    };
  }
}

export const backupService = new BackupService();
