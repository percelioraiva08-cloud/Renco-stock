import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { promisify } from 'util';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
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

const MAX_PAGES_TO_PROCESS = 25;
const MAX_OCR_PAGES = 10;
const OCR_WAVE_1_LIMIT = 4;
const PDFJS_PAGE_BATCH_SIZE = 6;
const OCR_IDLE_TERMINATE_MS = 5 * 60 * 1000;
const TESSDATA_CACHE_DIR = path.join(process.cwd(), 'data', 'tessdata');

type TesseractScheduler = Awaited<ReturnType<typeof import('tesseract.js')['createScheduler']>>;
let sharedSchedulerPromise: Promise<TesseractScheduler> | null = null;
let ocrIdleTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleOcrIdleCleanup(): void {
  if (ocrIdleTimer) clearTimeout(ocrIdleTimer);
  ocrIdleTimer = setTimeout(() => {
    ocrIdleTimer = null;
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

async function getWarmOcrScheduler(): Promise<TesseractScheduler> {
  if (sharedSchedulerPromise) {
    scheduleOcrIdleCleanup();
    return sharedSchedulerPromise;
  }

  sharedSchedulerPromise = (async () => {
    try {
      fs.mkdirSync(TESSDATA_CACHE_DIR, { recursive: true });
    } catch {}

    const { createScheduler } = await import('tesseract.js');
    const scheduler = createScheduler();
    const workerCount = Math.min(2, Math.max(1, (os.cpus()?.length || 2) - 1));

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        const w = await createWorker(['eng', 'por'], 1, {
          cachePath: TESSDATA_CACHE_DIR,
        });
        scheduler.addWorker(w);
      })
    );

    scheduleOcrIdleCleanup();
    return scheduler;
  })().catch((err) => {
    sharedSchedulerPromise = null;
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
  batchTag: string
): Promise<Map<number, string>> {
  const renderedMap = new Map<number, string>();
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
        '-r145',
        `-dNumRenderingThreads=${cpuThreads}`,
        '-dGraphicsAlphaBits=1',
        '-dTextAlphaBits=1',
        `-dFirstPage=${firstPage}`,
        `-dLastPage=${lastPage}`,
        `-sOutputFile=${outPattern}`,
        pdfPath,
      ],
      { timeout: 35000 }
    );

    const count = lastPage - firstPage + 1;
    for (let idx = 1; idx <= count; idx++) {
      const actualPage = firstPage + (idx - 1);
      const pngPath = path.join(tmpDir, `${batchTag}_${String(idx).padStart(4, '0')}.png`);
      if (fs.existsSync(pngPath)) {
        renderedMap.set(actualPage, pngPath);
      }
    }
  } catch (err) {
    console.warn(`[PO Local OCR] Ghostscript batch pages ${firstPage}-${lastPage} warn:`, err);
  }
  return renderedMap;
}

