import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ActivityActionType,
  ActivityFieldDiff,
  AppUser,
  EntradaRecord,
  RDARecord,
  SaidaRecord,
  UserActivityLog,
  UserRole,
} from '../types';
import {
  extractRecordAuthor,
  formatMaputoDateTime,
  getMaputoNowIso,
  LEGACY_AUTHOR_LABEL,
  translateRoleLabel,
} from './authorUtils';

export type ActivityCategory =
  | 'RDA_CREATED'
  | 'RDA_STATUS'
  | 'RDA_QTY'
  | 'ENTRADA'
  | 'SAIDA'
  | 'TRANSFER'
  | 'EDIT'
  | 'DELETE'
  | 'EXCEL_IMPORT'
  | 'MANUAL_SYNC'
  | 'USER_PERMISSIONS'
  | 'AUTH'
  | 'OTHER';

export interface ActivityFeedItem {
  id: string;
  timestamp: string;
  timestampMs: number;
  serverTime?: string;
  userId: string;
  userName: string;
  userUsername: string;
  userRole: string;
  actionType: ActivityActionType;
  category: ActivityCategory;
  categoryLabel: string;
  action: string;
  details: string;
  pn?: string;
  description?: string;
  quantity?: number | string;
  unitM?: string;
  fleetNo?: string;
  rdaNumber?: string;
  project?: string;
  requestor?: string;
  warehouse: string;
  origin: 'online' | 'offline';
  target?: string;
  changes?: ActivityFieldDiff[];
  deletedData?: Record<string, any>;
  metadata?: Record<string, any>;
  source: 'audit' | 'sheet' | 'merged';
  isNew: boolean;
}

export const ALL_ACTIVITY_CATEGORIES: ActivityCategory[] = [
  'RDA_CREATED',
  'RDA_STATUS',
  'RDA_QTY',
  'ENTRADA',
  'SAIDA',
  'TRANSFER',
  'EDIT',
  'DELETE',
  'EXCEL_IMPORT',
  'MANUAL_SYNC',
  'USER_PERMISSIONS',
  'AUTH',
];

export function mapActionTypeToCategory(actionType?: ActivityActionType | string): ActivityCategory {
  switch (String(actionType || '').toUpperCase()) {
    case 'RDA':
      return 'RDA_CREATED';
    case 'RDA_STATUS':
      return 'RDA_STATUS';
    case 'RDA_QTY':
      return 'RDA_QTY';
    case 'ENTRADA':
      return 'ENTRADA';
    case 'SAIDA':
      return 'SAIDA';
    case 'TRANSFER':
      return 'TRANSFER';
    case 'EDIT':
      return 'EDIT';
    case 'DELETE':
      return 'DELETE';
    case 'EXCEL_IMPORT':
    case 'BACKUP_RESTORE':
      return 'EXCEL_IMPORT';
    case 'MANUAL_SYNC':
      return 'MANUAL_SYNC';
    case 'USER_CREATE':
    case 'USER_UPDATE':
    case 'USER_DELETE':
    case 'PERMISSIONS':
      return 'USER_PERMISSIONS';
    case 'LOGIN':
    case 'LOGOUT':
      return 'AUTH';
    default:
      return 'OTHER';
  }
}

export function getActivityCategoryLabel(category: ActivityCategory): string {
  switch (category) {
    case 'RDA_CREATED':
      return 'RDA criada';
    case 'RDA_STATUS':
      return 'RDA com estado alterado';
    case 'RDA_QTY':
      return 'Quantidade recebida ajustada';
    case 'ENTRADA':
      return 'Entrada';
    case 'SAIDA':
      return 'Saída';
    case 'TRANSFER':
      return 'Transferência';
    case 'EDIT':
      return 'Edição';
    case 'DELETE':
      return 'Eliminação';
    case 'EXCEL_IMPORT':
      return 'Importação Excel / Restauro';
    case 'MANUAL_SYNC':
      return 'Sincronização manual';
    case 'USER_PERMISSIONS':
      return 'Alteração de utilizadores ou permissões';
    case 'AUTH':
      return 'Login e logout';
    default:
      return 'Operação';
  }
}

