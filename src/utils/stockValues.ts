/**
 * Utilitário centralizado para cálculo rigoroso de valores em EURO (€) no sistema.
 * REGRA ABSOLUTA: O valor em EUR vem SEMPRE e APENAS da coluna "TOTAL PRICE EUR" da folha.
 * Se a célula estiver vazia, não numérica ou zero, conta como 0.
 * Sem conversões por taxa de câmbio, sem Quantidade × Preço Unitário, sem estimativas.
 */

/**
 * Converte qualquer valor (string/número) para número decimal flutuante de acordo com o formato europeu/internacional.
 * Regras:
 * 1. Remove tudo exceto dígitos, ponto (.), vírgula (,) e sinal (-).
 * 2. Se houver ponto e vírgula, o último a aparecer é o separador decimal.
 * 3. Se só houver vírgula, a vírgula é o separador decimal.
 * 4. Ex: "1.234,56" -> 1234.56 ; "1,234.56" -> 1234.56 ; "1234,56" -> 1234.56
 * 5. Devolve 0 se não for finito ou for <= 0.
 */
export function parseEuNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;

  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? val : 0;
  }

  const str = String(val).replace(/[^\d.,-]/g, '');
  if (!str || str === '-') return 0;

  const hasDot = str.includes('.');
  const hasComma = str.includes(',');

  let normalized = str;
  if (hasDot && hasComma) {
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Vírgula é o separador decimal (ex: "1.234,56")
      const beforeLastComma = str.slice(0, lastComma).replace(/[.,]/g, '');
      const afterLastComma = str.slice(lastComma + 1).replace(/[.,]/g, '');
      normalized = beforeLastComma + '.' + afterLastComma;
    } else {
      // Ponto é o separador decimal (ex: "1,234.56")
      const beforeLastDot = str.slice(0, lastDot).replace(/[.,]/g, '');
      const afterLastDot = str.slice(lastDot + 1).replace(/[.,]/g, '');
      normalized = beforeLastDot + '.' + afterLastDot;
    }
  } else if (hasComma) {
    // Apenas vírgula: vírgula é decimal (ex: "1234,56")
    const lastComma = str.lastIndexOf(',');
    const beforeLastComma = str.slice(0, lastComma).replace(/,/g, '');
    const afterLastComma = str.slice(lastComma + 1).replace(/,/g, '');
    normalized = beforeLastComma + '.' + afterLastComma;
  } else if (hasDot) {
    // Apenas ponto: ponto é decimal
    const lastDot = str.lastIndexOf('.');
    const beforeLastDot = str.slice(0, lastDot).replace(/\./g, '');
    const afterLastDot = str.slice(lastDot + 1).replace(/\./g, '');
    normalized = beforeLastDot + '.' + afterLastDot;
  }

  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

/**
 * Normaliza o nome de uma coluna do Google Sheets / Excel removendo quebras de linha e espaços extras.
 * Ex: "TOTAL PRICE \n EUR" -> "TOTAL PRICE EUR"
 */
export function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Lê um campo numérico de uma linha tentando primeiro chaves diretas e depois correspondência
 * por cabeçalho normalizado (para suportar quebras de linha como "TOTAL PRICE \n EUR",
 * "UNIT\n PRICE EUR", "TOTAL\n PRICE MZN", etc.).
 * Nunca faz curto-circuito em 0 ou "" quando outra variante da mesma coluna contém o valor real.
 */
export function getSheetNumericField(
  row: any,
  directKeys: string[],
  normalizedTargets: string[]
): number {
  if (!row || typeof row !== 'object') return 0;

  let fallbackVal = 0;

  for (let i = 0; i < directKeys.length; i++) {
    const raw = row[directKeys[i]];
    if (raw === undefined || raw === null || raw === '') continue;
    const parsed = parseEuNumber(raw);
    if (parsed > 0) return parsed;
    fallbackVal = parsed;
  }

  const targetSet = new Set(normalizedTargets);
  for (const key of Object.keys(row)) {
    if (targetSet.has(normalizeHeaderKey(key))) {
      const raw = row[key];
      if (raw === undefined || raw === null || raw === '') continue;
      const parsed = parseEuNumber(raw);
      if (parsed > 0) return parsed;
      fallbackVal = parsed;
    }
  }

  return fallbackVal;
}

const TOTAL_EUR_DIRECT_KEYS = [
  'TOTAL PRICE EUR',
  'TOTAL PRICE \n EUR',
  'TOTAL\n PRICE EUR',
  'TOTAL PRICE (EUR)',
  'TOTAL PRICE EUR ',
  'TOTAL_PRICE_EUR',
  'TOTAL PRICE  EUR',
  'totalPriceEur',
  'valEur',
];
const TOTAL_EUR_NORMALIZED_TARGETS = [
  'TOTAL PRICE EUR',
  'TOTAL PRICE (EUR)',
  'TOTAL_PRICE_EUR',
  'PREÇO TOTAL EUR',
  'PRECO TOTAL EUR',
  'TOTAL EUR',
];

