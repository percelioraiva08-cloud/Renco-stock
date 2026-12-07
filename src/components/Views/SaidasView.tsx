import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Minus,
  Search,
  ArrowUpRight,
  Database,
  RefreshCw,
  Download,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  MoveHorizontal,
  ZoomIn,
  Plus,
  RotateCcw,
  X,
  ListOrdered,
  ArrowUpDown,
  Eye,
  Calendar,
  Layers,
  Coins,
  Truck,
  Hash,
  Filter,
  User,
  ExternalLink,
  Package,
  FileSpreadsheet,
  Pencil,
  Trash2,
  AlertTriangle,
  Save,
  Loader2,
  Building2,
  Printer,
  FileText,
  UserCheck,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { EquipamentoRecord, SaidaRecord, UserRole } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { formatDateOnly, formatToDDMMYYYY, formatToYYYYMMDD } from '../../utils/dateUtils';
import { findProject, RENCO_PROJECTS, getCommesseDescriptionForProject } from '../../utils/projectUtils';
import { FichaSaidaMaterialModal } from '../FichaSaidaMaterialModal';
import { useDebounce } from '../../hooks/useDebounce';
import { parseCrossReferences } from '../../utils/crossReferenceUtils';
import {
  findMasterEquipmentForSaida,
  getEquipmentKey,
  getEquipmentSituationWarning,
  resolveCommesseForMasterLocation,
  searchMasterEquipamentos,
} from '../../utils/equipmentImport';
import { sheetsService } from '../../services/sheetsService';
import { AppsScriptCodeModal } from '../AppsScriptCodeModal';
import { authService } from '../../services/authService';
import {
  extractRecordAuthor,
  formatMaputoDateTime,
  LEGACY_AUTHOR_LABEL,
  LEGACY_AUTHOR_NOTE,
  translateRoleLabel,
} from '../../utils/authorUtils';

// Helper robusto para extração de Ordem de Trabalho
export const getSaidaWorkOrder = (item: any): string => {
  if (!item) return '';
  let val =
    item['ORDEM DE TRABALHO'] ||
    item['Nº ORDEM DE TRABALHO'] ||
    item['ORDEM TRABALHO'] ||
    item['ORDEM\nTRABALHO'] ||
    item['ORDEM\n DE TRABALHO'] ||
    item['Nº ORDEM'] ||
    item['OT'] ||
    item['O.T.'] ||
    item['WORK ORDER'] ||
    item['WORK ORDER Nº'] ||
    item['ORDEM DE SERVIÇO'] ||
    item['OS'] ||
    item['COL_2'] ||
    '';

  if (!val || String(val).trim() === '') {
    for (const k of Object.keys(item)) {
      const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if ((lk.includes('ordem') && lk.includes('trabalho')) || lk === 'ot' || lk === 'workorder') {
        if (item[k] !== undefined && item[k] !== null && String(item[k]).trim() !== '') {
          val = item[k];
          break;
        }
      }
    }
  }

  if (!val && item['TYPE OPERATION']) {
    const op = String(item['TYPE OPERATION']).trim();
    if (op && !['SAIDA', 'SAÍDA', 'OUTPUT', 'CONSUMO'].includes(op.toUpperCase())) {
      val = op;
    }
  }

  const ot = String(val || '').trim();
  if (ot === '-' || ot === 'N/A' || ot.toLowerCase().includes('sem resultado') || ot.toLowerCase() === 'saída' || ot.toLowerCase() === 'saida') {
    return '';
  }
  return ot;
};

// Helper robusto para extração de Tipo de Manutenção
export const getSaidaTipoManut = (item: any): string => {
  if (!item) return '';
  let val =
    item['TIPO DE MANUTENÇÃO'] ||
    item['TIPO MANUTENCAO'] ||
    item['TIPO DE MANUTENCAO'] ||
    item['TIPO \nMANUTENÇAO'] ||
    item['TIPO\nMANUTENCAO'] ||
    item['TIPO\n MANUTENÇÃO'] ||
    item['MANUTENCAO'] ||
    item['MANUTENÇÃO'] ||
    item['TIPO MANUT'] ||
    item['MAINTENANCE TYPE'] ||
    item['TYPE OF MAINTENANCE'] ||
    item['TIPO DE INTERVENÇÃO'] ||
    item['INTERVENÇÃO'] ||
    item['COL_21'] ||
    '';

  if (!val || String(val).trim() === '') {
    for (const k of Object.keys(item)) {
      const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      if (lk.includes('tipo') && (lk.includes('manut') || lk.includes('interv') || lk.includes('maintenance'))) {
        if (item[k] !== undefined && item[k] !== null && String(item[k]).trim() !== '') {
          val = item[k];
          break;
        }
      }
    }
  }

  const raw = String(val || '').trim();
  if (!raw || raw === '-' || raw === 'N/A' || raw.toLowerCase().includes('sem resultado')) {
    return '';
  }
  const lower = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (lower.includes('prev')) return 'M.PREVENTIVA';
  if (lower.includes('corr')) return 'M.CORRETIVA';
  if (lower.includes('oper') || lower.includes('ma') || lower.includes('mau')) return 'M.OPERAÇAO';
  return raw;
};

interface SaidasViewProps {
  saidas: SaidaRecord[];
  stocks?: any[];
  entradas?: any[];
  rda?: any[];
  equipamentos?: EquipamentoRecord[];
  onOpenSaida: () => void;
  onSync?: () => void;
  onSyncSaidasWithEquipamentos?: () => Promise<{
    success: boolean;
    matchedCount: number;
    updatedCount: number;
    error?: string;
  }>;
  isSyncing: boolean;
  userRole: UserRole;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  lastAddedRow?: number;
  onUpdateSaida?: (originalSaida: Partial<SaidaRecord>, updatedFields: Partial<SaidaRecord>) => Promise<any>;
  onDeleteSaida?: (saida: Partial<SaidaRecord>) => Promise<any>;
}

