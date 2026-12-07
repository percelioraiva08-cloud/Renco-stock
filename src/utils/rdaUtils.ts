import { RDARecord } from '../types';

export interface UnitaryRDA {
  rdaNo: string; // Ex: "PB001"
  rawNo: string; // Texto original do Nº RDA
  seqNumber: number; // 1, 2, 3...
  date: string;
  requestor: string;
  project: string;
  itemsCount: number;
  itemsSummary: string;
  totalQtyRequested: number;
  totalQtyReceived: number;
  totalQtyPending: number;
  totalPriceMzn: number;
  totalPriceEur: number;
  status: 'Pendente' | 'A Espera' | 'Recebida' | 'Cancelada';
  statusDetail: string;
  items: RDARecord[];
}

/**
 * Normaliza e padroniza o número de RDA para o formato unitário (ex: PB001, PB002, etc.)
 */
export function formatUnitaryRDANumber(rawInput?: any): {
  normalized: string;
  seqNumber: number;
  raw: string;
} {
  const raw = String(rawInput ?? '').trim();
  if (
    !raw ||
    raw === '-' ||
    raw === '--' ||
    raw === 'N/A' ||
    raw === '0' ||
    raw.toLowerCase() === 'null' ||
    raw.toLowerCase() === 'undefined'
  ) {
    return { normalized: '', seqNumber: 0, raw: '' };
  }

  // 1. Procura padrão explícito PB / AF / MP / MPT seguido de números (ex: PB001, AF002, MP003, PB 400, AF-12)
  const whMatch = raw.match(/^([A-Za-z]{2,3})[-_\s]*(\d+)/i);
  if (whMatch) {
    const prefix = whMatch[1].toUpperCase();
    const num = parseInt(whMatch[2], 10);
    const padded = String(num).padStart(3, '0');
    if (prefix === 'PB' || prefix === 'AF' || prefix === 'MP' || prefix === 'MPT') {
      const cleanPrefix = prefix === 'MPT' ? 'MP' : prefix;
      return {
        normalized: `${cleanPrefix}${padded}`,
        seqNumber: num,
        raw,
      };
    }
  }

  // 1.1 Se contiver PB / AF / MP em qualquer parte da string (ex: "RDA PB400", "RDA-AF-12")
  const innerMatch = raw.match(/(?:^|[^A-Za-z])(PB|AF|MP|MPT)[-_\s]*(\d+)/i);
  if (innerMatch) {
    const prefix = innerMatch[1].toUpperCase();
    const cleanPrefix = prefix === 'MPT' ? 'MP' : prefix;
    const num = parseInt(innerMatch[2], 10);
    const padded = String(num).padStart(3, '0');
    return {
      normalized: `${cleanPrefix}${padded}`,
      seqNumber: num,
      raw,
    };
  }

  // 2. Mantém estritamente o número de RDA original da folha RDA (ex: "RDA 01", "RDA-002", "8900-24", "01")
  const numMatches = raw.match(/\d+/g);
  let seqNumber = 999999;
  if (numMatches && numMatches.length > 0) {
    let num = parseInt(numMatches[0], 10);
    // Se o primeiro número for o código do projeto (8900) ou ano (2020-2035), usa o próximo se existir
    if (numMatches.length > 1 && (num === 8900 || (num >= 2020 && num <= 2035))) {
      num = parseInt(numMatches[1], 10);
    }
    seqNumber = num;
  }

  const clean = raw.replace(/\s+/g, ' ').trim();
  return {
    normalized: clean,
    seqNumber,
    raw,
  };
}

export type WarehouseId = 'PEMBA' | 'AFUNGI' | 'MAPUTO';

/**
 * Determina com precisão estrita e industrial o armazém a que pertence o item / RDA:
 * - PB (ex: PB400, PB001, PB 396) -> ARMAZÉM DE PEMBA (Obrigatório e sem exceções)
 * - AF (ex: AF001, AF012, AF-05)  -> ARMAZÉM AFUNGI (Obrigatório e sem exceções)
 * - MP (ex: MP001, MPT002, MP-10) -> ARMAZÉM MAPUTO (Obrigatório e sem exceções)
 * - Se a RDA não contiver prefixo, valida o campo LOCATION / Armazém.
 * - Fallback padrão: PEMBA (Armazém central Projeto 8900).
 */
