import crypto from 'crypto';
import { sqlite } from '../src/db/sqliteDb.ts';

export type TrackingAccessMode = 'ALL' | 'CUSTOM';

export interface TrackingManagerRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  active: boolean;
  canUpdate: boolean;
  accessMode: TrackingAccessMode;
  allowedRdas: string[];
  allowedProjects: string[];
  allowedRequestors: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface TrackingManagerWithSecret extends TrackingManagerRecord {
  passwordHash: string;
}

export interface TrackingSessionRecord {
  tokenHash: string;
  role: 'ADMIN' | 'RESPONSAVEL_RASTREIO';
  actorId: string;
  actorName: string;
  actorContact: string;
  expiresAt: number;
  lastActivityAt: number;
  revoked: number;
  createdAt: string;
}

export interface TrackingAuditLogRecord {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: 'ADMIN' | 'RESPONSAVEL_RASTREIO';
  rdaNo: string;
  poNo: string;
  rowNumber: number | null;
  scope: 'ITEM' | 'ALL_RDA_ITEMS';
  fieldName: string;
  oldValue: string;
  newValue: string;
  sheetSynced: boolean;
  syncNote: string;
  createdAt: string;
}

export interface TrackingOverrideRecord {
  rowKey: string;
  rdaNo: string;
  poNo: string;
  rowNumber: number | null;
  status: string | null;
  entradaMaputo: string | null;
  entradaItaly: string | null;
  entradaPemba: string | null;
  updatedBy: string;
  updatedAt: string;
}

export const SESSION_INACTIVITY_MS = 60 * 60 * 1000; // 60 min inactivity expiry
export const SESSION_ABSOLUTE_MAX_MS = 8 * 60 * 60 * 1000; // 8h max lifetime
export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 min lockout

let initialized = false;