async function runOcrBatchOnPages(
  tmpPdf: string,
  tmpDir: string,
  targetPages: number[],
  scheduler: TesseractScheduler,
  pages: PageExtractedText[],
  waveTag: string
): Promise<void> {
  if (targetPages.length === 0) return;

  const ranges = groupContiguousPages(targetPages);
  const renderedPages = new Map<number, string>();

  // Render contiguous page blocks in a single Ghostscript call each
  await Promise.all(
    ranges.map(async (r, rIdx) => {
      const blockMap = await renderContiguousRangeWithGhostscript(
        tmpPdf,
        r.start,
        r.end,
        tmpDir,
        `${waveTag}_r${rIdx}`
      );
      for (const [pg, pPath] of blockMap.entries()) {
        renderedPages.set(pg, pPath);
      }
    })
  );

  // Run Tesseract OCR across all rendered pages in parallel via warm scheduler
  await Promise.all(
    targetPages.map(async (pageNo) => {
      const pngPath = renderedPages.get(pageNo);
      if (!pngPath) return;

      try {
        const pngBuffer = await fs.promises.readFile(pngPath);
        const res = await scheduler.addJob('recognize', pngBuffer);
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

function shouldSkipRemainingOcrWave(pages: PageExtractedText[], processedUpToPage: number): boolean {
  const checkedPages = pages.filter((p) => p.pageNumber <= processedUpToPage && p.rawText.trim().length > 0);
  if (checkedPages.length === 0) return false;

  const poPages = checkedPages.filter((p) => classifyPage(p.rawText).isPo);
  if (poPages.length === 0) return false;

  const poText = poPages.map((p) => p.rawText).join('\n');
  const hasTotals = /\b(SUBTOTAL|SUB-TOTAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL)\b/i.test(
    poText
  );
  const hasPoNum = /\b(PO[\-_\/]?\d{3,10}|PURCHASE\s+ORDER|ORDEM\s+DE\s+COMPRA)\b/i.test(poText);
  const poLines = poPages.flatMap((p) => p.lines);
  const items = parsePoItemsFromLines(poLines, {
    project: '',
    assetNo: '',
    equipment: '',
    deliveryDate: '',
  });

  // If we already captured PO number, line items, and totals within the first wave,
  // trailing pages (typically Terms & Conditions / certificates) do not need heavy OCR.
  return hasPoNum && items.length > 0 && hasTotals;
}

async function extractTextPerPage(pdfBuffer: Buffer): Promise<PageExtractedText[]> {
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
  const totalPages = Math.min(pdf.numPages || 1, MAX_PAGES_TO_PROCESS);

  const pages: PageExtractedText[] = new Array(totalPages);
  const ocrNeededPages: number[] = [];

  for (let start = 1; start <= totalPages; start += PDFJS_PAGE_BATCH_SIZE) {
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

  ocrNeededPages.sort((a, b) => a - b);

  // Local OCR fallback for scanned / image pages (Single-pass Ghostscript pnggray + Warm Parallel Tesseract Pool)
  if (ocrNeededPages.length > 0) {
    const cappedOcrPages = ocrNeededPages.slice(0, MAX_OCR_PAGES);
    const wave1Pages = cappedOcrPages.slice(0, OCR_WAVE_1_LIMIT);
    const wave2Pages = cappedOcrPages.slice(OCR_WAVE_1_LIMIT);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'renco_po_ocr_'));
    const tmpPdf = path.join(tmpDir, 'input.pdf');
    try {
      const [, scheduler] = await Promise.all([
        fs.promises.writeFile(tmpPdf, pdfBuffer),
        getWarmOcrScheduler(),
      ]);

      await runOcrBatchOnPages(tmpPdf, tmpDir, wave1Pages, scheduler, pages, 'w1');

      if (wave2Pages.length > 0) {
        const lastWave1Page = wave1Pages[wave1Pages.length - 1] || 0;
        if (!shouldSkipRemainingOcrWave(pages, lastWave1Page)) {
          await runOcrBatchOnPages(tmpPdf, tmpDir, wave2Pages, scheduler, pages, 'w2');
        }
      }
    } catch (err) {
      console.warn('[PO Local OCR] Fallback warning:', err);
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }

  return pages.filter(Boolean);
}

function classifyPage(text: string): { isPo: boolean; isQuotation: boolean; isRda: boolean } {
  const u = text.toUpperCase();
  const isPo =
    /\b(PURCHASE\s+ORDER|ORDEM\s+DE\s+COMPRA|PEDIDO\s+DE\s+COMPRA|PO\s*(?:N[º°O.]|#|:)|ORDINE\s+DI\s+ACQUISTO)\b/.test(
      u
    );
  const isQuotation =
    /\b(QUOTATION|PROFORMA|PRO-FORMA|COTA[ÇC][ÃA]O|OR[ÇC]AMENTO|PREVENTIVO)\b/.test(u);
  const isRda =
    /\b(REQUISI[ÇC][ÃA]O\s+DE\s+ARTIGO|PURCHASE\s+REQUISITION|FORMUL[ÁA]RIO\s+RDA|SOLICITA[ÇC][ÃA]O\s+DE\s+COMPRA)\b/.test(
      u
    );
  return { isPo, isQuotation, isRda };
}

function extractFirstMatch(lines: string[], patterns: RegExp[]): string {
  for (const line of lines) {
    for (const re of patterns) {
      const m = line.match(re);
      if (m && m[1]) {
        const val = m[1].trim().replace(/^[:\-#\s]+|[,;\s]+$/g, '');
        if (val) return val;
      }
    }
  }
  return '';
}

function extractDateNearLabel(lines: string[], labelRe: RegExp): string {
  for (let i = 0; i < lines.length; i++) {
    if (!labelRe.test(lines[i])) continue;
    const windowText = `${lines[i]} ${lines[i + 1] || ''}`;
    const dateMatch = windowText.match(
      /(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}|\d{4}[\/.\-]\d{1,2}[\/.\-]\d{1,2}|\d{1,2}\s+(?:JAN|FEB|FEV|MAR|APR|ABR|MAY|MAI|JUN|JUL|AUG|AGO|SEP|SET|OCT|OUT|NOV|DEC|DEZ)[A-Z]*[\s,\-]+\d{2,4})/i
    );
    if (dateMatch && dateMatch[1]) {
      const norm = normalizeDateDDMMYYYY(dateMatch[1]);
      if (norm) return norm;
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

    // Look for numeric money tokens on this line (take the rightmost monetary value)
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
  const joined = lines.join(' ').toUpperCase();
  const hasMzn = /\b(MZN|MT|MTN|METICAIS|METICAL)\b/.test(joined);
  const hasEur = /\b(EUR|EURO|EUROS)\b|€/.test(joined);
  if (hasMzn && !hasEur) return 'MZN';
  if (hasEur && !hasMzn) return 'EUR';
  if (hasMzn && hasEur) {
    // Count occurrences on PO lines
    const mznCount = (joined.match(/\b(MZN|MTN|METICAIS)\b/g) || []).length;
    const eurCount = (joined.match(/\b(EUR|EURO|EUROS)\b|€/g) || []).length;
    return eurCount > mznCount ? 'EUR' : 'MZN';
  }
  return '';
}

function extractSupplierName(lines: string[]): string {
  const labeled = extractFirstMatch(lines, [
    /(?:SUPPLIER|VENDOR|FORNECEDOR|FORNITORE|EMITENTE|ISSUER)\s*(?:NAME|NOME)?\s*[:\-]\s*(.+)$/i,
  ]);
  if (labeled && labeled.length >= 2) {
    return labeled.split(/\s{2,}|\bNUIT\b|\bNIF\b|\bVAT\b/i)[0].trim();
  }

  for (let i = 0; i < lines.length; i++) {
    if (/^(?:SUPPLIER|VENDOR|FORNECEDOR|FORNITORE|TO|DE|FROM)\s*[:\-]?\s*$/i.test(lines[i]) && lines[i + 1]) {
      const next = lines[i + 1].trim();
      if (next && !/^(?:RENCO|NUIT|NIF|DATA|DATE|PO\b)/i.test(next)) {
        return next;
      }
    }
  }

  // Fallback: look for legal company suffix not equal to RENCO
  for (const line of lines.slice(0, 35)) {
    if (
      /\b(LDA|LIMITADA|S\.A\.?|S\.R\.L\.?|S\.P\.A\.?|UNIPESSOAL|LTDA|INC|CORP|GMBH)\b/i.test(line) &&
      !/\bRENCO\b/i.test(line)
    ) {
      return line.split(/\s{2,}|\bNUIT\b|\bVAT\b/i)[0].trim();
    }
  }

  return '';
}

function isLikelyHeaderOrFooterLine(line: string): boolean {
  const u = line.toUpperCase();
  return (
    /\b(SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+COM\s+IVA|TOTAL\s+INCL|VAT\s+AMOUNT|VALOR\s+DO\s+IVA|BANK\s+DETAILS|DADOS\s+BANC[ÁA]RIOS|IBAN|SWIFT|NIB|TERMS\s+AND\s+CONDITIONS|CONDI[ÇC][ÕO]ES\s+GERAIS|PAGE\s+\d+\s+OF|P[ÁA]GINA\s+\d+)\b/.test(
      u
    ) ||
    /^(?:IVA|VAT|V\.A\.T\.|IMPOSTO|PO\s*NO|PO\s*DATE|DATA\s*(?:DA\s*)?PO|SUPPLIER|VENDOR|FORNECEDOR|NUIT|NIF|BUYER|COMPRADOR|PROJECT|JOB|ASSET|EQUIPMENT|EQUIPAMENTO|DELIVERY\s*DATE|CURRENCY|MOEDA)\b/i.test(
      u
    ) ||
    /^(?:ITEM|LN|LINE|POS|NO\.?|#)\s+.*(?:DESCRIPTION|DESCRI[ÇC][ÃA]O|MATERIAL).*(?:QTY|QTD|QUANTITY|PRICE|PRE[ÇC]O|TOTAL)/i.test(
      u
    )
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

function parsePoItemsFromLines(
  lines: string[],
  headerDefaults: { project: string; assetNo: string; equipment: string; deliveryDate: string }
): PoExtractedItem[] {
  const items: PoExtractedItem[] = [];
  let lineCounter = 0;

  // Locate where table body starts if an explicit header exists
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

    // Extract money/number tokens in this line
    // Look for pattern with >= 2 numeric values (e.g. qty + unit/total price, or qty + unitPrice + total)
    const tokenMatches = [...rawLine.matchAll(/\b\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,4})?\b/g)];
    const rdaRefs = extractRdaRefsFromText(rawLine);

    // Check if line looks like an item row:
    // Case A: Starts with line number (1, 01, 10, 0010) and has numbers or unit
    const startsWithIdxMatch = rawLine.match(/^(?:0*(\d{1,3}))\s{1,}(.+)$/);
    // Case B: Has unit token + price numbers, or has explicit RDA ref
    const words = rawLine.split(/\s+/);
    const hasUnitWord = words.some((w) => KNOWN_UNITS.has(w.replace(/[.,;:()]/g, '').toUpperCase()));

    if (tokenMatches.length < 2 && rdaRefs.length === 0 && !hasUnitWord) {
      // Check if this is a continuation line for previous item (e.g. carrying RDA_PB0504 or Part Number)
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

    // Must have at least 2 numeric values OR (1 numeric value + RDA ref) to be treated as item row
    const numericCandidates = tokenMatches
      .map((m) => ({
        raw: m[0],
        index: m.index ?? 0,
        val: parseLocalizedNumber(m[0]),
      }))
      .filter((x) => x.val !== null);

    if (numericCandidates.length < 2 && !startsWithIdxMatch) continue;
    // Skip dates mistaken as numbers (e.g., 15/04/2026)
    const nonDateNums = numericCandidates.filter((c) => {
      const around = rawLine.slice(Math.max(0, c.index - 2), c.index + c.raw.length + 2);
      if (/\d[\/]\d/.test(around)) return false;
      // Ignore leading index number from numericCandidates if startsWithIdxMatch
      if (startsWithIdxMatch && c.index === 0 && c.val !== null && c.val <= 500) return false;
      // Ignore numbers inside RDA_PB0504
      if (rdaRefs.some((r) => rawLine.toUpperCase().includes(r.raw.toUpperCase()) && c.raw === String(r.numberInt))) {
        const before = rawLine.slice(Math.max(0, c.index - 4), c.index).toUpperCase();
        if (/(?:PB|AF|MP|RDA)/.test(before)) return false;
      }
      return true;
    });

    if (nonDateNums.length === 0) continue;

    // Extract description part (text before the qty/price tail or after leading line number)
    let working = startsWithIdxMatch ? startsWithIdxMatch[2].trim() : rawLine;

    // Extract explicit Part Number, or standalone hyphenated P/N code (excluding RDA / PO / date tokens)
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

    // Extract unit
    let unit = '';
    for (const w of words) {
      const cleaned = w.replace(/[.,;:()]/g, '').toUpperCase();
      if (KNOWN_UNITS.has(cleaned)) {
        unit = cleaned;
        break;
      }
    }

    // Heuristic on trailing numbers: [qty, unitPrice, total] OR [qty, total]
    let quantity: number | null = null;
    let unitPriceExclVat: number | null = null;
    let totalExclVat: number | null = null;

    const tailNums = nonDateNums.slice(-3).map((x) => x.val as number);
    if (tailNums.length === 3) {
      const [q, u, tot] = tailNums;
      if (q > 0 && u >= 0 && Math.abs(q * u - tot) <= Math.max(0.5, tot * 0.03)) {
        quantity = q;
        unitPriceExclVat = u;
        totalExclVat = tot;
      } else {
        quantity = q;
        unitPriceExclVat = u;
        totalExclVat = tot;
      }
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

    // Clean description by trimming trailing currency + numbers + unit column
    let description = working
      .replace(/\b(?:MZN|EUR|USD|MTN|MT)\b/gi, ' ')
      .replace(/\s{2,}.*$/, '')
      .trim();
    if (!description || description.length < 3) {
      description = working.split(/\s+\d+(?:[.,]\d+)?\s+(?:UN|PC|PCS|LT|KG|SET|EA)\b/i)[0].trim() || working;
    }

    lineCounter += 1;
    items.push({
      lineIndex: startsWithIdxMatch ? Number(startsWithIdxMatch[1]) || lineCounter : lineCounter,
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

export async function extractPoFromPdfLocally(params: {
  pdfBuffer: Buffer;
  fileName: string;
}): Promise<LocalPdfExtractionResult> {
  const pages = await extractTextPerPage(params.pdfBuffer);
  const allLines = pages.flatMap((p) => p.lines);
  const fullText = pages.map((p) => `--- Página ${p.pageNumber} (${p.source}) ---\n${p.rawText}`).join('\n\n');

  const usedOcr = pages.some((p) => p.source === 'OCR');
  const usedText = pages.some((p) => p.source === 'TEXT');
  const extractionMode: 'LOCAL_TEXT' | 'LOCAL_OCR' | 'LOCAL_HYBRID' =
    usedOcr && usedText ? 'LOCAL_HYBRID' : usedOcr ? 'LOCAL_OCR' : 'LOCAL_TEXT';

  let hasPo = false;
  let hasQuotation = false;
  let hasRdaForm = false;
  const poLines: string[] = [];
  const quotLines: string[] = [];
  const rdaFormLines: string[] = [];

  for (const p of pages) {
    const cls = classifyPage(p.rawText);
    if (cls.isPo) {
      hasPo = true;
      poLines.push(...p.lines);
    }
    if (cls.isQuotation) {
      hasQuotation = true;
      quotLines.push(...p.lines);
    }
    if (cls.isRda) {
      hasRdaForm = true;
      rdaFormLines.push(...p.lines);
    }
  }

  const primaryLines = poLines.length > 0 ? poLines : allLines;

  let poNo = extractFirstMatch(primaryLines, [
    /(?:PURCHASE\s+ORDER\s*(?:NO\.?|N[º°]|NUMBER|#)?|ORDEM\s+DE\s+COMPRA\s*(?:N[º°]|NO\.?)?|P\.?O\.?\s*(?:NO\.?|N[º°]|NUMBER|#)|N[º°]\s*PO)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,30})/i,
    /\b(PO[\-_\/]\d{2,4}[\-_\/]\d{1,6})\b/i,
    /\b(PO[\-\s]?\d{4,10})\b/i,
  ]);

  if (!poNo) {
    const fnameMatch = params.fileName.match(/(PO[\-_]?\d{3,12}(?:[\-_]\d{1,6})?)/i);
    if (fnameMatch?.[1]) poNo = fnameMatch[1].toUpperCase();
  }

  const poDate =
    extractDateNearLabel(primaryLines, /(?:PO\s*DATE|DATA\s*(?:DA\s*)?PO|ORDER\s*DATE|ISSUE\s*DATE|DATA\s*EMISS[ÃA]O|DATE)\b/i) ||
    '';

  const deliveryDate =
    extractDateNearLabel(primaryLines, /(?:DELIVERY\s*DATE|PREV\.?\s*ENTREGA|DATA\s*(?:DE\s*)?ENTREGA|ETA|EXPECTED\s*DELIVERY)\b/i) ||
    '';

  const supplier = extractSupplierName(primaryLines);

  const nuit = extractFirstMatch(primaryLines, [
    /(?:NUIT|NIF|VAT\s*(?:NO\.?|N[º°]|ID)?|P\.?IVA|TAX\s*ID)\s*[:\-]?\s*([A-Z0-9\-\/]{6,20})/i,
  ]);

  const buyer = extractFirstMatch(primaryLines, [
    /(?:BUYER|COMPRADOR|PURCHASER|PREPARED\s*BY|ISSUED\s*BY|ATTN|ATTENTION)\s*[:\-]\s*([A-Za-zÀ-ÿ\s.]{3,45})/i,
  ]);

  const project = extractFirstMatch(primaryLines, [
    /(?:JOB\s*(?:NO\.?|N[º°])?|PROJECTO?|PROJETO|COMESSA|COMMESSA|COST\s*CENTER|C\.C\.?)\s*[:\-]?\s*([A-Z0-9\-\/]{3,20})/i,
  ]);

  const assetNo = extractFirstMatch(allLines, [
    /(?:ASSET\s*(?:NO\.?|N[º°])?|FLEET\s*(?:NO\.?|N[º°])?|MATR[ÍI]CULA)\s*[:\-]?\s*([A-Z0-9\-\/]{2,20})/i,
  ]);

  const equipment = extractFirstMatch(allLines, [
    /(?:EQUIPMENT|EQUIPAMENTO|MACHINE|M[ÁA]QUINA|MODELO?)\s*[:\-]\s*(.{3,50})/i,
  ]);

  const allRdaRefs = extractRdaRefsFromText(allLines.join(' '));
  const rdaNo = allRdaRefs[0]?.canonical || '';

  const currency = detectCurrencyFromLines(primaryLines);

  const subRes = extractLabeledAmount(
    primaryLines,
    /\b(?:SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL\.?\s*VAT|NET\s+AMOUNT|NET\s+TOTAL|IMPONIBILE|VALOR\s+L[ÍI]QUIDO)\b/i
  );
  const vatRes = extractLabeledAmount(
    primaryLines,
    /^(?!.*\b(?:SUBTOTAL|SUB-TOTAL|EXCL\.?|SEM\s+IVA|INCL\.?|COM\s+IVA|NUIT|ID)\b).*\b(?:IVA|VAT|V\.A\.T\.|IMPOSTO)\b/i
  );
  const totInclRes = extractLabeledAmount(
    primaryLines,
    /\b(?:TOTAL\s+COM\s+IVA|TOTAL\s+INCL\.?\s*VAT|GRAND\s+TOTAL|TOTAL\s+GERAL|TOTAL\s+A\s+PAGAR|AMOUNT\s+DUE)\b/i
  );

  const items = parsePoItemsFromLines(primaryLines, {
    project,
    assetNo,
    equipment,
    deliveryDate,
  });

  // Compute missing subtotal from items if items exist
  let subtotalExclVat = subRes.amount;
  if (subtotalExclVat === null && items.length > 0) {
    const sum = items.reduce((acc, it) => acc + (Number(it.totalExclVat) || 0), 0);
    if (sum > 0) subtotalExclVat = Math.round(sum * 100) / 100;
  }

  let vatAmount = vatRes.amount;
  let vatRate = vatRes.rate;
  let totalInclVat = totInclRes.amount;

  if (totalInclVat === null && subtotalExclVat !== null && vatAmount !== null) {
    totalInclVat = Math.round((subtotalExclVat + vatAmount) * 100) / 100;
  } else if (subtotalExclVat === null && totalInclVat !== null && vatAmount !== null) {
    subtotalExclVat = Math.round((totalInclVat - vatAmount) * 100) / 100;
  }

  const documentDivergences: PoDocumentDivergence[] = [];
  if (hasPo && hasQuotation && quotLines.length > 0) {
    const quotCurrency = detectCurrencyFromLines(quotLines);
    if (currency && quotCurrency && currency !== quotCurrency) {
      documentDivergences.push({
        severity: 'HIGH',
        source: 'PDF_DOCS',
        field: 'Moeda (PO vs Cotação)',
        poValue: currency,
        quotationValue: quotCurrency,
        message: `Moeda na PO (${currency}) difere da Cotação (${quotCurrency}).`,
      });
    }
    const quotSub = extractLabeledAmount(
      quotLines,
      /\b(?:SUBTOTAL|SUB-TOTAL|TOTAL\s+SEM\s+IVA|TOTAL\s+EXCL\.?\s*VAT|NET\s+TOTAL)\b/i
    ).amount;
    if (
      subtotalExclVat !== null &&
      quotSub !== null &&
      Math.abs(subtotalExclVat - quotSub) > 0.05
    ) {
      documentDivergences.push({
        severity: 'MEDIUM',
        source: 'PDF_DOCS',
        field: 'Total sem IVA (PO vs Cotação)',
        poValue: String(subtotalExclVat),
        quotationValue: String(quotSub),
        message: `Subtotal sem IVA na PO (${subtotalExclVat}) difere da Cotação (${quotSub}).`,
      });
    }
  }

  // Ensure at least 1 empty editable line if OCR/parser could not isolate line items cleanly
  const finalItems: PoExtractedItem[] =
    items.length > 0
      ? items
      : [
          {
            lineIndex: 1,
            description: '',
            partNumber: '',
            rdaRef: rdaNo,
            project,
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
      poDate,
      supplier,
      nuit,
      buyer,
      currency,
      project,
      rdaNo,
      assetNo,
      equipment,
      deliveryDate,
      subtotalExclVat,
      vatAmount,
      vatRate,
      totalInclVat,
      documentsDetected: {
        hasPo: hasPo || !hasQuotation,
        hasQuotation,
        hasRdaForm: hasRdaForm || Boolean(rdaNo),
        pageCount: pages.length,
      },
    },
    items: finalItems,
    documentDivergences,
    extractionMode,
    rawTextPreview: fullText.slice(0, 24000),
  };
}
