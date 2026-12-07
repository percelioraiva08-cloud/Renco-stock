import { Language } from './types';
import pt from './locales/pt.json';
import en from './locales/en.json';
import it from './locales/it.json';
import es from './locales/es.json';

export const translations: Record<Language, Record<string, string>> = {
  pt: pt as Record<string, string>,
  en: en as Record<string, string>,
  it: it as Record<string, string>,
  es: es as Record<string, string>,
};
