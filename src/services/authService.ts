import { AppUser, UserActivityLog, ActivityActionType, UserRole, UserPresence } from '../types';
import * as XLSX from 'xlsx';
import { addDiagnosticLog, getDiagnosticLogs, clearDiagnosticLogs, exportDiagnosticLogsToJSON, UserDiagnosticLog } from './userDiagnosticLogger';
import { getMaputoNowIso, canAccessActivityView } from '../utils/authorUtils';
import { getActiveLocale } from '../i18n/formatters';

const STORAGE_KEYS = {
  USERS: 'renco_auth_users_v2',
  CURRENT_SESSION: 'renco_current_user_session_v2',
  LAST_USERNAME: 'renco_last_login_username',
  AUDIT_LOGS: 'renco_audit_logs_v2',
  AUDIT_PENDING: 'renco_audit_pending_v1',
  SESSION_WAREHOUSE: 'renco_session_warehouse_ctx_v1',
};

// Limite de inatividade da sessão (em minutos) — fácil de alterar
export const SESSION_INACTIVITY_LIMIT_MINUTES = 60;
export const SESSION_INACTIVITY_LIMIT_MS = SESSION_INACTIVITY_LIMIT_MINUTES * 60 * 1000;
const SESSION_TOUCH_THROTTLE_MS = 10000; // Máximo de 1 escrita no sessionStorage a cada 10 segundos

interface PersistedSessionSnapshot {
  id: string;
  username: string;
  nome?: string;
  funcao: UserRole;
  lastActivityAt: number;
}

// Contas do sistema oficiais criadas pelo utilizador
export const DEFAULT_USERS: AppUser[] = [
  {
    id: 'usr-admin-master',
    username: 'praiva',
    nome: 'Percélio Raiva (Administrador)',
    email: 'percelio.raiva@renco.it',
    password: 'Jhonatan13',
    funcao: 'ADMIN',
    cargo: 'Gestor Geral de Armazém & TI',
    departamento: 'Direção de Projeto 8900',
    status: 'ATIVO',
    createdAt: '2026-01-01T08:00:00.000Z',
    lastLogin: new Date().toISOString(),
  },
  {
    id: 'usr-admin-alias',
    username: 'admin',
    nome: 'Percélio Raiva',
    email: 'percelio.raiva@renco.it',
    password: 'admin',
    funcao: 'ADMIN',
    cargo: 'Warehouse Manager',
    departamento: 'Direção de Projeto 8900',
    status: 'ATIVO',
    createdAt: '2026-01-01T08:00:00.000Z',
    lastLogin: new Date().toISOString(),
  },
  {
    id: 'usr-1790854530527-ien6',
    username: 'anania',
    nome: 'ANANIA',
    email: '',
    password: '123',
    funcao: 'OPERADOR',
    cargo: 'Fiel de Armazém',
    departamento: 'Armazém - Pemba',
    status: 'ATIVO',
    createdAt: '2026-10-01T11:35:30.527Z',
  },
];

// Logs iniciais de demonstração
const INITIAL_LOGS: UserActivityLog[] = [
  {
    id: 'log-init-1',
    userId: 'usr-admin-master',
    userName: 'Percélio Raiva',
    userRole: 'ADMIN',
    action: 'Inicialização do Sistema',
    actionType: 'LOGIN',
    details: 'Sessão iniciada como Warehouse Manager no Projeto 8900.',
    timestamp: new Date(Date.now() - 3600 * 1000 * 4).toISOString(),
  },
  {
    id: 'log-init-2',
    userId: 'usr-admin-master',
    userName: 'Percélio Raiva',
    userRole: 'ADMIN',
    action: 'Configuração da Base Mestre',
    actionType: 'EXCEL_IMPORT',
    details: 'Base de dados mestre permanente fixada no Armazém Pemba.',
    timestamp: new Date(Date.now() - 3600 * 1000 * 3).toISOString(),
  },
];

export class AuthService {
  private activeRuntimeUser: AppUser | null = null;
  private lastActivityAt: number = 0;
  private lastStorageWriteAt: number = 0;
  private isFlushingAudit: boolean = false;

