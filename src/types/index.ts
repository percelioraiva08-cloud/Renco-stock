/**
 * Tipos e Interfaces do Sistema de Gestão de Stock RENCO Pemba | Projeto 8900
 * Mapeamento 100% fiel ao ficheiro 'GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900.xlsx'
 */

// Categorias oficiais da Folha de Cálculo
export type StockCategory =
  | 'CONSUMABLES & GENERAL PARTS'
  | 'ELECTRICAL PARTS'
  | 'FILTERS'
  | 'LUBRICANTS'
  | 'PAINTS & COATINGS'
  | 'POWERTRAIN'
  | 'SER.PROV'
  | 'TIRES & TUBES'
  | 'TOOLS'
  | 'UNDERCARRIAGE & CHASSIS';

export const STOCK_CATEGORIES: StockCategory[] = [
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
];

// Opções Oficiais da Segmentação de Dados (Slicers) da RDA
export const RDA_CLASS_OPTIONS = ['MRO', 'STK', 'APP', 'CON', 'CAP', 'SER'] as const;
export type RDAClassType = typeof RDA_CLASS_OPTIONS[number];

export const RDA_EQUIPMENT_TYPES = [
  'EQUIP. APOIO E MANUTENÇAO',
  'EQUIP. DE TERRAPLANAGEM',
  'EQUIP. MOV. CARGA',
  'LUBRIFICANTES',
  'NÃO CLASSIFICADO',
  'TINTAS',
  'VEICULOS LIGEIROS',
  'VEICULOS PESADOS',
] as const;
export type RDAEquipmentType = typeof RDA_EQUIPMENT_TYPES[number];

export const RDA_CATEGORIES = [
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
] as const;

export const RDA_PURCHASE_SITES = ['ITALY', 'MAPUTO', 'NAMPULA', 'PEMBA'] as const;
export type RDAPurchaseSite = typeof RDA_PURCHASE_SITES[number];

export const RDA_STATUS_OPTIONS = [
  '',
  'APROVADO',
  'CANCELED',
  'M.PEDENTE',
  'RECEIVED',
  'SER.PROV',
  'STANDBY',
] as const;
export type RDAStatusType = typeof RDA_STATUS_OPTIONS[number];

// Common base fields for robust synchronization, soft-delete, and ID-based tracking
export interface SyncBaseRecord {
  _id?: string;
  _updatedAt?: string;
  _deleted?: boolean | string;
  _rowNumber?: number;
  _requestId?: string;
  warehouse_id?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | string;
}

// 1. ABA 'STOCKS' (Inventário Geral)
export interface StockItem extends SyncBaseRecord {
  'FLEET Nº'?: string;
  'LOCATION': string;
  'DESCRIPTION / SHORT TEXT': string;
  'BRAND': string;
  'N.S / PART NUMBER': string;
  'MACHINE BRAND & MODEL'?: string;
  'INPUT': number;
  'OUTPUT': number;
  'STOCK': number;
  'UN. M': string;
  'STATUS': 'STOCK ZERO' | 'STOCK BAIXO' | 'STOCK NORMAL' | 'STOCK ÓTIMO' | string;
  'CATEGORIA': StockCategory | string;
  'UNIT PRICE MZN': number;
  'TOTAL PRICE MZN': number;
  'UNIT PRICE EUR': number;
  'TOTAL PRICE EUR': number;
  'SUPPLIER'?: string;
  'CROSS REFERENCE'?: string;
  'LAST MOVEMENT'?: string;
  'DATE'?: string;
  'OBSERVATIONS'?: string;
}

// 2. ABA 'ENTRADAS' (Registo de Entradas)
export interface EntradaRecord extends SyncBaseRecord {
  'ASSET Nº'?: string;
  'DATE': string;
  'DATA RECEPÇÃO'?: string;
  'RECEPTION DATE'?: string;
  'TYPE OPERATION': string;
  'CLASS RDA'?: string;
  'CLASS'?: string;
  'REQUESTOR': string;
  'Nº RDA'?: string;
  'Nº PO'?: string;
  'PO Nº'?: string;
  'PROJECT': string;
  'DESCRIPTION / SHORT TEXT': string;
  'BRAND': string;
  'N.S / PART NUMBER': string;
  'MACHINE BRAND & MODEL'?: string;
  'TYPE OF EQUIPMENT'?: string;
  'QTD': number;
  'UN. M': string;
  'FLEET Nº'?: string;
  'CATEGORIA': StockCategory | string;
  'LOCATION': string;
  'UNIT PRICE MZN': number;
  'TOTAL PRICE MZN': number;
  'UNIT PRICE EUR': number;
  'TOTAL PRICE EUR': number;
  'SUPPLIER': string;
  'FORNECEDOR LOCAL'?: string;
  'LOCAL DE AQUISIÇÃO'?: string;
  'PURCHASE SITE'?: string;
  'COMMESSE MOZ'?: string;
  'CROSS REFERENCE'?: string;
  'STATUS'?: string;
  'OBSERVATIONS'?: string;
  'REGISTADO POR'?: string;
  'REGISTADO POR USER'?: string;
  'REGISTADO EM'?: string;
  'ULTIMA EDICAO POR'?: string;
  'ULTIMA EDICAO EM'?: string;
}

