import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Trash2,
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  FileText,
  User,
  Truck,
  Building2,
  Calendar,
  Layers,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Hash,
  MapPin,
  ExternalLink,
  Coins,
  ShieldCheck,
  X,
  Wrench,
  Settings,
  Globe,
  Info,
  Printer,
  Folder,
  FolderPlus,
  FolderDown,
  Check,
  Copy,
  ClipboardPaste,
  ClipboardList,
  AlertTriangle,
  Search,
  Clock,
} from 'lucide-react';
import { FormToPrintModal } from '../FormToPrintModal';
import {
  ExcelPasteRdaModal,
  isSupportedSpreadsheetFile,
  RdaPasteItemRow,
} from '../ExcelPasteRdaModal';
import {
  StockItem,
  EquipamentoRecord,
  RequisitanteRecord,
  RDARecord,
  STOCK_CATEGORIES,
  StockCategory,
  RDA_CLASS_OPTIONS,
  RDA_EQUIPMENT_TYPES,
  RDA_CATEGORIES,
  RDA_PURCHASE_SITES,
  RDA_STATUS_OPTIONS,
  SaidaRecord,
  UserRole,
  WarehouseContext,
} from '../../types';
import { useLanguage } from '../../i18n/LanguageContext';
import { getEquipmentKey } from '../../utils/equipmentImport';
import {
  buildEquipamentoSearchIndex,
  buildStockSearchIndex,
  normalizeSearchCode,
  searchEquipamentosSmart,
} from '../../utils/smartSearch';
import { parseNumericQty } from '../../utils/stockUtils';
import {
  EquipmentSmartPicker,
  ExactEquipmentCard,
  ExactStockCard,
  StockSmartPicker,
} from '../SmartPicker';
import {
  exportSingleRDAOfficialExcel,
  generateAndDownloadRDAExcel,
  generateAndDownloadRdaZipPackage,
  saveRdaToNativeFolder,
  downloadBothFilesIndividually,
  generateRdaPdfBlob,
  generateRdaExcelBlob,
  downloadRdaPdf,
  computeOfficialRdaFileName,
  computeRdaIdentifier,
  extractProjectNumber,
  formatRdaDateOfficial,
  uploadRdaTemplate,
  deleteRdaTemplate,
  getRdaTemplateStatus,
  RDAExportData,
  RDAItemExportData,
} from '../../services/excelService';

interface CreateRDAViewProps {
  existingStocks?: StockItem[];
  existingEquipamentos?: EquipamentoRecord[];
  existingRequisitantes?: RequisitanteRecord[];
  existingRDAs?: RDARecord[];
  existingSaidas?: SaidaRecord[];
  currentUserName?: string;
  userRole?: UserRole | string;
  activeWarehouseContext?: WarehouseContext;
  onNavigateToRdaList?: () => void;
  onSubmitRDA: (records: Partial<RDARecord>[], rdaSummary: RDAExportData) => Promise<{ success: boolean; error?: string }>;
}

interface ItemRow {
  id: string;
  description: string;
  partNumber: string;
  supplierItemCode?: string;
  brand: string;
  category: StockCategory | string;
  fleetNo: string;
  quantity: number | string;
  qtyToStock?: number | string;
  unit: string;
  unitPriceMzn: number | string;
  unitPriceEur: number | string;
  currency: 'MZN' | 'EUR' | 'USD';
  observations: string;
}

const COMMON_UNITS = ['UN', 'PC', 'PZ', 'EA', 'KG', 'L', 'M', 'PAR', 'JOGO', 'ROLO', 'LATA', 'CAIXA'];

const RENCO_AREAS = [
  'PB - Pemba',
  'AF - Afungi',
  'MP - Maputo',
];

const RENCO_COMPANIES = [
  'RENCOTEK LDA-085',
  'CENTRAL SOLAR DE MECUFI-078',
  'MOZ ESTATE-084',
  'RENCO MOZAMBIQUE LDA-086',
  'RENCO IREM CONSTRUCOES-087',
  'RENCO ENERGIA-088',
  'NIASSA SANCTUARY-089',
  'REAL MOZ LDA-090',
  'ITALSEC MOZAMBIQUE LDA-091',
  'CD PROPERTIES-095',
  'PEMBA BULK TERMINAL-096',
];

const RENCO_PROJECTS = [
  '8900 - MANUTENZ. MEZZI CABO DELGADO',
  '7716-GENERALE MOZAMBICO',
  '7748-TERRENO MURREBUE',
  '7775-MOZAMBICO BASE INDUSTRIALE',
  '7781-GESTIONE MECUFI BEACH RESORT ',
  '7835-MANUTENZIONE STRAORDINARIA MECUFI',
  '7854-VILLA PEMBA',
  '7865-GEST. PALAZZINA GINGONE',
  '7933-GEST.PALAZZINA HINOS',
  '7959-GEST. ITALSEC',
  '7966-MAINT PEMBA HANGAR',
  '7984-MAINT STRAOR. ALTO GINGONE',
  '7985-TERRENO RENCO IREM PALMA',
  '8058-FIT OUT WORK ALTO GINGONE',
  '8074-INVESTIMENTO NIASSA ECOLODGE',
  '8075-COSTRUZ. CAMPO 1500',
  '8081-COSTRUZ. PBT FASE 1',
  '8092-BASE RENCOTEK PALMA',
  '8095-MANUTENZ. STRAORD. HINOS',
  '8125 ENI ROVUMA CIVIL WORKS& EQUIPM.',
  '8129-CAMPO CCSJV OFF SHORE',
  '8130- CAMPO CCSJV ON SHORE',
  '8143-PRODUZ. CALCESTRUZZO PALMA ',
  '8145-GEST. BASE RENCOTEK PALMA',
  '8156-SVILUPPO HOTEL MAPUTO',
  '8157-SVILUPPO POLO AGROALIM. PEMBA ',
  '8158-SVILUPPO ZERUM FARM FOTOVOLT.',
  '8162-GENERALE MOZESTATE',
  '8173-GESTIONE CAMPO 1500 PALMA',
  '8175-TEMPORARY BUILDING CCS OFF SHORE',
  '8179-TEMPORARY BUILDING CCS ON SHORE',
  '8180-IMPLEMENTAZ. JDE',
  '8200-GESTIONE PEMBA BULK TERMINAL',
  '8201-GENERALE CD PROPERTIES',
  '8205-MANUTENZ. STRAORD. PBT',
  '8213-GESTIONE IMP. CALCESTRUZZO',
  '8223-PALAZZINA ALTO GINGONE',
  '8224-MANUTENZ. STRAORD. PALAZZ 2',
  '8256-GEST. PALAZZINA 2 ALTO GINGONE',
  '8340 - EPC ZENUM FARM',
  '8362-PBT 2a FASE COSTRUZIONE',
  '8840 - MAPUTO DRAINAGE',
  '8880 - TEMPORARY UTILITIES CCSJV',
];

const RENCO_COUNTRIES = [
  'Mozambique',
  'Italiano',
  'Albania',
  'Armenia',
  'Russia',
  'Denmark',
  'Kazakhstan',
  'Greece',
  'Congo',
];

const RENCO_COMMODITY_TYPES = [
  { id: 'CONSUMABLES', label: 'CONSUMABLES' },
  { id: 'SPARE_PARTS', label: 'SPARE_PARTS' },
  { id: 'SERVICES_MAINTENANCE', label: 'SERVICES_MAINTENANCE' },
  { id: 'TOOLS', label: 'TOOLS' },
];

const RENCO_COMMODITY_CODES: Record<string, string[]> = {
  SPARE_PARTS: [
    'ALL-TERRAIN MOBILE CRANES - I0300205-010RI',
    'AMBULANCES - I0300201-005RI',
    'ARTICULATED DUMPERS - I0300206-002RI',
    'ASPHALT-LAYING MACHINES - I0300203-003RI',
    'BACKHOE LOADERS - I0300203-016RI',
    'BOX TRAILERS & SEMI-TRAIL. - I0300206-013RI',
    'BRIDGE CRANES - I0300205-002RI',
    'CAR - I0300201-001RI',
    'CARRYDECKS - I0300205-009RI',
    'CATERPILLAR BULLDOZERS - I0300203-001RI',
    'CEMENT INJECTION PUMP - I0300202-006RI',
    'CENTERED TRAILERS & SEMI-TRAIL - I0300206-010RI',
    'CHASSIS CABS - I0300201-006RI',
    'CISTERN TRUCK - I0300206-004RI',
    'COACH AND MINIBUS - I0300201-002RI',
    'COMPACT SKID STEER LOADERS - I0300203-009RI',
    'COMPACT TRACK EXCAVATORS - I0300203-007RI',
    'COMPACT TRACK LOADERS - I0300203-010RI',
    'COMPACTORS - I0300201-011RI',
    'COMPRESSORS - I0300231-202RI',
    'CONCRETE MIXER - I0300202-009RI',
    'CONCRETE MIXER TRUCKS - I0300202-001RI',
    'CONCRETE MIXERS - I0300202-005RI',
    'CONCRETE MIXING SYSTEMS - I0300202-003RI',
    'CONCRETE MOBILE MIXER - I0300202-007RI',
    'CONCRETE PUMP MIXER TRUCK - I0300202-002RI',
    'CONCRETE PUMP TRUCKS - I0300202-008RI',
    'CONVEYORS - I0300203-022RI',
    'CRANE TRUCK - I0300205-001RI',
    'CRAWLER CRANES - I0300205-006RI',
    'DIESEL ELECTRIC SETS - I0300207-001RI',
    'DUMP TRUCK - I0300206-007RI',
    'DUMPER TRUCK - I0300206-001RI',
    'GANTRY CRANE - I0300205-004RI',
    'GENERATORS WITH LIGHT TOWERS - I0300207-003RI',
    'GOLF CART - I0300201-003RI',
    'HARROWS - I0300203-021RI',
    'HEADQUART. VEHICLE PURCHASE - X0100901-003RI',
    'HOISTS - I0300204-008RI',
    'HYDROVOROUS MOTOR PUMPS - I0300207-004RI',
    'JIB CRANE - I0300205-003RI',
    'LEISURE VESSEL > 24MT - I0300223-001RI',
    'LIFT TRUCKS - I0300204-001RI',
    'MATERIAL HANDLER - I0300205-011RI',
    'MILLING MACHINES - I0300203-008RI',
    'MINI CONCRETE MIXERS - I0300202-004RI',
    'MINICOMPACTORS - I0300201-008RI',
    'MINIDUMPERS - I0300206-009RI',
    'MOBILE DIESEL ELECTRIC SETS - I0300207-002RI',
    'MOTOR GRADERS - I0300203-011RI',
    'MOTORBIKE - I0300201-004RI',
    'PALLET TRUCKS - I0300204-007RI',
    'PICK-UP - I0300201-010RI',
    'PLEASURE BOAT FROM 10 TO 24MT - I0300223-002RI',
    'PLEASURE CRAFT < 10MT - I0300223-003RI',
    'REACH STACKER - I0300205-012RI',
    'RIGID FRAME DUMPER - I0300206-003RI',
    'ROAD RECLAIMERS - I0300203-015RI',
    'ROAD ROLLERS < 10 TON - I0300203-018RI',
    'ROAD ROLLERS > 10 TON - I0300203-019RI',
    'ROTATING TELEHANDLERS - I0300204-006RI',
    'ROUGH TERRAIN MOBILE CRANES - I0300205-008RI',
    'SCISSOR ELEVATOR PLATFORMS - I0300204-004RI',
    'SPARE PARTS GENERAL EQUIPMENT - I0300230-900RI',
    'SPECIAL: PILE DRIVERS - I0300203-020RI',
    'TANK TRAILERS & SEMI-TRAILERS - I0300206-011RI',
    'TELESCOPIC ARM ELEV. PLATFORMS - I0300204-003RI',
    'TELESCOPIC BRANDING TAPES - I0300203-023RI',
    'TELESCOPIC LIFTERS - I0300204-005RI',
    'TIPPER DUMPER TRAIL. & SEMI-TR - I0300206-014RI',
    'TOWER CRANE - I0300205-005RI',
    'TRACK EXCAVATORS - I0300203-006RI',
    'TRACK LOADERS - I0300203-013RI',
    'TRACKED OVERHEAD PLATFORMS - I0300204-002RI',
    'TRACTORS - I0300206-005RI',
    'TRAILERS & BOXED SEMI-TRAILERS - I0300206-006RI',
    'TRAILERS & SEMI-TRAIL. W/RAMPS - I0300206-012RI',
    'TRENCHER - I0300203-017RI',
    'TRUCK MOUNTED MOBILE CRANES - I0300205-007RI',
    'TRUCK MOUNTED PLATFORMS - I0300204-009RI',
    'TRUCK WORKSHOP - I0300201-007RI',
    'TRUCKS - I0300206-016RI',
    'TRUCKS WITH DRAWER - I0300206-015RI',
    'VAN TRUCK - I0300206-008RI',
    'VANS - I0300201-009RI',
    'WHEELED BULLDOZERS - I0300203-002RI',
    'WHEELED EXCAVATORS - I0300203-005RI',
    'WHEELED LOADERS - I0300203-014RI',
    'WHEELED MOTORSCRAPERS - I0300203-012RI',
  ],
  CONSUMABLES: [
    'OTHER CONSUMABLES - I0300242-001EA',
    'CUTTING, DRILLING CONSUMABLES - I0300239-007EA',
    'ELECTRIC CONSUMABLES - I0300240-005EA',
    'LUBRICANT AND GREASE - I0300241-002EA',
    'MECHANICAL CONSUMABLES - I0300242-001EA',
    'WELDING CONSUMABLES - I0300238-007EA',
  ],
  SERVICES_MAINTENANCE: [
    'CERTIFICATION - EQUIPMENT/MACH - I0300236-002',
    'INSTALLATION ASSISTANCE - I0300236-001',
    'MAINT. ASSISTANCE AND SERVICE - I0300236-500',
    'MAINT. BOAT - I0300223-500',
    'MAINT. CAR & COACH - I0300201-500',
    'MAINT. CEMENT CONSTR.MACHINERY - I0300202-500',
    'MAINT. CRANE - I0300205-500',
    'MAINT. ELEVATORS - I0300204-500',
    'MAINT. GENERATOR - I0300207-500',
    'MAINT. IND.MECH.EQ.PURC. - I0300231-500',
    'MAINT. OF MEANS OF TRANSPORT - I0300206-500',
    'MAINT.CIVIL EQUIPMENT PURCHASE - I0300232-500',
    'MAINT.EARTH MOVEMENT MACHINERY - I0300203-500',
    'MAINT.ELECTR.INSTRUM.EQ.PURCH. - I0300233-500',
    'MAINT.GENERAL EQUIPMENT PURCH. - I0300230-500',
    'MAINT.LIFTING & HSE EQ. PURCH. - I0300235-500',
    'MAINT.VARIOUS EQUIPMENT RENTAL - I0300222-500',
    'MANUALS-I0300236-004',
    'VARIOUS SERVICES - I0300236-003',
  ],
  TOOLS: [
    'MECHANICAL TOOLS VARIOUS - I0300231-900EA',
    'GENERAL EQUIPMENT MISCELLANEOU - I0300230-900EA',
    'CIVIL EQ. VARIOUS - I0300232-900EA',
    'ELECTRICAL EQ. VARIOIUS - I0300233-900EA',
  ],
};

