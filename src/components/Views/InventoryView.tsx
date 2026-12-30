import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  ArrowUpDown,
  Boxes,
  Database,
  RefreshCw,
  Eye,
  MoveHorizontal,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  Plus,
  Minus,
  RotateCcw,
  ZoomIn,
  AlertTriangle,
  Package,
  Layers,
  TrendingDown,
  Coins,
  ArrowDownLeft,
  ArrowUpRight,
  Activity,
  Wrench,
  Building2,
  Truck,
  Hash,
  Download,
  X,
  FileText,
  CheckSquare,
  ClipboardCheck,
  FileSpreadsheet,
  Pencil,
  Trash2,
  Save,
  ArrowLeftRight,
  Sparkles,
  MapPin,
  CheckCircle2,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  StockItem,
  SaidaRecord,
  EntradaRecord,
  RDARecord,
  EquipamentoRecord,
  STOCK_CATEGORIES,
  UserRole,
  WarehouseContext,
} from '../../types';
import { StockItemHistoryPanel } from '../StockItemHistoryPanel';
import { useLanguage } from '../../i18n/LanguageContext';
import { exportSelectedStocksToPdf } from '../../utils/stockPdfExport';
import { ModalPhysicalAudit } from '../ModalPhysicalAudit';
import { useExchangeRate, getItemEurValuation, getItemMznValuation, formatEur, formatMzn } from '../../utils/currencyService';
import { getTotalEur } from '../../utils/stockValues';
import { determineRecordWarehouse } from '../../utils/warehouseUtils';
import {
  calculateStockForecasting,
  DEFAULT_FORECAST_PARAMS,
  ForecastItemResult,
} from '../../utils/stockForecasting';
import { useDebounce } from '../../hooks/useDebounce';
import {
  buildStockSearchIndex,
  cleanScannerInput,
  MatchTier,
  normalizeSearchCode,
  normalizeSearchWords,
  searchStocksSmart,
} from '../../utils/smartSearch';
import { HighlightText } from '../SmartPicker';

interface InventoryViewProps {
  stocks: StockItem[];
  allStocks?: StockItem[];
  saidas?: SaidaRecord[];
  entradas?: EntradaRecord[];
  rda?: RDARecord[];
  equipamentos?: EquipamentoRecord[];
  activeWarehouseContext?: WarehouseContext;
  onOpenTransferModal?: (partNumber?: string, defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  isSyncing: boolean;
  onSync?: () => void;
  userRole: UserRole;
  initialFilterStatus?: string;
  initialFilterCategory?: string;
  hasUpdateAvailable?: boolean;
  isApplyingUpdate?: boolean;
  onApplyUpdate?: () => void;
  userName?: string;
  onUpdateStock?: (originalItem: Partial<StockItem>, updatedFields: Partial<StockItem>) => Promise<any>;
  onDeleteStock?: (stockItem: Partial<StockItem>) => Promise<any>;
}

export const InventoryView: React.FC<InventoryViewProps> = React.memo(({
  stocks = [],
  allStocks = [],
  saidas = [],
  entradas = [],
  rda = [],
  equipamentos = [],
  activeWarehouseContext = 'ALL',
  onOpenTransferModal,
  isSyncing,
  onSync,
  userRole,
  initialFilterStatus,
  initialFilterCategory,
  hasUpdateAvailable = false,
  isApplyingUpdate = false,
  onApplyUpdate,
  userName = 'Storekeeper',
  onUpdateStock,
  onDeleteStock,
}) => {
  const { t } = useLanguage();
  const currentExchangeRate = useExchangeRate();
  const isReadOnly = userRole === 'LEITOR';

  // Escopo de Visualização: 'CURRENT' (Armazém Ativo com Destaque de Outros) vs 'ALL_UNIFIED' (Todos os Armazéns Unificados)
  const [stockScope, setStockScope] = useState<'CURRENT' | 'ALL_UNIFIED'>('CURRENT');

  // Mapa de consolidação e lookup rápido de stock por artigo nos outros armazéns (Pemba, Afungi, Maputo)
  const crossWarehouseStockMap = useMemo(() => {
    const map = new Map<string, {
      pemba: number;
      afungi: number;
      maputo: number;
      total: number;
      locationPemba?: string;
      locationAfungi?: string;
      locationMaputo?: string;
    }>();

    const sourceStocks = Array.isArray(allStocks) && allStocks.length > 0 ? allStocks : stocks;
    if (!Array.isArray(sourceStocks) || sourceStocks.length === 0) return map;

    sourceStocks.forEach((s) => {
      const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || s['DESCRICAO'] || '').trim().toUpperCase();
      const qty = Number(s.STOCK || (s as any).QUANTIDADE || 0) || 0;
      const wh = determineRecordWarehouse(s, 'PEMBA');
      const loc = String(s['LOCATION'] || '').trim();

      const keys: string[] = [];
      if (pn && pn !== '-' && pn !== '--') keys.push(`PN_${pn}`);
      if (desc && desc !== '-' && desc !== '.') keys.push(`DESC_${desc}`);

      keys.forEach((k) => {
        if (!map.has(k)) {
          map.set(k, { pemba: 0, afungi: 0, maputo: 0, total: 0 });
        }
        const entry = map.get(k)!;
        if (wh === 'AFUNGI') {
          entry.afungi += qty;
          if (loc && !entry.locationAfungi) entry.locationAfungi = loc;
        } else if (wh === 'MAPUTO') {
          entry.maputo += qty;
          if (loc && !entry.locationMaputo) entry.locationMaputo = loc;
        } else {
          entry.pemba += qty;
          if (loc && !entry.locationPemba) entry.locationPemba = loc;
        }
        entry.total = entry.pemba + entry.afungi + entry.maputo;
      });
    });

    return map;
  }, [allStocks, stocks]);

  // Função helper para obter stock nos três armazéns para qualquer artigo
  const getCrossStockForItem = useCallback((item: StockItem) => {
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
    const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || item['DESCRICAO'] || '').trim().toUpperCase();

    let found = pn && pn !== '-' && pn !== '--' ? crossWarehouseStockMap.get(`PN_${pn}`) : undefined;
    if (!found && desc && desc !== '-' && desc !== '.') {
      found = crossWarehouseStockMap.get(`DESC_${desc}`);
    }
    const itemQty = Number(item.STOCK) || 0;
    const itemWh = determineRecordWarehouse(item, 'PEMBA');

    return found || {
      pemba: itemWh === 'PEMBA' ? itemQty : 0,
      afungi: itemWh === 'AFUNGI' ? itemQty : 0,
      maputo: itemWh === 'MAPUTO' ? itemQty : 0,
      total: itemQty,
    };
  }, [crossWarehouseStockMap]);

  // Artigos Consolidados e Unificados de todos os armazéns (Pemba + Afungi + Maputo)
  const unifiedStocks = useMemo<StockItem[]>(() => {
    const source = Array.isArray(allStocks) && allStocks.length > 0 ? allStocks : stocks;
    const map = new Map<string, StockItem>();

    source.forEach((s) => {
      if (!s) return;
      const desc = String(
        s['DESCRIPTION / SHORT TEXT'] ||
        s['DESCRIPTION'] ||
        s['DESCRICAO'] ||
        s['DESCRIÇÃO'] ||
        s['SHORT TEXT'] ||
        ''
      ).trim();
      if (!desc || desc === '-' || desc === '.') return;

      const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
      const key = pn && pn !== '-' && pn !== '--' ? `PN_${pn}` : `DESC_${desc.toUpperCase()}`;
      const qty = Number(s.STOCK || (s as any).QUANTIDADE || 0) || 0;
      const inp = Number(s.INPUT || 0) || 0;
      const out = Number(s.OUTPUT || 0) || 0;
      const wh = determineRecordWarehouse(s, 'PEMBA');

      if (!map.has(key)) {
        map.set(key, {
          ...s,
          STOCK: qty,
          INPUT: inp,
          OUTPUT: out,
          LOCATION: `Armazém ${wh}`,
        });
      } else {
        const existing = map.get(key)!;
        existing.STOCK = (Number(existing.STOCK) || 0) + qty;
        existing.INPUT = (Number(existing.INPUT) || 0) + inp;
        existing.OUTPUT = (Number(existing.OUTPUT) || 0) + out;
        if (!existing.LOCATION?.includes(wh)) {
          existing.LOCATION = `${existing.LOCATION} / ${wh}`;
        }
      }
    });

    return Array.from(map.values()).map((it) => {
      const q = Number(it.STOCK) || 0;
      let st: string = 'STOCK NORMAL';
      if (q <= 0) st = 'STOCK ZERO';
      else if (q < 5) st = 'STOCK BAIXO';
      else if (q <= 15) st = 'STOCK NORMAL';
      else st = 'STOCK ÓTIMO';
      return {
        ...it,
        STATUS: st,
        'STOCK STATUS': st,
      };
    });
  }, [allStocks, stocks]);