export function getWarehouseFromRdaNumber(
  rawRdaNo?: string | null,
  fallbackLocation?: string | null,
  defaultWh: WarehouseId = 'PEMBA'
): WarehouseId {
  // 1. A localização física (ARMAZÉM AFUNGI, ARMAZÉM MAPUTO, ARMAZÉM PEMBA) tem PRIORIDADE MÁXIMA
  // porque o material pode ter sido requisitado por uma RDA de Pemba (PB) mas ter sido recebido/guardado em Afungi.
  const loc = String(fallbackLocation || '').trim().toUpperCase();
  if (loc) {
    if (loc.includes('AFUNGI') || loc.includes('PALMA')) return 'AFUNGI';
    if (loc.includes('MAPUTO') || loc.includes('MPT')) return 'MAPUTO';
    if (loc.includes('PEMBA') || loc.includes('PROJETO 8900')) return 'PEMBA';
  }

  // 2. Se a localização física não estiver especificada, analisa o prefixo do Nº de RDA
  const rda = String(rawRdaNo || '').trim().toUpperCase();

  // Prefixo AF -> ARMAZÉM AFUNGI
  if (
    rda.startsWith('AF') ||
    /^AF\b|^AF[-_\s\d]/i.test(rda) ||
    /(?:^|[^A-Z])AF(?:\b|[-_\s\d])/i.test(rda) ||
    rda.includes('AFUNGI')
  ) {
    return 'AFUNGI';
  }

  // Prefixo MP / MPT -> ARMAZÉM MAPUTO
  if (
    rda.startsWith('MP') ||
    rda.startsWith('MPT') ||
    /^(?:MP|MPT)\b|^(?:MP|MPT)[-_\s\d]/i.test(rda) ||
    /(?:^|[^A-Z])(?:MP|MPT)(?:\b|[-_\s\d])/i.test(rda) ||
    rda.includes('MAPUTO')
  ) {
    return 'MAPUTO';
  }

  // Prefixo PB -> ARMAZÉM DE PEMBA
  if (
    rda.startsWith('PB') ||
    /^PB\b|^PB[-_\s\d]/i.test(rda) ||
    /(?:^|[^A-Z])PB(?:\b|[-_\s\d])/i.test(rda) ||
    rda.includes('PEMBA')
  ) {
    return 'PEMBA';
  }

  return defaultWh;
}

/**
 * Avalia o status consolidado de uma Requisição Unitária composta por 1 ou mais linhas
 * O número de pendentes é ditado pelo que está na folha como WAITING / ESPERA / PENDENTE.
 */
export function evaluateUnitaryRDAStatus(
  items: RDARecord[],
  totalReq: number,
  totalRec: number
): { status: 'Pendente' | 'A Espera' | 'Recebida' | 'Cancelada'; detail: string } {
  if (!items || items.length === 0) {
    return { status: 'Pendente', detail: 'Sem itens' };
  }

  const rawStatuses = items.map((it) => String(it['STATUS'] || '').toUpperCase().trim());

  // 1. Cancelada: todas as linhas foram canceladas
  const allCancelled =
    rawStatuses.length > 0 &&
    rawStatuses.every(
      (s) =>
        s.includes('CANC') ||
        s.includes('ANUL') ||
        s.includes('RECUS') ||
        s.includes('REJEIT')
    );
  if (allCancelled) {
    return { status: 'Cancelada', detail: 'Cancelada' };
  }

  // 2. Recebida: todas as linhas foram recebidas OU quantidade recebida atinge a solicitada
  const allReceived =
    rawStatuses.length > 0 &&
    rawStatuses.every(
      (s) =>
        s.includes('RECEB') ||
        s.includes('RECEIVED') ||
        s.includes('CONCLU') ||
        s.includes('ENTREG') ||
        s.includes('FINALIZ')
    );
  const qtyFulfilled = totalReq > 0 && totalRec >= totalReq;
  if (allReceived || qtyFulfilled) {
    return { status: 'Recebida', detail: 'Recebida em armazém' };
  }

  // 3. Pendente: "o nr de pedendes de ser ditado pelo que esta la como waiting"
  const isWaitingPO = items.some((it) => {
    const s = String(it['STATUS'] || '').toUpperCase();
    const days = Number(it['DAYS OF WAITING PO']);
    return (
      s.includes('WAITING PO') ||
      s.includes('ESPERA PO') ||
      s.includes('COTA') ||
      s.includes('FORNECEDOR') ||
      s.includes('ORÇAMENT') ||
      (!isNaN(days) && days > 0)
    );
  });

  const isWaiting = items.some((it) => {
    const s = String(it['STATUS'] || '').toUpperCase();
    const daysPO = Number(it['DAYS OF WAITING PO']);
    const daysRec = Number(it['DAYS OF WAITING RECEIVED']);
    return (
      s.includes('WAITING') ||
      s.includes('ESPERA') ||
      s.includes('PEND') ||
      s.includes('PEDENTE') ||
      (!isNaN(daysPO) && daysPO > 0) ||
      (!isNaN(daysRec) && daysRec > 0)
    );
  });

  if (isWaitingPO) {
    return { status: 'Pendente', detail: 'Waiting PO (A Espera de PO)' };
  }

  if (isWaiting) {
    return { status: 'Pendente', detail: 'Waiting (Em Espera)' };
  }

  const hasPartialRec = totalRec > 0 && totalRec < totalReq;
  return {
    status: 'Pendente',
    detail: hasPartialRec ? 'Parcialmente Recebida' : 'Waiting (Pendente)',
  };
}

