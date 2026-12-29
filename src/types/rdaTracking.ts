export type TrackingAccessMode = 'ALL' | 'CUSTOM';

export type TrackingRole = 'ADMIN' | 'RESPONSAVEL_RASTREIO';

export interface TrackingProfile {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: TrackingRole;
  canUpdate: boolean;
  accessMode: TrackingAccessMode;
}

export interface RdaMaterialItem {
  description: string;
  partNumber: string;
  poNo?: string;
  qtdRequested?: number | string;
  unitM?: string;
  purchaseSite?: string;
  unitPriceMzn?: number;
  totalPriceMzn?: number;
  unitPriceEur?: number;
  totalPriceEur?: number;
}

export interface RdaTrackingRow {
  rowKey: string;
  rowNumber: number;
  rdaDate: string;          // Col A: RDA DATE
  rdaNo: string;            // Col B: Nº RDA
  requestor: string;        // Col C: REQUESTOR
  poNo: string;             // Col D: PO Nº
  poDate: string;           // Col E: PO DATE
  project: string;          // Col F: PROJECT
  daysWaitingPo: number;    // Col G: DAYS OF WAITING PO (read-only)
  assetNo: string;          // Col H: ASSET Nº
  supplierAprov: string;    // Col I: SUPPLIER APROV
  prevEntrega: string;      // Col J: PREV ENTREGA
  entradaMaputo: string;    // Col K: ENTRADA W.H MAPUTO
  entradaItaly: string;     // Col L: ENTRADA W.H ITALY
  entradaPemba: string;     // Col M: ENTRADA W.H PEMBA
  prevVencida: number;      // Col N: PREV VENCIDA (read-only)
  status: string;           // Col O: STATUS
  description?: string;
  partNumber?: string;
  qtdRequested?: number | string;
  unitM?: string;
  warehouseId?: string;
  purchaseSite?: string;
  unitPriceMzn?: number;
  totalPriceMzn?: number;
  unitPriceEur?: number;
  totalPriceEur?: number;
  materialItems?: RdaMaterialItem[];
}

export interface RdaTrackingGroup {
  rdaNo: string;
  rdaDate: string;
  requestor: string;
  poNo: string;
  poNumbers: string[];
  poDate: string;
  project: string;
  daysWaitingPo: number;
  assetNo: string;
  supplierAprov: string;
  prevEntrega: string;
  entradaMaputo: string;
  entradaItaly: string;
  entradaPemba: string;
  prevVencida: number;
  status: string;
  isOverdue: boolean;
  isHighWaitingPo: boolean;
  itemCount: number;
  items: RdaTrackingRow[];
  purchaseSite?: string;
  totalValueMzn?: number;
  totalValueEur?: number;
  materialItems?: RdaMaterialItem[];
}

export interface TrackingRdasResponse {
  success: boolean;
  fetchedAt: string;
  source: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT_RASTREIO' | 'SHEETS_RDA_SYNC';
  sheetName: string;
  warning?: string;
  canUpdate: boolean;
  totalRdas: number;
  totalLines: number;
  overdueCount: number;
  highWaitingPoCount: number;
  statusCounts: Record<string, number>;
  availableStatuses: string[];
  facets: {
    projects: string[];
    suppliers: string[];
    requestors: string[];
  };
  rdas: RdaTrackingGroup[];
}

export interface TrackingManager {
  id: string;
  name: string;
  email: string;
  phone: string;
  active: boolean;
  canUpdate: boolean;
  accessMode: TrackingAccessMode;
  allowedRdas: string[];
  allowedProjects: string[];
  allowedRequestors: string[];
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface TrackingAuditLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: TrackingRole;
  rdaNo: string;
  poNo: string;
  rowNumber: number | null;
  scope: 'ITEM' | 'ALL_RDA_ITEMS';
  fieldName: string;
  oldValue: string;
  newValue: string;
  sheetSynced: boolean;
  syncNote: string;
  createdAt: string;
}

export interface TrackingScopeOptions {
  source: string;
  sheetName: string;
  rdas: string[];
  projects: string[];
  requestors: string[];
}

export interface TrackingSheetConfigInfo {
  mode: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT' | 'LOCAL_SYNC';
  hasServiceAccount: boolean;
  hasWebAppUrl: boolean;
  sheetName: string;
  webappUrlMasked: string;
}

export interface TrackingConnectionTestResult {
  ok: boolean;
  mode: 'SERVICE_ACCOUNT' | 'APPS_SCRIPT' | 'LOCAL_SYNC';
  scriptVersion: string;
  rastreioSupported: boolean;
  sheetName: string;
  rowCount: number;
  diagnostic: string;
}

