import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  Language,
  SUPPORTED_LANGUAGE_CODES,
} from './types';
import { translations } from './translations';

export const LANGUAGE_LOCALES: Record<Language, string> = {
  pt: 'pt-PT',
  en: 'en-US',
  it: 'it-IT',
  es: 'es-ES',
};

export function isSupportedLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (SUPPORTED_LANGUAGE_CODES as readonly string[]).includes(value);
}

export function detectBrowserLanguage(): Language {
  if (typeof navigator === 'undefined') return DEFAULT_LANGUAGE;
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];
  for (const raw of candidates) {
    const base = String(raw || '').trim().toLowerCase().split('-')[0];
    if (isSupportedLanguage(base)) {
      return base;
    }
  }
  return DEFAULT_LANGUAGE;
}

export function getActiveLanguage(): Language {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isSupportedLanguage(saved)) return saved;
    }
  } catch {
    // ignore storage access errors
  }
  if (typeof document !== 'undefined') {
    const docLang = document.documentElement.getAttribute('data-language') || document.documentElement.lang;
    const base = String(docLang || '').trim().toLowerCase().split('-')[0];
    if (isSupportedLanguage(base)) return base;
  }
  return detectBrowserLanguage();
}

export function getLocaleForLanguage(lang?: Language): string {
  return LANGUAGE_LOCALES[lang || getActiveLanguage()] || LANGUAGE_LOCALES[DEFAULT_LANGUAGE];
}

export function getActiveLocale(): string {
  return getLocaleForLanguage(getActiveLanguage());
}

