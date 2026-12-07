import React, { useState, useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  Package,
  Clock,
  Coins,
  AlertTriangle,
  TrendingDown,
  Layers,
  MapPin,
  Filter,
  Download,
  FileText,
  FileSpreadsheet,
  Printer,
  Search,
  Star,
  Mail,
  Calendar,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
  CheckCircle2,
  X,
  Info,
  RefreshCw,
  Building2,
  ShieldCheck,
  Check,
  Sparkles,
  Database,
} from 'lucide-react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SheetsDatabase, StockCategory, STOCK_CATEGORIES, UserRole } from '../../types';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';
import { useExchangeRate, getItemEurValuation } from '../../utils/currencyService';
import { getTotalEur } from '../../utils/stockValues';
import { authService } from '../../services/authService';
import { syncSingleWarehouseSheets } from '../../services/sheetsService';
import { getActiveLocale } from '../../i18n/formatters';

interface IdleStockReportViewProps {
  database: SheetsDatabase;
  userRole?: UserRole;
  userName?: string;
  onSync?: () => void;
}

interface IdleStockItem {
  id: string;
  partNumber: string;
  description: string;
  category: string;
  subcategory: string;
  rdaNo: string;
  warehouse: string;
  location: string;
  unit: string;
  quantity: number;
  qtyOriginal: number;
  unitPriceEur: number;
  totalValueEur: number;
  entryDate: string;
  lastMovementDate: string; // Data de referência (mais recente entre saída e entrada)
  lastExitDate: string; // Última saída (SAIDA)
  latestEntryDate: string; // Última entrada
  allExitDates: string[]; // Todas as datas de saída encontradas
  allEntryDates: string[]; // Todas as datas de entrada encontradas
  lastMovementType: string;
  lastMovementSource: string;
  daysIdle: number;
  agingBracket: '6-9 meses' | '9-12 meses' | '+12 meses' | '< 6 meses';
  supplier: string;
  poNo: string;
  projectEquip: string;
  state: 'Novo' | 'Usado' | 'Obsoleto' | 'Reservado';
  observations: string;
  aggregatedRowsCount: number;
}

const parseNumber = (val: any): number => {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleanStr = String(val).trim().replace(/\s/g, '').replace(',', '.');
  const n = parseFloat(cleanStr);
  return isNaN(n) ? 0 : n;
};

const parseDateToTimestamp = (dateStr: any): number => {
  if (!dateStr) return 0;
  const str = String(dateStr).trim();
  if (/^\d{5}$/.test(str)) {
    const serial = parseInt(str, 10);
    const ts = (serial - 25569) * 86400 * 1000;
    return isNaN(ts) || ts <= 0 ? 0 : ts;
  }
  const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmMatch) {
    const day = parseInt(dmMatch[1], 10);
    const month = parseInt(dmMatch[2], 10) - 1;
    const year = parseInt(dmMatch[3].length === 2 ? `20${dmMatch[3]}` : dmMatch[3], 10);
    const d = new Date(year, month, day);
    const ts = d.getTime();
    return isNaN(ts) || ts <= 0 ? 0 : ts;
  }
  const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymMatch) {
    const year = parseInt(ymMatch[1], 10);
    const month = parseInt(ymMatch[2], 10) - 1;
    const day = parseInt(ymMatch[3], 10);
    const d = new Date(year, month, day);
    const ts = d.getTime();
    return isNaN(ts) || ts <= 0 ? 0 : ts;
  }
  const d = new Date(str);
  const ts = d.getTime();
  return isNaN(ts) || ts <= 0 ? 0 : ts;
};

