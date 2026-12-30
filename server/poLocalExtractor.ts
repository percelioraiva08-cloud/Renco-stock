import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import type {
  PoCurrency,
  PoDocumentDivergence,
  PoExtractedHeader,
  PoExtractedItem,
} from '../src/types/po.ts';
import {
  extractRdaRefsFromText,
  normalizeDateDDMMYYYY,
  normalizePoCurrency,
  parseLocalizedNumber,
} from './poUtils.ts';

const execFileAsync = promisify(execFile);

try {
  sharp.cache(false);
  sharp.concurrency(1);
} catch {}

const MAX_PAGES_TO_PROCESS = 35;
const MAX_OCR_PAGES = 24;
const OCR_WALL_BUDGET_MS = 65_000;
const PDFJS_PAGE_BATCH_SIZE = 6;
const OCR_IDLE_TERMINATE_MS = 5 * 60 * 1000;
const TESSDATA_CACHE_DIR = path.join(process.cwd(), 'data', 'tessdata');

type TesseractScheduler = Awaited<ReturnType<typeof import('tesseract.js')['createScheduler']>>;
let sharedSchedulerPromise: Promise<TesseractScheduler> | null = null;
let ocrIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeOcrJobs = 0;
let ocrQueueTail: Promise<void> = Promise.resolve();

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('Tempo limite excedido ao processar o PDF da PO.');
  }
}

async function withOcrLock<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  checkAborted(signal);
  const prev = ocrQueueTail;
  let release!: () => void;
  ocrQueueTail = new Promise<void>((resolve) => {
    release = resolve;
  });

  if (signal) {
    await Promise.race([
      prev,
      new Promise<never>((_, reject) => {
        if (signal.aborted) {
          reject(new Error('Tempo limite excedido ao processar o PDF da PO.'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => reject(new Error('Tempo limite excedido ao processar o PDF da PO.')),
          { once: true }
        );
      }),
    ]).catch((err) => {
      // Wait for previous job to release before releasing our queue node so queue ordering stays intact
      prev.finally(() => release());
      throw err;
    });
  } else {
    await prev;
  }

  if (signal?.aborted) {
    release();
    throw new Error('Tempo limite excedido ao processar o PDF da PO.');
  }

  activeOcrJobs += 1;
  try {
    return await fn();
  } finally {
    activeOcrJobs = Math.max(0, activeOcrJobs - 1);
    release();
    scheduleOcrIdleCleanup();
  }
}

function scheduleOcrIdleCleanup(): void {
  if (ocrIdleTimer) clearTimeout(ocrIdleTimer);
  ocrIdleTimer = setTimeout(() => {
    ocrIdleTimer = null;
    if (activeOcrJobs > 0) {
      scheduleOcrIdleCleanup();
      return;
    }
    const pending = sharedSchedulerPromise;
    sharedSchedulerPromise = null;
    if (pending) {
      pending
        .then((sched) => sched.terminate())
        .catch(() => {});
    }
  }, OCR_IDLE_TERMINATE_MS);
  if (typeof (ocrIdleTimer as any)?.unref === 'function') {
    (ocrIdleTimer as any).unref();
  }
}

function resetOcrScheduler(failedPromise?: Promise<TesseractScheduler>): void {
  if (failedPromise && sharedSchedulerPromise !== failedPromise) return;
  const pending = sharedSchedulerPromise;
  sharedSchedulerPromise = null;
  if (pending) {
    pending
      .then((sched) => sched.terminate())
      .catch(() => {});
  }
}

async function getWarmOcrScheduler(): Promise<TesseractScheduler> {
  if (sharedSchedulerPromise) {
    scheduleOcrIdleCleanup();
    return sharedSchedulerPromise;
  }

  const creationPromise = (async () => {
    try {
      fs.mkdirSync(TESSDATA_CACHE_DIR, { recursive: true });
    } catch {}

    const { createScheduler } = await import('tesseract.js');
    const scheduler = createScheduler();
    const lowMemContainer = os.totalmem() > 0 && os.totalmem() < 3.2 * 1024 * 1024 * 1024;
    const workerCount = lowMemContainer ? 1 : Math.min(2, Math.max(1, (os.cpus()?.length || 2) - 1));

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        const w = await createWorker('eng', 1, {
          cachePath: TESSDATA_CACHE_DIR,
          errorHandler: (workerErr: any) => {
            console.warn('[PO Local OCR] Worker error (recovering safely):', workerErr?.message || workerErr);
          },
        });
        scheduler.addWorker(w);
      })
    );

    scheduleOcrIdleCleanup();
    return scheduler;
  })();

  sharedSchedulerPromise = creationPromise.catch((err) => {
    if (sharedSchedulerPromise === creationPromise) {
      sharedSchedulerPromise = null;
    }
    throw err;
  });

  return sharedSchedulerPromise;
}

export function warmPoOcrEngine(): void {
  void getWarmOcrScheduler().catch((err) => {
    console.warn('[PO Local OCR] Pre-warm warn:', err?.message || err);
  });
}

export interface LocalPdfExtractionResult {
  header: PoExtractedHeader;
  items: PoExtractedItem[];
  documentDivergences: PoDocumentDivergence[];
  extractionMode: 'LOCAL_TEXT' | 'LOCAL_OCR' | 'LOCAL_HYBRID';
  rawTextPreview: string;
}

interface PositionedTextToken {
  str: string;
  x: number;
  y: number;
  width: number;
}

interface PageExtractedText {
  pageNumber: number;
  lines: string[];
  rawText: string;
  source: 'TEXT' | 'OCR';
  tokens?: PositionedTextToken[];
}

function reconstructLinesFromTokens(tokens: PositionedTextToken[]): string[] {
  if (tokens.length === 0) return [];
  const cleanTokens = tokens
    .map((t) => ({
      ...t,
      str: String(t.str || '').replace(/\u00a0/g, ' '),
    }))
    .filter((t) => t.str.trim().length > 0);

  if (cleanTokens.length === 0) return [];

  // Sort top-to-bottom (higher PDF Y first), then left-to-right
  cleanTokens.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 3.5) return b.y - a.y;
    return a.x - b.x;
  });

  const rows: PositionedTextToken[][] = [];
  for (const tok of cleanTokens) {
    const lastRow = rows[rows.length - 1];
    if (!lastRow || Math.abs(lastRow[0].y - tok.y) > 4.0) {
      rows.push([tok]);
    } else {
      lastRow.push(tok);
    }
  }

  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEndX = -Infinity;
      for (const tok of row) {
        const piece = tok.str.trim();
        if (!piece) continue;
        if (line) {
          const gap = tok.x - prevEndX;
          line += gap > 14 ? '  ' : ' ';
        }
        line += piece;
        prevEndX = tok.x + Math.max(tok.width || 0, piece.length * 4);
      }
      return line.trim();
    })
    .filter(Boolean);
}

/**
 * Scores whether a PDF page is the actual RENCOTEK Purchase Order page
 * (as opposed to General Terms & Conditions, Quotations, RDAs, Certificates, or Emails).
 */
function scoreRencotekPoPage(rawText: string): {
  score: number;
  isRencotekPo: boolean;
  hasPoHeaderBlock: boolean;
  hasItemsTable: boolean;
  pageFrac: { current: number; total: number } | null;
} {
  const u = String(rawText || '').toUpperCase();
  if (!u.trim()) {
    return { score: 0, isRencotekPo: false, hasPoHeaderBlock: false, hasItemsTable: false, pageFrac: null };
  }

  let score = 0;

  const hasPoNumLabel = /PURCHASE\s+ORDER[\s\S]{0,40}\bNUMBER\b/.test(u) || /\b\d{5,10}\s*\/\s*[A-Z0]{1,4}\s*\/\s*\d{1,3}\b/.test(u);
  const hasPoDateLabel = /PURCHASE\s+ORDER[\s\S]{0,40}\bDATE\b/.test(u);
  const hasXmlCode = /\bXML\s+CODE\b/.test(u);
  const hasDeliveryPlace = /\bDELIVERY\s+PLACE\b/.test(u);
  const hasRencotek = /\b(?:RENCOTE?K|PEMBA\s+BULK\s+TERMINAL|PAMBA\s+BULK\s+TERMINAL)\b/.test(u);
  const hasPaymentOrTerms = /\bPAYMENT\s+TERMS\b/.test(u) || /\bQUOTATION\s+REFERENCE\b/.test(u) || /\bINCOTERMS\b/.test(u);
  const hasWarrantyJobPackage = /\bWARRANTY\b/.test(u) && (/\bJOB\b/.test(u) || /\bPACKAGE\b/.test(u));

  const hasTagIdHeader = /\bTAG\s*\/?\s*[I1L|]D\b/.test(u) || /\bPART\s*NUMBER\b[\s\S]{0,60}\b(?:QTY|UM|DESCRIPTION|UNIT\s*PRICE|DELIVERY\s*DATE)\b/.test(u);
  const hasDiscPrice = /\bDISC\.?\s*PRICE\b/.test(u);
  const hasRencotekItemSignals =
    /\bRDA[\s_]*(?:PB|AF|MP)\d{2,6}\b/.test(u) ||
    /\bPURCHASE\s+SC[OA]PE\s*:/i.test(u) ||
    /\bCATEGORY\s*:\s*SPARE[_\s]?PARTS\b/i.test(u) ||
    /\bPICK[\s-]*UP\b[\s\S]{0,40}\bPURCHASE\b/.test(u) ||
    /\bTOTAL\s+P\.?\s*O\.?\s*(?:AMOUNT|AMQUNT|VALUE)\b/.test(u) ||
    /\b[I1L]0\d{5,7}\s*[-–]\s*\d{2,4}[A-Z0-9]*\b/.test(u);

  const hasPoHeaderBlock = hasPoNumLabel || (hasXmlCode && hasDeliveryPlace) || (hasPoDateLabel && hasDeliveryPlace);
  const hasItemsTable = hasTagIdHeader || (hasDiscPrice && hasRencotekItemSignals) || (hasRencotek && hasRencotekItemSignals);

  if (hasPoNumLabel) score += 6;
  if (hasPoDateLabel) score += 2;
  if (hasXmlCode) score += 3;
  if (hasDeliveryPlace) score += 3;
  if (hasRencotek) score += 2;
  if (hasPaymentOrTerms) score += 2;
  if (hasWarrantyJobPackage) score += 2;
  if (hasTagIdHeader) score += 5;
  if (hasDiscPrice) score += 3;
  if (hasRencotekItemSignals) score += 4;

  // Penalize legal Terms & Conditions pages when they lack actual PO table/header markers
  const legalHits = (
    u.match(
      /\b(GENERAL\s+CONDITIONS|TERMS\s+AND\s+CONDITIONS|CONDITIONS\s+OF\s+PURCHASE|FORCE\s+MAJEURE|INDEMNITY|JURISDICTION|ARBITRATION|CONFIDENTIALITY|LIQUIDATED\s+DAMAGES|TERMINATION|CONDI[ÇC][ÕO]ES\s+GERAIS|ARTIGO\s+\d+|ARTICLE\s+\d+|CLAUSE\s+\d+)\b/g
    ) || []
  ).length;
  const isLegalOnly = legalHits >= 2 && !hasItemsTable && !hasRencotekItemSignals;
  if (isLegalOnly) {
    score -= 10;
  }

  // Penalize standalone quotations / proformas (note: RENCOTEK PO has "QUOTATION REFERENCE :", so ignore that label)
  const uWithoutQuotRef = u.replace(/QUOTATION\s+REFERENCE/g, '');
  if (/\b(QUOTATION|PROFORMA|PRO-FORMA|COTA[ÇC][ÃA]O|OR[ÇC]AMENTO|PREVENTIVO)\b/.test(uWithoutQuotRef) && !hasPoHeaderBlock && !hasTagIdHeader) {
    score -= 6;
  }

  // Penalize standalone RDA forms
  if (/\b(REQUISI[ÇC][ÃA]O\s+DE\s+ARTIGO|PURCHASE\s+REQUISITION|FORMUL[ÁA]RIO\s+RDA)\b/.test(u) && !hasPoHeaderBlock && !hasTagIdHeader) {
    score -= 6;
  }

  let pageFrac: { current: number; total: number } | null = null;
  const pagMatch = u.match(/\bPAG\.?\s*(\d{1,2})\s*[\/|7]\s*(\d{1,2})\b/);
  if (pagMatch) {
    const current = Number(pagMatch[1]);
    const total = Number(pagMatch[2]);
    if (Number.isFinite(current) && Number.isFinite(total) && current >= 1 && total >= current) {
      pageFrac = { current, total };
    }
  }

  const isRencotekPo =
    !isLegalOnly &&
    (score >= 7 ||
      (hasPoNumLabel && (hasDeliveryPlace || hasXmlCode || hasRencotek || hasTagIdHeader)) ||
      (hasTagIdHeader && (hasRencotek || hasDiscPrice || hasRencotekItemSignals)));

  return { score, isRencotekPo, hasPoHeaderBlock, hasItemsTable, pageFrac };
}