  // Lista base segura dependendo do escopo selecionado
  const safeStocks = useMemo(() => {
    if (stockScope === 'ALL_UNIFIED') {
      return unifiedStocks;
    }
    return Array.isArray(stocks) ? stocks : [];
  }, [stockScope, unifiedStocks, stocks]);

  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 180);
  const [selectedCategory, setSelectedCategory] = useState<string>(initialFilterCategory || 'TODAS');
  const [selectedStatus, setSelectedStatus] = useState<string>(initialFilterStatus || 'TODOS');
  const [selectedSupplier, setSelectedSupplier] = useState<string>('TODOS');
  const [selectedForecastStatus, setSelectedForecastStatus] = useState<string>('TODOS');
  const [selectedAbcXyzFilter, setSelectedAbcXyzFilter] = useState<string>('TODOS');
  const [selectedItem, setSelectedItem] = useState<StockItem | null>(null);
  const [viewMode, setViewMode] = useState<'standard' | 'full'>('standard');

  // Cálculo e mapeamento da previsão preditiva (ABC/XYZ e níveis calculados) por Part Number
  const forecastMap = useMemo(() => {
    const source = Array.isArray(allStocks) && allStocks.length > 0 ? allStocks : safeStocks;
    const results = calculateStockForecasting(source, saidas || [], 'TODOS', DEFAULT_FORECAST_PARAMS);
    const map = new Map<string, ForecastItemResult>();
    results.forEach((res) => {
      const key = String(res.partNumber || '').trim().toUpperCase();
      if (key) map.set(key, res);
    });
    return map;
  }, [allStocks, safeStocks, saidas]);

  // Estatísticas de Resumo da Classificação ABC/XYZ e Estados Preditivos
  const forecastSummary = useMemo(() => {
    let countA = 0, countB = 0, countC = 0;
    let countX = 0, countY = 0, countZ = 0;
    let countRuptura = 0, countBaixo = 0, countNormal = 0, countAlto = 0, countExcessivo = 0, countSemMov = 0;

    safeStocks.forEach((stk) => {
      if (!stk) return;
      const pn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
      const fc = forecastMap.get(pn);
      if (fc) {
        if (fc.abcClass === 'A') countA++;
        else if (fc.abcClass === 'B') countB++;
        else countC++;

        if (fc.xyzClass === 'X') countX++;
        else if (fc.xyzClass === 'Y') countY++;
        else countZ++;

        if (fc.status === 'RUPTURA') countRuptura++;
        else if (fc.status === 'BAIXO') countBaixo++;
        else if (fc.status === 'NORMAL') countNormal++;
        else if (fc.status === 'ALTO') countAlto++;
        else if (fc.status === 'EXCESSIVO') countExcessivo++;
        else if (fc.status === 'SEM_MOVIMENTO') countSemMov++;
      }
    });

    return {
      countA, countB, countC,
      countX, countY, countZ,
      countRuptura, countBaixo, countNormal, countAlto, countExcessivo, countSemMov,
    };
  }, [safeStocks, forecastMap]);

  // Estados para Edição de Artigo de Stock
  const [editingStock, setEditingStock] = useState<StockItem | null>(null);
  const [editForm, setEditForm] = useState<Partial<StockItem>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Estados para Eliminação de Artigo de Stock
  const [deletingStock, setDeletingStock] = useState<StockItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Seleção múltipla para Exportação em PDF (Persistente durante pesquisas, filtros e paginação)
  const [selectedItemsMap, setSelectedItemsMap] = useState<Map<string, StockItem>>(new Map());
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);

  // Permissões RBAC para Auditoria Física e Dados Financeiros
  const isStorekeeper = userRole === 'OPERADOR' || String(userRole).toUpperCase() === 'STOREKEEPER';
  const canAccessPhysicalAudit = !isStorekeeper && (userRole === 'ADMIN' || userRole === 'SUPERVISOR');
  const canViewFinancials = userRole === 'ADMIN' || userRole === 'MANAGER';

  // Modal de Auditoria Física Cíclica
  const [isPhysicalAuditOpen, setIsPhysicalAuditOpen] = useState(false);

  // Chave identificadora única e imutável para cada artigo (memoizada)
  const getItemKey = useCallback((item: StockItem): string => {
    if (!item) return '';
    if (item._id && String(item._id).startsWith('search-not-found-')) {
      return String(item._id);
    }
    const wh = (item as any).warehouse_id || determineRecordWarehouse(item, 'PEMBA');
    const id = item._id || (item as any).id || '';
    const row = item._rowNumber !== undefined && item._rowNumber !== null && item._rowNumber >= 0 ? `r${item._rowNumber}` : '';
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || (item as any).partNumber || '').trim();
    const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || item['DESCRICAO'] || (item as any).description || '').trim();
    const loc = String(item['LOCATION'] || (item as any).location || '').trim();
    const brand = String(item['BRAND'] || (item as any).brand || '').trim();

    return `${wh}||${row}||${pn}||${desc}||${brand}||${loc}||${id}`;
  }, []);

  const selectedCount = selectedItemsMap.size;
  const selectedItemsList = useMemo(() => Array.from(selectedItemsMap.values()), [selectedItemsMap]);

  // Alterna a seleção de um artigo individual
  const handleToggleItem = (item: StockItem) => {
    const key = getItemKey(item);
    setSelectedItemsMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.set(key, item);
      }
      return next;
    });
  };

  // Alterna a seleção de todos os artigos da página atual
  const handleToggleSelectPage = () => {
    setSelectedItemsMap((prev) => {
      const next = new Map(prev);
      const isAllSelected = paginatedStocks.length > 0 && paginatedStocks.every((it) => next.has(getItemKey(it)));
      if (isAllSelected) {
        paginatedStocks.forEach((it) => next.delete(getItemKey(it)));
      } else {
        paginatedStocks.forEach((it) => next.set(getItemKey(it), it));
      }
      return next;
    });
  };

  // Seleciona todos os artigos atualmente filtrados pela pesquisa
  const handleSelectAllFiltered = () => {
    setSelectedItemsMap((prev) => {
      const next = new Map(prev);
      filteredStocks.forEach((it) => next.set(getItemKey(it), it));
      return next;
    });
  };

  // Desmarca todos os artigos selecionados
  const handleClearSelection = () => {
    setSelectedItemsMap(new Map());
  };

  // Exportação em formato PDF com as colunas requeridas (Descrição, P/N, Marca, Categoria, Localização e Saldo Físico)
  const handleExportPdf = () => {
    const itemsToExport = selectedItemsList.length > 0 ? selectedItemsList : filteredStocks;
    if (itemsToExport.length === 0) return;

    try {
      setIsExportingPdf(true);
      exportSelectedStocksToPdf({
        items: itemsToExport,
        userName,
        reportTitle:
          selectedItemsList.length > 0
            ? `RELATÓRIO DE ARTIGOS DE STOCK SELECIONADOS (${itemsToExport.length} ITENS)`
            : `RELATÓRIO DE ARTIGOS DE STOCK FILTRADOS (${itemsToExport.length} ITENS)`,
        sourceSheet: 'Folha STOCKS',
      });
      setPdfFeedback(`PDF com ${itemsToExport.length} artigos gerado e transferido com sucesso!`);
      setTimeout(() => setPdfFeedback(null), 4500);
    } catch (err: any) {
      console.error('Erro ao gerar documento PDF:', err);
      alert('Erro ao gerar PDF: ' + (err?.message || 'Falha ao processar ficheiro.'));
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Lista única de Fornecedores da Folha STOCKS
  const uniqueSuppliers = useMemo(() => {
    const sSet = new Set<string>();
    safeStocks.forEach((item) => {
      if (!item) return;
      const sup = String(item['SUPPLIER'] || '').trim();
      if (sup && sup !== '-' && sup !== '.' && sup.toLowerCase() !== 'n/a' && sup.toLowerCase() !== '#n/a') {
        sSet.add(sup);
      }
    });
    return Array.from(sSet).sort((a, b) => a.localeCompare(b));
  }, [safeStocks]);

  // Estado para Zoom / Escala do Visor da Tabela de Stock (Persistente)
  const [tableZoom, setTableZoom] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('stock_table_zoom');
      return saved ? Math.min(140, Math.max(50, Number(saved))) : 85;
    } catch {
      return 85;
    }
  });

  const handleZoomChange = (newZoom: number) => {
    const clamped = Math.min(140, Math.max(50, Math.round(newZoom)));
    setTableZoom(clamped);
    try {
      localStorage.setItem('stock_table_zoom', String(clamped));
    } catch {
      // Ignora erro se localStorage estiver inacessível
    }
  };

  // Referências para sincronização das barras de rolagem
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const [tableVirtualWidth, setTableVirtualWidth] = useState<number>(1800);
  const [scrollPosition, setScrollPosition] = useState({
    percentageX: 0,
    canScrollLeft: false,
    canScrollRight: false,
    canScrollTop: false,
    canScrollBottom: false,
  });

  // Paginação de Alto Desempenho (Reduz nós de DOM em >90% e elimina travamentos)
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);

  useEffect(() => {
    if (initialFilterStatus) {
      setSelectedStatus(initialFilterStatus);
    }
  }, [initialFilterStatus]);

  useEffect(() => {
    if (initialFilterCategory) {
      setSelectedCategory(initialFilterCategory);
    }
  }, [initialFilterCategory]);

  // Reinicia para a página 1 ao alterar filtros, pesquisa ou ordenação
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory, selectedStatus, selectedSupplier, initialFilterStatus, initialFilterCategory]);

  // Sorting
  const [sortField, setSortField] = useState<keyof StockItem>('DESCRIPTION / SHORT TEXT');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  const validStocks = useMemo(() => {
    return safeStocks.filter((item) => {
      if (!item) return false;
      const desc = String(
        item['DESCRIPTION / SHORT TEXT'] ||
        item['DESCRIPTION'] ||
        item['DESCRICAO'] ||
        item['DESCRIÇÃO'] ||
        item['SHORT TEXT'] ||
        ''
      ).trim();
      if (!desc) return false;
      const lower = desc.toLowerCase();
      return !(
        desc === '-' ||
        desc === '.' ||
        lower === 'n/a' ||
        lower === '#n/a' ||
        lower === 'na' ||
        lower === 'nan' ||
        lower === 'null' ||
        lower === 'undefined' ||
        lower.includes('sem descri') ||
        lower.includes('sem descricao') ||
        lower === 'sem resultado'
      );
    });
  }, [safeStocks]);

  const stockSearchIndex = useMemo(
    () =>
      buildStockSearchIndex(validStocks, {
        activeWarehouse: activeWarehouseContext,
        crossStocks: allStocks,
      }),
    [validStocks, activeWarehouseContext, allStocks]
  );

  // Análise da pesquisa e preservação estrita de itens
  const {
    filteredStocks,
    searchMissingTokens,
    searchFoundCount,
    tierByItem,
    matchedQueryByItem,
    exactMatchCount,
    hasNoExactForSingleQuery,
    isSingleSearchQuery,
  } = useMemo(() => {
    const rawSearch = cleanScannerInput(debouncedSearchTerm);
    const searchTokens =
      rawSearch.includes(',') || rawSearch.includes(';') || rawSearch.includes('\n')
        ? rawSearch
            .split(/[,;\n]+/)
            .map((t) => cleanScannerInput(t))
            .filter(Boolean)
        : rawSearch
        ? [rawSearch]
        : [];

    const matchesDropdownFilters = (item: StockItem): boolean => {
      // Category
      const itemCat = String(item['CATEGORIA'] || '').trim().toUpperCase();
      const matchCategory =
        selectedCategory === 'TODAS' ||
        itemCat === selectedCategory.toUpperCase() ||
        (selectedCategory === '#N/A' && (itemCat === '#N/A' || itemCat === ''));

      if (!matchCategory) return false;

      // Status
      const itemStatus = String(item['STATUS'] || (item as any)['STOCK STATUS'] || '').toUpperCase();
      const matchStatus =
        selectedStatus === 'TODOS' ||
        itemStatus === selectedStatus.toUpperCase() ||
        (selectedStatus === 'STOCK ZERO' && (itemStatus.includes('ZERO') || Number(item.STOCK) <= 0)) ||
        (selectedStatus === 'STOCK BAIXO' &&
          (itemStatus.includes('BAIXO') || (Number(item.STOCK) > 0 && Number(item.STOCK) < 5))) ||
        (selectedStatus === 'STOCK NORMAL' && itemStatus.includes('NORMAL')) ||
        (selectedStatus === 'STOCK ÓTIMO' && (itemStatus.includes('ÓTIMO') || itemStatus.includes('OTIMO')));

      if (!matchStatus) return false;

      // Supplier
      const itemSupplier = String(item['SUPPLIER'] || '').trim().toLowerCase();
      const matchSupplier =
        selectedSupplier === 'TODOS' || itemSupplier === selectedSupplier.trim().toLowerCase();

      if (!matchSupplier) return false;

      // Forecast Status & ABC/XYZ Matrix
      if (selectedForecastStatus !== 'TODOS' || selectedAbcXyzFilter !== 'TODOS') {
        const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
        const fc = forecastMap.get(pn);
        const matchForecastStatus = selectedForecastStatus === 'TODOS' || (fc && fc.status === selectedForecastStatus);
        const matchAbcXyz =
          selectedAbcXyzFilter === 'TODOS' ||
          (fc &&
            (fc.abcXyzMatrix === selectedAbcXyzFilter ||
              fc.abcClass === selectedAbcXyzFilter ||
              fc.xyzClass === selectedAbcXyzFilter));
        if (!matchForecastStatus || !matchAbcXyz) return false;
      }

      return true;
    };

    const tierMap = new WeakMap<StockItem, MatchTier>();
    const queryMap = new WeakMap<StockItem, string>();

    if (searchTokens.length === 0) {
      const baseFiltered = validStocks.filter(matchesDropdownFilters);
      const sorted = [...baseFiltered].sort((a, b) => {
        const valA = a[sortField] ?? '';
        const valB = b[sortField] ?? '';
        if (typeof valA === 'number' && typeof valB === 'number') {
          return sortDirection === 'asc' ? valA - valB : valB - valA;
        }
        return sortDirection === 'asc'
          ? String(valA).localeCompare(String(valB))
          : String(valB).localeCompare(String(valA));
      });
      return {
        filteredStocks: sorted,
        searchMissingTokens: [] as string[],
        searchFoundCount: sorted.length,
        tierByItem: tierMap,
        matchedQueryByItem: queryMap,
        exactMatchCount: 0,
        hasNoExactForSingleQuery: false,
        isSingleSearchQuery: false,
      };
    }

    const TIER_PRIORITY: Record<MatchTier, number> = {
      EXATO: 0,
      COMECA_POR: 1,
      CONTEM: 2,
      PARECIDO: 3,
    };

    const tokenFoundMap = new Map<string, boolean>();
    searchTokens.forEach((tk) => tokenFoundMap.set(tk.toLowerCase(), false));

    const matchedSet = new Set<StockItem>();
    const rankOrder = new WeakMap<StockItem, number>();
    const exactByPn = new WeakSet<StockItem>();
    let seq = 0;

    searchTokens.forEach((tk) => {
      const tkLower = tk.toLowerCase();
      const tkNormCode = normalizeSearchCode(tk);
      const tkWords = normalizeSearchWords(tk);
      let anyForToken = false;

      const smartRes = searchStocksSmart(stockSearchIndex, tk, {
        limit: validStocks.length || 5000,
        matchCrossRefExact: false,
      });

      smartRes.displayResults.forEach((res) => {
        if (!matchesDropdownFilters(res.item)) return;
        anyForToken = true;
        if (!matchedSet.has(res.item)) {
          matchedSet.add(res.item);
          tierMap.set(res.item, res.tier);
          queryMap.set(res.item, tk);
          rankOrder.set(res.item, seq++);
        } else {
          const prevTier = tierMap.get(res.item)!;
          if (TIER_PRIORITY[res.tier] < TIER_PRIORITY[prevTier]) {
            tierMap.set(res.item, res.tier);
            queryMap.set(res.item, tk);
          }
        }
        if (res.tier === 'EXATO' && res.matchedBy === 'PN') {
          exactByPn.add(res.item);
        }
      });

      // Fallback complementar para campos operacionais específicos do Inventário (Equipamento, Fleet, Fornecedor, Local)
      if (tkNormCode || tkWords) {
        validStocks.forEach((item) => {
          if (matchedSet.has(item)) return;
          if (!matchesDropdownFilters(item)) return;
          const extraText = `${item['MACHINE BRAND & MODEL'] || ''} ${item['FLEET Nº'] || ''} ${item['SUPPLIER'] || ''} ${
            item['LOCATION'] || ''
          }`;
          const extraWords = normalizeSearchWords(extraText);
          const extraCode = normalizeSearchCode(extraText);
          const hit =
            (tkWords && extraWords.includes(tkWords)) || (tkNormCode && extraCode.includes(tkNormCode));
          if (hit) {
            anyForToken = true;
            matchedSet.add(item);
            tierMap.set(item, 'CONTEM');
            queryMap.set(item, tk);
            rankOrder.set(item, seq++);
          }
        });
      }

      if (anyForToken) {
        tokenFoundMap.set(tkLower, true);
      }
    });

    const matchedStocks = Array.from(matchedSet);
    const missingTokens = searchTokens.filter((tk) => !tokenFoundMap.get(tk.toLowerCase()));

    const notFoundItems: StockItem[] = missingTokens.map((tk, idx) => ({
      _id: `search-not-found-${tk}-${idx}`,
      _rowNumber: -99999 - idx,
      'N.S / PART NUMBER': tk,
      'DESCRIPTION / SHORT TEXT': 'Item não encontrado',
      'CATEGORIA': '—',
      'UN. M': 'UN',
      'STOCK': 0,
      'INPUT': 0,
      'OUTPUT': 0,
      'STATUS': 'Item não encontrado',
      'BRAND': '—',
      'MACHINE BRAND & MODEL': '—',
      'FLEET Nº': '—',
      'LOCATION': '—',
      'SUPPLIER': '—',
      'UNIT PRICE MZN': 0,
      'TOTAL PRICE MZN': 0,
      'UNIT PRICE EUR': 0,
      'TOTAL PRICE EUR': 0,
      notFound: true,
    } as any));

    const isDefaultSort = sortField === 'DESCRIPTION / SHORT TEXT' && sortDirection === 'asc';
    const combined = [...matchedStocks, ...notFoundItems];

    const sorted = combined.sort((a, b) => {
      if ((a as any).notFound && !(b as any).notFound) return 1;
      if (!(a as any).notFound && (b as any).notFound) return -1;

      const tA = TIER_PRIORITY[tierMap.get(a) || 'CONTEM'];
      const tB = TIER_PRIORITY[tierMap.get(b) || 'CONTEM'];
      if (tA !== tB) return tA - tB;

      // Dentro do nível EXATO, correspondência por PN fica sempre à frente da Descrição
      if (tA === 0) {
        const pA = exactByPn.has(a) ? 0 : 1;
        const pB = exactByPn.has(b) ? 0 : 1;
        if (pA !== pB) return pA - pB;
      }

      if (isDefaultSort) {
        return (rankOrder.get(a) ?? 0) - (rankOrder.get(b) ?? 0);
      }

      const valA = a[sortField] ?? '';
      const valB = b[sortField] ?? '';
      if (typeof valA === 'number' && typeof valB === 'number') {
        return sortDirection === 'asc' ? valA - valB : valB - valA;
      }
      return sortDirection === 'asc'
        ? String(valA).localeCompare(String(valB))
        : String(valB).localeCompare(String(valA));
    });

    const exactCount = matchedStocks.filter((it) => tierMap.get(it) === 'EXATO').length;
    const singleQuery = searchTokens.length === 1;

    return {
      filteredStocks: sorted,
      searchMissingTokens: missingTokens,
      searchFoundCount: matchedStocks.length,
      tierByItem: tierMap,
      matchedQueryByItem: queryMap,
      exactMatchCount: exactCount,
      hasNoExactForSingleQuery: singleQuery && matchedStocks.length > 0 && exactCount === 0,
      isSingleSearchQuery: singleQuery,
    };
  }, [
    validStocks,
    stockSearchIndex,
    debouncedSearchTerm,
    selectedCategory,
    selectedStatus,
    selectedSupplier,
    selectedForecastStatus,
    selectedAbcXyzFilter,
    sortField,
    sortDirection,
    forecastMap,
  ]);

  // Estatísticas Rápidas do Stock (com Entradas, Saídas e Saldos Físicos)
  const stockStats = useMemo(() => {
    let totalItems = safeStocks.length;
    let totalUnits = 0;
    let totalInputs = 0;
    let totalOutputs = 0;
    let stockZeroCount = 0;
    let stockBaixoCount = 0;
    let totalValueMzn = 0;
    let totalValueEur = 0;

    safeStocks.forEach((item) => {
      if (!item) return;
      const qty = Number(item.STOCK) || 0;
      const inp = Number(item.INPUT) || 0;
      const out = Number(item.OUTPUT) || 0;
      totalUnits += qty;
      totalInputs += inp;
      totalOutputs += out;

      const status = String(item['STATUS'] || (item as any)['STOCK STATUS'] || '').toUpperCase();
      if (status.includes('ZERO') || qty <= 0) {
        stockZeroCount++;
      } else if (status.includes('BAIXO') || qty < 3) {
        stockBaixoCount++;
      }
      const val = getItemMznValuation(item);
      if (val > 0) {
        totalValueMzn += val;
      }
      const valEur = getTotalEur(item);
      if (valEur > 0) {
        totalValueEur += valEur;
      }
    });

    return {
      totalItems,
      totalUnits,
      totalInputs,
      totalOutputs,
      stockZeroCount,
      stockBaixoCount,
      totalValueMzn,
      totalValueEur,
    };
  }, [safeStocks]);

  // Sincroniza largura da barra de rolagem horizontal superior
  useEffect(() => {
    const updateWidth = () => {
      if (tableContainerRef.current) {
        setTableVirtualWidth(Math.max(1600, tableContainerRef.current.scrollWidth));
      }
    };
    updateWidth();
    const timer = setTimeout(updateWidth, 150);
    return () => clearTimeout(timer);
  }, [filteredStocks, viewMode, tableZoom]);

  // Exportar dados filtrados para Excel
  const handleExportFilteredToExcel = () => {
    if (filteredStocks.length === 0) return;
    const cleanData = filteredStocks.map((item) => {
      const copy = { ...item };
      delete (copy as any)._rowNumber;
      if (!canViewFinancials) {
        delete (copy as any)['UNIT PRICE MZN'];
        delete (copy as any)['TOTAL PRICE MZN'];
        delete (copy as any)['UNIT PRICE EUR'];
        delete (copy as any)['TOTAL PRICE EUR'];
      }
      return copy;
    });
    const ws = XLSX.utils.json_to_sheet(cleanData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'STOCKS');
    XLSX.writeFile(wb, `STOCKS_EXPORT_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Cálculos de Paginação
  const totalPages = useMemo(() => {
    if (pageSize >= 999999) return 1;
    return Math.max(1, Math.ceil(filteredStocks.length / pageSize));
  }, [filteredStocks.length, pageSize]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const paginatedStocks = useMemo(() => {
    if (pageSize >= 999999) return filteredStocks;
    const startIndex = (currentPage - 1) * pageSize;
    return filteredStocks.slice(startIndex, startIndex + pageSize);
  }, [filteredStocks, currentPage, pageSize]);

  // Estado de seleção da página atual e referência para checkbox indeterminado no cabeçalho
  const isAllPageSelected =
    paginatedStocks.length > 0 &&
    paginatedStocks.every((it) => selectedItemsMap.has(getItemKey(it)));

  const isSomePageSelected =
    paginatedStocks.some((it) => selectedItemsMap.has(getItemKey(it))) && !isAllPageSelected;

  const headerCheckboxRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = isSomePageSelected;
    }
  }, [isSomePageSelected]);

  const changePage = (page: number) => {
    const target = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(target);
    tableContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Gestor de rolagem na tabela principal com throttling de alta performance
  const scrollRafId = useRef<number | null>(null);
  const lastScrollTime = useRef<number>(0);

  const handleTableScroll = () => {
    const el = tableContainerRef.current;
    if (!el) return;

    // Sincronização direta e instantânea da barra superior (zero atraso, sem re-render)
    if (topScrollRef.current && Math.abs(topScrollRef.current.scrollLeft - el.scrollLeft) > 1) {
      topScrollRef.current.scrollLeft = el.scrollLeft;
    }

    // Throttle do estado para manter a rolagem a 60 FPS lisos no telemóvel e PC
    const now = Date.now();
    if (now - lastScrollTime.current > 100) {
      lastScrollTime.current = now;
      if (scrollRafId.current) cancelAnimationFrame(scrollRafId.current);
      scrollRafId.current = requestAnimationFrame(() => {
        const maxLeft = Math.max(1, el.scrollWidth - el.clientWidth);
        const maxTop = Math.max(1, el.scrollHeight - el.clientHeight);
        const pctX = Math.min(100, Math.max(0, Math.round((el.scrollLeft / maxLeft) * 100)));

        setScrollPosition({
          percentageX: pctX,
          canScrollLeft: el.scrollLeft > 15,
          canScrollRight: el.scrollLeft < maxLeft - 15,
          canScrollTop: el.scrollTop > 15,
          canScrollBottom: el.scrollTop < maxTop - 15,
        });
      });
    }
  };

  useEffect(() => {
    return () => {
      if (scrollRafId.current) cancelAnimationFrame(scrollRafId.current);
    };
  }, []);

  // Gestor de rolagem na barra superior
  const handleTopScroll = () => {
    if (!tableContainerRef.current || !topScrollRef.current) return;
    if (Math.abs(tableContainerRef.current.scrollLeft - topScrollRef.current.scrollLeft) > 2) {
      tableContainerRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
  };

  // Funções de rolagem suave acessíveis
  const scrollHorizontal = (offset: number) => {
    tableContainerRef.current?.scrollBy({ left: offset, behavior: 'smooth' });
  };

  const scrollToExtreme = (x: 'start' | 'end', y?: 'top' | 'bottom') => {
    const el = tableContainerRef.current;
    if (!el) return;
    const left = x === 'start' ? 0 : el.scrollWidth;
    let top = el.scrollTop;
    if (y === 'top') top = 0;
    if (y === 'bottom') top = el.scrollHeight;
    el.scrollTo({ left, top, behavior: 'smooth' });
  };

  const handleScrubX = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = tableContainerRef.current;
    if (!el) return;
    const pct = Number(e.target.value);
    const maxLeft = Math.max(1, el.scrollWidth - el.clientWidth);
    el.scrollLeft = (pct / 100) * maxLeft;
  };

  const handleSort = (field: keyof StockItem) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  const getStatusBadge = (status?: string, stockQty?: number) => {
    const s = (status || '').toUpperCase();
    if (s.includes('NÃO ENCONTRADO') || s.includes('NAO ENCONTRADO') || s === 'ITEM NÃO ENCONTRADO') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-50 text-rose-700 border border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
          {t('ops.itemNotFound')}</span>
      );
    }
    if (s.includes('ZERO') || Number(stockQty) <= 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-800 border border-rose-200">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          {t('status.stockZero')}
        </span>
      );
    }
    if (s.includes('BAIXO') || (Number(stockQty) > 0 && Number(stockQty) < 3)) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-amber-100 text-amber-800 border border-amber-200">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          {t('status.stockBaixo')}
        </span>
      );
    }
    if (s.includes('NORMAL')) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          {t('status.stockNormal')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black bg-teal-100 text-teal-800 border border-teal-200">
        <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
        {t('status.stockOtimo')}
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* SECÇÃO: CLASSIFICAÇÃO ABC/XYZ & NÍVEIS PREDITIVOS DE STOCK (oculta a pedido) */}
      {false && (
      <div className="bg-white dark:bg-[#0e172a] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {t('ops.abcXyzPredictiveTitle')}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('ops.mathSizingDesc')}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-bold text-slate-500">{t('ops.filterMatrixColon')}</span>
            <select
              value={selectedAbcXyzFilter}
              onChange={(e) => setSelectedAbcXyzFilter(e.target.value)}
              className="py-1 px-2.5 text-xs bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              <option value="TODOS">{t('ops.allMatrices')}</option>
              <option value="A">{t('ops.classA')}</option>
              <option value="B">{t('ops.classB')}</option>
              <option value="C">{t('ops.classC')}</option>
              <option value="X">{t('ops.classX')}</option>
              <option value="Y">{t('ops.classY')}</option>
              <option value="Z">{t('ops.classZ')}</option>
              <option value="AX">{t('ops.matrixAX')}</option>
              <option value="AY">{t('ops.matrixAY')}</option>
              <option value="AZ">{t('ops.matrixAZ')}</option>
              <option value="BX">{t('ops.matrixBX')}</option>
              <option value="BY">{t('ops.matrixBY')}</option>
              <option value="BZ">{t('ops.matrixBZ')}</option>
              <option value="CX">{t('ops.matrixCX')}</option>
              <option value="CY">{t('ops.matrixCY')}</option>
              <option value="CZ">{t('ops.matrixCZ')}</option>
            </select>
          </div>
        </div>

        {/* CARDS DE RESUMO E SELEÇÃO RÁPIDA DE ESTADO */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'RUPTURA' ? 'TODOS' : 'RUPTURA')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'RUPTURA'
                ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 ring-1 ring-rose-500'
                : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50 hover:border-rose-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-400">{t('ops.criticalStockout')}</div>
            <div className="text-lg font-black font-mono text-rose-700 dark:text-rose-300 mt-0.5">{forecastSummary.countRuptura}</div>
            <div className="text-[10px] text-rose-600/80 dark:text-rose-400/80">{t('ops.stockBelowMin')}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'BAIXO' ? 'TODOS' : 'BAIXO')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'BAIXO'
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-500 ring-1 ring-amber-500'
                : 'bg-amber-50/40 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50 hover:border-amber-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">{t('ops.lowStock')}</div>
            <div className="text-lg font-black font-mono text-amber-700 dark:text-amber-300 mt-0.5">{forecastSummary.countBaixo}</div>
            <div className="text-[10px] text-amber-600/80 dark:text-amber-400/80">{t('ops.betweenMinRop')}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'NORMAL' ? 'TODOS' : 'NORMAL')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'NORMAL'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 ring-1 ring-emerald-500'
                : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50 hover:border-emerald-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">{t('ops.normalStock')}</div>
            <div className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">{forecastSummary.countNormal}</div>
            <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">{t('ops.betweenRopMax')}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'ALTO' ? 'TODOS' : 'ALTO')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'ALTO'
                ? 'bg-teal-50 dark:bg-teal-950/50 border-teal-500 ring-1 ring-teal-500'
                : 'bg-teal-50/40 dark:bg-teal-950/20 border-teal-200 dark:border-teal-900/50 hover:border-teal-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-teal-700 dark:text-teal-400">{t('ops.highStock')}</div>
            <div className="text-lg font-black font-mono text-teal-700 dark:text-teal-300 mt-0.5">{forecastSummary.countAlto}</div>
            <div className="text-[10px] text-teal-600/80 dark:text-teal-400/80">{t('ops.betweenMaxExcess')}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'EXCESSIVO' ? 'TODOS' : 'EXCESSIVO')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'EXCESSIVO'
                ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-500 ring-1 ring-blue-500'
                : 'bg-blue-50/40 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/50 hover:border-blue-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-400">{t('ops.excessStock')}</div>
            <div className="text-lg font-black font-mono text-blue-700 dark:text-blue-300 mt-0.5">{forecastSummary.countExcessivo}</div>
            <div className="text-[10px] text-blue-600/80 dark:text-blue-400/80">{t('ops.gtExcessLimit')}</div>
          </button>

          <button
            type="button"
            onClick={() => setSelectedForecastStatus(selectedForecastStatus === 'SEM_MOVIMENTO' ? 'TODOS' : 'SEM_MOVIMENTO')}
            className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
              selectedForecastStatus === 'SEM_MOVIMENTO'
                ? 'bg-slate-100 dark:bg-slate-800 border-slate-500 ring-1 ring-slate-500'
                : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 hover:border-slate-400'
            }`}
          >
            <div className="text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">{t('ops.noMovement')}</div>
            <div className="text-lg font-black font-mono text-slate-800 dark:text-slate-200 mt-0.5">{forecastSummary.countSemMov}</div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">{t('ops.noExitsOver180d')}</div>
          </button>
        </div>
      </div>
      )}

      {/* Table or Empty State */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {safeStocks.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              <Database className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-800">
              {userRole === 'ADMIN'
                ? t('inventory.waitingSync')
                : t('ops.waitingForData')}
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {userRole === 'ADMIN'
                ? t('inventory.waitingSyncDesc')
                : t('ops.noStockLoadedManager')}
            </p>
            {userRole === 'ADMIN' && onSync && (
              <button
                onClick={onSync}
                className="px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-md shadow-blue-500/20 transition cursor-pointer"
              >
                {t('inventory.syncNow')}
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col">
            {/* Barra de Navegação Acessível com Pesquisa, Zoom e Ações Integradas (IDÊNTICA À RDA, ENTRADAS E SAÍDAS) */}
            <div className="bg-slate-900 text-white px-4 py-3 rounded-t-2xl flex flex-wrap items-center justify-between gap-3 select-none border-b border-slate-800">
              {/* Lado Esquerdo: Identificador + Contagem de Artigos + Paginação Rápida */}
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-400 flex items-center justify-center shrink-0">
                  <MoveHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold tracking-tight text-white">
                      {t('ops.accessibleStockNav')}</span>
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-mono font-semibold border border-blue-500/30">
                      {filteredStocks.length} {t('cat.totalItems')} {totalPages > 1 ? `(Pág. ${currentPage}/${totalPages})` : ''}
                    </span>

                    {/* Badge do Armazém Ativo */}
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border flex items-center gap-1 ${
                      activeWarehouseContext === 'AFUNGI'
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                        : activeWarehouseContext === 'MAPUTO'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                        : activeWarehouseContext === 'PEMBA'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                        : 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                    }`}>
                      {activeWarehouseContext === 'AFUNGI'
                        ? t('ops.afungiWhEmoji')
                        : activeWarehouseContext === 'MAPUTO'
                        ? t('ops.maputoWhEmoji')
                        : activeWarehouseContext === 'PEMBA'
                        ? t('ops.pembaWhEmoji')
                        : t('b5.mzAllWarehouses')}
                    </span>

                    {/* Seletor de Escopo: Armazém Atual vs Stock Unificado de Todos os Armazéns */}
                    <div className="inline-flex rounded-lg border border-slate-700 p-0.5 bg-slate-800 shrink-0">
                      <button
                        type="button"
                        onClick={() => setStockScope('CURRENT')}
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition cursor-pointer flex items-center gap-1 ${
                          stockScope === 'CURRENT'
                            ? 'bg-blue-600 text-white font-bold shadow-xs'
                            : 'text-slate-300 hover:text-white'
                        }`}
                        title={t('ops.viewSelectedWhTooltip')}
                      >
                        <Boxes className="w-3 h-3" />
                        <span>{t('ops.currentWarehouse')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStockScope('ALL_UNIFIED')}
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded-md transition cursor-pointer flex items-center gap-1 ${
                          stockScope === 'ALL_UNIFIED'
                            ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                            : 'text-slate-300 hover:text-white'
                        }`}
                        title={t('ops.unifyStockTooltip')}
                      >
                        <Building2 className="w-3 h-3 text-amber-400" />
                        <span>{t('ops.unifiedStockParen')}{unifiedStocks.length})</span>
                      </button>
                    </div>

                    {totalPages > 1 && (
                      <div className="flex items-center gap-0.5 bg-slate-800 px-1 py-0.5 rounded-lg border border-slate-700">
                        <button
                          type="button"
                          onClick={() => changePage(currentPage - 1)}
                          disabled={currentPage === 1}
                          className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30 transition cursor-pointer"
                          title={t('ops.prevPage')}
                        >
                          <ChevronLeft className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] font-mono font-bold text-slate-200 px-1">
                          {currentPage}/{totalPages}
                        </span>
                        <button
                          type="button"
                          onClick={() => changePage(currentPage + 1)}
                          disabled={currentPage === totalPages}
                          className="p-1 rounded text-slate-300 hover:text-white disabled:opacity-30 transition cursor-pointer"
                          title={t('ops.nextPage')}
                        >
                          <ChevronRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Lado Direito: Zoom + Pesquisa + Filtros + Visualização + Ações */}
              <div className="flex items-center gap-2 flex-wrap">
                {/* Painel de Zoom do Visor */}
                <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-700/80 shadow-2xs">
                  <span className="text-[10px] text-blue-300 font-extrabold flex items-center gap-1 mr-0.5">
                    <ZoomIn className="w-3.5 h-3.5 text-blue-400" />
                    <span>Zoom:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleZoomChange(tableZoom - 5)}
                    disabled={tableZoom <= 50}
                    className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-blue-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
                    title={t('ops.zoomOut')}
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="font-mono text-xs font-black text-white min-w-[36px] text-center bg-slate-900/80 px-1.5 py-0.5 rounded border border-slate-700">
                    {tableZoom}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleZoomChange(tableZoom + 5)}
                    disabled={tableZoom >= 140}
                    className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-blue-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
                    title={t('ops.zoomIn')}
                  >
                    <Plus className="w-3 h-3" />
                  </button>

                  {/* Presets Rápidos de Zoom */}
                  <div className="flex items-center gap-1 pl-1 border-l border-slate-700">
                    {[70, 85, 100, 115].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleZoomChange(preset)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold transition cursor-pointer ${
                          tableZoom === preset
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700 hover:text-white'
                        }`}
                        title={`Definir zoom para ${preset}%`}
                      >
                        {preset}%
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => handleZoomChange(85)}
                      className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-700 transition cursor-pointer"
                      title={t('ops.resetZoom85')}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Caixa de Pesquisa Integrada */}
                <div className="relative min-w-[190px] sm:min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const cleaned = cleanScannerInput(searchTerm);
                        if (cleaned !== searchTerm) setSearchTerm(cleaned);
                      }
                    }}
                    placeholder={t('ops.searchItemPnBrand')}
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800 hover:bg-slate-700/80 focus:bg-slate-950 text-white placeholder:text-slate-400 rounded-lg border border-slate-700 focus:border-blue-500 outline-none transition"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onClick={() => setSearchTerm('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                      title={t('rdaTracking.clearSearch')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {/* Filtro por Categoria */}
                <select
                  value={selectedCategory}
                  onChange={(e) => setSelectedCategory(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer max-w-[140px]"
                  title={t('cat.filterTitle')}
                >
                  <option value="TODAS">{t('inventory.allCategories')}</option>
                  {STOCK_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                {/* Filtro por Status */}
                <select
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer max-w-[140px]"
                  title={t('ops.filterByStockStatus')}
                >
                  <option value="TODOS">{t('inventory.allStatuses')}</option>
                  <option value="STOCK ZERO">{t('inventory.statusZero')}</option>
                  <option value="STOCK BAIXO">{t('inventory.statusBaixo')}</option>
                  <option value="STOCK NORMAL">{t('inventory.statusNormal')}</option>
                  <option value="STOCK ÓTIMO">{t('inventory.statusOtimo')}</option>
                </select>

                {/* Filtro por Fornecedor */}
                <select
                  value={selectedSupplier}
                  onChange={(e) => setSelectedSupplier(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer max-w-[140px]"
                  title={t('ops.filterBySupplierCap')}
                >
                  <option value="TODOS">{t('ops.supplierParen')}{uniqueSuppliers.length})</option>
                  {uniqueSuppliers.map((sup) => (
                    <option key={sup} value={sup}>
                      {sup}
                    </option>
                  ))}
                </select>

                {/* Modo de Visualização */}
                <div className="inline-flex rounded-lg border border-slate-700 p-0.5 bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setViewMode('standard')}
                    className={`px-2 py-1 text-[10.5px] font-semibold rounded-md transition cursor-pointer ${
                      viewMode === 'standard' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t('ops.compact')}</button>
                  <button
                    type="button"
                    onClick={() => setViewMode('full')}
                    className={`px-2 py-1 text-[10.5px] font-semibold rounded-md transition cursor-pointer ${
                      viewMode === 'full' ? 'bg-blue-600 text-white font-bold shadow-xs' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {t('ops.allDetails')}</button>
                </div>

                {/* Botão Exportar Excel */}
                <button
                  type="button"
                  onClick={handleExportFilteredToExcel}
                  disabled={filteredStocks.length === 0}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 disabled:opacity-40 cursor-pointer"
                  title={t('ops.exportFilteredStockExcel')}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('export.excel')}</span>
                </button>

                {/* Descarregar Ficheiro Principal Mestre Excel */}
                <a
                  href="/api/download-master-excel"
                  download
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition border border-slate-700 cursor-pointer"
                  title={t('ops.downloadMasterExcelFull')}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden xl:inline">{t('ops.masterDbXlsx')}</span>
                </a>

                {/* Botão Rápido Selecionar Todos / Desmarcar */}
                <button
                  type="button"
                  onClick={selectedCount > 0 ? handleClearSelection : handleSelectAllFiltered}
                  disabled={filteredStocks.length === 0}
                  className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition border cursor-pointer ${
                    selectedCount > 0
                      ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-500 font-bold shadow-xs'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border-slate-700 disabled:opacity-40'
                  }`}
                  title={selectedCount > 0 ? t('ops.uncheckAllSelected') : `Selecionar todos os ${filteredStocks.length} artigos filtrados`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{selectedCount > 0 ? `${selectedCount} Sel.` : t('ops.select')}</span>
                </button>

                {/* Botão Exportar PDF dos Itens Selecionados ou Filtrados */}
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={selectedCount === 0 && filteredStocks.length === 0}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition border cursor-pointer ${
                    selectedCount > 0
                      ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 shadow-xs ring-2 ring-rose-400/40'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border-slate-700 disabled:opacity-40'
                  }`}
                  title={
                    selectedCount > 0
                      ? `Exportar os ${selectedCount} itens selecionados para PDF`
                      : t('ops.exportFilteredPdf')
                  }
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{selectedCount > 0 ? `PDF (${selectedCount})` : t('ops.exportPdf')}</span>
                </button>

                {/* Botão Auditoria Física Cíclica (Apenas ADMIN e SUPERVISOR - Indisponível para Storekeeper) */}
                {canAccessPhysicalAudit && (
                  <button
                    type="button"
                    onClick={() => setIsPhysicalAuditOpen(true)}
                    disabled={safeStocks.length === 0}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black rounded-lg transition border bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-500 hover:to-amber-500 text-white border-orange-500 shadow-xs ring-2 ring-orange-500/30 cursor-pointer active:scale-95"
                    title={t('ops.physicalAuditBatchTooltip')}
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>{t('audit.button')}</span>
                  </button>
                )}

                {/* Botão de Atualizar Ficheiro / Dados (Ultra prático no Celular e PC) */}
                {hasUpdateAvailable ? (
                  <button
                    type="button"
                    onClick={onApplyUpdate}
                    disabled={isApplyingUpdate}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-xs ring-2 ring-emerald-400/50 animate-pulse cursor-pointer"
                    title={t('ops.newStockVersionAvailable')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
                    <span>{isApplyingUpdate ? t('settings.updating') : t('ops.updateFile')}</span>
                    <span className="bg-amber-400 text-slate-950 text-[9px] px-1 py-0.2 rounded font-extrabold uppercase">
                      {t('common.new')}</span>
                  </button>
                ) : userRole === 'ADMIN' && onSync ? (
                  <button
                    type="button"
                    onClick={onSync}
                    disabled={isSyncing}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition shadow-xs disabled:opacity-60 cursor-pointer"
                    title={t('ops.syncWithSheets')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">{isSyncing ? t('settings.updating') : t('inventory.syncSheet')}</span>
                  </button>
                ) : onApplyUpdate ? (
                  <button
                    type="button"
                    onClick={onApplyUpdate}
                    disabled={isSyncing || isApplyingUpdate}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 disabled:opacity-50 cursor-pointer"
                    title={t('ops.reloadStockTooltip')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing || isApplyingUpdate ? 'animate-spin text-blue-400' : 'text-slate-400'}`} />
                    <span className="hidden sm:inline">
                      {isApplyingUpdate || isSyncing ? t('settings.updating') : t('topbar.updateData')}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Sub-barra de Rolagem Rápida e Navegação de Colunas */}
            <div className="bg-slate-900/90 text-white px-4 py-2 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 text-xs select-none">
              {/* Controlos de Rolagem por Botões */}
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[10px] text-slate-400 font-semibold mr-1">{t('ops.scrollColon')}</span>
                <button
                  type="button"
                  onClick={() => scrollToExtreme('start')}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollToStartTooltip')}
                >
                  <ChevronsLeft className="w-3 h-3" />
                  <span>{t('bottomNav.home')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollHorizontal(-350)}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollLeftTooltip')}
                >
                  <ChevronLeft className="w-3 h-3" />
                  <span>{t('ops.left')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollHorizontal(350)}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollRightTooltip')}
                >
                  <span>{t('ops.right')}</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollToExtreme('end')}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollToEndTooltip')}
                >
                  <span>Fim</span>
                  <ChevronsRight className="w-3 h-3" />
                </button>

                <div className="h-4 w-px bg-slate-700 mx-0.5 hidden sm:block" />

                <button
                  type="button"
                  onClick={() => scrollToExtreme('start', 'top')}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollTopTooltip')}
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>Topo</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollToExtreme('start', 'bottom')}
                  className="px-2 py-1 text-[10px] font-bold bg-slate-800 hover:bg-blue-600 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 flex items-center gap-1 cursor-pointer"
                  title={t('ops.scrollBottomTooltip')}
                >
                  <ArrowDown className="w-3 h-3" />
                  <span>Fundo</span>
                </button>
              </div>

              {/* Slider Interativo de Posição Horizontal */}
              <div className="flex items-center gap-2 min-w-[180px] bg-slate-800/80 px-2.5 py-1 rounded-xl border border-slate-700">
                <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <div className="flex-1 flex flex-col">
                  <span className="text-[9px] text-slate-400 font-semibold leading-none mb-1">{t('ops.horizontalPosColon')}</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={scrollPosition.percentageX}
                    onChange={handleScrubX}
                    className="w-full accent-blue-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg"
                    title={t('ops.dragHorizontalTable')}
                  />
                </div>
                <span className="text-xs font-mono font-extrabold text-blue-400 min-w-[32px] text-right">
                  {scrollPosition.percentageX}%
                </span>
              </div>
            </div>

            {/* Barra de rolagem horizontal superior sincronizada */}
            <div
              ref={topScrollRef}
              onScroll={handleTopScroll}
              className="overflow-x-auto accessible-scrollbar bg-slate-100 border-b border-slate-200 h-3.5"
              title={t('ops.topScrollBarTooltip')}
            >
              <div style={{ width: `${tableVirtualWidth}px`, height: '1px' }} />
            </div>

            {/* Barra de Estado de Correspondência Exata / Itens Parecidos */}
            {isSingleSearchQuery && exactMatchCount > 0 && (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-800/70 px-4 py-2 flex items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {t('ops.exactMatchParen')}{exactMatchCount}{t('ops.prioritizedTopFor')}{' '}
                    <strong className="font-mono">"{cleanScannerInput(debouncedSearchTerm)}"</strong>.
                  </span>
                </div>
              </div>
            )}

            {hasNoExactForSingleQuery && (
              <div className="bg-amber-50/90 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 px-4 py-2 flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  {t('ops.noExactMatchFor')} <strong className="font-mono">"{cleanScannerInput(debouncedSearchTerm)}"</strong>{t('ops.similarItemsDot')}</span>
              </div>
            )}

            {/* Barra de Aviso: Pesquisa Preservada e Itens Não Encontrados */}
            {searchMissingTokens.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200 animate-in fade-in">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>{t('ops.preservedSearchColon')}</strong> {t('ops.wereFound')} <strong>{searchFoundCount}</strong> {t('ops.itemsInInventory')}{' '}
                    <strong>{searchMissingTokens.length}</strong> {searchMissingTokens.length === 1 ? t('ops.requestedItemNotFound') : t('ops.requestedItemsNotFound')} e {searchMissingTokens.length === 1 ? t('ops.isRegistered') : t('ops.areRegistered')} {t('ops.inResultAs')} <strong className="text-rose-700 dark:text-rose-400">{t('ops.itemNotFoundQuoted')}</strong> {t('ops.noOmissionsSimulated')}</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {searchMissingTokens.map((tk) => (
                    <span key={tk} className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[10px] font-mono font-bold">
                      {tk}{t('ops.colonItemNotFound')}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Barra Destacada de Seleção Múltipla com Checkboxes */}
            {selectedCount > 0 && (
              <div className="bg-gradient-to-r from-blue-900 via-slate-900 to-indigo-950 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 border-b border-blue-800 text-xs shadow-md animate-in fade-in select-none">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                    <CheckSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm text-white">
                        {selectedCount} {selectedCount === 1 ? t('ops.selectedItemSingular') : t('ops.selectedItemsPlural')}
                      </span>
                      <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-400/30">
                        {Math.round((selectedCount / (filteredStocks.length || 1)) * 100)}{t('ops.pctOfFiltered')}</span>
                    </div>
                    <p className="text-[10.5px] text-blue-200/80">
                      {t('ops.useCheckboxesHint')}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={handleToggleSelectPage}
                    className="px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition border border-slate-700 cursor-pointer"
                    title={t('ops.toggleSelectAllPage')}
                  >
                    {isAllPageSelected ? t('ops.uncheckPage') : t('ops.selectPage')}
                  </button>

                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="px-2.5 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition shadow-xs cursor-pointer"
                    title={`Selecionar todos os ${filteredStocks.length} artigos filtrados`}
                  >
                    {t('ops.selectAllParen')}{filteredStocks.length})
                  </button>

                  <button
                    type="button"
                    onClick={handleClearSelection}
                    className="px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-200 rounded-lg transition border border-slate-700 cursor-pointer"
                    title={t('ops.clearCurrentSelection')}
                  >
                    {t('common.clear')}</button>

                  <div className="h-4 w-px bg-slate-700 mx-1 hidden sm:block" />

                  <button
                    type="button"
                    onClick={handleExportPdf}
                    disabled={isExportingPdf}
                    className="px-3.5 py-1.5 text-xs font-black bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition shadow-sm ring-2 ring-rose-400/50 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title={t('ops.exportSelectedPdfShort')}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isExportingPdf ? t('ops.generatingPdfDots') : `Exportar PDF (${selectedCount})`}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Container Principal da Tabela com Rolagem Vertical e Horizontal Acessível */}
            <div
              ref={tableContainerRef}
              onScroll={handleTableScroll}
              className="max-h-[66vh] overflow-auto accessible-scrollbar relative bg-white"
            >
              {filteredStocks.length === 0 ? (
                <div className="py-16 text-center text-xs text-slate-500 space-y-2">
                  <Database className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="font-semibold text-slate-700">
                    {t('inventory.noFilteredItems')}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedCategory('TODAS');
                      setSelectedStatus('TODOS');
                      setSelectedSupplier('TODOS');
                    }}
                    className="text-blue-600 hover:underline font-bold cursor-pointer"
                  >
                    {t('ops.clearFilters')}</button>
                </div>
              ) : (
                <table
                className={`w-full text-left border-collapse text-[11px] transition-[zoom] duration-150 ${
                  viewMode === 'full' ? 'min-w-[2450px]' : 'min-w-[2000px]'
                }`}
                style={{ zoom: `${tableZoom}%` }}
              >
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[9px] select-none">
                    {/* Checkbox de Seleção Múltipla - FIXA À ESQUERDA (0px) */}
                    <th className="sticky left-0 top-0 z-40 bg-slate-100 py-2 px-2 text-center w-[50px] min-w-[50px] max-w-[50px] border-r border-slate-200 select-none shadow-xs">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <input
                          type="checkbox"
                          ref={headerCheckboxRef}
                          checked={isAllPageSelected}
                          onChange={handleToggleSelectPage}
                          className="w-4 h-4 rounded text-blue-600 accent-blue-600 border-slate-300 focus:ring-2 focus:ring-blue-500 cursor-pointer transition"
                          title={isAllPageSelected ? t('ops.uncheckAllPage') : t('ops.selectAllThisPageTooltip')}
                          aria-label={t('ops.selectAllPageTooltip')}
                        />
                        <span className="text-[8px] font-bold text-slate-500 uppercase leading-none">Sel.</span>
                      </div>
                    </th>

                    {/* Descrição / Material - FIXA À ESQUERDA (50px) */}
                    <th
                      onClick={() => handleSort('DESCRIPTION / SHORT TEXT')}
                      className="sticky left-[50px] top-0 z-30 bg-slate-100 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-blue-50 transition select-none border-r border-slate-200 shadow-xs group min-w-[240px]"
                      title={t('ops.sortDesc')}
                    >
                      <div className="flex items-center gap-1.5">
                        <ArrowUpDown className="w-3 h-3 text-blue-600 group-hover:scale-110 transition-transform" />
                        <span>{t('table.description')}</span>
                        {sortField === 'DESCRIPTION / SHORT TEXT' && (
                          <span className="text-[8.5px] px-1 py-0.5 rounded bg-blue-100 text-blue-800 font-black">
                            {sortDirection === 'asc' ? 'A → Z' : 'Z → A'}
                          </span>
                        )}
                      </div>
                    </th>

                    {/* Part Number */}
                    <th
                      onClick={() => handleSort('N.S / PART NUMBER')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[115px]"
                      title={t('ops.sortPn')}
                    >
                      <div className="flex items-center gap-1">
                        <span>{t('table.partNumber')}</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Cross Reference */}
                    <th
                      onClick={() => handleSort('CROSS REFERENCE')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[125px]"
                      title={t('ops.sortCrossRef')}
                    >
                      <div className="flex items-center gap-1">
                        <span>Cross Reference</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Marca */}
                    <th
                      onClick={() => handleSort('BRAND')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[95px]"
                      title={t('ops.sortBrand')}
                    >
                      <div className="flex items-center gap-1">
                        <span>{t('table.brand')}</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Equipamento / Aplicação */}
                    <th
                      onClick={() => handleSort('MACHINE BRAND & MODEL')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[160px]"
                      title={t('ops.sortEquipType')}
                    >
                      <div className="flex items-center gap-1">
                        <Wrench className="w-3 h-3 text-slate-400" />
                        <span>{t('ops.equipApplication')}</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Fleet Nº */}
                    <th
                      onClick={() => handleSort('FLEET Nº')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[100px]"
                      title={t('ops.sortFleet')}
                    >
                      <div className="flex items-center gap-1">
                        <Hash className="w-3 h-3 text-slate-400" />
                        <span>Fleet Nº</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Movimentação: Header com 'Movimento' no topo e 'Entrada' / 'Saída' embaixo */}
                    <th className="sticky top-0 z-20 bg-slate-100/95 dark:bg-slate-800 py-1.5 px-2.5 whitespace-nowrap text-slate-800 dark:text-slate-200 shadow-xs min-w-[145px] text-center">
                      <div className="flex flex-col items-center justify-center gap-1">
                        <div className="flex items-center gap-1 font-black text-[10.5px] text-slate-900 dark:text-white uppercase tracking-wider">
                          <Activity className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                          <span>{t('ops.movement')}</span>
                        </div>
                        <div className="flex items-center justify-center gap-1.5 text-[9px] font-bold">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSort('INPUT');
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/80 cursor-pointer transition"
                            title={t('ops.sortByInput')}
                          >
                            <ArrowDownLeft className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>{t('dynamic.movement.entry')}</span>
                            {sortField === 'INPUT' && (
                              <ArrowUpDown className="w-2.5 h-2.5 text-emerald-700 dark:text-emerald-300 ml-0.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSort('OUTPUT');
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 dark:hover:bg-amber-900/60 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/80 cursor-pointer transition"
                            title={t('ops.sortByOutput')}
                          >
                            <ArrowUpRight className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>{t('dynamic.movement.exit')}</span>
                            {sortField === 'OUTPUT' && (
                              <ArrowUpDown className="w-2.5 h-2.5 text-amber-700 dark:text-amber-300 ml-0.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    </th>

                    {/* Stock Físico */}
                    <th
                      onClick={() => handleSort('STOCK')}
                      className="sticky top-0 z-20 bg-emerald-50/90 py-2 px-2.5 whitespace-nowrap text-right text-emerald-950 border-x border-emerald-200/60 shadow-xs cursor-pointer hover:bg-emerald-100/90 min-w-[110px]"
                      title={t('ops.sortStockQty')}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>{t('table.stock')}</span>
                        <ArrowUpDown className="w-3 h-3 text-emerald-700" />
                      </div>
                    </th>

                    {/* Disponibilidade Multi-Armazém (Pemba · Afungi · Maputo) */}
                    <th className="sticky top-0 z-20 bg-linear-to-r from-indigo-50/95 via-purple-50/95 to-indigo-50/95 dark:from-indigo-950 dark:via-purple-950 dark:to-indigo-950 py-1.5 px-3 whitespace-nowrap text-center text-indigo-950 dark:text-indigo-200 border-r border-indigo-200/80 dark:border-indigo-800 shadow-xs min-w-[250px]">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <div className="flex items-center gap-1 font-black text-[10px] text-indigo-950 dark:text-indigo-300">
                          <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{t('ops.otherWarehousesList')}</span>
                        </div>
                        <span className="text-[8.5px] font-bold text-indigo-600 dark:text-indigo-400">
                          {t('ops.crossStockTransfer')}</span>
                      </div>
                    </th>

                    {/* Status do Stock */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-center whitespace-nowrap shadow-xs min-w-[105px]">
                      {t('table.status')}
                    </th>

                    {/* Classificação ABC/XYZ & Estado Preditivo */}
                    <th className="sticky top-0 z-20 bg-purple-50/90 dark:bg-purple-950/80 py-2 px-2.5 text-center whitespace-nowrap text-purple-950 dark:text-purple-200 border-x border-purple-200 dark:border-purple-800 shadow-xs min-w-[170px]">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <span className="font-extrabold text-[10px] uppercase tracking-wider">{t('ops.abcXyzMatrixPredictive')}</span>
                        <span className="text-[8.5px] font-semibold text-purple-700 dark:text-purple-300">{t('ops.sigmaCalcLevels')}</span>
                      </div>
                    </th>

                    {/* Preços MZN e EUR - Visíveis exclusivamente para Admin e Gestão de Armazém */}
                    {canViewFinancials && (
                      <>
                        <th
                          onClick={() => handleSort('UNIT PRICE MZN')}
                          className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[125px]"
                          title={t('ops.sortUnitMzn')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>{t('table.unitPriceMzn')}</span>
                            <ArrowUpDown className="w-3 h-3 text-slate-400" />
                          </div>
                        </th>

                        <th
                          onClick={() => handleSort('TOTAL PRICE MZN')}
                          className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[130px]"
                          title={t('ops.sortTotalMzn')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>{t('ops.totalPriceMzn')}</span>
                            <ArrowUpDown className="w-3 h-3 text-slate-400" />
                          </div>
                        </th>

                        <th
                          onClick={() => handleSort('UNIT PRICE EUR')}
                          className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[120px]"
                          title={t('ops.sortUnitEur')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>{t('table.unitPriceEur')}</span>
                            <ArrowUpDown className="w-3 h-3 text-slate-400" />
                          </div>
                        </th>

                        <th
                          onClick={() => handleSort('TOTAL PRICE EUR')}
                          className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[125px]"
                          title={t('ops.sortTotalEur')}
                        >
                          <div className="flex items-center justify-end gap-1">
                            <span>{t('ops.totalPriceEur')}</span>
                            <ArrowUpDown className="w-3 h-3 text-slate-400" />
                          </div>
                        </th>
                      </>
                    )}

                    {/* Fornecedor */}
                    <th
                      onClick={() => handleSort('SUPPLIER')}
                      className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-slate-100 shadow-xs min-w-[145px]"
                      title={t('ops.sortSupplier')}
                    >
                      <div className="flex items-center gap-1">
                        <Building2 className="w-3 h-3 text-slate-400" />
                        <span>{t('inv.supplier')}</span>
                        <ArrowUpDown className="w-3 h-3 text-slate-400" />
                      </div>
                    </th>

                    {/* Localização */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs min-w-[105px]">
                      {t('table.location')}
                    </th>

                    {/* Colunas do Modo Todos os Detalhes */}
                    {viewMode === 'full' && (
                      <>
                        <th
                          onClick={() => handleSort('INPUT')}
                          className="sticky top-0 z-20 bg-blue-50/80 py-2 px-2.5 text-center whitespace-nowrap text-blue-900 border-x border-blue-200/60 shadow-xs cursor-pointer hover:bg-blue-100/80 min-w-[100px]"
                          title={t('ops.sortInput')}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>{t('ops.entriesInput')}</span>
                            <ArrowUpDown className="w-3 h-3 text-blue-700" />
                          </div>
                        </th>
                        <th
                          onClick={() => handleSort('OUTPUT')}
                          className="sticky top-0 z-20 bg-amber-50/80 py-2 px-2.5 text-center whitespace-nowrap text-amber-900 border-r border-amber-200/60 shadow-xs cursor-pointer hover:bg-amber-100/80 min-w-[100px]"
                          title={t('ops.sortOutput')}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <span>{t('ops.exitsOutput')}</span>
                            <ArrowUpDown className="w-3 h-3 text-amber-700" />
                          </div>
                        </th>
                        {canViewFinancials && (
                          <>
                            <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap shadow-xs min-w-[110px]">
                              {t('table.unitPriceEur')}</th>
                            <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 text-right whitespace-nowrap shadow-xs min-w-[115px]">
                              {t('ops.totalPriceEur')}</th>
                          </>
                        )}
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs min-w-[130px]">
                          {t('table.category')}
                        </th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs min-w-[130px]">
                          {t('ops.crossRefShort')}</th>
                      </>
                    )}

                    {/* Ações - FIXA À DIREITA */}
                    <th className="sticky top-0 right-0 z-30 bg-slate-100 py-2 px-2.5 text-center whitespace-nowrap border-l border-slate-200 shadow-xs min-w-[90px]">
                      {t('table.actions')}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredStocks.length === 0 && (
                    <tr>
                      <td colSpan={25} className="py-14 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                          <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
                            <Search className="w-6 h-6" />
                          </div>
                          <p className="font-bold text-sm text-slate-800">{t('table.noItems')}</p>
                          <p className="text-xs text-slate-500 text-center">
                            {searchTerm ? `Não foram encontrados artigos com "${searchTerm}".` : t('ops.noItemsForFilters')}
                          </p>
                          {searchTerm && (
                            <button
                              type="button"
                              onClick={() => setSearchTerm('')}
                              className="mt-2 px-3.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 rounded-lg text-xs font-bold transition cursor-pointer border border-blue-200/60"
                            >
                              {t('ops.clearSearchCap')}</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                  {paginatedStocks.map((item, indexInPage) => {
                    const idx = (pageSize >= 999999 ? 0 : (currentPage - 1) * pageSize) + indexInPage;
                    const stockQty = Number(item.STOCK) || 0;
                    const unitMzn = Number(item['UNIT PRICE MZN']) || 0;
                    const totalMzn = Number(item['TOTAL PRICE MZN']) || (stockQty * (Number(item['UNIT PRICE MZN']) || 0));
                    const totalEur = getTotalEur(item);
                    const unitEur = Number(item['UNIT PRICE EUR']) || (stockQty > 0 ? totalEur / stockQty : 0);
                    const itemKey = getItemKey(item);
                    const isSelected = selectedItemsMap.has(itemKey);
                    const rowTier = debouncedSearchTerm.trim() ? tierByItem.get(item) : undefined;
                    const activeHighlightQuery = debouncedSearchTerm.trim()
                      ? matchedQueryByItem.get(item) || cleanScannerInput(debouncedSearchTerm)
                      : '';

                    return (
                      <tr
                        key={`${itemKey}_${idx}`}
                        onClick={() => setSelectedItem(item)}
                        className={`transition cursor-pointer group ${
                          isSelected
                            ? 'bg-blue-50/90 border-l-4 border-l-blue-600'
                            : rowTier === 'EXATO'
                            ? 'bg-emerald-50/35 hover:bg-emerald-50/60'
                            : 'hover:bg-blue-50/50'
                        }`}
                      >
                        {/* Checkbox de Seleção Individual - FIXA À ESQUERDA (0px) */}
                        <td
                          className={`sticky left-0 z-20 py-2 px-2 text-center w-[50px] min-w-[50px] max-w-[50px] border-r border-slate-200 select-none transition-colors ${
                            isSelected ? 'bg-blue-100 text-blue-900' : 'bg-white group-hover:bg-blue-50/80'
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleItem(item);
                          }}
                          title={isSelected ? t('ops.clickUncheckItem') : t('ops.clickSelectExport')}
                        >
                          <div className="flex items-center justify-center w-full h-full">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                e.stopPropagation();
                                handleToggleItem(item);
                              }}
                              className="w-4 h-4 rounded text-blue-600 accent-blue-600 border-slate-300 focus:ring-2 focus:ring-blue-500 cursor-pointer transition-transform hover:scale-110"
                              title={isSelected ? t('ops.uncheckThisItem') : t('ops.selectExportTooltip')}
                              aria-label={`Selecionar ${item['DESCRIPTION / SHORT TEXT'] || 'artigo'}`}
                            />
                          </div>
                        </td>

                        {/* Descrição / Material - FIXA À ESQUERDA (50px) */}
                        <td className={`sticky left-[50px] z-10 py-1.5 px-2.5 font-bold text-slate-900 border-r border-slate-200 shadow-xs min-w-[240px] max-w-sm ${
                          isSelected ? 'bg-blue-50/90 text-blue-950 font-black' : 'bg-white group-hover:bg-blue-50'
                        }`}>
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded bg-slate-100 group-hover:bg-blue-100 text-slate-500 group-hover:text-blue-800 text-[9px] font-black flex items-center justify-center shrink-0 border border-slate-200"
                              title={`Posição na lista: ${idx + 1}`}
                            >
                              {idx + 1}
                            </span>
                            {rowTier === 'EXATO' && (
                              <span
                                className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase text-emerald-700 shrink-0"
                                title={t('ops.exactMatch')}
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Exato
                              </span>
                            )}
                            <span className="group-hover:underline text-[11px] tracking-tight font-bold text-slate-900 truncate" title={item['DESCRIPTION / SHORT TEXT']}>
                              {(item as any).notFound || item['DESCRIPTION / SHORT TEXT'] === 'Item não encontrado' ? (
                                <span className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 font-bold italic">
                                  <span className="px-1.5 py-0.2 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 text-[9px] font-black border border-rose-300 dark:border-rose-800">
                                    {t('ops.notFoundUpper')}</span>
                                  {t('ops.itemNotFound')}</span>
                              ) : (
                                <HighlightText text={String(item['DESCRIPTION / SHORT TEXT'] || '')} query={activeHighlightQuery} />
                              )}
                            </span>
                          </div>
                        </td>

                        {/* Part Number */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {item['N.S / PART NUMBER'] ? (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${(item as any).notFound || item['DESCRIPTION / SHORT TEXT'] === 'Item não encontrado' ? 'bg-rose-50 text-rose-800 border-rose-300 font-bold' : 'bg-slate-100 text-slate-800 border-slate-200/60'}`}>
                              <HighlightText text={String(item['N.S / PART NUMBER'])} query={activeHighlightQuery} />
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* Cross Reference */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-600 whitespace-nowrap text-[10.5px]">
                          {item['CROSS REFERENCE'] ? (
                            <span className="bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded text-[10px] font-bold text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/80">
                              <HighlightText text={String(item['CROSS REFERENCE'])} query={activeHighlightQuery} />
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* Marca */}
                        <td className="py-1.5 px-2.5 text-slate-600 whitespace-nowrap font-medium">
                          {item['BRAND'] ? (
                            <HighlightText text={String(item['BRAND'])} query={activeHighlightQuery} />
                          ) : (
                            '--'
                          )}
                        </td>

                        {/* Equipamento / Aplicação */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap max-w-[170px]">
                          <div className="flex items-center gap-1.5" title={item['MACHINE BRAND & MODEL'] || t('ops.unspecifiedMasc')}>
                            <Wrench className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span className="font-semibold text-slate-800 text-[10.5px] truncate">
                              {item['MACHINE BRAND & MODEL'] ? (
                                <HighlightText text={String(item['MACHINE BRAND & MODEL'])} query={activeHighlightQuery} />
                              ) : (
                                '--'
                              )}
                            </span>
                          </div>
                        </td>

                        {/* Fleet Nº */}
                        <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">
                          {item['FLEET Nº'] ? (
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200/80">
                              <HighlightText text={String(item['FLEET Nº'])} query={activeHighlightQuery} />
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* Movimento: Entrada em cima e Saída embaixo */}
                        <td className="py-1 px-2 whitespace-nowrap">
                          <div className="flex flex-col gap-1 min-w-[130px]">
                            <div className="flex items-center justify-between gap-1.5 text-[9.5px] font-mono font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-200/70 dark:border-emerald-800/60">
                              <span className="flex items-center gap-1 font-sans text-[9px] font-semibold text-emerald-700 dark:text-emerald-400">
                                <ArrowDownLeft className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                {t('ops.entryColon')}</span>
                              <span>+{Number(item.INPUT) || 0}</span>
                            </div>
                            <div className="flex items-center justify-between gap-1.5 text-[9.5px] font-mono font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-200/70 dark:border-amber-800/60">
                              <span className="flex items-center gap-1 font-sans text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                                <ArrowUpRight className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                                {t('ops.exitColon')}</span>
                              <span>-{Number(item.OUTPUT) || 0}</span>
                            </div>
                          </div>
                        </td>

                        {/* Stock Físico */}
                        <td className="py-1.5 px-2.5 text-right whitespace-nowrap bg-emerald-50/20 border-x border-emerald-100/60">
                          <span className="inline-flex items-center gap-1 font-mono font-black text-slate-900 text-xs">
                            <span className={Number(item.STOCK) <= 0 ? 'text-rose-600' : 'text-emerald-800'}>
                              {Number(item.STOCK).toLocaleString()}
                            </span>
                            <span className="text-[8.5px] font-normal text-slate-400 uppercase">
                              {item['UN. M'] || 'UN'}
                            </span>
                          </span>
                        </td>

                        {/* Disponibilidade Multi-Armazém (Pemba / Afungi / Maputo) */}
                        {(() => {
                          const crossStock = getCrossStockForItem(item);
                          const itemWh = determineRecordWarehouse(item, 'PEMBA');
                          const localStockQty = Number(item.STOCK) || 0;

                          const hasStockPemba = crossStock.pemba > 0;
                          const hasStockAfungi = crossStock.afungi > 0;
                          const hasStockMaputo = crossStock.maputo > 0;

                          let bestOtherWh: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | null = null;
                          if (activeWarehouseContext === 'PEMBA') {
                            if (hasStockAfungi) bestOtherWh = 'AFUNGI';
                            else if (hasStockMaputo) bestOtherWh = 'MAPUTO';
                          } else if (activeWarehouseContext === 'AFUNGI') {
                            if (hasStockPemba) bestOtherWh = 'PEMBA';
                            else if (hasStockMaputo) bestOtherWh = 'MAPUTO';
                          } else if (activeWarehouseContext === 'MAPUTO') {
                            if (hasStockPemba) bestOtherWh = 'PEMBA';
                            else if (hasStockAfungi) bestOtherWh = 'AFUNGI';
                          } else {
                            if (hasStockPemba) bestOtherWh = 'PEMBA';
                            else if (hasStockAfungi) bestOtherWh = 'AFUNGI';
                            else if (hasStockMaputo) bestOtherWh = 'MAPUTO';
                          }

                          const showTransferAlert = (localStockQty <= 0 || localStockQty < 3) && bestOtherWh !== null;

                          return (
                            <td className="py-1 px-2.5 whitespace-nowrap bg-indigo-50/25 dark:bg-indigo-950/20 border-r border-indigo-100/70 dark:border-indigo-900/40">
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                {/* Badge Pemba */}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-0.5 border transition-all ${
                                    (itemWh === 'PEMBA' || activeWarehouseContext === 'PEMBA') && stockScope !== 'ALL_UNIFIED'
                                      ? 'bg-blue-100 dark:bg-blue-900/70 text-blue-900 dark:text-blue-100 border-blue-300 dark:border-blue-700 font-black ring-1 ring-blue-400/40'
                                      : crossStock.pemba > 0
                                      ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700 font-black'
                                      : 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-400 border-slate-200 dark:border-slate-700'
                                  }`}
                                  title={`Armazém Pemba: ${crossStock.pemba} un`}
                                >
                                  <span className="font-sans text-[8px] opacity-80">🏛️ PB:</span>
                                  <span>{crossStock.pemba}</span>
                                </span>

                                {/* Badge Afungi */}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-0.5 border transition-all ${
                                    (itemWh === 'AFUNGI' || activeWarehouseContext === 'AFUNGI') && stockScope !== 'ALL_UNIFIED'
                                      ? 'bg-purple-100 dark:bg-purple-900/70 text-purple-900 dark:text-purple-100 border-purple-300 dark:border-purple-700 font-black ring-1 ring-purple-400/40'
                                      : crossStock.afungi > 0
                                      ? 'bg-cyan-100 dark:bg-cyan-950/80 text-cyan-950 dark:text-cyan-200 border-cyan-300 dark:border-cyan-700 font-black'
                                      : 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-400 border-slate-200 dark:border-slate-700'
                                  }`}
                                  title={`Armazém Afungi: ${crossStock.afungi} un`}
                                >
                                  <span className="font-sans text-[8px] opacity-80">🌊 AF:</span>
                                  <span>{crossStock.afungi}</span>
                                </span>

                                {/* Badge Maputo */}
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold flex items-center gap-0.5 border transition-all ${
                                    (itemWh === 'MAPUTO' || activeWarehouseContext === 'MAPUTO') && stockScope !== 'ALL_UNIFIED'
                                      ? 'bg-emerald-100 dark:bg-emerald-900/70 text-emerald-900 dark:text-emerald-100 border-emerald-300 dark:border-emerald-700 font-black ring-1 ring-emerald-400/40'
                                      : crossStock.maputo > 0
                                      ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-950 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700 font-black'
                                      : 'bg-slate-100/80 dark:bg-slate-800/80 text-slate-400 border-slate-200 dark:border-slate-700'
                                  }`}
                                  title={`Armazém Maputo: ${crossStock.maputo} un`}
                                >
                                  <span className="font-sans text-[8px] opacity-80">🏙️ MP:</span>
                                  <span>{crossStock.maputo}</span>
                                </span>

                                {/* Botão de Pedido / Transferência Direta se outro armazém tiver stock */}
                                {showTransferAlert && onOpenTransferModal && bestOtherWh && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenTransferModal(
                                        String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || item['DESCRIPTION / SHORT TEXT'] || ''),
                                        bestOtherWh
                                      );
                                    }}
                                    className="px-1.5 py-0.5 rounded-md bg-linear-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-[9px] flex items-center gap-0.5 shadow-2xs transition cursor-pointer"
                                    title={`Pedir transferência deste artigo a partir do Armazém de ${bestOtherWh}`}
                                  >
                                    <ArrowLeftRight className="w-2.5 h-2.5" />
                                    <span>{t('ops.requestParen')}{bestOtherWh.slice(0, 2)})</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          );
                        })()}

                        {/* Status */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {getStatusBadge(item['STATUS'] || (item as any)['STOCK STATUS'], item.STOCK)}
                        </td>

                        {/* Classificação ABC/XYZ & Estado Preditivo */}
                        {(() => {
                          const itemPn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim().toUpperCase();
                          const fc = forecastMap.get(itemPn);
                          return (
                            <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-purple-50/15 dark:bg-purple-950/10 border-x border-purple-100/50 dark:border-purple-900/30">
                              <div className="flex items-center justify-center gap-1.5">
                                {fc ? (
                                  <>
                                    <span
                                      className="px-1.5 py-0.5 text-[9.5px] font-mono font-black rounded bg-purple-100 dark:bg-purple-950/80 text-purple-900 dark:text-purple-200 border border-purple-300 dark:border-purple-700/80 shadow-2xs"
                                      title={`Matriz ABC/XYZ: Classe ${fc.abcClass} (Volume/Valor) / Classe ${fc.xyzClass} (Variabilidade CV=${fc.cv.toFixed(2)})`}
                                    >
                                      {fc.abcXyzMatrix}
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 text-[9.5px] font-extrabold rounded-full border shadow-2xs ${fc.statusBadgeBg} ${fc.statusBadgeText}`}
                                      title={`Mínimo: ${fc.minStock} | ROP: ${fc.rop} | Normal: ${fc.normalStock} | Máximo: ${fc.maxStock} | Excessivo: ${fc.excessLimit}`}
                                    >
                                      {fc.statusIcon} {fc.status}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-[10px] text-slate-400 italic">--</span>
                                )}
                              </div>
                            </td>
                          );
                        })()}

                        {/* Preços MZN e EUR - Visíveis exclusivamente para Admin e Gestão de Armazém */}
                        {canViewFinancials && (
                          <>
                            <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-800 whitespace-nowrap min-w-[125px]">
                              {unitMzn > 0
                                ? formatMzn(unitMzn)
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 whitespace-nowrap min-w-[130px]">
                              {totalMzn > 0
                                ? formatMzn(totalMzn)
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-600 whitespace-nowrap min-w-[120px]">
                              {unitEur > 0
                                ? formatEur(unitEur)
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap min-w-[125px]">
                              {totalEur > 0
                                ? formatEur(totalEur)
                                : '--'}
                            </td>
                          </>
                        )}

                        {/* Fornecedor */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap max-w-[160px]">
                          <div className="flex items-center gap-1.5" title={item['SUPPLIER'] || t('ops.unspecifiedMasc')}>
                            <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-semibold text-slate-800 text-[10.5px] truncate">
                              {item['SUPPLIER'] || '--'}
                            </span>
                          </div>
                        </td>

                        {/* Localização */}
                        <td className="py-1.5 px-2.5 text-slate-600 text-[10.5px] whitespace-nowrap font-medium">
                          {item['LOCATION'] || 'PEMBA'}
                        </td>

                        {/* Colunas no Modo Todos os Detalhes */}
                        {viewMode === 'full' && (
                          <>
                            {/* Entradas Isoladas */}
                            <td className="py-1.5 px-2.5 text-center whitespace-nowrap font-mono bg-blue-50/20 border-x border-blue-100/60">
                              <span className="text-blue-800 font-bold">
                                {Number(item['INPUT']) > 0 ? `+${Number(item['INPUT']).toLocaleString()}` : '--'}
                              </span>
                            </td>

                            {/* Saídas Isoladas */}
                            <td className="py-1.5 px-2.5 text-center whitespace-nowrap font-mono bg-amber-50/20 border-r border-amber-100/60">
                              <span className="text-amber-800 font-bold">
                                {Number(item['OUTPUT']) > 0 ? `-${Number(item['OUTPUT']).toLocaleString()}` : '--'}
                              </span>
                            </td>

                            {/* Preços EUR - Visíveis exclusivamente para Admin e Gestão de Armazém */}
                            {canViewFinancials && (
                              <>
                                <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap min-w-[110px]">
                                  {unitEur > 0
                                    ? formatEur(unitEur)
                                    : '--'}
                                </td>

                                <td className="py-1.5 px-2.5 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap min-w-[115px]">
                                  {totalEur > 0
                                    ? formatEur(totalEur)
                                    : '--'}
                                </td>
                              </>
                            )}

                            {/* Categoria */}
                            <td className="py-1.5 px-2.5 whitespace-nowrap">
                              <span className="text-[9.5px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200/60">
                                {item['CATEGORIA'] || t('common.general')}
                              </span>
                            </td>

                            {/* Ref. Cruzada */}
                            <td className="py-1.5 px-2.5 font-mono text-slate-600 whitespace-nowrap text-[10.5px]">
                              {item['CROSS REFERENCE'] || '--'}
                            </td>
                          </>
                        )}

                        {/* Ações - FIXA À DIREITA */}
                        <td
                          className="py-1.5 px-2 text-center whitespace-nowrap sticky right-0 z-10 bg-white group-hover:bg-blue-50 border-l border-slate-200 shadow-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition border border-blue-200 cursor-pointer shadow-2xs"
                              title={t('ops.viewFullItemSheet')}
                            >
                              <Eye className="w-3 h-3 text-blue-600" />
                              <span>{t('common.details')}</span>
                            </button>
                            {!isReadOnly && onUpdateStock && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStock(item);
                                  setEditForm({ ...item });
                                  setEditError(null);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-100 transition cursor-pointer"
                                title={t('ops.editItemDataBalance')}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!isReadOnly && onDeleteStock && (
                              <button
                                type="button"
                                onClick={() => setDeletingStock(item)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                                title={t('ops.deleteStockItemLower')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}
            </div>

            {/* Barra de Paginação Completa e Responsiva (Ultraleve) */}
            <div className="bg-slate-50 border-t border-slate-200 px-4 py-3 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              {/* Contagem e Itens por Página */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-slate-700">
                  {filteredStocks.length === 0 ? (
                    t('table.noItems')
                  ) : (
                    <>
                      {t('common.showing')} <strong>{(currentPage - 1) * (pageSize >= 999999 ? filteredStocks.length : pageSize) + 1}</strong> a{' '}
                      <strong>{Math.min(currentPage * (pageSize >= 999999 ? filteredStocks.length : pageSize), filteredStocks.length)}</strong> {t('common.of')}{' '}
                      <strong>{filteredStocks.length.toLocaleString()}</strong> {t('cat.totalItems')}</>
                  )}
                </span>

                <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-2xs">
                  <span className="text-[11px] text-slate-500 font-medium">{t('ops.perPageColon')}</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="text-xs font-bold text-slate-800 bg-transparent outline-none cursor-pointer"
                  >
                    <option value={25}>{t('ops.items25')}</option>
                    <option value={50}>{t('ops.items50Fast')}</option>
                    <option value={100}>{t('ops.items100')}</option>
                    <option value={200}>{t('ops.items200')}</option>
                    <option value={999999}>{t('shell.allParen')}{filteredStocks.length})</option>
                  </select>
                </div>

                <span className="text-slate-300 hidden sm:inline">|</span>
                <span className="text-slate-500 text-[11px] hidden sm:inline">
                  Zoom: <strong className="font-mono text-blue-700">{tableZoom}%</strong>
                </span>
              </div>

              {/* Controlo de Páginas */}
              <div className="flex items-center gap-2">
                {totalPages > 1 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => changePage(1)}
                      disabled={currentPage === 1}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition text-slate-700 cursor-pointer shadow-2xs"
                      title={t('ops.firstPage')}
                    >
                      <ChevronsLeft className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => changePage(currentPage - 1)}
                      disabled={currentPage === 1}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition text-slate-700 font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                      title={t('ops.prevPage')}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">{t('ops.previous')}</span>
                    </button>

                    <div className="flex items-center gap-1 px-2.5 py-1 bg-white rounded-lg border border-slate-200 font-mono text-xs font-bold text-slate-800 shadow-2xs">
                      <span className="text-blue-600">{currentPage}</span>
                      <span className="text-slate-400">/</span>
                      <span>{totalPages}</span>
                    </div>

                    <button
                      type="button"
                      onClick={() => changePage(currentPage + 1)}
                      disabled={currentPage === totalPages}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition text-slate-700 font-bold flex items-center gap-1 cursor-pointer shadow-2xs"
                      title={t('ops.nextPage')}
                    >
                      <span className="hidden sm:inline">{t('ops.next')}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => changePage(totalPages)}
                      disabled={currentPage === totalPages}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition text-slate-700 cursor-pointer shadow-2xs"
                      title={t('ops.lastPage')}
                    >
                      <ChevronsRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => scrollToExtreme('start', 'top')}
                  className="text-blue-600 hover:text-blue-800 hover:underline font-bold flex items-center gap-1 cursor-pointer text-xs ml-2"
                  title={t('ops.scrollTopTooltip')}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  <span>Topo</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Barra Flutuante de Seleção Múltipla & Ação de Exportação PDF */}
      {selectedCount > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-slate-700/90 flex items-center gap-3 backdrop-blur-md max-w-[95vw] sm:max-w-2xl animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center font-black text-xs">
              {selectedCount}
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-100 whitespace-nowrap">
              {selectedCount === 1 ? t('ops.oneItemSelected') : `${selectedCount} itens selecionados`}
            </span>
          </div>

          <div className="h-4 w-px bg-slate-700" />

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-black flex items-center gap-1.5 transition shadow-sm cursor-pointer"
              title={t('ops.exportSelectedPdfFile')}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? t('ops.generatingPdfDots') : `Exportar PDF (${selectedCount})`}</span>
            </button>

            {filteredStocks.length > selectedCount && (
              <button
                type="button"
                onClick={handleSelectAllFiltered}
                className="hidden sm:inline-flex px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-[11px] font-semibold transition border border-slate-700 cursor-pointer"
                title={`Selecionar todos os ${filteredStocks.length} itens correspondentes aos filtros`}
              >
                {t('ops.checkAllParen')}{filteredStocks.length})
              </button>
            )}

            <button
              type="button"
              onClick={handleClearSelection}
              className="px-2.5 py-1.5 text-slate-400 hover:text-white rounded-xl text-xs transition cursor-pointer flex items-center gap-1 hover:bg-slate-800"
              title={t('ops.clearSelection')}
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('ops.uncheck')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Notificação Toast de Sucesso da Geração PDF */}
      {pdfFeedback && (
        <div className="fixed top-6 right-6 z-50 bg-emerald-600 text-white px-4 py-3 rounded-xl shadow-xl border border-emerald-500 flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top-3">
          <FileText className="w-4 h-4 text-white shrink-0" />
          <span>{pdfFeedback}</span>
        </div>
      )}

      {/* Item Detail Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-700 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  {t('inventory.modalTitle')}
                </span>
                <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                  {selectedItem['DESCRIPTION / SHORT TEXT']}
                </h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                  P/N: <strong>{selectedItem['N.S / PART NUMBER'] || t('ops.noPn')}</strong>
                </p>
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded-md cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Bloco 1: Movimento de Stock (Entrada e Saída embaixo de Movimento) */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
              <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-700">
                <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  {t('ops.stockMovement')}</span>
                <span className="text-[9.5px] text-slate-500 font-medium">{t('inv.warehouseFlows')}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 p-2 rounded-lg">
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1">
                    <ArrowDownLeft className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> {t('ops.entryColon')}</span>
                  <strong className="text-emerald-800 dark:text-emerald-200 font-mono text-sm block mt-0.5">
                    +{Number(selectedItem['INPUT']) || 0} {selectedItem['UN. M'] || 'UN'}
                  </strong>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-2 rounded-lg">
                  <span className="text-[10px] text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1">
                    <ArrowUpRight className="w-3 h-3 text-amber-600 dark:text-amber-400" /> {t('ops.exitColon')}</span>
                  <strong className="text-amber-800 dark:text-amber-200 font-mono text-sm block mt-0.5">
                    -{Number(selectedItem['OUTPUT']) || 0} {selectedItem['UN. M'] || 'UN'}
                  </strong>
                </div>
                <div className="bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 p-2 rounded-lg">
                  <span className="text-[10px] text-indigo-700 dark:text-indigo-300 font-bold flex items-center gap-1">
                    <Layers className="w-3 h-3 text-indigo-600 dark:text-indigo-400" /> {t('ops.physicalBalanceColon')}</span>
                  <strong className="text-indigo-950 dark:text-indigo-200 font-mono text-sm block mt-0.5">
                    {selectedItem['STOCK']} {selectedItem['UN. M'] || 'UN'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Bloco 1.5: Classificação ABC/XYZ & Níveis Preditivos Calculados */}
            {(() => {
              const itemPn = String(selectedItem['N.S / PART NUMBER'] || selectedItem['PART NUMBER'] || '').trim().toUpperCase();
              const fc = forecastMap.get(itemPn);
              if (!fc) return null;
              return (
                <div className="p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 rounded-xl space-y-2">
                  <div className="flex items-center justify-between pb-1 border-b border-purple-200/80 dark:border-purple-800/60">
                    <span className="text-[10.5px] font-black uppercase tracking-wider text-purple-900 dark:text-purple-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      {t('ops.abcXyzSizingTitle')}</span>
                    <span className={`px-2 py-0.5 text-[9.5px] font-bold rounded-full ${fc.statusBadgeBg} ${fc.statusBadgeText}`}>
                      {fc.statusIcon} {fc.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <div className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-purple-100 dark:border-purple-900">
                      <div className="text-[9.5px] text-slate-500 font-sans">{t('ops.turnoverMatrixColon')}</div>
                      <div className="font-extrabold text-purple-700 dark:text-purple-300 text-sm">
                        {fc.abcXyzMatrix} <span className="text-[9px] font-normal text-slate-400">{t('ops.classParen')} {fc.abcClass} / CV {fc.cv.toFixed(2)})</span>
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-purple-100 dark:border-purple-900">
                      <div className="text-[9.5px] text-slate-500 font-sans">{t('ops.dailyConsumptionD')}</div>
                      <div className="font-extrabold text-indigo-700 dark:text-indigo-300 text-sm">
                        {fc.dailyConsumptionRate.toFixed(3)} {selectedItem['UN. M'] || 'UN'}/dia
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1 text-[10px] text-center font-mono font-bold pt-1">
                    <div className="bg-rose-100/80 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 p-1.5 rounded">
                      <div className="text-[8px] font-sans text-rose-600 uppercase">{t('ops.minimum')}</div>
                      <div>{fc.minStock}</div>
                    </div>
                    <div className="bg-amber-100/80 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 p-1.5 rounded">
                      <div className="text-[8px] font-sans text-amber-600 uppercase">ROP</div>
                      <div>{fc.rop}</div>
                    </div>
                    <div className="bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 p-1.5 rounded">
                      <div className="text-[8px] font-sans text-emerald-600 uppercase">Normal</div>
                      <div>{fc.normalStock}</div>
                    </div>
                    <div className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 p-1.5 rounded">
                      <div className="text-[8px] font-sans text-slate-500 uppercase">{t('ops.maximum')}</div>
                      <div>{fc.maxStock}</div>
                    </div>
                    <div className="bg-blue-100/80 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 p-1.5 rounded">
                      <div className="text-[8px] font-sans text-blue-600 uppercase">{t('ops.excessive')}</div>
                      <div>{fc.excessLimit}</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Bloco Multi-Armazém: Disponibilidade em Pemba, Afungi e Maputo */}
            {(() => {
              const cross = getCrossStockForItem(selectedItem);
              const curWh = determineRecordWarehouse(selectedItem, 'PEMBA');
              return (
                <div className="p-3.5 bg-linear-to-br from-indigo-50/70 via-slate-50 to-purple-50/70 dark:from-indigo-950/40 dark:via-slate-800/60 dark:to-purple-950/40 border border-indigo-200 dark:border-indigo-800/70 rounded-xl space-y-2.5">
                  <div className="flex items-center justify-between pb-1.5 border-b border-indigo-100 dark:border-indigo-800/50">
                    <div className="flex items-center gap-1.5 font-black text-xs text-indigo-950 dark:text-indigo-200">
                      <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>{t('ops.multiWhAvailability')}</span>
                    </div>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900 text-indigo-800 dark:text-indigo-200">
                      Total MZ: {cross.total} {selectedItem['UN. M'] || 'UN'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    {/* Pemba */}
                    <div className={`p-2 rounded-lg border ${
                      curWh === 'PEMBA'
                        ? 'bg-blue-100/70 dark:bg-blue-900/40 border-blue-300 dark:border-blue-700 font-bold'
                        : cross.pemba > 0
                        ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
                        : 'bg-white/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-60'
                    }`}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1">
                        <span>🏛️ Pemba</span>
                        {curWh === 'PEMBA' && <span className="text-[8px] bg-blue-600 text-white px-1 rounded">{t('banner.location')}</span>}
                      </div>
                      <div className="text-base font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {cross.pemba} <span className="text-[9px] font-normal">{selectedItem['UN. M'] || 'UN'}</span>
                      </div>
                      {cross.locationPemba && (
                        <div className="text-[9px] text-slate-400 truncate mt-0.5" title={cross.locationPemba}>
                          {t('b4b.locColon')} {cross.locationPemba}
                        </div>
                      )}
                    </div>

                    {/* Afungi */}
                    <div className={`p-2 rounded-lg border ${
                      curWh === 'AFUNGI'
                        ? 'bg-purple-100/70 dark:bg-purple-900/40 border-purple-300 dark:border-purple-700 font-bold'
                        : cross.afungi > 0
                        ? 'bg-cyan-50 dark:bg-cyan-950/40 border-cyan-200 dark:border-cyan-800'
                        : 'bg-white/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-60'
                    }`}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1">
                        <span>🌊 Afungi</span>
                        {curWh === 'AFUNGI' && <span className="text-[8px] bg-purple-600 text-white px-1 rounded">{t('banner.location')}</span>}
                      </div>
                      <div className="text-base font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {cross.afungi} <span className="text-[9px] font-normal">{selectedItem['UN. M'] || 'UN'}</span>
                      </div>
                      {cross.locationAfungi && (
                        <div className="text-[9px] text-slate-400 truncate mt-0.5" title={cross.locationAfungi}>
                          {t('b4b.locColon')} {cross.locationAfungi}
                        </div>
                      )}
                    </div>

                    {/* Maputo */}
                    <div className={`p-2 rounded-lg border ${
                      curWh === 'MAPUTO'
                        ? 'bg-emerald-100/70 dark:bg-emerald-900/40 border-emerald-300 dark:border-emerald-700 font-bold'
                        : cross.maputo > 0
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
                        : 'bg-white/60 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 opacity-60'
                    }`}>
                      <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 flex items-center justify-center gap-1">
                        <span>🏙️ Maputo</span>
                        {curWh === 'MAPUTO' && <span className="text-[8px] bg-emerald-600 text-white px-1 rounded">{t('banner.location')}</span>}
                      </div>
                      <div className="text-base font-black font-mono text-slate-900 dark:text-white mt-0.5">
                        {cross.maputo} <span className="text-[9px] font-normal">{selectedItem['UN. M'] || 'UN'}</span>
                      </div>
                      {cross.locationMaputo && (
                        <div className="text-[9px] text-slate-400 truncate mt-0.5" title={cross.locationMaputo}>
                          {t('b4b.locColon')} {cross.locationMaputo}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Transferência entre armazéns caso haja stock noutro armazém */}
                  {onOpenTransferModal && (cross.pemba > 0 || cross.afungi > 0 || cross.maputo > 0) && (
                    <div className="pt-1 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {t('ops.needItemOtherWh')}</span>
                      <button
                        type="button"
                        onClick={() => {
                          const origin = cross.afungi > 0 && curWh !== 'AFUNGI' ? 'AFUNGI' : cross.maputo > 0 && curWh !== 'MAPUTO' ? 'MAPUTO' : 'PEMBA';
                          setSelectedItem(null);
                          onOpenTransferModal(
                            String(selectedItem['N.S / PART NUMBER'] || selectedItem['DESCRIPTION / SHORT TEXT'] || ''),
                            origin
                          );
                        }}
                        className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[10px] rounded-lg shadow-xs flex items-center gap-1 transition cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3 h-3" />
                        <span>{t('ops.requestStockTransfer')}</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Bloco 2: Equipamento e Frota */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2 text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                {t('ops.appliedEquipFleet')}</span>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-slate-400 text-[10px] block flex items-center gap-1">
                    <Wrench className="w-3 h-3 text-slate-400" /> {t('ops.equipmentTypeApp')}</span>
                  <strong className="text-slate-900 dark:text-white block mt-0.5 text-xs font-bold">
                    {selectedItem['MACHINE BRAND & MODEL'] || t('ops.unspecifiedInStockSheet')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block flex items-center gap-1">
                    <Hash className="w-3 h-3 text-slate-400" /> {t('ops.equipFleetNo')}</span>
                  <strong className="text-slate-900 dark:text-white block mt-0.5 font-mono text-xs font-bold">
                    {selectedItem['FLEET Nº'] || t('ops.noFleetNo')}
                  </strong>
                </div>
              </div>
            </div>

            {/* Bloco 3: Preços e Fornecedores */}
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs space-y-3">
              {canViewFinancials ? (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('table.unitPriceMzn')}</span>
                    <strong className="text-slate-900 dark:text-white font-mono">
                      {selectedItem['UNIT PRICE MZN'] ? `${Number(selectedItem['UNIT PRICE MZN']).toFixed(2)} MT` : '--'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('ops.totalPriceMzn')}</span>
                    <strong className="text-blue-700 dark:text-blue-400 font-mono">
                      {selectedItem['TOTAL PRICE MZN'] ? `${Number(selectedItem['TOTAL PRICE MZN']).toFixed(2)} MT` : '--'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('ops.unitPriceEur')}</span>
                    <strong className="text-slate-800 dark:text-slate-200 font-mono">
                      {selectedItem['UNIT PRICE EUR'] ? `€ ${Number(selectedItem['UNIT PRICE EUR']).toFixed(2)}` : '--'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('ops.totalPriceEur')}</span>
                    <strong className="text-indigo-800 dark:text-indigo-300 font-mono">
                      {selectedItem['TOTAL PRICE EUR'] ? `€ ${Number(selectedItem['TOTAL PRICE EUR']).toFixed(2)}` : '--'}
                    </strong>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800 rounded-lg p-2.5 flex items-center gap-2 text-amber-900 dark:text-amber-200">
                  <span className="text-xs">🔒</span>
                  <span className="text-[11px] font-semibold">{t('inv.pricesRestricted')}</span>
                </div>
              )}
              <div className="border-t border-slate-200 dark:border-slate-700 pt-2">
                <span className="text-slate-400 text-[10px] block flex items-center gap-1">
                  <Building2 className="w-3 h-3 text-slate-400" /> {t('ops.supplierProvider')}</span>
                <strong className="text-slate-900 dark:text-white block mt-0.5 font-semibold">
                  {selectedItem['SUPPLIER'] || t('ops.unspecifiedInStockSheet')}
                </strong>
              </div>
            </div>

            {/* Bloco 4: Outros Detalhes */}
            <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs">
              <div>
                <span className="text-slate-400 text-[10px] block">{t('table.brand')}</span>
                <strong className="text-slate-800 dark:text-slate-200">{selectedItem['BRAND'] || '--'}</strong>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">{t('table.category')}</span>
                <strong className="text-slate-800 dark:text-slate-200">{selectedItem['CATEGORIA'] || '--'}</strong>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">{t('table.location')}</span>
                <strong className="text-slate-800 dark:text-slate-200">{selectedItem['LOCATION'] || 'PEMBA'}</strong>
              </div>
              <div>
                <span className="text-slate-400 text-[10px] block">{t('inventory.stockStatus')}</span>
                <div>{getStatusBadge(selectedItem['STATUS'] || (selectedItem as any)['STOCK STATUS'], selectedItem['STOCK'])}</div>
              </div>
              {selectedItem['CROSS REFERENCE'] && (
                <div className="col-span-2">
                  <span className="text-slate-400 text-[10px] block">{t('ops.crossRefPt')}</span>
                  <span className="text-slate-700 dark:text-slate-300 font-mono">{selectedItem['CROSS REFERENCE']}</span>
                </div>
              )}
              {selectedItem['OBSERVATIONS'] && (
                <div className="col-span-2">
                  <span className="text-slate-400 text-[10px] block">{t('inv.notes')}</span>
                  <span className="text-slate-700 dark:text-slate-300">{selectedItem['OBSERVATIONS']}</span>
                </div>
              )}
            </div>

            {/* Bloco 5: Histórico do Material (Entradas, Saídas, RDAs e Equipamentos) */}
            <StockItemHistoryPanel
              selectedItem={selectedItem}
              entradas={entradas}
              saidas={saidas}
              rda={rda}
              equipamentos={equipamentos}
              userRole={userRole}
            />

            {/* Ação de Selecionar para PDF dentro do Modal */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => handleToggleItem(selectedItem)}
                className={`w-full py-2 px-3 text-xs font-bold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer border ${
                  selectedItemsMap.has(getItemKey(selectedItem))
                    ? 'bg-blue-600 text-white border-blue-700 hover:bg-blue-700'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-600 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {selectedItemsMap.has(getItemKey(selectedItem)) ? (
                  <>
                    <CheckSquare className="w-4 h-4 text-white" />
                    <span>{t('ops.selectedForPdfTooltip')}</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    <span>{t('inv.selectPdf')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="flex items-center gap-2">
                {!isReadOnly && onDeleteStock && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedItem;
                      setSelectedItem(null);
                      setDeletingStock(target);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 rounded-lg border border-rose-200 dark:border-rose-800 transition cursor-pointer"
                    title={t('ops.deleteThisStockItem')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('common.delete')}</span>
                  </button>
                )}
                {!isReadOnly && onUpdateStock && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedItem;
                      setSelectedItem(null);
                      setEditingStock(target);
                      setEditForm({ ...target });
                      setEditError(null);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-lg border border-blue-200 dark:border-blue-800 transition cursor-pointer"
                    title={t('ops.editItemDataBalance')}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{t('common.edit')}</span>
                  </button>
                )}
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="px-4 py-2 text-xs font-bold bg-slate-800 dark:bg-slate-700 text-white rounded-lg hover:bg-slate-900 dark:hover:bg-slate-600 transition cursor-pointer"
              >
                {t('inventory.closeDetails')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição de Artigo de Stock */}
      {editingStock && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Cabeçalho */}
            <div className="bg-gradient-to-r from-blue-700 to-indigo-800 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-blue-200" />
                <h3 className="font-bold text-sm">{t('ops.editItemAndBalance')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingStock(null)}
                className="text-blue-200 hover:text-white hover:bg-white/10 p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Formulário de Edição */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              {editError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Descrição */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.itemDescReq')}</label>
                  <input
                    type="text"
                    value={editForm['DESCRIPTION / SHORT TEXT'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'DESCRIPTION / SHORT TEXT': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                    placeholder={t('ops.fullItemDescPlaceholder')}
                  />
                </div>

                {/* Part Number */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    N.S / Part Number *
                  </label>
                  <input
                    type="text"
                    value={editForm['N.S / PART NUMBER'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'N.S / PART NUMBER': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono font-bold text-slate-900"
                    placeholder={t('b4a.partNumber')}
                  />
                </div>

                {/* Marca */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.brandManufacturer')}</label>
                  <input
                    type="text"
                    value={editForm['BRAND'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, BRAND: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                    placeholder="Ex: CAT, Komatsu, Bosch"
                  />
                </div>

                {/* Categoria */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('table.category')}</label>
                  <select
                    value={editForm['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS'}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, CATEGORIA: e.target.value as any }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                  >
                    {STOCK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Saldo de Stock */}
                <div>
                  <label className="block text-[11px] font-bold text-blue-800 mb-1">
                    {t('ops.physicalStockBalanceReq')}</label>
                  <input
                    type="number"
                    step="any"
                    value={editForm['STOCK'] !== undefined ? editForm['STOCK'] : ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, STOCK: Number(e.target.value) || 0 }))}
                    className="w-full text-xs p-2 bg-blue-50/60 border border-blue-300 rounded-lg outline-none focus:border-blue-600 font-bold text-blue-950"
                  />
                </div>

                {/* Entradas Acumuladas (INPUT) */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.totalEntriesInput')}</label>
                  <input
                    type="number"
                    step="any"
                    value={editForm['INPUT'] !== undefined ? editForm['INPUT'] : ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, INPUT: Number(e.target.value) || 0 }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                  />
                </div>

                {/* Saídas Acumuladas (OUTPUT) */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.totalExitsOutput')}</label>
                  <input
                    type="number"
                    step="any"
                    value={editForm['OUTPUT'] !== undefined ? editForm['OUTPUT'] : ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, OUTPUT: Number(e.target.value) || 0 }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                  />
                </div>

                {/* Unidade */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.unitOfMeasure')}</label>
                  <input
                    type="text"
                    value={editForm['UN. M'] || 'UN'}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'UN. M': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900"
                    placeholder="UN, PC, KG, LT, M"
                  />
                </div>

                {/* Localização */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.warehouseLocation')}</label>
                  <input
                    type="text"
                    value={editForm['LOCATION'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, LOCATION: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono font-medium text-slate-900"
                    placeholder="Ex: Prateleira A1, PEMBA"
                  />
                </div>

                {/* Preço Unitário MZN e Preço EUR */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.unitPriceMzn')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editForm['UNIT PRICE MZN'] !== undefined ? editForm['UNIT PRICE MZN'] : ''}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      const eurVal = Math.round((val / 70) * 100) / 100;
                      setEditForm((prev) => ({
                        ...prev,
                        'UNIT PRICE MZN': val,
                        'UNIT PRICE EUR': prev['UNIT PRICE EUR'] || eurVal,
                      }));
                    }}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.unitPriceEur')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editForm['UNIT PRICE EUR'] !== undefined ? editForm['UNIT PRICE EUR'] : ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'UNIT PRICE EUR': Number(e.target.value) || 0 }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono text-slate-900"
                  />
                </div>

                {/* Ref Cruzada */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.crossRefPt')}</label>
                  <input
                    type="text"
                    value={editForm['CROSS REFERENCE'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'CROSS REFERENCE': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-mono text-slate-900"
                    placeholder={t('ops.optional')}
                  />
                </div>

                {/* Observações */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('inv.notes')}</label>
                  <textarea
                    rows={2}
                    value={editForm['OBSERVATIONS'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, OBSERVATIONS: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900 resize-none"
                    placeholder={t('ops.notesPlaceholder')}
                  />
                </div>
              </div>
            </div>

            {/* Rodapé do Modal de Edição */}
            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingStock(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={async () => {
                  if (!onUpdateStock || !editingStock) return;
                  if (!editForm['DESCRIPTION / SHORT TEXT'] && !editForm['N.S / PART NUMBER']) {
                    setEditError('Por favor informe a Descrição ou Part Number.');
                    return;
                  }
                  setIsSavingEdit(true);
                  setEditError(null);
                  try {
                    const res = await onUpdateStock(editingStock, editForm);
                    if (res && res.success === false) {
                      setEditError(res.error || 'Erro ao atualizar artigo de stock.');
                    } else {
                      setEditingStock(null);
                    }
                  } catch (err: any) {
                    setEditError(err.message || 'Erro ao salvar alterações.');
                  } finally {
                    setIsSavingEdit(false);
                  }
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('rdaTracking.saving')}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{t('ops.saveChangesCap')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Eliminação de Artigo de Stock */}
      {deletingStock && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-rose-600 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-200" />
                <h3 className="font-bold text-sm">{t('ops.deleteStockItem')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingStock(null)}
                className="text-rose-200 hover:text-white p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">{t('ops.attentionColon')}</span>
                  <span>
                    {t('ops.whenDeletingStockItemDesc')}</span>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div>
                  <span className="text-slate-400 text-[10px] block">{t('ops.itemColon')}</span>
                  <span className="font-bold text-slate-900">
                    {deletingStock['DESCRIPTION / SHORT TEXT'] || '--'}
                  </span>
                </div>
                {deletingStock['N.S / PART NUMBER'] && (
                  <div>
                    <span className="text-slate-400 text-[10px] block">Part Number:</span>
                    <span className="font-mono text-slate-800">
                      {deletingStock['N.S / PART NUMBER']}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 text-[10px] block">{t('ops.currentBalanceColon')}</span>
                  <span className="font-bold text-slate-800">
                    {deletingStock.STOCK || 0} {deletingStock['UN. M'] || 'UN'}
                  </span>
                </div>
              </div>

              <p className="text-slate-500 text-[11px]">
                {t('ops.confirmDeleteItemMsg')}</p>
            </div>

            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingStock(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  if (!onDeleteStock) return;
                  setIsDeleting(true);
                  try {
                    await onDeleteStock(deletingStock);
                    setDeletingStock(null);
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('ops.deletingLowerDots')}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('ops.confirmDelete')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Auditoria Física Cíclica (Sorteio aleatório de 30 artigos em ciclo sem repetição até terminar 100%) - Restrito */}
      {canAccessPhysicalAudit && (
        <ModalPhysicalAudit
          isOpen={isPhysicalAuditOpen}
          onClose={() => setIsPhysicalAuditOpen(false)}
          stocks={safeStocks}
          userName={userName}
          getItemKey={getItemKey}
        />
      )}
    </div>
  );
});

