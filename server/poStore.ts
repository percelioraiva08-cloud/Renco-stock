import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { sqlite } from '../src/db/sqliteDb.ts';
import type {
  PoCurrency,
  PoExistingUploadWarning,
  PoExtractedHeader,
  PoUploadHistoryItem,
} from '../src/types/po.ts';

const PO_UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'po_uploads');
const PO_DRAFTS_DIR = path.resolve(PO_UPLOADS_DIR, 'drafts');
const DRAFT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

let tablesInitialized = false;

export interface PoDraftEntry {
  draftId: string;
  originalFileName: string;
  storedDraftName: string;
  fileSizeBytes: number;
  sha256: string;
  createdAt: number;
  createdBy: string;
  createdByUsername: string;
  extractedHeader: PoExtractedHeader;
}

const activeDrafts = new Map<string, PoDraftEntry>();

function ensureDirectories(): void {
  if (!fs.existsSync(PO_UPLOADS_DIR)) {
    fs.mkdirSync(PO_UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(PO_DRAFTS_DIR)) {
    fs.mkdirSync(PO_DRAFTS_DIR, { recursive: true });
  }
}

function resolveConfinedPath(baseDir: string, fileName: string): string {
  const safeBase = path.basename(String(fileName || ''));
  if (!safeBase || safeBase !== fileName || safeBase.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(safeBase)) {
    throw new Error('Nome de ficheiro inválido.');
  }
  const resolved = path.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Acesso fora do diretório autorizado.');
  }
  return resolved;
}