function classifyPage(text: string): { isPo: boolean; isRencotekPo: boolean; isQuotation: boolean; isRda: boolean } {
  const rencotek = scoreRencotekPoPage(text);
  if (rencotek.isRencotekPo) {
    return { isPo: true, isRencotekPo: true, isQuotation: false, isRda: false };
  }

  const u = text.toUpperCase().replace(/QUOTATION\s+REFERENCE/g, '');
  const isLegalTc =
    /\b(GENERAL\s+CONDITIONS|TERMS\s+AND\s+CONDITIONS|CONDITIONS\s+OF\s+PURCHASE|FORCE\s+MAJEURE|JURISDICTION|CONDI[ÇC][ÕO]ES\s+GERAIS)\b/.test(
      u
    ) && !/\b(TAG\s*\/?\s*ID|QTY\.?|UNIT\s*PRICE|DISC\.?\s*PRICE)\b/.test(u);

  const isQuotation =
    /\b(QUOTATION|PROFORMA|PRO-FORMA|COTA[ÇC][ÃA]O|OR[ÇC]AMENTO|PREVENTIVO)\b/.test(u);
  const isRda =
    /\b(REQUISI[ÇC][ÃA]O\s+DE\s+ARTIGO|PURCHASE\s+REQUISITION|FORMUL[ÁA]RIO\s+RDA|SOLICITA[ÇC][ÃA]O\s+DE\s+COMPRA)\b/.test(
      u
    );

  const isPo =
    !isLegalTc &&
    !isQuotation &&
    !isRda &&
    /\b(PURCHASE\s+ORDER\s*(?:NUMBER|NO\.?|N[º°]|#)|ORDEM\s+DE\s+COMPRA|PEDIDO\s+DE\s+COMPRA|ORDINE\s+DI\s+ACQUISTO)\b/.test(
      u
    );

  return { isPo, isRencotekPo: false, isQuotation, isRda };
}

function groupContiguousPages(pageNumbers: number[]): Array<{ start: number; end: number }> {
  if (pageNumbers.length === 0) return [];
  const sorted = [...new Set(pageNumbers)].sort((a, b) => a - b);
  const ranges: Array<{ start: number; end: number }> = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push({ start, end });
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push({ start, end });
  return ranges;
}

async function renderContiguousRangeWithGhostscript(
  pdfPath: string,
  firstPage: number,
  lastPage: number,
  tmpDir: string,
  batchTag: string,
  dpi = 165,
  signal?: AbortSignal
): Promise<Map<number, string>> {
  const renderedMap = new Map<number, string>();
  if (signal?.aborted) return renderedMap;
  const outPattern = path.join(tmpDir, `${batchTag}_%04d.png`);
  try {
    const cpuThreads = Math.min(4, Math.max(1, os.cpus()?.length || 2));
    await execFileAsync(
      'gs',
      [
        '-dNOPAUSE',
        '-dBATCH',
        '-q',
        '-sDEVICE=pnggray',
        `-r${dpi}`,
        `-dNumRenderingThreads=${cpuThreads}`,
        '-dGraphicsAlphaBits=1',
        '-dTextAlphaBits=1',
        `-dFirstPage=${firstPage}`,
        `-dLastPage=${lastPage}`,
        `-sOutputFile=${outPattern}`,
        pdfPath,
      ],
      { timeout: 25000, signal }
    );

    const count = lastPage - firstPage + 1;
    for (let idx = 1; idx <= count; idx++) {
      const actualPage = firstPage + (idx - 1);
      const pngPath = path.join(tmpDir, `${batchTag}_${String(idx).padStart(4, '0')}.png`);
      if (fs.existsSync(pngPath)) {
        renderedMap.set(actualPage, pngPath);
      }
    }
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn(`[PO Local OCR] Ghostscript batch pages ${firstPage}-${lastPage} warn:`, err?.message || err);
    }
  }
  return renderedMap;
}

function scoreLocatorStrip(text: string): number {
  const u = String(text || '').toUpperCase();
  if (!u.trim()) return -5;
  let score = 0;

  if (/\bTOTAL\s+P\.?\s*[O0]\.?\s*(?:AMOUNT|AMQUNT|VALUE)\b/.test(u)) score += 10;
  if (/\bRDA[\s_]*(?:PB|AF|MP)\d{2,6}\b/.test(u)) score += 9;
  if (/\bPURCHASE\s+SC[OA]PE\s*:/.test(u) || /\bCATEGORY\s*:\s*SPARE[_\s]?PARTS\b/.test(u)) score += 9;
  if (/\bPICK[\s-]*UP\b[\s\S]{0,30}\bPURCHASE\b/.test(u)) score += 6;
  if (/\b(?:SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+COM\s+IVA|GRAND\s+TOTAL|TOTAL\s+GERAL)\b/.test(u)) score += 6;
  if (/\bDISC\.?\s*PRICE\b/.test(u) || /\bTAG\s*\/?\s*[I1L|]D\b/.test(u)) score += 4;
  if (/\b[I1L]0\d{5,7}\s*[-–]\s*\d{2,4}[A-Z0-9]*\b/.test(u)) score += 4;

  // Strongly penalize legal Terms & Conditions prose and supplier quotations
  const legalHits = (
    u.match(
      /\b(SHALL\s+(?:NOT|BE)|CONDITIONS\s+PROPOSED|DELIVERY\s+DATE\s+OF\s+THE\s+SCOPE|ASSIGNMENT|FORCE\s+MAJEURE|INDEMNITY|ARBITRATION|JURISDICTION|CONFIDENTIALITY|UNLESS\s+EXPRESSLY\s+ACCEPTED|TERMINATION|GENERAL\s+CONDITIONS|CONDI[ÇC][ÕO]ES\s+GERAIS|ARTIGO\s+\d+|ARTICLE\s+\d+)\b/g
    ) || []
  ).length;
  if (legalHits >= 1 && score < 8) score -= legalHits * 6;

  if (/\b(COTA[ÇC][ÃA]O|QUOTATION|PROFORMA|V[ÁA]LID[AO]\s+POR|PRE[ÇC]O\s+UNIT|QUANTIDADE)\b/.test(u) && score < 8) {
    score -= 8;
  }

  return score;
}

function buildInterleavedPageOrder(pages: number[]): number[] {
  const ordered: number[] = [];
  let left = 0;
  let right = pages.length - 1;
  while (left <= right) {
    ordered.push(pages[left]);
    if (left !== right) {
      ordered.push(pages[right]);
    }
    left += 1;
    right -= 1;
  }
  return ordered;
}

async function preprocessImageForOcr(pngPath: string, highRes = false): Promise<{ buffer: Buffer; width: number }> {
  const raw = await fs.promises.readFile(pngPath);
  if (raw.length < 128) return { buffer: raw, width: 0 };
  try {
    const img = sharp(raw);
    const meta = await img.metadata();
    const width = meta.width || 0;
    let pipeline = img.grayscale();
    if (highRes && width > 0 && width < 1850) {
      pipeline = pipeline.resize({
        width: Math.min(2200, Math.round(width * 1.65)),
        kernel: 'lanczos3',
      });
    } else if (!highRes && width > 0 && width < 1100) {
      pipeline = pipeline.resize({
        width: Math.min(1650, Math.round(width * 1.5)),
        kernel: 'lanczos3',
      });
    } else if (width > 2400) {
      pipeline = pipeline.resize({
        width: 2200,
        withoutEnlargement: true,
      });
    }
    const buffer = await pipeline.normalize().sharpen().png().toBuffer();
    return { buffer, width };
  } catch {
    return { buffer: raw, width: 0 };
  }
}

async function runOcrBatchOnPages(
  targetPages: number[],
  renderedPages: Map<number, string>,
  scheduler: TesseractScheduler,
  pages: PageExtractedText[],
  highRes = false
): Promise<void> {
  if (targetPages.length === 0) return;

  await Promise.all(
    targetPages.map(async (pageNo) => {
      const pngPath = renderedPages.get(pageNo);
      if (!pngPath) return;

      try {
        const { buffer: procBuffer } = await preprocessImageForOcr(pngPath, highRes);
        if (!procBuffer || procBuffer.length < 128) return;
        const res = await scheduler.addJob('recognize', procBuffer);
        const ocrText = String(res?.data?.text || '').trim();
        const ocrLines = ocrText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);

        const idx = pages.findIndex((x) => x.pageNumber === pageNo);
        if (idx >= 0 && ocrLines.length > 0) {
          pages[idx] = {
            pageNumber: pageNo,
            lines: ocrLines,
            rawText: ocrLines.join('\n'),
            source: 'OCR',
          };
        }
      } catch (ocrErr) {
        console.warn(`[PO Local OCR] Tesseract page ${pageNo} warn:`, ocrErr);
      }
    })
  );
}

