import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  BarChart2,
  TrendingUp,
  TrendingDown,
  PieChart as PieIcon,
  MapPin,
  Wrench,
  Droplet,
  Package,
  Layers,
  Calendar,
  RefreshCw,
  Info,
  CheckCircle2,
  Clock,
  AlertCircle,
  XCircle,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  ChevronDown,
  ChevronUp,
  ArrowDownUp,
  FileText,
  Building2,
  Download,
  Coins,
  DollarSign,
  Eye,
  EyeOff,
  Filter,
  CalendarDays,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SheetsDatabase, StockCategory, STOCK_CATEGORIES, UserRole } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { isLubricantOrLitersItem } from '../../utils/stockUtils';
import { consolidateUnitaryRDAs, UnitaryRDA } from '../../utils/rdaUtils';
import { findProject } from '../../utils/projectUtils';
import { RENCO_OFFICIAL_PROJECTS } from '../../services/excelService';
import { useExchangeRate } from '../../utils/currencyService';
import { getSaidaWorkOrder, getSaidaTipoManut } from './SaidasView';
import { MonthlyConsumptionChart } from '../MonthlyConsumptionChart';
import { D3ConsumptionTrendsChart } from '../D3ConsumptionTrendsChart';
import { PartNumberConsumptionView } from './PartNumberConsumptionView';
import { StockParadoView } from './StockParadoView';
import { EquipmentPartsReport } from './EquipmentPartsReport';
import { getActiveLocale } from '../../i18n/formatters';

interface ReportsViewProps {
  database: SheetsDatabase;
  onSync?: () => void;
  isSyncing?: boolean;
  userRole?: UserRole;
  userName?: string;
  activeWarehouseContext?: string;
}

// Paleta de Cores Consistente e Acessível para Categorias
const CATEGORY_COLORS: Record<string, string> = {
  'FILTERS': '#10b981', // Verde Esmeralda
  'POWERTRAIN': '#2563eb', // Azul Royal
  'UNDERCARRIAGE & CHASSIS': '#6366f1', // Índigo
  'ELECTRICAL PARTS': '#f59e0b', // Âmbar Dourado
  'TIRES & TUBES': '#ec4899', // Rosa Magenta
  'LUBRICANTS': '#06b6d4', // Ciano
  'CONSUMABLES & GENERAL PARTS': '#14b8a6', // Teal
  'TOOLS': '#f97316', // Laranja
  'PAINTS & COATINGS': '#a855f7', // Roxo Ametista
  'OUTROS': '#64748b', // Slate
};

// Cores Vivas e Específicas para os Locais de Compra Solicitados
const LOCATION_COLORS: Record<string, string> = {
  'Maputo': '#0284c7', // Azul Oceano
  'Pemba': '#10b981', // Verde Esmeralda
  'Itália': '#8b5cf6', // Púrpura / Roxo Internacional
  'Nampula': '#f59e0b', // Âmbar / Laranja Quente
  'Outros': '#64748b', // Slate Grafite
};

// Parser robusto de quantidades numéricas
const parseQty = (raw: any): number => {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const cleanStr = String(raw).trim().replace(/\s/g, '').replace(',', '.');
  const n = parseFloat(cleanStr);
  return isNaN(n) ? 0 : n;
};

// Verificador padronizado se o artigo é um Lubrificante ou Óleo / Líquido medido em Litros
const isLubricantItem = isLubricantOrLitersItem;

// Sub-agrupamento amigável de Lubrificantes para o gráfico em colunas
const getLubricantType = (item: any): string => {
  const desc = String(
    item['DESCRIPTION / SHORT TEXT'] ||
    item['DESCRIPTION'] ||
    item['DESCRICAO'] ||
    ''
  ).toUpperCase();

  if (desc.includes('15W40') || desc.includes('MOTOR')) return 'Motor 15W40';
  if (desc.includes('ISO 46') || desc.includes('ISO 68') || desc.includes('HIDRAUL') || desc.includes('HYDRAUL')) return 'Hidráulico (ISO 46/68)';
  if (desc.includes('80W90') || desc.includes('85W140') || desc.includes('TRANSMIS') || desc.includes('VALVOLINA') || desc.includes('GEAR')) return 'Transmissão & Valvolina';
  if (desc.includes('10W') || desc.includes('30W') || desc.includes('50W') || desc.includes('SAE 10') || desc.includes('SAE 30')) return 'Monograu (10W/30W)';
  if (desc.includes('ATF') || desc.includes('DIRECAO') || desc.includes('DIREÇÃO')) return 'Fluido ATF & Direção';
  if (desc.includes('GRAXA') || desc.includes('GREASE') || desc.includes('MASSA')) return 'Massas & Graxas (EP2)';
  if (desc.includes('COOLANT') || desc.includes('REFRIGERANTE') || desc.includes('ANTICONGELANTE')) return 'Refrigerante / Coolant';
  return 'Outros Lubrificantes';
};

// Agrupamento amigável de Peças Sobressalentes para o gráfico em colunas
const getPartCategory = (item: any): string => {
  const cat = String(item['CATEGORIA'] || '').trim().toUpperCase();
  if (cat.includes('POWERTRAIN')) return 'Powertrain & Motor';
  if (cat.includes('ELECTRICAL')) return 'Peças Elétricas';
  if (cat.includes('FILTER')) return 'Filtros';
  if (cat.includes('UNDERCARRIAGE') || cat.includes('CHASSIS')) return 'Material Rodante';
  if (cat.includes('TIRE') || cat.includes('TYRE') || cat.includes('PNEU')) return 'Pneus & Câmaras';
  if (cat.includes('TOOL')) return 'Ferramentas';
  if (cat.includes('PAINT')) return 'Tintas & Revestimentos';
  if (cat.includes('CONSUMABLE') || cat.includes('GENERAL')) return 'Consumíveis & Gerais';

  const desc = String(
    item['DESCRIPTION / SHORT TEXT'] ||
    item['DESCRIPTION'] ||
    item['DESCRICAO'] ||
    ''
  ).toUpperCase();

  if (desc.includes('FILTRO') || desc.includes('FILTER')) return 'Filtros';
  if (desc.includes('CORREIA') || desc.includes('BELT') || desc.includes('MOTOR') || desc.includes('BOMBA')) return 'Powertrain & Motor';
  if (desc.includes('SENSOR') || desc.includes('RELE') || desc.includes('CABO') || desc.includes('FUSIVEL') || desc.includes('BATERIA')) return 'Peças Elétricas';
  if (desc.includes('PNEU') || desc.includes('TIRE') || desc.includes('RODA')) return 'Pneus & Câmaras';
  return 'Consumíveis & Gerais';
};

// Extrator seguro do mês da data
const getRecordMonthKey = (rawDate: any): string => {
  if (!rawDate) return 'Sem Data';
  const str = String(rawDate).trim();

  // Excel serial number
  if (/^\d{5}$/.test(str)) {
    const serial = parseInt(str, 10);
    const d = new Date((serial - 25569) * 86400 * 1000);
    if (!isNaN(d.getTime())) {
      const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
      return `${months[d.getMonth()]}/${String(d.getFullYear()).slice(-2)}`;
    }
  }

  // DD/MM/YYYY ou DD-MM-YYYY
  const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmMatch) {
    const monthIndex = parseInt(dmMatch[2], 10) - 1;
    const year = dmMatch[3].length === 2 ? `20${dmMatch[3]}` : dmMatch[3];
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    if (monthIndex >= 0 && monthIndex < 12) {
      return `${months[monthIndex]}/${year.slice(-2)}`;
    }
  }

  // YYYY-MM-DD
  const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymMatch) {
    const monthIndex = parseInt(ymMatch[2], 10) - 1;
    const year = ymMatch[1];
    const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    if (monthIndex >= 0 && monthIndex < 12) {
      return `${months[monthIndex]}/${year.slice(-2)}`;
    }
  }

  return 'Outro';
};

// Extrator ordenável numérico do mês para ordenação cronológica rigorosa (YYYYMM)
const getRecordMonthSortKey = (rawDate: any): number => {
  if (!rawDate) return 0;
  const str = String(rawDate).trim();
  if (/^\d{5}$/.test(str)) {
    const serial = parseInt(str, 10);
    const d = new Date((serial - 25569) * 86400 * 1000);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() * 100 + (d.getMonth() + 1);
    }
  }
  const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmMatch) {
    const month = parseInt(dmMatch[2], 10);
    const year = parseInt(dmMatch[3].length === 2 ? `20${dmMatch[3]}` : dmMatch[3], 10);
    return year * 100 + month;
  }
  const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymMatch) {
    const year = parseInt(ymMatch[1], 10);
    const month = parseInt(ymMatch[2], 10);
    return year * 100 + month;
  }
  return 0;
};

// Helper para extrair campo de registos de RDA mesmo com quebras de linha ou nomes alternativos
const getRdaVal = (r: any, ...keys: string[]): any => {
  if (!r) return undefined;
  for (const k of keys) {
    if (r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '') return r[k];
  }
  const rKeys = Object.keys(r);
  for (const k of keys) {
    const cleanK = k.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    const found = rKeys.find(
      (rk) => rk.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase() === cleanK
    );
    if (found && r[found] !== undefined && r[found] !== null && String(r[found]).trim() !== '') {
      return r[found];
    }
  }
  return undefined;
};

// Normalizador de Locais de Aquisição com foco em Maputo, Pemba, Itália, Nampula
const normalizePurchaseLocation = (
  siteRaw?: string,
  supplierRaw?: string,
  locationRaw?: string
): 'Maputo' | 'Pemba' | 'Itália' | 'Nampula' | 'Outros' => {
  const site = String(siteRaw || '').toUpperCase().trim();
  const sup = String(supplierRaw || '').toUpperCase().trim();

  // 1. Mapeamento direto de PURCHASE SITE (mais fiável e explícito)
  if (site === 'PEMBA' || site.startsWith('PEMBA') || site.includes('PEMBA')) return 'Pemba';
  if (site === 'MAPUTO' || site.startsWith('MAPUTO') || site.includes('MAPUTO')) return 'Maputo';
  if (site === 'ITALY' || site === 'ITALIA' || site === 'ITÁLIA' || site.includes('ITAL')) return 'Itália';
  if (site === 'NAMPULA' || site.startsWith('NAMPULA') || site.includes('NAMPULA')) return 'Nampula';

  // 2. Mapeamento inteligente pelo Fornecedor / Origem
  const combo = `${site} ${sup}`.toUpperCase();
  if (combo.includes('MAPUTO') || combo.includes('MHL AUTO') || combo.includes('BARLOWORLD') || combo.includes('MPT')) {
    return 'Maputo';
  }
  if (
    combo.includes('ITAL') ||
    combo.includes('S.P.A') ||
    combo.includes('S.R.L') ||
    combo.includes('PITTERI') ||
    combo.includes('TECNO GRU') ||
    combo.includes('DMO S.P.A') ||
    combo.includes('LIFT PROGRESS') ||
    combo.includes('INTERGOMMA')
  ) {
    return 'Itália';
  }
  if (combo.includes('NAMPULA') || combo.includes('NPL')) {
    return 'Nampula';
  }
  if (combo.includes('PEMBA') || combo.includes('NANHIMBE') || combo.includes('BMG') || combo.includes('LOCAL')) {
    return 'Pemba';
  }

  return 'Outros';
};