// Escopos de compra dinâmicos por categoria exata do ficheiro JDE COMMODITY CODE
const RENCO_SCOPES_PER_TYPE: Record<string, { id: string; label: string }[]> = {
  CONSUMABLES: [
    { id: 'WC - Workshop Consumables', label: 'WC - Workshop Consumables' },
    { id: 'EC - Equipment Consumables', label: 'EC - Equipment Consumables' },
  ],
  SPARE_PARTS: [
    { id: 'CM - Corrective Maintenance', label: 'CM - Corrective Maintenance' },
    { id: 'PM - Preventive Maintenance', label: 'PM - Preventive Maintenance' },
    { id: 'ST - Spare Parts Stock', label: 'ST - Spare Parts Stock' },
  ],
  SERVICES_MAINTENANCE: [
    { id: 'CM - Corrective Maintenance', label: 'CM - Corrective Maintenance' },
    { id: 'DA - Diagnosis', label: 'DA - Diagnosis' },
    { id: 'TS - Troubleshooting', label: 'TS - Troubleshooting' },
  ],
  TOOLS: [
    { id: 'ET - Equipment Tools', label: 'ET - Equipment Tools' },
    { id: 'WT - Workshop Tools', label: 'WT - Workshop Tools' },
  ],
};

// Lista fixa inicial de Requisitantes para a Célula K10 na Emissão de RDA
const RDA_K10_STORAGE_KEY = 'renco_rda_k10_requesters_v1';

const DEFAULT_RDA_K10_REQUESTERS = [
  'STEFANO FANTINI',
  'ALESSANDRO RIU',
  'MARCO CAO',
  'ADOLFO PICANÇO',
  'MARCO ROSSI',
] as const;

