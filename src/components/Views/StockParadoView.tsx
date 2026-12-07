import { getActiveLocale } from '../../i18n/formatters';
import React, { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Layers,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  Warehouse,
  X,
} from 'lucide-react';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { SheetsDatabase, UserRole } from '../../types';
import {
  calcularStockParado,
  canUserViewEuroValues,
  STOCK_PARADO_ESTADO_LABELS,
  STOCK_PARADO_LIMITS,
  STOCK_PARADO_ORIGEM_LABELS,
  StockParadoEstado,
  StockParadoItem,
  StockParadoOrigem,
} from '../../utils/stockParado';
import { WarehouseId } from '../../utils/warehouseUtils';
import { useLanguage } from '../../i18n/LanguageContext';

interface StockParadoViewProps {
  database: SheetsDatabase;
  userRole?: UserRole;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  onSync?: () => void;
  isSyncing?: boolean;
}

type SortColumn =
  | 'armazem'
  | 'partNumber'
  | 'descricao'
  | 'categoria'
  | 'localizacao'
  | 'quantidade'
  | 'precoUnitarioEur'
  | 'valorTotalEur'
  | 'ultimaSaidaTs'
  | 'ultimaEntradaTs'
  | 'diasParados'
  | 'origem'
  | 'rdaDisplay'
  | 'estado';

type DayRangeFilter = 'TODAS' | '90_179' | '180_364' | '365_PLUS' | 'SEM_DATA';