  constructor() {
    // Limpa apenas sessões legadas em localStorage (sessão ativa agora vive em sessionStorage sem palavra-passe)
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);
    } catch (_) {}
    this.restoreSessionFromStorage();
  }

  private saveSessionSnapshot(user: AppUser, activityTimestamp: number = Date.now()): void {
    this.lastActivityAt = activityTimestamp;
    this.lastStorageWriteAt = Date.now();
    try {
      if (typeof sessionStorage === 'undefined') return;
      const snapshot: PersistedSessionSnapshot = {
        id: user.id,
        username: user.username,
        nome: user.nome,
        funcao: user.funcao,
        lastActivityAt: activityTimestamp,
      };
      sessionStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, JSON.stringify(snapshot));
    } catch (_) {}
  }

  private clearPersistedSessionSnapshot(): void {
    this.lastActivityAt = 0;
    try {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);
        sessionStorage.removeItem('renco_session_snapshot_v1');
        sessionStorage.removeItem(STORAGE_KEYS.SESSION_WAREHOUSE);
      }
    } catch (_) {}
  }

  restoreSessionFromStorage(): AppUser | null {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      const raw = sessionStorage.getItem(STORAGE_KEYS.CURRENT_SESSION);
      if (!raw) return null;

      const parsed = JSON.parse(raw) as Partial<PersistedSessionSnapshot>;
      if (!parsed || (!parsed.id && !parsed.username) || !parsed.lastActivityAt) {
        this.clearPersistedSessionSnapshot();
        return null;
      }

      const elapsed = Date.now() - Number(parsed.lastActivityAt);
      if (elapsed > SESSION_INACTIVITY_LIMIT_MS) {
        console.log(`[SESSION] motivo: expiração por inatividade (${SESSION_INACTIVITY_LIMIT_MINUTES} min)`);
        this.clearPersistedSessionSnapshot();
        return null;
      }

      const deletedKeys = this.getDeletedKeys();
      const targetId = String(parsed.id || '').toLowerCase();
      const targetUsername = String(parsed.username || '').toLowerCase();
      if ((targetId && deletedKeys.has(targetId)) || (targetUsername && deletedKeys.has(targetUsername))) {
        console.log('[SESSION] motivo: utilizador eliminado');
        this.clearPersistedSessionSnapshot();
        return null;
      }

      const users = this.getUsers();
      const found = users.find(
        (u) =>
          (parsed.id && u.id === parsed.id) ||
          (parsed.username && u.username.toLowerCase() === targetUsername)
      );

      if (!found || found.status === 'INATIVO') {
        console.log('[SESSION] motivo: utilizador desativado ou inexistente ao restaurar sessão');
        this.clearPersistedSessionSnapshot();
        return null;
      }

      this.activeRuntimeUser = {
        ...found,
        funcao: found.funcao || (parsed.funcao as UserRole) || 'OPERADOR',
      };
      this.lastActivityAt = Number(parsed.lastActivityAt);
      if (!parsed.nome && found.nome) {
        this.saveSessionSnapshot(this.activeRuntimeUser, this.lastActivityAt);
      }
      return this.activeRuntimeUser;
    } catch (_) {
      this.clearPersistedSessionSnapshot();
      return null;
    }
  }

  touchSessionActivity(force: boolean = false): void {
    if (!this.activeRuntimeUser) return;
    const now = Date.now();
    this.lastActivityAt = now;
    if (force || now - this.lastStorageWriteAt >= SESSION_TOUCH_THROTTLE_MS) {
      this.saveSessionSnapshot(this.activeRuntimeUser, now);
    }
  }

  getLastActivityTimestamp(): number {
    if (this.lastActivityAt > 0) return this.lastActivityAt;
    try {
      if (typeof sessionStorage !== 'undefined') {
        const raw = sessionStorage.getItem(STORAGE_KEYS.CURRENT_SESSION);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.lastActivityAt) return Number(parsed.lastActivityAt);
        }
      }
    } catch (_) {}
    return 0;
  }

  isSessionExpired(): boolean {
    if (!this.activeRuntimeUser) return false;
    const last = this.getLastActivityTimestamp();
    if (!last) return false;
    return Date.now() - last > SESSION_INACTIVITY_LIMIT_MS;
  }

  getSessionWarehouseContext(): string | null {
    try {
      if (typeof sessionStorage === 'undefined') return null;
      return sessionStorage.getItem(STORAGE_KEYS.SESSION_WAREHOUSE);
    } catch {
      return null;
    }
  }

  setSessionWarehouseContext(warehouseContext: string): void {
    try {
      if (typeof sessionStorage === 'undefined' || !warehouseContext) return;
      sessionStorage.setItem(STORAGE_KEYS.SESSION_WAREHOUSE, warehouseContext);
    } catch {}
  }

  // Distinção explícita entre Warehouse Manager (Admin) e Warehouse Manager Padrão (Manager)
  isAdmin(role?: UserRole): boolean {
    return role === 'ADMIN';
  }

  isWarehouseManager(role?: UserRole): boolean {
    return role === 'ADMIN' || role === 'MANAGER';
  }

  canPerformSystemAction(role: UserRole = 'OPERADOR', action: 'import' | 'purge' | 'permissions' | 'users' | 'settings' = 'users'): boolean {
    // O Administrador Geral (ADMIN) possui privilégios totais de sistema (importação, purga, gestão de permissões, gestão de utilizadores).
    // O Warehouse Manager padrão (MANAGER) fica limitado às operações diárias de gestão de stock e RDAs, sem poderes de sistema.
    return role === 'ADMIN';
  }

  // Gestão de Rastreio de Contas Eliminadas no Cliente
  getDeletedKeys(): Set<string> {
    const set = new Set<string>();
    try {
      const raw = localStorage.getItem('renco_deleted_users_keys');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((k: string) => {
            if (k) set.add(String(k).toLowerCase());
          });
        }
      }
    } catch (_) {}
    return set;
  }

  recordDeletedKey(key: string): void {
    try {
      if (!key) return;
      const cleanKey = String(key).toLowerCase();
      const set = this.getDeletedKeys();
      set.add(cleanKey);
      localStorage.setItem('renco_deleted_users_keys', JSON.stringify(Array.from(set)));
    } catch (_) {}
  }

  unrecordDeletedKey(key: string): void {
    try {
      if (!key) return;
      const cleanKey = String(key).toLowerCase();
      const set = this.getDeletedKeys();
      if (set.has(cleanKey)) {
        set.delete(cleanKey);
        localStorage.setItem('renco_deleted_users_keys', JSON.stringify(Array.from(set)));
      }
    } catch (_) {}
  }

  // 1. Obter todos os utilizadores (com salvaguarda de persistência e suporte a eliminações permanentes)
  getUsers(): AppUser[] {
    const deletedKeys = this.getDeletedKeys();
    try {
      const raw =
        localStorage.getItem(STORAGE_KEYS.USERS) ||
        localStorage.getItem('renco_auth_users_reserved_backup') ||
        localStorage.getItem('renco_auth_users_immutable_reserve');

      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter((u: AppUser) => {
            if (!u || (!u.username && !u.id)) return false;
            const uNameKey = (u.username || '').toLowerCase();
            const uIdKey = (u.id || '').toLowerCase();
            return !deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey);
          });
          if (filtered.length > 0) {
            // Garante que utilizadores padrão (incluindo contas restauradas como luis, bertoze, anania) estejam presentes
            const map = new Map<string, AppUser>();
            DEFAULT_USERS.forEach((du) => {
              const uNameKey = (du.username || '').toLowerCase();
              const uIdKey = (du.id || '').toLowerCase();
              if (!deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey)) {
                map.set(uNameKey || uIdKey, du);
              }
            });
            filtered.forEach((u: AppUser) => {
              const key = (u.username || u.id || '').toLowerCase();
              map.set(key, { ...(map.get(key) || {}), ...u });
            });
            const merged = Array.from(map.values());
            addDiagnosticLog('authService', 'READ', merged, `Leitura local consolidada de ${merged.length} utilizadores ativos`);
            return merged;
          }
        }
      }
    } catch (e) {
      console.error('Erro ao ler utilizadores do cache:', e);
    }

    const initial = DEFAULT_USERS.filter((u) => !deletedKeys.has(u.username.toLowerCase()) && !deletedKeys.has(u.id.toLowerCase()));
    addDiagnosticLog('authService', 'READ', initial, `Leitura padrão de fábrica de ${initial.length} utilizadores`);
    this.saveUsers(initial, false);
    return initial;
  }

  // 2. Salvar lista de utilizadores (local e servidor com salvaguarda limpa)
  async saveUsers(users: AppUser[], syncServer: boolean = true): Promise<AppUser[]> {
    const deletedKeys = this.getDeletedKeys();
    // Garante que utilizadores explicitamente passados para gravação não sejam descartados
    const cleanUsers = users.filter((u) => {
      if (!u) return false;
      const uNameKey = (u.username || '').toLowerCase();
      const uIdKey = (u.id || '').toLowerCase();
      // Se o utilizador está na lista a ser guardada, remove-o de deletedKeys para nunca ser bloqueado
      if (deletedKeys.has(uNameKey)) this.unrecordDeletedKey(uNameKey);
      if (deletedKeys.has(uIdKey)) this.unrecordDeletedKey(uIdKey);
      return Boolean(u.username || u.id);
    });

    try {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(cleanUsers));
      localStorage.setItem('renco_auth_users_reserved_backup', JSON.stringify(cleanUsers));
      localStorage.setItem('renco_auth_users_immutable_reserve', JSON.stringify(cleanUsers));
      addDiagnosticLog('authService', 'SAVE', cleanUsers, `Gravação no localStorage de ${cleanUsers.length} utilizadores (syncServer: ${syncServer})`);
    } catch (e) {
      console.error('Erro ao guardar utilizadores:', e);
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('renco_users_updated', { detail: cleanUsers }));
    }

    if (syncServer && typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cleanUsers),
        });
        if (res.ok) {
          const json = await res.json();
          if (json && json.success && Array.isArray(json.users)) {
            const confirmed = json.users.filter((u: AppUser) => Boolean(u && (u.username || u.id)));
            localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(confirmed));
            localStorage.setItem('renco_auth_users_reserved_backup', JSON.stringify(confirmed));
            localStorage.setItem('renco_auth_users_immutable_reserve', JSON.stringify(confirmed));
            addDiagnosticLog('authService', 'SYNC', confirmed, `Servidor confirmou POST /api/users com ${confirmed.length} utilizadores`);
            window.dispatchEvent(new CustomEvent('renco_users_updated', { detail: confirmed }));
            return confirmed;
          }
        }
      } catch (err) {
        console.warn('Falha ao sincronizar utilizadores com servidor:', err);
      }
    }
    return cleanUsers;
  }

  // Sincronizar utilizadores com servidor com reconciliação bidirecional (sem destruir contas locais)
  async syncUsersWithServer(): Promise<AppUser[]> {
    try {
      const res = await fetch(`/api/users?_t=${Date.now()}`);
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.users)) {
          const deletedKeys = this.getDeletedKeys();
          const serverUsers: AppUser[] = json.users.filter((u: AppUser) => {
            if (!u) return false;
            const uNameKey = (u.username || '').toLowerCase();
            const uIdKey = (u.id || '').toLowerCase();
            return !deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey);
          });

          addDiagnosticLog('authService', 'SYNC', serverUsers, `GET /api/users retornou ${serverUsers.length} utilizadores ativos`);

          // Reconciliação Bidirecional: Funde contas do servidor e locais sem apagar as locais
          const localUsers = this.getUsers();
          const userMap = new Map<string, AppUser>();

          // 1. Contas de fábrica
          DEFAULT_USERS.forEach((du) => {
            const key = (du.username || du.id).toLowerCase();
            userMap.set(key, du);
          });

          // 2. Contas do Servidor
          serverUsers.forEach((su) => {
            const key = (su.username || su.id).toLowerCase();
            userMap.set(key, { ...(userMap.get(key) || {}), ...su });
          });

          // 3. Contas locais (mantém apenas contas criadas localmente que o servidor ainda não tenha, sem sobrescrever status/permissões do servidor)
          let hasLocalOnlyUsers = false;
          localUsers.forEach((lu) => {
            const key = (lu.username || lu.id).toLowerCase();
            if (!deletedKeys.has(key) && !userMap.has(key)) {
              hasLocalOnlyUsers = true;
              userMap.set(key, lu);
            }
          });

          const consolidated = Array.from(userMap.values());

          // Atualiza cache local
          this.saveUsers(consolidated, false);

          // Se houver contas locais que não estavam no servidor, envia-as para o servidor para que fiquem salvas permanentemente lá
          if (hasLocalOnlyUsers) {
            fetch('/api/users', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(consolidated),
            }).catch((err) => console.warn('Erro ao propagar contas locais para o servidor:', err));
          }

          // Atualiza ou termina sessão ativa caso o utilizador tenha sido desativado, eliminado ou alterado no servidor
          const current = this.getCurrentSession();
          if (current) {
            const currIdLower = (current.id || '').toLowerCase();
            const currUsernameLower = (current.username || '').toLowerCase();
            const serverCurr = serverUsers.find(
              (u: AppUser) =>
                (u.id && u.id.toLowerCase() === currIdLower) ||
                (u.username && u.username.toLowerCase() === currUsernameLower)
            );
            const updatedCurr = consolidated.find(
              (u: AppUser) =>
                (u.id && u.id.toLowerCase() === currIdLower) ||
                (u.username && u.username.toLowerCase() === currUsernameLower)
            );

            if (deletedKeys.has(currIdLower) || deletedKeys.has(currUsernameLower)) {
              this.logout('utilizador eliminado');
              return consolidated;
            }

            if ((serverCurr && serverCurr.status === 'INATIVO') || (updatedCurr && updatedCurr.status === 'INATIVO')) {
              this.logout('utilizador desativado no servidor');
              return consolidated;
            }

            if (serverUsers.length > 0 && !serverCurr) {
              this.logout('utilizador apagado no servidor');
              return consolidated;
            }

            if (
              updatedCurr &&
              (updatedCurr.funcao !== current.funcao ||
                updatedCurr.nome !== current.nome ||
                updatedCurr.avatar !== current.avatar ||
                updatedCurr.status !== current.status ||
                updatedCurr.cargo !== current.cargo ||
                updatedCurr.armazemAcesso !== current.armazemAcesso)
            ) {
              const refreshed = { ...current, ...updatedCurr };
              this.activeRuntimeUser = refreshed;
              this.saveSessionSnapshot(refreshed, this.lastActivityAt || Date.now());
            }
          }

          return consolidated;
        }
      }
    } catch (e) {
      console.warn('Servidor offline ao buscar utilizadores, usando locais:', e);
    }
    return this.getUsers();
  }

  // Subscrever a atualizações de utilizadores
  subscribeToUserUpdates(callback: (users: AppUser[]) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (e: any) => {
      callback(e.detail || this.getUsers());
    };
    window.addEventListener('renco_users_updated', handler);
    return () => window.removeEventListener('renco_users_updated', handler);
  }

  // Gestão do Último Nome de Utilizador Ativo (para conveniência no seletor de perfil)
  getLastUsername(): string {
    try {
      return localStorage.getItem(STORAGE_KEYS.LAST_USERNAME) || '';
    } catch (_) {
      return '';
    }
  }

  setLastUsername(username: string): void {
    try {
      if (username) {
        localStorage.setItem(STORAGE_KEYS.LAST_USERNAME, username.trim());
      }
    } catch (_) {}
  }

  // 3. Obter sessão atual (restaura automaticamente do sessionStorage se estiver dentro do limite de inatividade)
  getCurrentSession(): AppUser | null {
    if (this.activeRuntimeUser) {
      if (this.isSessionExpired()) {
        this.logout(`expiração por inatividade (${SESSION_INACTIVITY_LIMIT_MINUTES} min)`);
        return null;
      }
      return this.activeRuntimeUser;
    }
    return this.restoreSessionFromStorage();
  }

  // 4. Efetuar Login
  login(
    usernameOrEmail: string,
    passwordOrPin: string,
    _rememberMe = false
  ): { success: boolean; user?: AppUser; error?: string } {
    const cleanUser = usernameOrEmail.trim().toLowerCase();
    const cleanPass = passwordOrPin.trim();

    const users = this.getUsers();
    const found = users.find(
      (u) =>
        u.username.toLowerCase() === cleanUser ||
        (u.email && u.email.toLowerCase() === cleanUser) ||
        (cleanUser === 'storekeeper' && u.funcao === 'OPERADOR') ||
        ((cleanUser === 'warehouse' || cleanUser === 'warehouse manager' || cleanUser === 'manager') && u.funcao === 'ADMIN')
    );

    if (!found) {
      return { success: false, error: 'Nome de utilizador ou email não encontrado.' };
    }

    if (found.status === 'INATIVO') {
      return {
        success: false,
        error: 'Esta conta encontra-se bloqueada/inativa. Contacte o Warehouse Manager.',
      };
    }

    // Validação de password (se configurada)
    if (found.password && found.password !== cleanPass) {
      return { success: false, error: 'Palavra-passe ou PIN incorreto.' };
    }

    // Atualiza lastLogin
    const updatedUser: AppUser = {
      ...found,
      lastLogin: new Date().toISOString(),
    };

    const updatedList = users.map((u) => (u.id === found.id ? updatedUser : u));
    this.saveUsers(updatedList);

    // Define sessão ativa em runtime e persiste apenas snapshot seguro em sessionStorage (sem palavra-passe)
    this.activeRuntimeUser = updatedUser;
    this.saveSessionSnapshot(updatedUser, Date.now());
    console.log(`[SESSION] motivo: login efetuado (@${updatedUser.username})`);

    // Guarda apenas o último username para facilidade de seleção visual (sem credenciais em localStorage)
    try {
      this.setLastUsername(updatedUser.username);
      localStorage.removeItem(STORAGE_KEYS.CURRENT_SESSION);
    } catch (err) {
      console.warn('Erro ao armazenar sessão:', err);
    }

    // Regista log de atividade
    this.logActivity({
      userId: updatedUser.id,
      userName: updatedUser.nome,
      userUsername: updatedUser.username,
      userRole: updatedUser.funcao,
      warehouse: this.getSessionWarehouseContext(),
      action: 'Início de Sessão',
      actionType: 'LOGIN',
      details: `Utilizador ${updatedUser.nome} (${updatedUser.username}) autenticou-se com sucesso com permissão ${updatedUser.funcao}.`,
    });

    return { success: true, user: updatedUser };
  }

  // 5. Efetuar Logout
  logout(reason: string = 'logout manual'): void {
    const current = this.activeRuntimeUser;
    this.activeRuntimeUser = null;
    this.clearPersistedSessionSnapshot();
    console.log(`[SESSION] motivo: ${reason}`);
    if (current) {
      this.logoutPresence(current.id).catch(() => {});
      this.logActivity({
        userId: current.id,
        userName: current.nome,
        userUsername: current.username,
        userRole: current.funcao,
        warehouse: this.getSessionWarehouseContext(),
        action: 'Encerramento de Sessão',
        actionType: 'LOGOUT',
        details: `Utilizador ${current.nome} terminou a sua sessão (${reason}).`,
      });
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('renco_session_terminated', { detail: { reason } }));
    }
  }

  // 6. Criar Utilizador (Privilégio do Warehouse Manager)
  async createUser(
    newUser: Omit<AppUser, 'id' | 'createdAt' | 'lastLogin'>,
    adminUser: AppUser
  ): Promise<{ success: boolean; user?: AppUser; error?: string }> {
    if (adminUser.funcao !== 'ADMIN') {
      return { success: false, error: 'Apenas o Warehouse Manager tem permissão para criar contas.' };
    }

    const cleanUsername = newUser.username.trim().toLowerCase();
    if (!cleanUsername) {
      return { success: false, error: 'Nome de utilizador é obrigatório.' };
    }

    const users = this.getUsers();
    if (users.some((u) => u.username.toLowerCase() === cleanUsername)) {
      return { success: false, error: `O utilizador "${cleanUsername}" já existe.` };
    }

    // Se este nome de utilizador esteve na lista de eliminados, remove a restrição
    this.unrecordDeletedKey(cleanUsername);

    const created: AppUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      username: cleanUsername,
      nome: newUser.nome.trim(),
      email: newUser.email?.trim() || '',
      password: newUser.password?.trim() || '123',
      funcao: newUser.funcao,
      cargo: newUser.cargo?.trim() || '',
      departamento: newUser.departamento?.trim() || 'Armazém Pemba',
      armazemAcesso: newUser.armazemAcesso || (newUser.funcao === 'ADMIN' || newUser.funcao === 'MANAGER' ? 'AMBOS' : 'PEMBA'),
      status: newUser.status || 'ATIVO',
      createdAt: new Date().toISOString(),
    };

    const updatedList = [created, ...users];
    addDiagnosticLog('authService', 'CREATE', [created], `Criado utilizador @${created.username} (${created.nome}) por ${adminUser.nome}`);
    await this.saveUsers(updatedList, true);

    // Envia ação addUsuario para o Google Apps Script se configurado
    try {
      const { sheetsService } = await import('./sheetsService');
      if (sheetsService.hasConfiguredUrl()) {
        await sheetsService.addUsuarioRecord({
          username: created.username,
          nome: created.nome,
          email: created.email,
          password: created.password,
          funcao: created.funcao,
          cargo: created.cargo,
          departamento: created.departamento,
          status: created.status,
        });
      }
    } catch (err) {
      console.warn('Falha ao enviar utilizador para Google Sheets:', err);
    }

    // Registar log de auditoria
    this.logActivity({
      userId: adminUser.id,
      userName: adminUser.nome,
      userRole: adminUser.funcao,
      action: 'Criação de Conta de Utilizador',
      actionType: 'USER_CREATE',
      details: `Warehouse Manager criou conta para "${created.nome}" (Utilizador: ${created.username}, Nível: ${created.funcao === 'ADMIN' ? 'Warehouse Manager' : created.funcao === 'OPERADOR' ? 'Storekeeper' : created.funcao}, Cargo: ${created.cargo || 'N/A'}).`,
      target: created.id,
    });

    return { success: true, user: created };
  }

  // 7. Atualizar Utilizador

  // 7.1. Atualizar Perfil Próprio do Utilizador (Nome de exibição, Avatar Local e Senha de Acesso)
  async updateProfile(
    userId: string,
    updates: {
      nome?: string;
      avatar?: string;
      email?: string;
      cargo?: string;
      departamento?: string;
      password?: string;
    }
  ): Promise<{ success: boolean; user?: AppUser; error?: string }> {
    const users = this.getUsers();
    const index = users.findIndex((u) => u.id === userId);
    if (index === -1) {
      return { success: false, error: "Utilizador não encontrado no sistema." };
    }

    const current = users[index];
    const passwordChanged = Boolean(updates.password && updates.password.trim() && updates.password.trim() !== current.password);

    const updated: AppUser = {
      ...current,
      nome: updates.nome !== undefined && updates.nome.trim() ? updates.nome.trim() : current.nome,
      avatar: updates.avatar !== undefined ? updates.avatar : current.avatar,
      email: updates.email !== undefined ? updates.email.trim() : current.email,
      cargo: updates.cargo !== undefined ? updates.cargo.trim() : current.cargo,
      departamento: updates.departamento !== undefined ? updates.departamento.trim() : current.departamento,
      password: updates.password && updates.password.trim() ? updates.password.trim() : current.password,
    };

    users[index] = updated;
    addDiagnosticLog('authService', 'UPDATE', [updated], `Perfil próprio atualizado: @${updated.username} (${updated.nome})`);
    await this.saveUsers(users, true);

    if (this.activeRuntimeUser && this.activeRuntimeUser.id === userId) {
      this.activeRuntimeUser = updated;
      this.saveSessionSnapshot(updated, this.lastActivityAt || Date.now());
    }

    this.logActivity({
      userId: updated.id,
      userName: updated.nome,
      userRole: updated.funcao,
      action: "Atualização de Perfil",
      actionType: "USER_UPDATE",
      details: `O utilizador "${updated.nome}" (@${updated.username}) atualizou os seus dados de perfil (Nome/Avatar${passwordChanged ? " e nova senha de acesso" : ""}).`,
      target: updated.id,
    });

    return { success: true, user: updated };
  }

  async updateUser(
    userId: string,
    updates: Partial<AppUser>,
    adminUser: AppUser
  ): Promise<{ success: boolean; user?: AppUser; error?: string }> {
    if (adminUser.funcao !== 'ADMIN') {
      return { success: false, error: 'Apenas o Warehouse Manager pode modificar contas.' };
    }

    const users = this.getUsers();
    const index = users.findIndex((u) => u.id === userId);
    if (index === -1) {
      return { success: false, error: 'Utilizador não encontrado.' };
    }

    const current = users[index];

    // Se estiver a alterar username, verificar duplicado e desmarcar no rastreio
    if (updates.username && updates.username.toLowerCase() !== current.username.toLowerCase()) {
      const cleanUsername = updates.username.trim().toLowerCase();
      if (users.some((u) => u.id !== userId && u.username.toLowerCase() === cleanUsername)) {
        return { success: false, error: `O nome de utilizador "${cleanUsername}" já está em uso.` };
      }
      this.unrecordDeletedKey(cleanUsername);
    }

    const updated: AppUser = {
      ...current,
      ...updates,
      username: updates.username ? updates.username.trim().toLowerCase() : current.username,
      nome: updates.nome ? updates.nome.trim() : current.nome,
    };

    users[index] = updated;
    addDiagnosticLog('authService', 'UPDATE', [updated], `Atualizado utilizador @${updated.username} por admin ${adminUser.nome}`);
    await this.saveUsers(users, true);

    // Se o utilizador editado for o utilizador atual, atualiza ou encerra sessão
    if (this.activeRuntimeUser && this.activeRuntimeUser.id === userId) {
      if (updated.status === 'INATIVO') {
        this.logout('utilizador desativado');
      } else {
        this.activeRuntimeUser = updated;
        this.saveSessionSnapshot(updated, this.lastActivityAt || Date.now());
      }
    }

    this.logActivity({
      userId: adminUser.id,
      userName: adminUser.nome,
      userRole: adminUser.funcao,
      action: 'Atualização de Conta',
      actionType: 'USER_UPDATE',
      details: `Warehouse Manager atualizou a conta de "${updated.nome}" (${updated.username}). Nível: ${updated.funcao === 'ADMIN' ? 'Warehouse Manager' : updated.funcao === 'OPERADOR' ? 'Storekeeper' : updated.funcao}, Estado: ${updated.status}.`,
      target: updated.id,
    });

    return { success: true, user: updated };
  }

  // 8. Eliminar Utilizador (Com Registo Permanente de Eliminação)
  async deleteUser(userId: string, adminUser: AppUser): Promise<{ success: boolean; error?: string }> {
    if (adminUser.funcao !== 'ADMIN') {
      return { success: false, error: 'Apenas o Warehouse Manager pode eliminar contas.' };
    }

    const users = this.getUsers();
    const target = users.find((u) => u.id === userId || u.username.toLowerCase() === String(userId).toLowerCase());
    if (!target) {
      return { success: false, error: 'Utilizador não encontrado.' };
    }

    // Proteção: não permitir que o admin se elimine a si próprio
    if (adminUser.id === target.id || adminUser.username.toLowerCase() === target.username.toLowerCase()) {
      return { success: false, error: 'Não pode eliminar a sua própria conta de Warehouse Manager enquanto tiver sessão iniciada.' };
    }

    // Proteção: verificar se é o único admin ativo
    const adminCount = users.filter((u) => u.funcao === 'ADMIN' && u.status === 'ATIVO').length;
    if (target.funcao === 'ADMIN' && adminCount <= 1) {
      return { success: false, error: 'Não é possível eliminar o único Warehouse Manager ativo do sistema.' };
    }

    // Regista chaves de eliminação permanentes no cliente
    if (target.id) this.recordDeletedKey(target.id);
    if (target.username) this.recordDeletedKey(target.username);

    addDiagnosticLog('authService', 'DELETE', [target], `Eliminado utilizador @${target.username} (${target.nome}) por admin ${adminUser.nome}`);

    const filtered = users.filter((u) => u.id !== target.id && u.username.toLowerCase() !== target.username.toLowerCase());
    await this.saveUsers(filtered, false);

    if (typeof window !== 'undefined') {
      try {
        const res = await fetch('/api/users/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: target.id, adminUsername: adminUser.username }),
        });
        if (res.ok) {
          const json = await res.json();
          if (json && json.success && Array.isArray(json.users)) {
            const serverUsers = json.users.filter((u: AppUser) => {
              if (!u) return false;
              const uNameKey = (u.username || '').toLowerCase();
              const uIdKey = (u.id || '').toLowerCase();
              return uIdKey !== target.id.toLowerCase() && uNameKey !== target.username.toLowerCase();
            });
            await this.saveUsers(serverUsers, false);
          }
        }
      } catch (err) {
        console.warn('Erro ao sincronizar eliminação com servidor:', err);
      }
    }

    this.logActivity({
      userId: adminUser.id,
      userName: adminUser.nome,
      userRole: adminUser.funcao,
      action: 'Eliminação de Conta',
      actionType: 'USER_DELETE',
      details: `Warehouse Manager eliminou a conta do utilizador "${target.nome}" (${target.username}).`,
      target: target.id,
    });

    return { success: true };
  }

  getDiagnosticLogs(): UserDiagnosticLog[] {
    return getDiagnosticLogs();
  }

  clearDiagnosticLogs(): void {
    clearDiagnosticLogs();
  }

  exportDiagnosticLogsToJSON(): void {
    exportDiagnosticLogsToJSON();
  }

  addDiagnosticLog(
    source: UserDiagnosticLog['source'],
    action: UserDiagnosticLog['action'],
    users: Array<{ username?: string; id?: string; nome?: string }> = [],
    details: string
  ): UserDiagnosticLog {
    return addDiagnosticLog(source, action, users, details);
  }

  // 9. Histórico de Atividades & Auditoria (Audit Logs - Append-Only com Fila & Nova Tentativa)

  private getAuthHeaders(userOverride?: AppUser | null): Record<string, string> {
    const sess = userOverride || this.activeRuntimeUser || this.getCurrentSession();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sess) {
      if (sess.id) headers['x-user-id'] = sess.id;
      if (sess.username) headers['x-username'] = sess.username;
      if (sess.funcao) headers['x-user-role'] = sess.funcao;
    }
    return headers;
  }

  getPendingAuditLogs(): UserActivityLog[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AUDIT_PENDING);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  }

  private savePendingAuditLogs(pending: UserActivityLog[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.AUDIT_PENDING, JSON.stringify(pending));
    } catch (_) {}
  }

  private enqueuePendingAuditLog(log: UserActivityLog): void {
    const pending = this.getPendingAuditLogs();
    if (!pending.some((p) => p.id === log.id)) {
      this.savePendingAuditLogs([log, ...pending]);
    }
  }

  async flushPendingAuditLogs(): Promise<{ synced: number }> {
    if (typeof window === 'undefined' || this.isFlushingAudit) return { synced: 0 };
    if (typeof navigator !== 'undefined' && !navigator.onLine) return { synced: 0 };

    const pending = this.getPendingAuditLogs();
    if (pending.length === 0) return { synced: 0 };

    this.isFlushingAudit = true;
    try {
      const batch = pending.slice(0, 100);
      const res = await fetch('/api/audit-logs', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify(batch),
      });
      if (res.ok) {
        const json = await res.json();
        const confirmedIds = new Set<string>(
          Array.isArray(json?.ids) ? json.ids : batch.map((b) => b.id)
        );
        const remaining = this.getPendingAuditLogs().filter((p) => !confirmedIds.has(p.id));
        this.savePendingAuditLogs(remaining);
        return { synced: confirmedIds.size };
      }
    } catch (_) {
      // Mantém na fila para próxima tentativa automática
    } finally {
      this.isFlushingAudit = false;
    }
    return { synced: 0 };
  }

  getAuditLogs(): UserActivityLog[] {
    const pending = this.getPendingAuditLogs();
    let cached: UserActivityLog[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.AUDIT_LOGS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          cached = parsed;
        }
      }
    } catch (e) {
      console.error('Erro ao ler logs de auditoria:', e);
    }

    if (cached.length === 0 && pending.length === 0) {
      this.saveAuditLogs(INITIAL_LOGS, false);
      return INITIAL_LOGS;
    }

    // Mescla pendentes não sincronizados com cache local sem duplicar
    const byId = new Map<string, UserActivityLog>();
    pending.forEach((l) => { if (l?.id) byId.set(l.id, l); });
    cached.forEach((l) => { if (l?.id && !byId.has(l.id)) byId.set(l.id, l); });
    return Array.from(byId.values()).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  saveAuditLogs(logs: UserActivityLog[], syncPendingOnly: boolean = false): void {
    try {
      // Cache local rápido (o arquivo completo de 24+ meses vive no servidor data/audit/AAAA-MM.json)
      const capped = logs.slice(0, 1000);
      localStorage.setItem(STORAGE_KEYS.AUDIT_LOGS, JSON.stringify(capped));
    } catch (e) {
      console.error('Erro ao salvar logs:', e);
    }

    if (syncPendingOnly && typeof window !== 'undefined') {
      this.flushPendingAuditLogs().catch(() => {});
    }
  }

  async fetchAuditLogsPaginated(filters?: {
    from?: string;
    to?: string;
    user?: string[];
    type?: string[];
    warehouse?: string;
    search?: string;
    limit?: number;
    cursor?: number;
  }): Promise<{
    success: boolean;
    forbidden?: boolean;
    logs: UserActivityLog[];
    total: number;
    hasMore: boolean;
    nextCursor: number | null;
  }> {
    const current = this.getCurrentSession();
    if (!current) {
      return { success: false, forbidden: true, logs: [], total: 0, hasMore: false, nextCursor: null };
    }

    const endpoint = canAccessActivityView(current.funcao) ? '/api/audit-logs' : '/api/audit-logs/self';
    const qs = new URLSearchParams();
    if (filters?.from) qs.set('from', filters.from);
    if (filters?.to) qs.set('to', filters.to);
    if (filters?.user && filters.user.length > 0) qs.set('user', filters.user.join(','));
    if (filters?.type && filters.type.length > 0) qs.set('type', filters.type.join(','));
    if (filters?.warehouse && filters.warehouse !== 'ALL' && filters.warehouse !== 'TODOS') {
      qs.set('warehouse', filters.warehouse);
    }
    if (filters?.search) qs.set('search', filters.search);
    qs.set('limit', String(filters?.limit || 1000));
    qs.set('cursor', String(filters?.cursor || 0));

    try {
      await this.flushPendingAuditLogs();
      const res = await fetch(`${endpoint}?${qs.toString()}`, {
        headers: this.getAuthHeaders(current),
      });
      if (res.status === 403 || res.status === 401) {
        return { success: false, forbidden: true, logs: [], total: 0, hasMore: false, nextCursor: null };
      }
      if (res.ok) {
        const json = await res.json();
        const serverLogs: UserActivityLog[] = Array.isArray(json.logs) ? json.logs : [];
        // Mescla quaisquer registos pendentes locais (ex.: recém-feitos offline) sem duplicar
        const pending = this.getPendingAuditLogs().filter((p) => {
          if (canAccessActivityView(current.funcao)) return true;
          return p.userId === current.id || (p.userUsername && p.userUsername === current.username);
        });
        const map = new Map<string, UserActivityLog>();
        pending.forEach((l) => map.set(l.id, l));
        serverLogs.forEach((l) => {
          if (!map.has(l.id)) map.set(l.id, l);
        });
        const merged = Array.from(map.values()).sort(
          (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        );
        return {
          success: true,
          logs: merged,
          total: Math.max(Number(json.total || 0), merged.length),
          hasMore: Boolean(json.hasMore),
          nextCursor: json.nextCursor ?? null,
        };
      }
    } catch (e) {
      console.warn('Servidor offline ao buscar logs:', e);
    }

    const fallback = this.getAuditLogs();
    return {
      success: true,
      logs: fallback,
      total: fallback.length,
      hasMore: false,
      nextCursor: null,
    };
  }

  async syncAuditLogsWithServer(): Promise<UserActivityLog[]> {
    const res = await this.fetchAuditLogsPaginated({ limit: 2000, cursor: 0 });
    if (res.success && res.logs.length > 0) {
      this.saveAuditLogs(res.logs, false);
      return res.logs;
    }
    return this.getAuditLogs();
  }

  logActivity(params: {
    userId?: string;
    userName?: string;
    userUsername?: string;
    userRole?: UserRole;
    action: string;
    actionType: ActivityActionType;
    details: string;
    target?: string;
    warehouse?: string;
    origin?: 'online' | 'offline';
    changes?: Array<{ field: string; before: any; after: any }>;
    deletedData?: Record<string, any>;
    metadata?: {
      pn?: string;
      description?: string;
      quantity?: number;
      unitM?: string;
      fleetNo?: string;
      rdaNumber?: string;
      project?: string;
      requestor?: string;
      [key: string]: any;
    };
  }): UserActivityLog {
    const current = this.activeRuntimeUser || this.getCurrentSession();
    const isOfflineNow = typeof navigator !== 'undefined' ? !navigator.onLine : false;
    const newLog: UserActivityLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      userId: params.userId || current?.id || 'usr-system',
      userName: params.userName || current?.nome || 'Sistema',
      userUsername: params.userUsername || current?.username || '',
      userRole: params.userRole || current?.funcao || 'ADMIN',
      action: params.action,
      actionType: params.actionType,
      details: params.details,
      target: params.target,
      warehouse: params.warehouse || (this.getSessionWarehouseContext() || 'PEMBA').toUpperCase(),
      origin: params.origin || (isOfflineNow ? 'offline' : 'online'),
      timestamp: getMaputoNowIso(),
      changes: params.changes,
      deletedData: params.deletedData,
      metadata: params.metadata,
    };

    const currentLogs = this.getAuditLogs();
    const updated = [newLog, ...currentLogs];
    this.enqueuePendingAuditLog(newLog);
    this.saveAuditLogs(updated, true);

    return newLog;
  }

  clearAuditLogs(_adminUser: AppUser): { success: boolean; error?: string } {
    return {
      success: false,
      error: 'O histórico de auditoria é imutável (apenas acréscimo) e não pode ser apagado.',
    };
  }

  // 10. Exportar Histórico para Excel (.xlsx)
  exportAuditLogsToExcel(logs: UserActivityLog[]): void {
    const rows = logs.map((l, index) => ({
      'Nº': index + 1,
      'Data & Hora': new Date(l.timestamp).toLocaleString(getActiveLocale()),
      'Utilizador': l.userName,
      'Nível de Acesso': l.userRole,
      'Tipo de Operação': l.actionType,
      'Ação': l.action,
      'Detalhes': l.details,
      'ID de Registo': l.id,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Histórico de Atividades');

    const fileName = `RENCO_Historico_Auditoria_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);
  }

  // 11. Presença em Tempo Real (Heartbeat & Quem está Online)
  async sendHeartbeat(currentView: string = 'Dashboard'): Promise<number | null> {
    const current = this.getCurrentSession();
    if (!current) return null;

    try {
      const isMobile =
        typeof window !== 'undefined' &&
        (window.innerWidth < 768 || /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));

      const res = await fetch('/api/users/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: current.id,
          username: current.username,
          nome: current.nome,
          funcao: current.funcao,
          cargo: current.cargo || '',
          departamento: current.departamento || 'Armazém Pemba',
          device: isMobile ? '📱 Telemóvel' : '💻 Computador',
          currentView,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        return typeof data.onlineCount === 'number' ? data.onlineCount : null;
      }
    } catch (_) {}
    return null;
  }

  async getOnlinePresences(): Promise<UserPresence[]> {
    try {
      const res = await fetch('/api/users/online');
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.presences)) {
          return data.presences;
        }
      }
    } catch (_) {}

    // Fallback: se o servidor estiver temporariamente inacessível, usa o utilizador local
    const current = this.getCurrentSession();
    if (current) {
      return [
        {
          userId: current.id,
          username: current.username,
          nome: current.nome,
          funcao: current.funcao,
          cargo: current.cargo,
          departamento: current.departamento,
          device: '💻 Computador',
          currentView: 'Sessão Local',
          lastSeen: new Date().toISOString(),
          isOnline: true,
          status: 'ONLINE',
        },
      ];
    }
    return [];
  }

  async logoutPresence(userId: string): Promise<void> {
    try {
      await fetch('/api/users/logout-presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
    } catch (_) {}
  }

  // 12. Obter Histórico de Todas as Operações de um Utilizador Específico
  getUserAuditLogs(userId: string, username?: string): UserActivityLog[] {
    const all = this.getAuditLogs();
    const cleanU = (username || '').toLowerCase();
    return all.filter((l) => {
      if (l.userId === userId) return true;
      if (cleanU && l.userName.toLowerCase().includes(cleanU)) return true;
      return false;
    });
  }

  // 13. Estatísticas de Operações de um Utilizador
  getUserOperationStats(userId: string, username?: string): {
    total: number;
    entradas: number;
    saidas: number;
    rda: number;
    logins: number;
    gestaoContas: number;
    importacoes: number;
    lastActionDate?: string;
    firstActionDate?: string;
  } {
    const userLogs = this.getUserAuditLogs(userId, username);

    let entradas = 0;
    let saidas = 0;
    let rda = 0;
    let logins = 0;
    let gestaoContas = 0;
    let importacoes = 0;

    userLogs.forEach((l) => {
      switch (l.actionType) {
        case 'ENTRADA':
          entradas++;
          break;
        case 'SAIDA':
          saidas++;
          break;
        case 'RDA':
          rda++;
          break;
        case 'LOGIN':
          logins++;
          break;
        case 'USER_CREATE':
        case 'USER_UPDATE':
        case 'USER_DELETE':
          gestaoContas++;
          break;
        case 'EXCEL_IMPORT':
          importacoes++;
          break;
      }
    });

    const dates = userLogs.map((l) => new Date(l.timestamp).getTime()).filter((t) => !isNaN(t));
    const lastActionDate = dates.length > 0 ? new Date(Math.max(...dates)).toISOString() : undefined;
    const firstActionDate = dates.length > 0 ? new Date(Math.min(...dates)).toISOString() : undefined;

    return {
      total: userLogs.length,
      entradas,
      saidas,
      rda,
      logins,
      gestaoContas,
      importacoes,
      lastActionDate,
      firstActionDate,
    };
  }

  // 14. Exportar Histórico Específico de um Utilizador para Excel
  exportUserAuditLogsToExcel(user: AppUser, logs: UserActivityLog[]): void {
    const rows = logs.map((l, index) => ({
      'Nº': index + 1,
      'Data & Hora': new Date(l.timestamp).toLocaleString(getActiveLocale()),
      'Utilizador': user.nome,
      'Conta': `@${user.username}`,
      'Nível': user.funcao,
      'Tipo de Operação': l.actionType,
      'Ação Realizada': l.action,
      'Detalhes da Operação': l.details,
      'ID Registo': l.id,
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Histórico @${user.username}`);

    const safeName = user.username.replace(/[^a-z0-9]/gi, '_');
    const fileName = `RENCO_Historico_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);
  }
}

export const authService = new AuthService();
