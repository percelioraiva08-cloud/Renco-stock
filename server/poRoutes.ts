import crypto from 'crypto';
import ExcelJS from 'exceljs';
import express from 'express';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import type {
  PoConfirmRequest,
  PoConfirmResponse,
  PoExportExcelRequest,
  PoExtractResponse,
  PoRdaCandidateSnapshot,
} from '../src/types/po.ts';
import { extractPoFromPdfLocally, warmPoOcrEngine } from './poLocalExtractor.ts';
import {
  findExistingPoUploadByPoNo,
  getDraftPdf,
  getPoUploadRecordById,
  initPoTables,
  insertPoUploadRecord,
  listPoUploadRecords,
  promoteDraftToPermanentPdf,
  resolveStoredPoPdfPath,
  saveDraftPdf,
} from './poStore.ts';
import {
  buildCandidateSnapshot,
  matchPoItemsToRdas,
  normalizeDateDDMMYYYY,
  normalizePoCurrency,
  parseLocalizedNumber,
} from './poUtils.ts';
import {
  invalidateTrackingSheetCache,
  writeTrackingPoUpdateToSheet,
} from './rdaTrackingSheets.ts';

const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB

export interface PoRoutesDeps {
  resolveRequesterFromHeaders: (
    req: Request
  ) => { id: string; username: string; nome: string; role: string; departamento: string } | null;
  getCachedOrFreshMasterData: () => { parsed: any } | null;
  runWithMasterDbLock: <T>(fn: () => Promise<T> | T) => Promise<T>;
  commitMasterJsonMutation: (db: any, broadcast?: boolean) => void;
  getWarehouseWebAppUrl: (warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => string;
  getMaputoTimestampServer: () => string;
  appendAuditLog?: (entry: Record<string, any>) => void;
}

function normalizeWarehouse(val: unknown): 'PEMBA' | 'AFUNGI' | 'MAPUTO' {
  const s = String(val || '').trim().toUpperCase();
  if (s === 'AFUNGI') return 'AFUNGI';
  if (s === 'MAPUTO') return 'MAPUTO';
  return 'PEMBA';
}

let cachedCandidatesKey = '';
let cachedCandidatesList: PoRdaCandidateSnapshot[] = [];

function collectAllRdaCandidates(masterDb: any): PoRdaCandidateSnapshot[] {
  const rawList: any[] = Array.isArray(masterDb?.rda) ? masterDb.rda : [];
  const cacheKey = `${masterDb?.contentHash || ''}:${masterDb?.lastSavedAt || ''}:${rawList.length}`;
  if (cacheKey && cachedCandidatesKey === cacheKey && cachedCandidatesList.length > 0) {
    return cachedCandidatesList;
  }

  const snapshots: PoRdaCandidateSnapshot[] = [];
  const seenKeys = new Set<string>();

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object' || raw.deleted === true || raw._deleted === true) continue;
    const wh = normalizeWarehouse(raw.warehouse_id || raw.LOCATION || 'PEMBA');
    const snap = buildCandidateSnapshot(raw, wh);
    if (!snap) continue;
    if (seenKeys.has(snap.recordKey)) continue;
    seenKeys.add(snap.recordKey);
    snapshots.push(snap);
  }

  cachedCandidatesKey = cacheKey;
  cachedCandidatesList = snapshots;
  return snapshots;
}

