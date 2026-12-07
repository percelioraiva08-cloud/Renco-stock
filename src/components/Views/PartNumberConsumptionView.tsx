import React, { useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LineChart,
  Line,
  PieChart,
  Pie,
} from 'recharts';
import {
  Search,
  TrendingUp,
  AlertTriangle,
  Layers,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Download,
  FileText,
  FileSpreadsheet,
  ArrowUpRight,
  ArrowDownRight,
  Zap,
  Wrench,
  Truck,
  ShoppingBag,
  ShieldCheck,
  Activity,
  GitCompare,
  Package,
  Calendar,
  Clock,
  UserCheck,
  AlertCircle,
  Building,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SheetsDatabase } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { calculateStockForecasting, DEFAULT_FORECAST_PARAMS } from '../../utils/stockForecasting';
import { getActiveLocale } from '../../i18n/formatters';

interface PartNumberConsumptionViewProps {
  database: SheetsDatabase;
  canViewFinancials?: boolean;
}

type GroupByOption = 'day' | 'week' | 'month';
type ActiveSubTab = 'OVERVIEW' | 'EQUIPMENT_WO' | 'SUPPLIERS' | 'STOCK_COVER' | 'COMPARE';

// Parser robusto de quantidades numéricas
const parseQty = (raw: any): number => {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const cleanStr = String(raw).trim().replace(/\s/g, '').replace(',', '.');
  const n = parseFloat(cleanStr);
  return isNaN(n) ? 0 : n;
};

// Extrator seguro de datas para Date object
const parseRawDate = (rawDate: any): Date | null => {
  if (!rawDate) return null;
  const str = String(rawDate).trim();

  // Excel serial number (ex: 45200)
  if (/^\d{5}$/.test(str)) {
    const serial = parseInt(str, 10);
    const d = new Date((serial - 25569) * 86400 * 1000);
    return isNaN(d.getTime()) ? null : d;
  }

  // YYYY-MM-DD ou ISO
  const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymMatch) {
    const y = parseInt(ymMatch[1], 10);
    const m = parseInt(ymMatch[2], 10) - 1;
    const d = parseInt(ymMatch[3], 10);
    const dateObj = new Date(y, m, d);
    return isNaN(dateObj.getTime()) ? null : dateObj;
  }

  // DD/MM/YYYY ou DD-MM-YYYY
  const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmMatch) {
    const d = parseInt(dmMatch[1], 10);
    const m = parseInt(dmMatch[2], 10) - 1;
    const y = parseInt(dmMatch[3], 10);
    const dateObj = new Date(y, m, d);
    return isNaN(dateObj.getTime()) ? null : dateObj;
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
};

// Formatação da data YYYY-MM-DD
const formatDateToISO = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Formatação ISO Week (Ano - Wxx)
const getISOWeekKey = (d: Date): { key: string; label: string } => {
  const date = new Date(d.getTime());
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));
  const week1 = new Date(date.getFullYear(), 0, 4);
  const weekNumber = 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
  const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const monthLabel = monthNames[d.getMonth()];
  const weekStr = String(weekNumber).padStart(2, '0');
  return {
    key: `${date.getFullYear()}-W${weekStr}`,
    label: `Sem ${weekStr} (${monthLabel}/${String(d.getFullYear()).slice(-2)})`,
  };
};

// Extrator do Mês Key (YYYY-MM)
const getMonthKey = (d: Date): { key: string; label: string } => {
  const monthNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const y = d.getFullYear();
  const m = d.getMonth();
  const mStr = String(m + 1).padStart(2, '0');
  return {
    key: `${y}-${mStr}`,
    label: `${monthNames[m]}/${String(y).slice(-2)}`,
  };
};

const CHART_PIE_COLORS = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#06b6d4', '#64748b'];

