export interface UserDiagnosticLog {
  id: string;
  timestamp: string;
  source: 'authService' | 'sheetsService' | 'server' | 'useFileUpdateChecker' | 'UI';
  action: 'READ' | 'CREATE' | 'DELETE' | 'UPDATE' | 'SAVE' | 'SYNC' | 'OVERWRITE_PREVENTED';
  usersCount: number;
  usernames: string[];
  details: string;
}

const DIAGNOSTIC_STORAGE_KEY = 'renco_user_diagnostic_logs_v1';
const MAX_LOGS = 500;

export function addDiagnosticLog(
  source: UserDiagnosticLog['source'],
  action: UserDiagnosticLog['action'],
  users: Array<{ username?: string; id?: string; nome?: string }> = [],
  details: string
): UserDiagnosticLog {
  const usernames = users.map((u) => u.username || u.id || u.nome || 'desconhecido').filter(Boolean);
  const newEntry: UserDiagnosticLog = {
    id: `diag-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    timestamp: new Date().toISOString(),
    source,
    action,
    usersCount: users.length,
    usernames,
    details,
  };

  try {
    const existing = getDiagnosticLogs();
    const updated = [newEntry, ...existing].slice(0, MAX_LOGS);
    localStorage.setItem(DIAGNOSTIC_STORAGE_KEY, JSON.stringify(updated));
  } catch (e) {
    console.warn('[UserDiagnosticLogger] Erro ao gravar log no localStorage:', e);
  }

  return newEntry;
}

export function getDiagnosticLogs(): UserDiagnosticLog[] {
  try {
    const raw = localStorage.getItem(DIAGNOSTIC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.warn('[UserDiagnosticLogger] Erro ao ler logs do localStorage:', e);
  }
  return [];
}

export function clearDiagnosticLogs(): void {
  try {
    localStorage.removeItem(DIAGNOSTIC_STORAGE_KEY);
  } catch (_) {}
}

export function exportDiagnosticLogsToJSON(): void {
  const logs = getDiagnosticLogs();
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(logs, null, 2));
  const downloadAnchor = document.createElement('a');
  downloadAnchor.setAttribute('href', dataStr);
  downloadAnchor.setAttribute('download', `RENCO_Diagnostico_Utilizadores_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '_')}.json`);
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}