export const SaidasView: React.FC<SaidasViewProps> = ({
  saidas = [],
  stocks = [],
  entradas = [],
  rda = [],
  equipamentos = [],
  onOpenSaida,
  onSync,
  onSyncSaidasWithEquipamentos,
  isSyncing,
  userRole,
  activeWarehouseContext = 'ALL',
  lastAddedRow,
  onUpdateSaida,
  onDeleteSaida,
}) => {
  const safeSaidas = Array.isArray(saidas) ? saidas : [];
  const safeEquipamentos = Array.isArray(equipamentos) ? equipamentos : [];
  const { t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebounce(searchTerm, 180);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [projectFilter, setProjectFilter] = useState<string>('TODOS');
  const [categoryFilter, setCategoryFilter] = useState<string>('TODAS');
  const [workOrderFilter, setWorkOrderFilter] = useState<string>('TODAS');
  const [maintenanceTypeFilter, setMaintenanceTypeFilter] = useState<string>('TODOS');
  const [authorFilter, setAuthorFilter] = useState<string>('TODOS');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [selectedSaida, setSelectedSaida] = useState<SaidaRecord | null>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const usersDirectory = useMemo(() => authService.getUsers(), [safeSaidas.length, userRole, isSyncing]);

  // Estados de Edição e Eliminação
  const [editingSaida, setEditingSaida] = useState<SaidaRecord | null>(null);
  const [deletingSaida, setDeletingSaida] = useState<SaidaRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [editEquipSearch, setEditEquipSearch] = useState('');
  const [editMatchedEquip, setEditMatchedEquip] = useState<EquipamentoRecord | null>(null);
  const [isSyncingEquip, setIsSyncingEquip] = useState(false);
  const [equipSyncBanner, setEquipSyncBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isFormattingSheetDates, setIsFormattingSheetDates] = useState(false);
  const [sheetDateBanner, setSheetDateBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
    needsScriptUpdate?: boolean;
  } | null>(null);
  const [isAppsScriptModalOpen, setIsAppsScriptModalOpen] = useState(false);

  // Zoom da Tabela (Padrão 85%, persistido no localStorage)
  const [tableZoom, setTableZoom] = useState<number>(() => {
    const saved = localStorage.getItem('saidas_table_zoom');
    return saved ? Math.max(50, Math.min(140, Number(saved))) : 85;
  });

  const handleZoomChange = (newZoom: number) => {
    const clamped = Math.max(50, Math.min(140, newZoom));
    setTableZoom(clamped);
    localStorage.setItem('saidas_table_zoom', String(clamped));
  };

  const tableContainerRef = useRef<HTMLDivElement>(null);
  const lastRowRef = useRef<HTMLTableRowElement | null>(null);
  const isAdmin = String(userRole || '').toUpperCase() === 'ADMIN';
  const isReadOnly = userRole === 'LEITOR';
  const isStorekeeper = userRole === 'OPERADOR' || String(userRole).toUpperCase() === 'STOREKEEPER';

  // Se o utilizador pesquisar ou alterar filtros, reinicia a página
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, sortDirection, projectFilter, categoryFilter, workOrderFilter, maintenanceTypeFilter, authorFilter, pageSize]);

  const uniqueAuthors = useMemo(() => {
    const set = new Set<string>();
    safeSaidas.forEach((item) => {
      const a = extractRecordAuthor(item as any, usersDirectory);
      if (!a.isLegacy && a.name) set.add(a.name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [safeSaidas, usersDirectory]);

  // Lista de Categorias únicas presentes nas saídas
  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    safeSaidas.forEach((item) => {
      if (!item) return;
      const cat = String(item['CATEGORIA'] || '').trim();
      if (cat && cat !== '-' && cat !== 'N/A' && cat !== 'Sem Categoria') {
        set.add(cat);
      }
    });
    return Array.from(set).sort();
  }, [safeSaidas]);

  // Lista de Projetos C.C únicos presentes nas saídas
  const uniqueProjects = useMemo(() => {
    const set = new Set<string>();
    safeSaidas.forEach((item) => {
      if (!item) return;
      const proj = String(item['PROJECT C.C'] || '').trim();
      if (proj && proj !== '-' && proj !== 'N/A') {
        set.add(proj);
      }
    });
    return Array.from(set).sort();
  }, [safeSaidas]);

  // Lista de Ordens de Trabalho únicas presentes na Folha Saída (Coluna B)
  const uniqueWorkOrders = useMemo(() => {
    const set = new Set<string>();
    safeSaidas.forEach((item) => {
      if (!item) return;
      const ot = getSaidaWorkOrder(item);
      if (ot) {
        set.add(ot);
      }
    });
    return Array.from(set).sort();
  }, [safeSaidas]);

  // Lista de Tipos de Manutenção (com as opções padrão M.PREVENTIVA, M.CORRETIVA, M.OPERAÇAO)
  const uniqueMaintenanceTypes = useMemo(() => {
    const set = new Set<string>(['M.PREVENTIVA', 'M.CORRETIVA', 'M.OPERAÇAO']);
    safeSaidas.forEach((item) => {
      if (!item) return;
      const tipo = getSaidaTipoManut(item);
      if (tipo) {
        set.add(tipo);
      }
    });
    return Array.from(set);
  }, [safeSaidas]);

  // Filtragem dos registos
  const filtered = useMemo(() => {
    return safeSaidas.filter((item) => {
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

      // Filtro por Projeto C.C
      if (projectFilter !== 'TODOS') {
        const itemProj = String(item['PROJECT C.C'] || '').trim();
        if (itemProj !== projectFilter) return false;
      }

      // Filtro por Categoria
      if (categoryFilter !== 'TODAS') {
        const itemCat = String(item['CATEGORIA'] || '').trim();
        if (itemCat !== categoryFilter) return false;
      }

      // Filtro por Ordem de Trabalho
      if (workOrderFilter !== 'TODAS') {
        const itemOt = getSaidaWorkOrder(item);
        if (itemOt !== workOrderFilter) return false;
      }

      // Filtro por Tipo de Manutenção
      if (maintenanceTypeFilter !== 'TODOS') {
        const itemTipo = getSaidaTipoManut(item);
        if (itemTipo !== maintenanceTypeFilter) return false;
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
      const projVal = String(item['PROJECT C.C'] || '').toLowerCase();
      const catVal = String(item['CATEGORIA'] || '').toLowerCase();
      const partVal = String(item['N.S / PART NUMBER'] || '').toLowerCase();
      const fleetVal = String(item['FLEET Nº'] || '').toLowerCase();
      const plateVal = String(item['PLATE Nº'] || '').toLowerCase();
      const machineVal = String(item['MACHINE BRAND'] || '').toLowerCase();
      const modelVal = String(item['MODEL'] || '').toLowerCase();
      const otVal = getSaidaWorkOrder(item).toLowerCase();
      const tipoVal = getSaidaTipoManut(item).toLowerCase();
      const reqVal = String(item['REQUESTOR'] || '').toLowerCase();
      const dateVal = String(item['DATE'] || '').toLowerCase();
      const authorInfo = isAdmin ? extractRecordAuthor(item as any, usersDirectory) : null;
      const authorVal = authorInfo ? `${authorInfo.name} ${authorInfo.username}`.toLowerCase() : '';

      return (
        lower.includes(q) ||
        assetVal.includes(q) ||
        projVal.includes(q) ||
        catVal.includes(q) ||
        partVal.includes(q) ||
        fleetVal.includes(q) ||
        plateVal.includes(q) ||
        machineVal.includes(q) ||
        modelVal.includes(q) ||
        reqVal.includes(q) ||
        dateVal.includes(q) ||
        otVal.includes(q) ||
        tipoVal.includes(q) ||
        (isAdmin && authorVal.includes(q))
      );
    });
  }, [saidas, debouncedSearchTerm, projectFilter, categoryFilter, workOrderFilter, maintenanceTypeFilter, authorFilter, usersDirectory, isAdmin]);

  // Ordenação: asc = ordem da folha (1 -> 99), desc = ordem inversa (99 -> 1)
  const sortedSaidas = useMemo(() => {
    const list = [...filtered];
    if (sortDirection === 'desc') {
      list.reverse();
    }
    return list;
  }, [filtered, sortDirection]);

  // Contagem de Assets Únicos
  const uniqueAssetsCount = useMemo(() => {
    const set = new Set<string>();
    filtered.forEach((item) => {
      const asset = String(item['ASSET Nº'] || (item as any)['ASSET'] || '').trim();
      if (asset) set.add(asset);
    });
    return set.size;
  }, [filtered]);

  // Catálogo de consulta de preços reais para fallback em tempo real
  const priceCatalog = useMemo(() => {
    const mapByPN = new Map<string, { uMzn: number; uEur: number }>();
    const mapByDesc = new Map<string, { uMzn: number; uEur: number }>();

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

    (entradas || []).forEach((e: any) => {
      register(
        e['N.S / PART NUMBER'] || e['PART NUMBER'],
        e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'],
        e['UNIT PRICE MZN'] || e['UNIT\n PRICE MZN'],
        e['UNIT PRICE EUR'] || e['UNIT\n PRICE EUR']
      );
    });

    (rda || []).forEach((r: any) => {
      register(
        r['N.S PART NUMBER'] || r['N.S / PART NUMBER'] || r['PART NUMBER'],
        r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'],
        r['UNIT PRICE MZN'] || r['UNIT\n PRICE MZN'],
        r['UNIT PRICE EUR'] || r['UNIT\n PRICE EUR']
      );
    });

    return { mapByPN, mapByDesc };
  }, [stocks, entradas, rda]);

  const resolveItemPrices = (item: SaidaRecord) => {
    const qtdVal = Number(item['QTD']) || 1;
    let unitPriceMzn = Number(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN'] || (item as any)['PREÇO UN MZN'] || 0) || 0;
    let unitPriceEur = Number(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR'] || (item as any)['PREÇO UN EUR'] || 0) || 0;

    if (unitPriceMzn <= 0 || unitPriceEur <= 0) {
      const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || (item as any)['P/N'] || '').trim().toUpperCase();
      const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || (item as any)['DESCRICAO'] || '').trim().toUpperCase();

      const pnMatch = priceCatalog.mapByPN.get(pn);
      const descMatch = priceCatalog.mapByDesc.get(desc);
      const match = pnMatch || descMatch;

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

  // Inicializador seguro do formulário de edição de saída (preserva e calcula custos por commessa)
  const initializeSaidaEditForm = (item: SaidaRecord) => {
    const prices = resolveItemPrices(item);
    const rawProj = String(item['PROJECT C.C'] || (item as any)['PROJECT'] || (item as any)['PROJECT\n C.C'] || '').trim();
    const rawCom = String(item['COMMESSE MOZ'] || (item as any)['COMMESSE'] || (item as any)['COMMESSE\n MOZ'] || '').trim();
    const projMatch = findProject(rawProj) || (!rawProj ? findProject(rawCom) : undefined);

    const projectCC = projMatch?.code || rawProj || '8900';
    const commesseMoz = rawCom || projMatch?.name || (projectCC === '8900' ? 'MANUTENZ. MEZZI CABO DELGADO' : '');

    const otInit = getSaidaWorkOrder(item);
    const tipoInit = getSaidaTipoManut(item);

    const matchedEq =
      safeEquipamentos.length > 0
        ? findMasterEquipmentForSaida(safeEquipamentos, {
            fleet: item['FLEET Nº'] || (item as any)['FLEET'],
            asset: item['ASSET Nº'] || (item as any)['ASSET'],
            plate: item['PLATE Nº'] || (item as any)['PLATE-Nº'],
            serial: (item as any)['SERIAL Nº'] || (item as any)['Serial-Nº'],
          })
        : null;

    setEditMatchedEquip(matchedEq);
    setEditEquipSearch('');
    setEditingSaida(item);
    setEditForm({
      ...item,
      'ORDEM DE TRABALHO': otInit,
      'Nº ORDEM DE TRABALHO': otInit,
      'ORDEM TRABALHO': otInit,
      'ORDEM\nTRABALHO': otInit,
      'TYPE OPERATION': otInit,
      'TIPO DE MANUTENÇÃO': tipoInit,
      'TIPO MANUTENCAO': tipoInit,
      'TIPO MANUTENÇAO': tipoInit,
      'TIPO \nMANUTENÇAO': tipoInit,
      'TIPO DE MANUTENCAO': tipoInit,
      'PROJECT C.C': projectCC,
      'COMMESSE MOZ': commesseMoz,
      'UNIT PRICE MZN': prices.unitPriceMzn,
      'UNIT\n PRICE MZN': prices.unitPriceMzn,
      'TOTAL PRICE MZN': prices.totalPriceMzn,
      'TOTAL\n PRICE MZN': prices.totalPriceMzn,
      'UNIT PRICE EUR': prices.unitPriceEur,
      'UNIT\n PRICE EUR': prices.unitPriceEur,
      'TOTAL PRICE EUR': prices.totalPriceEur,
      'TOTAL\n PRICE EUR': prices.totalPriceEur,
    });
    setEditError(null);
  };

  const applyEquipmentToEditForm = (eq: EquipamentoRecord) => {
    setEditMatchedEquip(eq);
    const eqLocation = String(eq['LOCATION'] || '').trim();
    const resolvedCommesse = eqLocation
      ? resolveCommesseForMasterLocation(eqLocation, eq['PROJECT'])
      : undefined;

    setEditForm((prev: any) => ({
      ...prev,
      'FLEET Nº': String(eq['Fleet Nº'] || prev['FLEET Nº'] || '').trim(),
      'ASSET Nº': String(eq['Asset Nº'] || prev['ASSET Nº'] || '').trim(),
      'PLATE Nº': String(eq['Plate-Nº'] || prev['PLATE Nº'] || '').trim(),
      'MACHINE BRAND': String(eq['Brand'] || prev['MACHINE BRAND'] || '').trim(),
      MODEL: String(eq['Model'] || prev['MODEL'] || '').trim(),
      ...(eqLocation
        ? {
            'PROJECT C.C': eqLocation,
            'COMMESSE MOZ': resolvedCommesse || '',
          }
        : {}),
    }));
  };

  const filteredEditEquipamentos = useMemo(() => {
    if (safeEquipamentos.length === 0) return [];
    const results = editEquipSearch.trim()
      ? searchMasterEquipamentos(safeEquipamentos, editEquipSearch.trim())
      : safeEquipamentos;
    const sliced = results.slice(0, 120);
    if (editMatchedEquip && !editEquipSearch.trim()) {
      const mKey = getEquipmentKey(editMatchedEquip);
      if (mKey && !sliced.some((eq) => getEquipmentKey(eq) === mKey)) {
        return [editMatchedEquip, ...sliced];
      }
    }
    return sliced;
  }, [safeEquipamentos, editEquipSearch, editMatchedEquip]);

  const handleTriggerEquipSaidasSync = async () => {
    if (!onSyncSaidasWithEquipamentos || isSyncingEquip) return;
    setIsSyncingEquip(true);
    setEquipSyncBanner(null);
    try {
      const res = await onSyncSaidasWithEquipamentos();
      if (res.success) {
        setEquipSyncBanner({
          type: 'success',
          text:
            res.updatedCount > 0
              ? `Frota e Project C.C (Location) atualizados em ${res.updatedCount} saídas (${res.matchedCount} correspondências encontradas).`
              : `Todas as ${res.matchedCount} saídas correspondentes já estão alinhadas com a nova base de equipamentos.`,
        });
      } else {
        setEquipSyncBanner({
          type: 'error',
          text: res.error || t('ops.errCrossExitsEquip'),
        });
      }
    } catch (err: any) {
      setEquipSyncBanner({
        type: 'error',
        text: err?.message || t('ops.errUpdateExitsEquip'),
      });
    } finally {
      setIsSyncingEquip(false);
    }
  };

  const handleFormatGoogleSheetsDates = async () => {
    if (isFormattingSheetDates) return;
    setIsFormattingSheetDates(true);
    setSheetDateBanner(null);
    try {
      const res = await sheetsService.formatGoogleSheetsDates('SAIDA', activeWarehouseContext || 'ALL');
      if (res.success && !res.needsScriptUpdate) {
        setSheetDateBanner({
          type: 'success',
          text: res.message,
        });
      } else if (res.needsScriptUpdate) {
        setSheetDateBanner({
          type: res.success ? 'warning' : 'error',
          text: res.message,
          needsScriptUpdate: true,
        });
      } else {
        setSheetDateBanner({
          type: 'error',
          text: res.message || t('ops.errFormatSheetsDates'),
        });
      }
    } catch (err: any) {
      setSheetDateBanner({
        type: 'error',
        text: err?.message || t('ops.errSheetsComm'),
      });
    } finally {
      setIsFormattingSheetDates(false);
    }
  };

  // Totais das saídas filtradas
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
  const totalPages = Math.max(1, Math.ceil(sortedSaidas.length / pageSize));
  const paginatedList = useMemo(() => {
    if (pageSize >= 999999) return sortedSaidas;
    const start = (currentPage - 1) * pageSize;
    return sortedSaidas.slice(start, start + pageSize);
  }, [sortedSaidas, currentPage, pageSize]);

  const changePage = (newPage: number) => {
    const p = Math.max(1, Math.min(totalPages, newPage));
    setCurrentPage(p);
  };

  // Exportação rápida para Excel (.xlsx) dos registos filtrados
  // Exportação para Excel (.xlsx) das Saídas com Coluna B = ORDEM DE TRABALHO e Coluna U = TIPO DE MANUTENÇÃO
  const handleExportFilteredToExcel = () => {
    if (isReadOnly || filtered.length === 0) return;
    const cleanData = filtered.map((item, index) => {
      const { unitPriceMzn, unitPriceEur, totalPriceMzn, totalPriceEur, qtdVal } = resolveItemPrices(item);
      const otVal = item['ORDEM DE TRABALHO'] || item['Nº ORDEM DE TRABALHO'] || '';
      const tipoVal = item['TIPO DE MANUTENÇÃO'] || item['TIPO MANUTENCAO'] || '';
      const author = extractRecordAuthor(item as any, usersDirectory);

      return {
        'DATE': formatDateOnly(item['DATE']), // Coluna A (Linha A)
        'ORDEM DE TRABALHO': otVal,          // Coluna B (Linha B) -> ORDEM DE TRABALHO
        'REQUESTOR': item['REQUESTOR'] || item['REQUISITANTE'] || '', // Coluna C
        'FLEET Nº': item['FLEET Nº'] || '',  // Coluna D
        'ASSET Nº': item['ASSET Nº'] || '',  // Coluna E
        'PROJECT C.C': item['PROJECT C.C'] || '8900', // Coluna F
        'COMMESSE MOZ': item['COMMESSE MOZ'] || '', // Coluna G
        'N.S / PART NUMBER': item['N.S / PART NUMBER'] || '', // Coluna H
        'DESCRIPTION / SHORT TEXT': item['DESCRIPTION / SHORT TEXT'] || '', // Coluna I
        'BRAND': item['BRAND'] || '',        // Coluna J
        'CATEGORIA': item['CATEGORIA'] || '', // Coluna K
        'QTD': qtdVal,                       // Coluna L
        'UN. M': item['UN. M'] || 'UN',      // Coluna M
        ...(!isStorekeeper ? {
          'UNIT PRICE MZN': unitPriceMzn,    // Coluna N
          'TOTAL PRICE MZN': totalPriceMzn,  // Coluna O
          'UNIT PRICE EUR': unitPriceEur,    // Coluna P
          'TOTAL PRICE EUR': totalPriceEur,  // Coluna Q
        } : {}),
        'LOCATION': item['LOCATION'] || 'ARMAZÉM PEMBA', // Coluna R (18)
        'MACHINE BRAND': item['MACHINE BRAND'] || '',    // Coluna S (19)
        'Nº SAÍDA': item['Nº SAÍDA'] || (index + 1),     // Coluna T (20)
        'TIPO DE MANUTENÇÃO': tipoVal,                   // Coluna U (21)
        'OBSERVATIONS': item['OBSERVATIONS'] || '',      // Coluna V (22)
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
    XLSX.utils.book_append_sheet(wb, ws, 'SAIDA');
    XLSX.writeFile(wb, `FICHEIRO_STOCK_SAIDAS_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportFilteredToPDF = () => {
    if (isReadOnly || filtered.length === 0) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(13);
    doc.text('RENCO PEMBA — Registo de Saídas / Consumo de Materiais', 14, 14);
    doc.setFontSize(8.5);
    doc.setTextColor(100, 110, 125);
    doc.text(`Exportado em: ${formatMaputoDateTime(new Date())} | Registos: ${filtered.length}`, 14, 20);

    const head = isAdmin
      ? [['Data', 'Descrição Material', 'P/N', 'Qtd', 'Fleet Nº', 'Requisitante', 'Registado por', 'Registado em']]
      : [['Data', 'Descrição Material', 'P/N', 'Qtd', 'Fleet Nº', 'Requisitante']];
    const body = filtered.map((item) => {
      const baseRow = [
        formatDateOnly(item['DATE']),
        String(item['DESCRIPTION / SHORT TEXT'] || '').slice(0, 48),
        String(item['N.S / PART NUMBER'] || '--'),
        `-${Number(item['QTD']) || 0} ${item['UN. M'] || 'UN'}`,
        String(item['FLEET Nº'] || '--'),
        String(item['REQUESTOR'] || '--'),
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
        headStyles: { fillColor: [154, 52, 18], textColor: [255, 255, 255], fontStyle: 'bold' },
      });
    }
    doc.save(`FICHEIRO_STOCK_SAIDAS_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const lastRowNumber = safeSaidas.length > 0 ? (safeSaidas[safeSaidas.length - 1]._rowNumber || safeSaidas.length + 1) : 1;

  return (
    <div className="space-y-4">
      {safeSaidas.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-16 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center mx-auto">
            <Database className="w-6 h-6" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">
            {t('common.waitingSync')}
          </h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {t('saidas.emptyDesc')}
          </p>
          {!isReadOnly && (
            <button
              onClick={onOpenSaida}
              className="px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-lg shadow-md shadow-orange-600/20 transition cursor-pointer"
            >
              {t('saidas.registerFirst')}
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col">
          {/* Barra de Navegação Acessível com Pesquisa, Zoom e Ações Integradas (IDÊNTICA À RDA) */}
          <div className="bg-slate-900 text-white px-4 py-3 rounded-t-2xl flex flex-wrap items-center justify-between gap-3 select-none border-b border-slate-800">
            {/* Lado Esquerdo: Identificador + Contagem de Artigos + Paginação Rápida */}
            <div className="flex items-center gap-2.5 flex-wrap">
              <div className="w-8 h-8 rounded-lg bg-orange-500/20 border border-orange-400/30 text-orange-400 flex items-center justify-center shrink-0">
                <MoveHorizontal className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold tracking-tight text-white">
                    {t('ops.accessibleExitsNav')}</span>
                  <span className="text-[10px] bg-orange-500/20 text-orange-300 px-2 py-0.5 rounded-full font-mono font-semibold border border-orange-500/30">
                    {filtered.length} {t('ops.itemsDot')} {uniqueAssetsCount} Assets {totalPages > 1 ? `(Pág. ${currentPage}/${totalPages})` : ''}
                  </span>
                  {!isStorekeeper && totals.totalMzn > 0 && (
                    <span className="text-[10px] bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full font-mono font-bold border border-amber-500/30">
                      {t('shell.totalColon')} {totals.totalMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN
                    </span>
                  )}
                  {!isStorekeeper && totals.totalEur > 0 && (
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-mono font-bold border border-blue-500/30">
                      {t('shell.totalColon')} {totals.totalEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                    </span>
                  )}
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
                <span className="text-[10px] text-orange-300 font-extrabold flex items-center gap-1 mr-0.5">
                  <ZoomIn className="w-3.5 h-3.5 text-orange-400" />
                  <span>Zoom:</span>
                </span>
                <button
                  type="button"
                  onClick={() => handleZoomChange(tableZoom - 5)}
                  disabled={tableZoom <= 50}
                  className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-orange-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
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
                  className="w-6 h-6 rounded-lg bg-slate-700 hover:bg-orange-600 disabled:opacity-40 text-white font-bold flex items-center justify-center text-xs transition cursor-pointer"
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
                          ? 'bg-orange-600 text-white shadow-xs'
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
                  placeholder={t('ops.searchAssetMatPlaceholder')}
                  className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800 hover:bg-slate-700/80 focus:bg-slate-950 text-white placeholder:text-slate-400 rounded-lg border border-slate-700 focus:border-orange-500 outline-none transition"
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

              {/* Filtro por Projeto C.C */}
              <select
                value={projectFilter}
                onChange={(e) => setProjectFilter(e.target.value)}
                className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-orange-500 outline-none font-medium cursor-pointer max-w-[140px]"
                title={t('ops.filterByProjectCc')}
              >
                <option value="TODOS">{t('saidas.allCostCenters')}</option>
                {uniqueProjects.map((proj) => (
                  <option key={proj} value={proj}>
                    CC: {proj}
                  </option>
                ))}
              </select>

              {/* Filtro por Categoria */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-orange-500 outline-none font-medium cursor-pointer max-w-[140px]"
                title={t('cat.filterTitle')}
              >
                <option value="TODAS">{t('cat.allCategories')}</option>
                {uniqueCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              {/* Filtro por Ordem de Trabalho (Coluna B da Folha Saída) */}
              {uniqueWorkOrders.length > 0 && (
                <select
                  value={workOrderFilter}
                  onChange={(e) => setWorkOrderFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-orange-200 rounded-lg border border-orange-700/60 focus:border-orange-500 outline-none font-medium cursor-pointer max-w-[140px] font-mono"
                  title={t('ops.filterByWo')}
                >
                  <option value="TODAS">{t('ops.allWos')}</option>
                  {uniqueWorkOrders.map((ot) => (
                    <option key={ot} value={ot}>
                      OT: {ot}
                    </option>
                  ))}
                </select>
              )}

              {/* Filtro por Tipo de Manutenção (Coluna U da Folha Saída) */}
              {uniqueMaintenanceTypes.length > 0 && (
                <select
                  value={maintenanceTypeFilter}
                  onChange={(e) => setMaintenanceTypeFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-emerald-200 rounded-lg border border-emerald-700/60 focus:border-emerald-500 outline-none font-medium cursor-pointer max-w-[140px]"
                  title={t('ops.filterByMaintType')}
                >
                  <option value="TODOS">{t('ops.allMaintTypes')}</option>
                  {uniqueMaintenanceTypes.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {tipo}
                    </option>
                  ))}
                </select>
              )}

              {/* Filtro por Registado por (exclusivo ADMIN) */}
              {isAdmin && (
                <select
                  value={authorFilter}
                  onChange={(e) => setAuthorFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-orange-500 outline-none font-medium cursor-pointer max-w-[160px]"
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
                className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-orange-300 rounded-lg transition border border-slate-700 cursor-pointer"
                title={t('ops.toggleExitsSeq')}
              >
                <ListOrdered className="w-3.5 h-3.5 text-orange-400" />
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

              {/* Botão Registar Saída */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={onOpenSaida}
                  className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold bg-orange-600 hover:bg-orange-500 text-white rounded-lg transition shadow-xs cursor-pointer"
                  title={t('ops.registerNewExitTooltip')}
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('actions.registerSaida')}</span>
                </button>
              )}

              {/* Botão Atualizar Frota / Project C.C pela Base de Equipamentos */}
              {!isReadOnly && safeEquipamentos.length > 0 && onSyncSaidasWithEquipamentos && (
                <button
                  type="button"
                  onClick={handleTriggerEquipSaidasSync}
                  disabled={isSyncingEquip}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition shadow-xs disabled:opacity-50 cursor-pointer"
                  title={t('ops.updateExitsEquipTooltip')}
                >
                  {isSyncingEquip ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Truck className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden md:inline">{t('ops.updateFleetCc')}</span>
                </button>
              )}

              {/* Botão Formatar Datas da Folha SAIDA no Google Sheets para dd/mm/yyyy (13/11/2026) */}
              {userRole === 'ADMIN' && (
                <button
                  type="button"
                  onClick={handleFormatGoogleSheetsDates}
                  disabled={isFormattingSheetDates}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-xs disabled:opacity-50 cursor-pointer"
                  title={t('ops.formatSaidaDatesTooltip')}
                >
                  {isFormattingSheetDates ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Calendar className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden md:inline">{t('ops.sheetsDatesBtn')}</span>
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
                title={t('ops.downloadMasterExcelUpdated')}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden xl:inline">{t('ops.fileXlsx')}</span>
              </a>
            </div>
          </div>

          {equipSyncBanner && (
            <div
              className={`px-4 py-2 text-xs flex items-center justify-between border-x border-b ${
                equipSyncBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {equipSyncBanner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                )}
                <span>{equipSyncBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setEquipSyncBanner(null)}
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {sheetDateBanner && (
            <div
              className={`px-4 py-2 text-xs flex items-center justify-between gap-3 border-x border-b ${
                sheetDateBanner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : sheetDateBanner.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {sheetDateBanner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 ${
                      sheetDateBanner.type === 'warning' ? 'text-amber-600' : 'text-rose-600'
                    }`}
                  />
                )}
                <span>{sheetDateBanner.text}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {sheetDateBanner.needsScriptUpdate && (
                  <button
                    type="button"
                    onClick={() => setIsAppsScriptModalOpen(true)}
                    className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-md text-[11px] font-bold transition cursor-pointer"
                  >
                    {t('ops.viewCopyCodeGs')}</button>
                )}
                <button
                  type="button"
                  onClick={() => setSheetDateBanner(null)}
                  className="p-1 rounded hover:bg-black/5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Container Principal da Tabela com Rolagem e Zoom */}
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
                  className="text-orange-600 hover:underline font-bold"
                >
                  {t('ops.clearAllFilters')}</button>
              </div>
            ) : (
              <>
              {/* Cartões em Telemóvel */}
              <div className="md:hidden p-3 space-y-2.5 bg-slate-50">
                {paginatedList.map((item, idxM) => {
                  const author = extractRecordAuthor(item as any, usersDirectory);
                  return (
                    <div
                      key={`mob-saida-${item._id || item._rowNumber || idxM}`}
                      onClick={() => setSelectedSaida(item)}
                      className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 line-clamp-2">
                          {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                        </span>
                        <span className="shrink-0 px-2 py-0.5 rounded bg-orange-50 text-orange-900 border border-orange-200 font-mono font-black text-[11px]">
                          -{Number(item['QTD']) || 0} {item['UN. M'] || 'UN'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 font-mono">
                        <span>{formatDateOnly(item['DATE'])}</span>
                        {item['N.S / PART NUMBER'] && <span>PN: {item['N.S / PART NUMBER']}</span>}
                        {item['FLEET Nº'] && <span>{t('ops.fleetColon')} {item['FLEET Nº']}</span>}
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
                className="hidden md:table w-full text-left border-collapse text-[11px] min-w-[1980px] transition-[zoom] duration-150"
                style={{ zoom: `${tableZoom}%` }}
              >
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[9px] select-none">
                    {/* Coluna ASSET Nº - SUBSTITUI FILA/LINHA de acordo com a folha SAIDA (FIXA À ESQUERDA) */}
                    <th
                      className="sticky left-0 top-0 z-30 bg-slate-100 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-orange-50 transition select-none border-r border-slate-200 shadow-xs group"
                      onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                      title={t('ops.clickToggleExitsOrder')}
                    >
                      <div className="flex items-center gap-1.5 text-orange-800 font-extrabold">
                        <ArrowUpDown className="w-3 h-3 text-orange-600 group-hover:scale-110 transition-transform" />
                        <span>{t('ops.assetNoUpper')}</span>
                        <span className="text-[8.5px] px-1 py-0.5 rounded bg-orange-100 text-orange-900 font-black">
                          {sortDirection === 'asc' ? '1 → 99' : '99 → 1'}
                        </span>
                      </div>
                    </th>

                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('table.date')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 min-w-[210px] shadow-xs">{t('saidas.materialDescription')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('table.partNumber')}</th>

                    {/* Quantidade Consumida */}
                    <th className="sticky top-0 z-20 bg-orange-50/80 py-2 px-2.5 whitespace-nowrap text-center text-orange-900 border-x border-orange-200/60 shadow-xs">
                      {t('table.consumedQty')}
                    </th>

                    {/* PROJECT C.C */}
                    <th className="sticky top-0 z-20 bg-blue-50/80 py-2 px-2.5 whitespace-nowrap text-center text-blue-900 border-r border-blue-200/60 shadow-xs">
                      {t('table.projectCC')}
                    </th>

                    {/* CATEGORIA */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('table.category')}</th>

                    {/* PREÇOS MZN E EUR - Ocultos para Storekeeper */}
                    {!isStorekeeper && (
                      <>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[110px] shadow-xs">
                          {t('table.unitPriceMzn')}</th>
                        <th className="sticky top-0 z-20 bg-amber-50/80 py-2 px-2.5 whitespace-nowrap text-right min-w-[115px] border-x border-amber-200/60 text-amber-950 shadow-xs font-bold">
                          {t('table.totalPriceMzn')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[110px] shadow-xs">
                          {t('table.unitPriceEur')}</th>
                        <th className="sticky top-0 z-20 bg-blue-50/80 py-2 px-2.5 whitespace-nowrap text-right min-w-[115px] border-x border-blue-200/60 text-blue-950 shadow-xs font-bold">
                          {t('table.totalPriceEur')}</th>
                      </>
                    )}

                    {/* FROTA / EQUIPAMENTO / MATRÍCULA / REQUISITANTE */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('saidas.fleetEquipment')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('saidas.plateNumber')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('movements.requestor')}</th>
                    <th className="sticky top-0 z-20 bg-orange-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-orange-950 border-x border-orange-200/60">
                      {t('ops.workOrderColB')}</th>
                    <th className="sticky top-0 z-20 bg-emerald-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-emerald-950 border-r border-emerald-200/60">
                      {t('ops.maintTypeColU')}</th>
                    {isAdmin && (
                      <th className="sticky top-0 z-20 bg-indigo-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs font-bold text-indigo-950 border-r border-indigo-200/60">
                        {t('ops.recordedBy')}</th>
                    )}

                    {/* AÇÕES */}
                    <th className="sticky top-0 right-0 z-30 bg-slate-100 py-2 px-2.5 text-center whitespace-nowrap border-l border-slate-200 shadow-xs">
                      {t('table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedList.map((item, indexInPage) => {
                    const idx = (pageSize >= 999999 ? 0 : (currentPage - 1) * pageSize) + indexInPage;
                    const rowNumber = item._rowNumber || idx + 2;
                    const isLastInSheet = idx === sortedSaidas.length - 1 && sortDirection === 'asc';
                    const assetVal = item['ASSET Nº'] || (item as any)['ASSET'] || '';
                    const { unitPriceMzn, unitPriceEur, totalPriceMzn, totalPriceEur, qtdVal } = resolveItemPrices(item);

                    return (
                      <tr
                        key={`saida_${item._id || ''}_${item._rowNumber || ''}_${idx}`}
                        onClick={() => setSelectedSaida(item)}
                        className={`hover:bg-orange-50/50 transition cursor-pointer group ${
                          isLastInSheet ? 'bg-orange-50/25 font-medium' : ''
                        }`}
                      >
                        {/* ASSET Nº - FIXA À ESQUERDA (Substitui Fila/Linha) */}
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-orange-50 py-1.5 px-2.5 font-bold text-orange-950 font-mono whitespace-nowrap border-r border-slate-200 shadow-xs">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded bg-slate-100 group-hover:bg-orange-100 text-slate-500 group-hover:text-orange-900 text-[9px] font-black flex items-center justify-center shrink-0 border border-slate-200"
                              title={`Posição na folha SAIDA: Linha ${rowNumber}`}
                            >
                              {idx + 1}
                            </span>
                            {assetVal ? (
                              <span className="group-hover:underline text-[11px] tracking-tight font-black text-orange-800">
                                {assetVal}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[10px] font-normal italic">
                                {t('ops.dashRowParen')} {rowNumber})
                              </span>
                            )}
                            {isLastInSheet && (
                              <span className="text-[8px] bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded font-black border border-emerald-300">
                                {t('ops.last')}</span>
                            )}
                          </div>
                        </td>

                        {/* Data */}
                        <td className="py-1.5 px-2.5 text-slate-600 text-[10.5px] whitespace-nowrap font-mono font-medium">
                          {formatDateOnly(item['DATE'])}
                        </td>

                        {/* Descrição do Material */}
                        <td className="py-1.5 px-2.5 min-w-[210px]">
                          <div
                            className="font-bold text-slate-900 text-[11px] line-clamp-1 max-w-xs"
                            title={item['DESCRIPTION / SHORT TEXT']}
                          >
                            {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                          </div>
                          {item['BRAND'] && (
                            <div className="text-[9.5px] text-slate-400 font-medium">
                              {t('ops.brandColon')} <span className="text-slate-600 font-semibold">{item['BRAND']}</span>
                            </div>
                          )}
                        </td>

                        {/* P/N */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {item['N.S / PART NUMBER'] ? (
                            <span className="bg-slate-100 px-1.5 py-0.5 rounded text-[10px] font-semibold text-slate-800 border border-slate-200">
                              {item['N.S / PART NUMBER']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* Qtd Consumida */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-orange-50/20 border-x border-orange-100/60">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-mono font-black bg-orange-50 text-orange-900 border border-orange-200 text-[11px]">
                            -{qtdVal.toLocaleString()}
                            <span className="text-[8.5px] text-orange-700 uppercase ml-0.5">
                              {item['UN. M'] || 'UN'}
                            </span>
                          </span>
                        </td>

                        {/* PROJECT C.C */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-blue-50/20 border-r border-blue-100/60 font-mono">
                          <span
                            title={String(item['COMMESSE MOZ'] || (findProject(item['PROJECT C.C'])?.name) || '')}
                            className="inline-flex flex-col items-center px-2 py-0.5 rounded font-bold text-[10.5px] bg-blue-50 text-blue-800 border border-blue-200"
                          >
                            <span>{item['PROJECT C.C'] !== undefined && item['PROJECT C.C'] !== null && item['PROJECT C.C'] !== '' ? String(item['PROJECT C.C']) : '8900'}</span>
                            {(item['COMMESSE MOZ'] || findProject(item['PROJECT C.C'])?.name) && (
                              <span className="text-[8px] font-medium text-blue-600 max-w-[130px] truncate block">
                                {String(item['COMMESSE MOZ'] || findProject(item['PROJECT C.C'])?.name || '')}
                              </span>
                            )}
                          </span>
                        </td>

                        {/* CATEGORIA */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                            {item['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS'}
                          </span>
                        </td>

                        {/* PREÇOS MZN E EUR - Ocultos para Storekeeper */}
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

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap text-slate-600 text-[10.5px]">
                              {unitPriceEur > 0
                                ? `${unitPriceEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
                                : '--'}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap bg-blue-50/20 border-x border-blue-100/60 text-slate-700 text-[10.5px]">
                              {totalPriceEur > 0 ? (
                                <span className="font-extrabold text-blue-950 text-[11px]">
                                  {totalPriceEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  <span className="text-[9px] text-blue-700 ml-1">EUR</span>
                                </span>
                              ) : (
                                <span className="text-slate-400 text-[10px]">--</span>
                              )}
                            </td>
                          </>
                        )}

                        {/* FROTA / EQUIPAMENTO */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap">
                          <div className="font-bold text-slate-800 text-[11px]">{item['FLEET Nº'] || '--'}</div>
                          {(item['MACHINE BRAND'] || item['MODEL']) && (
                            <div className="text-[9.5px] text-slate-500 font-medium">
                              {item['MACHINE BRAND']} {item['MODEL']}
                            </div>
                          )}
                        </td>

                        {/* MATRÍCULA */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-700 text-[10.5px] whitespace-nowrap font-medium">
                          {item['PLATE Nº'] ? (
                            <span className="bg-slate-100 px-1 py-0.5 rounded border border-slate-200 text-[10px]">
                              {item['PLATE Nº']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* REQUISITANTE */}
                        <td className="py-1.5 px-2.5 text-slate-800 font-medium whitespace-nowrap">
                          {item['REQUESTOR'] || '--'}
                        </td>

                        {/* ORDEM DE TRABALHO (COLUNA B) */}
                        <td
                          className={`py-1.5 px-2.5 text-xs whitespace-nowrap bg-orange-50/20 border-x border-orange-100/60 font-mono ${
                            !isReadOnly && onUpdateSaida ? 'cursor-pointer hover:bg-orange-100/50' : ''
                          }`}
                          onClick={(e) => {
                            if (!isReadOnly && onUpdateSaida) {
                              e.stopPropagation();
                              initializeSaidaEditForm(item);
                            }
                          }}
                          title={!isReadOnly ? t('ops.clickEditWo') : undefined}
                        >
                          {(() => {
                            const ot = getSaidaWorkOrder(item);
                            if (!ot) return <span className="text-slate-400 font-mono text-[10px]">--</span>;
                            return (
                              <span className="px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-950/40 text-orange-800 dark:text-orange-300 border border-orange-200 dark:border-orange-800 font-mono font-bold text-[11px]">
                                {ot}
                              </span>
                            );
                          })()}
                        </td>

                        {/* TIPO DE MANUTENÇÃO (COLUNA U) */}
                        <td
                          className={`py-1.5 px-2.5 text-xs whitespace-nowrap bg-emerald-50/20 border-r border-emerald-100/60 ${
                            !isReadOnly && onUpdateSaida ? 'cursor-pointer hover:bg-emerald-100/50' : ''
                          }`}
                          onClick={(e) => {
                            if (!isReadOnly && onUpdateSaida) {
                              e.stopPropagation();
                              initializeSaidaEditForm(item);
                            }
                          }}
                          title={!isReadOnly ? t('ops.clickEditMaintType') : undefined}
                        >
                          {(() => {
                            const tipo = getSaidaTipoManut(item);
                            if (!tipo) return <span className="text-slate-400 text-[10px]">--</span>;
                            return (
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                tipo === 'M.PREVENTIVA' || tipo.toLowerCase().includes('prev')
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                  : tipo === 'M.CORRETIVA' || tipo.toLowerCase().includes('corr')
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                              }`}>
                                {tipo}
                              </span>
                            );
                          })()}
                        </td>

                        {/* REGISTADO POR (exclusivo ADMIN) */}
                        {isAdmin && (
                          <td className="py-1.5 px-2.5 whitespace-nowrap bg-indigo-50/15 border-r border-indigo-100/60">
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
                          className="sticky right-0 z-20 bg-slate-50 group-hover:bg-orange-50/80 py-1.5 px-2 text-center whitespace-nowrap border-l border-slate-200"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSaida(item);
                                setIsPrintModalOpen(true);
                              }}
                              className="p-1 rounded text-orange-600 hover:text-orange-800 hover:bg-orange-100 transition cursor-pointer"
                              title={t('ops.printExitSlip')}
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedSaida(item)}
                              className="p-1 rounded text-slate-500 hover:text-orange-700 hover:bg-orange-100 transition cursor-pointer"
                              title={t('ops.viewDetailedExit')}
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {!isReadOnly && onUpdateSaida && (
                              <button
                                type="button"
                                onClick={() => initializeSaidaEditForm(item)}
                                className="p-1 rounded text-slate-500 hover:text-blue-700 hover:bg-blue-100 transition cursor-pointer"
                                title={t('ops.editExitTooltip')}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {!isReadOnly && onDeleteSaida && (
                              <button
                                type="button"
                                onClick={() => setDeletingSaida(item)}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                                title={t('ops.deleteExitRestore')}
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
                {t('ops.totalFilteredColon')} <strong className="text-white font-mono">{filtered.length}</strong> {t('cat.totalItems')}</span>
              <span className="h-3 w-px bg-slate-700" />
              <span>
                {t('ops.totalConsumedQtyColon')} <strong className="text-orange-400 font-mono">-{totals.totalQty.toLocaleString()}</strong>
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

      {/* MODAL DE DETALHES COMPLETOS DA SAÍDA SELECIONADA */}
      {selectedSaida && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => setSelectedSaida(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header do Modal */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-orange-500/20 border border-orange-400/30 text-orange-400 flex items-center justify-center">
                  <ArrowUpRight className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight flex items-center gap-2">
                    <span>{t('saidas.outputCard')}</span>
                    {selectedSaida['ASSET Nº'] && (
                      <span className="text-xs bg-orange-500/30 text-orange-300 font-mono px-2 py-0.5 rounded-full border border-orange-400/30">
                        Asset: {selectedSaida['ASSET Nº']}
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {t('ops.exitSheetRow')} {selectedSaida._rowNumber || '--'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSaida(null)}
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
                  {selectedSaida['CATEGORIA'] && (
                    <span className="text-[10px] font-semibold bg-white text-slate-700 px-2 py-0.5 rounded-full border border-slate-200">
                      {selectedSaida['CATEGORIA']}
                    </span>
                  )}
                </div>
                <h4 className="text-sm font-bold text-slate-900">
                  {selectedSaida['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs pt-1 border-t border-slate-200/60">
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('table.partNumber')}:</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedSaida['N.S / PART NUMBER'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('table.brand')}:</span>
                    <span className="font-semibold text-slate-800">
                      {selectedSaida['BRAND'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('table.date')}:</span>
                    <span className="font-mono text-slate-700">
                      {formatDateOnly(selectedSaida['DATE'])}
                    </span>
                  </div>
                </div>
              </div>

              {/* Alerta e Verificação de Cross References */}
              {(() => {
                const crossRefs = parseCrossReferences(selectedSaida['CROSS REFERENCE'] || (selectedSaida as any)['CROSS REF'] || '');
                if (crossRefs.length === 0) return null;
                return (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 flex items-start gap-3 animate-in fade-in">
                    <span className="text-amber-600 dark:text-amber-400 text-lg shrink-0">⚠️</span>
                    <div className="space-y-1 text-xs">
                      <span className="font-bold text-amber-900 dark:text-amber-200 block">
                        {t('ops.crossRefsAvailableWarning')}</span>
                      <p className="text-amber-800 dark:text-amber-300">
                        {t('ops.associatedCrossRefs')} <strong className="font-mono">{crossRefs.join(', ')}</strong>
                      </p>
                    </div>
                  </div>
                );
              })()}

              {/* Quantidade e Valores */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-orange-50 p-3.5 rounded-xl border border-orange-200">
                  <span className="text-[10px] font-bold text-orange-700 uppercase block mb-0.5">
                    {t('table.consumedQty')}
                  </span>
                  <div className="text-xl font-mono font-black text-orange-950">
                    -{selectedSaida['QTD']} {selectedSaida['UN. M'] || 'UN'}
                  </div>
                  <span className="text-[10px] text-orange-800 mt-1 block font-bold font-mono">
                    OT: {getSaidaWorkOrder(selectedSaida) || '--'}
                  </span>
                </div>

                {!isStorekeeper ? (
                  (() => {
                    const selPrices = resolveItemPrices(selectedSaida);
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
                    <span className="font-semibold">{t('saidas.priceRestricted')}</span>
                  </div>
                )}
              </div>

              {/* Atribuição: Projecto C.C, Requisitante e Equipamento */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    {t('ops.assignmentAndProject')}</span>
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t('ops.projectCcColon')}</span>
                      <span className="font-mono font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {selectedSaida['PROJECT C.C'] || '8900'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">{t('ops.workOrderColBColon')}</span>
                      <span className="font-mono font-bold text-orange-700 bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                        {getSaidaWorkOrder(selectedSaida) || '--'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-500">{t('ops.maintTypeColUColon')}</span>
                      {getSaidaTipoManut(selectedSaida) ? (
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          getSaidaTipoManut(selectedSaida) === 'M.PREVENTIVA' || getSaidaTipoManut(selectedSaida).toLowerCase().includes('prev')
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : getSaidaTipoManut(selectedSaida) === 'M.CORRETIVA' || getSaidaTipoManut(selectedSaida).toLowerCase().includes('corr')
                            ? 'bg-amber-100 text-amber-800 border border-amber-300'
                            : 'bg-rose-100 text-rose-800 border border-rose-300'
                        }`}>
                          {getSaidaTipoManut(selectedSaida)}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-mono text-[10px]">--</span>
                      )}
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t('ops.requestorColon')}</span>
                      <span className="font-bold text-slate-800">{selectedSaida['REQUESTOR'] || '--'}</span>
                    </div>
                    {selectedSaida['COMMESSE MOZ'] && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">Commesse Moz:</span>
                        <span className="font-mono text-slate-700">{selectedSaida['COMMESSE MOZ']}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                    {t('ops.equipMachine')}</span>
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t('ops.fleetNoColon')}</span>
                      <span className="font-bold text-slate-900">{selectedSaida['FLEET Nº'] || '--'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t('ops.plateColon')}</span>
                      <span className="font-mono font-semibold text-slate-700">{selectedSaida['PLATE Nº'] || '--'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">{t('ops.machineModelColon')}</span>
                      <span className="text-slate-700">
                        {`${selectedSaida['MACHINE BRAND'] || ''} ${selectedSaida['MODEL'] || ''}`.trim() || '--'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Observações */}
              {selectedSaida['OBSERVATIONS'] && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">
                    {t('inv.notes')}</span>
                  <p className="text-slate-700">{selectedSaida['OBSERVATIONS']}</p>
                </div>
              )}

              {/* Controlo de Autoria (Só Leitura - exclusivo ADMIN) */}
              {isAdmin && (() => {
                const author = extractRecordAuthor(selectedSaida as any, usersDirectory);
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100">
                      <span className="text-[10px] font-bold uppercase text-indigo-700 flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5" /> {t('ops.recordedBy')}</span>
                      {author.isLegacy ? (
                        <div className="mt-1 text-slate-500">
                          <strong>{LEGACY_AUTHOR_LABEL}</strong> · {LEGACY_AUTHOR_NOTE}
                        </div>
                      ) : (
                        <div className="mt-1 text-slate-800">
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
                      <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-100">
                        <span className="text-[10px] font-bold uppercase text-amber-800 block">
                          {t('ops.lastEditBy')}</span>
                        <div className="mt-1 text-slate-800">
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

            {/* Rodapé do Modal */}
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPrintModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-orange-600 hover:bg-orange-500 rounded-lg transition cursor-pointer shadow-sm"
                  title={t('ops.printExitAuthTooltip')}
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t('ops.printPhysicalSlip')}</span>
                </button>

                {!isReadOnly && onDeleteSaida && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedSaida;
                      setSelectedSaida(null);
                      setDeletingSaida(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('ops.deleteExit')}</span>
                  </button>
                )}
                {!isReadOnly && onUpdateSaida && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedSaida;
                      setSelectedSaida(null);
                      if (target) initializeSaidaEditForm(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>{t('ops.editExit')}</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedSaida(null)}
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 rounded-lg border border-slate-300 transition cursor-pointer"
              >
                {t('common.close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE IMPRESSÃO DA FICHA DE SAÍDA (STORE EXIT AUTHORIZATION) */}
      <FichaSaidaMaterialModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        saida={selectedSaida}
        allSaidas={safeSaidas}
      />

      {/* MODAL DE EDIÇÃO DE SAÍDA */}
      {editingSaida && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => !isSavingEdit && setEditingSaida(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 text-blue-400 flex items-center justify-center">
                  <Pencil className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight">
                    {t('ops.editExitRecord')}</h3>
                  <p className="text-[11px] text-slate-400">
                    Linha {editingSaida._rowNumber || '--'} {t('ops.dotUpdateWithInvAdjust')}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingSaida(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer disabled:opacity-30"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              {/* Banner Só-Leitura do Autor Original (exclusivo ADMIN) */}
              {isAdmin && (() => {
                const author = extractRecordAuthor(editingSaida as any, usersDirectory);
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
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* Data */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.exitDate')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={formatToYYYYMMDD(editForm['DATE'])}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        DATE: e.target.value ? formatToDDMMYYYY(e.target.value, true) : '',
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Quantidade */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.consumedQty')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={editForm['QTD'] !== undefined ? editForm['QTD'] : 1}
                    onChange={(e) => {
                      const newQty = parseFloat(e.target.value) || 0;
                      const uMzn = Number(editForm['UNIT PRICE MZN']) || 0;
                      const uEur = Number(editForm['UNIT PRICE EUR']) || (uMzn > 0 ? Number((uMzn / 73.26).toFixed(2)) : 0);
                      setEditForm({
                        ...editForm,
                        QTD: newQty,
                        'TOTAL PRICE MZN': Math.round(newQty * uMzn * 100) / 100,
                        'TOTAL\n PRICE MZN': Math.round(newQty * uMzn * 100) / 100,
                        'TOTAL PRICE EUR': Math.round(newQty * uEur * 100) / 100,
                        'TOTAL\n PRICE EUR': Math.round(newQty * uEur * 100) / 100,
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Descrição */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.materialItemDesc')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editForm['DESCRIPTION / SHORT TEXT'] || editForm['DESCRIPTION'] || ''}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        'DESCRIPTION / SHORT TEXT': e.target.value,
                        DESCRIPTION: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Part Number */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Part Number (P/N)
                  </label>
                  <input
                    type="text"
                    value={editForm['N.S / PART NUMBER'] || editForm['PART NUMBER'] || ''}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        'N.S / PART NUMBER': e.target.value,
                        'PART NUMBER': e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Requisitante */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>{t('movements.requestor')}</span>
                    <span className="text-red-500 font-bold">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={editForm['REQUESTOR'] || ''}
                    onChange={(e) => setEditForm({ ...editForm, REQUESTOR: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Ordem de Trabalho */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>{t('table.workOrder')}</span>
                    <span className="text-[10px] text-slate-400 font-normal">{t('ops.optionalParen')}</span>
                  </label>
                  <input
                    type="text"
                    list="saidas-view-edit-ot-list"
                    placeholder={t('ops.woPlaceholder')}
                    value={editForm['ORDEM DE TRABALHO'] || editForm['Nº ORDEM DE TRABALHO'] || ''}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        'ORDEM DE TRABALHO': e.target.value,
                        'Nº ORDEM DE TRABALHO': e.target.value,
                        'ORDEM TRABALHO': e.target.value,
                        'ORDEM\nTRABALHO': e.target.value,
                        'TYPE OPERATION': e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <datalist id="saidas-view-edit-ot-list">
                    {uniqueWorkOrders.map((ot) => (
                      <option key={ot} value={ot} />
                    ))}
                  </datalist>
                </div>

                {/* Tipo de Manutenção / Operação (Coluna U da Folha Saída) */}
                <div className="col-span-1 sm:col-span-2 p-2 bg-slate-50 rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-[10.5px] font-bold text-slate-700 flex items-center gap-1">
                      <span>{t('ops.maintTypeColUFull')}</span>
                      <span className="text-[10px] text-slate-400 font-normal">{t('ops.exclusivelyExitSheet')}</span>
                    </label>
                    {(editForm['TIPO MANUTENCAO'] || editForm['TIPO DE MANUTENÇÃO']) && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditForm({
                            ...editForm,
                            'TIPO MANUTENCAO': '',
                            'TIPO MANUTENÇAO': '',
                            'TIPO \nMANUTENÇAO': '',
                            'TIPO DE MANUTENÇÃO': '',
                            'TIPO DE MANUTENCAO': '',
                            'TIPO DE MANUTENÇAO': '',
                          })
                        }
                        className="text-[10px] text-slate-500 hover:text-red-600 underline font-medium cursor-pointer"
                      >
                        {t('ops.clearLeaveBlank')}</button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {uniqueMaintenanceTypes.map((tipo) => {
                      const isSelected = editForm['TIPO MANUTENCAO'] === tipo || editForm['TIPO DE MANUTENÇÃO'] === tipo;
                      const isPrev = tipo.toLowerCase().includes('prev');
                      const isCorr = tipo.toLowerCase().includes('corr');
                      return (
                        <button
                          key={tipo}
                          type="button"
                          onClick={() => {
                            const nextVal = isSelected ? '' : tipo;
                            setEditForm({
                              ...editForm,
                              'TIPO MANUTENCAO': nextVal,
                              'TIPO MANUTENÇAO': nextVal,
                              'TIPO \nMANUTENÇAO': nextVal,
                              'TIPO DE MANUTENÇÃO': nextVal,
                              'TIPO DE MANUTENCAO': nextVal,
                              'TIPO DE MANUTENÇAO': nextVal,
                            });
                          }}
                          className={`py-1.5 px-3 rounded-md text-[10.5px] font-bold border transition cursor-pointer ${
                            isSelected
                              ? isPrev
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                : isCorr
                                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                : 'bg-rose-600 text-white border-rose-600 shadow-xs'
                              : 'bg-white border-slate-300 text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          {tipo}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selecionar Equipamento da Nova Base Master */}
                {safeEquipamentos.length > 0 && (
                  <div className="sm:col-span-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-indigo-900 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{t('ops.linkEquipmentTooltip')}</span>
                      </label>
                      {editMatchedEquip && (
                        <button
                          type="button"
                          onClick={() => applyEquipmentToEditForm(editMatchedEquip)}
                          className="text-[10px] font-bold px-2 py-0.5 rounded bg-indigo-600 text-white hover:bg-indigo-700 transition cursor-pointer shrink-0"
                        >
                          {t('ops.applyFromMasterFile')}</button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editEquipSearch}
                        onChange={(e) => setEditEquipSearch(e.target.value)}
                        placeholder={t('ops.filterEquipPlaceholder')}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-[11px] focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                      <select
                        value={editMatchedEquip ? getEquipmentKey(editMatchedEquip) : ''}
                        onChange={(e) => {
                          const key = e.target.value;
                          if (!key) {
                            setEditMatchedEquip(null);
                            return;
                          }
                          const found = safeEquipamentos.find((eq) => getEquipmentKey(eq) === key);
                          if (found) applyEquipmentToEditForm(found);
                        }}
                        className="w-full px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-[11px] font-medium focus:ring-2 focus:ring-indigo-500 outline-none cursor-pointer"
                      >
                        <option value="">{t('ops.selectEquipmentParen')}{filteredEditEquipamentos.length}) --</option>
                        {filteredEditEquipamentos.map((eq) => {
                          const eqKey = getEquipmentKey(eq);
                          const label = `${eq['Fleet Nº'] || 'S/F'} • Asset ${eq['Asset Nº'] || '-'} • ${eq['Brand'] || ''} ${eq['Model'] || ''} • CC: ${eq['LOCATION'] || '-'}`.trim();
                          return (
                            <option key={eqKey} value={eqKey}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    {editMatchedEquip && getEquipmentSituationWarning(editMatchedEquip) && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>{getEquipmentSituationWarning(editMatchedEquip)}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Frota Nº */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.fleetNoLabel')}</label>
                  <input
                    type="text"
                    value={editForm['FLEET Nº'] || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = safeEquipamentos.length > 0
                        ? findMasterEquipmentForSaida(safeEquipamentos, { fleet: val })
                        : null;
                      if (found) {
                        applyEquipmentToEditForm(found);
                      } else {
                        setEditForm({ ...editForm, 'FLEET Nº': val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Asset Nº */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.assetNoLabel')}</label>
                  <input
                    type="text"
                    value={editForm['ASSET Nº'] || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = safeEquipamentos.length > 0
                        ? findMasterEquipmentForSaida(safeEquipamentos, { asset: val })
                        : null;
                      if (found) {
                        applyEquipmentToEditForm(found);
                      } else {
                        setEditForm({ ...editForm, 'ASSET Nº': val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Matrícula */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('saidas.plateNumber')}</label>
                  <input
                    type="text"
                    value={editForm['PLATE Nº'] || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = safeEquipamentos.length > 0
                        ? findMasterEquipmentForSaida(safeEquipamentos, { plate: val })
                        : null;
                      if (found) {
                        applyEquipmentToEditForm(found);
                      } else {
                        setEditForm({ ...editForm, 'PLATE Nº': val });
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Máquina / Marca */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.machineBrandModel')}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder={t('table.brand')}
                      value={editForm['MACHINE BRAND'] || ''}
                      onChange={(e) => setEditForm({ ...editForm, 'MACHINE BRAND': e.target.value })}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                    <input
                      type="text"
                      placeholder={t('ops.model')}
                      value={editForm['MODEL'] || ''}
                      onChange={(e) => setEditForm({ ...editForm, MODEL: e.target.value })}
                      className="w-full px-2.5 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* Projeto CC */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>{t('ops.projectCcLocation')}</span>
                    <span className="text-[10px] text-blue-600 font-normal">Master File / RENCO</span>
                  </label>
                  <input
                    type="text"
                    list="edit-saida-projects-list"
                    value={editForm['PROJECT C.C'] || ''}
                    placeholder="ex: 8900, 7775, 8200"
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      const matched = findProject(val);
                      setEditForm({
                        ...editForm,
                        'PROJECT C.C': val,
                        'COMMESSE MOZ': matched ? matched.name : editForm['COMMESSE MOZ'] || '',
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <datalist id="edit-saida-projects-list">
                    {RENCO_PROJECTS.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </datalist>
                </div>

                {/* Commesse MOZ */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center justify-between">
                    <span>{t('ops.commesseMozLabel')}</span>
                    <span className="text-[10px] text-emerald-600 font-normal">{t('ops.linkedFem')}</span>
                  </label>
                  <input
                    type="text"
                    list="edit-saida-commesse-list"
                    value={editForm['COMMESSE MOZ'] || ''}
                    placeholder="ex: MANUTENZ. MEZZI CABO DELGADO"
                    onChange={(e) => {
                      const val = e.target.value;
                      const matched = findProject(val);
                      setEditForm({
                        ...editForm,
                        'COMMESSE MOZ': val,
                        ...(matched ? { 'PROJECT C.C': matched.code } : {}),
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                  <datalist id="edit-saida-commesse-list">
                    {RENCO_PROJECTS.map((p) => (
                      <option key={p.code} value={p.name}>
                        {p.code} — {p.name}
                      </option>
                    ))}
                  </datalist>
                </div>

                {/* Preço Unitário MZN */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.unitPriceMzn')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editForm['UNIT PRICE MZN'] !== undefined ? editForm['UNIT PRICE MZN'] : 0}
                    onChange={(e) => {
                      const mzn = parseFloat(e.target.value) || 0;
                      const eur = Number((mzn / 73.26).toFixed(2));
                      const qty = Number(editForm['QTD']) || 1;
                      setEditForm({
                        ...editForm,
                        'UNIT PRICE MZN': mzn,
                        'UNIT\n PRICE MZN': mzn,
                        'UNIT PRICE EUR': eur,
                        'UNIT\n PRICE EUR': eur,
                        'TOTAL PRICE MZN': Math.round(qty * mzn * 100) / 100,
                        'TOTAL\n PRICE MZN': Math.round(qty * mzn * 100) / 100,
                        'TOTAL PRICE EUR': Math.round(qty * eur * 100) / 100,
                        'TOTAL\n PRICE EUR': Math.round(qty * eur * 100) / 100,
                      });
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-mono font-bold text-emerald-700 focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>

                {/* Total Financeiro Calculado */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('ops.calcTotalCostExit')}</label>
                  <div className="w-full px-3 py-2 bg-emerald-50/60 border border-emerald-200 rounded-lg text-xs font-mono font-bold text-emerald-800 flex items-center justify-between">
                    <span>
                      {(Number(editForm['TOTAL PRICE MZN']) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN
                    </span>
                    <span className="text-[11px] text-emerald-600 font-semibold">
                      ≈ {(Number(editForm['TOTAL PRICE EUR']) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                    </span>
                  </div>
                </div>

                {/* Banner de Reconhecimento do Projeto e Commesse */}
                {findProject(editForm['PROJECT C.C'] || editForm['COMMESSE MOZ']) && (
                  <div className="sm:col-span-2 p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>
                      <strong>{t('ops.linkedCommesse')}</strong> {findProject(editForm['PROJECT C.C'] || editForm['COMMESSE MOZ'])?.code} — {findProject(editForm['PROJECT C.C'] || editForm['COMMESSE MOZ'])?.name}
                    </span>
                  </div>
                )}

                {/* Observações */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {t('inv.notes')}</label>
                  <textarea
                    rows={2}
                    value={editForm['OBSERVATIONS'] || ''}
                    onChange={(e) => setEditForm({ ...editForm, OBSERVATIONS: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 outline-none resize-none"
                  />
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingSaida(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 rounded-lg border border-slate-300 transition cursor-pointer disabled:opacity-40"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={async () => {
                  if (!onUpdateSaida) return;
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
                    const res = await onUpdateSaida(editingSaida, editForm);
                    if (res && res.success === false) {
                      setEditError(res.error || 'Erro ao atualizar registo.');
                    } else {
                      setEditingSaida(null);
                    }
                  } catch (err: any) {
                    setEditError(err.message || 'Erro ao guardar alterações.');
                  } finally {
                    setIsSavingEdit(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-40"
              >
                {isSavingEdit ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('ops.savingDots')}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>{t('rdaTracking.saveChanges')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE ELIMINAÇÃO DE SAÍDA */}
      {deletingSaida && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
          onClick={() => !isDeleting && setDeletingSaida(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-rose-200 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-rose-50 px-5 py-4 border-b border-rose-100 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-rose-900 leading-tight">
                  {t('ops.deleteMaterialExit')}</h3>
                <p className="text-[11px] text-rose-700">
                  {t('ops.willReturnToStockNote')}</p>
              </div>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-700">
              <p>
                {t('ops.confirmDeleteExitMsg')}</p>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-slate-800">
                <div className="font-bold text-slate-900">
                  {deletingSaida['DESCRIPTION / SHORT TEXT'] || t('shell.material')}
                </div>
                <div className="font-mono text-slate-600 text-[11px]">
                  P/N: {deletingSaida['N.S / PART NUMBER'] || '--'}
                </div>
                <div className="flex items-center gap-4 text-[11px] text-slate-600 pt-1">
                  <span>{t('ops.qtyColon')} <strong className="text-rose-600 font-mono">-{Number(deletingSaida['QTD']) || 1} UN</strong></span>
                  <span>{t('ops.dateColon')} <strong>{formatDateOnly(deletingSaida['DATE'])}</strong></span>
                  <span>{t('ops.requestorColon')} <strong>{deletingSaida['REQUESTOR'] || '--'}</strong></span>
                </div>
              </div>

              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-[11px] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  {t('ops.stockWillBeRestoredWith')} <strong>+{Number(deletingSaida['QTD']) || 1} UN</strong>.
                </span>
              </div>
            </div>

            <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeletingSaida(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-100 rounded-lg border border-slate-300 transition cursor-pointer disabled:opacity-40"
              >
                {t('common.cancel')}</button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={async () => {
                  if (!onDeleteSaida) return;
                  setIsDeleting(true);
                  try {
                    await onDeleteSaida(deletingSaida);
                    setDeletingSaida(null);
                  } finally {
                    setIsDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm transition cursor-pointer disabled:opacity-40"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('ops.deletingDots')}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('ops.yesDeleteRestoreStock')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      <AppsScriptCodeModal
        isOpen={isAppsScriptModalOpen}
        onClose={() => setIsAppsScriptModalOpen(false)}
        warehouseName={
          activeWarehouseContext && activeWarehouseContext !== 'ALL'
            ? activeWarehouseContext
            : 'Pemba / Afungi / Maputo'
        }
      />
    </div>
  );
};