export function initRdaTrackingTables(): void {
  if (initialized) return;
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS rda_tracking_managers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      can_update INTEGER NOT NULL DEFAULT 0,
      access_mode TEXT NOT NULL DEFAULT 'ALL',
      allowed_rdas_json TEXT NOT NULL DEFAULT '[]',
      allowed_projects_json TEXT NOT NULL DEFAULT '[]',
      allowed_requestors_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_rtm_email ON rda_tracking_managers(lower(email));
    CREATE INDEX IF NOT EXISTS idx_rtm_phone ON rda_tracking_managers(phone);

    CREATE TABLE IF NOT EXISTS rda_tracking_sessions (
      token_hash TEXT PRIMARY KEY,
      role TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_contact TEXT NOT NULL DEFAULT '',
      expires_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rts_actor ON rda_tracking_sessions(actor_id);
    CREATE INDEX IF NOT EXISTS idx_rts_expires ON rda_tracking_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS rda_tracking_login_attempts (
      attempt_key TEXT PRIMARY KEY,
      fail_count INTEGER NOT NULL DEFAULT 0,
      first_failed_at INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS rda_tracking_audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      rda_no TEXT NOT NULL,
      po_no TEXT NOT NULL DEFAULT '',
      row_number INTEGER,
      scope TEXT NOT NULL DEFAULT 'ITEM',
      field_name TEXT NOT NULL,
      old_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL DEFAULT '',
      sheet_synced INTEGER NOT NULL DEFAULT 0,
      sync_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rtal_created ON rda_tracking_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rtal_rda ON rda_tracking_audit_logs(rda_no);

    CREATE TABLE IF NOT EXISTS rda_tracking_overrides (
      row_key TEXT PRIMARY KEY,
      rda_no TEXT NOT NULL,
      po_no TEXT NOT NULL DEFAULT '',
      row_number INTEGER,
      status TEXT,
      entrada_maputo TEXT,
      entrada_italy TEXT,
      entrada_pemba TEXT,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rto_rda ON rda_tracking_overrides(rda_no);

    CREATE TABLE IF NOT EXISTS rda_tracking_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  initialized = true;
}

// =========================================================================
// Password Hashing (scrypt + random salt + timing-safe compare)
// =========================================================================

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, hexHash] = parts;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const storedBuf = Buffer.from(hexHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function normalizePhone(raw: string): string {
  return String(raw || '').replace(/[^\d+]/g, '').trim();
}

export function normalizeIdentifier(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.includes('@')) return trimmed.toLowerCase();
  const digits = normalizePhone(trimmed);
  return digits.length >= 6 ? digits : trimmed.toLowerCase();
}

function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => String(x || '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function mapManagerRow(row: any): TrackingManagerWithSecret {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    passwordHash: String(row.password_hash || ''),
    active: Number(row.active) === 1,
    canUpdate: Number(row.can_update) === 1,
    accessMode: row.access_mode === 'CUSTOM' ? 'CUSTOM' : 'ALL',
    allowedRdas: safeParseStringArray(row.allowed_rdas_json),
    allowedProjects: safeParseStringArray(row.allowed_projects_json),
    allowedRequestors: safeParseStringArray(row.allowed_requestors_json),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

export function toPublicManager(m: TrackingManagerWithSecret): TrackingManagerRecord {
  const { passwordHash: _omit, ...pub } = m;
  return pub;
}

// =========================================================================
// Managers CRUD
// =========================================================================

export function listManagers(): TrackingManagerRecord[] {
  initRdaTrackingTables();
  const rows = sqlite
    .prepare('SELECT * FROM rda_tracking_managers ORDER BY created_at DESC')
    .all();
  return rows.map((r) => toPublicManager(mapManagerRow(r)));
}

export function getManagerById(id: string): TrackingManagerWithSecret | null {
  initRdaTrackingTables();
  const row = sqlite
    .prepare('SELECT * FROM rda_tracking_managers WHERE id = ?')
    .get(id);
  return row ? mapManagerRow(row) : null;
}

export function findManagerByIdentifier(identifier: string): TrackingManagerWithSecret | null {
  initRdaTrackingTables();
  const trimmed = String(identifier || '').trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const phoneNorm = normalizePhone(trimmed);

  const byEmail = sqlite
    .prepare("SELECT * FROM rda_tracking_managers WHERE lower(email) = ? AND email != ''")
    .get(lower);
  if (byEmail) return mapManagerRow(byEmail);

  if (phoneNorm.length >= 6) {
    const allWithPhone = sqlite
      .prepare("SELECT * FROM rda_tracking_managers WHERE phone != ''")
      .all() as any[];
    for (const row of allWithPhone) {
      const rowNorm = normalizePhone(row.phone);
      if (rowNorm === phoneNorm || (rowNorm.length >= 9 && phoneNorm.length >= 9 && rowNorm.slice(-9) === phoneNorm.slice(-9))) {
        return mapManagerRow(row);
      }
    }
  }

  return null;
}

export interface CreateManagerInput {
  name: string;
  email?: string;
  phone?: string;
  password: string;
  active?: boolean;
  canUpdate?: boolean;
  accessMode?: TrackingAccessMode;
  allowedRdas?: string[];
  allowedProjects?: string[];
  allowedRequestors?: string[];
}

export function createManager(input: CreateManagerInput): TrackingManagerRecord {
  initRdaTrackingTables();
  const now = new Date().toISOString();
  const id = `rtm-${crypto.randomUUID()}`;
  const cleanEmail = String(input.email || '').trim().toLowerCase();
  const cleanPhone = String(input.phone || '').trim();
  const passwordHash = hashPassword(input.password);
  const accessMode: TrackingAccessMode = input.accessMode === 'CUSTOM' ? 'CUSTOM' : 'ALL';

  sqlite
    .prepare(`
      INSERT INTO rda_tracking_managers (
        id, name, email, phone, password_hash, active, can_update,
        access_mode, allowed_rdas_json, allowed_projects_json, allowed_requestors_json,
        created_at, updated_at, last_login_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    `)
    .run(
      id,
      input.name.trim(),
      cleanEmail,
      cleanPhone,
      passwordHash,
      input.active === false ? 0 : 1,
      input.canUpdate ? 1 : 0,
      accessMode,
      JSON.stringify(Array.from(new Set((input.allowedRdas || []).map((x) => String(x).trim()).filter(Boolean)))),
      JSON.stringify(Array.from(new Set((input.allowedProjects || []).map((x) => String(x).trim()).filter(Boolean)))),
      JSON.stringify(Array.from(new Set((input.allowedRequestors || []).map((x) => String(x).trim()).filter(Boolean)))),
      now,
      now
    );

  const created = getManagerById(id)!;
  return toPublicManager(created);
}

export interface UpdateManagerInput {
  name?: string;
  email?: string;
  phone?: string;
  password?: string;
  active?: boolean;
  canUpdate?: boolean;
  accessMode?: TrackingAccessMode;
  allowedRdas?: string[];
  allowedProjects?: string[];
  allowedRequestors?: string[];
}

export function updateManager(id: string, patch: UpdateManagerInput): TrackingManagerRecord | null {
  initRdaTrackingTables();
  const existing = getManagerById(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  const nextEmail = patch.email !== undefined ? patch.email.trim().toLowerCase() : existing.email;
  const nextPhone = patch.phone !== undefined ? patch.phone.trim() : existing.phone;
  const nextActive = patch.active !== undefined ? Boolean(patch.active) : existing.active;
  const nextCanUpdate = patch.canUpdate !== undefined ? Boolean(patch.canUpdate) : existing.canUpdate;
  const nextAccessMode: TrackingAccessMode =
    patch.accessMode !== undefined ? (patch.accessMode === 'CUSTOM' ? 'CUSTOM' : 'ALL') : existing.accessMode;
  const nextRdas =
    patch.allowedRdas !== undefined
      ? Array.from(new Set(patch.allowedRdas.map((x) => String(x).trim()).filter(Boolean)))
      : existing.allowedRdas;
  const nextProjects =
    patch.allowedProjects !== undefined
      ? Array.from(new Set(patch.allowedProjects.map((x) => String(x).trim()).filter(Boolean)))
      : existing.allowedProjects;
  const nextRequestors =
    patch.allowedRequestors !== undefined
      ? Array.from(new Set(patch.allowedRequestors.map((x) => String(x).trim()).filter(Boolean)))
      : existing.allowedRequestors;
  const nextPasswordHash =
    patch.password && patch.password.trim().length > 0 ? hashPassword(patch.password.trim()) : existing.passwordHash;

  const txn = sqlite.transaction(() => {
    sqlite
      .prepare(`
        UPDATE rda_tracking_managers
        SET name = ?, email = ?, phone = ?, password_hash = ?, active = ?, can_update = ?,
            access_mode = ?, allowed_rdas_json = ?, allowed_projects_json = ?, allowed_requestors_json = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        nextName,
        nextEmail,
        nextPhone,
        nextPasswordHash,
        nextActive ? 1 : 0,
        nextCanUpdate ? 1 : 0,
        nextAccessMode,
        JSON.stringify(nextRdas),
        JSON.stringify(nextProjects),
        JSON.stringify(nextRequestors),
        now,
        id
      );

    // Immediate revocation when deactivated or password changed
    if (!nextActive || (patch.password && patch.password.trim().length > 0)) {
      sqlite.prepare('UPDATE rda_tracking_sessions SET revoked = 1 WHERE actor_id = ?').run(id);
    }
  });
  txn();

  const updated = getManagerById(id)!;
  return toPublicManager(updated);
}

export function deleteManager(id: string): boolean {
  initRdaTrackingTables();
  const txn = sqlite.transaction(() => {
    sqlite.prepare('UPDATE rda_tracking_sessions SET revoked = 1 WHERE actor_id = ?').run(id);
    const info = sqlite.prepare('DELETE FROM rda_tracking_managers WHERE id = ?').run(id);
    return info.changes > 0;
  });
  return txn();
}

export function touchManagerLastLogin(id: string): void {
  initRdaTrackingTables();
  sqlite
    .prepare('UPDATE rda_tracking_managers SET last_login_at = ? WHERE id = ?')
    .run(new Date().toISOString(), id);
}

// =========================================================================
// Sessions & Instant Revocation
// =========================================================================

export function createSession(params: {
  role: 'ADMIN' | 'RESPONSAVEL_RASTREIO';
  actorId: string;
  actorName: string;
  actorContact: string;
}): { token: string; expiresAt: number } {
  initRdaTrackingTables();
  const now = Date.now();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = now + SESSION_ABSOLUTE_MAX_MS;

  // Opportunistic cleanup of expired sessions
  sqlite.prepare('DELETE FROM rda_tracking_sessions WHERE expires_at < ? OR revoked = 1').run(now - 24 * 60 * 60 * 1000);

  sqlite
    .prepare(`
      INSERT INTO rda_tracking_sessions (
        token_hash, role, actor_id, actor_name, actor_contact, expires_at, last_activity_at, revoked, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `)
    .run(
      tokenHash,
      params.role,
      params.actorId,
      params.actorName,
      params.actorContact,
      expiresAt,
      now,
      new Date(now).toISOString()
    );

  return { token: rawToken, expiresAt };
}

export function validateSessionToken(
  rawToken: string
): {
  valid: boolean;
  reason?: 'MISSING' | 'NOT_FOUND' | 'REVOKED' | 'EXPIRED' | 'INACTIVE_ACCOUNT';
  session?: TrackingSessionRecord;
  manager?: TrackingManagerRecord;
} {
  initRdaTrackingTables();
  if (!rawToken) return { valid: false, reason: 'MISSING' };
  const tokenHash = hashSessionToken(rawToken);
  const row = sqlite
    .prepare('SELECT * FROM rda_tracking_sessions WHERE token_hash = ?')
    .get(tokenHash) as any;

  if (!row) return { valid: false, reason: 'NOT_FOUND' };
  if (Number(row.revoked) === 1) return { valid: false, reason: 'REVOKED' };

  const now = Date.now();
  if (now > Number(row.expires_at) || now - Number(row.last_activity_at) > SESSION_INACTIVITY_MS) {
    sqlite.prepare('UPDATE rda_tracking_sessions SET revoked = 1 WHERE token_hash = ?').run(tokenHash);
    return { valid: false, reason: 'EXPIRED' };
  }

  const session: TrackingSessionRecord = {
    tokenHash,
    role: row.role === 'ADMIN' ? 'ADMIN' : 'RESPONSAVEL_RASTREIO',
    actorId: String(row.actor_id),
    actorName: String(row.actor_name),
    actorContact: String(row.actor_contact || ''),
    expiresAt: Number(row.expires_at),
    lastActivityAt: now,
    revoked: 0,
    createdAt: String(row.created_at),
  };

  let manager: TrackingManagerRecord | undefined;
  if (session.role === 'RESPONSAVEL_RASTREIO') {
    const found = getManagerById(session.actorId);
    if (!found || !found.active) {
      sqlite.prepare('UPDATE rda_tracking_sessions SET revoked = 1 WHERE actor_id = ?').run(session.actorId);
      return { valid: false, reason: 'INACTIVE_ACCOUNT' };
    }
    manager = toPublicManager(found);
    session.actorName = manager.name;
  }

  // Slide inactivity window
  sqlite.prepare('UPDATE rda_tracking_sessions SET last_activity_at = ? WHERE token_hash = ?').run(now, tokenHash);

  return { valid: true, session, manager };
}

export function revokeSessionToken(rawToken: string): void {
  initRdaTrackingTables();
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  sqlite.prepare('UPDATE rda_tracking_sessions SET revoked = 1 WHERE token_hash = ?').run(tokenHash);
}

// =========================================================================
// Brute-Force Lockout
// =========================================================================

export function checkLoginLockout(keys: string[]): { locked: boolean; retryAfterSeconds: number } {
  initRdaTrackingTables();
  const now = Date.now();
  let maxRetry = 0;

  for (const key of keys) {
    if (!key) continue;
    const row = sqlite
      .prepare('SELECT fail_count, first_failed_at, locked_until FROM rda_tracking_login_attempts WHERE attempt_key = ?')
      .get(key) as any;
    if (!row) continue;

    if (Number(row.locked_until) > now) {
      const rem = Math.ceil((Number(row.locked_until) - now) / 1000);
      if (rem > maxRetry) maxRetry = rem;
    } else if (now - Number(row.first_failed_at) > LOGIN_LOCKOUT_MS) {
      sqlite.prepare('DELETE FROM rda_tracking_login_attempts WHERE attempt_key = ?').run(key);
    }
  }

  return { locked: maxRetry > 0, retryAfterSeconds: maxRetry };
}

export function recordFailedLogin(keys: string[]): { locked: boolean; remainingAttempts: number; retryAfterSeconds: number } {
  initRdaTrackingTables();
  const now = Date.now();
  let worstLocked = false;
  let minRemaining = LOGIN_MAX_ATTEMPTS;
  let retrySeconds = 0;

  for (const key of keys) {
    if (!key) continue;
    const row = sqlite
      .prepare('SELECT fail_count, first_failed_at, locked_until FROM rda_tracking_login_attempts WHERE attempt_key = ?')
      .get(key) as any;

    let nextCount = 1;
    let firstFailed = now;
    if (row && now - Number(row.first_failed_at) <= LOGIN_LOCKOUT_MS) {
      nextCount = Number(row.fail_count) + 1;
      firstFailed = Number(row.first_failed_at);
    }

    const lockedUntil = nextCount >= LOGIN_MAX_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;
    sqlite
      .prepare(`
        INSERT INTO rda_tracking_login_attempts (attempt_key, fail_count, first_failed_at, locked_until)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(attempt_key) DO UPDATE SET
          fail_count = excluded.fail_count,
          first_failed_at = excluded.first_failed_at,
          locked_until = excluded.locked_until
      `)
      .run(key, nextCount, firstFailed, lockedUntil);

    if (lockedUntil > now) {
      worstLocked = true;
      retrySeconds = Math.max(retrySeconds, Math.ceil((lockedUntil - now) / 1000));
      minRemaining = 0;
    } else {
      minRemaining = Math.min(minRemaining, Math.max(0, LOGIN_MAX_ATTEMPTS - nextCount));
    }
  }

  return { locked: worstLocked, remainingAttempts: minRemaining, retryAfterSeconds: retrySeconds };
}

export function clearFailedLogins(keys: string[]): void {
  initRdaTrackingTables();
  for (const key of keys) {
    if (!key) continue;
    sqlite.prepare('DELETE FROM rda_tracking_login_attempts WHERE attempt_key = ?').run(key);
  }
}

// =========================================================================
// Audit Logs
// =========================================================================

export function insertAuditLog(entry: Omit<TrackingAuditLogRecord, 'id' | 'createdAt'>): TrackingAuditLogRecord {
  initRdaTrackingTables();
  const id = `rtlog-${crypto.randomUUID()}`;
  const createdAt = new Date().toISOString();
  sqlite
    .prepare(`
      INSERT INTO rda_tracking_audit_logs (
        id, actor_id, actor_name, actor_role, rda_no, po_no, row_number, scope,
        field_name, old_value, new_value, sheet_synced, sync_note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      id,
      entry.actorId,
      entry.actorName,
      entry.actorRole,
      entry.rdaNo,
      entry.poNo || '',
      entry.rowNumber ?? null,
      entry.scope,
      entry.fieldName,
      entry.oldValue || '',
      entry.newValue || '',
      entry.sheetSynced ? 1 : 0,
      entry.syncNote || '',
      createdAt
    );

  return { id, ...entry, createdAt };
}

export function listAuditLogs(limit = 300, rdaNoFilter?: string): TrackingAuditLogRecord[] {
  initRdaTrackingTables();
  const safeLimit = Math.min(Math.max(Number(limit) || 200, 1), 1000);
  let rows: any[];
  if (rdaNoFilter && rdaNoFilter.trim()) {
    rows = sqlite
      .prepare('SELECT * FROM rda_tracking_audit_logs WHERE upper(rda_no) LIKE ? ORDER BY created_at DESC LIMIT ?')
      .all(`%${rdaNoFilter.trim().toUpperCase()}%`, safeLimit);
  } else {
    rows = sqlite
      .prepare('SELECT * FROM rda_tracking_audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(safeLimit);
  }
  return rows.map((r) => ({
    id: String(r.id),
    actorId: String(r.actor_id),
    actorName: String(r.actor_name),
    actorRole: r.actor_role === 'ADMIN' ? 'ADMIN' : 'RESPONSAVEL_RASTREIO',
    rdaNo: String(r.rda_no),
    poNo: String(r.po_no || ''),
    rowNumber: r.row_number !== null && r.row_number !== undefined ? Number(r.row_number) : null,
    scope: r.scope === 'ALL_RDA_ITEMS' ? 'ALL_RDA_ITEMS' : 'ITEM',
    fieldName: String(r.field_name),
    oldValue: String(r.old_value || ''),
    newValue: String(r.new_value || ''),
    sheetSynced: Number(r.sheet_synced) === 1,
    syncNote: String(r.sync_note || ''),
    createdAt: String(r.created_at),
  }));
}

// =========================================================================
// Tracking Overrides (Local durable cache / bridge for K, L, M, O columns)
// =========================================================================

export function buildOverrideRowKey(rdaNo: string, poNo: string, rowNumber?: number | null): string {
  const cleanRda = String(rdaNo || '').trim().toUpperCase();
  const cleanPo = String(poNo || '').trim().toUpperCase();
  if (rowNumber && Number.isFinite(Number(rowNumber))) {
    return `${cleanRda}||${cleanPo}||R${Number(rowNumber)}`;
  }
  return `${cleanRda}||${cleanPo}`;
}

export function getAllOverrides(): Map<string, TrackingOverrideRecord> {
  initRdaTrackingTables();
  const rows = sqlite.prepare('SELECT * FROM rda_tracking_overrides').all() as any[];
  const map = new Map<string, TrackingOverrideRecord>();
  for (const r of rows) {
    map.set(String(r.row_key), {
      rowKey: String(r.row_key),
      rdaNo: String(r.rda_no),
      poNo: String(r.po_no || ''),
      rowNumber: r.row_number !== null && r.row_number !== undefined ? Number(r.row_number) : null,
      status: r.status !== null && r.status !== undefined ? String(r.status) : null,
      entradaMaputo: r.entrada_maputo !== null && r.entrada_maputo !== undefined ? String(r.entrada_maputo) : null,
      entradaItaly: r.entrada_italy !== null && r.entrada_italy !== undefined ? String(r.entrada_italy) : null,
      entradaPemba: r.entrada_pemba !== null && r.entrada_pemba !== undefined ? String(r.entrada_pemba) : null,
      updatedBy: String(r.updated_by || ''),
      updatedAt: String(r.updated_at || ''),
    });
  }
  return map;
}

export function upsertOverride(params: {
  rowKey: string;
  rdaNo: string;
  poNo: string;
  rowNumber?: number | null;
  status?: string | null;
  entradaMaputo?: string | null;
  entradaItaly?: string | null;
  entradaPemba?: string | null;
  updatedBy: string;
}): void {
  initRdaTrackingTables();
  const existing = sqlite
    .prepare('SELECT * FROM rda_tracking_overrides WHERE row_key = ?')
    .get(params.rowKey) as any;

  const now = new Date().toISOString();
  const nextStatus = params.status !== undefined ? params.status : existing?.status ?? null;
  const nextMaputo = params.entradaMaputo !== undefined ? params.entradaMaputo : existing?.entrada_maputo ?? null;
  const nextItaly = params.entradaItaly !== undefined ? params.entradaItaly : existing?.entrada_italy ?? null;
  const nextPemba = params.entradaPemba !== undefined ? params.entradaPemba : existing?.entrada_pemba ?? null;

  sqlite
    .prepare(`
      INSERT INTO rda_tracking_overrides (
        row_key, rda_no, po_no, row_number, status, entrada_maputo, entrada_italy, entrada_pemba, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(row_key) DO UPDATE SET
        status = excluded.status,
        entrada_maputo = excluded.entrada_maputo,
        entrada_italy = excluded.entrada_italy,
        entrada_pemba = excluded.entrada_pemba,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `)
    .run(
      params.rowKey,
      String(params.rdaNo || '').trim().toUpperCase(),
      String(params.poNo || '').trim(),
      params.rowNumber ?? null,
      nextStatus,
      nextMaputo,
      nextItaly,
      nextPemba,
      params.updatedBy,
      now
    );
}

// =========================================================================
// Server-Only Sheet Config Store
// =========================================================================

export function getTrackingConfigValue(key: string): string {
  initRdaTrackingTables();
  const row = sqlite.prepare('SELECT value FROM rda_tracking_config WHERE key = ?').get(key) as any;
  return row ? String(row.value) : '';
}

export function setTrackingConfigValue(key: string, value: string): void {
  initRdaTrackingTables();
  const now = new Date().toISOString();
  sqlite
    .prepare(`
      INSERT INTO rda_tracking_config (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .run(key, value.trim(), now);
}
