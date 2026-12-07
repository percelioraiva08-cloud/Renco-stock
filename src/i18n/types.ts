export type Language = 'pt' | 'en' | 'it' | 'es';

export const DEFAULT_LANGUAGE: Language = 'en';
export const SUPPORTED_LANGUAGE_CODES: readonly Language[] = ['en', 'pt', 'it', 'es'] as const;
export const LANGUAGE_STORAGE_KEY = 'renco_stock_lang';

export interface LanguageOption {
  code: Language;
  labelKey: string;
  nativeLabel: string;
  flag: string;
  descriptionKey: string;
  region: string;
  locale: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: 'en',
    labelKey: 'languages.en.label',
    nativeLabel: 'English',
    flag: '🇬🇧',
    descriptionKey: 'languages.en.description',
    region: 'UK / US',
    locale: 'en-US',
  },
  {
    code: 'pt',
    labelKey: 'languages.pt.label',
    nativeLabel: 'Português',
    flag: '🇲🇿',
    descriptionKey: 'languages.pt.description',
    region: 'MZ / PT',
    locale: 'pt-PT',
  },
  {
    code: 'it',
    labelKey: 'languages.it.label',
    nativeLabel: 'Italiano',
    flag: '🇮🇹',
    descriptionKey: 'languages.it.description',
    region: 'IT / EU',
    locale: 'it-IT',
  },
  {
    code: 'es',
    labelKey: 'languages.es.label',
    nativeLabel: 'Español',
    flag: '🇪🇸',
    descriptionKey: 'languages.es.description',
    region: 'ES / LATAM',
    locale: 'es-ES',
  },
];

export type TranslationParams = Record<string, string | number | boolean | null | undefined>;
