/**
 * Utilitário para gerir e mapear Referências Cruzadas (Cross References)
 * associando-as à referência principal do material no stock.
 */

export interface CrossReferenceMapping {
  mainPartNumber: string;
  crossReferences: string[];
}

/**
 * Normaliza e divide uma string de cross references em um array de tags limpas em maiúsculas.
 */
export function parseCrossReferences(rawString: string): string[] {
  if (!rawString || typeof rawString !== 'string') return [];
  return rawString
    .split(/[,;\n|/]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s && s !== '-' && s !== 'N/A' && s !== '0');
}

/**
 * Constrói um mapa global de cross references a partir da lista de itens de stock.
 */
export function buildCrossReferenceMap(stocks: any[]): Map<string, string> {
  const map = new Map<string, string>(); // crossRef -> mainPartNumber
  if (!Array.isArray(stocks)) return map;

  stocks.forEach((item) => {
    const mainPn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
    const rawCross = item['CROSS REFERENCE'] || item['CROSS REF'] || '';
    const refs = parseCrossReferences(rawCross);

    if (mainPn) {
      // Mapeia a própria referência principal para ela mesma
      map.set(mainPn, mainPn);
      refs.forEach((ref) => {
        if (ref) {
          map.set(ref, mainPn);
        }
      });
    }
  });

  return map;
}

/**
 * Verifica se um Part Number inserido numa saída corresponde a uma Cross Reference
 * e retorna a referência principal correspondente, caso exista.
 */
export function resolveMainPartNumber(inputPn: string, stocks: any[]): { mainPn: string; isCross: boolean } {
  const cleanInput = String(inputPn || '').trim().toUpperCase();
  if (!cleanInput) return { mainPn: '', isCross: false };

  const map = buildCrossReferenceMap(stocks);
  const mainPn = map.get(cleanInput);

  if (mainPn && mainPn !== cleanInput) {
    return { mainPn, isCross: true };
  }

  return { mainPn: cleanInput, isCross: false };
}