// 3. ABA 'SAIDA' (Registo de Saídas / Consumo)
export interface SaidaRecord extends SyncBaseRecord {
  'DATE': string;
  'TYPE OPERATION': string;
  'ORDEM DE TRABALHO'?: string;
  'Nº ORDEM DE TRABALHO'?: string;
  'TIPO MANUTENCAO'?: 'M.PREVENTIVA' | 'M.CORRETIVA' | 'M.OPERAÇAO' | string;
  'TIPO DE MANUTENÇÃO'?: string;
  'REQUESTOR': string;
  'ASSET Nº'?: string;
  'FLEET Nº'?: string;
  'PROJECT C.C': string;
  'DESCRIPTION / SHORT TEXT': string;
  'BRAND': string;
  'N.S / PART NUMBER': string;
  'QTD': number;
  'UN. M': string;
  'MACHINE BRAND'?: string;
  'MODEL'?: string;
  'PLATE Nº'?: string;
  'CATEGORIA'?: StockCategory | string;
  'COMMESSE MOZ'?: string;
  'UNIT PRICE MZN': number;
  'TOTAL PRICE MZN': number;
  'UNIT PRICE EUR': number;
  'TOTAL PRICE EUR': number;
  'OBSERVATIONS'?: string;
  'REGISTADO POR'?: string;
  'REGISTADO POR USER'?: string;
  'REGISTADO EM'?: string;
  'ULTIMA EDICAO POR'?: string;
  'ULTIMA EDICAO EM'?: string;
}

// 4. ABA 'RDA' / 'RDA - A ESPERA' / 'RDA - RECEBIDAS'
export interface RDARecord extends SyncBaseRecord {
  'RDA DATE': string;
  'Nº RDA': string;
  'REQUESTOR': string;
  'PO Nº'?: string;
  'PO DATE'?: string;
  'PROJECT': string;
  'DAYS OF WAITING PO'?: number | string;
  'DAYS OF WAITING RECEIVED'?: number | string;
  'ASSET Nº'?: string;
  'CLASS RDA'?: string;
  'DESCRIPTION / SHORT TEXT': string;
  'BRAND'?: string;
  'N.S PART NUMBER'?: string;
  'MACHINE BRAND & MODEL'?: string;
  'TYPE OF EQUIPMENT'?: string;
  'FLEET Nº'?: string;
  'QTD REQUESTED': number | string;
  'QTD RECEIVED': number | string;
  'QTD PENDING': number | string;
  'UN. M': string;
  'CATEGORIA'?: StockCategory | string;
  'SUPPLIER NAME'?: string;
  'PURCHASE SITE'?: string;
  'UNIT PRICE MZN'?: number;
  'TOTAL PRICE MZN'?: number;
  'UNIT PRICE EUR'?: number;
  'TOTAL PRICE EUR'?: number;
  'STATUS': 'CANCELED' | 'M.PEDENTE' | 'RECEIVED' | 'SER.PROV' | 'STANDBY' | string;
  'RECEPTION DATE'?: string;
  'LOCATION'?: string;
  'CROSS REFERENCE'?: string;
  'OBSERVATIONS'?: string;
  'REGISTADO POR'?: string;
  'REGISTADO POR USER'?: string;
  'REGISTADO EM'?: string;
  'ULTIMA EDICAO POR'?: string;
  'ULTIMA EDICAO EM'?: string;
}

// 5. ABA 'EQU.PB-AF' / MASTER FILE DE EQUIPAMENTOS (Frotas e Equipamentos)
export interface EquipamentoRecord extends SyncBaseRecord {
  equipmentKey?: string;
  'Type Discription': string;
  'Nº RDA'?: string;
  'Fleet Nº': string;
  'Asset Nº'?: string;
  'Brand'?: string;
  'Model'?: string;
  'Plate-Nº'?: string;
  'Serial-Nº'?: string;
  'NºMotor'?: string;
  'Year'?: string | number;
  'Condition'?: string;
  'Current Location'?: string;
  // Campos oficiais do Master File de Equipamentos
  'ITEM'?: number | string;
  'COMPANY'?: string;
  'PROJECT'?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | string;
  'TYPE EQUIPMENT'?: string;
  'MANUFACTURE YEAR'?: number | string;
  'ENGINE BRAND'?: string;
  'ENGINE MODEL'?: string;
  'ENGINE SERIAL NUMBER'?: string;
  'CAPACITY'?: string;
  'LOCATION'?: string; // Centro de custo (ex.: 8840, 9500)
  'MOB DATE'?: string;
  'DEMOB DATE'?: string;
  'DISMISSAL'?: string;
  'ACTUAL SITUATION'?: string;
  'EQUIP. CONDITION'?: string;
  'THIRD PART INSPECTION'?: string;
  'THIRD PART INSPECTION EXPIRED'?: string;
  'CCS-JV INSPECTION'?: string;
  'CCS-JV INSPECTION EXPIRED'?: string;
  'INSURANCE DATE'?: string;
  'INSURANCE EXPIRED'?: string;
  'QR CODE'?: string;
  'PIVOT STATUS'?: string;
}

