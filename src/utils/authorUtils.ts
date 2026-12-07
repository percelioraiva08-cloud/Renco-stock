import { getActiveLocale } from '../i18n/formatters';
import { UserRole } from '../types';

/**
 * Constante configurável de permissão para a vista de Atividade Global:
 * - false (padrão): apenas ADMIN acede à vista e à API global de auditoria
 * - true: MANAGER também pode aceder em modo só-leitura aos seus armazéns
 */
export const ALLOW_MANAGER_ACTIVITY_VIEW = false;

export const LEGACY_AUTHOR_LABEL = '—';
export const LEGACY_AUTHOR_NOTE = 'Anterior ao controlo de autor';
export const MAPUTO_TIMEZONE = 'Africa/Maputo';

export interface AuthorSnapshot {
  userId: string;
  name: string;
  username: string;
  role: UserRole;
  timestampIso: string;
}

export interface RecordAuthorInfo {
  name: string;
  username: string;
  role?: UserRole | string;
  registeredAt: string;
  lastEditedBy: string;
  lastEditedAt: string;
  isLegacy: boolean;
}

/**
 * Gera string ISO com fuso horário oficial Africa/Maputo (+02:00, sem horário de verão).
 * Exemplo: 2026-11-17T10:35:12.400+02:00
 */