export function getActivityCategoryColors(category: ActivityCategory): {
  badge: string;
  dot: string;
  bar: string;
} {
  switch (category) {
    case 'ENTRADA':
      return {
        badge: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
        dot: 'bg-emerald-500',
        bar: 'bg-emerald-500',
      };
    case 'SAIDA':
      return {
        badge: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/60',
        dot: 'bg-sky-500',
        bar: 'bg-sky-500',
      };
    case 'RDA_CREATED':
      return {
        badge: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800/60',
        dot: 'bg-indigo-500',
        bar: 'bg-indigo-500',
      };
    case 'RDA_STATUS':
    case 'RDA_QTY':
      return {
        badge: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/60',
        dot: 'bg-violet-500',
        bar: 'bg-violet-500',
      };
    case 'TRANSFER':
      return {
        badge: 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/60 dark:text-cyan-300 dark:border-cyan-800/60',
        dot: 'bg-cyan-500',
        bar: 'bg-cyan-500',
      };
    case 'EDIT':
      return {
        badge: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/60',
        dot: 'bg-amber-500',
        bar: 'bg-amber-500',
      };
    case 'DELETE':
      return {
        badge: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-700/60',
        dot: 'bg-rose-500',
        bar: 'bg-rose-500',
      };
    case 'EXCEL_IMPORT':
      return {
        badge: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800/60',
        dot: 'bg-teal-500',
        bar: 'bg-teal-500',
      };
    case 'MANUAL_SYNC':
      return {
        badge: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60',
        dot: 'bg-blue-500',
        bar: 'bg-blue-500',
      };
    case 'USER_PERMISSIONS':
      return {
        badge: 'bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950/60 dark:text-fuchsia-300 dark:border-fuchsia-800/60',
        dot: 'bg-fuchsia-500',
        bar: 'bg-fuchsia-500',
      };
    case 'AUTH':
    default:
      return {
        badge: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
        dot: 'bg-slate-400',
        bar: 'bg-slate-400',
      };
  }
}

function parseTimestampMs(ts?: string): number {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  if (!isNaN(parsed)) return parsed;
  // Tentar formato dd/MM/yyyy HH:mm
  const m = String(ts).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (m) {
    const [, dd, mm, yyyy, hh = '00', mi = '00'] = m;
    return Date.parse(`${yyyy}-${mm}-${dd}T${hh}:${mi}:00+02:00`) || 0;
  }
  return 0;
}