export function initPoTables(): void {
  if (tablesInitialized) return;
  ensureDirectories();
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS po_uploads (
      id TEXT PRIMARY KEY,
      po_no TEXT NOT NULL,
      po_date TEXT NOT NULL DEFAULT '',
      supplier TEXT NOT NULL DEFAULT '',
      nuit TEXT NOT NULL DEFAULT '',
      buyer TEXT NOT NULL DEFAULT '',
      currency TEXT NOT NULL DEFAULT '',
      subtotal_excl_vat REAL,
      vat_amount REAL,
      total_incl_vat REAL,
      project TEXT NOT NULL DEFAULT '',
      linked_rdas_json TEXT NOT NULL DEFAULT '[]',
      linked_warehouses_json TEXT NOT NULL DEFAULT '[]',
      items_updated_count INTEGER NOT NULL DEFAULT 0,
      file_name TEXT NOT NULL,
      stored_file_name TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT NOT NULL DEFAULT '',
      uploaded_by TEXT NOT NULL,
      uploaded_by_username TEXT NOT NULL DEFAULT '',
      uploaded_at TEXT NOT NULL,
      rda_sheet_synced INTEGER NOT NULL DEFAULT 0,
      tracking_sheet_synced INTEGER NOT NULL DEFAULT 0,
      sync_notes_json TEXT NOT NULL DEFAULT '[]',
      extracted_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_po_uploads_po_no ON po_uploads(upper(po_no));
    CREATE INDEX IF NOT EXISTS idx_po_uploads_uploaded_at ON po_uploads(uploaded_at DESC);
  `);
  tablesInitialized = true;
}

export function cleanupExpiredDrafts(): void {
  const now = Date.now();
  for (const [id, entry] of activeDrafts.entries()) {
    if (now - entry.createdAt > DRAFT_TTL_MS) {
      try {
        const draftPath = resolveConfinedPath(PO_DRAFTS_DIR, entry.storedDraftName);
        if (fs.existsSync(draftPath)) fs.unlinkSync(draftPath);
      } catch {}
      activeDrafts.delete(id);
    }
  }
}

export function saveDraftPdf(params: {
  pdfBuffer: Buffer;
  originalFileName: string;
  createdBy: string;
  createdByUsername: string;
  extractedHeader: PoExtractedHeader;
}): PoDraftEntry {
  initPoTables();
  cleanupExpiredDrafts();

  const draftId = `podraft_${crypto.randomUUID()}`;
  const storedDraftName = `${draftId}.pdf`;
  const targetPath = resolveConfinedPath(PO_DRAFTS_DIR, storedDraftName);
  fs.writeFileSync(targetPath, params.pdfBuffer);

  const sha256 = crypto.createHash('sha256').update(params.pdfBuffer).digest('hex');
  const safeOriginalName = path.basename(String(params.originalFileName || 'po.pdf')).slice(0, 180) || 'po.pdf';

  const entry: PoDraftEntry = {
    draftId,
    originalFileName: safeOriginalName,
    storedDraftName,
    fileSizeBytes: params.pdfBuffer.length,
    sha256,
    createdAt: Date.now(),
    createdBy: params.createdBy,
    createdByUsername: params.createdByUsername,
    extractedHeader: params.extractedHeader,
  };
  activeDrafts.set(draftId, entry);
  return entry;
}

export function getDraftPdf(draftId: string): PoDraftEntry | null {
  cleanupExpiredDrafts();
  return activeDrafts.get(String(draftId || '').trim()) || null;
}

export function promoteDraftToPermanentPdf(draft: PoDraftEntry, uploadId: string): string {
  ensureDirectories();
  const storedFileName = `${uploadId}.pdf`;
  const sourcePath = resolveConfinedPath(PO_DRAFTS_DIR, draft.storedDraftName);
  const destPath = resolveConfinedPath(PO_UPLOADS_DIR, storedFileName);

  if (!fs.existsSync(sourcePath)) {
    throw new Error('O ficheiro PDF temporário expirou. Carregue novamente o PDF da PO.');
  }
  fs.copyFileSync(sourcePath, destPath);
  try {
    fs.unlinkSync(sourcePath);
  } catch {}
  activeDrafts.delete(draft.draftId);
  return storedFileName;
}

function rowToHistoryItem(row: any): PoUploadHistoryItem {
  const safeJson = <T,>(raw: string, fallback: T): T => {
    try {
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  };

  return {
    id: String(row.id),
    poNo: String(row.po_no || ''),
    poDate: String(row.po_date || ''),
    supplier: String(row.supplier || ''),
    nuit: String(row.nuit || ''),
    buyer: String(row.buyer || ''),
    currency: (String(row.currency || '') as PoCurrency),
    subtotalExclVat: row.subtotal_excl_vat !== null && row.subtotal_excl_vat !== undefined ? Number(row.subtotal_excl_vat) : null,
    vatAmount: row.vat_amount !== null && row.vat_amount !== undefined ? Number(row.vat_amount) : null,
    totalInclVat: row.total_incl_vat !== null && row.total_incl_vat !== undefined ? Number(row.total_incl_vat) : null,
    project: String(row.project || ''),
    linkedRdas: safeJson<string[]>(row.linked_rdas_json, []),
    linkedWarehouses: safeJson<string[]>(row.linked_warehouses_json, []),
    itemsUpdatedCount: Number(row.items_updated_count || 0),
    fileName: String(row.file_name || 'po.pdf'),
    fileSizeBytes: Number(row.file_size_bytes || 0),
    uploadedBy: String(row.uploaded_by || ''),
    uploadedByUsername: String(row.uploaded_by_username || ''),
    uploadedAt: String(row.uploaded_at || ''),
    rdaSheetSynced: Boolean(row.rda_sheet_synced),
    trackingSheetSynced: Boolean(row.tracking_sheet_synced),
    syncNotes: safeJson<string[]>(row.sync_notes_json, []),
  };
}

export function findExistingPoUploadByPoNo(poNo: string): PoExistingUploadWarning | null {
  initPoTables();
  const clean = String(poNo || '').trim().toUpperCase();
  if (!clean) return null;

  const row = sqlite
    .prepare(
      `SELECT id, po_no, file_name, uploaded_by, uploaded_at, linked_rdas_json
       FROM po_uploads
       WHERE upper(trim(po_no)) = ?
       ORDER BY uploaded_at DESC
       LIMIT 1`
    )
    .get(clean) as any;

  if (!row) return null;
  let linkedRdas: string[] = [];
  try {
    linkedRdas = JSON.parse(row.linked_rdas_json || '[]');
  } catch {}

  return {
    uploadId: String(row.id),
    poNo: String(row.po_no),
    fileName: String(row.file_name),
    uploadedBy: String(row.uploaded_by),
    uploadedAt: String(row.uploaded_at),
    linkedRdas,
  };
}

export function insertPoUploadRecord(params: {
  id: string;
  poNo: string;
  poDate: string;
  supplier: string;
  nuit: string;
  buyer: string;
  currency: PoCurrency;
  subtotalExclVat: number | null;
  vatAmount: number | null;
  totalInclVat: number | null;
  project: string;
  linkedRdas: string[];
  linkedWarehouses: string[];
  itemsUpdatedCount: number;
  fileName: string;
  storedFileName: string;
  fileSizeBytes: number;
  sha256: string;
  uploadedBy: string;
  uploadedByUsername: string;
  uploadedAt: string;
  rdaSheetSynced: boolean;
  trackingSheetSynced: boolean;
  syncNotes: string[];
  extractedSnapshot: unknown;
}): PoUploadHistoryItem {
  initPoTables();

  sqlite
    .prepare(
      `INSERT INTO po_uploads (
        id, po_no, po_date, supplier, nuit, buyer, currency,
        subtotal_excl_vat, vat_amount, total_incl_vat, project,
        linked_rdas_json, linked_warehouses_json, items_updated_count,
        file_name, stored_file_name, file_size_bytes, sha256,
        uploaded_by, uploaded_by_username, uploaded_at,
        rda_sheet_synced, tracking_sheet_synced, sync_notes_json, extracted_json
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?
      )`
    )
    .run(
      params.id,
      params.poNo,
      params.poDate,
      params.supplier,
      params.nuit,
      params.buyer,
      params.currency,
      params.subtotalExclVat,
      params.vatAmount,
      params.totalInclVat,
      params.project,
      JSON.stringify(params.linkedRdas),
      JSON.stringify(params.linkedWarehouses),
      params.itemsUpdatedCount,
      params.fileName,
      params.storedFileName,
      params.fileSizeBytes,
      params.sha256,
      params.uploadedBy,
      params.uploadedByUsername,
      params.uploadedAt,
      params.rdaSheetSynced ? 1 : 0,
      params.trackingSheetSynced ? 1 : 0,
      JSON.stringify(params.syncNotes),
      JSON.stringify(params.extractedSnapshot || {})
    );

  const created = getPoUploadRecordById(params.id);
  if (!created) throw new Error('Falha ao confirmar registo da PO.');
  return created.item;
}

export function listPoUploadRecords(filters?: {
  search?: string;
  rdaNo?: string;
  limit?: number;
}): PoUploadHistoryItem[] {
  initPoTables();
  const limit = Math.max(1, Math.min(Number(filters?.limit) || 200, 500));
  const rows = sqlite
    .prepare(`SELECT * FROM po_uploads ORDER BY uploaded_at DESC LIMIT ?`)
    .all(limit) as any[];

  let items = rows.map(rowToHistoryItem);
  const rdaFilter = String(filters?.rdaNo || '').trim().toUpperCase();
  if (rdaFilter) {
    items = items.filter((it) =>
      it.linkedRdas.some((r) => r.trim().toUpperCase() === rdaFilter)
    );
  }
  const q = String(filters?.search || '').trim().toLowerCase();
  if (q) {
    items = items.filter((it) =>
      [it.poNo, it.supplier, it.project, it.buyer, it.fileName, it.uploadedBy, ...it.linkedRdas]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }
  return items;
}

export function getPoUploadRecordById(
  id: string
): { item: PoUploadHistoryItem; storedFileName: string } | null {
  initPoTables();
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const row = sqlite.prepare(`SELECT * FROM po_uploads WHERE id = ? LIMIT 1`).get(cleanId) as any;
  if (!row) return null;
  return {
    item: rowToHistoryItem(row),
    storedFileName: String(row.stored_file_name || ''),
  };
}

export function resolveStoredPoPdfPath(storedFileName: string): string {
  ensureDirectories();
  return resolveConfinedPath(PO_UPLOADS_DIR, storedFileName);
}