/**
 * Agrupa os registos da folha RDA em requisições de compra unitárias sucessivas
 * Respeita rigorosamente os números de RDA existentes na folha RDA.
 * Se a linha não tiver número de RDA, ignora simplesmente e não carrega nada.
 */
export function consolidateUnitaryRDAs(rdas: RDARecord[]): UnitaryRDA[] {
  if (!Array.isArray(rdas) || rdas.length === 0) return [];

  // Mapa de agrupamento por Nº RDA unitário (chave formatada)
  const map = new Map<
    string,
    {
      normalized: string;
      seqNumber: number;
      rawNumbers: Set<string>;
      items: RDARecord[];
    }
  >();

  rdas.forEach((r) => {
    // Procura o Nº RDA nos vários cabeçalhos comuns
    const rawNo =
      r['Nº RDA'] ||
      r['RDA Nº'] ||
      r['RDA NR'] ||
      r['RDA'] ||
      (r as any)['NR RDA'] ||
      (r as any)['NO RDA'] ||
      (r as any)['NUMERO RDA'] ||
      (r as any)['NÚMERO RDA'] ||
      (r as any)['NUMERO DA RDA'] ||
      '';

    const { normalized, seqNumber, raw } = formatUnitaryRDANumber(rawNo);

    // Se não tiver nada, não carrega nada, ignora simplesmente!
    if (!normalized || !raw) {
      return;
    }

    const key = normalized;
    const finalSeq = seqNumber;

    if (!map.has(key)) {
      map.set(key, {
        normalized: key,
        seqNumber: finalSeq,
        rawNumbers: new Set(raw ? [raw] : []),
        items: [],
      });
    }

    const group = map.get(key)!;
    if (raw) group.rawNumbers.add(raw);
    group.items.push(r);
  });

  // Se nada foi agrupado (folha vazia ou sem Nº de RDA), não carrega nada
  if (map.size === 0) return [];

  // Converte os grupos em instâncias de UnitaryRDA
  const result: UnitaryRDA[] = [];

  map.forEach((group) => {
    let totalReq = 0;
    let totalRec = 0;
    let totalPend = 0;
    let totalMzn = 0;
    let totalEur = 0;

    let date = '';
    let requestor = '';
    let project = '';
    const materials: string[] = [];

    group.items.forEach((it) => {
      const req = Number(it['QTD REQUESTED']) || 0;
      const rec = Number(it['QTD RECEIVED']) || 0;
      const pend = Number(it['QTD PENDING']) || Math.max(0, req - rec);
      totalReq += req;
      totalRec += rec;
      totalPend += pend;

      totalMzn += Number(it['TOTAL PRICE MZN']) || 0;
      totalEur += Number(it['TOTAL PRICE EUR']) || 0;

      if (!date && it['RDA DATE']) date = String(it['RDA DATE']).trim();
      if (!requestor && it['REQUESTOR']) requestor = String(it['REQUESTOR']).trim();
      if (!project && it['PROJECT']) project = String(it['PROJECT']).trim();

      const desc = String(
        it['DESCRIPTION / SHORT TEXT'] ||
          it['DESCRIPTION'] ||
          it['DESCRICAO'] ||
          it['DESCRIÇÃO'] ||
          ''
      ).trim();
      if (desc && !materials.includes(desc)) {
        materials.push(desc);
      }
    });

    const { status, detail } = evaluateUnitaryRDAStatus(group.items, totalReq, totalRec);

    const itemsSummary =
      materials.length > 0
        ? materials.slice(0, 2).join(', ') + (materials.length > 2 ? ` (+${materials.length - 2} itens)` : '')
        : 'Sem descrição de itens';

    result.push({
      rdaNo: group.normalized,
      rawNo: Array.from(group.rawNumbers).join(', ') || group.normalized,
      seqNumber: group.seqNumber,
      date: date || '-',
      requestor: requestor || 'N/D',
      project: project || '8900',
      itemsCount: group.items.length,
      itemsSummary,
      totalQtyRequested: totalReq,
      totalQtyReceived: totalRec,
      totalQtyPending: totalPend,
      totalPriceMzn: totalMzn,
      totalPriceEur: totalEur,
      status,
      statusDetail: detail,
      items: group.items,
    });
  });

  // Ordenação sucessiva garantida: PB001, PB002, PB003...
  return result.sort((a, b) => {
    if (a.seqNumber !== b.seqNumber) {
      return a.seqNumber - b.seqNumber;
    }
    return a.rdaNo.localeCompare(b.rdaNo, undefined, { numeric: true });
  });
}

