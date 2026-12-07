/**
 * Utilitários oficiais de Data para o App RENCO Stock
 * Formato universal obrigatório: DD/MM/YYYY (ex: "06/10/2026")
 */

const MONTH_MAP: Record<string, number> = {
  jan: 1, 'jan.': 1, janeiro: 1, january: 1,
  fev: 2, 'fev.': 2, fevereiro: 2, feb: 2, 'feb.': 2, february: 2,
  mar: 3, 'mar.': 3, março: 3, marco: 3, march: 3,
  abr: 4, 'abr.': 4, abril: 4, apr: 4, 'apr.': 4, april: 4,
  mai: 5, 'mai.': 5, maio: 5, may: 5,
  jun: 6, 'jun.': 6, junho: 6, june: 6,
  jul: 7, 'jul.': 7, julho: 7, july: 7,
  ago: 8, 'ago.': 8, agosto: 8, aug: 8, 'aug.': 8, august: 8,
  set: 9, 'set.': 9, setembro: 9, sep: 9, 'sep.': 9, september: 9,
  out: 10, 'out.': 10, outubro: 10, oct: 10, 'oct.': 10, october: 10,
  nov: 11, 'nov.': 11, novembro: 11, november: 11,
  dez: 12, 'dez.': 12, dezembro: 12, dec: 12, 'dec.': 12, december: 12,
};

/**
 * Converte qualquer entrada de data para componentes numéricos { day, month, year }
 */
export function parseDateComponents(
  dateInput: any
): { day: number; month: number; year: number } | null {
  if (dateInput === null || dateInput === undefined) return null;

  // 1. Instância de Date
  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) return null;
    return {
      day: dateInput.getDate(),
      month: dateInput.getMonth() + 1,
      year: dateInput.getFullYear(),
    };
  }

  // 2. Número (timestamp ou serial do Excel)
  if (typeof dateInput === 'number') {
    if (isNaN(dateInput)) return null;
    // Serial do Excel (entre ~20000 e ~80000, correspondendo a anos 1954 a 2119)
    if (dateInput > 20000 && dateInput < 80000) {
      const epoch = new Date(Date.UTC(1899, 11, 30));
      const d = new Date(epoch.getTime() + dateInput * 86400000);
      return {
        day: d.getUTCDate(),
        month: d.getUTCMonth() + 1,
        year: d.getUTCFullYear(),
      };
    }
    // Timestamp em milissegundos
    if (dateInput > 1000000000) {
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return null;
      return {
        day: d.getDate(),
        month: d.getMonth() + 1,
        year: d.getFullYear(),
      };
    }
  }

  let str = String(dateInput).trim();
  if (
    !str ||
    str === '-' ||
    str === '--' ||
    str === '.' ||
    str === 'N/A' ||
    str === 'na' ||
    str === 'null' ||
    str === 'undefined'
  ) {
    return null;
  }

  // Remove tempo se presente (ex: "2026-09-18T14:30:00.000Z" ou "18/09/2026 14:30")
  if (str.includes('T')) {
    str = str.split('T')[0].trim();
  } else if (str.includes(' ')) {
    const firstPart = str.split(' ')[0].trim();
    if (firstPart.includes('-') || firstPart.includes('/') || firstPart.includes('.')) {
      str = firstPart;
    }
  }

  // 3. Formato DD/MM/YYYY ou DD-MM-YYYY ou DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmyMatch) {
    let day = parseInt(dmyMatch[1], 10);
    let month = parseInt(dmyMatch[2], 10);
    let year = parseInt(dmyMatch[3], 10);
    if (year < 100) year += 2000;

    // Proteção se dia/mês vierem invertidos (ex: se month > 12 e day <= 12)
    if (month > 12 && day <= 12) {
      const tmp = day;
      day = month;
      month = tmp;
    }

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  // 4. Formato YYYY-MM-DD ou YYYY/MM/DD ou YYYY.MM.DD
  const ymdMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymdMatch) {
    const year = parseInt(ymdMatch[1], 10);
    const month = parseInt(ymdMatch[2], 10);
    const day = parseInt(ymdMatch[3], 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  // 5. Formato com mês por extenso/abreviado (ex: "18-set.-26", "18-set-2026", "18 Sep 2026", "18/Set/2026")
  const namedMatch = str.match(/^(\d{1,2})[\/\-\.\s]+([A-Za-zçÇ\.]+?)[\/\-\.\s]+(\d{2,4})$/);
  if (namedMatch) {
    const day = parseInt(namedMatch[1], 10);
    const monthStr = namedMatch[2].toLowerCase();
    let year = parseInt(namedMatch[3], 10);
    if (year < 100) year += 2000;

    const month = MONTH_MAP[monthStr];
    if (month && day >= 1 && day <= 31) {
      return { day, month, year };
    }
  }

  // 6. Tentativa padrão Date.parse
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return {
      day: parsed.getDate(),
      month: parsed.getMonth() + 1,
      year: parsed.getFullYear(),
    };
  }

  return null;
}

/**
 * Formata qualquer data no padrão universal estrito DD/MM/YYYY (ex: "06/10/2026")
 */
export function formatDateOnly(dateInput: any, fallback = '--'): string {
  const comp = parseDateComponents(dateInput);
  if (!comp) return fallback;
  const d = String(comp.day).padStart(2, '0');
  const m = String(comp.month).padStart(2, '0');
  const y = String(comp.year);
  return `${d}/${m}/${y}`;
}

/**
 * Formata qualquer data para DD/MM/YYYY para envio a ficheiros (Sheets/Excel) ou formulários
 */
export function formatToDDMMYYYY(dateInput: any, allowEmpty = false): string {
  const comp = parseDateComponents(dateInput);
  if (!comp) {
    if (allowEmpty) return '';
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = String(now.getFullYear());
    return `${d}/${m}/${y}`;
  }
  const d = String(comp.day).padStart(2, '0');
  const m = String(comp.month).padStart(2, '0');
  const y = String(comp.year);
  return `${d}/${m}/${y}`;
}

/**
 * Converte data (qualquer formato, incluindo DD/MM/YYYY) para YYYY-MM-DD
 * para uso exclusivo em <input type="date"> no HTML
 */
export function formatToYYYYMMDD(dateInput: any): string {
  const comp = parseDateComponents(dateInput);
  if (!comp) return '';
  const d = String(comp.day).padStart(2, '0');
  const m = String(comp.month).padStart(2, '0');
  const y = String(comp.year);
  return `${y}-${m}-${d}`;
}

/**
 * Retorna a data de hoje no formato padrão DD/MM/YYYY
 */
export function getTodayDateDDMMYYYY(): string {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear());
  return `${d}/${m}/${y}`;
}

/**
 * Retorna a data de hoje no formato padrão DD/MM/YYYY (compatibilidade)
 */
export const getTodayDateString = (): string => {
  return getTodayDateDDMMYYYY();
};

/**
 * Retorna a data de hoje no formato ISO YYYY-MM-DD (para inicializar inputs de data)
 */
export const getTodayDateIso = (): string => {
  const now = new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = String(now.getFullYear());
  return `${y}-${m}-${d}`;
};
