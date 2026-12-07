/**
 * Utilitários para identificação de unidades, lubrificantes e cálculos de stock
 */

/**
 * Converte qualquer valor numérico ou string formatada em número seguro
 */
export const parseNumericQty = (raw: any): number => {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const cleanStr = String(raw).trim().replace(/\s/g, '').replace(',', '.');
  const n = parseFloat(cleanStr);
  return isNaN(n) ? 0 : n;
};

/**
 * Determina com precisão se um item é um Lubrificante, Óleo ou Líquido medido em Litros (L)
 */
export const isLubricantOrLitersItem = (item: any): boolean => {
  if (!item) return false;

  // 1. Verificação pela Unidade de Medida (UN. M)
  const un = String(
    item['UN. M'] || item['UN.M'] || item['UN'] || item['UM'] || item['UNIDADE'] || ''
  )
    .toUpperCase()
    .trim();

  if (['L', 'LT', 'LTS', 'LITRO', 'LITROS', 'LTR', 'LTRS'].includes(un)) {
    return true;
  }

  // 2. Verificação pela Categoria oficial
  const cat = String(item['CATEGORIA'] || item['CATEGORY'] || '')
    .toUpperCase()
    .trim();

  if (
    cat === 'LUBRICANTS' ||
    cat.includes('LUBRI') ||
    cat.includes('OLEO') ||
    cat.includes('ÓLEO') ||
    cat.includes('LUBRIFICANTE')
  ) {
    return true;
  }

  // 3. Verificação por palavras-chave na Descrição / Short Text
  const desc = String(
    item['DESCRIPTION / SHORT TEXT'] ||
      item['DESCRIPTION'] ||
      item['DESCRICAO'] ||
      item['DESCRIÇÃO'] ||
      item['MATERIAL'] ||
      item['ITEM'] ||
      ''
  ).toUpperCase();

  return (
    desc.includes('LUBRIC') ||
    desc.includes('LUBRIFIC') ||
    desc.includes('OLEO ') ||
    desc.includes('ÓLEO ') ||
    desc.includes(' OIL') ||
    desc.includes('15W40') ||
    desc.includes('10W') ||
    desc.includes('20W50') ||
    desc.includes('80W90') ||
    desc.includes('85W140') ||
    desc.includes('ISO 46') ||
    desc.includes('ISO 68') ||
    desc.includes('ISO 32') ||
    desc.includes('ISO 100') ||
    desc.includes('ISO 220') ||
    desc.includes('ATF') ||
    desc.includes('COOLANT') ||
    desc.includes('REFRIGERANTE') ||
    desc.includes('ANTICONGELANTE') ||
    desc.includes('VALVOLINA') ||
    desc.includes('GRAXA') ||
    desc.includes('GREASE') ||
    desc.includes('VALVOLINE') ||
    desc.includes('CASTROL') ||
    desc.includes('TOTAL RUBIA') ||
    desc.includes('RIMULA') ||
    desc.includes('SHELL TELLUS') ||
    desc.includes('MOBIL')
  );
};