function hasCompleteRencotekPoCaptured(pages: PageExtractedText[], pendingPages: number[]): boolean {
  const poPages = pages.filter((p) => p && p.rawText.trim() && scoreRencotekPoPage(p.rawText).isRencotekPo);
  if (poPages.length === 0) return false;

  const header = extractRencotekHeader(poPages);
  const items = parsePoItemsFromPages(poPages, {
    project: header.project,
    assetNo: '',
    equipment: '',
    deliveryDate: '',
  });

  if (!header.poNo || items.length === 0) return false;

  const firstPoPageNum = poPages[0].pageNumber;
  const lastPoPageNum = poPages[poPages.length - 1].pageNumber;
  const firstSig = scoreRencotekPoPage(poPages[0].rawText);
  const lastSig = scoreRencotekPoPage(poPages[poPages.length - 1].rawText);

  // If any un-OCR'd page sits strictly between detected PO pages, keep scanning
  const hasGapBetweenPoPages = pendingPages.some((p) => p > firstPoPageNum && p < lastPoPageNum);
  if (hasGapBetweenPoPages) return false;

  const poLines = poPages.flatMap((p) => p.lines);
  const poText = poPages.map((p) => p.rawText).join('\n');
  const hasTotals =
    /\b(SUBTOTAL|SUB-TOTAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL|TOTAL\s+P\.?\s*O\.?\s*(?:AMOUNT|AMQUNT|VALUE))\b/i.test(
      poText
    );

  // Verify whether parsed items already account for the printed subtotal/PO total
  const itemsSum = items.reduce((acc, it) => acc + (Number(it.totalExclVat) || 0), 0);
  const printedTotalRes = extractLabeledAmount(
    poLines,
    /\b(?:SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL\.?\s*VAT|TOTAL\s+P\.?\s*O\.?\s*(?:AMOUNT|AMQUNT|VALUE)|GRAND\s+TOTAL|TOTAL\s+COM\s+IVA)\b/i
  );
  const totalsReconciled =
    printedTotalRes.amount !== null &&
    printedTotalRes.amount > 0 &&
    Math.abs(itemsSum - printedTotalRes.amount) <= Math.max(5, printedTotalRes.amount * 0.05);

  if (firstSig.hasPoHeaderBlock && totalsReconciled) {
    return true;
  }

  // If we hit the final page (PAG. N/N) with header + items + totals and already checked next page (or none exists), stop
  const hasNextPending = pendingPages.some((p) => p === lastPoPageNum + 1);
  if (
    lastSig.pageFrac &&
    lastSig.pageFrac.current === lastSig.pageFrac.total &&
    firstSig.hasPoHeaderBlock &&
    hasTotals &&
    !hasNextPending
  ) {
    return true;
  }

  if (hasNextPending) return false;

  const hasPrevPending = firstPoPageNum > 1 && pendingPages.some((p) => p === firstPoPageNum - 1);
  if (hasPrevPending && !hasTotals) {
    return false;
  }

  return firstSig.hasPoHeaderBlock || hasTotals;
}

async function extractTextPerPage(pdfBuffer: Buffer, signal?: AbortSignal): Promise<PageExtractedText[]> {
  checkAborted(signal);
  const stdFontsDir = path.join(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts/');
  const standardFontDataUrl = fs.existsSync(stdFontsDir)
    ? pathToFileURL(stdFontsDir).href
    : undefined;

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBuffer),
    standardFontDataUrl,
    useWorkerFetch: false,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  let totalPages = 1;
  let pages: PageExtractedText[] = [];
  const ocrNeededPages: number[] = [];

  try {
    totalPages = Math.min(pdf.numPages || 1, MAX_PAGES_TO_PROCESS);
    pages = new Array(totalPages);

    for (let start = 1; start <= totalPages; start += PDFJS_PAGE_BATCH_SIZE) {
      checkAborted(signal);
      const end = Math.min(totalPages, start + PDFJS_PAGE_BATCH_SIZE - 1);
      await Promise.all(
        Array.from({ length: end - start + 1 }, async (_, offset) => {
          const p = start + offset;
          const page = await pdf.getPage(p);
          try {
            const content = await page.getTextContent();
            const tokens: PositionedTextToken[] = (content.items || [])
              .filter((it: any) => typeof it?.str === 'string' && it.str.trim() !== '')
              .map((it: any) => ({
                str: it.str,
                x: Array.isArray(it.transform) ? Number(it.transform[4]) || 0 : 0,
                y: Array.isArray(it.transform) ? Number(it.transform[5]) || 0 : 0,
                width: Number(it.width) || 0,
              }));

            const lines = reconstructLinesFromTokens(tokens);
            const rawText = lines.join('\n');
            const alphaCount = (rawText.match(/[A-Za-z0-9]/g) || []).length;

            pages[p - 1] = {
              pageNumber: p,
              lines,
              rawText,
              source: 'TEXT',
              tokens,
            };

            if (alphaCount < 30) {
              ocrNeededPages.push(p);
            }
          } finally {
            try {
              page.cleanup();
            } catch {}
          }
        })
      );
    }

    try {
      await pdf.cleanup();
    } catch {}
  } finally {
    try {
      await loadingTask.destroy();
    } catch {}
  }

  ocrNeededPages.sort((a, b) => a - b);

  // If text-layer pages already captured the complete RENCOTEK PO, skip OCR on image-only pages (signatures/T&Cs)
  if (ocrNeededPages.length > 0 && hasCompleteRencotekPoCaptured(pages, ocrNeededPages)) {
    return pages.filter(Boolean);
  }

  // Local OCR fallback for scanned / image pages (serialized via withOcrLock to avoid OOM/502)
  if (ocrNeededPages.length > 0) {
    await withOcrLock(async () => {
      const ocrStartedAt = Date.now();
      const cappedOcrPages = ocrNeededPages.slice(0, MAX_OCR_PAGES);
      let wave1Pages: number[];
      let remainingPages: number[];

      if (cappedOcrPages.length <= 2) {
        wave1Pages = [...cappedOcrPages];
        remainingPages = [];
      } else {
        const probeSet = new Set<number>([
          cappedOcrPages[0],
          cappedOcrPages[cappedOcrPages.length - 1],
        ]);
        wave1Pages = [...probeSet].sort((a, b) => a - b);
        remainingPages = cappedOcrPages.filter((p) => !probeSet.has(p));
      }

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'renco_po_ocr_'));
      const tmpPdf = path.join(tmpDir, 'input.pdf');
      const renderedHiResPages = new Map<number, string>();

      const ensureHiResRendered = async (targetPages: number[]) => {
        const missing = targetPages.filter((p) => !renderedHiResPages.has(p));
        if (missing.length === 0 || signal?.aborted) return;
        const ranges = groupContiguousPages(missing);
        await Promise.all(
          ranges.map(async (r, rIdx) => {
            const blockMap = await renderContiguousRangeWithGhostscript(
              tmpPdf,
              r.start,
              r.end,
              tmpDir,
              `hi_${Date.now()}_${rIdx}`,
              165,
              signal
            );
            for (const [pg, pPath] of blockMap.entries()) {
              renderedHiResPages.set(pg, pPath);
            }
          })
        );
      };

      try {
        const schedulerPromise = getWarmOcrScheduler();
        await fs.promises.writeFile(tmpPdf, pdfBuffer);

        const [, scheduler] = await Promise.all([
          ensureHiResRendered(wave1Pages),
          schedulerPromise,
        ]);

        if (!signal?.aborted) {
          await runOcrBatchOnPages(wave1Pages, renderedHiResPages, scheduler, pages, false);
        }

        // If Wave 1 already found a complete PO, skip everything else
        if (
          remainingPages.length > 0 &&
          !hasCompleteRencotekPoCaptured(pages, remainingPages) &&
          !signal?.aborted &&
          Date.now() - ocrStartedAt < OCR_WALL_BUDGET_MS
        ) {
          if (remainingPages.length <= 2) {
            await ensureHiResRendered(remainingPages);
            await runOcrBatchOnPages(remainingPages, renderedHiResPages, scheduler, pages, false);
          } else {
            // Fast -r100 lower-table strip locator (y=42%..92%) scans 4 pages/batch in ~2.5s instead of 15s full-page OCR
            const lowResPages = new Map<number, string>();
            const remRanges = groupContiguousPages(remainingPages);
            await Promise.all(
              remRanges.map(async (r, rIdx) => {
                const blockMap = await renderContiguousRangeWithGhostscript(
                  tmpPdf,
                  r.start,
                  r.end,
                  tmpDir,
                  `loc_r${rIdx}`,
                  100,
                  signal
                );
                for (const [pg, pPath] of blockMap.entries()) {
                  lowResPages.set(pg, pPath);
                }
              })
            );

            // Also check if Wave 1 hinted a specific page via "PAG. k / m"
            const hintedPages: number[] = [];
            for (const p of pages) {
              if (!p || !p.rawText) continue;
              const sig = scoreRencotekPoPage(p.rawText);
              if (sig.pageFrac && sig.pageFrac.total > sig.pageFrac.current) {
                const pred = p.pageNumber + (sig.pageFrac.total - sig.pageFrac.current);
                if (remainingPages.includes(pred)) hintedPages.push(pred);
              }
            }

            const interleaved = buildInterleavedPageOrder(remainingPages);
            const scanOrder = [...new Set([...hintedPages, ...interleaved])];
            const stripScores = new Map<number, number>();
            const hitPages: number[] = [];

            for (let i = 0; i < scanOrder.length; i += 4) {
              if (signal?.aborted || Date.now() - ocrStartedAt >= OCR_WALL_BUDGET_MS - 12000) break;
              const batch = scanOrder.slice(i, i + 4);
              await Promise.all(
                batch.map(async (pageNo) => {
                  const lowPath = lowResPages.get(pageNo);
                  if (!lowPath) return;
                  try {
                    const meta = await sharp(lowPath).metadata();
                    const w = meta.width || 0;
                    const h = meta.height || 0;
                    if (w < 60 || h < 100) return;
                    const top = Math.round(h * 0.42);
                    const height = Math.max(40, Math.round(h * 0.50));
                    const stripBuf = await sharp(lowPath)
                      .extract({ left: 0, top, width: w, height: Math.min(height, h - top) })
                      .normalize()
                      .png()
                      .toBuffer();
                    const res = await scheduler.addJob('recognize', stripBuf);
                    const txt = String(res?.data?.text || '');
                    const sc = scoreLocatorStrip(txt);
                    stripScores.set(pageNo, sc);
                    if (sc >= 6) {
                      hitPages.push(pageNo);
                    }
                  } catch {}
                })
              );

              if (hitPages.length > 0) {
                break;
              }
            }

            // Pick winning candidate page(s) to run full -r165 OCR on (strictly 1-3 pages)
            let targets: number[] = [];
            if (hitPages.length > 0) {
              hitPages.sort((a, b) => a - b);
              targets = [...hitPages.slice(0, 2)];
            } else {
              targets = [...stripScores.entries()]
                .sort((a, b) => b[1] - a[1] || b[0] - a[0])
                .slice(0, 2)
                .map(([pg]) => pg)
                .sort((a, b) => a - b);
            }

            if (targets.length > 0 && !signal?.aborted && Date.now() - ocrStartedAt < OCR_WALL_BUDGET_MS) {
              await ensureHiResRendered(targets);
              await runOcrBatchOnPages(targets, renderedHiResPages, scheduler, pages, false);

              // If totals aren't reconciled yet and previous adjacent page wasn't scanned, inspect just 1 adjacent page
              const remAfter = remainingPages.filter((p) => !targets.includes(p));
              if (
                remAfter.length > 0 &&
                !hasCompleteRencotekPoCaptured(pages, remAfter) &&
                !signal?.aborted &&
                Date.now() - ocrStartedAt < OCR_WALL_BUDGET_MS
              ) {
                const firstHit = targets[0];
                const adj: number[] = [];
                if (firstHit > 1 && remAfter.includes(firstHit - 1)) adj.push(firstHit - 1);
                if (adj.length > 0) {
                  await ensureHiResRendered(adj);
                  await runOcrBatchOnPages(adj, renderedHiResPages, scheduler, pages, false);
                }
              }
            }
          }
        }

        // High-precision upscale pass STRICTLY on detected PO table page(s) when needed for crisp small-font digits
        const finalPoPages = pages.filter(
          (p) => p && p.source === 'OCR' && scoreRencotekPoPage(p.rawText).isRencotekPo && scoreRencotekPoPage(p.rawText).hasItemsTable
        );
        if (
          finalPoPages.length > 0 &&
          finalPoPages.length <= 3 &&
          !signal?.aborted &&
          Date.now() - ocrStartedAt < OCR_WALL_BUDGET_MS
        ) {
          const pagesNeedingCrisp = finalPoPages.filter((p) => {
            const parsed = parsePoItemsFromLines(p.lines, { project: '', assetNo: '', equipment: '', deliveryDate: '' });
            const hasSuspiciousNum = parsed.some(
              (it) =>
                !it.quantity ||
                !it.totalExclVat ||
                !it.unitPriceExclVat ||
                it.totalExclVat > 50_000_000 ||
                (it.quantity > 0 && it.unitPriceExclVat > 0 && Math.abs(it.quantity * it.unitPriceExclVat - it.totalExclVat) > Math.max(10, it.totalExclVat * 0.05))
            );
            return hasSuspiciousNum || parsed.length === 0;
          });
          if (pagesNeedingCrisp.length > 0) {
            const crispNums = pagesNeedingCrisp.map((p) => p.pageNumber);
            await ensureHiResRendered(crispNums);
            await runOcrBatchOnPages(crispNums, renderedHiResPages, scheduler, pages, true);
          }
        }
      } catch (err: any) {
        if (!signal?.aborted) {
          console.warn('[PO Local OCR] Fallback warning:', err?.message || err);
        }
        resetOcrScheduler();
      } finally {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch {}
      }
    }, signal);
  }

  return pages.filter(Boolean);
}

