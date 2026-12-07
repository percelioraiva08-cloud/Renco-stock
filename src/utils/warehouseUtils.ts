/**
 * Utilitário central de classificação e validação de armazéns (PEMBA, AFUNGI, MAPUTO)
 * 
 * Regra fundamental Renco Moçambique:
 * - Todo item com inicial PB na RDA pertence ao ARMAZÉM DE PEMBA (Projeto 8900).
 * - Todo item com inicial AF na RDA pertence ao ARMAZÉM DE AFUNGI (Palma / Frente de Obra).
 * - Todo item com inicial MP / MPT na RDA pertence ao ARMAZÉM DE MAPUTO (Base Central / Trânsito).
 */

export type WarehouseId = 'PEMBA' | 'AFUNGI' | 'MAPUTO';

/**
 * Normaliza e identifica o armazém a partir do prefixo do Nº de RDA.
 * Exemplos:
 *   "PB400", "PB-400", "PB 400", "RDA PB400" -> "PEMBA"
 *   "AF001", "AF-012", "AF 012", "RDA AF001" -> "AFUNGI"
 *   "MP001", "MPT001", "MP-005", "RDA MP001" -> "MAPUTO"
 */
export function getWarehouseFromRdaNumber(rdaNo?: any): WarehouseId | null {
  if (rdaNo === undefined || rdaNo === null) return null;
  const raw = String(rdaNo).trim().toUpperCase();
  if (!raw || raw === '-' || raw === '--' || raw === 'N/A' || raw === '0' || raw === 'NULL' || raw === 'UNDEFINED') {
    return null;
  }

  // Remove prefixos comuns como "RDA", "Nº RDA", "NR RDA", etc.
  const clean = raw.replace(/^(?:RDA|N[º°]?\s*RDA|NR\s*RDA)[-:\s#]*/i, '').trim();

  // 1. Prefixo PB (Pemba - Projeto 8900)
  if (clean.startsWith('PB') || /^PB[\d\-_\s]/i.test(clean) || clean === 'PB') {
    return 'PEMBA';
  }

  // 2. Prefixo AF (Afungi - Palma)
  if (clean.startsWith('AF') || /^AF[\d\-_\s]/i.test(clean) || clean === 'AF') {
    return 'AFUNGI';
  }

  // 3. Prefixo MP ou MPT (Maputo)
  if (clean.startsWith('MP') || clean.startsWith('MPT') || /^(?:MP|MPT)[\d\-_\s]/i.test(clean) || clean === 'MP' || clean === 'MPT') {
    return 'MAPUTO';
  }

  // 4. Detecção por limites de palavra ou menção explícita na string bruta
  if (/\bPB\b/i.test(raw) || raw.includes('PEMBA')) return 'PEMBA';
  if (/\bAF\b/i.test(raw) || raw.includes('AFUNGI')) return 'AFUNGI';
  if (/\b(?:MP|MPT)\b/i.test(raw) || raw.includes('MAPUTO')) return 'MAPUTO';

  return null;
}

/**
 * Determina o armazém de qualquer registo (RDA, Entrada, Saída, Stock).
 * A PRIORIDADE MÁXIMA ABSOLUTA é sempre o Nº da RDA (PB -> PEMBA, AF -> AFUNGI, MP -> MAPUTO).
 * O campo 'PURCHASE SITE' / 'LOCAL DE AQUISIÇÃO' NUNCA é usado como armazém de destino, 
 * pois materiais comprados em Maputo ou no estrangeiro podem ter como destino final o armazém de Pemba.
 */
export function determineRecordWarehouse(
  record: {
    'Nº RDA'?: any;
    'RDA Nº'?: any;
    'RDA'?: any;
    'LOCATION'?: any;
    'LOCALIZAÇÃO'?: any;
    'Armazém'?: any;
    'PROJECT C.C'?: any;
    [key: string]: any;
  },
  defaultWarehouse: WarehouseId = 'PEMBA'
): WarehouseId {
  if (!record) return defaultWarehouse;

  // 1. PRIORIDADE MÁXIMA: Atributo explícito `warehouse_id`, `_warehouse_id`, `warehouseId`, `armazem_id`, `warehouse`, `_warehouse`
  const rawWh = String(
    record.warehouse_id ||
    record._warehouse_id ||
    record.warehouseId ||
    record.warehouse ||
    record._warehouse ||
    record['warehouse_id'] ||
    record['armazem_id'] ||
    record['armazem'] ||
    ''
  ).toUpperCase().trim();

  if (rawWh === 'AFUNGI' || rawWh.includes('AFUNGI') || rawWh === 'AF') return 'AFUNGI';
  if (rawWh === 'MAPUTO' || rawWh.includes('MAPUTO') || rawWh === 'MP' || rawWh === 'MPT' || rawWh.includes('MHL') || rawWh.includes('SEDE')) return 'MAPUTO';
  if (rawWh === 'PEMBA' || rawWh.includes('PEMBA') || rawWh === 'PB') return 'PEMBA';

  // 2. Campo explícito de localização física em armazém (`LOCATION`, `LOCALIZAÇÃO`, `LOCALIZACAO`, `Armazém`, `ARMAZÉM`, `DESTINATION`)
  const locText = String(
    record['LOCATION'] ||
    record['LOCALIZAÇÃO'] ||
    record['LOCALIZACAO'] ||
    record['Armazém'] ||
    record['ARMAZÉM'] ||
    record['armazem'] ||
    record['DESTINATION'] ||
    record['DESTINO'] ||
    ''
  ).toUpperCase().trim();

  if (locText.includes('MAPUTO') || locText.includes('ARMAZÉM MAPUTO') || locText.includes('BASE MAPUTO') || locText.includes('MHL') || locText.includes('BARLOWORLD') || locText.includes('SEDE MAPUTO')) {
    return 'MAPUTO';
  }
  if (locText.includes('AFUNGI') || locText.includes('PALMA') || locText.includes('ARMAZÉM AFUNGI') || locText.includes('LNG') || locText.includes('DUNDA')) {
    return 'AFUNGI';
  }
  if (locText.includes('PEMBA') || locText.includes('ARMAZÉM PEMBA') || locText.includes('PROJETO 8900') || locText.includes('CENTRAL PEMBA')) {
    return 'PEMBA';
  }

  // 3. Prefixo do Nº da RDA (PB -> PEMBA, AF -> AFUNGI, MP/MPT -> MAPUTO)
  const rdaVal = record['Nº RDA'] || record['RDA Nº'] || record['RDA'] || record['RDA NR'] || record['NR RDA'];
  const fromRda = getWarehouseFromRdaNumber(rdaVal);
  if (fromRda) return fromRda;

  // 4. Locais de compra, projetos, commesse e outros metadados associados
  const combinedText = String(
    record['LOCAL DE AQUISIÇÃO'] ||
    record['LOCAL DE COMPRA'] ||
    record['PURCHASE SITE'] ||
    record['PURCHASE\n SITE'] ||
    record['COMMESSE MOZ'] ||
    record['COMMESSE'] ||
    record['PROJECT C.C'] ||
    record['PROJECT'] ||
    record['project'] ||
    record['spreadsheetName'] ||
    record['fixedFileName'] ||
    ''
  ).toUpperCase().trim();

  if (combinedText.includes('AFUNGI') || combinedText.includes('PALMA') || combinedText.includes('LNG') || combinedText.includes('DUNDA')) return 'AFUNGI';
  if (combinedText.includes('MAPUTO') || combinedText.includes('MPT') || combinedText.includes('MHL') || combinedText.includes('BARLOWORLD') || combinedText.includes('SEDE')) return 'MAPUTO';
  if (combinedText.includes('PEMBA') || combinedText.includes('PROJETO 8900') || combinedText.includes('CENTRAL PEMBA')) return 'PEMBA';

  // 5. Fallback padrão seguro (Armazém principal Pemba Projeto 8900)
  return defaultWarehouse;
}

/**
 * Retorna se um registo pertence a um dado armazém alvo ('PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL' | 'GLOBAL')
 */
export function recordMatchesWarehouse(
  record: any,
  targetWarehouse: WarehouseId | 'ALL' | 'GLOBAL'
): boolean {
  if (!record) return false;
  const target = String(targetWarehouse || 'ALL').toUpperCase().trim();
  if (target === 'ALL' || target === 'GLOBAL' || target === 'TODOS') return true;

  const validWh = target === 'AFUNGI' ? 'AFUNGI' : target === 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
  return determineRecordWarehouse(record, 'PEMBA') === validWh;
}

export function getWarehouseTheme(warehouseId?: string) {
  const wh = String(warehouseId || 'PEMBA').toUpperCase().trim();
  if (wh === 'AFUNGI') {
    return {
      bg: 'bg-purple-600',
      text: 'text-purple-600',
      border: 'border-purple-500',
      badge: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200',
      badgeClass: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-200',
      name: 'Armazém Afungi',
      fullName: 'Armazém Afungi (Palma)',
      location: 'Afungi',
      icon: '🌊',
      btnClass: 'bg-purple-600 hover:bg-purple-700 text-white',
      primaryHex: '#9333ea',
      categoryColors: ['#9333ea', '#c084fc', '#7e22ce'],
    };
  }
  if (wh === 'MAPUTO') {
    return {
      bg: 'bg-emerald-600',
      text: 'text-emerald-600',
      border: 'border-emerald-500',
      badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
      badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200',
      name: 'Armazém Maputo',
      fullName: 'Armazém Maputo (Central)',
      location: 'Maputo',
      icon: '🏙️',
      btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      primaryHex: '#10b981',
      categoryColors: ['#10b981', '#34d399', '#047857'],
    };
  }
  return {
    bg: 'bg-blue-600',
    text: 'text-blue-600',
    border: 'border-blue-500',
    badge: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
    badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
    name: 'Armazém Pemba',
    fullName: 'Armazém Pemba (Projeto 8900)',
    location: 'Pemba',
    icon: '🏛️',
    btnClass: 'bg-blue-600 hover:bg-blue-700 text-white',
    primaryHex: '#2563eb',
    categoryColors: ['#2563eb', '#60a5fa', '#1e40af'],
  };
}

export const WAREHOUSE_THEMES = {
  PEMBA: getWarehouseTheme('PEMBA'),
  AFUNGI: getWarehouseTheme('AFUNGI'),
  MAPUTO: getWarehouseTheme('MAPUTO'),
  ALL: {
    bg: 'bg-slate-700',
    text: 'text-slate-300',
    border: 'border-slate-500',
    badge: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    badgeClass: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    name: 'Todos os Armazéns',
    fullName: 'Moçambique (Geral)',
    location: 'Moçambique',
    icon: '🇲🇿',
    btnClass: 'bg-slate-700 hover:bg-slate-800 text-white',
    primaryHex: '#475569',
    categoryColors: ['#475569', '#64748b', '#334155'],
  },
};