/**
 * Analisador flexível de datas (suporta ISO YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, números de série do Excel e meses em texto como "15-set.-26")
 */
export function parseDateFlexible(dateVal?: any): Date | null {
  if (!dateVal) return null;
  if (dateVal instanceof Date && !isNaN(dateVal.getTime())) return dateVal;
  if (typeof dateVal === 'number' && !isNaN(dateVal)) {
    if (dateVal > 10000 && dateVal < 100000) {
      const epoch = new Date(Date.UTC(1899, 11, 30));
      return new Date(epoch.getTime() + dateVal * 86400000);
    }
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? null : d;
  }
  const str = String(dateVal).trim();
  if (!str || str === '-' || str === '--' || str === 'null' || str === 'undefined') return null;

  // 1. ISO YYYY-MM-DD ou YYYY/MM/DD
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str)) {
    const parts = str.slice(0, 10).split(/[-/]/);
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  }

  // 2. DD/MM/YYYY ou DD-MM-YYYY ou DD.MM.YYYY
  if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/.test(str)) {
    const parts = str.split(/[/.-]/);
    const d = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
    return isNaN(d.getTime()) ? null : d;
  }

  // 3. DD/MM/YY ou DD-MM-YY
  if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2}$/.test(str)) {
    const parts = str.split(/[/.-]/);
    const yr = Number(parts[2]) > 50 ? 1900 + Number(parts[2]) : 2000 + Number(parts[2]);
    const d = new Date(yr, Number(parts[1]) - 1, Number(parts[0]));
    return isNaN(d.getTime()) ? null : d;
  }

  // 4. Mês em texto "15-set.-26" / "15-set-2026" / "15-set.-2026"
  const monthMap: Record<string, number> = {
    jan: 0, fev: 1, feb: 1, mar: 2, abr: 3, apr: 3,
    mai: 4, may: 4, jun: 5, jul: 6, ago: 7, aug: 7,
    set: 8, sep: 8, out: 9, oct: 9, nov: 10, dez: 11, dec: 11,
  };
  const textualMatch = str.match(/^(\d{1,2})[\s\-_./]+([a-zA-Z]{3,4})\.?[\s\-_./]+(\d{2,4})$/i);
  if (textualMatch) {
    const day = Number(textualMatch[1]);
    const mStr = textualMatch[2].toLowerCase().slice(0, 3);
    const mIdx = monthMap[mStr];
    let yr = Number(textualMatch[3]);
    if (yr < 100) yr = yr > 50 ? 1900 + yr : 2000 + yr;
    if (mIdx !== undefined) {
      const d = new Date(yr, mIdx, day);
      return isNaN(d.getTime()) ? null : d;
    }
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Calcula a contagem automática de dias entre a data de emissão da RDA e uma data alvo (PO DATE ou RECEPTION DATE).
 * Se a data alvo não tiver sido introduzida, conta automaticamente até à data atual (hoje).
 */
export function calculateDaysDifference(startDateVal?: any, endDateVal?: any): number {
  const dStart = parseDateFlexible(startDateVal);
  if (!dStart) return 0;
  
  const dEnd = endDateVal ? parseDateFlexible(endDateVal) : new Date();
  const effectiveEnd = dEnd || new Date();
  
  const startDay = new Date(dStart.getFullYear(), dStart.getMonth(), dStart.getDate()).getTime();
  const endDay = new Date(effectiveEnd.getFullYear(), effectiveEnd.getMonth(), effectiveEnd.getDate()).getTime();
  
  const diffMs = endDay - startDay;
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