export interface EquipamentosMasterMeta {
  fileName: string;
  fileDate: string;
  importedAt: string;
  importedBy: string;
  count: number;
  hash: string;
  sheetName?: string;
  restoredFrom?: string;
}

export interface EquipamentosMasterBackupEntry {
  backupId: string;
  fileName: string;
  backedUpAt: string;
  backedUpBy: string;
  meta: EquipamentosMasterMeta;
}

// 6. ABA 'USUARIOS' & CONTROLO DE ACESSOS RBAC
export type UserRole = 'ADMIN' | 'MANAGER' | 'SUPERVISOR' | 'OPERADOR' | 'LEITOR';
export type UserStatus = 'ATIVO' | 'INATIVO';

export interface UsuarioRecord {
  _rowNumber?: number;
  'Email': string;
  'Nome': string;
  'Funcao': UserRole;
  'Status': UserStatus;
  'Username'?: string;
}

export type ArmazemAccess = 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'AMBOS' | 'TODOS';
export type WarehouseContext = 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';

export interface AppUser {
  id: string;
  username: string;
  nome: string;
  email?: string;
  password?: string;
  funcao: UserRole;
  cargo?: string;
  departamento?: string;
  armazemAcesso?: ArmazemAccess; // 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'AMBOS' | 'TODOS'
  status: UserStatus;
  createdAt: string;
  lastLogin?: string;
  avatar?: string;
}

export type ActivityActionType =
  | 'LOGIN'
  | 'LOGOUT'
  | 'ENTRADA'
  | 'SAIDA'
  | 'RDA'
  | 'RDA_STATUS'
  | 'RDA_QTY'
  | 'TRANSFER'
  | 'EDIT'
  | 'DELETE'
  | 'INVENTORY'
  | 'USER_CREATE'
  | 'USER_UPDATE'
  | 'USER_DELETE'
  | 'PERMISSIONS'
  | 'EXCEL_IMPORT'
  | 'MANUAL_SYNC'
  | 'BACKUP_RESTORE'
  | 'SETTINGS';

export interface ActivityFieldDiff {
  field: string;
  before: any;
  after: any;
}

export interface UserActivityLog {
  id: string;
  userId: string;
  userName: string;
  userUsername?: string;
  userRole: UserRole;
  action: string;
  actionType: ActivityActionType;
  details: string;
  target?: string;
  warehouse?: string;
  origin?: 'online' | 'offline';
  timestamp: string;
  serverTime?: string;
  changes?: ActivityFieldDiff[];
  deletedData?: Record<string, any>;
  metadata?: Record<string, any>;
}

export interface UserPresence {
  userId: string;
  username: string;
  nome: string;
  funcao: UserRole;
  cargo?: string;
  departamento?: string;
  device?: string; // 'Telemóvel' | 'Computador' | 'Tablet'
  currentView?: string;
  lastSeen: string; // ISO string
  loginTime?: string;
  isOnline: boolean;
  status: 'ONLINE' | 'AUSENTE' | 'OFFLINE';
}

// 7. ABA 'REQUISITANTES' (Gestão de Requisitantes & Cargos da Obra/Frota por Área)
export type RequisitanteArea = 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';

export interface RequisitanteRecord {
  id: string;
  nome: string;
  cargo: string;
  area?: RequisitanteArea | string;
  warehouse_id?: RequisitanteArea | string;
  areaManual?: boolean;
  departamento?: string;
  contacto?: string;
  email?: string;
  status: 'ATIVO' | 'INATIVO';
  observacoes?: string;
  createdAt?: string;
  _rowNumber?: number;
}

// Navegação do App
export type ActiveTab =
  | 'dashboard'
  | 'inventory'
  | 'global_stock'
  | 'stock_velocity'
  | 'stock_parado'
  | 'entradas'
  | 'saidas'
  | 'rda'
  | 'rda-tracking'
  | 'rda-tracking-admin'
  | 'po'
  | 'create-rda'
  | 'equipamentos'
  | 'requisitantes'
  | 'search'
  | 'reports'
  | 'alerts'
  | 'settings'
  | 'users'
  | 'permissions'
  | 'activity'
  | 'manual';

