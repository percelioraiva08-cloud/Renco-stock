import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  ArrowDownLeft,
  Save,
  RefreshCw,
  AlertCircle,
  Search,
  Package,
  Calendar,
  Building,
  DollarSign,
  FileText,
  MapPin,
  CheckCircle2,
  Tag,
  Hash,
  ShoppingBag,
  Clock,
  Compass,
  Printer,
} from 'lucide-react';
import {
  EntradaRecord,
  STOCK_CATEGORIES,
  StockCategory,
  StockItem,
  EquipamentoRecord,
  RequisitanteRecord,
  RDARecord,
  RDA_CLASS_OPTIONS,
  UserRole,
} from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { extractRequisitantesFromDatabase, cleanRequestorName, filterRequisitantesByArea } from '../utils/requisitanteUtils';
import { RENCO_PROJECTS, findProject } from '../utils/projectUtils';
import { sheetsService } from '../services/sheetsService';
import { formatUnitaryRDANumber, consolidateUnitaryRDAs, getWarehouseFromRdaNumber } from '../utils/rdaUtils';
import { formatToDDMMYYYY } from '../utils/dateUtils';
import { determineRecordWarehouse, getWarehouseTheme } from '../utils/warehouseUtils';
import { validatePartNumberRealTime } from '../utils/partNumberValidator';
import { buildStockSearchIndex, normalizeSearchCode } from '../utils/smartSearch';
import { ExactStockCard, StockSmartPicker } from './SmartPicker';

interface ModalEntradaProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    entradaOrList:
      | (Partial<EntradaRecord> & { markRdaAsReceived?: boolean; _rdaRowNumber?: number; rdaStatusToApply?: string; rdaOnlyUpdate?: boolean })
      | (Partial<EntradaRecord> & { markRdaAsReceived?: boolean; _rdaRowNumber?: number; rdaStatusToApply?: string; rdaOnlyUpdate?: boolean })[]
  ) => Promise<{ success: boolean; error?: string }>;
  existingStocks: StockItem[];
  allStocks?: StockItem[];
  existingEquipamentos: EquipamentoRecord[];
  existingRequisitantes?: RequisitanteRecord[];
  existingRDAs?: RDARecord[];
  initialRDA?: RDARecord | null;
  requestorDefault: string;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  userRole?: UserRole | string;
}

// Localizações Comuns no Armazém Pemba
const COMMON_WAREHOUSE_LOCATIONS = [
  'ARMAZÉM PEMBA',
  'ARMAZÉM PEMBA - ESTANTE A1',
  'ARMAZÉM PEMBA - ESTANTE A2',
  'ARMAZÉM PEMBA - ESTANTE B1',
  'ARMAZÉM PEMBA - ESTANTE B2',
  'ARMAZÉM PEMBA - ESTANTE C1',
  'ARMAZÉM PEMBA - ESTANTE C2',
  'ARMAZÉM PEMBA - GAVETA 1',
  'ARMAZÉM PEMBA - GAVETA 2',
  'ARMAZÉM PEMBA - PÁTIO / ESTALEIRO',
  'ARMAZÉM PEMBA - CONTENTOR 1',
  'ARMAZÉM PEMBA - CONTENTOR 2',
  'ARMAZÉM PEMBA - OFICINA MECÂNICA',
  'ARMAZÉM PEMBA - LUBRIFICANTES',
  'ARMAZÉM CENTRAL PEMBA',
];

// Fornecedores Comuns
const COMMON_LOCAL_SUPPLIERS = [
  'BARLOWORLD POWER & EQUIPMENT PEMBA',
  'PEMBA AUTO PEÇAS & SERVIÇOS',
  'DISTRIBUIDOR LOCAL PEMBA',
  'SIMATEC PEMBA',
  'AUTO SUECO MOÇAMBIQUE',
  'FERRAGENS & CONSUMÍVEIS DE CABO DELGADO',
  'BAZAR CENTRAL PEMBA',
  'COMPRA LOCAL EM PEMBA',
  'DISTRIBUIDOR MAPUTO',
  'IMPORTAÇÃO DIRETA (ÁFRICA DO SUL)',
  'IMPORTAÇÃO DIRETA (ITÁLIA / EUROPA)',
];

// Locais de Aquisição Oficiais (PURCHASE SITE)
const COMMON_ACQUISITION_LOCATIONS = [
  'ITALY',
  'MAPUTO',
  'NAMPULA',
  'PEMBA',
];

// Estados de Recepção / Status da RDA
const COMMON_RECEPTION_STATUSES = [
  'CANCELED',
  'M.PEDENTE',
  'RECEIVED',
  'SER.PROV',
  'STANDBY',
];

interface RDAItemReceptionState {
  selected: boolean;
  rowNumber?: number;
  description: string;
  partNumber: string;
  brand: string;
  poNo: string;
  supplier: string;
  localAquisicao: string;
  status: string;
  crossRef: string;
  categoria: StockCategory;
  uom: string;
  qtdRequested: number;
  qtdPending: number;
  qtdToReceive: number;
  location: string;
  unitPriceMzn: number;
  unitPriceEur: number;
  fleetNo: string;
  machineModel: string;
  equipmentType: string;
  observations: string;
}