export function getMaputoDayKey(tsOrMs: string | number): string {
  const ms = typeof tsOrMs === 'number' ? tsOrMs : parseTimestampMs(tsOrMs);
  if (!ms) return '';
  const maputo = new Date(ms + 2 * 60 * 60 * 1000);
  const y = maputo.getUTCFullYear();
  const m = String(maputo.getUTCMonth() + 1).padStart(2, '0');
  const d = String(maputo.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildDetailSummaryString(parts: {
  pn?: string;
  description?: string;
  quantity?: number | string;
  unitM?: string;
  fleetNo?: string;
  rdaNumber?: string;
  project?: string;
  requestor?: string;
  fallback?: string;
}): string {
  const segments: string[] = [];
  if (parts.pn) segments.push(`PN: ${parts.pn}`);
  if (parts.description) segments.push(String(parts.description));
  if (parts.quantity !== undefined && parts.quantity !== null && String(parts.quantity) !== '') {
    segments.push(`Qtd: ${parts.quantity}${parts.unitM ? ` ${parts.unitM}` : ''}`);
  }
  if (parts.fleetNo) segments.push(`Fleet: ${parts.fleetNo}`);
  if (parts.rdaNumber) segments.push(`RDA: ${parts.rdaNumber}`);
  if (parts.project) segments.push(`Proj: ${parts.project}`);
  if (parts.requestor) segments.push(`Req: ${parts.requestor}`);
  if (segments.length === 0 && parts.fallback) return parts.fallback;
  return segments.join(' · ') || parts.fallback || '—';
}

interface UserLookupMaps {
  byId: Map<string, AppUser>;
  byUsername: Map<string, AppUser>;
  byName: Map<string, AppUser>;
}

function buildUserLookupMaps(users: AppUser[]): UserLookupMaps {
  const byId = new Map<string, AppUser>();
  const byUsername = new Map<string, AppUser>();
  const byName = new Map<string, AppUser>();
  for (const u of users) {
    if (!u) continue;
    if (u.id) byId.set(u.id, u);
    if (u.username) byUsername.set(u.username.toLowerCase(), u);
    if (u.nome) byName.set(u.nome.toLowerCase(), u);
  }
  return { byId, byUsername, byName };
}

function resolveUserLookup(
  name: string,
  username: string,
  userId: string,
  role: string,
  users: AppUser[] | UserLookupMaps
): { userId: string; userName: string; userUsername: string; userRole: string } {
  const cleanName = String(name || '').trim();
  const cleanUsername = String(username || '').trim().toLowerCase();
  let matched: AppUser | undefined;
  if (Array.isArray(users)) {
    matched = users.find(
      (u) =>
        (userId && u.id === userId) ||
        (cleanUsername && u.username?.toLowerCase() === cleanUsername) ||
        (cleanName && u.nome?.toLowerCase() === cleanName.toLowerCase())
    );
  } else {
    matched =
      (userId ? users.byId.get(userId) : undefined) ||
      (cleanUsername ? users.byUsername.get(cleanUsername) : undefined) ||
      (cleanName ? users.byName.get(cleanName.toLowerCase()) : undefined);
  }
  return {
    userId: matched?.id || userId || cleanUsername || cleanName || 'usr-unknown',
    userName: matched?.nome || cleanName || cleanUsername || 'Sistema',
    userUsername: matched?.username || cleanUsername || '',
    userRole: matched?.funcao || role || 'OPERADOR',
  };
}

function normalizeAuditLogToItem(
  log: UserActivityLog,
  users: AppUser[] | UserLookupMaps,
  newAfterMs: number
): ActivityFeedItem {
  const meta = (log.metadata || {}) as Record<string, any>;
  const ts = log.timestamp || log.serverTime || getMaputoNowIso();
  const tsMs = parseTimestampMs(ts);
  const category = mapActionTypeToCategory(log.actionType);
  const resolved = resolveUserLookup(
    log.userName,
    log.userUsername || meta.authorUsername || '',
    log.userId,
    log.userRole,
    users
  );

  const pn = meta.pn || meta['N.S / PART NUMBER'] || meta['N.S PART NUMBER'] || '';
  const description = meta.description || meta['DESCRIPTION / SHORT TEXT'] || '';
  const quantity = meta.quantity ?? meta.QTD ?? meta['QTD REQUESTED'];
  const unitM = meta.unitM || meta['UN. M'] || '';
  const fleetNo = meta.fleetNo || meta['FLEET Nº'] || '';
  const rdaNumber = meta.rdaNumber || meta['Nº RDA'] || '';
  const project = meta.project || meta.PROJECT || meta['PROJECT C.C'] || '';
  const requestor = meta.requestor || meta.REQUESTOR || '';

  const richDetail =
    pn || description || fleetNo || rdaNumber || requestor
      ? buildDetailSummaryString({
          pn,
          description,
          quantity,
          unitM,
          fleetNo,
          rdaNumber,
          project,
          requestor,
          fallback: log.details,
        })
      : log.details || log.action;

  return {
    id: log.id,
    timestamp: ts,
    timestampMs: tsMs,
    serverTime: log.serverTime,
    userId: resolved.userId,
    userName: resolved.userName,
    userUsername: resolved.userUsername,
    userRole: resolved.userRole,
    actionType: log.actionType,
    category,
    categoryLabel: getActivityCategoryLabel(category),
    action: log.action,
    details: richDetail,
    pn: pn ? String(pn) : undefined,
    description: description ? String(description) : undefined,
    quantity,
    unitM: unitM ? String(unitM) : undefined,
    fleetNo: fleetNo ? String(fleetNo) : undefined,
    rdaNumber: rdaNumber ? String(rdaNumber) : undefined,
    project: project ? String(project) : undefined,
    requestor: requestor ? String(requestor) : undefined,
    warehouse: String(log.warehouse || meta.warehouse || meta.warehouse_id || 'PEMBA').toUpperCase(),
    origin: log.origin === 'offline' ? 'offline' : 'online',
    target: log.target,
    changes: Array.isArray(log.changes) ? log.changes : undefined,
    deletedData: log.deletedData,
    metadata: log.metadata,
    source: 'audit',
    isNew: newAfterMs > 0 && tsMs > newAfterMs,
  };
}

function hasDirectAuthorField(rec: any): boolean {
  if (!rec || typeof rec !== 'object') return false;
  const p1 = rec['REGISTADO POR'];
  if (p1 !== undefined && p1 !== null && String(p1).trim() !== '') return true;
  const p2 = rec['REGISTADO POR USER'];
  if (p2 !== undefined && p2 !== null && String(p2).trim() !== '') return true;
  const p3 = rec['REGISTADO EM'];
  if (p3 !== undefined && p3 !== null && String(p3).trim() !== '') return true;
  const p4 = rec['CREATED BY'];
  if (p4 !== undefined && p4 !== null && String(p4).trim() !== '') return true;
  const p5 = rec['REGISTADO_POR'];
  if (p5 !== undefined && p5 !== null && String(p5).trim() !== '') return true;
  return false;
}

function normalizeSheetRecordToItem(
  kind: 'ENTRADA' | 'SAIDA' | 'RDA',
  rec: EntradaRecord | SaidaRecord | RDARecord,
  users: AppUser[],
  userMaps: UserLookupMaps,
  newAfterMs: number
): ActivityFeedItem | null {
  // Fast-path O(1): evita Object.keys() em >14.000 registos legados sem autor
  if (!hasDirectAuthorField(rec)) {
    return null;
  }

  const author = extractRecordAuthor(rec as any, users);
  // Apenas incluir registos das folhas que tenham campo "Registado por" preenchido
  if (author.isLegacy || (!author.name && !author.username)) {
    return null;
  }

  const resolved = resolveUserLookup(author.name, author.username, '', author.role || '', userMaps);
  const rawDate =
    author.registeredAt ||
    (rec as any)['DATE'] ||
    (rec as any)['RDA DATE'] ||
    (rec as any)._updatedAt ||
    '';
  const tsMs = parseTimestampMs(rawDate);
  if (!tsMs) return null;

  const pn = String((rec as any)['N.S / PART NUMBER'] || (rec as any)['N.S PART NUMBER'] || '').trim();
  const description = String((rec as any)['DESCRIPTION / SHORT TEXT'] || '').trim();
  const quantity = kind === 'RDA' ? (rec as any)['QTD REQUESTED'] : (rec as any)['QTD'];
  const unitM = String((rec as any)['UN. M'] || '').trim();
  const fleetNo = String((rec as any)['FLEET Nº'] || '').trim();
  const rdaNumber = String((rec as any)['Nº RDA'] || '').trim();
  const project = String((rec as any)['PROJECT'] || (rec as any)['PROJECT C.C'] || '').trim();
  const requestor = String((rec as any)['REQUESTOR'] || '').trim();
  const warehouse = String((rec as any).warehouse_id || 'PEMBA').toUpperCase();

  const category = mapActionTypeToCategory(kind);
  const label = getActivityCategoryLabel(category);
  const uniqueId =
    (rec as any)._id ||
    (rec as any)._requestId ||
    `sheet_${kind}_${(rec as any)._rowNumber || tsMs}_${pn}_${resolved.userUsername || resolved.userName}`;

  return {
    id: `sheet-${kind}-${uniqueId}`,
    timestamp: author.registeredAt || rawDate,
    timestampMs: tsMs,
    userId: resolved.userId,
    userName: resolved.userName,
    userUsername: resolved.userUsername,
    userRole: resolved.userRole,
    actionType: kind,
    category,
    categoryLabel: label,
    action: `${label} (${warehouse})`,
    details: buildDetailSummaryString({
      pn,
      description,
      quantity,
      unitM,
      fleetNo,
      rdaNumber,
      project,
      requestor,
      fallback: `${label} registada na folha`,
    }),
    pn: pn || undefined,
    description: description || undefined,
    quantity,
    unitM: unitM || undefined,
    fleetNo: fleetNo || undefined,
    rdaNumber: rdaNumber || undefined,
    project: project || undefined,
    requestor: requestor || undefined,
    warehouse,
    origin: 'online',
    target: String((rec as any)._id || pn || rdaNumber || ''),
    metadata: {
      sheetKind: kind,
      requestId: (rec as any)._requestId,
      rowNumber: (rec as any)._rowNumber,
      lastEditedBy: author.lastEditedBy || undefined,
      lastEditedAt: author.lastEditedAt || undefined,
    },
    source: 'sheet',
    isNew: newAfterMs > 0 && tsMs > newAfterMs,
  };
}

function isSameFeedEvent(auditItem: ActivityFeedItem, sheetItem: ActivityFeedItem): boolean {
  if (auditItem.actionType !== sheetItem.actionType) return false;

  // Match direto por requestId ou id do registo
  const auditReqId = auditItem.metadata?.requestId || auditItem.target;
  const sheetReqId = sheetItem.metadata?.requestId || sheetItem.target;
  if (auditReqId && sheetReqId && String(auditReqId) === String(sheetReqId)) {
    return true;
  }

  // Comparar utilizador (nome ou username)
  const sameUser =
    (auditItem.userUsername &&
      sheetItem.userUsername &&
      auditItem.userUsername.toLowerCase() === sheetItem.userUsername.toLowerCase()) ||
    auditItem.userName.toLowerCase() === sheetItem.userName.toLowerCase();
  if (!sameUser) return false;

  // Janela temporal próxima (±180 segundos)
  const diffSec = Math.abs(auditItem.timestampMs - sheetItem.timestampMs) / 1000;
  if (diffSec > 180) return false;

  // Verificar semelhança de PN / RDA / Descrição
  if (auditItem.pn && sheetItem.pn && auditItem.pn.toLowerCase() === sheetItem.pn.toLowerCase()) {
    return true;
  }
  if (
    auditItem.rdaNumber &&
    sheetItem.rdaNumber &&
    auditItem.rdaNumber.toLowerCase() === sheetItem.rdaNumber.toLowerCase()
  ) {
    return true;
  }
  if (
    auditItem.description &&
    sheetItem.description &&
    auditItem.description.toLowerCase() === sheetItem.description.toLowerCase()
  ) {
    return true;
  }
  if (
    auditItem.details &&
    sheetItem.pn &&
    auditItem.details.toLowerCase().includes(sheetItem.pn.toLowerCase())
  ) {
    return true;
  }
  if (
    auditItem.details &&
    sheetItem.rdaNumber &&
    auditItem.details.toLowerCase().includes(sheetItem.rdaNumber.toLowerCase())
  ) {
    return true;
  }

  return diffSec <= 15 && auditItem.warehouse === sheetItem.warehouse;
}

/**
 * Combina e deduplica a fonte (a) auditoria e (b) folhas ENTRADAS, SAIDA e RDA.
 */
export function mergeActivitySources(params: {
  auditLogs: UserActivityLog[];
  entradas: EntradaRecord[];
  saidas: SaidaRecord[];
  rda: RDARecord[];
  users?: AppUser[];
  newAfterMs?: number;
}): ActivityFeedItem[] {
  const { auditLogs = [], entradas = [], saidas = [], rda = [], users = [], newAfterMs = 0 } = params;

  const userMaps = buildUserLookupMaps(users);
  const seenAuditIds = new Set<string>();
  const feed: ActivityFeedItem[] = [];
  const byReqId = new Map<string, ActivityFeedItem>();
  const byActionType = new Map<string, ActivityFeedItem[]>();

  for (const log of auditLogs) {
    if (!log || !log.id || seenAuditIds.has(log.id)) continue;
    seenAuditIds.add(log.id);
    const item = normalizeAuditLogToItem(log, userMaps, newAfterMs);
    feed.push(item);

    const reqId = item.metadata?.requestId || item.target;
    if (reqId) {
      byReqId.set(`${item.actionType}:${String(reqId)}`, item);
    }
    const bucket = byActionType.get(item.actionType);
    if (bucket) bucket.push(item);
    else byActionType.set(item.actionType, [item]);
  }

  const sheetItems: ActivityFeedItem[] = [];
  for (const ent of entradas) {
    const item = normalizeSheetRecordToItem('ENTRADA', ent, users, userMaps, newAfterMs);
    if (item) sheetItems.push(item);
  }
  for (const sai of saidas) {
    const item = normalizeSheetRecordToItem('SAIDA', sai, users, userMaps, newAfterMs);
    if (item) sheetItems.push(item);
  }
  for (const r of rda) {
    const item = normalizeSheetRecordToItem('RDA', r, users, userMaps, newAfterMs);
    if (item) sheetItems.push(item);
  }

  for (const sItem of sheetItems) {
    const sReqId = sItem.metadata?.requestId || sItem.target;
    let existingAudit: ActivityFeedItem | undefined = sReqId
      ? byReqId.get(`${sItem.actionType}:${String(sReqId)}`)
      : undefined;

    if (!existingAudit) {
      const candidates = byActionType.get(sItem.actionType);
      if (candidates && candidates.length > 0) {
        existingAudit = candidates.find((a) => isSameFeedEvent(a, sItem));
      }
    }

    if (existingAudit) {
      // Enriquecer o registo de auditoria com eventuais metadados da folha sem duplicar
      existingAudit.source = 'merged';
      existingAudit.pn = existingAudit.pn || sItem.pn;
      existingAudit.description = existingAudit.description || sItem.description;
      existingAudit.quantity = existingAudit.quantity ?? sItem.quantity;
      existingAudit.unitM = existingAudit.unitM || sItem.unitM;
      existingAudit.fleetNo = existingAudit.fleetNo || sItem.fleetNo;
      existingAudit.rdaNumber = existingAudit.rdaNumber || sItem.rdaNumber;
      existingAudit.project = existingAudit.project || sItem.project;
      existingAudit.requestor = existingAudit.requestor || sItem.requestor;
      if (!existingAudit.details.includes('PN:') && (sItem.pn || sItem.rdaNumber || sItem.fleetNo)) {
        existingAudit.details = sItem.details;
      }
    } else {
      feed.push(sItem);
    }
  }

  return feed.sort((a, b) => b.timestampMs - a.timestampMs);
}

export interface ActivityStatsSummary {
  totalOperations: number;
  todayOperations: number;
  userRanking: Array<{
    userKey: string;
    userName: string;
    userUsername: string;
    userRole: string;
    count: number;
    todayCount: number;
  }>;
  byCategory: Array<{
    category: ActivityCategory;
    label: string;
    count: number;
  }>;
  latestEdits: ActivityFeedItem[];
  latestDeletions: ActivityFeedItem[];
}

export function computeActivityStats(items: ActivityFeedItem[]): ActivityStatsSummary {
  const todayKey = getMaputoDayKey(Date.now());
  let todayOperations = 0;

  const userMap = new Map<
    string,
    {
      userKey: string;
      userName: string;
      userUsername: string;
      userRole: string;
      count: number;
      todayCount: number;
    }
  >();

  const catMap = new Map<ActivityCategory, number>();
  const latestEdits: ActivityFeedItem[] = [];
  const latestDeletions: ActivityFeedItem[] = [];

  for (const item of items) {
    const isToday = getMaputoDayKey(item.timestampMs) === todayKey;
    if (isToday) todayOperations += 1;

    const userKey = (item.userUsername || item.userName || item.userId || 'sistema').toLowerCase();
    const existingUser = userMap.get(userKey) || {
      userKey,
      userName: item.userName,
      userUsername: item.userUsername,
      userRole: item.userRole,
      count: 0,
      todayCount: 0,
    };
    existingUser.count += 1;
    if (isToday) existingUser.todayCount += 1;
    userMap.set(userKey, existingUser);

    catMap.set(item.category, (catMap.get(item.category) || 0) + 1);

    if (item.category === 'EDIT' && latestEdits.length < 5) {
      latestEdits.push(item);
    }
    if (item.category === 'DELETE' && latestDeletions.length < 5) {
      latestDeletions.push(item);
    }
  }

  const userRanking = Array.from(userMap.values()).sort((a, b) => b.count - a.count);
  const byCategory = Array.from(catMap.entries())
    .map(([category, count]) => ({
      category,
      label: getActivityCategoryLabel(category),
      count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalOperations: items.length,
    todayOperations,
    userRanking,
    byCategory,
    latestEdits,
    latestDeletions,
  };
}

export interface UserDaySummary {
  dayKey: string;
  dayLabel: string;
  total: number;
  byCategory: Record<string, number>;
  items: ActivityFeedItem[];
}

export function summarizeUserActivityByDay(
  items: ActivityFeedItem[],
  userKeyOrName: string
): UserDaySummary[] {
  const target = userKeyOrName.toLowerCase();
  const userItems = items.filter(
    (item) =>
      (item.userUsername && item.userUsername.toLowerCase() === target) ||
      item.userName.toLowerCase() === target ||
      item.userId.toLowerCase() === target
  );

  const dayMap = new Map<string, ActivityFeedItem[]>();
  for (const item of userItems) {
    const dk = getMaputoDayKey(item.timestampMs) || 'sem-data';
    const arr = dayMap.get(dk) || [];
    arr.push(item);
    dayMap.set(dk, arr);
  }

  return Array.from(dayMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([dayKey, dayItems]) => {
      const byCategory: Record<string, number> = {};
      for (const it of dayItems) {
        byCategory[it.categoryLabel] = (byCategory[it.categoryLabel] || 0) + 1;
      }
      const parts = dayKey.split('-');
      const dayLabel = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dayKey;
      return {
        dayKey,
        dayLabel,
        total: dayItems.length,
        byCategory,
        items: dayItems.sort((a, b) => b.timestampMs - a.timestampMs),
      };
    });
}

export function exportActivityToExcel(
  items: ActivityFeedItem[],
  filePrefix: string = 'RENCO_ATIVIDADE_AUDITORIA'
): void {
  const rows = items.map((item) => ({
    'DATA E HORA (MAPUTO)': formatMaputoDateTime(item.timestamp) || item.timestamp,
    'HORA SERVIDOR': item.serverTime ? formatMaputoDateTime(item.serverTime) : LEGACY_AUTHOR_LABEL,
    'UTILIZADOR': item.userName,
    'USERNAME': item.userUsername || LEGACY_AUTHOR_LABEL,
    'FUNÇÃO': translateRoleLabel(item.userRole as UserRole),
    'TIPO DE OPERAÇÃO': item.categoryLabel,
    'AÇÃO': item.action,
    'DETALHE': item.details,
    'PN': item.pn || '',
    'DESCRIÇÃO': item.description || '',
    'QUANTIDADE': item.quantity ?? '',
    'FLEET Nº': item.fleetNo || '',
    'Nº RDA': item.rdaNumber || '',
    'PROJETO': item.project || '',
    'REQUISITANTE': item.requestor || '',
    'ARMAZÉM': item.warehouse,
    'ORIGEM': item.origin === 'offline' ? 'Offline' : 'Online',
    'ALTERAÇÕES (ANTES -> DEPOIS)': item.changes?.length
      ? item.changes.map((c) => `${c.field}: ${c.before} -> ${c.after}`).join(' | ')
      : '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 20 },
    { wch: 20 },
    { wch: 24 },
    { wch: 16 },
    { wch: 14 },
    { wch: 26 },
    { wch: 28 },
    { wch: 48 },
    { wch: 18 },
    { wch: 32 },
    { wch: 10 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 22 },
    { wch: 14 },
    { wch: 10 },
    { wch: 42 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Atividade');
  const stamp = getMaputoDayKey(Date.now());
  XLSX.writeFile(wb, `${filePrefix}_${stamp}.xlsx`);
}

export function exportActivityToPDF(
  items: ActivityFeedItem[],
  subtitle: string = 'Registo Global de Atividade e Auditoria'
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.text('RENCO PEMBA | Projeto 8900 — Atividade & Auditoria', 14, 15);
  doc.setFontSize(9);
  doc.setTextColor(90, 95, 110);
  doc.text(
    `${subtitle} | Exportado em: ${formatMaputoDateTime(new Date())} | Total: ${items.length} registos`,
    14,
    21
  );

  const head = [['Data / Hora', 'Utilizador', 'Função', 'Tipo', 'Detalhe', 'Armazém', 'Origem']];
  const body = items.map((item) => [
    formatMaputoDateTime(item.timestamp) || item.timestamp,
    item.userName,
    translateRoleLabel(item.userRole as UserRole),
    item.categoryLabel,
    item.details.slice(0, 140),
    item.warehouse,
    item.origin === 'offline' ? 'Offline' : 'Online',
  ]);

  const autoTableFunc =
    typeof autoTable === 'function'
      ? autoTable
      : (doc as any)?.autoTable || (autoTable as any)?.default;

  if (autoTableFunc) {
    autoTableFunc(doc, {
      head,
      body,
      startY: 26,
      styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak' },
      headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: {
        0: { cellWidth: 28 },
        1: { cellWidth: 34 },
        2: { cellWidth: 22 },
        3: { cellWidth: 38 },
        4: { cellWidth: 105 },
        5: { cellWidth: 24 },
        6: { cellWidth: 18 },
      },
    });
  }

  const stamp = getMaputoDayKey(Date.now());
  doc.save(`RENCO_ATIVIDADE_${stamp}.pdf`);
}