// Informações sobre o estado da Base de Dados Mestre no Servidor
export interface MasterFileStatus {
  hasMaster: boolean;
  version: number | string;
  lastModified: string | null;
  lastSavedAt?: string;
  fixedAt?: string;
  itemCount: number;
  totalValuationEUR?: number | null;
  entradasCount: number;
  saidasCount: number;
  rdaCount: number;
  fileName: string;
  updatedBy: string;
  summary?: string;
  contentHash?: string;
  tabHashes?: Record<string, string>;
  warehouses?: Record<'PEMBA' | 'AFUNGI' | 'MAPUTO', { itemCount: number; totalValuationEUR: number }>;
}

// Estatísticas de Sincronização Incremental (Diff-Sync)
export interface DiffSyncStats {
  mode: 'UP_TO_DATE' | 'DIFF' | 'FULL';
  noChanges: boolean;
  addedCount: number;
  updatedCount: number;
  deletedCount: number;
  totalDiffItems: number;
  payloadSizeKB: number;
  fullSizeKB: number;
  dataSavedPercent: number;
  durationMs: number;
  serverHash?: string;
  clientHash?: string;
  syncedAt: string;
}

export interface StockTransferItemLine {
  partNumber: string;
  description: string;
  quantity: number;
  unitM: string;
  unitCostEur: number;
  totalEur: number;
  originRda?: string;
  originPo?: string;
  originRef?: string;
}

export interface StockTransferRecord {
  id: string;
  sequenceNumber?: number;
  _rowNumber?: number;
  date: string;
  partNumber: string;
  description: string;
  quantity: number;
  unitM: string;
  originWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  destinationWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  originLabel?: string;
  requestedBy: string;
  receivedBy?: string;
  reasonOrGuide?: string;
  unitCostEur?: number;
  totalValueEur?: number;
  originRda?: string;
  originPo?: string;
  items?: StockTransferItemLine[];
  status: 'CONCLUIDO' | 'PENDENTE' | 'CANCELADO';
  notes?: string;
  saidaId?: string;
  entradaId?: string;
  saidaIds?: string[];
  entradaIds?: string[];
  generatedAt?: string;
}

// Estado consolidado das folhas
export interface SheetsDatabase {
  stocks: StockItem[];
  entradas: EntradaRecord[];
  saidas: SaidaRecord[];
  rda: RDARecord[];
  equipamentos: EquipamentoRecord[];
  equipamentosMeta?: EquipamentosMasterMeta | null;
  requisitantes?: RequisitanteRecord[];
  usuarios: UsuarioRecord[];
  transferencias?: StockTransferRecord[];
  lastSyncTime: string | null;
  lastSync?: string | null;
  spreadsheetName?: string;
  isFixedDatabase?: boolean;
  fixedFileName?: string;
  fixedAt?: string;
  lastSavedAt?: string;
  updatedBy?: string;
  fileVersion?: number | string;
  changeSummary?: string;
  contentHash?: string;
  tabHashes?: Record<string, string>;
  lastDiffSyncStats?: DiffSyncStats;
}

// Métricas do Dashboard calculadas dos dados reais
export interface DashboardMetrics {
  totalItems: number;
  totalAvailable: number;
  totalEntradas: number;
  totalSaidas: number;
  totalEntradasPecas?: number;
  totalEntradasLitros?: number;
  totalEntradasQtd?: number;
  totalSaidasPecas?: number;
  totalSaidasLitros?: number;
  totalSaidasQtd?: number;
  totalRDA: number;
  totalRDACancelled: number;
  stockZeroCount: number;
  stockBaixoCount: number;
  stockNormalCount: number;
  stockOtimoCount: number;
  totalValuationMZN: number;
  totalValuationEUR: number;
}

// 7. Fila de Sincronização Offline (Offline Sync Queue)
export type SyncOperationType = 'addEntrada' | 'addSaida' | 'addRDA' | 'updateRDA' | 'deleteRDA';

export interface SyncQueueItem {
  id: string;
  type: SyncOperationType;
  timestamp: string; // ISO string when queued (hora real do registo)
  data: Partial<EntradaRecord> | Partial<SaidaRecord> | Partial<RDARecord> | any;
  status: 'pending' | 'syncing' | 'failed';
  attempts: number;
  lastError?: string;
  description: string; // Resumo legível para o utilizador (ex.: "Entrada: FILTRO DE ÓLEO (Qtd: 4)")
  authorName?: string;
  authorUsername?: string;
  authorRole?: UserRole;
}

declare global {
  const APP_BUILD_VERSION: string;
  const APP_BUILT_AT: string;
  interface Window {
    __APP_BUILD_VERSION__?: string;
    __APP_BUILT_AT__?: string;
  }
}
