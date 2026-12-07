import React, { useState, useMemo, useEffect, useRef, useDeferredValue } from 'react';
import {
  Search,
  FileText,
  Database,
  RefreshCw,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Download,
  Eye,
  X,
  Building2,
  Calendar,
  Layers,
  Coins,
  Truck,
  Hash,
  Filter,
  User,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
  MoveHorizontal,
  Package,
  Clock3,
  Sparkles,
  Upload,
  ArrowUpDown,
  ArrowUp10,
  ArrowDown10,
  ListOrdered,
  Edit3,
  Check,
  Loader2,
  Plus,
  Minus,
  Save,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  ArrowDownLeft,
  FileSpreadsheet,
  Trash2,
  Printer,
  Lock,
  Unlock,
  ArrowLeftRight,
  Calculator,
  Users,
  SlidersHorizontal,
  Target,
  UserCheck,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { RDARecord, UserRole, SheetsDatabase, WarehouseContext } from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { generateAndDownloadRDAExcel, RDAExportData, formatRdaDateOfficial } from '../../services/excelService';
import { FormToPrintModal } from '../FormToPrintModal';
import {
  sheetsService,
  matchesRdaNumber,
  calculateDaysWaitingPo,
  calculateDaysWaitingReception,
  DEFAULT_EUR_MZN_EXCHANGE_RATE,
  convertMznToEur,
  convertEurToMzn,
  calculateRDAPriceTotals,
} from '../../services/sheetsService';
import { formatDateOnly, formatToDDMMYYYY, formatToYYYYMMDD, getTodayDateDDMMYYYY, getTodayDateIso } from '../../utils/dateUtils';
import { determineRecordWarehouse } from '../../utils/warehouseUtils';
import { authService } from '../../services/authService';
import {
  extractRecordAuthor,
  formatMaputoDateTime,
  LEGACY_AUTHOR_LABEL,
  LEGACY_AUTHOR_NOTE,
  translateRoleLabel,
} from '../../utils/authorUtils';

interface RDAViewProps {
  rdas?: RDARecord[];
  filteredDatabase?: SheetsDatabase;
  activeWarehouseContext?: WarehouseContext;
  onOpenRDA?: () => void;
  onOpenEntrada?: (rda?: RDARecord) => void;
  onNavigateToCreateRda?: () => void;
  onSync?: () => void;
  isSyncing: boolean;
  userRole: UserRole;
  onOpenImportExcel?: () => void;
  onUpdateFullRDA?: (updatedRecord: RDARecord, rdaNumber?: string, rowNumber?: number) => void;
  onUpdateStatus?: (rdaNumber: string, newStatus: string) => Promise<{ success: boolean; error?: string }>;
  onUpdateReceivedQty?: (
    rdaNumber: string,
    newReceivedQty: number,
    options?: { newStatus?: string; receptionDate?: string }
  ) => Promise<{ success: boolean; error?: string; updatedRecord?: RDARecord }>;
  onDeleteRDA?: (params: {
    rdaNumber?: string;
    rowNumber?: number;
    description?: string;
    partNumber?: string;
    deleteAllWithSameNumber?: boolean;
  }) => Promise<{ success: boolean; removedCount?: number; error?: string }>;
  initialStatusFilter?: string;
  initialCategoryFilter?: string;
}

export const RDAView: React.FC<RDAViewProps> = ({
  rdas = [],
  filteredDatabase,
  activeWarehouseContext,
  onOpenRDA,
  onOpenEntrada,
  onNavigateToCreateRda,
  onSync,
  isSyncing,
  userRole,
  onOpenImportExcel,
  onUpdateFullRDA,
  onUpdateStatus,
  onUpdateReceivedQty,
  onDeleteRDA,
  initialStatusFilter,
  initialCategoryFilter,
}) => {
  // Obtém lista segura forçada a partir de filteredDatabase ou rdas e aplica filtro forçado por activeWarehouseContext
  const safeRdas = useMemo(() => {
    const rawList = Array.isArray(filteredDatabase?.rda)
      ? filteredDatabase.rda
      : Array.isArray(rdas)
      ? rdas
      : [];

    if (!activeWarehouseContext || activeWarehouseContext === 'ALL') {
      return rawList;
    }

    const targetWh = activeWarehouseContext;
    return rawList.filter((item) => {
      const wh = (item as any).warehouse_id || determineRecordWarehouse(item, 'PEMBA');
      return wh === targetWh;
    });
  }, [filteredDatabase?.rda, rdas, activeWarehouseContext]);

  const { t } = useLanguage();
  const isAdmin = String(userRole || '').toUpperCase() === 'ADMIN';
  const isReadOnly = userRole === 'LEITOR';
  const isStorekeeper = userRole === 'OPERADOR' || String(userRole).toUpperCase() === 'STOREKEEPER';
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter || 'TODOS');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter || 'TODAS');
  const [classRdaFilter, setClassRdaFilter] = useState<string>('TODAS');
  const [typeOfEquipmentFilter, setTypeOfEquipmentFilter] = useState<string>('TODOS');
  const [purchaseSiteFilter, setPurchaseSiteFilter] = useState<string>('TODOS');
  const [authorFilter, setAuthorFilter] = useState<string>('TODOS');
  const [pageSize, setPageSize] = useState<number>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const usersDirectory = useMemo(() => authService.getUsers(), [safeRdas.length, userRole, isSyncing]);

  const uniqueAuthors = useMemo(() => {
    const set = new Set<string>();
    safeRdas.forEach((item) => {
      const a = extractRecordAuthor(item as any, usersDirectory);
      if (!a.isLegacy && a.name) set.add(a.name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [safeRdas, usersDirectory]);

  useEffect(() => {
    if (initialStatusFilter) {
      setStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  useEffect(() => {
    if (initialCategoryFilter) {
      setCategoryFilter(initialCategoryFilter);
    }
  }, [initialCategoryFilter]);

  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [viewMode, setViewMode] = useState<'standard' | 'full'>('full');
  const [selectedRda, setSelectedRda] = useState<RDARecord | null>(null);

  // Ref da tabela principal
  const tableContainerRef = useRef<HTMLDivElement>(null);

  // Estado para marcação/edição rápida de status da RDA
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [inlineEditingRda, setInlineEditingRda] = useState<string | null>(null);

  // Estado para ajuste de quantidade recebida
  const [isUpdatingQty, setIsUpdatingQty] = useState(false);
  const [qtyFeedback, setQtyFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [inlineEditingQtyRda, setInlineEditingQtyRda] = useState<string | null>(null);
  const [inlineQtyValue, setInlineQtyValue] = useState<number>(0);

  // Estado para Formulário de Impressão (FORM TO PRINT / PDF)
  const [isFormToPrintOpen, setIsFormToPrintOpen] = useState(false);
  const [formToPrintData, setFormToPrintData] = useState<RDAExportData | null>(null);

  // Estados do formulário de ajuste no modal
  const [modalReceivedQty, setModalReceivedQty] = useState<number>(0);
  const [modalCustomStatus, setModalCustomStatus] = useState<string>('RECEIVED');
  const [modalReceptionDate, setModalReceptionDate] = useState<string>('');
  const [modalAutoStatus, setModalAutoStatus] = useState<boolean>(true);

  // Estados para Edição Completa de Todos os Campos da RDA
  const [isEditMode, setIsEditMode] = useState<boolean>(true);
  const [isSavingFullRda, setIsSavingFullRda] = useState<boolean>(false);
  const [fullRdaFeedback, setFullRdaFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [editNSRda, setEditNSRda] = useState<string>('');
  const [editPoNo, setEditPoNo] = useState<string>('');
  const [editPoDate, setEditPoDate] = useState<string>('');
  const [editRdaDate, setEditRdaDate] = useState<string>('');
  const [editReceptionDate, setEditReceptionDate] = useState<string>('');
  const [editRequestor, setEditRequestor] = useState<string>('');
  const [editProject, setEditProject] = useState<string>('');
  const [editFleetNo, setEditFleetNo] = useState<string>('');
  const [editAssetNo, setEditAssetNo] = useState<string>('');
  const [editDescription, setEditDescription] = useState<string>('');
  const [editBrand, setEditBrand] = useState<string>('');
  const [editPartNumber, setEditPartNumber] = useState<string>('');
  const [editMachineBrandModel, setEditMachineBrandModel] = useState<string>('');
  const [editCategory, setEditCategory] = useState<string>('CONSUMABLES & GENERAL PARTS');
  const [editClassRda, setEditClassRda] = useState<string>('CON');
  const [editTypeOfEquipment, setEditTypeOfEquipment] = useState<string>('');
  const [editSupplierName, setEditSupplierName] = useState<string>('');
  const [editPurchaseSite, setEditPurchaseSite] = useState<string>('PEMBA');
  const [editLocation, setEditLocation] = useState<string>('ARMAZÉM PEMBA');
  const [editUnitPriceMzn, setEditUnitPriceMzn] = useState<number | ''>('');
  const [editUnitPriceEur, setEditUnitPriceEur] = useState<number | ''>('');
  const [editStatus, setEditStatus] = useState<string>('M.PEDENTE');
  const [editObservations, setEditObservations] = useState<string>('');
  const [editQtdRequested, setEditQtdRequested] = useState<number | ''>(1);
  const [editQtdReceived, setEditQtdReceived] = useState<number | ''>(0);
  const [editUnM, setEditUnM] = useState<string>('UN');

  // Abas do Modal e Gestão de Artigos da Mesma RDA
  const [activeModalTab, setActiveModalTab] = useState<'edit' | 'articles' | 'add_article'>('edit');
  const [applyHeaderToAllArticles, setApplyHeaderToAllArticles] = useState<boolean>(true);
  const [isAddArticleModalOpen, setIsAddArticleModalOpen] = useState<boolean>(false);
  const [globalRdaSearchNo, setGlobalRdaSearchNo] = useState<string>('');

  // Estados para Adicionar Novo Artigo a RDA Existente
  const [newArtDesc, setNewArtDesc] = useState<string>('');
  const [newArtPn, setNewArtPn] = useState<string>('');
  const [newArtBrand, setNewArtBrand] = useState<string>('');
  const [newArtCategory, setNewArtCategory] = useState<string>('CONSUMABLES & GENERAL PARTS');
  const [newArtQty, setNewArtQty] = useState<number | ''>(1);
  const [newArtUnit, setNewArtUnit] = useState<string>('UN');
  const [newArtPriceMzn, setNewArtPriceMzn] = useState<number | ''>('');
  const [newArtPriceEur, setNewArtPriceEur] = useState<number | ''>('');
  const [newArtObs, setNewArtObs] = useState<string>('');
  const [isAddingArticle, setIsAddingArticle] = useState<boolean>(false);
  const [addArticleFeedback, setAddArticleFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Taxa de Câmbio de Referência (Padrão Oficial 1 EUR = 73.26 MZN)
  const [exchangeRate, setExchangeRate] = useState<number>(DEFAULT_EUR_MZN_EXCHANGE_RATE);

  // Conversão Automática Bidirecional (MZN <-> EUR) na Edição Completa da RDA
  const handleEditPriceMznChange = (valStr: string) => {
    if (valStr === '') {
      setEditUnitPriceMzn('');
      setEditUnitPriceEur('');
      return;
    }
    const num = Number(valStr);
    if (isNaN(num)) return;
    setEditUnitPriceMzn(num);
    if (num <= 0) {
      setEditUnitPriceEur(0);
    } else {
      const convertedEur = convertMznToEur(num, exchangeRate);
      setEditUnitPriceEur(convertedEur);
    }
  };

  const handleEditPriceEurChange = (valStr: string) => {
    if (valStr === '') {
      setEditUnitPriceEur('');
      setEditUnitPriceMzn('');
      return;
    }
    const num = Number(valStr);
    if (isNaN(num)) return;
    setEditUnitPriceEur(num);
    if (num <= 0) {
      setEditUnitPriceMzn(0);
    } else {
      const convertedMzn = convertEurToMzn(num, exchangeRate);
      setEditUnitPriceMzn(convertedMzn);
    }
  };

  // Conversão Automática Bidirecional para Novo Artigo
  const handleNewArtPriceMznChange = (valStr: string) => {
    if (valStr === '') {
      setNewArtPriceMzn('');
      setNewArtPriceEur('');
      return;
    }
    const num = Number(valStr);
    if (isNaN(num)) return;
    setNewArtPriceMzn(num);
    if (num <= 0) {
      setNewArtPriceEur(0);
    } else {
      const convertedEur = convertMznToEur(num, exchangeRate);
      setNewArtPriceEur(convertedEur);
    }
  };

  const handleNewArtPriceEurChange = (valStr: string) => {
    if (valStr === '') {
      setNewArtPriceEur('');
      setNewArtPriceMzn('');
      return;
    }
    const num = Number(valStr);
    if (isNaN(num)) return;
    setNewArtPriceEur(num);
    if (num <= 0) {
      setNewArtPriceMzn(0);
    } else {
      const convertedMzn = convertEurToMzn(num, exchangeRate);
      setNewArtPriceMzn(convertedMzn);
    }
  };

  // Totais calculados em tempo real na Edição (Quantidade × Preço Unitário)
  const computedEditTotalMzn = useMemo(() => {
    const q = Number(editQtdRequested) || 0;
    const p = Number(editUnitPriceMzn) || 0;
    return Math.round(q * p * 100) / 100;
  }, [editQtdRequested, editUnitPriceMzn]);

  const computedEditTotalEur = useMemo(() => {
    const q = Number(editQtdRequested) || 0;
    const p = Number(editUnitPriceEur) || 0;
    return Math.round(q * p * 100) / 100;
  }, [editQtdRequested, editUnitPriceEur]);

  // Totais calculados do novo artigo em tempo real (Quantidade × Preço Unitário)
  const computedNewArtTotalMzn = useMemo(() => {
    const q = Number(newArtQty) || 0;
    const p = Number(newArtPriceMzn) || 0;
    return Math.round(q * p * 100) / 100;
  }, [newArtQty, newArtPriceMzn]);

  const computedNewArtTotalEur = useMemo(() => {
    const q = Number(newArtQty) || 0;
    const p = Number(newArtPriceEur) || 0;
    return Math.round(q * p * 100) / 100;
  }, [newArtQty, newArtPriceEur]);

  // Artigos pertencentes à mesma RDA selecionada
  const relatedRdaItems = useMemo(() => {
    if (!selectedRda) return [];
    const targetNo = String(selectedRda['Nº RDA'] || '').trim().toUpperCase();
    if (!targetNo) return [selectedRda];
    return safeRdas.filter((r) => {
      const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
      return rNo === targetNo || (rNo && targetNo && (rNo === targetNo || matchesRdaNumber(rNo, targetNo)));
    });
  }, [selectedRda, safeRdas]);

  // Índice do artigo selecionado na lista de artigos desta mesma RDA
  const currentArticleIndex = useMemo(() => {
    if (!selectedRda || relatedRdaItems.length <= 1) return 0;
    const idx = relatedRdaItems.findIndex(
      (art) => (art._rowNumber && art._rowNumber === selectedRda._rowNumber) || art === selectedRda
    );
    return idx >= 0 ? idx : 0;
  }, [selectedRda, relatedRdaItems]);

  // Opções programadas na Segmentação de Dados (Slicers do Excel Oficial)
  const PROGRAMMED_CLASS_RDA_OPTIONS = useMemo(
    () => ['MRO', 'STK', 'APP', 'CON', 'CAP', 'SER'],
    []
  );

  const PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS = useMemo(
    () => [
      'EQUIP. APOIO E MANUTENÇAO',
      'EQUIP. DE TERRAPLANAGEM',
      'EQUIP. MOV. CARGA',
      'LUBRIFICANTES',
      'NÃO CLASSIFICADO',
      'TINTAS',
      'VEICULOS LIGEIROS',
      'VEICULOS PESADOS',
    ],
    []
  );

  const PROGRAMMED_CATEGORY_OPTIONS = useMemo(() => {
    const set = new Set<string>([
      'CONSUMABLES & GENERAL PARTS',
      'ELECTRICAL PARTS',
      'FILTERS',
      'LUBRICANTS',
      'PAINTS & COATINGS',
      'POWERTRAIN',
      'SER.PROV',
      'TIRES & TUBES',
      'TOOLS',
      'UNDERCARRIAGE & CHASSIS',
    ]);
    if (safeRdas && Array.isArray(safeRdas)) {
      safeRdas.forEach((r) => {
        const cat = String(r['CATEGORIA'] || r.CATEGORIA || '').trim().toUpperCase();
        if (cat && cat !== '-' && cat !== '--' && cat !== 'N/A' && cat !== 'NULL' && cat !== 'UNDEFINED' && cat !== '0') {
          set.add(cat);
        }
      });
    }
    return Array.from(set).sort();
  }, [safeRdas]);

  const PROGRAMMED_PURCHASE_SITE_OPTIONS = useMemo(
    () => ['ITALY', 'MAPUTO', 'NAMPULA', 'PEMBA'],
    []
  );

  const PROGRAMMED_STATUS_OPTIONS = useMemo(
    () => ['', 'APROVADO', 'CANCELED', 'M.PEDENTE', 'RECEIVED', 'SER.PROV', 'STANDBY'],
    []
  );

  // Inicializa o formulário de edição quando seleciona uma RDA
  // GARANTIA: PO, Data de PO, Requisitante, Projeto, Fleet, Asset e Máquina são rigorosamente unificados e iguais para todos os artigos da mesma RDA
  useEffect(() => {
    if (selectedRda) {
      const currentRdaNo = selectedRda['Nº RDA'] ? String(selectedRda['Nº RDA']).trim() : '';
      const isSwitchingSameRdaItem = Boolean(
        editNSRda && currentRdaNo && (currentRdaNo === editNSRda || matchesRdaNumber(currentRdaNo, editNSRda))
      );

      // Encontra todos os artigos desta mesma RDA na base de dados para herdar e sincronizar cabeçalho comum
      const siblings = safeRdas.filter((r) => {
        const otherNo = String(r['Nº RDA'] || '').trim().toUpperCase();
        return otherNo === currentRdaNo.toUpperCase() || matchesRdaNumber(otherNo, currentRdaNo);
      });

      // Helper para obter valor comum de cabeçalho da RDA:
      // 1. Se o utilizador já estiver no modal a editar esta mesma RDA, preserva o valor atual digitado pelo utilizador
      // 2. Senão, se selectedRda tem o valor preenchido, usa-o
      // 3. Senão, procura nos outros artigos irmãos desta mesma RDA se algum já tem esse valor preenchido
      // 4. Senão, usa o fallback padrão
      const getSharedHeaderVal = (
        stateVal: string,
        key: keyof RDARecord,
        fallback: string = ''
      ): string => {
        if (isSwitchingSameRdaItem && stateVal && stateVal.trim() !== '') {
          return stateVal;
        }
        if (selectedRda[key] !== undefined && String(selectedRda[key]).trim() !== '') {
          return String(selectedRda[key]).trim();
        }
        for (const sib of siblings) {
          if (sib[key] !== undefined && String(sib[key]).trim() !== '') {
            return String(sib[key]).trim();
          }
        }
        return fallback;
      };

      setEditNSRda(currentRdaNo);
      setEditPoNo(getSharedHeaderVal(editPoNo, 'PO Nº'));
      setEditPoDate(formatToDDMMYYYY(getSharedHeaderVal(editPoDate, 'PO DATE'), true));
      setEditRdaDate(formatToDDMMYYYY(getSharedHeaderVal(editRdaDate, 'RDA DATE'), true));
      setEditReceptionDate(formatToDDMMYYYY(getSharedHeaderVal(editReceptionDate, 'RECEPTION DATE'), true));
      setEditRequestor(getSharedHeaderVal(editRequestor, 'REQUESTOR'));
      setEditProject(getSharedHeaderVal(editProject, 'PROJECT', '8900'));
      setEditFleetNo(getSharedHeaderVal(editFleetNo, 'FLEET Nº'));
      setEditAssetNo(getSharedHeaderVal(editAssetNo, 'ASSET Nº'));
      setEditMachineBrandModel(getSharedHeaderVal(editMachineBrandModel, 'MACHINE BRAND & MODEL'));
      setEditLocation(getSharedHeaderVal(editLocation, 'LOCATION', 'ARMAZÉM PEMBA'));

      // Dados específicos do artigo selecionado
      setEditDescription(selectedRda['DESCRIPTION / SHORT TEXT'] || selectedRda['DESCRIPTION'] || '');
      setEditBrand(selectedRda['BRAND'] || '');
      setEditPartNumber(selectedRda['N.S PART NUMBER'] || (selectedRda as any)['PART NUMBER'] || '');

      // Normalizações estritas para as opções programadas oficiais
      const rawCategory = String(selectedRda['CATEGORIA'] || '').trim().toUpperCase();
      const matchedCategory = PROGRAMMED_CATEGORY_OPTIONS.find((c) => c === rawCategory) || 'CONSUMABLES & GENERAL PARTS';
      setEditCategory(matchedCategory);

      const rawClass = getSharedHeaderVal(editClassRda, 'CLASS RDA', 'CON').toUpperCase();
      const matchedClass = PROGRAMMED_CLASS_RDA_OPTIONS.find((c) => c === rawClass) || 'CON';
      setEditClassRda(matchedClass);

      const rawType = getSharedHeaderVal(editTypeOfEquipment, 'TYPE OF EQUIPMENT', PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS[0]).toUpperCase();
      const matchedType = PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS.find((t) => t === rawType) || PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS[0];
      setEditTypeOfEquipment(matchedType);

      setEditSupplierName(getSharedHeaderVal(editSupplierName, 'SUPPLIER NAME'));

      const rawSite = getSharedHeaderVal(editPurchaseSite, 'PURCHASE SITE', 'PEMBA').toUpperCase();
      const matchedSite = PROGRAMMED_PURCHASE_SITE_OPTIONS.find((s) => s === rawSite) || 'PEMBA';
      setEditPurchaseSite(matchedSite);

      const rawMzn = Number(selectedRda['UNIT PRICE MZN']);
      const rawEur = Number(selectedRda['UNIT PRICE EUR']);
      let initialMzn: number | '' = !isNaN(rawMzn) && rawMzn > 0 ? rawMzn : '';
      let initialEur: number | '' = !isNaN(rawEur) && rawEur > 0 ? rawEur : '';

      if (initialMzn !== '' && initialEur === '') {
        initialEur = convertMznToEur(initialMzn, exchangeRate);
      } else if (initialEur !== '' && initialMzn === '') {
        initialMzn = convertEurToMzn(initialEur, exchangeRate);
      }

      setEditUnitPriceMzn(initialMzn);
      setEditUnitPriceEur(initialEur);

      const rawStatus = String(selectedRda['STATUS'] || '').trim().toUpperCase();
      let matchedStatus = '';
      if (!rawStatus || rawStatus === 'EM BRANCO' || rawStatus === 'SEM ATUALIZACAO' || rawStatus === 'SEM ATUALIZAÇÃO' || rawStatus === '-') {
        matchedStatus = '';
      } else if (rawStatus === 'APROVADO' || rawStatus.includes('APROV') || rawStatus.includes('AUTORIZ')) {
        matchedStatus = 'APROVADO';
      } else if (rawStatus === 'CANCELED' || rawStatus.includes('CANC') || rawStatus.includes('ANUL')) {
        matchedStatus = 'CANCELED';
      } else if (rawStatus === 'RECEIVED' || rawStatus.includes('RECEB') || rawStatus.includes('ENTREG')) {
        matchedStatus = 'RECEIVED';
      } else if (rawStatus.includes('SER.PROV') || rawStatus.includes('SERVI')) {
        matchedStatus = 'SER.PROV';
      } else if (rawStatus.includes('STAND')) {
        matchedStatus = 'STANDBY';
      } else if (rawStatus.includes('PED') || rawStatus.includes('PEND')) {
        matchedStatus = 'M.PEDENTE';
      } else {
        matchedStatus = selectedRda['STATUS'] || '';
      }
      setEditStatus(matchedStatus);

      setEditObservations(selectedRda['OBSERVATIONS'] || '');
      setEditQtdRequested(Number(selectedRda['QTD REQUESTED']) || 1);
      setEditQtdReceived(Number(selectedRda['QTD RECEIVED']) || 0);
      setEditUnM(selectedRda['UN. M'] || 'UN');
      setFullRdaFeedback(null);
    }
  }, [selectedRda]);

  // Contagem automática de datas rigorosa e em tempo real (diferença RDA->PO e PO->Recepção)
  const computedDaysWaitingPo = useMemo(() => {
    return calculateDaysWaitingPo(editRdaDate, editPoDate);
  }, [editRdaDate, editPoDate]);

  const computedDaysWaitingRec = useMemo(() => {
    return calculateDaysWaitingReception(editPoDate, editReceptionDate, editRdaDate);
  }, [editPoDate, editReceptionDate, editRdaDate]);

  // Permitir edição e atualização completa de todas as RDAs (Pemba, Afungi, Maputo)
  const isRdaStatusLocked = (_status?: string, _reqQty?: number | string, _recQty?: number | string) => {
    return false;
  };

  // Estado para permitir que o Administrador desbloqueie temporariamente uma RDA recebida/fechada para edição
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);

  // Reseta o desbloqueio do admin sempre que seleciona outra RDA
  useEffect(() => {
    setIsAdminUnlocked(false);
  }, [selectedRda?._rowNumber, selectedRda?.['Nº RDA']]);

  // Verifica se a RDA selecionada se encontra fechada/recebida/bloqueada
  const isSelectedRdaLocked = useMemo(() => {
    if (!selectedRda) return false;
    if (userRole === 'ADMIN' && isAdminUnlocked) {
      return false; // Administrador desbloqueou explicitamente
    }
    const status = String(selectedRda['STATUS'] || '').trim().toUpperCase();
    const isReceived = status === 'RECEIVED' || status.includes('RECEB') || status.includes('CLOSED');
    const isStandbyOrCancelled = status === 'STANDBY' || status === 'CANCELED' || status === 'CANCELLED';
    return isReceived || isStandbyOrCancelled;
  }, [selectedRda, userRole, isAdminUnlocked]);

  const isSelectedRdaReceived = useMemo(() => {
    if (!selectedRda) return false;
    const s = String(selectedRda['STATUS'] || '').trim().toUpperCase();
    return s === 'RECEIVED' || s.includes('RECEB') || s.includes('RECEIVED');
  }, [selectedRda]);

  // Função para guardar edição completa
  const handleSaveFullRda = async () => {
    if (!selectedRda) return;
    if (isSelectedRdaLocked) {
      setFullRdaFeedback({
        type: 'error',
        message: `Esta RDA encontra-se com o status "${selectedRda['STATUS']}" (Bloqueada) e está protegida contra alterações.`,
      });
      return;
    }
    setIsSavingFullRda(true);
    setFullRdaFeedback(null);
    try {
      const qReq = Number(editQtdRequested) || 1;
      const qRec = Number(editQtdReceived) || 0;
      const qPend = Math.max(0, qReq - qRec);

      const updatedFields: Partial<RDARecord> = {
        'Nº RDA': editNSRda.trim() || selectedRda['Nº RDA'],
        'CLASS RDA': editClassRda,
        'TYPE OF EQUIPMENT': editTypeOfEquipment,
        'PO Nº': editPoNo.trim(),
        'PO DATE': editPoDate,
        'RDA DATE': editRdaDate,
        'RECEPTION DATE': editReceptionDate,
        'REQUESTOR': editRequestor.trim(),
        'PROJECT': editProject.trim(),
        'FLEET Nº': editFleetNo.trim(),
        'ASSET Nº': editAssetNo.trim(),
        'DESCRIPTION / SHORT TEXT': editDescription.trim(),
        'BRAND': editBrand.trim(),
        'N.S PART NUMBER': editPartNumber.trim(),
        'MACHINE BRAND & MODEL': editMachineBrandModel.trim(),
        'CATEGORIA': editCategory,
        'SUPPLIER NAME': editSupplierName.trim(),
        'PURCHASE SITE': editPurchaseSite,
        'UNIT PRICE MZN': Number(editUnitPriceMzn) || 0,
        'TOTAL PRICE MZN': computedEditTotalMzn,
        'UNIT PRICE EUR': Number(editUnitPriceEur) || 0,
        'TOTAL PRICE EUR': computedEditTotalEur,
        'STATUS': editStatus,
        'OBSERVATIONS': editObservations.trim(),
        'QTD REQUESTED': qReq,
        'QTD RECEIVED': qRec,
        'QTD PENDING': qPend,
        'UN. M': editUnM.trim() || 'UN',
        'LOCATION': editLocation.trim(),
        'DAYS OF WAITING PO': computedDaysWaitingPo,
        'DAYS OF WAITING RECEIVED': computedDaysWaitingRec,
      };

      console.time('RDA_Update');
      const res = await sheetsService.updateFullRDARecord(
        selectedRda['Nº RDA'],
        updatedFields,
        selectedRda._rowNumber,
        selectedRda,
        undefined,
        { updateAllSameRdaHeader: applyHeaderToAllArticles }
      );
      console.timeEnd('RDA_Update');

      if (res.success) {
        const successMsg = applyHeaderToAllArticles && relatedRdaItems.length > 1
          ? `RDA nº ${selectedRda['Nº RDA']} atualizada com sucesso! PO, Data de PO, Data de Receção, Fornecedor e Purchase Site foram sincronizados em todos os ${relatedRdaItems.length} artigos.`
          : `RDA nº ${selectedRda['Nº RDA']} atualizada com sucesso!`;

        setFullRdaFeedback({
          type: 'success',
          message: successMsg,
        });
        setTimeout(() => setFullRdaFeedback(null), 5000);

        if (res.updatedRecord) {
          setSelectedRda(res.updatedRecord);
          if (onUpdateFullRDA) {
            onUpdateFullRDA(res.updatedRecord, selectedRda['Nº RDA'], selectedRda._rowNumber);
          }
        }
      } else {
        setFullRdaFeedback({
          type: 'error',
          message: res.error || t('ops.errUpdateRda'),
        });
      }
    } catch (err: any) {
      setFullRdaFeedback({
        type: 'error',
        message: err.message || t('ops.errSaveData'),
      });
    } finally {
      setIsSavingFullRda(false);
    }
  };

  // Função para adicionar novo artigo a uma RDA existente
  const handleAddNewArticle = async (targetRdaNo?: string) => {
    const rdaNo = String(targetRdaNo || selectedRda?.['Nº RDA'] || globalRdaSearchNo || '').trim();
    if (!rdaNo) {
      setAddArticleFeedback({ type: 'error', message: t('ops.enterExistingRdaErr') });
      return;
    }
    if (!newArtDesc.trim()) {
      setAddArticleFeedback({ type: 'error', message: t('ops.enterMaterialDescErr') });
      return;
    }
    setIsAddingArticle(true);
    setAddArticleFeedback(null);
    try {
      const qReq = Number(newArtQty) || 1;
      const res = await sheetsService.addArticleToExistingRDA(rdaNo, {
        'PO Nº': editPoNo.trim(),
        'PO DATE': editPoDate,
        'REQUESTOR': editRequestor.trim(),
        'PROJECT': editProject.trim(),
        'FLEET Nº': editFleetNo.trim(),
        'ASSET Nº': editAssetNo.trim(),
        'MACHINE BRAND & MODEL': editMachineBrandModel.trim(),
        'RDA DATE': editRdaDate,
        'RECEPTION DATE': editReceptionDate,
        'LOCATION': editLocation.trim(),
        'SUPPLIER NAME': editSupplierName.trim(),
        'PURCHASE SITE': editPurchaseSite,
        'CLASS RDA': editClassRda,
        'TYPE OF EQUIPMENT': editTypeOfEquipment,
        'DESCRIPTION / SHORT TEXT': newArtDesc.trim(),
        'N.S PART NUMBER': newArtPn.trim(),
        'BRAND': newArtBrand.trim(),
        'CATEGORIA': newArtCategory,
        'QTD REQUESTED': qReq,
        'QTD RECEIVED': 0,
        'QTD PENDING': qReq,
        'UN. M': newArtUnit.trim() || 'UN',
        'UNIT PRICE MZN': Number(newArtPriceMzn) || 0,
        'TOTAL PRICE MZN': computedNewArtTotalMzn,
        'UNIT PRICE EUR': Number(newArtPriceEur) || 0,
        'TOTAL PRICE EUR': computedNewArtTotalEur,
        'OBSERVATIONS': newArtObs.trim(),
      });

      if (res.success) {
        setAddArticleFeedback({
          type: 'success',
          message: `Novo artigo (${newArtDesc.trim()}) adicionado com sucesso à RDA Nº ${rdaNo} e gravado na base de dados!`,
        });
        setNewArtDesc('');
        setNewArtPn('');
        setNewArtBrand('');
        setNewArtQty(1);
        setNewArtPriceMzn('');
        setNewArtPriceEur('');
        setNewArtObs('');
        if (res.createdRecord) {
          setSelectedRda(res.createdRecord);
          setActiveModalTab('articles');
          if (onUpdateFullRDA) {
            onUpdateFullRDA(res.createdRecord);
          }
        }
      } else {
        setAddArticleFeedback({
          type: 'error',
          message: res.error || t('ops.errAddItemRda'),
        });
      }
    } catch (err: any) {
      setAddArticleFeedback({
        type: 'error',
        message: err.message || t('ops.errUnexpectedSaveItem'),
      });
    } finally {
      setIsAddingArticle(false);
    }
  };

  // Estado para Zoom / Escala do Visor da Tabela RDA (Persistente)
  const [tableZoom, setTableZoom] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('rda_table_zoom');
      return saved ? Math.min(140, Math.max(50, Number(saved))) : 85;
    } catch {
      return 85;
    }
  });

  const handleZoomChange = (newZoom: number) => {
    const clamped = Math.min(140, Math.max(50, Math.round(newZoom)));
    setTableZoom(clamped);
    try {
      localStorage.setItem('rda_table_zoom', String(clamped));
    } catch {
      // Ignora erro se localStorage estiver inacessível
    }
  };

  // Estados para Eliminação de RDA
  const [rdaToDelete, setRdaToDelete] = useState<RDARecord | null>(null);
  const [deleteMode, setDeleteMode] = useState<'item' | 'all'>('item');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteFeedback, setDeleteFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Quantidade de materiais que partilham o mesmo número de RDA do item a eliminar
  const rdaMatchesCount = useMemo(() => {
    if (!rdaToDelete) return 0;
    const cleanNo = String(rdaToDelete['Nº RDA'] || '').trim().toUpperCase();
    if (!cleanNo) return 1;
    return safeRdas.filter((r) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanNo).length;
  }, [rdaToDelete, safeRdas]);

  const handleOpenDeleteModal = (record: RDARecord) => {
    setRdaToDelete(record);
    const cleanNo = String(record['Nº RDA'] || '').trim().toUpperCase();
    const count = safeRdas.filter((r) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanNo).length;
    setDeleteMode(count > 1 ? 'item' : 'all');
  };

  const handleConfirmDelete = async () => {
    if (!rdaToDelete || !onDeleteRDA) return;
    setIsDeleting(true);
    setDeleteFeedback(null);
    try {
      const cleanRdaNo = String(rdaToDelete['Nº RDA'] || '').trim();
      const res = await onDeleteRDA({
        rdaNumber: cleanRdaNo,
        rowNumber: rdaToDelete._rowNumber,
        description: rdaToDelete['DESCRIPTION / SHORT TEXT'],
        partNumber: rdaToDelete['N.S PART NUMBER'] || (rdaToDelete as any)['PART NUMBER'],
        deleteAllWithSameNumber: deleteMode === 'all',
      });

      if (res.success) {
        setDeleteFeedback({
          type: 'success',
          message:
            deleteMode === 'all'
              ? `RDA Nº ${cleanRdaNo} e todos os seus ${rdaMatchesCount} artigo(s) foram eliminados com sucesso!`
              : `Artigo da RDA Nº ${cleanRdaNo} eliminado com sucesso!`,
        });
        if (selectedRda && (deleteMode === 'all' || selectedRda._rowNumber === rdaToDelete._rowNumber)) {
          setSelectedRda(null);
        }
        setTimeout(() => {
          setRdaToDelete(null);
          setDeleteFeedback(null);
        }, 1300);
      } else {
        setDeleteFeedback({
          type: 'error',
          message: res.error || t('ops.errDeleteRda'),
        });
      }
    } catch (err: any) {
      setDeleteFeedback({
        type: 'error',
        message: err?.message || t('ops.failedProcessDelete'),
      });
    } finally {
      setIsDeleting(false);
    }
  };

  // Sincroniza dados do formulário de quantidade ao abrir modal
  useEffect(() => {
    if (selectedRda) {
      const rec = Number(selectedRda['QTD RECEIVED']) || 0;
      setModalReceivedQty(rec);
      setModalCustomStatus(selectedRda['STATUS'] || 'RECEIVED');
      setModalReceptionDate(
        selectedRda['RECEPTION DATE']
          ? formatToYYYYMMDD(selectedRda['RECEPTION DATE'])
          : getTodayDateIso()
      );
      setModalAutoStatus(true);
    }
  }, [selectedRda]);

  // Extract unique categories for filter dropdown
  const uniqueCategories = useMemo(() => {
    const set = new Set<string>();
    safeRdas.forEach((r) => {
      if (!r) return;
      const c = r['CATEGORIA'];
      if (c && typeof c === 'string' && c.trim()) {
        set.add(c.trim());
      }
    });
    return Array.from(set).sort();
  }, [safeRdas]);

  // Extract unique statuses from the actual rows for the filter dropdown
  const uniqueStatuses = useMemo(() => {
    const set = new Set<string>();
    safeRdas.forEach((r) => {
      if (!r) return;
      const s = String(r['STATUS'] || '').trim();
      if (s) {
        set.add(s);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [safeRdas]);

  // Helper to extract the numeric identifier of the RDA for sequential sorting
  const extractRdaSequenceNumber = (rdaStr?: string): { numberVal: number; raw: string } => {
    const raw = String(rdaStr || '').trim();
    if (!raw) return { numberVal: 0, raw: '' };

    const matches = raw.match(/\d+/g);
    if (matches && matches.length > 0) {
      let n = parseInt(matches[0], 10);
      if (matches.length > 1 && (n === 8900 || (n >= 2020 && n <= 2035))) {
        n = parseInt(matches[1], 10);
      }
      return { numberVal: n, raw };
    }
    return { numberVal: 0, raw };
  };

  // Operational KPI metrics com contagem única de processos RDA (PB001, PB002...) conforme solicitado
  const metrics = useMemo(() => {
    let totalQtyRequested = 0;
    let totalQtyReceived = 0;
    let totalQtyPending = 0;
    let totalMzn = 0;
    let totalEur = 0;
    let totalWaitingDaysPO = 0;
    let waitingDaysPOSamples = 0;
    let totalWaitingDaysRec = 0;
    let waitingDaysRecSamples = 0;

    // Mapa para consolidar o status por Nº RDA único (ex: PB001, PB002...)
    const rdaMap = new Map<string, { statuses: string[]; itemsCount: number }>();

    safeRdas.forEach((r) => {
      if (!r) return;
      const rdaNo = String(r['Nº RDA'] || r['RDA Nº'] || r['RDA NR'] || r['RDA'] || '').trim().toUpperCase();
      const s = String(r['STATUS'] || '').toUpperCase();

      if (
        rdaNo &&
        rdaNo !== '-' &&
        rdaNo !== '--' &&
        rdaNo !== 'N/A' &&
        rdaNo !== '0' &&
        rdaNo !== 'NULL' &&
        rdaNo !== 'UNDEFINED'
      ) {
        if (!rdaMap.has(rdaNo)) {
          rdaMap.set(rdaNo, { statuses: [], itemsCount: 0 });
        }
        const entry = rdaMap.get(rdaNo)!;
        entry.statuses.push(s);
        entry.itemsCount++;
      }

      const req = Number(r['QTD REQUESTED']) || 0;
      const rec = Number(r['QTD RECEIVED']) || 0;
      const pend = Number(r['QTD PENDING']) || Math.max(0, req - rec);

      totalQtyRequested += req;
      totalQtyReceived += rec;
      totalQtyPending += pend;

      const mzn = Number(r['TOTAL PRICE MZN']) || 0;
      const eur = Number(r['TOTAL PRICE EUR']) || 0;
      totalMzn += mzn;
      totalEur += eur;

      const daysPO = Number(r['DAYS OF WAITING PO']);
      if (!isNaN(daysPO) && daysPO > 0) {
        totalWaitingDaysPO += daysPO;
        waitingDaysPOSamples++;
      }

      const daysRec = Number(r['DAYS OF WAITING RECEIVED']);
      if (!isNaN(daysRec) && daysRec > 0) {
        totalWaitingDaysRec += daysRec;
        waitingDaysRecSamples++;
      }
    });

    // Análise de status por processo RDA único da folha RDA
    let uniquePendingCount = 0;
    let uniqueReceivedCount = 0;
    let uniqueCancelledCount = 0;

    rdaMap.forEach(({ statuses }) => {
      const allCancelled = statuses.length > 0 && statuses.every((s) => s.includes('CANC') || s.includes('ANUL') || s.includes('RECUS') || s.includes('REJEIT'));
      const allReceived = statuses.length > 0 && statuses.every((s) => s.includes('RECEB') || s.includes('RECEIVED') || s.includes('CONCLU') || s.includes('ENTREG') || s.includes('FINALIZ'));

      if (allCancelled) {
        uniqueCancelledCount++;
      } else if (allReceived) {
        uniqueReceivedCount++;
      } else {
        // Status Pendente: ditado pelo que está como WAITING / ESPERA / PENDENTE
        uniquePendingCount++;
      }
    });

    const avgWaitingDays = waitingDaysPOSamples > 0 ? Math.round(totalWaitingDaysPO / waitingDaysPOSamples) : 0;
    const avgWaitingDaysRec = waitingDaysRecSamples > 0 ? Math.round(totalWaitingDaysRec / waitingDaysRecSamples) : 0;

    const uniqueTotal = rdaMap.size;

    return {
      total: uniqueTotal, // Conforme números de RDA da folha RDA
      uniqueTotal,
      uniqueRequested: uniqueTotal, // Contagem única de números de RDA pedidos
      totalItems: safeRdas.length,
      pending: uniquePendingCount,
      uniquePending: uniquePendingCount, // Contagem única de números de RDA pendentes (Waiting)
      received: uniqueReceivedCount,
      uniqueReceived: uniqueReceivedCount, // Contagem única de números de RDA recebidos
      cancelled: uniqueCancelledCount,
      uniqueCancelled: uniqueCancelledCount,
      totalQtyRequested,
      totalQtyReceived,
      totalQtyPending,
      totalMzn,
      totalEur,
      avgWaitingDays,
      avgWaitingDaysRec,
    };
  }, [safeRdas]);

  // Cache de sequências numéricas de RDA para ordenação ultra-rápida sem recalcular regex no loop
  const rdaSeqMap = useMemo(() => {
    const map = new Map<string, { numberVal: number; raw: string }>();
    safeRdas.forEach((item) => {
      if (!item) return;
      const raw = String(item['Nº RDA'] || '').trim();
      if (raw && !map.has(raw)) {
        map.set(raw, extractRdaSequenceNumber(raw));
      }
    });
    return map;
  }, [safeRdas]);

  // Filtered & Sequentially Sorted RDAs according to the RDA number (otimizado e não bloqueante)
  const filtered = useMemo(() => {
    const q = deferredSearchTerm.toLowerCase().trim();

    const list = safeRdas.filter((item) => {
      if (!item) return false;
      // Ocultar estritamente qualquer material sem descrição
      const desc = String(
        item['DESCRIPTION / SHORT TEXT'] ||
        item['DESCRIPTION'] ||
        item['DESCRICAO'] ||
        item['DESCRIÇÃO'] ||
        item['SHORT TEXT'] ||
        item['MATERIAL'] ||
        ''
      ).trim();
      const rdaNo = String(item['Nº RDA'] || item['RDA Nº'] || item['RDA'] || '').trim();

      if (!desc && !rdaNo) return false;
      const lower = desc.toLowerCase();
      if ((desc === '-' || desc === '.' || lower === 'null' || lower === 'undefined') && !rdaNo) {
        return false;
      }

      const authorInfo = isAdmin ? extractRecordAuthor(item as any, usersDirectory) : null;
      const authorText = authorInfo ? `${authorInfo.name} ${authorInfo.username}`.toLowerCase() : '';

      const matchSearch =
        !q ||
        String(item['Nº RDA'] || '').toLowerCase().includes(q) ||
        String(item['DESCRIPTION / SHORT TEXT'] || '').toLowerCase().includes(q) ||
        String(item['N.S PART NUMBER'] || '').toLowerCase().includes(q) ||
        String(item['SUPPLIER NAME'] || '').toLowerCase().includes(q) ||
        String(item['PO Nº'] || '').toLowerCase().includes(q) ||
        String(item['REQUESTOR'] || '').toLowerCase().includes(q) ||
        String(item['FLEET Nº'] || '').toLowerCase().includes(q) ||
        String(item['BRAND'] || '').toLowerCase().includes(q) ||
        String(item['PROJECT'] || '').toLowerCase().includes(q) ||
        String(item['STATUS'] || '').toLowerCase().includes(q) ||
        (isAdmin && authorText.includes(q));

      const s = String(item['STATUS'] || '').toUpperCase().trim();
      let matchStatus = statusFilter === 'TODOS';
      if (!matchStatus) {
        if (statusFilter === 'EM_BRANCO' || statusFilter === '' || statusFilter === 'SEM ATUALIZACAO' || statusFilter === 'SEM ATUALIZAÇÃO') {
          matchStatus = !s || s === 'EM BRANCO' || s === 'SEM ATUALIZACAO' || s === 'SEM ATUALIZAÇÃO' || s === '-';
        } else if (statusFilter === 'APROVADO') {
          matchStatus = s === 'APROVADO' || s.includes('APROV') || s.includes('AUTORIZ');
        } else if (statusFilter === 'CANCELED') {
          matchStatus = s === 'CANCELED' || s.includes('CANC') || s.includes('ANUL');
        } else if (statusFilter === 'M.PEDENTE') {
          matchStatus = s === 'M.PEDENTE' || s === 'M.PENDENTE' || s.includes('PEND') || s.includes('PEDEN') || s.includes('ESPERA') || s.includes('WAITING');
        } else if (statusFilter === 'RECEIVED') {
          matchStatus = s === 'RECEIVED' || s.includes('RECEB') || s.includes('CONCLU') || s.includes('ENTREG');
        } else if (statusFilter === 'SER.PROV') {
          matchStatus = s === 'SER.PROV' || s.includes('SER') || s.includes('PROV');
        } else if (statusFilter === 'STANDBY') {
          matchStatus = s === 'STANDBY' || s.includes('STAND');
        } else {
          matchStatus = s === statusFilter.toUpperCase().trim() || s.includes(statusFilter.toUpperCase().trim());
        }
      }

      const matchCategory =
        categoryFilter === 'TODAS' ||
        String(item['CATEGORIA'] || '').trim().toUpperCase() === categoryFilter.toUpperCase();

      const matchClassRda =
        classRdaFilter === 'TODAS' ||
        String(item['CLASS RDA'] || (item as any)['CLASS'] || '').trim().toUpperCase() === classRdaFilter.toUpperCase();

      const matchTypeOfEquipment =
        typeOfEquipmentFilter === 'TODOS' ||
        String(item['TYPE OF EQUIPMENT'] || (item as any)['EQUIPAMENTO'] || '').trim().toUpperCase() === typeOfEquipmentFilter.toUpperCase();

      const matchPurchaseSite =
        purchaseSiteFilter === 'TODOS' ||
        String(item['PURCHASE SITE'] || (item as any)['LOCAL DE COMPRA'] || '').trim().toUpperCase() === purchaseSiteFilter.toUpperCase();

      const matchAuthor =
        !isAdmin ||
        authorFilter === 'TODOS' ||
        (authorFilter === '__LEGACY__'
          ? Boolean(authorInfo?.isLegacy)
          : authorInfo?.name === authorFilter);

      // 0. Filtro forçado no estado do objeto filteredDatabase garantindo que apenas RDAs do activeWarehouseContext sejam renderizadas
      if (activeWarehouseContext && activeWarehouseContext !== 'ALL') {
        const itemWh = (item as any).warehouse_id || determineRecordWarehouse(item, 'PEMBA');
        if (itemWh !== activeWarehouseContext) {
          return false;
        }
      }

      return (
        matchSearch &&
        matchStatus &&
        matchCategory &&
        matchClassRda &&
        matchTypeOfEquipment &&
        matchPurchaseSite &&
        matchAuthor
      );
    });

    // Ordenação estrita em sequência de acordo com os Nºs da RDA com lookup em cache O(1)
    return list.sort((a, b) => {
      const keyA = String(a['Nº RDA'] || '').trim();
      const keyB = String(b['Nº RDA'] || '').trim();
      const seqA = rdaSeqMap.get(keyA) || { numberVal: 0, raw: '' };
      const seqB = rdaSeqMap.get(keyB) || { numberVal: 0, raw: '' };

      if (seqA.numberVal !== 0 && seqB.numberVal !== 0 && seqA.numberVal !== seqB.numberVal) {
        return sortDirection === 'asc'
          ? seqA.numberVal - seqB.numberVal
          : seqB.numberVal - seqA.numberVal;
      }

      // Desempate natural alfanumérico
      const alphaCmp = keyA.localeCompare(keyB, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (alphaCmp !== 0) {
        return sortDirection === 'asc' ? alphaCmp : -alphaCmp;
      }

      // Desempate pela posição original da linha
      const rowA = a._rowNumber || 0;
      const rowB = b._rowNumber || 0;
      return sortDirection === 'asc' ? rowA - rowB : rowB - rowA;
    });
  }, [
    safeRdas,
    activeWarehouseContext,
    deferredSearchTerm,
    statusFilter,
    categoryFilter,
    classRdaFilter,
    typeOfEquipmentFilter,
    purchaseSiteFilter,
    authorFilter,
    usersDirectory,
    isAdmin,
    sortDirection,
    rdaSeqMap,
  ]);

  // Contagem de processos RDA únicos (PB001, PB002...) visíveis na lista filtrada
  const uniqueFilteredCount = useMemo(() => {
    const set = new Set<string>();
    filtered.forEach((item) => {
      const rdaNo = String(item['Nº RDA'] || item['RDA Nº'] || item['RDA NR'] || item['RDA'] || '').trim().toUpperCase();
      if (
        rdaNo &&
        rdaNo !== '-' &&
        rdaNo !== '--' &&
        rdaNo !== 'N/A' &&
        rdaNo !== '0' &&
        rdaNo !== 'NULL' &&
        rdaNo !== 'UNDEFINED'
      ) {
        set.add(rdaNo);
      }
    });
    return set.size;
  }, [filtered]);

  // Total de páginas e subconjunto paginado para renderização instantânea (elimina o travamento de 2.600 linhas no DOM)
  const totalPages = useMemo(() => {
    if (pageSize >= 999999) return 1;
    return Math.max(1, Math.ceil(filtered.length / pageSize));
  }, [filtered.length, pageSize]);

  // Redefinir para página válida se a contagem diminuir
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  // Redefinir para a página 1 ao alterar filtros, pesquisa ou tamanho de página
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    statusFilter,
    categoryFilter,
    classRdaFilter,
    typeOfEquipmentFilter,
    purchaseSiteFilter,
    authorFilter,
    sortDirection,
    pageSize,
  ]);

  const changePage = (newPage: number) => {
    const target = Math.max(1, Math.min(newPage, totalPages));
    setCurrentPage(target);
    if (tableContainerRef.current) {
      tableContainerRef.current.scrollTop = 0;
    }
  };

  const paginatedList = useMemo(() => {
    if (pageSize >= 999999) return filtered;
    const startIndex = (currentPage - 1) * pageSize;
    return filtered.slice(startIndex, startIndex + pageSize);
  }, [filtered, currentPage, pageSize]);

  const getStatusBadge = (status?: string, onClick?: () => void) => {
    const raw = String(status || '').trim();
    const isBlank = !raw || raw.toUpperCase() === 'EM BRANCO' || raw.toUpperCase() === 'SEM ATUALIZACAO' || raw.toUpperCase() === 'SEM ATUALIZAÇÃO' || raw === '-';

    if (isBlank) {
      if (onClick) {
        return (
          <span
            onClick={onClick}
            className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-blue-600 hover:bg-blue-50 border border-dashed border-slate-300 hover:border-blue-400 transition cursor-pointer font-mono font-medium"
            title={t('ops.blankStatusTooltip')}
          >
            -
          </span>
        );
      }
      return <span className="text-slate-300 font-mono text-[11px] font-normal">-</span>;
    }

    const displayStatus = raw;
    const s = displayStatus.toUpperCase();

    let colorClasses = 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
    let Icon = Clock3;
    let iconColor = 'text-slate-500';

    if (
      s.includes('RECEB') ||
      s.includes('RECEIVED') ||
      s.includes('CONCLU') ||
      s.includes('ENTREG') ||
      s.includes('FINALIZ')
    ) {
      colorClasses = 'bg-emerald-100 text-emerald-800 border-emerald-200';
      Icon = CheckCircle2;
      iconColor = 'text-emerald-600';
    } else if (
      s.includes('CANC') ||
      s.includes('ANUL') ||
      s.includes('RECUS') ||
      s.includes('REJEIT')
    ) {
      colorClasses = 'bg-rose-100 text-rose-800 border-rose-200';
      Icon = XCircle;
      iconColor = 'text-rose-600';
    } else if (
      s.includes('STANDBY') ||
      s.includes('STAND-BY') ||
      s.includes('STAND BY') ||
      s.includes('SUSPENS')
    ) {
      colorClasses = 'bg-purple-100 text-purple-900 border-purple-200';
      Icon = Clock;
      iconColor = 'text-purple-600';
    } else if (
      s.includes('SER.PROV') ||
      s.includes('SER PROV') ||
      s.includes('PROV') ||
      s.includes('COTAC') ||
      s.includes('COTAÇÃO') ||
      s.includes('ESPERA') ||
      s.includes('AGUARD') ||
      s.includes('TRANSIT') ||
      s.includes('TRÂNSIT') ||
      s.includes('ANDAMENTO')
    ) {
      colorClasses = 'bg-amber-100 text-amber-900 border-amber-200';
      Icon = Clock;
      iconColor = 'text-amber-600';
    } else if (s.includes('APROV') || s.includes('AUTORIZ') || s.includes('CONFIRM')) {
      colorClasses = 'bg-indigo-100 text-indigo-900 border-indigo-200';
      Icon = CheckCircle2;
      iconColor = 'text-indigo-600';
    } else if (
      s.includes('PEND') ||
      s.includes('M.PEND') ||
      s.includes('M.PEDENTE') ||
      s.includes('PEDENTE') ||
      s.includes('WAITING')
    ) {
      colorClasses = 'bg-blue-100 text-blue-900 border-blue-200';
      Icon = AlertCircle;
      iconColor = 'text-blue-600';
    }

    const isReceivedOrClosed =
      s.includes('RECEB') ||
      s.includes('RECEIVED') ||
      s.includes('CLOSED') ||
      s.includes('CONCLU') ||
      s.includes('ENTREG') ||
      s.includes('FINALIZ') ||
      s.includes('STANDBY') ||
      s.includes('CANC');

    return (
      <span
        onClick={onClick}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold border shrink-0 shadow-2xs ${colorClasses} ${
          onClick ? 'cursor-pointer hover:opacity-80 transition' : ''
        }`}
        title={`Status: ${displayStatus}${isReceivedOrClosed ? ' (RDA Bloqueada)' : ''}${onClick ? ' (Clique para alterar)' : ''}`}
      >
        <Icon className={`w-3 h-3 shrink-0 ${iconColor}`} />
        <span className="truncate max-w-[140px] uppercase font-bold tracking-tight">{displayStatus}</span>
        {isReceivedOrClosed && (
          <Lock className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0 ml-0.5" />
        )}
      </span>
    );
  };

  // Função para marcar / atualizar o status de uma RDA
  const handleSetStatus = async (rdaNumber: string, newStatus: string) => {
    if (!rdaNumber || newStatus === undefined) return;
    const cleanStatus = newStatus === 'EM_BRANCO' ? '' : newStatus;

    // Se a RDA atual já estiver em RECEIVED ou SER.PROV, bloqueia alteração de status
    const currentRecord = safeRdas.find(
      (r) => String(r['Nº RDA'] || '').trim().toUpperCase() === rdaNumber.trim().toUpperCase()
    );
    if (currentRecord && isRdaStatusLocked(currentRecord['STATUS'])) {
      setStatusFeedback({
        type: 'error',
        message: `A RDA ${rdaNumber} encontra-se com o status "${currentRecord['STATUS']}" (Bloqueada) e está protegida contra alterações.`,
      });
      setTimeout(() => setStatusFeedback(null), 4000);
      return;
    }

    const upper = cleanStatus.toUpperCase();
    if (isStorekeeper && (upper.includes('CANC'))) {
      setStatusFeedback({
        type: 'error',
        message: t('ops.onlyAdminSupCancelTooltip'),
      });
      setTimeout(() => setStatusFeedback(null), 4000);
      return;
    }
    setIsUpdatingStatus(true);
    setStatusFeedback(null);

    try {
      const res = onUpdateStatus
        ? await onUpdateStatus(rdaNumber, cleanStatus)
        : await sheetsService.updateRDAStatus(rdaNumber, cleanStatus);

      if (res.success) {
        const displayLabel = cleanStatus ? `"${cleanStatus}"` : '"(Sem Atualização / Em Branco)"';
        setStatusFeedback({
          type: 'success',
          message: `Status da RDA ${rdaNumber} atualizado para ${displayLabel} com sucesso!`,
        });
        if (selectedRda && (selectedRda['Nº RDA'] === rdaNumber || String(selectedRda['Nº RDA']).toUpperCase() === String(rdaNumber).toUpperCase())) {
          setSelectedRda({
            ...selectedRda,
            STATUS: cleanStatus,
            ...(cleanStatus.toUpperCase().includes('REC') && !selectedRda['RECEPTION DATE']
              ? { 'RECEPTION DATE': getTodayDateDDMMYYYY() }
              : {}),
          });
        }
      } else {
        setStatusFeedback({
          type: 'error',
          message: res.error || t('ops.errUpdateStatus'),
        });
      }
    } catch (err: any) {
      setStatusFeedback({
        type: 'error',
        message: err.message || t('ops.errChangeStatus'),
      });
    } finally {
      setIsUpdatingStatus(false);
      setInlineEditingRda(null);
      setTimeout(() => setStatusFeedback(null), 4000);
    }
  };

  // Ajuste de Quantidade Recebida
  const handleAdjustReceivedQty = async (
    rdaNumber: string,
    newQty: number,
    options?: { newStatus?: string; receptionDate?: string }
  ) => {
    if (!rdaNumber) return;

    // Se a RDA atual já estiver em RECEIVED ou SER.PROV, bloqueia ajuste de quantidade
    const currentRecord = safeRdas.find(
      (r) => String(r['Nº RDA'] || '').trim().toUpperCase() === rdaNumber.trim().toUpperCase()
    );
    if (currentRecord && isRdaStatusLocked(currentRecord['STATUS'])) {
      setQtyFeedback({
        type: 'error',
        message: `A RDA ${rdaNumber} encontra-se com o status "${currentRecord['STATUS']}" (Bloqueada) e não permite alteração de quantidade.`,
      });
      setTimeout(() => setQtyFeedback(null), 4000);
      return;
    }

    setIsUpdatingQty(true);
    setQtyFeedback(null);

    try {
      const res = onUpdateReceivedQty
        ? await onUpdateReceivedQty(rdaNumber, newQty, options)
        : await sheetsService.updateRDAReceivedQty(rdaNumber, newQty, options);

      if (res.success) {
        setQtyFeedback({
          type: 'success',
          message: `Quantidade recebida da RDA ${rdaNumber} ajustada para ${newQty}!`,
        });
        if (
          selectedRda &&
          String(selectedRda['Nº RDA']).trim().toUpperCase() === String(rdaNumber).trim().toUpperCase()
        ) {
          const req = Number(selectedRda['QTD REQUESTED']) || 0;
          const pend = Math.max(0, req - newQty);
          let nextStatus = options?.newStatus || selectedRda['STATUS'];
          if (!options?.newStatus) {
            if (req > 0 && newQty >= req) nextStatus = 'RECEIVED';
            else if (newQty === 0 && String(nextStatus).toUpperCase().includes('REC')) nextStatus = 'M.PEDENTE';
          }
          setSelectedRda({
            ...selectedRda,
            'QTD RECEIVED': newQty,
            'QTD PENDING': pend,
            'STATUS': nextStatus,
            'RECEPTION DATE': options?.receptionDate
              ? formatToDDMMYYYY(options.receptionDate)
              : (selectedRda['RECEPTION DATE'] ? formatToDDMMYYYY(selectedRda['RECEPTION DATE']) : getTodayDateDDMMYYYY()),
          });
        }
        setInlineEditingQtyRda(null);
      } else {
        setQtyFeedback({
          type: 'error',
          message: res.error || t('ops.errUpdateReceivedQty'),
        });
      }
    } catch (err: any) {
      setQtyFeedback({
        type: 'error',
        message: err.message || t('ops.errUnexpectedAdjustQty'),
      });
    } finally {
      setIsUpdatingQty(false);
      setTimeout(() => setQtyFeedback(null), 4000);
    }
  };

  const handleExportFilteredToExcel = () => {
    if (isReadOnly || filtered.length === 0) return;
    const cleanData = filtered.map((r) => {
      const qReq = Number(r['QTD REQUESTED'] || (r as any)['QTD\n REQUESTED'] || (r as any)['QTD SOLICITADA'] || (r as any)['QTD'] || 1) || 1;
      const qRec = Number(r['QTD RECEIVED'] || (r as any)['QTD\n RECEIVED'] || (r as any)['QTD RECEBIDA'] || 0) || 0;
      const qPend = Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE']) !== undefined && !isNaN(Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE']))
        ? Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE'])
        : Math.max(0, qReq - qRec);

      const uMzn = Number(r['UNIT PRICE MZN'] || (r as any)['UNIT\n PRICE MZN'] || (r as any)['PREÇO UN MZN'] || 0) || 0;
      const totMzn = Number(r['TOTAL PRICE MZN'] || (r as any)['TOTAL\n PRICE MZN'] || (qReq * uMzn) || 0) || 0;
      const uEur = Number(r['UNIT PRICE EUR'] || (r as any)['UNIT\n PRICE EUR'] || (r as any)['PREÇO UN EUR'] || 0) || 0;
      const totEur = Number(r['TOTAL PRICE EUR'] || (r as any)['TOTAL\n PRICE EUR'] || (qReq * uEur) || 0) || 0;
      const author = extractRecordAuthor(r as any, usersDirectory);

      return {
        'CLASS RDA': String(r['CLASS RDA'] || (r as any)['CLASS \n RDA'] || (r as any)['CLASS'] || 'CON').trim(),
        'TYPE OF EQUIPMENT': String(r['TYPE OF EQUIPMENT'] || (r as any)['TYPE OF \n EQUIPMENT'] || (r as any)['TYPE OF \nEQUIPMENT'] || (r as any)['EQUIPAMENTO'] || 'NÃO CLASSIFICADO').trim(),
        'CATEGORIA': String(r['CATEGORIA'] || (r as any)['CATEGORY'] || 'CONSUMABLES & GENERAL PARTS').trim(),
        'PURCHASE SITE': String(r['PURCHASE SITE'] || (r as any)['PURCHASE\n SITE'] || (r as any)['LOCAL DE COMPRA'] || 'PEMBA').trim(),
        'STATUS': String(r['STATUS'] || (r as any)['ESTADO'] || 'M.PEDENTE').trim(),
        'Nº RDA': String(r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA NR'] || (r as any)['RDA'] || (r as any)['NR RDA'] || '').trim(),
        'RDA DATE': formatRdaDateOfficial(r['RDA DATE'] || (r as any)['RDA \n DATE'] || (r as any)['DATA RDA']),
        'REQUESTOR': String(r['REQUESTOR'] || (r as any)['REQUISITANTE'] || '').trim(),
        'PROJECT': String(r['PROJECT'] || (r as any)['PROJETO'] || '8900').trim(),
        'FLEET Nº': String(r['FLEET Nº'] || (r as any)['FLEET'] || (r as any)['FROTA'] || '').trim(),
        'ASSET Nº': String(r['ASSET Nº'] || (r as any)['ASSET'] || (r as any)['PATRIMÓNIO'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || (r as any)['DESCRICAO'] || (r as any)['SHORT TEXT'] || (r as any)['MATERIAL'] || '').trim(),
        'BRAND': String(r['BRAND'] || (r as any)['MARCA'] || '').trim(),
        'N.S PART NUMBER': String(r['N.S PART NUMBER'] || (r as any)['N.S \n PART NUMBER'] || (r as any)['PART NUMBER'] || (r as any)['P/N'] || '').trim(),
        'SUPPLIER NAME': String(r['SUPPLIER NAME'] || (r as any)['SUPPLIER \n NAME'] || (r as any)['FORNECEDOR'] || '').trim(),
        'QTD REQUESTED': qReq,
        'QTD RECEIVED': qRec,
        'QTD PENDING': qPend,
        'UN. M': String(r['UN. M'] || (r as any)['UN\nM'] || (r as any)['UN'] || 'UN').trim(),
        ...(!isStorekeeper ? {
          'UNIT PRICE MZN': uMzn,
          'TOTAL PRICE MZN': totMzn,
          'UNIT PRICE EUR': uEur,
          'TOTAL PRICE EUR': totEur,
        } : {}),
        'PO Nº': String(r['PO Nº'] || (r as any)['PO \n Nº'] || (r as any)['PO'] || (r as any)['Nº PO'] || '').trim(),
        'PO DATE': r['PO DATE'] || (r as any)['PO \n DATE'] || (r as any)['DATA PO'] ? formatRdaDateOfficial(r['PO DATE'] || (r as any)['PO \n DATE'] || (r as any)['DATA PO'], true) : '',
        'DAYS OF WAITING PO': Number(r['DAYS OF WAITING PO'] || (r as any)['DAYS OF \nWAITING PO'] || 0) || 0,
        'RECEPTION DATE': r['RECEPTION DATE'] || (r as any)['DATA RECEPÇÃO'] ? formatRdaDateOfficial(r['RECEPTION DATE'] || (r as any)['DATA RECEPÇÃO'], true) : '',
        'DAYS OF WAITING RECEIVED': Number(r['DAYS OF WAITING RECEIVED'] || (r as any)['DAYS OF \nWAITING RECEIVED'] || 0) || 0,
        'OBSERVATIONS': String(r['OBSERVATIONS'] || (r as any)['OBSERVAÇÕES'] || '').trim(),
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
    XLSX.utils.book_append_sheet(wb, ws, 'RDA');
    XLSX.writeFile(wb, `RDAS_EXPORT_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportFilteredToPDF = () => {
    if (isReadOnly || filtered.length === 0) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    doc.setFontSize(13);
    doc.text('RENCO PEMBA — Registo de Requisições (RDA)', 14, 14);
    doc.setFontSize(8.5);
    doc.setTextColor(100, 110, 125);
    doc.text(`Exportado em: ${formatMaputoDateTime(new Date())} | Registos: ${filtered.length}`, 14, 20);

    const head = isAdmin
      ? [['Nº RDA', 'Data', 'Descrição', 'Qtd', 'Status', 'Requisitante', 'Registado por', 'Registado em']]
      : [['Nº RDA', 'Data', 'Descrição', 'Qtd', 'Status', 'Requisitante']];
    const body = filtered.map((r) => {
      const baseRow = [
        String(r['Nº RDA'] || '--'),
        formatDateOnly(r['RDA DATE']),
        String(r['DESCRIPTION / SHORT TEXT'] || '').slice(0, 44),
        `${Number(r['QTD REQUESTED']) || 0} ${r['UN. M'] || 'UN'}`,
        String(r['STATUS'] || 'PENDENTE'),
        String(r['REQUESTOR'] || '--'),
      ];
      if (!isAdmin) return baseRow;
      const author = extractRecordAuthor(r as any, usersDirectory);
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
        headStyles: { fillColor: [30, 58, 138], textColor: [255, 255, 255], fontStyle: 'bold' },
      });
    }
    doc.save(`RDAS_EXPORT_${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  const handleExportSelectedRdaToExcel = async (rda: RDARecord) => {
    const rdaNo = String(rda['Nº RDA'] || 'RDA').trim().toUpperCase();
    const relatedItems = safeRdas.filter(
      (r) => String(r['Nº RDA'] || '').trim().toUpperCase() === rdaNo
    );
    const itemsToExport = relatedItems.length > 0 ? relatedItems : [rda];

    const payload: RDAExportData = {
      rdaNumber: rdaNo,
      date: String(rda['RDA DATE'] || '').slice(0, 10),
      requestor: rda['REQUESTOR'] || '',
      project: rda['PROJECT'] || '8900',
      supplierName: rda['SUPPLIER NAME'] || (rda as any)['FORNECEDOR'] || '',
      purchaseSite: rda['PURCHASE SITE'] || (rda as any)['LOCAL DE COMPRA'] || 'PEMBA',
      status: rda['STATUS'] || 'PENDENTE',
      poNo: rda['PO Nº'] ? String(rda['PO Nº']) : '',
      poDate: rda['PO DATE'] ? String(rda['PO DATE']).slice(0, 10) : '',
      assetNo: rda['ASSET Nº'] || rda['FLEET Nº'] || '',
      location: rda['LOCATION'] || 'ARMAZÉM PEMBA',
      observations: rda['OBSERVATIONS'] || '',
      items: itemsToExport.map((it) => ({
        description: it['DESCRIPTION / SHORT TEXT'] || '',
        partNumber: it['N.S PART NUMBER'] || (it as any)['N.S \n PART NUMBER'] || '',
        brand: it['BRAND'] || '',
        category: it['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
        fleetNo: it['FLEET Nº'] || '',
        quantity: Number(it['QTD REQUESTED']) || 1,
        unit: it['UN. M'] || 'UN',
        unitPriceMzn: Number(it['UNIT PRICE MZN']) || 0,
        totalPriceMzn: Number(it['TOTAL PRICE MZN']) || 0,
        unitPriceEur: Number(it['UNIT PRICE EUR']) || 0,
        totalPriceEur: Number(it['TOTAL PRICE EUR']) || 0,
        observations: it['OBSERVATIONS'] || '',
      })),
    };

    await generateAndDownloadRDAExcel(payload);
  };

  return (
    <div className="space-y-4">
      {/* Toast de Feedback ao alterar Status */}
      {statusFeedback && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-xs font-bold border animate-in slide-in-from-bottom-5 duration-200 ${
            statusFeedback.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          {statusFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-200 shrink-0" />
          )}
          <span>{statusFeedback.message}</span>
          <button
            type="button"
            onClick={() => setStatusFeedback(null)}
            className="ml-2 hover:opacity-75 text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Toast de Feedback ao ajustar Quantidade Recebida */}
      {qtyFeedback && (
        <div
          className={`fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-xl text-xs font-bold border animate-in slide-in-from-bottom-5 duration-200 ${
            qtyFeedback.type === 'success'
              ? 'bg-emerald-700 text-white border-emerald-600'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          {qtyFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-200 shrink-0" />
          )}
          <span>{qtyFeedback.message}</span>
          <button
            type="button"
            onClick={() => setQtyFeedback(null)}
            className="ml-2 hover:opacity-75 text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Container da Tabela RDA - Começando diretamente na Navegação Acessível da Tabela */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {safeRdas.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto border border-blue-100 shadow-xs">
              <Database className="w-7 h-7" />
            </div>
            <h4 className="text-base font-bold text-slate-800">
              {t('ops.rdaTabNotLoaded')}</h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              {t('ops.syncOrImportRdaHint')}<span className="font-mono text-slate-700">GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900.xlsx</span>).
            </p>
            {userRole === 'ADMIN' ? (
              <div className="flex items-center justify-center gap-3 pt-2">
                {onOpenImportExcel && (
                  <button
                    type="button"
                    onClick={onOpenImportExcel}
                    className="px-4 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition cursor-pointer flex items-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    <span>{t('ops.importExcelFile')}</span>
                  </button>
                )}
                {onSync && (
                  <button
                    type="button"
                    onClick={onSync}
                    className="px-4 py-2.5 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer flex items-center gap-2"
                  >
                    <RefreshCw className="w-4 h-4" />
                    <span>{t('ops.syncSheets')}</span>
                  </button>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400 font-medium pt-2">
                {t('ops.managerRestrictedWarning')}</p>
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 space-y-2">
            <Filter className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="font-semibold text-slate-700">{t('ops.noRdaMatchingFilters')}</p>
            <p className="text-slate-400">{t('ops.tryAdjustSearchFilters')}</p>
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('TODOS');
                setCategoryFilter('TODAS');
              }}
              className="text-xs text-blue-600 hover:underline font-bold mt-1 cursor-pointer"
            >
              {t('ops.clearFilters')}</button>
          </div>
        ) : (
          <div className="flex flex-col">
            {/* Barra de Navegação Acessível com Pesquisa, Zoom e Ações Integradas */}
            <div className="bg-slate-900 text-white px-4 py-3 rounded-t-2xl flex flex-wrap items-center justify-between gap-3 select-none border-b border-slate-800">
              {/* Lado Esquerdo: Identificador + Contagem de Artigos + Paginação Rápida */}
              <div className="flex items-center gap-2.5 flex-wrap">
                <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 text-blue-400 flex items-center justify-center shrink-0">
                  <MoveHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold tracking-tight text-white">
                      {t('ops.accessibleRdaNav')}</span>
                    <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded-full font-mono font-semibold border border-blue-500/30">
                      {filtered.length} {t('ops.itemsDot')} {uniqueFilteredCount} RDAs {totalPages > 1 ? `(Pág. ${currentPage}/${totalPages})` : ''}
                    </span>
                    {activeWarehouseContext && (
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
                          : t('b5.mzAllLabel')}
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

              {/* Lado Direito: Zoom + Pesquisa + Filtro de Status + Ordenação + Ações Rápidas */}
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
                <div className="relative min-w-[200px] sm:min-w-[240px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t('ops.searchRdaMatPlaceholder')}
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

                {/* Segmentação: Status */}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer"
                  title={t('ops.slicerRdaStatus')}
                >
                  <option value="TODOS">{t('ops.statusAllOpt')}</option>
                  {PROGRAMMED_STATUS_OPTIONS.map((st) => (
                    <option key={`slicer-status-${st || 'blank'}`} value={st === '' ? 'EM_BRANCO' : st}>
                      {st ? `Status: ${st}` : t('ops.statusBlankOpt')}
                    </option>
                  ))}
                </select>

                {/* Segmentação: Class RDA */}
                <select
                  value={classRdaFilter}
                  onChange={(e) => setClassRdaFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-lg border border-slate-700 focus:border-amber-500 outline-none font-semibold cursor-pointer"
                  title={t('ops.slicerClassRda')}
                >
                  <option value="TODAS">{t('ops.classRdaAll')}</option>
                  {PROGRAMMED_CLASS_RDA_OPTIONS.map((c) => (
                    <option key={`slicer-class-${c}`} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                {/* Segmentação: Type of Equipment */}
                <select
                  value={typeOfEquipmentFilter}
                  onChange={(e) => setTypeOfEquipmentFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-sky-300 rounded-lg border border-slate-700 focus:border-sky-500 outline-none font-medium cursor-pointer max-w-[140px] truncate"
                  title={t('ops.slicerEquipType')}
                >
                  <option value="TODOS">{t('ops.equipTypeAll')}</option>
                  {PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS.map((eq) => (
                    <option key={`slicer-eq-${eq}`} value={eq}>
                      {eq}
                    </option>
                  ))}
                </select>

                {/* Segmentação: Purchase Site */}
                <select
                  value={purchaseSiteFilter}
                  onChange={(e) => setPurchaseSiteFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded-lg border border-slate-700 focus:border-emerald-500 outline-none font-medium cursor-pointer"
                  title={t('ops.slicerPurchaseSite')}
                >
                  <option value="TODOS">{t('ops.purchaseSiteAll')}</option>
                  {PROGRAMMED_PURCHASE_SITE_OPTIONS.map((ps) => (
                    <option key={`slicer-ps-${ps}`} value={ps}>
                      {ps}
                    </option>
                  ))}
                </select>

                {/* Segmentação: Categoria */}
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer max-w-[130px] truncate"
                  title={t('ops.slicerCategory')}
                >
                  <option value="TODAS">{t('ops.categoryAll')}</option>
                  {PROGRAMMED_CATEGORY_OPTIONS.map((cat) => (
                    <option key={`slicer-cat-${cat}`} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                {/* Filtro por Registado por (exclusivo ADMIN) */}
                {isAdmin && (
                  <select
                    value={authorFilter}
                    onChange={(e) => setAuthorFilter(e.target.value)}
                    className="py-1.5 px-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg border border-slate-700 focus:border-blue-500 outline-none font-medium cursor-pointer max-w-[160px]"
                    title={t('ops.filterByAuthor')}
                  >
                    <option value="TODOS">{t('ops.recordedByAll')}</option>
                    {uniqueAuthors.map((authName) => (
                      <option key={`slicer-author-${authName}`} value={authName}>
                        {authName}
                      </option>
                    ))}
                    <option value="__LEGACY__">{t('ops.noAuthorLegacy')}</option>
                  </select>
                )}

                {/* Botão Adicionar / Completar Dados de RDA Existente */}
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      if (filtered.length > 0 && !selectedRda) {
                        setSelectedRda(filtered[0]);
                        setActiveModalTab('edit');
                      } else if (selectedRda) {
                        setActiveModalTab('edit');
                      }
                      setIsAddArticleModalOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black bg-blue-600 hover:bg-blue-500 text-white rounded-lg shadow-sm transition cursor-pointer"
                    title={t('ops.addMissingInfoExistingRda')}
                  >
                    <Edit3 className="w-3.5 h-3.5 text-blue-200" />
                    <span>{t('ops.completeAddToRda')}</span>
                  </button>
                )}

                {/* Botão Criar RDA com Excel Oficial */}
                {onNavigateToCreateRda && !isReadOnly && (
                  <button
                    type="button"
                    onClick={onNavigateToCreateRda}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black bg-linear-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-lg shadow-sm transition cursor-pointer"
                    title={t('ops.issueRdaDesc')}
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
                    <span>{t('ops.issueRdaExcel')}</span>
                  </button>
                )}

                {/* Alternar Sequência */}
                <button
                  type="button"
                  onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-blue-300 rounded-lg transition border border-slate-700 cursor-pointer"
                  title={t('ops.toggleRdaSeq')}
                >
                  <ListOrdered className="w-3.5 h-3.5 text-blue-400" />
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

                {/* Descarregar Ficheiro Principal Mestre Excel */}
                <a
                  href="/api/download-master-excel"
                  download
                  className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition border border-slate-700 cursor-pointer"
                  title={t('ops.downloadMasterExcelFull')}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden xl:inline">{t('ops.fileXlsx')}</span>
                </a>

                {/* Botão Sincronizar (se ADMIN) */}
                {userRole === 'ADMIN' && onSync && (
                  <button
                    type="button"
                    onClick={onSync}
                    disabled={isSyncing}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition shadow-xs disabled:opacity-60 cursor-pointer"
                    title={t('ops.syncWithSheets')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">{t('topbar.sync')}</span>
                  </button>
                )}

                {/* Botão Carregar Excel (se ADMIN) */}
                {userRole === 'ADMIN' && onOpenImportExcel && (
                  <button
                    type="button"
                    onClick={onOpenImportExcel}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg transition border border-slate-700 cursor-pointer"
                    title={t('ops.importExcelWithRda')}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">{t('ops.loadBtn')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Banner Informativo de Filtros Ativos (Avisador quando houver RDAs filtradas) */}
            {(statusFilter !== 'TODOS' || categoryFilter !== 'TODAS' || searchTerm) && (
              <div className="bg-amber-500/10 border-b border-amber-500/30 px-4 py-2 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2 animate-in fade-in duration-150">
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    <strong>{t('ops.activeFilterColon')}</strong> {t('common.showing')} <strong>{filtered.length.toLocaleString()}</strong> {t('common.of')} <strong>{safeRdas.length.toLocaleString()}</strong> {t('ops.rdaItemsFromFile')}{statusFilter !== 'TODOS' && <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-bold">Status: {statusFilter}</span>}
                    {categoryFilter !== 'TODAS' && <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-bold">{t('ops.categoryColon')} {categoryFilter}</span>}
                    {searchTerm && <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 font-bold">{t('ops.searchQuotePrefix')}{searchTerm}"</span>}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('TODOS');
                    setCategoryFilter('TODAS');
                    setSearchTerm('');
                  }}
                  className="px-2.5 py-1 text-[11px] font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition shadow-2xs shrink-0 cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('ops.showAllRdasParen')}{safeRdas.length.toLocaleString()})</span>
                </button>
              </div>
            )}

            {/* Container Principal da Tabela com Rolagem Vertical e Horizontal Acessível */}
            <div
              ref={tableContainerRef}
              className="max-h-[66vh] overflow-auto accessible-scrollbar relative bg-white"
            >
              {/* Cartões em Telemóvel */}
              <div className="md:hidden p-3 space-y-2.5 bg-slate-50">
                {paginatedList.map((item, idxM) => {
                  const author = extractRecordAuthor(item as any, usersDirectory);
                  return (
                    <div
                      key={`mob-rda-${item._id || item._rowNumber || 'row'}-${item['Nº RDA'] || 'rda'}-${item['N.S PART NUMBER'] || 'pn'}-${idxM}`}
                      onClick={() => setSelectedRda(item)}
                      className="bg-white border border-slate-200 rounded-xl p-3 shadow-2xs space-y-1.5 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[11px] font-black text-blue-700 font-mono">
                            {item['Nº RDA'] || `RDA-${idxM + 1}`}
                          </span>
                          <div className="font-bold text-xs text-slate-900 line-clamp-2">
                            {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                          </div>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200 font-mono font-bold text-[10.5px]">
                          {Number(item['QTD RECEIVED']) || 0}/{Number(item['QTD REQUESTED']) || 0} {item['UN. M'] || 'UN'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 font-mono">
                        <span>{String(item['RDA DATE'] || '').slice(0, 10) || '--'}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {item['STATUS'] || t('rda.badgePending')}
                        </span>
                        {item['PO Nº'] && <span>PO: {item['PO Nº']}</span>}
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
                className="hidden md:table w-full text-left border-collapse text-[11px] min-w-[1880px] transition-[zoom] duration-150"
                style={{ zoom: `${tableZoom}%` }}
              >
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[9px] select-none">
                    {/* Coluna Nº RDA com ação de ordenação sequencial - FIXA À ESQUERDA */}
                    <th
                      className="sticky left-0 top-0 z-30 bg-slate-100 py-2 px-2.5 whitespace-nowrap cursor-pointer hover:bg-blue-50 transition select-none border-r border-slate-200 shadow-xs group"
                      onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                      title={t('ops.clickToggleRdaOrder')}
                    >
                      <div className="flex items-center gap-1.5 text-blue-700 font-extrabold">
                        <ArrowUpDown className="w-3 h-3 text-blue-600 group-hover:scale-110 transition-transform" />
                        <span>{t('modal.nRDA')}</span>
                        <span className="text-[8.5px] px-1 py-0.5 rounded bg-blue-100 text-blue-800 font-black">
                          {sortDirection === 'asc' ? '1 → 99' : '99 → 1'}
                        </span>
                      </div>
                    </th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('ops.issueDate')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 min-w-[200px] shadow-xs">{t('rda.colDesc')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('table.partNumber')}</th>
                    
                    {/* Quantidades bem especificadas */}
                    <th className="sticky top-0 z-20 bg-blue-50/80 py-2 px-2.5 whitespace-nowrap text-center text-blue-900 border-x border-blue-200/60 shadow-xs">
                      {t('ops.qtyReqLabel')}</th>
                    <th className="sticky top-0 z-20 bg-emerald-50/90 py-2 px-2.5 whitespace-nowrap text-center text-emerald-950 border-r border-emerald-200/60 shadow-xs select-none">
                      <div className="flex items-center justify-center gap-1">
                        <span>{t('ops.qtyRecLabel')}</span>
                        <span className="text-[8.5px] font-semibold bg-emerald-100 text-emerald-800 px-1 py-0.5 rounded border border-emerald-300">
                          {t('ops.adjustable')}</span>
                      </div>
                    </th>
                    <th className="sticky top-0 z-20 bg-rose-50/80 py-2 px-2.5 whitespace-nowrap text-center text-rose-900 border-r border-rose-200/60 shadow-xs">
                      {t('ops.qtyPendLabel')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-center shadow-xs">{t('ops.progress')}</th>

                    {/* Coluna Status conforme a linha status da folha */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">
                      <div className="flex items-center gap-1">
                        <span>{t('rda.status')}</span>
                        <span className="text-[8.5px] font-normal text-slate-400 lowercase">{t('ops.sheetParen')}</span>
                      </div>
                    </th>

                    {/* Fornecedor & Local bem especificado */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 min-w-[180px] shadow-xs">{t('rda.colSupplierLocation')}</th>

                    {/* Valores bem especificados - Ocultos para Storekeeper */}
                    {!isStorekeeper && (
                      <>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[115px] shadow-xs">
                          {t('ops.totalValueMzn')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-right min-w-[105px] shadow-xs">
                          {t('ops.totalValueEur')}</th>
                      </>
                    )}

                    {/* Dias de Espera bem especificados */}
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-center min-w-[95px] shadow-xs">
                      {t('ops.daysWaitPo')}</th>
                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap text-center min-w-[95px] shadow-xs">
                      {t('ops.daysToReceipt')}</th>

                    <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap min-w-[120px] shadow-xs">{t('ops.orderPoNoDate')}</th>

                    {viewMode === 'full' && (
                      <>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('saidas.fleetEquipment')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('ops.requestorAndProject')}</th>
                        <th className="sticky top-0 z-20 bg-slate-50 py-2 px-2.5 whitespace-nowrap shadow-xs">{t('ops.receiptDate')}</th>
                      </>
                    )}
                    {isAdmin && (
                      <th className="sticky top-0 z-20 bg-indigo-50/80 py-2 px-2.5 whitespace-nowrap shadow-xs text-indigo-950 font-bold border-l border-indigo-100">
                        {t('ops.recordedBy')}</th>
                    )}
                    <th className="sticky top-0 right-0 z-30 bg-slate-100 py-2 px-2.5 text-center whitespace-nowrap border-l border-slate-200 shadow-xs">
                      {t('table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedList.map((item, indexInPage) => {
                    const idx = (pageSize >= 999999 ? 0 : (currentPage - 1) * pageSize) + indexInPage;
                    const req = Number(item['QTD REQUESTED']) || 0;
                    const rec = Number(item['QTD RECEIVED']) || 0;
                    const pend = Number(item['QTD PENDING']) || Math.max(0, req - rec);
                    const percentReceived = req > 0 ? Math.min(100, Math.round((rec / req) * 100)) : 0;

                    return (
                      <tr
                        key={`${item['Nº RDA'] || 'rda'}-${item['N.S PART NUMBER'] || 'pn'}-${indexInPage}-${idx}`}
                        onClick={() => setSelectedRda(item)}
                        className="hover:bg-blue-50/50 transition cursor-pointer group"
                      >
                        {/* Nº RDA - FIXA À ESQUERDA */}
                        <td className="sticky left-0 z-10 bg-white group-hover:bg-blue-50 py-1.5 px-2.5 font-bold text-blue-700 font-mono whitespace-nowrap border-r border-slate-200 shadow-xs">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded bg-slate-100 group-hover:bg-blue-100 text-slate-500 group-hover:text-blue-800 text-[9px] font-black flex items-center justify-center shrink-0 border border-slate-200"
                              title={`Posição na sequência: ${idx + 1}`}
                            >
                              {idx + 1}
                            </span>
                            <span className="group-hover:underline text-[11px] tracking-tight font-extrabold text-blue-800">
                              {item['Nº RDA'] || `RDA-${idx + 1}`}
                            </span>
                          </div>
                        </td>

                        {/* Data RDA */}
                        <td className="py-1.5 px-2.5 text-slate-600 text-[10.5px] whitespace-nowrap font-medium">
                          {String(item['RDA DATE'] || '').slice(0, 10) || '--'}
                        </td>

                        {/* Descrição */}
                        <td className="py-1.5 px-2.5 min-w-[200px]">
                          <div className="font-bold text-slate-900 text-[11px] line-clamp-1 max-w-xs" title={item['DESCRIPTION / SHORT TEXT']}>
                            {item['DESCRIPTION / SHORT TEXT'] || t('common.noDescription')}
                          </div>
                          {item['BRAND'] && (
                            <div className="text-[9.5px] text-slate-400 font-medium">
                              {t('ops.brandColon')} <span className="text-slate-600">{item['BRAND']}</span>
                            </div>
                          )}
                        </td>

                        {/* Part Number */}
                        <td className="py-1.5 px-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {item['N.S PART NUMBER'] ? (
                            <span className="bg-slate-100 px-1 py-0.5 rounded text-[10px] font-semibold text-slate-800">
                              {item['N.S PART NUMBER']}
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[10px]">--</span>
                          )}
                        </td>

                        {/* Quantidade Pedida */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-blue-50/20 border-x border-blue-100/60">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-mono font-bold bg-blue-50 text-blue-800 border border-blue-200 text-[11px]">
                            {req.toLocaleString()}
                            <span className="text-[8.5px] text-blue-600 uppercase ml-0.5">{item['UN. M'] || 'UN'}</span>
                          </span>
                        </td>

                        {/* Quantidade Recebida (Com Ajuste Rápido se não estiver bloqueada) */}
                        {(() => {
                          const isRowLocked = isRdaStatusLocked(item['STATUS'], req, rec);
                          return (
                            <td
                              className="py-1.5 px-2.5 text-center whitespace-nowrap bg-emerald-50/20 border-r border-emerald-100/60"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!isRowLocked ? (
                                inlineEditingQtyRda === item['Nº RDA'] ? (
                                  <div className="inline-flex items-center gap-1 bg-white p-1 rounded-xl border-2 border-emerald-500 shadow-lg animate-in zoom-in-95 duration-150">
                                    <button
                                      type="button"
                                      onClick={() => setInlineQtyValue((prev) => Math.max(0, Number(prev) - 1))}
                                      className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center text-xs transition cursor-pointer"
                                      title={t('ops.decrease1')}
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      max={req * 2 || 99999}
                                      value={inlineQtyValue}
                                      onChange={(e) => setInlineQtyValue(Math.max(0, Number(e.target.value) || 0))}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          handleAdjustReceivedQty(item['Nº RDA'], Number(inlineQtyValue));
                                        } else if (e.key === 'Escape') {
                                          setInlineEditingQtyRda(null);
                                        }
                                      }}
                                      autoFocus
                                      className="w-12 text-center font-mono font-black text-[11px] px-1 py-0.5 border border-slate-300 rounded-md focus:border-emerald-600 focus:outline-none bg-slate-50"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => setInlineQtyValue((prev) => Number(prev) + 1)}
                                      className="w-5 h-5 rounded bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center justify-center text-xs transition cursor-pointer"
                                      title={t('ops.increase1')}
                                    >
                                      +
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setInlineQtyValue(req)}
                                      className="px-1.5 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 text-[9px] font-extrabold transition cursor-pointer border border-blue-200"
                                      title={`Receber toda a quantidade solicitada (${req})`}
                                    >
                                      Tudo
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isUpdatingQty}
                                      onClick={() => handleAdjustReceivedQty(item['Nº RDA'], Number(inlineQtyValue))}
                                      className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer shadow-xs disabled:opacity-50"
                                      title={t('ops.saveReceivedQtyTooltip')}
                                    >
                                      {isUpdatingQty ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                      <span>{t('ops.savePt')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setInlineEditingQtyRda(null)}
                                      className="p-0.5 text-slate-400 hover:text-slate-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                      title={t('common.cancel')}
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-1 group/qty">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInlineEditingQtyRda(item['Nº RDA']);
                                        setInlineQtyValue(rec);
                                      }}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono font-extrabold border text-[11px] cursor-pointer hover:ring-2 hover:ring-emerald-400 hover:scale-105 transition shadow-2xs ${
                                        rec > 0
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                          : 'bg-slate-50 text-slate-400 border-slate-200'
                                      }`}
                                      title={t('ops.clickAdjustReceivedTooltip')}
                                    >
                                      <span>{rec.toLocaleString()}</span>
                                      <Edit3 className="w-2.5 h-2.5 text-emerald-600 opacity-60 group-hover/qty:opacity-100" />
                                    </button>
                                  </div>
                                )
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono font-extrabold border text-[11px] ${
                                      rec > 0
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                        : 'bg-slate-50 text-slate-400 border-slate-200'
                                    }`}
                                    title={`Quantidade final registada (Status: ${item['STATUS']}) - Edição desativada`}
                                  >
                                    <span>{rec.toLocaleString()}</span>
                                  </span>
                                </div>
                              )}
                            </td>
                          );
                        })()}

                        {/* Quantidade Pendente */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap bg-rose-50/20 border-r border-rose-100/60">
                          <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded font-mono font-bold border text-[11px] ${
                            pend > 0 ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-slate-50 text-slate-400 border-slate-200'
                          }`}>
                            {pend.toLocaleString()}
                          </span>
                        </td>

                        {/* Micro Progress Bar */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap">
                          <div className="inline-flex flex-col items-center">
                            <span className="text-[9.5px] font-mono font-bold text-slate-700">{percentReceived}%</span>
                            <div className="w-12 bg-slate-100 rounded-full h-1 mt-0.5 overflow-hidden border border-slate-200">
                              <div
                                className={`h-full transition-all ${
                                  percentReceived === 100 ? 'bg-emerald-500' : percentReceived > 0 ? 'bg-blue-500' : 'bg-slate-300'
                                }`}
                                style={{ width: `${percentReceived}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Status */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                          {(() => {
                            const isRowLocked = isRdaStatusLocked(item['STATUS'], req, rec);
                            return (
                              <div className="flex items-center gap-1">
                                {!isRowLocked ? (
                                  inlineEditingRda === item['Nº RDA'] ? (
                                    <div className="flex items-center gap-1">
                                      <select
                                        autoFocus
                                        defaultValue={String(item['STATUS'] || '')}
                                        onChange={(e) => {
                                          handleSetStatus(item['Nº RDA'], e.target.value);
                                        }}
                                        onBlur={() => setInlineEditingRda(null)}
                                        className="text-[10px] font-bold py-0.5 px-1.5 rounded border border-blue-400 bg-white text-slate-800 shadow-xs outline-none cursor-pointer uppercase"
                                      >
                                        {PROGRAMMED_STATUS_OPTIONS.map((st) => (
                                          <option key={`inline-status-${st || 'blank'}`} value={st}>
                                            {st ? st : t('ops.blankParen')}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => setInlineEditingRda(null)}
                                        className="p-0.5 text-slate-400 hover:text-slate-600 rounded"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1 group/status">
                                      {getStatusBadge(item['STATUS'], () => setInlineEditingRda(item['Nº RDA']))}
                                      <button
                                        type="button"
                                        onClick={() => setInlineEditingRda(item['Nº RDA'])}
                                        className="opacity-0 group-hover/status:opacity-100 p-0.5 text-slate-400 hover:text-blue-600 hover:bg-slate-100 rounded transition cursor-pointer"
                                        title={t('ops.markChangeRdaStatusTooltip')}
                                      >
                                        <Edit3 className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  )
                                ) : (
                                  <div className="inline-flex items-center gap-1">
                                    {getStatusBadge(item['STATUS'])}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>

                        {/* Fornecedor & Local */}
                        <td className="py-1.5 px-2.5 text-slate-800 min-w-[180px]">
                          <div className="flex items-center gap-1 font-bold text-slate-900 text-[11px]" title={item['SUPPLIER NAME'] || (item as any)['SUPPLIER \n NAME'] || ''}>
                            <Building2 className="w-3 h-3 text-blue-600 shrink-0" />
                            <span className="line-clamp-1">{item['SUPPLIER NAME'] || (item as any)['SUPPLIER \n NAME'] || '--'}</span>
                          </div>
                          {(item['PURCHASE SITE'] || (item as any)['PURCHASE\n SITE'] || (item as any)['LOCAL DE COMPRA']) && (
                            <div className="text-[9.5px] text-slate-500 font-medium pl-4">
                              {t('ops.locationColon')} <span className="font-semibold text-slate-700">{item['PURCHASE SITE'] || (item as any)['PURCHASE\n SITE'] || (item as any)['LOCAL DE COMPRA']}</span>
                            </div>
                          )}
                        </td>

                        {/* Valores Total MZN / EUR - Ocultos para Storekeeper */}
                        {!isStorekeeper && (
                          <>
                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap min-w-[115px]">
                              <div className="font-extrabold text-slate-900 text-[11px]">
                                {Number(item['TOTAL PRICE MZN']) > 0
                                  ? `${Number(item['TOTAL PRICE MZN']).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT`
                                  : '--'}
                              </div>
                              {Number(item['UNIT PRICE MZN']) > 0 && (
                                <div className="text-[9px] text-slate-400">
                                  Unit: {Number(item['UNIT PRICE MZN']).toLocaleString(undefined, { maximumFractionDigits: 2 })} MT
                                </div>
                              )}
                            </td>

                            <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap min-w-[105px]">
                              <div className="font-extrabold text-indigo-900 text-[11px]">
                                {Number(item['TOTAL PRICE EUR']) > 0
                                  ? `€ ${Number(item['TOTAL PRICE EUR']).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                  : '--'}
                              </div>
                              {Number(item['UNIT PRICE EUR']) > 0 && (
                                <div className="text-[9px] text-slate-400">
                                  Unit: € {Number(item['UNIT PRICE EUR']).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                </div>
                              )}
                            </td>
                          </>
                        )}

                        {/* Dias Espera PO */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-center min-w-[95px]">
                          {(() => {
                            const rawPoDays = item['DAYS OF WAITING PO'];
                            const hasExplicit = rawPoDays !== undefined && rawPoDays !== null && String(rawPoDays) !== '' && !isNaN(Number(rawPoDays));
                            const days = hasExplicit ? Number(rawPoDays) : (item['RDA DATE'] ? calculateDaysWaitingPo(item['RDA DATE'], item['PO DATE']) : null);
                            if (days === null) return <span className="text-slate-400 text-[9.5px]">--</span>;
                            const isClosed = Boolean(item['PO DATE']);
                            return (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border ${
                                  days > 30
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : days > 15
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}
                                title={
                                  isClosed
                                    ? `PO emitido em ${days} dias (a contar da emissão da RDA)`
                                    : `Contagem ativa: ${days} dias em espera de PO (a contar desde a emissão da RDA até hoje)`
                                }
                              >
                                {days} dias {isClosed ? '✓' : ''}
                              </span>
                            );
                          })()}
                        </td>

                        {/* Dias até Receção */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap text-center min-w-[95px]">
                          {(() => {
                            const rawRecDays = item['DAYS OF WAITING RECEIVED'];
                            const hasExplicit = rawRecDays !== undefined && rawRecDays !== null && String(rawRecDays) !== '' && !isNaN(Number(rawRecDays)) && Number(rawRecDays) > 0;
                            const days = hasExplicit ? Number(rawRecDays) : ((item['PO DATE'] || item['RDA DATE']) ? calculateDaysWaitingReception(item['PO DATE'], item['RECEPTION DATE'], item['RDA DATE']) : null);
                            if (days === null) return <span className="text-slate-400 text-[9.5px]">--</span>;
                            const isReceived = Boolean(item['RECEPTION DATE']) || String(item['STATUS'] || '').toUpperCase().includes('RECEB');
                            return (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-extrabold border ${
                                  isReceived
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : days > 30
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-blue-50 text-blue-800 border-blue-200'
                                }`}
                                title={
                                  isReceived
                                    ? (item['PO DATE'] ? `Receção confirmada em ${days} dias após introdução da PO` : `Receção confirmada em ${days} dias após emissão da RDA`)
                                    : `Contagem ativa: ${days} dias sem receção (a contar desde ${item['PO DATE'] ? 'o PO' : 'a emissão da RDA'} até hoje)`
                                }
                              >
                                {days} dias {isReceived ? '✓' : ''}
                              </span>
                            );
                          })()}
                        </td>

                        {/* PO Nº & PO Date */}
                        <td className="py-1.5 px-2.5 whitespace-nowrap min-w-[120px]">
                          {item['PO Nº'] ? (
                            <div>
                              <span className="font-mono font-bold text-slate-800 text-[10.5px]">{item['PO Nº']}</span>
                              {item['PO DATE'] && (
                                <div className="text-[9.5px] text-slate-400">
                                  {t('ops.dateColon')} {String(item['PO DATE']).slice(0, 10)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400 italic text-[10px]">{t('rdaTracking.noPo')}</span>
                          )}
                        </td>

                        {/* Extra Columns for FULL View */}
                        {viewMode === 'full' && (
                          <>
                            {/* Frota / Equipamento */}
                            <td className="py-1.5 px-2.5 text-slate-700 whitespace-nowrap">
                              <div className="font-bold text-slate-800 text-[10.5px]">
                                {item['FLEET Nº'] ? `Frota: ${item['FLEET Nº']}` : item['ASSET Nº'] ? `Asset: ${item['ASSET Nº']}` : '--'}
                              </div>
                              {item['MACHINE BRAND & MODEL'] && (
                                <div className="text-[9.5px] text-slate-400 max-w-[120px] truncate">
                                  {item['MACHINE BRAND & MODEL']}
                                </div>
                              )}
                            </td>

                            {/* Requisitante & Projeto */}
                            <td className="py-1.5 px-2.5 text-slate-600 text-[10.5px] whitespace-nowrap">
                              <div className="font-medium text-slate-800">{item['REQUESTOR'] || '--'}</div>
                              <div className="text-[9.5px] text-slate-400 font-mono">Proj: {item['PROJECT'] || '8900'}</div>
                            </td>

                            {/* Data Receção */}
                            <td className="py-1.5 px-2.5 text-slate-500 text-[10.5px] whitespace-nowrap">
                              {String(item['RECEPTION DATE'] || '').slice(0, 10) || '--'}
                            </td>
                          </>
                        )}

                        {/* Registado por (exclusivo ADMIN) */}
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

                        {/* Ações - FIXA À DIREITA */}
                        <td className="py-1.5 px-2.5 text-center whitespace-nowrap sticky right-0 z-10 bg-white group-hover:bg-blue-50 border-l border-slate-200 shadow-xs">
                          {(() => {
                            const isRowLocked = isRdaStatusLocked(item['STATUS'], req, rec);
                            return (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedRda(item);
                                    setActiveModalTab('edit');
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-md transition shadow-2xs cursor-pointer ${
                                    isRowLocked
                                      ? 'text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700'
                                      : 'text-white bg-blue-600 hover:bg-blue-500'
                                  }`}
                                  title={
                                    isRowLocked
                                      ? `RDA Bloqueada (${item['STATUS']}) - Clique para visualizar os detalhes completos`
                                      : t('ops.editAllRdaTooltip')
                                  }
                                >
                                  {isRowLocked ? (
                                    <Lock className="w-3 h-3 text-amber-400" />
                                  ) : (
                                    <Edit3 className="w-3 h-3 text-blue-100" />
                                  )}
                                  <span>{isRowLocked ? t('ops.viewLocked') : t('ops.editComplete')}</span>
                                </button>
                                {!isRowLocked && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setInlineEditingQtyRda(item['Nº RDA']);
                                      setInlineQtyValue(rec);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md transition border border-emerald-200 cursor-pointer shadow-2xs"
                                    title={t('ops.adjustReceivedQtyTooltip')}
                                  >
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    <span>{t('table.quantity')}</span>
                                  </button>
                                )}
                                {!isReadOnly && onDeleteRDA && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenDeleteModal(item);
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[10.5px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-md transition border border-rose-200 cursor-pointer shadow-2xs"
                                    title={t('ops.deleteThisItemRda')}
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-600" />
                                    <span>{t('common.delete')}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Barra de Paginação de Alta Performance */}
            <div className="bg-slate-50 border-t border-slate-200 px-4 py-3 flex flex-col md:flex-row items-center justify-between gap-3 text-xs text-slate-600">
              {/* Contagem e Artigos por Página */}
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium text-slate-700">
                  {filtered.length === 0 ? (
                    t('ops.noRdaRecordFound')
                  ) : (
                    <>
                      {t('common.showing')} <strong>{(currentPage - 1) * (pageSize >= 999999 ? filtered.length : pageSize) + 1}</strong> a{' '}
                      <strong>{Math.min(currentPage * (pageSize >= 999999 ? filtered.length : pageSize), filtered.length)}</strong> {t('common.of')}{' '}
                      <strong>{filtered.length.toLocaleString()}</strong> {t('ops.itemsParen')}{uniqueFilteredCount} RDAs)
                    </>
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
                    <option value={50}>{t('ops.items50FastFluid')}</option>
                    <option value={100}>{t('ops.items100')}</option>
                    <option value={200}>{t('ops.items200')}</option>
                    <option value={999999}>{t('shell.allParen')}{filtered.length})</option>
                  </select>
                </div>

                <span className="text-slate-300 hidden sm:inline">|</span>
                <span className="text-slate-500 text-[11px] hidden sm:inline">
                  {t('ops.viewerZoomColon')} <strong className="font-mono text-blue-700">{tableZoom}%</strong>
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
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: FICHA COMPLETA COM TODOS OS DETALHES DA RDA DO FICHEIRO ORIGINAL */}
      {selectedRda && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 flex flex-col max-h-[92vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-4 border-b border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/40 text-blue-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-black font-mono tracking-tight text-white">
                      {selectedRda['Nº RDA'] || t('ops.rdaNoNumber')}
                    </span>
                    {getStatusBadge(selectedRda['STATUS'])}
                  </div>
                  <p className="text-xs text-slate-300 truncate mt-0.5">
                    {t('ops.fullTechSheetPemba')}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRda(null)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
                title={t('common.close')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Sub-Header: Abas de Navegação */}
            <div className="bg-slate-800 px-5 py-2 flex items-center justify-between gap-3 border-b border-slate-700 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setActiveModalTab('edit')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    activeModalTab === 'edit'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{t('ops.editCompleteInfo')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModalTab('articles')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    activeModalTab === 'articles'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-slate-700/60 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-blue-300" />
                  <span>{t('ops.itemsOfThisRdaParen')}{relatedRdaItems.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModalTab('add_article')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                    activeModalTab === 'add_article'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-emerald-950/60 text-emerald-300 hover:bg-emerald-900/80 border border-emerald-800/60'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('ops.addNewItemToRda')}</span>
                </button>
              </div>

              <div className="text-[11px] text-slate-400 font-mono hidden sm:block">
                RDA: <strong className="text-white font-bold">{selectedRda['Nº RDA'] || 'S/N'}</strong> • {relatedRdaItems.length} {t('ops.itemsOptPlural')}</div>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* ABA 1: EDITAR E COMPLETAR INFORMAÇÕES DA RDA */}
              {activeModalTab === 'edit' && (
                <div className="space-y-4">
                  <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-3.5 shadow-xl border border-slate-800">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Edit3 className="w-4 h-4 text-blue-400" />
                        <span className="text-xs font-black uppercase tracking-wider text-white">
                          {t('ops.rdaEditPanelTitle')}</span>
                      </div>
                      <span className="text-[10px] text-blue-300 font-mono font-bold bg-blue-950/80 px-2.5 py-0.5 rounded-full border border-blue-800">
                        {t('ops.autoDaysCalcOn')}</span>
                    </div>

                    {/* Feedback e Mensagens de Operação */}
                    {fullRdaFeedback && (
                      <div
                        className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
                          fullRdaFeedback.type === 'success'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        <span>{fullRdaFeedback.message}</span>
                      </div>
                    )}

                    {/* Alerta de RDA Bloqueada por Status RECEIVED ou CLOSED */}
                    {isSelectedRdaLocked && (
                      <div className="p-3.5 bg-amber-950/80 border-2 border-amber-500/70 rounded-xl text-amber-200 text-xs font-bold flex items-center justify-between gap-3 shadow-lg flex-wrap">
                        <div className="flex items-center gap-3">
                          <Lock className="w-5 h-5 text-amber-400 shrink-0" />
                          <div>
                            <div className="text-white text-xs font-black uppercase tracking-wider flex items-center gap-2">
                              <span>{t('ops.rdaLockedForEdit')}</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-500 text-black">
                                {selectedRda['STATUS']}
                              </span>
                            </div>
                            <p className="text-[11px] text-amber-300/90 font-normal mt-0.5">
                              {t('ops.rdaClosedAdminOnlyUnlock')}</p>
                          </div>
                        </div>

                        {userRole === 'ADMIN' && (
                          <button
                            type="button"
                            onClick={() => setIsAdminUnlocked(true)}
                            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-400 text-black font-black rounded-lg text-xs transition shadow-md flex items-center gap-1.5 cursor-pointer shrink-0"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            <span>{t('ops.unlockAsAdmin')}</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Alerta quando Administrador está a editar uma RDA desbloqueada */}
                    {userRole === 'ADMIN' && isAdminUnlocked && (
                      <div className="p-3 bg-blue-950/90 border-2 border-blue-500/70 rounded-xl text-blue-200 text-xs font-bold flex items-center justify-between gap-3 shadow-lg flex-wrap">
                        <div className="flex items-center gap-2.5">
                          <Unlock className="w-4 h-4 text-blue-400 shrink-0" />
                          <span>{t('ops.adminEditModeActive')}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsAdminUnlocked(false)}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg text-xs transition shadow-sm flex items-center gap-1 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{t('ops.relock')}</span>
                        </button>
                      </div>
                    )}

                    {/* Form Fields: Desabilitados se a RDA estiver bloqueada (RECEIVED ou SER.PROV) */}
                    <fieldset disabled={isSelectedRdaLocked} className="space-y-4 border-none p-0 m-0">

                      {/* ========================================================================= */}
                      {/* BLOCO 1: CABEÇALHO UNIFICADO DA RDA (IGUAL PARA TODOS OS ITENS DA MESMA RDA) */}
                      {/* ========================================================================= */}
                      <div className="bg-blue-950/40 border-2 border-blue-600/70 rounded-2xl p-3.5 sm:p-4 space-y-3.5 shadow-md">
                        <div className="flex items-center justify-between gap-2 border-b border-blue-800/80 pb-2.5 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-blue-400 shrink-0" />
                            <span className="text-xs font-black uppercase tracking-wider text-blue-200">
                              {t('ops.generalRdaHeader')}</span>
                          </div>
                          <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border flex items-center gap-1 shadow-2xs ${
                            applyHeaderToAllArticles
                              ? 'text-blue-300 bg-blue-900/90 border-blue-600/80'
                              : 'text-amber-300 bg-amber-950/90 border-amber-600/80'
                          }`}>
                            {applyHeaderToAllArticles ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                {relatedRdaItems.length > 1
                                  ? `A aplicar a todos os ${relatedRdaItems.length} itens desta RDA`
                                  : t('ops.syncedAllItems')}
                              </>
                            ) : (
                              <>
                                <Target className="w-3 h-3 text-amber-400" />
                                <span>{t('ops.applyingOnlyCurrentItem')}</span>
                              </>
                            )}
                          </span>
                        </div>

                        {/* Seletor de Âmbito da Aplicação dos Campos Gerais */}
                        <div className="bg-slate-900/90 border border-blue-500/50 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-inner">
                          <div className="space-y-0.5">
                            <span className="font-extrabold text-blue-200 text-xs flex items-center gap-1.5">
                              <span>{t('ops.fieldScopeColon')}</span>
                              <span className="text-[10px] text-emerald-400 font-mono">{t('ops.headerFieldsParen')}</span>
                            </span>
                            <p className="text-[11px] text-slate-300 leading-snug">
                              {applyHeaderToAllArticles
                                ? t('ops.applyAllItemsHeaderDesc')
                                : t('ops.applySingleItemHeaderDesc')}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto">
                            <button
                              type="button"
                              onClick={() => setApplyHeaderToAllArticles(true)}
                              className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1.5 border cursor-pointer ${
                                applyHeaderToAllArticles
                                  ? 'bg-blue-600 text-white border-blue-400 shadow-sm ring-1 ring-blue-400/50'
                                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                              <span>{t('ops.forAllItems')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setApplyHeaderToAllArticles(false)}
                              className={`flex-1 sm:flex-initial px-3 py-1.5 rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1.5 border cursor-pointer ${
                                !applyHeaderToAllArticles
                                  ? 'bg-amber-600 text-white border-amber-400 shadow-sm ring-1 ring-amber-400/50'
                                  : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white hover:bg-slate-700'
                              }`}
                            >
                              <Target className="w-3.5 h-3.5 text-amber-300" />
                              <span>{t('ops.onlyCurrentItem')}</span>
                            </button>
                          </div>
                        </div>

                        {/* Grid 1: Identificação Básica & PO */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                          {/* Nº da RDA - BLOQUEADO PARA EDIÇÃO */}
                          <div>
                            <div className="flex items-center justify-between">
                              <label className="text-[10px] font-extrabold text-slate-400 uppercase flex items-center gap-1">
                                <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                                <span>{t('ops.rdaNoFixed')}</span>
                              </label>
                              <span className="text-[9px] font-bold text-amber-400/80 uppercase">{t('ops.lockedMasc')}</span>
                            </div>
                            <input
                              type="text"
                              value={editNSRda}
                              readOnly
                              disabled
                              title={t('ops.rdaIdLockedNote')}
                              className="w-full mt-0.5 bg-slate-900/90 border border-slate-700/80 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-slate-400 cursor-not-allowed select-none"
                            />
                          </div>

                          {/* Data Emissão RDA - BLOQUEADA PARA EDIÇÃO */}
                          <div>
                            <div className="flex items-center justify-between">
                              <label className="text-[10px] font-extrabold text-slate-400 uppercase flex items-center gap-1">
                                <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                                <span>{t('ops.rdaIssueDate')}</span>
                              </label>
                              <span className="text-[9px] font-bold text-amber-400/80 uppercase">{t('ops.lockedFem')}</span>
                            </div>
                            <input
                              type="text"
                              value={editRdaDate}
                              readOnly
                              disabled
                              title={t('ops.rdaOriginalDateLocked')}
                              className="w-full mt-0.5 bg-slate-900/90 border border-slate-700/80 rounded-lg px-2 py-1 text-xs font-semibold text-slate-400 cursor-not-allowed select-none"
                            />
                          </div>

                          {/* Nº de PO */}
                          <div>
                            <label className="text-[10px] font-extrabold text-blue-300 block uppercase">
                              {t('ops.poNumberOrder')} <span className="text-emerald-400 text-[9px] font-normal lowercase">{t('ops.sameForAllShort')}</span>
                            </label>
                            <input
                              type="text"
                              value={editPoNo}
                              onChange={(e) => setEditPoNo(e.target.value)}
                              placeholder="Ex: PO-2026-089"
                              className="w-full mt-0.5 bg-slate-800 border border-blue-500/60 focus:border-blue-400 rounded-lg px-2.5 py-1 text-xs font-mono font-bold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          {/* Data do PO */}
                          <div>
                            <label className="text-[10px] font-extrabold text-blue-300 block uppercase">
                              {t('ops.poDateAlt')} <span className="text-emerald-400 text-[9px] font-normal lowercase">{t('ops.sameForAllShort')}</span>
                            </label>
                            <input
                              type="date"
                              value={formatToYYYYMMDD(editPoDate)}
                              onChange={(e) => setEditPoDate(e.target.value ? formatToDDMMYYYY(e.target.value) : '')}
                              className="w-full mt-0.5 bg-slate-800 border border-blue-500/60 focus:border-blue-400 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>

                        {/* Grid 2: Identificação Operacional: Requisitante, Projeto, Fleet e Asset */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-2 border-t border-blue-900/50">
                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('movements.requestor')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameParen')}</span>
                            </label>
                            <input
                              type="text"
                              value={editRequestor}
                              onChange={(e) => setEditRequestor(e.target.value)}
                              placeholder="ALESSANDRO RIU"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('ops.projectParenCc')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameParen')}</span>
                            </label>
                            <input
                              type="text"
                              value={editProject}
                              onChange={(e) => setEditProject(e.target.value)}
                              placeholder="8900"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('ops.fleetNoMed')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameParen')}</span>
                            </label>
                            <input
                              type="text"
                              value={editFleetNo}
                              onChange={(e) => setEditFleetNo(e.target.value)}
                              placeholder="Ex: CR-01"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('ops.assetNoMed')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameParen')}</span>
                            </label>
                            <input
                              type="text"
                              value={editAssetNo}
                              onChange={(e) => setEditAssetNo(e.target.value)}
                              placeholder="N/A"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>

                        {/* Grid 3: Máquina / Modelo & Localização */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-blue-900/50">
                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('table.machineModel')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameForAll')}</span>
                            </label>
                            <input
                              type="text"
                              value={editMachineBrandModel}
                              onChange={(e) => setEditMachineBrandModel(e.target.value)}
                              placeholder="Ex: CATERPILLAR - 320D"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">
                              {t('ops.locationWarehouse')} <span className="text-emerald-400 text-[8.5px] font-normal lowercase">{t('ops.sameParen')}</span>
                            </label>
                            <input
                              type="text"
                              value={editLocation}
                              onChange={(e) => setEditLocation(e.target.value)}
                              placeholder={t('ops.pembaWarehouseUpper')}
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>

                        {/* Grid 4: Data de Receção & Contagem de Prazos */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-2 border-t border-blue-900/50">
                          <div>
                            <label className="text-[10px] font-bold text-emerald-300 block uppercase">{t('ops.whReceiptDate')}</label>
                            <input
                              type="date"
                              value={formatToYYYYMMDD(editReceptionDate)}
                              onChange={(e) => setEditReceptionDate(e.target.value ? formatToDDMMYYYY(e.target.value) : '')}
                              className="w-full mt-0.5 bg-slate-800 border border-emerald-500/60 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                            />
                          </div>

                          <div className="sm:col-span-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 bg-slate-850 p-2 rounded-xl border border-slate-700 text-[11px] justify-between">
                            {/* Dias até ao PO */}
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              <div className="truncate">
                                <span className="text-slate-300 text-[10px] font-sans block truncate">
                                  {editPoDate ? t('ops.daysToPoIssue') : t('ops.daysWaitingPoToday')}
                                </span>
                              </div>
                              <span
                                className={`font-extrabold px-2 py-0.5 rounded text-[11px] border shrink-0 ${
                                  editPoDate
                                    ? 'text-blue-300 bg-blue-950/80 border-blue-500/40'
                                    : 'text-amber-300 bg-amber-950/80 border-amber-500/40 animate-pulse'
                                }`}
                                title={
                                  editPoDate
                                    ? `Contagem fechada: ${computedDaysWaitingPo} dias decorridos entre a emissão da RDA e a data do PO (${editPoDate})`
                                    : `Contagem contínua ativa: ${computedDaysWaitingPo} dias decorridos desde a emissão da RDA (${editRdaDate || 'N/D'}) até hoje`
                                }
                              >
                                {computedDaysWaitingPo}d {editPoDate ? '✓' : '⏳'}
                              </span>
                            </div>

                            {/* Dias até à Receção */}
                            <div className="flex items-center gap-1.5 flex-1 min-w-0 border-t sm:border-t-0 sm:border-l border-slate-700 pt-1.5 sm:pt-0 sm:pl-2">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <div className="truncate">
                                <span className="text-slate-300 text-[10px] font-sans block truncate">
                                  {editReceptionDate
                                    ? (editPoDate ? t('ops.daysPoToReceipt') : t('ops.daysToReceiptColon'))
                                    : (editPoDate ? t('ops.daysSincePoToday') : t('ops.daysWithoutReceiptToday'))}
                                </span>
                              </div>
                              <span
                                className={`font-extrabold px-2 py-0.5 rounded text-[11px] border shrink-0 ${
                                  editReceptionDate
                                    ? 'text-emerald-300 bg-emerald-950/80 border-emerald-500/40'
                                    : 'text-purple-300 bg-purple-950/80 border-purple-500/40 animate-pulse'
                                }`}
                                title={
                                  editReceptionDate
                                    ? `Contagem fechada: ${computedDaysWaitingRec} dias decorridos entre a data do PO (${editPoDate || editRdaDate || 'N/D'}) e a receção (${editReceptionDate})`
                                    : `Contagem contínua ativa: ${computedDaysWaitingRec} dias decorridos desde ${editPoDate ? 'a introdução da PO' : 'a emissão da RDA'} até hoje`
                                }
                              >
                                {computedDaysWaitingRec}d {editReceptionDate ? '✓' : '⏳'}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Grid 5: Fornecedor, Class RDA, Equipamento & Purchase Site */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs pt-2 border-t border-blue-900/50">
                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('inv.supplier')}</label>
                            <input
                              type="text"
                              value={editSupplierName}
                              onChange={(e) => setEditSupplierName(e.target.value)}
                              placeholder="Ex: TRACTOR TECNICA"
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-extrabold text-amber-300 block uppercase">
                              CLASS RDA
                            </label>
                            <select
                              value={editClassRda}
                              onChange={(e) => setEditClassRda(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-amber-500/60 rounded-lg px-2 py-1 text-xs font-bold text-amber-300 focus:ring-1 focus:ring-amber-500 outline-none cursor-pointer uppercase"
                            >
                              {PROGRAMMED_CLASS_RDA_OPTIONS.map((opt) => (
                                <option key={`class-${opt}`} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-extrabold text-sky-300 block uppercase">
                              TYPE OF EQUIPMENT
                            </label>
                            <select
                              value={editTypeOfEquipment}
                              onChange={(e) => setEditTypeOfEquipment(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-sky-500/60 rounded-lg px-2 py-1 text-xs font-bold text-sky-300 focus:ring-1 focus:ring-sky-500 outline-none cursor-pointer uppercase"
                            >
                              {PROGRAMMED_TYPE_OF_EQUIPMENT_OPTIONS.map((opt) => (
                                <option key={`type-${opt}`} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[10px] font-extrabold text-emerald-300 block uppercase">
                              PURCHASE SITE
                            </label>
                            <select
                              value={editPurchaseSite}
                              onChange={(e) => setEditPurchaseSite(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-emerald-500/60 rounded-lg px-2 py-1 text-xs font-bold text-emerald-300 focus:ring-1 focus:ring-emerald-500 outline-none cursor-pointer uppercase"
                            >
                              {PROGRAMMED_PURCHASE_SITE_OPTIONS.map((site) => (
                                <option key={`edit-site-${site}`} value={site}>
                                  {site}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* ========================================================================= */}
                      {/* BLOCO 2: DADOS ESPECÍFICOS DO MATERIAL / ARTIGO SELECIONADO */}
                      {/* ========================================================================= */}
                      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3.5 shadow-md">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Package className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span className="text-xs font-black uppercase tracking-wider text-white">
                              {t('ops.itemSpecificData')}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            {relatedRdaItems.length > 1 && (
                              <span className="text-[10px] font-bold text-amber-300 bg-amber-950/80 px-2.5 py-0.5 rounded-full border border-amber-800">
                                {t('ops.item')} {currentArticleIndex + 1} {t('common.of')} {relatedRdaItems.length}
                              </span>
                            )}
                            <span className="text-[10px] font-mono text-slate-400">
                              P/N: {editPartNumber || '--'}
                            </span>
                          </div>
                        </div>

                        {/* Grid A: Descrição do Material, Part Number, Marca e Categoria */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="sm:col-span-2">
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('saidas.materialDescription')}</label>
                            <input
                              type="text"
                              value={editDescription}
                              onChange={(e) => setEditDescription(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-bold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">Part Number (P/N)</label>
                            <input
                              type="text"
                              value={editPartNumber}
                              onChange={(e) => setEditPartNumber(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-mono font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('table.brand')}</label>
                            <input
                              type="text"
                              value={editBrand}
                              onChange={(e) => setEditBrand(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>

                        {/* Grid B: Categoria, Quantidades e Status */}
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs pt-2 border-t border-slate-800">
                          <div>
                            <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('table.category')}</label>
                            <select
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-white focus:ring-1 focus:ring-blue-500 outline-none cursor-pointer"
                            >
                              {PROGRAMMED_CATEGORY_OPTIONS.map((cat) => (
                                <option key={`edit-cat-${cat}`} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5 sm:col-span-2">
                            <div>
                              <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.qtyReqShort')}</label>
                              <input
                                type="number"
                                min={1}
                                value={editQtdRequested}
                                onChange={(e) => setEditQtdRequested(Number(e.target.value) || 1)}
                                className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-1.5 py-1 text-xs font-bold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-emerald-300 block uppercase">{t('ops.qtyRecShort')}</label>
                              <input
                                type="number"
                                min={0}
                                value={editQtdReceived}
                                onChange={(e) => setEditQtdReceived(e.target.value === '' ? '' : Math.max(0, Number(e.target.value)))}
                                className="w-full mt-0.5 bg-slate-800 border border-emerald-500/70 rounded-lg px-1.5 py-1 text-xs font-bold text-emerald-300 focus:ring-1 focus:ring-emerald-500 outline-none"
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.unit')}</label>
                              <input
                                type="text"
                                value={editUnM}
                                onChange={(e) => setEditUnM(e.target.value)}
                                className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-1.5 py-1 text-xs font-bold text-white focus:ring-1 focus:ring-blue-500 outline-none uppercase"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="text-[10px] font-extrabold text-purple-300 block uppercase">
                              STATUS
                            </label>
                            <select
                              value={editStatus}
                              onChange={(e) => setEditStatus(e.target.value)}
                              className="w-full mt-0.5 bg-slate-800 border border-purple-500/60 rounded-lg px-2 py-1 text-xs font-bold text-purple-300 focus:ring-1 focus:ring-purple-500 outline-none cursor-pointer uppercase"
                            >
                              {PROGRAMMED_STATUS_OPTIONS.map((opt) => (
                                <option key={`status-${opt || 'blank'}`} value={opt}>
                                  {opt ? opt : t('ops.blankParen')}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {/* Grid B: Preços Unitários MZN & EUR com Câmbio Bidirecional */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs pt-2 border-t border-slate-800">
                          {/* Preço Unitário MZN com conversão para EUR */}
                          <div>
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-emerald-400 uppercase flex items-center gap-1">
                              <span>{t('ops.unitPriceMzn')}</span>
                            </label>
                            <span className="text-[9px] font-mono text-emerald-300/80 bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-800/50">
                              {t('ops.generatesEur')}</span>
                          </div>
                          <div className="relative mt-0.5">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-400/80 select-none">
                              MT
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={editUnitPriceMzn}
                              onChange={(e) => handleEditPriceMznChange(e.target.value)}
                              placeholder="0.00"
                              title={t('ops.autoConvertMznToEur')}
                              className="w-full pl-8 pr-2 py-1 bg-slate-800 border border-emerald-500/50 focus:border-emerald-400 rounded-lg text-xs font-mono font-bold text-white focus:ring-1 focus:ring-emerald-500 outline-none"
                            />
                          </div>
                        </div>

                        {/* Preço Unitário EUR com conversão para MZN */}
                        <div>
                          <div className="flex items-center justify-between">
                            <label className="text-[10px] font-bold text-blue-400 uppercase flex items-center gap-1">
                              <span>{t('ops.unitPriceEur')}</span>
                            </label>
                            <span className="text-[9px] font-mono text-blue-300/80 bg-blue-950/60 px-1.5 py-0.2 rounded border border-blue-800/50">
                              {t('ops.generatesMzn')}</span>
                          </div>
                          <div className="relative mt-0.5">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-blue-400/80 select-none">
                              €
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={editUnitPriceEur}
                              onChange={(e) => handleEditPriceEurChange(e.target.value)}
                              placeholder="0.00"
                              title={t('ops.autoConvertEurToMzn')}
                              className="w-full pl-7 pr-2 py-1 bg-slate-800 border border-blue-500/50 focus:border-blue-400 rounded-lg text-xs font-mono font-bold text-white focus:ring-1 focus:ring-blue-500 outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Barra de Câmbio & Totais Calculados em Tempo Real (Qtd × Preço) */}
                      <div className="p-3 bg-linear-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-700/80 rounded-xl space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-2 text-[11px]">
                          <div className="flex items-center gap-1.5 text-slate-300">
                            <Calculator className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span className="font-extrabold text-white uppercase tracking-wider text-[10.5px]">
                              {t('ops.autoTotalsFxCalc')}</span>
                          </div>

                          <div className="flex items-center gap-2 text-[10.5px]">
                            <span className="text-slate-400 flex items-center gap-1 font-mono">
                              <ArrowLeftRight className="w-3 h-3 text-emerald-400" />
                              {t('ops.rate1EurEq')}</span>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                step="any"
                                min="1"
                                value={exchangeRate}
                                onChange={(e) => setExchangeRate(Number(e.target.value) || DEFAULT_EUR_MZN_EXCHANGE_RATE)}
                                className="w-16 px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-center text-[10.5px] font-mono font-bold text-amber-300 outline-none focus:border-amber-400"
                                title={t('ops.fxRateTooltip')}
                              />
                              <span className="text-slate-400 font-bold">MT</span>
                              {exchangeRate !== DEFAULT_EUR_MZN_EXCHANGE_RATE && (
                                <button
                                  type="button"
                                  onClick={() => setExchangeRate(DEFAULT_EUR_MZN_EXCHANGE_RATE)}
                                  className="text-[9.5px] text-amber-400 hover:text-white underline cursor-pointer"
                                  title={t('ops.restoreFxRateTooltip')}
                                >
                                  {t('ops.restoreParen')}{DEFAULT_EUR_MZN_EXCHANGE_RATE})
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Cards de Totais Calculados */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-0.5">
                          <div className="bg-slate-800/80 border border-slate-700/60 rounded-lg p-2 text-center">
                            <span className="text-[10px] text-slate-400 font-bold block uppercase">{t('ops.qtyMultiplier')}</span>
                            <span className="text-xs font-mono font-black text-white">
                              {editQtdRequested || 1} {editUnM || 'UN'}
                            </span>
                          </div>

                          <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-lg p-2 text-center">
                            <span className="text-[10px] text-emerald-300 font-bold block uppercase">
                              {t('ops.totalEstimatedMzn')}</span>
                            <span className="text-xs sm:text-sm font-mono font-black text-emerald-300">
                              {computedEditTotalMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT
                            </span>
                            <span className="block text-[9px] text-emerald-400/80 font-mono mt-0.5">
                              {editQtdRequested || 1} × {Number(editUnitPriceMzn) || 0} MT
                            </span>
                          </div>

                          <div className="bg-blue-950/40 border border-blue-500/40 rounded-lg p-2 text-center">
                            <span className="text-[10px] text-blue-300 font-bold block uppercase">
                              {t('ops.totalEstimatedEur')}</span>
                            <span className="text-xs sm:text-sm font-mono font-black text-blue-300">
                              € {computedEditTotalEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            <span className="block text-[9px] text-blue-400/80 font-mono mt-0.5">
                              {editQtdRequested || 1} × € {Number(editUnitPriceEur) || 0}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-1">
                      <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.notesAndObs')}</label>
                      <input
                        type="text"
                        value={editObservations}
                        onChange={(e) => setEditObservations(e.target.value)}
                        className="w-full mt-0.5 bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1 text-xs text-white focus:ring-1 focus:ring-blue-500 outline-none"
                      />
                    </div>
                    </fieldset>

                    {/* Controlo de Autoria (Só Leitura na Edição - exclusivo ADMIN) */}
                    {isAdmin && (() => {
                      const author = extractRecordAuthor(selectedRda as any, usersDirectory);
                      return (
                        <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-[11px] flex flex-wrap items-center justify-between gap-2 text-slate-200">
                          <div>
                            <span className="font-bold text-indigo-300">{t('ops.recordedByReadonly2')} </span>
                            {author.isLegacy ? (
                              <span className="text-slate-400">{LEGACY_AUTHOR_LABEL} ({LEGACY_AUTHOR_NOTE})</span>
                            ) : (
                              <span>
                                <strong>{author.name}</strong>
                                {author.role ? ` (${translateRoleLabel(author.role)})` : ''}
                                {author.registeredAt ? ` em ${formatMaputoDateTime(author.registeredAt)}` : ''}
                              </span>
                            )}
                          </div>
                          {author.lastEditedBy && (
                            <span className="text-amber-300 font-semibold">
                              {t('ops.lastEditColon')} {author.lastEditedBy} ({formatMaputoDateTime(author.lastEditedAt)})
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-800 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setActiveModalTab('add_article')}
                        disabled={isSelectedRdaLocked}
                        className={`px-3 py-2 font-bold text-xs rounded-xl flex items-center gap-1.5 transition border ${
                          isSelectedRdaLocked
                            ? 'bg-slate-800/40 text-slate-500 border-slate-800 cursor-not-allowed'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white border-slate-700 cursor-pointer'
                        }`}
                        title={isSelectedRdaLocked ? `RDA Bloqueada (${selectedRda['STATUS']})` : t('ops.addAnotherItemLower')}
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t('ops.addAnotherItemThisRda')}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSavingFullRda || isSelectedRdaLocked}
                        onClick={handleSaveFullRda}
                        className={`px-5 py-2.5 font-black text-xs rounded-xl flex items-center gap-2 shadow-lg transition ${
                          isSelectedRdaLocked
                            ? 'bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed select-none'
                            : 'bg-blue-600 hover:bg-blue-500 text-white cursor-pointer disabled:opacity-50'
                        }`}
                        title={isSelectedRdaLocked ? `Edição bloqueada: RDA com status ${selectedRda['STATUS']}` : t('ops.saveChangesLower')}
                      >
                        {isSavingFullRda ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isSelectedRdaLocked ? (
                          <Lock className="w-4 h-4 text-amber-400" />
                        ) : (
                          <Save className="w-4 h-4" />
                        )}
                        <span>
                          {isSelectedRdaLocked
                            ? `RDA Bloqueada (${selectedRda['STATUS']})`
                            : t('ops.saveChangesDbFile')}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ABA 2: LISTAGEM DE TODOS OS ARTIGOS DESTA MESMA RDA */}
              {activeModalTab === 'articles' && (
                <div className="space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-200 pb-3">
                      <div>
                        <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
                          <Layers className="w-4 h-4 text-blue-600" />
                          <span>{t('ops.itemsRecordedInRdaNo')} {selectedRda['Nº RDA'] || 'S/N'}</span>
                        </h4>
                        <p className="text-xs text-slate-500">
                          {relatedRdaItems.length} {t('ops.itemsComposeReq')}</p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setActiveModalTab('add_article')}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black rounded-xl flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('ops.addNewItem')}</span>
                      </button>
                    </div>

                    {/* Cabeçalho Geral Unificado e Sincronizado para Todos os Artigos */}
                    <div className="bg-slate-900 text-white rounded-xl p-3.5 border border-slate-800 shadow-xs space-y-2.5">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5 flex-wrap">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                          <span className="text-[11px] font-black uppercase tracking-wider text-blue-200">
                            {t('ops.commonHeaderSyncedAll')} {relatedRdaItems.length} {t('ops.items')}</span>
                        </div>
                        <span className="text-[10px] text-slate-300 font-mono bg-slate-800 px-2.5 py-0.5 rounded-full border border-slate-700">
                          {t('ops.rdaNoTitle')} {selectedRda['Nº RDA'] || 'S/N'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('ops.poNumber')}</span>
                          <span className="font-mono font-bold text-emerald-300">{editPoNo || selectedRda['PO Nº'] || t('ops.noPoYet')}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('ops.poDate')}</span>
                          <span className="font-semibold text-white">{editPoDate || selectedRda['PO DATE'] || '--'}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('movements.requestor')}</span>
                          <span className="font-semibold text-white">{editRequestor || selectedRda['REQUESTOR'] || '--'}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('ops.projectParenCc')}</span>
                          <span className="font-semibold text-white">{editProject || selectedRda['PROJECT'] || '--'}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('ops.fleetNoMed')}</span>
                          <span className="font-semibold text-white">{editFleetNo || selectedRda['FLEET Nº'] || '--'}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('ops.assetNoMed')}</span>
                          <span className="font-semibold text-white">{editAssetNo || selectedRda['ASSET Nº'] || '--'}</span>
                        </div>
                        <div className="col-span-2">
                          <span className="text-[9.5px] uppercase font-bold text-slate-400 block">{t('table.machineModel')}</span>
                          <span className="font-semibold text-white">{editMachineBrandModel || selectedRda['MACHINE BRAND & MODEL'] || '--'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-xs">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-900 text-white text-[10.5px] uppercase font-bold">
                          <tr>
                            <th className="py-2.5 px-3">#</th>
                            <th className="py-2.5 px-3">{t('saidas.materialDescription')}</th>
                            <th className="py-2.5 px-3">P/N</th>
                            <th className="py-2.5 px-3">{t('table.brand')}</th>
                            <th className="py-2.5 px-3 text-center">{t('ops.qtyReqShort')}</th>
                            <th className="py-2.5 px-3 text-center">{t('ops.qtyRecShort')}</th>
                            <th className="py-2.5 px-3 text-center">{t('rda.status')}</th>
                            <th className="py-2.5 px-3 text-right">{t('table.actions')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-medium">
                          {relatedRdaItems.map((art, idx) => {
                            const isCurrent = art._rowNumber === selectedRda._rowNumber || (!art._rowNumber && art === selectedRda);
                            return (
                              <tr
                                key={`rda-art-${art._id || art._rowNumber || 'row'}-${idx}`}
                                className={`hover:bg-blue-50/60 transition ${isCurrent ? 'bg-blue-50/90 font-bold' : ''}`}
                              >
                                <td className="py-2 px-3 font-mono text-slate-400">{idx + 1}</td>
                                <td className="py-2 px-3 text-slate-900">
                                  <div className="font-bold">{art['DESCRIPTION / SHORT TEXT'] || t('ops.materialNoDesc')}</div>
                                  <div className="text-[10px] text-slate-400">{art['CATEGORIA'] || t('common.general')}</div>
                                </td>
                                <td className="py-2 px-3 font-mono text-slate-700">{art['N.S PART NUMBER'] || '--'}</td>
                                <td className="py-2 px-3 text-slate-600">{art['BRAND'] || '--'}</td>
                                <td className="py-2 px-3 text-center font-bold text-slate-900">
                                  {art['QTD REQUESTED']} {art['UN. M'] || 'UN'}
                                </td>
                                <td className="py-2 px-3 text-center font-bold text-emerald-600">
                                  {art['QTD RECEIVED'] || 0}
                                </td>
                                <td className="py-2 px-3 text-center">{getStatusBadge(art['STATUS'])}</td>
                                <td className="py-2 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedRda(art);
                                      setActiveModalTab('edit');
                                    }}
                                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-bold transition cursor-pointer shadow-2xs inline-flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>{t('ops.editThisItem')}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ABA 3: ADICIONAR NOVO ARTIGO A ESTA RDA EXISTENTE */}
              {activeModalTab === 'add_article' && (
                <div className="space-y-4">
                  <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 space-y-4 shadow-xl border border-slate-800">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Plus className="w-4 h-4 text-emerald-400" />
                          <h4 className="text-xs font-black uppercase tracking-wider text-white">
                            {t('ops.addNewItemLineRda')} {selectedRda['Nº RDA'] || t('ops.existing')}
                          </h4>
                        </div>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {t('ops.inheritRdaHeaderNote')}</p>
                      </div>

                      <span className="text-xs font-mono font-bold bg-emerald-950 text-emerald-300 px-3 py-1 rounded-full border border-emerald-800">
                        {t('ops.newItem')}</span>
                    </div>

                    {addArticleFeedback && (
                      <div
                        className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                          addArticleFeedback.type === 'success'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        }`}
                      >
                        {addArticleFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <span>{addArticleFeedback.message}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-300 block uppercase">
                          {t('ops.itemMaterialDesc')} <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="text"
                          value={newArtDesc}
                          onChange={(e) => setNewArtDesc(e.target.value)}
                          placeholder={t('b5.phHydFilter320d')}
                          className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-300 block uppercase">Part Number (P/N)</label>
                        <input
                          type="text"
                          value={newArtPn}
                          onChange={(e) => setNewArtPn(e.target.value)}
                          placeholder="Ex: 1R-0716"
                          className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs font-mono font-semibold text-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.partBrand')}</label>
                        <input
                          type="text"
                          value={newArtBrand}
                          onChange={(e) => setNewArtBrand(e.target.value)}
                          placeholder="Ex: CATERPILLAR"
                          className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('table.category')}</label>
                        <select
                          value={newArtCategory}
                          onChange={(e) => setNewArtCategory(e.target.value)}
                          className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2 py-1.5 text-xs font-semibold text-white outline-none cursor-pointer"
                        >
                          {PROGRAMMED_CATEGORY_OPTIONS.map((cat) => (
                            <option key={`new-art-cat-${cat}`} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.qtyReqShort')} <span className="text-rose-400">*</span></label>
                          <input
                            type="number"
                            min={1}
                            value={newArtQty}
                            onChange={(e) => setNewArtQty(Number(e.target.value) || 1)}
                            className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.unit')}</label>
                          <input
                            type="text"
                            value={newArtUnit}
                            onChange={(e) => setNewArtUnit(e.target.value)}
                            placeholder="UN"
                            className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2 py-1.5 text-xs font-bold text-white outline-none uppercase"
                          />
                        </div>
                      </div>

                      {/* Preço Unitário MZN com conversão para EUR */}
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold text-emerald-400 uppercase">{t('ops.unitPriceMzn')}</label>
                          <span className="text-[9px] font-mono text-emerald-300/80 bg-emerald-950/60 px-1.5 py-0.2 rounded border border-emerald-800/50">
                            {t('ops.generatesEur')}</span>
                        </div>
                        <div className="relative mt-0.5">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-emerald-400/80 select-none">
                            MT
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={newArtPriceMzn}
                            onChange={(e) => handleNewArtPriceMznChange(e.target.value)}
                            placeholder="0.00"
                            title={t('ops.autoConvertsToEur')}
                            className="w-full pl-8 pr-2 py-1.5 bg-slate-800 border border-emerald-500/50 focus:border-emerald-400 rounded-lg text-xs font-mono font-bold text-white outline-none"
                          />
                        </div>
                      </div>

                      {/* Preço Unitário EUR com conversão para MZN */}
                      <div>
                        <div className="flex items-center justify-between">
                          <label className="text-[10px] font-bold text-blue-400 uppercase">{t('ops.unitPriceEur')}</label>
                          <span className="text-[9px] font-mono text-blue-300/80 bg-blue-950/60 px-1.5 py-0.2 rounded border border-blue-800/50">
                            {t('ops.generatesMzn')}</span>
                        </div>
                        <div className="relative mt-0.5">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-blue-400/80 select-none">
                            €
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={newArtPriceEur}
                            onChange={(e) => handleNewArtPriceEurChange(e.target.value)}
                            placeholder="0.00"
                            title={t('ops.autoConvertsToMzn')}
                            className="w-full pl-7 pr-2 py-1.5 bg-slate-800 border border-blue-500/50 focus:border-blue-400 rounded-lg text-xs font-mono font-bold text-white outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-300 block uppercase">{t('ops.itemNotes')}</label>
                        <input
                          type="text"
                          value={newArtObs}
                          onChange={(e) => setNewArtObs(e.target.value)}
                          placeholder={t('b5.phUrgentDownMachine')}
                          className="w-full mt-0.5 bg-slate-800 border border-slate-700 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none"
                        />
                      </div>
                    </div>

                    {/* Barra de Totais Calculados para o Novo Artigo (Qtd × Preço) */}
                    <div className="p-3 bg-linear-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-700/80 rounded-xl space-y-2">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2 text-[11px]">
                        <div className="flex items-center gap-1.5 text-slate-300">
                          <Calculator className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="font-extrabold text-white uppercase tracking-wider text-[10.5px]">
                            {t('ops.estimatedTotalsNewItem')}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono">
                          1 EUR = {exchangeRate} MZN
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-0.5 text-xs">
                        <div className="bg-slate-800/80 border border-slate-700/60 rounded-lg p-2 text-center">
                          <span className="text-[10px] text-slate-400 font-bold block uppercase">{t('movements.quantity')}</span>
                          <span className="text-xs font-mono font-black text-white">
                            {newArtQty || 1} {newArtUnit || 'UN'}
                          </span>
                        </div>

                        <div className="bg-emerald-950/40 border border-emerald-500/40 rounded-lg p-2 text-center">
                          <span className="text-[10px] text-emerald-300 font-bold block uppercase">{t('table.totalPriceMzn')}</span>
                          <span className="text-xs sm:text-sm font-mono font-black text-emerald-300">
                            {computedNewArtTotalMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT
                          </span>
                          <span className="block text-[9px] text-emerald-400/80 font-mono mt-0.5">
                            {newArtQty || 1} × {Number(newArtPriceMzn) || 0} MT
                          </span>
                        </div>

                        <div className="bg-blue-950/40 border border-blue-500/40 rounded-lg p-2 text-center">
                          <span className="text-[10px] text-blue-300 font-bold block uppercase">{t('table.totalPriceEur')}</span>
                          <span className="text-xs sm:text-sm font-mono font-black text-blue-300">
                            € {computedNewArtTotalEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </span>
                          <span className="block text-[9px] text-blue-400/80 font-mono mt-0.5">
                            {newArtQty || 1} × € {Number(newArtPriceEur) || 0}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
                      <button
                        type="button"
                        disabled={isAddingArticle}
                        onClick={() => handleAddNewArticle(selectedRda['Nº RDA'])}
                        className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl flex items-center gap-2 shadow-lg transition cursor-pointer disabled:opacity-50"
                      >
                        {isAddingArticle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                        <span>{t('ops.saveNewItemInRda')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
              {/* 1. Material & Descrição Técnica */}
              <div className="bg-slate-50 border border-slate-200/90 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Layers className="w-4 h-4 text-blue-600" />
                  <span>{t('ops.requestedItemMaterial')}</span>
                </div>

                <div className="space-y-1">
                  <span className="text-[11px] uppercase font-bold text-slate-400">{t('rda.fullDescription')}</span>
                  <p className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                    {selectedRda['DESCRIPTION / SHORT TEXT'] || t('ops.unspecifiedFem')}
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/60">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Part Number (P/N)</span>
                    <span className="text-xs font-mono font-bold text-slate-800">
                      {selectedRda['N.S PART NUMBER'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.partBrand')}</span>
                    <span className="text-xs font-semibold text-slate-800">
                      {selectedRda['BRAND'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('table.category')}</span>
                    <span className="text-xs font-semibold text-slate-800">
                      {selectedRda['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.currentStatusFile')}</span>
                    <div className="mt-0.5">
                      {getStatusBadge(selectedRda['STATUS'])}
                    </div>
                  </div>
                </div>
              </div>

              {/* Controlo / Opção para Marcar Status da RDA */}
              {!isSelectedRdaLocked ? (
                <div className="bg-blue-50/60 border border-blue-200/80 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-blue-900 uppercase tracking-wider">
                      <Edit3 className="w-4 h-4 text-blue-600" />
                      <span>{t('ops.markChangeRdaStatus')}</span>
                    </div>
                    {isUpdatingStatus && (
                      <span className="inline-flex items-center gap-1.5 text-xs text-blue-700 font-bold">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {t('ops.savingStatusDots')}</span>
                    )}
                  </div>

                  <p className="text-xs text-blue-800/80">
                    {t('ops.quickStatusDesc')}</p>

                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { label: t('ops.blankParen'), full: '', bg: 'bg-slate-700 hover:bg-slate-800 text-white' },
                      { label: t('rdaTracking.statusApproved'), full: 'APROVADO', bg: 'bg-indigo-600 hover:bg-indigo-700 text-white' },
                      { label: 'CANCELED', full: 'CANCELED', bg: 'bg-rose-600 hover:bg-rose-700 text-white' },
                      { label: 'M.PEDENTE', full: 'M.PEDENTE', bg: 'bg-blue-600 hover:bg-blue-700 text-white' },
                      { label: 'RECEIVED', full: 'RECEIVED', bg: 'bg-emerald-600 hover:bg-emerald-700 text-white' },
                      { label: 'SER.PROV', full: 'SER.PROV', bg: 'bg-amber-600 hover:bg-amber-700 text-white' },
                      { label: 'STANDBY', full: 'STANDBY', bg: 'bg-purple-600 hover:bg-purple-700 text-white' },
                    ]
                      .filter((btn) => !isStorekeeper || (btn.full !== 'CANCELED' && btn.full !== 'APROVADO'))
                      .map((btn) => {
                      const curStatus = String(selectedRda['STATUS'] || '').toUpperCase().trim();
                      const isSelected = (!curStatus && btn.full === '') || (curStatus && curStatus === btn.full);
                      return (
                        <button
                          key={btn.full || 'blank-status'}
                          type="button"
                          disabled={isUpdatingStatus}
                          onClick={() => handleSetStatus(selectedRda['Nº RDA'], btn.full)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                            isSelected
                              ? `${btn.bg} ring-2 ring-offset-1 ring-blue-500`
                              : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                          } disabled:opacity-50`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          <span>{btn.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {isStorekeeper && (
                    <p className="text-[10px] text-amber-700 font-medium mt-1">
                      {t('ops.onlyAdminSupCancelNote')}</p>
                  )}
                </div>
              ) : (
                <div className="bg-slate-100 border border-slate-300 rounded-xl p-3.5 flex items-center justify-between text-xs text-slate-700">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      {t('ops.pinnedStatusColon')} <strong className="text-slate-900 uppercase font-black">{selectedRda['STATUS']}</strong> {t('ops.rdaLockedParen')}</span>
                  </div>
                  {getStatusBadge(selectedRda['STATUS'])}
                </div>
              )}

              {/* 2. Balanço de Quantidades & Progresso */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <Hash className="w-4 h-4 text-blue-600" />
                    <span>{t('ops.quantitiesBalance')}</span>
                  </div>
                  <span className="text-xs font-extrabold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200">
                    {t('ops.fulfillmentColon')} {Number(selectedRda['QTD REQUESTED']) > 0
                      ? Math.min(100, Math.round((Number(selectedRda['QTD RECEIVED'] || 0) / Number(selectedRda['QTD REQUESTED'])) * 100))
                      : 0}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <span className="text-[10px] uppercase font-bold text-slate-500 block">{t('ops.qtyRequested')}</span>
                    <span className="text-xl font-black text-slate-900">
                      {selectedRda['QTD REQUESTED']} <span className="text-xs text-slate-400 font-normal">{selectedRda['UN. M']}</span>
                    </span>
                  </div>
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                    <span className="text-[10px] uppercase font-bold text-emerald-700 block">{t('ops.qtyReceived')}</span>
                    <span className="text-xl font-black text-emerald-700">
                      {selectedRda['QTD RECEIVED']} <span className="text-xs text-emerald-500 font-normal">{selectedRda['UN. M']}</span>
                    </span>
                  </div>
                  <div className="bg-rose-50 border border-rose-200 rounded-xl p-3">
                    <span className="text-[10px] uppercase font-bold text-rose-700 block">{t('rda.pendingQtyMissing')}</span>
                    <span className="text-xl font-black text-rose-700">
                      {selectedRda['QTD PENDING']} <span className="text-xs text-rose-500 font-normal">{selectedRda['UN. M']}</span>
                    </span>
                  </div>
                </div>

                {/* Detailed progress bar */}
                <div className="space-y-1 pt-1">
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden border border-slate-200">
                    <div
                      className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${
                          Number(selectedRda['QTD REQUESTED']) > 0
                            ? Math.min(100, Math.round((Number(selectedRda['QTD RECEIVED'] || 0) / Number(selectedRda['QTD REQUESTED'])) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {/* PAINEL DEDICADO: AJUSTAR QUANTIDADE RECEBIDA */}
                {!isSelectedRdaLocked ? (
                  <div className="mt-4 p-4 rounded-xl bg-gradient-to-br from-emerald-50/90 via-emerald-50/40 to-slate-50 border-2 border-emerald-300/90 space-y-3.5 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                          <Package className="w-4 h-4" />
                        </div>
                        <div>
                          <span className="text-xs font-black text-emerald-950 uppercase tracking-tight block">
                            {t('ops.adjustReceivedQty')}</span>
                          <span className="text-[11px] text-emerald-800 font-medium">
                            {t('ops.updateReceivedQtyHint')}</span>
                        </div>
                      </div>

                      {isUpdatingQty && (
                        <span className="inline-flex items-center gap-1.5 text-xs text-emerald-800 font-bold bg-emerald-100 px-2.5 py-1 rounded-full border border-emerald-200">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
                          {t('ops.savingChangeDots')}</span>
                      )}
                    </div>

                    {/* Formulário de Ajuste */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-end pt-1">
                      {/* Input com Controles Stepper */}
                      <div className="sm:col-span-5 space-y-1.5">
                        <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                          <span>{t('ops.newReceivedQtyColon')}</span>
                          <span className="text-slate-500 font-mono text-[10px]">{t('ops.unitColon')} {selectedRda['UN. M'] || 'UN'}</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty((prev) => Math.max(0, Number(prev) - 1))}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-black flex items-center justify-center text-sm shadow-xs transition cursor-pointer"
                            title={t('ops.decrease1Unit')}
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <div className="relative flex-1">
                            <input
                              type="number"
                              min={0}
                              max={Math.max(99999, (Number(selectedRda['QTD REQUESTED']) || 0) * 2)}
                              value={modalReceivedQty}
                              onChange={(e) => setModalReceivedQty(Math.max(0, Number(e.target.value) || 0))}
                              className="w-full text-center font-mono font-black text-base py-1.5 px-3 bg-white border-2 border-emerald-400 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-inner text-slate-900"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty((prev) => Number(prev) + 1)}
                            className="w-9 h-9 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 font-black flex items-center justify-center text-sm shadow-xs transition cursor-pointer"
                            title={t('ops.increase1Unit')}
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Botões de Ação Rápida */}
                        <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty(Number(selectedRda['QTD REQUESTED']) || 0)}
                            className="px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-[10px] font-black border border-emerald-300 transition cursor-pointer"
                            title={t('ops.receiveAllRequestedTooltip')}
                          >
                            {t('ops.receiveAllParen')}{selectedRda['QTD REQUESTED']})
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty(0)}
                            className="px-2 py-1 rounded-lg bg-slate-200/80 hover:bg-slate-300 text-slate-700 text-[10px] font-bold border border-slate-300 transition cursor-pointer"
                            title={t('ops.setReceivedZero')}
                          >
                            {t('ops.zeroOut')}</button>
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty((prev) => Number(prev) + 5)}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-300 transition cursor-pointer"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            onClick={() => setModalReceivedQty((prev) => Number(prev) + 10)}
                            className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-[10px] font-bold border border-slate-300 transition cursor-pointer"
                          >
                            +10
                          </button>
                        </div>
                      </div>

                      {/* Data de Receção */}
                      <div className="sm:col-span-3 space-y-1.5">
                        <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-500" />
                          <span>{t('ops.receiptDateColon')}</span>
                        </label>
                        <input
                          type="date"
                          value={modalReceptionDate}
                          onChange={(e) => setModalReceptionDate(e.target.value)}
                          className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:outline-none shadow-xs"
                        />
                        <span className="text-[10px] text-slate-400 block">
                          {t('ops.recordedInRdaSheet')}</span>
                      </div>

                      {/* Botão de Gravar e Reset */}
                      <div className="sm:col-span-4 flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isUpdatingQty}
                          onClick={() => {
                            const req = Number(selectedRda['QTD REQUESTED']) || 0;
                            let nextStatus = selectedRda['STATUS'];
                            if (modalAutoStatus) {
                              if (req > 0 && modalReceivedQty >= req) nextStatus = 'RECEIVED';
                              else if (modalReceivedQty > 0 && modalReceivedQty < req) nextStatus = 'M.PEDENTE';
                              else if (modalReceivedQty === 0 && String(nextStatus).toUpperCase().includes('REC')) nextStatus = 'M.PEDENTE';
                            }
                            handleAdjustReceivedQty(selectedRda['Nº RDA'], modalReceivedQty, {
                              newStatus: nextStatus,
                              receptionDate: modalReceptionDate ? formatToDDMMYYYY(modalReceptionDate) : getTodayDateDDMMYYYY(),
                            });
                          }}
                          className="flex-1 py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 shadow-md hover:shadow-lg transition cursor-pointer disabled:opacity-50"
                        >
                          {isUpdatingQty ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          <span>{t('ops.saveQty')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setModalReceivedQty(Number(selectedRda['QTD RECEIVED']) || 0);
                            setModalReceptionDate(
                              selectedRda['RECEPTION DATE']
                                ? formatToYYYYMMDD(selectedRda['RECEPTION DATE'])
                                : getTodayDateIso()
                            );
                          }}
                          className="p-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-600 transition cursor-pointer shadow-xs"
                          title={t('ops.restoreOriginalValue')}
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Resumo do Novo Cálculo Previsto */}
                    <div className="bg-white/90 border border-emerald-200 rounded-lg p-2.5 flex items-center justify-between text-xs gap-3 flex-wrap">
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-600 font-sans font-medium">{t('ops.newPendingBalanceColon')}</span>
                        <span className="font-extrabold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">
                          {Math.max(0, (Number(selectedRda['QTD REQUESTED']) || 0) - modalReceivedQty)} {selectedRda['UN. M'] || 'UN'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-600 font-sans font-medium">{t('ops.newFulfillmentColon')}</span>
                        <span className="font-extrabold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                          {Number(selectedRda['QTD REQUESTED']) > 0
                            ? Math.min(100, Math.round((modalReceivedQty / Number(selectedRda['QTD REQUESTED'])) * 100))
                            : 0}%
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] text-slate-700">
                        <input
                          type="checkbox"
                          id="modalAutoStatusToggle"
                          checked={modalAutoStatus}
                          onChange={(e) => setModalAutoStatus(e.target.checked)}
                          className="accent-emerald-600 cursor-pointer rounded"
                        />
                        <label htmlFor="modalAutoStatusToggle" className="cursor-pointer font-semibold select-none">
                          {t('ops.updateStatusTo')} <span className="font-bold text-emerald-800">RECEIVED</span> {t('ops.ifTotal')}</label>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-3 text-xs text-emerald-950 font-medium">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {t('ops.finalFulfilledQtyColon')} <strong className="font-mono text-sm">{selectedRda['QTD RECEIVED']} {selectedRda['UN. M'] || 'UN'}</strong> {t('ops.qtyAdjustDisabledParen')} <strong className="uppercase">{selectedRda['STATUS']}</strong>).
                      </span>
                    </div>
                    <span className="px-2.5 py-1 bg-emerald-600 text-white font-bold rounded-lg text-[10px]">
                      {t('ops.finalizedUpper')}</span>
                  </div>
                )}
              </div>

              {/* 3. Dois Blocos: Pedido de Compra (PO) & Equipamento de Destino */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Bloco PO & Fornecedor */}
                <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <Building2 className="w-4 h-4 text-blue-600" />
                    <span>{t('ops.purchaseOrderSupplier')}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.poNumberOrder')}</span>
                      <span className="font-mono font-bold text-slate-900 text-sm">
                        {selectedRda['PO Nº'] || '--'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.poDateAlt')}</span>
                      <span className="font-semibold text-slate-800">
                        {selectedRda['PO DATE'] ? String(selectedRda['PO DATE']).slice(0, 10) : '--'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.poWaitDays')}</span>
                      <span className="font-bold text-slate-800">
                        {selectedRda['DAYS OF WAITING PO'] !== undefined && String(selectedRda['DAYS OF WAITING PO']) !== ''
                          ? `${selectedRda['DAYS OF WAITING PO']} dias`
                          : '--'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.buyLocation')}</span>
                      <span className="font-semibold text-slate-800">
                        {selectedRda['PURCHASE SITE'] || (selectedRda as any)['PURCHASE\n SITE'] || (selectedRda as any)['LOCAL DE COMPRA'] || '--'}
                      </span>
                    </div>

                    <div className="col-span-2 pt-1 border-t border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.supplierEnLabel')}</span>
                      <span className="font-bold text-slate-900 text-sm">
                        {selectedRda['SUPPLIER NAME'] || (selectedRda as any)['SUPPLIER \n NAME'] || '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bloco Equipamento & Aplicação */}
                <div className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/50">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                    <Truck className="w-4 h-4 text-blue-600" />
                    <span>{t('ops.equipOpDest')}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.fleetNoFull')}</span>
                      <span className="font-mono font-bold text-slate-900 text-sm">
                        {selectedRda['FLEET Nº'] || '--'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.assetNoFull')}</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {selectedRda['ASSET Nº'] || '--'}
                      </span>
                    </div>

                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('table.machineModel')}</span>
                      <span className="font-semibold text-slate-800">
                        {selectedRda['MACHINE BRAND & MODEL'] || '--'}
                      </span>
                    </div>

                    <div className="col-span-2">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.equipmentType')}</span>
                      <span className="font-semibold text-slate-800">
                        {selectedRda['TYPE OF EQUIPMENT'] || '--'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Valores Financeiros (MZN e EUR) */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Coins className="w-4 h-4 text-blue-600" />
                  <span>{t('ops.valuesFinancialInfo')}</span>
                </div>

                {!isStorekeeper ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('table.unitPriceMzn')}</span>
                      <span className="text-xs font-mono font-bold text-slate-800">
                        {Number(selectedRda['UNIT PRICE MZN']) > 0 ? `${Number(selectedRda['UNIT PRICE MZN']).toLocaleString()} MT` : '--'}
                      </span>
                    </div>

                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                      <span className="text-[10px] uppercase font-bold text-amber-800 block">{t('table.totalPriceMzn')}</span>
                      <span className="text-sm font-mono font-black text-amber-900">
                        {Number(selectedRda['TOTAL PRICE MZN']) > 0 ? `${Number(selectedRda['TOTAL PRICE MZN']).toLocaleString()} MT` : '--'}
                      </span>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('table.unitPriceEur')}</span>
                      <span className="text-xs font-mono font-bold text-slate-800">
                        {Number(selectedRda['UNIT PRICE EUR']) > 0 ? `€ ${Number(selectedRda['UNIT PRICE EUR']).toLocaleString()}` : '--'}
                      </span>
                    </div>

                    <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2.5">
                      <span className="text-[10px] uppercase font-bold text-indigo-800 block">{t('table.totalPriceEur')}</span>
                      <span className="text-sm font-mono font-black text-indigo-900">
                        {Number(selectedRda['TOTAL PRICE EUR']) > 0 ? `€ ${Number(selectedRda['TOTAL PRICE EUR']).toLocaleString()}` : '--'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-amber-50/70 border border-amber-200/80 rounded-lg p-2.5 flex items-center gap-2 text-amber-900 text-xs">
                    <span>🔒</span>
                    <span className="font-semibold">{t('ops.costsRestrictedMsg')}</span>
                  </div>
                )}
              </div>

              {/* 5. Logística, Datas & Observações */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-700 uppercase tracking-wider">
                  <Calendar className="w-4 h-4 text-blue-600" />
                  <span>{t('ops.logisticsOriginNotes')}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.rdaIssueDateFull')}</span>
                    <span className="font-semibold text-slate-800">
                      {selectedRda['RDA DATE'] ? String(selectedRda['RDA DATE']).slice(0, 10) : '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('movements.requestor')}</span>
                    <span className="font-semibold text-slate-800">
                      {selectedRda['REQUESTOR'] || '--'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.projectParenCc')}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {selectedRda['PROJECT'] || '8900'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">{t('ops.whReceiptDate')}</span>
                    <span className="font-semibold text-slate-800">
                      {selectedRda['RECEPTION DATE'] ? String(selectedRda['RECEPTION DATE']).slice(0, 10) : '--'}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">{t('ops.notesAndObs')}</span>
                  <div className="p-3 bg-slate-50 rounded-lg text-xs text-slate-700 leading-relaxed whitespace-pre-wrap font-medium border border-slate-200/60">
                    {selectedRda['OBSERVATIONS'] || t('ops.noNotesForReq')}
                  </div>
                </div>

                {/* Controlo de Autoria (Só Leitura - exclusivo ADMIN) */}
                {isAdmin && (() => {
                  const author = extractRecordAuthor(selectedRda as any, usersDirectory);
                  return (
                    <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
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

              {/* 6. Campos Dinâmicos Adicionais (Caso existam outras colunas no Excel original) */}
              {(() => {
                const knownKeys = [
                  '_rowNumber',
                  'RDA DATE',
                  'Nº RDA',
                  'REQUESTOR',
                  'PO Nº',
                  'PO DATE',
                  'PROJECT',
                  'DAYS OF WAITING PO',
                  'ASSET Nº',
                  'DESCRIPTION / SHORT TEXT',
                  'BRAND',
                  'N.S PART NUMBER',
                  'MACHINE BRAND & MODEL',
                  'TYPE OF EQUIPMENT',
                  'FLEET Nº',
                  'QTD REQUESTED',
                  'QTD RECEIVED',
                  'QTD PENDING',
                  'UN. M',
                  'CATEGORIA',
                  'SUPPLIER NAME',
                  'PURCHASE SITE',
                  'UNIT PRICE MZN',
                  'TOTAL PRICE MZN',
                  'UNIT PRICE EUR',
                  'TOTAL PRICE EUR',
                  'STATUS',
                  'RECEPTION DATE',
                  'LOCATION',
                  'OBSERVATIONS',
                ];

                const extraKeys = Object.keys(selectedRda).filter(
                  (k) => !knownKeys.includes(k) && selectedRda[k as keyof RDARecord] !== '' && selectedRda[k as keyof RDARecord] !== undefined
                );

                if (extraKeys.length === 0) return null;

                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">
                      {t('ops.otherOriginalFieldsParen')}{extraKeys.length})
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {extraKeys.map((k) => (
                        <div key={k} className="p-2 bg-white rounded border border-slate-200 text-xs">
                          <span className="text-[10px] text-slate-400 block font-mono uppercase">{k}</span>
                          <span className="font-semibold text-slate-800 break-words">{String((selectedRda as any)[k])}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3 flex-wrap">
              <span className="text-xs text-slate-400 font-mono">
                {t('ops.originalRowHash')}{selectedRda._rowNumber || '--'}
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {!isSelectedRdaLocked && (
                  <button
                    type="button"
                    onClick={() => handleExportSelectedRdaToExcel(selectedRda)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-white hover:bg-slate-100 rounded-xl border border-slate-300 shadow-2xs transition cursor-pointer"
                    title={t('ops.downloadFilledRdaExcel')}
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                    <span>{t('ops.downloadExcel')}</span>
                  </button>
                )}

                {!isSelectedRdaLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      const rdaNo = String(selectedRda['Nº RDA'] || 'RDA').trim().toUpperCase();
                      const relatedItems = safeRdas.filter(
                        (r) => String(r['Nº RDA'] || '').trim().toUpperCase() === rdaNo
                      );
                      const itemsToExport = relatedItems.length > 0 ? relatedItems : [selectedRda];

                      setFormToPrintData({
                        rdaNumber: rdaNo,
                        date: String(selectedRda['RDA DATE'] || '').slice(0, 10),
                        requestor: selectedRda['REQUESTOR'] || '',
                        project: selectedRda['PROJECT'] || '8900',
                        supplierName: selectedRda['SUPPLIER NAME'] || (selectedRda as any)['FORNECEDOR'] || '',
                        purchaseSite: selectedRda['PURCHASE SITE'] || (selectedRda as any)['LOCAL DE COMPRA'] || 'PEMBA',
                        status: selectedRda['STATUS'] || 'PENDENTE',
                        poNo: selectedRda['PO Nº'] ? String(selectedRda['PO Nº']) : '',
                        poDate: selectedRda['PO DATE'] ? String(selectedRda['PO DATE']).slice(0, 10) : '',
                        assetNo: selectedRda['ASSET Nº'] || selectedRda['FLEET Nº'] || '',
                        location: selectedRda['LOCATION'] || 'ARMAZÉM PEMBA',
                        observations: selectedRda['OBSERVATIONS'] || '',
                        items: itemsToExport.map((it) => ({
                          description: it['DESCRIPTION / SHORT TEXT'] || '',
                          partNumber: it['N.S PART NUMBER'] || (it as any)['N.S \n PART NUMBER'] || '',
                          brand: it['BRAND'] || '',
                          category: it['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
                          fleetNo: it['FLEET Nº'] || '',
                          quantity: Number(it['QTD REQUESTED']) || 1,
                          unit: it['UN. M'] || 'UN',
                          unitPriceMzn: Number(it['UNIT PRICE MZN']) || 0,
                          totalPriceMzn: Number(it['TOTAL PRICE MZN']) || 0,
                          unitPriceEur: Number(it['UNIT PRICE EUR']) || 0,
                          totalPriceEur: Number(it['TOTAL PRICE EUR']) || 0,
                          observations: it['OBSERVATIONS'] || '',
                        })),
                      });
                      setIsFormToPrintOpen(true);
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition cursor-pointer"
                    title={t('ops.openFormToPrintTooltip2')}
                  >
                    <Printer className="w-4 h-4" />
                    <span>{t('ops.printFormPdf')}</span>
                  </button>
                )}

                {!isSelectedRdaLocked && onOpenEntrada && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => {
                      const rdaToReceive = selectedRda;
                      setSelectedRda(null);
                      onOpenEntrada(rdaToReceive);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-md shadow-emerald-600/25 transition cursor-pointer"
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    <span>{t('ops.receiveInWhRegisterEntry')}</span>
                  </button>
                )}

                {!isReadOnly && onDeleteRDA && (
                  <button
                    type="button"
                    onClick={() => handleOpenDeleteModal(selectedRda)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 shadow-2xs transition cursor-pointer"
                    title={t('ops.deleteMaterialOrRdaTooltip')}
                  >
                    <Trash2 className="w-4 h-4 text-rose-600" />
                    <span>{t('ops.deleteRda')}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedRda(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 rounded-xl border border-slate-200 shadow-xs transition cursor-pointer"
                >
                  {t('ops.closeSheet')}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE ELIMINAÇÃO DE RDA */}
      {rdaToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl shadow-2xl border border-rose-200 dark:border-rose-900/50 overflow-hidden animate-in zoom-in-95"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-5 bg-linear-to-r from-rose-600 to-rose-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-base font-black">{t('ops.deleteRda')}</h3>
                  <p className="text-xs text-rose-100">{t('ops.confirmRecordDelete')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setRdaToDelete(null)}
                disabled={isDeleting}
                className="text-white/80 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              {/* Feedback de sucesso ou erro */}
              {deleteFeedback && (
                <div
                  className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2.5 ${
                    deleteFeedback.type === 'success'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-rose-50 text-rose-800 border border-rose-300 dark:bg-rose-950/50 dark:text-rose-300'
                  }`}
                >
                  {deleteFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  )}
                  <span>{deleteFeedback.message}</span>
                </div>
              )}

              {/* Informação do item */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-slate-700 pb-2">
                  <span className="text-slate-500">{t('ops.rdaNoColon')}</span>
                  <span className="font-mono font-black text-blue-700 dark:text-blue-400 text-sm">
                    {rdaToDelete['Nº RDA'] || t('ops.noNumber')}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-slate-500 shrink-0">{t('ops.descriptionColon')}</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">
                    {rdaToDelete['DESCRIPTION / SHORT TEXT'] || t('ops.unspecifiedFem')}
                  </span>
                </div>
                {rdaToDelete['N.S PART NUMBER'] && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Part Number:</span>
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                      {rdaToDelete['N.S PART NUMBER']}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('ops.quantityColon')}</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {rdaToDelete['QTD REQUESTED']} {rdaToDelete['UN. M']}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">{t('ops.requestorColon')}</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {rdaToDelete['REQUESTOR'] || '--'}
                  </span>
                </div>
              </div>

              {/* Se existirem múltiplos artigos com o mesmo Nº RDA */}
              {rdaMatchesCount > 1 && (
                <div className="space-y-2 pt-1">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t('ops.deleteOptionsParen')}{rdaMatchesCount} {t('ops.itemsInThisRdaClose')}</label>
                  <div className="space-y-2">
                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        deleteMode === 'item'
                          ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name="deleteRdaMode"
                        checked={deleteMode === 'item'}
                        onChange={() => setDeleteMode('item')}
                        className="mt-0.5 text-blue-600 focus:ring-blue-500"
                      />
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {t('ops.deleteOnlyThisItem')}</div>
                        <div className="text-[11px] text-slate-500">
                          {t('ops.removeOnlyRowPrefix')}{rdaToDelete['DESCRIPTION / SHORT TEXT']}{t('ops.keepingOthers')} {rdaMatchesCount - 1} {t('ops.rdaItemsOf')} {rdaToDelete['Nº RDA']}.
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        deleteMode === 'all'
                          ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-950/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name="deleteRdaMode"
                        checked={deleteMode === 'all'}
                        onChange={() => setDeleteMode('all')}
                        className="mt-0.5 text-rose-600 focus:ring-rose-500"
                      />
                      <div>
                        <div className="text-xs font-bold text-rose-700 dark:text-rose-400">
                          {t('ops.deleteEntireRda')} {rdaToDelete['Nº RDA']}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {t('ops.removeAllPrefix')} <strong>{rdaMatchesCount} {t('cat.totalItems')}</strong> {t('ops.linkedToReqNo')} {rdaToDelete['Nº RDA']}.
                        </div>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {t('ops.updatesLocalAndServerNote')}</p>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setRdaToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl border border-slate-300 dark:border-slate-700 transition cursor-pointer disabled:opacity-50"
              >
                {t('common.cancel')}</button>

              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-5 py-2 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-xl shadow-md shadow-rose-600/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t('ops.deletingLowerDots')}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>
                      {deleteMode === 'all' && rdaMatchesCount > 1
                        ? `Eliminar Todos (${rdaMatchesCount} Itens)`
                        : t('ops.confirmDelete')}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL GLOBAL: ADICIONAR ARTIGO OU COMPLETAR DADOS DE RDA EXISTENTE */}
      {isAddArticleModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600/30 border border-blue-400/40 text-blue-400 flex items-center justify-center shrink-0">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">{t('ops.completeAddExistingRda')}</h3>
                  <p className="text-xs text-slate-300">
                    {t('ops.selectRdaToCompleteDesc')}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAddArticleModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-4">
              {/* Seleção / Pesquisa do Nº de RDA */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block uppercase mb-1">
                  {t('ops.existingRdaNo')} <span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={globalRdaSearchNo || (selectedRda ? String(selectedRda['Nº RDA'] || '') : '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGlobalRdaSearchNo(val);
                      const match = safeRdas.find((r) => String(r['Nº RDA'] || '').trim().toUpperCase() === val.trim().toUpperCase());
                      if (match) setSelectedRda(match);
                    }}
                    placeholder="Ex: PB046 ou 46"
                    className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3.5 py-2 text-xs font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  {safeRdas.length > 0 && (
                    <select
                      value={selectedRda ? String(selectedRda['Nº RDA'] || '') : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        setGlobalRdaSearchNo(val);
                        const match = safeRdas.find((r) => String(r['Nº RDA'] || '').trim().toUpperCase() === val.trim().toUpperCase());
                        if (match) setSelectedRda(match);
                      }}
                      className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 outline-none cursor-pointer max-w-[180px]"
                    >
                      <option value="">{t('ops.chooseFromListParen')}{uniqueFilteredCount} RDAs)</option>
                      {Array.from(new Set(safeRdas.map((r) => String(r['Nº RDA'] || '').trim()).filter(Boolean))).slice(0, 100).map((no) => (
                        <option key={`pick-rda-${no}`} value={no}>
                          {t('bottomNav.rda')} {no}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {selectedRda && (
                <div className="p-4 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-2xl space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 dark:text-blue-300">{t('ops.selectedRdaColon')} {selectedRda['Nº RDA']}</span>
                    <span className="text-[11px] font-mono text-slate-500">{relatedRdaItems.length} {t('ops.itemsRecordedOpt')}</span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('ops.requestorColon')} <strong>{selectedRda['REQUESTOR'] || '--'}</strong> • PO: <strong>{selectedRda['PO Nº'] || t('dynamic.status.pending')}</strong> {t('ops.dotDateColon')} <strong>{String(selectedRda['RDA DATE'] || '').slice(0, 10)}</strong>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddArticleModalOpen(false);
                        setActiveModalTab('edit');
                      }}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{t('ops.editAllRdaFields')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsAddArticleModalOpen(false);
                        setActiveModalTab('add_article');
                      }}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold text-xs transition cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('ops.addOneMoreItem')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Formulário Rápido de Novo Artigo */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-emerald-600" />
                  <span>{t('ops.addNewItemPartRda')}</span>
                </h4>

                {addArticleFeedback && (
                  <div
                    className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                      addArticleFeedback.type === 'success'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/40'
                    }`}
                  >
                    <span>{addArticleFeedback.message}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">
                      {t('saidas.materialDescription')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={newArtDesc}
                      onChange={(e) => setNewArtDesc(e.target.value)}
                      placeholder={t('b5.phFuelFilter320d')}
                      className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">Part Number (P/N)</label>
                    <input
                      type="text"
                      value={newArtPn}
                      onChange={(e) => setNewArtPn(e.target.value)}
                      placeholder="Ex: 1R-0716"
                      className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">{t('table.brand')}</label>
                    <input
                      type="text"
                      value={newArtBrand}
                      onChange={(e) => setNewArtBrand(e.target.value)}
                      placeholder="Ex: CATERPILLAR"
                      className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">{t('movements.quantity')} <span className="text-rose-500">*</span></label>
                      <input
                        type="number"
                        min={1}
                        value={newArtQty}
                        onChange={(e) => setNewArtQty(Number(e.target.value) || 1)}
                        className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">{t('ops.unit')}</label>
                      <input
                        type="text"
                        value={newArtUnit}
                        onChange={(e) => setNewArtUnit(e.target.value)}
                        placeholder="UN"
                        className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-900 dark:text-white outline-none uppercase focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-slate-600 dark:text-slate-400 block uppercase">{t('table.category')}</label>
                    <select
                      value={newArtCategory}
                      onChange={(e) => setNewArtCategory(e.target.value)}
                      className="w-full mt-0.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white outline-none cursor-pointer focus:border-emerald-500"
                    >
                      {PROGRAMMED_CATEGORY_OPTIONS.map((cat) => (
                        <option key={`modal-add-cat-${cat}`} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsAddArticleModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 hover:bg-slate-100 rounded-xl border border-slate-300 dark:border-slate-700 transition cursor-pointer"
              >
                {t('common.close')}</button>

              <button
                type="button"
                disabled={isAddingArticle}
                onClick={() => handleAddNewArticle(globalRdaSearchNo || selectedRda?.['Nº RDA'])}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs rounded-xl flex items-center gap-2 shadow-md transition cursor-pointer disabled:opacity-50"
              >
                {isAddingArticle ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>{t('ops.saveItemInRda')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Formulário de Impressão (FORM TO PRINT) */}
      {formToPrintData && (
        <FormToPrintModal
          isOpen={isFormToPrintOpen}
          onClose={() => setIsFormToPrintOpen(false)}
          data={formToPrintData}
          onUpdateQtyToStock={(itemIdx, qty) => {
            setFormToPrintData((prev) => {
              if (!prev) return null;
              const updatedItems = [...prev.items];
              if (updatedItems[itemIdx]) {
                updatedItems[itemIdx] = { ...updatedItems[itemIdx], qtyToStock: qty };
              }
              return { ...prev, items: updatedItems };
            });
          }}
        />
      )}
    </div>
  );
};
