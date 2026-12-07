/**
 * Utilitário de Validação de Part Number em Tempo Real
 * Compara o Part Number inserido no formulário de entradas com a base de dados de stock existente,
 * detetando duplicações exatas, potenciais erros de digitação (typos) e formatação.
 */

import { StockItem } from '../types';

export interface PartNumberValidationResult {
  isValid: boolean;
  isExisting: boolean;
  similarMatch?: StockItem;
  warning?: string;
  error?: string;
}

export function validatePartNumberRealTime(
  partNumber: string,
  existingStocks: StockItem[]
): PartNumberValidationResult {
  const cleanPn = String(partNumber || '').trim().toUpperCase();

  if (!cleanPn || cleanPn === '-' || cleanPn === '--') {
    return {
      isValid: false,
      isExisting: false,
      error: 'O Part Number não pode estar vazio.',
    };
  }

  if (cleanPn.length < 2) {
    return {
      isValid: false,
      isExisting: false,
      warning: 'Part Number muito curto. Verifique se o código está correto.',
    };
  }

  // 1. Verifica se já existe exatamente na base de stock
  const exactMatch = existingStocks.find((item) => {
    const itemPn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
    return itemPn === cleanPn;
  });

  if (exactMatch) {
    return {
      isValid: true,
      isExisting: true,
      warning: `Artigo já existente em stock: "${exactMatch['DESCRIPTION / SHORT TEXT'] || 'Material'}" (Qtd atual: ${exactMatch.STOCK}). A entrada atualizará o inventário existente.`,
    };
  }

  // 2. Verifica semelhanças (possíveis erros de digitação / typos) usando distância de Levenshtein ou inclusão
  const similarMatch = existingStocks.find((item) => {
    const itemPn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
    if (!itemPn || itemPn === '-' || itemPn === '--') return false;
    return (
      (cleanPn.length >= 4 && itemPn.includes(cleanPn)) ||
      (itemPn.length >= 4 && cleanPn.includes(itemPn)) ||
      calculateLevenshteinDistance(cleanPn, itemPn) <= 2
    );
  });

  if (similarMatch) {
    const simPn = String(similarMatch['N.S / PART NUMBER'] || '').trim();
    return {
      isValid: true,
      isExisting: false,
      warning: `Aviso de digitação: O código "${cleanPn}" é muito semelhante a "${simPn}" (${similarMatch['DESCRIPTION / SHORT TEXT']}). Verifique se não é uma duplicação acidental.`,
      similarMatch,
    };
  }

  return {
    isValid: true,
    isExisting: false,
  };
}

function calculateLevenshteinDistance(a: string, b: string): number {
  const matrix = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));

  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }

  return matrix[a.length][b.length];
}
