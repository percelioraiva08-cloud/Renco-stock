import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  Language,
  LanguageOption,
  SUPPORTED_LANGUAGES,
  TranslationParams,
} from './types';
import { translations } from './translations';
import {
  detectBrowserLanguage,
  formatCurrency as fmtCurrency,
  formatDate as fmtDate,
  formatDateTime as fmtDateTime,
  formatNumber as fmtNumber,
  formatPercent as fmtPercent,
  formatRelativeDays as fmtRelativeDays,
  formatTime as fmtTime,
  getActiveLanguage,
  getLocaleForLanguage,
  getLocalizedField as resolveLocalizedField,
  isSupportedLanguage,
  translateDynamic as resolveDynamicValue,
} from './formatters';

export type TranslateFn = (
  key: string,
  paramsOrDefault?: TranslationParams | string,
  defaultText?: string
) => string;

interface LanguageContextType {
  language: Language;
  locale: string;
  setLanguage: (lang: Language) => void;
  t: TranslateFn;
  currentLanguage: LanguageOption;
  supportedLanguages: LanguageOption[];
  formatDate: (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number | string | null | undefined, options?: Intl.NumberFormatOptions) => string;
  formatCurrency: (value: number | string | null | undefined, currency?: string, options?: Intl.NumberFormatOptions) => string;
  formatPercent: (value: number, decimals?: number) => string;
  formatRelativeDays: (diffDays: number) => string;
  translateDynamic: (value: string | null | undefined) => string;
  getLocalizedField: (record: Record<string, any> | null | undefined, fieldBase: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  let result = template;
  for (const [k, v] of Object.entries(params)) {
    const safeVal = v === null || v === undefined ? '' : String(v);
    result = result.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'g'), safeVal);
    result = result.replace(new RegExp(`\\{${k}\\}`, 'g'), safeVal);
  }
  return result;
}

function resolveTranslation(
  lang: Language,
  key: string,
  paramsOrDefault?: TranslationParams | string,
  explicitDefault?: string
): string {
  const params = typeof paramsOrDefault === 'object' && paramsOrDefault !== null ? paramsOrDefault : undefined;
  const fallbackText = typeof paramsOrDefault === 'string' ? paramsOrDefault : explicitDefault;

  const langDict = translations[lang];
  const enDict = translations.en;
  const ptDict = translations.pt;

  const lookup = (lookupKey: string): string | undefined => {
    if (langDict && lookupKey in langDict && langDict[lookupKey] !== '') return langDict[lookupKey];
    if (enDict && lookupKey in enDict && enDict[lookupKey] !== '') return enDict[lookupKey];
    if (ptDict && lookupKey in ptDict && ptDict[lookupKey] !== '') return ptDict[lookupKey];
    return undefined;
  };

  let raw: string | undefined;
  if (params && typeof params.count === 'number') {
    const c = params.count;
    if (c === 0) raw = lookup(`${key}_zero`);
    if (raw === undefined) {
      raw = c === 1 ? lookup(`${key}_one`) : lookup(`${key}_other`);
    }
  }
  if (raw === undefined) {
    raw = lookup(key);
  }

  const finalText = raw ?? fallbackText ?? key;
  return interpolate(finalText, params);
}

function syncDocumentMetadata(lang: Language) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.setAttribute('data-language', lang);

  const title = resolveTranslation(lang, 'meta.title');
  if (title && title !== 'meta.title') {
    document.title = title;
  }

  const desc = resolveTranslation(lang, 'meta.description');
  if (desc && desc !== 'meta.description') {
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', desc);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', desc);
  }

  const ogTitle = resolveTranslation(lang, 'meta.ogTitle');
  if (ogTitle && ogTitle !== 'meta.ogTitle') {
    const ogTitleEl = document.querySelector('meta[property="og:title"]');
    if (ogTitleEl) ogTitleEl.setAttribute('content', ogTitle);
  }
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isSupportedLanguage(saved)) {
        return saved;
      }
    } catch {
      // ignore in sandboxed environments
    }
    return detectBrowserLanguage() || DEFAULT_LANGUAGE;
  });

  // Sync to document.documentElement, meta tags, and localStorage
  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch {
      // ignore
    }
    syncDocumentMetadata(language);
  }, [language]);

  // Multi-tab synchronization
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === LANGUAGE_STORAGE_KEY && isSupportedLanguage(e.newValue)) {
        setLanguageState(e.newValue);
        syncDocumentMetadata(e.newValue);
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const setLanguage = useCallback((lang: Language) => {
    if (!isSupportedLanguage(lang)) return;
    setLanguageState(lang);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
    syncDocumentMetadata(lang);
  }, []);

  const t = useCallback<TranslateFn>(
    (key, paramsOrDefault, defaultText) =>
      resolveTranslation(language, key, paramsOrDefault, defaultText),
    [language]
  );

  const locale = getLocaleForLanguage(language);

  const currentLanguage = useMemo(
    () => SUPPORTED_LANGUAGES.find((item) => item.code === language) || SUPPORTED_LANGUAGES[0],
    [language]
  );

  const formatDate = useCallback(
    (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) =>
      fmtDate(value, language, options),
    [language]
  );

  const formatDateTime = useCallback(
    (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) =>
      fmtDateTime(value, language, options),
    [language]
  );

  const formatTime = useCallback(
    (value: Date | string | number | null | undefined, options?: Intl.DateTimeFormatOptions) =>
      fmtTime(value, language, options),
    [language]
  );

  const formatNumber = useCallback(
    (value: number | string | null | undefined, options?: Intl.NumberFormatOptions) =>
      fmtNumber(value, language, options),
    [language]
  );

  const formatCurrency = useCallback(
    (
      value: number | string | null | undefined,
      currency: string = 'MZN',
      options?: Intl.NumberFormatOptions
    ) => fmtCurrency(value, currency, language, options),
    [language]
  );

  const formatPercent = useCallback(
    (value: number, decimals: number = 0) => fmtPercent(value, decimals, language),
    [language]
  );

  const formatRelativeDays = useCallback(
    (diffDays: number) => fmtRelativeDays(diffDays, language),
    [language]
  );

  const translateDynamic = useCallback(
    (value: string | null | undefined) => resolveDynamicValue(value, language),
    [language]
  );

  const getLocalizedField = useCallback(
    (record: Record<string, any> | null | undefined, fieldBase: string) =>
      resolveLocalizedField(record, fieldBase, language),
    [language]
  );

  const contextValue = useMemo<LanguageContextType>(
    () => ({
      language,
      locale,
      setLanguage,
      t,
      currentLanguage,
      supportedLanguages: SUPPORTED_LANGUAGES,
      formatDate,
      formatDateTime,
      formatTime,
      formatNumber,
      formatCurrency,
      formatPercent,
      formatRelativeDays,
      translateDynamic,
      getLocalizedField,
    }),
    [
      language,
      locale,
      setLanguage,
      t,
      currentLanguage,
      formatDate,
      formatDateTime,
      formatTime,
      formatNumber,
      formatCurrency,
      formatPercent,
      formatRelativeDays,
      translateDynamic,
      getLocalizedField,
    ]
  );

  return (
    <LanguageContext.Provider value={contextValue}>
      {children}
    </LanguageContext.Provider>
  );
};

export const getActiveTranslation = (
  key: string,
  paramsOrDefault?: TranslationParams | string,
  defaultText?: string
): string => {
  const lang = getActiveLanguage();
  return resolveTranslation(lang, key, paramsOrDefault, defaultText);
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