const UNIT_EUR_DIRECT_KEYS = [
  'UNIT PRICE EUR',
  'UNIT\n PRICE EUR',
  'UNIT PRICE \n EUR',
  'UNIT PRICE (EUR)',
  'UNIT_PRICE_EUR',
  'unitPriceEur',
];
const UNIT_EUR_NORMALIZED_TARGETS = [
  'UNIT PRICE EUR',
  'UNIT PRICE (EUR)',
  'UNIT_PRICE_EUR',
  'PREÇO UN EUR',
  'PRECO UN EUR',
];

const TOTAL_MZN_DIRECT_KEYS = [
  'TOTAL PRICE MZN',
  'TOTAL\n PRICE MZN',
  'TOTAL PRICE \n MZN',
  'TOTAL PRICE (MZN)',
  'TOTAL_PRICE_MZN',
  'totalPriceMzn',
];
const TOTAL_MZN_NORMALIZED_TARGETS = [
  'TOTAL PRICE MZN',
  'TOTAL PRICE (MZN)',
  'TOTAL_PRICE_MZN',
  'PREÇO TOTAL MZN',
  'PRECO TOTAL MZN',
];

const UNIT_MZN_DIRECT_KEYS = [
  'UNIT PRICE MZN',
  'UNIT\n PRICE MZN',
  'UNIT PRICE \n MZN',
  'UNIT PRICE (MZN)',
  'UNIT_PRICE_MZN',
  'unitPriceMzn',
];
const UNIT_MZN_NORMALIZED_TARGETS = [
  'UNIT PRICE MZN',
  'UNIT PRICE (MZN)',
  'UNIT_PRICE_MZN',
  'PREÇO UN MZN',
  'PRECO UN MZN',
];

export function getRawTotalEur(row: any): number {
  return getSheetNumericField(row, TOTAL_EUR_DIRECT_KEYS, TOTAL_EUR_NORMALIZED_TARGETS);
}

export function getUnitEur(row: any): number {
  return getSheetNumericField(row, UNIT_EUR_DIRECT_KEYS, UNIT_EUR_NORMALIZED_TARGETS);
}

export function getTotalMzn(row: any): number {
  return getSheetNumericField(row, TOTAL_MZN_DIRECT_KEYS, TOTAL_MZN_NORMALIZED_TARGETS);
}

export function getUnitMzn(row: any): number {
  return getSheetNumericField(row, UNIT_MZN_DIRECT_KEYS, UNIT_MZN_NORMALIZED_TARGETS);
}

/**
 * Garante que um registo vindo do Google Sheets (com cabeçalhos com \n como "TOTAL PRICE \n EUR")
 * também expõe as chaves canónicas ('TOTAL PRICE EUR', 'UNIT PRICE EUR', 'TOTAL PRICE MZN', 'UNIT PRICE MZN')
 * preservando integralmente todas as chaves originais da folha.
 */
export function normalizePriceFieldsOnRecord<T extends Record<string, any>>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const totalEur = getRawTotalEur(row);
  const unitEur = getUnitEur(row);
  const totalMzn = getTotalMzn(row);
  const unitMzn = getUnitMzn(row);

  return {
    ...row,
    'TOTAL PRICE EUR': totalEur,
    'UNIT PRICE EUR': unitEur,
    'TOTAL PRICE MZN': totalMzn,
    'UNIT PRICE MZN': unitMzn,
  };
}

/**
 * Lê o valor da coluna "TOTAL PRICE EUR" de uma linha de registo (Stock, Entrada ou Saída).
 * Utiliza parseEuNumber para conversão estrita.
 * Retorna 0 se inválido ou ausente.
 */
export function getTotalEur(row: any): number {
  if (!row || typeof row !== 'object') return 0;

  // Se for um item de stock com quantidade 0 ou negativa (Stock Zero), a valorização atual em inventário é 0 €
  const rawStock =
    row['STOCK'] ??
    row['QUANTIDADE'] ??
    row['QTD'] ??
    row['SALDO'] ??
    row['EXISTÊNCIA'] ??
    row['EXISTÊNCIAS'] ??
    row['STOCK FISICO'] ??
    row['STOCK FÍSICO'] ??
    row['STOCK ATUAL'] ??
    row['STOCK FINAL'] ??
    row['TOTAL STOCK'] ??
    row.STOCK ??
    row.QUANTIDADE ??
    row.stock;

  if (rawStock !== undefined && rawStock !== null && rawStock !== '') {
    const stockQty = Number(String(rawStock).replace(/\s/g, '').replace(',', '.'));
    if (Number.isFinite(stockQty) && stockQty <= 0) {
      return 0;
    }
  }

  return getRawTotalEur(row);
}

export interface SumTotalEurResult {
  total: number;
  linhasSemValor: number;
  totalLinhas: number;
}

/**
 * Soma o valor total em EUR de um conjunto de registos e conta as linhas sem valor preenchido.
 */
export function sumTotalEur(rows: any[]): SumTotalEurResult {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { total: 0, linhasSemValor: 0, totalLinhas: 0 };
  }

  let total = 0;
  let linhasSemValor = 0;

  for (let i = 0; i < rows.length; i++) {
    const val = getTotalEur(rows[i]);
    if (val > 0) {
      total += val;
    } else {
      linhasSemValor += 1;
    }
  }

  return {
    total: Math.round(total * 100) / 100,
    linhasSemValor,
    totalLinhas: rows.length,
  };
}