export const ReportsView: React.FC<ReportsViewProps> = ({ database, onSync, isSyncing, userRole = 'ADMIN', userName = 'Percélio Raiva', activeWarehouseContext = 'ALL' }) => {
  const { t } = useLanguage();
  const currentExchangeRate = useExchangeRate();
  const isStorekeeper = userRole === 'OPERADOR' || String(userRole).toUpperCase() === 'STOREKEEPER';
  const canViewFinancials = userRole === 'ADMIN' || userRole === 'MANAGER';
  const safeDb: SheetsDatabase = database || {
    stocks: [],
    entradas: [],
    saidas: [],
    rda: [],
    equipamentos: [],
    usuarios: [],
    lastSyncTime: null,
  };
  const stocks = Array.isArray(safeDb.stocks) ? safeDb.stocks : [];
  const entradas = Array.isArray(safeDb.entradas) ? safeDb.entradas : [];
  const saidas = Array.isArray(safeDb.saidas) ? safeDb.saidas : [];
  const rda = Array.isArray(safeDb.rda) ? safeDb.rda : [];

  // Modos de visualização dos gráficos de colunas
  const [partsViewMode, setPartsViewMode] = useState<'category' | 'timeline'>('category');
  const [lubesViewMode, setLubesViewMode] = useState<'type' | 'timeline'>('type');

  // Modos de métrica dos gráficos de pizza
  const [categoryMetric, setCategoryMetric] = useState<'qty' | 'skus' | 'value'>('qty');
  const [locationMetric, setLocationMetric] = useState<'orders' | 'qty' | 'value'>('orders');

  // Estados para exploração e filtragem de RDAs Unitárias (PB001, PB002...)
  const [rdaSearch, setRdaSearch] = useState('');
  const [rdaStatusFilter, setRdaStatusFilter] = useState<'ALL' | 'Pendente' | 'A Espera' | 'Recebida' | 'Cancelada'>('ALL');
  const [rdaSortDirection, setRdaSortDirection] = useState<'asc' | 'desc'>('asc');
  const [expandedRdaId, setExpandedRdaId] = useState<string | null>(null);
  const [showRdaTable, setShowRdaTable] = useState<boolean>(true);
  // Modo de layout dos gráficos no telemóvel/ecrã: 'side' (lado a lado, tamanho compacto) ou 'stacked' (1 por linha)
  const [chartsMobileLayout, setChartsMobileLayout] = useState<'side' | 'stacked'>('side');

  // Estados para Análise de Custos por Projeto / Comessa (Entradas vs. Saídas em EUR)
  const [comessaSearch, setComessaSearch] = useState('');
  const [comessaFilter, setComessaFilter] = useState('TODAS');
  const [maintTypeFilter, setMaintTypeFilter] = useState<'TODOS' | 'preventiva' | 'corretiva' | 'ma_operacao'>('TODOS');
  const [expandedProjectCode, setExpandedProjectCode] = useState<string | null>(null);
  const [showComessaChart, setShowComessaChart] = useState<boolean>(true);
  const [comessaSortBy, setComessaSortBy] = useState<
    'saidas' | 'preventiva' | 'corretiva' | 'ma_operacao' | 'entradas' | 'saldo' | 'code' | 'name'
  >('saidas');
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('TODOS');
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [isMonthDropdownOpen, setIsMonthDropdownOpen] = useState<boolean>(false);
  const [comessaViewMode, setComessaViewMode] = useState<'PROJECTS' | 'TIMELINE'>('PROJECTS');
  const [reportsTab, setReportsTab] = useState<'OVERVIEW' | 'PART_NUMBER_TRACKING' | 'IDLE_STOCK' | 'EQUIPMENT_PARTS'>('OVERVIEW');


  // Nomes dos meses em português para formatação clara
  const MONTHS_PT = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];
  const MONTHS_SHORT = [
    'Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun',
    'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'
  ];

  // Helper oficial para resolver Código e Nome do Projeto idêntico ao da folha RDA
  const resolveProjectDetails = (item: any): {
    code: string;
    name: string;
    fullRdaTitle: string;
    isOfficialRda: boolean;
  } => {
    const rawCom = String(
      item['COMMESSE MOZ'] ||
      item['COMMESSE\n MOZ'] ||
      item['COMMESSE'] ||
      (item as any)['COMESSA'] ||
      ''
    ).trim();
    const rawProj = String(
      item['PROJECT C.C'] ||
      item['PROJECT\n C.C'] ||
      item['PROJECT'] ||
      (item as any)['PROJETO'] ||
      ''
    ).trim();

    const candidates = [rawProj, rawCom].filter(
      (c) => c && c !== '-' && c !== '0' && c.toUpperCase() !== 'N/A' && c.toUpperCase() !== 'NULL' && c.toUpperCase() !== 'UNDEFINED'
    );

    for (const cand of candidates) {
      // 1. Procura direta por código numérico de projeto (ex: 8900, 7716, 8200)
      const numMatch = cand.match(/\b(\d{3,5})\b/);
      if (numMatch) {
        const code = numMatch[1];
        if (RENCO_OFFICIAL_PROJECTS[code]) {
          const full = RENCO_OFFICIAL_PROJECTS[code];
          const name = full.includes(' - ') ? full.split(' - ').slice(1).join(' - ').trim() : full;
          return {
            code,
            name,
            fullRdaTitle: full,
            isOfficialRda: true,
          };
        }
      }

      // 2. Busca por findProject (match inteligente por código ou nome aproximado)
      const p = findProject(cand);
      if (p) {
        const full = RENCO_OFFICIAL_PROJECTS[p.code] || `${p.code} - ${p.name}`;
        return {
          code: p.code,
          name: p.name,
          fullRdaTitle: full,
          isOfficialRda: true,
        };
      }
    }

    // 3. Mapeamento de entidades ou áreas especiais
    for (const cand of candidates) {
      const upper = cand.toUpperCase();
      if (upper.includes('ITALSEC')) {
        return { code: '7959', name: 'GEST. ITALSEC', fullRdaTitle: '7959 - GEST. ITALSEC', isOfficialRda: true };
      }
      if (upper.includes('CD PROP') || upper.includes('PROPERTIES')) {
        return { code: '8201', name: 'GENERALE CD PROPERTIES', fullRdaTitle: '8201 - GENERALE CD PROPERTIES', isOfficialRda: true };
      }
      if (upper.includes('PEMBA BULK') || upper.includes('PBT')) {
        return { code: '8200', name: 'GESTIONE PEMBA BULK TERMINAL', fullRdaTitle: '8200 - GESTIONE PEMBA BULK TERMINAL', isOfficialRda: true };
      }
      if (upper.includes('MECUFI')) {
        return { code: '7781', name: 'GESTIONE MECUFI BEACH RESORT', fullRdaTitle: '7781 - GESTIONE MECUFI BEACH RESORT', isOfficialRda: true };
      }
      if (upper.includes('PALMA') || upper.includes('RENCOTEK')) {
        return { code: '8092', name: 'BASE RENCOTEK PALMA', fullRdaTitle: '8092 - BASE RENCOTEK PALMA', isOfficialRda: true };
      }
      if (upper.includes('GINGONE')) {
        return { code: '7865', name: 'GEST. PALAZZINA GINGONE', fullRdaTitle: '7865 - GEST. PALAZZINA GINGONE', isOfficialRda: true };
      }
      if (upper.includes('VILLA')) {
        return { code: '7854', name: 'VILLA PEMBA', fullRdaTitle: '7854 - VILLA PEMBA', isOfficialRda: true };
      }

      // Projeto ou cliente customizado com texto
      const cleanCand = cand.replace(/^(PROJETO|PROJECT|COMESSA)\s*[:\-]?\s*/i, '').trim();
      if (cleanCand.length > 2) {
        const codeMatch = cleanCand.match(/^(\d{2,6})\b/);
        const code = codeMatch ? codeMatch[1].toUpperCase() : 'COM';
        return {
          code,
          name: cleanCand.toUpperCase(),
          fullRdaTitle: `${code} - ${cleanCand.toUpperCase()}`,
          isOfficialRda: false,
        };
      }
    }

    // Padrão oficial caso não haja comessa declarada: Base Principal 8900
    return {
      code: '8900',
      name: 'MANUTENZ. MEZZI CABO DELGADO',
      fullRdaTitle: '8900 - MANUTENZ. MEZZI CABO DELGADO',
      isOfficialRda: true,
    };
  };

  // Extrator preciso do período (Ano e Mês) a partir da data de registo
  const parseDatePeriod = (rawDate: any): {
    year: number;
    month: number;
    monthName: string;
    monthShort: string;
    monthKey: string;
    yearMonthKey: string;
    sortKey: number;
  } => {
    const currentYear = new Date().getFullYear();
    if (!rawDate) {
      return {
        year: currentYear,
        month: 1,
        monthName: 'Janeiro',
        monthShort: 'Jan',
        monthKey: `Jan/${String(currentYear).slice(-2)}`,
        yearMonthKey: `${currentYear}-01`,
        sortKey: currentYear * 100 + 1,
      };
    }

    const str = String(rawDate).trim();

    // Excel serial number (ex: 45200)
    if (/^\d{5}$/.test(str)) {
      const serial = parseInt(str, 10);
      const d = new Date((serial - 25569) * 86400 * 1000);
      if (!isNaN(d.getTime())) {
        const y = d.getFullYear();
        const m = d.getMonth() + 1;
        return {
          year: y,
          month: m,
          monthName: MONTHS_PT[m - 1] || 'Janeiro',
          monthShort: MONTHS_SHORT[m - 1] || 'Jan',
          monthKey: `${MONTHS_SHORT[m - 1] || 'Jan'}/${String(y).slice(-2)}`,
          yearMonthKey: `${y}-${String(m).padStart(2, '0')}`,
          sortKey: y * 100 + m,
        };
      }
    }

    // YYYY-MM-DD ou ISO (com ou sem hora, ex: 2025-01-12 00:00 ou 2026-10-02T14:30:00Z)
    const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if (ymMatch) {
      const y = parseInt(ymMatch[1], 10);
      const m = parseInt(ymMatch[2], 10);
      const validMonth = Math.min(Math.max(m, 1), 12);
      return {
        year: y,
        month: validMonth,
        monthName: MONTHS_PT[validMonth - 1] || 'Janeiro',
        monthShort: MONTHS_SHORT[validMonth - 1] || 'Jan',
        monthKey: `${MONTHS_SHORT[validMonth - 1] || 'Jan'}/${String(y).slice(-2)}`,
        yearMonthKey: `${y}-${String(validMonth).padStart(2, '0')}`,
        sortKey: y * 100 + validMonth,
      };
    }

    // DD/MM/YYYY ou DD-MM-YYYY (ex: 12/01/2025 ou 12-01-2025 00:00)
    const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmMatch) {
      const m = parseInt(dmMatch[2], 10);
      const y = parseInt(dmMatch[3], 10);
      const validMonth = Math.min(Math.max(m, 1), 12);
      return {
        year: y,
        month: validMonth,
        monthName: MONTHS_PT[validMonth - 1] || 'Janeiro',
        monthShort: MONTHS_SHORT[validMonth - 1] || 'Jan',
        monthKey: `${MONTHS_SHORT[validMonth - 1] || 'Jan'}/${String(y).slice(-2)}`,
        yearMonthKey: `${y}-${String(validMonth).padStart(2, '0')}`,
        sortKey: y * 100 + validMonth,
      };
    }

    // Tentativa com Date() nativo para formatos complexos
    const dParsed = new Date(str);
    if (!isNaN(dParsed.getTime()) && dParsed.getFullYear() > 2000) {
      const y = dParsed.getFullYear();
      const m = dParsed.getMonth() + 1;
      return {
        year: y,
        month: m,
        monthName: MONTHS_PT[m - 1] || 'Janeiro',
        monthShort: MONTHS_SHORT[m - 1] || 'Jan',
        monthKey: `${MONTHS_SHORT[m - 1] || 'Jan'}/${String(y).slice(-2)}`,
        yearMonthKey: `${y}-${String(m).padStart(2, '0')}`,
        sortKey: y * 100 + m,
      };
    }

    return {
      year: currentYear,
      month: 1,
      monthName: 'Janeiro',
      monthShort: 'Jan',
      monthKey: `Jan/${String(currentYear).slice(-2)}`,
      yearMonthKey: `${currentYear}-01`,
      sortKey: currentYear * 100 + 1,
    };
  };

  // Extrator robusto de preços reais numéricos (suporta vírgulas, pontos e moedas)
  const parseNumPrice = (val: any): number => {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'number') return isNaN(val) ? 0 : val;
    const cleaned = String(val)
      .replace(/[^\d.,\-]/g, '')
      .trim();
    if (!cleaned) return 0;
    if (cleaned.includes('.') && cleaned.includes(',')) {
      if (cleaned.indexOf('.') < cleaned.indexOf(',')) {
        return parseFloat(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
      } else {
        return parseFloat(cleaned.replace(/,/g, '')) || 0;
      }
    }
    if (cleaned.includes(',')) {
      return parseFloat(cleaned.replace(',', '.')) || 0;
    }
    return parseFloat(cleaned) || 0;
  };

  // Helper para extrair preços completos de um registo em MZN e EUR
  const extractRecordPrices = (item: any) => {
    const uMzn = parseNumPrice(
      item['UNIT PRICE MZN'] ||
      item['UNIT\n PRICE MZN'] ||
      item['UNIT\nPRICE MZN'] ||
      item['PREÇO UNITARIO MZN'] ||
      item['PREÇO UN MZN'] ||
      item['PRECO UN MZN']
    );
    const uEur = parseNumPrice(
      item['UNIT PRICE EUR'] ||
      item['UNIT\n PRICE EUR'] ||
      item['UNIT\nPRICE EUR'] ||
      item['PREÇO UNITARIO EUR'] ||
      item['PREÇO UN EUR'] ||
      item['PRECO UN EUR']
    );
    const tMzn = parseNumPrice(
      item['TOTAL PRICE MZN'] ||
      item['TOTAL\n PRICE MZN'] ||
      item['TOTAL\nPRICE MZN'] ||
      item['VALOR TOTAL MZN']
    );
    const tEur = parseNumPrice(
      item['TOTAL PRICE EUR'] ||
      item['TOTAL\n PRICE EUR'] ||
      item['TOTAL\nPRICE EUR'] ||
      item['VALOR TOTAL EUR']
    );
    return { uMzn, uEur, tMzn, tEur };
  };

  // Consolidação detalhada de Custos de Entradas e Saídas por Projeto Oficial RDA, Ano e Mês
  const comessasCostAnalysis = useMemo(() => {
    // 1. Varedura Completa de Preços em todo o Ficheiro (Stocks, Entradas, RDA, Saídas)
    const partCatalog = new Map<string, { uMzn: number; uEur: number }>();
    const descCatalog = new Map<string, { uMzn: number; uEur: number }>();
    let totalWithBothPrices = 0;
    let sumMznEurRatio = 0;

    const scanRecord = (item: any) => {
      if (!item || typeof item !== 'object') return;
      const pn = String(
        item['N.S / PART NUMBER'] ||
        item['N.S PART NUMBER'] ||
        item['PART NUMBER'] ||
        item['PART_NUMBER'] ||
        (item as any)['P/N'] ||
        (item as any)['CODIGO'] ||
        ''
      ).trim().toLowerCase();

      const desc = String(
        item['DESCRIPTION / SHORT TEXT'] ||
        item['DESCRIPTION'] ||
        (item as any)['DESCRICAO'] ||
        (item as any)['DESCRIÇÃO'] ||
        ''
      ).trim().toLowerCase();

      const qty = parseQty(item['QTD'] || item['STOCK'] || item['QUANTIDADE']) || 1;
      let { uMzn, uEur, tMzn, tEur } = extractRecordPrices(item);

      if (uMzn <= 0 && tMzn > 0 && qty > 0) uMzn = tMzn / qty;
      if (uEur <= 0 && tEur > 0 && qty > 0) uEur = tEur / qty;

      if (uMzn > 0 && uEur > 0) {
        sumMznEurRatio += uMzn / uEur;
        totalWithBothPrices += 1;
      }

      // EUR is strictly loaded from TOTAL PRICE EUR without exchange rate conversion

      if (uMzn > 0 || uEur > 0) {
        if (pn && pn !== '-' && pn !== 'n/a' && !partCatalog.has(pn)) {
          partCatalog.set(pn, { uMzn, uEur });
        }
        if (desc && desc.length > 2 && desc !== '-' && !descCatalog.has(desc)) {
          descCatalog.set(desc, { uMzn, uEur });
        }
      }
    };

    stocks.forEach(scanRecord);
    entradas.forEach(scanRecord);
    rda.forEach(scanRecord);
    saidas.forEach(scanRecord);

    const effectiveExchangeRate =
      currentExchangeRate > 0 ? currentExchangeRate : totalWithBothPrices > 0 ? sumMznEurRatio / totalWithBothPrices : 73.26;

    interface SaidaDetail {
      date: string;
      workOrder: string;
      maintType: string;
      requestor: string;
      description: string;
      partNumber: string;
      qtd: number;
      unM: string;
      eurValue: number;
    }

    interface MonthRecord {
      monthKey: string;
      monthName: string;
      monthNumber: number;
      year: number;
      yearMonthKey: string;
      sortKey: number;
      entradasMzn: number;
      entradasEur: number;
      saidasMzn: number;
      saidasEur: number;
      saidasPreventivaEur: number;
      saidasCorretivaEur: number;
      saidasMaOperacaoEur: number;
      saldoMzn: number;
      saldoEur: number;
      entradasCount: number;
      saidasCount: number;
      saidasPreventivaCount: number;
      saidasCorretivaCount: number;
      saidasMaOperacaoCount: number;
      saidasList: SaidaDetail[];
    }

    interface YearRecord {
      year: number;
      entradasMzn: number;
      entradasEur: number;
      saidasMzn: number;
      saidasEur: number;
      saidasPreventivaEur: number;
      saidasCorretivaEur: number;
      saidasMaOperacaoEur: number;
      saldoMzn: number;
      saldoEur: number;
      entradasCount: number;
      saidasCount: number;
      saidasPreventivaCount: number;
      saidasCorretivaCount: number;
      saidasMaOperacaoCount: number;
      months: Record<string, MonthRecord>;
    }

    interface ProjectRecord {
      code: string;
      name: string;
      fullRdaTitle: string;
      isOfficialRda: boolean;
      entradasMzn: number;
      entradasEur: number;
      saidasMzn: number;
      saidasEur: number;
      saidasPreventivaEur: number;
      saidasCorretivaEur: number;
      saidasMaOperacaoEur: number;
      saldoMzn: number;
      saldoEur: number;
      entradasCount: number;
      saidasCount: number;
      saidasPreventivaCount: number;
      saidasCorretivaCount: number;
      saidasMaOperacaoCount: number;
      years: Record<string, YearRecord>;
      saidasList: SaidaDetail[];
    }

    const projectsMap = new Map<string, ProjectRecord>();
    const allYearsSet = new Set<number>();

    const getProjectEntry = (item: any): ProjectRecord => {
      const info = resolveProjectDetails(item);
      const key = info.code;
      let p = projectsMap.get(key);
      if (!p) {
        p = {
          code: info.code,
          name: info.name,
          fullRdaTitle: info.fullRdaTitle,
          isOfficialRda: info.isOfficialRda,
          entradasMzn: 0,
          entradasEur: 0,
          saidasMzn: 0,
          saidasEur: 0,
          saidasPreventivaEur: 0,
          saidasCorretivaEur: 0,
          saidasMaOperacaoEur: 0,
          saldoMzn: 0,
          saldoEur: 0,
          entradasCount: 0,
          saidasCount: 0,
          saidasPreventivaCount: 0,
          saidasCorretivaCount: 0,
          saidasMaOperacaoCount: 0,
          years: {},
          saidasList: [],
        };
        projectsMap.set(key, p);
      }
      return p;
    };

    const getYearAndMonth = (
      p: ProjectRecord,
      period: ReturnType<typeof parseDatePeriod>
    ): { yr: YearRecord; mo: MonthRecord } => {
      const yKey = String(period.year);
      allYearsSet.add(period.year);

      let yr = p.years[yKey];
      if (!yr) {
        yr = {
          year: period.year,
          entradasMzn: 0,
          entradasEur: 0,
          saidasMzn: 0,
          saidasEur: 0,
          saidasPreventivaEur: 0,
          saidasCorretivaEur: 0,
          saidasMaOperacaoEur: 0,
          saldoMzn: 0,
          saldoEur: 0,
          entradasCount: 0,
          saidasCount: 0,
          saidasPreventivaCount: 0,
          saidasCorretivaCount: 0,
          saidasMaOperacaoCount: 0,
          months: {},
        };
        p.years[yKey] = yr;
      }

      const mKey = period.yearMonthKey;
      let mo = yr.months[mKey];
      if (!mo) {
        mo = {
          monthKey: period.monthKey,
          monthName: period.monthName,
          monthNumber: period.month,
          year: period.year,
          yearMonthKey: period.yearMonthKey,
          sortKey: period.sortKey,
          entradasMzn: 0,
          entradasEur: 0,
          saidasMzn: 0,
          saidasEur: 0,
          saidasPreventivaEur: 0,
          saidasCorretivaEur: 0,
          saidasMaOperacaoEur: 0,
          saldoMzn: 0,
          saldoEur: 0,
          entradasCount: 0,
          saidasCount: 0,
          saidasPreventivaCount: 0,
          saidasCorretivaCount: 0,
          saidasMaOperacaoCount: 0,
          saidasList: [],
        };
        yr.months[mKey] = mo;
      }

      return { yr, mo };
    };

    // 2. Processa Entradas com preços reais da folha
    entradas.forEach((it) => {
      const proj = getProjectEntry(it);
      const period = parseDatePeriod(it.DATE);
      const { yr, mo } = getYearAndMonth(proj, period);

      const qty = parseQty(it['QTD']) || 1;
      let { uMzn, uEur, tMzn, tEur } = extractRecordPrices(it);

      if (tMzn <= 0 && uMzn > 0 && qty > 0) tMzn = qty * uMzn;
      if (uMzn <= 0 && tMzn > 0 && qty > 0) uMzn = tMzn / qty;

      if (tEur <= 0 && uEur > 0 && qty > 0) tEur = qty * uEur;
      if (uEur <= 0 && tEur > 0 && qty > 0) uEur = tEur / qty;

      if (tMzn > 0 && tEur <= 0 && effectiveExchangeRate > 0) {
        tEur = tMzn / effectiveExchangeRate;
      } else if (tEur > 0 && tMzn <= 0 && effectiveExchangeRate > 0) {
        tMzn = tEur * effectiveExchangeRate;
      }

      proj.entradasMzn += tMzn;
      proj.entradasEur += tEur;
      proj.entradasCount += 1;

      yr.entradasMzn += tMzn;
      yr.entradasEur += tEur;
      yr.entradasCount += 1;

      mo.entradasMzn += tMzn;
      mo.entradasEur += tEur;
      mo.entradasCount += 1;
    });

    // 3. Processa Saídas com preços reais da folha e separação por Tipo de Manutenção (Preventiva, Corretiva ou Má Operação)
    saidas.forEach((s) => {
      const proj = getProjectEntry(s);
      const period = parseDatePeriod(s.DATE);
      const { yr, mo } = getYearAndMonth(proj, period);

      const qty = parseQty(s['QTD']) || 1;
      let { uMzn, uEur, tMzn, tEur } = extractRecordPrices(s);

      if (tMzn <= 0 && uMzn > 0 && qty > 0) tMzn = qty * uMzn;
      if (tEur <= 0 && uEur > 0 && qty > 0) tEur = qty * uEur;

      if (tMzn <= 0 && uMzn <= 0 && tEur <= 0 && uEur <= 0) {
        const pn = String(
          s['N.S / PART NUMBER'] ||
          s['N.S PART NUMBER'] ||
          s['PART NUMBER'] ||
          s['PART_NUMBER'] ||
          (s as any)['P/N'] ||
          (s as any)['CODIGO'] ||
          ''
        ).trim().toLowerCase();

        const desc = String(
          s['DESCRIPTION / SHORT TEXT'] ||
          s['DESCRIPTION'] ||
          (s as any)['DESCRICAO'] ||
          ''
        ).trim().toLowerCase();

        const catalogPrice = (pn && partCatalog.get(pn)) || (desc && descCatalog.get(desc));
        if (catalogPrice) {
          if (catalogPrice.uMzn > 0) {
            uMzn = catalogPrice.uMzn;
            tMzn = qty * uMzn;
          }
          if (catalogPrice.uEur > 0) {
            uEur = catalogPrice.uEur;
            tEur = qty * uEur;
          }
        }
      }

      if (tMzn > 0 && tEur <= 0 && effectiveExchangeRate > 0) {
        tEur = tMzn / effectiveExchangeRate;
      } else if (tEur > 0 && tMzn <= 0 && effectiveExchangeRate > 0) {
        tMzn = tEur * effectiveExchangeRate;
      }

      // Extração rigorosa da Ordem de Trabalho e Tipo de Manutenção utilizando helpers partilhados
      const workOrderVal = getSaidaWorkOrder(s);
      const tipoManutVal = getSaidaTipoManut(s);

      const rawTipo = tipoManutVal.toLowerCase();

      let maintType: 'preventiva' | 'corretiva' | 'ma_operacao' | 'nao_definido' = 'nao_definido';
      if (rawTipo.includes('prev')) {
        maintType = 'preventiva';
      } else if (rawTipo.includes('oper') || rawTipo.includes('má') || rawTipo.includes('ma ') || rawTipo.includes('mau')) {
        maintType = 'ma_operacao';
      } else if (rawTipo.includes('corr')) {
        maintType = 'corretiva';
      } else {
        maintType = 'nao_definido';
      }

      const saidaDetail: SaidaDetail = {
        date: s.DATE || '',
        workOrder: workOrderVal,
        maintType: tipoManutVal,
        requestor: s.REQUESTOR || (s as any)['REQUISITANTE'] || '',
        description: s['DESCRIPTION / SHORT TEXT'] || (s as any)['DESCRICAO'] || '',
        partNumber: s['N.S / PART NUMBER'] || (s as any)['PART NUMBER'] || '',
        qtd: qty,
        unM: s['UN. M'] || 'UN',
        eurValue: tEur,
      };

      proj.saidasList.push(saidaDetail);
      mo.saidasList.push(saidaDetail);

      proj.saidasMzn += tMzn;
      proj.saidasEur += tEur;
      proj.saidasCount += 1;

      yr.saidasMzn += tMzn;
      yr.saidasEur += tEur;
      yr.saidasCount += 1;

      mo.saidasMzn += tMzn;
      mo.saidasEur += tEur;
      mo.saidasCount += 1;

      if (maintType === 'preventiva') {
        proj.saidasPreventivaEur += tEur;
        proj.saidasPreventivaCount += 1;
        yr.saidasPreventivaEur += tEur;
        yr.saidasPreventivaCount += 1;
        mo.saidasPreventivaEur += tEur;
        mo.saidasPreventivaCount += 1;
      } else if (maintType === 'ma_operacao') {
        proj.saidasMaOperacaoEur += tEur;
        proj.saidasMaOperacaoCount += 1;
        yr.saidasMaOperacaoEur += tEur;
        yr.saidasMaOperacaoCount += 1;
        mo.saidasMaOperacaoEur += tEur;
        mo.saidasMaOperacaoCount += 1;
      } else if (maintType === 'corretiva') {
        proj.saidasCorretivaEur += tEur;
        proj.saidasCorretivaCount += 1;
        yr.saidasCorretivaEur += tEur;
        yr.saidasCorretivaCount += 1;
        mo.saidasCorretivaEur += tEur;
        mo.saidasCorretivaCount += 1;
      }
    });

    // 4. Saldo líquido global e por períodos
    let totalEntradasMzn = 0;
    let totalEntradasEur = 0;
    let totalSaidasMzn = 0;
    let totalSaidasEur = 0;
    let totalSaidasPreventivaEur = 0;
    let totalSaidasCorretivaEur = 0;
    let totalSaidasMaOperacaoEur = 0;

    const projectList = Array.from(projectsMap.values()).map((p) => {
      p.saldoMzn = p.entradasMzn - p.saidasMzn;
      p.saldoEur = p.entradasEur - p.saidasEur;

      totalEntradasMzn += p.entradasMzn;
      totalEntradasEur += p.entradasEur;
      totalSaidasMzn += p.saidasMzn;
      totalSaidasEur += p.saidasEur;
      totalSaidasPreventivaEur += p.saidasPreventivaEur;
      totalSaidasCorretivaEur += p.saidasCorretivaEur;
      totalSaidasMaOperacaoEur += p.saidasMaOperacaoEur;

      Object.values(p.years).forEach((yr) => {
        yr.saldoMzn = yr.entradasMzn - yr.saidasMzn;
        yr.saldoEur = yr.entradasEur - yr.saidasEur;

        Object.values(yr.months).forEach((mo) => {
          mo.saldoMzn = mo.entradasMzn - mo.saidasMzn;
          mo.saldoEur = mo.entradasEur - mo.saidasEur;
        });
      });

      return p;
    });

    const sortedYears = Array.from(allYearsSet).sort((a, b) => b - a);

    return {
      projects: projectList,
      availableYears: sortedYears,
      globalTotals: {
        entradasMzn: totalEntradasMzn,
        entradasEur: totalEntradasEur,
        saidasMzn: totalSaidasMzn,
        saidasEur: totalSaidasEur,
        saidasPreventivaEur: totalSaidasPreventivaEur,
        saidasCorretivaEur: totalSaidasCorretivaEur,
        saidasMaOperacaoEur: totalSaidasMaOperacaoEur,
        saldoMzn: totalEntradasMzn - totalSaidasMzn,
        saldoEur: totalEntradasEur - totalSaidasEur,
      },
    };
  }, [entradas, saidas, stocks]);

  // Filtragem e Ordenação por Projeto, Ano e Mês
  const filteredAnalysis = useMemo(() => {
    let list = comessasCostAnalysis.projects;

    // Filtro por projeto
    if (comessaFilter !== 'TODAS') {
      list = list.filter((p) => p.code === comessaFilter || p.fullRdaTitle === comessaFilter || p.name === comessaFilter);
    }

    // Busca textual por código ou nome
    if (comessaSearch.trim()) {
      const q = comessaSearch.trim().toLowerCase();
      list = list.filter(
        (p) =>
          p.code.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.fullRdaTitle.toLowerCase().includes(q)
      );
    }

    // Totais específicos para cada projeto de acordo com os filtros de Ano e Mês ativos
    const isPeriodFiltered = selectedYearFilter !== 'TODOS' || selectedMonths.length > 0;

    const processedList = list.map((p) => {
      let entMzn = 0;
      let entEur = 0;
      let saiMzn = 0;
      let saiEur = 0;
      let saiPreventivaEur = 0;
      let saiCorretivaEur = 0;
      let saiMaOperacaoEur = 0;
      let entCnt = 0;
      let saiCnt = 0;
      let saiPreventivaCnt = 0;
      let saiCorretivaCnt = 0;
      let saiMaOperacaoCnt = 0;

      const yearKeys =
        selectedYearFilter === 'TODOS'
          ? Object.keys(p.years)
          : p.years[selectedYearFilter]
          ? [selectedYearFilter]
          : [];

      yearKeys.forEach((yKey) => {
        const yr = p.years[yKey];
        if (!yr) return;

        Object.values(yr.months).forEach((mo) => {
          if (selectedMonths.length > 0 && !selectedMonths.includes(String(mo.monthNumber))) {
            return;
          }
          entMzn += mo.entradasMzn;
          entEur += mo.entradasEur;
          saiMzn += mo.saidasMzn;
          saiEur += mo.saidasEur;
          saiPreventivaEur += mo.saidasPreventivaEur;
          saiCorretivaEur += mo.saidasCorretivaEur;
          saiMaOperacaoEur += mo.saidasMaOperacaoEur;
          entCnt += mo.entradasCount;
          saiCnt += mo.saidasCount;
          saiPreventivaCnt += mo.saidasPreventivaCount;
          saiCorretivaCnt += mo.saidasCorretivaCount;
          saiMaOperacaoCnt += mo.saidasMaOperacaoCount;
        });
      });

      const displayEntradasMzn = isPeriodFiltered ? entMzn : p.entradasMzn;
      const displayEntradasEur = isPeriodFiltered ? entEur : p.entradasEur;
      const displaySaidasMzn = isPeriodFiltered ? saiMzn : p.saidasMzn;
      const displaySaidasEur = isPeriodFiltered ? saiEur : p.saidasEur;
      const displaySaidasPreventivaEur = isPeriodFiltered ? saiPreventivaEur : p.saidasPreventivaEur;
      const displaySaidasCorretivaEur = isPeriodFiltered ? saiCorretivaEur : p.saidasCorretivaEur;
      const displaySaidasMaOperacaoEur = isPeriodFiltered ? saiMaOperacaoEur : p.saidasMaOperacaoEur;
      const displaySaldoMzn = displayEntradasMzn - displaySaidasMzn;
      const displaySaldoEur = displayEntradasEur - displaySaidasEur;
      const displayEntradasCount = isPeriodFiltered ? entCnt : p.entradasCount;
      const displaySaidasCount = isPeriodFiltered ? saiCnt : p.saidasCount;
      const displaySaidasPreventivaCount = isPeriodFiltered ? saiPreventivaCnt : p.saidasPreventivaCount;
      const displaySaidasCorretivaCount = isPeriodFiltered ? saiCorretivaCnt : p.saidasCorretivaCount;
      const displaySaidasMaOperacaoCount = isPeriodFiltered ? saiMaOperacaoCnt : p.saidasMaOperacaoCount;

      const hasActivityInFilter = !isPeriodFiltered || (entCnt > 0 || saiCnt > 0);

      // Filtro por tipo de manutenção
      let matchesMaintType = true;
      if (maintTypeFilter === 'preventiva') {
        matchesMaintType = displaySaidasPreventivaEur > 0 || displaySaidasPreventivaCount > 0;
      } else if (maintTypeFilter === 'corretiva') {
        matchesMaintType = displaySaidasCorretivaEur > 0 || displaySaidasCorretivaCount > 0;
      } else if (maintTypeFilter === 'ma_operacao') {
        matchesMaintType = displaySaidasMaOperacaoEur > 0 || displaySaidasMaOperacaoCount > 0;
      }

      return {
        ...p,
        displayEntradasMzn,
        displayEntradasEur,
        displaySaidasMzn,
        displaySaidasEur,
        displaySaidasPreventivaEur,
        displaySaidasCorretivaEur,
        displaySaidasMaOperacaoEur,
        displaySaldoMzn,
        displaySaldoEur,
        displayEntradasCount,
        displaySaidasCount,
        displaySaidasPreventivaCount,
        displaySaidasCorretivaCount,
        displaySaidasMaOperacaoCount,
        hasActivityInFilter,
        matchesMaintType,
      };
    });

    const finalList = processedList.filter((p) => {
      if (isPeriodFiltered && !p.hasActivityInFilter) return false;
      if (maintTypeFilter !== 'TODOS' && !p.matchesMaintType) return false;
      return true;
    });

    // Ordenação flexível em Euros (EUR) incluindo tipos de manutenção
    const sorted = [...finalList];
    if (comessaSortBy === 'saidas') {
      sorted.sort((a, b) => b.displaySaidasEur - a.displaySaidasEur);
    } else if (comessaSortBy === 'preventiva') {
      sorted.sort((a, b) => b.displaySaidasPreventivaEur - a.displaySaidasPreventivaEur);
    } else if (comessaSortBy === 'corretiva') {
      sorted.sort((a, b) => b.displaySaidasCorretivaEur - a.displaySaidasCorretivaEur);
    } else if (comessaSortBy === 'ma_operacao') {
      sorted.sort((a, b) => b.displaySaidasMaOperacaoEur - a.displaySaidasMaOperacaoEur);
    } else if (comessaSortBy === 'entradas') {
      sorted.sort((a, b) => b.displayEntradasEur - a.displayEntradasEur);
    } else if (comessaSortBy === 'saldo') {
      sorted.sort((a, b) => b.displaySaldoEur - a.displaySaldoEur);
    } else if (comessaSortBy === 'code') {
      sorted.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    } else {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    }

    // Totais consolidados para os cards de métricas
    const totals = sorted.reduce(
      (acc, p) => {
        acc.entradasMzn += p.displayEntradasMzn;
        acc.entradasEur += p.displayEntradasEur;
        acc.saidasMzn += p.displaySaidasMzn;
        acc.saidasEur += p.displaySaidasEur;
        acc.saidasPreventivaEur += p.displaySaidasPreventivaEur;
        acc.saidasCorretivaEur += p.displaySaidasCorretivaEur;
        acc.saidasMaOperacaoEur += p.displaySaidasMaOperacaoEur;
        acc.entradasCount += p.displayEntradasCount;
        acc.saidasCount += p.displaySaidasCount;
        acc.saidasPreventivaCount += p.displaySaidasPreventivaCount;
        acc.saidasCorretivaCount += p.displaySaidasCorretivaCount;
        acc.saidasMaOperacaoCount += p.displaySaidasMaOperacaoCount;
        return acc;
      },
      {
        entradasMzn: 0,
        entradasEur: 0,
        saidasMzn: 0,
        saidasEur: 0,
        saidasPreventivaEur: 0,
        saidasCorretivaEur: 0,
        saidasMaOperacaoEur: 0,
        entradasCount: 0,
        saidasCount: 0,
        saidasPreventivaCount: 0,
        saidasCorretivaCount: 0,
        saidasMaOperacaoCount: 0,
      }
    );

    return {
      projects: sorted,
      totals: {
        ...totals,
        saldoMzn: totals.entradasMzn - totals.saidasMzn,
        saldoEur: totals.entradasEur - totals.saidasEur,
      },
    };
  }, [comessasCostAnalysis, comessaFilter, comessaSearch, maintTypeFilter, comessaSortBy, selectedYearFilter, selectedMonths]);

  // Agrupamento Cronológico Geral (Ano -> Mês -> Projetos)
  const timelineAnalysis = useMemo(() => {
    interface MonthTimeline {
      yearMonthKey: string;
      monthKey: string;
      monthName: string;
      monthNumber: number;
      year: number;
      sortKey: number;
      entradasMzn: number;
      entradasEur: number;
      saidasMzn: number;
      saidasEur: number;
      saidasPreventivaEur: number;
      saidasCorretivaEur: number;
      saidasMaOperacaoEur: number;
      saldoMzn: number;
      saldoEur: number;
      entradasCount: number;
      saidasCount: number;
      saidasPreventivaCount: number;
      saidasCorretivaCount: number;
      saidasMaOperacaoCount: number;
      projects: Array<{
        code: string;
        name: string;
        fullRdaTitle: string;
        entradasMzn: number;
        entradasEur: number;
        saidasMzn: number;
        saidasEur: number;
        saidasPreventivaEur: number;
        saidasCorretivaEur: number;
        saidasMaOperacaoEur: number;
        saldoMzn: number;
        saldoEur: number;
        entradasCount: number;
        saidasCount: number;
        saidasPreventivaCount: number;
        saidasCorretivaCount: number;
        saidasMaOperacaoCount: number;
      }>;
    }

    interface YearTimeline {
      year: number;
      entradasMzn: number;
      entradasEur: number;
      saidasMzn: number;
      saidasEur: number;
      saidasPreventivaEur: number;
      saidasCorretivaEur: number;
      saidasMaOperacaoEur: number;
      saldoMzn: number;
      saldoEur: number;
      entradasCount: number;
      saidasCount: number;
      saidasPreventivaCount: number;
      saidasCorretivaCount: number;
      saidasMaOperacaoCount: number;
      months: MonthTimeline[];
    }

    const yearMap = new Map<number, YearTimeline>();

    comessasCostAnalysis.projects.forEach((proj) => {
      Object.values(proj.years).forEach((yr) => {
        if (selectedYearFilter !== 'TODOS' && String(yr.year) !== selectedYearFilter) return;

        let yTimeline = yearMap.get(yr.year);
        if (!yTimeline) {
          yTimeline = {
            year: yr.year,
            entradasMzn: 0,
            entradasEur: 0,
            saidasMzn: 0,
            saidasEur: 0,
            saidasPreventivaEur: 0,
            saidasCorretivaEur: 0,
            saidasMaOperacaoEur: 0,
            saldoMzn: 0,
            saldoEur: 0,
            entradasCount: 0,
            saidasCount: 0,
            saidasPreventivaCount: 0,
            saidasCorretivaCount: 0,
            saidasMaOperacaoCount: 0,
            months: [],
          };
          yearMap.set(yr.year, yTimeline);
        }

        Object.values(yr.months).forEach((mo) => {
          if (selectedMonths.length > 0 && !selectedMonths.includes(String(mo.monthNumber))) return;

          let mTimeline = yTimeline!.months.find((m) => m.yearMonthKey === mo.yearMonthKey);
          if (!mTimeline) {
            mTimeline = {
              yearMonthKey: mo.yearMonthKey,
              monthKey: mo.monthKey,
              monthName: mo.monthName,
              monthNumber: mo.monthNumber,
              year: mo.year,
              sortKey: mo.sortKey,
              entradasMzn: 0,
              entradasEur: 0,
              saidasMzn: 0,
              saidasEur: 0,
              saidasPreventivaEur: 0,
              saidasCorretivaEur: 0,
              saidasMaOperacaoEur: 0,
              saldoMzn: 0,
              saldoEur: 0,
              entradasCount: 0,
              saidasCount: 0,
              saidasPreventivaCount: 0,
              saidasCorretivaCount: 0,
              saidasMaOperacaoCount: 0,
              projects: [],
            };
            yTimeline!.months.push(mTimeline);
          }

          if (mo.entradasCount > 0 || mo.saidasCount > 0) {
            mTimeline.entradasMzn += mo.entradasMzn;
            mTimeline.entradasEur += mo.entradasEur;
            mTimeline.saidasMzn += mo.saidasMzn;
            mTimeline.saidasEur += mo.saidasEur;
            mTimeline.saidasPreventivaEur += mo.saidasPreventivaEur;
            mTimeline.saidasCorretivaEur += mo.saidasCorretivaEur;
            mTimeline.saidasMaOperacaoEur += mo.saidasMaOperacaoEur;
            mTimeline.entradasCount += mo.entradasCount;
            mTimeline.saidasCount += mo.saidasCount;
            mTimeline.saidasPreventivaCount += mo.saidasPreventivaCount;
            mTimeline.saidasCorretivaCount += mo.saidasCorretivaCount;
            mTimeline.saidasMaOperacaoCount += mo.saidasMaOperacaoCount;

            yTimeline!.entradasMzn += mo.entradasMzn;
            yTimeline!.entradasEur += mo.entradasEur;
            yTimeline!.saidasMzn += mo.saidasMzn;
            yTimeline!.saidasEur += mo.saidasEur;
            yTimeline!.saidasPreventivaEur += mo.saidasPreventivaEur;
            yTimeline!.saidasCorretivaEur += mo.saidasCorretivaEur;
            yTimeline!.saidasMaOperacaoEur += mo.saidasMaOperacaoEur;
            yTimeline!.entradasCount += mo.entradasCount;
            yTimeline!.saidasCount += mo.saidasCount;
            yTimeline!.saidasPreventivaCount += mo.saidasPreventivaCount;
            yTimeline!.saidasCorretivaCount += mo.saidasCorretivaCount;
            yTimeline!.saidasMaOperacaoCount += mo.saidasMaOperacaoCount;

            mTimeline.projects.push({
              code: proj.code,
              name: proj.name,
              fullRdaTitle: proj.fullRdaTitle,
              entradasMzn: mo.entradasMzn,
              entradasEur: mo.entradasEur,
              saidasMzn: mo.saidasMzn,
              saidasEur: mo.saidasEur,
              saidasPreventivaEur: mo.saidasPreventivaEur,
              saidasCorretivaEur: mo.saidasCorretivaEur,
              saidasMaOperacaoEur: mo.saidasMaOperacaoEur,
              saldoMzn: mo.saldoMzn,
              saldoEur: mo.saldoEur,
              entradasCount: mo.entradasCount,
              saidasCount: mo.saidasCount,
              saidasPreventivaCount: mo.saidasPreventivaCount,
              saidasCorretivaCount: mo.saidasCorretivaCount,
              saidasMaOperacaoCount: mo.saidasMaOperacaoCount,
            });
          }
        });
      });
    });

    const result = Array.from(yearMap.values())
      .sort((a, b) => b.year - a.year)
      .map((y) => {
        y.saldoMzn = y.entradasMzn - y.saidasMzn;
        y.saldoEur = y.entradasEur - y.saidasEur;
        y.months.sort((a, b) => b.sortKey - a.sortKey);
        y.months.forEach((m) => {
          m.saldoMzn = m.entradasMzn - m.saidasMzn;
          m.saldoEur = m.entradasEur - m.saidasEur;
          m.projects.sort((a, b) => b.saidasEur - a.saidasEur);
        });
        return y;
      });

    return result;
  }, [comessasCostAnalysis, selectedYearFilter, selectedMonths]);

  // Lista única de projetos para o menu seletor
  const uniqueProjectOptions = useMemo(() => {
    return [...comessasCostAnalysis.projects].sort((a, b) =>
      a.code.localeCompare(b.code, undefined, { numeric: true })
    );
  }, [comessasCostAnalysis]);

  // Top projetos para gráfico comparativo (separado por tipos de manutenção e entradas)
  const projectsChartData = useMemo(() => {
    return [...filteredAnalysis.projects]
      .sort((a, b) => (b.displaySaidasEur + b.displayEntradasEur) - (a.displaySaidasEur + a.displayEntradasEur))
      .slice(0, 8)
      .map((p) => ({
        name: `${p.code} - ${p.name.length > 14 ? `${p.name.slice(0, 12)}...` : p.name}`,
        code: p.code,
        fullName: p.fullRdaTitle,
        preventivaEur: Math.round(p.displaySaidasPreventivaEur),
        corretivaEur: Math.round(p.displaySaidasCorretivaEur),
        maOperacaoEur: Math.round(p.displaySaidasMaOperacaoEur),
        saidasEur: Math.round(p.displaySaidasEur),
        entradasEur: Math.round(p.displayEntradasEur),
      }));
  }, [filteredAnalysis]);

  // Exportação profissional para Excel com separação por tipo de manutenção e total de custos por mês para cada comessa (somente em Euros - EUR)
  const handleExportComessasToExcel = () => {
    if (!comessasCostAnalysis.projects.length) return;

    // Aba 1: Resumo Geral por Projeto / Comessa (EUR)
    const summaryRows = comessasCostAnalysis.projects.map((p) => ({
      'CÓDIGO PROJETO / COMESSA': p.code,
      'NOME PROJETO': p.name,
      'DESIGNAÇÃO OFICIAL RDA': p.fullRdaTitle,
      'CUSTO M. PREVENTIVA (EUR)': Math.round(p.saidasPreventivaEur * 100) / 100,
      'CUSTO M. CORRETIVA (EUR)': Math.round(p.saidasCorretivaEur * 100) / 100,
      'CUSTO MÁ OPERAÇÃO (EUR)': Math.round(p.saidasMaOperacaoEur * 100) / 100,
      'TOTAL CUSTO SAÍDAS (EUR)': Math.round(p.saidasEur * 100) / 100,
      'ENTRADA TOTAL (EUR)': Math.round(p.entradasEur * 100) / 100,
      'SALDO / BALANÇO (EUR)': Math.round(p.saldoEur * 100) / 100,
      'Nº SAÍDAS PREVENTIVA': p.saidasPreventivaCount,
      'Nº SAÍDAS CORRETIVA': p.saidasCorretivaCount,
      'Nº SAÍDAS MÁ OPERAÇÃO': p.saidasMaOperacaoCount,
      'TOTAL REGISTOS SAÍDAS': p.saidasCount,
      'TOTAL REGISTOS ENTRADAS': p.entradasCount,
    }));

    // Aba 2: Total do Custo por Mês para Cada Comessa (EUR)
    const monthlyRows: any[] = [];
    comessasCostAnalysis.projects.forEach((p) => {
      const sortedYears = Object.values(p.years).sort((a, b) => b.year - a.year);
      sortedYears.forEach((yr) => {
        const sortedMonths = Object.values(yr.months).sort((a, b) => b.sortKey - a.sortKey);
        sortedMonths.forEach((m) => {
          monthlyRows.push({
            'CÓDIGO PROJETO / COMESSA': p.code,
            'NOME PROJETO': p.name,
            'DESIGNAÇÃO OFICIAL RDA': p.fullRdaTitle,
            'ANO': yr.year,
            'MÊS': m.monthName,
            'PERÍODO': m.monthKey,
            'CUSTO M. PREVENTIVA (EUR)': Math.round(m.saidasPreventivaEur * 100) / 100,
            'CUSTO M. CORRETIVA (EUR)': Math.round(m.saidasCorretivaEur * 100) / 100,
            'CUSTO MÁ OPERAÇÃO (EUR)': Math.round(m.saidasMaOperacaoEur * 100) / 100,
            'TOTAL CUSTO NO MÊS (EUR)': Math.round(m.saidasEur * 100) / 100,
            'ENTRADAS DO MÊS (EUR)': Math.round(m.entradasEur * 100) / 100,
            'SALDO DO MÊS (EUR)': Math.round(m.saldoEur * 100) / 100,
            'Nº SAÍDAS PREVENTIVA': m.saidasPreventivaCount,
            'Nº SAÍDAS CORRETIVA': m.saidasCorretivaCount,
            'Nº SAÍDAS MÁ OPERAÇÃO': m.saidasMaOperacaoCount,
            'TOTAL REGISTOS SAÍDAS': m.saidasCount,
            'TOTAL REGISTOS ENTRADAS': m.entradasCount,
          });
        });
      });
    });

    // Aba 3: Consolidado Anual por Comessa (EUR)
    const annualRows: any[] = [];
    comessasCostAnalysis.projects.forEach((p) => {
      const sortedYears = Object.values(p.years).sort((a, b) => b.year - a.year);
      sortedYears.forEach((yr) => {
        annualRows.push({
          'ANO': yr.year,
          'CÓDIGO PROJETO / COMESSA': p.code,
          'NOME PROJETO': p.name,
          'DESIGNAÇÃO OFICIAL RDA': p.fullRdaTitle,
          'CUSTO ANUAL PREVENTIVA (EUR)': Math.round(yr.saidasPreventivaEur * 100) / 100,
          'CUSTO ANUAL CORRETIVA (EUR)': Math.round(yr.saidasCorretivaEur * 100) / 100,
          'CUSTO ANUAL MÁ OPERAÇÃO (EUR)': Math.round(yr.saidasMaOperacaoEur * 100) / 100,
          'TOTAL CUSTO SAÍDAS ANO (EUR)': Math.round(yr.saidasEur * 100) / 100,
          'ENTRADAS ANUAIS (EUR)': Math.round(yr.entradasEur * 100) / 100,
          'SALDO ANUAL (EUR)': Math.round(yr.saldoEur * 100) / 100,
          'Nº SAÍDAS PREVENTIVA': yr.saidasPreventivaCount,
          'Nº SAÍDAS CORRETIVA': yr.saidasCorretivaCount,
          'Nº SAÍDAS MÁ OPERAÇÃO': yr.saidasMaOperacaoCount,
          'TOTAL REGISTOS SAÍDAS': yr.saidasCount,
          'TOTAL REGISTOS ENTRADAS': yr.entradasCount,
        });
      });
    });

    const wb = XLSX.utils.book_new();
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    const wsMonthly = XLSX.utils.json_to_sheet(monthlyRows);
    const wsAnnual = XLSX.utils.json_to_sheet(annualRows);

    XLSX.utils.book_append_sheet(wb, wsSummary, 'RESUMO_COMESSAS_EUR');
    XLSX.utils.book_append_sheet(wb, wsMonthly, 'CUSTO_MENSAL_POR_COMESSA');
    XLSX.utils.book_append_sheet(wb, wsAnnual, 'CONSOLIDADO_ANUAL_EUR');
    XLSX.writeFile(wb, `RELATORIO_CUSTOS_MANUTENCAO_COMESSAS_EUR_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };


  // Consolidação direta da folha RDA em processos unitários sucessivos (PB001, PB002...)
  const unitaryRDAs = useMemo(() => {
    return consolidateUnitaryRDAs(rda);
  }, [rda]);

  // Filtro de artigos com descrição válida
  const isValidDesc = (it: any) => {
    const desc = String(it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || it['DESCRICAO'] || '').trim();
    if (!desc) return false;
    const lower = desc.toLowerCase();
    return (
      desc !== '-' &&
      desc !== '.' &&
      lower !== 'n/a' &&
      lower !== '#n/a' &&
      !lower.includes('sem descri') &&
      !lower.includes('sem descricao')
    );
  };

  // 1. DADOS TOTAIS E FINANCEIROS
  const totals = useMemo(() => {
    const validStocks = stocks.filter(isValidDesc);

    let totalMzn = 0;
    let totalEur = 0;
    let partsMzn = 0;
    let lubesMzn = 0;

    validStocks.forEach((s) => {
      const qty = parseQty(s['STOCK']);
      const mznPrice = parseQty(s['UNIT PRICE MZN']);
      const eurPrice = parseQty(s['UNIT PRICE EUR']);
      const itemValMzn = qty * mznPrice;
      const itemValEur = qty * eurPrice;

      totalMzn += itemValMzn;
      totalEur += itemValEur;

      if (isLubricantItem(s)) {
        lubesMzn += itemValMzn;
      } else {
        partsMzn += itemValMzn;
      }
    });

    let partsEntradasQty = 0;
    let partsSaidasQty = 0;
    let lubesEntradasQty = 0;
    let lubesSaidasQty = 0;

    entradas.forEach((e) => {
      const q = parseQty(e['QTD']) || 1;
      if (isLubricantItem(e)) lubesEntradasQty += q;
      else partsEntradasQty += q;
    });

    saidas.forEach((s) => {
      const q = parseQty(s['QTD']) || 1;
      if (isLubricantItem(s)) lubesSaidasQty += q;
      else partsSaidasQty += q;
    });

    // Status das Requisições de Compra (RDA) - Contadas por Nº de RDA da folha RDA
    let pendingCount = 0;
    let waitingPOCount = 0;
    let receivedCount = 0;
    let cancelledCount = 0;

    unitaryRDAs.forEach((ur) => {
      if (ur.status === 'Cancelada') {
        cancelledCount++;
      } else if (ur.status === 'Recebida') {
        receivedCount++;
      } else {
        // Status Pendente: ditado estritamente por WAITING / ESPERA / PENDENTE na folha RDA
        pendingCount++;
        const isPO =
          ur.statusDetail.includes('PO') ||
          ur.items.some((it) => {
            const s = String(it['STATUS'] || '').toUpperCase();
            const days = Number(it['DAYS OF WAITING PO']);
            return s.includes('PO') || (!isNaN(days) && days > 0);
          });
        if (isPO) {
          waitingPOCount++;
        }
      }
    });

    const rdaStatusCounts: Record<'Pendente' | 'A Espera' | 'Recebida' | 'Cancelada', number> = {
      Pendente: pendingCount, // Ditado estritamente pelo status WAITING da folha RDA
      'A Espera': waitingPOCount, // Requições pendentes que aguardam especificamente PO
      Recebida: receivedCount,
      Cancelada: cancelledCount,
    };

    return {
      totalMzn,
      totalEur,
      partsMzn,
      lubesMzn,
      partsEntradasQty,
      partsSaidasQty,
      lubesEntradasQty,
      lubesSaidasQty,
      rdaStatusCounts,
      totalUniqueRdas: unitaryRDAs.length,
      totalRdaItemRows: rda.length,
    };
  }, [stocks, entradas, saidas, rda, unitaryRDAs]);

  // Lista filtrada e ordenada das RDAs da folha RDA
  const filteredUnitaryRDAs = useMemo(() => {
    const q = rdaSearch.toLowerCase().trim();
    let list = unitaryRDAs;

    if (rdaStatusFilter !== 'ALL') {
      if (rdaStatusFilter === 'A Espera') {
        list = list.filter(
          (item) =>
            item.status === 'Pendente' &&
            (item.statusDetail.includes('PO') ||
              item.items.some((it) => {
                const s = String(it['STATUS'] || '').toUpperCase();
                const days = Number(it['DAYS OF WAITING PO']);
                return s.includes('PO') || (!isNaN(days) && days > 0);
              }))
        );
      } else {
        list = list.filter((item) => item.status === rdaStatusFilter);
      }
    }

    if (q) {
      list = list.filter(
        (item) =>
          item.rdaNo.toLowerCase().includes(q) ||
          item.rawNo.toLowerCase().includes(q) ||
          item.requestor.toLowerCase().includes(q) ||
          item.project.toLowerCase().includes(q) ||
          item.itemsSummary.toLowerCase().includes(q) ||
          item.items.some((it) => {
            const desc = String(it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || '').toLowerCase();
            const part = String(it['N.S PART NUMBER'] || '').toLowerCase();
            return desc.includes(q) || part.includes(q);
          })
      );
    }

    return [...list].sort((a, b) => {
      if (rdaSortDirection === 'asc') {
        if (a.seqNumber !== b.seqNumber) return a.seqNumber - b.seqNumber;
        return a.rdaNo.localeCompare(b.rdaNo, undefined, { numeric: true });
      } else {
        if (a.seqNumber !== b.seqNumber) return b.seqNumber - a.seqNumber;
        return b.rdaNo.localeCompare(a.rdaNo, undefined, { numeric: true });
      }
    });
  }, [unitaryRDAs, rdaSearch, rdaStatusFilter, rdaSortDirection]);

  // 2. GRÁFICO 1 EM COLUNAS: ENTRADA E SAÍDA DE PEÇAS
  const partsChartData = useMemo(() => {
    if (partsViewMode === 'category') {
      const categoryMap: Record<string, { category: string; entradas: number; saidas: number }> = {};

      const defaultPartCats = [
        'Powertrain & Motor',
        'Peças Elétricas',
        'Filtros',
        'Material Rodante',
        'Pneus & Câmaras',
        'Ferramentas',
        'Consumíveis & Gerais',
      ];

      defaultPartCats.forEach((cat) => {
        categoryMap[cat] = { category: cat, entradas: 0, saidas: 0 };
      });

      entradas.forEach((e) => {
        if (!isLubricantItem(e)) {
          const cat = getPartCategory(e);
          if (!categoryMap[cat]) categoryMap[cat] = { category: cat, entradas: 0, saidas: 0 };
          categoryMap[cat].entradas += parseQty(e['QTD'] !== undefined ? e['QTD'] : (e as any)['QUANTIDADE'] || 1);
        }
      });

      saidas.forEach((s) => {
        if (!isLubricantItem(s)) {
          const cat = getPartCategory(s);
          if (!categoryMap[cat]) categoryMap[cat] = { category: cat, entradas: 0, saidas: 0 };
          categoryMap[cat].saidas += parseQty(s['QTD'] !== undefined ? s['QTD'] : (s as any)['QUANTIDADE'] || 1);
        }
      });

      return Object.values(categoryMap).filter((item) => item.entradas > 0 || item.saidas > 0);
    } else {
      // Por linha do tempo (Mês)
      const monthMap: Record<string, { category: string; entradas: number; saidas: number }> = {};

      entradas.forEach((e) => {
        if (!isLubricantItem(e)) {
          const rawDate = e['DATE'] || (e as any)['DATA'] || (e as any)['DATA RECEPÇÃO'] || (e as any)['RECEPTION DATE'] || (e as any)._createdAt;
          const m = getRecordMonthKey(rawDate);
          if (!monthMap[m]) monthMap[m] = { category: m, entradas: 0, saidas: 0 };
          monthMap[m].entradas += parseQty(e['QTD'] !== undefined ? e['QTD'] : (e as any)['QUANTIDADE'] || 1);
        }
      });

      saidas.forEach((s) => {
        if (!isLubricantItem(s)) {
          const rawDate = s['DATE'] || (s as any)['DATA'] || (s as any)._createdAt;
          const m = getRecordMonthKey(rawDate);
          if (!monthMap[m]) monthMap[m] = { category: m, entradas: 0, saidas: 0 };
          monthMap[m].saidas += parseQty(s['QTD'] !== undefined ? s['QTD'] : (s as any)['QUANTIDADE'] || 1);
        }
      });

      return Object.values(monthMap).slice(-8); // últimos 8 meses
    }
  }, [entradas, saidas, partsViewMode]);

  // 3. GRÁFICO 2 EM COLUNAS: ENTRADA E SAÍDA DE LUBRIFICANTES
  const lubesChartData = useMemo(() => {
    if (lubesViewMode === 'type') {
      const typeMap: Record<string, { category: string; entradas: number; saidas: number }> = {};

      const defaultLubeTypes = [
        'Motor 15W40',
        'Hidráulico (ISO 46/68)',
        'Transmissão & Valvolina',
        'Monograu (10W/30W)',
        'Fluido ATF & Direção',
        'Massas & Graxas (EP2)',
        'Refrigerante / Coolant',
        'Outros Lubrificantes',
      ];

      defaultLubeTypes.forEach((tName) => {
        typeMap[tName] = { category: tName, entradas: 0, saidas: 0 };
      });

      entradas.forEach((e) => {
        if (isLubricantItem(e)) {
          const type = getLubricantType(e);
          if (!typeMap[type]) typeMap[type] = { category: type, entradas: 0, saidas: 0 };
          typeMap[type].entradas += parseQty(e['QTD'] !== undefined ? e['QTD'] : (e as any)['QUANTIDADE'] || 1);
        }
      });

      saidas.forEach((s) => {
        if (isLubricantItem(s)) {
          const type = getLubricantType(s);
          if (!typeMap[type]) typeMap[type] = { category: type, entradas: 0, saidas: 0 };
          typeMap[type].saidas += parseQty(s['QTD'] !== undefined ? s['QTD'] : (s as any)['QUANTIDADE'] || 1);
        }
      });

      return Object.values(typeMap).filter((item) => item.entradas > 0 || item.saidas > 0);
    } else {
      // Por linha do tempo (Mês)
      const monthMap: Record<string, { category: string; entradas: number; saidas: number }> = {};

      entradas.forEach((e) => {
        if (isLubricantItem(e)) {
          const rawDate = e['DATE'] || (e as any)['DATA'] || (e as any)['DATA RECEPÇÃO'] || (e as any)['RECEPTION DATE'] || (e as any)._createdAt;
          const m = getRecordMonthKey(rawDate);
          if (!monthMap[m]) monthMap[m] = { category: m, entradas: 0, saidas: 0 };
          monthMap[m].entradas += parseQty(e['QTD'] !== undefined ? e['QTD'] : (e as any)['QUANTIDADE'] || 1);
        }
      });

      saidas.forEach((s) => {
        if (isLubricantItem(s)) {
          const rawDate = s['DATE'] || (s as any)['DATA'] || (s as any)._createdAt;
          const m = getRecordMonthKey(rawDate);
          if (!monthMap[m]) monthMap[m] = { category: m, entradas: 0, saidas: 0 };
          monthMap[m].saidas += parseQty(s['QTD'] !== undefined ? s['QTD'] : (s as any)['QUANTIDADE'] || 1);
        }
      });

      return Object.values(monthMap).slice(-8);
    }
  }, [entradas, saidas, lubesViewMode]);

  // 4. GRÁFICO 3 EM PIZZA: CLASSIFICAÇÃO DE STOCK POR CATEGORIA (CORES DIFERENTES)
  const stockCategoryPieData = useMemo(() => {
    const validStocks = stocks.filter(isValidDesc);

    const agg: Record<string, { name: string; qty: number; skus: number; value: number; color: string }> = {};

    STOCK_CATEGORIES.forEach((cat) => {
      agg[cat] = {
        name: cat,
        qty: 0,
        skus: 0,
        value: 0,
        color: CATEGORY_COLORS[cat] || '#64748b',
      };
    });

    validStocks.forEach((item) => {
      const rawCat = (item['CATEGORIA'] as StockCategory) || 'CONSUMABLES & GENERAL PARTS';
      const cat = STOCK_CATEGORIES.includes(rawCat as any) ? rawCat : 'CONSUMABLES & GENERAL PARTS';

      if (!agg[cat]) {
        agg[cat] = {
          name: cat,
          qty: 0,
          skus: 0,
          value: 0,
          color: CATEGORY_COLORS[cat] || '#64748b',
        };
      }

      const q = parseQty(item['STOCK']);
      const pMzn = parseQty(item['UNIT PRICE MZN']);
      const totalItemMzn = parseQty(item['TOTAL PRICE MZN']) || (q * pMzn);

      agg[cat].skus += 1;
      agg[cat].qty += Math.max(0, q); // Contabiliza stock físico positivo
      agg[cat].value += Math.max(0, totalItemMzn);
    });

    return Object.values(agg)
      .filter((entry) => entry.skus > 0)
      .map((entry) => ({
        ...entry,
        valueForChart:
          categoryMetric === 'qty'
            ? entry.qty
            : categoryMetric === 'skus'
            ? entry.skus
            : entry.value,
      }))
      .sort((a, b) => b.valueForChart - a.valueForChart);
  }, [stocks, categoryMetric]);

  const totalCategoryChartValue = useMemo(() => {
    return stockCategoryPieData.reduce((acc, curr) => acc + curr.valueForChart, 0);
  }, [stockCategoryPieData]);

  // 5. GRÁFICO 4 EM PIZZA: AQUISIÇÕES POR LOCAL (MAPUTO, PEMBA, ITÁLIA, NAMPULA) COM CORES DIFERENTES
  const locationAcquisitionsPieData = useMemo(() => {
    const locMap: Record<
      'Maputo' | 'Pemba' | 'Itália' | 'Nampula' | 'Outros',
      { name: string; orders: number; qty: number; value: number; color: string }
    > = {
      Maputo: { name: 'Maputo', orders: 0, qty: 0, value: 0, color: LOCATION_COLORS['Maputo'] },
      Pemba: { name: 'Pemba', orders: 0, qty: 0, value: 0, color: LOCATION_COLORS['Pemba'] },
      Itália: { name: 'Itália', orders: 0, qty: 0, value: 0, color: LOCATION_COLORS['Itália'] },
      Nampula: { name: 'Nampula', orders: 0, qty: 0, value: 0, color: LOCATION_COLORS['Nampula'] },
      Outros: { name: 'Outros', orders: 0, qty: 0, value: 0, color: LOCATION_COLORS['Outros'] },
    };

    // 1. Processa Requisições de Aquisição (RDA)
    rda.forEach((r) => {
      const site = getRdaVal(r, 'PURCHASE SITE', 'PURCHASE\n SITE', 'PURCHASE \n SITE', 'LOCAL DE COMPRA', 'LOCAL COMPRA', 'LOCAL DE AQUISIÇÃO');
      const sup = getRdaVal(r, 'SUPPLIER NAME', 'SUPPLIER \n NAME', 'SUPPLIER', 'FORNECEDOR');
      const loc = getRdaVal(r, 'LOCATION', 'LOCAL');
      const locKey = normalizePurchaseLocation(site, sup, loc);

      const qRaw = getRdaVal(r, 'QTD REQUESTED', 'QTD\n REQUESTED', 'QTD RECEIVED', 'QTD\n RECEIVED', 'QTD');
      const q = parseQty(qRaw);
      const qty = isNaN(q) || q <= 0 ? 1 : q;

      const vRaw = getRdaVal(r, 'TOTAL PRICE MZN', 'TOTAL\n PRICE MZN', 'PRECO TOTAL MZN', 'TOTAL MZN');
      const unitRaw = getRdaVal(r, 'UNIT PRICE MZN', 'UNIT\n PRICE MZN', 'PRECO UNIT MZN', 'UNIT PRICE');
      let val = parseQty(vRaw);
      if (isNaN(val) || val <= 0) {
        const unit = parseQty(unitRaw);
        val = isNaN(unit) ? 0 : qty * unit;
      }

      locMap[locKey].orders += 1;
      locMap[locKey].qty += qty;
      locMap[locKey].value += val;
    });

    // 2. Se a folha RDA tiver poucos registros, complementa com as ordens de Entradas
    if (rda.length === 0) {
      entradas.forEach((e) => {
        const site = getRdaVal(e, 'LOCAL DE AQUISIÇÃO', 'PURCHASE SITE', 'PURCHASE\n SITE', 'LOCATION', 'LOCAL COMPRA');
        const sup = getRdaVal(e, 'SUPPLIER', 'FORNECEDOR');
        const locKey = normalizePurchaseLocation(site, sup, e['COMMESSE MOZ']);
        const q = parseQty(e['QTD']) || 1;
        const v = parseQty(e['TOTAL PRICE MZN']) || (q * parseQty(e['UNIT PRICE MZN']));

        locMap[locKey].orders += 1;
        locMap[locKey].qty += q;
        locMap[locKey].value += v;
      });
    }

    return Object.values(locMap)
      .map((entry) => ({
        ...entry,
        valueForChart:
          locationMetric === 'orders'
            ? entry.orders
            : locationMetric === 'qty'
            ? entry.qty
            : entry.value,
      }))
      .filter((entry) => entry.orders > 0 || entry.qty > 0);
  }, [rda, entradas, locationMetric]);

  const totalLocationChartValue = useMemo(() => {
    return locationAcquisitionsPieData.reduce((acc, curr) => acc + curr.valueForChart, 0);
  }, [locationAcquisitionsPieData]);

  // Tooltip customizado para os gráficos em coluna
  const CustomBarTooltip = ({ active, payload, label }: any) => {
  const { t } = useLanguage();
    if (active && payload && payload.length) {
      const ent = payload.find((p: any) => p.dataKey === 'entradas')?.value || 0;
      const sai = payload.find((p: any) => p.dataKey === 'saidas')?.value || 0;
      const net = ent - sai;

      return (
        <div className="bg-slate-900/95 text-white px-3 py-2 rounded-xl shadow-xl text-xs border border-slate-700/80 backdrop-blur-xs min-w-[170px]">
          <p className="font-bold text-slate-200 border-b border-slate-700/80 pb-1 mb-1.5">{label}</p>
          <div className="flex items-center justify-between gap-4 text-emerald-400 py-0.5">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              <span>{t('b4a.inboundColon')}</span>
            </span>
            <span className="font-mono font-bold">+{ent.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-orange-400 py-0.5">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" />
              <span>{t('b4a.outboundColon')}</span>
            </span>
            <span className="font-mono font-bold">-{sai.toLocaleString()}</span>
          </div>
          <div className="flex items-center justify-between gap-4 text-slate-300 pt-1 border-t border-slate-700/60 mt-1 font-semibold">
            <span>{t('shell.netBalanceColon')}</span>
            <span className={`font-mono ${net >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}`}>
              {net > 0 ? `+${net.toLocaleString()}` : net.toLocaleString()}
            </span>
          </div>
        </div>
      );
    }
    return null;
  };

  // Tooltip customizado para a Pizza de Categorias
  const CustomCategoryPieTooltip = ({ active, payload }: any) => {
  const { t } = useLanguage();
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const pct = totalCategoryChartValue > 0 ? ((data.valueForChart / totalCategoryChartValue) * 100).toFixed(1) : '0';

      return (
        <div className="bg-slate-900/95 text-white px-3 py-2.5 rounded-xl shadow-xl text-xs border border-slate-700/80 backdrop-blur-xs min-w-[190px]">
          <div className="flex items-center gap-2 mb-1 border-b border-slate-700/80 pb-1">
            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: data.color }} />
            <span className="font-bold text-slate-100 truncate">{data.name}</span>
          </div>
          <div className="space-y-1 text-slate-300">
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.shareColon')}</span>
              <span className="font-bold text-white">{pct}%</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.qtyInStockColon')}</span>
              <span className="font-mono font-bold text-emerald-400">{data.qty.toLocaleString()} UN</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.itemsSkusColon')}</span>
              <span className="font-mono font-semibold">{data.skus} {t('b4a.referencesLower')}</span>
            </div>
            {data.value > 0 && (
              <div className="flex justify-between gap-3 pt-1 border-t border-slate-800">
                <span className="text-slate-400">{t('ops.estimatedValueColon')}</span>
                <span className="font-mono font-bold text-blue-300">
                  {data.value.toLocaleString(undefined, { maximumFractionDigits: 0 })} MT
                </span>
              </div>
            )}
          </div>
        </div>
      );
    }
    return null;
  };

  // Tooltip customizado para a Pizza de Aquisições por Local
  const CustomLocationPieTooltip = ({ active, payload }: any) => {
  const { t } = useLanguage();
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      const pct = totalLocationChartValue > 0 ? ((data.valueForChart / totalLocationChartValue) * 100).toFixed(1) : '0';

      return (
        <div className="bg-slate-900/95 text-white px-3.5 py-2.5 rounded-xl shadow-xl text-xs border border-slate-700/80 backdrop-blur-xs min-w-[200px]">
          <div className="flex items-center gap-2 mb-1.5 border-b border-slate-700/80 pb-1.5">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: data.color }} />
            <span className="font-bold text-slate-100 text-sm">{data.name}</span>
          </div>
          <div className="space-y-1 text-slate-300">
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.purchaseShareColon')}</span>
              <span className="font-bold text-white text-xs">{pct}%</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.ordersRdaColon')}</span>
              <span className="font-mono font-bold text-blue-400">{data.orders.toLocaleString()} {t('reports.records')}</span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-slate-400">{t('b4a.partsVolumeColon')}</span>
              <span className="font-mono font-bold text-emerald-400">{data.qty.toLocaleString()} itens</span>
            </div>
            {data.value > 0 && (
              <div className="flex justify-between gap-3 pt-1 border-t border-slate-800">
                <span className="text-slate-400">{t('b4a.totalValueColon')}</span>
                <span className="font-mono font-bold text-amber-300">
                  {data.value.toLocaleString(undefined, { maximumFractionDigits: 0 })} MT
                </span>
              </div>
            )}
          </div>
        </div>
      );
    }
    return null;
  };

  // Handler para exportar relatório abrangente em PDF (Entradas, Saídas, Comessas, Top Consumidos)
  const handleExportComprehensivePdf = () => {
    const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
    const doc = new JsPDFClass({
      orientation: 'landscape',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const now = new Date();
    const dateStr = now.toLocaleDateString(getActiveLocale());

    // Header banner
    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, pageWidth, 22, 'F');
    doc.setFillColor(234, 88, 12);
    doc.rect(0, 22, pageWidth, 1.8, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text('RENCO PEMBA — RELATÓRIO CONSOLIDADO DE ENTRADAS, SAÍDAS, COMESSAS E CONSUMOS', 14, 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const periodText = selectedYearFilter !== 'TODOS' || selectedMonths.length > 0
      ? `Período: ${selectedMonths.length > 0 ? selectedMonths.map(m => MONTHS_SHORT[Number(m) - 1]).join(', ') : 'Todos os Meses'} (${selectedYearFilter !== 'TODOS' ? selectedYearFilter : 'Todos os Anos'})`
      : 'Período: Completo (Todos os Meses)';
    doc.text(`${periodText} • Emitido por: ${userName} • Data: ${dateStr}`, 14, 16);

    let startY = 28;

    const filteredEntradas = entradas.filter((e) => {
      const p = parseDatePeriod(e.DATE);
      if (selectedYearFilter !== 'TODOS' && String(p.year) !== selectedYearFilter) return false;
      if (selectedMonths.length > 0 && !selectedMonths.includes(String(p.month))) return false;
      return true;
    });

    const filteredSaidas = saidas.filter((s) => {
      const p = parseDatePeriod(s.DATE);
      if (selectedYearFilter !== 'TODOS' && String(p.year) !== selectedYearFilter) return false;
      if (selectedMonths.length > 0 && !selectedMonths.includes(String(p.month))) return false;
      return true;
    });

    // 1. Top Consumidos
    const consumedMap = new Map<string, { desc: string; pn: string; qty: number; eur: number }>();
    filteredSaidas.forEach((s: any) => {
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || 'Material').trim();
      const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim();
      const qty = Number(s['QTD'] || s['QUANTIDADE'] || 0);
      const eur = Number(s['TOTAL PRICE EUR'] || (qty * Number(s['UNIT PRICE EUR'] || 0)) || 0);
      const key = pn || desc;
      let existing = consumedMap.get(key);
      if (!existing) {
        existing = { desc, pn, qty: 0, eur: 0 };
        consumedMap.set(key, existing);
      }
      existing.qty += qty;
      existing.eur += eur;
    });

    const topConsumed = Array.from(consumedMap.values()).sort((a, b) => b.qty - a.qty).slice(0, 12);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text('1. TOP ARTIGOS MAIS CONSUMIDOS (O que foi consumido)', 14, startY);
    startY += 4;

    autoTable(doc, {
      startY,
      head: [['Part Number', 'Descrição / Material', 'Quantidade Consumida', 'Unidade', 'Valor Est. (EUR)']],
      body: topConsumed.map((item) => [
        item.pn || '-',
        item.desc,
        item.qty.toLocaleString(),
        'UN',
        item.eur > 0 ? `${item.eur.toFixed(2)} €` : '-',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      margin: { left: 14, right: 14 },
    });

    startY = (doc as any).lastAutoTable.finalY + 8;

    if (startY > pageHeight - 50) {
      doc.addPage();
      startY = 15;
    }

    // 2. Projetos e Comessas
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text('2. CUSTOS POR PROJETO / COMESSA (Para onde foi)', 14, startY);
    startY += 4;

    autoTable(doc, {
      startY,
      head: [['Código', 'Nome do Projeto / Comessa', 'Entradas (EUR)', 'Consumo / Saídas (EUR)', 'Saldo (EUR)']],
      body: (filteredAnalysis.projects || []).map((p: any) => [
        p.code,
        p.name,
        `${p.displayEntradasEur.toFixed(2)} €`,
        `${p.displaySaidasEur.toFixed(2)} €`,
        `${p.displaySaldoEur.toFixed(2)} €`,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      margin: { left: 14, right: 14 },
    });

    startY = (doc as any).lastAutoTable.finalY + 8;

    if (startY > pageHeight - 50) {
      doc.addPage();
      startY = 15;
    }

    // 3. Saídas Detalhadas
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text('3. REGISTO DETALHADO DE SAÍDAS (Destino, Solicitante e Tipo de Manutenção)', 14, startY);
    startY += 4;

    autoTable(doc, {
      startY,
      head: [['Data', 'OT', 'Solicitante / Destino', 'Material', 'Qtd', 'Manutenção']],
      body: filteredSaidas.slice(0, 40).map((s: any) => [
        s.DATE || '-',
        s['ORDEM DE TRABALHO'] || s['OT'] || '-',
        s.REQUESTOR || s['REQUISITANTE'] || '-',
        s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '-',
        String(s.QTD || s.QUANTIDADE || 0),
        s['TIPO DE MANUTENÇÃO'] || s['TIPO MANUTENCAO'] || '-',
      ]),
      theme: 'grid',
      headStyles: { fillColor: [249, 115, 22], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      margin: { left: 14, right: 14 },
    });

    const monthTagPdf = selectedMonths.length > 0 ? [...selectedMonths].sort((a,b)=>Number(a)-Number(b)).join('-') : 'TodosMeses';
    doc.save(`Relatorio_Consolidado_Renco_${selectedYearFilter}_${monthTagPdf}.pdf`);
  };

  // Handler para exportar relatório abrangente em Excel (.xlsx)
  const handleExportComprehensiveExcel = () => {
    const wb = XLSX.utils.book_new();

    const filteredEntradas = entradas.filter((e) => {
      const p = parseDatePeriod(e.DATE);
      if (selectedYearFilter !== 'TODOS' && String(p.year) !== selectedYearFilter) return false;
      if (selectedMonths.length > 0 && !selectedMonths.includes(String(p.month))) return false;
      return true;
    });

    const filteredSaidas = saidas.filter((s) => {
      const p = parseDatePeriod(s.DATE);
      if (selectedYearFilter !== 'TODOS' && String(p.year) !== selectedYearFilter) return false;
      if (selectedMonths.length > 0 && !selectedMonths.includes(String(p.month))) return false;
      return true;
    });

    const comessasData = (filteredAnalysis.projects || []).map((p: any) => ({
      'Código Projeto': p.code,
      'Nome do Projeto / Comessa': p.name,
      'Total Entradas (MZN)': p.displayEntradasMzn,
      'Total Entradas (EUR)': p.displayEntradasEur,
      'Total Saídas / Consumo (MZN)': p.displaySaidasMzn,
      'Total Saídas / Consumo (EUR)': p.displaySaidasEur,
      'M.PREVENTIVA (EUR)': p.displaySaidasPreventivaEur,
      'M.CORRETIVA (EUR)': p.displaySaidasCorretivaEur,
      'M.OPERAÇAO (EUR)': p.displaySaidasMaOperacaoEur,
      'Saldo (EUR)': p.displaySaldoEur,
    }));
    const wsComessas = XLSX.utils.json_to_sheet(comessasData);
    XLSX.utils.book_append_sheet(wb, wsComessas, 'Resumo por Comessa');

    const saidasData = filteredSaidas.map((s: any) => ({
      'Data': s.DATE || '',
      'Ordem de Trabalho': s['ORDEM DE TRABALHO'] || s['OT'] || '',
      'Solicitante / Destino': s.REQUESTOR || s['REQUISITANTE'] || '',
      'Frota': s['FLEET Nº'] || s['FLEET'] || '',
      'Património / Asset': s['ASSET Nº'] || s['ASSET'] || '',
      'Part Number': s['N.S / PART NUMBER'] || s['PART NUMBER'] || '',
      'Descrição': s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '',
      'Quantidade': s.QTD || s.QUANTIDADE || 0,
      'Unidade': s['UN. M'] || 'UN',
      'Preço Unitário (MZN)': s['UNIT PRICE MZN'] || 0,
      'Preço Total (MZN)': s['TOTAL PRICE MZN'] || 0,
      'Preço Total (EUR)': s['TOTAL PRICE EUR'] || 0,
      'Tipo de Manutenção': s['TIPO DE MANUTENÇÃO'] || s['TIPO MANUTENCAO'] || '',
      'Observações': s['OBSERVATIONS'] || '',
    }));
    const wsSaidas = XLSX.utils.json_to_sheet(saidasData);
    XLSX.utils.book_append_sheet(wb, wsSaidas, 'Saídas Detalhadas');

    const entradasData = filteredEntradas.map((e: any) => ({
      'Data': e.DATE || '',
      'Nº Guia / Fatura': e['Nº GUIA / FATURA'] || e['GUIA'] || '',
      'Nº RDA': e['Nº RDA'] || e['RDA'] || '',
      'Nº PO': e['Nº PO'] || e['PO'] || '',
      'Part Number': e['N.S / PART NUMBER'] || e['PART NUMBER'] || '',
      'Descrição': e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '',
      'Quantidade': e.QTD || e.QUANTIDADE || 0,
      'Unidade': e['UN. M'] || 'UN',
      'Preço Unitário (MZN)': e['UNIT PRICE MZN'] || 0,
      'Preço Total (MZN)': e['TOTAL PRICE MZN'] || 0,
      'Preço Total (EUR)': e['TOTAL PRICE EUR'] || 0,
      'Fornecedor': e.SUPPLIER || e['FORNECEDOR'] || '',
      'Local de Aquisição': e['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE'] || '',
    }));
    const wsEntradas = XLSX.utils.json_to_sheet(entradasData);
    XLSX.utils.book_append_sheet(wb, wsEntradas, 'Entradas Detalhadas');

    const monthTagExcel = selectedMonths.length > 0 ? [...selectedMonths].sort((a,b)=>Number(a)-Number(b)).join('-') : 'TodosMeses';
    XLSX.writeFile(wb, `Relatorio_Consolidado_Entradas_Saidas_${selectedYearFilter}_${monthTagExcel}.xlsx`);
  };

  return (
    <div className="space-y-3.5 sm:space-y-6">
      {/* 1. Header do Módulo (Compacto e Elegante) */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-3 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-4">
        <div>
          <div className="flex items-center gap-2 sm:gap-2.5">
            <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center border border-blue-200/60 shrink-0">
              <BarChart2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h3 className="text-xs sm:text-base font-black text-slate-900 leading-tight">
                {t('reports.title')}
              </h3>
              <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5">
                {t('b4a.compPartsLubesDesc')}</p>
            </div>
          </div>
        </div>

        {/* Resumo Rápido */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-slate-100 border border-slate-200 text-slate-700 text-[10px] sm:text-xs font-semibold">
            {stocks.length} {t('cat.totalItems')}</span>
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-[10px] sm:text-xs font-semibold">
            {entradas.length + saidas.length} {t('shell.movementsLower')}</span>
          <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md sm:rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] sm:text-xs font-semibold">
            {totals.totalUniqueRdas} {t('b4a.unitRdas')}</span>
          {onSync && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition cursor-pointer disabled:opacity-50"
              title={t('b4a.syncData')}
            >
              <RefreshCw className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isSyncing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* 1.1 BARRA DE NAVEGAÇÃO DE SUB-TABS DOS RELATÓRIOS */}
      <div className="flex flex-wrap items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1.5 rounded-xl sm:rounded-2xl border border-slate-200 dark:border-slate-700">
        <button
          type="button"
          onClick={() => setReportsTab('OVERVIEW')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            reportsTab === 'OVERVIEW'
              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs border border-slate-200/80 dark:border-slate-700'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <BarChart2 className="w-4 h-4" />
          <span>{t('b4a.overviewProjectCosts')}</span>
        </button>

        <button
          type="button"
          onClick={() => setReportsTab('PART_NUMBER_TRACKING')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            reportsTab === 'PART_NUMBER_TRACKING'
              ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-xs font-black'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <TrendingUp className="w-4 h-4" />
          <span>{t('b4a.pnConsumptionTracking')}</span>
        </button>

        <button
          type="button"
          onClick={() => setReportsTab('IDLE_STOCK')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            reportsTab === 'IDLE_STOCK'
              ? 'bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-amber-400 shadow-xs font-black border border-amber-500/40'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Clock className="w-4 h-4 text-amber-500" />
          <span>{t('b4a.idlePartsTitle')}</span>
        </button>

        <button
          type="button"
          onClick={() => setReportsTab('EQUIPMENT_PARTS')}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-2 cursor-pointer ${
            reportsTab === 'EQUIPMENT_PARTS'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs font-black'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Wrench className="w-4 h-4" />
          <span>{t('b4a.partsByEquipment')}</span>
        </button>
      </div>

      {reportsTab === 'PART_NUMBER_TRACKING' ? (
        <PartNumberConsumptionView database={safeDb} canViewFinancials={canViewFinancials} />
      ) : reportsTab === 'IDLE_STOCK' ? (
        <StockParadoView database={safeDb} userRole={userRole} onSync={onSync} isSyncing={isSyncing} />
      ) : reportsTab === 'EQUIPMENT_PARTS' ? (
        <EquipmentPartsReport
          database={safeDb}
          userRole={userRole}
          activeWarehouseContext={activeWarehouseContext}
        />
      ) : (
        <>
          {/* 1.2 BARRA DE FILTRO GLOBAL POR ANO E MÊS (APLICA-SE A TODOS OS RELATÓRIOS E INDICADORES) */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-3 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center border border-indigo-200 shrink-0">
            <Filter className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-900">
              {t('b4a.globalPeriodFilter')}</h4>
            <p className="text-[10px] sm:text-xs text-slate-500">
              {t('b4a.selectYearMonthsHelp')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Seletor de Ano Global */}
          <select
            value={selectedYearFilter}
            onChange={(e) => setSelectedYearFilter(e.target.value)}
            className="bg-slate-50 hover:bg-white text-slate-800 text-xs px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-semibold cursor-pointer shadow-2xs"
          >
            <option value="TODOS">{t('b4a.allYears')}</option>
            {comessasCostAnalysis.availableYears.map((yr) => (
              <option key={yr} value={String(yr)}>Ano {yr}</option>
            ))}
          </select>

          {/* Seletor de Múltiplos Meses Global */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsMonthDropdownOpen(prev => !prev)}
              className="bg-slate-50 hover:bg-white text-slate-800 text-xs px-3 py-2 rounded-xl border border-slate-300 flex items-center gap-2 transition cursor-pointer font-semibold shadow-2xs"
            >
              <CalendarDays className="w-4 h-4 text-indigo-600" />
              <span>
                {selectedMonths.length === 0
                  ? t('b4a.allMonths12')
                  : `${selectedMonths.length} Mês(es) Selecionado(s)`}
              </span>
              <ChevronDown className="w-3 h-3 text-slate-500" />
            </button>

            {isMonthDropdownOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3 z-50 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 border-b border-slate-800 pb-2">
                  <span>{t('b4a.selectMonthsColon')}</span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedMonths(MONTHS_PT.map((_, idx) => String(idx + 1)))}
                      className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                    >
                      {t('common.all')}</button>
                    <span className="text-slate-600">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedMonths([])}
                      className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                    >
                      {t('common.clear')}</button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {MONTHS_PT.map((mName, idx) => {
                    const mNum = String(idx + 1);
                    const isSelected = selectedMonths.includes(mNum);
                    return (
                      <button
                        key={mNum}
                        type="button"
                        onClick={() => {
                          setSelectedMonths(prev =>
                            isSelected ? prev.filter(m => m !== mNum) : [...prev, mNum]
                          );
                        }}
                        className={`text-xs px-2 py-1.5 rounded-lg font-medium transition text-left flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white font-bold shadow-xs'
                            : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        }`}
                      >
                        <span>{MONTHS_SHORT[idx]}</span>
                        {isSelected && <CheckCircle2 className="w-3 h-3 text-white" />}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-slate-800 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setIsMonthDropdownOpen(false)}
                    className="px-3 py-1 rounded bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-500 cursor-pointer"
                  >
                    {t('b4a.applyClose')}</button>
                </div>
              </div>
            )}
          </div>

          {(selectedYearFilter !== 'TODOS' || selectedMonths.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setSelectedYearFilter('TODOS');
                setSelectedMonths([]);
              }}
              className="text-xs text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-2 rounded-xl font-semibold transition cursor-pointer"
            >
              {t('ops.clearFilters')}</button>
          )}
        </div>
      </div>

      {/* 1.5 PAINEL DE EXPORTAÇÃO DE RELATÓRIO CONSOLIDADO (PDF / EXCEL) DOS MESES SELECIONADOS */}
      <div className="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-orange-600/30 text-orange-400 flex items-center justify-center border border-orange-500/40">
              <Download className="w-4 h-4" />
            </div>
            <h4 className="text-sm sm:text-base font-black tracking-tight text-white">
              {t('b4a.exportConsolidated')}</h4>
          </div>
          <p className="text-xs text-slate-300 max-w-xl">
            {t('b4a.extractReportDesc')}</p>
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-2 bg-slate-800/90 p-1.5 rounded-xl border border-slate-700">
            <select
              value={selectedYearFilter}
              onChange={(e) => setSelectedYearFilter(e.target.value)}
              className="bg-slate-900 text-white text-xs px-2.5 py-1.5 rounded-lg border border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="TODOS">{t('b4a.allYears')}</option>
              {comessasCostAnalysis.availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>{yr}</option>
              ))}
            </select>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsMonthDropdownOpen(prev => !prev)}
                className="bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg border border-slate-700 flex items-center gap-2 hover:bg-slate-800 transition cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                <span>
                  {selectedMonths.length === 0
                    ? t('b4a.allMonths12')
                    : `${selectedMonths.length} Mês(es) Selecionado(s)`}
                </span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {isMonthDropdownOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3 z-50 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 border-b border-slate-800 pb-2">
                    <span>{t('b4a.selectMonthsMulti')}</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedMonths(MONTHS_PT.map((_, idx) => String(idx + 1)))}
                        className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                      >
                        {t('common.all')}</button>
                      <span className="text-slate-600">|</span>
                      <button
                        type="button"
                        onClick={() => setSelectedMonths([])}
                        className="text-[10px] text-slate-400 hover:underline cursor-pointer"
                      >
                        {t('common.clear')}</button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {MONTHS_PT.map((mName, idx) => {
                      const mNum = String(idx + 1);
                      const isSelected = selectedMonths.includes(mNum);
                      return (
                        <button
                          key={mNum}
                          type="button"
                          onClick={() => {
                            setSelectedMonths(prev =>
                              isSelected ? prev.filter(m => m !== mNum) : [...prev, mNum]
                            );
                          }}
                          className={`text-xs px-2 py-1.5 rounded-lg font-medium transition text-left flex items-center justify-between cursor-pointer ${
                            isSelected
                              ? 'bg-blue-600 text-white font-bold shadow-xs'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          <span>{MONTHS_SHORT[idx]}</span>
                          {isSelected && <CheckCircle2 className="w-3 h-3 text-white" />}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setIsMonthDropdownOpen(false)}
                      className="px-3 py-1 rounded bg-blue-600 text-white text-[11px] font-bold hover:bg-blue-500 cursor-pointer"
                    >
                      {t('b4a.applyClose')}</button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleExportComprehensivePdf}
              className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
              title={t('b4a.downloadFullPdf')}
            >
              <FileText className="w-4 h-4" />
              <span>{t('b4a.pdfReport')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportComprehensiveExcel}
              className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
              title={t('b4a.downloadFullExcel')}
            >
              <Download className="w-4 h-4" />
              <span>{t('b4a.excelXlsx')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. KPIs Financeiros e Operacionais (100% visíveis em fila única lado a lado no celular e PC) */}
      <div className="grid grid-cols-4 gap-1 sm:gap-3.5 w-full">
        {canViewFinancials ? (
          <>
            {/* Card 1: Valor MZN */}
            <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate block">
                  {t('reports.totalValMzn')}
                </span>
                <div className="text-[10px] sm:text-xl lg:text-2xl font-mono font-black text-slate-900 mt-0.5 sm:mt-1 truncate" title={`${totals.totalMzn.toLocaleString()} MT`}>
                  {totals.totalMzn.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} MT
                </div>
              </div>
              <div className="flex items-center gap-0.5 sm:gap-1.5 text-[6.5px] sm:text-[11px] text-slate-500 mt-1 sm:mt-1.5 truncate">
                <span className="text-blue-600 font-semibold">
                  P: {((totals.partsMzn / Math.max(totals.totalMzn, 1)) * 100).toFixed(0)}%
                </span>
                <span>•</span>
                <span className="text-cyan-600 font-semibold">
                  L: {((totals.lubesMzn / Math.max(totals.totalMzn, 1)) * 100).toFixed(0)}%
                </span>
              </div>
            </div>

            {/* Card 2: Valor EUR */}
            <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate block">
                  {t('reports.totalValEur')}
                </span>
                <div className="text-[10px] sm:text-xl lg:text-2xl font-mono font-black text-blue-600 mt-0.5 sm:mt-1 truncate" title={`€ ${totals.totalEur.toLocaleString()}`}>
                  € {totals.totalEur.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </div>
              </div>
              <p className="text-[6.5px] sm:text-[11px] text-slate-500 mt-1 sm:mt-1.5 truncate">
                {t('reports.totalValEurDesc')}
              </p>
            </div>
          </>
        ) : (
          <>
            {/* Card 1 Alternativo para Storekeeper: Total de Artigos / SKUs */}
            <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate block">
                  {t('b4a.totalItemsAlt')}</span>
                <div className="text-[10px] sm:text-xl lg:text-2xl font-mono font-black text-slate-900 mt-0.5 sm:mt-1 truncate">
                  {stocks.length} <span className="text-[7.5px] sm:text-xs text-slate-400 font-normal">SKUs</span>
                </div>
              </div>
              <p className="text-[6.5px] sm:text-[11px] text-blue-600 font-semibold mt-1 sm:mt-1.5 truncate">
                {t('b4a.pembaCatalog')}</p>
            </div>

            {/* Card 2 Alternativo para Storekeeper: Artigos com Stock Zero */}
            <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
              <div>
                <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate block">
                  {t('banner.metric.stockZero')}</span>
                <div className="text-[10px] sm:text-xl lg:text-2xl font-mono font-black text-rose-600 mt-0.5 sm:mt-1 truncate">
                  {stocks.filter((it) => (Number(it.STOCK) || 0) <= 0).length} <span className="text-[7.5px] sm:text-xs text-slate-400 font-normal">itens</span>
                </div>
              </div>
              <p className="text-[6.5px] sm:text-[11px] text-rose-500 font-semibold mt-1 sm:mt-1.5 truncate">
                {t('b4a.urgentReplenishRequired')}</p>
            </div>
          </>
        )}

        {/* Card 3: Total Entradas */}
        <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-0.5">
              <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate">
                {t('reports.totalEntradas')}
              </span>
              <div className="w-3.5 h-3.5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                <TrendingUp className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
              </div>
            </div>
            <div className="text-[10px] sm:text-xl lg:text-2xl font-black text-emerald-600 mt-0.5 sm:mt-1">
              {entradas.length} <span className="text-[7.5px] sm:text-xs text-slate-400 font-normal">reg.</span>
            </div>
          </div>
          <p className="text-[6.5px] sm:text-[11px] text-slate-500 mt-1 sm:mt-1.5 truncate">
            P: <strong className="text-slate-700">{totals.partsEntradasQty.toLocaleString()}</strong> | L: <strong className="text-slate-700">{totals.lubesEntradasQty.toLocaleString()}</strong>
          </p>
        </div>

        {/* Card 4: Total Saídas */}
        <div className="bg-white rounded-xl sm:rounded-2xl p-1.5 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-0.5">
              <span className="text-[7.5px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight truncate">
                {t('reports.totalSaidas')}
              </span>
              <div className="w-3.5 h-3.5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                <TrendingDown className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
              </div>
            </div>
            <div className="text-[10px] sm:text-xl lg:text-2xl font-black text-orange-600 mt-0.5 sm:mt-1">
              {saidas.length} <span className="text-[7.5px] sm:text-xs text-slate-400 font-normal">reg.</span>
            </div>
          </div>
          <p className="text-[6.5px] sm:text-[11px] text-slate-500 mt-1 sm:mt-1.5 truncate">
            P: <strong className="text-slate-700">{totals.partsSaidasQty.toLocaleString()}</strong> | L: <strong className="text-slate-700">{totals.lubesSaidasQty.toLocaleString()}</strong>
          </p>
        </div>
      </div>

      {/* Componente de Visualização de Consumo Acumulado de Materiais por Mês */}
      <MonthlyConsumptionChart database={database} />

      {/* Painel D3.js de Tendências de Consumo de Materiais por Projeto (Pemba vs Afungi vs Maputo - Últimos 6 Meses) */}
      <D3ConsumptionTrendsChart database={database} />

      {/* ========================================================================= */}
      {/* 2. CUSTOS POR PROJETO & COMESSA (ENTRADAS VS. SAÍDAS - OFICIAL RDA, PREÇOS REAIS, ANO & MÊS) */}
      {/* ========================================================================= */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-3 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        {canViewFinancials ? (
          <>
            {/* Cabeçalho da Seção */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3 sm:pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs sm:text-base font-black text-slate-900 leading-tight">
                  {t('b4a.costsByProjectTitle')}</h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {comessasCostAnalysis.projects.length} {t('b4a.officialRdaProjects')}</span>
                {(selectedYearFilter !== 'TODOS' || selectedMonths.length > 0) && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                    <Filter className="w-3 h-3 text-amber-600" />
                    {t('b4a.filteredColon')}{' '}
                    {selectedYearFilter !== 'TODOS' ? `Ano ${selectedYearFilter}` : t('b4a.allYears')}
                    {selectedMonths.length > 0 ? ` • ${selectedMonths.length} Mês(es)` : ''}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] sm:text-xs text-slate-500 mt-0.5">
                {t('b4a.projectCostsNote')}</p>
            </div>
          </div>

          {/* Ações e Controles Superiores */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Seletor de Modo de Visualização */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setComessaViewMode('PROJECTS')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer flex items-center gap-1.5 ${
                  comessaViewMode === 'PROJECTS'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title={t('b4a.viewProjectListTooltip')}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>{t('b4a.byProject')}</span>
              </button>
              <button
                type="button"
                onClick={() => setComessaViewMode('TIMELINE')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer flex items-center gap-1.5 ${
                  comessaViewMode === 'TIMELINE'
                    ? 'bg-white text-indigo-700 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title={t('b4a.viewYearMonthTooltip')}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>{t('b4a.byYearMonth')}</span>
              </button>
            </div>

            {/* Moeda Fixa: EUR (€) */}
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/80 px-2.5 py-1 text-[11px] font-bold text-indigo-700 shadow-2xs" title={t('b4a.reportEurOnlyNote')}>
              <Coins className="w-3.5 h-3.5 text-indigo-600" />
              <span>{t('b4a.currencyColon')} <strong className="font-black text-indigo-900">EUR (€)</strong></span>
            </div>

            {/* Alternar Gráfico */}
            <button
              type="button"
              onClick={() => setShowComessaChart((prev) => !prev)}
              className="text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              {showComessaChart ? <EyeOff className="w-3.5 h-3.5 text-slate-500" /> : <Eye className="w-3.5 h-3.5 text-slate-500" />}
              <span>{showComessaChart ? t('b4a.hideChart') : t('b4a.viewChart')}</span>
            </button>

            {/* Exportar Excel */}
            <button
              type="button"
              onClick={handleExportComessasToExcel}
              className="text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 border border-emerald-600 px-3 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title={t('b4a.exportProjectCostsTooltip')}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('b4a.exportExcelEur')}</span>
            </button>
          </div>
        </div>

        {/* 4 Cards de Resumo de Custos (Em Euros - EUR) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-3.5">
          {/* Card 1: Total Entradas */}
          <div className="bg-slate-50/70 rounded-xl p-2.5 sm:p-3.5 border border-emerald-200/80">
            <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-tight flex items-center justify-between">
              <span className="flex items-center gap-1">
                <ArrowDownRight className="w-3 h-3 text-emerald-600" />
                {t('b4a.realInboundCost')}</span>
              {(selectedYearFilter !== 'TODOS' || selectedMonths.length > 0) && (
                <span className="text-[9px] font-mono text-emerald-700 bg-emerald-100/60 px-1 rounded">
                  {t('b4a.filtered')}</span>
              )}
            </span>
            <div className="text-xs sm:text-base lg:text-lg font-mono font-black text-slate-900 mt-1">
              {filteredAnalysis.totals.entradasEur.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              <span className="text-[10px] font-sans font-bold text-emerald-700">EUR (€)</span>
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
              {filteredAnalysis.totals.entradasCount} {t('b4a.recordedPurchases')}</div>
          </div>

          {/* Card 2: Total Saídas (Consumo Geral) */}
          <div className="bg-slate-50/70 rounded-xl p-2.5 sm:p-3.5 border border-orange-200/80">
            <span className="text-[10px] font-bold text-orange-800 uppercase tracking-tight flex items-center justify-between">
              <span className="flex items-center gap-1">
                <ArrowUpRight className="w-3 h-3 text-orange-600" />
                {t('b4a.totalOutboundCost')}</span>
              {(selectedYearFilter !== 'TODOS' || selectedMonths.length > 0) && (
                <span className="text-[9px] font-mono text-orange-700 bg-orange-100/60 px-1 rounded">
                  {t('b4a.filtered')}</span>
              )}
            </span>
            <div className="text-xs sm:text-base lg:text-lg font-mono font-black text-slate-900 mt-1">
              {filteredAnalysis.totals.saidasEur.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              <span className="text-[10px] font-sans font-bold text-orange-700">EUR (€)</span>
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
              {filteredAnalysis.totals.saidasCount} {t('b4a.outboundsInTotal')}</div>
          </div>

          {/* Card 3: Saldo / Balanço (Entradas - Saídas) */}
          <div
            className={`bg-slate-50/70 rounded-xl p-2.5 sm:p-3.5 border ${
              filteredAnalysis.totals.saldoEur >= 0 ? 'border-blue-200/80' : 'border-rose-200/80'
            }`}
          >
            <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tight flex items-center justify-between">
              <span className="flex items-center gap-1">
                <Coins className="w-3 h-3 text-indigo-600" />
                {t('b4a.netStockBalance')}</span>
              <span className="text-[9px] font-mono text-slate-500">
                {filteredAnalysis.totals.saldoEur >= 0 ? t('b4a.positive') : t('b4a.debit')}
              </span>
            </span>
            <div
              className={`text-xs sm:text-base lg:text-lg font-mono font-black mt-1 ${
                filteredAnalysis.totals.saldoEur >= 0 ? 'text-indigo-900' : 'text-rose-700'
              }`}
            >
              {filteredAnalysis.totals.saldoEur.toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}{' '}
              <span className="text-[10px] font-sans font-bold text-blue-700">EUR (€)</span>
            </div>
            <div className="text-[10px] text-slate-500 font-mono mt-0.5">
              {filteredAnalysis.totals.saldoEur >= 0 ? t('b4a.positiveStock') : t('b4a.consumptionExceedsIn')}
            </div>
          </div>

          {/* Card 4: Projetos Ativos & Movimentos */}
          <div className="bg-slate-50/70 rounded-xl p-2.5 sm:p-3.5 border border-slate-200">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-tight flex items-center gap-1">
              <Layers className="w-3 h-3 text-slate-600" />
              {t('b4a.activeProjectsCount')}</span>
            <div className="text-xs sm:text-base lg:text-lg font-mono font-black text-slate-900 mt-1">
              {filteredAnalysis.projects.length}{' '}
              <span className="text-[11px] font-sans font-normal text-slate-500">
                {t('common.of')} {comessasCostAnalysis.projects.length}
              </span>
            </div>
            <div className="text-[11px] text-slate-500">
              {filteredAnalysis.totals.entradasCount} {t('b4a.inboundsDot')} {filteredAnalysis.totals.saidasCount} {t('b4a.outboundsLower')}</div>
          </div>
        </div>

        {/* Separação Detalhada por Tipo de Manutenção (Preventiva, Corretiva ou Má Operação em EUR) */}
        <div className="bg-slate-50/90 rounded-xl p-3 sm:p-3.5 border border-slate-200/90 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-slate-200/80 pb-2">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                <Wrench className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-black text-slate-900 tracking-tight">
                {t('b4a.maintTypeCostSplitTitle')}</span>
            </div>
            <span className="text-[10.5px] text-slate-500 font-mono">
              {t('b4a.totalOutsAnalyzed')}{' '}
              <strong className="text-slate-800">
                {filteredAnalysis.totals.saidasEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
              </strong>{' '}
              ({filteredAnalysis.totals.saidasCount} {t('b4a.outboundsClose')}</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {/* 1. Manutenção Preventiva */}
            <div className="bg-white rounded-xl p-3 border border-emerald-200 shadow-2xs hover:border-emerald-300 transition">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-2xs" />
                  <span className="text-xs font-bold text-emerald-950">M.PREVENTIVA</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                  {filteredAnalysis.totals.saidasPreventivaCount} {t('b4a.outboundsLower')}</span>
              </div>
              <div className="text-sm sm:text-lg font-black font-mono text-slate-900 mt-2">
                {filteredAnalysis.totals.saidasPreventivaEur.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-[10px] text-emerald-700 font-sans font-bold">EUR (€)</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1 font-mono">
                <span>{t('b4a.outShareColon')}</span>
                <strong className="text-emerald-700 font-bold">
                  {filteredAnalysis.totals.saidasEur > 0
                    ? `${((filteredAnalysis.totals.saidasPreventivaEur / filteredAnalysis.totals.saidasEur) * 100).toFixed(1)}%`
                    : '0%'}
                </strong>
              </div>
            </div>

            {/* 2. Manutenção Corretiva */}
            <div className="bg-white rounded-xl p-3 border border-amber-200 shadow-2xs hover:border-amber-300 transition">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shadow-2xs" />
                  <span className="text-xs font-bold text-amber-950">M.CORRETIVA</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                  {filteredAnalysis.totals.saidasCorretivaCount} {t('b4a.outboundsLower')}</span>
              </div>
              <div className="text-sm sm:text-lg font-black font-mono text-slate-900 mt-2">
                {filteredAnalysis.totals.saidasCorretivaEur.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-[10px] text-amber-700 font-sans font-bold">EUR (€)</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1 font-mono">
                <span>{t('b4a.outShareColon')}</span>
                <strong className="text-amber-700 font-bold">
                  {filteredAnalysis.totals.saidasEur > 0
                    ? `${((filteredAnalysis.totals.saidasCorretivaEur / filteredAnalysis.totals.saidasEur) * 100).toFixed(1)}%`
                    : '0%'}
                </strong>
              </div>
            </div>

            {/* 3. M.OPERAÇAO */}
            <div className="bg-white rounded-xl p-3 border border-rose-200 shadow-2xs hover:border-rose-300 transition">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 shadow-2xs" />
                  <span className="text-xs font-bold text-rose-950">M.OPERAÇAO</span>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200">
                  {filteredAnalysis.totals.saidasMaOperacaoCount} {t('b4a.outboundsLower')}</span>
              </div>
              <div className="text-sm sm:text-lg font-black font-mono text-slate-900 mt-2">
                {filteredAnalysis.totals.saidasMaOperacaoEur.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}{' '}
                <span className="text-[10px] text-rose-700 font-sans font-bold">EUR (€)</span>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1 font-mono">
                <span>{t('b4a.outShareColon')}</span>
                <strong className="text-rose-700 font-bold">
                  {filteredAnalysis.totals.saidasEur > 0
                    ? `${((filteredAnalysis.totals.saidasMaOperacaoEur / filteredAnalysis.totals.saidasEur) * 100).toFixed(1)}%`
                    : '0%'}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Gráfico Comparativo de Entradas vs Tipos de Saídas por Projeto */}
        {showComessaChart && projectsChartData.length > 0 && (
          <div className="bg-slate-50/50 rounded-xl p-3 sm:p-4 border border-slate-200">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <BarChart2 className="w-3.5 h-3.5 text-indigo-600" />
                {t('b4a.costCompProjectMaint')}</span>
              <span className="text-[10px] text-slate-500">Top {projectsChartData.length} {t('b4a.perMovement')}</span>
            </div>
            <div className="h-44 sm:h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={projectsChartData} margin={{ top: 5, right: 10, left: -10, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 8, fill: '#475569' }}
                    interval={0}
                    angle={-20}
                    textAnchor="end"
                  />
                  <YAxis
                    tick={{ fontSize: 8, fill: '#475569' }}
                    tickFormatter={(v) => `${(v / 1000).toFixed(0)}k €`}
                  />
                  <Tooltip
                    formatter={(val: any, name: any) => {
                      const labels: Record<string, string> = {
                        preventivaEur: 'M.PREVENTIVA',
                        corretivaEur: 'M.CORRETIVA',
                        maOperacaoEur: 'M.OPERAÇAO',
                        saidasEur: 'Total Saídas',
                        entradasEur: 'Entradas (Compras)',
                      };
                      return [`${Number(val).toLocaleString()} €`, labels[name] || name];
                    }}
                    labelFormatter={(label, payload) => {
                      const item = payload?.[0]?.payload;
                      return item?.fullName || label;
                    }}
                  />
                  <Legend
                    verticalAlign="top"
                    height={32}
                    formatter={(value) => {
                      const labels: Record<string, string> = {
                        preventivaEur: 'M.PREVENTIVA (EUR)',
                        corretivaEur: 'M.CORRETIVA (EUR)',
                        maOperacaoEur: 'M.OPERAÇAO (EUR)',
                        entradasEur: 'Entradas (EUR)',
                      };
                      return labels[value] || value;
                    }}
                  />
                  <Bar
                    dataKey="preventivaEur"
                    name="preventivaEur"
                    stackId="saidas"
                    fill="#10b981"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="corretivaEur"
                    name="corretivaEur"
                    stackId="saidas"
                    fill="#f59e0b"
                    radius={[0, 0, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="maOperacaoEur"
                    name="maOperacaoEur"
                    stackId="saidas"
                    fill="#ef4444"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="entradasEur"
                    name="entradasEur"
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Barra de Filtros e Pesquisa Estruturada por Ano, Mês, Projeto e Tipo de Manutenção */}
        <div className="bg-slate-50/70 rounded-xl p-3 border border-slate-200 space-y-2.5">
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-1 flex-wrap">
              {/* Campo de Busca por Código ou Nome */}
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={comessaSearch}
                  onChange={(e) => setComessaSearch(e.target.value)}
                  placeholder={t('b4a.searchProjectPh')}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-white rounded-lg border border-slate-300 focus:border-indigo-500 outline-none transition"
                />
                {comessaSearch && (
                  <button
                    type="button"
                    onClick={() => setComessaSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Filtro de Tipo de Manutenção */}
              <div className="flex items-center gap-1.5 text-xs text-slate-700">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <Wrench className="w-3.5 h-3.5 text-indigo-600" />
                  {t('b4a.maintenanceColon')}</span>
                <select
                  value={maintTypeFilter}
                  onChange={(e) => setMaintTypeFilter(e.target.value as any)}
                  className="text-xs bg-white rounded-lg border border-slate-300 py-1.5 px-2 text-slate-700 outline-none focus:border-indigo-500 cursor-pointer font-medium"
                >
                  <option value="TODOS">{t('b4a.allTypes')}</option>
                  <option value="preventiva">{t('b4a.emojiMPrev')}</option>
                  <option value="corretiva">{t('b4a.emojiMCorr')}</option>
                  <option value="ma_operacao">{t('b4a.emojiMOp')}</option>
                </select>
              </div>

              {/* Filtro de Ano */}
              <div className="flex items-center gap-1.5 text-xs text-slate-700">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <CalendarDays className="w-3.5 h-3.5 text-indigo-600" />
                  {t('b4a.yearColon')}</span>
                <select
                  value={selectedYearFilter}
                  onChange={(e) => setSelectedYearFilter(e.target.value)}
                  className="text-xs bg-white rounded-lg border border-slate-300 py-1.5 px-2.5 text-slate-700 outline-none focus:border-indigo-500 cursor-pointer font-medium"
                >
                  <option value="TODOS">{t('b4a.allYearsOpen')}{comessasCostAnalysis.availableYears.length})</option>
                  {comessasCostAnalysis.availableYears.map((y) => (
                    <option key={y} value={String(y)}>
                      Ano {y}
                    </option>
                  ))}
                </select>
              </div>

              {/* Filtro de Mês */}
              <div className="flex items-center gap-1.5 text-xs text-slate-700">
                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                  {t('b4a.monthColon')}</span>
                <button
                  type="button"
                  onClick={() => setIsMonthDropdownOpen(prev => !prev)}
                  className="bg-white text-slate-700 text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 flex items-center gap-1.5 hover:bg-slate-50 transition cursor-pointer font-medium"
                >
                  <span>
                    {selectedMonths.length === 0
                      ? t('b4a.allMonths12')
                      : `${selectedMonths.length} Mês(es) Sel.`}
                  </span>
                  <ChevronDown className="w-3 h-3 text-slate-400" />
                </button>
              </div>

              {/* Filtro Específico de Projeto / Comessa */}
              <div className="flex items-center gap-1.5 text-xs text-slate-700">
                <select
                  value={comessaFilter}
                  onChange={(e) => setComessaFilter(e.target.value)}
                  className="text-xs bg-white rounded-lg border border-slate-300 py-1.5 px-2.5 text-slate-700 outline-none focus:border-indigo-500 cursor-pointer max-w-[220px] truncate font-medium"
                >
                  <option value="TODAS">{t('b4a.allProjectsOpen')}{uniqueProjectOptions.length})</option>
                  {uniqueProjectOptions.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} - {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ordenação */}
            <div className="flex items-center gap-1.5 text-xs text-slate-600 self-end lg:self-auto">
              <span className="text-[11px] text-slate-500 font-medium">{t('b4a.sortColon')}</span>
              <select
                value={comessaSortBy}
                onChange={(e) => setComessaSortBy(e.target.value as any)}
                className="text-xs bg-white rounded-lg border border-slate-300 py-1.5 px-2 text-slate-700 outline-none focus:border-indigo-500 cursor-pointer font-medium"
              >
                <option value="saidas">{t('b4a.highestOutboundCost')}</option>
                <option value="preventiva">{t('b4a.highestPreventiveCost')}</option>
                <option value="corretiva">{t('b4a.highestCorrectiveCost')}</option>
                <option value="ma_operacao">{t('b4a.highestOperationCost')}</option>
                <option value="entradas">{t('b4a.highestInbound')}</option>
                <option value="saldo">{t('b4a.highestStockBalance')}</option>
                <option value="code">{t('b4a.projectCodeAsc')}</option>
                <option value="name">{t('b4a.projectNameAZ')}</option>
              </select>
            </div>
          </div>
        </div>

        {/* MODO 1: VISÃO POR PROJETO (COM CÓDIGO, NOME RDA E HISTÓRICO DE ANOS E MESES) */}
        {comessaViewMode === 'PROJECTS' && (
          <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 text-slate-700 font-bold text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap min-w-[220px]">
                      {t('b4a.projectOfficialRda')}</th>
                    <th className="py-2.5 px-2 text-center whitespace-nowrap">{t('b4a.movementsShort')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-emerald-950 bg-emerald-50/50">
                      {t('b4a.mPreventiveEur')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-amber-950 bg-amber-50/50">
                      {t('b4a.mCorrectiveEur')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-rose-950 bg-rose-50/50">
                      {t('b4a.mOperationEur')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-orange-950 bg-orange-100/40 font-black">
                      {t('b4a.totalOutCostEur')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap text-emerald-900 bg-emerald-50/20">
                      {t('b4a.inboundEur')}</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap font-black">
                      {t('b4a.balanceEur')}</th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">{t('b4a.monthsDetails')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAnalysis.projects.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        {t('b4a.noProjectsFound')}</td>
                    </tr>
                  ) : (
                    filteredAnalysis.projects.map((p) => {
                      const isExpanded = expandedProjectCode === p.code;
                      const yearsList = Object.values(p.years).sort((a, b) => b.year - a.year);
                      const totalMonthsCount = yearsList.reduce(
                        (acc, y) => acc + Object.keys(y.months).length,
                        0
                      );

                      return (
                        <React.Fragment key={p.code}>
                          <tr
                            className={`hover:bg-slate-50 transition cursor-pointer ${
                              isExpanded ? 'bg-indigo-50/25' : ''
                            }`}
                            onClick={() =>
                              setExpandedProjectCode((prev) => (prev === p.code ? null : p.code))
                            }
                          >
                            {/* Identificação Oficial do Projeto / Comessa (Código e Nome RDA) */}
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 shrink-0">
                                  {p.code}
                                </span>
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 text-xs truncate">
                                    {p.name}
                                  </div>
                                  <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1.5 truncate">
                                    <span>{p.fullRdaTitle}</span>
                                    {p.isOfficialRda && (
                                      <span className="text-[8.5px] px-1 rounded bg-slate-100 text-slate-600 font-bold shrink-0">
                                        {t('bottomNav.rda')}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Movimentações */}
                            <td className="py-2 px-2 text-center whitespace-nowrap font-mono text-[10.5px] text-slate-600">
                              <span className="text-emerald-700 font-semibold">{p.displayEntradasCount} ent</span>
                              {' • '}
                              <span className="text-orange-700 font-semibold">{p.displaySaidasCount} {t('b4a.outAbbr')}</span>
                            </td>

                            {/* Custo Manutenção Preventiva EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap bg-emerald-50/15">
                              {p.displaySaidasPreventivaEur > 0 ? (
                                <div>
                                  <span className="font-bold text-emerald-950">
                                    {p.displaySaidasPreventivaEur.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    €
                                  </span>
                                  <span className="text-[9px] text-emerald-700 block font-sans">
                                    {p.displaySaidasPreventivaCount} {t('b4a.outboundsLower')}</span>
                                </div>
                              ) : (
                                <span className="text-slate-300">--</span>
                              )}
                            </td>

                            {/* Custo Manutenção Corretiva EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap bg-amber-50/15">
                              {p.displaySaidasCorretivaEur > 0 ? (
                                <div>
                                  <span className="font-bold text-amber-950">
                                    {p.displaySaidasCorretivaEur.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    €
                                  </span>
                                  <span className="text-[9px] text-amber-700 block font-sans">
                                    {p.displaySaidasCorretivaCount} {t('b4a.outboundsLower')}</span>
                                </div>
                              ) : (
                                <span className="text-slate-300">--</span>
                              )}
                            </td>

                            {/* Custo Má Operação EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap bg-rose-50/15">
                              {p.displaySaidasMaOperacaoEur > 0 ? (
                                <div>
                                  <span className="font-bold text-rose-950">
                                    {p.displaySaidasMaOperacaoEur.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    €
                                  </span>
                                  <span className="text-[9px] text-rose-700 block font-sans">
                                    {p.displaySaidasMaOperacaoCount} {t('b4a.outboundsLower')}</span>
                                </div>
                              ) : (
                                <span className="text-slate-300">--</span>
                              )}
                            </td>

                            {/* Total Custo Saída EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap font-black text-orange-950 bg-orange-100/30">
                              {p.displaySaidasEur > 0 ? (
                                <div>
                                  <span>
                                    {p.displaySaidasEur.toLocaleString(undefined, {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}{' '}
                                    €
                                  </span>
                                  <span className="text-[9px] text-orange-800 font-normal block font-sans">
                                    {p.displaySaidasCount} {t('b4a.outboundsTotalShort')}</span>
                                </div>
                              ) : (
                                '--'
                              )}
                            </td>

                            {/* Entrada EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap font-medium text-emerald-900 bg-emerald-50/10">
                              {p.displayEntradasEur > 0
                                ? `${p.displayEntradasEur.toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })} €`
                                : '--'}
                            </td>

                            {/* Saldo EUR */}
                            <td className="py-2 px-2.5 text-right font-mono whitespace-nowrap font-black">
                              <span
                                className={`px-2 py-0.5 rounded ${
                                  p.displaySaldoEur >= 0
                                    ? 'bg-blue-50 text-blue-900 border border-blue-200'
                                    : 'bg-rose-50 text-rose-900 border border-rose-200'
                                }`}
                              >
                                {p.displaySaldoEur.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}{' '}
                                €
                              </span>
                            </td>

                            {/* Botão Ver Anos & Meses */}
                            <td className="py-2 px-2.5 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedProjectCode((prev) => (prev === p.code ? null : p.code));
                                }}
                                className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded transition cursor-pointer inline-flex items-center gap-1"
                              >
                                <span>
                                  {yearsList.length} {t('b4a.yearsDot')} {totalMonthsCount} Meses
                                </span>
                                {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              </button>
                            </td>
                          </tr>

                          {/* Linha Expandida: Ficha Detalhada com Total de Custos por Mês para Cada Comessa */}
                          {isExpanded && (
                            <tr className="bg-slate-50/90">
                              <td colSpan={9} className="p-3 sm:p-4">
                                <div className="bg-white rounded-xl border border-slate-200 p-3 sm:p-4 space-y-4 shadow-sm">
                                  {/* Cabeçalho da Ficha da Comessa */}
                                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-xs font-black px-2.5 py-1 rounded-md bg-indigo-600 text-white shadow-2xs">
                                        COMESSA {p.code}
                                      </span>
                                      <div>
                                        <div className="text-xs sm:text-sm font-black text-slate-900">
                                          {p.name}
                                        </div>
                                        <div className="text-[10.5px] text-slate-500 font-mono">
                                          {t('b4a.officialRdaDesignation')} {p.fullRdaTitle}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                                      <span>{yearsList.length} {t('b4a.registeredYears')}</span>
                                      <span>•</span>
                                      <span>{totalMonthsCount} {t('b4a.monthlyPeriods')}</span>
                                    </div>
                                  </div>

                                  {/* Seções por Ano (Ano -> Meses do Ano) */}
                                  {yearsList.map((yr) => {
                                    const monthsInYear = Object.values(yr.months).sort(
                                      (a, b) => b.sortKey - a.sortKey
                                    );

                                    return (
                                      <div
                                        key={yr.year}
                                        className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5"
                                      >
                                        {/* Barra do Ano com Totais Anuais Separados por Tipo de Manutenção */}
                                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 border-b border-slate-200 pb-2">
                                          <div className="flex items-center gap-2">
                                            <CalendarDays className="w-4 h-4 text-indigo-600" />
                                            <span className="text-xs font-black text-slate-900 tracking-wide">
                                              Ano {yr.year}
                                            </span>
                                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 font-mono font-bold">
                                              {yr.entradasCount} {t('b4a.inDotShort')} {yr.saidasCount} {t('b4a.outAbbr')}</span>
                                          </div>

                                          {/* Resumo Anual por Tipo de Manutenção em Euros */}
                                          <div className="flex items-center gap-3 text-[11px] font-mono flex-wrap">
                                            <div className="text-emerald-900 bg-emerald-50/80 px-2 py-0.5 rounded border border-emerald-200">
                                              <span className="text-[9.5px] text-emerald-700 mr-1">{t('b4a.prevShortColon')}</span>
                                              <strong className="font-bold">
                                                {yr.saidasPreventivaEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>

                                            <div className="text-amber-900 bg-amber-50/80 px-2 py-0.5 rounded border border-amber-200">
                                              <span className="text-[9.5px] text-amber-700 mr-1">{t('b4a.corrShort')}</span>
                                              <strong className="font-bold">
                                                {yr.saidasCorretivaEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>

                                            <div className="text-rose-900 bg-rose-50/80 px-2 py-0.5 rounded border border-rose-200">
                                              <span className="text-[9.5px] text-rose-700 mr-1">{t('b4a.badOpShort')}</span>
                                              <strong className="font-bold">
                                                {yr.saidasMaOperacaoEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>

                                            <div className="text-orange-950 bg-orange-100/70 px-2 py-0.5 rounded border border-orange-200">
                                              <span className="text-[9.5px] text-orange-800 mr-1">{t('b4a.totalOutsColon')}</span>
                                              <strong className="font-black">
                                                {yr.saidasEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>

                                            <div className="text-emerald-800">
                                              <span className="text-[9.5px] text-slate-500 mr-1">{t('b4a.inboundColon')}</span>
                                              <strong className="font-bold">
                                                {yr.entradasEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>

                                            <div className={yr.saldoEur >= 0 ? 'text-indigo-900' : 'text-rose-700'}>
                                              <span className="text-[9.5px] text-slate-500 mr-1">{t('b4a.balanceColon')}</span>
                                              <strong className="font-black">
                                                {yr.saldoEur.toLocaleString(undefined, {
                                                  minimumFractionDigits: 2,
                                                  maximumFractionDigits: 2,
                                                })}{' '}
                                                €
                                              </strong>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Tabela dos Meses deste Ano com Total do Custo por Mês */}
                                        <div className="overflow-x-auto">
                                          <table className="w-full text-left text-[11px] bg-white rounded-lg overflow-hidden border border-slate-200">
                                            <thead className="bg-slate-100 text-slate-700 font-bold text-[10px]">
                                              <tr>
                                                <th className="py-2 px-2.5">{t('b4a.monthOpen')}{yr.year})</th>
                                                <th className="py-2 px-2 text-center">{t('b4a.records')}</th>
                                                <th className="py-2 px-2.5 text-right text-emerald-950 bg-emerald-50/40">
                                                  {t('b4a.mPreventiveEur')}</th>
                                                <th className="py-2 px-2.5 text-right text-amber-950 bg-amber-50/40">
                                                  {t('b4a.mCorrectiveEur')}</th>
                                                <th className="py-2 px-2.5 text-right text-rose-950 bg-rose-50/40">
                                                  {t('b4a.mOperationEur')}</th>
                                                <th className="py-2 px-3 text-right font-black text-orange-950 bg-orange-100/60 border-x border-orange-200">
                                                  {t('b4a.totalMonthCostCaps')}</th>
                                                <th className="py-2 px-2.5 text-right text-emerald-900 bg-emerald-50/20">
                                                  {t('b4a.inboundEur')}</th>
                                                <th className="py-2 px-2.5 text-right font-black">
                                                  {t('b4a.balanceEur')}</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100">
                                              {monthsInYear.map((m) => (
                                                <tr key={m.yearMonthKey} className="hover:bg-slate-50">
                                                  <td className="py-2 px-2.5 font-bold text-slate-800">
                                                    <span className="text-slate-900">{m.monthName}</span>{' '}
                                                    <span className="text-slate-400 font-mono text-[10px]">
                                                      ({m.monthKey})
                                                    </span>
                                                  </td>
                                                  <td className="py-2 px-2 text-center font-mono text-[10px] text-slate-500">
                                                    {m.entradasCount} {t('b4a.inDotShort')} {m.saidasCount} {t('b4a.outAbbr')}</td>
                                                  {/* Preventiva no Mês */}
                                                  <td className="py-2 px-2.5 text-right font-mono text-emerald-900 bg-emerald-50/15">
                                                    {m.saidasPreventivaEur > 0 ? (
                                                      <div>
                                                        <span className="font-semibold">
                                                          {m.saidasPreventivaEur.toLocaleString(undefined, {
                                                            minimumFractionDigits: 2,
                                                            maximumFractionDigits: 2,
                                                          })}{' '}
                                                          €
                                                        </span>
                                                        <span className="text-[9px] text-emerald-700 block font-sans">
                                                          {m.saidasPreventivaCount} {t('b4a.outAbbr')}</span>
                                                      </div>
                                                    ) : (
                                                      <span className="text-slate-300">--</span>
                                                    )}
                                                  </td>
                                                  {/* Corretiva no Mês */}
                                                  <td className="py-2 px-2.5 text-right font-mono text-amber-950 bg-amber-50/15">
                                                    {m.saidasCorretivaEur > 0 ? (
                                                      <div>
                                                        <span className="font-semibold">
                                                          {m.saidasCorretivaEur.toLocaleString(undefined, {
                                                            minimumFractionDigits: 2,
                                                            maximumFractionDigits: 2,
                                                          })}{' '}
                                                          €
                                                        </span>
                                                        <span className="text-[9px] text-amber-700 block font-sans">
                                                          {m.saidasCorretivaCount} {t('b4a.outAbbr')}</span>
                                                      </div>
                                                    ) : (
                                                      <span className="text-slate-300">--</span>
                                                    )}
                                                  </td>
                                                  {/* Má Operação no Mês */}
                                                  <td className="py-2 px-2.5 text-right font-mono text-rose-950 bg-rose-50/15">
                                                    {m.saidasMaOperacaoEur > 0 ? (
                                                      <div>
                                                        <span className="font-semibold">
                                                          {m.saidasMaOperacaoEur.toLocaleString(undefined, {
                                                            minimumFractionDigits: 2,
                                                            maximumFractionDigits: 2,
                                                          })}{' '}
                                                          €
                                                        </span>
                                                        <span className="text-[9px] text-rose-700 block font-sans">
                                                          {m.saidasMaOperacaoCount} {t('b4a.outAbbr')}</span>
                                                      </div>
                                                    ) : (
                                                      <span className="text-slate-300">--</span>
                                                    )}
                                                  </td>
                                                  {/* TOTAL DO CUSTO NO MÊS PARA ESTA COMESSA */}
                                                  <td className="py-2 px-3 text-right font-mono font-black text-orange-950 bg-orange-50/70 border-x border-orange-200">
                                                    {m.saidasEur > 0 ? (
                                                      <div>
                                                        <span className="text-xs font-black">
                                                          {m.saidasEur.toLocaleString(undefined, {
                                                            minimumFractionDigits: 2,
                                                            maximumFractionDigits: 2,
                                                          })}{' '}
                                                          €
                                                        </span>
                                                        <span className="text-[9px] text-orange-800 font-normal block font-sans">
                                                          {m.saidasCount} {t('b4a.outboundsInMonth')}</span>
                                                      </div>
                                                    ) : (
                                                      <span className="text-slate-300 font-normal">--</span>
                                                    )}
                                                  </td>
                                                  {/* Entradas no Mês */}
                                                  <td className="py-2 px-2.5 text-right font-mono text-emerald-800 font-medium">
                                                    {m.entradasEur > 0
                                                      ? `${m.entradasEur.toLocaleString(undefined, {
                                                          minimumFractionDigits: 2,
                                                          maximumFractionDigits: 2,
                                                        })} €`
                                                      : '--'}
                                                  </td>
                                                  {/* Saldo no Mês */}
                                                  <td className="py-2 px-2.5 text-right font-mono font-black">
                                                    <span
                                                      className={
                                                        m.saldoEur >= 0 ? 'text-indigo-800' : 'text-rose-700'
                                                      }
                                                    >
                                                      {m.saldoEur.toLocaleString(undefined, {
                                                        minimumFractionDigits: 2,
                                                        maximumFractionDigits: 2,
                                                      })}{' '}
                                                      €
                                                    </span>
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
                {/* Rodapé Consolidado com Totais Separados por Tipo de Manutenção (EUR) */}
                {filteredAnalysis.projects.length > 0 && (
                  <tfoot className="bg-slate-900 text-white font-bold text-xs border-t border-slate-800">
                    <tr>
                      <td className="py-2.5 px-3">
                        {t('b4a.grandTotalOpen')}{filteredAnalysis.projects.length} {t('b4a.projectsClose')}</td>
                      <td className="py-2.5 px-2 text-center font-mono text-[10.5px] text-slate-300">
                        {filteredAnalysis.totals.entradasCount} {t('b4a.inDotShort')} {filteredAnalysis.totals.saidasCount} {t('b4a.outAbbr')}</td>
                      {/* Total Preventiva */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-emerald-300">
                        {filteredAnalysis.totals.saidasPreventivaEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      {/* Total Corretiva */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-amber-300">
                        {filteredAnalysis.totals.saidasCorretivaEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      {/* Total Má Operação */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-rose-300">
                        {filteredAnalysis.totals.saidasMaOperacaoEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      {/* Total Saídas Geral */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-orange-300 font-black">
                        {filteredAnalysis.totals.saidasEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      {/* Total Entradas Geral */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-emerald-300">
                        {filteredAnalysis.totals.entradasEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      {/* Total Saldo Geral */}
                      <td className="py-2.5 px-2.5 text-right font-mono text-indigo-300 font-black">
                        {filteredAnalysis.totals.saldoEur.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}{' '}
                        €
                      </td>
                      <td className="py-2.5 px-2.5" />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}

        {/* MODO 2: VISÃO CRONOLÓGICA (ANO & MÊS COM PROJETOS E PREÇOS REAIS) */}
        {comessaViewMode === 'TIMELINE' && (
          <div className="space-y-4">
            {timelineAnalysis.length === 0 ? (
              <div className="border border-slate-200 rounded-xl p-8 text-center text-slate-500 bg-slate-50/50">
                {t('b4a.noChronoRecords')}</div>
            ) : (
              timelineAnalysis.map((yr) => (
                <div
                  key={yr.year}
                  className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs bg-white space-y-3 p-3 sm:p-4"
                >
                  {/* Cabeçalho do Ano (EUR) com Totais por Tipo de Manutenção */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2 bg-slate-900 text-white p-3 rounded-lg">
                    <div className="flex items-center gap-2">
                      <CalendarDays className="w-5 h-5 text-indigo-400" />
                      <div>
                        <span className="text-sm sm:text-base font-black tracking-wide">
                          Ano {yr.year}
                        </span>
                        <span className="text-xs text-slate-300 ml-2">
                          ({yr.months.length} {t('b4a.monthsWithMovClose')}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5 text-xs font-mono flex-wrap">
                      <div className="bg-slate-800/80 px-2 py-0.5 rounded border border-emerald-500/30">
                        <span className="text-emerald-400 text-[10px] mr-1">{t('b4a.prevShortColon')}</span>
                        <span className="text-emerald-300 font-bold">
                          {yr.saidasPreventivaEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                      <div className="bg-slate-800/80 px-2 py-0.5 rounded border border-amber-500/30">
                        <span className="text-amber-400 text-[10px] mr-1">{t('b4a.corrShort')}</span>
                        <span className="text-amber-300 font-bold">
                          {yr.saidasCorretivaEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                      <div className="bg-slate-800/80 px-2 py-0.5 rounded border border-rose-500/30">
                        <span className="text-rose-400 text-[10px] mr-1">{t('b4a.badOpShort')}</span>
                        <span className="text-rose-300 font-bold">
                          {yr.saidasMaOperacaoEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                      <div className="bg-slate-800/80 px-2 py-0.5 rounded border border-orange-500/30">
                        <span className="text-orange-400 text-[10px] mr-1">{t('b4a.totalOutsColon')}</span>
                        <span className="text-orange-300 font-black">
                          {yr.saidasEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[10px] mr-1">{t('b4a.inShortColon')}</span>
                        <span className="text-emerald-400 font-bold">
                          {yr.entradasEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 text-[10px] mr-1">{t('b4a.balanceColon')}</span>
                        <span
                          className={`font-black ${yr.saldoEur >= 0 ? 'text-indigo-300' : 'text-rose-400'}`}
                        >
                          {yr.saldoEur.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}{' '}
                          €
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Seções por Mês dentro do Ano */}
                  <div className="space-y-3 pt-1">
                    {yr.months.map((mo) => (
                      <div
                        key={mo.yearMonthKey}
                        className="rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 sm:p-3 space-y-2"
                      >
                        {/* Faixa do Mês */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-slate-200 pb-1.5">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />
                            <span className="font-bold text-xs text-slate-900">
                              {mo.monthName} {t('common.of')} {mo.year}
                            </span>
                            <span className="text-[10px] font-mono text-slate-500">({mo.monthKey})</span>
                            <span className="text-[10px] bg-slate-200 px-1.5 py-0.2 rounded font-mono text-slate-700">
                              {mo.projects.length} {t('b4a.activeProjectsLower')}</span>
                          </div>

                          <div className="flex items-center gap-2 text-[10.5px] font-mono flex-wrap">
                            <span className="text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                              {t('b4a.prevShortColon')} {mo.saidasPreventivaEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                            <span className="text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                              {t('b4a.corrShort')} {mo.saidasCorretivaEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                            <span className="text-rose-800 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200">
                              {t('b4a.badOpShort')} {mo.saidasMaOperacaoEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                            <span className="text-orange-950 bg-orange-100 px-1.5 py-0.2 rounded font-black border border-orange-200">
                              {t('b4a.monthTotalColon')} {mo.saidasEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                            <span className="text-emerald-700 font-medium">
                              {t('b4a.inShortColon')} {mo.entradasEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                            <span
                              className={`font-bold ${mo.saldoEur >= 0 ? 'text-indigo-800' : 'text-rose-700'}`}
                            >
                              {t('b4a.balanceColon')} {mo.saldoEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                            </span>
                          </div>
                        </div>

                        {/* Tabela dos Projetos no Mês com Separação de Manutenção e Total do Custo por Mês */}
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[11px] bg-white rounded border border-slate-200">
                            <thead className="bg-slate-100/80 text-slate-700 font-bold text-[10px]">
                              <tr>
                                <th className="py-1.5 px-2">{t('b4a.projectJobCode')}</th>
                                <th className="py-1.5 px-2 text-center">{t('b4a.records')}</th>
                                <th className="py-1.5 px-2 text-right text-emerald-950 bg-emerald-50/40">{t('b4a.mPreventiveEur')}</th>
                                <th className="py-1.5 px-2 text-right text-amber-950 bg-amber-50/40">{t('b4a.mCorrectiveEur')}</th>
                                <th className="py-1.5 px-2 text-right text-rose-950 bg-rose-50/40">{t('b4a.mOperationEur')}</th>
                                <th className="py-1.5 px-2.5 text-right font-black text-orange-950 bg-orange-100/60 border-x border-orange-200">
                                  {t('b4a.totalMonthCostCaps')}</th>
                                <th className="py-1.5 px-2 text-right text-emerald-900 bg-emerald-50/20">{t('b4a.inboundEur')}</th>
                                <th className="py-1.5 px-2 text-right font-black">{t('b4a.balanceEur')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {mo.projects.map((proj) => (
                                <tr key={proj.code} className="hover:bg-slate-50">
                                  <td className="py-1.5 px-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono font-bold text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                                        {proj.code}
                                      </span>
                                      <span className="font-bold text-slate-900 truncate max-w-xs">
                                        {proj.name}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-1.5 px-2 text-center font-mono text-[10px] text-slate-500">
                                    {proj.entradasCount} {t('b4a.inDotShort')} {proj.saidasCount} {t('b4a.outAbbr')}</td>
                                  {/* M. Preventiva */}
                                  <td className="py-1.5 px-2 text-right font-mono text-emerald-900 bg-emerald-50/15">
                                    {proj.saidasPreventivaEur > 0 ? (
                                      <div>
                                        <span className="font-semibold">
                                          {proj.saidasPreventivaEur.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}{' '}
                                          €
                                        </span>
                                        <span className="text-[8.5px] text-emerald-700 block font-sans">
                                          {proj.saidasPreventivaCount} {t('b4a.outAbbr')}</span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-300">--</span>
                                    )}
                                  </td>
                                  {/* M. Corretiva */}
                                  <td className="py-1.5 px-2 text-right font-mono text-amber-950 bg-amber-50/15">
                                    {proj.saidasCorretivaEur > 0 ? (
                                      <div>
                                        <span className="font-semibold">
                                          {proj.saidasCorretivaEur.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}{' '}
                                          €
                                        </span>
                                        <span className="text-[8.5px] text-amber-700 block font-sans">
                                          {proj.saidasCorretivaCount} {t('b4a.outAbbr')}</span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-300">--</span>
                                    )}
                                  </td>
                                  {/* Má Operação */}
                                  <td className="py-1.5 px-2 text-right font-mono text-rose-950 bg-rose-50/15">
                                    {proj.saidasMaOperacaoEur > 0 ? (
                                      <div>
                                        <span className="font-semibold">
                                          {proj.saidasMaOperacaoEur.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}{' '}
                                          €
                                        </span>
                                        <span className="text-[8.5px] text-rose-700 block font-sans">
                                          {proj.saidasMaOperacaoCount} {t('b4a.outAbbr')}</span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-300">--</span>
                                    )}
                                  </td>
                                  {/* Total Custo no Mês para Cada Comessa */}
                                  <td className="py-1.5 px-2.5 text-right font-mono font-black text-orange-950 bg-orange-50/70 border-x border-orange-200">
                                    {proj.saidasEur > 0 ? (
                                      <div>
                                        <span className="text-xs font-black">
                                          {proj.saidasEur.toLocaleString(undefined, {
                                            minimumFractionDigits: 2,
                                            maximumFractionDigits: 2,
                                          })}{' '}
                                          €
                                        </span>
                                        <span className="text-[8.5px] text-orange-800 font-normal block font-sans">
                                          {proj.saidasCount} {t('b4a.outboundsInMonth')}</span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-300 font-normal">--</span>
                                    )}
                                  </td>
                                  {/* Entradas */}
                                  <td className="py-1.5 px-2 text-right font-mono text-emerald-800">
                                    {proj.entradasEur > 0
                                      ? `${proj.entradasEur.toLocaleString(undefined, {
                                          minimumFractionDigits: 2,
                                          maximumFractionDigits: 2,
                                        })} €`
                                      : '--'}
                                  </td>
                                  {/* Saldo */}
                                  <td className="py-1.5 px-2 text-right font-mono font-black">
                                    <span
                                      className={
                                        proj.saldoEur >= 0 ? 'text-indigo-800' : 'text-rose-700'
                                      }
                                    >
                                      {proj.saldoEur.toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}{' '}
                                      €
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}
          </>
        ) : (
          <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40 rounded-xl flex items-center justify-between gap-3 text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-3">
              <span className="text-xl">🔒</span>
              <div>
                <p className="text-xs font-bold text-amber-950 dark:text-amber-100">
                  {t('b4a.projectCostAnalysisDesc')}</p>
                <p className="text-[11px] text-amber-800 dark:text-amber-300">
                  {t('b4a.confidentialCostsMsg')}</p>
              </div>
            </div>
            <span className="px-2 py-1 text-[10px] font-black rounded-md bg-amber-500 text-slate-950 uppercase shrink-0">
              {t('app.restrictedTitle')}</span>
          </div>
        )}

      {/* 4. BLOCO DE 2 GRÁFICOS EM COLUNA: FLUXO COMPARATIVO DE PEÇAS E LUBRIFICANTES (Lado a lado, tamanho reduzido e adaptado) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] sm:text-xs font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
            <span>{t('b4a.compFlowTitle')}</span>
          </span>
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[9.5px] sm:text-[11px]">
            <button
              type="button"
              onClick={() => setChartsMobileLayout('side')}
              className={`px-2 py-0.5 rounded font-bold transition cursor-pointer ${
                chartsMobileLayout === 'side'
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title={t('b4a.showSideBySide')}
            >
              {t('b4a.sideBySideBtn')}</button>
            <button
              type="button"
              onClick={() => setChartsMobileLayout('stacked')}
              className={`px-2 py-0.5 rounded font-bold transition cursor-pointer ${
                chartsMobileLayout === 'stacked'
                  ? 'bg-white text-blue-700 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title={t('b4a.show1PerRow')}
            >
              {t('b4a.onePerRowBtn')}</button>
          </div>
        </div>

        <div className={`grid gap-1.5 sm:gap-4 w-full ${chartsMobileLayout === 'side' ? 'grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'}`}>
          {/* GRÁFICO 1: ENTRADA E SAÍDA DE PEÇAS (COLUNAS) */}
          <div className="w-full bg-white rounded-xl sm:rounded-2xl p-2 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              {/* Topo do Card com Alternador de Agrupamento */}
              <div className="flex items-center justify-between gap-1 pb-1.5 sm:pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-md sm:rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                    <Wrench className="w-3 h-3 sm:w-4 sm:h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-[9px] sm:text-xs font-bold text-slate-900 uppercase tracking-tight truncate">
                      {t('b4a.spareParts')}</h4>
                    <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                      {t('b4a.mechElecConsumables')}</p>
                  </div>
                </div>

                {/* Botões de visualização */}
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md sm:rounded-lg border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPartsViewMode('category')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[11px] font-bold transition cursor-pointer ${
                      partsViewMode === 'category'
                        ? 'bg-white text-emerald-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('table.category')}</button>
                  <button
                    type="button"
                    onClick={() => setPartsViewMode('timeline')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[11px] font-bold transition cursor-pointer ${
                      partsViewMode === 'timeline'
                        ? 'bg-white text-emerald-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('b4a.month')}</button>
                </div>
              </div>

              {/* Badges de Resumo de Peças */}
              <div className="grid grid-cols-3 gap-1 sm:gap-2 my-1.5 sm:my-3 text-center">
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-emerald-50/70 border border-emerald-200/60">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-emerald-700 block truncate">{t('bottomNav.entrada')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-emerald-800 block truncate">
                    {totals.partsEntradasQty.toLocaleString()} UN
                  </span>
                </div>
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-orange-50/70 border border-orange-200/60">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-orange-700 block truncate">{t('bottomNav.saida')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-orange-800 block truncate">
                    {totals.partsSaidasQty.toLocaleString()} UN
                  </span>
                </div>
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-blue-50/70 border border-blue-200/60">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-blue-700 block truncate">{t('b4a.balance')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-blue-800 block truncate">
                    {(totals.partsEntradasQty - totals.partsSaidasQty > 0 ? '+' : '')}
                    {(totals.partsEntradasQty - totals.partsSaidasQty).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Renderização do Gráfico em Colunas */}
              {partsChartData.length === 0 ? (
                <div className="py-8 text-center text-[10px] text-slate-400">
                  {t('b4a.notEnoughPartsChart')}</div>
              ) : (
                <div className="h-32 sm:h-44 w-full pt-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={partsChartData} margin={{ top: 5, right: 2, left: -24, bottom: 18 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 7, fill: '#64748b' }}
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        stroke="#cbd5e1"
                      />
                      <YAxis tick={{ fontSize: 7, fill: '#64748b' }} stroke="#cbd5e1" width={18} />
                      <Tooltip content={<CustomBarTooltip />} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        iconType="circle"
                        iconSize={5}
                        wrapperStyle={{ fontSize: '8px', paddingBottom: '4px' }}
                      />
                      <Bar
                        dataKey="entradas"
                        name="Entradas"
                        fill="#10b981"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={14}
                      />
                      <Bar
                        dataKey="saidas"
                        name="Saídas"
                        fill="#f97316"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={14}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="pt-1.5 sm:pt-2 border-t border-slate-100 flex items-center justify-between text-[7.5px] sm:text-[11px] text-slate-500">
              <span><strong className="text-emerald-600">Verde</strong> {t('b4a.parInVs')} <strong className="text-orange-500">{t('shell.orange')}</strong> {t('b4a.parOut')}</span>
              <span>UN</span>
            </div>
          </div>

          {/* GRÁFICO 2: ENTRADA E SAÍDA DE LUBRIFICANTES (COLUNAS) */}
          <div className="w-full bg-white rounded-xl sm:rounded-2xl p-2 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              {/* Topo do Card com Alternador de Agrupamento */}
              <div className="flex items-center justify-between gap-1 pb-1.5 sm:pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-md sm:rounded-lg bg-cyan-50 text-cyan-700 flex items-center justify-center shrink-0">
                    <Droplet className="w-3 h-3 sm:w-4 sm:h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-[9px] sm:text-xs font-bold text-slate-900 uppercase tracking-tight truncate">
                      {t('cat.lubricants')}</h4>
                    <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                      {t('b4a.oilsHydraulicGrease')}</p>
                  </div>
                </div>

                {/* Botões de visualização */}
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md sm:rounded-lg border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLubesViewMode('type')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[11px] font-bold transition cursor-pointer ${
                      lubesViewMode === 'type'
                        ? 'bg-white text-cyan-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('movements.type')}</button>
                  <button
                    type="button"
                    onClick={() => setLubesViewMode('timeline')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[11px] font-bold transition cursor-pointer ${
                      lubesViewMode === 'timeline'
                        ? 'bg-white text-cyan-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('b4a.month')}</button>
                </div>
              </div>

              {/* Badges de Resumo de Lubrificantes */}
              <div className="grid grid-cols-3 gap-1 sm:gap-2 my-1.5 sm:my-3 text-center">
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-cyan-50/70 border border-cyan-200/60">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-cyan-700 block truncate">{t('bottomNav.entrada')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-cyan-800 block truncate">
                    {totals.lubesEntradasQty.toLocaleString()} L
                  </span>
                </div>
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-rose-50/70 border border-rose-200/60">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-rose-700 block truncate">{t('b4a.consumption')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-rose-800 block truncate">
                    {totals.lubesSaidasQty.toLocaleString()} L
                  </span>
                </div>
                <div className="p-1 sm:p-2 rounded-md sm:rounded-xl bg-slate-100 border border-slate-200">
                  <span className="text-[6.5px] sm:text-[10px] uppercase font-bold text-slate-700 block truncate">{t('b4a.balance')}</span>
                  <span className="text-[9px] sm:text-sm font-black text-slate-900 block truncate">
                    {(totals.lubesEntradasQty - totals.lubesSaidasQty > 0 ? '+' : '')}
                    {(totals.lubesEntradasQty - totals.lubesSaidasQty).toLocaleString()}
                  </span>
                </div>
              </div>

              {/* Renderização do Gráfico em Colunas */}
              {lubesChartData.length === 0 ? (
                <div className="py-8 text-center text-[10px] text-slate-400">
                  {t('b4a.notEnoughLubesChart')}</div>
              ) : (
                <div className="h-32 sm:h-44 w-full pt-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={lubesChartData} margin={{ top: 5, right: 2, left: -24, bottom: 18 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis
                        dataKey="category"
                        tick={{ fontSize: 7, fill: '#64748b' }}
                        interval={0}
                        angle={-30}
                        textAnchor="end"
                        stroke="#cbd5e1"
                      />
                      <YAxis tick={{ fontSize: 7, fill: '#64748b' }} stroke="#cbd5e1" width={18} />
                      <Tooltip content={<CustomBarTooltip />} />
                      <Legend
                        verticalAlign="top"
                        align="right"
                        iconType="circle"
                        iconSize={5}
                        wrapperStyle={{ fontSize: '8px', paddingBottom: '4px' }}
                      />
                      <Bar
                        dataKey="entradas"
                        name="Entradas"
                        fill="#06b6d4"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={14}
                      />
                      <Bar
                        dataKey="saidas"
                        name="Consumo"
                        fill="#f43f5e"
                        radius={[3, 3, 0, 0]}
                        maxBarSize={14}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="pt-1.5 sm:pt-2 border-t border-slate-100 flex items-center justify-between text-[7.5px] sm:text-[11px] text-slate-500">
              <span><strong className="text-cyan-600">Ciano</strong> {t('b4a.parInVs')} <strong className="text-rose-500">{t('b4a.red')}</strong> {t('b4a.parConsumption')}</span>
              <span>{t('b4a.liters')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 5. BLOCO DE 2 GRÁFICOS EM PIZZA: CATEGORIAS E AQUISIÇÕES POR LOCAL (Lado a lado, tamanho reduzido) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[10px] sm:text-xs font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
            <PieIcon className="w-3.5 h-3.5 text-indigo-600" />
            <span>{t('b4a.stockByOriginTitle')}</span>
          </span>
        </div>

        <div className={`grid gap-1.5 sm:gap-4 w-full ${chartsMobileLayout === 'side' ? 'grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'}`}>
          {/* GRÁFICO 3 EM PIZZA: CLASSIFICAÇÃO DE STOCK EM CATEGORIA (CORES DIFERENTES) */}
          <div className="w-full bg-white rounded-xl sm:rounded-2xl p-2 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              {/* Cabeçalho com Filtro de Métrica */}
              <div className="flex items-center justify-between gap-1 pb-1.5 sm:pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-md sm:rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                    <PieIcon className="w-3 h-3 sm:w-4 sm:h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-[9px] sm:text-xs font-bold text-slate-900 uppercase tracking-tight truncate">
                      {t('b4a.stockCategories')}</h4>
                    <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                      {t('b4a.distByCategory')}</p>
                  </div>
                </div>

                {/* Botões de Métrica */}
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md sm:rounded-lg border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => setCategoryMetric('qty')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                      categoryMetric === 'qty'
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('b4a.physical')}</button>
                  <button
                    type="button"
                    onClick={() => setCategoryMetric('skus')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                      categoryMetric === 'skus'
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    SKUs
                  </button>
                  {canViewFinancials && (
                    <button
                      type="button"
                      onClick={() => setCategoryMetric('value')}
                      className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                        categoryMetric === 'value'
                          ? 'bg-white text-indigo-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      MT
                    </button>
                  )}
                </div>
              </div>

              {/* Conteúdo do Gráfico em Pizza */}
              {stockCategoryPieData.length === 0 ? (
                <div className="py-8 text-center text-[10px] text-slate-400">
                  {t('b4a.awaitingStockData')}</div>
              ) : (
                <div className="flex flex-col md:grid md:grid-cols-12 gap-2 md:gap-4 items-center pt-1.5 sm:pt-2">
                  {/* Visualizador da Pizza */}
                  <div className="w-full md:col-span-5 h-28 sm:h-38 flex items-center justify-center">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={stockCategoryPieData}
                          dataKey="valueForChart"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={16}
                          outerRadius={38}
                          paddingAngle={2}
                        >
                          {stockCategoryPieData.map((entry) => (
                            <Cell key={`cat-${entry.name}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<CustomCategoryPieTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Legenda Detalhada das Categorias */}
                  <div className="w-full md:col-span-6 space-y-0.5 max-h-28 sm:max-h-56 overflow-y-auto pr-0.5">
                    {stockCategoryPieData.map((item) => {
                      const pct = totalCategoryChartValue > 0 ? ((item.valueForChart / totalCategoryChartValue) * 100).toFixed(1) : '0';
                      return (
                        <div
                          key={item.name}
                          className="flex items-center justify-between text-[7.5px] sm:text-[11px] p-0.5 sm:p-1.5 rounded hover:bg-slate-50 transition border border-transparent hover:border-slate-200"
                        >
                          <div className="flex items-center gap-1 min-w-0 pr-1">
                            <span
                              className="w-1.5 h-1.5 sm:w-2.5 sm:h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="font-semibold text-slate-700 truncate" title={item.name}>
                              {item.name}
                            </span>
                          </div>
                          <div className="text-right shrink-0 flex items-center gap-1 sm:gap-2">
                            <span className="font-bold text-slate-800 font-mono text-[7px] sm:text-[11px]">
                              {categoryMetric === 'value'
                                ? `${(item.value / 1000).toFixed(0)}k MT`
                                : categoryMetric === 'skus'
                                ? `${item.skus}`
                                : `${item.qty.toLocaleString()}`}
                            </span>
                            <span className="text-[6.5px] sm:text-[10px] font-bold text-slate-400 w-6 sm:w-8 text-right">
                              {pct}%
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-1.5 sm:pt-2 border-t border-slate-100 flex items-center justify-between text-[7.5px] sm:text-[11px] text-slate-500">
              <span>{stockCategoryPieData.length} {t('b4a.activeCategoriesLower')}</span>
              <span>{t('b4a.distPct')}</span>
            </div>
          </div>

          {/* GRÁFICO 4 EM PIZZA: AQUISIÇÕES POR LOCAL (MAPUTO, PEMBA, ITÁLIA, NAMPULA) */}
          <div className="w-full bg-white rounded-xl sm:rounded-2xl p-2 sm:p-4 border border-slate-200/80 shadow-xs flex flex-col justify-between">
            <div>
              {/* Cabeçalho com Filtro de Métrica */}
              <div className="flex items-center justify-between gap-1 pb-1.5 sm:pb-3 border-b border-slate-100">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-5 h-5 sm:w-7 sm:h-7 rounded-md sm:rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
                    <MapPin className="w-3 h-3 sm:w-4 sm:h-4" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-[9px] sm:text-xs font-bold text-slate-900 uppercase tracking-tight truncate">
                      {t('ops.buyLocation')}</h4>
                    <p className="hidden sm:block text-[11px] text-slate-500 truncate">
                      {t('b4a.originsList')}</p>
                  </div>
                </div>

                {/* Botões de Métrica */}
                <div className="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-md sm:rounded-lg border border-slate-200/80 shrink-0">
                  <button
                    type="button"
                    onClick={() => setLocationMetric('orders')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                      locationMetric === 'orders'
                        ? 'bg-white text-sky-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('b4a.orders')}</button>
                  <button
                    type="button"
                    onClick={() => setLocationMetric('qty')}
                    className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                      locationMetric === 'qty'
                        ? 'bg-white text-sky-700 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('table.quantity')}</button>
                  {canViewFinancials && (
                    <button
                      type="button"
                      onClick={() => setLocationMetric('value')}
                      className={`px-1 sm:px-2 py-0.5 rounded text-[7.5px] sm:text-[10.5px] font-bold transition cursor-pointer ${
                        locationMetric === 'value'
                          ? 'bg-white text-sky-700 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      MT
                    </button>
                  )}
                </div>
              </div>

              {/* Conteúdo do Gráfico em Pizza de Locais */}
              {locationAcquisitionsPieData.length === 0 ? (
                <div className="py-8 text-center text-[10px] text-slate-400">
                  {t('b4a.awaitingRdaOrIn')}</div>
              ) : (
                <div className="flex flex-col md:grid md:grid-cols-12 gap-2 md:gap-4 items-center pt-1.5 sm:pt-2">
                  {/* Visualizador da Pizza */}
                  <div className="w-full md:col-span-5 h-28 sm:h-38 flex items-center justify-center">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={locationAcquisitionsPieData}
                          dataKey="valueForChart"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={16}
                          outerRadius={38}
                          paddingAngle={2}
                        >
                          {locationAcquisitionsPieData.map((entry) => (
                            <Cell key={`loc-${entry.name}`} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<CustomLocationPieTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Cartões Elegantes dos Locais */}
                  <div className="w-full md:col-span-6 space-y-1 sm:space-y-2">
                    {locationAcquisitionsPieData.map((loc) => {
                      const pct = totalLocationChartValue > 0 ? ((loc.valueForChart / totalLocationChartValue) * 100).toFixed(1) : '0';
                      return (
                        <div
                          key={loc.name}
                          className="p-1 sm:p-2 rounded-lg border border-slate-200/80 bg-slate-50/50 hover:bg-white transition"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-1 min-w-0">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: loc.color }}
                              />
                              <span className="font-bold text-slate-900 text-[8px] sm:text-xs truncate">
                                {loc.name === 'Itália' ? t('b4a.emojiItaly') : loc.name === 'Maputo' ? '📍 Maputo' : loc.name === 'Pemba' ? '⚓ Pemba' : loc.name === 'Nampula' ? '🏙️ Nampula' : t('b4a.emojiOthers')}
                              </span>
                            </div>
                            <span className="font-bold text-[7px] sm:text-xs px-1.5 py-0.2 rounded bg-white border border-slate-200 text-slate-800 shrink-0">
                              {pct}%
                            </span>
                          </div>

                          <div className="flex items-center justify-between mt-0.5 text-[7px] sm:text-[11px] text-slate-500">
                            <span>{t('b4a.sortShortColon')} <strong className="text-slate-800">{loc.orders}</strong></span>
                            <span>{t('ops.qtyColon')} <strong className="text-slate-800">{loc.qty.toLocaleString()}</strong></span>
                            {loc.value > 0 && (
                              <span><strong className="text-slate-900">{(loc.value / 1000).toFixed(0)}k MT</strong></span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pt-1.5 sm:pt-2 border-t border-slate-100 flex items-center justify-between text-[7.5px] sm:text-[11px] text-slate-500">
              <span>{t('b4a.originsList')}</span>
              <span>{t('b4a.rdaOrigins')}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 6. BLOCO INFORMATIVO: STATUS DAS REQUISIÇÕES DE COMPRA (RDA / COMPRAS) */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-3 sm:p-5 border border-slate-200/80 shadow-xs space-y-3 sm:space-y-4">
        {/* Cabeçalho do Bloco */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-blue-600" />
                <span>{t('reports.rdaStatusDist')}</span>
              </h4>
              <span className="text-[9px] sm:text-[10px] font-bold px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                {t('b4a.rdaSheet')}</span>
            </div>
            <p className="text-[10px] sm:text-xs text-slate-500 mt-0.5">
              {t('b4a.rdaSheetCountNote')}</p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="text-[10px] sm:text-xs text-slate-600 bg-slate-100 px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-md sm:rounded-lg font-medium border border-slate-200">
              {t('b4a.totalMonitored')} <strong className="text-slate-900 font-bold">{totals.totalUniqueRdas} RDAs</strong>
            </span>
          </div>
        </div>

        {/* 4 Cards de Status Unitários (Lado a lado no celular e PC em tamanho reduzido) */}
        <div className="grid grid-cols-4 gap-1 sm:gap-3 w-full">
          <button
            type="button"
            onClick={() => setRdaStatusFilter((prev) => (prev === 'Pendente' ? 'ALL' : 'Pendente'))}
            className={`p-1.5 sm:p-3.5 rounded-lg sm:rounded-xl border text-center transition cursor-pointer flex flex-col justify-between ${
              rdaStatusFilter === 'Pendente'
                ? 'bg-blue-100/90 border-blue-400 ring-2 ring-blue-400/30'
                : 'bg-blue-50/70 border-blue-200 hover:bg-blue-100/50'
            }`}
          >
            <div className="flex items-center justify-between sm:justify-center gap-0.5 sm:gap-1">
              <span className="text-[7.5px] sm:text-[10px] font-bold text-blue-700 uppercase tracking-tight truncate block">
                {t('rda.statusPending')}
              </span>
              {rdaStatusFilter === 'Pendente' && (
                <span className="text-[6.5px] sm:text-[9px] bg-blue-600 text-white px-1 py-0.2 rounded font-bold shrink-0">{t('dynamic.status.active')}</span>
              )}
            </div>
            <div className="text-sm sm:text-2xl font-black text-blue-900 my-0.5 sm:mt-0.5">
              {totals.rdaStatusCounts['Pendente']}
            </div>
            <span className="text-[7px] sm:text-[10px] text-blue-600 font-medium truncate block">{t('b4a.waitingOnSheet')}</span>
          </button>

          <button
            type="button"
            onClick={() => setRdaStatusFilter((prev) => (prev === 'A Espera' ? 'ALL' : 'A Espera'))}
            className={`p-1.5 sm:p-3.5 rounded-lg sm:rounded-xl border text-center transition cursor-pointer flex flex-col justify-between ${
              rdaStatusFilter === 'A Espera'
                ? 'bg-amber-100/90 border-amber-400 ring-2 ring-amber-400/30'
                : 'bg-amber-50/70 border-amber-200 hover:bg-amber-100/50'
            }`}
          >
            <div className="flex items-center justify-between sm:justify-center gap-0.5 sm:gap-1">
              <span className="text-[7.5px] sm:text-[10px] font-bold text-amber-700 uppercase tracking-tight truncate block">
                {t('reports.waitingPO')}
              </span>
              {rdaStatusFilter === 'A Espera' && (
                <span className="text-[6.5px] sm:text-[9px] bg-amber-600 text-white px-1 py-0.2 rounded font-bold shrink-0">{t('dynamic.status.active')}</span>
              )}
            </div>
            <div className="text-sm sm:text-2xl font-black text-amber-900 my-0.5 sm:mt-0.5">
              {totals.rdaStatusCounts['A Espera']}
            </div>
            <span className="text-[7px] sm:text-[10px] text-amber-600 font-medium truncate block">Waiting PO</span>
          </button>

          <button
            type="button"
            onClick={() => setRdaStatusFilter((prev) => (prev === 'Recebida' ? 'ALL' : 'Recebida'))}
            className={`p-1.5 sm:p-3.5 rounded-lg sm:rounded-xl border text-center transition cursor-pointer flex flex-col justify-between ${
              rdaStatusFilter === 'Recebida'
                ? 'bg-emerald-100/90 border-emerald-400 ring-2 ring-emerald-400/30'
                : 'bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100/50'
            }`}
          >
            <div className="flex items-center justify-between sm:justify-center gap-0.5 sm:gap-1">
              <span className="text-[7.5px] sm:text-[10px] font-bold text-emerald-700 uppercase tracking-tight truncate block">
                {t('rda.statusReceived')}
              </span>
              {rdaStatusFilter === 'Recebida' && (
                <span className="text-[6.5px] sm:text-[9px] bg-emerald-600 text-white px-1 py-0.2 rounded font-bold shrink-0">{t('dynamic.status.active')}</span>
              )}
            </div>
            <div className="text-sm sm:text-2xl font-black text-emerald-900 my-0.5 sm:mt-0.5">
              {totals.rdaStatusCounts['Recebida']}
            </div>
            <span className="text-[7px] sm:text-[10px] text-emerald-600 font-medium truncate block">{t('reports.inWarehouse')}</span>
          </button>

          <button
            type="button"
            onClick={() => setRdaStatusFilter((prev) => (prev === 'Cancelada' ? 'ALL' : 'Cancelada'))}
            className={`p-1.5 sm:p-3.5 rounded-lg sm:rounded-xl border text-center transition cursor-pointer flex flex-col justify-between ${
              rdaStatusFilter === 'Cancelada'
                ? 'bg-rose-100/90 border-rose-400 ring-2 ring-rose-400/30'
                : 'bg-rose-50/70 border-rose-200 hover:bg-rose-100/50'
            }`}
          >
            <div className="flex items-center justify-between sm:justify-center gap-0.5 sm:gap-1">
              <span className="text-[7.5px] sm:text-[10px] font-bold text-rose-700 uppercase tracking-tight truncate block">
                {t('rda.statusCancelled')}
              </span>
              {rdaStatusFilter === 'Cancelada' && (
                <span className="text-[6.5px] sm:text-[9px] bg-rose-600 text-white px-1 py-0.2 rounded font-bold shrink-0">{t('dynamic.status.active')}</span>
              )}
            </div>
            <div className="text-sm sm:text-2xl font-black text-rose-900 my-0.5 sm:mt-0.5">
              {totals.rdaStatusCounts['Cancelada']}
            </div>
            <span className="text-[7px] sm:text-[10px] text-rose-600 font-medium truncate block">{t('b4a.cancelledPlural')}</span>
          </button>
        </div>

        {/* Barra de Filtros, Pesquisa e Ordenação Sucessiva */}
        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={rdaSearch}
                onChange={(e) => setRdaSearch(e.target.value)}
                placeholder={t('b4a.searchRdaPh')}
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
              />
              {rdaSearch && (
                <button
                  type="button"
                  onClick={() => setRdaSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Alternar Ordem Sucessiva (PB001 -> PB999) */}
            <button
              type="button"
              onClick={() => setRdaSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              className="text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title={t('b4a.clickToggleSort')}
            >
              <ArrowDownUp className="w-3 h-3 text-slate-500" />
              <span>{rdaSortDirection === 'asc' ? t('b4a.orderPbFirst') : t('b4a.orderLatestFirst')}</span>
            </button>

            {/* Alternar Visibilidade da Tabela */}
            <button
              type="button"
              onClick={() => setShowRdaTable((prev) => !prev)}
              className="text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              {showRdaTable ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{showRdaTable ? t('b4a.hideDetails') : `Ver Lista (${filteredUnitaryRDAs.length})`}</span>
            </button>
          </div>
        </div>

        {/* Tabela de RDAs Unitárias Classificadas Sucessivamente */}
        {showRdaTable && (
          <div className="space-y-2">
            {filteredUnitaryRDAs.length === 0 ? (
              <div className="py-8 px-4 text-center rounded-xl bg-slate-50 border border-dashed border-slate-200">
                <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-700">
                  {rda.length === 0
                    ? t('b4a.noRdaRowsLoaded')
                    : t('b4a.noRdaFoundFilters')}
                </p>
                <p className="text-[11px] text-slate-500 mt-1 max-w-md mx-auto">
                  {rda.length === 0
                    ? t('b4a.rdaEmptyExplanation')
                    : t('b4a.clearSearchOrStatusHint')}
                </p>
                {rdaStatusFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setRdaStatusFilter('ALL')}
                    className="mt-3 text-xs text-blue-600 font-semibold hover:underline cursor-pointer"
                  >
                    {t('b4a.showAllRdasOpen')}{totals.totalUniqueRdas})
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 no-scrollbar">
                <table className="w-full text-left text-xs min-w-[850px]">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 font-bold uppercase text-[10px] tracking-wider">
                    <tr>
                      <th className="py-2.5 px-3">{t('modal.nRDA')}</th>
                      <th className="py-2.5 px-3">{t('movements.date')}</th>
                      <th className="py-2.5 px-3">{t('b4a.requestor')}</th>
                      <th className="py-2.5 px-3">{t('rdaTracking.project')}</th>
                      <th className="py-2.5 px-3">{t('b4a.requestedItems')}</th>
                      <th className="py-2.5 px-3 text-center">Itens</th>
                      <th className="py-2.5 px-3 text-center">{t('b4a.qtyReqRec')}</th>
                      {canViewFinancials && <th className="py-2.5 px-3 text-right">{t('b4a.totalValue')}</th>}
                      <th className="py-2.5 px-3 text-center">{t('b4a.consolidatedStatus')}</th>
                      <th className="py-2.5 px-2 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredUnitaryRDAs.map((ur) => {
                      const isExpanded = expandedRdaId === ur.rdaNo;
                      return (
                        <React.Fragment key={ur.rdaNo}>
                          <tr
                            className={`hover:bg-slate-50/80 transition ${
                              isExpanded ? 'bg-blue-50/30' : ''
                            }`}
                          >
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-black text-slate-900 px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-xs">
                                  {ur.rdaNo}
                                </span>
                                {ur.rawNo && ur.rawNo !== ur.rdaNo && (
                                  <span className="text-[10px] text-slate-400 font-mono">
                                    ({ur.rawNo})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 font-mono text-[11px]">
                              {ur.date}
                            </td>
                            <td className="py-2.5 px-3 text-slate-800 font-medium">
                              {ur.requestor}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 font-semibold text-[11px]">
                              {ur.project}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 max-w-xs truncate" title={ur.itemsSummary}>
                              {ur.itemsSummary}
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold">
                                {ur.itemsCount} {ur.itemsCount === 1 ? 'item' : 'itens'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono text-[11px]">
                              <span className="font-bold text-slate-900">{ur.totalQtyRequested}</span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span className={ur.totalQtyReceived > 0 ? 'font-bold text-emerald-700' : 'text-slate-400'}>
                                {ur.totalQtyReceived}
                              </span>
                            </td>
                            {canViewFinancials && (
                              <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900 text-[11px]">
                                {ur.totalPriceMzn > 0
                                  ? `${ur.totalPriceMzn.toLocaleString(undefined, { maximumFractionDigits: 0 })} MT`
                                  : '-'}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-center">
                              {ur.status === 'Recebida' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  <CheckCircle2 className="w-3 h-3" /> {t('b4a.receivedFem')}</span>
                              )}
                              {ur.status === 'A Espera' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  <Clock className="w-3 h-3" /> {t('reports.rdaWaitingPo')}</span>
                              )}
                              {ur.status === 'Pendente' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
                                  <AlertCircle className="w-3 h-3" /> {t('dynamic.status.pending')}</span>
                              )}
                              {ur.status === 'Cancelada' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                  <XCircle className="w-3 h-3" /> {t('dynamic.status.cancelled')}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              {ur.items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedRdaId((prev) => (prev === ur.rdaNo ? null : ur.rdaNo))}
                                  className="p-1 rounded hover:bg-slate-200 text-slate-500 transition cursor-pointer"
                                  title={isExpanded ? t('b4a.collapseRows') : t('b4a.viewRdaAggregatedRows')}
                                >
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              )}
                            </td>
                          </tr>

                          {/* Linhas detalhadas expandidas caso a RDA contenha múltiplos itens */}
                          {isExpanded && (
                            <tr className="bg-slate-50/90">
                              <td colSpan={10} className="p-3">
                                <div className="rounded-lg bg-white p-3 border border-slate-200 space-y-2">
                                  <div className="text-[11px] font-bold text-slate-800 flex items-center justify-between">
                                    <span>{t('b4a.rdaRowsGrouped')} {ur.rdaNo}:</span>
                                    <span className="text-[10px] text-slate-500 font-normal">
                                      {t('b4a.totalOf')} {ur.items.length} {t('b4a.itemsRecordedInReq')}</span>
                                  </div>
                                  <div className="overflow-x-auto">
                                    <table className="w-full text-left text-[11px]">
                                      <thead className="bg-slate-100 text-slate-600 font-semibold text-[10px]">
                                        <tr>
                                          <th className="py-1.5 px-2">{t('reports.colDescShort')}</th>
                                          <th className="py-1.5 px-2">{t('b4a.partNumber')}</th>
                                          <th className="py-1.5 px-2 text-center">{t('b4a.qtyReqShort')}</th>
                                          <th className="py-1.5 px-2 text-center">{t('ops.qtyRecShort')}</th>
                                          <th className="py-1.5 px-2 text-center">{t('modals.qtyPendShort')}</th>
                                          <th className="py-1.5 px-2">{t('b4a.rowStatus')}</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {ur.items.map((it, iIdx) => (
                                          <tr key={iIdx} className="hover:bg-slate-50">
                                            <td className="py-1.5 px-2 font-medium text-slate-800">
                                              {it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || t('b4a.itemNoDesc')}
                                            </td>
                                            <td className="py-1.5 px-2 font-mono text-slate-600">
                                              {it['N.S PART NUMBER'] || '-'}
                                            </td>
                                            <td className="py-1.5 px-2 text-center font-mono">
                                              {it['QTD REQUESTED'] || 0}
                                            </td>
                                            <td className="py-1.5 px-2 text-center font-mono text-emerald-700 font-bold">
                                              {it['QTD RECEIVED'] || 0}
                                            </td>
                                            <td className="py-1.5 px-2 text-center font-mono text-amber-700">
                                              {it['QTD PENDING'] || 0}
                                            </td>
                                            <td className="py-1.5 px-2">
                                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 font-medium text-slate-700">
                                                {it['STATUS'] || t('b4a.naShort')}
                                              </span>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
      </div>
        </>
      )}
    </div>
  );
};
