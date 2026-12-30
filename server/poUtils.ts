import type {
  PoCurrency,
  PoDocumentDivergence,
  PoExtractedHeader,
  PoExtractedItem,
  PoMatchedLineProposal,
  PoRdaCandidateSnapshot,
} from '../src/types/po.ts';

/**
 * Parses numbers in BOTH European ("59.411,93", "1.250,00", "12,50")
 * and Anglo-Saxon ("59,411.93", "1,250.00", "12.50") formats,
 * stripping currency symbols and spaces cleanly.
 */
export function parseLocalizedNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }

  let s = String(raw).trim();
  if (!s) return null;
  // Remove currency codes/symbols and whitespace (including NBSP)
  s = s.replace(/(MZN|MT|EUR|USD|ZAR|€|\$)/gi, '').replace(/[\s\u00A0']/g, '');
  // Keep only digits, comma, dot, leading minus
  const negative = s.startsWith('-');
  s = s.replace(/^[+-]/, '').replace(/[^0-9.,]/g, '');
  if (!s) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');

  let normalized: string;
  if (lastComma >= 0 && lastDot >= 0) {
    // Both separators present: whichever appears last is the decimal separator
    if (lastComma > lastDot) {
      // European: 59.411,93 -> 59411.93
      normalized = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Anglo-Saxon: 59,411.93 -> 59411.93
      normalized = s.replace(/,/g, '');
    }
  } else if (lastComma >= 0) {
    // Only comma(s)
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      // Decimal comma: 123,45 or 12,5
      normalized = `${parts[0]}.${parts[1]}`;
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0') {
      // Ambiguous thousands separator like "1,250" -> 1250
      normalized = parts.join('');
    } else if (parts.length > 2) {
      // Multiple commas: 1,234,567 -> thousands separators
      normalized = parts.join('');
    } else {
      // e.g. "0,125" or "12,3456" -> decimal
      normalized = s.replace(',', '.');
    }
  } else if (lastDot >= 0) {
    // Only dot(s)
    const parts = s.split('.');
    if (parts.length > 2) {
      // Multiple dots: 1.234.567 -> thousands separators
      normalized = parts.join('');
    } else if (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== '0') {
      // "59.411" in European style could be thousands; however in unit prices 1.250 can also be 1250.
      // Check if integer part >= 1 and 3 digits after dot without decimals -> treat as decimal only if leading 0, else check magnitude
      // Standard JS/JSON numbers use dot as decimal; keep standard decimal parse unless multiple dots.
      normalized = s;
    } else {
      normalized = s;
    }
  } else {
    normalized = s;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const result = negative ? -parsed : parsed;
  return Math.round(result * 10000) / 10000;
}

export function normalizeDateDDMMYYYY(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const s = String(raw).trim();
  if (!s || s === '-' || s === '—' || s.toUpperCase() === 'N/A') return '';

  // ISO YYYY-MM-DD (with optional time)
  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (dmyMatch) {
    let day = Number(dmyMatch[1]);
    let month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year < 100) year += year > 50 ? 1900 : 2000;
    if (month > 12 && day <= 12) {
      const tmp = day;
      day = month;
      month = tmp;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    }
  }

  return s;
}

export function normalizePoCurrency(raw: unknown): PoCurrency {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'MZN' || s === 'MT' || s === 'MTN' || s.includes('METICA')) return 'MZN';
  if (s === 'EUR' || s === '€' || s.includes('EURO')) return 'EUR';
  return '';
}

export interface ParsedRdaRef {
  raw: string;
  prefix: 'PB' | 'AF' | 'MP' | '';
  numberInt: number | null;
  canonical: string; // e.g., PB504
  warehouseHint: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | null;
}

/**
 * Extracts and canonicalizes RDA numbers from free text or RDA codes.
 * Handles: "RDA_PB0504", "RDA PB 504", "RDA-PB0504", "PB0504", "PB504",
 * "RDA_AF0123", "RDA_MP0045", "RDA 504 PEMBA".
 */