function toValidDate(value: Date | string | number | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  const s = String(value).trim();
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const d = new Date(
      year,
      Number(dmy[2]) - 1,
      Number(dmy[1]),
      dmy[4] ? Number(dmy[4]) : 0,
      dmy[5] ? Number(dmy[5]) : 0,
      dmy[6] ? Number(dmy[6]) : 0
    );
    return isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(s);
  return isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(
  value: Date | string | number | null | undefined,
  lang?: Language,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toValidDate(value);
  if (!d) return typeof value === 'string' && value.trim() ? value : '—';
  const locale = getLocaleForLanguage(lang);
  return new Intl.DateTimeFormat(
    locale,
    options || { day: '2-digit', month: '2-digit', year: 'numeric' }
  ).format(d);
}

export function formatDateTime(
  value: Date | string | number | null | undefined,
  lang?: Language,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toValidDate(value);
  if (!d) return typeof value === 'string' && value.trim() ? value : '—';
  const locale = getLocaleForLanguage(lang);
  return new Intl.DateTimeFormat(
    locale,
    options || {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  ).format(d);
}

export function formatTime(
  value: Date | string | number | null | undefined,
  lang?: Language,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toValidDate(value);
  if (!d) return '—';
  const locale = getLocaleForLanguage(lang);
  return new Intl.DateTimeFormat(
    locale,
    options || { hour: '2-digit', minute: '2-digit' }
  ).format(d);
}

export function formatNumber(
  value: number | string | null | undefined,
  lang?: Language,
  options?: Intl.NumberFormatOptions
): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '0';
  const locale = getLocaleForLanguage(lang);
  return new Intl.NumberFormat(locale, options).format(num);
}

export function formatCurrency(
  value: number | string | null | undefined,
  currency: string = 'MZN',
  lang?: Language,
  options?: Intl.NumberFormatOptions
): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return '—';
  const locale = getLocaleForLanguage(lang);
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      ...options,
    }).format(num);
  } catch {
    return `${formatNumber(num, lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }
}

export function formatPercent(
  value: number,
  decimals: number = 0,
  lang?: Language
): string {
  if (!Number.isFinite(value)) return '0%';
  const locale = getLocaleForLanguage(lang);
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value > 1 || value < -1 ? value / 100 : value);
}

export function formatRelativeDays(diffDays: number, lang?: Language): string {
  const activeLang = lang || getActiveLanguage();
  const locale = getLocaleForLanguage(activeLang);
  if (typeof Intl !== 'undefined' && 'RelativeTimeFormat' in Intl) {
    try {
      const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      return rtf.format(-diffDays, 'day');
    } catch {
      // fallback below
    }
  }
  const dict = translations[activeLang] || translations.en;
  if (diffDays === 0) return dict['common.today'] || 'Today';
  if (diffDays === 1) return dict['common.yesterday'] || 'Yesterday';
  return `${diffDays}d`;
}

/**
 * Resolves multilingual fields from dynamic API / DB records such as:
 * { name_pt, name_en, name_it, name_es } or { description: { pt, en, it, es } }.
 */
export function getLocalizedField(
  record: Record<string, any> | null | undefined,
  fieldBase: string,
  lang?: Language
): string {
  if (!record) return '';
  const activeLang = lang || getActiveLanguage();

  // Nested object pattern: record[fieldBase] = { en: '...', pt: '...', it: '...', es: '...' }
  const direct = record[fieldBase];
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
    const val = direct[activeLang] || direct.en || direct.pt || Object.values(direct)[0];
    if (typeof val === 'string') return val;
  }

  // Flat suffix pattern: record[`${fieldBase}_${lang}`]
  const order: Language[] = [activeLang, 'en', 'pt', 'it', 'es'];
  for (const code of order) {
    const candidate = record[`${fieldBase}_${code}`];
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate;
    }
  }

  return typeof direct === 'string' ? direct : '';
}

const DYNAMIC_VALUE_MAP: Record<string, string> = {
  // Statuses (Stock, RDA, Tracking, Equipment)
  'STOCK ZERO': 'status.stockZero',
  'SEM STOCK': 'status.stockZero',
  'ESGOTADO': 'alerts.outOfStock',
  'STOCK BAIXO': 'status.stockBaixo',
  'STOCK NORMAL': 'status.stockNormal',
  'NORMAL': 'status.stockNormal',
  'OK': 'status.ok',
  'CRITICO': 'dynamic.status.critical',
  'CRÍTICO': 'dynamic.status.critical',
  'ATENCAO': 'dynamic.status.warning',
  'ATENÇÃO': 'dynamic.status.warning',
  'PENDENTE': 'dynamic.status.pending',
  'PENDING': 'dynamic.status.pending',
  'M.PEDENTE': 'dynamic.status.pendingMaterial',
  'M.PENDENTE': 'dynamic.status.pendingMaterial',
  'APROVADO': 'dynamic.status.approved',
  'APPROVED': 'dynamic.status.approved',
  'IN TRANSIT': 'dynamic.status.inTransit',
  'EM TRANSITO': 'dynamic.status.inTransit',
  'EM TRÂNSITO': 'dynamic.status.inTransit',
  'RECEIVED': 'dynamic.status.receivedFinal',
  'RECEBIDO': 'dynamic.status.receivedFinal',
  'RECEBIDA': 'dynamic.status.receivedFinal',
  'RECEBIDO NO DESTINO FINAL': 'dynamic.status.receivedFinal',
  'PARCIAL': 'dynamic.status.partial',
  'PARTIAL': 'dynamic.status.partial',
  'CANCELED': 'dynamic.status.cancelled',
  'CANCELLED': 'dynamic.status.cancelled',
  'CANCELADO': 'dynamic.status.cancelled',
  'CANCELADA': 'dynamic.status.cancelled',
  'STANDBY': 'dynamic.status.standby',
  'SER.PROV': 'dynamic.status.serviceProvider',
  'EM CURSO': 'dynamic.status.inProgress',
  'CONCLUIDO': 'dynamic.status.completed',
  'CONCLUÍDO': 'dynamic.status.completed',
  'ATIVO': 'dynamic.status.active',
  'ACTIVO': 'dynamic.status.active',
  'INATIVO': 'dynamic.status.inactive',
  'INACTIVO': 'dynamic.status.inactive',
  'OPERACIONAL': 'dynamic.status.operational',
  'MANUTENCAO': 'dynamic.status.maintenance',
  'MANUTENÇÃO': 'dynamic.status.maintenance',
  'AVARIADO': 'dynamic.status.damaged',
  'PARADO': 'dynamic.status.idle',
  // Movement types
  'ENTRADA': 'dynamic.movement.entry',
  'SAIDA': 'dynamic.movement.exit',
  'SAÍDA': 'dynamic.movement.exit',
  'TRANSFERENCIA': 'dynamic.movement.transfer',
  'TRANSFERÊNCIA': 'dynamic.movement.transfer',
  // Categories
  'LUBRIFICANTES': 'cat.lubricants',
  'FILTROS': 'cat.filters',
  'FERRAMENTAS': 'cat.tools',
  'PECAS ELETRICAS': 'cat.electrical',
  'PEÇAS ELÉTRICAS': 'cat.electrical',
  'PNEUS E CAMARAS DE AR': 'cat.tires',
  'PNEUS E CÂMARAS DE AR': 'cat.tires',
  'TINTAS E REVESTIMENTOS': 'cat.paints',
  'CHASSIS E MATERIAL RODANTE': 'cat.chassis',
  'CONSUMIVEIS E PECAS GERAIS': 'cat.consumables',
  'CONSUMÍVEIS E PEÇAS GERAIS': 'cat.consumables',
  'POWERTRAIN': 'cat.powertrain',
  // Roles
  'ADMIN': 'dynamic.role.admin',
  'WAREHOUSE MANAGER': 'dynamic.role.admin',
  'OPERADOR': 'dynamic.role.operator',
  'VISUALIZADOR': 'dynamic.role.viewer',
  'RESPONSAVEL': 'dynamic.role.manager',
  'RESPONSÁVEL': 'dynamic.role.manager',
  // Warehouse transit labels
  'PONTO DE TRANSITO': 'dynamic.warehouse.transitPoint',
  'PONTO DE TRÂNSITO': 'dynamic.warehouse.transitPoint',
  'DESTINO FINAL': 'dynamic.warehouse.finalDestination',
};

function normalizeLookupKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

/**
 * Translates dynamic strings coming from Google Sheets, DB, or APIs (statuses, categories, roles, movement types).
 * Returns the original value untouched if no known dynamic mapping exists.
 */
export function translateDynamic(
  value: string | null | undefined,
  lang?: Language
): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  const normalized = normalizeLookupKey(trimmed);
  const key = DYNAMIC_VALUE_MAP[trimmed.toUpperCase()] || DYNAMIC_VALUE_MAP[normalized];
  if (!key) return trimmed;
  const activeLang = lang || getActiveLanguage();
  return translations[activeLang]?.[key] || translations.en?.[key] || translations.pt?.[key] || trimmed;
}

/**
 * Returns the localized short weekday name (0 = Sunday .. 6 = Saturday) using Intl.DateTimeFormat.
 */
export function getShortWeekdayName(dayIndex: number, lang?: Language): string {
  const safeIdx = ((dayIndex % 7) + 7) % 7;
  // 2023-01-01 was a Sunday
  const refDate = new Date(Date.UTC(2023, 0, 1 + safeIdx, 12, 0, 0));
  const raw = new Intl.DateTimeFormat(getLocaleForLanguage(lang), {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(refDate);
  const clean = raw.replace(/\.$/, '');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

/**
 * Returns the localized short month name (0 = Jan .. 11 = Dec) using Intl.DateTimeFormat.
 */
export function getShortMonthName(monthIndex: number, lang?: Language): string {
  const safeIdx = ((monthIndex % 12) + 12) % 12;
  const refDate = new Date(Date.UTC(2023, safeIdx, 15, 12, 0, 0));
  const raw = new Intl.DateTimeFormat(getLocaleForLanguage(lang), {
    month: 'short',
    timeZone: 'UTC',
  }).format(refDate);
  const clean = raw.replace(/\.$/, '');
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