export function getMaputoNowIso(dateInput: Date = new Date()): string {
  const d = dateInput instanceof Date && !isNaN(dateInput.getTime()) ? dateInput : new Date();
  // Africa/Maputo é UTC+2 fixo todo o ano
  const maputoMs = d.getTime() + 2 * 60 * 60 * 1000;
  const m = new Date(maputoMs);
  const yyyy = m.getUTCFullYear();
  const mm = String(m.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(m.getUTCDate()).padStart(2, '0');
  const hh = String(m.getUTCHours()).padStart(2, '0');
  const mi = String(m.getUTCMinutes()).padStart(2, '0');
  const ss = String(m.getUTCSeconds()).padStart(2, '0');
  const ms = String(m.getUTCMilliseconds()).padStart(3, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}.${ms}+02:00`;
}

/**
 * Formata uma data/hora ISO ou Date no fuso horário Africa/Maputo (dd/MM/yyyy HH:mm).
 */
export function formatMaputoDateTime(value?: string | Date | null): string {
  if (!value) return '';
  try {
    const d = value instanceof Date ? value : new Date(String(value));
    if (isNaN(d.getTime())) return String(value);
    const parts = new Intl.DateTimeFormat(getActiveLocale(), {
      timeZone: MAPUTO_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);

    const getPart = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const dd = getPart('day');
    const mm = getPart('month');
    const yyyy = getPart('year');
    const hh = getPart('hour');
    const mi = getPart('minute');
    if (dd && mm && yyyy) {
      return `${dd}/${mm}/${yyyy}${hh && mi ? ` ${hh}:${mi}` : ''}`;
    }
    return d.toLocaleString(getActiveLocale(), { timeZone: MAPUTO_TIMEZONE });
  } catch {
    return String(value || '');
  }
}

function resolveUserDisplayFromLocalDirectory(id?: string, username?: string): { nome?: string; funcao?: UserRole } | null {
  try {
    const cleanId = String(id || '').trim().toLowerCase();
    const cleanUser = String(username || '').trim().toLowerCase();
    if (!cleanId && !cleanUser) return null;

    if (typeof localStorage !== 'undefined') {
      const storageKeys = [
        'renco_auth_users_v2',
        'renco_auth_users_reserved_backup',
        'renco_auth_users_immutable_reserve',
      ];
      for (const key of storageKeys) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const found = parsed.find((item: any) => {
            if (!item || typeof item !== 'object') return false;
            const itemId = String(item.id || '').trim().toLowerCase();
            const itemUser = String(item.username || '').trim().toLowerCase();
            return (cleanId && itemId === cleanId) || (cleanUser && itemUser === cleanUser);
          });
          if (found) {
            return {
              nome: found.nome ? String(found.nome).trim() : undefined,
              funcao: found.funcao as UserRole | undefined,
            };
          }
        }
      }
    }

    if (cleanUser === 'praiva' || cleanId === 'usr-admin-master') {
      return { nome: 'Percélio Raiva (Administrador)', funcao: 'ADMIN' };
    }
    if (cleanUser === 'admin' || cleanId === 'usr-admin-alias') {
      return { nome: 'Percélio Raiva', funcao: 'ADMIN' };
    }
    if (cleanUser === 'anania' || cleanId === 'usr-1790854530527-ien6') {
      return { nome: 'ANANIA', funcao: 'OPERADOR' };
    }
  } catch {
    // Fallback abaixo
  }
  return null;
}

/**
 * Lê de forma segura o utilizador atualmente autenticado na sessão (sem dependências circulares).
 */
export function getCurrentAuthorSnapshot(): AuthorSnapshot {
  const nowIso = getMaputoNowIso();
  try {
    if (typeof window !== 'undefined' && typeof sessionStorage !== 'undefined') {
      const raw =
        sessionStorage.getItem('renco_current_user_session_v2') ||
        sessionStorage.getItem('renco_session_snapshot_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        const u = parsed?.user || parsed;
        if (u && (u.nome || u.username || u.id)) {
          const dirMatch = !u.nome ? resolveUserDisplayFromLocalDirectory(u.id, u.username) : null;
          const resolvedName = String(u.nome || dirMatch?.nome || u.username || '').trim();
          const resolvedUsername = String(u.username || '').trim().toLowerCase();
          if (resolvedName) {
            return {
              userId: String(u.id || resolvedUsername || 'usr-session'),
              name: resolvedName,
              username: resolvedUsername || resolvedName.toLowerCase(),
              role: (u.funcao as UserRole) || dirMatch?.funcao || 'OPERADOR',
              timestampIso: nowIso,
            };
          }
        }
      }
    }
  } catch {
    // Fallback abaixo
  }
  return {
    userId: 'usr-system',
    name: 'Sistema',
    username: 'sistema',
    role: 'ADMIN',
    timestampIso: nowIso,
  };
}

/**
 * Extrai informações normalizadas de autoria de qualquer registo (Entrada, Saída ou RDA).
 */
export function extractRecordAuthor(
  record: Record<string, any> | null | undefined,
  usersDirectory?: Array<{ username?: string; nome?: string; funcao?: string }>
): RecordAuthorInfo {
  if (!record || typeof record !== 'object') {
    return {
      name: '',
      username: '',
      role: undefined,
      registeredAt: '',
      lastEditedBy: '',
      lastEditedAt: '',
      isLegacy: true,
    };
  }

  const pickDirect = (keys: string[]): string => {
    for (let i = 0; i < keys.length; i++) {
      const val = record[keys[i]];
      if (val !== undefined && val !== null && val !== '') {
        const str = typeof val === 'string' ? val.trim() : String(val).trim();
        if (str !== '') return str;
      }
    }
    return '';
  };

  let name = pickDirect(['REGISTADO POR', 'REGISTADO_POR', 'CREATED BY']);
  let username = pickDirect(['REGISTADO POR USER', 'REGISTADO_POR_USER', 'CREATED BY USER']);
  let registeredAt = pickDirect(['REGISTADO EM', 'REGISTADO_EM', 'CREATED AT']);
  let lastEditedBy = pickDirect(['ULTIMA EDICAO POR', 'ÚLTIMA EDIÇÃO POR', 'ULTIMA_EDICAO_POR', 'LAST EDITED BY']);
  let lastEditedAt = pickDirect(['ULTIMA EDICAO EM', 'ÚLTIMA EDIÇÃO EM', 'ULTIMA_EDICAO_EM', 'LAST EDITED AT']);
  let role: string | undefined = pickDirect(['REGISTADO POR FUNCAO', 'REGISTADO_POR_FUNCAO']);

  // Só faz varredura de chaves normalizadas caso alguma chave com quebra de linha ou capitalização mista exista
  if (!name && !username && !registeredAt && !lastEditedBy && !lastEditedAt) {
    for (const rk in record) {
      if (!Object.prototype.hasOwnProperty.call(record, rk)) continue;
      const c = rk.charCodeAt(0);
      // Rápido filtro pelo primeiro caractere (R/r, U/u, C/c, L/l, Ú/ú, whitespace)
      if (
        c !== 82 && c !== 114 &&
        c !== 85 && c !== 117 &&
        c !== 67 && c !== 99 &&
        c !== 76 && c !== 108 &&
        c !== 218 && c !== 250 &&
        c > 32
      ) {
        continue;
      }
      const val = record[rk];
      if (val === undefined || val === null || val === '') continue;
      const trimmedVal = String(val).trim();
      if (!trimmedVal) continue;
      const normRk = rk.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
      if (!name && (normRk === 'REGISTADO POR' || normRk === 'REGISTADO_POR' || normRk === 'CREATED BY')) name = trimmedVal;
      else if (!username && (normRk === 'REGISTADO POR USER' || normRk === 'REGISTADO_POR_USER' || normRk === 'CREATED BY USER')) username = trimmedVal;
      else if (!registeredAt && (normRk === 'REGISTADO EM' || normRk === 'REGISTADO_EM' || normRk === 'CREATED AT')) registeredAt = trimmedVal;
      else if (!lastEditedBy && (normRk === 'ULTIMA EDICAO POR' || normRk === 'ÚLTIMA EDIÇÃO POR' || normRk === 'ULTIMA_EDICAO_POR' || normRk === 'LAST EDITED BY')) lastEditedBy = trimmedVal;
      else if (!lastEditedAt && (normRk === 'ULTIMA EDICAO EM' || normRk === 'ÚLTIMA EDIÇÃO EM' || normRk === 'ULTIMA_EDICAO_EM' || normRk === 'LAST EDITED AT')) lastEditedAt = trimmedVal;
      else if (!role && (normRk === 'REGISTADO POR FUNCAO' || normRk === 'REGISTADO_POR_FUNCAO')) role = trimmedVal;
    }
  }

  const isLegacy = !name && !username && !registeredAt;

  if (Array.isArray(usersDirectory) && (username || name)) {
    const unameLower = username.toLowerCase();
    const nameLower = name.toLowerCase();
    const matched = usersDirectory.find(
      (u) =>
        (unameLower && u.username && u.username.toLowerCase() === unameLower) ||
        (nameLower && u.nome && u.nome.toLowerCase() === nameLower) ||
        (nameLower && u.username && u.username.toLowerCase() === nameLower)
    );
    if (matched) {
      if (matched.funcao && !role) role = matched.funcao;
      if (matched.nome && (!name || nameLower === unameLower || nameLower === 'sistema')) {
        name = matched.nome;
      }
      if (matched.username && !username) {
        username = matched.username.toLowerCase();
      }
    }
  }

  if (!name && username) {
    name = username;
  }

  return {
    name,
    username,
    role,
    registeredAt,
    lastEditedBy,
    lastEditedAt,
    isLegacy,
  };
}

/**
 * Calcula diferenças campo-a-campo (antes -> depois) para registos editados.
 */
export function computeFieldDiffs(
  beforeObj: Record<string, any> | null | undefined,
  afterObj: Record<string, any> | null | undefined,
  ignoreKeys: string[] = [
    '_id',
    '_rowNumber',
    '_requestId',
    '_updatedAt',
    '_deleted',
    'ULTIMA EDICAO POR',
    'ULTIMA EDICAO EM',
    'REGISTADO EM',
    'REGISTADO POR',
    'REGISTADO POR USER',
  ]
): Array<{ field: string; before: any; after: any }> {
  if (!beforeObj || !afterObj) return [];
  const diffs: Array<{ field: string; before: any; after: any }> = [];
  const ignoreSet = new Set(ignoreKeys.map((k) => k.toUpperCase()));
  const seen = new Set<string>();

  const keys = Array.from(new Set([...Object.keys(beforeObj), ...Object.keys(afterObj)]));
  for (const key of keys) {
    if (key.startsWith('_')) continue;
    const upper = key.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
    if (ignoreSet.has(upper) || seen.has(upper)) continue;

    // Evitar duplicação de chaves de compatibilidade multiline
    if (key.includes('\n')) continue;

    const bVal = beforeObj[key];
    const aVal = afterObj[key];
    const bStr = bVal === undefined || bVal === null ? '' : String(bVal).trim();
    const aStr = aVal === undefined || aVal === null ? '' : String(aVal).trim();

    if (bStr !== aStr) {
      seen.add(upper);
      diffs.push({
        field: key,
        before: bStr === '' ? '—' : bVal,
        after: aStr === '' ? '—' : aVal,
      });
    }
  }
  return diffs;
}

export function canAccessActivityView(role?: UserRole | string | null): boolean {
  const r = String(role || '').toUpperCase();
  if (r === 'ADMIN') return true;
  if (ALLOW_MANAGER_ACTIVITY_VIEW && r === 'MANAGER') return true;
  return false;
}

export function translateRoleLabel(role?: string | null): string {
  switch (String(role || '').toUpperCase()) {
    case 'ADMIN':
      return 'Admin';
    case 'MANAGER':
      return 'Manager';
    case 'SUPERVISOR':
      return 'Supervisor';
    case 'OPERADOR':
      return 'Storekeeper';
    case 'LEITOR':
      return 'Leitor';
    default:
      return role ? String(role) : '';
  }
}