export const PartNumberConsumptionView: React.FC<PartNumberConsumptionViewProps> = ({
  database,
  canViewFinancials = true,
}) => {
  const { t } = useLanguage();
  const stocks = Array.isArray(database?.stocks) ? database.stocks : [];
  const saidas = Array.isArray(database?.saidas) ? database.saidas : [];
  const entradas = Array.isArray(database?.entradas) ? database.entradas : [];

  // Estado dos Filtros
  const [selectedPartNumber, setSelectedPartNumber] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [isAutocompleteOpen, setIsAutocompleteOpen] = useState<boolean>(false);

  // Sub-Aba Analítica Ativa
  const [activeSubTab, setActiveSubTab] = useState<ActiveSubTab>('OVERVIEW');

  // Segundo Part Number para Comparativo Multi-P/N
  const [selectedPartNumber2, setSelectedPartNumber2] = useState<string>('');
  const [searchTerm2, setSearchTerm2] = useState<string>('');
  const [isAutocompleteOpen2, setIsAutocompleteOpen2] = useState<boolean>(false);

  // Período por defeito: últimos 6 meses até hoje
  const defaultEndDate = useMemo(() => formatDateToISO(new Date()), []);
  const defaultStartDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 6);
    return formatDateToISO(d);
  }, []);

  const [startDate, setStartDate] = useState<string>(defaultStartDate);
  const [endDate, setEndDate] = useState<string>(defaultEndDate);
  const [groupBy, setGroupBy] = useState<GroupByOption>('month');
  const [sectorFilter, setSectorFilter] = useState<string>('TODOS');
  const [includeAllMovements, setIncludeAllMovements] = useState<boolean>(false);

  // Lead Time editável para o cálculo do ROP e Cobertura (Dias por defeito = 15)
  const [leadTimeDays, setLeadTimeDays] = useState<number>(15);

  // Estados da Tabela Detalhada
  const [sortColumn, setSortColumn] = useState<string>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar');

  // Catálogo Único de Part Numbers com Descrição e Stock Atual para o Autocomplete
  const partNumberCatalog = useMemo(() => {
    const map = new Map<string, { pn: string; description: string; stock: number; unit: string; category: string }>();

    const addOrUpdate = (rawPn: any, rawDesc: any, stockQty = 0, unit = 'UN', category = '') => {
      const pn = String(rawPn || '').trim();
      if (!pn || pn === '-' || pn.toUpperCase() === 'N/A' || pn.toUpperCase() === 'NULL') return;

      const desc = String(rawDesc || '').trim();
      const key = pn.toUpperCase();

      if (!map.has(key)) {
        map.set(key, { pn, description: desc, stock: stockQty, unit: unit || 'UN', category });
      } else {
        const existing = map.get(key)!;
        if (!existing.description && desc) existing.description = desc;
        if (stockQty > 0) existing.stock = stockQty;
      }
    };

    stocks.forEach((s) => {
      addOrUpdate(s['N.S / PART NUMBER'], s['DESCRIPTION / SHORT TEXT'], parseQty(s.STOCK), s['UN. M'], String(s.CATEGORIA || ''));
    });

    saidas.forEach((s) => {
      addOrUpdate(s['N.S / PART NUMBER'], s['DESCRIPTION / SHORT TEXT']);
    });

    entradas.forEach((e) => {
      addOrUpdate(e['N.S / PART NUMBER'], e['DESCRIPTION / SHORT TEXT']);
    });

    return Array.from(map.values()).sort((a, b) => a.pn.localeCompare(b.pn));
  }, [stocks, saidas, entradas]);

  // Detecção e Análise de Pesquisa em Lote (Múltiplos Part Numbers)
  const multiSearchTokens = useMemo(() => {
    const raw = searchTerm.trim();
    if (raw.includes(',') || raw.includes(';') || raw.includes('\n')) {
      return raw.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);
    }
    return [];
  }, [searchTerm]);

  const isMultiSearch = multiSearchTokens.length > 1;

  const multiSearchResults = useMemo(() => {
    if (multiSearchTokens.length === 0) return [];

    return multiSearchTokens.map((rawToken) => {
      const cleanPN = rawToken.toUpperCase();
      const stockItem = stocks.find(
        (s) => String(s['N.S / PART NUMBER'] || (s as any)['PART NUMBER'] || '').trim().toUpperCase() === cleanPN
      );

      const movs = saidas.filter((s) => {
        const pn = String(s['N.S / PART NUMBER'] || (s as any)['PART NUMBER'] || '').trim().toUpperCase();
        if (pn !== cleanPN) return false;
        const d = parseRawDate(s.DATE);
        if (!d) return false;
        const iso = formatDateToISO(d);
        return iso >= startDate && iso <= endDate;
      });

      const totalConsumed = movs.reduce((acc, m) => acc + parseQty(m.QTD), 0);
      const isFoundInStock = Boolean(stockItem);
      const isFoundInSaidas = movs.length > 0;
      const isFound = isFoundInStock || isFoundInSaidas;

      return {
        requestedToken: rawToken,
        partNumber: cleanPN,
        description: stockItem?.['DESCRIPTION / SHORT TEXT'] || (isFoundInSaidas ? t('b4a.itemRecordedInOuts') : t('ops.itemNotFound')),
        status: isFoundInStock ? (stockItem?.['STATUS'] || (stockItem as any)['STOCK STATUS'] || 'STOCK NORMAL') : 'Item não encontrado',
        currentStock: stockItem ? (Number(stockItem.STOCK) || 0) : 0,
        unitM: stockItem?.['UN. M'] || 'UN',
        category: stockItem?.['CATEGORIA'] || (isFound ? 'GERAL' : '—'),
        brand: stockItem?.['BRAND'] || '—',
        totalConsumed,
        movementsCount: movs.length,
        isFound,
      };
    });
  }, [multiSearchTokens, stocks, saidas, startDate, endDate]);

  // Lista Filtrada para Autocomplete 1
  const filteredCatalogOptions = useMemo(() => {
    if (!searchTerm.trim()) return partNumberCatalog.slice(0, 30);
    const q = searchTerm.trim().toLowerCase();
    return partNumberCatalog
      .filter(
        (item) =>
          item.pn.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [partNumberCatalog, searchTerm]);

  // Lista Filtrada para Autocomplete 2 (Comparativo Multi-P/N)
  const filteredCatalogOptions2 = useMemo(() => {
    if (!searchTerm2.trim()) return partNumberCatalog.slice(0, 30);
    const q = searchTerm2.trim().toLowerCase();
    return partNumberCatalog
      .filter(
        (item) =>
          item.pn.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [partNumberCatalog, searchTerm2]);

  // Lista de Setores / Destinos / Equipamentos disponíveis para o seletor
  const availableSectors = useMemo(() => {
    const set = new Set<string>();
    saidas.forEach((s) => {
      const proj = String(s['PROJECT C.C'] || s['COMMESSE MOZ'] || '').trim();
      const req = String(s.REQUESTOR || '').trim();
      if (proj) set.add(proj);
      if (req) set.add(`Req: ${req}`);
    });
    return Array.from(set).sort();
  }, [saidas]);

  // Seleção direta do 1º Part Number
  const handleSelectPartNumber = (pn: string) => {
    setSelectedPartNumber(pn);
    setSearchTerm(pn);
    setIsAutocompleteOpen(false);
    setCurrentPage(1);
  };

  // Seleção direta do 2º Part Number (Comparativo)
  const handleSelectPartNumber2 = (pn: string) => {
    setSelectedPartNumber2(pn);
    setSearchTerm2(pn);
    setIsAutocompleteOpen2(false);
  };

  // 1. DADOS DE MOVIMENTAÇÃO DO ITEM SELECIONADO
  const targetStockItem = useMemo(() => {
    if (!selectedPartNumber) return null;
    const cleanPN = selectedPartNumber.trim().toUpperCase();
    return (
      stocks.find((s) => String(s['N.S / PART NUMBER'] || '').trim().toUpperCase() === cleanPN) || null
    );
  }, [stocks, selectedPartNumber]);

  // Registos brutos do Part Number 1 selecionado
  const itemMovements = useMemo(() => {
    if (!selectedPartNumber) return [];

    const cleanPN = selectedPartNumber.trim().toUpperCase();
    const records: Array<{
      id: string;
      dateObj: Date;
      dateStr: string;
      pn: string;
      description: string;
      qtd: number;
      type: 'SAIDA' | 'ENTRADA' | 'AJUSTE';
      requestor: string;
      destination: string;
      workOrder: string;
      equipment: string;
      unit: string;
      unitPriceEur: number;
      totalPriceEur: number;
      supplier?: string;
      invoiceNumber?: string;
      rdaNumber?: string;
    }> = [];

    // Saídas
    saidas.forEach((s, idx) => {
      const pn = String(s['N.S / PART NUMBER'] || '').trim();
      if (pn.toUpperCase() !== cleanPN) return;

      const dObj = parseRawDate(s.DATE);
      if (!dObj) return;

      const qtd = parseQty(s.QTD);
      const equip = String(
        (s as any)['EQUIPAMENTO'] ||
        (s as any)['EQUIPAMENTO / MÁQUINA'] ||
        (s as any)['MACHINE / EQUIPMENT'] ||
        (s as any)['FLEET Nº'] ||
        s['PROJECT C.C'] ||
        'Geral / Não Especificado'
      ).trim();

      records.push({
        id: `sai-${idx}-${s._id || s.DATE}`,
        dateObj: dObj,
        dateStr: s.DATE || formatDateToISO(dObj),
        pn: pn,
        description: String(s['DESCRIPTION / SHORT TEXT'] || targetStockItem?.['DESCRIPTION / SHORT TEXT'] || ''),
        qtd: qtd,
        type: 'SAIDA',
        requestor: String(s.REQUESTOR || '-'),
        destination: String(s['PROJECT C.C'] || s['COMMESSE MOZ'] || '-'),
        workOrder: String(s['ORDEM DE TRABALHO'] || s['Nº ORDEM DE TRABALHO'] || '-'),
        equipment: equip,
        unit: String(s['UN. M'] || 'UN'),
        unitPriceEur: parseQty(s['UNIT PRICE EUR']),
        totalPriceEur: parseQty(s['TOTAL PRICE EUR']) || (qtd * parseQty(s['UNIT PRICE EUR'])),
      });
    });

    // Entradas (sempre processadas para o histórico de fornecedores)
    entradas.forEach((e, idx) => {
      const pn = String(e['N.S / PART NUMBER'] || '').trim();
      if (pn.toUpperCase() !== cleanPN) return;

      const dObj = parseRawDate(e.DATE);
      if (!dObj) return;

      const qtd = parseQty(e.QTD);
      records.push({
        id: `ent-${idx}-${e._id || e.DATE}`,
        dateObj: dObj,
        dateStr: e.DATE || formatDateToISO(dObj),
        pn: pn,
        description: String(e['DESCRIPTION / SHORT TEXT'] || targetStockItem?.['DESCRIPTION / SHORT TEXT'] || ''),
        qtd: qtd,
        type: 'ENTRADA',
        requestor: String(e.REQUESTOR || e.SUPPLIER || '-'),
        destination: String(e.PROJECT || e['PURCHASE SITE'] || '-'),
        workOrder: String(e['Nº PO'] || e['Nº RDA'] || '-'),
        equipment: 'Recebimento de Armazém',
        unit: String(e['UN. M'] || 'UN'),
        unitPriceEur: parseQty(e['UNIT PRICE EUR']),
        totalPriceEur: parseQty(e['TOTAL PRICE EUR']) || (qtd * parseQty(e['UNIT PRICE EUR'])),
        supplier: String(e.SUPPLIER || (e as any)['FORNECEDOR'] || '-'),
        invoiceNumber: String((e as any)['INVOICE'] || (e as any)['Nº FATURA'] || (e as any)['INVOICE NUMBER'] || '-'),
        rdaNumber: String(e['Nº RDA'] || (e as any)['RDA'] || '-'),
      });
    });

    return records.sort((a, b) => b.dateObj.getTime() - a.dateObj.getTime());
  }, [saidas, entradas, selectedPartNumber, targetStockItem]);

  // Registos no intervalo de datas selecionado e setor
  const startFilterDate = useMemo(() => (startDate ? new Date(startDate) : new Date(2000, 0, 1)), [startDate]);
  const endFilterDate = useMemo(() => {
    if (!endDate) return new Date();
    const d = new Date(endDate);
    d.setHours(23, 59, 59, 999);
    return d;
  }, [endDate]);

  const filteredMovements = useMemo(() => {
    return itemMovements.filter((m) => {
      if (!includeAllMovements && m.type !== 'SAIDA') return false;
      if (m.dateObj < startFilterDate || m.dateObj > endFilterDate) return false;
      if (sectorFilter !== 'TODOS') {
        const combo = `${m.destination} ${m.requestor} ${m.equipment}`.toLowerCase();
        const secLower = sectorFilter.replace(/^Req:\s*/i, '').toLowerCase();
        if (!combo.includes(secLower)) return false;
      }
      return true;
    });
  }, [itemMovements, includeAllMovements, startFilterDate, endFilterDate, sectorFilter]);

  // 2. DETALHAMENTO POR EQUIPAMENTO E ORDEM DE TRABALHO (WO)
  const equipmentBreakdown = useMemo(() => {
    const map = new Map<string, { equipment: string; totalQty: number; totalCostEur: number; count: number; workOrders: Set<string> }>();

    filteredMovements.forEach((m) => {
      if (m.type !== 'SAIDA') return;
      const equip = m.equipment || 'Geral / Não Especificado';
      if (!map.has(equip)) {
        map.set(equip, {
          equipment: equip,
          totalQty: 0,
          totalCostEur: 0,
          count: 0,
          workOrders: new Set(),
        });
      }
      const item = map.get(equip)!;
      item.totalQty += m.qtd;
      item.totalCostEur += m.totalPriceEur;
      item.count += 1;
      if (m.workOrder && m.workOrder !== '-') item.workOrders.add(m.workOrder);
    });

    const list = Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
    const totalSaidasQty = list.reduce((acc, curr) => acc + curr.totalQty, 0);

    return list.map((item, idx) => ({
      ...item,
      color: CHART_PIE_COLORS[idx % CHART_PIE_COLORS.length],
      percent: totalSaidasQty > 0 ? Math.round((item.totalQty / totalSaidasQty) * 100) : 0,
      workOrdersList: Array.from(item.workOrders).join(', '),
    }));
  }, [filteredMovements]);

  // Detalhamento por Ordem de Trabalho (WO / OT)
  const workOrderBreakdown = useMemo(() => {
    const map = new Map<string, { workOrder: string; equipment: string; totalQty: number; totalCostEur: number; count: number; lastDate: string }>();

    filteredMovements.forEach((m) => {
      if (m.type !== 'SAIDA') return;
      const wo = m.workOrder || 'Sem OT Registada';
      if (!map.has(wo)) {
        map.set(wo, {
          workOrder: wo,
          equipment: m.equipment,
          totalQty: 0,
          totalCostEur: 0,
          count: 0,
          lastDate: m.dateStr,
        });
      }
      const item = map.get(wo)!;
      item.totalQty += m.qtd;
      item.totalCostEur += m.totalPriceEur;
      item.count += 1;
    });

    return Array.from(map.values()).sort((a, b) => b.totalQty - a.totalQty);
  }, [filteredMovements]);

  // 3. HISTÓRICO DE ENTRADAS, AQUIÇÕES & FORNECEDORES
  const supplierEntradasHistory = useMemo(() => {
    const entradasOnly = itemMovements.filter((m) => m.type === 'ENTRADA');
    const map = new Map<string, { supplier: string; totalQty: number; totalCostEur: number; count: number; avgUnitPriceEur: number }>();

    entradasOnly.forEach((e) => {
      const sup = e.supplier || 'Fornecedor Não Declarado';
      if (!map.has(sup)) {
        map.set(sup, {
          supplier: sup,
          totalQty: 0,
          totalCostEur: 0,
          count: 0,
          avgUnitPriceEur: 0,
        });
      }
      const item = map.get(sup)!;
      item.totalQty += e.qtd;
      item.totalCostEur += e.totalPriceEur;
      item.count += 1;
    });

    const supplierSummary = Array.from(map.values()).map((s) => ({
      ...s,
      avgUnitPriceEur: s.totalQty > 0 ? s.totalCostEur / s.totalQty : 0,
    })).sort((a, b) => b.totalQty - a.totalQty);

    // Linha de tempo de preço de compra por entrada
    const priceTimeline = entradasOnly
      .filter((e) => e.unitPriceEur > 0)
      .map((e) => ({
        dateStr: e.dateStr,
        unitPriceEur: e.unitPriceEur,
        supplier: e.supplier,
        qtd: e.qtd,
      }))
      .reverse();

    return {
      entradasList: entradasOnly,
      supplierSummary,
      priceTimeline,
      totalEntradasQty: entradasOnly.reduce((acc, e) => acc + e.qtd, 0),
      totalEntradasCostEur: entradasOnly.reduce((acc, e) => acc + e.totalPriceEur, 0),
    };
  }, [itemMovements]);

  // 4. SAÚDE DE ESTOQUE, DIAS DE COBERTURA & CLASSIFICAÇÃO ABC/XYZ
  const stockHealthMetrics = useMemo(() => {
    const currentStock = targetStockItem ? parseQty(targetStockItem.STOCK) : 0;
    const unitM = targetStockItem?.['UN. M'] || 'UN';

    // Consumo médio diário nos últimos 90 dias
    const diffDays = Math.max(1, Math.ceil((endFilterDate.getTime() - startFilterDate.getTime()) / (1000 * 3600 * 24)));
    const totalSaidasPeriod = itemMovements
      .filter((m) => m.type === 'SAIDA' && m.dateObj >= startFilterDate && m.dateObj <= endFilterDate)
      .reduce((sum, m) => sum + m.qtd, 0);

    const dailyConsumption = totalSaidasPeriod / diffDays;
    const daysOfSupply = dailyConsumption > 0 ? Math.round(currentStock / dailyConsumption) : (currentStock > 0 ? 999 : 0);

    // Ponto de Reposição (ROP) = (Daily * LeadTime) + SafetyStock (20% safety)
    const safetyStock = Math.ceil(dailyConsumption * leadTimeDays * 0.2);
    const reorderPoint = Math.ceil((dailyConsumption * leadTimeDays) + safetyStock);
    const normalStock = Math.ceil(reorderPoint * 1.5);
    const maxStock = Math.ceil(reorderPoint * 2.2);

    // Classificação Preditiva ABC/XYZ deste item
    const forecastResults = calculateStockForecasting(stocks, saidas, 'TODOS', DEFAULT_FORECAST_PARAMS);
    const cleanPN = selectedPartNumber.trim().toUpperCase();
    const itemForecast = forecastResults.find((res) => String(res.partNumber || '').trim().toUpperCase() === cleanPN);

    // Estado da Cobertura
    let coverageStatus = 'SAUDÁVEL';
    let coverageBadgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    if (daysOfSupply <= 0) {
      coverageStatus = '🔴 RUPTURA COMPLETA';
      coverageBadgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
    } else if (daysOfSupply <= leadTimeDays) {
      coverageStatus = '🟠 CRÍTICO (Abaixo do Lead Time)';
      coverageBadgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    } else if (daysOfSupply > 180) {
      coverageStatus = '🔵 EXCESSIVO / BAIXA ROTAÇÃO';
      coverageBadgeColor = 'bg-blue-100 text-blue-800 border-blue-300';
    }

    return {
      currentStock,
      unitM,
      dailyConsumption: Math.round(dailyConsumption * 100) / 100,
      daysOfSupply,
      safetyStock,
      reorderPoint,
      normalStock,
      maxStock,
      coverageStatus,
      coverageBadgeColor,
      itemForecast,
    };
  }, [targetStockItem, endFilterDate, startFilterDate, itemMovements, leadTimeDays, stocks, saidas, selectedPartNumber]);

  // 5. COMPARATIVO MULTI-PART NUMBER (P/N 1 vs P/N 2)
  const item2Movements = useMemo(() => {
    if (!selectedPartNumber2) return [];

    const cleanPN2 = selectedPartNumber2.trim().toUpperCase();
    const records: Array<{ dateObj: Date; dateStr: string; qtd: number }> = [];

    saidas.forEach((s) => {
      const pn = String(s['N.S / PART NUMBER'] || '').trim();
      if (pn.toUpperCase() !== cleanPN2) return;

      const dObj = parseRawDate(s.DATE);
      if (!dObj) return;

      records.push({
        dateObj: dObj,
        dateStr: s.DATE || formatDateToISO(dObj),
        qtd: parseQty(s.QTD),
      });
    });

    return records;
  }, [saidas, selectedPartNumber2]);

  const multiPartComparisonData = useMemo(() => {
    if (!selectedPartNumber || !selectedPartNumber2) return [];

    const map = new Map<string, { label: string; pn1Qty: number; pn2Qty: number }>();
    const curr = new Date(startFilterDate);
    const endBoundary = new Date(endFilterDate);

    while (curr <= endBoundary) {
      const mObj = getMonthKey(curr);
      if (!map.has(mObj.key)) {
        map.set(mObj.key, { label: mObj.label, pn1Qty: 0, pn2Qty: 0 });
      }
      curr.setMonth(curr.getMonth() + 1);
      curr.setDate(1);
    }

    itemMovements.forEach((m) => {
      if (m.type !== 'SAIDA') return;
      const mKey = getMonthKey(m.dateObj).key;
      const bucket = map.get(mKey);
      if (bucket) bucket.pn1Qty += m.qtd;
    });

    item2Movements.forEach((m) => {
      const mKey = getMonthKey(m.dateObj).key;
      const bucket = map.get(mKey);
      if (bucket) bucket.pn2Qty += m.qtd;
    });

    return Array.from(map.values());
  }, [selectedPartNumber, selectedPartNumber2, startFilterDate, endFilterDate, itemMovements, item2Movements]);

  // CONSTRUÇÃO DO GRÁFICO E PREENCHIMENTO ZERO (ZERO-PADDING) DA ABA OVERVIEW
  const chartTimelineData = useMemo(() => {
    if (!startDate || !endDate || (filteredMovements.length === 0 && !selectedPartNumber)) return [];

    const map = new Map<string, { key: string; label: string; date: Date; qty: number; entradasQty: number; count: number }>();

    const curr = new Date(startFilterDate);
    curr.setHours(0, 0, 0, 0);

    const endBoundary = new Date(endFilterDate);
    endBoundary.setHours(23, 59, 59, 999);

    if (groupBy === 'day') {
      while (curr <= endBoundary) {
        const key = formatDateToISO(curr);
        const dayLabel = `${String(curr.getDate()).padStart(2, '0')}/${String(curr.getMonth() + 1).padStart(2, '0')}`;
        map.set(key, { key, label: dayLabel, date: new Date(curr), qty: 0, entradasQty: 0, count: 0 });
        curr.setDate(curr.getDate() + 1);
      }
    } else if (groupBy === 'week') {
      while (curr <= endBoundary) {
        const iso = getISOWeekKey(curr);
        if (!map.has(iso.key)) {
          map.set(iso.key, { key: iso.key, label: iso.label, date: new Date(curr), qty: 0, entradasQty: 0, count: 0 });
        }
        curr.setDate(curr.getDate() + 1);
      }
    } else {
      while (curr <= endBoundary) {
        const mObj = getMonthKey(curr);
        if (!map.has(mObj.key)) {
          map.set(mObj.key, { key: mObj.key, label: mObj.label, date: new Date(curr), qty: 0, entradasQty: 0, count: 0 });
        }
        curr.setMonth(curr.getMonth() + 1);
        curr.setDate(1);
      }
    }

    filteredMovements.forEach((m) => {
      let key = '';
      if (groupBy === 'day') key = formatDateToISO(m.dateObj);
      else if (groupBy === 'week') key = getISOWeekKey(m.dateObj).key;
      else key = getMonthKey(m.dateObj).key;

      const bucket = map.get(key);
      if (bucket) {
        if (m.type === 'SAIDA') {
          bucket.qty += m.qtd;
        } else if (m.type === 'ENTRADA') {
          bucket.entradasQty += m.qtd;
        }
        bucket.count += 1;
      }
    });

    const list = Array.from(map.values());

    let maxQty = 0;
    let minQty = Infinity;

    list.forEach((item) => {
      if (item.qty > maxQty) maxQty = item.qty;
      if (item.qty > 0 && item.qty < minQty) minQty = item.qty;
    });

    if (minQty === Infinity) minQty = 0;

    return list.map((item) => ({
      ...item,
      isPeak: maxQty > 0 && item.qty === maxQty,
      isLow: item.qty > 0 && item.qty === minQty,
    }));
  }, [filteredMovements, startFilterDate, endFilterDate, groupBy, selectedPartNumber]);

  // CARDS DE RESUMO & MÉTRICAS DE CONSUMO DA ABA OVERVIEW
  const summaryMetrics = useMemo(() => {
    const totalConsumed = filteredMovements
      .filter((m) => m.type === 'SAIDA')
      .reduce((acc, m) => acc + m.qtd, 0);

    const totalEntradasQtd = filteredMovements
      .filter((m) => m.type === 'ENTRADA')
      .reduce((acc, m) => acc + m.qtd, 0);

    const currentStock = targetStockItem ? parseQty(targetStockItem.STOCK) : 0;
    const unitM = targetStockItem?.['UN. M'] || 'UN';

    let peakPeriod = { label: '-', qty: 0 };
    let lowestPeriod = { label: '-', qty: 0 };

    chartTimelineData.forEach((pt) => {
      if (pt.qty > peakPeriod.qty) {
        peakPeriod = { label: pt.label, qty: pt.qty };
      }
      if (pt.qty > 0) {
        if (lowestPeriod.qty === 0 || pt.qty < lowestPeriod.qty) {
          lowestPeriod = { label: pt.label, qty: pt.qty };
        }
      }
    });

    const diffDays = Math.max(1, Math.ceil((endFilterDate.getTime() - startFilterDate.getTime()) / (1000 * 3600 * 24)));
    const totalWeeks = Math.max(1, diffDays / 7);
    const totalMonths = Math.max(1, diffDays / 30.4375);

    const weeklyAvg = totalConsumed / totalWeeks;
    const monthlyAvg = totalConsumed / totalMonths;

    const now = new Date();
    const last3MonthsMovements = itemMovements.filter((m) => {
      if (m.type !== 'SAIDA') return false;
      const ageDays = (now.getTime() - m.dateObj.getTime()) / (1000 * 3600 * 24);
      return ageDays <= 90;
    });

    const totalLast3Months = last3MonthsMovements.reduce((sum, m) => sum + m.qtd, 0);
    const predictedNextMonth = Math.round(totalLast3Months / 3);

    const totalHistoricalConsumed = itemMovements
      .filter((m) => m.type === 'SAIDA')
      .reduce((acc, m) => acc + m.qtd, 0);

    let firstDate = itemMovements.length > 0 ? itemMovements[itemMovements.length - 1].dateObj : new Date();
    const historicalMonths = Math.max(1, (now.getTime() - firstDate.getTime()) / (1000 * 3600 * 24 * 30.4375));
    const historicalMonthlyAvg = totalHistoricalConsumed / historicalMonths;

    const isAboveAverageAlert = monthlyAvg > 0 && historicalMonthlyAvg > 0 && monthlyAvg >= historicalMonthlyAvg * 1.3;
    const percentAboveAvg = historicalMonthlyAvg > 0 ? Math.round(((monthlyAvg - historicalMonthlyAvg) / historicalMonthlyAvg) * 100) : 0;

    return {
      totalConsumed,
      totalEntradasQtd,
      currentStock,
      unitM,
      weeklyAvg: Math.round(weeklyAvg * 10) / 10,
      monthlyAvg: Math.round(monthlyAvg * 10) / 10,
      peakPeriod,
      lowestPeriod,
      predictedNextMonth,
      historicalMonthlyAvg: Math.round(historicalMonthlyAvg * 10) / 10,
      isAboveAverageAlert,
      percentAboveAvg,
    };
  }, [filteredMovements, targetStockItem, chartTimelineData, startFilterDate, endFilterDate, itemMovements]);

  // COMPARATIVO ENTRE PERÍODOS
  const periodComparison = useMemo(() => {
    const periodDurationMs = endFilterDate.getTime() - startFilterDate.getTime();
    const prevEnd = new Date(startFilterDate.getTime() - 1);
    const prevStart = new Date(prevEnd.getTime() - periodDurationMs);

    const prevConsumed = itemMovements
      .filter((m) => m.type === 'SAIDA' && m.dateObj >= prevStart && m.dateObj <= prevEnd)
      .reduce((sum, m) => sum + m.qtd, 0);

    const currConsumed = summaryMetrics.totalConsumed;
    let percentChange = 0;

    if (prevConsumed > 0) {
      percentChange = Math.round(((currConsumed - prevConsumed) / prevConsumed) * 100);
    } else if (currConsumed > 0) {
      percentChange = 100;
    }

    return {
      currConsumed,
      prevConsumed,
      percentChange,
      isIncrease: percentChange > 0,
      isDecrease: percentChange < 0,
    };
  }, [itemMovements, startFilterDate, endFilterDate, summaryMetrics.totalConsumed]);

  // TOP 10 PART NUMBERS MAIS CONSUMIDOS
  const top10ConsumedPartNumbers = useMemo(() => {
    const map = new Map<string, { pn: string; description: string; totalQty: number; unit: string; currentStock: number }>();

    saidas.forEach((s) => {
      const dObj = parseRawDate(s.DATE);
      if (!dObj || dObj < startFilterDate || dObj > endFilterDate) return;

      const pn = String(s['N.S / PART NUMBER'] || '').trim();
      if (!pn || pn === '-') return;

      const desc = String(s['DESCRIPTION / SHORT TEXT'] || '').trim();
      const qtd = parseQty(s.QTD);
      const key = pn.toUpperCase();

      const existing = map.get(key);
      if (!existing) {
        const stkItem = stocks.find((st) => String(st['N.S / PART NUMBER'] || '').trim().toUpperCase() === key);
        map.set(key, {
          pn,
          description: desc || stkItem?.['DESCRIPTION / SHORT TEXT'] || t('shell.material'),
          totalQty: qtd,
          unit: String(s['UN. M'] || stkItem?.['UN. M'] || 'UN'),
          currentStock: stkItem ? parseQty(stkItem.STOCK) : 0,
        });
      } else {
        existing.totalQty += qtd;
        if (!existing.description && desc) existing.description = desc;
      }
    });

    return Array.from(map.values())
      .sort((a, b) => b.totalQty - a.totalQty)
      .slice(0, 10);
  }, [saidas, startFilterDate, endFilterDate, stocks]);

  // ORDENAÇÃO E PAGINAÇÃO
  const sortedMovements = useMemo(() => {
    const copy = [...filteredMovements];
    copy.sort((a, b) => {
      let valA: any = a.dateStr;
      let valB: any = b.dateStr;

      if (sortColumn === 'date') {
        valA = a.dateObj.getTime();
        valB = b.dateObj.getTime();
      } else if (sortColumn === 'pn') {
        valA = a.pn;
        valB = b.pn;
      } else if (sortColumn === 'description') {
        valA = a.description;
        valB = b.description;
      } else if (sortColumn === 'qtd') {
        valA = a.qtd;
        valB = b.qtd;
      } else if (sortColumn === 'type') {
        valA = a.type;
        valB = b.type;
      } else if (sortColumn === 'requestor') {
        valA = a.requestor;
        valB = b.requestor;
      } else if (sortColumn === 'destination') {
        valA = a.destination;
        valB = b.destination;
      }

      if (valA < valB) return sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
    return copy;
  }, [filteredMovements, sortColumn, sortDirection]);

  const totalPages = Math.max(1, Math.ceil(sortedMovements.length / pageSize));
  const paginatedMovements = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedMovements.slice(start, start + pageSize);
  }, [sortedMovements, currentPage, pageSize]);

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(col);
      setSortDirection('asc');
    }
  };

  // EXPORTAÇÕES
  const handleExportExcel = () => {
    if (!selectedPartNumber) return;

    const wb = XLSX.utils.book_new();

    const descVal = targetStockItem?.['DESCRIPTION / SHORT TEXT'] || filteredMovements[0]?.description || 'Item não encontrado';
    const statusVal = targetStockItem ? (targetStockItem['STATUS'] || 'Cadastrado') : 'Item não encontrado';

    const summaryData = [
      { Métrica: 'Part Number', Valor: selectedPartNumber },
      { Métrica: 'Descrição', Valor: descVal },
      { Métrica: 'Status de Cadastro', Valor: statusVal },
      { Métrica: 'Stock Atual', Valor: `${summaryMetrics.currentStock} ${summaryMetrics.unitM}` },
      { Métrica: 'Período Selecionado', Valor: `${startDate} a ${endDate}` },
      { Métrica: 'Total Consumido no Período', Valor: `${summaryMetrics.totalConsumed} ${summaryMetrics.unitM}` },
      { Métrica: 'Média Semanal', Valor: `${summaryMetrics.weeklyAvg} ${summaryMetrics.unitM}` },
      { Métrica: 'Média Mensal', Valor: `${summaryMetrics.monthlyAvg} ${summaryMetrics.unitM}` },
      { Métrica: 'Pico de Consumo', Valor: `${summaryMetrics.peakPeriod.label} (${summaryMetrics.peakPeriod.qty} ${summaryMetrics.unitM})` },
      { Métrica: 'Previsão Próximo Mês', Valor: `${summaryMetrics.predictedNextMonth} ${summaryMetrics.unitM}` },
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo do Item');

    const timelineData = chartTimelineData.map((pt) => ({
      'Período': pt.label,
      'Quantidade Consumida': pt.qty,
      'Unidade': summaryMetrics.unitM,
      'Nº de Registos': pt.count,
    }));
    const wsTimeline = XLSX.utils.json_to_sheet(timelineData);
    XLSX.utils.book_append_sheet(wb, wsTimeline, 'Evolução do Consumo');

    const equipData = equipmentBreakdown.map((eq) => ({
      'Equipamento / Máquina': eq.equipment,
      'Quantidade Consumida': eq.totalQty,
      '% do Total': `${eq.percent}%`,
      'Nº de Saídas': eq.count,
      'Ordens de Trabalho': eq.workOrdersList,
    }));
    const wsEquip = XLSX.utils.json_to_sheet(equipData);
    XLSX.utils.book_append_sheet(wb, wsEquip, 'Por Equipamento');

    const detailData = filteredMovements.map((m) => ({
      'Data': m.dateStr,
      'Part Number': m.pn,
      'Descrição': m.description,
      'Quantidade': m.qtd,
      'Tipo Movimentação': m.type,
      'Responsável / Requisitante': m.requestor,
      'Destino / Projeto / OT': m.destination,
      'Ordem de Trabalho': m.workOrder,
      'Equipamento': m.equipment,
    }));
    const wsDetail = XLSX.utils.json_to_sheet(detailData.length > 0 ? detailData : [{ 'Status': 'Nenhuma saída encontrada para este Part Number' }]);
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Movimentações Detalhadas');

    XLSX.writeFile(wb, `Rastreio_Consumo_PN_${selectedPartNumber.replace(/[\/\\]/g, '_')}_${startDate}_${endDate}.xlsx`);
  };

  const handleExportCSV = () => {
    if (!selectedPartNumber) return;

    const headers = ['Data', 'Part Number', 'Descrição', 'Quantidade', 'Tipo', 'Responsável', 'Destino', 'OT', 'Equipamento'];
    const rows = filteredMovements.length > 0
      ? filteredMovements.map((m) => [
          `"${m.dateStr}"`,
          `"${m.pn}"`,
          `"${m.description.replace(/"/g, '""')}"`,
          m.qtd,
          `"${m.type}"`,
          `"${m.requestor.replace(/"/g, '""')}"`,
          `"${m.destination.replace(/"/g, '""')}"`,
          `"${m.workOrder.replace(/"/g, '""')}"`,
          `"${m.equipment.replace(/"/g, '""')}"`,
        ])
      : [[`"${new Date().toLocaleDateString()}"`, `"${selectedPartNumber}"`, `"Item não encontrado nas saídas"`, 0, '"SAIDA"', '""', '""', '""', '""']];

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Rastreio_Consumo_PN_${selectedPartNumber}_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Exportação em Lote de Pesquisa Multi-Itens (Excel)
  const handleExportMultiSearchExcel = () => {
    if (multiSearchResults.length === 0) return;
    const wb = XLSX.utils.book_new();
    const rows = multiSearchResults.map((item, idx) => ({
      'Nº': idx + 1,
      'Part Number': item.partNumber,
      'Descrição': item.description,
      'Status': item.status,
      'Estoque Atual': item.currentStock,
      'Unidade': item.unitM,
      'Consumo no Período': item.totalConsumed,
      'Nº Movimentações': item.movementsCount,
      'Localizado na Base': item.isFound ? 'SIM' : 'NÃO (Item não encontrado)',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Lote Part Numbers');
    XLSX.writeFile(wb, `Rastreio_Lote_PN_${startDate}_${endDate}.xlsx`);
  };

  // Exportação em Lote de Pesquisa Multi-Itens (CSV)
  const handleExportMultiSearchCSV = () => {
    if (multiSearchResults.length === 0) return;
    const headers = ['Nº', 'Part Number', 'Descrição', 'Status', 'Estoque Atual', 'Unidade', 'Consumo no Período', 'Movimentações', 'Localizado'];
    const rows = multiSearchResults.map((item, idx) => [
      idx + 1,
      `"${item.partNumber}"`,
      `"${item.description.replace(/"/g, '""')}"`,
      `"${item.status.replace(/"/g, '""')}"`,
      item.currentStock,
      `"${item.unitM}"`,
      item.totalConsumed,
      item.movementsCount,
      item.isFound ? '"SIM"' : '"NÃO (Item não encontrado)"',
    ]);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Rastreio_Lote_PN_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportPDF = () => {
    if (!selectedPartNumber) return;

    const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
    const doc = new JsPDFClass({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();

    doc.setFillColor(30, 41, 59);
    doc.rect(0, 0, pageWidth, 24, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(0, 24, pageWidth, 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text(`RASTREIO DE CONSUMO POR PART NUMBER — ${selectedPartNumber}`, 14, 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(`Período: ${startDate} a ${endDate} • Gerado em: ${new Date().toLocaleDateString(getActiveLocale())}`, 14, 18);

    let startY = 32;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text('1. RESUMO GERAL DO ARTIGO', 14, startY);
    startY += 4;

    const descText = targetStockItem?.['DESCRIPTION / SHORT TEXT'] || filteredMovements[0]?.description || '-';

    autoTable(doc, {
      startY,
      head: [['Item', 'Part Number', 'Descrição', 'Stock Atual', 'Total Consumido', 'Média Mensal', 'Previsão Próx. Mês']],
      body: [[
        '1',
        selectedPartNumber,
        descText.length > 30 ? descText.slice(0, 28) + '...' : descText,
        `${summaryMetrics.currentStock} ${summaryMetrics.unitM}`,
        `${summaryMetrics.totalConsumed} ${summaryMetrics.unitM}`,
        `${summaryMetrics.monthlyAvg} ${summaryMetrics.unitM}`,
        `${summaryMetrics.predictedNextMonth} ${summaryMetrics.unitM}`,
      ]],
      theme: 'grid',
      headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      margin: { left: 14, right: 14 },
    });

    startY = (doc as any).lastAutoTable.finalY + 8;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text('2. HISTÓRICO DETALHADO DE MOVIMENTAÇÕES', 14, startY);
    startY += 4;

    autoTable(doc, {
      startY,
      head: [['Data', 'Part Number', 'Descrição', 'Qtd', 'Tipo', 'Responsável', 'Destino / Projeto']],
      body: filteredMovements.slice(0, 50).map((m) => [
        m.dateStr,
        m.pn,
        m.description.length > 25 ? m.description.slice(0, 23) + '...' : m.description,
        `${m.qtd} ${m.unit}`,
        m.type,
        m.requestor,
        m.destination,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [245, 158, 11], textColor: [255, 255, 255], fontSize: 8 },
      bodyStyles: { fontSize: 7.5 },
      margin: { left: 14, right: 14 },
    });

    doc.save(`Rastreio_Consumo_PN_${selectedPartNumber}_${startDate}_${endDate}.pdf`);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* CABEÇALHO DO MÓDULO */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-md shrink-0">
            <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm sm:text-lg font-black text-slate-900 leading-tight">
                {t('b4a.pnConsumptionTracking')}</h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                {t('b4a.deepAnalysisMaint')}</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {t('b4a.pnSearchSubtitle')}</p>
          </div>
        </div>

        {selectedPartNumber && (
          <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>{t('b4a.excelXlsx')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportPDF}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        )}
      </div>

      {/* PAINEL DE FILTROS & BUSCA AUTOCOMPLETE */}
      <div className="bg-white rounded-xl sm:rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
          <div className="md:col-span-5 relative">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wide mb-1 flex items-center gap-1">
              <Search className="w-3.5 h-3.5 text-amber-600" />
              <span>{t('b4a.searchPnTitle')}</span>
            </label>
            <div className="relative">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setIsAutocompleteOpen(true);
                }}
                onFocus={() => setIsAutocompleteOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    const raw = searchTerm.trim().toUpperCase();
                    if (raw) {
                      if (!raw.includes(',') && !raw.includes(';') && !raw.includes('\n')) {
                        handleSelectPartNumber(raw);
                      }
                      setIsAutocompleteOpen(false);
                    }
                  }
                }}
                placeholder={t('b4a.pnMultiPlaceholder')}
                className="w-full pl-3 pr-8 py-2 text-xs sm:text-sm rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500 font-mono font-bold text-slate-900 transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSelectedPartNumber('');
                    setIsAutocompleteOpen(false);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>

            {isAutocompleteOpen && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-64 overflow-y-auto divide-y divide-slate-100">
                {isMultiSearch ? (
                  <div className="p-3 bg-blue-50/80 text-xs text-blue-900 flex items-center justify-between">
                    <div>
                      <div className="font-bold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                        <span>{t('b4a.batchSearchOpen')}{multiSearchTokens.length} {t('b4a.partNumbersClose')}</span>
                      </div>
                      <p className="text-[11px] text-blue-700 mt-0.5">
                        {t('b4a.batchPreserveNote')}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsAutocompleteOpen(false)}
                      className="px-2.5 py-1 bg-blue-600 text-white rounded-lg font-bold text-xs hover:bg-blue-700 cursor-pointer"
                    >
                      {t('b4a.viewBatch')}</button>
                  </div>
                ) : (
                  <>
                    {filteredCatalogOptions.map((opt) => (
                      <button
                        key={opt.pn}
                        type="button"
                        onClick={() => handleSelectPartNumber(opt.pn)}
                        className="w-full px-3.5 py-2 text-left hover:bg-amber-50/80 transition flex items-center justify-between gap-2 cursor-pointer group"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-slate-900 text-xs group-hover:text-amber-700">
                            {opt.pn}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{opt.description || t('common.noDescription')}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              opt.stock > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {t('b4a.stockColon')} {opt.stock} {opt.unit}
                          </span>
                        </div>
                      </button>
                    ))}

                    {/* Opção para pesquisar termo digitado caso não exista no catálogo */}
                    {searchTerm.trim() && !filteredCatalogOptions.some((o) => o.pn.toUpperCase() === searchTerm.trim().toUpperCase()) && (
                      <button
                        type="button"
                        onClick={() => handleSelectPartNumber(searchTerm.trim().toUpperCase())}
                        className="w-full px-3.5 py-2.5 text-left bg-amber-50 hover:bg-amber-100 transition flex items-center justify-between gap-2 cursor-pointer border-t border-amber-200"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-amber-900 text-xs flex items-center gap-1.5">
                            <Search className="w-3.5 h-3.5 text-amber-600" />
                            <span>{t('b4a.searchQuoteOpen')}{searchTerm.trim().toUpperCase()}"</span>
                          </div>
                          <div className="text-[10.5px] text-amber-700">
                            {t('b4a.preserveSearchCheckbox')}</div>
                        </div>
                        <span className="text-[9.5px] font-bold px-2 py-0.5 rounded bg-amber-200 text-amber-900 shrink-0">
                          Enter ↵
                        </span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <div className="md:col-span-3 grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('b4a.startDate')}</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('b4a.endDate')}</label>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('b4a.groupBy')}</label>
            <div className="flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setGroupBy('day')}
                className={`flex-1 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                  groupBy === 'day' ? 'bg-white text-amber-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('theme.day')}</button>
              <button
                type="button"
                onClick={() => setGroupBy('week')}
                className={`flex-1 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                  groupBy === 'week' ? 'bg-white text-amber-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('b4a.week')}</button>
              <button
                type="button"
                onClick={() => setGroupBy('month')}
                className={`flex-1 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                  groupBy === 'month' ? 'bg-white text-amber-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('b4a.month')}</button>
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">{t('b4a.sectorProject')}</label>
            <select
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 truncate"
            >
              <option value="TODOS">{t('b4a.allSectors')}</option>
              {availableSectors.map((sec) => (
                <option key={sec} value={sec}>{sec}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
            <input
              type="checkbox"
              checked={includeAllMovements}
              onChange={(e) => setIncludeAllMovements(e.target.checked)}
              className="w-4 h-4 rounded text-amber-600 focus:ring-amber-500 border-slate-300 cursor-pointer"
            />
            <span>{t('b4a.includeAllMovsLabel')}</span>
          </label>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-400 font-medium">{t('b4a.presetsColon')}</span>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const past = new Date();
                past.setDate(past.getDate() - 30);
                setStartDate(formatDateToISO(past));
                setEndDate(formatDateToISO(now));
              }}
              className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold transition cursor-pointer"
            >
              {t('b4a.last30DaysLower')}</button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const past = new Date();
                past.setDate(past.getDate() - 90);
                setStartDate(formatDateToISO(past));
                setEndDate(formatDateToISO(now));
              }}
              className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold transition cursor-pointer"
            >
              {t('b4a.last90DaysLower')}</button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const startYear = new Date(now.getFullYear(), 0, 1);
                setStartDate(formatDateToISO(startYear));
                setEndDate(formatDateToISO(now));
              }}
              className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-semibold transition cursor-pointer"
            >
              {t('b4a.currentYearOpen')}{new Date().getFullYear()})
            </button>
          </div>
        </div>
      </div>

      {/* 1. MODO PESQUISA EM LOTE / MÚLTIPLOS PART NUMBERS */}
      {isMultiSearch && multiSearchResults.length > 0 ? (
        <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-xs space-y-4 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-blue-600" />
                <h4 className="text-base font-bold text-slate-900">
                  {t('b4a.batchPnSearchOpen')}{multiSearchResults.length} {t('b4a.requestedItemsClose')}</h4>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {t('b4a.integrityRulePrefix')} <strong>{t('ops.itemNotFoundQuoted')}</strong> {t('b4a.noOmissionsNoSim')}</p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportMultiSearchExcel}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                title={t('b4a.exportBatchXlsx')}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{t('b4a.exportExcel')}</span>
              </button>
              <button
                type="button"
                onClick={handleExportMultiSearchCSV}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs transition cursor-pointer"
                title={t('b4a.exportBatchCsv')}
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
            </div>
          </div>

          {/* Cards de Resumo do Lote */}
          {(() => {
            const foundCount = multiSearchResults.filter((i) => i.isFound).length;
            const notFoundCount = multiSearchResults.length - foundCount;
            const totalConsumedBatch = multiSearchResults.reduce((sum, i) => sum + i.totalConsumed, 0);
            const totalStockBatch = multiSearchResults.reduce((sum, i) => sum + i.currentStock, 0);

            return (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block">{t('b4a.requestedItemsAlt')}</span>
                  <span className="text-lg font-black text-slate-900 font-mono mt-0.5 block">{multiSearchResults.length}</span>
                  <span className="text-[10px] text-slate-400">{t('b4a.totalSearched')}</span>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/60 border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase block">{t('b4a.foundInDb')}</span>
                  <span className="text-lg font-black text-emerald-900 font-mono mt-0.5 block">{foundCount}</span>
                  <span className="text-[10px] text-emerald-600">{t('b4a.realDataKept')}</span>
                </div>
                <div className="p-3.5 rounded-xl bg-rose-50/60 border border-rose-200">
                  <span className="text-[10px] font-bold text-rose-700 uppercase block">{t('b4a.itemsNotFound')}</span>
                  <span className="text-lg font-black text-rose-900 font-mono mt-0.5 block">{notFoundCount}</span>
                  <span className="text-[10px] text-rose-600">{t('b4a.recordedNoOmission')}</span>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200">
                  <span className="text-[10px] font-bold text-amber-700 uppercase block">{t('b4a.batchTotalConsumption')}</span>
                  <span className="text-lg font-black text-amber-900 font-mono mt-0.5 block">{totalConsumedBatch.toLocaleString()} UN</span>
                  <span className="text-[10px] text-amber-600">{t('b4a.totalStockColon')} {totalStockBatch.toLocaleString()} UN</span>
                </div>
              </div>
            );
          })()}

          {/* Tabela do Lote */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-100 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">{t('b4a.numShort')}</th>
                  <th className="py-2.5 px-3">{t('b4a.partNumber')}</th>
                  <th className="py-2.5 px-3">{t('audit.description')}</th>
                  <th className="py-2.5 px-3 text-center">{t('rda.status')}</th>
                  <th className="py-2.5 px-3 text-right">{t('table.stock')}</th>
                  <th className="py-2.5 px-3 text-right">{t('b4a.periodConsumption')}</th>
                  <th className="py-2.5 px-3 text-center">{t('b4a.movements')}</th>
                  <th className="py-2.5 px-3 text-center">{t('rdaTracking.action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {multiSearchResults.map((item, idx) => (
                  <tr key={item.partNumber + idx} className="hover:bg-slate-50/80 transition">
                    <td className="py-2 px-3 font-mono text-slate-400 text-[10px]">{idx + 1}</td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded text-xs border ${
                        item.isFound ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-rose-50 text-rose-900 border-rose-300'
                      }`}>
                        {item.partNumber}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-slate-800 max-w-xs truncate">
                      {item.isFound ? (
                        item.description
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-rose-600 font-bold italic">
                          <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-800 text-[9px] font-black border border-rose-300">
                            {t('ops.notFoundUpper')}</span>
                          {t('ops.itemNotFound')}</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      {item.isFound ? (
                        <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                          {item.status}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[9.5px] font-black bg-rose-50 text-rose-700 border border-rose-300">
                          {t('ops.itemNotFound')}</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold whitespace-nowrap">
                      <span className={item.currentStock > 0 ? 'text-emerald-700 font-black' : 'text-slate-400'}>
                        {item.currentStock} {item.unitM}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold text-amber-800 whitespace-nowrap">
                      {item.totalConsumed} {item.unitM}
                    </td>
                    <td className="py-2 px-3 text-center font-mono text-slate-600">
                      {item.movementsCount}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSelectPartNumber(item.partNumber)}
                        className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] transition cursor-pointer"
                        title={t('b4a.viewPnDetailsTooltip')}
                      >
                        {t('b4a.analyze')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : !selectedPartNumber ? (
        <div className="bg-white rounded-2xl p-8 text-center border border-dashed border-slate-300 space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 mx-auto flex items-center justify-center border border-amber-200">
            <Search className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-base font-bold text-slate-800">{t('b4a.selectOrTypePn')}</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1">
              {t('b4a.choosePnEmptyHint')}</p>
          </div>

          {top10ConsumedPartNumbers.length > 0 && (
            <div className="pt-4 border-t border-slate-100 max-w-xl mx-auto">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">
                {t('b4a.topRequestedPartsSuggestions')}</span>
              <div className="flex flex-wrap justify-center gap-2">
                {top10ConsumedPartNumbers.slice(0, 5).map((item) => (
                  <button
                    key={item.pn}
                    type="button"
                    onClick={() => handleSelectPartNumber(item.pn)}
                    className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-mono font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <span>{item.pn}</span>
                    <span className="text-[10px] text-amber-700 font-normal">({item.totalQty} {item.unit})</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* BANNER DE DESTAQUE DO ITEM */}
          <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono font-black text-lg sm:text-2xl text-amber-400 tracking-wide">
                  {selectedPartNumber}
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-600">
                  {targetStockItem?.CATEGORIA || (itemMovements.length > 0 ? t('b4a.materialPartCaps') : '—')}
                </span>
                {!targetStockItem && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-600 text-white border border-rose-500">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {t('b4a.itemNotFoundInStock')}</span>
                )}
                {itemMovements.length === 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-500 text-slate-950 font-bold">
                    {t('b4a.noOutboundsPeriod')}</span>
                )}
                {summaryMetrics.isAboveAverageAlert && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-rose-500 text-white animate-pulse">
                    <Zap className="w-3.5 h-3.5" />
                    {t('b4a.alertConsPlus')}{summaryMetrics.percentAboveAvg}{t('b4a.pctAboveHistAvg')}</span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 font-medium">
                {targetStockItem?.['DESCRIPTION / SHORT TEXT'] || filteredMovements[0]?.description || (
                  <span className="text-rose-400 font-bold italic">{t('ops.itemNotFound')}</span>
                )}
              </p>
            </div>

            <div className="bg-slate-800/90 p-3 rounded-xl border border-slate-700 flex items-center gap-3 shrink-0">
              <div>
                <span className="text-[10px] text-slate-400 font-bold uppercase block">
                  {t('b4a.varVsPrevPeriod')}</span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-sm sm:text-base font-black font-mono">
                    {periodComparison.currConsumed} vs {periodComparison.prevConsumed} {summaryMetrics.unitM}
                  </span>
                  <span
                    className={`inline-flex items-center text-xs font-extrabold px-1.5 py-0.5 rounded ${
                      periodComparison.isIncrease
                        ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                        : periodComparison.isDecrease
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : 'bg-slate-700 text-slate-300'
                    }`}
                  >
                    {periodComparison.isIncrease && <ArrowUpRight className="w-3.5 h-3.5" />}
                    {periodComparison.isDecrease && <ArrowDownRight className="w-3.5 h-3.5" />}
                    {periodComparison.percentChange > 0 ? `+${periodComparison.percentChange}%` : `${periodComparison.percentChange}%`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Aviso Informativo de Preservação de Pesquisa quando sem movimentações ou não cadastrado */}
          {(!targetStockItem || itemMovements.length === 0) && (
            <div className="bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/80 rounded-2xl p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-200 animate-in fade-in">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h5 className="font-bold text-sm text-amber-900 dark:text-amber-100">
                  {t('b4a.preservedSearchPn')}{selectedPartNumber}"
                </h5>
                <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                  {!targetStockItem
                    ? t('b4a.pnNotFoundPreservedMsg')
                    : t('b4a.pnNoOutboundsMsg')}
                </p>
              </div>
            </div>
          )}

          {/* BARRA DE NAVEGAÇÃO DE SUB-ABAS ANALÍTICAS */}
          <div className="flex items-center gap-1.5 border-b border-slate-200 overflow-x-auto pb-1 scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveSubTab('OVERVIEW')}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 shrink-0 cursor-pointer ${
                activeSubTab === 'OVERVIEW'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Activity className="w-4 h-4" />
              <span>{t('b4a.overviewTimeCons')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('EQUIPMENT_WO')}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 shrink-0 cursor-pointer ${
                activeSubTab === 'EQUIPMENT_WO'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Truck className="w-4 h-4" />
              <span>{t('b4a.consumptionByEquipOt')}{equipmentBreakdown.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('SUPPLIERS')}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 shrink-0 cursor-pointer ${
                activeSubTab === 'SUPPLIERS'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <ShoppingBag className="w-4 h-4" />
              <span>{t('b4a.acquisitionsSuppliers')}{supplierEntradasHistory.supplierSummary.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('STOCK_COVER')}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 shrink-0 cursor-pointer ${
                activeSubTab === 'STOCK_COVER'
                  ? 'bg-amber-500 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{t('b4a.stockHealthCoverage')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveSubTab('COMPARE')}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl transition flex items-center gap-2 shrink-0 cursor-pointer ${
                activeSubTab === 'COMPARE'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white text-indigo-700 hover:bg-indigo-50 border border-indigo-200'
              }`}
            >
              <GitCompare className="w-4 h-4" />
              <span>{t('b4a.multiPnComparison')}</span>
            </button>
          </div>

          {/* ABA 1: VISÃO GERAL & TENDÊNCIA TEMPORAL */}
          {activeSubTab === 'OVERVIEW' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.totalConsumed')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-slate-900">
                    {summaryMetrics.totalConsumed.toLocaleString()} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block truncate">{t('b4a.inSelectedPeriod')}</span>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.weeklyAvg')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-amber-600">
                    {summaryMetrics.weeklyAvg} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block truncate">{t('b4a.byIsoWeek')}</span>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.monthlyAvg')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-indigo-600">
                    {summaryMetrics.monthlyAvg} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block truncate">{t('b4a.byCalendarMonth')}</span>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-amber-200 bg-amber-50/20 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block flex items-center justify-between">
                    <span>{t('b4a.highestConsumption')}</span>
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                  </span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-amber-900">
                    {summaryMetrics.peakPeriod.qty} <span className="text-xs font-normal text-amber-700">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[10px] text-amber-800 font-semibold block truncate">
                    {summaryMetrics.peakPeriod.label}
                  </span>
                </div>

                <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.currentStockAlt')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-emerald-700">
                    {summaryMetrics.currentStock} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                  </div>
                  <span
                    className={`inline-block text-[9.5px] font-bold px-1.5 py-0.2 rounded ${
                      summaryMetrics.currentStock <= 0
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {summaryMetrics.currentStock <= 0 ? t('b4a.emojiStockout') : t('b4a.emojiInStock')}
                  </span>
                </div>

                <div className="bg-gradient-to-br from-indigo-50 to-blue-50 rounded-xl p-3.5 border border-indigo-200 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider block flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-indigo-600" />
                    <span>{t('b4a.nextMonthForecast')}</span>
                  </span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-indigo-900">
                    ~{summaryMetrics.predictedNextMonth} <span className="text-xs font-normal text-indigo-700">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[9.5px] text-indigo-600 font-medium block truncate">
                    {t('b4a.movingAvg3m')}</span>
                </div>
              </div>

              <div className="bg-white rounded-xl sm:rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-amber-600" />
                      <span>{t('b4a.consumptionCurveOpen')}{groupBy === 'day' ? t('b4a.daily') : groupBy === 'week' ? t('b4a.isoWeekly') : t('shell.monthly')})</span>
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {t('b4a.zeroPeriodsNote')}</p>
                  </div>

                  <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setChartType('bar')}
                      className={`px-2.5 py-1 text-xs font-bold rounded transition cursor-pointer ${
                        chartType === 'bar' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {t('b4a.bars')}</button>
                    <button
                      type="button"
                      onClick={() => setChartType('line')}
                      className={`px-2.5 py-1 text-xs font-bold rounded transition cursor-pointer ${
                        chartType === 'line' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Linha
                    </button>
                  </div>
                </div>

                <div className="h-64 sm:h-80 w-full pt-3">
                  <ResponsiveContainer width="100%" height="100%">
                    {chartType === 'bar' ? (
                      <BarChart data={chartTimelineData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} interval={0} angle={-30} textAnchor="end" />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                        <Tooltip
                          formatter={(val: any) => [`${val} ${summaryMetrics.unitM}`, 'Quantidade Consumida']}
                          labelFormatter={(label: any) => `Período: ${label}`}
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', borderRadius: '12px', fontSize: '12px' }}
                        />
                        <Bar dataKey="qty" radius={[6, 6, 0, 0]}>
                          {chartTimelineData.map((entry, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={entry.isPeak ? '#f59e0b' : entry.qty === 0 ? '#e2e8f0' : '#3b82f6'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    ) : (
                      <LineChart data={chartTimelineData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} interval={0} angle={-30} textAnchor="end" />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                        <Tooltip
                          formatter={(val: any) => [`${val} ${summaryMetrics.unitM}`, 'Quantidade Consumida']}
                          contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', borderRadius: '12px', fontSize: '12px' }}
                        />
                        <Line type="monotone" dataKey="qty" stroke="#f59e0b" strokeWidth={3} dot={{ r: 4, fill: '#f59e0b' }} />
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </div>

                <div className="flex items-center justify-center gap-4 text-xs text-slate-600 pt-2 border-t border-slate-100 flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-amber-500" />
                    <span className="font-semibold text-slate-800">{t('b4a.peakConsumptionOpen')}{summaryMetrics.peakPeriod.qty} {summaryMetrics.unitM})</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-blue-500" />
                    <span>{t('b4a.regularConsumption')}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded bg-slate-200" />
                    <span>{t('b4a.noConsumptionZero')}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 bg-white rounded-xl sm:rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide">
                        {t('b4a.movementsLogOpen')}{filteredMovements.length})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        {t('b4a.sortableListNote')}</p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 font-medium">{t('ops.perPageColon')}</span>
                      <select
                        value={pageSize}
                        onChange={(e) => {
                          setPageSize(Number(e.target.value));
                          setCurrentPage(1);
                        }}
                        className="px-2 py-1 text-xs rounded-lg border border-slate-300 bg-slate-50 font-bold"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                      </select>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs min-w-[700px]">
                      <thead className="bg-slate-50 text-slate-700 font-bold uppercase text-[10px] tracking-wider border-b border-slate-200">
                        <tr>
                          <th onClick={() => handleSort('date')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition">
                            <div className="flex items-center gap-1">
                              <span>{t('movements.date')}</span>
                              <ArrowUpDown className="w-3 h-3 text-slate-400" />
                            </div>
                          </th>
                          <th onClick={() => handleSort('pn')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition">
                            <div className="flex items-center gap-1">
                              <span>{t('b4a.partNumber')}</span>
                              <ArrowUpDown className="w-3 h-3 text-slate-400" />
                            </div>
                          </th>
                          <th onClick={() => handleSort('description')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition">
                            <div className="flex items-center gap-1">
                              <span>{t('audit.description')}</span>
                              <ArrowUpDown className="w-3 h-3 text-slate-400" />
                            </div>
                          </th>
                          <th onClick={() => handleSort('qtd')} className="py-2.5 px-3 text-right cursor-pointer hover:bg-slate-100 transition">
                            <div className="flex items-center justify-end gap-1">
                              <span>{t('table.quantity')}</span>
                              <ArrowUpDown className="w-3 h-3 text-slate-400" />
                            </div>
                          </th>
                          <th onClick={() => handleSort('type')} className="py-2.5 px-3 text-center cursor-pointer hover:bg-slate-100 transition">
                            {t('movements.type')}</th>
                          <th onClick={() => handleSort('requestor')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition">
                            {t('dynamic.role.manager')}</th>
                          <th onClick={() => handleSort('destination')} className="py-2.5 px-3 cursor-pointer hover:bg-slate-100 transition">
                            {t('b4a.destSector')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {paginatedMovements.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50 transition">
                            <td className="py-2.5 px-3 font-mono text-slate-600 font-semibold">{m.dateStr}</td>
                            <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{m.pn}</td>
                            <td className="py-2.5 px-3 text-slate-700 max-w-xs truncate" title={m.description}>{m.description}</td>
                            <td className="py-2.5 px-3 text-right font-mono font-black text-amber-700">
                              {m.qtd} <span className="text-[10px] font-normal text-slate-500">{m.unit}</span>
                            </td>
                            <td className="py-2.5 px-3 text-center">
                              <span
                                className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full ${
                                  m.type === 'SAIDA'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-100 text-emerald-900'
                                }`}
                              >
                                {m.type}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-slate-800 font-medium">{m.requestor}</td>
                            <td className="py-2.5 px-3 text-slate-600">{m.destination}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-900 text-white font-bold border-t-2 border-slate-700 text-xs">
                        <tr>
                          <td colSpan={3} className="py-3 px-3 uppercase tracking-wider">
                            {t('b4a.periodTotalCaps')}</td>
                          <td className="py-3 px-3 text-right font-mono font-black text-amber-400 text-sm">
                            {summaryMetrics.totalConsumed} {summaryMetrics.unitM}
                          </td>
                          <td colSpan={3} className="py-3 px-3 text-right text-slate-400 font-normal">
                            {filteredMovements.length} {t('b4a.countedRecords')}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 pt-2">
                    <span>
                      {t('b4a.showingPage')} <strong>{currentPage}</strong> {t('common.of')} <strong>{totalPages}</strong> ({filteredMovements.length} {t('b4a.recordsClose')}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={currentPage === 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={currentPage === totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white rounded-xl sm:rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-amber-600" />
                      <span>{t('b4a.rankingTop10')}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {t('b4a.topConsumedSubtitle')}</p>
                  </div>

                  <div className="space-y-2">
                    {top10ConsumedPartNumbers.map((item, idx) => {
                      const maxQty = top10ConsumedPartNumbers[0]?.totalQty || 1;
                      const pct = Math.round((item.totalQty / maxQty) * 100);
                      const isSelected = selectedPartNumber.toUpperCase() === item.pn.toUpperCase();

                      return (
                        <button
                          key={item.pn}
                          type="button"
                          onClick={() => handleSelectPartNumber(item.pn)}
                          className={`w-full p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            isSelected
                              ? 'bg-amber-50/90 border-amber-400 ring-2 ring-amber-400/20'
                              : 'bg-slate-50/60 border-slate-200 hover:bg-slate-100/70'
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs mb-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`w-5 h-5 rounded-full font-mono text-[10px] font-black flex items-center justify-center shrink-0 ${
                                  idx === 0
                                    ? 'bg-amber-500 text-white'
                                    : idx === 1
                                    ? 'bg-slate-400 text-white'
                                    : idx === 2
                                    ? 'bg-amber-700 text-white'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="font-mono font-bold text-slate-900 truncate">{item.pn}</span>
                            </div>
                            <span className="font-mono font-black text-amber-700 shrink-0">
                              {item.totalQty} {item.unit}
                            </span>
                          </div>

                          <p className="text-[10.5px] text-slate-500 truncate mb-1.5">{item.description}</p>

                          <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className="bg-amber-500 h-full rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ABA 2: CONSUMO POR EQUIPAMENTO & ORDEM DE TRABALHO (WO) */}
          {activeSubTab === 'EQUIPMENT_WO' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Gráfico de Distribuição por Equipamento */}
                <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                      <Truck className="w-4 h-4 text-blue-600" />
                      <span>{t('b4a.distByEquipMachine')}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {t('b4a.equipShareSubtitle')}</p>
                  </div>

                  {equipmentBreakdown.length === 0 ? (
                    <div className="py-12 text-center text-slate-400 text-xs">
                      {t('b4a.noEquipForPn')}</div>
                  ) : (
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={equipmentBreakdown}
                            dataKey="totalQty"
                            nameKey="equipment"
                            cx="50%"
                            cy="50%"
                            outerRadius={80}
                            innerRadius={45}
                            paddingAngle={3}
                            label={(entry: any) => `${entry.equipment.slice(0, 15)} (${entry.percent}%)`}
                          >
                            {equipmentBreakdown.map((entry, index) => (
                              <Cell key={`cell-eq-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: any) => [`${val} ${summaryMetrics.unitM}`, 'Consumido']}
                            contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', borderRadius: '12px', fontSize: '12px' }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Tabela dos Equipamentos que Mais Consumiram */}
                <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                      <Wrench className="w-4 h-4 text-amber-600" />
                      <span>{t('b4a.topRequestingEquip')}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {t('b4a.equipConsWoSubtitle')}</p>
                  </div>

                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {equipmentBreakdown.map((eq) => (
                      <div key={eq.equipment} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: eq.color }} />
                            {eq.equipment}
                          </span>
                          <span className="font-mono font-black text-amber-700">
                            {eq.totalQty} {summaryMetrics.unitM} ({eq.percent}%)
                          </span>
                        </div>
                        {eq.workOrdersList && (
                          <div className="text-[10.5px] text-slate-500 font-mono">
                            OTs: <span className="text-slate-800 font-semibold">{eq.workOrdersList}</span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Tabela Detalhada de Ordens de Trabalho (OT) */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide">
                  {t('b4a.workOrderHistory')}</h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs min-w-[650px]">
                    <thead className="bg-slate-50 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">{t('modals.workOrderLabel')}</th>
                        <th className="py-2.5 px-3">{t('ops.equipMachine')}</th>
                        <th className="py-2.5 px-3 text-right">{t('saidas.consumedQty')}</th>
                        <th className="py-2.5 px-3 text-center">{t('b4a.numRequests')}</th>
                        <th className="py-2.5 px-3">{t('b4a.lastDate')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {workOrderBreakdown.map((wo) => (
                        <tr key={wo.workOrder} className="hover:bg-slate-50 transition">
                          <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{wo.workOrder}</td>
                          <td className="py-2.5 px-3 text-slate-700">{wo.equipment}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-amber-700">
                            {wo.totalQty} {summaryMetrics.unitM}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-600">{wo.count}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500">{wo.lastDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ABA 3: AQUISIÇÕES & HISTÓRICO DE FORNECEDORES (ENTRADAS) */}
          {activeSubTab === 'SUPPLIERS' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.totalPurchasedIn')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-emerald-700">
                    {supplierEntradasHistory.totalEntradasQty} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block">{t('b4a.recordedInPurchaseHist')}</span>
                </div>

                <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.uniqueSuppliers')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-indigo-700">
                    {supplierEntradasHistory.supplierSummary.length} <span className="text-xs font-normal text-slate-500">fornecedores</span>
                  </div>
                  <span className="text-[10px] text-slate-500 block">{t('b4a.activeProcurementSources')}</span>
                </div>

                <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-xs space-y-1">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {t('b4a.accumInvestmentEur')}</span>
                  <div className="text-xl sm:text-2xl font-black font-mono text-slate-900">
                    {canViewFinancials
                      ? `€${supplierEntradasHistory.totalEntradasCostEur.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                      : t('b4a.restricted')}
                  </div>
                  <span className="text-[10px] text-slate-500 block">{t('b4a.totalAcqValue')}</span>
                </div>
              </div>

              {/* Tabela de Fornecedores */}
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-3">
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                  <Building className="w-4 h-4 text-emerald-600" />
                  <span>{t('b4a.supplierSummaryTitle')}</span>
                </h4>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs min-w-[600px]">
                    <thead className="bg-slate-50 text-slate-700 font-bold uppercase text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">{t('inv.supplier')}</th>
                        <th className="py-2.5 px-3 text-right">{t('b4a.qtyInbound')}</th>
                        <th className="py-2.5 px-3 text-center">{t('b4a.numDeliveryNotes')}</th>
                        <th className="py-2.5 px-3 text-right">{t('b4a.avgUnitPriceEur')}</th>
                        <th className="py-2.5 px-3 text-right">{t('b4a.totalCostEur')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {supplierEntradasHistory.supplierSummary.map((sup) => (
                        <tr key={sup.supplier} className="hover:bg-slate-50 transition">
                          <td className="py-2.5 px-3 font-bold text-slate-900">{sup.supplier}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-black text-emerald-700">
                            {sup.totalQty} {summaryMetrics.unitM}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-600">{sup.count}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                            {canViewFinancials ? `€${sup.avgUnitPriceEur.toFixed(2)}` : '***'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                            {canViewFinancials ? `€${sup.totalCostEur.toFixed(2)}` : '***'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ABA 4: SAÚDE DE ESTOQUE, COBERTURA & PONTO DE ENCOMENDA (ROP) */}
          {activeSubTab === 'STOCK_COVER' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h4 className="text-xs sm:text-sm font-bold text-slate-900 uppercase tracking-wide flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>{t('b4a.mathSizingCoverage')}</span>
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      {t('b4a.ssRopAutonomySub')}</p>
                  </div>

                  <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200">
                    <span className="text-xs font-bold text-slate-700">{t('b4a.leadTimeDays')}</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={leadTimeDays}
                      onChange={(e) => setLeadTimeDays(Math.max(1, parseInt(e.target.value, 10) || 15))}
                      className="w-16 px-2 py-1 text-xs font-mono font-bold text-center rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {t('b4a.daysOfSupply')}</span>
                    <div className="text-2xl font-black font-mono text-slate-900">
                      {stockHealthMetrics.daysOfSupply > 900 ? '∞' : `${stockHealthMetrics.daysOfSupply} dias`}
                    </div>
                    <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${stockHealthMetrics.coverageBadgeColor}`}>
                      {stockHealthMetrics.coverageStatus}
                    </span>
                  </div>

                  <div className="bg-amber-50/50 p-3.5 rounded-xl border border-amber-200 space-y-1">
                    <span className="text-[10px] font-bold text-amber-800 uppercase tracking-wider block">
                      {t('b4a.orderPointRop')}</span>
                    <div className="text-2xl font-black font-mono text-amber-900">
                      {stockHealthMetrics.reorderPoint} <span className="text-xs font-normal text-amber-700">{summaryMetrics.unitM}</span>
                    </div>
                    <span className="text-[10px] text-amber-700 block">{t('b4a.orderAtQtyHint')}</span>
                  </div>

                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {t('b4a.safetyStockSs')}</span>
                    <div className="text-2xl font-black font-mono text-slate-800">
                      {stockHealthMetrics.safetyStock} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 block">{t('b4a.bufferAgainstSpikes')}</span>
                  </div>

                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      {t('b4a.recommendedMaxStock')}</span>
                    <div className="text-2xl font-black font-mono text-slate-800">
                      {stockHealthMetrics.maxStock} <span className="text-xs font-normal text-slate-500">{summaryMetrics.unitM}</span>
                    </div>
                    <span className="text-[10px] text-slate-500 block">{t('b4a.ceilingCapitalHint')}</span>
                  </div>
                </div>

                {stockHealthMetrics.itemForecast && (
                  <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <Sparkles className="w-5 h-5 text-purple-600 shrink-0" />
                      <div>
                        <span className="font-bold text-purple-900 block">
                          {t('b4a.abcXyzCalculated')} {stockHealthMetrics.itemForecast.abcXyzMatrix}
                        </span>
                        <span className="text-purple-700 text-[11px]">
                          CV: {stockHealthMetrics.itemForecast.cv.toFixed(2)} ({stockHealthMetrics.itemForecast.trend})
                        </span>
                      </div>
                    </div>
                    <span className="font-mono font-bold px-3 py-1 bg-purple-600 text-white rounded-lg self-start sm:self-auto">
                      {t('b4a.statusColon')} {stockHealthMetrics.itemForecast.status}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ABA 5: COMPARATIVO MULTI-PART NUMBER */}
          {activeSubTab === 'COMPARE' && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                    <span className="text-xs font-bold text-amber-900 uppercase block mb-1">{t('b4a.primaryPn1')}</span>
                    <span className="font-mono font-black text-sm text-slate-900">{selectedPartNumber}</span>
                  </div>

                  <div className="relative">
                    <label className="block text-xs font-bold text-indigo-900 uppercase tracking-wide mb-1">
                      {t('b4a.select2ndPnCompare')}</label>
                    <input
                      type="text"
                      value={searchTerm2}
                      onChange={(e) => {
                        setSearchTerm2(e.target.value);
                        setIsAutocompleteOpen2(true);
                      }}
                      onFocus={() => setIsAutocompleteOpen2(true)}
                      placeholder={t('b4a.enterSecondPn')}
                      className="w-full px-3 py-2 text-xs font-mono font-bold rounded-xl border border-indigo-300 bg-indigo-50/30 focus:bg-white"
                    />
                    {isAutocompleteOpen2 && filteredCatalogOptions2.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-48 overflow-y-auto divide-y divide-slate-100">
                        {filteredCatalogOptions2.map((opt) => (
                          <button
                            key={opt.pn}
                            type="button"
                            onClick={() => handleSelectPartNumber2(opt.pn)}
                            className="w-full px-3 py-1.5 text-left text-xs hover:bg-indigo-50 font-mono font-bold cursor-pointer"
                          >
                            {opt.pn} - {opt.description}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {selectedPartNumber2 && multiPartComparisonData.length > 0 && (
                  <div className="h-72 w-full pt-4">
                    <h5 className="text-xs font-bold text-slate-700 uppercase mb-2">
                      {t('b4a.monthlyCompColon')} {selectedPartNumber} {t('b4a.parOrangeVs')} {selectedPartNumber2} {t('b4a.parPurple')}</h5>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={multiPartComparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 25 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                        <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', color: '#fff', borderRadius: '12px', fontSize: '12px' }} />
                        <Bar dataKey="pn1Qty" name={selectedPartNumber} fill="#f59e0b" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="pn2Qty" name={selectedPartNumber2} fill="#6366f1" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