function extractFirstMatch(lines: string[], patterns: RegExp[]): string {
  for (const line of lines) {
    for (const re of patterns) {
      const m = line.match(re);
      if (m && m[1]) {
        const val = m[1].trim().replace(/^[:;\-#\s]+|[,;\s]+$/g, '');
        if (val) return val;
      }
    }
  }
  return '';
}

function extractDateNearLabel(lines: string[], labelRe: RegExp): string {
  for (let i = 0; i < lines.length; i++) {
    if (!labelRe.test(lines[i])) continue;
    const windowText = `${lines[i]} ${lines[i + 1] || ''} ${lines[i + 2] || ''}`;
    const dateMatch = windowText.match(
      /(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{4}[\/.\-]\d{1,2}[\/.\-]\d{1,2}|\d{1,2}\s+(?:JAN|FEB|FEV|MAR|APR|ABR|MAY|MAI|JUN|JUL|AUG|AGO|SEP|SET|OCT|OUT|NOV|DEC|DEZ)[A-Z]*[\s,\-]+\d{2,4})/i
    );
    if (dateMatch && dateMatch[1]) {
      const norm = normalizeDateDDMMYYYY(dateMatch[1]);
      if (norm) return norm;
    }
    // Fallback for low-res OCR dropping slashes on DDMMYYYY (e.g. 18122026)
    const compactMatch = windowText.match(/\b(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20[2-3]\d)\b/);
    if (compactMatch) {
      return `${compactMatch[1]}/${compactMatch[2]}/${compactMatch[3]}`;
    }
  }
  return '';
}

function extractLabeledAmount(lines: string[], labelRe: RegExp): { amount: number | null; rate: number | null } {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!labelRe.test(line)) continue;
    const rateMatch = line.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
    const rate = rateMatch ? parseLocalizedNumber(rateMatch[1]) : null;

    const strippedLine = rateMatch ? line.replace(rateMatch[0], ' ') : line;
    const nums = strippedLine.match(/-?\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,4})|-?\d+(?:[.,]\d{1,4})/g);
    if (nums && nums.length > 0) {
      const candidate = parseLocalizedNumber(nums[nums.length - 1]);
      if (candidate !== null && candidate >= 0) {
        return { amount: candidate, rate };
      }
    }
  }
  return { amount: null, rate: null };
}

function detectCurrencyFromLines(lines: string[]): PoCurrency {
  // Prefer explicit CURRENCY header box first
  for (let i = 0; i < lines.length; i++) {
    if (/\bCURRENCY\b/i.test(lines[i])) {
      const windowText = `${lines[i]} ${lines[i + 1] || ''} ${lines[i + 2] || ''}`.toUpperCase();
      if (/\b(MZN|MTN|METICAL|METICAIS)\b/.test(windowText)) return 'MZN';
      if (/\b(EUR|EURO|EUROS)\b|€/.test(windowText)) return 'EUR';
    }
  }

  const joined = lines.join(' ').toUpperCase();
  const hasMzn = /\b(MZN|MTN|METICAIS|METICAL)\b/.test(joined);
  const hasEur = /\b(EUR|EURO|EUROS)\b|€/.test(joined);
  if (hasMzn && !hasEur) return 'MZN';
  if (hasEur && !hasMzn) return 'EUR';
  if (hasMzn && hasEur) {
    const mznCount = (joined.match(/\b(MZN|MTN|METICAIS)\b/g) || []).length;
    const eurCount = (joined.match(/\b(EUR|EURO|EUROS)\b|€/g) || []).length;
    return eurCount > mznCount ? 'EUR' : 'MZN';
  }
  return '';
}

function stripDeliveryPlaceRightColumn(line: string): string {
  // Remove right-column DELIVERY PLACE / RENCOTEK / PEMBA BULK TERMINAL text that sits alongside SUPPLIER on the same horizontal row
  let s = String(line || '');
  s = s.split(/\bDELIVERY\s*PLACE\b/i)[0];
  s = s.split(/\bRENCOTE?K\s+LDA\b/i)[0];
  s = s.split(/\bPEMBA\s+BULK\s+TERMINAL\b/i)[0];
  s = s.split(/\bPAMBA\s+BULK\s+TERMINAL\b/i)[0];
  s = s.split(/\bESTRADA\s+NACIONAL\s+N\.?\s*106\b/i)[0];
  s = s.split(/\bRUA\s+DO\s+PORTO\b/i)[0];
  s = s.split(/\(\s*5745553\s*\)/i)[0];
  s = s.replace(/\s{2,}(?:PEMBA|MO[ÇC]AMBIQUE)\s*$/i, '');
  return s.trim();
}

function extractSupplierFromTokens(pages: PageExtractedText[]): string {
  for (const p of pages) {
    if (!p.tokens || p.tokens.length === 0) continue;
    const supplierTok = p.tokens.find((t) => /\bSUPPLIER\b/i.test(t.str));
    if (!supplierTok) continue;
    const deliveryTok = p.tokens.find((t) => /\bDELIVERY\b/i.test(t.str) && t.x > supplierTok.x + 80);
    const maxX = deliveryTok ? deliveryTok.x - 15 : supplierTok.x + 240;

    // Collect tokens directly below SUPPLIER: down to VAT / PURCHASE ORDER (around supplierTok.y - 120)
    const blockTokens = p.tokens.filter(
      (t) =>
        t.x >= supplierTok.x - 15 &&
        t.x < maxX &&
        t.y <= supplierTok.y + 3 &&
        t.y >= supplierTok.y - 130
    );
    const blockLines = reconstructLinesFromTokens(blockTokens);
    for (const line of blockLines) {
      if (/\bSUPPLIER\b/i.test(line)) {
        const after = line.replace(/^.*\bSUPPLIER\b\s*[:;\-]?\s*/i, '').replace(/^\(\s*\d+\s*\)\s*/, '').trim();
        if (after.length >= 4 && !/^\(\d+\)$/.test(after) && /[A-Za-z]{3,}/.test(after)) {
          return after;
        }
        continue;
      }
      if (/^(?:VAT|NUIT|NIF|TEL|FAX|PURCHASE\s+ORDER)/i.test(line)) break;
      const clean = line.replace(/^\(\s*\d+\s*\)\s*/, '').trim();
      if (clean.length >= 4 && /[A-Za-z]{3,}/.test(clean) && !/\bRENCO/i.test(clean)) {
        return clean;
      }
    }
  }
  return '';
}

