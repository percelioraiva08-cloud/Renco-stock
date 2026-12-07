import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus,
  Minus,
  Search,
  ArrowDownLeft,
  Database,
  RefreshCw,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  MoveHorizontal,
  ZoomIn,
  RotateCcw,
  X,
  ListOrdered,
  ArrowUpDown,
  Eye,
  FileSpreadsheet,
  Package,
  Layers,
  Coins,
  Truck,
  Building,
  Hash,
  Pencil,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Save,
  FileText,
  UserCheck,
  Calendar,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { EntradaRecord, UserRole } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { formatDateOnly } from '../../utils/dateUtils';
import { cleanRequestorName } from '../../utils/requisitanteUtils';
import { determineRecordWarehouse, getWarehouseTheme } from '../../utils/warehouseUtils';
import { useDebounce } from '../../hooks/useDebounce';
import { authService } from '../../services/authService';
import {
  extractRecordAuthor,
  formatMaputoDateTime,
  LEGACY_AUTHOR_LABEL,
  LEGACY_AUTHOR_NOTE,
  translateRoleLabel,
} from '../../utils/authorUtils';

interface EntradasViewProps {
  entradas: EntradaRecord[];
  stocks?: any[];
  rda?: any[];
  onOpenEntrada: (preselectedRda?: any) => void;
  onSync?: () => void;
  isSyncing: boolean;
  userRole: UserRole;
  lastAddedRow?: number;
  onUpdateEntrada?: (originalEntrada: Partial<EntradaRecord>, updatedFields: Partial<EntradaRecord>) => Promise<any>;
  onDeleteEntrada?: (entrada: Partial<EntradaRecord>) => Promise<any>;
}