export function extractRdaRefsFromText(text: string): ParsedRdaRef[] {
  const src = String(text || '').toUpperCase();
  if (!src.trim()) return [];

  const found: ParsedRdaRef[] = [];
  const seen = new Set<string>();

  const pushRef = (raw: string, prefixRaw: string, digitsRaw: string) => {
    const numInt = parseInt(digitsRaw, 10);
    if (!Number.isFinite(numInt) || numInt <= 0) return;
    const prefix =
      prefixRaw === 'PB' || prefixRaw === 'AF' || prefixRaw === 'MP'
        ? (prefixRaw as 'PB' | 'AF' | 'MP')
        : '';
    const canonical = `${prefix}${numInt}`;
    if (seen.has(canonical)) return;
    seen.add(canonical);
    const warehouseHint =
      prefix === 'PB' ? 'PEMBA' : prefix === 'AF' ? 'AFUNGI' : prefix === 'MP' ? 'MAPUTO' : null;
    found.push({
      raw: raw.trim(),
      prefix,
      numberInt: numInt,
      canonical,
      warehouseHint,
    });
  };

  // Pattern 1: explicit prefix PB / AF / MP with optional RDA prefix (supports RDA_PB0504, RDA-PB 504, PB0504, PB504, and OCR RDA_PBO483)
  const prefixedRe = /(?:^|[^A-Z0-9])(?:RDA[\s_\-./#:]*)?(PB|AF|MP)[\s_\-./]*([0O]*\d{1,6})(?![0-9])/gi;
  let m: RegExpExecArray | null;
  while ((m = prefixedRe.exec(src)) !== null) {
    const fixedDigits = m[2].replace(/O/gi, '0');
    pushRef(m[0].replace(/^[^A-Z0-9]+/, ''), m[1].toUpperCase(), fixedDigits);
  }

  // Pattern 2: "RDA 504" without PB/AF/MP prefix (infer warehouse if PEMBA/AFUNGI/MAPUTO is nearby)
  if (found.length === 0) {
    const bareRdaRe = /(?:^|[^A-Z0-9])RDA[\s_\-./#:]*0*(\d{1,6})(?![0-9])/gi;
    while ((m = bareRdaRe.exec(src)) !== null) {
      const prefix = src.includes('PEMBA')
        ? 'PB'
        : src.includes('AFUNGI')
          ? 'AF'
          : src.includes('MAPUTO')
            ? 'MP'
            : '';
      pushRef(m[0].replace(/^[^A-Z0-9]+/, ''), prefix, m[1]);
    }
  }

  return found;
}

export function canonicalizeRdaCode(rdaNo: string, warehouse?: string): ParsedRdaRef {
  const refs = extractRdaRefsFromText(rdaNo);
  if (refs.length > 0) {
    const first = refs[0];
    if (!first.prefix && warehouse) {
      const wh = warehouse.toUpperCase();
      const inferred = wh === 'PEMBA' ? 'PB' : wh === 'AFUNGI' ? 'AF' : wh === 'MAPUTO' ? 'MP' : '';
      if (inferred && first.numberInt !== null) {
        return {
          ...first,
          prefix: inferred,
          canonical: `${inferred}${first.numberInt}`,
          warehouseHint: wh as 'PEMBA' | 'AFUNGI' | 'MAPUTO',
        };
      }
    }
    return first;
  }

  const digits = String(rdaNo || '').replace(/\D+/g, '');
  const numInt = digits ? parseInt(digits, 10) : null;
  const wh = String(warehouse || '').toUpperCase();
  const prefix = wh === 'PEMBA' ? 'PB' : wh === 'AFUNGI' ? 'AF' : wh === 'MAPUTO' ? 'MP' : '';
  return {
    raw: String(rdaNo || '').trim(),
    prefix,
    numberInt: numInt && Number.isFinite(numInt) ? numInt : null,
    canonical: numInt ? `${prefix}${numInt}` : String(rdaNo || '').trim().toUpperCase(),
    warehouseHint:
      prefix === 'PB' ? 'PEMBA' : prefix === 'AF' ? 'AFUNGI' : prefix === 'MP' ? 'MAPUTO' : null,
  };
}

function normAlnum(s: string): string {
  return String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function extractProjectDigits(s: string): string {
  const m = String(s || '').match(/\d{3,6}/);
  if (!m) return normAlnum(s);
  const n = parseInt(m[0], 10);
  return Number.isFinite(n) && n > 0 ? String(n) : m[0];
}

function tokenizeDescription(s: string): Set<string> {
  const clean = String(s || '')
    .toUpperCase()
    .replace(/RDA[\s_\-./#:]*(?:PB|AF|MP)?\d+/g, ' ')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);
  return new Set(tokens);
}

function computeTokenJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function cleanText(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  const u = s.toUpperCase();
  if (s === '-' || s === '—' || s === '--' || u === 'N/A' || u === '#N/A') return '';
  return s;
}

export function buildCandidateSnapshot(
  raw: Record<string, any>,
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO'
): PoRdaCandidateSnapshot | null {
  if (!raw || typeof raw !== 'object' || raw.deleted === true || raw._deleted === true) return null;
  const rdaNo = cleanText(
    raw['Nº RDA'] ?? raw['N° RDA'] ?? raw['RDA Nº'] ?? raw['N RDA'] ?? raw['RDA NO'] ?? raw['RDA']
  );
  if (!rdaNo) return null;

  const id = String(raw._id || raw.id || '').trim();
  const rowNumber =
    raw._rowNumber !== undefined && raw._rowNumber !== null && Number.isFinite(Number(raw._rowNumber))
      ? Number(raw._rowNumber)
      : null;

  const recordKey = `${warehouse}:${id || `row_${rowNumber ?? Math.random().toString(36).slice(2, 8)}`}:${rowNumber ?? 0}`;

  return {
    recordKey,
    warehouse,
    id,
    rowNumber,
    rdaNo,
    rdaDate: normalizeDateDDMMYYYY(raw['RDA DATE'] ?? raw['RDA \n DATE'] ?? ''),
    requestor: cleanText(raw['REQUESTOR']),
    poNo: cleanText(raw['PO Nº'] ?? raw['PO N°'] ?? raw['Nº PO'] ?? raw['PO NO'] ?? raw['PO']),
    poDate: normalizeDateDDMMYYYY(raw['PO DATE'] ?? raw['PO \n DATE'] ?? ''),
    project: cleanText(raw['PROJECT']),
    assetNo: cleanText(raw['ASSET Nº'] ?? raw['ASSET NO'] ?? raw['ASSET']),
    equipment: cleanText(
      raw['MACHINE BRAND & MODEL'] ?? raw['MACHINE \n BRAND & MODEL'] ?? raw['TYPE OF EQUIPMENT']
    ),
    description: cleanText(raw['DESCRIPTION / SHORT TEXT'] ?? raw['DESCRIPTION'] ?? raw['DESCRIÇÃO']),
    partNumber: cleanText(
      raw['N.S PART NUMBER'] ?? raw['N.S \n PART NUMBER'] ?? raw['N.S / PART NUMBER'] ?? raw['PART NUMBER']
    ),
    qtdRequested: raw['QTD REQUESTED'] ?? raw['QTD\n REQUESTED'] ?? '',
    unitM: cleanText(raw['UN. M'] ?? raw['UN\nM'] ?? raw['UN']),
    supplierName: cleanText(raw['SUPPLIER NAME'] ?? raw['SUPPLIER \n NAME'] ?? raw['SUPPLIER']),
    purchaseSite: cleanText(raw['PURCHASE SITE'] ?? raw['PURCHASE\n SITE'] ?? raw['PURCHASE \n SITE']),
    unitPriceMzn: parseLocalizedNumber(raw['UNIT PRICE MZN'] ?? raw['UNIT\n PRICE MZN']),
    totalPriceMzn: parseLocalizedNumber(raw['TOTAL PRICE MZN'] ?? raw['TOTAL\n PRICE MZN']),
    unitPriceEur: parseLocalizedNumber(raw['UNIT PRICE EUR'] ?? raw['UNIT\n PRICE EUR']),
    totalPriceEur: parseLocalizedNumber(raw['TOTAL PRICE EUR'] ?? raw['TOTAL\n PRICE EUR']),
    status: cleanText(raw['STATUS']).toUpperCase(),
  };
}

/**
 * Matches each extracted PO item against RDA records across warehouses.
 * Enforces strict unique matching: if two candidates tie or multiple lines in the same RDA
 * cannot be uniquely distinguished, marks the item as AMBIGUOUS so the user chooses manually.
 */
export function matchPoItemsToRdas(params: {
  header: PoExtractedHeader;
  items: PoExtractedItem[];
  allCandidates: PoRdaCandidateSnapshot[];
  preferredWarehouse?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
}): PoMatchedLineProposal[] {
  const { header, items, allCandidates, preferredWarehouse } = params;

  // Pre-index candidates by canonical RDA code and bare RDA number
  const byCanonical = new Map<string, PoRdaCandidateSnapshot[]>();
  const byBareNumber = new Map<number, PoRdaCandidateSnapshot[]>();
  const byPartNumber = new Map<string, PoRdaCandidateSnapshot[]>();

  for (const cand of allCandidates) {
    const parsed = canonicalizeRdaCode(cand.rdaNo, cand.warehouse);
    if (parsed.canonical) {
      const list = byCanonical.get(parsed.canonical) || [];
      list.push(cand);
      byCanonical.set(parsed.canonical, list);
    }
    if (parsed.numberInt !== null) {
      const list = byBareNumber.get(parsed.numberInt) || [];
      list.push(cand);
      byBareNumber.set(parsed.numberInt, list);
    }
    const pnNorm = normAlnum(cand.partNumber);
    if (pnNorm.length >= 3) {
      const list = byPartNumber.get(pnNorm) || [];
      list.push(cand);
      byPartNumber.set(pnNorm, list);
    }
  }

  const headerRefs = extractRdaRefsFromText(`${header.rdaNo} ${header.project}`);
  const usedRecordKeys = new Set<string>();

  // First pass: score candidates per PO item
  const scoredPerItem = items.map((item) => {
    const itemRefs = extractRdaRefsFromText(
      `${item.rdaRef} ${item.description} ${item.partNumber} ${item.assetNo}`
    );
    const activeRefs = itemRefs.length > 0 ? itemRefs : headerRefs;

    const poolMap = new Map<string, PoRdaCandidateSnapshot>();
    const addPool = (list?: PoRdaCandidateSnapshot[]) => {
      if (!list) return;
      for (const c of list) poolMap.set(c.recordKey, c);
    };

    for (const ref of activeRefs) {
      if (ref.prefix) {
        addPool(byCanonical.get(ref.canonical));
      } else if (ref.numberInt !== null) {
        if (preferredWarehouse && preferredWarehouse !== 'ALL') {
          const whPrefix =
            preferredWarehouse === 'PEMBA' ? 'PB' : preferredWarehouse === 'AFUNGI' ? 'AF' : 'MP';
          addPool(byCanonical.get(`${whPrefix}${ref.numberInt}`));
        }
        addPool(byBareNumber.get(ref.numberInt));
      }
    }

    const itemPnNorm = normAlnum(item.partNumber);
    if (poolMap.size === 0 && itemPnNorm.length >= 3) {
      addPool(byPartNumber.get(itemPnNorm));
    }

    const itemProjDigits = extractProjectDigits(item.project || header.project);
    const itemAssetNorm = normAlnum(item.assetNo || header.assetNo);
    const itemDescTokens = tokenizeDescription(item.description);

    const scored: PoRdaCandidateSnapshot[] = [];

    for (const cand of poolMap.values()) {
      let score = 0;
      const reasons: string[] = [];
      const candRef = canonicalizeRdaCode(cand.rdaNo, cand.warehouse);

      // 1. RDA number match
      let rdaMatched = false;
      for (const ref of activeRefs) {
        if (ref.prefix && candRef.canonical === ref.canonical) {
          score += 50;
          reasons.push(`Nº RDA ${cand.rdaNo}`);
          rdaMatched = true;
          break;
        } else if (!ref.prefix && ref.numberInt !== null && candRef.numberInt === ref.numberInt) {
          score += 38;
          reasons.push(`Nº RDA ${cand.rdaNo}`);
          rdaMatched = true;
          break;
        }
      }

      // 2. Part Number match
      const candPnNorm = normAlnum(cand.partNumber);
      if (itemPnNorm.length >= 3 && candPnNorm.length >= 3) {
        if (itemPnNorm === candPnNorm) {
          score += 40;
          reasons.push(`P/N ${cand.partNumber}`);
        } else if (itemPnNorm.includes(candPnNorm) || candPnNorm.includes(itemPnNorm)) {
          score += 24;
          reasons.push(`P/N ~${cand.partNumber}`);
        }
      }

      // 3. Project / JOB match
      const candProjDigits = extractProjectDigits(cand.project);
      if (itemProjDigits && candProjDigits && itemProjDigits === candProjDigits) {
        score += 12;
        reasons.push(`Projecto ${cand.project}`);
      }

      // 4. Asset Nº match
      const candAssetNorm = normAlnum(cand.assetNo);
      if (itemAssetNorm.length >= 2 && candAssetNorm.length >= 2) {
        if (itemAssetNorm === candAssetNorm || itemAssetNorm.includes(candAssetNorm) || candAssetNorm.includes(itemAssetNorm)) {
          score += 14;
          reasons.push(`Asset ${cand.assetNo}`);
        }
      }

      // 5. Description similarity
      const descSim = computeTokenJaccard(itemDescTokens, tokenizeDescription(cand.description));
      if (descSim >= 0.45) {
        score += Math.round(descSim * 30);
        reasons.push(`Descrição (${Math.round(descSim * 100)}%)`);
      } else if (descSim >= 0.2) {
        score += Math.round(descSim * 18);
      }

      // 6. Quantity match tie-breaker
      const candQty = parseLocalizedNumber(cand.qtdRequested);
      if (item.quantity !== null && candQty !== null && Math.abs(item.quantity - candQty) < 0.001) {
        score += 6;
        reasons.push(`Qtd ${candQty}`);
      }

      // Small warehouse preference boost
      if (preferredWarehouse && preferredWarehouse !== 'ALL' && cand.warehouse === preferredWarehouse) {
        score += 2;
      }

      // Penalize CANCELED RDAs slightly so active RDAs win ties
      if (cand.status === 'CANCELED' || cand.status === 'CANCELLED') {
        score -= 10;
      }

      if (rdaMatched || score >= 40) {
        scored.push({
          ...cand,
          score,
          matchReasons: reasons,
        });
      }
    }

    scored.sort((a, b) => (b.score || 0) - (a.score || 0));
    return { item, scored: scored.slice(0, 12) };
  });

  // Second pass: assign strictly unique matches without assigning the same RDA line twice
  return scoredPerItem.map(({ item, scored }) => {
    const available = scored.filter((c) => !usedRecordKeys.has(c.recordKey));
    const top = available[0];
    const second = available[1];

    let matchStatus: PoMatchedLineProposal['matchStatus'] = 'UNMATCHED';
    let selectedCandidate: PoRdaCandidateSnapshot | null = null;

    if (!top) {
      matchStatus = 'UNMATCHED';
    } else if (available.length === 1 && (top.score || 0) >= 48) {
      matchStatus = 'UNIQUE';
      selectedCandidate = top;
      usedRecordKeys.add(top.recordKey);
    } else if (
      top &&
      second &&
      (top.score || 0) >= 65 &&
      (top.score || 0) - (second.score || 0) >= 15
    ) {
      matchStatus = 'UNIQUE';
      selectedCandidate = top;
      usedRecordKeys.add(top.recordKey);
    } else {
      matchStatus = 'AMBIGUOUS';
      selectedCandidate = null;
    }

    const divergences = selectedCandidate
      ? computeRdaDbDivergences(header, item, selectedCandidate)
      : [];

    const existingPoNo = selectedCandidate ? cleanText(selectedCandidate.poNo) : '';
    const newPoNo = cleanText(header.poNo);
    const hasExistingDifferentPo = Boolean(
      existingPoNo && newPoNo && existingPoNo.toUpperCase() !== newPoNo.toUpperCase()
    );

    return {
      lineIndex: item.lineIndex,
      extracted: item,
      matchStatus,
      selectedCandidate,
      candidates: scored,
      divergences,
      hasExistingDifferentPo,
      existingPoNo,
    };
  });
}

export function computeRdaDbDivergences(
  header: PoExtractedHeader,
  item: PoExtractedItem,
  candidate: PoRdaCandidateSnapshot
): PoDocumentDivergence[] {
  const divs: PoDocumentDivergence[] = [];

  // 1. Existing different PO on RDA
  const curPo = cleanText(candidate.poNo);
  const newPo = cleanText(header.poNo);
  if (curPo && newPo && curPo.toUpperCase() !== newPo.toUpperCase()) {
    divs.push({
      severity: 'HIGH',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'PO Nº',
      poValue: newPo,
      currentDbValue: curPo,
      message: `A RDA ${candidate.rdaNo} já tem outra PO associada (${curPo}).`,
    });
  }

  // 2. Quantity divergence
  const curQty = parseLocalizedNumber(candidate.qtdRequested);
  if (item.quantity !== null && curQty !== null && Math.abs(item.quantity - curQty) > 0.001) {
    divs.push({
      severity: 'MEDIUM',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'QTD REQUESTED',
      poValue: String(item.quantity),
      currentDbValue: String(curQty),
      message: `Quantidade na PO (${item.quantity}) difere da RDA (${curQty}).`,
    });
  }

  // 3. Part Number divergence
  const curPn = normAlnum(candidate.partNumber);
  const poPn = normAlnum(item.partNumber);
  if (curPn && poPn && curPn !== poPn && !curPn.includes(poPn) && !poPn.includes(curPn)) {
    divs.push({
      severity: 'MEDIUM',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'N.S PART NUMBER',
      poValue: item.partNumber,
      currentDbValue: candidate.partNumber,
      message: `Part Number na PO (${item.partNumber}) difere da RDA (${candidate.partNumber}).`,
    });
  }

  // 4. Project divergence
  const curProj = extractProjectDigits(candidate.project);
  const poProj = extractProjectDigits(item.project || header.project);
  if (curProj && poProj && curProj !== poProj) {
    divs.push({
      severity: 'MEDIUM',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'PROJECT',
      poValue: item.project || header.project,
      currentDbValue: candidate.project,
      message: `Projecto na PO (${item.project || header.project}) difere da RDA (${candidate.project}).`,
    });
  }

  // 5. Asset divergence
  const curAsset = normAlnum(candidate.assetNo);
  const poAsset = normAlnum(item.assetNo || header.assetNo);
  if (curAsset && poAsset && curAsset !== poAsset && !curAsset.includes(poAsset) && !poAsset.includes(curAsset)) {
    divs.push({
      severity: 'MEDIUM',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'ASSET Nº',
      poValue: item.assetNo || header.assetNo,
      currentDbValue: candidate.assetNo,
      message: `Asset Nº na PO (${item.assetNo || header.assetNo}) difere da RDA (${candidate.assetNo}).`,
    });
  }

  // 6. Supplier already present & different
  const curSup = cleanText(candidate.supplierName);
  const poSup = cleanText(header.supplier);
  if (
    curSup &&
    poSup &&
    normAlnum(curSup) !== normAlnum(poSup) &&
    !normAlnum(curSup).includes(normAlnum(poSup)) &&
    !normAlnum(poSup).includes(normAlnum(curSup))
  ) {
    divs.push({
      severity: 'INFO',
      source: 'RDA_DB',
      lineIndex: item.lineIndex,
      field: 'SUPPLIER NAME',
      poValue: poSup,
      currentDbValue: curSup,
      message: `Fornecedor na PO (${poSup}) difere do registado na RDA (${curSup}).`,
    });
  }

  return divs;
}
