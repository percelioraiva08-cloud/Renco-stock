import jsPDF from 'jspdf';
import { EquipamentoRecord } from '../types';

export type DamageReportLanguage = 'pt' | 'en';

export type EmployeeRoleKey =
  | 'mechanic'
  | 'electro_mechanic'
  | 'metalworker'
  | 'helper'
  | 'other'
  | '';

export type DamagedItemTypeKey =
  | 'hand_tool'
  | 'power_tool'
  | 'equipment'
  | 'part_component'
  | 'measuring_instrument'
  | '';

export type ConditionBeforeUseKey = 'new' | 'good' | 'fair' | 'already_worn' | '';

export interface DamageReportFormData {
  // Header metadata (Sheet 1 & Sheet 2)
  reportNumberSeq: string; // e.g. "0001" -> RD-0001 / 2026
  reportYearShort: string; // e.g. "26" -> / 2026
  dateIso: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
  warehouseWorkshop: string; // Armazém / Oficina
  storekeeperName: string; // Armazenista (Sheet 2)

  // Section 1: Employee Identification
  employeeName: string;
  employeeRole: EmployeeRoleKey;
  employeeRoleOther: string;
  supervisorName: string;

  // Section 2: Damaged Item Identification
  internalCode: string;
  itemDescription: string;
  brandModel: string;
  serialNo: string;
  itemType: DamagedItemTypeKey;
  quantityDamaged: string;
  acquisitionDate: string;
  conditionBeforeUse: ConditionBeforeUseKey;

  // Section 3: Circumstances of the Incident
  damageDateIso: string;
  damageTimeStr: string;
  exactLocation: string;
  vehicleMachine: string;
  workOrderNo: string;
}

export const DAMAGE_REPORT_FIXED_PREFIX = 'RD-8900-';
const SEQ_STORAGE_KEY = 'renco_damage_report_seq_v3';

/**
 * Returns current date & time parts in Africa/Maputo (UTC+2)
 */
export function getNowMaputoParts(): {
  dateIso: string;
  timeStr: string;
  day: string;
  month: string;
  yearShort: string;
  yearFull: string;
} {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Maputo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    const yyyy = get('year') || String(now.getFullYear());
    const mm = get('month') || String(now.getMonth() + 1).padStart(2, '0');
    const dd = get('day') || String(now.getDate()).padStart(2, '0');
    const hh = get('hour') || String(now.getHours()).padStart(2, '0');
    const min = get('minute') || String(now.getMinutes()).padStart(2, '0');

    return {
      dateIso: `${yyyy}-${mm}-${dd}`,
      timeStr: `${hh}:${min}`,
      day: dd,
      month: mm,
      yearShort: yyyy.slice(-2),
      yearFull: yyyy,
    };
  } catch {
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return {
      dateIso: `${yyyy}-${mm}-${dd}`,
      timeStr: `${hh}:${min}`,
      day: dd,
      month: mm,
      yearShort: yyyy.slice(-2),
      yearFull: yyyy,
    };
  }
}

export function resolveYearFull(yearOrDateIso?: string): string {
  const clean = String(yearOrDateIso || '').trim();
  const isoMatch = clean.match(/^(\d{4})-\d{2}-\d{2}$/);
  if (isoMatch) return isoMatch[1];
  if (/^\d{4}$/.test(clean)) return clean;
  if (/^\d{2}$/.test(clean)) return `20${clean}`;
  return getNowMaputoParts().yearFull;
}

/**
 * Formats the 3-digit sequential number (001, 002, 003...) used after fixed RD-8900-
 */
export function formatSeqCounter(counter: number): string {
  const safeCounter = Math.max(1, Math.floor(Number(counter) || 1));
  return String(safeCounter).padStart(3, '0');
}

export function extractCounterFromSeqCode(seqStr: string): number {
  const clean = String(seqStr || '').trim().replace(/^RD-8900-/i, '');
  if (!clean) return 0;
  const digits = clean.replace(/\D/g, '');
  return digits ? parseInt(digits, 10) || 0 : 0;
}

function readLocalCounterMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SEQ_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.byYear === 'object' && parsed.byYear !== null) {
        return { ...parsed.byYear };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function writeLocalCounterMap(byYear: Record<string, number>): void {
  try {
    localStorage.setItem(SEQ_STORAGE_KEY, JSON.stringify({ byYear }));
  } catch {
    // ignore storage errors
  }
}

export function peekNextDamageReportSeq(yearOrDateIso?: string): string {
  const targetYear = resolveYearFull(yearOrDateIso);
  const map = readLocalCounterMap();
  const lastCounter = Number(map[targetYear]) || 0;
  return formatSeqCounter(lastCounter + 1);
}

export function commitDamageReportSeq(
  seqStr: string,
  yearOrDateIso?: string
): void {
  const counter = extractCounterFromSeqCode(seqStr);
  if (!Number.isFinite(counter) || counter <= 0) return;

  const targetYear = resolveYearFull(yearOrDateIso);
  const map = readLocalCounterMap();
  const prev = Number(map[targetYear]) || 0;
  map[targetYear] = Math.max(prev, counter);
  writeLocalCounterMap(map);
}

export async function syncNextDamageReportSeqFromServer(
  yearOrDateIso: string
): Promise<{ seqCode: string; yearShort: string; yearFull: string; nextCounter: number } | null> {
  const targetYear = resolveYearFull(yearOrDateIso);
  try {
    const res = await fetch(
      `/api/damage-reports/next-number?year=${encodeURIComponent(targetYear)}`,
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.success) return null;

    const serverNextCounter = Math.max(1, Number(json.nextCounter) || 1);
    const localMap = readLocalCounterMap();
    const localNextCounter = (Number(localMap[targetYear]) || 0) + 1;
    const mergedNextCounter = Math.max(serverNextCounter, localNextCounter);

    if (serverNextCounter - 1 > (Number(localMap[targetYear]) || 0)) {
      localMap[targetYear] = serverNextCounter - 1;
      writeLocalCounterMap(localMap);
    }

    return {
      seqCode: formatSeqCounter(mergedNextCounter),
      yearShort: targetYear.slice(-2),
      yearFull: targetYear,
      nextCounter: mergedNextCounter,
    };
  } catch {
    return null;
  }
}

export async function commitDamageReportSeqToServer(
  yearOrDateIso: string,
  seqStr: string
): Promise<{ nextSeqCode: string; nextCounter: number } | null> {
  const targetYear = resolveYearFull(yearOrDateIso);
  const counter = extractCounterFromSeqCode(seqStr);
  commitDamageReportSeq(seqStr, targetYear);

  try {
    const res = await fetch('/api/damage-reports/consume-number', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        yearFull: targetYear,
        seqStr,
        counter: counter > 0 ? counter : undefined,
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || !json.success) return null;

    const committed = Number(json.committedCounter) || counter;
    if (committed > 0) {
      const localMap = readLocalCounterMap();
      localMap[targetYear] = Math.max(Number(localMap[targetYear]) || 0, committed);
      writeLocalCounterMap(localMap);
    }

    return {
      nextSeqCode: String(json.nextSeqCode || peekNextDamageReportSeq(targetYear)),
      nextCounter: Number(json.nextCounter) || committed + 1,
    };
  } catch {
    return null;
  }
}

export function formatWarehouseDisplay(warehouseContext?: string): string {
  const raw = String(warehouseContext || '').trim().toUpperCase();
  if (!raw || raw === 'ALL') return 'Armazém / Oficina Pemba';
  if (raw === 'PEMBA') return 'Armazém / Oficina Pemba';
  if (raw === 'AFUNGI') return 'Armazém / Oficina Afungi';
  if (raw === 'MAPUTO') return 'Armazém / Oficina Maputo';
  return warehouseContext || '';
}

export function buildInitialDamageReportData(options?: {
  equipment?: EquipamentoRecord | null;
  warehouseContext?: string;
  storekeeperName?: string;
}): DamageReportFormData {
  const now = getNowMaputoParts();
  const nextSeq = peekNextDamageReportSeq(now.dateIso);
  const eq = options?.equipment || null;

  const baseWarehouse = formatWarehouseDisplay(options?.warehouseContext);
  const eqLocation = eq ? [eq.PROJECT, eq.LOCATION].filter(Boolean).join(' - ') : '';

  const internalCode = eq
    ? String(eq['Asset Nº'] || eq['Fleet Nº'] || eq.ITEM || '').trim()
    : '';
  const itemDescription = eq
    ? [
        String(eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '').trim(),
        eq.CAPACITY ? `(${String(eq.CAPACITY).trim()})` : '',
      ]
        .filter(Boolean)
        .join(' ')
    : '';
  const brandModel = eq
    ? [String(eq.Brand || '').trim(), String(eq.Model || '').trim()].filter(Boolean).join(' / ')
    : '';
  const serialNo = eq ? String(eq['Serial-Nº'] || '').trim() : '';
  const acquisitionDate = eq
    ? String(eq['MANUFACTURE YEAR'] || eq.Year || eq['MOB DATE'] || '').trim()
    : '';
  const vehicleMachine = eq
    ? [String(eq['Fleet Nº'] || '').trim(), String(eq['Plate-Nº'] || '').trim()]
        .filter(Boolean)
        .join(' / ')
    : '';

  return {
    reportNumberSeq: nextSeq,
    reportYearShort: now.yearShort,
    dateIso: now.dateIso,
    timeStr: now.timeStr,
    warehouseWorkshop: baseWarehouse,
    storekeeperName: options?.storekeeperName || '',

    employeeName: '',
    employeeRole: '',
    employeeRoleOther: '',
    supervisorName: '',

    internalCode,
    itemDescription,
    brandModel,
    serialNo,
    itemType: eq ? 'equipment' : '',
    quantityDamaged: eq ? '1' : '',
    acquisitionDate,
    conditionBeforeUse: '',

    damageDateIso: now.dateIso,
    damageTimeStr: now.timeStr,
    exactLocation: eqLocation,
    vehicleMachine,
    workOrderNo: '',
  };
}

export function formatIsoDateParts(iso: string): { dd: string; mm: string; yyyy: string } {
  const clean = String(iso || '').trim();
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return { dd: m[3], mm: m[2], yyyy: m[1] };
  return { dd: '', mm: '', yyyy: '' };
}

export function formatTimeParts(timeStr: string): { hh: string; min: string } {
  const clean = String(timeStr || '').trim();
  const m = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return { hh: m[1].padStart(2, '0'), min: m[2] };
  return { hh: '', min: '' };
}

export function formatReportNoDisplay(
  seq: string,
  yearShort: string,
  blankMode = false
): string {
  if (blankMode) return `${DAMAGE_REPORT_FIXED_PREFIX}____ / 20___`;
  const s = String(seq || '').trim().replace(/^RD-8900-/i, '');
  const y = String(yearShort || '').trim();
  return `${DAMAGE_REPORT_FIXED_PREFIX}${s || '___'} / 20${y || '___'}`;
}

export function formatDateDisplay(iso: string, blankMode = false): string {
  if (blankMode) return '____ / ____ / ________';
  const { dd, mm, yyyy } = formatIsoDateParts(iso);
  if (!dd && !mm && !yyyy) return '____ / ____ / ________';
  return `${dd || '____'} / ${mm || '____'} / ${yyyy || '________'}`;
}

export function formatTimeDisplay(timeStr: string, blankMode = false): string {
  if (blankMode) return '____ : ____';
  const { hh, min } = formatTimeParts(timeStr);
  if (!hh && !min) return '____ : ____';
  return `${hh || '____'} : ${min || '____'}`;
}

export const ORIGINAL_TEMPLATE_PATHS: Record<DamageReportLanguage, string> = {
  pt: '/assets/aistudio/Relatorio_Dano_RENCO_v3_f7658c28.pdf',
  en: '/assets/aistudio/Damage_Report_RENCO_EN_v2_a7473f2b.pdf',
};

export interface DamageReportDictionary {
  title: string;
  sheet1Subtitle: string;
  sheet2Subtitle: string;
  meta: {
    reportNo: string;
    date: string;
    time: string;
    warehouse: string;
    storekeeper: string;
  };
  s1: {
    heading: string;
    fullName: string;
    role: string;
    roles: {
      mechanic: string;
      electro_mechanic: string;
      metalworker: string;
      helper: string;
      other: string;
    };
    supervisor: string;
  };
  s2: {
    heading: string;
    internalCode: string;
    description: string;
    brandModel: string;
    serialNo: string;
    type: string;
    types: {
      hand_tool: string;
      power_tool: string;
      equipment: string;
      part_component: string;
      measuring_instrument: string;
    };
    quantity: string;
    acquisitionDate: string;
    condition: string;
    conditions: {
      new: string;
      good: string;
      fair: string;
      already_worn: string;
    };
  };
  s3: {
    heading: string;
    dateTime: string;
    atWord: string;
    exactLocation: string;
    vehicleMachine: string;
    workOrder: string;
  };
  s4: {
    heading: string;
    row1: [string, string, string, string];
    row2: [string, string, string, string];
    row3: [string, string, string];
  };
  s5: {
    heading: string;
    cols: [
      { title: string; items: string[] },
      { title: string; items: string[] },
      { title: string; items: string[] },
      { title: string; items: string[] }
    ];
    mainCause: string;
  };
  s6: {
    heading: string;
    hint: string;
  };
  s7: {
    heading: string;
    line1: string;
    line2: string;
  };
  s8: {
    heading: string;
    colRole: string;
    colName: string;
    colSignature: string;
    colDate: string;
    rowEmployee: string;
    rowSupervisor: string;
  };
  p2s1: {
    heading: string;
    employeeName: string;
    internalCode: string;
    description: string;
    workOrder: string;
    receivedAtWarehouse: string;
    yes: string;
    no: string;
    condition: string;
  };
  p2s2: {
    heading: string;
    colSeverity: string;
    colDescription: string;
    colTick: string;
    rows: Array<[string, string]>;
    qAccident: string;
    qOtherDamage: string;
    no: string;
    yes: string;
    details: string;
  };
  p2s3: {
    heading: string;
    optionsRow1: [string, string, string];
    optionsRow2: [string, string, string];
    colCosts: string;
    colAmount: string;
    costRows: [string, string, string, string];
  };
  p2s4: {
    heading: string;
    colDecision: string;
    colTick: string;
    decisions: string[];
    remarks: string;
  };
  p2s5: {
    heading: string;
    rowStorekeeper: string;
    rowWarehouseManager: string;
  };
  footer: string;
}

export const DAMAGE_REPORT_I18N: Record<DamageReportLanguage, DamageReportDictionary> = {
  pt: {
    title: 'RELATÓRIO DE DANO DE FERRAMENTA / PEÇA',
    sheet1Subtitle: 'Folha 1 de 2: a preencher pelo Colaborador  |  Controlo de Armazém e Oficina',
    sheet2Subtitle: 'Folha 2 de 2: a preencher pelo Armazenista  |  Controlo de Armazém e Oficina',
    meta: {
      reportNo: 'Nº do Relatório',
      date: 'Data',
      time: 'Hora',
      warehouse: 'Armazém / Oficina',
      storekeeper: 'Armazenista',
    },
    s1: {
      heading: '1. Identificação do Colaborador',
      fullName: 'Nome completo',
      role: 'Função / Cargo',
      roles: {
        mechanic: 'Mecânico',
        electro_mechanic: 'Eletro-Mecânico',
        metalworker: 'Serralheiro',
        helper: 'Ajudante',
        other: 'Outro:',
      },
      supervisor: 'Chefe directo / Supervisor',
    },
    s2: {
      heading: '2. Identificação do Item Danificado',
      internalCode: 'Código interno / Nº de inventário',
      description: 'Descrição do item',
      brandModel: 'Marca / Modelo',
      serialNo: 'Nº de série',
      type: 'Tipo',
      types: {
        hand_tool: 'Ferramenta manual',
        power_tool: 'Ferramenta eléctrica',
        equipment: 'Equipamento',
        part_component: 'Peça / Componente',
        measuring_instrument: 'Instrumento de medição',
      },
      quantity: 'Quantidade danificada',
      acquisitionDate: 'Data de aquisição (aprox.)',
      condition: 'Estado antes do uso',
      conditions: {
        new: 'Novo',
        good: 'Bom',
        fair: 'Regular',
        already_worn: 'Já desgastado',
      },
    },
    s3: {
      heading: '3. Circunstâncias da Ocorrência',
      dateTime: 'Data e hora do dano',
      atWord: 'às',
      exactLocation: 'Local exacto',
      vehicleMachine: 'Viatura / Máquina em intervenção (matrícula / nº)',
      workOrder: 'Ordem de Trabalho (OT) nº',
    },
    s4: {
      heading: '4. Tipo de Dano',
      row1: [
        'Quebrado / Partido',
        'Rachado / Fissurado',
        'Deformado / Torcido',
        'Rosca / Cabeça espanada',
      ],
      row2: [
        'Desgaste excessivo',
        'Queimado / Sobreaquecido',
        'Corrosão / Ferrugem',
        'Falha eléctrica',
      ],
      row3: ['Perdido', 'Roubado', 'Outro: ______________________________'],
    },
    s5: {
      heading: '5. Causas Prováveis (assinalar todas as aplicáveis)',
      cols: [
        {
          title: 'Humana',
          items: [
            'Uso incorreto ou fora da finalidade',
            'Falta de treino ou formação',
            'Descuido / Falta de atenção',
            'Queda ou impacto',
            'Excesso de força aplicada',
          ],
        },
        {
          title: 'Material',
          items: [
            'Desgaste natural por uso',
            'Defeito de fabrico',
            'Ferramenta de baixa qualidade',
            'Falta de manutenção / lubrificação',
          ],
        },
        {
          title: 'Operacional',
          items: [
            'Ferramenta inadequada para o trabalho',
            'Sobrecarga / Uso contínuo excessivo',
            'Pressa / Prazo apertado',
            'Peça ou equipamento já com defeito prévio',
          ],
        },
        {
          title: 'Ambiental / Outra',
          items: [
            'Armazenamento inadequado',
            'Humidade / Calor / Poeira',
            'Mau estado do local de trabalho',
            'Outra: ________________',
          ],
        },
      ],
      mainCause: 'Causa principal identificada:',
    },
    s6: {
      heading: '6. Descrição Detalhada do Ocorrido',
      hint: '(O colaborador descreve com as suas palavras o que aconteceu, passo a passo.)',
    },
    s7: {
      heading: '7. Declaração do Colaborador',
      line1:
        'Declaro que as informações acima são verdadeiras e que fui informado(a) do registo desta ocorrência no controlo do armazém.',
      line2: 'Entregar esta folha ao Armazém, que preenche a Folha 2.',
    },
    s8: {
      heading: '8. Assinaturas',
      colRole: 'Função',
      colName: 'Nome',
      colSignature: 'Assinatura',
      colDate: 'Data',
      rowEmployee: 'Colaborador / Mecânico',
      rowSupervisor: 'Chefe / Supervisor',
    },
    p2s1: {
      heading: '1. Referência da Folha 1',
      employeeName: 'Nome do colaborador',
      internalCode: 'Código interno / Nº de inventário do item',
      description: 'Descrição do item',
      workOrder: 'Nº da Ordem de Trabalho (OT)',
      receivedAtWarehouse: 'Item recebido no armazém',
      yes: 'Sim',
      no: 'Não',
      condition: 'Estado:',
    },
    p2s2: {
      heading: '2. Avaliação do Dano',
      colSeverity: 'Gravidade',
      colDescription: 'Descrição',
      colTick: 'Assinalar',
      rows: [
        ['Leve', 'Reparável no local, sem custo relevante'],
        ['Moderado', 'Reparável com custo ou envio a assistência técnica'],
        ['Grave', 'Irrecuperável, requer substituição'],
        ['Crítico', 'Dano a terceiros, viatura ou risco de segurança'],
      ],
      qAccident: 'Houve acidente ou lesão pessoal?',
      qOtherDamage: 'Houve dano a outras peças, viatura ou equipamento?',
      no: 'Não',
      yes: 'Sim',
      details: 'Detalhar:',
    },
    p2s3: {
      heading: '3. Destino do Item e Custos',
      optionsRow1: [
        'Reparar internamente',
        'Enviar para assistência técnica',
        'Substituir por novo',
      ],
      optionsRow2: [
        'Accionar garantia',
        'Abater do inventário (sucata)',
        'Aguardar inspecção',
      ],
      colCosts: 'Custos',
      colAmount: 'Valor (MZN)',
      costRows: [
        'Custo de reparação',
        'Custo de substituição',
        'Outros custos (paragem, transporte)',
        'Total estimado',
      ],
    },
    p2s4: {
      heading: '4. Responsabilização e Decisão',
      colDecision: 'Decisão da chefia',
      colTick: 'Assinalar',
      decisions: [
        'Sem responsabilização (desgaste normal / defeito de fabrico)',
        'Advertência verbal / registo no processo',
        'Advertência escrita',
        'Reposição parcial do valor pelo colaborador',
        'Reposição total do valor pelo colaborador',
        'Encaminhado para Recursos Humanos',
      ],
      remarks: 'Observações:',
    },
    p2s5: {
      heading: '5. Assinaturas',
      rowStorekeeper: 'Armazenista',
      rowWarehouseManager: 'Responsável do Armazém',
    },
    footer: 'Via 1: Armazém   |   Via 2: Colaborador   |   Via 3: Chefia / RH',
  },

  en: {
    title: 'TOOL / PART DAMAGE REPORT',
    sheet1Subtitle: 'Sheet 1 of 2: to be completed by the Employee  |  Warehouse & Workshop Control',
    sheet2Subtitle: 'Sheet 2 of 2: to be completed by the Storekeeper  |  Warehouse & Workshop Control',
    meta: {
      reportNo: 'Report No.',
      date: 'Date',
      time: 'Time',
      warehouse: 'Warehouse / Workshop',
      storekeeper: 'Storekeeper',
    },
    s1: {
      heading: '1. Employee Identification',
      fullName: 'Full name',
      role: 'Job title / Role',
      roles: {
        mechanic: 'Mechanic',
        electro_mechanic: 'Electro-Mechanic',
        metalworker: 'Metalworker',
        helper: 'Helper',
        other: 'Other:',
      },
      supervisor: 'Direct manager / Supervisor',
    },
    s2: {
      heading: '2. Damaged Item Identification',
      internalCode: 'Internal code / Inventory No.',
      description: 'Item description',
      brandModel: 'Brand / Model',
      serialNo: 'Serial No.',
      type: 'Type',
      types: {
        hand_tool: 'Hand tool',
        power_tool: 'Power tool',
        equipment: 'Equipment',
        part_component: 'Part / Component',
        measuring_instrument: 'Measuring instrument',
      },
      quantity: 'Quantity damaged',
      acquisitionDate: 'Acquisition date (approx.)',
      condition: 'Condition before use',
      conditions: {
        new: 'New',
        good: 'Good',
        fair: 'Fair',
        already_worn: 'Already worn',
      },
    },
    s3: {
      heading: '3. Circumstances of the Incident',
      dateTime: 'Date and time of damage',
      atWord: 'at',
      exactLocation: 'Exact location',
      vehicleMachine: 'Vehicle / Machine (plate / No.)',
      workOrder: 'Work Order (WO) No.',
    },
    s4: {
      heading: '4. Type of Damage',
      row1: ['Broken / Snapped', 'Cracked', 'Deformed / Bent', 'Stripped thread / head'],
      row2: ['Excessive wear', 'Burnt / Overheated', 'Corrosion / Rust', 'Electrical failure'],
      row3: ['Lost', 'Stolen', 'Other: ______________________________'],
    },
    s5: {
      heading: '5. Probable Causes (tick all that apply)',
      cols: [
        {
          title: 'Human',
          items: [
            'Incorrect use / off-purpose use',
            'Lack of training',
            'Carelessness / Inattention',
            'Drop or impact',
            'Excessive force applied',
          ],
        },
        {
          title: 'Material',
          items: [
            'Normal wear from use',
            'Manufacturing defect',
            'Low-quality tool',
            'Lack of maintenance / lubrication',
          ],
        },
        {
          title: 'Operational',
          items: [
            'Wrong tool for the job',
            'Overload / Excessive use',
            'Rush / Tight deadline',
            'Part or equipment already faulty',
          ],
        },
        {
          title: 'Environmental / Other',
          items: [
            'Improper storage',
            'Humidity / Heat / Dust',
            'Poor workplace condition',
            'Other: ________________',
          ],
        },
      ],
      mainCause: 'Main cause identified:',
    },
    s6: {
      heading: '6. Detailed Description of the Incident',
      hint: '(The employee describes in their own words what happened, step by step.)',
    },
    s7: {
      heading: '7. Employee Declaration',
      line1:
        'I declare that the information above is true and that I have been informed this incident is recorded in the warehouse control system.',
      line2: 'Hand this sheet to the Warehouse, which completes Sheet 2.',
    },
    s8: {
      heading: '8. Signatures',
      colRole: 'Role',
      colName: 'Name',
      colSignature: 'Signature',
      colDate: 'Date',
      rowEmployee: 'Employee / Mechanic',
      rowSupervisor: 'Manager / Supervisor',
    },
    p2s1: {
      heading: '1. Reference from Sheet 1',
      employeeName: 'Employee name',
      internalCode: 'Internal code / Item inventory No.',
      description: 'Item description',
      workOrder: 'Work Order (WO) No.',
      receivedAtWarehouse: 'Item received at warehouse',
      yes: 'Yes',
      no: 'No',
      condition: 'Condition:',
    },
    p2s2: {
      heading: '2. Damage Assessment',
      colSeverity: 'Severity',
      colDescription: 'Description',
      colTick: 'Tick',
      rows: [
        ['Minor', 'Repairable on site, no significant cost'],
        ['Moderate', 'Repairable at a cost or via external service'],
        ['Severe', 'Beyond repair, replacement required'],
        ['Critical', 'Damage to third parties, vehicle or safety risk'],
      ],
      qAccident: 'Was there an accident or personal injury?',
      qOtherDamage: 'Was other parts, a vehicle or equipment damaged?',
      no: 'No',
      yes: 'Yes',
      details: 'Details:',
    },
    p2s3: {
      heading: '3. Item Disposition and Costs',
      optionsRow1: ['Repair in-house', 'Send to external service', 'Replace with new'],
      optionsRow2: ['Claim warranty', 'Write off inventory (scrap)', 'Pending inspection'],
      colCosts: 'Costs',
      colAmount: 'Amount (MZN)',
      costRows: [
        'Repair cost',
        'Replacement cost',
        'Other costs (downtime, transport)',
        'Estimated total',
      ],
    },
    p2s4: {
      heading: '4. Accountability and Decision',
      colDecision: 'Management decision',
      colTick: 'Tick',
      decisions: [
        'No liability (normal wear / manufacturing defect)',
        'Verbal warning / recorded in file',
        'Written warning',
        'Partial reimbursement by employee',
        'Full reimbursement by employee',
        'Referred to Human Resources',
      ],
      remarks: 'Remarks:',
    },
    p2s5: {
      heading: '5. Signatures',
      rowStorekeeper: 'Storekeeper',
      rowWarehouseManager: 'Warehouse Manager',
    },
    footer: 'Copy 1: Warehouse   |   Copy 2: Employee   |   Copy 3: Management / HR',
  },
};

/**
 * Generates an exact 2-page A4 Portrait vector PDF matching the official RENCO
 * Tool / Part Damage Report templates (PT or EN), with all filled form fields.
 */
export function generateDamageReportPdf(
  data: DamageReportFormData,
  lang: DamageReportLanguage,
  blankMode = false
): void {
  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const t = DAMAGE_REPORT_I18N[lang];

  const ORANGE: [number, number, number] = [235, 90, 12];
  const DARK: [number, number, number] = [34, 34, 34];
  const TINT: [number, number, number] = [251, 242, 235];
  const BORDER: [number, number, number] = [190, 190, 190];
  const TEXT: [number, number, number] = [25, 25, 25];
  const MUTED: [number, number, number] = [75, 75, 75];
  const WHITE: [number, number, number] = [255, 255, 255];

  const ML = 12; // left margin mm
  const PW = 186; // printable width (210 - 24)

  const val = (v: string) => (blankMode ? '' : String(v || '').trim());

  const drawCheckbox = (x: number, y: number, checked = false, size = 2.6) => {
    doc.setDrawColor(...TEXT);
    doc.setLineWidth(0.28);
    doc.setFillColor(...WHITE);
    doc.rect(x, y - size + 0.35, size, size, 'FD');
    if (checked && !blankMode) {
      doc.setDrawColor(...ORANGE);
      doc.setLineWidth(0.45);
      doc.line(x + 0.45, y - size / 2 + 0.35, x + size * 0.42, y + 0.05);
      doc.line(x + size * 0.42, y + 0.05, x + size - 0.35, y - size + 0.75);
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.22);
    }
  };

  const drawHeader = (subtitle: string) => {
    // RENCO wordmark (bold italic orange matching official template)
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(26);
    doc.setTextColor(...ORANGE);
    doc.text('RENCO', ML, 18.5);

    // Title right-aligned
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    doc.setTextColor(...DARK);
    doc.text(t.title, ML + PW, 13.5, { align: 'right' });

    // Subtitle right-aligned
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...ORANGE);
    doc.text(subtitle, ML + PW, 18.5, { align: 'right' });

    // Thick orange rule
    doc.setDrawColor(...ORANGE);
    doc.setLineWidth(0.85);
    doc.line(ML, 21.5, ML + PW, 21.5);
  };

  const drawSectionBar = (y: number, title: string): number => {
    const h = 5.4;
    doc.setFillColor(...ORANGE);
    doc.rect(ML, y, PW, h, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...WHITE);
    doc.text(title, ML + 2.2, y + 3.8);
    return y + h;
  };

  const drawMetaTable = (y: number, fourthColLabel: string, fourthColValue: string): number => {
    const colW = [42, 46, 32, 66]; // sum = 186
    const h1 = 5.2;
    const h2 = 6.2;

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.22);

    const headers = [t.meta.reportNo, t.meta.date, t.meta.time, fourthColLabel];
    const values = [
      formatReportNoDisplay(data.reportNumberSeq, data.reportYearShort, blankMode),
      formatDateDisplay(data.dateIso, blankMode),
      formatTimeDisplay(data.timeStr, blankMode),
      val(fourthColValue),
    ];

    let cx = ML;
    for (let i = 0; i < 4; i++) {
      doc.setFillColor(...TINT);
      doc.rect(cx, y, colW[i], h1, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(...DARK);
      doc.text(headers[i], cx + 2, y + 3.6);

      doc.setFillColor(...WHITE);
      doc.rect(cx, y + h1, colW[i], h2, 'FD');
      doc.setFont('helvetica', i === 0 ? 'bold' : 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...TEXT);
      const cellTxt = doc.splitTextToSize(values[i], colW[i] - 3.5)[0] || '';
      doc.text(cellTxt, cx + 2, y + h1 + 4.2);

      cx += colW[i];
    }

    return y + h1 + h2 + 2.2;
  };

  const drawKvRow = (
    y: number,
    label: string,
    value: string,
    rowH = 5.8,
    labelW = 54,
    customRight?: (rx: number, ry: number, rw: number, rh: number) => void
  ): number => {
    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.22);

    doc.setFillColor(...TINT);
    doc.rect(ML, y, labelW, rowH, 'FD');

    doc.setFillColor(...WHITE);
    doc.rect(ML + labelW, y, PW - labelW, rowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...DARK);
    const labelLines = doc.splitTextToSize(label, labelW - 3.5);
    const labelStartY =
      labelLines.length > 1 ? y + 3.2 : y + rowH / 2 + 1.1;
    doc.text(labelLines, ML + 2, labelStartY);

    if (customRight) {
      customRight(ML + labelW, y, PW - labelW, rowH);
    } else if (value) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(...TEXT);
      const valLines = doc.splitTextToSize(value, PW - labelW - 4);
      doc.text(valLines[0] || '', ML + labelW + 2.2, y + rowH / 2 + 1.1);
    }

    return y + rowH;
  };

  // =========================================================================
  // PAGE 1: SHEET 1 OF 2 (EMPLOYEE)
  // =========================================================================
  drawHeader(t.sheet1Subtitle);
  let y = 25;

  y = drawMetaTable(y, t.meta.warehouse, data.warehouseWorkshop);

  // 1. Employee Identification
  y = drawSectionBar(y, t.s1.heading);
  y = drawKvRow(y, t.s1.fullName, val(data.employeeName), 5.8);
  y = drawKvRow(y, t.s1.role, '', 9.2, 54, (rx, ry) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...TEXT);
    let cx = rx + 2.2;
    const line1Y = ry + 3.8;
    const items: Array<{ key: EmployeeRoleKey; label: string }> = [
      { key: 'mechanic', label: t.s1.roles.mechanic },
      { key: 'electro_mechanic', label: t.s1.roles.electro_mechanic },
      { key: 'metalworker', label: t.s1.roles.metalworker },
      { key: 'helper', label: t.s1.roles.helper },
    ];
    for (const item of items) {
      doc.text(item.label, cx, line1Y);
      const w = doc.getTextWidth(item.label);
      drawCheckbox(cx + w + 1.3, line1Y, data.employeeRole === item.key, 2.4);
      cx += w + 6.5;
    }
    doc.text(t.s1.roles.other, cx, line1Y);
    const otherText = val(data.employeeRoleOther);
    if (otherText) {
      doc.setFont('helvetica', 'bold');
      doc.text(otherText.slice(0, 48), rx + 2.2, ry + 7.7);
      doc.setFont('helvetica', 'normal');
    } else {
      doc.setDrawColor(...MUTED);
      doc.setLineWidth(0.2);
      doc.line(rx + 2.2, ry + 7.9, rx + 42, ry + 7.9);
    }
  });
  y = drawKvRow(y, t.s1.supervisor, val(data.supervisorName), 5.8);
  y += 2.2;

  // 2. Damaged Item Identification
  y = drawSectionBar(y, t.s2.heading);
  y = drawKvRow(y, t.s2.internalCode, val(data.internalCode), 5.5);
  y = drawKvRow(y, t.s2.description, val(data.itemDescription), 5.5);
  y = drawKvRow(y, t.s2.brandModel, val(data.brandModel), 5.5);
  y = drawKvRow(y, t.s2.serialNo, val(data.serialNo), 5.5);
  y = drawKvRow(y, t.s2.type, '', 9.2, 54, (rx, ry) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT);

    const row1: Array<{ key: DamagedItemTypeKey; label: string }> = [
      { key: 'hand_tool', label: t.s2.types.hand_tool },
      { key: 'power_tool', label: t.s2.types.power_tool },
      { key: 'equipment', label: t.s2.types.equipment },
    ];
    let cx = rx + 2.2;
    const l1 = ry + 3.6;
    for (const item of row1) {
      doc.text(item.label, cx, l1);
      const w = doc.getTextWidth(item.label);
      drawCheckbox(cx + w + 1.2, l1, data.itemType === item.key, 2.35);
      cx += w + 6.8;
    }

    const row2: Array<{ key: DamagedItemTypeKey; label: string }> = [
      { key: 'part_component', label: t.s2.types.part_component },
      { key: 'measuring_instrument', label: t.s2.types.measuring_instrument },
    ];
    cx = rx + 2.2;
    const l2 = ry + 7.6;
    for (const item of row2) {
      doc.text(item.label, cx, l2);
      const w = doc.getTextWidth(item.label);
      drawCheckbox(cx + w + 1.2, l2, data.itemType === item.key, 2.35);
      cx += w + 6.8;
    }
  });
  y = drawKvRow(y, t.s2.quantity, val(data.quantityDamaged), 5.5);
  y = drawKvRow(y, t.s2.acquisitionDate, val(data.acquisitionDate), 5.5);
  y = drawKvRow(y, t.s2.condition, '', 5.8, 54, (rx, ry) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...TEXT);
    const items: Array<{ key: ConditionBeforeUseKey; label: string }> = [
      { key: 'new', label: t.s2.conditions.new },
      { key: 'good', label: t.s2.conditions.good },
      { key: 'fair', label: t.s2.conditions.fair },
      { key: 'already_worn', label: t.s2.conditions.already_worn },
    ];
    let cx = rx + 2.2;
    const ly = ry + 3.9;
    for (const item of items) {
      doc.text(item.label, cx, ly);
      const w = doc.getTextWidth(item.label);
      drawCheckbox(cx + w + 1.2, ly, data.conditionBeforeUse === item.key, 2.35);
      cx += w + 7.5;
    }
  });
  y += 2.2;

  // 3. Circumstances of the Incident
  y = drawSectionBar(y, t.s3.heading);
  const dmgDateText = `${formatDateDisplay(data.damageDateIso, blankMode)}   ${t.s3.atWord}   ${formatTimeDisplay(data.damageTimeStr, blankMode)}`;
  y = drawKvRow(y, t.s3.dateTime, dmgDateText, 5.5);
  y = drawKvRow(y, t.s3.exactLocation, val(data.exactLocation), 5.5);
  y = drawKvRow(y, t.s3.vehicleMachine, val(data.vehicleMachine), 7.2);
  y = drawKvRow(y, t.s3.workOrder, val(data.workOrderNo), 5.5);
  y += 2.2;

  // 4. Type of Damage
  y = drawSectionBar(y, t.s4.heading);
  y += 4.2;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...TEXT);
  const colPositions4 = [ML + 1, ML + 46, ML + 92, ML + 138];
  t.s4.row1.forEach((lbl, idx) => {
    drawCheckbox(colPositions4[idx], y, false, 2.35);
    doc.text(lbl, colPositions4[idx] + 3.6, y);
  });
  y += 4.6;
  t.s4.row2.forEach((lbl, idx) => {
    drawCheckbox(colPositions4[idx], y, false, 2.35);
    doc.text(lbl, colPositions4[idx] + 3.6, y);
  });
  y += 4.6;
  drawCheckbox(ML + 1, y, false, 2.35);
  doc.text(t.s4.row3[0], ML + 4.6, y);
  drawCheckbox(ML + 26, y, false, 2.35);
  doc.text(t.s4.row3[1], ML + 29.6, y);
  drawCheckbox(ML + 52, y, false, 2.35);
  doc.text(t.s4.row3[2], ML + 55.6, y);
  y += 3.2;

  // 5. Probable Causes
  y = drawSectionBar(y, t.s5.heading);
  y += 0.5;
  const causeColW = PW / 4;
  const causeHeaderH = 5.2;
  const causeBodyH = 26.5;

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  for (let c = 0; c < 4; c++) {
    const cx = ML + c * causeColW;
    doc.setFillColor(...DARK);
    doc.rect(cx, y, causeColW, causeHeaderH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...WHITE);
    doc.text(t.s5.cols[c].title, cx + 2, y + 3.6);

    doc.setFillColor(...WHITE);
    doc.rect(cx, y + causeHeaderH, causeColW, causeBodyH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.9);
    doc.setTextColor(...TEXT);

    let iy = y + causeHeaderH + 4;
    for (const itemTxt of t.s5.cols[c].items) {
      drawCheckbox(cx + 1.8, iy, false, 2.0);
      const wrapped = doc.splitTextToSize(itemTxt, causeColW - 6.5);
      doc.text(wrapped, cx + 4.6, iy);
      iy += wrapped.length > 1 ? 5.6 : 4.2;
    }
  }
  y += causeHeaderH + causeBodyH + 4.2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...DARK);
  doc.text(t.s5.mainCause, ML, y);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.line(ML, y + 6.5, ML + PW, y + 6.5);
  y += 9.5;

  // 6. Detailed Description
  y = drawSectionBar(y, t.s6.heading);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.3);
  doc.setTextColor(...MUTED);
  doc.text(t.s6.hint, ML, y + 3.8);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.2);
  doc.line(ML, y + 10.5, ML + PW, y + 10.5);
  doc.line(ML, y + 16.5, ML + PW, y + 16.5);
  y += 19.5;

  // 7. Employee Declaration
  y = drawSectionBar(y, t.s7.heading);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(...TEXT);
  doc.text(t.s7.line1, ML, y + 4.0);
  doc.text(t.s7.line2, ML, y + 7.6);
  y += 10.2;

  // 8. Signatures
  y = drawSectionBar(y, t.s8.heading);
  y += 0.5;
  const sigCols = [42, 48, 56, 40]; // sum = 186
  const sigHeadH = 5.2;
  const sigRowH = 9.2;
  const sigHeaders = [t.s8.colRole, t.s8.colName, t.s8.colSignature, t.s8.colDate];

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  let sx = ML;
  for (let i = 0; i < 4; i++) {
    doc.setFillColor(...DARK);
    doc.rect(sx, y, sigCols[i], sigHeadH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...WHITE);
    doc.text(sigHeaders[i], sx + 2, y + 3.6);
    sx += sigCols[i];
  }
  y += sigHeadH;

  const p1SigRows = [
    { role: t.s8.rowEmployee, name: val(data.employeeName) },
    { role: t.s8.rowSupervisor, name: val(data.supervisorName) },
  ];
  for (const row of p1SigRows) {
    sx = ML;
    doc.setFillColor(...WHITE);
    doc.rect(sx, y, sigCols[0], sigRowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...DARK);
    doc.text(row.role, sx + 2, y + 5.6);
    sx += sigCols[0];

    doc.rect(sx, y, sigCols[1], sigRowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    if (row.name) {
      doc.text(doc.splitTextToSize(row.name, sigCols[1] - 3.5)[0] || '', sx + 2, y + 5.6);
    }
    sx += sigCols[1];

    doc.rect(sx, y, sigCols[2], sigRowH, 'FD');
    sx += sigCols[2];

    doc.rect(sx, y, sigCols[3], sigRowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.text('____ / ____ / ____', sx + sigCols[3] / 2, y + 6.2, { align: 'center' });
    y += sigRowH;
  }

  // =========================================================================
  // PAGE 2: SHEET 2 OF 2 (STOREKEEPER)
  // =========================================================================
  doc.addPage('a4', 'portrait');
  drawHeader(t.sheet2Subtitle);
  let y2 = 25;

  y2 = drawMetaTable(y2, t.meta.storekeeper, data.storekeeperName);

  // 1. Reference from Sheet 1
  y2 = drawSectionBar(y2, t.p2s1.heading);
  y2 = drawKvRow(y2, t.p2s1.employeeName, val(data.employeeName), 6.2, 58);
  y2 = drawKvRow(y2, t.p2s1.internalCode, val(data.internalCode), 7.6, 58);
  y2 = drawKvRow(y2, t.p2s1.description, val(data.itemDescription), 6.2, 58);
  y2 = drawKvRow(y2, t.p2s1.workOrder, val(data.workOrderNo), 6.2, 58);
  y2 = drawKvRow(y2, t.p2s1.receivedAtWarehouse, '', 6.6, 58, (rx, ry) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    const ly = ry + 4.4;
    let cx = rx + 2.5;
    doc.text(t.p2s1.yes, cx, ly);
    cx += doc.getTextWidth(t.p2s1.yes) + 1.4;
    drawCheckbox(cx, ly, false, 2.4);
    cx += 5.5;
    doc.text(t.p2s1.no, cx, ly);
    cx += doc.getTextWidth(t.p2s1.no) + 1.4;
    drawCheckbox(cx, ly, false, 2.4);
    cx += 6.5;
    doc.text(`${t.p2s1.condition} ____________________________`, cx, ly);
  });
  y2 += 2.8;

  // 2. Damage Assessment
  y2 = drawSectionBar(y2, t.p2s2.heading);
  y2 += 0.5;
  const sevCols = [34, 122, 30]; // sum = 186
  const sevHeadH = 5.4;
  const sevRowH = 6.4;

  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  let x2 = ML;
  [t.p2s2.colSeverity, t.p2s2.colDescription, t.p2s2.colTick].forEach((h, i) => {
    doc.setFillColor(...DARK);
    doc.rect(x2, y2, sevCols[i], sevHeadH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...WHITE);
    if (i === 2) {
      doc.text(h, x2 + sevCols[i] / 2, y2 + 3.8, { align: 'center' });
    } else {
      doc.text(h, x2 + 2.2, y2 + 3.8);
    }
    x2 += sevCols[i];
  });
  y2 += sevHeadH;

  for (const [sev, desc] of t.p2s2.rows) {
    x2 = ML;
    doc.setFillColor(...WHITE);
    doc.rect(x2, y2, sevCols[0], sevRowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...DARK);
    doc.text(sev, x2 + 2.2, y2 + 4.3);
    x2 += sevCols[0];

    doc.rect(x2, y2, sevCols[1], sevRowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    doc.text(desc, x2 + 2.2, y2 + 4.3);
    x2 += sevCols[1];

    doc.rect(x2, y2, sevCols[2], sevRowH, 'FD');
    drawCheckbox(x2 + sevCols[2] / 2 - 1.2, y2 + 4.4, false, 2.4);
    y2 += sevRowH;
  }

  y2 += 4.8;
  const drawYesNoQuestion = (qText: string, cy: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...DARK);
    doc.text(qText, ML, cy);
    let qx = ML + doc.getTextWidth(qText) + 3;
    doc.setFont('helvetica', 'normal');
    doc.text(t.p2s2.no, qx, cy);
    qx += doc.getTextWidth(t.p2s2.no) + 1.2;
    drawCheckbox(qx, cy, false, 2.3);
    qx += 4.6;
    doc.text(t.p2s2.yes, qx, cy);
    qx += doc.getTextWidth(t.p2s2.yes) + 1.2;
    drawCheckbox(qx, cy, false, 2.3);
    qx += 5.0;
    doc.text(`->  ${t.p2s2.details}`, qx, cy);
    qx += doc.getTextWidth(`->  ${t.p2s2.details}`) + 1.5;
    doc.setDrawColor(...MUTED);
    doc.setLineWidth(0.2);
    doc.line(qx, cy + 0.5, ML + PW, cy + 0.5);
  };
  drawYesNoQuestion(t.p2s2.qAccident, y2);
  y2 += 5.4;
  drawYesNoQuestion(t.p2s2.qOtherDamage, y2);
  y2 += 3.8;

  // 3. Item Disposition and Costs
  y2 = drawSectionBar(y2, t.p2s3.heading);
  y2 += 4.6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.7);
  doc.setTextColor(...TEXT);
  const dispX = [ML + 1, ML + 62, ML + 126];
  t.p2s3.optionsRow1.forEach((lbl, i) => {
    drawCheckbox(dispX[i], y2, false, 2.35);
    doc.text(lbl, dispX[i] + 3.6, y2);
  });
  y2 += 4.8;
  t.p2s3.optionsRow2.forEach((lbl, i) => {
    drawCheckbox(dispX[i], y2, false, 2.35);
    doc.text(lbl, dispX[i] + 3.6, y2);
  });
  y2 += 2.6;

  const costCols = [118, 68]; // sum = 186
  const costHeadH = 5.4;
  const costRowH = 6.4;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.setFillColor(...DARK);
  doc.rect(ML, y2, costCols[0], costHeadH, 'FD');
  doc.rect(ML + costCols[0], y2, costCols[1], costHeadH, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...WHITE);
  doc.text(t.p2s3.colCosts, ML + 2.2, y2 + 3.8);
  doc.text(t.p2s3.colAmount, ML + costCols[0] + 2.2, y2 + 3.8);
  y2 += costHeadH;

  t.p2s3.costRows.forEach((lbl, idx) => {
    doc.setFillColor(...WHITE);
    doc.rect(ML, y2, costCols[0], costRowH, 'FD');
    doc.rect(ML + costCols[0], y2, costCols[1], costRowH, 'FD');
    doc.setFont('helvetica', idx === 3 ? 'bold' : 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    doc.text(lbl, ML + 2.2, y2 + 4.3);
    y2 += costRowH;
  });
  y2 += 3.0;

  // 4. Accountability and Decision
  y2 = drawSectionBar(y2, t.p2s4.heading);
  y2 += 0.5;
  const decCols = [156, 30];
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  doc.setFillColor(...DARK);
  doc.rect(ML, y2, decCols[0], 5.4, 'FD');
  doc.rect(ML + decCols[0], y2, decCols[1], 5.4, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...WHITE);
  doc.text(t.p2s4.colDecision, ML + 2.2, y2 + 3.8);
  doc.text(t.p2s4.colTick, ML + decCols[0] + decCols[1] / 2, y2 + 3.8, { align: 'center' });
  y2 += 5.4;

  for (const dec of t.p2s4.decisions) {
    doc.setFillColor(...WHITE);
    doc.rect(ML, y2, decCols[0], 6.2, 'FD');
    doc.rect(ML + decCols[0], y2, decCols[1], 6.2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    doc.text(dec, ML + 2.2, y2 + 4.2);
    drawCheckbox(ML + decCols[0] + decCols[1] / 2 - 1.2, y2 + 4.2, false, 2.4);
    y2 += 6.2;
  }

  y2 += 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(...DARK);
  doc.text(t.p2s4.remarks, ML, y2);
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.2);
  doc.line(ML, y2 + 7.5, ML + PW, y2 + 7.5);
  doc.line(ML, y2 + 14.0, ML + PW, y2 + 14.0);
  y2 += 18.0;

  // 5. Signatures (Sheet 2)
  y2 = drawSectionBar(y2, t.p2s5.heading);
  y2 += 0.5;
  sx = ML;
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.22);
  for (let i = 0; i < 4; i++) {
    doc.setFillColor(...DARK);
    doc.rect(sx, y2, sigCols[i], sigHeadH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...WHITE);
    doc.text(sigHeaders[i], sx + 2, y2 + 3.6);
    sx += sigCols[i];
  }
  y2 += sigHeadH;

  const p2SigRows = [
    { role: t.p2s5.rowStorekeeper, name: val(data.storekeeperName) },
    { role: t.p2s5.rowWarehouseManager, name: '' },
  ];
  for (const row of p2SigRows) {
    sx = ML;
    doc.setFillColor(...WHITE);
    doc.rect(sx, y2, sigCols[0], 10.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(...DARK);
    doc.text(row.role, sx + 2, y2 + 6.2);
    sx += sigCols[0];

    doc.rect(sx, y2, sigCols[1], 10.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(...TEXT);
    if (row.name) {
      doc.text(doc.splitTextToSize(row.name, sigCols[1] - 3.5)[0] || '', sx + 2, y2 + 6.2);
    }
    sx += sigCols[1];

    doc.rect(sx, y2, sigCols[2], 10.5, 'FD');
    sx += sigCols[2];

    doc.rect(sx, y2, sigCols[3], 10.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.text('____ / ____ / ____', sx + sigCols[3] / 2, y2 + 6.8, { align: 'center' });
    y2 += 10.5;
  }

  // Footer
  y2 += 5.5;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.6);
  doc.setTextColor(...MUTED);
  doc.text(t.footer, ML, y2);

  // Filename
  const safeSeq = (data.reportNumberSeq || '001')
    .replace(/^RD-8900-/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '');
  const safeYr = (data.reportYearShort || '26').replace(/[^0-9]/g, '');
  const fileName =
    lang === 'pt'
      ? `Relatorio_Dano_RENCO_RD-8900-${safeSeq}_20${safeYr}_PT.pdf`
      : `Damage_Report_RENCO_RD-8900-${safeSeq}_20${safeYr}_EN.pdf`;

  doc.save(fileName);
}