function extractSupplierName(lines: string[], pages: PageExtractedText[]): string {
  const fromTokens = extractSupplierFromTokens(pages);
  if (fromTokens) return fromTokens;

  for (let i = 0; i < lines.length; i++) {
    if (!/\bSUPPLIER\b|\bFORNECEDOR\b|\bVENDOR\b/i.test(lines[i])) continue;

    // Look at the left column on the SUPPLIER line itself first
    const leftSameLine = stripDeliveryPlaceRightColumn(lines[i])
      .replace(/^.*\b(?:SUPPLIER|VENDOR|FORNECEDOR)\b\s*[:;\-]?\s*/i, '')
      .replace(/^\(\s*\d+\s*\)\s*/g, '')
      .trim();

    // Ignore OCR noise on the SUPPLIER : (10510842) line like "cosy", "srs", "(10510842)", "! (ose DELT ;"
    if (
      leftSameLine.length >= 6 &&
      !/^[!|.,;:\-(]+/.test(leftSameLine) &&
      !/^\(?\d+\)?$/.test(leftSameLine) &&
      !/^(?:cosy|srs|name|nome|delt|ose)$/i.test(leftSameLine) &&
      (/[A-ZÀ-Ÿ]{3,}/.test(leftSameLine) || /\b(LDA|LIMITADA|S\.A|LTDA|UNIPESSOAL)\b/i.test(leftSameLine)) &&
      /[A-Za-zÀ-ÿ]{4,}/.test(leftSameLine)
    ) {
      return leftSameLine.split(/\bNUIT\b|\bNIF\b|\bVAT\b/i)[0].trim();
    }

    // Read the next 1..4 lines (left column) below SUPPLIER : (code)
    for (let j = i + 1; j <= Math.min(lines.length - 1, i + 4); j++) {
      const candidate = stripDeliveryPlaceRightColumn(lines[j])
        .replace(/^\(\s*\d+\s*\)\s*/g, '')
        .replace(/^[:;\-|.\s]+/, '')
        .trim();
      if (!candidate) continue;
      if (/^(?:VAT|NUIT|NIF|TEL|FAX|PURCHASE\s+ORDER)/i.test(candidate)) break;
      if (!/\bRENCO/i.test(candidate) && /[A-Za-zÀ-ÿ]{4,}/.test(candidate) && !/^[!(]+/.test(candidate)) {
        return candidate;
      }
    }
  }

  // Fallback: legal company suffix not equal to RENCO
  for (const rawLine of lines.slice(0, 35)) {
    const line = stripDeliveryPlaceRightColumn(rawLine);
    if (
      /\b(LDA|LIMITADA|S\.A\.?|S\.R\.L\.?|S\.P\.A\.?|UNIPESSOAL|LTDA|INC|CORP|GMBH)\b/i.test(line) &&
      !/\bRENCO/i.test(line)
    ) {
      return line.split(/\s{2,}|\bNUIT\b|\bVAT\b/i)[0].trim();
    }
  }

  return '';
}

function extractRencotekPoNumber(lines: string[]): string {
  const normRencotekPo = (raw: string): string => {
    const parts = raw.split('/').map((s) => s.trim().toUpperCase());
    if (parts.length !== 3) return raw.trim().toUpperCase();
    const num = parts[0].replace(/O/g, '0');
    const code = parts[1].replace(/0/g, 'O');
    const rev = parts[2].replace(/[Il|]/g, '1').replace(/O/g, '0');
    return `${num} / ${code} / ${rev}`;
  };

  // 1. Multi-line window around PURCHASE ORDER NUMBER (RENCOTEK prints "PURCHASE ORDER" / "NUMBER" / "26003446 / OF / 1")
  for (let i = 0; i < lines.length; i++) {
    const win = `${lines[i]} ${lines[i + 1] || ''} ${lines[i + 2] || ''} ${lines[i + 3] || ''}`;
    if (!/PURCHASE\s+ORDER/i.test(lines[i])) continue;

    // RENCOTEK format: 26003446 / OF / 1 (allowing OCR 0F->OF, I->1, slash->1, or glued cell border letter)
    const slashPo = win.match(/(\d{6,10}\s*\/\s*[A-Z0]{1,4}\s*\/\s*[0-9Il]{1,3})\b/i);
    if (slashPo?.[1]) {
      return normRencotekPo(slashPo[1]);
    }

    const ocrSlashPo = win.match(/(\d{6,10})\s+[1I|\/]\s*(OF|PO|OC|[A-Z0]{2})\s*[\/|]?\s*([0-9Il]{1,3})\b/i);
    if (ocrSlashPo?.[1] && ocrSlashPo?.[2] && ocrSlashPo?.[3]) {
      return normRencotekPo(`${ocrSlashPo[1]} / ${ocrSlashPo[2]} / ${ocrSlashPo[3]}`);
    }

    const stdPo = win.match(/\b(PO[\-_\/]\d{2,4}[\-_\/]\d{1,6}|PO[\-\s]?\d{4,10})\b/i);
    if (stdPo?.[1]) {
      return stdPo[1].trim().toUpperCase();
    }
  }

  // 2. Direct pattern anywhere in PO page
  for (const line of lines) {
    const m = line.match(/\b(\d{6,10}\s*\/\s*[A-Z0]{1,4}\s*\/\s*[0-9Il]{1,3})\b/i);
    if (m?.[1]) {
      return normRencotekPo(m[1]);
    }
  }

  // 3. Fallback from XML CODE: 00085OF26003446 (or OCR "000850F 26003446") -> 26003446 / OF / 1
  for (const line of lines) {
    const xmlMatch = line.match(/\bXML\s+CODE\s*[:;.\-]?\s*\d{3,5}\s*([A-Z0]{2})\s*(\d{6,10})\b/i);
    if (xmlMatch?.[1] && xmlMatch?.[2]) {
      return `${xmlMatch[2]} / ${xmlMatch[1].toUpperCase().replace(/0/g, 'O')} / 1`;
    }
  }

  return extractFirstMatch(lines, [
    /(?:PURCHASE\s+ORDER\s*(?:NO\.?|N[º°]|NUMBER|#)|ORDEM\s+DE\s+COMPRA\s*(?:N[º°]|NO\.?)?|P\.?O\.?\s*(?:NO\.?|N[º°]|NUMBER|#)|N[º°]\s*PO)\s*[:;\-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,30})/i,
    /\b(PO[\-_\/]\d{2,4}[\-_\/]\d{1,6})\b/i,
    /\b(PO[\-\s]?\d{4,10})\b/i,
  ]);
}

function extractRencotekHeader(pages: PageExtractedText[]): {
  poNo: string;
  poDate: string;
  supplier: string;
  nuit: string;
  buyer: string;
  currency: PoCurrency;
  project: string;
  deliveryDate: string;
} {
  const poLines = pages.flatMap((p) => p.lines);

  const poNo = extractRencotekPoNumber(poLines);

  const poDate =
    extractDateNearLabel(poLines, /(?:PURCHASE\s+ORDER[\s\S]{0,30}\bDATE|PO\s*DATE|DATA\s*(?:DA\s*)?PO|ORDER\s*DATE|ISSUE\s*DATE)\b/i) ||
    extractDateNearLabel(poLines, /\bDATE\b/i) ||
    '';

  const supplier = extractSupplierName(poLines, pages);

  // Extract VAT N.: MZ400117454 (handle OCR spaces or pipes inside digits like "MZ4001 |7454")
  let nuit = '';
  for (const line of poLines) {
    const m = line.match(/(?:VAT\s*(?:N\.?|NO\.?|N[º°]|ID)?|NUIT|NIF|P\.?IVA|TAX\s*ID)\s*[:;.\-]*\s*([A-Z0-9|\s]{6,22})/i);
    if (m?.[1]) {
      const candidate = m[1]
        .split(/\b(?:TEL|FAX|E-?MAIL|RENCOTE?K|PEMBA|PURCHASE)\b/i)[0]
        .replace(/[\s|]+/g, '')
        .trim();
      if (candidate.length >= 6 && /\d{4,}/.test(candidate)) {
        nuit = candidate;
        break;
      }
    }
  }

  let buyer = '';
  for (const line of poLines) {
    const m = line.match(/(?:BUYER|COMPRADOR|PURCHASER|PREPARED\s*BY|ISSUED\s*BY)\s*[:;.\-]\s*([A-Za-zÀ-ÿ\s.]{3,50})/i);
    if (m?.[1]) {
      buyer = m[1]
        .split(/\b(?:E-?MAIL|TECHNICIAN|EXPEDITER|CURRENCY|NUMBER|DATE)\b/i)[0]
        .trim();
      if (buyer) break;
    }
  }

  let project = '';
  for (const line of poLines) {
    const m = line.match(/(?:\bJOB\s*(?:NO\.?|N[º°])?|\bPROJECTO?|\bPROJETO|\bCOMESSA)\s*[:;.\-]\s*([A-Z0-9][A-Z0-9\-\/]{2,20})/i);
    if (m?.[1]) {
      const cleaned = m[1].trim();
      if (!/^(?:STANDARD|PACKAGE|WARRANTY)$/i.test(cleaned)) {
        project = cleaned;
        break;
      }
    }
  }

  const currency = detectCurrencyFromLines(poLines);
  const deliveryDate =
    extractDateNearLabel(poLines, /(?:DELIVERY\s*DATE|PREV\.?\s*ENTREGA|DATA\s*(?:DE\s*)?ENTREGA|ETA)\b/i) || '';

  return { poNo, poDate, supplier, nuit, buyer, currency, project, deliveryDate };
}

function isLikelyHeaderOrFooterLine(line: string): boolean {
  const u = line.toUpperCase();
  return (
    /\b(SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL|VAT\s+AMOUNT|VALOR\s+DO\s+IVA|BANK\s+DETAILS|DADOS\s+BANC[ÁA]RIOS|IBAN|SWIFT|NIB|TERMS\s+AND\s+CONDITIONS|CONDI[ÇC][ÕO]ES\s+GERAIS|AUTHORIZED\s+(?:BY|SIGNATURE)|APPROVED\s+BY|ASSINATURA|PLEASE\s+CONFIRM|INVOICE\s+TO|BILL\s+TO)\b/.test(
      u
    ) ||
    /^(?:IVA|VAT|V\.A\.T\.|IMPOSTO|PO\s*NO|PO\s*DATE|DATA\s*(?:DA\s*)?PO|SUPPLIER|VENDOR|FORNECEDOR|NUIT|NIF|BUYER|COMPRADOR|WARRANTY|JOB|PACKAGE|XML\s*CODE|PAYMENT\s*TERMS|QUOTATION\s*REFERENCE|INCOTERMS|DELIVERY\s*PLACE|TECHNICIAN|EXPEDITER|CLIENT|NOTES|OBSERVATIONS|OBSERVA[ÇC][ÕO]ES|IMPORTANT)\b/i.test(
      u
    ) ||
    /^(?:PAG\.?|PAGE|P[ÁA]GINA)\s*\d+\s*[\/|]\s*\d+/i.test(u)
  );
}

const KNOWN_UNITS = new Set([
  'UN',
  'UND',
  'UNID',
  'UNIT',
  'PC',
  'PCS',
  'PÇ',
  'PECA',
  'PEÇA',
  'PECAS',
  'PEÇAS',
  'EA',
  'SET',
  'KIT',
  'L',
  'LT',
  'LITRO',
  'LITROS',
  'KG',
  'G',
  'M',
  'MT',
  'MTS',
  'BOX',
  'CX',
  'RL',
  'ROL',
  'PAR',
  'GL',
  'BAR',
  'BALDE',
  'TAMBOR',
  'DRUM',
  'PA',
  'H',
  'HR',
  'HRS',
  'DAY',
  'DIA',
  'DIAS',
  'SERV',
  'SVC',
]);

const KNOWN_UNITS_REGEX = new RegExp(
  `(\\d[\\d.,]*|[SB][.,]?[0Oo]{2})\\s*[|!\\]}\\[\\){ijIl1]*\\s*(${[...KNOWN_UNITS].join('|')})(?:[l!}\\]|]*)?(?![A-Za-zÀ-Ÿ])`,
  'gi'
);

function normalizeOcrTableRow(line: string): string {
  // Separate OCR-glued QTY + UM tokens like "S.00EA!", "BoojEal", "S00{EA|", "1,00 iEA H" BEFORE stripping borders
  let s = String(line || '').trim();

  // Fix common OCR "BoojEal" / "so0EA" / "se0lEA" / "B.00|EA" / "S.00EA!" / "S00{EA" -> "8.00 EA" / "5.00 EA"
  s = s.replace(
    /\b([0-9SB])(?:[.,]?\s*([0Ooe]{2}))\s*[|!\]\[{ijIl1]*\s*(EA|UN|PC|PCS|LT|KG|SET)(?:[l!}\]|]*)(?![A-Za-zÀ-Ÿ])/gi,
    (_m, d1, d2, unit) => {
      const fixedD1 = d1.toUpperCase() === 'S' ? '5' : d1.toUpperCase() === 'B' ? '8' : d1;
      const fixedD2 = String(d2 || '00').replace(/[oe]/gi, '0');
      return `${fixedD1}.${fixedD2} ${unit.toUpperCase()} `;
    }
  );

  s = s
    .replace(/[|{}\[\]!;]+/g, ' ')
    .replace(/\b[iIl1](EA|UN|PC|PCS|LT|KG|SET)\b/gi, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  s = s.replace(KNOWN_UNITS_REGEX, (_full, qtyPart, unitPart) => {
    const fixedQty = String(qtyPart)
      .replace(/^S/i, '5')
      .replace(/^B/i, '8')
      .replace(/o/gi, '0');
    return `${fixedQty} ${unitPart.toUpperCase()} `;
  });

  return s.replace(/\s+/g, ' ').trim();
}

function parseRencotekPipeDetailBlock(
  detailLines: string[],
  fallbackPartNumber: string,
  fallbackDesc: string,
  headerProject: string
): {
  description: string;
  partNumber: string;
  rdaRef: string;
  assetNo: string;
  equipment: string;
  project: string;
} {
  // Join meaningful detail lines, discarding isolated 4-digit TAG/ID wrap suffixes (e.g. "1350") and OCR border junk
  const meaningfulLines: string[] = [];
  let nonPipePrefixDesc = '';

  let reachedScopeEnd = false;
  for (const raw of detailLines) {
    if (reachedScopeEnd) break;
    const clean = raw.replace(/^[|;:'`.,!\s]+|[|;:'`!\s]+$/g, '').trim();
    if (!clean) continue;
    const alnumCount = (clean.match(/[A-Za-z0-9]/g) || []).length;
    if (alnumCount < 3) continue;
    // Skip wrapped 4-digit TAG/ID suffix like "1350", "1360", "1370"
    if (/^\d{3,5}$/.test(clean.replace(/[^0-9]/g, '')) && clean.length <= 8) continue;

    // Check if this is just the wrapped second word of "PICK-UP PURCHASE"
    if (/^[+*'\s]*PURCHASE$/i.test(clean) || /^PICK[\s-]*UP$/i.test(clean)) {
      if (!nonPipePrefixDesc.toUpperCase().includes('PURCHASE')) {
        nonPipePrefixDesc = nonPipePrefixDesc ? `${nonPipePrefixDesc} PURCHASE` : clean;
      }
      continue;
    }

    meaningfulLines.push(clean);
    if (/\bPurchase\s+Scope\s*:/i.test(clean)) {
      reachedScopeEnd = true;
    }
  }

  // Merge wrapped detail lines carefully (preserving `|` separators)
  const joinedDetail = meaningfulLines
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const rdaRefs = extractRdaRefsFromText(joinedDetail);
  const rdaRef = rdaRefs[0]?.raw || '';

  let assetNo = '';
  let equipment = '';
  let description = '';
  let partNumber = '';

  // Check if RENCOTEK pipe format is present (`A00219 | RDA_PB0483 | MITSUBISHI L200 ... | FUEL FILTER - Code: 1770A338 | ...`)
  if (joinedDetail.includes('|')) {
    const rawSegs = joinedDetail
      .split('|')
      .map((s) => s.trim())
      .filter((s) => (s.match(/[A-Za-z0-9]/g) || []).length >= 2);

    const rdaSegIdx = rawSegs.findIndex((s) => extractRdaRefsFromText(s).length > 0);
    const catSegIdx = rawSegs.findIndex((s) => /^(?:Category|Purchase\s+Scope)\s*:/i.test(s));

    // Segment before RDA is typically Asset Nº (e.g. A00219, or OCR AD0219/IAQD219/EHHAG0219)
    if (rdaSegIdx > 0) {
      const segBefore = rawSegs[rdaSegIdx - 1].toUpperCase();
      const assetMatch = segBefore.match(/(A[0OQDG]{1,2}[0-9OZD]{2,5})\b/);
      if (assetMatch?.[1]) {
        assetNo = `A${assetMatch[1].slice(1).replace(/[DOQG]/g, '0').replace(/Z/g, '2')}`;
      } else {
        const candAsset = segBefore.replace(/[^A-Z0-9\-]/g, '');
        if (/^[A-Z0-9\-]{2,12}$/.test(candAsset)) {
          assetNo = candAsset;
        }
      }
    }

    // Segments between RDA and Category/end hold Equipment and Item Description + Code
    const middleStart = rdaSegIdx >= 0 ? rdaSegIdx + 1 : 0;
    const middleEnd = catSegIdx >= 0 ? catSegIdx : rawSegs.length;
    const middleSegs = rawSegs.slice(middleStart, middleEnd);

    if (middleSegs.length >= 2) {
      equipment = middleSegs[0].trim();
      const descSeg = middleSegs.slice(1).join(' | ').trim();
      const codeSplit = descSeg.split(/\s*-\s*Code\s*[:;.\-]?\s*|\bCode\s*[:;.\-]\s*/i);
      description = (codeSplit[0] || '').trim();
      if (codeSplit[1]) {
        const pnToken = codeSplit[1].trim().split(/\s+/)[0]?.replace(/[,;|]+$/, '') || '';
        if (pnToken && pnToken.length >= 2 && !/^N\/?A$/i.test(pnToken)) {
          partNumber = pnToken;
        }
      }
    } else if (middleSegs.length === 1) {
      const seg = middleSegs[0];
      const codeSplit = seg.split(/\s*-\s*Code\s*[:;.\-]?\s*|\bCode\s*[:;.\-]\s*/i);
      description = (codeSplit[0] || '').trim();
      if (codeSplit[1]) {
        const pnToken = codeSplit[1].trim().split(/\s+/)[0]?.replace(/[,;|]+$/, '') || '';
        if (pnToken && pnToken.length >= 2 && !/^N\/?A$/i.test(pnToken)) {
          partNumber = pnToken;
        }
      }
    }
  }

  // Fallback Code: extraction even if pipes were garbled by OCR
  if (!partNumber) {
    const codeMatch = joinedDetail.match(/\bCode\s*[:;.\-]\s*([A-Z0-9][A-Z0-9\-\/.]{2,24})/i);
    if (codeMatch?.[1] && !/^N\/?A$/i.test(codeMatch[1])) {
      partNumber = codeMatch[1].trim();
    }
  }

  if (!description) {
    const fallbackCombined = [fallbackDesc, nonPipePrefixDesc].filter(Boolean).join(' ').trim();
    description = joinedDetail || fallbackCombined;
  }

  if (!partNumber) {
    partNumber = fallbackPartNumber;
  }

  return {
    description: description.replace(/\s+/g, ' ').trim(),
    partNumber: partNumber.trim(),
    rdaRef,
    assetNo,
    equipment,
    project: headerProject,
  };
}

function isRencotekItemStartLine(line: string): boolean {
  const norm = normalizeOcrTableRow(line);
  if (!norm || norm.length < 10) return false;
  if (isLikelyHeaderOrFooterLine(norm)) return false;

  // Must NOT be a pipe detail line (detail lines have RDA_... / Category: / Purchase Scope:)
  if (/\b(?:Purchase\s+Scope|Category|Year:\s*\d{4}|S\/N:)\b/i.test(line)) return false;
  if (/\bRDA_(?:PB|AF|MP)/i.test(line)) return false;

  const hasDeliveryDateTail =
    /(?:\d{1,2}\/\d{1,2}\/\d{2,4}|\d{3,4}\/\d{2,4}|(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])20\d{2})\s*$/.test(
      norm
    );
  const hasUnitWord = norm
    .split(/\s+/)
    .some((w) => KNOWN_UNITS.has(w.replace(/[.,;:()]/g, '').toUpperCase()));
  const startsWithTagId = /^[I1l|]?\d{6,9}[-–]?\b/i.test(norm);
  const hasPartCol = /\b[I1l]?\d{6,8}[-–]\d{2,4}[A-Z0-9]*\b/i.test(norm);

  if (hasDeliveryDateTail && (hasUnitWord || startsWithTagId || hasPartCol)) return true;
  if (startsWithTagId && hasUnitWord) return true;
  if (hasPartCol && hasUnitWord) return true;
  return false;
}

function parseRencotekItems(
  lines: string[],
  headerDefaults: { project: string; assetNo: string; equipment: string; deliveryDate: string }
): PoExtractedItem[] {
  // Find start of table body (line after header or after WARRANTY / JOB / PACKAGE)
  let tableStartIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const u = lines[i].toUpperCase();
    if (
      (/\bTAG\b|\bPART\s*NUMBER\b|\bPARTNUMBER\b/.test(u) && /\bQTY\b|\bUNIT\s*PRICE\b|\bTOTAL\b|\bDELIVERY\b/.test(u)) ||
      (/\bWARRANTY\b/.test(u) && /\bPACKAGE\b/.test(u))
    ) {
      tableStartIdx = i + 1;
    }
  }

  // Group item blocks: each block = { mainLine, detailLines[] }
  const blocks: Array<{ mainLine: string; detailLines: string[] }> = [];
  let inTable = false;

  for (let i = tableStartIdx; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine) continue;

    if (isLikelyHeaderOrFooterLine(rawLine)) {
      if (
        inTable &&
        /\b(SUBTOTAL|SUB-TOTAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL|GRAND\s+TOTAL|TOTAL\s+GERAL|PAG\.?\s*\d+)\b/i.test(
          rawLine
        )
      ) {
        break;
      }
      continue;
    }

    if (isRencotekItemStartLine(rawLine)) {
      inTable = true;
      blocks.push({ mainLine: rawLine, detailLines: [] });
    } else if (inTable && blocks.length > 0) {
      blocks[blocks.length - 1].detailLines.push(rawLine);
    }
  }

  if (blocks.length === 0) return [];

  const items: PoExtractedItem[] = [];
  const usedLineIndices = new Set<number>();

  blocks.forEach((blk, idx) => {
    const normMain = normalizeOcrTableRow(blk.mainLine);

    // 1. Extract trailing delivery date (DD/MM/YYYY, OCR 1812/2026, or 18122026) and remove it from working string
    let rowDeliveryDate = headerDefaults.deliveryDate;
    let working = normMain;
    const dateTailMatch = working.match(/(\d{1,2}\/\d{1,2}\/\d{2,4})\s*$/);
    if (dateTailMatch?.[1]) {
      rowDeliveryDate = normalizeDateDDMMYYYY(dateTailMatch[1]) || rowDeliveryDate;
      working = working.slice(0, dateTailMatch.index).trim();
    } else {
      const brokenSlashDate = working.match(/\b(\d{2})(\d{2})\/(20\d{2})\s*$/);
      if (brokenSlashDate) {
        rowDeliveryDate = `${brokenSlashDate[1]}/${brokenSlashDate[2]}/${brokenSlashDate[3]}`;
        working = working.slice(0, brokenSlashDate.index).trim();
      } else {
        const compactDateTail = working.match(/\b(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20[2-3]\d)\s*$/);
        if (compactDateTail) {
          rowDeliveryDate = `${compactDateTail[1]}/${compactDateTail[2]}/${compactDateTail[3]}`;
          working = working.slice(0, compactDateTail.index).trim();
        }
      }
    }

    // 2. Extract TAG/ID and PART NUMBER columns from the left side so their digits don't leak into QTY/PRICE
    let colPartNumber = '';
    working = working.replace(/^[I1l]?\d{6,9}(?:[-–]\d{2,5})?[-–]?\s*/i, '').trim();

    const pnColMatch = working.match(/^([A-Z0-9]{4,14}[-–][A-Z0-9]{2,12})\b/i);
    if (pnColMatch?.[1]) {
      colPartNumber = pnColMatch[1].trim();
      working = working.slice(pnColMatch[0].length).trim();
    } else {
      const pickUpIdx = working.search(/\bPICK[\s-]*UP\b/i);
      if (pickUpIdx > 0) {
        const beforeToken = working.slice(0, pickUpIdx).trim();
        if (beforeToken && !/\s/.test(beforeToken) && beforeToken.length >= 6) {
          colPartNumber = beforeToken;
          working = working.slice(pickUpIdx).trim();
        }
      }
    }

    // 3. Split around UM (`EA`, `UN`, `PC`, etc.) to isolate [description + qty] vs [prices]
    const words = working.split(/\s+/);
    const unitWordIdx = words.findIndex((w) => KNOWN_UNITS.has(w.replace(/[.,;:()]/g, '').toUpperCase()));

    let unit = '';
    let quantity: number | null = null;
    let unitPriceExclVat: number | null = null;
    let totalExclVat: number | null = null;
    let rawUnitPrice = '';
    let rawTotal = '';
    let mainDesc = '';

    if (unitWordIdx >= 0) {
      unit = words[unitWordIdx].replace(/[.,;:()]/g, '').toUpperCase();
      const leftWords = words.slice(0, unitWordIdx);
      const rightWords = words.slice(unitWordIdx + 1);

      const qtyCandidateRaw = leftWords[leftWords.length - 1] || '';
      const qtyParsed = parseLocalizedNumber(qtyCandidateRaw);
      if (qtyParsed !== null && qtyParsed > 0) {
        quantity = qtyParsed;
        mainDesc = leftWords.slice(0, -1).join(' ').trim();
      } else {
        mainDesc = leftWords.join(' ').trim();
      }

      const priceNums = rightWords
        .map((w) => ({ raw: w, val: parseLocalizedNumber(w) }))
        .filter((x) => x.val !== null && x.val >= 0) as Array<{ raw: string; val: number }>;

      if (priceNums.length >= 2) {
        rawTotal = priceNums[priceNums.length - 1].raw;
        totalExclVat = priceNums[priceNums.length - 1].val;
        const upItem = priceNums.length >= 3 && priceNums[priceNums.length - 2].val > 100
          ? priceNums[priceNums.length - 2]
          : priceNums[0];
        rawUnitPrice = upItem.raw;
        unitPriceExclVat = upItem.val;
      } else if (priceNums.length === 1) {
        rawTotal = priceNums[0].raw;
        totalExclVat = priceNums[0].val;
      }
    } else {
      const allNums = [...working.matchAll(/\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,4})?\b/g)]
        .map((m) => ({ raw: m[0], index: m.index ?? 0, val: parseLocalizedNumber(m[0]) }))
        .filter((x) => x.val !== null && x.val > 0);

      if (allNums.length >= 3) {
        const tail = allNums.slice(-3);
        quantity = tail[0].val;
        rawUnitPrice = tail[1].raw;
        unitPriceExclVat = tail[1].val;
        rawTotal = tail[2].raw;
        totalExclVat = tail[2].val;
        mainDesc = working.slice(0, tail[0].index).trim();
      } else if (allNums.length === 2) {
        const tail = allNums.slice(-2);
        const a = tail[0].val as number;
        const b = tail[1].val as number;
        if (a >= 100 && b >= a) {
          // Likely [unitPrice, total] when QTY was missed -> infer qty
          rawUnitPrice = tail[0].raw;
          unitPriceExclVat = a;
          rawTotal = tail[1].raw;
          totalExclVat = b;
          const inferredQ = b / a;
          if (inferredQ > 0 && inferredQ <= 1000) {
            quantity = Math.abs(inferredQ - Math.round(inferredQ)) < 0.03 ? Math.round(inferredQ) : Math.round(inferredQ * 100) / 100;
          }
        } else {
          quantity = a;
          rawTotal = tail[1].raw;
          totalExclVat = b;
        }
        mainDesc = working.slice(0, tail[0].index).trim();
      } else if (allNums.length === 1) {
        rawTotal = allNums[0].raw;
        totalExclVat = allNums[0].val;
        mainDesc = working.slice(0, allNums[0].index).trim();
      } else {
        mainDesc = working;
      }
    }

    // 4. RENCOTEK arithmetic self-healing (handles OCR-dropped decimals on 2-dec QTY, 4-dec DISC. PRICE, and 2-dec TOTAL!)
    const totalHasSep = /[.,]/.test(rawTotal);
    const upHasSep = /[.,]/.test(rawUnitPrice);

    // Fix missing comma on 2-decimal TOTAL (e.g. "1136295" -> "11362.95") when DISC. PRICE was 4-decimal without comma ("22728800")
    if (
      !totalHasSep &&
      totalExclVat !== null &&
      totalExclVat >= 10000 &&
      quantity !== null &&
      quantity > 0 &&
      unitPriceExclVat !== null &&
      unitPriceExclVat > 0
    ) {
      const candTotal = totalExclVat / 100;
      const candUp = !upHasSep && unitPriceExclVat >= 10000 ? unitPriceExclVat / 10000 : unitPriceExclVat;
      if (Math.abs(quantity * candUp - candTotal) <= Math.max(5, candTotal * 0.05)) {
        totalExclVat = Math.round(candTotal * 100) / 100;
        unitPriceExclVat = Math.round((totalExclVat / quantity) * 10000) / 10000;
      }
    }

    if (quantity !== null && totalExclVat !== null && totalExclVat > 0) {
      if (unitPriceExclVat !== null && unitPriceExclVat > 0) {
        const diff = Math.abs(quantity * unitPriceExclVat - totalExclVat);
        if (diff > Math.max(2, totalExclVat * 0.05)) {
          if (
            quantity >= 100 &&
            quantity % 100 === 0 &&
            Math.abs((quantity / 100) * unitPriceExclVat - totalExclVat) <= Math.max(2, totalExclVat * 0.05)
          ) {
            quantity = quantity / 100;
          } else if (
            !upHasSep &&
            unitPriceExclVat >= 10000 &&
            Math.abs(quantity * (unitPriceExclVat / 10000) - totalExclVat) <= Math.max(2, totalExclVat * 0.05)
          ) {
            unitPriceExclVat = Math.round((unitPriceExclVat / 10000) * 10000) / 10000;
          } else if (
            quantity >= 100 &&
            quantity % 100 === 0 &&
            !upHasSep &&
            unitPriceExclVat >= 10000 &&
            Math.abs((quantity / 100) * (unitPriceExclVat / 10000) - totalExclVat) <=
              Math.max(10, totalExclVat * 0.05)
          ) {
            quantity = quantity / 100;
            unitPriceExclVat = Math.round((totalExclVat / quantity) * 10000) / 10000;
          } else if (
            /[.,]\d{4}$/.test(rawUnitPrice) &&
            quantity * unitPriceExclVat > totalExclVat * 1.8
          ) {
            totalExclVat = Math.round(quantity * unitPriceExclVat * 100) / 100;
          } else {
            unitPriceExclVat = Math.round((totalExclVat / quantity) * 10000) / 10000;
          }
        }
      } else if (quantity > 0) {
        unitPriceExclVat = Math.round((totalExclVat / quantity) * 10000) / 10000;
      }
    }

    // 5. Parse the RENCOTEK pipe-delimited detail block below the main row
    const parsedDetail = parseRencotekPipeDetailBlock(
      blk.detailLines,
      colPartNumber,
      mainDesc,
      headerDefaults.project
    );

    const lineNumber = idx + 1;
    let resolvedLineIndex = lineNumber;
    while (usedLineIndices.has(resolvedLineIndex)) {
      resolvedLineIndex += 1;
    }
    usedLineIndices.add(resolvedLineIndex);

    items.push({
      lineIndex: resolvedLineIndex,
      description: parsedDetail.description || mainDesc,
      partNumber: parsedDetail.partNumber,
      rdaRef: parsedDetail.rdaRef,
      project: parsedDetail.project || headerDefaults.project,
      assetNo: parsedDetail.assetNo || headerDefaults.assetNo,
      equipment: parsedDetail.equipment || headerDefaults.equipment,
      quantity,
      unit,
      unitPriceExclVat,
      totalExclVat,
      deliveryDate: rowDeliveryDate,
    });
  });

  return items;
}

function parseGenericPoItemsFromLines(
  lines: string[],
  headerDefaults: { project: string; assetNo: string; equipment: string; deliveryDate: string }
): PoExtractedItem[] {
  const items: PoExtractedItem[] = [];
  const usedLineIndices = new Set<number>();
  let lineCounter = 0;

  let startIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const u = lines[i].toUpperCase();
    if (
      /(?:DESCRIPTION|DESCRI[ÇC][ÃA]O|ARTIGO|MATERIAL|ITEM)/.test(u) &&
      /(?:QTY|QTD|QUANT|PRE[ÇC]O|PRICE|TOTAL|AMOUNT|VALOR)/.test(u)
    ) {
      startIdx = i + 1;
      break;
    }
  }

  for (let i = startIdx; i < lines.length; i++) {
    const rawLine = lines[i].trim();
    if (!rawLine || rawLine.length < 6) continue;
    if (isLikelyHeaderOrFooterLine(rawLine)) {
      if (/\b(GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL)\b/i.test(rawLine) && items.length > 0) {
        break;
      }
      continue;
    }

    const tokenMatches = [...rawLine.matchAll(/\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,4})?\b/g)];
    const rdaRefs = extractRdaRefsFromText(rawLine);

    const startsWithIdxMatch = rawLine.match(/^(?:0*(\d{1,3}))\s{1,}(.+)$/);
    const words = rawLine.split(/\s+/);
    const hasUnitWord = words.some((w) => KNOWN_UNITS.has(w.replace(/[.,;:()]/g, '').toUpperCase()));

    if (tokenMatches.length < 2 && rdaRefs.length === 0 && !hasUnitWord) {
      if (items.length > 0 && rawLine.length < 120 && !/[:=].*total/i.test(rawLine)) {
        const prev = items[items.length - 1];
        if (!prev.rdaRef && rdaRefs.length > 0) {
          prev.rdaRef = rdaRefs[0].raw;
        }
        const pnCont = rawLine.match(/(?:P\/N|PN|PART\s*(?:NO|N[º°]|NUMBER)|C[ÓO]D(?:IGO)?)\s*[:#\-]?\s*([A-Z0-9\-\/.]{3,})/i);
        if (!prev.partNumber && pnCont?.[1]) {
          prev.partNumber = pnCont[1].trim();
        }
      }
      continue;
    }

    const numericCandidates = tokenMatches
      .map((m) => ({
        raw: m[0],
        index: m.index ?? 0,
        val: parseLocalizedNumber(m[0]),
      }))
      .filter((x) => x.val !== null);

    if (numericCandidates.length < 2 && !startsWithIdxMatch) continue;
    const nonDateNums = numericCandidates.filter((c) => {
      const around = rawLine.slice(Math.max(0, c.index - 2), c.index + c.raw.length + 2);
      if (/\d[\/]\d/.test(around)) return false;
      if (startsWithIdxMatch && c.index === 0 && c.val !== null && c.val <= 500) return false;
      if (rdaRefs.some((r) => rawLine.toUpperCase().includes(r.raw.toUpperCase()) && c.raw === String(r.numberInt))) {
        const before = rawLine.slice(Math.max(0, c.index - 4), c.index).toUpperCase();
        if (/(?:PB|AF|MP|RDA)/.test(before)) return false;
      }
      return true;
    });

    if (nonDateNums.length === 0) continue;

    let working = startsWithIdxMatch ? startsWithIdxMatch[2].trim() : rawLine;

    let partNumber = '';
    const pnMatch = working.match(
      /(?:P\/N|PN|PART\s*(?:NO|N[º°]|NUMBER)|REF\.?|C[ÓO]D(?:IGO)?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,24})/i
    );
    if (pnMatch?.[1]) {
      partNumber = pnMatch[1].trim();
    } else {
      const standaloneCode = words.find((w) => {
        const clean = w.replace(/[,;:()]/g, '');
        if (!/^(?=.*[A-Z])(?=.*\d)[A-Z0-9]+[-/][A-Z0-9]+$/i.test(clean)) return false;
        if (/^(?:PO|RDA|JOB)[-_]/i.test(clean)) return false;
        if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(clean)) return false;
        return clean.length >= 4 && clean.length <= 22;
      });
      if (standaloneCode) {
        partNumber = standaloneCode.replace(/[,;:()]/g, '');
      }
    }

    let unit = '';
    for (const w of words) {
      const cleaned = w.replace(/[.,;:()]/g, '').toUpperCase();
      if (KNOWN_UNITS.has(cleaned)) {
        unit = cleaned;
        break;
      }
    }

    let quantity: number | null = null;
    let unitPriceExclVat: number | null = null;
    let totalExclVat: number | null = null;

    const tailNums = nonDateNums.slice(-3).map((x) => x.val as number);
    if (tailNums.length === 3) {
      const [q, u, tot] = tailNums;
      quantity = q;
      unitPriceExclVat = u;
      totalExclVat = tot;
    } else if (tailNums.length === 2) {
      const [a, b] = tailNums;
      if (a > 0 && a <= 100000 && b >= a) {
        quantity = a;
        totalExclVat = b;
        unitPriceExclVat = Math.round((b / a) * 10000) / 10000;
      } else {
        unitPriceExclVat = a;
        totalExclVat = b;
      }
    } else if (tailNums.length === 1) {
      totalExclVat = tailNums[0];
    }

    let description = working
      .replace(/\b(?:MZN|EUR|USD|MTN|MT)\b/gi, ' ')
      .replace(/\s{2,}.*$/, '')
      .trim();
    if (!description || description.length < 3) {
      description = working.split(/\s+\d+(?:[.,]\d+)?\s+(?:UN|PC|PCS|LT|KG|SET|EA)\b/i)[0].trim() || working;
    }

    lineCounter += 1;
    const rawLineNum = startsWithIdxMatch ? Number(startsWithIdxMatch[1]) : 0;
    let resolvedLineIndex =
      rawLineNum > 0 && !usedLineIndices.has(rawLineNum) ? rawLineNum : lineCounter;
    while (usedLineIndices.has(resolvedLineIndex)) {
      resolvedLineIndex += 1;
    }
    usedLineIndices.add(resolvedLineIndex);

    items.push({
      lineIndex: resolvedLineIndex,
      description,
      partNumber,
      rdaRef: rdaRefs[0]?.raw || '',
      project: headerDefaults.project,
      assetNo: headerDefaults.assetNo,
      equipment: headerDefaults.equipment,
      quantity,
      unit,
      unitPriceExclVat,
      totalExclVat,
      deliveryDate: headerDefaults.deliveryDate,
    });
  }

  return items;
}

function parsePoItemsFromLines(
  lines: string[],
  headerDefaults: { project: string; assetNo: string; equipment: string; deliveryDate: string }
): PoExtractedItem[] {
  const rencotekItems = parseRencotekItems(lines, headerDefaults);
  if (rencotekItems.length > 0) return rencotekItems;
  return parseGenericPoItemsFromLines(lines, headerDefaults);
}

function parsePoItemsFromPages(
  pages: PageExtractedText[],
  headerDefaults: { project: string; assetNo: string; equipment: string; deliveryDate: string }
): PoExtractedItem[] {
  const combined: PoExtractedItem[] = [];
  for (const page of pages) {
    const pageItems = parsePoItemsFromLines(page.lines, headerDefaults);
    for (const item of pageItems) {
      combined.push({
        ...item,
        lineIndex: combined.length + 1,
      });
    }
  }
  return combined;
}

export async function extractPoFromPdfLocally(params: {
  pdfBuffer: Buffer;
  fileName: string;
  signal?: AbortSignal;
}): Promise<LocalPdfExtractionResult> {
  const pages = await extractTextPerPage(params.pdfBuffer, params.signal);

  // Strictly isolate RENCOTEK PO page(s) and IGNORE all other pages (Terms & Conditions, Quotations, RDAs, etc.)
  const rawRencotekPoPages = pages.filter((p) => scoreRencotekPoPage(p.rawText).isRencotekPo);
  const tableRencotekPages = rawRencotekPoPages.filter((p) => scoreRencotekPoPage(p.rawText).hasItemsTable);
  const rencotekPoPages = tableRencotekPages.length > 0 ? tableRencotekPages : rawRencotekPoPages;
  const genericPoPages =
    rencotekPoPages.length > 0
      ? rencotekPoPages
      : pages.filter((p) => classifyPage(p.rawText).isPo);

  // If no explicit PO page was detected, reject legal T&C / Quotation / RDA pages and require at least header or items table signals
  const selectedPoPages =
    genericPoPages.length > 0
      ? genericPoPages
      : pages.filter((p) => {
          const cls = classifyPage(p.rawText);
          const sig = scoreRencotekPoPage(p.rawText);
          return !cls.isQuotation && !cls.isRda && sig.score >= 2 && (sig.hasPoHeaderBlock || sig.hasItemsTable);
        });

  const ignoredCount = Math.max(0, pages.length - selectedPoPages.length);

  const usedOcr = selectedPoPages.some((p) => p.source === 'OCR');
  const usedText = selectedPoPages.some((p) => p.source === 'TEXT');
  const extractionMode: 'LOCAL_TEXT' | 'LOCAL_OCR' | 'LOCAL_HYBRID' =
    usedOcr && usedText ? 'LOCAL_HYBRID' : usedOcr ? 'LOCAL_OCR' : 'LOCAL_TEXT';

  const poLines = selectedPoPages.flatMap((p) => p.lines);
  const focusNote =
    ignoredCount > 0
      ? `[Leitura focada apenas na PO (Pág. ${selectedPoPages.map((p) => p.pageNumber).join(', ') || 'nenhuma'}) — ${ignoredCount} página(s) ignorada(s)]\n\n`
      : '';
  const focusedText =
    focusNote +
    selectedPoPages
      .map((p) => `--- Página ${p.pageNumber} (${p.source}) ---\n${p.rawText}`)
      .join('\n\n');

  const hdr = extractRencotekHeader(selectedPoPages);
  let poNo = hdr.poNo;
  if (!poNo && selectedPoPages.length > 0) {
    const fnameMatch = params.fileName.match(/(PO[\-_]?\d{3,12}(?:[\-_]\d{1,6})?)/i);
    if (fnameMatch?.[1]) poNo = fnameMatch[1].toUpperCase();
  }

  const items = parsePoItemsFromPages(selectedPoPages, {
    project: hdr.project,
    assetNo: '',
    equipment: '',
    deliveryDate: hdr.deliveryDate,
  });

  // Derive RDA, Asset, Equipment, and Delivery Date STRICTLY from parsed material items (never from page-level noise/addresses)
  const itemRdaRefs = items
    .map((it) => it.rdaRef)
    .filter(Boolean)
    .flatMap((raw) => extractRdaRefsFromText(raw));
  const rdaNo = itemRdaRefs[0]?.canonical || '';

  const assetNo = items.find((it) => it.assetNo)?.assetNo || '';
  const equipment = items.find((it) => it.equipment)?.equipment || '';
  const deliveryDate = hdr.deliveryDate || items.find((it) => it.deliveryDate)?.deliveryDate || '';

  const subRes = extractLabeledAmount(
    poLines,
    /\b(?:SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL\.?\s*VAT|NET\s+AMOUNT|NET\s+TOTAL|IMPONIBILE|VALOR\s+L[ÍI]QUIDO|TOTAL\s+P\.?\s*O\.?\s*(?:AMOUNT|AMQUNT|VALUE))\b/i
  );
  const vatRes = extractLabeledAmount(
    poLines,
    /^(?!.*\b(?:SUBTOTAL|SUB-TOTAL|EXCL\.?|SEM\s+IVA|INCL\.?|COM\s+IVA|NUIT|VAT\s*N\.?|ID)\b).*\b(?:IVA|VAT|V\.A\.T\.|IMPOSTO)\b/i
  );
  const totInclRes = extractLabeledAmount(
    poLines,
    /\b(?:TOTAL\s+COM\s+IVA|TOTAL\s+INCL\.?\s*VAT|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+A\s+PAGAR|AMOUNT\s+DUE)\b/i
  );

  let subtotalExclVat = subRes.amount;
  if (subtotalExclVat === null && items.length > 0) {
    const sum = items.reduce((acc, it) => acc + (Number(it.totalExclVat) || 0), 0);
    if (sum > 0) subtotalExclVat = Math.round(sum * 100) / 100;
  }

  const vatAmount = vatRes.amount;
  const vatRate = vatRes.rate;
  let totalInclVat = totInclRes.amount;

  if (totalInclVat === null && subtotalExclVat !== null && vatAmount !== null) {
    totalInclVat = Math.round((subtotalExclVat + vatAmount) * 100) / 100;
  } else if (subtotalExclVat === null && totalInclVat !== null && vatAmount !== null) {
    subtotalExclVat = Math.round((totalInclVat - vatAmount) * 100) / 100;
  }

  const finalItems: PoExtractedItem[] =
    items.length > 0
      ? items
      : [
          {
            lineIndex: 1,
            description: '',
            partNumber: '',
            rdaRef: rdaNo,
            project: hdr.project,
            assetNo,
            equipment,
            quantity: null,
            unit: '',
            unitPriceExclVat: null,
            totalExclVat: subtotalExclVat,
            deliveryDate,
          },
        ];

  return {
    header: {
      poNo,
      poDate: hdr.poDate,
      supplier: hdr.supplier,
      nuit: hdr.nuit,
      buyer: hdr.buyer,
      currency: hdr.currency,
      project: hdr.project,
      rdaNo,
      assetNo,
      equipment,
      deliveryDate,
      subtotalExclVat,
      vatAmount,
      vatRate,
      totalInclVat,
      documentsDetected: {
        hasPo: selectedPoPages.length > 0,
        hasQuotation: false,
        hasRdaForm: Boolean(rdaNo),
        pageCount: selectedPoPages.length,
      },
    },
    items: finalItems,
    documentDivergences: [],
    extractionMode,
    rawTextPreview: focusedText.slice(0, 24000),
  };
}