function formatEur(val: number): string {
  return `${val.toLocaleString(getActiveLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function getEstadoBadgeClass(estado: StockParadoEstado): string {
  switch (estado) {
    case 'CRITICO':
      return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800';
    case 'PARADO':
      return 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800';
    case 'ATENCAO':
      return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
    case 'SEM_SAIDAS':
    default:
      return 'bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800';
  }
}

function getOrigemBadgeClass(origem: StockParadoOrigem): string {
  switch (origem) {
    case 'RDA':
      return 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300';
    case 'INVENTARIO':
      return 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300';
    case 'TRANSFERENCIA':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300';
    case 'AVULSA':
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

function getWarehouseBadgeClass(wh: WarehouseId): string {
  if (wh === 'AFUNGI') return 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300';
  if (wh === 'MAPUTO') return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
  return 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300';
}

export const StockParadoView: React.FC<StockParadoViewProps> = ({
  database,
  userRole = 'LEITOR',
  activeWarehouseContext = 'ALL',
  onSync,
  isSyncing = false,
}) => {
  const { t } = useLanguage();
  const canViewEuro = canUserViewEuroValues(userRole);

  // Filtros
  const [warehouseFilter, setWarehouseFilter] = useState<'ALL' | WarehouseId>(
    activeWarehouseContext || 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | StockParadoOrigem>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StockParadoEstado>('ALL');
  const [dayRangeFilter, setDayRangeFilter] = useState<DayRangeFilter>('TODAS');
  const [minEuroFilter, setMinEuroFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [includeRecentWithoutExit, setIncludeRecentWithoutExit] = useState<boolean>(false);

  // Ordenação (padrão: valorTotalEur desc, depois diasParados desc)
  const [sortColumn, setSortColumn] = useState<SortColumn>(
    canViewEuro ? 'valorTotalEur' : 'diasParados'
  );
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Paginação & Expansão
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  // Painel de Qualidade dos Dados (só leitura)
  const [qualityOpen, setQualityOpen] = useState<boolean>(false);
  const [activeQualityTab, setActiveQualityTab] = useState<
    'semPn' | 'entradasSemData' | 'saidasSemPn' | 'pnRepetidos'
  >('semPn');

  // Sincronizar filtro inicial de armazém se o contexto global mudar explicitamente
  useEffect(() => {
    setWarehouseFilter(activeWarehouseContext || 'ALL');
  }, [activeWarehouseContext]);

  // Se perder permissão € em runtime, garantir ordenação válida
  useEffect(() => {
    if (!canViewEuro && (sortColumn === 'valorTotalEur' || sortColumn === 'precoUnitarioEur')) {
      setSortColumn('diasParados');
      setSortDirection('desc');
    }
  }, [canViewEuro, sortColumn]);

  // Cálculo base usando Maps O(N) em utils/stockParado.ts
  const analysis = useMemo(
    () =>
      calcularStockParado(database, {
        includeRecentWithoutExit,
      }),
    [database, includeRecentWithoutExit]
  );

  // Categorias únicas para filtro
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    analysis.items.forEach((it) => {
      if (it.categoria) set.add(it.categoria);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [analysis.items]);

  // Aplicar filtros
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    const minEuro = canViewEuro && minEuroFilter.trim() !== '' ? Number(minEuroFilter) : null;

    return analysis.items.filter((item) => {
      if (warehouseFilter !== 'ALL' && item.armazem !== warehouseFilter) return false;
      if (categoryFilter !== 'ALL' && item.categoria !== categoryFilter) return false;
      if (originFilter !== 'ALL' && item.origem !== originFilter) return false;
      if (statusFilter !== 'ALL' && item.estado !== statusFilter) return false;

      if (dayRangeFilter !== 'TODAS') {
        if (dayRangeFilter === 'SEM_DATA') {
          if (item.diasParados !== null) return false;
        } else {
          if (item.diasParados === null) return false;
          if (
            dayRangeFilter === '90_179' &&
            (item.diasParados < STOCK_PARADO_LIMITS.ATENCAO_MIN ||
              item.diasParados >= STOCK_PARADO_LIMITS.PARADO_MIN)
          ) {
            return false;
          }
          if (
            dayRangeFilter === '180_364' &&
            (item.diasParados < STOCK_PARADO_LIMITS.PARADO_MIN ||
              item.diasParados >= STOCK_PARADO_LIMITS.CRITICO_MIN)
          ) {
            return false;
          }
          if (dayRangeFilter === '365_PLUS' && item.diasParados < STOCK_PARADO_LIMITS.CRITICO_MIN) {
            return false;
          }
        }
      }

      if (minEuro !== null && Number.isFinite(minEuro) && minEuro > 0) {
        if (item.valorTotalEur < minEuro) return false;
      }

      if (q) {
        const matchesPn = item.partNumber.toUpperCase().includes(q);
        const matchesDesc = item.descricao.toUpperCase().includes(q);
        const matchesRda = item.rdaDisplay.toUpperCase().includes(q);
        const matchesLoc = item.localizacao.toUpperCase().includes(q);
        if (!matchesPn && !matchesDesc && !matchesRda && !matchesLoc) return false;
      }

      return true;
    });
  }, [
    analysis.items,
    warehouseFilter,
    categoryFilter,
    originFilter,
    statusFilter,
    dayRangeFilter,
    minEuroFilter,
    searchQuery,
    canViewEuro,
  ]);

  // Ordenação completa das 14 colunas (padrão: valor € desc e depois dias parados desc)
  const sortedItems = useMemo(() => {
    const list = [...filteredItems];
    const dir = sortDirection === 'asc' ? 1 : -1;

    list.sort((a, b) => {
      const compareNumbers = (va: number | null, vb: number | null): number => {
        if (va === null && vb === null) return 0;
        if (va === null) return 1; // sem data / sem preço fica no fim quando asc/desc
        if (vb === null) return -1;
        return (va - vb) * dir;
      };

      const compareStrings = (sa: string, sb: string): number =>
        sa.localeCompare(sb, 'pt', { numeric: true, sensitivity: 'base' }) * dir;

      let cmp = 0;
      switch (sortColumn) {
        case 'armazem':
          cmp = compareStrings(a.armazem, b.armazem);
          break;
        case 'partNumber':
          cmp = compareStrings(a.partNumber, b.partNumber);
          break;
        case 'descricao':
          cmp = compareStrings(a.descricao, b.descricao);
          break;
        case 'categoria':
          cmp = compareStrings(a.categoria, b.categoria);
          break;
        case 'localizacao':
          cmp = compareStrings(a.localizacao, b.localizacao);
          break;
        case 'quantidade':
          cmp = (a.quantidade - b.quantidade) * dir;
          break;
        case 'precoUnitarioEur':
          cmp = compareNumbers(a.precoUnitarioEur, b.precoUnitarioEur);
          break;
        case 'valorTotalEur':
          cmp = (a.valorTotalEur - b.valorTotalEur) * dir;
          break;
        case 'ultimaSaidaTs':
          cmp = compareNumbers(a.ultimaSaidaTs, b.ultimaSaidaTs);
          break;
        case 'ultimaEntradaTs':
          cmp = compareNumbers(a.ultimaEntradaTs, b.ultimaEntradaTs);
          break;
        case 'diasParados':
          cmp = compareNumbers(a.diasParados, b.diasParados);
          break;
        case 'origem':
          cmp = compareStrings(
            STOCK_PARADO_ORIGEM_LABELS[a.origem],
            STOCK_PARADO_ORIGEM_LABELS[b.origem]
          );
          break;
        case 'rdaDisplay':
          cmp = compareStrings(a.rdaDisplay, b.rdaDisplay);
          break;
        case 'estado':
          cmp = compareStrings(
            STOCK_PARADO_ESTADO_LABELS[a.estado],
            STOCK_PARADO_ESTADO_LABELS[b.estado]
          );
          break;
      }

      if (cmp !== 0) return cmp;
      // Desempate consistente: valor € (se autorizado) e depois dias parados
      if (canViewEuro && b.valorTotalEur !== a.valorTotalEur) {
        return b.valorTotalEur - a.valorTotalEur;
      }
      return (b.diasParados ?? -1) - (a.diasParados ?? -1);
    });

    return list;
  }, [filteredItems, sortColumn, sortDirection, canViewEuro]);

  // Reset página quando filtros mudam
  useEffect(() => {
    setCurrentPage(1);
  }, [
    warehouseFilter,
    categoryFilter,
    originFilter,
    statusFilter,
    dayRangeFilter,
    minEuroFilter,
    searchQuery,
    includeRecentWithoutExit,
    pageSize,
  ]);

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedItems.slice(start, start + pageSize);
  }, [sortedItems, currentPage, pageSize]);

  // KPIs & Resumos calculados exatamente sobre os itens filtrados
  const stats = useMemo(() => {
    let totalValorEur = 0;
    let itensSemValorEur = 0;
    let totalNuncaSairam = 0;

    const porEstado: Record<StockParadoEstado, { count: number; valorEur: number }> = {
      ATENCAO: { count: 0, valorEur: 0 },
      PARADO: { count: 0, valorEur: 0 },
      CRITICO: { count: 0, valorEur: 0 },
      SEM_SAIDAS: { count: 0, valorEur: 0 },
    };

    const porCategoriaMap = new Map<
      string,
      { categoria: string; count: number; qty: number; valorEur: number; semValor: number }
    >();
    const porArmazemMap = new Map<
      WarehouseId,
      { armazem: WarehouseId; count: number; qty: number; valorEur: number; semValor: number }
    >();

    for (let i = 0; i < sortedItems.length; i++) {
      const it = sortedItems[i];
      if (it.valorTotalEur > 0) {
        totalValorEur += it.valorTotalEur;
      } else {
        itensSemValorEur += 1;
      }
      if (it.nuncaSaiu) totalNuncaSairam += 1;

      porEstado[it.estado].count += 1;
      if (it.valorTotalEur > 0) porEstado[it.estado].valorEur += it.valorTotalEur;

      // Resumo Categoria
      const catEntry = porCategoriaMap.get(it.categoria) || {
        categoria: it.categoria,
        count: 0,
        qty: 0,
        valorEur: 0,
        semValor: 0,
      };
      catEntry.count += 1;
      catEntry.qty += it.quantidade;
      if (it.valorTotalEur > 0) catEntry.valorEur += it.valorTotalEur;
      else catEntry.semValor += 1;
      porCategoriaMap.set(it.categoria, catEntry);

      // Resumo Armazém
      const whEntry = porArmazemMap.get(it.armazem) || {
        armazem: it.armazem,
        count: 0,
        qty: 0,
        valorEur: 0,
        semValor: 0,
      };
      whEntry.count += 1;
      whEntry.qty += it.quantidade;
      if (it.valorTotalEur > 0) whEntry.valorEur += it.valorTotalEur;
      else whEntry.semValor += 1;
      porArmazemMap.set(it.armazem, whEntry);
    }

    const totalStockScopeEur =
      analysis.totalStockValorEurPorArmazem[warehouseFilter] ||
      analysis.totalStockValorEurPorArmazem.ALL ||
      0;

    const percentDoStock =
      totalStockScopeEur > 0 ? (totalValorEur / totalStockScopeEur) * 100 : 0;

    const porCategoria = Array.from(porCategoriaMap.values()).sort((a, b) =>
      canViewEuro ? b.valorEur - a.valorEur : b.count - a.count
    );
    const porArmazem = Array.from(porArmazemMap.values()).sort((a, b) =>
      canViewEuro ? b.valorEur - a.valorEur : b.count - a.count
    );

    return {
      totalItens: sortedItems.length,
      totalValorEur: Math.round(totalValorEur * 100) / 100,
      itensSemValorEur,
      percentDoStock,
      totalStockScopeEur,
      totalNuncaSairam,
      porEstado,
      porCategoria,
      porArmazem,
    };
  }, [sortedItems, analysis.totalStockValorEurPorArmazem, warehouseFilter, canViewEuro]);

  const handleSort = (col: SortColumn) => {
    if (sortColumn === col) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortColumn(col);
      setSortDirection(
        col === 'armazem' || col === 'partNumber' || col === 'descricao' || col === 'categoria'
          ? 'asc'
          : 'desc'
      );
    }
  };

  const renderSortIcon = (col: SortColumn) => {
    if (sortColumn !== col) return <ArrowUpDown className="w-3 h-3 opacity-40 shrink-0" />;
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
    ) : (
      <ArrowDown className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
    );
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const resetFilters = () => {
    setWarehouseFilter(activeWarehouseContext || 'ALL');
    setCategoryFilter('ALL');
    setOriginFilter('ALL');
    setStatusFilter('ALL');
    setDayRangeFilter('TODAS');
    setMinEuroFilter('');
    setSearchQuery('');
    setIncludeRecentWithoutExit(false);
  };

  const hasActiveFilters =
    warehouseFilter !== (activeWarehouseContext || 'ALL') ||
    categoryFilter !== 'ALL' ||
    originFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    dayRangeFilter !== 'TODAS' ||
    minEuroFilter.trim() !== '' ||
    searchQuery.trim() !== '' ||
    includeRecentWithoutExit;

  // Exportar exatamente o que está filtrado para Excel
  const handleExportExcel = async () => {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'RENCO Moçambique';
    const ws = wb.addWorksheet('Stock Parado', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const columns: Partial<ExcelJS.Column>[] = [
      { header: t('ops.warehouse'), key: 'armazem', width: 14 },
      { header: 'PN', key: 'partNumber', width: 22 },
      { header: t('audit.description'), key: 'descricao', width: 38 },
      { header: t('table.category'), key: 'categoria', width: 26 },
      { header: t('audit.location'), key: 'localizacao', width: 22 },
      { header: t('b4a.qtyInStock'), key: 'quantidade', width: 16 },
    ];

    if (canViewEuro) {
      columns.push(
        { header: t('b4a.unitPriceFull'), key: 'precoUnitarioEur', width: 18 },
        { header: t('b4a.totalValueEurCaps'), key: 'valorTotalEur', width: 18 }
      );
    }

    columns.push(
      { header: t('b4a.lastOutDate'), key: 'dataUltimaSaida', width: 18 },
      { header: t('b4a.lastInDate'), key: 'dataUltimaEntrada', width: 18 },
      { header: t('b4a.idleDaysCaps'), key: 'diasParados', width: 16 },
      { header: t('rdaTracking.origin'), key: 'origem', width: 20 },
      { header: t('modal.nRDA'), key: 'rdaDisplay', width: 20 },
      { header: t('audit.status'), key: 'estado', width: 16 }
    );

    ws.columns = columns;

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };

    sortedItems.forEach((item) => {
      const rowData: Record<string, any> = {
        armazem: item.armazem,
        partNumber: item.semPn ? 'SEM PN' : item.partNumber,
        descricao: item.descricao,
        categoria: item.categoria,
        localizacao: item.localizacao,
        quantidade: `${item.quantidade} ${item.unidade}`,
        dataUltimaSaida: item.dataUltimaSaida,
        dataUltimaEntrada: item.dataUltimaEntrada,
        diasParados: item.diasParados !== null ? item.diasParados : 'Sem data',
        origem:
          item.quantidadeEntradas > 1
            ? `${STOCK_PARADO_ORIGEM_LABELS[item.origem]} (${item.quantidadeEntradas} ent.)`
            : STOCK_PARADO_ORIGEM_LABELS[item.origem],
        rdaDisplay: item.rdaDisplay,
        estado: STOCK_PARADO_ESTADO_LABELS[item.estado],
      };

      if (canViewEuro) {
        rowData.precoUnitarioEur = item.precoUnitarioEur !== null ? item.precoUnitarioEur : '—';
        rowData.valorTotalEur = item.semValorEur ? '—' : item.valorTotalEur;
      }

      ws.addRow(rowData);
    });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `RENCO_Stock_Parado_${warehouseFilter}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  // Exportar exatamente o que está filtrado para PDF
  const handleExportPDF = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(14);
    doc.text(`RENCO Moçambique — Stock Parado (${warehouseFilter})`, 14, 14);
    doc.setFontSize(9);
    const summaryLine = canViewEuro
      ? `Itens: ${stats.totalItens} | Valor Total Parado: ${formatEur(stats.totalValorEur)} (${stats.percentDoStock.toFixed(1)}% do stock) | Sem valor €: ${stats.itensSemValorEur} | Gerado: ${new Date().toLocaleDateString(getActiveLocale())}`
      : `Itens: ${stats.totalItens} | Nunca saíram: ${stats.totalNuncaSairam} | Gerado: ${new Date().toLocaleDateString(getActiveLocale())}`;
    doc.text(summaryLine, 14, 20);

    const headRow = [
      'Armazém',
      'PN',
      'Descrição',
      'Categoria',
      'Localização',
      'Qtd',
      ...(canViewEuro ? ['Unit. €', 'Total €'] : []),
      'Últ. Saída',
      'Últ. Entrada',
      'Dias',
      'Origem',
      'Nº RDA',
      'Estado',
    ];

    const bodyRows = sortedItems.map((it) => [
      it.armazem,
      it.semPn ? 'SEM PN' : it.partNumber,
      it.descricao.slice(0, 34),
      it.categoria.slice(0, 20),
      it.localizacao.slice(0, 18),
      `${it.quantidade} ${it.unidade}`,
      ...(canViewEuro
        ? [
            it.precoUnitarioEur !== null ? formatEur(it.precoUnitarioEur) : '—',
            it.semValorEur ? '—' : formatEur(it.valorTotalEur),
          ]
        : []),
      it.dataUltimaSaida,
      it.dataUltimaEntrada,
      it.diasParados !== null ? `${it.diasParados}d` : '—',
      it.quantidadeEntradas > 1
        ? `${STOCK_PARADO_ORIGEM_LABELS[it.origem]} (${it.quantidadeEntradas})`
        : STOCK_PARADO_ORIGEM_LABELS[it.origem],
      it.rdaDisplay,
      STOCK_PARADO_ESTADO_LABELS[it.estado],
    ]);

    autoTable(doc, {
      startY: 25,
      head: [headRow],
      body: bodyRows,
      styles: { fontSize: 6.5, cellPadding: 1.5 },
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontStyle: 'bold' },
    });

    doc.save(`RENCO_Stock_Parado_${warehouseFilter}_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const totalQualityIssues =
    analysis.qualidade.itensSemPn.length +
    analysis.qualidade.entradasSemData.length +
    analysis.qualidade.saidasSemPn.length +
    analysis.qualidade.pnRepetidos.length;

  return (
    <div className="space-y-5 pb-16">
      {/* CABEÇALHO */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 shadow-md border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
            <Clock className="w-4 h-4" />
            <span>{t('b4a.idleAnalysisSheets')}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            {t('b4a.idleStockCrossRefTitle')}</h1>
          <p className="text-xs text-slate-300 max-w-3xl">
            {t('b4a.positiveStockOnlyNote')}{!canViewEuro && t('b4a.opsModeHiddenEur')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSync && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl border border-slate-700 transition flex items-center gap-2 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? t('topbar.syncing') : t('b4a.refreshSheets')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={sortedItems.length === 0}
            className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>{t('b4a.excelOpen')}{sortedItems.length})</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            disabled={sortedItems.length === 0}
            className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 cursor-pointer"
          >
            <FileText className="w-4 h-4" />
            <span>{t('b4a.pdfOpen')}{sortedItems.length})</span>
          </button>
        </div>
      </div>

      {/* CARTÕES KPI NO TOPO */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewEuro ? 'lg:grid-cols-4' : 'lg:grid-cols-2'} gap-4`}>
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-bold uppercase">
            <span>{t('b4a.idleItems')}</span>
            <Package className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-slate-900 dark:text-white">
            {stats.totalItens.toLocaleString(getActiveLocale())}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            De {analysis.totalLinhasStockPositivo.toLocaleString(getActiveLocale())} {t('b4a.rowsPositiveStock')}</div>
        </div>

        {canViewEuro && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-amber-200 dark:border-amber-900/60 shadow-xs">
            <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 text-xs font-bold uppercase">
              <span>{t('b4a.totalIdleValueEur')}</span>
              <Database className="w-4 h-4" />
            </div>
            <div className="mt-2 text-2xl font-black font-mono text-amber-600 dark:text-amber-400">
              {formatEur(stats.totalValorEur)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {stats.itensSemValorEur > 0
                ? `${stats.itensSemValorEur} iten(s) sem TOTAL PRICE EUR (excluídos da soma)`
                : t('b4a.allItemsPriceFilled')}
            </div>
          </div>
        )}

        {canViewEuro && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-bold uppercase">
              <span>{t('b4a.pctTotalStockValue')}</span>
              <Layers className="w-4 h-4 text-rose-600" />
            </div>
            <div className="mt-2 text-2xl font-black font-mono text-rose-600 dark:text-rose-400">
              {stats.percentDoStock.toFixed(1)}%
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {t('b4a.baseOpen')}{warehouseFilter === 'ALL' ? t('common.all') : warehouseFilter}): {formatEur(stats.totalStockScopeEur)}
            </div>
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-bold uppercase">
            <span>{t('b4a.neverIssuedPlural')}</span>
            <AlertTriangle className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-black font-mono text-indigo-600 dark:text-indigo-400">
            {stats.totalNuncaSairam.toLocaleString(getActiveLocale())}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t('b4a.noRealConsumption')}</div>
        </div>
      </div>

      {/* DISTRIBUIÇÃO POR ESTADO */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {(
          [
            {
              key: 'ATENCAO' as StockParadoEstado,
              title: t('b4a.warning90to179'),
              accent: 'border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-400',
            },
            {
              key: 'PARADO' as StockParadoEstado,
              title: t('b4a.idle180to364'),
              accent: 'border-orange-200 dark:border-orange-900/50 text-orange-700 dark:text-orange-400',
            },
            {
              key: 'CRITICO' as StockParadoEstado,
              title: t('b4a.critical365'),
              accent: 'border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-400',
            },
            {
              key: 'SEM_SAIDAS' as StockParadoEstado,
              title: t('b4a.noOutboundsNever'),
              accent: 'border-indigo-200 dark:border-indigo-900/50 text-indigo-700 dark:text-indigo-400',
            },
          ] as const
        ).map((card) => {
          const info = stats.porEstado[card.key];
          const isSelected = statusFilter === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setStatusFilter(isSelected ? 'ALL' : card.key)}
              className={`text-left bg-white dark:bg-slate-900 rounded-xl p-3.5 border transition cursor-pointer ${
                isSelected
                  ? 'ring-2 ring-blue-500 border-blue-500'
                  : `${card.accent} hover:shadow-sm`
              }`}
            >
              <div className="text-[11px] font-bold uppercase opacity-90">{card.title}</div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  {info.count} <span className="text-[11px] font-sans font-semibold text-slate-500">itens</span>
                </span>
                {canViewEuro && (
                  <span className="text-xs font-black font-mono">{formatEur(info.valorEur)}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* BARRA DE FILTROS */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-700 dark:text-slate-200">
            <Filter className="w-4 h-4 text-blue-600" />
            <span>{t('cat.filters')}</span>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t('b4a.clearFilters')}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-3">
          {/* Armazém */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('ops.warehouse')}</label>
            <select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value as 'ALL' | WarehouseId)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
            >
              <option value="ALL">{t('shell.allWarehouses')}</option>
              <option value="PEMBA">PEMBA</option>
              <option value="AFUNGI">AFUNGI</option>
              <option value="MAPUTO">MAPUTO</option>
            </select>
          </div>

          {/* Categoria */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('table.category')}</label>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
            >
              <option value="ALL">{t('b4a.allCategoriesLower')}</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {/* Origem */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('b4a.inboundOrigin')}</label>
            <select
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as 'ALL' | StockParadoOrigem)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
            >
              <option value="ALL">{t('b4a.allOrigins')}</option>
              <option value="RDA">{t('bottomNav.rda')}</option>
              <option value="INVENTARIO">{t('b4a.inventory')}</option>
              <option value="AVULSA">{t('b4a.singleMisc')}</option>
              <option value="TRANSFERENCIA">{t('dynamic.movement.transfer')}</option>
            </select>
          </div>

          {/* Estado */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('audit.status')}</label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | StockParadoEstado)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
            >
              <option value="ALL">{t('rdaTracking.allStatuses')}</option>
              <option value="ATENCAO">{t('dynamic.status.warning')}</option>
              <option value="PARADO">{t('dynamic.status.idle')}</option>
              <option value="CRITICO">{t('dynamic.status.critical')}</option>
              <option value="SEM_SAIDAS">{t('b4a.noOutbounds')}</option>
            </select>
          </div>

          {/* Faixa de Dias */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('b4a.daysRange')}</label>
            <select
              value={dayRangeFilter}
              onChange={(e) => setDayRangeFilter(e.target.value as DayRangeFilter)}
              className="w-full px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
            >
              <option value="TODAS">{t('b4a.allRanges')}</option>
              <option value="90_179">{t('b4a.days90to179')}</option>
              <option value="180_364">{t('b4a.days180to364')}</option>
              <option value="365_PLUS">{t('b4a.days365plus')}</option>
              <option value="SEM_DATA">{t('b4a.noMovDate')}</option>
            </select>
          </div>

          {/* Valor Mínimo EUR (apenas ADMIN e MANAGER) */}
          {canViewEuro && (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                {t('b4a.minValueEur')}</label>
              <input
                type="number"
                min={0}
                step="10"
                value={minEuroFilter}
                onChange={(e) => setMinEuroFilter(e.target.value)}
                placeholder={t('b4a.ex500')}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
              />
            </div>
          )}

          {/* Pesquisa */}
          <div className={canViewEuro ? '' : 'lg:col-span-2'}>
            <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
              {t('b4a.searchPnDescLabel')}</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('b4a.pnDescOrRdaPh')}
                className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRecentWithoutExit}
              onChange={(e) => setIncludeRecentWithoutExit(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            <span>{t('b4a.includeRecentInOpen')} {STOCK_PARADO_LIMITS.ATENCAO_MIN} {t('b4a.daysNeverIssuedSuffix')}</span>
          </label>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('common.showing')} <strong>{sortedItems.length}</strong> {t('b4a.filteredRecords')}</span>
        </div>
      </div>

      {/* TABELA DESKTOP (14 COLUNAS NA ORDEM EXATA) */}
      <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-black uppercase text-slate-800 dark:text-white">
            {t('b4a.idleStockDetailedOpen')}{sortedItems.length})
          </h2>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-semibold">{t('b4a.rowsPerPageColon')}</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-bold"
            >
              <option value={15}>15</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700 uppercase font-bold text-[10px]">
                <th className="p-2.5 w-8" />
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('armazem')}>
                  <div className="flex items-center gap-1">{t('ops.warehouse')} {renderSortIcon('armazem')}</div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('partNumber')}>
                  <div className="flex items-center gap-1">PN {renderSortIcon('partNumber')}</div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('descricao')}>
                  <div className="flex items-center gap-1">{t('audit.description')} {renderSortIcon('descricao')}</div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('categoria')}>
                  <div className="flex items-center gap-1">{t('table.category')} {renderSortIcon('categoria')}</div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('localizacao')}>
                  <div className="flex items-center gap-1">{t('audit.location')} {renderSortIcon('localizacao')}</div>
                </th>
                <th className="p-2.5 text-right cursor-pointer select-none" onClick={() => handleSort('quantidade')}>
                  <div className="flex items-center justify-end gap-1">{t('b4a.qtyStock')} {renderSortIcon('quantidade')}</div>
                </th>
                {canViewEuro && (
                  <th
                    className="p-2.5 text-right cursor-pointer select-none"
                    onClick={() => handleSort('precoUnitarioEur')}
                  >
                    <div className="flex items-center justify-end gap-1">
                      {t('b4a.unitPriceDot')} {renderSortIcon('precoUnitarioEur')}
                    </div>
                  </th>
                )}
                {canViewEuro && (
                  <th
                    className="p-2.5 text-right cursor-pointer select-none"
                    onClick={() => handleSort('valorTotalEur')}
                  >
                    <div className="flex items-center justify-end gap-1">
                      {t('b4a.totalValueEurCaps')} {renderSortIcon('valorTotalEur')}
                    </div>
                  </th>
                )}
                <th
                  className="p-2.5 text-center cursor-pointer select-none"
                  onClick={() => handleSort('ultimaSaidaTs')}
                >
                  <div className="flex items-center justify-center gap-1">
                    {t('b4a.lastOutDateShort')} {renderSortIcon('ultimaSaidaTs')}
                  </div>
                </th>
                <th
                  className="p-2.5 text-center cursor-pointer select-none"
                  onClick={() => handleSort('ultimaEntradaTs')}
                >
                  <div className="flex items-center justify-center gap-1">
                    {t('b4a.lastInDateShort')} {renderSortIcon('ultimaEntradaTs')}
                  </div>
                </th>
                <th
                  className="p-2.5 text-center cursor-pointer select-none"
                  onClick={() => handleSort('diasParados')}
                >
                  <div className="flex items-center justify-center gap-1">
                    {t('b4a.idleDaysCaps')} {renderSortIcon('diasParados')}
                  </div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('origem')}>
                  <div className="flex items-center gap-1">{t('rdaTracking.origin')} {renderSortIcon('origem')}</div>
                </th>
                <th className="p-2.5 cursor-pointer select-none" onClick={() => handleSort('rdaDisplay')}>
                  <div className="flex items-center gap-1">{t('modal.nRDA')} {renderSortIcon('rdaDisplay')}</div>
                </th>
                <th className="p-2.5 text-center cursor-pointer select-none" onClick={() => handleSort('estado')}>
                  <div className="flex items-center justify-center gap-1">{t('audit.status')} {renderSortIcon('estado')}</div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={canViewEuro ? 15 : 13} className="p-8 text-center text-slate-500">
                    {t('b4a.noIdleItemsFound')}</td>
                </tr>
              ) : (
                paginatedItems.map((item) => {
                  const isExpanded = expandedIds.has(item.id);
                  return (
                    <React.Fragment key={item.id}>
                      <tr
                        onClick={() => toggleExpand(item.id)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
                      >
                        <td className="p-2.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="w-4 h-4 text-blue-600" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${getWarehouseBadgeClass(
                              item.armazem
                            )}`}
                          >
                            {item.armazem}
                          </span>
                        </td>
                        <td className="p-2.5 font-mono font-bold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                          {item.semPn ? (
                            <span className="text-rose-600 dark:text-rose-400 italic">{t('b4a.withoutPn')}</span>
                          ) : (
                            item.partNumber
                          )}
                        </td>
                        <td className="p-2.5 max-w-[220px] truncate font-medium" title={item.descricao}>
                          {item.descricao}
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-[150px] truncate">
                          {item.categoria}
                        </td>
                        <td className="p-2.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-[130px] truncate">
                          {item.localizacao}
                        </td>
                        <td className="p-2.5 text-right font-mono font-bold whitespace-nowrap">
                          {item.quantidade.toLocaleString(getActiveLocale())}{' '}
                          <span className="text-[10px] text-slate-400">{item.unidade}</span>
                        </td>
                        {canViewEuro && (
                          <td className="p-2.5 text-right font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {item.precoUnitarioEur !== null ? formatEur(item.precoUnitarioEur) : '—'}
                          </td>
                        )}
                        {canViewEuro && (
                          <td className="p-2.5 text-right font-mono font-black whitespace-nowrap text-amber-600 dark:text-amber-400">
                            {item.semValorEur ? '—' : formatEur(item.valorTotalEur)}
                          </td>
                        )}
                        <td className="p-2.5 text-center font-mono text-[11px] whitespace-nowrap">
                          {item.nuncaSaiu ? (
                            <span className="text-indigo-600 dark:text-indigo-400 font-bold">{t('b4a.neverIssued')}</span>
                          ) : (
                            item.dataUltimaSaida
                          )}
                        </td>
                        <td className="p-2.5 text-center font-mono text-[11px] whitespace-nowrap">
                          {item.dataUltimaEntrada}
                        </td>
                        <td className="p-2.5 text-center font-mono font-black whitespace-nowrap">
                          {item.diasParados !== null ? `${item.diasParados}d` : '—'}
                        </td>
                        <td className="p-2.5 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${getOrigemBadgeClass(
                              item.origem
                            )}`}
                          >
                            {STOCK_PARADO_ORIGEM_LABELS[item.origem]}
                          </span>
                          {item.quantidadeEntradas > 1 && (
                            <span className="ml-1 text-[10px] text-slate-500 font-mono">
                              ({item.quantidadeEntradas})
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 font-mono text-[11px] text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                          {item.rdaDisplay}
                        </td>
                        <td className="p-2.5 text-center whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-bold ${getEstadoBadgeClass(
                              item.estado
                            )}`}
                          >
                            {STOCK_PARADO_ESTADO_LABELS[item.estado]}
                          </span>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/90 dark:bg-slate-950/70">
                          <td colSpan={canViewEuro ? 15 : 13} className="p-4">
                            <ItemHistoryDrawer item={item} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CARTÕES MOBILE / TABLET */}
      <div className="lg:hidden space-y-3">
        {paginatedItems.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 text-center text-xs text-slate-500 border border-slate-200 dark:border-slate-800">
            {t('b4a.noIdleItemsFound')}</div>
        ) : (
          paginatedItems.map((item) => {
            const isExpanded = expandedIds.has(item.id);
            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${getWarehouseBadgeClass(
                          item.armazem
                        )}`}
                      >
                        {item.armazem}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold ${getEstadoBadgeClass(
                          item.estado
                        )}`}
                      >
                        {STOCK_PARADO_ESTADO_LABELS[item.estado]}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${getOrigemBadgeClass(
                          item.origem
                        )}`}
                      >
                        {STOCK_PARADO_ORIGEM_LABELS[item.origem]}
                        {item.quantidadeEntradas > 1 ? ` (${item.quantidadeEntradas})` : ''}
                      </span>
                    </div>
                    <div className="font-mono font-black text-sm text-blue-700 dark:text-blue-400">
                      {item.semPn ? t('b4a.withoutPn') : item.partNumber}
                    </div>
                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {item.descricao}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-base font-black font-mono text-slate-900 dark:text-white">
                      {item.diasParados !== null ? `${item.diasParados}d` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-500">parados</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-xl">
                  <div>
                    <span className="text-slate-500 block">{t('b4a.stockColon')}</span>
                    <strong className="font-mono">
                      {item.quantidade} {item.unidade}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t('b4a.locationColon')}</span>
                    <strong className="truncate block">{item.localizacao}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t('b4a.lastOutboundColon')}</span>
                    <strong className="font-mono">{item.dataUltimaSaida}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t('b4a.lastInboundColon')}</span>
                    <strong className="font-mono">{item.dataUltimaEntrada}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t('ops.categoryColon')}</span>
                    <strong className="truncate block">{item.categoria}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">{t('b4a.rdaNumColon')}</span>
                    <strong className="font-mono">{item.rdaDisplay}</strong>
                  </div>
                  {canViewEuro && (
                    <>
                      <div>
                        <span className="text-slate-500 block">{t('b4a.unitPriceColon')}</span>
                        <strong className="font-mono">
                          {item.precoUnitarioEur !== null ? formatEur(item.precoUnitarioEur) : '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">{t('b4a.totalValueEurCapsColon')}</span>
                        <strong className="font-mono text-amber-600 dark:text-amber-400">
                          {item.semValorEur ? '—' : formatEur(item.valorTotalEur)}
                        </strong>
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => toggleExpand(item.id)}
                  className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5 text-blue-600" />
                    <span>{t('b4a.inOutHistoryOpen')}{item.historico.length})</span>
                  </span>
                  {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>

                {isExpanded && <ItemHistoryDrawer item={item} />}
              </div>
            );
          })
        )}
      </div>

      {/* PAGINAÇÃO */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between bg-white dark:bg-slate-900 rounded-2xl px-4 py-3 border border-slate-200 dark:border-slate-800 text-xs">
          <span className="text-slate-600 dark:text-slate-400">
            {t('b4a.page')} <strong>{currentPage}</strong> {t('common.of')} <strong>{totalPages}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-bold cursor-pointer"
            >
              {t('ops.previous')}</button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 font-bold cursor-pointer"
            >
              {t('ops.next')}</button>
          </div>
        </div>
      )}

      {/* RESUMO POR CATEGORIA E POR ARMAZÉM */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Resumo por Armazém */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-800 dark:text-white">
            <Warehouse className="w-4 h-4 text-blue-600" />
            <span>{t('b4a.warehouseSummaryFiltered')}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                  <th className="py-2 pr-2">{t('ops.warehouse')}</th>
                  <th className="py-2 px-2 text-right">Itens</th>
                  <th className="py-2 px-2 text-right">{t('b4a.qtyTotal')}</th>
                  {canViewEuro && <th className="py-2 pl-2 text-right">{t('b4a.totalValueEur')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.porArmazem.map((row) => (
                  <tr key={row.armazem}>
                    <td className="py-2 pr-2 font-bold">{row.armazem}</td>
                    <td className="py-2 px-2 text-right font-mono">{row.count}</td>
                    <td className="py-2 px-2 text-right font-mono">
                      {row.qty.toLocaleString(getActiveLocale())}
                    </td>
                    {canViewEuro && (
                      <td className="py-2 pl-2 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                        {formatEur(row.valorEur)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Resumo por Categoria */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-black uppercase text-slate-800 dark:text-white">
            <Layers className="w-4 h-4 text-emerald-600" />
            <span>{t('b4a.categorySummaryFiltered')}</span>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                  <th className="py-2 pr-2">{t('table.category')}</th>
                  <th className="py-2 px-2 text-right">Itens</th>
                  <th className="py-2 px-2 text-right">{t('b4a.qtyTotal')}</th>
                  {canViewEuro && <th className="py-2 pl-2 text-right">{t('b4a.totalValueEur')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stats.porCategoria.map((row) => (
                  <tr key={row.categoria}>
                    <td className="py-2 pr-2 font-semibold">{row.categoria}</td>
                    <td className="py-2 px-2 text-right font-mono">{row.count}</td>
                    <td className="py-2 px-2 text-right font-mono">
                      {row.qty.toLocaleString(getActiveLocale())}
                    </td>
                    {canViewEuro && (
                      <td className="py-2 pl-2 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                        {formatEur(row.valorEur)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* PAINEL DE QUALIDADE DOS DADOS (SÓ LEITURA) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setQualityOpen((prev) => !prev)}
          className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <h3 className="text-sm font-black uppercase text-slate-800 dark:text-white">
                {t('b4a.dataQualityReadOnly')}</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4a.noPnColon')} {analysis.qualidade.itensSemPn.length} {t('b4a.pipeInvalidInDates')}{' '}
                {analysis.qualidade.entradasSemData.length} {t('b4a.pipeOutsNoPn')}{' '}
                {analysis.qualidade.saidasSemPn.length} {t('b4a.pipeDupPns')}{' '}
                {analysis.qualidade.pnRepetidos.length}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-xs font-mono font-bold">
              {totalQualityIssues} {t('b4a.occurrences')}</span>
            {qualityOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </div>
        </button>

        {qualityOpen && (
          <div className="p-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'semPn', label: `Itens sem PN (${analysis.qualidade.itensSemPn.length})` },
                  {
                    id: 'entradasSemData',
                    label: `Entradas sem data (${analysis.qualidade.entradasSemData.length})`,
                  },
                  {
                    id: 'saidasSemPn',
                    label: `Saídas sem PN (${analysis.qualidade.saidasSemPn.length})`,
                  },
                  {
                    id: 'pnRepetidos',
                    label: `PNs repetidos (${analysis.qualidade.pnRepetidos.length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveQualityTab(tab.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                    activeQualityTab === tab.id
                      ? 'bg-slate-900 text-white dark:bg-blue-600'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              {activeQualityTab === 'semPn' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5">{t('ops.warehouse')}</th>
                      <th className="p-2.5">{t('b4a.descAltKey')}</th>
                      <th className="p-2.5">{t('audit.location')}</th>
                      <th className="p-2.5 text-right">{t('bottomNav.stock')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analysis.qualidade.itensSemPn.slice(0, 100).map((r, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-bold">{r.armazem}</td>
                        <td className="p-2.5">{r.descricao}</td>
                        <td className="p-2.5">{r.localizacao}</td>
                        <td className="p-2.5 text-right font-mono">{r.stock}</td>
                      </tr>
                    ))}
                    {analysis.qualidade.itensSemPn.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-4 text-center text-slate-500">
                          {t('b4a.noItemsWithoutPn')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {activeQualityTab === 'entradasSemData' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5">{t('ops.warehouse')}</th>
                      <th className="p-2.5">PN</th>
                      <th className="p-2.5">{t('audit.description')}</th>
                      <th className="p-2.5">{t('b4a.originalDate')}</th>
                      <th className="p-2.5">{t('b4a.reason')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analysis.qualidade.entradasSemData.slice(0, 100).map((r, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-bold">{r.armazem}</td>
                        <td className="p-2.5 font-mono">{r.pn}</td>
                        <td className="p-2.5">{r.descricao}</td>
                        <td className="p-2.5 font-mono text-rose-600">{r.dataOriginal}</td>
                        <td className="p-2.5">{r.motivo}</td>
                      </tr>
                    ))}
                    {analysis.qualidade.entradasSemData.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-slate-500">
                          {t('b4a.allInValidDates')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {activeQualityTab === 'saidasSemPn' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5">{t('ops.warehouse')}</th>
                      <th className="p-2.5">{t('audit.description')}</th>
                      <th className="p-2.5">{t('movements.date')}</th>
                      <th className="p-2.5">{t('ops.operation')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analysis.qualidade.saidasSemPn.slice(0, 100).map((r, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-bold">{r.armazem}</td>
                        <td className="p-2.5">{r.descricao}</td>
                        <td className="p-2.5 font-mono">{r.data}</td>
                        <td className="p-2.5">{r.tipoOperacao}</td>
                      </tr>
                    ))}
                    {analysis.qualidade.saidasSemPn.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-4 text-center text-slate-500">
                          {t('b4a.allOutsValidPn')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}

              {activeQualityTab === 'pnRepetidos' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] uppercase">
                    <tr>
                      <th className="p-2.5">{t('ops.warehouse')}</th>
                      <th className="p-2.5">{t('b4a.partNumber')}</th>
                      <th className="p-2.5 text-right">{t('b4a.rowsInStock')}</th>
                      <th className="p-2.5">{t('b4a.descriptions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {analysis.qualidade.pnRepetidos.slice(0, 100).map((r, idx) => (
                      <tr key={idx}>
                        <td className="p-2.5 font-bold">{r.armazem}</td>
                        <td className="p-2.5 font-mono font-bold text-blue-600">{r.partNumber}</td>
                        <td className="p-2.5 text-right font-mono font-bold">{r.ocorrencias}</td>
                        <td className="p-2.5">{r.descricoes.join(' | ')}</td>
                      </tr>
                    ))}
                    {analysis.qualidade.pnRepetidos.length === 0 && (
                      <tr>
                        <td colSpan={4} className="p-4 text-center text-slate-500">
                          {t('b4a.noDuplicatePn')}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const ItemHistoryDrawer: React.FC<{ item: StockParadoItem }> = ({ item }) => {
  const { t } = useLanguage();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
        <span className="flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-blue-600" />
          <span>{t('b4a.inOutHistoryDash')} {item.partNumber}</span>
        </span>
        <span className="text-[11px] text-slate-500 font-normal">
          {item.historico.length} {t('b4a.recordedMovsLower')}</span>
      </div>

      {item.historico.length === 0 ? (
        <div className="text-xs text-slate-500 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
          {t('b4a.initialInventoryNote')}</div>
      ) : (
        <div className="overflow-x-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-[11px] border-collapse">
            <thead className="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase text-slate-600 dark:text-slate-300">
              <tr>
                <th className="p-2">{t('movements.type')}</th>
                <th className="p-2">{t('movements.date')}</th>
                <th className="p-2 text-right">{t('movements.quantity')}</th>
                <th className="p-2">{t('b4a.originOperation')}</th>
                <th className="p-2">{t('modal.nRDA')}</th>
                <th className="p-2">{t('movements.requestor')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {item.historico.map((mov) => (
                <tr key={mov.id} className={mov.ignoradaNoCalculo ? 'opacity-65' : ''}>
                  <td className="p-2 font-bold">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] ${
                        mov.tipo === 'ENTRADA'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
                      }`}
                    >
                      {mov.tipo}
                    </span>
                  </td>
                  <td className="p-2 font-mono">{mov.dataStr}</td>
                  <td className="p-2 text-right font-mono font-bold">
                    {mov.quantidade} {mov.unidade}
                  </td>
                  <td className="p-2">
                    <span>{mov.origemOuTipo}</span>
                    {mov.ignoradaNoCalculo && mov.motivoIgnorada && (
                      <span className="ml-1.5 text-[10px] text-amber-600 dark:text-amber-400">
                        [{mov.motivoIgnorada}]
                      </span>
                    )}
                  </td>
                  <td className="p-2 font-mono">{mov.rdaNo}</td>
                  <td className="p-2">{mov.requisitante}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default StockParadoView;