async function pushRdaUpdateToAppsScript(params: {
  webAppUrl: string;
  id: string;
  rowNumber: number | null;
  rdaNo: string;
  partNumber: string;
  description: string;
  updates: Record<string, any>;
  actorName: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!params.webAppUrl) {
    return { success: false, error: 'URL Apps Script não configurada.' };
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 35000);
    const payload = {
      action: 'updateRDA',
      id: params.id || undefined,
      _id: params.id || undefined,
      rowNumber: params.rowNumber || undefined,
      _rowNumber: params.rowNumber || undefined,
      nRda: params.rdaNo,
      partNumber: params.partNumber || undefined,
      description: params.description || undefined,
      updatedBy: params.actorName,
      data: {
        ...params.updates,
        'Nº RDA': params.rdaNo,
        'ULTIMA EDICAO POR': params.actorName,
      },
      hints: {
        nRda: params.rdaNo,
        partNumber: params.partNumber || '',
        description: params.description || '',
        rowNumber: params.rowNumber || 0,
      },
    };
    const res = await fetch(params.webAppUrl, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    clearTimeout(timer);

    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    if (json && json.success) {
      return { success: true };
    }
    return {
      success: false,
      error: String(json?.error || `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.name === 'AbortError' ? 'Tempo limite excedido ao atualizar folha RDA.' : String(err?.message || err),
    };
  }
}

export function registerPoRoutes(app: Express, deps: PoRoutesDeps): void {
  initPoTables();

  // Pre-warm OCR worker shortly after server startup (non-blocking) to prevent first-upload cold-start timeouts
  const warmTimer = setTimeout(() => {
    try {
      warmPoOcrEngine();
    } catch {}
  }, 6000);
  if (typeof (warmTimer as any)?.unref === 'function') {
    (warmTimer as any).unref();
  }

  const requireAuthenticated = (req: Request, res: Response) => {
    const requester = deps.resolveRequesterFromHeaders(req);
    if (!requester) {
      res.status(401).json({
        success: false,
        error: 'Autenticação necessária para aceder ao módulo de PO.',
      });
      return null;
    }
    return requester;
  };

  const canWritePo = (role: string): boolean => {
    const r = String(role || '').toUpperCase();
    return r === 'ADMIN' || r === 'MANAGER' || r === 'OPERADOR' || r === 'STOREKEEPER';
  };

  // 1. Extract PO PDF locally on server (supports fast binary application/pdf AND JSON pdfBase64)
  app.post(
    '/api/po/extract',
    express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: '50mb' }),
    async (req: Request, res: Response) => {
      try {
        const requester = requireAuthenticated(req, res);
        if (!requester) return;

        let pdfBuffer: Buffer;
        let rawFileName = 'po.pdf';
        let warehouseContext: unknown = req.headers['x-warehouse-context'] || req.query.warehouseContext;

        if (Buffer.isBuffer(req.body)) {
          pdfBuffer = req.body;
          const headerName = String(req.headers['x-file-name'] || '').trim();
          if (headerName) {
            try {
              rawFileName = decodeURIComponent(headerName);
            } catch {
              rawFileName = headerName;
            }
          }
        } else {
          const { pdfBase64, fileName, warehouseContext: bodyWh } = req.body || {};
          if (typeof pdfBase64 !== 'string' || !pdfBase64.trim()) {
            res.status(400).json({ success: false, error: 'Ficheiro PDF em falta.' });
            return;
          }
          const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
          pdfBuffer = Buffer.from(cleanBase64, 'base64');
          if (fileName) rawFileName = String(fileName);
          if (bodyWh !== undefined) warehouseContext = bodyWh;
        }

        if (pdfBuffer.length < 16 || pdfBuffer.length > MAX_PDF_BYTES) {
          res.status(400).json({
            success: false,
            error: 'Tamanho do PDF inválido (máximo permitido: 50 MB).',
          });
          return;
        }

        // Validate PDF magic header (%PDF-)
        const magic = pdfBuffer.subarray(0, 5).toString('ascii');
        if (magic !== '%PDF-') {
          res.status(400).json({
            success: false,
            error: 'O ficheiro enviado não é um documento PDF válido.',
          });
          return;
        }

        const safeFileName = path.basename(rawFileName || 'po.pdf').slice(0, 180) || 'po.pdf';

        const extractAbort = new AbortController();
        const extractTimer = setTimeout(() => extractAbort.abort(), 110000);
        const onResClose = () => {
          if (!res.writableFinished) extractAbort.abort();
        };
        res.on('close', onResClose);

        let extracted;
        try {
          extracted = await extractPoFromPdfLocally({
            pdfBuffer,
            fileName: safeFileName,
            signal: extractAbort.signal,
          });
        } finally {
          clearTimeout(extractTimer);
          res.off('close', onResClose);
        }

        // Match extracted items against all existing RDAs (cached by master contentHash)
        const master = deps.getCachedOrFreshMasterData();
        const allCandidates = collectAllRdaCandidates(master?.parsed);

        const prefWh =
          warehouseContext === 'PEMBA' || warehouseContext === 'AFUNGI' || warehouseContext === 'MAPUTO'
            ? warehouseContext
            : 'ALL';

      const matchedLines = matchPoItemsToRdas({
        header: extracted.header,
        items: extracted.items,
        allCandidates,
        preferredWarehouse: prefWh,
      });

      const duplicatePoWarning = extracted.header.poNo
        ? findExistingPoUploadByPoNo(extracted.header.poNo)
        : null;

      const draft = saveDraftPdf({
        pdfBuffer,
        originalFileName: safeFileName,
        createdBy: requester.nome || requester.username,
        createdByUsername: requester.username,
        extractedHeader: extracted.header,
      });

      const payload: PoExtractResponse = {
        success: true,
        draftId: draft.draftId,
        fileName: draft.originalFileName,
        fileSizeBytes: draft.fileSizeBytes,
        extractionMode: extracted.extractionMode,
        rawTextPreview: extracted.rawTextPreview,
        header: extracted.header,
        lines: matchedLines,
        documentDivergences: extracted.documentDivergences,
        duplicatePoWarning,
      };
      res.json(payload);
    } catch (err: any) {
      console.error('[PO Extract Error]:', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'Erro ao analisar o PDF da PO.',
      });
    }
  });

  // 1b. Export extracted/edited PO data directly into a formatted Excel (.xlsx) workbook
  app.post('/api/po/export-excel', async (req: Request, res: Response) => {
    try {
      const requester = requireAuthenticated(req, res);
      if (!requester) return;

      const body = (req.body || {}) as PoExportExcelRequest;
      const header = body.header || ({} as PoExportExcelRequest['header']);
      const lines = Array.isArray(body.lines) ? body.lines : [];
      const divergences = Array.isArray(body.divergences) ? body.divergences : [];

      const actorName = requester.nome || requester.username;
      const exportedAt = deps.getMaputoTimestampServer();
      const currency = normalizePoCurrency(header.currency) || String(header.currency || '').trim();
      const poNo = String(header.poNo || '').trim();
      const poDate = normalizeDateDDMMYYYY(header.poDate || '') || String(header.poDate || '').trim();
      const deliveryDate =
        normalizeDateDDMMYYYY(header.deliveryDate || '') || String(header.deliveryDate || '').trim();

      const subtotalExclVat = parseLocalizedNumber(header.subtotalExclVat);
      const vatAmount = parseLocalizedNumber(header.vatAmount);
      const vatRate = parseLocalizedNumber(header.vatRate);
      const totalInclVat = parseLocalizedNumber(header.totalInclVat);

      const workbook = new ExcelJS.Workbook();
      workbook.creator = actorName;
      workbook.created = new Date();
      workbook.modified = new Date();

      const headerFill: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F172A' },
      };
      const subHeaderFill: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      const borderThin: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };

      // --- Sheet 1: Resumo PO ---
      const wsSummary = workbook.addWorksheet('Resumo PO');
      wsSummary.columns = [
        { key: 'label', width: 30 },
        { key: 'value', width: 46 },
        { key: 'extra', width: 22 },
      ];

      wsSummary.mergeCells('A1:C1');
      const titleCell = wsSummary.getCell('A1');
      titleCell.value = poNo ? `PURCHASE ORDER — ${poNo}` : 'PURCHASE ORDER — DADOS EXTRAÍDOS';
      titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = headerFill;
      titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      wsSummary.getRow(1).height = 28;

      const modeLabel =
        body.extractionMode === 'LOCAL_OCR'
          ? 'OCR Local (PDF digitalizado)'
          : body.extractionMode === 'LOCAL_HYBRID'
            ? 'Texto PDF + OCR Local'
            : 'Leitura Local de Texto PDF';

      const summaryRows: Array<[string, string | number | null, string?]> = [
        ['Ficheiro PDF Origem', String(body.fileName || 'po.pdf').trim() || 'po.pdf'],
        ['Método de Extração', modeLabel],
        ['Exportado por', actorName],
        ['Data / Hora Exportação', exportedAt],
        ['', ''],
        ['Nº PO', poNo || '—'],
        ['Data da PO', poDate || '—'],
        ['Fornecedor', String(header.supplier || '').trim() || '—'],
        ['NUIT', String(header.nuit || '').trim() || '—'],
        ['Comprador', String(header.buyer || '').trim() || '—'],
        ['Moeda', currency || '—'],
        ['Projecto (JOB)', String(header.project || '').trim() || '—'],
        ['Nº RDA (Cabeçalho)', String(header.rdaNo || '').trim() || '—'],
        ['Asset Nº', String(header.assetNo || '').trim() || '—'],
        ['Equipamento', String(header.equipment || '').trim() || '—'],
        ['Data / Prev. Entrega', deliveryDate || '—'],
        ['', ''],
        ['Total sem IVA', subtotalExclVat, 'money'],
        ['Taxa IVA (%)', vatRate, 'percent'],
        ['Valor IVA', vatAmount, 'money'],
        ['Total com IVA', totalInclVat, 'money'],
      ];

      summaryRows.forEach(([label, val, kind], idx) => {
        const rowNum = idx + 3;
        const row = wsSummary.getRow(rowNum);
        if (!label && !val) return;
        row.getCell(1).value = label;
        row.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF334155' } };
        row.getCell(1).fill = subHeaderFill;
        row.getCell(1).border = borderThin;

        const valCell = row.getCell(2);
        valCell.value = val === null || val === undefined || val === '' ? '—' : val;
        valCell.font = { size: 10, color: { argb: 'FF0F172A' }, bold: label === 'Nº PO' || label === 'Total com IVA' };
        valCell.border = borderThin;
        if (typeof val === 'number') {
          valCell.numFmt = kind === 'percent' ? '0.00' : '#,##0.00';
          valCell.alignment = { horizontal: 'right' };
          if (kind === 'money' && currency) {
            row.getCell(3).value = currency;
            row.getCell(3).font = { size: 10, color: { argb: 'FF475569' } };
            row.getCell(3).border = borderThin;
          }
        }
      });

      // --- Sheet 2: Itens da PO ---
      const wsItems = workbook.addWorksheet('Itens da PO');
      const itemColumns = [
        { header: 'Item #', key: 'lineIndex', width: 10 },
        { header: 'Nº PO', key: 'poNo', width: 18 },
        { header: 'Data PO', key: 'poDate', width: 14 },
        { header: 'Fornecedor', key: 'supplierName', width: 28 },
        { header: 'Nº RDA', key: 'rdaNo', width: 14 },
        { header: 'Part Number / Código', key: 'partNumber', width: 22 },
        { header: 'Descrição', key: 'description', width: 46 },
        { header: 'Projecto (JOB)', key: 'project', width: 18 },
        { header: 'Asset Nº', key: 'assetNo', width: 16 },
        { header: 'Equipamento', key: 'equipment', width: 24 },
        { header: 'Quantidade', key: 'quantity', width: 14 },
        { header: 'Unidade', key: 'unit', width: 12 },
        { header: 'Preço Unitário (sem IVA)', key: 'unitPriceExclVat', width: 22 },
        { header: 'Total (sem IVA)', key: 'totalExclVat', width: 20 },
        { header: 'Moeda', key: 'currency', width: 10 },
        { header: 'Data Entrega', key: 'deliveryDate', width: 15 },
      ];
      wsItems.columns = itemColumns;

      const itemsHeaderRow = wsItems.getRow(1);
      itemsHeaderRow.height = 24;
      itemsHeaderRow.eachCell((cell) => {
        cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
        cell.fill = headerFill;
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = borderThin;
      });
      wsItems.views = [{ state: 'frozen', ySplit: 1 }];

      let computedItemsSum = 0;
      let hasAnyTotal = false;

      lines.forEach((line, idx) => {
        const qty = parseLocalizedNumber(line.quantity);
        const unitPrice = parseLocalizedNumber(line.unitPriceExclVat);
        let lineTotal = parseLocalizedNumber(line.totalExclVat);
        if (lineTotal === null && qty !== null && unitPrice !== null) {
          lineTotal = Math.round(qty * unitPrice * 100) / 100;
        }
        if (lineTotal !== null) {
          computedItemsSum += lineTotal;
          hasAnyTotal = true;
        }

        const r = wsItems.addRow({
          lineIndex: Number(line.lineIndex) || idx + 1,
          poNo: String(line.poNo || poNo || '').trim(),
          poDate:
            normalizeDateDDMMYYYY(line.poDate || '') ||
            String(line.poDate || poDate || '').trim(),
          supplierName: String(line.supplierName || header.supplier || '').trim(),
          rdaNo: String(line.rdaNo || header.rdaNo || '').trim(),
          partNumber: String(line.partNumber || '').trim(),
          description: String(line.description || '').trim(),
          project: String(line.project || header.project || '').trim(),
          assetNo: String(line.assetNo || header.assetNo || '').trim(),
          equipment: String(line.equipment || header.equipment || '').trim(),
          quantity: qty,
          unit: String(line.unit || '').trim(),
          unitPriceExclVat: unitPrice,
          totalExclVat: lineTotal,
          currency: currency || '',
          deliveryDate:
            normalizeDateDDMMYYYY(line.deliveryDate || '') ||
            String(line.deliveryDate || deliveryDate || '').trim(),
        });

        r.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = borderThin;
          cell.font = { size: 10, color: { argb: 'FF0F172A' } };
          cell.alignment = { vertical: 'middle', wrapText: colNumber === 7 };
          if (colNumber === 11 || colNumber === 13 || colNumber === 14) {
            if (typeof cell.value === 'number') {
              cell.numFmt = colNumber === 11 ? '#,##0.###' : '#,##0.00';
              cell.alignment = { vertical: 'middle', horizontal: 'right' };
            }
          }
        });
      });

      // Totals footer on Sheet 2
      const effectiveSubtotal = subtotalExclVat !== null ? subtotalExclVat : hasAnyTotal ? computedItemsSum : null;
      const footerPairs: Array<[string, number | null]> = [
        ['Total sem IVA', effectiveSubtotal],
        ['IVA', vatAmount],
        ['Total com IVA', totalInclVat],
      ];
      wsItems.addRow({});
      for (const [label, numVal] of footerPairs) {
        if (numVal === null) continue;
        const fr = wsItems.addRow({
          unitPriceExclVat: label,
          totalExclVat: numVal,
          currency: currency || '',
        });
        fr.getCell(13).font = { bold: true, size: 10, color: { argb: 'FF334155' } };
        fr.getCell(13).alignment = { horizontal: 'right' };
        fr.getCell(13).fill = subHeaderFill;
        fr.getCell(13).border = borderThin;
        fr.getCell(14).font = { bold: true, size: 10, color: { argb: 'FF0F172A' } };
        fr.getCell(14).numFmt = '#,##0.00';
        fr.getCell(14).alignment = { horizontal: 'right' };
        fr.getCell(14).border = borderThin;
        fr.getCell(15).font = { bold: true, size: 10, color: { argb: 'FF475569' } };
        fr.getCell(15).border = borderThin;
      }

      // --- Sheet 3: Divergências (if any) ---
      if (divergences.length > 0) {
        const wsDiv = workbook.addWorksheet('Divergências');
        wsDiv.columns = [
          { header: 'Gravidade', key: 'severity', width: 14 },
          { header: 'Origem', key: 'source', width: 16 },
          { header: 'Item #', key: 'lineIndex', width: 10 },
          { header: 'Campo', key: 'field', width: 28 },
          { header: 'Valor PO', key: 'poValue', width: 22 },
          { header: 'Valor Cotação', key: 'quotationValue', width: 22 },
          { header: 'Valor Form. RDA', key: 'rdaFormValue', width: 22 },
          { header: 'Valor Actual RDA', key: 'currentDbValue', width: 22 },
          { header: 'Descrição', key: 'message', width: 48 },
        ];
        wsDiv.getRow(1).eachCell((cell) => {
          cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
          cell.fill = headerFill;
          cell.border = borderThin;
        });
        for (const d of divergences) {
          const dr = wsDiv.addRow({
            severity: d.severity || 'INFO',
            source: d.source || '',
            lineIndex: d.lineIndex ?? '',
            field: d.field || '',
            poValue: d.poValue || '',
            quotationValue: d.quotationValue || '',
            rdaFormValue: d.rdaFormValue || '',
            currentDbValue: d.currentDbValue || '',
            message: d.message || '',
          });
          dr.eachCell({ includeEmpty: true }, (cell) => {
            cell.border = borderThin;
            cell.font = { size: 10 };
          });
        }
      }

      const safePoToken = (poNo || String(body.fileName || 'PO').replace(/\.pdf$/i, '') || 'PO')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 60) || 'PO';
      const downloadFileName = `${safePoToken.toUpperCase().startsWith('PO') ? safePoToken : `PO_${safePoToken}`}.xlsx`;

      const xlsxArrayBuffer = await workbook.xlsx.writeBuffer();
      const xlsxBuffer = Buffer.from(xlsxArrayBuffer);

      if (deps.appendAuditLog) {
        try {
          deps.appendAuditLog({
            userId: requester.id,
            userUsername: requester.username,
            userName: actorName,
            userRole: requester.role,
            action: `Exportação Excel PO ${poNo || downloadFileName}`,
            actionType: 'RDA',
            details: `Extração PDF para Excel (${downloadFileName}, ${lines.length} item(s))`,
            timestamp: exportedAt,
          });
        } catch {}
      }

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(xlsxBuffer);
    } catch (err: any) {
      console.error('[PO Export Excel Error]:', err);
      res.status(500).json({
        success: false,
        error: err?.message || 'Erro ao gerar o ficheiro Excel da PO.',
      });
    }
  });

  // 2. Searchable RDA line candidates for manual matching when ambiguous or unmatched
  app.get('/api/po/rda-candidates', (req: Request, res: Response) => {
    try {
      const requester = requireAuthenticated(req, res);
      if (!requester) return;

      const q = String(req.query.q || '').trim().toLowerCase();
      const warehouseFilter = String(req.query.warehouse || '').trim().toUpperCase();
      const limit = Math.max(1, Math.min(Number(req.query.limit) || 80, 200));

      const master = deps.getCachedOrFreshMasterData();
      let candidates = collectAllRdaCandidates(master?.parsed);

      if (warehouseFilter === 'PEMBA' || warehouseFilter === 'AFUNGI' || warehouseFilter === 'MAPUTO') {
        candidates = candidates.filter((c) => c.warehouse === warehouseFilter);
      }

      if (q) {
        const tokens = q.split(/\s+/).filter(Boolean);
        candidates = candidates.filter((c) => {
          const hay = [
            c.rdaNo,
            c.poNo,
            c.partNumber,
            c.description,
            c.project,
            c.assetNo,
            c.equipment,
            c.requestor,
            c.supplierName,
            c.warehouse,
          ]
            .join(' ')
            .toLowerCase();
          return tokens.every((tok) => hay.includes(tok));
        });
      }

      // Most recent RDAs first (by rowNumber descending)
      candidates.sort((a, b) => (b.rowNumber || 0) - (a.rowNumber || 0));

      res.json({
        success: true,
        total: candidates.length,
        candidates: candidates.slice(0, limit),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Erro ao pesquisar RDAs.' });
    }
  });

  // 3. Confirm and save PO data into RDA + RASTREIO RDA + permanent PDF archive
  app.post('/api/po/confirm', async (req: Request, res: Response) => {
    try {
      const requester = requireAuthenticated(req, res);
      if (!requester) return;
      if (!canWritePo(requester.role)) {
        res.status(403).json({
          success: false,
          error: 'Sem permissão para gravar dados de PO.',
        });
        return;
      }

      const body = (req.body || {}) as PoConfirmRequest;
      const draft = getDraftPdf(body.draftId);
      if (!draft) {
        res.status(400).json({
          success: false,
          error: 'Sessão de carregamento expirada ou inválida. Carregue novamente o PDF da PO.',
        });
        return;
      }

      const headerPoNo = String(body.header?.poNo || '').trim();
      const currency = normalizePoCurrency(body.header?.currency);
      if (!headerPoNo) {
        res.status(400).json({ success: false, error: 'O Nº PO é obrigatório antes de gravar.' });
        return;
      }
      if (currency !== 'MZN' && currency !== 'EUR') {
        res.status(400).json({
          success: false,
          error: 'A moeda da PO deve ser MZN ou EUR (sem conversão cambial).',
        });
        return;
      }

      const activeLines = (Array.isArray(body.lines) ? body.lines : []).filter((l) => !l.skip);
      if (activeLines.length === 0) {
        res.status(400).json({
          success: false,
          error: 'Selecione pelo menos um item correspondente a uma RDA para gravar.',
        });
        return;
      }

      // Validate every active line has an explicit target RDA line and no duplicate target records
      const seenTargets = new Set<string>();
      for (const line of activeLines) {
        if (!line.targetRdaNo || (!line.targetRecordId && !line.targetRowNumber)) {
          res.status(400).json({
            success: false,
            error: `O item #${line.lineIndex} não tem uma linha de RDA única selecionada.`,
          });
          return;
        }
        const targetKey = `${normalizeWarehouse(line.targetWarehouse)}|${line.targetRecordId || ''}|${line.targetRowNumber || ''}`;
        if (seenTargets.has(targetKey)) {
          res.status(400).json({
            success: false,
            error: `A mesma linha da RDA (${line.targetRdaNo}) foi associada a mais do que um item da PO.`,
          });
          return;
        }
        seenTargets.add(targetKey);
      }

      const actorName = requester.nome || requester.username;
      const nowStamp = deps.getMaputoTimestampServer();
      const syncNotes: string[] = [];

      interface PendingSheetRdaPush {
        warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
        id: string;
        rowNumber: number | null;
        rdaNo: string;
        partNumber: string;
        description: string;
        updates: Record<string, any>;
      }
      const sheetRdaPushes: PendingSheetRdaPush[] = [];
      const trackingRdaMap = new Map<
        string,
        { rdaNo: string; poNo: string; poDate: string; supplierAprov: string; prevEntrega: string }
      >();
      const linkedRdasSet = new Set<string>();
      const linkedWarehousesSet = new Set<string>();
      let rdaUpdatedCount = 0;

      // Apply atomic updates on Master DB (which partitions cleanly to PEMBA/AFUNGI/MAPUTO JSON + SQLite + SSE)
      await deps.runWithMasterDbLock(() => {
        const master = deps.getCachedOrFreshMasterData();
        if (!master || !master.parsed) {
          throw new Error('Base de dados mestre indisponível.');
        }
        const db = master.parsed;
        const currentRda: any[] = Array.isArray(db.rda) ? db.rda : [];

        // First verify all targets exist and check existing different PO safeguard
        const resolvedIndices: Array<{ line: PoConfirmRequest['lines'][number]; idx: number; existing: any }> = [];
        for (const line of activeLines) {
          const targetWh = normalizeWarehouse(line.targetWarehouse);
          const targetId = String(line.targetRecordId || '').trim();
          const targetRow = line.targetRowNumber ? Number(line.targetRowNumber) : null;
          const targetRdaUpper = String(line.targetRdaNo || '').trim().toUpperCase();

          let idx = -1;
          if (targetId) {
            idx = currentRda.findIndex(
              (r: any) =>
                r &&
                r.deleted !== true &&
                String(r._id || r.id || '').trim() === targetId &&
                normalizeWarehouse(r.warehouse_id || r.LOCATION || 'PEMBA') === targetWh
            );
          }
          if (idx < 0 && targetRow) {
            idx = currentRda.findIndex(
              (r: any) =>
                r &&
                r.deleted !== true &&
                Number(r._rowNumber) === targetRow &&
                normalizeWarehouse(r.warehouse_id || r.LOCATION || 'PEMBA') === targetWh &&
                String(r['Nº RDA'] || '').trim().toUpperCase() === targetRdaUpper
            );
          }
          if (idx < 0) {
            throw new Error(
              `Linha da RDA ${line.targetRdaNo} (${targetWh}) não encontrada na base de dados.`
            );
          }

          const existing = currentRda[idx];
          const existingPo = String(existing['PO Nº'] || '').trim();
          const newPo = String(line.fields.poNo || headerPoNo).trim();
          if (
            existingPo &&
            newPo &&
            existingPo.toUpperCase() !== newPo.toUpperCase() &&
            !body.allowOverwriteExistingPo
          ) {
            throw new Error(
              `A RDA ${line.targetRdaNo} já tem outra PO associada (${existingPo}). Confirme explicitamente a substituição para continuar.`
            );
          }

          resolvedIndices.push({ line, idx, existing });
        }

        // Apply non-empty field updates ONLY (never wipe existing data with blanks)
        for (const { line, idx, existing } of resolvedIndices) {
          const targetWh = normalizeWarehouse(line.targetWarehouse);
          const f = line.fields;
          const patch: Record<string, any> = {};

          const poNoVal = String(f.poNo || headerPoNo).trim();
          const poDateVal = normalizeDateDDMMYYYY(f.poDate || body.header.poDate);
          const supplierVal = String(f.supplierName || body.header.supplier || '').trim();
          const projectVal = String(f.project || body.header.project || '').trim();
          const assetVal = String(f.assetNo || '').trim();
          const equipVal = String(f.equipment || '').trim();
          const pnVal = String(f.partNumber || '').trim();
          const unitVal = String(f.unit || '').trim().toUpperCase();
          const qtyVal = parseLocalizedNumber(f.quantity);
          const unitPriceVal = parseLocalizedNumber(f.unitPriceExclVat);
          const totalPriceVal =
            parseLocalizedNumber(f.totalExclVat) ??
            (unitPriceVal !== null && qtyVal !== null && qtyVal > 0
              ? Math.round(unitPriceVal * qtyVal * 100) / 100
              : null);
          const deliveryDateVal = normalizeDateDDMMYYYY(f.deliveryDate || body.header.deliveryDate);

          if (poNoVal) patch['PO Nº'] = poNoVal;
          if (poDateVal) {
            patch['PO DATE'] = poDateVal;
            patch['PO \n DATE'] = poDateVal;
          }
          if (supplierVal) {
            patch['SUPPLIER NAME'] = supplierVal;
            patch['SUPPLIER \n NAME'] = supplierVal;
          }
          if (projectVal) patch['PROJECT'] = projectVal;
          if (assetVal) patch['ASSET Nº'] = assetVal;
          if (equipVal) {
            patch['MACHINE BRAND & MODEL'] = equipVal;
            patch['MACHINE \n BRAND & MODEL'] = equipVal;
          }
          if (pnVal) {
            patch['N.S PART NUMBER'] = pnVal;
            patch['N.S \n PART NUMBER'] = pnVal;
          }
          if (unitVal) {
            patch['UN. M'] = unitVal;
            patch['UN\nM'] = unitVal;
          }
          if (qtyVal !== null && qtyVal > 0) {
            patch['QTD REQUESTED'] = qtyVal;
            patch['QTD\n REQUESTED'] = qtyVal;
          }

          // Strict currency rule: MZN -> MZN columns only; EUR -> EUR columns only; NO conversion!
          if (currency === 'MZN') {
            if (unitPriceVal !== null && unitPriceVal >= 0) {
              patch['UNIT PRICE MZN'] = unitPriceVal;
              patch['UNIT\n PRICE MZN'] = unitPriceVal;
            }
            if (totalPriceVal !== null && totalPriceVal >= 0) {
              patch['TOTAL PRICE MZN'] = totalPriceVal;
              patch['TOTAL\n PRICE MZN'] = totalPriceVal;
            }
          } else if (currency === 'EUR') {
            if (unitPriceVal !== null && unitPriceVal >= 0) {
              patch['UNIT PRICE EUR'] = unitPriceVal;
              patch['UNIT\n PRICE EUR'] = unitPriceVal;
            }
            if (totalPriceVal !== null && totalPriceVal >= 0) {
              patch['TOTAL PRICE EUR'] = totalPriceVal;
              patch['TOTAL\n PRICE EUR'] = totalPriceVal;
            }
          }

          const updatedRecord = {
            ...existing,
            ...patch,
            'ULTIMA EDICAO POR': actorName,
            'ULTIMA EDICAO EM': nowStamp,
            updatedAt: new Date().toISOString(),
            _rowNumber: existing._rowNumber,
          };

          currentRda[idx] = updatedRecord;
          rdaUpdatedCount++;

          const rdaNoStr = String(existing['Nº RDA'] || line.targetRdaNo).trim();
          linkedRdasSet.add(rdaNoStr);
          linkedWarehousesSet.add(targetWh);

          // Queue Apps Script updateRDA payload (canonical clean keys only, non-empty)
          const sheetUpdates: Record<string, any> = {};
          if (poNoVal) sheetUpdates['PO Nº'] = poNoVal;
          if (poDateVal) sheetUpdates['PO DATE'] = poDateVal;
          if (supplierVal) sheetUpdates['SUPPLIER NAME'] = supplierVal;
          if (projectVal) sheetUpdates['PROJECT'] = projectVal;
          if (assetVal) sheetUpdates['ASSET Nº'] = assetVal;
          if (equipVal) sheetUpdates['MACHINE BRAND & MODEL'] = equipVal;
          if (pnVal) sheetUpdates['N.S PART NUMBER'] = pnVal;
          if (unitVal) sheetUpdates['UN. M'] = unitVal;
          if (qtyVal !== null && qtyVal > 0) sheetUpdates['QTD REQUESTED'] = qtyVal;
          if (currency === 'MZN') {
            if (unitPriceVal !== null && unitPriceVal >= 0) sheetUpdates['UNIT PRICE MZN'] = unitPriceVal;
            if (totalPriceVal !== null && totalPriceVal >= 0) sheetUpdates['TOTAL PRICE MZN'] = totalPriceVal;
          } else if (currency === 'EUR') {
            if (unitPriceVal !== null && unitPriceVal >= 0) sheetUpdates['UNIT PRICE EUR'] = unitPriceVal;
            if (totalPriceVal !== null && totalPriceVal >= 0) sheetUpdates['TOTAL PRICE EUR'] = totalPriceVal;
          }

          sheetRdaPushes.push({
            warehouse: targetWh,
            id: String(existing._id || existing.id || '').trim(),
            rowNumber: existing._rowNumber ? Number(existing._rowNumber) : null,
            rdaNo: rdaNoStr,
            partNumber: String(existing['N.S PART NUMBER'] || pnVal || '').trim(),
            description: String(existing['DESCRIPTION / SHORT TEXT'] || '').trim(),
            updates: sheetUpdates,
          });

          // Queue RASTREIO RDA update for Pemba RDAs (PO Nº, PO DATE, SUPPLIER APROV, PREV ENTREGA)
          const rdaUpper = rdaNoStr.toUpperCase();
          if (targetWh === 'PEMBA' || rdaUpper.startsWith('PB')) {
            const prevEntry = trackingRdaMap.get(rdaUpper);
            trackingRdaMap.set(rdaUpper, {
              rdaNo: rdaNoStr,
              poNo: poNoVal || prevEntry?.poNo || '',
              poDate: poDateVal || prevEntry?.poDate || '',
              supplierAprov: supplierVal || prevEntry?.supplierAprov || '',
              prevEntrega: deliveryDateVal || prevEntry?.prevEntrega || '',
            });
          }
        }

        db.rda = currentRda;
        db.lastSavedAt = new Date().toISOString();
        db.updatedBy = actorName;
        db.changeSummary = `Carregamento PO ${headerPoNo} (${rdaUpdatedCount} item(s) RDA)`;
        db.fileVersion = Date.now();
        deps.commitMasterJsonMutation(db, true);
      });

      // Push updates to Google Sheets RDA tab (best effort, reporting sync status cleanly)
      let rdaSheetSuccessCount = 0;
      for (const push of sheetRdaPushes) {
        const url = deps.getWarehouseWebAppUrl(push.warehouse);
        const pushRes = await pushRdaUpdateToAppsScript({
          webAppUrl: url,
          id: push.id,
          rowNumber: push.rowNumber,
          rdaNo: push.rdaNo,
          partNumber: push.partNumber,
          description: push.description,
          updates: push.updates,
          actorName,
        });
        if (pushRes.success) {
          rdaSheetSuccessCount++;
        } else {
          syncNotes.push(`Folha RDA ${push.rdaNo} (${push.warehouse}): ${pushRes.error || 'pendente sincronização'}`);
        }
      }
      const rdaSheetSynced = sheetRdaPushes.length > 0 && rdaSheetSuccessCount === sheetRdaPushes.length;
      if (rdaSheetSynced) {
        syncNotes.push(`Folha RDA sincronizada no Google Sheets (${rdaSheetSuccessCount} item(s)).`);
      }

      // Push updates to RASTREIO RDA tab (PO Nº, PO DATE, SUPPLIER APROV, PREV ENTREGA)
      let trackingUpdatedCount = 0;
      let trackingSyncedCount = 0;
      for (const tr of trackingRdaMap.values()) {
        const trRes = await writeTrackingPoUpdateToSheet({
          rdaNo: tr.rdaNo,
          poNo: tr.poNo,
          poDate: tr.poDate,
          supplierAprov: tr.supplierAprov,
          prevEntrega: tr.prevEntrega,
          actorName,
        });
        if (trRes.syncNote) syncNotes.push(trRes.syncNote);
        if (trRes.sheetSynced) {
          trackingSyncedCount++;
          trackingUpdatedCount += trRes.updatedCount;
        }
      }
      const trackingSheetSynced = trackingRdaMap.size > 0 && trackingSyncedCount === trackingRdaMap.size;
      invalidateTrackingSheetCache();

      // Permanently archive the PDF linked to the RDA(s)
      const uploadId = `po_${crypto.randomUUID()}`;
      const storedFileName = promoteDraftToPermanentPdf(draft, uploadId);
      const uploadedAt = nowStamp;

      const savedUpload = insertPoUploadRecord({
        id: uploadId,
        poNo: headerPoNo,
        poDate: normalizeDateDDMMYYYY(body.header.poDate),
        supplier: String(body.header.supplier || '').trim(),
        nuit: String(body.header.nuit || '').trim(),
        buyer: String(body.header.buyer || '').trim(),
        currency,
        subtotalExclVat: parseLocalizedNumber(body.header.subtotalExclVat),
        vatAmount: parseLocalizedNumber(body.header.vatAmount),
        totalInclVat: parseLocalizedNumber(body.header.totalInclVat),
        project: String(body.header.project || '').trim(),
        linkedRdas: Array.from(linkedRdasSet),
        linkedWarehouses: Array.from(linkedWarehousesSet),
        itemsUpdatedCount: rdaUpdatedCount,
        fileName: draft.originalFileName,
        storedFileName,
        fileSizeBytes: draft.fileSizeBytes,
        sha256: draft.sha256,
        uploadedBy: actorName,
        uploadedByUsername: requester.username,
        uploadedAt,
        rdaSheetSynced,
        trackingSheetSynced,
        syncNotes,
        extractedSnapshot: { header: body.header, linesCount: activeLines.length },
      });

      if (deps.appendAuditLog) {
        try {
          deps.appendAuditLog({
            userId: requester.id,
            userUsername: requester.username,
            userName: actorName,
            userRole: requester.role,
            action: `Carregamento PO ${headerPoNo}`,
            actionType: 'RDA',
            details: `PO ${headerPoNo} (${currency}) associada a ${Array.from(linkedRdasSet).join(', ')} (${rdaUpdatedCount} item(s)) · PDF: ${draft.originalFileName}`,
            timestamp: uploadedAt,
          });
        } catch {}
      }

      const response: PoConfirmResponse = {
        success: true,
        upload: savedUpload,
        rdaUpdatedCount,
        trackingUpdatedCount,
        rdaSheetSynced,
        trackingSheetSynced,
        syncNotes,
      };
      res.json(response);
    } catch (err: any) {
      console.error('[PO Confirm Error]:', err);
      res.status(400).json({
        success: false,
        error: err?.message || 'Erro ao gravar dados da PO.',
      });
    }
  });

  // 4. List uploaded PO PDFs linked to RDAs
  app.get('/api/po/uploads', (req: Request, res: Response) => {
    try {
      const requester = requireAuthenticated(req, res);
      if (!requester) return;

      const search = String(req.query.search || '').trim();
      const rdaNo = String(req.query.rdaNo || '').trim();
      const limit = Number(req.query.limit || 200);
      const uploads = listPoUploadRecords({ search, rdaNo, limit });

      res.json({ success: true, uploads });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Erro ao listar POs.' });
    }
  });

  // 5. Securely serve saved PO PDF linked to RDA
  app.get('/api/po/uploads/:id/pdf', (req: Request, res: Response) => {
    try {
      const requester = requireAuthenticated(req, res);
      if (!requester) return;

      const found = getPoUploadRecordById(req.params.id);
      if (!found || !found.storedFileName) {
        res.status(404).json({ success: false, error: 'PDF da PO não encontrado.' });
        return;
      }

      const safePath = resolveStoredPoPdfPath(found.storedFileName);
      if (!fs.existsSync(safePath)) {
        res.status(404).json({ success: false, error: 'Ficheiro PDF não existe no servidor.' });
        return;
      }

      const downloadName = found.item.fileName.replace(/["\r\n]/g, '_');
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${downloadName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.sendFile(safePath);
    } catch (err: any) {
      res.status(400).json({ success: false, error: err?.message || 'Erro ao abrir PDF.' });
    }
  });
}
