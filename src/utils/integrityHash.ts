import { determineRecordWarehouse, WarehouseId } from './warehouseUtils';
import { sumTotalEur } from './stockValues';

/**
 * Pure TypeScript RFC 1321 MD5 implementation (shared identically between Server and Browser).
 * Handles UTF-8 strings safely via TextEncoder.
 */
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = new Uint32Array([
  0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
  0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
  0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
  0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
  0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
  0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
  0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
  0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
]);

export function computeMd5Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      const word = view.getUint32(offset + g * 4, true);
      const sum = (A + F + MD5_K[i] + word) >>> 0;
      const rot = ((sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]))) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + rot) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const toHexLE = (n: number) => {
    let hex = '';
    for (let i = 0; i < 4; i++) {
      hex += ((n >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    }
    return hex;
  };

  return toHexLE(a0) + toHexLE(b0) + toHexLE(c0) + toHexLE(d0);
}

const IGNORED_CANONICAL_KEYS = new Set([
  '_rowNumber',
  '_requestId',
  'requestId',
  '_id',
  'id',
  'lastSavedAt',
  'lastSyncTime',
  'updatedAt',
  'updatedBy',
  'fixedAt',
  'fileVersion',
  'contentHash',
  'tabHashes',
  'changeSummary',
  'isFixedDatabase',
  'fixedFileName',
  'spreadsheetName',
  'lastDiffSyncStats',
  '_idbSavedAt',
  '_warehouseContext',
]);

export function cleanRecordForCanonicalHash(item: any): Record<string, any> | any {
  if (!item || typeof item !== 'object') return item;
  const cleaned: Record<string, any> = {};
  const keys = Object.keys(item).sort();
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (IGNORED_CANONICAL_KEYS.has(key)) continue;
    const val = item[key];
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) continue;
      cleaned[key] = trimmed;
    } else if (typeof val === 'number') {
      if (Number.isFinite(val)) {
        cleaned[key] = val;
      }
    } else if (typeof val === 'boolean') {
      cleaned[key] = val;
    } else {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

function hashCanonicalArray(arr: any[]): string {
  if (!Array.isArray(arr) || arr.length === 0) {
    return computeMd5Hex('[]');
  }
  const cleaned = arr.map(cleanRecordForCanonicalHash);
  return computeMd5Hex(JSON.stringify(cleaned));
}

export function computeCanonicalDatabaseDigest(db: any): {
  contentHash: string;
  tabHashes: Record<string, string>;
} {
  const safeDb = db || {};
  const stocks = Array.isArray(safeDb.stocks) ? safeDb.stocks : [];
  const entradas = Array.isArray(safeDb.entradas) ? safeDb.entradas : [];
  const saidas = Array.isArray(safeDb.saidas) ? safeDb.saidas : [];
  const rda = Array.isArray(safeDb.rda) ? safeDb.rda : [];
  const equipamentos = Array.isArray(safeDb.equipamentos) ? safeDb.equipamentos : [];
  const requisitantes = Array.isArray(safeDb.requisitantes) ? safeDb.requisitantes : [];

  const tabHashes: Record<string, string> = {
    stocks: hashCanonicalArray(stocks),
    entradas: hashCanonicalArray(entradas),
    saidas: hashCanonicalArray(saidas),
    rda: hashCanonicalArray(rda),
    equipamentos: hashCanonicalArray(equipamentos),
    requisitantes: hashCanonicalArray(requisitantes),
  };

  const contentHash = computeMd5Hex(
    JSON.stringify({
      tabHashes,
      counts: {
        stocks: stocks.length,
        entradas: entradas.length,
        saidas: saidas.length,
        rda: rda.length,
        equipamentos: equipamentos.length,
        requisitantes: requisitantes.length,
      },
    })
  );

  return { contentHash, tabHashes };
}

export interface WarehouseMetricsSummary {
  itemCount: number;
  totalValuationEUR: number;
}

export function computeWarehouseBreakdown(db: any): Record<WarehouseId, WarehouseMetricsSummary> {
  const stocks = Array.isArray(db?.stocks) ? db.stocks : [];
  const buckets: Record<WarehouseId, any[]> = {
    PEMBA: [],
    AFUNGI: [],
    MAPUTO: [],
  };

  for (let i = 0; i < stocks.length; i++) {
    const item = stocks[i];
    const wh = determineRecordWarehouse(item, 'PEMBA');
    buckets[wh].push(item);
  }

  return {
    PEMBA: {
      itemCount: buckets.PEMBA.length,
      totalValuationEUR: sumTotalEur(buckets.PEMBA).total,
    },
    AFUNGI: {
      itemCount: buckets.AFUNGI.length,
      totalValuationEUR: sumTotalEur(buckets.AFUNGI).total,
    },
    MAPUTO: {
      itemCount: buckets.MAPUTO.length,
      totalValuationEUR: sumTotalEur(buckets.MAPUTO).total,
    },
  };
}
