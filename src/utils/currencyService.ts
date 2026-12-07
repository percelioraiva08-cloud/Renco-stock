import { useState, useEffect } from 'react';

/**
 * Serviço e Utilitário de Conversão Monetária Otimizado (EUR / MZN)
 * Permite configurar e persistir a Taxa de Câmbio (1 EUR = X MZN) e converter valores financeiros.
 */

const CURRENCY_STORAGE_KEY = 'renco_app_exchange_rate_eur_mzn';
const DEFAULT_EXCHANGE_RATE = 70.0; // 1 EUR = 70 MZN por padrão

/**
 * Obtém a taxa de câmbio atual (EUR -> MZN) configurada nas Settings
 */
export function getExchangeRate(): number {
  try {
    const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (saved) {
      const parsed = parseFloat(saved);
      if (!isNaN(parsed) && parsed > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[CurrencyService] Erro ao ler taxa de câmbio:', err);
  }
  return DEFAULT_EXCHANGE_RATE;
}

/**
 * Hook React para subscrição automática a alterações na taxa de câmbio em tempo real
 */
export function useExchangeRate(): number {
  const [rate, setRate] = useState<number>(getExchangeRate);

  useEffect(() => {
    const handleRateChange = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.rate && typeof customEvent.detail.rate === 'number') {
        setRate(customEvent.detail.rate);
      } else {
        setRate(getExchangeRate());
      }
    };
    window.addEventListener('currency_rate_changed', handleRateChange);
    return () => window.removeEventListener('currency_rate_changed', handleRateChange);
  }, []);

  return rate;
}

/**
 * Guarda a nova taxa de câmbio (EUR -> MZN)
 */
export function setExchangeRate(rate: number): boolean {
  if (isNaN(rate) || rate <= 0) return false;
  try {
    localStorage.setItem(CURRENCY_STORAGE_KEY, String(rate));
    // Dispara evento customizado para atualizar os componentes em tempo real sem recarregar a página
    window.dispatchEvent(new CustomEvent('currency_rate_changed', { detail: { rate } }));
    return true;
  } catch (err) {
    console.error('[CurrencyService] Erro ao guardar taxa de câmbio:', err);
    return false;
  }
}

/**
 * Converte um valor em MZN para EUR utilizando a taxa configurada ou fornecida
 */
export function convertMznToEur(mzn: number, customRate?: number): number {
  const rate = customRate || getExchangeRate();
  if (!mzn || isNaN(mzn) || mzn <= 0 || !rate || rate <= 0) return 0;
  return mzn / rate;
}

import { getTotalEur } from './stockValues';
import { getActiveLocale } from '../i18n/formatters';

/**
 * Retorna estritamente o valor da coluna "TOTAL PRICE EUR" da folha STOCK para o artigo,
 * sem nenhuma conversão de moeda, sem taxa de câmbio e sem cálculos adicionais.
 */
export function getItemEurValuation(item: any, _customRate?: number): number {
  return getTotalEur(item);
}

/**
 * Obtém o valor em MZN de um item com base estritamente na quantidade atual em stock (STOCK).
 */
export function getItemMznValuation(item: any): number {
  if (!item) return 0;
  const stockQty = Number(item['STOCK'] || item['QUANTIDADE'] || item['STOCK FÍSICO'] || 0) || 0;
  if (stockQty <= 0) return 0;

  const unitMzn = Number(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN'] || item['UNIT PRICE (MZN)'] || 0) || 0;
  if (unitMzn > 0) {
    return stockQty * unitMzn;
  }

  const totalMzn = Number(item['TOTAL PRICE MZN'] || item['TOTAL PRICE (MZN)']) || 0;
  const inputQty = Number(item['INPUT'] || item['QUANTIDADE RECEBIDA'] || 0) || 0;
  if (totalMzn > 0 && inputQty > 0) {
    return stockQty * (totalMzn / inputQty);
  }
  if (totalMzn > 0) {
    return totalMzn;
  }

  return 0;
}

/**
 * Formata um valor numérico em moeda Euro (€ 1.234,56)
 */
export function formatEur(valInEur: number): string {
  const num = isNaN(valInEur) ? 0 : valInEur;
  return `€ ${num.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Formata um valor numérico compacto em Euro (€ 1.235)
 */
export function formatEurCompact(valInEur: number): string {
  const num = isNaN(valInEur) ? 0 : valInEur;
  return `€ ${Math.round(num).toLocaleString(getActiveLocale())}`;
}

/**
 * Formata um valor numérico em moeda Metical (1.234,56 MT)
 */
export function formatMzn(valInMzn: number): string {
  const num = isNaN(valInMzn) ? 0 : valInMzn;
  return `${num.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT`;
}

/**
 * Formata um valor numérico compacto em Metical (1.235 MT)
 */
export function formatMznCompact(valInMzn: number): string {
  const num = isNaN(valInMzn) ? 0 : valInMzn;
  return `${Math.round(num).toLocaleString(getActiveLocale())} MT`;
}