function loadK10Requesters(): string[] {
  try {
    if (typeof window !== 'undefined') {
      const raw = localStorage.getItem(RDA_K10_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const cleaned = Array.from(
            new Set(
              parsed
                .map((x) => String(x || '').trim().toUpperCase())
                .filter(Boolean)
            )
          );
          if (cleaned.length > 0) return cleaned;
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_RDA_K10_REQUESTERS];
}

export const CreateRDAView: React.FC<CreateRDAViewProps> = ({
  existingStocks = [],
  existingEquipamentos = [],
  existingRequisitantes = [],
  existingRDAs = [],
  existingSaidas = [],
  currentUserName = 'Percélio Raiva',
  userRole,
  activeWarehouseContext,
  onNavigateToRdaList,
  onSubmitRDA,
}) => {
  const { t } = useLanguage();

  const todayDate = new Date();
  const todayStr = todayDate.toISOString().slice(0, 10);
  
  // Data necessária: +2 dias por omissão
  const targetDate = new Date(todayDate);
  targetDate.setDate(targetDate.getDate() + 2);
  const targetDateStr = targetDate.toISOString().slice(0, 10);

  // Prefixo dinâmico que se altera conforme a Área escolhida (PB -> PB, AF -> AF, MP -> MP)
  const [areaSite, setAreaSite] = useState<string>(() => {
    if (activeWarehouseContext === 'AFUNGI') return 'AF - Afungi';
    if (activeWarehouseContext === 'MAPUTO') return 'MP - Maputo';
    return 'PB - Pemba';
  });

  useEffect(() => {
    if (activeWarehouseContext === 'AFUNGI') setAreaSite('AF - Afungi');
    else if (activeWarehouseContext === 'MAPUTO') setAreaSite('MP - Maputo');
    else if (activeWarehouseContext === 'PEMBA') setAreaSite('PB - Pemba');
  }, [activeWarehouseContext]);

  // Categorias dinâmicas extraídas da aba 'RDA' da base de dados e do modelo oficial
  const dynamicRdaCategories = useMemo(() => {
    const set = new Set<string>();
    
    // 1. Adiciona categorias oficiais do modelo
    RDA_CATEGORIES.forEach((c) => set.add(c));
    STOCK_CATEGORIES.forEach((c) => set.add(c));

    // 2. Extrai dinamicamente as categorias dos registos da aba RDA do ficheiro
    if (existingRDAs && Array.isArray(existingRDAs)) {
      existingRDAs.forEach((r) => {
        const cat = String(r['CATEGORIA'] || r.CATEGORIA || '').trim().toUpperCase();
        if (
          cat &&
          cat !== '-' &&
          cat !== '--' &&
          cat !== 'N/A' &&
          cat !== 'UNDEFINED' &&
          cat !== 'NULL' &&
          cat !== '0'
        ) {
          set.add(cat);
        }
      });
    }

    return Array.from(set).sort();
  }, [existingRDAs]);

  const areaPrefix = useMemo(() => {
    const clean = (areaSite || '').trim().toUpperCase();
    if (clean.startsWith('AF')) return 'AF';
    if (clean.startsWith('MP')) return 'MP';
    return 'PB';
  }, [areaSite]);

  // Calcula sugestão do próximo número numérico da RDA (ex: 46 ou 434) conforme o prefixo da área (PB, AF, MP)
  const suggestedRdaNumber = useMemo(() => {
    if (!existingRDAs || existingRDAs.length === 0) return '1';

    const numbers: number[] = [];
    const prefixRegex = new RegExp(`^${areaPrefix}\\s*0*(\\d+)`, 'i');
    existingRDAs.forEach((r) => {
      const raw = String(r['Nº RDA'] || '').trim().toUpperCase();
      const match = raw.match(prefixRegex) || (areaPrefix === 'PB' ? raw.match(/RDA\s*0*(\d+)/i) : null);
      if (match && match[1]) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > 0 && n < 99999) {
          numbers.push(n);
        }
      }
    });

    if (numbers.length === 0) return areaPrefix === 'PB' ? '46' : '1';
    const maxNum = Math.max(...numbers);
    return String(maxNum + 1);
  }, [existingRDAs, areaPrefix]);

  // Estados dos Campos Exatos do Modelo Oficial (Moz_8130_RDA_AF000.xlsx)
  const [rdaNumber, setRdaNumber] = useState<string>(suggestedRdaNumber);
  const [rdaDate, setRdaDate] = useState<string>(todayStr);
  const [requiredOnSiteDate, setRequiredOnSiteDate] = useState<string>(targetDateStr);
  const [k10Requesters, setK10Requesters] = useState<string[]>(() => loadK10Requesters());
  const [requestor, setRequestor] = useState<string>(() => {
    const initial = loadK10Requesters();
    return initial.includes('ALESSANDRO RIU') ? 'ALESSANDRO RIU' : initial[0] || '';
  });
  const [isAddingK10, setIsAddingK10] = useState(false);
  const [isManagingK10, setIsManagingK10] = useState(false);
  const [newK10Name, setNewK10Name] = useState('');
  const [k10Feedback, setK10Feedback] = useState<string | null>(null);
  const [toRecipient, setToRecipient] = useState<string>('LUCA CASOLI');

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(RDA_K10_STORAGE_KEY, JSON.stringify(k10Requesters));
      }
    } catch {
      // ignore storage errors
    }
  }, [k10Requesters]);

  const handleAddK10Requester = () => {
    const clean = newK10Name.trim().toUpperCase();
    if (!clean) return;
    if (k10Requesters.includes(clean)) {
      setRequestor(clean);
      setNewK10Name('');
      setIsAddingK10(false);
      setK10Feedback(`"${clean}" já existe e foi selecionado.`);
      setTimeout(() => setK10Feedback(null), 2500);
      return;
    }
    setK10Requesters((prev) => [...prev, clean]);
    setRequestor(clean);
    setNewK10Name('');
    setIsAddingK10(false);
    setK10Feedback(`"${clean}" adicionado à lista.`);
    setTimeout(() => setK10Feedback(null), 2500);
  };

  const handleRemoveK10Requester = (nameToRemove: string) => {
    if (k10Requesters.length <= 1) {
      setK10Feedback('Deve manter pelo menos 1 requisitante na lista.');
      setTimeout(() => setK10Feedback(null), 3000);
      return;
    }
    const updated = k10Requesters.filter((n) => n !== nameToRemove);
    setK10Requesters(updated);
    if (requestor === nameToRemove) {
      setRequestor(updated[0] || '');
    }
    setK10Feedback(`"${nameToRemove}" eliminado da lista.`);
    setTimeout(() => setK10Feedback(null), 2500);
  };

  const handleResetK10Defaults = () => {
    const defaults = [...DEFAULT_RDA_K10_REQUESTERS];
    setK10Requesters(defaults);
    if (!defaults.includes(requestor as any)) {
      setRequestor('ALESSANDRO RIU');
    }
    setK10Feedback('Lista padrão restaurada.');
    setTimeout(() => setK10Feedback(null), 2500);
  };
  
  // Empresa & Projeto
  const [country, setCountry] = useState<string>('Mozambique');
  const [company, setCompany] = useState<string>('RENCOTEK LDA-085');
  const [project, setProject] = useState<string>('8900 - MANUTENZ. MEZZI CABO DELGADO');
  const [supplierName, setSupplierName] = useState<string>('');

  // Classificação Técnica JDE
  const [commodityType, setCommodityType] = useState<string>('CONSUMABLES');
  const [commodityCode, setCommodityCode] = useState<string>('OTHER CONSUMABLES - I0300242-001EA');
  const [scopeOfPurchase, setScopeOfPurchase] = useState<string>('WC - Workshop Consumables');

  // Equipamento / Máquina
  const [selectedEquipmentKey, setSelectedEquipmentKey] = useState<string>('');
  const [equipSearchQuery, setEquipSearchQuery] = useState<string>('');
  const [assetNo, setAssetNo] = useState<string>('N/A');
  const [machineManufacturer, setMachineManufacturer] = useState<string>('N/A');
  const [machineModel, setMachineModel] = useState<string>('N/A');
  const [yearOfConstruction, setYearOfConstruction] = useState<string>('N/A');
  const [serialNo, setSerialNo] = useState<string>('N/A');

  // Segmentação Oficial da RDA (Slicers do Modelo)
  const [classRda, setClassRda] = useState<string>('CON');
  const [typeOfEquipment, setTypeOfEquipment] = useState<string>('EQUIP. APOIO E MANUTENÇAO');
  const [purchaseSite, setPurchaseSite] = useState<string>('PEMBA');
  const [rdaStatus, setRdaStatus] = useState<string>('M.PEDENTE');

  // Localização & Observações adicionais
  const [location, setLocation] = useState('ARMAZÉM PEMBA');

  // Sincroniza automaticamente a localização e número sugerido quando a área / prefixo de armazém muda
  useEffect(() => {
    if (areaPrefix === 'AF') {
      setLocation('ARMAZÉM AFUNGI');
      setPurchaseSite('AFUNGI');
    } else if (areaPrefix === 'MP') {
      setLocation('ARMAZÉM MAPUTO');
      setPurchaseSite('MAPUTO');
    } else {
      setLocation('ARMAZÉM PEMBA');
      setPurchaseSite('PEMBA');
    }
    setRdaNumber(suggestedRdaNumber);
  }, [areaPrefix, suggestedRdaNumber]);
  const [poNo, setPoNo] = useState('');
  const [poDate, setPoDate] = useState('');
  const [generalObservations, setGeneralObservations] = useState('');
  const [autoDownloadExcel, setAutoDownloadExcel] = useState(true);
  // Registo Permanente e Emissão Direta de Ficheiros
  const [experimentalModeOnlyDownload, setExperimentalModeOnlyDownload] = useState<boolean>(false);

  // Lista de Itens da RDA conforme colunas oficiais (ITEM, DESCRIPTION, PRODUCT CODE, QTY, U.M, NET UNIT PRICE, CURRENCY, NOTES)
  const [items, setItems] = useState<ItemRow[]>([
    {
      id: 'item-1',
      description: '',
      partNumber: '',
      supplierItemCode: '',
      brand: '',
      category: 'CONSUMABLES & GENERAL PARTS',
      fleetNo: '',
      quantity: 1,
      unit: 'UN',
      unitPriceMzn: '',
      unitPriceEur: '',
      currency: 'MZN',
      observations: '',
    },
  ]);

  // Atualizar código de commodity e escopo de compra quando muda o tipo
  useEffect(() => {
    const availableCodes = RENCO_COMMODITY_CODES[commodityType] || [];
    if (availableCodes.length > 0 && !availableCodes.includes(commodityCode)) {
      setCommodityCode(availableCodes[0]);
    }
    const availableScopes = RENCO_SCOPES_PER_TYPE[commodityType] || [];
    if (availableScopes.length > 0 && !availableScopes.some((s) => s.id === scopeOfPurchase)) {
      setScopeOfPurchase(availableScopes[0].id);
    }
  }, [commodityType]);

  // Função rápida para definir como Oficina Geral (N/A)
  const handleSetGeneralWorkshop = () => {
    setAssetNo('N/A');
    setMachineManufacturer('N/A');
    setMachineModel('N/A');
    setYearOfConstruction('N/A');
    setSerialNo('N/A');
    if (commodityType === 'CONSUMABLES') {
      setScopeOfPurchase('WC - Workshop Consumables');
    } else if (commodityType === 'TOOLS') {
      setScopeOfPurchase('WT - Workshop Tools');
    } else if (commodityType === 'SPARE_PARTS') {
      setScopeOfPurchase('ST - Spare Parts Stock');
    }
  };

  // Estado do Modal de Formulário de Impressão (FORM TO PRINT)
  const [isFormToPrintOpen, setIsFormToPrintOpen] = useState(false);

  const handleUpdateQtyToStock = (itemIndex: number, qty: number) => {
    setItems((prev) =>
      prev.map((it, idx) => (idx === itemIndex ? { ...it, qtyToStock: qty } : it))
    );
  };

  // Estado do Modal de Colar / Importar Lista do Excel
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [pasteInitialText, setPasteInitialText] = useState('');
  const [pasteInitialFile, setPasteInitialFile] = useState<File | null>(null);
  const [isDraggingExcelOverTable, setIsDraggingExcelOverTable] = useState(false);
  const [pasteSuccessFeedback, setPasteSuccessFeedback] = useState<string | null>(null);
  const quickExcelFileInputRef = useRef<HTMLInputElement>(null);

  // Aplicar itens colados/importados da tabela interativa do Excel (mantém texto exato, sem auto-puxar do stock)
  const handleApplyPastedRows = (rows: RdaPasteItemRow[], mode: 'append' | 'replace') => {
    if (rows.length === 0) return;
    if (mode === 'replace') {
      setItems(rows);
      setMatchedRowStocks({});
      setPendingStockSuggestions({});
      setDismissedStockSuggestions({});
      setActiveStockRowId(null);
    } else {
      setItems((prev) => {
        const filteredPrev = prev.filter((it) => it.description.trim() || it.partNumber.trim());
        return [...filteredPrev, ...rows];
      });
    }
    setPasteInitialText('');
    setPasteInitialFile(null);
    setPasteSuccessFeedback(t('ops.excelPasteSuccessFeedback', { count: rows.length }));
    setTimeout(() => {
      setPasteSuccessFeedback(null);
    }, 4000);
  };

  // Abrir modal com um ficheiro Excel carregado/largado/colado
  const handleOpenExcelFileInModal = (file: File) => {
    if (!isSupportedSpreadsheetFile(file)) return;
    setPasteInitialText('');
    setPasteInitialFile(file);
    setIsPasteModalOpen(true);
  };

  // Interceta colagem de ficheiro Excel (Ctrl+V) ou texto multi-linha/tabulado diretamente na tabela de artigos
  const handleTableContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const pastedFile = e.clipboardData?.files?.[0];
    if (pastedFile && isSupportedSpreadsheetFile(pastedFile)) {
      e.preventDefault();
      e.stopPropagation();
      handleOpenExcelFileInModal(pastedFile);
      return;
    }

    const pastedText = e.clipboardData?.getData('text') || '';
    if (!pastedText) return;
    const hasTabs = pastedText.includes('\t');
    const nonEmptyLines = pastedText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (hasTabs || nonEmptyLines.length >= 2) {
      e.preventDefault();
      e.stopPropagation();
      setPasteInitialFile(null);
      setPasteInitialText(pastedText);
      setIsPasteModalOpen(true);
    }
  };

  // Duplicar linha de item
  const handleDuplicateItem = (itemToDup: ItemRow) => {
    const newItem: ItemRow = {
      ...itemToDup,
      id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    };
    setItems((prev) => [...prev, newItem]);
  };

  // Estado de submissão e modal de sucesso
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [lastGeneratedRda, setLastGeneratedRda] = useState<{
    rdaSummary: RDAExportData;
    fileName: string;
    zipFileName?: string;
    excelFileName?: string;
    pdfFileName?: string;
  } | null>(null);

  // Estado e gestão do Modelo Oficial de RDA (.xlsx)
  const [templateStatus, setTemplateStatus] = useState<{ hasTemplate: boolean; template: any | null }>({
    hasTemplate: false,
    template: null,
  });
  const [isUploadingTemplate, setIsUploadingTemplate] = useState(false);
  const [templateFeedback, setTemplateFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const templateFileInputRef = useRef<HTMLInputElement>(null);

  // Carregar status do modelo ao montar
  const refreshTemplateStatus = async () => {
    const s = await getRdaTemplateStatus();
    setTemplateStatus(s);
  };

  useEffect(() => {
    refreshTemplateStatus();
  }, []);

  // Upload do ficheiro modelo do utilizador (.xlsx)
  const handleUploadTemplateFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.match(/\.(xlsx|xls)$/i)) {
      setTemplateFeedback({ type: 'error', message: t('ops.errSelectValidExcel') });
      return;
    }

    setIsUploadingTemplate(true);
    setTemplateFeedback(null);
    try {
      const res = await uploadRdaTemplate(file, currentUserName || 'Warehouse Manager');
      if (res.success) {
        setTemplateFeedback({
          type: 'success',
          message: `Modelo "${file.name}" carregado com sucesso! A partir de agora, as novas RDAs utilizarão a formatação exata deste ficheiro.`,
        });
        await refreshTemplateStatus();
      } else {
        setTemplateFeedback({ type: 'error', message: res.message || t('ops.failedLoadTemplate') });
      }
    } catch (err: any) {
      setTemplateFeedback({ type: 'error', message: err.message || t('ops.errLoadTemplate') });
    } finally {
      setIsUploadingTemplate(false);
      if (templateFileInputRef.current) templateFileInputRef.current.value = '';
      setTimeout(() => setTemplateFeedback(null), 8000);
    }
  };

  // Remover modelo personalizado e voltar ao modelo padrão
  const handleDeleteTemplate = async () => {
    if (!window.confirm('Tem a certeza que deseja remover este modelo personalizado e voltar a utilizar o gerador padrão da RENCO?')) {
      return;
    }
    setTemplateFeedback(null);
    try {
      const res = await deleteRdaTemplate();
      if (res.success) {
        setTemplateFeedback({ type: 'success', message: t('ops.customTemplateRemoved') });
        await refreshTemplateStatus();
      } else {
        setTemplateFeedback({ type: 'error', message: res.message || t('ops.failedRemoveTemplate') });
      }
    } catch (err: any) {
      setTemplateFeedback({ type: 'error', message: err.message || t('ops.errRemoveTemplate') });
    } finally {
      setTimeout(() => setTemplateFeedback(null), 6000);
    }
  };

  // Descarregar modelo vazio em Excel (.xlsx)
  const handleDownloadEmptyTemplate = () => {
    if (templateStatus.hasTemplate) {
      window.location.href = '/api/rda-template/download';
      return;
    }
    const emptyPayload: RDAExportData = {
      rdaNumber: '46',
      date: todayStr,
      requiredOnSiteDate: targetDateStr,
      requestor: currentUserName || 'Nome do Requisitante',
      project: '8900 - MANUTENZ. MEZZI CABO DELGADO',
      areaSite: 'PB - Pemba',
      toRecipient: 'LUCA CASOLI',
      purchaseSite: 'PEMBA',
      supplierName: 'FORNECEDOR EXEMPLO',
      status: 'PENDENTE',
      location: 'ARMAZÉM PEMBA',
      observations: 'Modelo oficial de requisição',
      items: [
        {
          description: t('b5.phExampleOilFilter'),
          partNumber: '1R-0716',
          brand: 'CATERPILLAR',
          category: 'FILTERS',
          fleetNo: 'FL-01',
          quantity: 2,
          unit: 'UN',
          unitPriceMzn: 1500,
          totalPriceMzn: 3000,
          unitPriceEur: 20,
          totalPriceEur: 40,
          currency: 'MZN',
          observations: 'Urgente para manutenção preventiva',
        },
      ],
    };
    exportSingleRDAOfficialExcel(emptyPayload, 'MODELO_OFICIAL_RDA_PEMBA.xlsx');
  };

  // Lista de fornecedores conhecidos extraídos da base
  const knownSuppliers = useMemo(() => {
    const set = new Set<string>();
    existingRDAs.forEach((r) => {
      const s = r['SUPPLIER NAME'] || (r as any)['SUPPLIER \n NAME'] || r['FORNECEDOR'];
      if (s && typeof s === 'string' && s.trim().length > 1 && s.trim() !== '-') {
        set.add(s.trim().toUpperCase());
      }
    });
    existingStocks.forEach((s) => {
      if (s.SUPPLIER && s.SUPPLIER.trim().length > 1) {
        set.add(s.SUPPLIER.trim().toUpperCase());
      }
    });
    return Array.from(set).sort();
  }, [existingRDAs, existingStocks]);

  // Índices rápidos e exatos para Equipamentos e Stocks
  const equipIndex = useMemo(
    () => buildEquipamentoSearchIndex(existingEquipamentos || []),
    [existingEquipamentos]
  );

  const stockIndex = useMemo(
    () => buildStockSearchIndex(existingStocks || []),
    [existingStocks]
  );

  const [activeStockRowId, setActiveStockRowId] = useState<string | null>(null);
  const [matchedRowStocks, setMatchedRowStocks] = useState<Record<string, StockItem>>({});
  const [pendingStockSuggestions, setPendingStockSuggestions] = useState<Record<string, StockItem>>({});
  const [dismissedStockSuggestions, setDismissedStockSuggestions] = useState<Record<string, string>>({});

  const selectedEquipmentRecord = useMemo(() => {
    if (selectedEquipmentKey) {
      const byKey = existingEquipamentos.find((eq) => getEquipmentKey(eq) === selectedEquipmentKey);
      if (byKey) return byKey;
    }
    const norm = normalizeSearchCode(assetNo);
    if (!norm || norm === 'NA') return null;
    return searchEquipamentosSmart(equipIndex, assetNo).autoSelectItem;
  }, [existingEquipamentos, equipIndex, selectedEquipmentKey, assetNo]);

  const applyMatchedEquipmentToRda = (matched: EquipamentoRecord, fallbackCode?: string) => {
    setSelectedEquipmentKey(getEquipmentKey(matched));
    const code = String(matched['Asset Nº'] || (matched['Fleet Nº'] !== 'RENTAL' ? matched['Fleet Nº'] : '') || fallbackCode || '').trim();
    if (code) setAssetNo(code);

    // Fabricante (Brand)
    let brandVal = String(matched.Brand || '').trim().toUpperCase();
    if (!brandVal || brandVal === 'N/A' || brandVal === '-') {
      const d = String(matched['TYPE EQUIPMENT'] || matched['Type Discription'] || '').toUpperCase();
      if (d.includes('CAT') || d.includes('CATERPILLAR')) brandVal = 'CATERPILLAR';
      else if (d.includes('KOMATSU')) brandVal = 'KOMATSU';
      else if (d.includes('TOYOTA')) brandVal = 'TOYOTA';
      else if (d.includes('IVECO')) brandVal = 'IVECO';
      else if (d.includes('SCANIA')) brandVal = 'SCANIA';
      else if (d.includes('VOLVO')) brandVal = 'VOLVO';
      else if (d.includes('ISUZU')) brandVal = 'ISUZU';
      else if (d.includes('JCB')) brandVal = 'JCB';
      else if (d.includes('HYUNDAI')) brandVal = 'HYUNDAI';
      else if (d.includes('MERCEDES')) brandVal = 'MERCEDES-BENZ';
    }
    setMachineManufacturer(brandVal && brandVal !== 'N/A' ? brandVal : 'N/A');

    // Modelo (Model / Description)
    const modelVal = String(matched.Model || matched['TYPE EQUIPMENT'] || matched['Type Discription'] || '').trim().toUpperCase();
    setMachineModel(modelVal && modelVal !== 'N/A' && modelVal !== '-' ? modelVal : 'N/A');

    // Ano de Construção (Year)
    const yearVal = (matched['MANUFACTURE YEAR'] || matched.Year) ? String(matched['MANUFACTURE YEAR'] || matched.Year).trim() : '';
    setYearOfConstruction(yearVal && yearVal !== 'N/A' && yearVal !== '0' && yearVal !== '-' ? yearVal : 'N/A');

    // Número de Série / Chassis / Matrícula
    const serialVal = String(matched['Serial-Nº'] || matched['Plate-Nº'] || matched['ENGINE SERIAL NUMBER'] || matched['NºMotor'] || '').trim().toUpperCase();
    setSerialNo(serialVal && serialVal !== 'N/A' && serialVal !== '-' ? serialVal : 'N/A');

    // Sugestão automática de JDE COMMODITY CODE
    const d = ((matched['TYPE EQUIPMENT'] || matched['Type Discription'] || '') + ' ' + (matched.Model || '') + ' ' + (matched.Brand || '')).toUpperCase();
    let matchedCode = '';
    if (d.includes('ESCAV') || d.includes('EXCAVAT') || d.includes('TRACK EXCAVAT')) {
      matchedCode = 'TRACK EXCAVATORS - I0300203-006RI';
    } else if (d.includes('BULLDOZER') || d.includes('DOZER') || d.includes('D6') || d.includes('D8')) {
      matchedCode = 'CATERPILLAR BULLDOZERS - I0300203-001RI';
    } else if (d.includes('BACKHOE') || d.includes('RETROESCAV')) {
      matchedCode = 'BACKHOE LOADERS - I0300203-016RI';
    } else if (d.includes('LOADER') || d.includes('CARREGADORA') || d.includes('PÁ CARREGADORA')) {
      matchedCode = 'WHEELED LOADERS - I0300203-014RI';
    } else if (d.includes('CRANE') || d.includes('GRUA') || d.includes('AUTOGROU')) {
      matchedCode = 'ROUGH TERRAIN MOBILE CRANES - I0300205-008RI';
    } else if (d.includes('DUMP') || d.includes('BASCULANTE')) {
      matchedCode = 'DUMP TRUCK - I0300206-007RI';
    } else if (d.includes('GENERAT') || d.includes('GERADOR') || d.includes('GENSET')) {
      matchedCode = 'DIESEL ELECTRIC SETS - I0300207-001RI';
    } else if (d.includes('PICK-UP') || d.includes('PICKUP') || d.includes('HILUX') || d.includes('ISUZU') || d.includes('CRUISER')) {
      matchedCode = 'PICK-UP - I0300201-010RI';
    } else if (d.includes('FORKLIFT') || d.includes('EMPILHADOR')) {
      matchedCode = 'LIFT TRUCKS - I0300204-001RI';
    } else if (d.includes('TRUCK') || d.includes('CAMIAO') || d.includes('CAMIÃO') || d.includes('TRACTOR') || d.includes('MAN') || d.includes('IVECO')) {
      matchedCode = 'TRUCKS - I0300206-016RI';
    } else if (d.includes('COMPACT') || d.includes('CILINDRO') || d.includes('ROLLER')) {
      matchedCode = 'COMPACTORS - I0300201-011RI';
    }

    if (matchedCode && commodityType === 'SPARE_PARTS') {
      setCommodityCode(matchedCode);
    }

    const fleetOrAsset = String(
      (matched['Fleet Nº'] && matched['Fleet Nº'] !== 'RENTAL' ? matched['Fleet Nº'] : matched['Asset Nº'] || matched['Fleet Nº']) || fallbackCode || ''
    ).trim();
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        fleetNo: it.fleetNo && it.fleetNo !== 'N/A' ? it.fleetNo : fleetOrAsset,
      }))
    );
  };

  // Pesquisa exata normalizada dos campos do equipamento (sem .includes() parcial)
  const handleAssetChange = (val: string) => {
    setAssetNo(val);
    const norm = normalizeSearchCode(val);
    if (!norm || norm === 'NA') {
      setSelectedEquipmentKey('');
      setMachineManufacturer('N/A');
      setMachineModel('N/A');
      setYearOfConstruction('N/A');
      setSerialNo('N/A');
      return;
    }

    const res = searchEquipamentosSmart(equipIndex, val);
    if (res.autoSelectItem) {
      applyMatchedEquipmentToRda(res.autoSelectItem, val);
    } else {
      setSelectedEquipmentKey('');
    }
  };

  // Cálculos de totais da requisição
  const totals = useMemo(() => {
    let totalQty = 0;
    let totalMzn = 0;
    let totalEur = 0;

    items.forEach((it) => {
      const q = Number(it.quantity) || 0;
      const pMzn = Number(it.unitPriceMzn) || 0;
      const pEur = Number(it.unitPriceEur) || 0;

      totalQty += q;
      totalMzn += q * pMzn;
      totalEur += q * pEur;
    });

    return { totalQty, totalMzn, totalEur };
  }, [items]);

  // Adicionar nova linha de item
  const handleAddItem = () => {
    const newItem: ItemRow = {
      id: `item-${Date.now()}-${items.length + 1}`,
      description: '',
      partNumber: '',
      supplierItemCode: '',
      brand: '',
      category: 'CONSUMABLES & GENERAL PARTS',
      fleetNo: assetNo !== 'N/A' ? assetNo : '',
      quantity: 1,
      unit: 'UN',
      unitPriceMzn: '',
      unitPriceEur: '',
      currency: 'MZN',
      observations: '',
    };
    setItems((prev) => [...prev, newItem]);
  };

  // Remover linha de item
  const handleRemoveItem = (id: string) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((it) => it.id !== id));
    setMatchedRowStocks((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPendingStockSuggestions((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setDismissedStockSuggestions((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (activeStockRowId === id) {
      setActiveStockRowId(null);
    }
  };

  const getStockSuggestionKey = (stockItem: StockItem): string =>
    `${stockItem._id || ''}|${String(stockItem['N.S / PART NUMBER'] || stockItem['PART NUMBER'] || '').trim().toUpperCase()}|${String(stockItem['DESCRIPTION / SHORT TEXT'] || stockItem['DESCRIPTION'] || '').trim().toUpperCase()}`;

  // Atualizar campo de item
  const handleItemChange = (id: string, field: keyof ItemRow, value: any) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        return { ...it, [field]: value };
      })
    );
    // Se o utilizador editar manualmente a descrição ou P/N de uma linha vinculada, desvincula para não manter estado incoerente
    if (field === 'description' || field === 'partNumber') {
      setMatchedRowStocks((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (!String(value || '').trim()) {
        setPendingStockSuggestions((prev) => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      }
    }
  };

  // Apenas sugere um item do stock encontrado sem alterar nenhum campo até o utilizador concordar explicitamente
  const handleSuggestExistingStock = (itemId: string, stockItem: StockItem) => {
    const key = getStockSuggestionKey(stockItem);
    if (matchedRowStocks[itemId] && getStockSuggestionKey(matchedRowStocks[itemId]) === key) {
      return;
    }
    if (dismissedStockSuggestions[itemId] === key) {
      return;
    }
    setPendingStockSuggestions((prev) => {
      if (prev[itemId] && getStockSuggestionKey(prev[itemId]) === key) return prev;
      return { ...prev, [itemId]: stockItem };
    });
  };

  // Selecionar material existente no armazém APENAS quando o utilizador escolhe ou confirma explicitamente
  const handleSelectExistingStock = (itemId: string, stockItem: StockItem) => {
    setActiveStockRowId(itemId);
    setMatchedRowStocks((prev) => ({ ...prev, [itemId]: stockItem }));
    setPendingStockSuggestions((prev) => {
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    setDismissedStockSuggestions((prev) => {
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        return {
          ...it,
          description: stockItem['DESCRIPTION / SHORT TEXT'] || stockItem['DESCRIPTION'] || it.description,
          partNumber: stockItem['N.S / PART NUMBER'] || stockItem['PART NUMBER'] || it.partNumber,
          brand: stockItem.BRAND || it.brand,
          category: (stockItem.CATEGORIA as any) || it.category,
          unit: stockItem['UN. M'] || it.unit,
          qtyToStock: parseNumericQty(stockItem.STOCK),
        };
      })
    );
  };

  // Utilizador concorda em usar a sugestão de stock encontrada
  const handleConfirmStockSuggestion = (itemId: string) => {
    const suggested = pendingStockSuggestions[itemId];
    if (!suggested) return;
    handleSelectExistingStock(itemId, suggested);
  };

  // Utilizador rejeita a sugestão de stock e mantém o seu texto original
  const handleDismissStockSuggestion = (itemId: string) => {
    const suggested = pendingStockSuggestions[itemId];
    if (suggested) {
      const key = getStockSuggestionKey(suggested);
      setDismissedStockSuggestions((prev) => ({ ...prev, [itemId]: key }));
    }
    setPendingStockSuggestions((prev) => {
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  // Desvincular manualmente uma linha ligada ao stock
  const handleUnlinkStock = (itemId: string) => {
    const linked = matchedRowStocks[itemId];
    if (linked) {
      setDismissedStockSuggestions((prev) => ({ ...prev, [itemId]: getStockSuggestionKey(linked) }));
    }
    setMatchedRowStocks((prev) => {
      if (!prev[itemId]) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  // Limpar formulário para emitir outra RDA
  const handleResetForm = () => {
    const nextNum = (parseInt(rdaNumber.replace(/\D/g, ''), 10) || 0) + 1;
    setRdaNumber(String(nextNum));
    setItems([
      {
        id: `item-${Date.now()}`,
        description: '',
        partNumber: '',
        supplierItemCode: '',
        brand: '',
        category: 'CONSUMABLES & GENERAL PARTS',
        fleetNo: assetNo !== 'N/A' ? assetNo : '',
        quantity: 1,
        unit: 'UN',
        unitPriceMzn: '',
        unitPriceEur: '',
        currency: 'MZN',
        observations: '',
      },
    ]);
    setMatchedRowStocks({});
    setPendingStockSuggestions({});
    setDismissedStockSuggestions({});
    setActiveStockRowId(null);
    setErrorMessage('');
    setLastGeneratedRda(null);
  };

  // Submeter a RDA e gerar o ficheiro Excel
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanRdaNo = rdaNumber.trim();
    if (!cleanRdaNo) {
      setErrorMessage(t('ops.errProvideRdaNo'));
      return;
    }

    if (!requestor.trim()) {
      setErrorMessage(t('ops.errProvideRequestor'));
      return;
    }

    // Valida itens
    const validItems = items.filter((it) => it.description.trim() !== '');
    if (validItems.length === 0) {
      setErrorMessage(t('ops.errAddOneMaterial'));
      return;
    }

    setIsSubmitting(true);

    try {
      // Formatação cirúrgica de acordo com o padrão oficial da RENCO Moçambique
      const formattedRdaDate = formatRdaDateOfficial(rdaDate);
      const cleanProjectNo = extractProjectNumber(project);

      // Junção de Fabricante + Modelo na mesma linha separados por "-" (ex: CATERPILLAR - 320D)
      const machineBrandModelJoined =
        machineManufacturer && machineManufacturer !== 'N/A' && machineModel && machineModel !== 'N/A'
          ? `${machineManufacturer} - ${machineModel}`
          : machineManufacturer && machineManufacturer !== 'N/A'
          ? machineManufacturer
          : machineModel && machineModel !== 'N/A'
          ? machineModel
          : assetNo !== 'N/A'
          ? assetNo
          : '';

      // 1. Monta o sumário exportável para a folha/ficheiro Excel da RDA
      const exportItems: RDAItemExportData[] = validItems.map((it) => {
        const q = Number(it.quantity) || 1;
        const pMzn = it.unitPriceMzn !== '' ? Number(it.unitPriceMzn) : undefined;
        const pEur = it.unitPriceEur !== '' ? Number(it.unitPriceEur) : undefined;
        return {
          description: String(it.description || '').trim(),
          partNumber: String(it.partNumber || '').trim(),
          supplierItemCode: it.supplierItemCode ? String(it.supplierItemCode).trim() : undefined,
          brand: String(it.brand || '').trim() || (machineManufacturer !== 'N/A' ? machineManufacturer : ''),
          category: it.category,
          machineBrandModel: machineBrandModelJoined || assetNo,
          fleetNo: String(it.fleetNo || '').trim() || (assetNo !== 'N/A' ? assetNo : ''),
          quantity: q,
          qtyToStock: Number(it.qtyToStock) || 0,
          unit: it.unit || 'UN',
          unitPriceMzn: pMzn,
          totalPriceMzn: pMzn ? q * pMzn : undefined,
          unitPriceEur: pEur,
          totalPriceEur: pEur ? q * pEur : undefined,
          currency: it.currency || 'MZN',
          observations: String(it.observations || '').trim(),
        };
      });

      // Se o utilizador escreveu apenas número (ex: "46"), formata com o prefixo da área (ex: "PB046")
      // Se escreveu explicitamente o código (ex: "PB046", "PB-46", "AF012", "MP001"), normaliza adequadamente
      let formattedRdaIdentifier = cleanRdaNo;
      if (/^\d+$/.test(cleanRdaNo)) {
        formattedRdaIdentifier = `${areaPrefix}${cleanRdaNo.padStart(3, '0')}`;
      } else {
        const pMatch = cleanRdaNo.match(/^([A-Za-z]{2,3})[\s\-_]*(\d+)$/i);
        if (pMatch) {
          formattedRdaIdentifier = `${pMatch[1].toUpperCase()}${pMatch[2].padStart(3, '0')}`;
        }
      }

      // Garante correspondência estrita com a regra dos armazéns:
      // PB -> PEMBA | AF -> AFUNGI | MP -> MAPUTO
      const upperRdaId = formattedRdaIdentifier.toUpperCase();
      const expectedWhLocation = upperRdaId.startsWith('AF')
        ? 'ARMAZÉM AFUNGI'
        : (upperRdaId.startsWith('MP') || upperRdaId.startsWith('MPT'))
        ? 'ARMAZÉM MAPUTO'
        : 'ARMAZÉM PEMBA';
      const finalWhLocation = String(location || '').trim() || expectedWhLocation;

      const computedPurchaseSite = upperRdaId.startsWith('AF') ? 'AFUNGI' : (upperRdaId.startsWith('MP') || upperRdaId.startsWith('MPT')) ? 'MAPUTO' : 'PEMBA';

      const rdaSummary: RDAExportData = {
        rdaNumber: formattedRdaIdentifier,
        date: formattedRdaDate, // ex: 15-set.-26
        requiredOnSiteDate,
        requestor: String(requestor || '').trim(),
        toRecipient: String(toRecipient || '').trim(),
        country,
        company,
        project: cleanProjectNo, // Apenas o número do projeto (ex: 8900)
        areaSite,
        supplierName: String(supplierName || '').trim(),
        purchaseSite: computedPurchaseSite,
        status: 'PENDENTE',
        poNo: '', // PO e Data deixados em branco
        poDate: '',
        assetNo: String(assetNo || '').trim(),
        serialNo: String(serialNo || '').trim(),
        commodityType,
        commodityCode,
        machineManufacturer: String(machineManufacturer || '').trim(),
        machineModel: String(machineModel || '').trim(),
        yearOfConstruction: String(yearOfConstruction || '').trim(),
        scopeOfPurchase,
        location: finalWhLocation,
        observations: String(generalObservations || '').trim(),
        items: exportItems,
      };

      // Cálculo do número de dias decorridos desde a data de emissão da RDA
      const issueDateTimestamp = new Date(rdaDate).getTime();
      const calculatedDaysWaitingReceive = !isNaN(issueDateTimestamp)
        ? Math.max(0, Math.floor((Date.now() - issueDateTimestamp) / (1000 * 60 * 60 * 24)))
        : 0;

      // 2. Prepara os registos para a base de dados interna do armazém conforme especificação rigorosa
      const recordsToSave: Partial<RDARecord>[] = validItems.map((it) => {
        const q = Number(it.quantity) || 1;
        const qtdReceived = ""; // Deixado em branco conforme instrução
        const qtdPending = q - (Number(qtdReceived) || 0);
        const pMzn = it.unitPriceMzn !== '' ? Number(it.unitPriceMzn) : 0;
        const pEur = it.unitPriceEur !== '' ? Number(it.unitPriceEur) : 0;
        const descStr = String(it.description || '').trim();
        const partNoStr = String(it.partNumber || '').trim();
        const fleetStr = String(it.fleetNo || '').trim();

        return {
          'RDA DATE': formattedRdaDate, // DD-mmm.-YY ex: 15-set.-26
          'Nº RDA': formattedRdaIdentifier, // ex: PB046
          REQUESTOR: String(requestor || '').trim(),
          'PO Nº': '', // Deixado em branco
          'PO DATE': '', // Deixado em branco
          PROJECT: cleanProjectNo, // Apenas o número do projeto (ex: 8900)
          'DAYS OF WAITING PO': '', // Deixado em branco
          'ASSET Nº': assetNo !== 'N/A' ? assetNo : '--',
          'CLASS RDA': classRda,
          'DESCRIPTION / SHORT TEXT': descStr,
          'DESCRIPTION': descStr,
          BRAND: '', // Deixado em branco conforme instrução
          'N.S PART NUMBER': partNoStr, // PRODUCT CODE (P/N)
          'N.S / PART NUMBER': partNoStr,
          'PART NUMBER': partNoStr,
          'MACHINE BRAND & MODEL': machineBrandModelJoined, // Fabricante + Modelo unidos por "-"
          'TYPE OF EQUIPMENT': typeOfEquipment,
          'FLEET Nº': fleetStr || (assetNo !== 'N/A' ? assetNo : '--'),
          'QTD REQUESTED': q,
          'QTD RECEIVED': qtdReceived, // Deixado em branco
          'QTD PENDING': qtdPending, // QTY REQ menos QTY RECEIVED
          'UN. M': it.unit || 'UN',
          CATEGORIA: it.category || 'CONSUMABLES & GENERAL PARTS',
          'SUPPLIER NAME': String(supplierName || '').trim() || 'A DEFINIR',
          'PURCHASE SITE': purchaseSite,
          'UNIT PRICE MZN': pMzn > 0 ? pMzn : undefined,
          'TOTAL PRICE MZN': q * pMzn > 0 ? q * pMzn : undefined,
          'UNIT PRICE EUR': pEur > 0 ? pEur : undefined,
          'TOTAL PRICE EUR': q * pEur > 0 ? q * pEur : undefined,
          STATUS: rdaStatus,
          'RECEPTION DATE': '',
          'CROSS REFERENCE': '',
          'DAYS OF WAITING RECEIVE': calculatedDaysWaitingReceive, // Dias decorridos desde a emissão da RDA
          'DAYS OF WAITING RECEIVED': calculatedDaysWaitingReceive,
          OBSERVATIONS: String(it.observations || '').trim() || String(generalObservations || '').trim(),
          FINAL: '',
          LOCATION: finalWhLocation,
        };
      });

      // 3. Nomenclatura Oficial e Emissão do Ficheiro Excel (ex: Moz_8900_RDA_PB439.xlsx)
      const officialExcelName = computeOfficialRdaFileName(rdaSummary);
      const rdaIdentifier = computeRdaIdentifier(rdaSummary);
      const cleanProjNo = extractProjectNumber(rdaSummary.project);
      const pdfName = `${officialExcelName.replace('.xlsx', '')}.pdf`;

      console.time('RDA_Emission');
      // Execução paralela otimizada (base de dados + geração opcional de Excel)
      const [res] = await Promise.all([
        onSubmitRDA(recordsToSave, rdaSummary),
        autoDownloadExcel || experimentalModeOnlyDownload ? generateAndDownloadRDAExcel(rdaSummary, officialExcelName) : Promise.resolve(),
      ]);
      console.timeEnd('RDA_Emission');

      if (!res.success) {
        setErrorMessage(res.error || t('ops.failedRegisterRda'));
        setIsSubmitting(false);
        return;
      }

      setSuccessMessage(`RDA nº ${formattedRdaIdentifier} emitida com sucesso!`);
      setTimeout(() => setSuccessMessage(null), 5000);

      // Limpar formulário automaticamente após emissão bem-sucedida e preparar próximo número
      handleResetForm();

      setLastGeneratedRda({
        rdaSummary,
        fileName: officialExcelName,
        zipFileName: officialExcelName,
        excelFileName: officialExcelName,
        pdfFileName: pdfName,
      });
    } catch (err: any) {
      setErrorMessage(`Erro ao emitir RDA: ${err.message || String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Re-descarregar o pacote completo ZIP (Excel + PDF)
  const handleReDownloadZip = async () => {
    if (lastGeneratedRda) {
      await generateAndDownloadRdaZipPackage(lastGeneratedRda.rdaSummary);
    }
  };

  // Guardar como Pasta Real no Sistema de Ficheiros do Computador (Windows / Mac) sem ZIP
  const [isSavingToFolder, setIsSavingToFolder] = useState(false);
  const handleSaveToNativeFolder = async () => {
    if (!lastGeneratedRda) return;
    setIsSavingToFolder(true);
    try {
      await saveRdaToNativeFolder(lastGeneratedRda.rdaSummary);
    } catch (err: any) {
      if (err.message !== 'Cancelou a seleção da pasta.') {
        setErrorMessage(`Não foi possível guardar na pasta: ${err.message}`);
      }
    } finally {
      setIsSavingToFolder(false);
    }
  };

  // Descarregar ambos os ficheiros soltos simultaneamente sem ZIP
  const handleDownloadBothFiles = async () => {
    if (lastGeneratedRda) {
      await downloadBothFilesIndividually(lastGeneratedRda.rdaSummary);
    }
  };

  // Descarregar individualmente Excel
  const handleDownloadExcelOnly = async () => {
    if (lastGeneratedRda) {
      await generateAndDownloadRDAExcel(lastGeneratedRda.rdaSummary, lastGeneratedRda.excelFileName);
    }
  };

  // Descarregar individualmente PDF de Impressão
  const handleDownloadPdfOnly = async () => {
    if (lastGeneratedRda) {
      await downloadRdaPdf(lastGeneratedRda.rdaSummary, lastGeneratedRda.pdfFileName);
    }
  };

  return (
    <div id="create-rda-view" className="space-y-6 pb-16 animate-in fade-in">
      {/* Banner de Topo com Contexto */}
      <div className="bg-linear-to-r from-blue-950 via-slate-900 to-indigo-950 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-blue-800/40 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold tracking-wide">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('ops.officialRdaTemplateActive')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white uppercase">
              {t('ops.rdaIssuanceUpper')}</h1>
            <p className="text-xs sm:text-sm text-blue-200 leading-relaxed">
              {t('ops.fillFieldsReqSheetDesc')} <strong>{t('bottomNav.rda')}</strong> {t('ops.ofOfficialTemplateClick')} <strong>{t('ops.issueRda')}</strong>{t('ops.excelAutoFillNote')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsFormToPrintOpen(true)}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
              title={t('ops.openFormToPrintTooltip1')}
            >
              <Printer className="w-4 h-4 text-white" />
              <span>{t('ops.printFormLong')}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadEmptyTemplate}
              className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl border border-white/20 shadow-xs transition flex items-center gap-2 cursor-pointer"
              title={t('ops.downloadOriginalTemplateExcel')}
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              <span>{t('ops.originalTemplateXlsx')}</span>
            </button>

            {onNavigateToRdaList && (
              <button
                type="button"
                onClick={onNavigateToRdaList}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>{t('ops.viewRdaList')}</span>
                <ArrowRight className="w-3.5 h-3.5 ml-0.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Input oculto para carregar ficheiro modelo */}
      <input
        ref={templateFileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleUploadTemplateFile}
        className="hidden"
      />

      {/* Feedback de Upload do Modelo */}
      {templateFeedback && (
        <div
          className={`p-4 rounded-2xl text-xs font-medium flex items-center justify-between gap-3 animate-in fade-in ${
            templateFeedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-900 border border-rose-300 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {templateFeedback.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
            )}
            <span>{templateFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setTemplateFeedback(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cartão de Estado do Modelo Oficial de RDA */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 shadow-sm border border-emerald-200 dark:border-emerald-900/50 bg-linear-to-r from-emerald-50/40 via-white to-blue-50/30 dark:from-emerald-950/20 dark:via-slate-900 dark:to-blue-950/20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-xs bg-emerald-600 text-white">
              <FileSpreadsheet className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {t('ops.officialTemplateLoaded')}</h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                  {templateStatus.template?.fileName || 'Moz_8130_RDA_AF000.xlsx'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300">
                {t('ops.formAlignedPrefix')} <strong>{t('ops.exactlyTemplateOptions')}</strong>{t('ops.surgicalInjectNote')}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                window.location.href = '/api/rda-template/download';
              }}
              className="px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title={t('ops.downloadOriginalTemplate')}
            >
              <Download className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('ops.viewOriginalTemplate')}</span>
            </button>

            <button
              type="button"
              onClick={() => templateFileInputRef.current?.click()}
              disabled={isUploadingTemplate}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className={`w-3.5 h-3.5 ${isUploadingTemplate ? 'animate-bounce' : ''}`} />
              <span>{isUploadingTemplate ? t('common.loading') : t('ops.replaceFile')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Modal / Toast de Sucesso com Download */}
      {lastGeneratedRda && (
        <div className="p-5 sm:p-6 bg-emerald-50 dark:bg-emerald-950/40 border-2 border-emerald-300 dark:border-emerald-700 rounded-3xl shadow-lg space-y-4 animate-in zoom-in-95">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-black text-emerald-950 dark:text-emerald-200">
                    {t('ops.rdaPackageSuccess')}</h3>
                  {experimentalModeOnlyDownload && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                      {t('ops.experimentalPhaseTitle')}</span>
                  )}
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-300">
                  {t('ops.downloadedFolderColon')} <strong className="font-mono font-bold">{lastGeneratedRda.zipFileName}</strong> {t('ops.containingThe')} <strong className="font-mono">{lastGeneratedRda.excelFileName}</strong> {t('ops.andThe')} <strong className="font-mono">{lastGeneratedRda.pdfFileName}</strong> ({lastGeneratedRda.rdaSummary.items.length} {lastGeneratedRda.rdaSummary.items.length === 1 ? 'material' : 'materiais'}).
                </p>
                {experimentalModeOnlyDownload && (
                  <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
                    {t('ops.infoAsRequested')} <strong>{t('ops.notInsertedInDb')}</strong> {t('ops.untilInstructed')}</p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSaveToNativeFolder}
                disabled={isSavingToFolder}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title={t('ops.createPcFolderTooltip')}
              >
                <FolderPlus className="w-4 h-4" />
                <span>{isSavingToFolder ? t('ops.creatingFolderDots') : t('ops.savePcFolderNoZip')}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadBothFiles}
                className="px-3.5 py-2 bg-teal-800 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.downloadBothLooseTooltip')}
              >
                <FolderDown className="w-4 h-4" />
                <span>{t('ops.downloadBothLoose')}</span>
              </button>

              <button
                type="button"
                onClick={handleReDownloadZip}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.downloadZipTooltip')}
              >
                <Download className="w-4 h-4" />
                <span>{t('ops.downloadZipFolder')}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdfOnly}
                className="px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.downloadOnlyPdfTooltip')}
              >
                <FileText className="w-4 h-4" />
                <span>{t('ops.printPdfOnly')}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadExcelOnly}
                className="px-3.5 py-2 bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.downloadOnlyExcelTooltip')}
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>{t('ops.excelOnly')}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsFormToPrintOpen(true)}
                className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-white" />
                <span>FORM TO PRINT</span>
              </button>

              <button
                type="button"
                onClick={handleResetForm}
                className="px-4 py-2 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold border border-slate-300 dark:border-slate-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-emerald-600" />
                <span>{t('ops.newRda')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sucesso de emissão */}
      {successMessage && (
        <div className="p-4 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-2xl flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span className="text-xs font-bold">{successMessage}</span>
        </div>
      )}

      {/* Erro de validação */}
      {errorMessage && (
        <div className="p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-2xl flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
          <span className="text-xs font-medium">{errorMessage}</span>
        </div>
      )}

      {/* Formulário Principal com as Seções do Modelo Oficial */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Bloco 1: Identificação da RDA & Cabeçalho (Folha RDA) */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs">
                1
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('ops.reqIdHeaderRda')}</h2>
                <span className="text-[11px] text-slate-500">{t('ops.fieldsCellsC10D14')}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* AREA/SITE (D10) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.areaSiteCellD10')} <span className="text-rose-500">*</span>
              </label>
              <select
                value={areaSite}
                onChange={(e) => {
                  const val = e.target.value;
                  setAreaSite(val);
                  if (val.startsWith('AF')) {
                    setLocation('ARMAZÉM AFUNGI');
                  } else if (val.startsWith('MP')) {
                    setLocation('ARMAZÉM MAPUTO');
                  } else {
                    setLocation('ARMAZÉM PEMBA');
                  }
                }}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {RENCO_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </div>

            {/* RDA n° / Identificador Oficial (D12) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>{t('ops.rdaIdLabel')} <span className="text-rose-500">*</span></span>
                <span className="text-[10px] text-blue-600 dark:text-blue-400 font-normal">Ex: 46 ou PB046</span>
              </label>
              <div className="flex items-center gap-1.5">
                {!String(rdaNumber || '').trim().toUpperCase().startsWith(areaPrefix) && (
                  <span className="px-2.5 py-2 text-xs font-black bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 rounded-xl border border-blue-200 dark:border-blue-800 uppercase shrink-0">
                    {areaPrefix}
                  </span>
                )}
                <input
                  type="text"
                  value={rdaNumber}
                  onChange={(e) => setRdaNumber(e.target.value)}
                  placeholder={`Ex: ${suggestedRdaNumber} ou ${areaPrefix}${suggestedRdaNumber.padStart(3, '0')}`}
                  className="w-full px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase font-mono"
                />
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                {t('ops.savedNameDbFile')}{' '}
                <strong className="text-blue-600 dark:text-blue-400 font-mono">
                  {/^\d+$/.test(String(rdaNumber || '').trim())
                    ? `${areaPrefix}${String(rdaNumber || '').trim().padStart(3, '0')}`
                    : String(rdaNumber || '').trim() || `${areaPrefix}001`}
                </strong>
              </p>
            </div>

            {/* DATE (D13) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.dateCellD13')} <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={rdaDate}
                  onChange={(e) => setRdaDate(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>

            {/* Required On Site DATE (D14) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.requiredOnSiteCellD14')}</label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={requiredOnSiteDate}
                  onChange={(e) => setRequiredOnSiteDate(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {/* REQUESTER (K10) */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('ops.requesterCellK10')} <span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingK10((v) => !v);
                      setNewK10Name('');
                    }}
                    className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t('common.add')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsManagingK10((v) => !v)}
                    className="text-[11px] font-bold text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{isManagingK10 ? t('rdaTracking.closeList') : `Gerir (${k10Requesters.length})`}</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <select
                    value={requestor}
                    onChange={(e) => {
                      if (e.target.value === '__ADD_NEW__') {
                        setIsAddingK10(true);
                        setNewK10Name('');
                      } else {
                        setRequestor(e.target.value);
                      }
                    }}
                    className="w-full pl-9 pr-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                  >
                    {k10Requesters.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    <option value="__ADD_NEW__">{t('ops.addNewRequestorUpper')}</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsAddingK10((v) => !v);
                    setNewK10Name('');
                  }}
                  title={t('ops.addNewRequestorK10')}
                  className="p-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleRemoveK10Requester(requestor)}
                  disabled={k10Requesters.length <= 1}
                  title={`Eliminar "${requestor}" da lista`}
                  className="p-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {k10Feedback && (
                <p className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {k10Feedback}
                </p>
              )}

              {isAddingK10 && (
                <div className="mt-2 p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 flex items-center gap-2">
                  <input
                    type="text"
                    value={newK10Name}
                    autoFocus
                    onChange={(e) => setNewK10Name(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddK10Requester();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setIsAddingK10(false);
                        setNewK10Name('');
                      }
                    }}
                    placeholder={t('ops.newRequestorPlaceholder')}
                    className="flex-1 px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleAddK10Requester}
                    disabled={!newK10Name.trim()}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('common.save')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingK10(false);
                      setNewK10Name('');
                    }}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                    title={t('common.cancel')}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {isManagingK10 && (
                <div className="mt-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wide">
                      {t('ops.requestorsListK10')}{k10Requesters.length})
                    </span>
                    <button
                      type="button"
                      onClick={handleResetK10Defaults}
                      className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{t('ops.resetDefault')}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {k10Requesters.map((name) => (
                      <div
                        key={name}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                          requestor === name
                            ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setRequestor(name)}
                          className="cursor-pointer hover:underline"
                        >
                          {name}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveK10Requester(name)}
                          disabled={k10Requesters.length <= 1}
                          title={`Eliminar ${name}`}
                          className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* To: (D11) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.toRecipientCellD11')}</label>
              <input
                type="text"
                value={toRecipient}
                onChange={(e) => setToRecipient(e.target.value)}
                placeholder="Ex: LUCA CASOLI"
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
              />
            </div>
          </div>
        </div>

        {/* Bloco 2: Empresa & Projeto (Company-Project) */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold text-xs">
                2
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('ops.companyProjectCountry')}</h2>
                <span className="text-[11px] text-slate-500">{t('ops.cellsE4L4L5Desc')}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {/* COMPANY (L4) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.companyCellL4')}</label>
              <select
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {RENCO_COMPANIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* PROJECT (L5) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.projectCellL5')}</label>
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {RENCO_PROJECTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* COUNTRY (E4) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                {t('ops.countryCellE4')}</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {RENCO_COUNTRIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Bloco 2.5: Segmentação de Dados Oficial da RDA (Slicers do Ficheiro) */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">
                ★
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('ops.officialRdaSlicers')}</h2>
                <span className="text-[11px] text-slate-500">
                  {t('ops.officialSlicersDesc')}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* CLASS RDA */}
            <div>
              <label className="block text-xs font-bold text-amber-600 dark:text-amber-400 mb-1.5 uppercase">
                CLASS RDA <span className="text-rose-500">*</span>
              </label>
              <select
                value={classRda}
                onChange={(e) => setClassRda(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-amber-300 dark:border-amber-700 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none uppercase cursor-pointer"
              >
                {RDA_CLASS_OPTIONS.map((c) => (
                  <option key={`create-class-${c}`} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* TYPE OF EQUIPMENT */}
            <div>
              <label className="block text-xs font-bold text-sky-600 dark:text-sky-400 mb-1.5 uppercase">
                TYPE OF EQUIPMENT <span className="text-rose-500">*</span>
              </label>
              <select
                value={typeOfEquipment}
                onChange={(e) => setTypeOfEquipment(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-sky-300 dark:border-sky-700 rounded-xl focus:ring-2 focus:ring-sky-500 outline-none uppercase cursor-pointer"
              >
                {RDA_EQUIPMENT_TYPES.map((eq) => (
                  <option key={`create-eq-${eq}`} value={eq}>
                    {eq}
                  </option>
                ))}
              </select>
            </div>

            {/* PURCHASE SITE */}
            <div>
              <label className="block text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1.5 uppercase">
                PURCHASE SITE <span className="text-rose-500">*</span>
              </label>
              <select
                value={purchaseSite}
                onChange={(e) => setPurchaseSite(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-emerald-300 dark:border-emerald-700 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none uppercase cursor-pointer"
              >
                {RDA_PURCHASE_SITES.map((ps) => (
                  <option key={`create-ps-${ps}`} value={ps}>
                    {ps}
                  </option>
                ))}
              </select>
            </div>

            {/* STATUS */}
            <div>
              <label className="block text-xs font-bold text-purple-600 dark:text-purple-400 mb-1.5 uppercase">
                STATUS <span className="text-rose-500">*</span>
              </label>
              <select
                value={rdaStatus}
                onChange={(e) => setRdaStatus(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-purple-300 dark:border-purple-700 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none uppercase cursor-pointer"
              >
                {RDA_STATUS_OPTIONS.map((st) => (
                  <option key={`create-status-${st || 'blank'}`} value={st}>
                    {st ? st : t('ops.noUpdateBlankParen')}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Bloco 3: Classificação JDE & Equipamento Alvo */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-xs">
                3
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('ops.equipClassJde')}</h2>
                <span className="text-[11px] text-slate-500">
                  {t('ops.cellsK11K18Desc')}</span>
              </div>
            </div>

            {/* Alternador Rápido: Equipamento Específico vs Oficina Geral */}
            <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl">
              <button
                type="button"
                onClick={() => {
                  if (assetNo === 'N/A') {
                    setAssetNo('');
                    setMachineManufacturer('');
                    setMachineModel('');
                    setYearOfConstruction('');
                    setSerialNo('');
                  }
                }}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                  assetNo !== 'N/A'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Truck className="w-3.5 h-3.5" />
                <span>{t('ops.machineEquipment')}</span>
              </button>

              <button
                type="button"
                onClick={handleSetGeneralWorkshop}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                  assetNo === 'N/A'
                    ? 'bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>{t('ops.generalWorkshopNa')}</span>
              </button>
            </div>
          </div>

          {/* Seletor Inteligente de Equipamento da Frota Registada */}
          {existingEquipamentos && existingEquipamentos.length > 0 && assetNo !== 'N/A' && (
            <div className="p-3.5 bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-2xl space-y-2.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-blue-900 dark:text-blue-200 shrink-0">
                  <Truck className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{t('ops.searchEquipDbParen')}{existingEquipamentos.length}):</span>
                </div>
                <div className="flex-1 max-w-3xl">
                  <EquipmentSmartPicker
                    value={equipSearchQuery}
                    onChange={(val) => setEquipSearchQuery(val)}
                    onSelectEquipment={(eq) => {
                      const code = String(eq['Asset Nº'] || (eq['Fleet Nº'] !== 'RENTAL' ? eq['Fleet Nº'] : '') || '').trim();
                      setEquipSearchQuery(code);
                      applyMatchedEquipmentToRda(eq);
                    }}
                    onAutoExactEquipment={(eq) => applyMatchedEquipmentToRda(eq)}
                    onClearExactEquipment={() => {
                      if (!assetNo.trim()) setSelectedEquipmentKey('');
                    }}
                    equipIndex={equipIndex}
                    primaryField="ANY"
                    showSearchIcon
                    placeholder={t('ops.searchExactEquipPlaceholder')}
                    inputClassName="w-full pl-8 pr-7 py-1.5 text-xs bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded-xl outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 dark:text-slate-200 font-medium"
                  />
                </div>
              </div>

              {selectedEquipmentRecord && (
                <ExactEquipmentCard
                  equipamento={selectedEquipmentRecord}
                  saidas={existingSaidas || []}
                />
              )}
            </div>
          )}

          {/* 1. Categorias JDE em Cascata Exata */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* JDE COMMODITY TYPE (K12) */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>{t('ops.jdeCommodityTypeCell')}</span>
                <span className="text-[10px] text-amber-600 dark:text-amber-400 font-normal">{t('ops.masterCategory')}</span>
              </label>
              <select
                value={commodityType}
                onChange={(e) => setCommodityType(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {RENCO_COMMODITY_TYPES.map((ct) => (
                  <option key={ct.id} value={ct.id}>
                    {ct.label}
                  </option>
                ))}
              </select>
            </div>

            {/* JDE COMMODITY CODE (K13) - Abre de acordo com K12 */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>{t('ops.jdeCommodityCodeCell')}</span>
                <span className="text-[10px] text-slate-500 font-normal">
                  {(RENCO_COMMODITY_CODES[commodityType] || []).length} {t('ops.codesLower')}</span>
              </label>
              <select
                value={commodityCode}
                onChange={(e) => setCommodityCode(e.target.value)}
                className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {(RENCO_COMMODITY_CODES[commodityType] || []).map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </div>

            {/* SCOPE OF PURCHASE (K18) - Abre de acordo com K12 */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                <span>{t('ops.scopeOfPurchaseCellK18')}</span>
                <span className="text-[10px] text-slate-500 font-normal">{t('ops.scopeInFile')}</span>
              </label>
              <select
                value={scopeOfPurchase}
                onChange={(e) => setScopeOfPurchase(e.target.value)}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {(RENCO_SCOPES_PER_TYPE[commodityType] || []).map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 2. Dados do Equipamento / Máquina (K14, K15, K16, K17, K11) */}
          <div className="p-4 bg-slate-50/70 dark:bg-slate-800/50 rounded-2xl border border-slate-200 dark:border-slate-700/60 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-blue-600" />
                <span>{t('ops.physicalEquipIdTitle')}</span>
              </span>
              {assetNo === 'N/A' && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                  {t('ops.generalWorkshopMode')}</span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {/* INTEGRA ASSET N° (K14) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                  <span>INTEGRA ASSET N° (K14)</span>
                </label>
                <EquipmentSmartPicker
                  value={assetNo}
                  onChange={(val) => handleAssetChange(val)}
                  onSelectEquipment={(eq) => applyMatchedEquipmentToRda(eq)}
                  onAutoExactEquipment={(eq) => applyMatchedEquipmentToRda(eq, assetNo)}
                  onClearExactEquipment={() => setSelectedEquipmentKey('')}
                  equipIndex={equipIndex}
                  primaryField="ASSET"
                  placeholder="Ex: FL-01 ou N/A"
                  inputClassName="w-full px-3 pr-7 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                />
              </div>

              {/* MACHINE MANUFACTURER (K15) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  MANUFACTURER (K15)
                </label>
                <input
                  type="text"
                  value={machineManufacturer}
                  onChange={(e) => setMachineManufacturer(e.target.value)}
                  placeholder="CATERPILLAR / N/A"
                  className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                />
              </div>

              {/* MACHINE MODEL (K16) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  MACHINE MODEL (K16)
                </label>
                <input
                  type="text"
                  value={machineModel}
                  onChange={(e) => setMachineModel(e.target.value)}
                  placeholder="320D / N/A"
                  className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                />
              </div>

              {/* YEAR OF COSTRUCTION (K17) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  YEAR (K17)
                </label>
                <input
                  type="text"
                  value={yearOfConstruction}
                  onChange={(e) => setYearOfConstruction(e.target.value)}
                  placeholder="2019 / N/A"
                  className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                />
              </div>

              {/* S/N°: (K11) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  S/N° (K11)
                </label>
                <input
                  type="text"
                  value={serialNo}
                  onChange={(e) => setSerialNo(e.target.value)}
                  placeholder={t('ops.serialOrNa')}
                  className="w-full px-3 py-2 text-xs text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none uppercase"
                />
              </div>
            </div>
          </div>

          {/* 3. Pré-visualização Dinâmica da Fórmula JDE Description (Coluna F do Excel) */}
          <div className="p-3.5 bg-slate-900 text-slate-100 rounded-2xl border border-slate-800 shadow-xs space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="font-mono font-bold text-emerald-400 flex items-center gap-1.5">
                <Sparkles className="w-3 h-3" />
                <span>{t('ops.jdeFormulaLabel')}</span>
              </span>
              <span className="text-[10px] text-slate-400">=CONCATENATE($K$14, " | RDA_", LEFT($D$10,2), ...)</span>
            </div>
            <div className="font-mono text-xs text-blue-200 break-all bg-slate-950 p-2.5 rounded-xl border border-slate-800">
              <span className="text-amber-300 font-bold">{String(assetNo || '').trim() || 'N/A'}</span>
              <span className="text-slate-400"> | </span>
              <span className="text-emerald-300 font-bold">
                RDA_{areaPrefix}
                {(rdaNumber || '46').replace(/\D/g, '').padStart(4, '0') || '0046'}
              </span>
              <span className="text-slate-400"> | </span>
              <span className="text-sky-300 font-bold">
                {String(machineManufacturer || '').trim() || 'N/A'} {String(machineModel || '').trim() || 'N/A'}
              </span>
              <span className="text-slate-300"> Year: {String(yearOfConstruction || '').trim() || 'N/A'} S/N: {String(serialNo || '').trim() || 'N/A'}</span>
              <span className="text-slate-400"> | </span>
              <span className="text-white font-semibold">
                {String(items[0]?.description || '').trim() || t('audit.colDescription')}
              </span>
              <span className="text-slate-300"> {t('ops.dashCodeColon')} {String(items[0]?.partNumber || '').trim() || t('ops.codeUpper')}</span>
              <span className="text-slate-400"> | </span>
              <span className="text-purple-300 font-semibold">Category: {commodityType}</span>
              <span className="text-slate-400"> | </span>
              <span className="text-emerald-300 font-semibold">Purchase Scope: {scopeOfPurchase.slice(0, 2)}</span>
            </div>
          </div>
        </div>

        {/* Bloco 4: Tabela Oficial de Materiais (Linhas 21 a 51 da folha RDA) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-3.5 sm:p-5 shadow-sm border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">
                4
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>{t('ops.requestedMaterialsTable')}</span>
                  <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/80 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                    {items.length} {items.length === 1 ? t('ops.item') : t('ops.items')}
                  </span>
                </h2>
                <span className="text-[10px] text-slate-500 block">
                  {t('ops.officialColsNote')}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={quickExcelFileInputRef}
                type="file"
                accept=".xlsx,.xls,.xlsm,.xlsb,.csv,.ods,.tsv"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleOpenExcelFileInModal(f);
                  e.target.value = '';
                }}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => quickExcelFileInputRef.current?.click()}
                className="px-2.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.excelImportFileTooltip')}
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{t('ops.excelImportFileBtn')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPasteInitialText('');
                  setPasteInitialFile(null);
                  setIsPasteModalOpen(true);
                }}
                className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
                title={t('ops.copyFromExcelPaste')}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                <span>{t('ops.pasteListExcel')}</span>
              </button>

              <button
                type="button"
                onClick={handleAddItem}
                className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold rounded-lg shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('ops.addRow')}</span>
              </button>
            </div>
          </div>

          {pasteSuccessFeedback && (
            <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-bold flex items-center justify-between gap-2 animate-in fade-in">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{pasteSuccessFeedback}</span>
              </div>
              <button
                type="button"
                onClick={() => setPasteSuccessFeedback(null)}
                className="text-emerald-600/70 hover:text-emerald-800 dark:hover:text-emerald-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <datalist id="create-rda-units-list">
            {COMMON_UNITS.map((u, uIdx) => (
              <option key={`unit-${u}-${uIdx}`} value={u} />
            ))}
          </datalist>

          {/* Tabela em Linha Única com Tipografia Reduzida (suporta Ctrl+V direto e arrastar ficheiro Excel) */}
          <div
            onPaste={handleTableContainerPaste}
            onDragOver={(e) => {
              if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                if (!isDraggingExcelOverTable) setIsDraggingExcelOverTable(true);
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setIsDraggingExcelOverTable(false);
              }
            }}
            onDrop={(e) => {
              const droppedFile = e.dataTransfer?.files?.[0];
              if (droppedFile && isSupportedSpreadsheetFile(droppedFile)) {
                e.preventDefault();
                e.stopPropagation();
                setIsDraggingExcelOverTable(false);
                handleOpenExcelFileInModal(droppedFile);
              } else {
                setIsDraggingExcelOverTable(false);
              }
            }}
            className={`relative border rounded-xl overflow-hidden shadow-2xs bg-white dark:bg-slate-900 transition ${
              isDraggingExcelOverTable
                ? 'border-emerald-500 ring-4 ring-emerald-500/20'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            {isDraggingExcelOverTable && (
              <div className="absolute inset-0 z-20 bg-emerald-600/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white pointer-events-none">
                <Upload className="w-8 h-8 animate-bounce" />
                <span className="text-sm font-black">{t('ops.excelDropOverlayTitle')}</span>
                <span className="text-xs text-emerald-100">.xlsx · .xls · .csv · .ods</span>
              </div>
            )}
            <div className="overflow-x-auto max-h-[50vh]">
              <table className="w-full text-left border-collapse text-[10.5px] min-w-[1450px]">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-10 text-[9px] font-bold uppercase tracking-wider">
                    <th className="p-1.5 text-center w-9">#</th>
                    <th className="p-1.5 min-w-[240px]">{t('ops.materialDescEnReq')}</th>
                    <th className="p-1.5 min-w-[130px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                      Product Code (P/N)
                    </th>
                    <th className="p-1.5 min-w-[110px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                      {t('ops.brandParen')}</th>
                    <th className="p-1.5 min-w-[120px]">{t('table.category')}</th>
                    <th className="p-1.5 min-w-[100px]">Fleet / Asset</th>
                    <th className="p-1.5 text-center w-24 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                      Qty Req *
                    </th>
                    <th className="p-1.5 text-center w-20 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300">
                      {t('table.stock')}</th>
                    <th className="p-1.5 text-center w-16">U.M</th>
                    <th className="p-1.5 text-right min-w-[95px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                      Net Unit Price
                    </th>
                    <th className="p-1.5 text-right min-w-[95px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                      Total
                    </th>
                    <th className="p-1.5 text-center w-20">Moeda</th>
                    <th className="p-1.5 min-w-[140px]">{t('ops.notesLabel')}</th>
                    <th className="p-1.5 min-w-[110px]">{t('ops.supplierCode')}</th>
                    <th className="p-1.5 text-center w-14">{t('table.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((item, idx) => {
                    const lineTotal = (Number(item.quantity) || 0) * (Number(item.unitPriceMzn) || 0);

                    return (
                      <tr key={item.id} className="hover:bg-emerald-50/25 dark:hover:bg-slate-800/40 transition">
                        {/* Index + Stock Link/Suggestion Status */}
                        <td className="p-1 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <span className="w-4 h-4 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 font-black flex items-center justify-center text-[9px]">
                              {idx + 1}
                            </span>
                            {matchedRowStocks[item.id] ? (
                              <button
                                type="button"
                                onClick={() => setActiveStockRowId(item.id)}
                                title={t('ops.stockLinkedTooltip')}
                                className="text-emerald-600 dark:text-emerald-400 hover:scale-110 transition cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                              </button>
                            ) : pendingStockSuggestions[item.id] ? (
                              <button
                                type="button"
                                onClick={() => setActiveStockRowId(item.id)}
                                title={t('ops.stockSuggestionTooltip')}
                                className="text-amber-500 dark:text-amber-400 animate-pulse hover:scale-110 transition cursor-pointer"
                              >
                                <AlertTriangle className="w-3 h-3" />
                              </button>
                            ) : null}
                          </div>
                        </td>

                        {/* Description */}
                        <td className="p-1">
                          <StockSmartPicker
                            value={item.description}
                            onChange={(val) => {
                              setActiveStockRowId(item.id);
                              handleItemChange(item.id, 'description', val);
                            }}
                            onSelectStock={(stk) => handleSelectExistingStock(item.id, stk)}
                            onAutoExactStock={(stk) => handleSuggestExistingStock(item.id, stk)}
                            onClearExactStock={() => {
                              setPendingStockSuggestions((prev) => {
                                if (!prev[item.id]) return prev;
                                const next = { ...prev };
                                delete next[item.id];
                                return next;
                              });
                            }}
                            stockIndex={stockIndex}
                            displayMode="DESCRIPTION"
                            disableAutoSelect
                            keepOpenOnSingleExact
                            placeholder={t('b5.phEngineOilFilter')}
                            inputClassName="w-full font-semibold text-slate-900 dark:text-white bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-emerald-500 focus:bg-white dark:focus:bg-slate-800 rounded px-1.5 pr-6 py-0.5 outline-none text-[10.5px] uppercase"
                          />
                        </td>

                        {/* Product Code / Part Number */}
                        <td className="p-1 bg-slate-50/70 dark:bg-slate-800/40">
                          <StockSmartPicker
                            value={item.partNumber}
                            onChange={(val) => {
                              setActiveStockRowId(item.id);
                              handleItemChange(item.id, 'partNumber', val);
                            }}
                            onSelectStock={(stk) => handleSelectExistingStock(item.id, stk)}
                            onAutoExactStock={(stk) => handleSuggestExistingStock(item.id, stk)}
                            onClearExactStock={() => {
                              setPendingStockSuggestions((prev) => {
                                if (!prev[item.id]) return prev;
                                const next = { ...prev };
                                delete next[item.id];
                                return next;
                              });
                            }}
                            stockIndex={stockIndex}
                            displayMode="PN"
                            matchDescriptionExact={false}
                            disableAutoSelect
                            keepOpenOnSingleExact
                            placeholder="Ex: 1R-0716"
                            inputClassName="w-full font-mono font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 pr-6 py-0.5 outline-none text-[10px] focus:border-emerald-500 uppercase"
                          />
                        </td>

                        {/* Brand */}
                        <td className="p-1 bg-slate-50/70 dark:bg-slate-800/40">
                          <input
                            type="text"
                            value={item.brand}
                            onChange={(e) => handleItemChange(item.id, 'brand', e.target.value)}
                            placeholder="Ex: CAT"
                            className="w-full font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[10px] focus:border-emerald-500"
                          />
                        </td>

                        {/* Category */}
                        <td className="p-1">
                          <select
                            value={item.category}
                            onChange={(e) => handleItemChange(item.id, 'category', e.target.value)}
                            className="w-full text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[9.5px] focus:border-emerald-500 font-semibold uppercase cursor-pointer"
                          >
                            <option value="">{t('ops.selectCategoryOpt')}</option>
                            {dynamicRdaCategories.map((cat) => (
                              <option key={`row-cat-${cat}`} value={cat}>
                                {cat}
                              </option>
                            ))}
                            {item.category &&
                              !dynamicRdaCategories.includes(String(item.category).toUpperCase()) && (
                                <option value={item.category}>{String(item.category).toUpperCase()}</option>
                              )}
                          </select>
                        </td>

                        {/* Fleet / Asset Nº */}
                        <td className="p-1">
                          <input
                            type="text"
                            value={item.fleetNo}
                            onChange={(e) => handleItemChange(item.id, 'fleetNo', e.target.value)}
                            placeholder="Ex: FLT-01"
                            className="w-full text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[9.5px] focus:border-emerald-500 font-mono"
                          />
                        </td>

                        {/* Qty Requested (with stepper) */}
                        <td className="p-1 text-center bg-emerald-50/40 dark:bg-emerald-950/20">
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleItemChange(item.id, 'quantity', Math.max(1, (Number(item.quantity) || 1) - 1))
                              }
                              className="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min="1"
                              step="any"
                              value={item.quantity}
                              onChange={(e) => handleItemChange(item.id, 'quantity', e.target.value)}
                              className="w-10 text-center font-mono font-black text-emerald-700 dark:text-emerald-300 bg-white dark:bg-slate-900 border border-emerald-400 dark:border-emerald-600 rounded py-0.5 outline-none text-[10px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleItemChange(item.id, 'quantity', (Number(item.quantity) || 0) + 1)
                              }
                              className="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </td>

                        {/* Stock Atual */}
                        <td className="p-1 text-center bg-emerald-50/20 dark:bg-emerald-950/10">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.qtyToStock !== undefined ? item.qtyToStock : 0}
                            onChange={(e) => handleItemChange(item.id, 'qtyToStock', e.target.value)}
                            className="w-10 text-center font-mono font-bold text-emerald-850 dark:text-emerald-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded py-0.5 outline-none text-[9.5px]"
                          />
                        </td>

                        {/* U.M */}
                        <td className="p-1 text-center">
                          <input
                            type="text"
                            list="create-rda-units-list"
                            value={item.unit}
                            onChange={(e) => handleItemChange(item.id, 'unit', e.target.value.toUpperCase())}
                            className="w-10 text-center font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded py-0.5 outline-none text-[9.5px] uppercase"
                          />
                        </td>

                        {/* Net Unit Price */}
                        <td className="p-1 bg-amber-50/40 dark:bg-amber-950/15">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.unitPriceMzn}
                            onChange={(e) => handleItemChange(item.id, 'unitPriceMzn', e.target.value)}
                            placeholder="0.00"
                            className="w-full text-right font-mono font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded px-1 py-0.5 outline-none text-[10px] focus:border-amber-500"
                          />
                        </td>

                        {/* Total Price */}
                        <td className="p-1 text-right font-mono font-bold text-amber-900 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/25 text-[10px]">
                          {lineTotal > 0
                            ? lineTotal.toLocaleString(undefined, {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : '--'}
                        </td>

                        {/* Currency */}
                        <td className="p-1 text-center">
                          <select
                            value={item.currency}
                            onChange={(e) => handleItemChange(item.id, 'currency', e.target.value)}
                            className="w-14 text-center font-bold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded py-0.5 outline-none text-[9.5px]"
                          >
                            <option value="MZN">MZN</option>
                            <option value="EUR">EUR</option>
                            <option value="USD">USD</option>
                          </select>
                        </td>

                        {/* Notes */}
                        <td className="p-1">
                          <input
                            type="text"
                            value={item.observations}
                            onChange={(e) => handleItemChange(item.id, 'observations', e.target.value)}
                            placeholder={t('b5.phPrevMaintEllipsis')}
                            className="w-full text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 outline-none text-[9.5px] focus:border-emerald-500"
                          />
                        </td>

                        {/* Supplier Item Code */}
                        <td className="p-1">
                          <input
                            type="text"
                            value={item.supplierItemCode || ''}
                            onChange={(e) => handleItemChange(item.id, 'supplierItemCode', e.target.value)}
                            placeholder={t('ops.supplierCodeShort')}
                            className="w-full text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 outline-none text-[9.5px] font-mono uppercase"
                          />
                        </td>

                        {/* Actions */}
                        <td className="p-1 text-center">
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => handleDuplicateItem(item)}
                              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition cursor-pointer"
                              title={t('ops.duplicateRow')}
                            >
                              <Copy className="w-2.5 h-2.5" />
                            </button>
                            {items.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveItem(item.id)}
                                className="p-0.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition cursor-pointer"
                                title={t('ops.removeRow')}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sugestões de Correspondência de Stock (APENAS com confirmação explícita do utilizador) */}
          {Object.keys(pendingStockSuggestions).length > 0 && (
            <div className="space-y-2">
              {Object.keys(pendingStockSuggestions).length > 1 && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-amber-100/70 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-800 text-[11px] font-bold text-amber-950 dark:text-amber-200">
                  <span>
                    {t('ops.stockPendingSuggestionsCount', {
                      count: Object.keys(pendingStockSuggestions).length,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const dismissedUpdates: Record<string, string> = {};
                      Object.entries(pendingStockSuggestions).forEach(([rowId, stk]) => {
                        dismissedUpdates[rowId] = getStockSuggestionKey(stk);
                      });
                      setDismissedStockSuggestions((prev) => ({ ...prev, ...dismissedUpdates }));
                      setPendingStockSuggestions({});
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-amber-300 dark:border-amber-700 text-[10.5px] font-bold transition cursor-pointer"
                  >
                    {t('ops.dismissAllSuggestions')}
                  </button>
                </div>
              )}
              {items.map((row, rowIdx) => {
                const suggested = pendingStockSuggestions[row.id];
                if (!suggested) return null;
                const sPn = String(suggested['N.S / PART NUMBER'] || suggested['PART NUMBER'] || '').trim() || '--';
                const sDesc = String(suggested['DESCRIPTION / SHORT TEXT'] || suggested['DESCRIPTION'] || '').trim() || '--';
                const sBrand = String(suggested.BRAND || '').trim();
                const sUnit = String(suggested['UN. M'] || 'UN').trim();
                const sQty = parseNumericQty(suggested.STOCK);
                const isFocused = activeStockRowId === row.id;

                return (
                  <div
                    key={`stock-suggest-${row.id}`}
                    className={`rounded-2xl border p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition animate-in fade-in ${
                      isFocused
                        ? 'bg-amber-50/90 dark:bg-amber-950/35 border-amber-400 dark:border-amber-700 shadow-xs'
                        : 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/70'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold text-amber-950 dark:text-amber-200">
                          <span className="px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200 font-mono text-[10px]">
                            #{rowIdx + 1}
                          </span>
                          <span>{t('ops.stockMatchConfirmQuestion')}</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono font-black text-amber-900 dark:text-amber-300">{sPn}</span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="truncate">{sDesc}</span>
                          {sBrand && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">{sBrand}</span>
                            </>
                          )}
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {t('b4a.stockColon')} {sQty} {sUnit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleConfirmStockSuggestion(row.id)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t('ops.confirmUseStockItem')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismissStockSuggestion(row.id)}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-bold transition flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{t('ops.keepMyOwnItem')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeStockRowId && matchedRowStocks[activeStockRowId] && (
            <ExactStockCard
              item={matchedRowStocks[activeStockRowId]}
              stockIndex={stockIndex}
              userRole={userRole}
              onUnlink={() => handleUnlinkStock(activeStockRowId)}
              unlinkLabel={t('ops.unlinkStockItem')}
            />
          )}

          {/* Resumo da Tabela & Totais */}
          <div className="p-3 bg-slate-100 dark:bg-slate-800/60 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="text-slate-600 dark:text-slate-300 text-[11px]">
              {t('ops.totalRowsColon')} <strong className="text-slate-900 dark:text-white font-bold">{items.length}</strong> {t('ops.pipeTotalQtyColon')}{' '}
              <strong className="text-slate-900 dark:text-white font-bold">{totals.totalQty} unidades</strong>
            </div>

            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-3">
              <span>{t('ops.estimatedValueColon')}</span>
              <span className="text-sm font-mono font-black text-emerald-600 dark:text-emerald-400">
                {totals.totalMzn.toLocaleString()} MT
              </span>
            </div>
          </div>
        </div>

        {/* Botão Principal de Emissão & Modo Experimental */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 shadow-sm border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id="experimental-mode"
                checked={experimentalModeOnlyDownload}
                onChange={(e) => setExperimentalModeOnlyDownload(e.target.checked)}
                className="mt-0.5 w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
              />
              <label htmlFor="experimental-mode" className="text-xs cursor-pointer select-none">
                <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <span>{t('ops.experimentalPhaseShort')}</span>
                  <span className="px-2 py-0.2 rounded-full text-[9.5px] bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700 font-black uppercase">{t('dynamic.status.active')}</span>
                </span>
                <span className="block text-slate-500 dark:text-slate-400 text-[11px] mt-0.5">
                  {t('ops.experimentalModeDesc')}</span>
              </label>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                type="checkbox"
                id="auto-download"
                checked={autoDownloadExcel}
                onChange={(e) => setAutoDownloadExcel(e.target.checked)}
                className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
              />
              <label htmlFor="auto-download" className="text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                {t('ops.autoDownloadPackage')}</label>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {experimentalModeOnlyDownload ? (
                <span>{t('ops.officialTemplatePrefix')} <strong className="text-slate-700 dark:text-slate-300 font-mono">Moz_8130_RDA_AF000.xlsx</strong> {t('ops.andPrintPdfZip')}</span>
              ) : (
                <span>{t('ops.rdaSaveDownloadNotice')}</span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full sm:w-auto px-8 py-3.5 text-white font-black text-sm rounded-2xl shadow-lg hover:shadow-xl transition transform active:scale-95 flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 ${
                  experimentalModeOnlyDownload
                    ? 'bg-linear-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 shadow-emerald-700/20'
                    : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{t('ops.generatingFolderDots')}</span>
                  </>
                ) : (
                  <>
                    <Download className="w-5 h-5" />
                    <span>
                      {experimentalModeOnlyDownload
                        ? t('ops.downloadExcelPdfFolder')
                        : t('ops.issueRdaDownload')}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Modal de Formulário de Impressão (FORM TO PRINT) */}
      <FormToPrintModal
        isOpen={isFormToPrintOpen}
        onClose={() => setIsFormToPrintOpen(false)}
        data={
          lastGeneratedRda
            ? {
                ...lastGeneratedRda.rdaSummary,
                items: lastGeneratedRda.rdaSummary.items.map((it, idx) => ({
                  ...it,
                  qtyToStock: items[idx]?.qtyToStock !== undefined ? Number(items[idx].qtyToStock) : (it.qtyToStock || 0),
                })),
              }
            : {
                rdaNumber: rdaNumber || suggestedRdaNumber,
                date: rdaDate,
                requiredOnSiteDate,
                requestor: String(requestor || '').trim(),
                toRecipient: String(toRecipient || '').trim(),
                country,
                company,
                project: String(project || '').trim(),
                areaSite,
                supplierName: String(supplierName || '').trim(),
                purchaseSite: purchaseSite || 'PEMBA',
                assetNo: String(assetNo || '').trim(),
                serialNo: String(serialNo || '').trim(),
                commodityType,
                commodityCode,
                machineManufacturer: String(machineManufacturer || '').trim(),
                machineModel: String(machineModel || '').trim(),
                yearOfConstruction: String(yearOfConstruction || '').trim(),
                scopeOfPurchase,
                location: String(location || '').trim(),
                observations: String(generalObservations || '').trim(),
                items: items.map((it) => ({
                  description: String(it.description || '').trim() || t('saidas.materialDescription'),
                  partNumber: String(it.partNumber || '').trim(),
                  supplierItemCode: String(it.supplierItemCode || '').trim(),
                  brand: String(it.brand || '').trim() || (machineManufacturer !== 'N/A' ? machineManufacturer : ''),
                  category: it.category,
                  quantity: Number(it.quantity) || 1,
                  qtyToStock: Number(it.qtyToStock) || 0,
                  unit: it.unit || 'UN',
                  unitPriceMzn: Number(it.unitPriceMzn) || undefined,
                  unitPriceEur: Number(it.unitPriceEur) || undefined,
                  currency: it.currency || 'MZN',
                  observations: String(it.observations || '').trim(),
                })),
              }
        }
        onUpdateQtyToStock={handleUpdateQtyToStock}
      />

      {/* =========================================================================
          MODAL: COLAR LISTA DE MATERIAIS DO EXCEL (TABELA INTERATIVA COM MAPEAMENTO)
          ========================================================================= */}
      <ExcelPasteRdaModal
        isOpen={isPasteModalOpen}
        onClose={() => {
          setIsPasteModalOpen(false);
          setPasteInitialText('');
          setPasteInitialFile(null);
        }}
        onApply={handleApplyPastedRows}
        initialRawText={pasteInitialText}
        initialFile={pasteInitialFile}
        defaultFleetNo={assetNo !== 'N/A' ? assetNo : ''}
        commonUnits={COMMON_UNITS}
      />
    </div>
  );
};