export const ModalEntrada: React.FC<ModalEntradaProps> = ({
  isOpen,
  onClose,
  onSubmit,
  existingStocks = [],
  allStocks = [],
  existingRequisitantes = [],
  existingRDAs = [],
  initialRDA = null,
  requestorDefault,
  activeWarehouseContext = 'PEMBA',
  userRole,
}) => {
  const { t } = useLanguage();

  const stockIndex = useMemo(() => {
    const crossPool =
      allStocks && allStocks.length > 0
        ? allStocks
        : sheetsService.getDatabase().stocks;
    return buildStockSearchIndex(existingStocks, {
      activeWarehouse: activeWarehouseContext,
      crossStocks: crossPool,
    });
  }, [existingStocks, allStocks, activeWarehouseContext]);

  const [matchedDirectStock, setMatchedDirectStock] = useState<StockItem | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  // Modo: 'RDA' (Receber de RDA Pendente) vs 'DIRECT' (Entrada Direta / Avulsa)
  const [entryMode, setEntryMode] = useState<'RDA' | 'DIRECT'>('RDA');

  // Estado de Armazém Selecionado para isolamento estrito das RDAs Pendentes e Requisitantes
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL'>(
    activeWarehouseContext && activeWarehouseContext !== 'ALL' ? activeWarehouseContext : 'PEMBA'
  );

  useEffect(() => {
    if (activeWarehouseContext && activeWarehouseContext !== 'ALL') {
      setSelectedWarehouseFilter(activeWarehouseContext);
    }
  }, [activeWarehouseContext]);

  const unifiedRequisitantes = useMemo(() => {
    const base =
      existingRequisitantes && existingRequisitantes.length > 0
        ? existingRequisitantes
        : extractRequisitantesFromDatabase(sheetsService.getDatabase());
    const targetArea =
      selectedWarehouseFilter !== 'ALL' ? selectedWarehouseFilter : activeWarehouseContext;
    return filterRequisitantesByArea(base, targetArea, { onlyActive: true });
  }, [existingRequisitantes, selectedWarehouseFilter, activeWarehouseContext]);

  // Lista limpa e consolidada de requisitantes da área ativa
  const cleanRequisitanteNames = useMemo(() => {
    const names = new Set<string>();
    unifiedRequisitantes.forEach((r) => {
      const clean = cleanRequestorName(r.nome);
      if (clean) names.add(clean);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [unifiedRequisitantes]);

  // Contagens de RDAs pendentes por armazém para os badges dos seletores
  const warehousePendingCounts = useMemo(() => {
    if (!Array.isArray(existingRDAs) || existingRDAs.length === 0) {
      return { PEMBA: 0, AFUNGI: 0, MAPUTO: 0, ALL: 0 };
    }
    const counts = { PEMBA: 0, AFUNGI: 0, MAPUTO: 0, ALL: 0 };
    const allConsolidated = consolidateUnitaryRDAs(existingRDAs).filter((u) => {
      const statusLower = u.status.toLowerCase();
      if (statusLower.includes('canc') || statusLower.includes('anul')) return false;
      return u.totalQtyPending > 0 || statusLower.includes('pend') || statusLower.includes('espera');
    });

    counts.ALL = allConsolidated.length;
    allConsolidated.forEach((u) => {
      const firstItem = u.items[0] || ({ 'Nº RDA': u.rdaNo } as any);
      const wh = determineRecordWarehouse(firstItem, 'PEMBA');
      if (wh === 'AFUNGI') counts.AFUNGI += 1;
      else if (wh === 'MAPUTO') counts.MAPUTO += 1;
      else counts.PEMBA += 1;
    });

    return counts;
  }, [existingRDAs]);

  // RDAs Unitárias Pendentes agrupadas por Número de RDA (PB001, AF001, MP001, etc.)
  // Reflete estritamente as RDAs pendentes do armazém selecionado
  const pendingUnitaryRDAs = useMemo(() => {
    if (!Array.isArray(existingRDAs) || existingRDAs.length === 0) return [];

    const effectiveWh = selectedWarehouseFilter;

    // Filtra estritamente as RDAs do armazém selecionado/ativo
    const warehouseFilteredRDAs =
      effectiveWh === 'ALL'
        ? existingRDAs
        : existingRDAs.filter((r) => determineRecordWarehouse(r, 'PEMBA') === effectiveWh);

    const consolidated = consolidateUnitaryRDAs(warehouseFilteredRDAs);
    return consolidated.filter((u) => {
      const statusLower = u.status.toLowerCase();
      const isCancelled = statusLower.includes('canc') || statusLower.includes('anul');
      if (isCancelled) return false;

      // Se tiver saldo pendente ou não estiver 100% recebida
      return u.totalQtyPending > 0 || statusLower.includes('pend') || statusLower.includes('espera');
    });
  }, [existingRDAs, selectedWarehouseFilter]);

  // RDA selecionada atualmente (ex: 'PB001')
  const [selectedRdaNo, setSelectedRdaNo] = useState<string>('');
  const [receptionDate, setReceptionDate] = useState<string>(todayStr);
  const [globalStatus, setGlobalStatus] = useState<string>('RECEIVED');
  const [globalLocation, setGlobalLocation] = useState<string>('');
  const [globalPoNo, setGlobalPoNo] = useState<string>('');
  const [globalSupplier, setGlobalSupplier] = useState<string>('BARLOWORLD POWER & EQUIPMENT PEMBA');
  const [globalLocalAquisicao, setGlobalLocalAquisicao] = useState<string>('PEMBA');
  const [requestor, setRequestor] = useState<string>(() => cleanRequestorName(requestorDefault || ''));
  const [project, setProject] = useState<string>('8900 - MANUTENZ. MEZZI CABO DELGADO');
  const [commesseMoz, setCommesseMoz] = useState<string>('MANUTENZ. MEZZI CABO DELGADO');
  const [markRdaAsReceived, setMarkRdaAsReceived] = useState<boolean>(true);

  // Itens da RDA selecionada carregados em linhas organizadas
  const [rdaItems, setRdaItems] = useState<RDAItemReceptionState[]>([]);

  // Pesquisa rápida de RDA
  const [searchRdaQuery, setSearchRdaQuery] = useState<string>('');

  // ESTADO DO MODO ENTRADA DIRETA (AVULSA) COM CAMPOS SEPARADOS
  const [directDescription, setDirectDescription] = useState('');
  const [directPartNumber, setDirectPartNumber] = useState(''); // Part Number separado
  const [directBrand, setDirectBrand] = useState('');           // Marca separada
  const [directPoNo, setDirectPoNo] = useState('');             // Campo da PO
  const [directSupplier, setDirectSupplier] = useState('BARLOWORLD POWER & EQUIPMENT PEMBA'); // Fornecedor
  const [directLocalAquisicao, setDirectLocalAquisicao] = useState('PEMBA');                   // Local de Aquisição
  const [directStatus, setDirectStatus] = useState('RECEBIDA');                                // Estado
  const [directCrossRef, setDirectCrossRef] = useState('');
  const [directClassRda, setDirectClassRda] = useState<string>('CON');
  const [directCategoria, setDirectCategoria] = useState<StockCategory>('CONSUMABLES & GENERAL PARTS');
  const [directQtd, setDirectQtd] = useState<number | ''>(1);
  const [directUom, setDirectUom] = useState('UN');
  const [directLocation, setDirectLocation] = useState('');
  const [directUnitPriceMzn, setDirectUnitPriceMzn] = useState<number | ''>(''); // Preço Unitário MZN
  const [directUnitPriceEur, setDirectUnitPriceEur] = useState<number | ''>('');
  const [directFleetNo, setDirectFleetNo] = useState('');
  const [directMachineModel, setDirectMachineModel] = useState('');
  const [directObservations, setDirectObservations] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Carrega os itens da RDA selecionada
  const loadRDAItems = (targetRdaNo: string) => {
    const foundRda = pendingUnitaryRDAs.find((u) => u.rdaNo === targetRdaNo || u.rawNo === targetRdaNo);
    if (!foundRda) {
      setRdaItems([]);
      return;
    }

    setSelectedRdaNo(foundRda.rdaNo);

    // Requisitante limpo (apenas nome, sem parênteses nem cargos adicionais)
    if (foundRda.requestor) {
      setRequestor(cleanRequestorName(foundRda.requestor));
    }

    // Projeto (extrai código + nome se reconhecido, senão preserva e limpa commesseMoz)
    if (foundRda.project) {
      const pMatch = findProject(foundRda.project);
      if (pMatch) {
        setProject(`${pMatch.code} - ${pMatch.name}`);
        setCommesseMoz(pMatch.name);
      } else {
        setProject(foundRda.project);
        setCommesseMoz('');
      }
    }

    // Identifica PO e Fornecedor padrão dos itens
    const detectedPo =
      foundRda.items.find((it) => it['PO Nº'] || (it as any)['Nº PO'])?.['PO Nº'] ||
      (foundRda.items[0] as any)?.['Nº PO'] ||
      '';
    if (detectedPo) {
      setGlobalPoNo(detectedPo);
    }

    const detectedSupplier =
      foundRda.items.find((it) => it['SUPPLIER NAME'] || (it as any)['FORNECEDOR LOCAL'] || it['PURCHASE SITE'])?.[
        'SUPPLIER NAME'
      ] ||
      (foundRda.items[0] as any)?.['FORNECEDOR LOCAL'] ||
      '';
    if (detectedSupplier) {
      setGlobalSupplier(detectedSupplier);
    }

    const detectedLocalAq =
      foundRda.items.find((it) => (it as any)['LOCAL DE AQUISIÇÃO'] || it['PURCHASE SITE'])?.[
        'PURCHASE SITE'
      ] ||
      (foundRda.items[0] as any)['LOCAL DE AQUISIÇÃO'] ||
      'PEMBA';
    if (detectedLocalAq) {
      setGlobalLocalAquisicao(detectedLocalAq);
    }

    const rdaWh = getWarehouseFromRdaNumber(targetRdaNo || foundRda.rdaNo);
    const defaultWarehouseLoc = rdaWh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : rdaWh === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';
    setGlobalLocation(defaultWarehouseLoc);

    // Mapeia cada linha da RDA para uma linha estruturada com P/N, Marca, PO, Fornecedor e Local de Aquisição
    const mappedItems: RDAItemReceptionState[] = foundRda.items.map((it) => {
      const reqQty = Number(it['QTD REQUESTED']) || Number((it as any).QTD) || 1;
      const recQty = Number(it['QTD RECEIVED']) || 0;
      const pendQty = Number(it['QTD PENDING']) ?? Math.max(0, reqQty - recQty);
      const pn = String(it['N.S PART NUMBER'] || (it as any)['N.S / PART NUMBER'] || (it as any)['PART NUMBER'] || '').trim();
      const br = String(it['BRAND'] || '').trim();

      // Localização alinhada ao armazém da RDA (preserva localização já registada na RDA se existir)
      let crossRefVal = (it as any)['CROSS REFERENCE'] || '';
      const existingLoc = String(it['LOCATION'] || '').trim();
      let locVal = existingLoc && existingLoc !== '-' && existingLoc !== 'N/A' ? existingLoc : defaultWarehouseLoc;

      if (pn) {
        const normPn = normalizeSearchCode(pn);
        const stockMatch = normPn ? stockIndex.byPn.get(normPn)?.[0]?.item : undefined;
        if (stockMatch && !crossRefVal && stockMatch['CROSS REFERENCE']) {
          crossRefVal = stockMatch['CROSS REFERENCE'];
        }
      }

      return {
        selected: pendQty > 0 || recQty === 0,
        rowNumber: it._rowNumber,
        description: it['DESCRIPTION / SHORT TEXT'] || t('modals.materialNoDescLower'),
        partNumber: pn,
        brand: br,
        poNo: String(it['PO Nº'] || (it as any)['Nº PO'] || detectedPo || '').trim(),
        supplier: String(it['SUPPLIER NAME'] || (it as any)['FORNECEDOR LOCAL'] || detectedSupplier || globalSupplier || '').trim(),
        localAquisicao: String((it as any)['LOCAL DE AQUISIÇÃO'] || it['PURCHASE SITE'] || detectedLocalAq || globalLocalAquisicao || 'PEMBA').trim(),
        status: (it.STATUS && COMMON_RECEPTION_STATUSES.includes(String(it.STATUS).trim().toUpperCase())) ? String(it.STATUS).trim().toUpperCase() : (globalStatus || 'RECEIVED'),
        crossRef: crossRefVal,
        categoria: (it['CATEGORIA'] as StockCategory) || 'CONSUMABLES & GENERAL PARTS',
        uom: it['UN. M'] || 'UN',
        qtdRequested: reqQty,
        qtdPending: pendQty > 0 ? pendQty : reqQty,
        qtdToReceive: pendQty > 0 ? pendQty : reqQty,
        location: locVal,
        unitPriceMzn: Number(it['UNIT PRICE MZN']) || 0,
        unitPriceEur: Number(it['UNIT PRICE EUR']) || 0,
        fleetNo: it['FLEET Nº'] || '',
        machineModel: it['MACHINE BRAND & MODEL'] || '',
        equipmentType: it['TYPE OF EQUIPMENT'] || '',
        observations: '',
      };
    });

    setRdaItems(mappedItems);
  };

  // Inicializa com a primeira RDA pendente do armazém selecionado ou com initialRDA
  useEffect(() => {
    if (!isOpen) return;
    if (initialRDA) {
      setEntryMode('RDA');
      const norm = formatUnitaryRDANumber(initialRDA['Nº RDA']).normalized || initialRDA['Nº RDA'];
      loadRDAItems(norm);
    } else if (pendingUnitaryRDAs.length > 0) {
      const currentValid = pendingUnitaryRDAs.some(
        (u) => u.rdaNo === selectedRdaNo || u.rawNo === selectedRdaNo
      );
      if (!currentValid) {
        loadRDAItems(pendingUnitaryRDAs[0].rdaNo);
      }
    } else {
      setSelectedRdaNo('');
      setRdaItems([]);
    }
  }, [initialRDA, isOpen, selectedWarehouseFilter, pendingUnitaryRDAs]);

  // RDAs filtradas pela busca rápida
  const filteredRDAList = useMemo(() => {
    const q = searchRdaQuery.trim().toLowerCase();
    if (!q) return pendingUnitaryRDAs;

    return pendingUnitaryRDAs.filter((u) => {
      const matchNo = u.rdaNo.toLowerCase().includes(q) || u.rawNo.toLowerCase().includes(q);
      const matchReq = u.requestor.toLowerCase().includes(q);
      const matchMat = u.itemsSummary.toLowerCase().includes(q);
      return matchNo || matchReq || matchMat;
    });
  }, [pendingUnitaryRDAs, searchRdaQuery]);

  // Atualizar campo em um item específico da lista de RDA
  const handleUpdateRdaItem = (index: number, field: keyof RDAItemReceptionState, value: any) => {
    setRdaItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  // Aplicar localização para todos os itens selecionados
  const handleApplyGlobalLocation = (newLoc: string) => {
    setGlobalLocation(newLoc);
    setRdaItems((prev) =>
      prev.map((it) => ({
        ...it,
        location: newLoc,
      }))
    );
  };

  // Aplicar PO para todos os itens
  const handleApplyGlobalPo = (newPo: string) => {
    setGlobalPoNo(newPo);
    setRdaItems((prev) =>
      prev.map((it) => ({
        ...it,
        poNo: newPo,
      }))
    );
  };

  // Aplicar Fornecedor para todos os itens
  const handleApplyGlobalSupplier = (newSup: string) => {
    setGlobalSupplier(newSup);
    setRdaItems((prev) =>
      prev.map((it) => ({
        ...it,
        supplier: newSup,
      }))
    );
  };

  // Aplicar Local de Aquisição para todos os itens
  const handleApplyGlobalLocalAquisicao = (newLocAq: string) => {
    setGlobalLocalAquisicao(newLocAq);
    setRdaItems((prev) =>
      prev.map((it) => ({
        ...it,
        localAquisicao: newLocAq,
      }))
    );
  };

  // Aplicar Estado / Status para todos os itens
  const handleApplyGlobalStatus = (newStatus: string) => {
    setGlobalStatus(newStatus);
    setRdaItems((prev) =>
      prev.map((it) => ({
        ...it,
        status: newStatus,
      }))
    );
  };

  // Selecionar / Desmarcar todos os itens
  const handleToggleSelectAll = (checked: boolean) => {
    setRdaItems((prev) => prev.map((it) => ({ ...it, selected: checked })));
  };

  const selectedCount = rdaItems.filter((it) => it.selected && it.qtdToReceive > 0).length;

  const totalReceptionValueMzn = useMemo(() => {
    return rdaItems
      .filter((it) => it.selected && it.qtdToReceive > 0)
      .reduce((acc, it) => acc + (Number(it.qtdToReceive) || 0) * (Number(it.unitPriceMzn) || 0), 0);
  }, [rdaItems]);

  // Submissão do Formulário
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage('');

    try {
      if (entryMode === 'RDA') {
        const itemsToReceive = rdaItems.filter((it) => it.selected && Number(it.qtdToReceive) > 0);

        if (itemsToReceive.length === 0) {
          setErrorMessage(t('modals.errSelectOneItemGt0'));
          setIsSubmitting(false);
          isSubmittingRef.current = false;
          return;
        }

        for (const it of itemsToReceive) {
          const qty = Number(it.qtdToReceive);
          if (isNaN(qty) || qty <= 0) {
            setErrorMessage(`A quantidade deve ser numérica e superior a zero para o item "${it.description || it.partNumber}".`);
            setIsSubmitting(false);
            isSubmittingRef.current = false;
            return;
          }
          if (!it.location || !it.location.trim()) {
            setErrorMessage(`A localização no armazém é obrigatória e não pode estar vazia para o item "${it.description || it.partNumber}".`);
            setIsSubmitting(false);
            isSubmittingRef.current = false;
            return;
          }
        }

        const projMatch = findProject(project) || findProject(commesseMoz);
        const rawProjDigits =
          String(project || '').match(/\b\d{3,6}\b/)?.[0] ||
          String(project || '').replace(/[^\d]/g, '');
        const cleanComissaNo =
          rawProjDigits ||
          projMatch?.code ||
          String(commesseMoz || '').match(/\b\d{3,6}\b/)?.[0] ||
          String(commesseMoz || '').replace(/[^\d]/g, '') ||
          String(project || '').split('-')[0].trim() ||
          '8900';

        // Determina o armazém alvo da operação
        const targetWh = (activeWarehouseContext !== 'ALL' ? activeWarehouseContext : null) || getWarehouseFromRdaNumber(selectedRdaNo) || 'PEMBA';
        const defaultLoc = targetWh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : targetWh === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';
        const nowTs = Date.now();

        const formattedRecDate = formatToDDMMYYYY(receptionDate);
        const batchPayload: (Partial<EntradaRecord> & {
          markRdaAsReceived?: boolean;
          _rdaRowNumber?: number;
          rdaStatusToApply?: string;
          rdaOnlyUpdate?: boolean;
        })[] = itemsToReceive.map((it, idx) => ({
          _id: `rda_upd_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
          _requestId: `REQ_RDA_${nowTs}_${idx}`,
          rdaOnlyUpdate: true,
          warehouse_id: targetWh,
          'DATA RECEPÇÃO': formattedRecDate,
          'RECEPTION DATE': formattedRecDate,
          REQUESTOR: cleanRequestorName(requestor),
          'Nº RDA': selectedRdaNo,
          'CLASS RDA': (it as any)['CLASS RDA'] || 'CON',
          'CLASS': (it as any)['CLASS RDA'] || 'CON',
          'Nº PO': it.poNo || globalPoNo,
          'PO Nº': it.poNo || globalPoNo,
          PROJECT: cleanComissaNo,
          COMISSA: cleanComissaNo,
          'COMMESSE MOZ': cleanComissaNo,
          'DESCRIPTION / SHORT TEXT': it.description,
          BRAND: it.brand,
          'N.S / PART NUMBER': it.partNumber,
          'N.S PART NUMBER': it.partNumber,
          'MACHINE BRAND & MODEL': it.machineModel,
          'TYPE OF EQUIPMENT': it.equipmentType,
          QTD: Number(it.qtdToReceive),
          'QTD RECEIVED': Number(it.qtdToReceive),
          'UN. M': it.uom,
          'FLEET Nº': it.fleetNo,
          CATEGORIA: it.categoria,
          LOCATION: it.location && it.location.trim() ? it.location.trim() : defaultLoc,
          'UNIT PRICE MZN': Number(it.unitPriceMzn) || 0,
          'TOTAL PRICE MZN': (Number(it.unitPriceMzn) || 0) * Number(it.qtdToReceive),
          'UNIT PRICE EUR': Number(it.unitPriceEur) || 0,
          'TOTAL PRICE EUR': (Number(it.unitPriceEur) || 0) * Number(it.qtdToReceive),
          SUPPLIER: it.supplier || globalSupplier,
          'SUPPLIER NAME': it.supplier || globalSupplier,
          'FORNECEDOR LOCAL': it.supplier || globalSupplier,
          'LOCAL DE AQUISIÇÃO': it.localAquisicao || globalLocalAquisicao,
          'PURCHASE SITE': it.localAquisicao || globalLocalAquisicao || it.supplier || globalSupplier,
          'CROSS REFERENCE': it.crossRef,
          STATUS: it.status || globalStatus || 'RECEIVED',
          OBSERVATIONS: it.observations ? String(it.observations).trim() : '',
          markRdaAsReceived: markRdaAsReceived,
          rdaStatusToApply: it.status || globalStatus || 'RECEIVED',
          _rdaRowNumber: it.rowNumber,
        }));

        const res = await onSubmit(batchPayload.length === 1 ? batchPayload[0] : batchPayload);

        if (res.success) {
          onClose();
        } else {
          setErrorMessage(res.error || t('modals.errRegisterRdaEntry'));
        }
      } else {
        // Modo Direto (Avulso)
        if (!directDescription.trim() && !directPartNumber.trim()) {
          setErrorMessage(t('modals.errProvideDescOrPn'));
          return;
        }
        if (!directQtd || Number(directQtd) <= 0) {
          setErrorMessage(t('modal.errorQtyPositive'));
          return;
        }

        const targetWh = (activeWarehouseContext !== 'ALL' ? activeWarehouseContext : null) || 'PEMBA';
        const defaultLoc = targetWh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : targetWh === 'MAPUTO' ? 'ARMAZÉM MAPUTO' : 'ARMAZÉM PEMBA';
        const nowTs = Date.now();
        const randId = Math.random().toString(36).slice(2, 7);

        const singlePayload: Partial<EntradaRecord> = {
          _id: `ent_avulsa_${nowTs}_${randId}`,
          _requestId: `REQ_ENT_${nowTs}_${randId}`,
          warehouse_id: targetWh,
          DATE: formatToDDMMYYYY(receptionDate),
          'DATA RECEPÇÃO': formatToDDMMYYYY(receptionDate),
          'RECEPTION DATE': formatToDDMMYYYY(receptionDate),
          'TYPE OPERATION': 'INPUT',
          REQUESTOR: cleanRequestorName(requestor),
          'Nº RDA': '',
          'CLASS RDA': directClassRda || 'CON',
          'CLASS': directClassRda || 'CON',
          'Nº PO': directPoNo,
          'PO Nº': directPoNo,
          PROJECT: project,
          'DESCRIPTION / SHORT TEXT': directDescription,
          BRAND: directBrand,
          'N.S / PART NUMBER': directPartNumber,
          'MACHINE BRAND & MODEL': directMachineModel,
          QTD: Number(directQtd),
          'UN. M': directUom,
          'FLEET Nº': directFleetNo,
          CATEGORIA: directCategoria,
          LOCATION: directLocation && directLocation.trim() ? directLocation.trim() : defaultLoc,
          'UNIT PRICE MZN': Number(directUnitPriceMzn) || 0,
          'TOTAL PRICE MZN': (Number(directQtd) || 0) * (Number(directUnitPriceMzn) || 0),
          'UNIT PRICE EUR': Number(directUnitPriceEur) || 0,
          'TOTAL PRICE EUR': (Number(directQtd) || 0) * (Number(directUnitPriceEur) || 0),
          SUPPLIER: directSupplier,
          'FORNECEDOR LOCAL': directSupplier,
          'LOCAL DE AQUISIÇÃO': directLocalAquisicao,
          'PURCHASE SITE': directLocalAquisicao || directSupplier,
          'COMMESSE MOZ': commesseMoz,
          'CROSS REFERENCE': directCrossRef,
          STATUS: directStatus || 'RECEBIDA',
          OBSERVATIONS: directObservations,
        };

        const res = await onSubmit(singlePayload);

        if (res.success) {
          onClose();
        } else {
          setErrorMessage(res.error || t('modal.errorSaveEntrada'));
        }
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-3 bg-black/75 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-6xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-2 transition-all flex flex-col max-h-[92vh]">
        {/* Modal Header Compacto */}
        <div className="flex items-center justify-between px-3.5 py-2 bg-linear-to-r from-emerald-700 via-teal-700 to-slate-900 text-white shadow-xs shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center border border-white/20 shrink-0">
              <ArrowDownLeft className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-white leading-tight">
                  {entryMode === 'RDA'
                    ? t('modals.entryByRdaOnlySheet')
                    : t('modals.materialEntryPlusStock')}
                </h3>
                {pendingUnitaryRDAs.length > 0 && (
                  <span className="text-[9.5px] bg-white/20 text-emerald-100 font-mono font-bold px-1.5 py-0.5 rounded-full border border-white/20">
                    {pendingUnitaryRDAs.length} RDAs
                  </span>
                )}
              </div>
              <p className="text-[10px] text-emerald-100/90 hidden sm:block">
                {entryMode === 'RDA'
                  ? t('modals.updatesOnlyRdaSheet')
                  : t('modals.entryModalSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Alternador de Modo: Por RDA vs Entrada Avulsa */}
            <div className="flex items-center bg-black/25 p-0.5 rounded-lg border border-white/10 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setEntryMode('RDA')}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  entryMode === 'RDA' ? 'bg-white text-emerald-950 shadow-xs' : 'text-white/80 hover:text-white'
                }`}
              >
                {t('modals.byRdaEmoji')}</button>
              <button
                type="button"
                onClick={() => setEntryMode('DIRECT')}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  entryMode === 'DIRECT' ? 'bg-white text-emerald-950 shadow-xs' : 'text-white/80 hover:text-white'
                }`}
              >
                {t('modals.directEntry')}</button>
            </div>

            <button
              onClick={onClose}
              className="p-1 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 transition cursor-pointer"
              title={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body com rolagem suave */}
        <form onSubmit={handleSubmit} className="p-2.5 sm:p-3.5 space-y-2.5 overflow-y-auto flex-1 text-xs">
          {errorMessage && (
            <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* MODO 1: RECEBER POR NÚMERO DE RDA (PB001, PB002...) */}
          {entryMode === 'RDA' ? (
            <div className="space-y-2.5">
              {/* 1. Painel de Cabeçalho: RDA, Data Recepção, Estado, PO, Fornecedor, Local Aquisição */}
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-700/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Seletor do Armazém da RDA */}
                  <div className="flex items-center gap-1 bg-slate-200/80 dark:bg-slate-800 p-0.5 rounded-lg text-[10px] font-bold shrink-0">
                    {(['PEMBA', 'AFUNGI', 'MAPUTO', 'ALL'] as const).map((whKey) => {
                      const isActive = selectedWarehouseFilter === whKey;
                      const count = warehousePendingCounts[whKey];
                      const label =
                        whKey === 'PEMBA'
                          ? `🏛️ Pemba (${count})`
                          : whKey === 'AFUNGI'
                          ? `🌊 Afungi (${count})`
                          : whKey === 'MAPUTO'
                          ? `🏙️ Maputo (${count})`
                          : `🇲ℤ Todas (${count})`;
                      return (
                        <button
                          key={whKey}
                          type="button"
                          onClick={() => {
                            setSelectedWarehouseFilter(whKey);
                            setSelectedRdaNo('');
                          }}
                          className={`px-2 py-0.5 rounded-md transition cursor-pointer flex items-center gap-1 ${
                            isActive
                              ? 'bg-emerald-600 text-white shadow-xs font-black'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Seletor do Número de RDA */}
                  <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                    <span className="font-bold text-slate-800 dark:text-slate-200 uppercase tracking-tight text-[11px] shrink-0">
                      {t('b4a.rdaNumColon')}</span>
                    <select
                      value={selectedRdaNo}
                      onChange={(e) => loadRDAItems(e.target.value)}
                      className="flex-1 bg-white dark:bg-slate-900 border-2 border-emerald-500 rounded-lg px-2 py-1 font-mono font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500 text-xs shadow-2xs cursor-pointer"
                    >
                      <option value="">
                        {pendingUnitaryRDAs.length === 0
                          ? `-- Sem RDAs Pendentes em ${selectedWarehouseFilter === 'ALL' ? 'Moçambique' : selectedWarehouseFilter} --`
                          : `-- Selecione a RDA Pendente de ${selectedWarehouseFilter === 'ALL' ? 'Moçambique' : selectedWarehouseFilter} (${pendingUnitaryRDAs.length}) --`}
                      </option>
                      {filteredRDAList.map((u) => (
                        <option key={u.rdaNo} value={u.rdaNo}>
                          [{u.rdaNo}] ({u.itemsCount} {u.itemsCount === 1 ? 'item' : 'itens'}) • {u.requestor || t('modals.noRequestorShort')} ({u.status})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Campo de Busca Rápida de RDA */}
                  <div className="relative w-36 sm:w-44">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchRdaQuery}
                      onChange={(e) => setSearchRdaQuery(e.target.value)}
                      placeholder={t('modals.filterPbDots')}
                      className="w-full pl-6 pr-2 py-1 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none font-mono"
                    />
                  </div>
                </div>

                {/* Linha 1 de Metadados: Data de Recepção, Estado a Atualizar e Nº PO */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200 dark:border-slate-700 text-[11px]">
                  {/* DATA DE RECEPÇÃO */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-emerald-600" />
                        {t('modals.receiptDateUpperColon')}</span>
                      <button
                        type="button"
                        onClick={() => setReceptionDate(todayStr)}
                        className="text-[9px] text-emerald-600 font-bold hover:underline cursor-pointer"
                      >
                        {t('common.today')}</button>
                    </div>
                    <input
                      type="date"
                      value={receptionDate}
                      onChange={(e) => setReceptionDate(e.target.value)}
                      required
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-mono font-bold text-slate-900 dark:text-white focus:border-emerald-500 outline-none"
                    />
                  </div>

                  {/* ESTADO A ATUALIZAR */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                        {t('modals.updateStatusUpper')}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalStatus(globalStatus)}
                        className="text-[9px] text-emerald-600 font-bold hover:underline cursor-pointer"
                        title={t('modals.applyStatusAll')}
                      >
                        {t('modals.applyToAll')}</button>
                    </div>
                    <select
                      value={globalStatus}
                      onChange={(e) => handleApplyGlobalStatus(e.target.value)}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-bold text-emerald-800 dark:text-emerald-300 focus:border-emerald-500 outline-none"
                    >
                      {COMMON_RECEPTION_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Nº PO (ORDEM DE COMPRA) */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <Hash className="w-3 h-3 text-blue-600" />
                        {t('modals.poNoOrderUpperColon')}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalPo(globalPoNo)}
                        className="text-[9px] text-blue-600 font-bold hover:underline cursor-pointer"
                        title={t('modals.applyPoAll')}
                      >
                        {t('modals.applyToAll')}</button>
                    </div>
                    <input
                      type="text"
                      value={globalPoNo}
                      onChange={(e) => handleApplyGlobalPo(e.target.value)}
                      placeholder="Ex: PO-2026-089"
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-mono font-bold text-slate-900 dark:text-white focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* Linha 2 de Metadados: Fornecedor, Local de Aquisição, Localização */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                  {/* FORNECEDOR */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <ShoppingBag className="w-3 h-3 text-purple-600" />
                        {t('modals.supplierUpperColon')}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalSupplier(globalSupplier)}
                        className="text-[9px] text-purple-600 font-bold hover:underline cursor-pointer"
                        title={t('modals.applySupplierAll')}
                      >
                        {t('modals.applyToAll')}</button>
                    </div>
                    <input
                      type="text"
                      list="common-local-suppliers-list"
                      value={globalSupplier}
                      onChange={(e) => handleApplyGlobalSupplier(e.target.value)}
                      placeholder="Ex: Barloworld Pemba, Auto Sueco..."
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-semibold text-slate-900 dark:text-white focus:border-purple-500 outline-none"
                    />
                    <datalist id="common-local-suppliers-list">
                      {COMMON_LOCAL_SUPPLIERS.map((sup) => (
                        <option key={sup} value={sup} />
                      ))}
                    </datalist>
                  </div>

                  {/* LOCAL DE AQUISIÇÃO */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <Compass className="w-3 h-3 text-indigo-600" />
                        {t('modals.purchaseSiteUpperColon')}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalLocalAquisicao(globalLocalAquisicao)}
                        className="text-[9px] text-indigo-600 font-bold hover:underline cursor-pointer"
                        title={t('modals.applyPurchaseLocAll')}
                      >
                        {t('modals.applyToAll')}</button>
                    </div>
                    <input
                      type="text"
                      list="common-acquisition-locations-list"
                      value={globalLocalAquisicao}
                      onChange={(e) => handleApplyGlobalLocalAquisicao(e.target.value)}
                      placeholder={t('b5.phLocationsOriginEllipsis')}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-semibold text-slate-900 dark:text-white focus:border-indigo-500 outline-none"
                    />
                    <datalist id="common-acquisition-locations-list">
                      {COMMON_ACQUISITION_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>

                  {/* LOCALIZAÇÃO NO ARMAZÉM */}
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-600 dark:text-slate-300 font-bold text-[10px] flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-600" />
                        {t('modals.warehouseLocUpperColon')}</span>
                      <button
                        type="button"
                        onClick={() => handleApplyGlobalLocation(globalLocation)}
                        className="text-[9px] text-emerald-600 font-bold hover:underline cursor-pointer"
                        title={t('modals.applyLocAll')}
                      >
                        {t('modals.applyToAll')}</button>
                    </div>
                    <input
                      type="text"
                      list="warehouse-locations-list"
                      value={globalLocation}
                      onChange={(e) => handleApplyGlobalLocation(e.target.value)}
                      placeholder={t('modals.blankOptional')}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-bold text-slate-900 dark:text-white"
                    />
                    <datalist id="warehouse-locations-list">
                      {COMMON_WAREHOUSE_LOCATIONS.map((loc) => (
                        <option key={loc} value={loc} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {/* Linha 3 de Metadados: Requisitante e Projeto */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[10px] font-semibold mb-0.5">
                      {t('modals.requestorUpperColon')}</span>
                    <input
                      type="text"
                      list="entrada-modal-req-list"
                      value={requestor}
                      onChange={(e) => setRequestor(cleanRequestorName(e.target.value))}
                      placeholder={t('modals.requestorNameLower')}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-medium text-slate-900 dark:text-white"
                    />
                    <datalist id="entrada-modal-req-list">
                      {cleanRequisitanteNames.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block text-[10px] font-semibold mb-0.5">
                      {t('modals.projectCommesseUpper')}</span>
                    <input
                      type="text"
                      list="entrada-modal-proj-list"
                      value={project}
                      onChange={(e) => {
                        const val = e.target.value;
                        const p = findProject(val);
                        if (p) {
                          setProject(`${p.code} - ${p.name}`);
                          setCommesseMoz(p.name);
                        } else {
                          setProject(val);
                        }
                      }}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1 font-medium text-slate-900 dark:text-white"
                    />
                    <datalist id="entrada-modal-proj-list">
                      {RENCO_PROJECTS.map((p) => (
                        <option key={p.code} value={`${p.code} - ${p.name}`} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              {/* 2. TABELA ORGANIZADA EM FILAS COM CAMPOS SEPARADOS */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between px-1 gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">
                      {t('rdaTracking.rdaItems')} {selectedRdaNo || t('modals.selectedFem')} ({rdaItems.length})
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 hidden sm:inline">
                      {t('modals.separatedFieldsHint')}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const printWindow = window.open('', '_blank');
                        if (!printWindow) return;
                        const rowsHtml = rdaItems.map((it, i) => `
                          <tr>
                            <td class="center">${i + 1}</td>
                            <td>${it.description}</td>
                            <td><code>${it.partNumber || '--'}</code></td>
                            <td>${it.brand || '--'}</td>
                            <td>${it.poNo || globalPoNo || '--'}</td>
                            <td class="center">${it.qtdRequested}</td>
                            <td class="center"></td>
                            <td class="center"></td>
                            <td>${it.uom}</td>
                            <td></td>
                          </tr>
                        `).join('');

                        const html = `
                          <html>
                            <head>
                              <title>Impressão RDA ${selectedRdaNo || 'Geral'}</title>
                              <style>
                                body { font-family: Arial, sans-serif; font-size: 11px; color: #111; margin: 20px; }
                                h2 { margin-bottom: 5px; color: #dc2626; }
                                .meta { margin-bottom: 15px; font-size: 12px; }
                                table { width: 100%; border-collapse: collapse; margin-top: 10px; }
                                th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
                                th { background-color: #fee2e2; font-weight: bold; color: #991b1b; }
                                .right { text-align: right; }
                                .center { text-align: center; }
                                .footer { margin-top: 30px; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
                              </style>
                            </head>
                            <body>
                              <h2>ARMAZÉM PEMBA | RENCO • REQUISIÇÃO DE COMPRA (RDA)</h2>
                              <div class="meta">
                                <strong>Nº RDA:</strong> ${selectedRdaNo || 'N/A'} | 
                                <strong>Data de Recepção:</strong> ${receptionDate} | 
                                <strong>Requisitante:</strong> ${requestor || 'N/A'} | 
                                <strong>Projeto:</strong> ${project}
                              </div>
                              <table>
                                <thead>
                                  <tr>
                                    <th class="center">#</th>
                                    <th>Descrição do Material</th>
                                    <th>Part Number</th>
                                    <th>Marca</th>
                                    <th>Nº PO</th>
                                    <th class="center">Qtd Req.</th>
                                    <th class="center">Qtd Pend.</th>
                                    <th class="center">Qtd a Receber</th>
                                    <th>Un. M</th>
                                    <th>Localização</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  ${rowsHtml}
                                </tbody>
                              </table>
                              <div class="footer">
                                <span>Documento gerado pelo Sistema de Gestão de Stock - Armazém Pemba</span>
                                <span>Data de Impressão: ${new Date().toLocaleString()}</span>
                              </div>
                              <script>window.print();</script>
                            </body>
                          </html>
                        `;
                        printWindow.document.write(html);
                        printWindow.document.close();
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-md text-[10px] font-bold shadow-2xs transition cursor-pointer mr-2"
                      title={t('modals.printSelectedRdaItems')}
                    >
                      <Printer className="w-3 h-3" />
                      <span>{t('modals.printRda')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleSelectAll(true)}
                      className="text-[10px] font-bold text-emerald-600 hover:underline cursor-pointer"
                    >
                      {t('modals.selectAll')}</button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      onClick={() => handleToggleSelectAll(false)}
                      className="text-[10px] font-bold text-slate-500 hover:underline cursor-pointer"
                    >
                      {t('modals.uncheckAll')}</button>
                  </div>
                </div>

                {rdaItems.length > 0 ? (
                  <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-2xs bg-white dark:bg-slate-900">
                    <div className="overflow-x-auto max-h-[44vh]">
                      <table className="w-full text-left border-collapse text-[11px] min-w-[1450px]">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-10 text-[9.5px] font-bold uppercase tracking-wider">
                            <th className="p-1.5 text-center w-7">✓</th>
                            <th className="p-1.5 min-w-[180px]">{t('saidas.materialDescription')}</th>
                            {/* PART NUMBER E MARCA EM DOIS CAMPOS SEPARADOS */}
                            <th className="p-1.5 min-w-[125px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                              Part Number (P/N)
                            </th>
                            <th className="p-1.5 min-w-[110px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                              {t('ops.brandParen')}</th>
                            {/* CAMPO DA PO */}
                            <th className="p-1.5 min-w-[110px] bg-blue-50/70 dark:bg-blue-950/20 text-blue-900 dark:text-blue-300">
                              {t('ops.poNoShort')}</th>
                            {/* FORNECEDOR E LOCAL DE AQUISIÇÃO */}
                            <th className="p-1.5 min-w-[130px] bg-purple-50/60 dark:bg-purple-950/20 text-purple-900 dark:text-purple-300">
                              {t('inv.supplier')}</th>
                            <th className="p-1.5 min-w-[120px] bg-indigo-50/60 dark:bg-indigo-950/20 text-indigo-900 dark:text-indigo-300">
                              {t('ops.purchaseLocationShort')}</th>
                            <th className="p-1.5 text-center w-16">{t('modals.qtyPendShort')}</th>
                            <th className="p-1.5 text-center w-24 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                              {t('modals.qtyToReceive')}</th>
                            {/* OS PREÇOS */}
                            <th className="p-1.5 text-right min-w-[95px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                              {t('table.unitPriceMzn')}</th>
                            <th className="p-1.5 text-right min-w-[100px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                              {t('table.totalPriceMzn')}</th>
                            {/* ATUALIZAR ESTADO */}
                            <th className="p-1.5 min-w-[105px] text-center bg-teal-50/70 dark:bg-teal-950/20 text-teal-900 dark:text-teal-200">
                              {t('audit.status')}</th>
                            <th className="p-1.5 min-w-[130px]">{t('audit.location')}</th>
                            <th className="p-1.5 min-w-[110px]">Cross Ref</th>
                            <th className="p-1.5 min-w-[130px]">{t('inv.notes')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {rdaItems.map((item, idx) => {
                            const lineTotalMzn = (Number(item.qtdToReceive) || 0) * (Number(item.unitPriceMzn) || 0);

                            return (
                              <tr
                                key={idx}
                                className={`transition ${
                                  item.selected
                                    ? 'bg-emerald-50/30 dark:bg-emerald-950/15 hover:bg-emerald-50/60'
                                    : 'opacity-50 bg-slate-50/50 hover:opacity-80'
                                }`}
                              >
                                {/* Checkbox */}
                                <td className="p-1.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={item.selected}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'selected', e.target.checked)}
                                    className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300 cursor-pointer"
                                  />
                                </td>

                                {/* Descrição */}
                                <td className="p-1.5">
                                  <StockSmartPicker
                                    value={item.description}
                                    onChange={(val) => handleUpdateRdaItem(idx, 'description', val)}
                                    onSelectStock={(found) => {
                                      setRdaItems((prev) => {
                                        const copy = [...prev];
                                        const cur = copy[idx];
                                        if (!cur) return prev;
                                        copy[idx] = {
                                          ...cur,
                                          description: found['DESCRIPTION / SHORT TEXT'] || cur.description,
                                          partNumber: found['N.S / PART NUMBER'] || cur.partNumber,
                                          brand: found['BRAND'] || cur.brand,
                                          crossRef: found['CROSS REFERENCE'] || cur.crossRef,
                                          uom: found['UN. M'] || cur.uom,
                                          categoria: (found['CATEGORIA'] as StockCategory) || cur.categoria,
                                          location: found['LOCATION'] || cur.location,
                                        };
                                        return copy;
                                      });
                                    }}
                                    stockIndex={stockIndex}
                                    displayMode="DESCRIPTION"
                                    placeholder={t('modals.materialDescDots')}
                                    inputClassName="w-full font-semibold text-slate-900 dark:text-white bg-transparent border-b border-transparent hover:border-slate-300 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-800 rounded px-1 pr-6 py-0.5 outline-none text-[11px]"
                                  />
                                </td>

                                {/* PART NUMBER (CAMPO SEPARADO) */}
                                <td className="p-1.5 bg-slate-50/70 dark:bg-slate-800/40">
                                  <StockSmartPicker
                                    value={item.partNumber}
                                    onChange={(val) => handleUpdateRdaItem(idx, 'partNumber', val)}
                                    onSelectStock={(found) => {
                                      setRdaItems((prev) => {
                                        const copy = [...prev];
                                        const cur = copy[idx];
                                        if (!cur) return prev;
                                        copy[idx] = {
                                          ...cur,
                                          partNumber: found['N.S / PART NUMBER'] || cur.partNumber,
                                          description: found['DESCRIPTION / SHORT TEXT'] || cur.description,
                                          brand: found['BRAND'] || cur.brand,
                                          crossRef: found['CROSS REFERENCE'] || cur.crossRef,
                                          uom: found['UN. M'] || cur.uom,
                                          categoria: (found['CATEGORIA'] as StockCategory) || cur.categoria,
                                          location: found['LOCATION'] || cur.location,
                                        };
                                        return copy;
                                      });
                                    }}
                                    onAutoExactStock={(found) => {
                                      setRdaItems((prev) => {
                                        const copy = [...prev];
                                        const cur = copy[idx];
                                        if (!cur) return prev;
                                        copy[idx] = {
                                          ...cur,
                                          brand: cur.brand || found['BRAND'] || '',
                                          crossRef: cur.crossRef || found['CROSS REFERENCE'] || '',
                                          location: cur.location || found['LOCATION'] || '',
                                        };
                                        return copy;
                                      });
                                    }}
                                    stockIndex={stockIndex}
                                    displayMode="PN"
                                    matchDescriptionExact={false}
                                    placeholder={t('b4a.partNumber')}
                                    inputClassName="w-full font-mono font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 pr-6 py-0.5 outline-none text-[10.5px] focus:border-emerald-500"
                                  />
                                </td>

                                {/* MARCA (CAMPO SEPARADO) */}
                                <td className="p-1.5 bg-slate-50/70 dark:bg-slate-800/40">
                                  <input
                                    type="text"
                                    value={item.brand}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'brand', e.target.value)}
                                    placeholder={t('modals.brandExampleCat')}
                                    className="w-full font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[10.5px] focus:border-emerald-500"
                                  />
                                </td>

                                {/* Nº PO (CAMPO DA PO) */}
                                <td className="p-1.5 bg-blue-50/30 dark:bg-blue-950/10">
                                  <input
                                    type="text"
                                    value={item.poNo}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'poNo', e.target.value)}
                                    placeholder={t('ops.poNoShort')}
                                    className="w-full font-mono font-bold text-blue-800 dark:text-blue-300 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded px-1.5 py-0.5 outline-none text-[10px] focus:border-blue-500"
                                  />
                                </td>

                                {/* FORNECEDOR */}
                                <td className="p-1.5 bg-purple-50/30 dark:bg-purple-950/10">
                                  <input
                                    type="text"
                                    list="common-local-suppliers-list"
                                    value={item.supplier}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'supplier', e.target.value)}
                                    placeholder={t('modals.supplierDots')}
                                    className="w-full text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-800 rounded px-1.5 py-0.5 outline-none text-[10px] focus:border-purple-500 font-medium"
                                  />
                                </td>

                                {/* LOCAL DE AQUISIÇÃO */}
                                <td className="p-1.5 bg-indigo-50/30 dark:bg-indigo-950/10">
                                  <input
                                    type="text"
                                    list="common-acquisition-locations-list"
                                    value={item.localAquisicao}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'localAquisicao', e.target.value)}
                                    placeholder={t('modals.purchaseSiteDots')}
                                    className="w-full text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800 rounded px-1.5 py-0.5 outline-none text-[10px] focus:border-indigo-500 font-medium"
                                  />
                                </td>

                                {/* Qtd Pendente */}
                                <td className="p-1.5 text-center font-mono">
                                  <span className="font-bold text-slate-600 dark:text-slate-400 text-[10.5px]">
                                    {item.qtdPending} {item.uom}
                                  </span>
                                </td>

                                {/* Qtd a Receber */}
                                <td className="p-1.5 text-center bg-emerald-50/40 dark:bg-emerald-950/20">
                                  <div className="flex items-center justify-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateRdaItem(idx, 'qtdToReceive', Math.max(1, item.qtdToReceive - 1))
                                      }
                                      className="w-4 h-4 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      min="0.01"
                                      step="any"
                                      value={item.qtdToReceive}
                                      onChange={(e) =>
                                        handleUpdateRdaItem(idx, 'qtdToReceive', Math.max(0, Number(e.target.value) || 0))
                                      }
                                      className="w-10 text-center font-mono font-black text-emerald-700 dark:text-emerald-400 bg-white dark:bg-slate-900 border border-emerald-400 dark:border-emerald-600 rounded py-0.5 outline-none text-[10.5px]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleUpdateRdaItem(idx, 'qtdToReceive', item.qtdToReceive + 1)
                                      }
                                      className="w-4 h-4 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                                    >
                                      +
                                    </button>
                                  </div>
                                </td>

                                {/* PREÇO UNITÁRIO (MZN) */}
                                <td className="p-1.5 bg-amber-50/40 dark:bg-amber-950/15">
                                  <input
                                    type="number"
                                    min="0"
                                    step="any"
                                    value={item.unitPriceMzn || ''}
                                    onChange={(e) =>
                                      handleUpdateRdaItem(idx, 'unitPriceMzn', Math.max(0, Number(e.target.value) || 0))
                                    }
                                    placeholder="0.00"
                                    className="w-full text-right font-mono font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded px-1.5 py-0.5 outline-none text-[10px]"
                                  />
                                </td>

                                {/* TOTAL MZN (CALCULADO) */}
                                <td className="p-1.5 text-right bg-amber-50/40 dark:bg-amber-950/15 font-mono font-bold text-amber-900 dark:text-amber-300 text-[10px]">
                                  {lineTotalMzn > 0
                                    ? lineTotalMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                    : '--'}
                                </td>

                                {/* ESTADO DA LINHA */}
                                <td className="p-1.5 text-center bg-teal-50/30 dark:bg-teal-950/10">
                                  <select
                                    value={item.status}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'status', e.target.value)}
                                    className="w-full text-[9.5px] font-bold text-teal-800 dark:text-teal-300 bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-700 rounded px-1 py-0.5 outline-none cursor-pointer"
                                  >
                                    {COMMON_RECEPTION_STATUSES.map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                </td>

                                {/* Localização no Armazém */}
                                <td className="p-1.5">
                                  <input
                                    type="text"
                                    list="warehouse-locations-list"
                                    value={item.location}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'location', e.target.value)}
                                    placeholder={t('modals.blankDots')}
                                    className="w-full font-semibold text-slate-900 dark:text-white bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none focus:border-emerald-500 text-[10px]"
                                  />
                                </td>

                                {/* Cross Reference */}
                                <td className="p-1.5">
                                  <input
                                    type="text"
                                    value={item.crossRef}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'crossRef', e.target.value)}
                                    placeholder="Equiv..."
                                    className="w-full font-mono text-[9.5px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none focus:border-emerald-500 focus:bg-white"
                                  />
                                </td>

                                {/* Observações */}
                                <td className="p-1.5">
                                  <input
                                    type="text"
                                    value={item.observations}
                                    onChange={(e) => handleUpdateRdaItem(idx, 'observations', e.target.value)}
                                    placeholder=""
                                    className="w-full text-[9.5px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none focus:border-emerald-500 focus:bg-white"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="p-6 text-center bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500">
                    {t('modals.noPendingItemsRda')}</div>
                )}
              </div>
            </div>
          ) : (
            /* MODO 2: ENTRADA AVULSA / DIRETA COM CAMPOS SEPARADOS */
            <div className="p-3 bg-slate-50 dark:bg-slate-850 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2.5">
              {/* Linha 1: Data Recepção, Estado, Class RDA, Part Number e Marca (CAMPOS SEPARADOS) */}
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center justify-between">
                    <span>{t('modals.receiptDateUpperReq')}</span>
                    <button
                      type="button"
                      onClick={() => setReceptionDate(todayStr)}
                      className="text-[9px] text-emerald-600 font-bold hover:underline cursor-pointer"
                    >
                      {t('common.today')}</button>
                  </label>
                  <input
                    type="date"
                    value={receptionDate}
                    onChange={(e) => setReceptionDate(e.target.value)}
                    required
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-mono font-bold text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.statusUpperReq')}</label>
                  <select
                    value={directStatus}
                    onChange={(e) => setDirectStatus(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-bold text-emerald-800 dark:text-emerald-300 text-xs"
                  >
                    {COMMON_RECEPTION_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                {/* CLASS RDA */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    CLASS RDA *
                  </label>
                  <select
                    value={directClassRda}
                    onChange={(e) => setDirectClassRda(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md px-2 py-1.5 font-bold text-amber-800 dark:text-amber-300 text-xs cursor-pointer"
                  >
                    {RDA_CLASS_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                {/* PART NUMBER (CAMPO SEPARADO COM SMARTPICKER EXATO) */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    PART NUMBER (P/N) *
                  </label>
                  <StockSmartPicker
                    value={directPartNumber}
                    onChange={(val) => setDirectPartNumber(val)}
                    onSelectStock={(found) => {
                      setMatchedDirectStock(found);
                      setDirectPartNumber(String(found['N.S / PART NUMBER'] || '').trim());
                      setDirectDescription(found['DESCRIPTION / SHORT TEXT'] || '');
                      if (found['BRAND']) setDirectBrand(found['BRAND']);
                      if (found['CROSS REFERENCE']) setDirectCrossRef(found['CROSS REFERENCE']);
                      if (found['CATEGORIA']) setDirectCategoria(found['CATEGORIA'] as StockCategory);
                      if (found['LOCATION']) setDirectLocation(found['LOCATION']);
                      if (found['UN. M']) setDirectUom(found['UN. M']);
                    }}
                    onAutoExactStock={(found) => {
                      setMatchedDirectStock(found);
                      if (!directDescription) setDirectDescription(found['DESCRIPTION / SHORT TEXT'] || '');
                      if (!directBrand) setDirectBrand(found['BRAND'] || '');
                      if (!directCrossRef) setDirectCrossRef(found['CROSS REFERENCE'] || '');
                      if (found['CATEGORIA']) setDirectCategoria(found['CATEGORIA'] as StockCategory);
                      if (found['LOCATION']) setDirectLocation(found['LOCATION']);
                      if (found['UN. M']) setDirectUom(found['UN. M']);
                    }}
                    onClearExactStock={() => setMatchedDirectStock(null)}
                    stockIndex={stockIndex}
                    displayMode="PN"
                    matchDescriptionExact={false}
                    required
                    placeholder="Ex: 1R-1808, 938-234"
                    inputClassName="w-full bg-white dark:bg-slate-900 border-2 border-emerald-400 rounded-md px-2 pr-7 py-1.5 font-mono font-bold text-xs outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>

                {/* MARCA (CAMPO SEPARADO) */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.brandUpperReq')}</label>
                  <input
                    type="text"
                    value={directBrand}
                    onChange={(e) => setDirectBrand(e.target.value)}
                    placeholder="Ex: CATERPILLAR, KOMATSU"
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-semibold text-xs"
                  />
                </div>
              </div>

              {/* Linha 2: Nº PO, Fornecedor, Local de Aquisição e Descrição */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                {/* CAMPO DA PO */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.poNoOrderUpper')}</label>
                  <input
                    type="text"
                    value={directPoNo}
                    onChange={(e) => setDirectPoNo(e.target.value)}
                    placeholder="Ex: PO-2026-089"
                    className="w-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-md px-2 py-1.5 font-mono font-bold text-blue-700 dark:text-blue-300 text-xs"
                  />
                </div>

                {/* CAMPO DO FORNECEDOR */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modal.supplier')}</label>
                  <input
                    type="text"
                    list="common-local-suppliers-list"
                    value={directSupplier}
                    onChange={(e) => setDirectSupplier(e.target.value)}
                    placeholder="Ex: Barloworld Pemba..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 text-xs font-medium"
                  />
                </div>

                {/* CAMPO DO LOCAL DE AQUISIÇÃO */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.purchaseSiteUpper')}</label>
                  <input
                    type="text"
                    list="common-acquisition-locations-list"
                    value={directLocalAquisicao}
                    onChange={(e) => setDirectLocalAquisicao(e.target.value)}
                    placeholder="Ex: Pemba, Maputo..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 text-xs font-medium"
                  />
                </div>

                {/* DESCRIÇÃO DO MATERIAL COM SMARTPICKER EXATO */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.materialDescUpperReq')}</label>
                  <StockSmartPicker
                    value={directDescription}
                    onChange={(val) => setDirectDescription(val)}
                    onSelectStock={(found) => {
                      setMatchedDirectStock(found);
                      setDirectDescription(found['DESCRIPTION / SHORT TEXT'] || '');
                      if (found['N.S / PART NUMBER']) setDirectPartNumber(found['N.S / PART NUMBER']);
                      if (found['BRAND']) setDirectBrand(found['BRAND']);
                      if (found['CROSS REFERENCE']) setDirectCrossRef(found['CROSS REFERENCE']);
                      if (found['CATEGORIA']) setDirectCategoria(found['CATEGORIA'] as StockCategory);
                      if (found['LOCATION']) setDirectLocation(found['LOCATION']);
                      if (found['UN. M']) setDirectUom(found['UN. M']);
                    }}
                    onAutoExactStock={(found) => {
                      setMatchedDirectStock(found);
                      if (!directPartNumber && found['N.S / PART NUMBER']) setDirectPartNumber(found['N.S / PART NUMBER']);
                      if (!directBrand && found['BRAND']) setDirectBrand(found['BRAND']);
                      if (!directCrossRef && found['CROSS REFERENCE']) setDirectCrossRef(found['CROSS REFERENCE']);
                      if (found['CATEGORIA']) setDirectCategoria(found['CATEGORIA'] as StockCategory);
                      if (found['LOCATION']) setDirectLocation(found['LOCATION']);
                    }}
                    onClearExactStock={() => setMatchedDirectStock(null)}
                    stockIndex={stockIndex}
                    displayMode="DESCRIPTION"
                    required
                    placeholder={t('b5.phEngineOilFilterMix')}
                    inputClassName="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 pr-7 py-1.5 font-medium text-xs outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {matchedDirectStock && (
                <ExactStockCard
                  item={matchedDirectStock}
                  stockIndex={stockIndex}
                  userRole={userRole}
                />
              )}

              {/* Linha 3: Quantidade, Unidade, Preço Unitário MZN e EUR, Totais e Localização */}
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.qtyUpperReq')}</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={directQtd}
                    onChange={(e) => setDirectQtd(e.target.value ? Number(e.target.value) : '')}
                    required
                    className="w-full bg-white dark:bg-slate-900 border-2 border-emerald-400 rounded-md px-2 py-1.5 font-mono font-bold text-emerald-700 dark:text-emerald-400 text-center text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.unitUpperReq')}</label>
                  <input
                    type="text"
                    value={directUom}
                    onChange={(e) => setDirectUom(e.target.value)}
                    required
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-bold text-xs"
                  />
                </div>

                {/* PREÇO UNITÁRIO MZN */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.unitPriceMznUpper')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={directUnitPriceMzn}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : '';
                      setDirectUnitPriceMzn(val);
                      if (typeof val === 'number' && val > 0) {
                        setDirectUnitPriceEur(Number((val / 72.9762).toFixed(2)));
                      } else {
                        setDirectUnitPriceEur('');
                      }
                    }}
                    placeholder="0.00"
                    className="w-full bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-md px-2 py-1.5 font-mono font-bold text-amber-950 dark:text-amber-200 text-right text-xs"
                  />
                </div>

                {/* PREÇO TOTAL MZN CALCULADO */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modal.totalMzn')}</label>
                  <div className="w-full bg-amber-50/80 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-700 rounded-md px-2 py-1.5 font-mono font-black text-amber-900 dark:text-amber-300 text-right text-xs truncate">
                    {directQtd && directUnitPriceMzn
                      ? (Number(directQtd) * Number(directUnitPriceMzn)).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        }) + ' MZN'
                      : '--'}
                  </div>
                </div>

                {/* PREÇO UNITÁRIO EUR */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.unitPriceEurUpper')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={directUnitPriceEur}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : '';
                      setDirectUnitPriceEur(val);
                      if (typeof val === 'number' && val > 0) {
                        setDirectUnitPriceMzn(Number((val * 72.9762).toFixed(2)));
                      } else {
                        setDirectUnitPriceMzn('');
                      }
                    }}
                    placeholder="0.00"
                    className="w-full bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-md px-2 py-1.5 font-mono font-bold text-blue-950 dark:text-blue-200 text-right text-xs"
                  />
                </div>

                {/* PREÇO TOTAL EUR CALCULADO */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    TOTAL EUR (€)
                  </label>
                  <div className="w-full bg-blue-50/80 dark:bg-blue-950/20 border border-blue-300 dark:border-blue-700 rounded-md px-2 py-1.5 font-mono font-black text-blue-900 dark:text-blue-300 text-right text-xs truncate">
                    {directQtd && directUnitPriceEur
                      ? (Number(directQtd) * Number(directUnitPriceEur)).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        }) + ' €'
                      : '--'}
                  </div>
                </div>
              </div>

              {/* Linha 4: Categoria, Localização, Cross Reference, Requisitante e Observações */}
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modals.locationUpper')}</label>
                  <input
                    type="text"
                    list="warehouse-locations-list"
                    value={directLocation}
                    onChange={(e) => setDirectLocation(e.target.value)}
                    placeholder="Ex: A0102, D0101..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-medium text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modal.category')}</label>
                  <select
                    value={directCategoria}
                    onChange={(e) => setDirectCategoria(e.target.value as StockCategory)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 font-medium text-xs"
                  >
                    {STOCK_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300">
                      {t('modals.crossRefsMultipleUpper')}</label>
                    <span className="text-[9px] text-slate-400">{t('modals.pressEnterOrComma')}</span>
                  </div>
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md p-1 min-h-[32px] flex flex-wrap items-center gap-1">
                    {(() => {
                      const tags = directCrossRef
                        .split(/[,;|]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      return (
                        <>
                          {tags.map((tag, tIdx) => (
                            <span
                              key={tIdx}
                              className="inline-flex items-center gap-1 bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 border border-orange-300 dark:border-orange-800 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold"
                            >
                              <span>{tag}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextTags = tags.filter((_, i) => i !== tIdx);
                                  setDirectCrossRef(nextTags.join(', '));
                                }}
                                className="text-orange-600 hover:text-orange-900 font-bold px-0.5 cursor-pointer"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                          <input
                            type="text"
                            value={''}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                                e.preventDefault();
                                const val = (e.target as HTMLInputElement).value.trim();
                                if (val) {
                                  const nextTags = [...tags, val];
                                  setDirectCrossRef(nextTags.join(', '));
                                  (e.target as HTMLInputElement).value = '';
                                }
                              }
                            }}
                            onBlur={(e) => {
                              const val = e.target.value.trim();
                              if (val) {
                                const nextTags = [...tags, val];
                                setDirectCrossRef(nextTags.join(', '));
                                e.target.value = '';
                              }
                            }}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val.includes(',') || val.includes(';')) {
                                const parts = val.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
                                const nextTags = Array.from(new Set([...tags, ...parts]));
                                setDirectCrossRef(nextTags.join(', '));
                                e.target.value = '';
                              }
                            }}
                            placeholder={tags.length === 0 ? "Ex: LF691A, P551808 (Enter)" : t('modals.addDots')}
                            className="flex-1 bg-transparent border-none outline-none font-mono text-xs px-1 min-w-[90px] text-slate-900 dark:text-white"
                          />
                        </>
                      );
                    })()}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modal.requestor')}</label>
                  <input
                    type="text"
                    list="entrada-modal-req-list"
                    value={requestor}
                    onChange={(e) => setRequestor(cleanRequestorName(e.target.value))}
                    placeholder={t('modals.requestorNameLower')}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 text-xs font-medium"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                    {t('modal.observations')}</label>
                  <input
                    type="text"
                    value={directObservations}
                    onChange={(e) => setDirectObservations(e.target.value)}
                    placeholder={t('modals.receiptNotesDots')}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Modal Footer Compacto */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              {entryMode === 'RDA' && (
                <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-950 dark:text-emerald-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={markRdaAsReceived}
                    onChange={(e) => setMarkRdaAsReceived(e.target.checked)}
                    className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300 cursor-pointer"
                  />
                  <span>
                    {t('modals.complete100RdaSheet')} {selectedRdaNo} {t('modals.dashStatusColon')} <strong>{globalStatus}</strong> {t('modals.dotReceiptColon')}{' '}
                    <strong>{formatToDDMMYYYY(receptionDate)}</strong> (apenas folha RDA)
                  </span>
                </label>
              )}

              {entryMode === 'RDA' && totalReceptionValueMzn > 0 && (
                <span className="text-xs font-mono font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 px-2 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800">
                  {t('shell.totalColon')} {totalReceptionValueMzn.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MZN
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
              >
                {t('common.cancel')}</button>
              <button
                id="submit-modal-entrada-btn"
                type="submit"
                disabled={isSubmitting || (entryMode === 'RDA' && selectedCount === 0)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-md transition disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{entryMode === 'RDA' ? t('modals.updatingRdaSheet') : t('modals.savingEntryDots')}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {entryMode === 'RDA'
                        ? selectedCount === 1
                          ? `Atualizar Folha RDA (1 Item - ${selectedRdaNo})`
                          : `Atualizar Folha RDA (${selectedCount} Itens - ${selectedRdaNo})`
                        : t('modals.saveStockEntry')}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