export const EntradasView: React.FC<EntradasViewProps> = ({
  entradas = [],
  stocks = [],
  rda = [],
  onOpenEntrada,
  onSync,
  isSyncing,
  userRole,
  lastAddedRow,
  onUpdateEntrada,
  onDeleteEntrada,
}) => {
  const safeEntradas = Array.isArray(entradas) ? entradas : [];
  const { t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 180);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [projectFilter, setProjectFilter] = useState<string>('TODOS');
  const [categoryFilter, setCategoryFilter] = useState<string>('TODAS');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('TODOS');
  const [authorFilter, setAuthorFilter] = useState<string>('TODOS');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [selectedEntrada, setSelectedEntrada] = useState<EntradaRecord | null>(null);
  const usersDirectory = useMemo(() => authService.getUsers(), [safeEntradas.length, userRole, isSyncing]);

  // Estados para Edição de Entrada
  const [editingEntrada, setEditingEntrada] = useState<EntradaRecord | null>(null);
  const [editForm, setEditForm] = useState<Partial<EntradaRecord>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Estados para Eliminação de Entrada
  const [deletingEntrada, setDeletingEntrada] = useState<EntradaRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Zoom da Tabela (Padrão 85%, persistido no localStorage)
  const [tableZoom, setTableZoom] = useState<number>(() => {
    const saved = localStorage.getItem('entradas_table_zoom');
    return saved ? Math.max(50, Math.min(140, Number(saved))) : 85;
  });

  const handleZoomChange = (newZoom: number) => {
    const clamped = Math.max(50, Math.min(140, newZoom));
    setTableZoom(clamped);
    localStorage.setItem('entradas_table_zoom', String(clamped));
  };

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const isAdmin = String(userRole || '').toUpperCase() === 'ADMIN';
  const isReadOnly = userRole === 'LEITOR';
  const isStorekeeper = userRole === 'OPERADOR' || String(userRole).toUpperCase() === 'STOREKEEPER';

  // Reinicia página ao pesquisar ou alterar filtros
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, sortDirection, projectFilter, categoryFilter, warehouseFilter, authorFilter, pageSize]);

  const uniqueAuthors = useMemo(() => {
    const set = new Set<string>();
    safeEntradas.forEach((item) => {
      const a = extractRecordAuthor(item as any, usersDirectory);
      if (!a.isLegacy && a.name) set.add(a.name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [safeEntradas, usersDirectory]);

  // Lista de Categorias únicas presentes nas entradas
  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    safeEntradas.forEach((item) => {
      if (!item) return;
      const cat = String(item['CATEGORIA'] || '').trim();
      if (cat && cat !== '-' && cat !== 'N/A' && cat !== 'Sem Categoria') {
        set.add(cat);
      }
    });
    return Array.from(set).sort();
  }, [safeEntradas]);

  // Lista de Projetos únicos presentes nas entradas
  const uniqueProjects = useMemo(() => {
    const set = new Set<string>();
    safeEntradas.forEach((item) => {
      if (!item) return;
      const proj = String(item['PROJECT'] || '').trim();
      if (proj && proj !== '-' && proj !== 'N/A') {
        set.add(proj);
      }
    });
    return Array.from(set).sort();
  }, [safeEntradas]);

  // Filtragem dos registos
  const filtered = useMemo(() => {
    return safeEntradas.filter((item) => {
      if (!item) return false;
      // Ocultar registos sem descrição válida
      const desc = String(
        item['DESCRIPTION / SHORT TEXT'] ||
        (item as any)['DESCRIPTION'] ||
        (item as any)['DESCRICAO'] ||
        (item as any)['DESCRIÇÃO'] ||
        ''
      ).trim();
      if (!desc) return false;
      const lower = desc.toLowerCase();
      if (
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
      ) {
        return false;
      }

      // Filtro por Armazém
      if (warehouseFilter !== 'TODOS') {
        const itemWh = determineRecordWarehouse(item, 'PEMBA');
        if (itemWh !== warehouseFilter) return false;
      }

      // Filtro por Projeto
      if (projectFilter !== 'TODOS') {
        const itemProj = String(item['PROJECT'] || '').trim();
        if (itemProj !== projectFilter) return false;
      }

      // Filtro por Categoria
      if (categoryFilter !== 'TODAS') {
        const itemCat = String(item['CATEGORIA'] || '').trim();
        if (itemCat !== categoryFilter) return false;
      }

      // Filtro por Registado por (exclusivo ADMIN)
      if (isAdmin && authorFilter !== 'TODOS') {
        const a = extractRecordAuthor(item as any, usersDirectory);
        if (authorFilter === '__LEGACY__') {
          if (!a.isLegacy) return false;
        } else if (a.name !== authorFilter) {
          return false;
        }
      }

      // Filtro por termo de pesquisa
      const q = debouncedSearchTerm.trim().toLowerCase();
      if (!q) return true;

      const assetVal = String(item['ASSET Nº'] || (item as any)['ASSET'] || '').toLowerCase();
      const descVal = lower;
      const partVal = String(item['N.S / PART NUMBER'] || '').toLowerCase();
      const fleetVal = String(item['FLEET Nº'] || '').toLowerCase();
      const rdaVal = String(item['Nº RDA'] || '').toLowerCase();
      const poVal = String(item['Nº PO'] || (item as any)['PO Nº'] || '').toLowerCase();
      const reqVal = String(item['REQUESTOR'] || '').toLowerCase();
      const brandVal = String(item['BRAND'] || '').toLowerCase();
      const supplierVal = String(
        item['FORNECEDOR LOCAL'] ||
        (item as any)['LOCAL DE AQUISIÇÃO'] ||
        item['SUPPLIER'] ||
        ''
      ).toLowerCase();
      const projVal = String(item['PROJECT'] || '').toLowerCase();
      const catVal = String(item['CATEGORIA'] || '').toLowerCase();
      const dateVal = String(item['DATE'] || (item as any)['DATA RECEPÇÃO'] || '').toLowerCase();
      const statusVal = String(item['STATUS'] || '').toLowerCase();
      const localAqVal = String(
        item['LOCAL DE AQUISIÇÃO'] || (item as any)['PURCHASE SITE'] || ''
      ).toLowerCase();
      const locVal = String(item['LOCATION'] || '').toLowerCase();
      const authorInfo = isAdmin ? extractRecordAuthor(item as any, usersDirectory) : null;
      const authorVal = authorInfo ? `${authorInfo.name} ${authorInfo.username}`.toLowerCase() : '';

      return (
        assetVal.includes(q) ||
        descVal.includes(q) ||
        partVal.includes(q) ||
        fleetVal.includes(q) ||
        rdaVal.includes(q) ||
        poVal.includes(q) ||
        reqVal.includes(q) ||
        brandVal.includes(q) ||
        supplierVal.includes(q) ||
        localAqVal.includes(q) ||
        statusVal.includes(q) ||
        projVal.includes(q) ||
        catVal.includes(q) ||
        dateVal.includes(q) ||
        locVal.includes(q) ||
        (isAdmin && authorVal.includes(q))
      );
    });
  }, [entradas, debouncedSearchTerm, projectFilter, categoryFilter, warehouseFilter, authorFilter, usersDirectory, isAdmin]);

  // Ordenação: asc = ordem da folha (1 -> 99), desc = ordem inversa (99 -> 1)
  const sortedEntradas = useMemo(() => {
    const list = [...filtered];
    if (sortDirection === 'desc') {
      list.reverse();
    }
    return list;
  }, [filtered, sortDirection]);

  // Catálogo de consulta de preços reais para fallback em tempo real
  const priceCatalog = useMemo(() => {
    const mapByPN = new Map<string, { uMzn: number; uEur: number }>();
    const mapByDesc = new Map<string, { uMzn: number; uEur: number }>();
    const mapByRda = new Map<string, { uMzn: number; uEur: number }>();

    const register = (pnRaw: any, descRaw: any, mznRaw: any, eurRaw: any) => {
      const pn = String(pnRaw || '').trim().toUpperCase();
      const desc = String(descRaw || '').trim().toUpperCase();
      let uMzn = Number(mznRaw) || 0;
      let uEur = Number(eurRaw) || 0;
      if (uMzn > 0 && uEur <= 0) uEur = uMzn / 72.9762;
      if (uEur > 0 && uMzn <= 0) uMzn = uEur * 72.9762;
      if (uMzn <= 0 && uEur <= 0) return;

      if (pn && pn !== '-' && pn !== 'N/A' && !mapByPN.has(pn)) {
        mapByPN.set(pn, { uMzn, uEur });
      }
      if (desc && desc.length > 3 && !mapByDesc.has(desc)) {
        mapByDesc.set(desc, { uMzn, uEur });
      }
    };

    (stocks || []).forEach((s: any) => {
      register(
        s['N.S / PART NUMBER'] || s['PART NUMBER'],
        s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'],
        s['UNIT PRICE MZN'] || s['UNIT\n PRICE MZN'],
        s['UNIT PRICE EUR'] || s['UNIT\n PRICE EUR']
      );
    });

    (rda || []).forEach((r: any) => {
      const rdaNo = String(r['Nº RDA'] || r['RDA Nº'] || '').trim().toUpperCase();
      const uMzn = Number(r['UNIT PRICE MZN'] || 0) || 0;
      const uEur = Number(r['UNIT PRICE EUR'] || 0) || 0;
      if (rdaNo && (uMzn > 0 || uEur > 0)) {
        mapByRda.set(rdaNo, { uMzn: uMzn || (uEur * 72.9762), uEur: uEur || (uMzn / 72.9762) });
      }
      register(
        r['N.S PART NUMBER'] || r['N.S / PART NUMBER'] || r['PART NUMBER'],
        r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'],
        uMzn,
        uEur
      );
    });

    return { mapByPN, mapByDesc, mapByRda };
  }, [stocks, rda]);

  const resolveItemPrices = (item: EntradaRecord) => {
    const qtdVal = Number(item['QTD']) || 1;
    let unitPriceMzn = Number(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN'] || (item as any)['PREÇO UN MZN'] || 0) || 0;
    let unitPriceEur = Number(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR'] || (item as any)['PREÇO UN EUR'] || 0) || 0;

    if (unitPriceMzn <= 0 || unitPriceEur <= 0) {
      const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || (item as any)['P/N'] || '').trim().toUpperCase();
      const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || (item as any)['DESCRICAO'] || '').trim().toUpperCase();
      const rdaNo = String(item['Nº RDA'] || item['RDA Nº'] || '').trim().toUpperCase();

      const rdaMatch = priceCatalog.mapByRda.get(rdaNo);
      const pnMatch = priceCatalog.mapByPN.get(pn);
      const descMatch = priceCatalog.mapByDesc.get(desc);
      const match = rdaMatch || pnMatch || descMatch;

      if (match) {
        if (unitPriceMzn <= 0 && match.uMzn > 0) unitPriceMzn = match.uMzn;
        if (unitPriceEur <= 0 && match.uEur > 0) unitPriceEur = match.uEur;
      }
    }

    if (unitPriceMzn > 0 && unitPriceEur <= 0) unitPriceEur = unitPriceMzn / 72.9762;
    if (unitPriceEur > 0 && unitPriceMzn <= 0) unitPriceMzn = unitPriceEur * 72.9762;

    const totalPriceMzn = Number(item['TOTAL PRICE MZN'] || item['TOTAL\n PRICE MZN']) || (qtdVal * unitPriceMzn);
    const totalPriceEur = Number(item['TOTAL PRICE EUR'] || item['TOTAL\n PRICE EUR']) || (qtdVal * unitPriceEur);

    return { unitPriceMzn, unitPriceEur, totalPriceMzn, totalPriceEur, qtdVal };
  };

  // Totais das entradas filtradas
  const totals = useMemo(() => {
    let totalQty = 0;
    let totalMzn = 0;
    let totalEur = 0;

    filtered.forEach((item) => {
      const { qtdVal, totalPriceMzn, totalPriceEur } = resolveItemPrices(item);
      totalQty += qtdVal;
      totalMzn += totalPriceMzn;
      totalEur += totalPriceEur;
    });

    return { totalQty, totalMzn, totalEur };
  }, [filtered, priceCatalog]);

  // Paginação
  const totalPages = Math.max(1, Math.ceil(sortedEntradas.length / pageSize));
  const paginatedList = useMemo(() => {
    if (pageSize >= 999999) return sortedEntradas;
    const start = (currentPage - 1) * pageSize;
    return sortedEntradas.slice(start, start + pageSize);
  }, [sortedEntradas, currentPage, pageSize]);

  const changePage = (newPage: number) => {
    const p = Math.max(1, Math.min(totalPages, newPage));
    setCurrentPage(p);
  };

  // Exportação rápida para Excel (.xlsx) dos registos filtrados de acordo com a folha ENTRADAS
  const handleExportFilteredToExcel = () => {
    if (isReadOnly || filtered.length === 0) return;
    const cleanData = filtered.map((item) => {
      const { unitPriceMzn, unitPriceEur, totalPriceMzn, totalPriceEur, qtdVal } = resolveItemPrices(item);
      const author = extractRecordAuthor(item as any, usersDirectory);
      return {
        'DATA DE RECEPÇÃO / ENTRADA': formatDateOnly(item['DATA RECEPÇÃO'] || item['DATE']),
        'ESTADO / STATUS': item['STATUS'] || 'RECEBIDA',
        'DESCRIÇÃO DO MATERIAL': item['DESCRIPTION / SHORT TEXT'] || '',
        'PART NUMBER (P/N)': item['N.S / PART NUMBER'] || '',
        'MARCA': item['BRAND'] || '',
        'Nº PO': item['Nº PO'] || (item as any)['PO Nº'] || '',
        'Nº RDA': item['Nº RDA'] || '',
        'FORNECEDOR': item['FORNECEDOR LOCAL'] || item['SUPPLIER'] || '',
        'LOCAL DE AQUISIÇÃO': item['LOCAL DE AQUISIÇÃO'] || (item as any)['PURCHASE SITE'] || '',
        'QUANTIDADE': qtdVal,
        'UNIDADE': item['UN. M'] || 'UN',
        ...(!isStorekeeper ? {
          'PREÇO UNIT. (MZN)': unitPriceMzn,
          'TOTAL MZN': totalPriceMzn,
          'PREÇO UNIT. (EUR)': unitPriceEur,
          'TOTAL EUR': totalPriceEur,
        } : {}),
        'PROJECTO C.C': item['PROJECT'] || '',
        'CATEGORIA': item['CATEGORIA'] || '',
        'EQUIPAMENTO': item['MACHINE BRAND & MODEL'] || item['TYPE OF EQUIPMENT'] || '',
        'REQUISITANTE': cleanRequestorName(item['REQUESTOR'] || ''),
        'LOCALIZAÇÃO NO ARMAZÉM': item['LOCATION'] || '',
        'TIPO DE OPERAÇÃO': item['TYPE OPERATION'] || '',
        'OBSERVAÇÕES': item['OBSERVATIONS'] || '',
        ...(isAdmin ? {
          'REGISTADO POR': author.isLegacy ? LEGACY_AUTHOR_LABEL : author.name,
          'REGISTADO POR USER': author.isLegacy ? LEGACY_AUTHOR_LABEL : author.username,
          'REGISTADO EM': author.registeredAt ? formatMaputoDateTime(author.registeredAt) : LEGACY_AUTHOR_LABEL,
          'ULTIMA EDICAO POR': author.lastEditedBy || LEGACY_AUTHOR_LABEL,
          'ULTIMA EDICAO EM': author.lastEditedAt ? formatMaputoDateTime(author.lastEditedAt) : LEGACY_AUTHOR_LABEL,
        } : {}),
      };
    });

    const ws = XLSX.utils.json_to_sheet(cleanData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'ENTRADAS');
    XLSX.writeFile(wb, `FOLHA_ENTRADAS_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Exportação para PDF dos registos filtrados com autoria
  const handleExportFilteredToPDF = () => {
    if (isReadOnly || filtered.length === 0) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(13);
    doc.text('RENCO PEMBA — Registo de Entradas de Materiais', 14, 14);
    doc.setFontSize(8.5);
    doc.setTextColor(100, 110, 125);
    doc.text(`Exportado em: ${formatMaputoDateTime(new Date())} | Registos: ${filtered.length}`, 14, 20);

    const head = isAdmin
      ? [['Data', 'Descrição Material', 'P/N', 'Qtd', 'Armazém', 'Requisitante', 'Registado por', 'Registado em']]
      : [['Data', 'Descrição Material', 'P/N', 'Qtd', 'Armazém', 'Requisitante']];
    const body = filtered.map((item) => {
      const baseRow = [
        formatDateOnly(item['DATA RECEPÇÃO'] || item['DATE']),
        String(item['DESCRIPTION / SHORT TEXT'] || '').slice(0, 48),
        String(item['N.S / PART NUMBER'] || '--'),
        `+${Number(item['QTD']) || 0} ${item['UN. M'] || 'UN'}`,
        determineRecordWarehouse(item, 'PEMBA'),
        cleanRequestorName(item['REQUESTOR'] || '') || '--',
      ];
      if (!isAdmin) return baseRow;
      const author = extractRecordAuthor(item as any, usersDirectory);
      return [
        ...baseRow,
        author.isLegacy
          ? `${LEGACY_AUTHOR_LABEL} (${LEGACY_AUTHOR_NOTE})`
          : `${author.name}${author.role ? ` (${translateRoleLabel(author.role)})` : ''}`,
        author.registeredAt ? formatMaputoDateTime(author.registeredAt) : LEGACY_AUTHOR_LABEL,
      ];
    });

    const autoTableFunc =
      typeof autoTable === 'function' ? autoTable : (doc as any)?.autoTable || (autoTable as any)?.default;
    if (autoTableFunc) {
      autoTableFunc(doc, {
        head,
        body,
        startY: 24,
        styles: { fontSize: 7.5, cellPadding: 2 },
        headStyles: { fillColor: [6, 95, 70], textColor: [255, 255, 255], fontStyle: 'bold' },
      });
    }
    doc.save(`FOLHA_ENTRADAS_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="space-y-4">
      {entradas.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-16 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto">
            <Database className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">
            {t('common.waitingSync')}
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {t('entradas.emptyDesc')}
          </p>
          {!isReadOnly && (
            <button
              onClick={onOpenEntrada}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-md shadow-emerald-600/20 transition cursor-pointer"
            >
              {t('entradas.registerFirst')}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Barra de Navegação Acessível com Pesquisa, Zoom e Ações Integradas */}
          <div className="bg-slate-900 text-white px-4 py-3 rounded-t-2xl flex flex-wrap items-center justify-between gap-3 select-none border-b border-slate-800">
            {/* Lado Esquerdo: Identificador + Contagem de Entradas + Paginação Rápida */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
                <MoveHorizontal className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold tracking-tight text-white">
                    {t('ops.entriesTableNav')}</span>
                  <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-mono font-semibold border border-emerald-500/30">
                    {filtered.length} entradas {totalPages > 1 ? `(Pág. ${currentPage}/${totalPages})` : ''}
                  </span>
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

            {/* Lado Direito: Zoom + Pesquisa + Filtros + Ordenação + Ações Rápidas */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Painel de Zoom do Visor */}
              <div className="flex items-center gap-1.5 bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-700/80 shadow-2xs">
                <span className="text-[10px] text-emerald-300 font-extrabold flex items-center gap-1 mr-0.5">
                  <ZoomIn className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Zoom:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleZoomChange(tableZoom - 5)}
                  disabled={tableZoom <= 50}
                  className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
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
                  className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-emerald-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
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
                          ? 'bg-emerald-600 text-white shadow-xs'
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
              <div className="relative min-w-[200px] sm:min-w-[230px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('ops.searchPnMatPoRda')}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800 hover:bg-slate-700/80 focus:bg-slate-950 text-white placeholder:text-slate-400 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none transition"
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

              {/* Filtro por Armazém */}
              <select
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none font-medium cursor-pointer max-w-[140px]"
                title={t('ops.filterByWarehouse')}
              >
                <option value="TODOS">{t('ops.allWarehousesShort')}</option>
                <option value="PEMBA">🏛️ Pemba</option>
                <option value="AFUNGI">🌊 Afungi</option>
                <option value="MAPUTO">🏙️ Maputo</option>
              </select>

              {/* Filtro por Projeto */}
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none font-medium cursor-pointer max-w-[140px]"
                title={t('ops.filterByProjectCap')}
              >
                <option value="TODOS">{t('entradas.allProjects')}</option>
                {uniqueProjects.map((proj) => (
                  <option key={proj} value={proj}>
                    {proj}
                  </option>
                ))}
              </select>

              {/* Filtro por Categoria */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none font-medium cursor-pointer max-w-[150px]"
                title={t('cat.filterTitle')}
              >
                <option value="TODAS">{t('cat.allCategories')}</option>
                {uniqueCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {/* Filtro por Registado por (exclusivo ADMIN) */}
              {isAdmin && (
                <select
                  value={authorFilter}
                  onChange={(e) => setAuthorFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none font-medium cursor-pointer max-w-[160px]"
                  title={t('ops.filterByAuthor')}
                >
                  <option value="TODOS">{t('ops.recordedByAll')}</option>
                  {uniqueAuthors.map((authName) => (
                    <option key={authName} value={authName}>
                      {authName}
                    </option>
                  ))}
                  <option value="__LEGACY__">{t('ops.noAuthorLegacy')}</option>
                </select>
              )}

              {/* Alternar Sequência */}
              <button
                type="button"
                onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded-lg transition border border-slate-700 cursor-pointer"
                title={t('ops.toggleEntriesSeq')}
              >
                <ListOrdered className="w-3.5 h-3.5 text-emerald-400" />
                <span>{sortDirection === 'asc' ? '1 → 99' : '99 → 1'}</span>
              </button>

              {/* Botões Exportar Excel e PDF (Ocultos para LEITOR) */}
              {!isReadOnly && (
                <>
                  <button
                    type="button"
                    onClick={handleExportFilteredToExcel}
                    disabled={filtered.length === 0}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg transition border border-slate-700 disabled:opacity-40 cursor-pointer"
                    title={t('ops.exportFilteredExcel')}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('export.excel')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportFilteredToPDF}
                    disabled={filtered.length === 0}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-rose-200 hover:text-white rounded-lg transition border border-slate-700 disabled:opacity-40 cursor-pointer"
                    title={t('ops.exportFilteredDataPdf')}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">PDF</span>
                  </button>
                </>
              )}

              {/* Botão Registar Entrada */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={onOpenEntrada}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-xs cursor-pointer"
                  title={t('ops.registerNewEntryTooltip')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('actions.registerEntrada')}</span>
                </button>
              )}

              {/* Botão Sincronizar (se ADMIN) */}
              {userRole === 'ADMIN' && onSync && (
                <button
                  type="button"
                  onClick={onSync}
                  disabled={isSyncing}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg transition border border-slate-700 disabled:opacity-60 cursor-pointer"
                  title={t('ops.syncWithSheets')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{t('topbar.sync')}</span>
                </button>
              )}

              {/* Descarregar Ficheiro Principal */}
              <a
                href="/api/download-master-excel"
                download
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition border border-slate-700 cursor-pointer"
                title={t('ops.downloadMasterExcel')}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden xl:inline">{t('ops.sheetXlsx')}</span>
              </a>
            </div>
          </div>

          {/* Container Principal da Tabela Reorganizada estritamente de acordo com a Folha de Entrada */}
          <div
            ref={tableContainerRef}
            className="max-h-[68vh] overflow-auto accessible-scrollbar relative bg-white border-x border-b border-slate-200"
          >
            {filtered.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-500 space-y-2">
                <Database className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="font-semibold">{t('common.noFilteredRecords')}</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setProjectFilter('TODOS');
                    setCategoryFilter('TODAS');
                    setAuthorFilter('TODOS');
                  }}
                  className="text-emerald-600 hover:underline font-bold"
                >
                  {t('ops.clearAllFilters')}</button>
              </div>
            ) : (
              <>
              {/* Cartões em Telemóvel */}
              <div className="md:hidden p-3 space-y-2.5 bg-slate-50">
                {paginatedList.map((item, idxM) => {
                  const author = extractRecordAuthor(item as any, usersDirectory);
                  const whKey = determineRecordWarehouse(item, 'PEMBA');
                  return (
                    <div
                      key={`mob-entrada-${item._id || item._rowNumber || idxM}`}
                      onClick={() => setSelectedEntrada(item)}
                      className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 line-clamp-2">
                          {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                        </span>
                        <span className="shrink-0 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-mono font-black text-[11px]">
                          +{Number(item['QTD']) || 0} {item['UN. M'] || 'UN'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 font-mono">
                        <span>{formatDateOnly(item['DATA RECEPÇÃO'] || item['DATE'])}</span>
                        {item['N.S / PART NUMBER'] && <span>PN: {item['N.S / PART NUMBER']}</span>}
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">{whKey}</span>
                      </div>
                      {isAdmin && (
                        <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
                          <span
                            title={author.isLegacy ? LEGACY_AUTHOR_NOTE : undefined}
                            className="font-medium text-slate-700"
                          >
                            {t('ops.recordedByColon')}{' '}
                            {author.isLegacy ? (
                              <span className="text-slate-400">{LEGACY_AUTHOR_LABEL} ({LEGACY_AUTHOR_NOTE})</span>
                            ) : (
                              <>
                                <strong>{author.name}</strong>
                                {author.role ? ` (${translateRoleLabel(author.role)})` : ''}
                                {author.registeredAt ? ` · ${formatMaputoDateTime(author.registeredAt)}` : ''}
                              </>
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <table
                className="hidden md:table w-full text-left border-collapse text-[11px] min-w-[2050px] transition-[zoom] duration-150"
                style={{ zoom: `${tableZoom}%` }}
              >
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[9px] select-none">
                    {/* 1. DATA DA ENTRADA - FIXA À ESQUERDA (APENAS DATA, SEM HORA) */}
                    <th
                      className="sticky left-0 top-0 z-30 bg-slate-100 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-emerald-50 transition select-none border-r border-slate-200 shadow-xs group"
                      onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                      title={t('ops.clickToggleEntriesOrder')}
                    >
                      <div className="flex items-center gap-1.5 text-emerald-800 font-extrabold">
                        <ArrowUpDown className="w-3 h-3 text-emerald-600 group-hover:scale-110 transition-transform" />
                        <span>{t('entradas.entryDate')}</span>
                        <span className="text-[8.5px] px-1 py-0.5 rounded bg-emerald-100 text-emerald-900 font-black">
                          {sortDirection === 'asc' ? '1 → 99' : '99 → 1'}
                        </span>
                      </div>
                    </th>

                    {/* 2. DESCRIÇÃO DO MATERIAL */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 min-w-[210px] shadow-xs">
                      {t('table.description')}
                    </th>

                    {/* 3. PART NUMBER (P/N) - SEPARADO */}
                    <th className="sticky top-0 z-20 bg-slate-100 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-slate-800">
                      {t('table.partNumber')}
                    </th>

                    {/* 4. MARCA - SEPARADA */}
                    <th className="sticky top-0 z-20 bg-slate-100 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-slate-800">
                      {t('table.brand')}</th>

                    {/* 5. Nº PO - SEPARADO */}
                    <th className="sticky top-0 z-20 bg-blue-50/90 py-2 px-2.5 whitespace-nowrap text-center text-blue-950 font-bold border-x border-blue-200/60 shadow-xs">
                      {t('ops.poNoShort')}</th>

                    {/* 6. Nº RDA - SEPARADO */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-blue-700">
                      {t('modal.nRDA')}</th>

                    {/* 7. FORNECEDOR */}
                    <th className="sticky top-0 z-20 bg-purple-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs text-purple-950 font-bold">
                      {t('inv.supplier')}</th>

                    {/* 8. LOCAL DE AQUISIÇÃO */}
                    <th className="sticky top-0 z-20 bg-indigo-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs text-indigo-950 font-bold">
                      {t('ops.purchaseLocationShort')}</th>

                    {/* 9. QUANTIDADE */}
                    <th className="sticky top-0 z-20 bg-emerald-50/80 py-2 px-2.5 whitespace-nowrap text-center text-emerald-900 border-x border-emerald-200/60 shadow-xs">
                      {t('table.qty')}
                    </th>

                    {/* 10. OS PREÇOS - Ocultos para Storekeeper */}
                    {!isStorekeeper && (
                      <>
                        <th className="sticky top-0 z-20 bg-amber-50/40 py-2 px-2.5 whitespace-nowrap text-right min-w-[110px] shadow-xs text-amber-950">
                          {t('table.unitPriceMzn')}</th>
                        <th className="sticky top-0 z-20 bg-amber-50/80 py-2 px-2.5 whitespace-nowrap text-right min-w-[120px] border-x border-amber-200/60 text-amber-950 shadow-xs font-bold">
                          {t('table.totalPriceMzn')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[105px] shadow-xs">
                          {t('ops.unitPriceEurShort')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[110px] shadow-xs">
                          Total EUR (€)
                        </th>
                      </>
                    )}

                    {/* 11. ESTADO / STATUS */}
                    <th className="sticky top-0 z-20 bg-teal-50/80 py-2 px-2.5 whitespace-nowrap text-center text-teal-950 font-bold shadow-xs border-x border-teal-200/60">
                      {t('ops.stateStatus')}</th>

                    {/* 12. LOCALIZAÇÃO NO ARMAZÉM */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-slate-700">
                      {t('audit.location')}</th>

                    {/* 13. ARMAZÉM DEDICADO */}
                    <th className="sticky top-0 z-20 bg-slate-100 py-2 px-2.5 whitespace-nowrap text-center text-slate-800 font-bold shadow-xs border-x border-slate-200">
                      {t('ops.warehouse')}</th>

                    {/* ATRIBUTOS ADICIONAIS */}
                    <th className="sticky top-0 z-20 bg-blue-50/80 py-2 px-2.5 whitespace-nowrap text-center text-blue-900 border-x border-blue-200/60 shadow-xs">
                      {t('ops.projectCc')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">
                      {t('table.category')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">
                      {t('ops.machineEquipment')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">
                      {t('movements.requestor')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">
                      {t('ops.operation')}</th>
                    {isAdmin && (
                      <th className="sticky top-0 z-20 bg-indigo-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs text-indigo-950 font-bold border-l border-indigo-100">
                        {t('ops.recordedBy')}</th>
                    )}

                    {/* AÇÕES (STICKY RIGHT) */}
                    <th className="sticky top-0 right-0 z-30 bg-slate-100 py-2 px-2.5 text-center whitespace-nowrap border-l border-slate-200 shadow-xs">
                      {t('table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedList.map((item, indexInPage) => {
                    const idx = (pageSize >= 999999 ? 0 : (currentPage - 1) * pageSize) + indexInPage;
                    const rowNumber = item._rowNumber || idx + 2;
                    const isLastInSheet = idx === sortedEntradas.length - 1 && sortDirection === 'asc';
                    const { unitPriceMzn, unitPriceEur, totalPriceMzn, totalPriceEur, qtdVal } = resolveItemPrices(item);

                    return (
                      <tr
                        key={`entrada_${item._id || ''}_${item._rowNumber || ''}_${idx}`}
                        onClick={() => setSelectedEntrada(item)}
                        className={`hover:bg-emerald-50/50 transition cursor-pointer group ${
                          isLastInSheet ? 'bg-emerald-50/25 font-medium' : ''
                        }`}
                      >
                        {/* 1. DATA DA ENTRADA - FIXA À ESQUERDA COM SEQUÊNCIA */}
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-emerald-50 py-1.5 px-2.5 font-bold text-emerald-950 font-mono whitespace-nowrap border-r border-slate-200 shadow-xs">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-4 h-4 rounded bg-slate-100 group-hover:bg-emerald-100 text-slate-500 group-hover:text-emerald-900 text-[9px] font-black flex items-center justify-center shrink-0 border border-slate-200"
                              title={`Posição na folha ENTRADAS: Linha ${rowNumber}`}
                            >
                              {idx + 1}
                            </span>
                            <span className="text-slate-800 text-[11px] font-mono font-bold">
                              {formatDateOnly(item['DATE'])}
                            </span>
                            {isLastInSheet && (
                              <span className="text-[8px] bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded font-black border border-emerald-300">
                                {t('ops.recent')}</span>
                            )}
                          </div>
                        </td>

                        {/* 2. DESCRIÇÃO DO MATERIAL */}
                        <td className="py-1.5 px-2.5 min-w-[210px]">
                          <div
                            className="font-bold text-slate-900 text-[11px] line-clamp-1 max-w-xs"
                            title={item['DESCRIPTION / SHORT TEXT']}
                          >
                            {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                          </div>
                          {item['CROSS REFERENCE'] && (
                            <div className="text-[9px] text-slate-400 font-mono">
                              Cross Ref: <span className="text-slate-600 font-semibold">{item['CROSS REFERENCE']}</span>
                            </div>
                          )}
                        </td>

                        {/* 3. PART NUMBER (P/N) - SEPARADO */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-800 whitespace-nowrap bg-slate-50/40">
                          {item['N.S / PART NUMBER'] ? (
                            <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[10.5px] font-bold text-slate-900 border border-slate-300">
                              {item['N.S / PART NUMBER']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* 4. MARCA - SEPARADA */}
                        <td className="py-1.5 px-2.5 text-slate-800 font-semibold whitespace-nowrap bg-slate-50/40">
                          {item['BRAND'] ? (
                            <span className="bg-white px-1.5 py-0.5 rounded text-[10px] font-bold text-slate-800 border border-slate-200">
                              {item['BRAND']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* 5. Nº PO - SEPARADO */}
                        <td className="py-1.5 px-2.5 font-mono text-center whitespace-nowrap bg-blue-50/20 border-x border-blue-100/60">
                          {(item['Nº PO'] || (item as any)['PO Nº']) ? (
                            <span className="bg-blue-100/80 text-blue-900 px-1.5 py-0.5 rounded text-[10px] font-bold border border-blue-200">
                              {item['Nº PO'] || (item as any)['PO Nº']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* 6. Nº RDA - SEPARADO */}
                        <td className="py-1.5 px-2.5 font-mono whitespace-nowrap text-center">
                          {item['Nº RDA'] ? (
                            <span className="font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded text-[10px] border border-blue-200">
                              {item['Nº RDA']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* 7. FORNECEDOR */}
                        <td className="py-1.5 px-2.5 text-slate-700 text-[10.5px] whitespace-nowrap truncate max-w-[140px] bg-purple-50/15" title={item['FORNECEDOR LOCAL'] || item['SUPPLIER']}>
                          <span className="font-semibold text-purple-950">
                            {item['FORNECEDOR LOCAL'] || item['SUPPLIER'] || '--'}
                          </span>
                        </td>

                        {/* 8. LOCAL DE AQUISIÇÃO */}
                        <td className="py-1.5 px-2.5 text-slate-700 text-[10.5px] whitespace-nowrap truncate max-w-[130px] bg-indigo-50/15" title={item['LOCAL DE AQUISIÇÃO'] || (item as any)['PURCHASE SITE']}>
                          <span className="font-medium text-indigo-950">
                            {item['LOCAL DE AQUISIÇÃO'] || (item as any)['PURCHASE SITE'] || '--'}
                          </span>
                        </td>

                        {/* 9. QUANTIDADE */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-emerald-50/20 border-x border-emerald-100/60">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-mono font-black bg-emerald-50 text-emerald-900 border border-emerald-200 text-[11px]">
                            +{qtdVal.toLocaleString()}
                            <span className="text-[8.5px] text-emerald-700 uppercase ml-0.5">
                              {item['UN. M'] || 'UN'}
                            </span>
                          </span>
                        </td>

                        {/* 10. OS PREÇOS - Ocultos para Storekeeper */}
                        {!isStorekeeper && (
                          <>
                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap text-slate-600 text-[10.5px]">
                              {unitPriceMzn > 0
                                ? unitPriceMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap bg-amber-50/20 border-x border-amber-100/60">
                              {totalPriceMzn > 0 ? (
                                <span className="font-extrabold text-amber-900 text-[11px]">
                                  {totalPriceMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  <span className="text-[9px] text-amber-700 ml-1">MZN</span>
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[10px]">--</span>
                              )}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap text-slate-500 text-[10px]">
                              {unitPriceEur > 0
                                ? unitPriceEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap text-slate-700 text-[10.5px]">
                              {totalPriceEur > 0 ? (
                                <span className="font-semibold text-slate-800">
                                  {totalPriceEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[10px]">--</span>
                              )}
                            </td>
                          </>
                        )}

                        {/* 11. ESTADO / STATUS */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-teal-50/15 border-x border-teal-100/60">
                          {(() => {
                            const status = String(item['STATUS'] || 'RECEBIDA').toUpperCase();
                            let badgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                            if (status.includes('PARCIAL')) {
                              badgeClass = 'bg-amber-100 text-amber-800 border-amber-300';
                            } else if (status.includes('INSPEC') || status.includes('INSPEÇÃO')) {
                              badgeClass = 'bg-sky-100 text-sky-800 border-sky-300';
                            } else if (status.includes('PEND')) {
                              badgeClass = 'bg-rose-100 text-rose-800 border-rose-300';
                            } else if (status.includes('CONF')) {
                              badgeClass = 'bg-teal-100 text-teal-800 border-teal-300';
                            }
                            return (
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold border ${badgeClass}`}>
                                {status}
                              </span>
                            );
                          })()}
                        </td>

                        {/* 12. LOCALIZAÇÃO */}
                        <td className="py-1.5 px-2.5 text-slate-700 text-[10.5px] whitespace-nowrap font-mono font-medium">
                          {item['LOCATION'] || ''}
                        </td>

                        {/* 13. ARMAZÉM DEDICADO */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap border-x border-slate-100">
                          {(() => {
                            const whKey = determineRecordWarehouse(item, 'PEMBA');
                            const theme = getWarehouseTheme(whKey);
                            return (
                              <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${theme.badgeClass}`}>
                                <span>{theme.icon}</span>
                                <span>{whKey}</span>
                              </span>
                            );
                          })()}
                        </td>

                        {/* PROJECTO C.C */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-blue-50/20 border-x border-blue-100/60 font-mono">
                          <span className="inline-flex items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-blue-50 text-blue-800 border border-blue-200">
                            {item['PROJECT'] || '8900'}
                          </span>
                        </td>

                        {/* CATEGORIA */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            {item['CATEGORIA'] || 'GERAL'}
                          </span>
                        </td>

                        {/* MÁQUINA / EQUIPAMENTO */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-700 text-[10.5px] whitespace-nowrap font-medium">
                          {item['MACHINE BRAND & MODEL'] ? (
                            <span className="text-slate-800 font-semibold text-[10px]">{item['MACHINE BRAND & MODEL']}</span>
                          ) : item['TYPE OF EQUIPMENT'] ? (
                            <span className="text-slate-700 text-[10px]">{item['TYPE OF EQUIPMENT']}</span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* REQUISITANTE */}
                        <td className="py-1.5 px-2.5 text-slate-800 font-medium whitespace-nowrap">
                          {cleanRequestorName(item['REQUESTOR']) || '--'}
                        </td>

                        {/* OPERAÇÃO */}
                        <td className="py-1.5 px-2.5 text-slate-500 text-[10px] whitespace-nowrap">
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                            {item['TYPE OPERATION'] || t('ops.entryUpper')}
                          </span>
                        </td>

                        {/* REGISTADO POR (exclusivo ADMIN) */}
                        {isAdmin && (
                          <td className="py-1.5 px-2.5 whitespace-nowrap bg-indigo-50/15 border-l border-indigo-100/60">
                            {(() => {
                              const author = extractRecordAuthor(item as any, usersDirectory);
                              if (author.isLegacy) {
                                return (
                                  <span
                                    title={LEGACY_AUTHOR_NOTE}
                                    className="inline-flex flex-col text-slate-400 cursor-help"
                                  >
                                    <span className="font-bold text-xs">{LEGACY_AUTHOR_LABEL}</span>
                                    <span className="text-[9px] text-slate-400">{LEGACY_AUTHOR_NOTE}</span>
                                  </span>
                                );
                              }
                              return (
                                <div className="leading-tight">
                                  <div className="font-bold text-slate-800 text-[10.5px] flex items-center gap-1">
                                    <span>{author.name}</span>
                                    {author.role && (
                                      <span className="px-1 py-0.2 rounded bg-indigo-100 text-indigo-800 text-[8.5px] font-bold">
                                        {translateRoleLabel(author.role)}
                                      </span>
                                    )}
                                  </div>
                                  {author.registeredAt && (
                                    <div className="text-[9.5px] text-slate-500 font-mono">
                                      {formatMaputoDateTime(author.registeredAt)}
                                    </div>
                                  )}
                                  {author.lastEditedBy && (
                                    <div className="text-[9px] text-amber-700 font-medium">
                                      {t('ops.editedByColon')} {author.lastEditedBy}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        )}

                        {/* AÇÕES (STICKY RIGHT) */}
                        <td
                          className="sticky right-0 z-20 bg-slate-50 group-hover:bg-emerald-50/80 py-1.5 px-2 text-center whitespace-nowrap border-l border-slate-200"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedEntrada(item)}
                              className="p-1 rounded text-slate-500 hover:text-emerald-700 hover:bg-emerald-100 transition cursor-pointer"
                              title={t('ops.viewDetailedEntry')}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {!isReadOnly && onUpdateEntrada && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEntrada(item);
                                  setEditForm({ ...item });
                                  setEditError(null);
                                }}
                                className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-100 transition cursor-pointer"
                                title={t('ops.editEntryTooltip')}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!isReadOnly && onDeleteEntrada && (
                              <button
                                type="button"
                                onClick={() => setDeletingEntrada(item)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                                title={t('ops.deleteEntryDeduct')}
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
              </>
            )}
          </div>

          {/* Barra de Rodapé: Paginação e Resumo Estatístico */}
          <div className="bg-slate-900 text-white px-4 py-2.5 rounded-b-2xl border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            {/* Lado Esquerdo: Totais Gerais Filtrados */}
            <div className="flex items-center gap-4 flex-wrap text-slate-300">
              <span>
                {t('ops.totalFilteredColon')} <strong className="text-white font-mono">{filtered.length}</strong> entradas
              </span>
              <span className="h-3 w-px bg-slate-700" />
              <span>
                {t('ops.totalQtyColon')} <strong className="text-emerald-400 font-mono">+{totals.totalQty.toLocaleString()}</strong>
              </span>
              {totals.totalMzn > 0 && (
                <>
                  <span className="h-3 w-px bg-slate-700" />
                  <span>
                    Total MZN:{' '}
                    <strong className="text-amber-400 font-mono">
                      {totals.totalMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN
                    </strong>
                  </span>
                </>
              )}
              {totals.totalEur > 0 && (
                <>
                  <span className="h-3 w-px bg-slate-700" />
                  <span>
                    {t('b4b.totalEurColon')}{' '}
                    <strong className="text-emerald-400 font-mono">
                      {totals.totalEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                    </strong>
                  </span>
                </>
              )}
            </div>

            {/* Lado Direito: Seletor de Tamanho e Paginação */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <span>{t('shell.itemsColon')}</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="bg-slate-800 text-white rounded px-1.5 py-0.5 text-[11px] border border-slate-700 focus:outline-none"
                >
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                  <option value={999999}>Todas</option>
                </select>
              </div>

              <span className="text-slate-500 font-mono text-[11px]">
                {filtered.length > 0 ? (currentPage - 1) * pageSize + 1 : 0} -{' '}
                {Math.min(currentPage * pageSize, filtered.length)} {t('common.of')} {filtered.length}
              </span>

              {totalPages > 1 && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => changePage(1)}
                    disabled={currentPage === 1}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 transition cursor-pointer"
                    title={t('ops.firstPage')}
                  >
                    <ChevronsLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => changePage(currentPage - 1)}
                    disabled={currentPage === 1}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 transition cursor-pointer"
                    title={t('ops.prevPage')}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono font-bold text-white px-1.5 text-xs">
                    {currentPage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => changePage(currentPage + 1)}
                    disabled={currentPage === totalPages}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 transition cursor-pointer"
                    title={t('ops.nextPage')}
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => changePage(totalPages)}
                    disabled={currentPage === totalPages}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-30 transition cursor-pointer"
                    title={t('ops.lastPage')}
                  >
                    <ChevronsRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE FICHA DETALHADA DA ENTRADA */}
      {selectedEntrada && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setSelectedEntrada(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header do Modal */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center">
                  <ArrowDownLeft className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight flex items-center gap-2">
                    <span>{t('entradas.entryCard')}</span>
                    {selectedEntrada['Nº RDA'] && (
                      <span className="text-xs bg-blue-500/30 text-blue-300 font-mono px-2 py-0.5 rounded-full border border-blue-400/30">
                        RDA: {selectedEntrada['Nº RDA']}
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {t('ops.entriesSheetRow')} {selectedEntrada._rowNumber || '--'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntrada(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                title={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Conteúdo do Modal */}
            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
              {/* Informações Principais do Artigo */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {t('modal.description')}
                  </span>
                  {selectedEntrada['CATEGORIA'] && (
                    <span className="text-[10px] font-semibold bg-white text-slate-700 px-2 py-0.5 rounded-full border border-slate-200">
                      {selectedEntrada['CATEGORIA']}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold text-slate-900">
                  {selectedEntrada['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1 border-t border-slate-200/60">
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('entradas.entryDate')}:</span>
                    <span className="font-mono text-emerald-800 font-bold">
                      {formatDateOnly(selectedEntrada['DATA RECEPÇÃO'] || selectedEntrada['DATE'])}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('table.partNumber')}:</span>
                    <span className="font-mono font-black text-slate-900 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 inline-block">
                      {selectedEntrada['N.S / PART NUMBER'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('ops.brandParenColon')}</span>
                    <span className="font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 inline-block">
                      {selectedEntrada['BRAND'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('ops.projectCcColon')}</span>
                    <span className="font-bold text-blue-700">
                      {selectedEntrada['PROJECT'] || '8900'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Quantidade e Preços */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-emerald-50 p-3.5 rounded-xl border border-emerald-200">
                  <span className="text-[10px] font-bold text-emerald-700 uppercase block mb-0.5">
                    {t('ops.entryQty')}</span>
                  <div className="text-xl font-mono font-black text-emerald-950">
                    +{selectedEntrada['QTD']} {selectedEntrada['UN. M'] || 'UN'}
                  </div>
                  <span className="text-[10px] text-emerald-800 mt-1 block font-medium">
                    {selectedEntrada['TYPE OPERATION'] || t('ops.materialEntryUpper')}
                  </span>
                </div>

                {!isStorekeeper ? (
                  (() => {
                    const selPrices = resolveItemPrices(selectedEntrada);
                    return (
                      <>
                        <div className="bg-amber-50 p-3.5 rounded-xl border border-amber-200">
                          <span className="text-[10px] font-bold text-amber-800 uppercase block mb-0.5">
                            {t('table.totalPriceMzn')}</span>
                          <div className="text-lg font-mono font-black text-amber-950">
                            {selPrices.totalPriceMzn > 0
                              ? selPrices.totalPriceMzn.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }) + ' MZN'
                              : '--'}
                          </div>
                          <span className="text-[10px] text-amber-800 block mt-1">
                            Unit: {selPrices.unitPriceMzn > 0 ? selPrices.unitPriceMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' MZN' : '--'}
                          </span>
                        </div>

                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                          <span className="text-[10px] font-bold text-slate-600 uppercase block mb-0.5">
                            {t('table.totalPriceEur')}</span>
                          <div className="text-lg font-mono font-black text-slate-900">
                            {selPrices.totalPriceEur > 0
                              ? selPrices.totalPriceEur.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }) + ' €'
                              : '--'}
                          </div>
                          <span className="text-[10px] text-slate-500 block mt-1">
                            Unit: {selPrices.unitPriceEur > 0 ? selPrices.unitPriceEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €' : '--'}
                          </span>
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <div className="col-span-2 bg-amber-50/70 p-3.5 rounded-xl border border-amber-200/80 text-amber-900 text-xs flex items-center gap-2">
                    <span>🔒</span>
                    <span className="font-semibold">{t('entradas.priceRestricted')}</span>
                  </div>
                )}
              </div>

              {/* Rastreabilidade, PO e Fornecedor */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                  {t('table.traceability')} {t('ops.entriesSheetParen')}</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('ops.poNoOrderColon')}</span>
                    <span className="font-mono font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 inline-block">
                      {selectedEntrada['Nº PO'] || (selectedEntrada as any)['PO Nº'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('table.rda')}:</span>
                    <span className="font-mono font-bold text-blue-600 bg-blue-50/60 px-2 py-0.5 rounded border border-blue-200 inline-block">
                      {selectedEntrada['Nº RDA'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('entradas.supplier')}</span>
                    <span className="font-bold text-purple-950">
                      {selectedEntrada['FORNECEDOR LOCAL'] || selectedEntrada['SUPPLIER'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('ops.purchaseLocationColon')}</span>
                    <span className="font-semibold text-indigo-950">
                      {selectedEntrada['LOCAL DE AQUISIÇÃO'] || (selectedEntrada as any)['PURCHASE SITE'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('ops.stateStatusColon')}</span>
                    {(() => {
                      const st = String(selectedEntrada['STATUS'] || 'RECEBIDA').toUpperCase();
                      let badge = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                      if (st.includes('PARCIAL')) badge = 'bg-amber-100 text-amber-800 border-amber-300';
                      else if (st.includes('INSPEC') || st.includes('INSPEÇÃO')) badge = 'bg-sky-100 text-sky-800 border-sky-300';
                      else if (st.includes('PEND')) badge = 'bg-rose-100 text-rose-800 border-rose-300';
                      return (
                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge}`}>
                          {st}
                        </span>
                      );
                    })()}
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('table.projectCC')}:</span>
                    <span className="font-bold text-blue-700">
                      {selectedEntrada['PROJECT'] || '8900'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('table.requestor')}:</span>
                    <span className="font-semibold text-slate-800">
                      {cleanRequestorName(selectedEntrada['REQUESTOR']) || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block font-semibold">{t('table.location')}:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedEntrada['LOCATION'] || '--'}
                    </span>
                  </div>
                  {selectedEntrada['CROSS REFERENCE'] && (
                    <div>
                      <span className="text-slate-400 text-[10px] block font-semibold">Cross Reference:</span>
                      <span className="font-mono font-semibold text-slate-700">
                        {selectedEntrada['CROSS REFERENCE']}
                      </span>
                    </div>
                  )}
                  {selectedEntrada['MACHINE BRAND & MODEL'] && (
                    <div className="col-span-2">
                      <span className="text-slate-400 text-[10px] block font-semibold">{t('table.machineModel')}:</span>
                      <span className="font-semibold text-slate-800">
                        {selectedEntrada['MACHINE BRAND & MODEL']}
                      </span>
                    </div>
                  )}
                </div>
                {selectedEntrada['OBSERVATIONS'] && (
                  <div className="pt-2 border-t border-slate-200/60 text-xs">
                    <span className="text-slate-400 text-[10px] block">{t('entradas.notes')}</span>
                    <p className="text-slate-700 italic mt-0.5">{selectedEntrada['OBSERVATIONS']}</p>
                  </div>
                )}

                {/* Controlo de Autoria (Só Leitura - exclusivo ADMIN) */}
                {isAdmin && (() => {
                  const author = extractRecordAuthor(selectedEntrada as any, usersDirectory);
                  return (
                    <div className="pt-2 border-t border-slate-200/60 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-100">
                        <span className="text-[10px] font-bold uppercase text-indigo-700 flex items-center gap-1">
                          <UserCheck className="w-3 h-3" /> {t('ops.recordedBy')}</span>
                        {author.isLegacy ? (
                          <div className="mt-0.5 text-slate-500">
                            <strong>{LEGACY_AUTHOR_LABEL}</strong> · {LEGACY_AUTHOR_NOTE}
                          </div>
                        ) : (
                          <div className="mt-0.5 text-slate-800">
                            <strong>{author.name}</strong>
                            {author.role ? ` (${translateRoleLabel(author.role)})` : ''}
                            {author.registeredAt && (
                              <div className="text-[10.5px] text-slate-500 font-mono">
                                {formatMaputoDateTime(author.registeredAt)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      {author.lastEditedBy && (
                        <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-100">
                          <span className="text-[10px] font-bold uppercase text-amber-800 block">
                            {t('ops.lastEditBy')}</span>
                          <div className="mt-0.5 text-slate-800">
                            <strong>{author.lastEditedBy}</strong>
                            {author.lastEditedAt && (
                              <div className="text-[10.5px] text-slate-500 font-mono">
                                {formatMaputoDateTime(author.lastEditedAt)}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Footer do Modal */}
            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {!isReadOnly && onDeleteEntrada && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedEntrada;
                      setSelectedEntrada(null);
                      setDeletingEntrada(target);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg border border-rose-200 transition cursor-pointer"
                    title={t('ops.deleteThisEntryDeduct')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('ops.deleteEntry')}</span>
                  </button>
                )}
                {!isReadOnly && onUpdateEntrada && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedEntrada;
                      setSelectedEntrada(null);
                      setEditingEntrada(target);
                      setEditForm({ ...target });
                      setEditError(null);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg border border-blue-200 transition cursor-pointer"
                    title={t('ops.editEntryFields')}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{t('ops.editRecord')}</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedEntrada(null)}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                {t('common.close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edição de Entrada de Material */}
      {editingEntrada && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Cabeçalho */}
            <div className="bg-gradient-to-r from-emerald-700 to-teal-800 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-emerald-200" />
                <h3 className="font-bold text-sm">{t('ops.editEntryRecord')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingEntrada(null)}
                className="text-emerald-200 hover:text-white hover:bg-white/10 p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Formulário de Edição */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
              {/* Banner Só-Leitura do Autor Original (exclusivo ADMIN) */}
              {isAdmin && (() => {
                const author = extractRecordAuthor(editingEntrada as any, usersDirectory);
                return (
                  <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-[11px] flex flex-wrap items-center justify-between gap-2 text-indigo-950">
                    <div>
                      <span className="font-bold">{t('ops.recordedByReadonly1')} </span>
                      {author.isLegacy ? (
                        <span className="text-slate-600">{LEGACY_AUTHOR_LABEL} ({LEGACY_AUTHOR_NOTE})</span>
                      ) : (
                        <span>
                          <strong>{author.name}</strong>
                          {author.role ? ` (${translateRoleLabel(author.role)})` : ''}
                          {author.registeredAt ? ` em ${formatMaputoDateTime(author.registeredAt)}` : ''}
                        </span>
                      )}
                    </div>
                    {author.lastEditedBy && (
                      <span className="text-amber-800 font-semibold">
                        {t('ops.lastEditColon')} {author.lastEditedBy} ({formatMaputoDateTime(author.lastEditedAt)})
                      </span>
                    )}
                  </div>
                );
              })()}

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
                    {t('ops.materialDescReq')}</label>
                  <input
                    type="text"
                    value={editForm['DESCRIPTION / SHORT TEXT'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'DESCRIPTION / SHORT TEXT': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder={t('ops.fullMaterialDescPlaceholder')}
                  />
                </div>

                {/* Part Number */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    N.S / Part Number
                  </label>
                  <input
                    type="text"
                    value={editForm['N.S / PART NUMBER'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'N.S / PART NUMBER': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-mono font-bold text-slate-900"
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
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder="Ex: CAT, Komatsu, Bosch"
                  />
                </div>

                {/* Quantidade e Unidade */}
                <div>
                  <label className="block text-[11px] font-bold text-emerald-800 mb-1">
                    {t('ops.entryQtyReq')}</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={editForm['QTD'] !== undefined ? editForm['QTD'] : ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, QTD: Number(e.target.value) || 0 }))}
                    className="w-full text-xs p-2 bg-emerald-50/60 border border-emerald-300 rounded-lg outline-none focus:border-emerald-600 font-bold text-emerald-950"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.unitOfMeasure')}</label>
                  <input
                    type="text"
                    value={editForm['UN. M'] || 'UN'}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'UN. M': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder="UN, PC, KG, LT, M"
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
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-mono text-slate-900"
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
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-mono text-slate-900"
                  />
                </div>

                {/* Fornecedor Local */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.localSupplier')}</label>
                  <input
                    type="text"
                    value={editForm['FORNECEDOR LOCAL'] || editForm['SUPPLIER'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'FORNECEDOR LOCAL': e.target.value, SUPPLIER: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder={t('ops.supplierNamePlaceholder')}
                  />
                </div>

                {/* Local de Aquisição */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.purchaseLocation')}</label>
                  <input
                    type="text"
                    value={editForm['LOCAL DE AQUISIÇÃO'] || (editForm as any)['PURCHASE SITE'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'LOCAL DE AQUISIÇÃO': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder={t('b5.phLocationsOrigin')}
                  />
                </div>

                {/* Localização no Armazém */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.warehouseLocation')}</label>
                  <input
                    type="text"
                    value={editForm['LOCATION'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, LOCATION: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-mono font-medium text-slate-900"
                    placeholder={t('ops.shelfDrawerPlaceholder')}
                  />
                </div>

                {/* Projecto C.C */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.projectCc')}</label>
                  <input
                    type="text"
                    value={editForm['PROJECT'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, PROJECT: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder="Ex: 8900"
                  />
                </div>

                {/* Requisitante */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('movements.requestor')}</label>
                  <input
                    type="text"
                    value={editForm['REQUESTOR'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, REQUESTOR: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder={t('ops.requestorName')}
                  />
                </div>

                {/* Estado / Status */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.entryStatus')}</label>
                  <select
                    value={editForm['STATUS'] || 'RECEBIDA'}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, STATUS: e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-bold text-slate-900"
                  >
                    <option value="RECEBIDA">{t('rda.badgeReceived')}</option>
                    <option value="RECEBIDA PARCIAL">RECEBIDA PARCIAL</option>
                    <option value="EM INSPEÇÃO">{t('ops.inInspectionUpper')}</option>
                    <option value="PENDENTE">{t('rda.badgePending')}</option>
                  </select>
                </div>

                {/* Ref Cruzada */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.crossRefPt')}</label>
                  <input
                    type="text"
                    value={editForm['CROSS REFERENCE'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'CROSS REFERENCE': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-mono text-slate-900"
                    placeholder={t('ops.optional')}
                  />
                </div>

                {/* Operação / Nº PO */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    {t('ops.opTypePoNo')}</label>
                  <input
                    type="text"
                    value={editForm['TYPE OPERATION'] || ''}
                    onChange={(e) => setEditForm((prev) => ({ ...prev, 'TYPE OPERATION': e.target.value }))}
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900"
                    placeholder="ENTRADA / PO-..."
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
                    className="w-full text-xs p-2 bg-slate-50 border border-slate-300 rounded-lg outline-none focus:border-emerald-500 font-medium text-slate-900 resize-none"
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
                onClick={() => setEditingEntrada(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={async () => {
                  if (!onUpdateEntrada || !editingEntrada) return;
                  if (!editForm['DESCRIPTION / SHORT TEXT'] && !editForm['N.S / PART NUMBER']) {
                    setEditError('Por favor informe a Descrição ou Part Number.');
                    return;
                  }
                  if (!editForm['QTD'] || Number(editForm['QTD']) <= 0) {
                    setEditError('A quantidade deve ser superior a zero.');
                    return;
                  }
                  setIsSavingEdit(true);
                  setEditError(null);
                  try {
                    const res = await onUpdateEntrada(editingEntrada, editForm);
                    if (res && res.success === false) {
                      setEditError(res.error || 'Erro ao atualizar registo de entrada.');
                    } else {
                      setEditingEntrada(null);
                    }
                  } catch (err: any) {
                    setEditError(err.message || 'Erro ao salvar alterações.');
                  } finally {
                    setIsSavingEdit(false);
                  }
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-50"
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

      {/* Modal de Confirmação de Eliminação de Entrada */}
      {deletingEntrada && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="bg-rose-600 text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-200" />
                <h3 className="font-bold text-sm">{t('ops.deleteMaterialEntry')}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDeletingEntrada(null)}
                className="text-rose-200 hover:text-white p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold block">{t('ops.autoStockAdjustColon')}</span>
                  <span>
                    {t('ops.whenDeletingEntryPrefix')}{' '}
                    <strong>
                      {deletingEntrada.QTD || 0} {deletingEntrada['UN. M'] || 'UN'}
                    </strong>{' '}
                    {t('ops.willBeAutomatically')} <strong>descontada</strong> {t('ops.fromWhPhysicalStock')}</span>
                </div>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1">
                <div>
                  <span className="text-slate-400 text-[10px] block">{t('ops.materialColon')}</span>
                  <span className="font-bold text-slate-900">
                    {deletingEntrada['DESCRIPTION / SHORT TEXT'] || '--'}
                  </span>
                </div>
                {deletingEntrada['N.S / PART NUMBER'] && (
                  <div>
                    <span className="text-slate-400 text-[10px] block">Part Number:</span>
                    <span className="font-mono text-slate-800">
                      {deletingEntrada['N.S / PART NUMBER']}
                    </span>
                  </div>
                )}
                <div>
                  <span className="text-slate-400 text-[10px] block">{t('ops.quantityColon')}</span>
                  <span className="font-bold text-rose-700">
                    {deletingEntrada.QTD || 0} {deletingEntrada['UN. M'] || 'UN'}
                  </span>
                </div>
              </div>

              <p className="text-slate-500 text-[11px]">
                {t('ops.confirmDeleteEntryMsg')}</p>
            </div>

            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingEntrada(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  if (!onDeleteEntrada) return;
                  setIsDeleting(true);
                  try {
                    await onDeleteEntrada(deletingEntrada);
                    setDeletingEntrada(null);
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
    </div>
  );
};