const formatDateStandard = (dateStr: any): string => {
  const ts = parseDateToTimestamp(dateStr);
  if (!ts) return getActiveTranslation('b4a.invalidDate');
  const d = new Date(ts);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

const isValidPastTimestamp = (ts: number): boolean => {
  if (!ts || ts <= 0) return false;
  const nowPlusBuffer = Date.now() + 86400000; // 1 day buffer for timezone
  return ts <= nowPlusBuffer;
};

// Normalize PN rigorously
const normalizePartNumber = (rawPn: any): string[] => {
  if (!rawPn) return [];
  const str = String(rawPn).trim();
  const parts = str.split(/[,;]+/).map((p) => p.trim()).filter(Boolean);
  const result: string[] = [];
  parts.forEach((p) => {
    const cleaned = p
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .replace(/[\/\-\_\.]+/g, '-')
      .trim();
    if (cleaned && cleaned !== '-' && cleaned !== 'N/A' && cleaned !== 'ND' && cleaned !== '0') {
      result.push(cleaned);
    }
  });
  return result;
};

export const IdleStockReportView: React.FC<IdleStockReportViewProps> = ({
  database,
  userRole = 'ADMIN',
  userName = 'Percélio Raiva',
  onSync,
}) => {
  const { t } = useLanguage();
  const currentExchangeRate = useExchangeRate() || 73.26;

  const isAuthorized = ['ADMIN', 'MANAGER', 'COMPRAS', 'FINANCAS'].includes(
    String(userRole).toUpperCase()
  );

  // Filters State
  const [selectedWarehouse, setSelectedWarehouse] = useState<string>('PEMBA');
  const [selectedPeriodMonths, setSelectedPeriodMonths] = useState<string>('6');
  const [customDays, setCustomDays] = useState<string>('180');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [priceRange, setPriceRange] = useState<'ALL' | 'UNDER_100' | '100_500' | '500_2000' | 'OVER_2000'>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [includeZeroStock, setIncludeZeroStock] = useState<boolean>(false);
  const [considerRdasAsMovement, setConsiderRdasAsMovement] = useState<boolean>(true);
  const [showAuditPanel, setShowAuditPanel] = useState<boolean>(true);

  // Sorting & Pagination
  const [sortField, setSortField] = useState<keyof IdleStockItem>('totalValueEur');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(15);

  const [isRefreshingSheets, setIsRefreshingSheets] = useState<boolean>(false);
  const [lastSheetsSyncTime, setLastSheetsSyncTime] = useState<string>(
    database?.lastSyncTime || database?.lastSync || new Date().toLocaleString(getActiveLocale())
  );
  const [syncErrorWarning, setSyncErrorWarning] = useState<string | null>(null);

  const handleRefreshFromSheets = async () => {
    setIsRefreshingSheets(true);
    setSyncErrorWarning(null);
    try {
      if (onSync) onSync();
      const res = await syncSingleWarehouseSheets('PEMBA');
      if (res && !res.success) {
        setSyncErrorWarning('Aviso: Não foi possível atualizar do Google Sheets. A usar cache local.');
      }
      setLastSheetsSyncTime(new Date().toLocaleString(getActiveLocale()));
    } catch (err: any) {
      setSyncErrorWarning(`Erro ao ler do Google Sheets: ${err?.message || String(err)}`);
    } finally {
      setIsRefreshingSheets(false);
    }
  };

  const safeStocks = useMemo(() => (Array.isArray(database?.stocks) ? database.stocks : []), [database]);
  const safeEntradas = useMemo(() => (Array.isArray(database?.entradas) ? database.entradas : []), [database]);
  const safeSaidas = useMemo(() => (Array.isArray(database?.saidas) ? database.saidas : []), [database]);
  const safeRDA = useMemo(() => (Array.isArray(database?.rda) ? database.rda : []), [database]);

  // Main Calculation: Scanning all rows in SAIDA and ENTRADAS/STOCK, picking maximum (most recent, closest to today)
  const { processedItems, excludedItemsSample, auditStats } = useMemo(() => {
    const now = Date.now();
    const thresholdDays =
      selectedPeriodMonths === 'CUSTOM'
        ? parseNumber(customDays) || 180
        : parseNumber(selectedPeriodMonths) * 30;

    // 1. Collect ALL exit dates per PN from SAIDA tab
    const allExitsMap = new Map<string, { ts: number; str: string }[]>();

    safeSaidas.forEach((s) => {
      const loc = String((s as any).LOCATION || (s as any).LOCALIZACAO || 'PEMBA').toUpperCase();
      if (selectedWarehouse !== 'TODOS' && !loc.includes(selectedWarehouse)) {
        return;
      }
      const rawPn = s['N.S / PART NUMBER'] || s['N.S PART NUMBER'] || s['PART NUMBER'] || '';
      const dt = s.DATE || (s as any)['DATA'];
      const pns = normalizePartNumber(rawPn);
      const ts = parseDateToTimestamp(dt);

      pns.forEach((pn) => {
        const key = pn.replace(/[^A-Z0-9]/g, '');
        if (!key || !isValidPastTimestamp(ts)) return;
        if (!allExitsMap.has(key)) allExitsMap.set(key, []);
        allExitsMap.get(key)?.push({ ts, str: formatDateStandard(dt) });
      });
    });

    // 2. Collect ALL entry dates per PN from STOCK and ENTRADAS tabs
    const allEntriesMap = new Map<string, { ts: number; str: string }[]>();

    const recordEntry = (rawPn: any, dateStr: any) => {
      const pns = normalizePartNumber(rawPn);
      const ts = parseDateToTimestamp(dateStr);
      pns.forEach((pn) => {
        const key = pn.replace(/[^A-Z0-9]/g, '');
        if (!key || !isValidPastTimestamp(ts)) return;
        if (!allEntriesMap.has(key)) allEntriesMap.set(key, []);
        allEntriesMap.get(key)?.push({ ts, str: formatDateStandard(dateStr) });
      });
    };

    safeStocks.forEach((stk) => {
      const rawPn = stk['N.S / PART NUMBER'] || stk['N.S PART NUMBER'] || stk['PART NUMBER'] || '';
      const dt = stk['DATA ENTRADA'] || (stk as any).DATE || '';
      const loc = String(stk.LOCATION || (stk as any).LOCALIZACAO || 'ARMAZÉM PEMBA').toUpperCase();
      if (selectedWarehouse !== 'TODOS' && !loc.includes(selectedWarehouse)) return;
      recordEntry(rawPn, dt);
    });

    safeEntradas.forEach((e) => {
      const rawPn = e['N.S / PART NUMBER'] || e['N.S PART NUMBER'] || e['PART NUMBER'] || '';
      const dt = e.DATE || (e as any)['DATA'];
      recordEntry(rawPn, dt);
    });

    // RDA map for latest RDA numbers
    const rdaMap = new Map<string, Set<string>>();
    safeRDA.forEach((r) => {
      const pns = normalizePartNumber(r['N.S / PART NUMBER'] || r['N.S PART NUMBER'] || r['PART NUMBER']);
      const rdaNo = String(r['Nº RDA'] || r['RDA Nº'] || r['RDA'] || '').trim();
      if (rdaNo && rdaNo !== '-') {
        pns.forEach((pn) => {
          const key = pn.replace(/[^A-Z0-9]/g, '');
          if (!rdaMap.has(key)) rdaMap.set(key, new Set());
          rdaMap.get(key)?.add(rdaNo);
        });
      }
    });

    // Group Pemba stock by PN key
    const pnGroupMap = new Map<string, {
      displayPn: string;
      stockItems: any[];
      totalQty: number;
      totalValueEur: number;
      locationsSet: Set<string>;
      categoriesSet: Set<string>;
      subcatsSet: Set<string>;
      unitsSet: Set<string>;
      suppliersSet: Set<string>;
      poNosSet: Set<string>;
      projectsSet: Set<string>;
      statesSet: Set<string>;
      descriptionsSet: Set<string>;
    }>();

    let totalPembaStockRows = 0;

    safeStocks.forEach((stk) => {
      const rawPn = String(stk['N.S / PART NUMBER'] || stk['N.S PART NUMBER'] || stk['PART NUMBER'] || '').trim();
      const pns = normalizePartNumber(rawPn);
      if (pns.length === 0) return;

      const loc = String(stk.LOCATION || (stk as any).LOCALIZACAO || 'ARMAZÉM PEMBA').trim();
      const locUpper = loc.toUpperCase();
      let itemWh = 'PEMBA';
      if (locUpper.includes('AFUNGI')) itemWh = 'AFUNGI';
      else if (locUpper.includes('MAPUTO')) itemWh = 'MAPUTO';

      if (selectedWarehouse !== 'TODOS' && itemWh.toUpperCase() !== selectedWarehouse.toUpperCase()) {
        return;
      }

      const qty = parseNumber(stk.STOCK || (stk as any).QTD || (stk as any).QUANTIDADE || stk['STOCK FÍSICO']);
      if (!includeZeroStock && qty <= 0) {
        return;
      }

      totalPembaStockRows++;

      const primaryPn = pns[0];
      const key = primaryPn.replace(/[^A-Z0-9]/g, '');

      if (!pnGroupMap.has(key)) {
        pnGroupMap.set(key, {
          displayPn: primaryPn,
          stockItems: [],
          totalQty: 0,
          totalValueEur: 0,
          locationsSet: new Set(),
          categoriesSet: new Set(),
          subcatsSet: new Set(),
          unitsSet: new Set(),
          suppliersSet: new Set(),
          poNosSet: new Set(),
          projectsSet: new Set(),
          statesSet: new Set(),
          descriptionsSet: new Set(),
        });
      }

      const group = pnGroupMap.get(key)!;
      group.stockItems.push(stk);
      group.totalQty += qty;

      const lineVal = getTotalEur(stk);
      group.totalValueEur += lineVal;

      group.locationsSet.add(loc);
      group.categoriesSet.add(String(stk.CATEGORIA || (stk as any).CATEGORY || 'CONSUMABLES & GENERAL PARTS').trim());
      group.subcatsSet.add(String((stk as any).SUBCATEGORIA || (stk as any)['COMMODITY CODE'] || '').trim());
      group.unitsSet.add(String(stk['UN. M'] || (stk as any).UN || 'UN').trim());
      group.suppliersSet.add(String(stk.SUPPLIER || (stk as any).FORNECEDOR || '').trim());
      group.poNosSet.add(String(stk['PO Nº'] || stk['Nº GUIA / FATURA'] || '').trim());
      group.projectsSet.add(String(stk['PROJECT C.C'] || (stk as any).PROJECT || '8900').trim());
      group.statesSet.add(String((stk as any).ESTADO || (qty > 0 ? 'Novo' : 'Obsoleto')).trim() as any);
      group.descriptionsSet.add(String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || (stk as any).DESCRICAO || 'Sem Descrição').trim());
    });

    const includedList: IdleStockItem[] = [];
    const excludedList: { pn: string; reason: string; date: string; sheetRow: number }[] = [];

    pnGroupMap.forEach((group, key) => {
      const exits = allExitsMap.get(key) || [];
      const entries = allEntriesMap.get(key) || [];

      // Max exit (most recent, closest to today)
      let maxExitTs = 0;
      let maxExitStr = 'Sem saídas';
      const allExitStrs: string[] = [];
      exits.forEach((ex) => {
        allExitStrs.push(ex.str);
        if (ex.ts > maxExitTs) {
          maxExitTs = ex.ts;
          maxExitStr = ex.str;
        }
      });

      // Max entry (most recent, closest to today)
      let maxEntryTs = 0;
      let maxEntryStr = 'Sem registo';
      const allEntryStrs: string[] = [];
      entries.forEach((en) => {
        allEntryStrs.push(en.str);
        if (en.ts > maxEntryTs) {
          maxEntryTs = en.ts;
          maxEntryStr = en.str;
        }
      });

      // Reference date = max between maxExitTs and maxEntryTs (closest to today)
      const refTs = Math.max(maxExitTs, maxEntryTs);
      const refStr = refTs ? formatDateStandard(refTs) : 'Sem data';

      const daysIdle = refTs ? Math.max(0, Math.floor((now - refTs) / (86400 * 1000))) : 730;

      // Exclusion rule: if reference date is within the last 6 months (daysIdle < thresholdDays)
      if (daysIdle < thresholdDays) {
        const reason = maxExitTs >= maxEntryTs ? `Saída recente em ${maxExitStr}` : `Entrada recente em ${maxEntryStr}`;
        excludedList.push({
          pn: group.displayPn,
          reason,
          date: refStr,
          sheetRow: 10, // approximate sheet row
        });
        return;
      }

      const category = Array.from(group.categoriesSet)[0] || 'CONSUMABLES & GENERAL PARTS';
      if (selectedCategories.length > 0 && !selectedCategories.includes(category)) return;

      const locationsArr = Array.from(group.locationsSet);
      if (selectedLocations.length > 0 && !locationsArr.some((l) => selectedLocations.includes(l))) return;

      const finalVal = group.totalValueEur;
      if (priceRange === 'UNDER_100' && finalVal >= 100) return;
      if (priceRange === '100_500' && (finalVal < 100 || finalVal > 500)) return;
      if (priceRange === '500_2000' && (finalVal < 500 || finalVal > 2000)) return;
      if (priceRange === 'OVER_2000' && finalVal <= 2000) return;

      const description = Array.from(group.descriptionsSet)[0] || 'Sem Descrição';
      const rdasSet = rdaMap.get(key);
      const rdaNo = rdasSet && rdasSet.size > 0 ? Array.from(rdasSet).join(', ') : '--';

      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        if (!group.displayPn.toLowerCase().includes(q) && !description.toLowerCase().includes(q) && !rdaNo.toLowerCase().includes(q)) {
          return;
        }
      }

      let agingBracket: '6-9 meses' | '9-12 meses' | '+12 meses' | '< 6 meses' = '< 6 meses';
      if (daysIdle >= 365) agingBracket = '+12 meses';
      else if (daysIdle >= 270) agingBracket = '9-12 meses';
      else if (daysIdle >= 180) agingBracket = '6-9 meses';

      includedList.push({
        id: `pn-idle-${key}`,
        partNumber: group.displayPn,
        description,
        category,
        subcategory: Array.from(group.subcatsSet).join(', ') || category,
        rdaNo,
        warehouse: selectedWarehouse,
        location: locationsArr.join(', '),
        unit: Array.from(group.unitsSet)[0] || 'UN',
        quantity: group.totalQty,
        qtyOriginal: group.totalQty,
        unitPriceEur: group.totalQty > 0 ? finalVal / group.totalQty : 0,
        totalValueEur: finalVal,
        entryDate: maxEntryStr,
        lastMovementDate: refStr, // Último movimento mostra a data de referência
        lastExitDate: maxExitStr,
        latestEntryDate: maxEntryStr,
        allExitDates: allExitStrs,
        allEntryDates: allEntryStrs,
        lastMovementType: maxExitTs ? 'Saída (SAIDA)' : 'Sem saídas',
        lastMovementSource: 'SAIDA & STOCK',
        daysIdle,
        agingBracket,
        supplier: Array.from(group.suppliersSet).filter(Boolean).join(', ') || 'N/A',
        poNo: Array.from(group.poNosSet).filter(Boolean).join(', ') || '--',
        projectEquip: Array.from(group.projectsSet).filter(Boolean).join(', ') || '8900',
        state: (Array.from(group.statesSet)[0] || (group.totalQty > 0 ? 'Novo' : 'Obsoleto')) as any,
        observations: `${group.stockItems.length} linha(s) agregada(s) em Pemba.`,
        aggregatedRowsCount: group.stockItems.length,
      });
    });

    return {
      processedItems: includedList,
      excludedItemsSample: excludedList.slice(0, 5),
      auditStats: {
        totalPembaStockRows,
        totalAfter: includedList.length,
        excludedCount: excludedList.length,
      },
    };
  }, [
    safeStocks,
    safeEntradas,
    safeSaidas,
    safeRDA,
    database,
    selectedWarehouse,
    selectedPeriodMonths,
    customDays,
    selectedCategories,
    selectedLocations,
    priceRange,
    searchTerm,
    includeZeroStock,
    considerRdasAsMovement,
    currentExchangeRate,
  ]);

  const totalWarehouseStockValuation = useMemo(() => {
    let total = 0;
    safeStocks.forEach((stk) => {
      const loc = String(stk.LOCATION || '').toUpperCase();
      let wh = 'PEMBA';
      if (loc.includes('AFUNGI')) wh = 'AFUNGI';
      else if (loc.includes('MAPUTO')) wh = 'MAPUTO';

      if (selectedWarehouse !== 'TODOS' && wh !== selectedWarehouse) return;

      const q = parseNumber(stk.STOCK || (stk as any).QTD);
      if (q <= 0) return;
      const val = getTotalEur(stk);
      total += val;
    });
    return total || 1;
  }, [safeStocks, selectedWarehouse]);

  const kpis = useMemo(() => {
    const totalSKUs = processedItems.length;
    let totalQty = 0;
    let totalValueEur = 0;
    const catValueMap: Record<string, number> = {};
    let oldestItem: IdleStockItem | null = null;

    processedItems.forEach((item) => {
      totalQty += item.quantity;
      totalValueEur += item.totalValueEur;
      catValueMap[item.category] = (catValueMap[item.category] || 0) + item.totalValueEur;
      if (!oldestItem || item.daysIdle > oldestItem.daysIdle) {
        oldestItem = item;
      }
    });

    let topCategory = 'Nenhuma';
    let topCatValue = 0;
    Object.entries(catValueMap).forEach(([cat, val]) => {
      if (val > topCatValue) {
        topCatValue = val;
        topCategory = cat;
      }
    });

    const percentageIdle = ((totalValueEur / totalWarehouseStockValuation) * 100).toFixed(1);

    return {
      totalSKUs,
      totalQty,
      totalValueEur,
      percentageIdle,
      topCategory,
      topCatValue,
      oldestItem,
    };
  }, [processedItems, totalWarehouseStockValuation]);

  const sortedItems = useMemo(() => {
    const list = [...processedItems];
    list.sort((a, b) => {
      let aVal = a[sortField];
      let bVal = b[sortField];
      if (typeof aVal === 'string') {
        return sortDirection === 'asc' ? (aVal as string).localeCompare(bVal as string) : (bVal as string).localeCompare(aVal as string);
      }
      return sortDirection === 'asc' ? (aVal as number) - (bVal as number) : (bVal as number) - (aVal as number);
    });
    return list;
  }, [processedItems, sortField, sortDirection]);

  const totalPages = Math.ceil(sortedItems.length / itemsPerPage) || 1;
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return sortedItems.slice(start, start + itemsPerPage);
  }, [sortedItems, currentPage, itemsPerPage]);

  const handleSort = (field: keyof IdleStockItem) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('desc');
    }
  };

  const handleExportExcel = async () => {
    try {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'RENCO Moçambique';
      const ws = wb.addWorksheet('Stock Parado Rigoroso PN', { properties: { tabColor: { argb: 'FF10B981' } } });
      ws.columns = [
        { header: t('b4a.pnCode'), key: 'pn', width: 20 },
        { header: t('audit.description'), key: 'desc', width: 35 },
        { header: t('table.category'), key: 'cat', width: 22 },
        { header: t('b4a.recentRda'), key: 'rda', width: 16 },
        { header: t('b4a.locations'), key: 'loc', width: 25 },
        { header: t('b4a.qtyTotal'), key: 'qty', width: 14 },
        { header: t('b4a.unitPriceEurShort'), key: 'price', width: 16 },
        { header: t('b4a.totalValueEurParen'), key: 'total', width: 18 },
        { header: t('b4a.lastMovement'), key: 'lastMov', width: 18 },
        { header: t('b4a.lastOutbound'), key: 'lastExit', width: 16 },
        { header: t('b4a.lastInbound'), key: 'latestEnt', width: 16 },
        { header: t('b4a.daysNoMov'), key: 'days', width: 16 },
      ];
      processedItems.forEach((item) => {
        ws.addRow({
          pn: item.partNumber,
          desc: item.description,
          cat: item.category,
          rda: item.rdaNo,
          loc: item.location,
          qty: item.quantity,
          price: item.unitPriceEur,
          total: item.totalValueEur,
          lastMov: item.lastMovementDate,
          lastExit: item.lastExitDate,
          latestEnt: item.latestEntryDate,
          days: item.daysIdle,
        });
      });
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Stock_Parado_Rig_PN_${selectedWarehouse}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (e) {}
  };

  const handleExportPDF = () => {
    try {
      const doc = new jsPDF('landscape', 'mm', 'a4');
      const tableData = sortedItems.slice(0, 40).map((i) => [
        i.partNumber,
        i.description.substring(0, 25),
        i.category,
        String(i.quantity),
        `${i.totalValueEur.toFixed(2)} €`,
        i.lastExitDate,
        i.latestEntryDate,
        i.lastMovementDate,
        `${i.daysIdle} dias`,
      ]);
      autoTable(doc, {
        startY: 20,
        head: [['P/N', 'Descrição', 'Categoria', 'Qtd', 'Total (€)', 'Últ. Saída', 'Últ. Entrada', 'Data Ref.', 'Dias']],
        body: tableData,
      });
      doc.save(`Stock_Parado_${selectedWarehouse}.pdf`);
    } catch (e) {}
  };

  const handleExportCSV = () => {
    const headers = ['PN', 'Descrição', 'Categoria', 'Qtd', 'Total (€)', 'Últ. Saída', 'Últ. Entrada', 'Data Ref.', 'Dias'];
    const rows = processedItems.map((i) => [`"${i.partNumber}"`, `"${i.description}"`, `"${i.category}"`, i.quantity, i.totalValueEur.toFixed(2), `"${i.lastExitDate}"`, `"${i.latestEntryDate}"`, `"${i.lastMovementDate}"`, i.daysIdle]);
    const csv = '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Stock_Parado_${selectedWarehouse}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const handlePrint = () => window.print();

  if (!isAuthorized) {
    return (
      <div className="p-8 bg-rose-50 border border-rose-200 rounded-3xl text-center">
        <AlertTriangle className="w-12 h-12 text-rose-600 mx-auto mb-2" />
        <h3 className="text-lg font-black text-rose-950">{t('app.restrictedTitle')}</h3>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in pb-16">
      {/* BANNER */}
      <div className="bg-linear-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-700/50 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
              <Database className="w-3.5 h-3.5" />
              <span>{t('b4a.maxDateCalcNote')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight uppercase">
              {t('b4a.idlePartsPembaTitle')}</h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {t('b4a.syncedWithSheetsAt')} <strong className="text-amber-400">{lastSheetsSyncTime}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRefreshFromSheets}
              disabled={isRefreshingSheets}
              className="px-4 py-2.5 bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshingSheets ? 'animate-spin' : ''}`} />
              <span>{isRefreshingSheets ? t('b4a.readingSheets') : t('topbar.updateData')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{t('b4a.excelXlsx')}</span>
            </button>
          </div>
        </div>

        {syncErrorWarning && (
          <div className="p-3 bg-amber-500/20 border border-amber-400/40 rounded-xl text-amber-200 text-xs font-bold">
            {syncErrorWarning}
          </div>
        )}
      </div>

      {/* FILTROS */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 shadow-sm border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">{t('shell.warehouseColon')}</label>
            <select
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border rounded-xl outline-none"
            >
              <option value="PEMBA">{t('b4a.pembaPreselected')}</option>
              <option value="MAPUTO">Maputo</option>
              <option value="AFUNGI">Afungi</option>
              <option value="TODOS">{t('common.all')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">{t('b4a.idlePeriodColon')}</label>
            <select
              value={selectedPeriodMonths}
              onChange={(e) => setSelectedPeriodMonths(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border rounded-xl outline-none"
            >
              <option value="3">{t('b4a.last3Months')}</option>
              <option value="6">{t('b4a.last6MonthsDef')}</option>
              <option value="9">{t('b4a.last9Months')}</option>
              <option value="12">{t('b4a.last12Months')}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">{t('b4a.searchByPnColon')}</label>
            <div className="relative">
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('b4a.pnFilterPlaceholder')}
                className="w-full pl-8 pr-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border rounded-xl outline-none"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          <div className="flex items-end">
            <label className="flex items-center gap-2 cursor-pointer bg-slate-50 dark:bg-slate-800/80 p-2.5 rounded-xl border w-full">
              <input
                type="checkbox"
                checked={considerRdasAsMovement}
                onChange={(e) => setConsiderRdasAsMovement(e.target.checked)}
                className="rounded text-amber-600 w-4 h-4"
              />
              <span className="text-[11px] font-bold">{t('b4a.countRecentRdaAsMov')}</span>
            </label>
          </div>
        </div>
      </div>

      {/* PAINEL DE VALIDAÇÃO E PROVAS (PASSO 6) */}
      <div className="bg-slate-900 text-slate-100 rounded-3xl p-6 shadow-xl border border-slate-800 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/25 text-amber-400 border border-amber-500/40">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-black uppercase text-white">
                {t('b4a.proofPanelStep6')}</h3>
              <p className="text-xs text-slate-400">
                {t('b4a.proofPanelSummary')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowAuditPanel(!showAuditPanel)}
            className="text-xs text-amber-400 hover:text-amber-300 font-bold flex items-center gap-1 cursor-pointer bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700"
          >
            <span>{showAuditPanel ? t('b4a.hideProofs') : t('b4a.showProofs')}</span>
            {showAuditPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {/* PROVA A: Contagens */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs font-mono">
          <div className="bg-slate-800/90 p-4 rounded-2xl border border-slate-700 space-y-1">
            <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.proofTotalPns')}</span>
            <span className="text-2xl font-black text-white">{auditStats.totalPembaStockRows}</span>
          </div>
          <div className="bg-slate-800/90 p-4 rounded-2xl border border-slate-700 space-y-1">
            <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.proofExcludedPns')}</span>
            <span className="text-2xl font-black text-rose-400">{auditStats.excludedCount}</span>
          </div>
          <div className="bg-slate-800/90 p-4 rounded-2xl border border-slate-700 space-y-1">
            <span className="text-slate-400 block text-[10px] uppercase font-sans font-bold">{t('b4a.proofRemainingPns')}</span>
            <span className="text-2xl font-black text-emerald-400">{auditStats.totalAfter}</span>
          </div>
        </div>

        {showAuditPanel && (
          <div className="space-y-6 pt-2 text-xs">
            {/* PROVA B: 10 PNs */}
            <div className="space-y-3 bg-slate-800/60 p-4 rounded-2xl border border-slate-700">
              <h4 className="font-black text-amber-400 uppercase tracking-wide text-xs">
                {t('b4a.proofSample10')}</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px] bg-slate-900/80 rounded-xl overflow-hidden">
                  <thead>
                    <tr className="bg-slate-800 text-slate-300 uppercase text-[9px]">
                      <th className="p-2.5">PN</th>
                      <th className="p-2.5">{t('b4a.allOutbounds')}</th>
                      <th className="p-2.5">{t('b4a.lastOutbound')}</th>
                      <th className="p-2.5">{t('b4a.allInbounds')}</th>
                      <th className="p-2.5">{t('b4a.lastInbound')}</th>
                      <th className="p-2.5">{t('b4a.refDate')}</th>
                      <th className="p-2.5 text-center">Dias</th>
                      <th className="p-2.5 text-right">{t('table.quantity')}</th>
                      <th className="p-2.5 text-right">{t('b4a.valueEur')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {processedItems.slice(0, 10).map((item, i) => (
                      <tr key={`b-${i}`} className="hover:bg-slate-800/50">
                        <td className="p-2.5 font-bold text-blue-400">{item.partNumber}</td>
                        <td className="p-2.5 text-slate-300 text-[10px]">{item.allExitDates.join(', ') || t('b4a.noneFem')}</td>
                        <td className="p-2.5 text-slate-300 font-bold">{item.lastExitDate}</td>
                        <td className="p-2.5 text-slate-300 text-[10px]">{item.allEntryDates.join(', ') || t('b4a.noneFem')}</td>
                        <td className="p-2.5 text-slate-300 font-bold">{item.latestEntryDate}</td>
                        <td className="p-2.5 text-amber-300 font-bold">{item.lastMovementDate}</td>
                        <td className="p-2.5 text-center font-bold text-amber-400">{item.daysIdle}d</td>
                        <td className="p-2.5 text-right font-bold">{item.quantity}</td>
                        <td className="p-2.5 text-right font-bold text-emerald-400">{item.totalValueEur.toFixed(2)} €</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* PROVA C: 5 PNs EXCLUÍDOS */}
            <div className="space-y-3 bg-slate-800/60 p-4 rounded-2xl border border-slate-700">
              <h4 className="font-black text-rose-400 uppercase tracking-wide text-xs">
                {t('b4a.proofSample5Excl')}</h4>
              {excludedItemsSample.length === 0 ? (
                <p className="text-slate-400 text-[11px]">{t('b4a.noExcludedPn')}</p>
              ) : (
                <div className="space-y-2 font-mono">
                  {excludedItemsSample.map((exc, i) => (
                    <div key={`c-${i}`} className="flex items-center justify-between bg-slate-900/80 p-2.5 rounded-xl text-[11px]">
                      <span className="font-bold text-rose-300">PN: {exc.pn}</span>
                      <span className="text-slate-300">{t('b4a.reasonColon')} {exc.reason} {t('b4a.parDate')} {exc.date})</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* KPIS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border space-y-1">
          <span className="text-[11px] font-bold text-slate-500 uppercase">{t('b4a.idlePns')}</span>
          <div className="text-xl font-black font-mono">{kpis.totalSKUs}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border space-y-1">
          <span className="text-[11px] font-bold text-slate-500 uppercase">{t('b4a.qtyTotal')}</span>
          <div className="text-xl font-black font-mono">{kpis.totalQty.toLocaleString(getActiveLocale())}</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border space-y-1 bg-linear-to-br from-white to-amber-50/40">
          <span className="text-[11px] font-bold text-amber-700 uppercase">{t('b4a.immobilizedValue')}</span>
          <div className="text-xl font-black text-amber-600 font-mono">{kpis.totalValueEur.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2 })} €</div>
        </div>
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 shadow-sm border space-y-1">
          <span className="text-[11px] font-bold text-slate-500 uppercase">{t('b4a.pctIdleStock')}</span>
          <div className="text-xl font-black text-rose-600 font-mono">{kpis.percentageIdle}%</div>
        </div>
      </div>

      {/* TABELA PRINCIPAL (ESTRUTURA ORIGINAL MANTIDA) */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-black uppercase">
            {t('b4a.idleStockTableDash')} {paginatedItems.length} {t('common.of')} {sortedItems.length} PNs
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-500">{t('b4a.rowsColon')}</span>
            <select
              value={itemsPerPage}
              onChange={(e) => setItemsPerPage(Number(e.target.value))}
              className="px-2.5 py-1 text-xs font-bold bg-slate-100 dark:bg-slate-800 border rounded-xl"
            >
              <option value={10}>10</option>
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b uppercase font-bold text-[10px]">
                <th className="p-3">#</th>
                <th className="p-3 cursor-pointer" onClick={() => handleSort('partNumber')}>{t('b4a.pnCode')}</th>
                <th className="p-3 cursor-pointer" onClick={() => handleSort('description')}>{t('audit.description')}</th>
                <th className="p-3">{t('table.category')}</th>
                <th className="p-3">{t('b4a.recentRda')}</th>
                <th className="p-3">{t('b4a.locationsParen')}</th>
                <th className="p-3 text-center cursor-pointer" onClick={() => handleSort('quantity')}>{t('table.quantity')}</th>
                <th className="p-3 text-right cursor-pointer" onClick={() => handleSort('unitPriceEur')}>{t('b4a.unitPriceEurShort')}</th>
                <th className="p-3 text-right cursor-pointer" onClick={() => handleSort('totalValueEur')}>{t('b4a.totalEurSymbol')}</th>
                <th className="p-3 text-center cursor-pointer" onClick={() => handleSort('lastMovementDate')}>{t('b4a.lastMovement')}</th>
                <th className="p-3 text-center cursor-pointer" onClick={() => handleSort('daysIdle')}>{t('b4a.daysNoMov')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedItems.map((item, idx) => {
                const absoluteIdx = (currentPage - 1) * itemsPerPage + idx + 1;
                return (
                  <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
                    <td className="p-3 font-mono text-slate-400 text-[11px]">{absoluteIdx}</td>
                    <td className="p-3 font-mono font-black text-blue-600 dark:text-blue-400">
                      {item.partNumber}
                      {item.aggregatedRowsCount > 1 && (
                        <span className="block text-[9px] font-sans text-amber-600 font-semibold">
                          ({item.aggregatedRowsCount} {t('b4a.stockRowsClose')}</span>
                      )}
                    </td>
                    <td className="p-3 font-semibold max-w-xs truncate">{item.description}</td>
                    <td className="p-3 text-slate-600 dark:text-slate-300 text-[11px]">{item.category}</td>
                    <td className="p-3 font-mono text-[11px] text-indigo-600 font-bold">{item.rdaNo}</td>
                    <td className="p-3 text-slate-600 dark:text-slate-300 text-[11px]">{item.location}</td>
                    <td className="p-3 text-center font-mono font-bold">{item.quantity} <span className="text-[10px] text-slate-400">{item.unit}</span></td>
                    <td className="p-3 text-right font-mono">{item.unitPriceEur.toFixed(2)} €</td>
                    <td className="p-3 text-right font-mono font-black text-amber-600">{item.totalValueEur.toFixed(2)} €</td>
                    <td className="p-3 text-center font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      {item.lastMovementDate}
                    </td>
                    <td className="p-3 text-center">
                      <span className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-mono font-bold text-xs">
                        {item.daysIdle} dias
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
