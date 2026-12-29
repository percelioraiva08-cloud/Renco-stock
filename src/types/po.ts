export type PoCurrency = 'MZN' | 'EUR' | '';

export interface PoExtractedItem {
  lineIndex: number;
  description: string;
  partNumber: string;
  rdaRef: string;
  project: string;
  assetNo: string;
  equipment: string;
  quantity: number | null;
  unit: string;
  unitPriceExclVat: number | null;
  totalExclVat: number | null;
  deliveryDate: string; // DD/MM/YYYY
}

export interface PoDocumentDivergence {
  severity: 'HIGH' | 'MEDIUM' | 'INFO';
  source: 'PDF_DOCS' | 'RDA_DB';
  lineIndex?: number;
  field: string;
  poValue: string;
  quotationValue?: string;
  rdaFormValue?: string;
  currentDbValue?: string;
  message: string;
}

export interface PoExtractedHeader {
  poNo: string;
  poDate: string; // DD/MM/YYYY
  supplier: string;
  nuit: string;
  buyer: string;
  currency: PoCurrency;
  project: string;
  rdaNo: string;
  assetNo: string;
  equipment: string;
  deliveryDate: string; // DD/MM/YYYY
  subtotalExclVat: number | null;
  vatAmount: number | null;
  vatRate: number | null;
  totalInclVat: number | null;
  documentsDetected: {
    hasPo: boolean;
    hasQuotation: boolean;
    hasRdaForm: boolean;
    pageCount?: number | null;
  };
}

export interface PoRdaCandidateSnapshot {
  recordKey: string; // unique composite warehouse:id:rowNumber
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  id: string;
  rowNumber: number | null;
  rdaNo: string;
  rdaDate: string;
  requestor: string;
  poNo: string;
  poDate: string;
  project: string;
  assetNo: string;
  equipment: string;
  description: string;
  partNumber: string;
  qtdRequested: number | string;
  unitM: string;
  supplierName: string;
  purchaseSite: string;
  unitPriceMzn: number | null;
  totalPriceMzn: number | null;
  unitPriceEur: number | null;
  totalPriceEur: number | null;
  status: string;
  score?: number;
  matchReasons?: string[];
}

export type PoMatchStatus = 'UNIQUE' | 'AMBIGUOUS' | 'UNMATCHED' | 'MANUAL' | 'SKIPPED';

export interface PoMatchedLineProposal {
  lineIndex: number;
  extracted: PoExtractedItem;
  matchStatus: PoMatchStatus;
  selectedCandidate: PoRdaCandidateSnapshot | null;
  candidates: PoRdaCandidateSnapshot[];
  divergences: PoDocumentDivergence[];
  hasExistingDifferentPo: boolean;
  existingPoNo: string;
}

export interface PoExistingUploadWarning {
  uploadId: string;
  poNo: string;
  fileName: string;
  uploadedBy: string;
  uploadedAt: string;
  linkedRdas: string[];
}

export interface PoExtractResponse {
  success: boolean;
  draftId: string;
  fileName: string;
  fileSizeBytes: number;
  extractionMode?: 'LOCAL_TEXT' | 'LOCAL_OCR' | 'LOCAL_HYBRID';
  rawTextPreview?: string;
  header: PoExtractedHeader;
  lines: PoMatchedLineProposal[];
  documentDivergences: PoDocumentDivergence[];
  duplicatePoWarning: PoExistingUploadWarning | null;
  error?: string;
}

export interface PoConfirmLinePayload {
  lineIndex: number;
  skip: boolean;
  targetWarehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  targetRecordId: string;
  targetRowNumber: number | null;
  targetRdaNo: string;
  fields: {
    poNo: string;
    poDate: string;
    supplierName: string;
    project: string;
    assetNo: string;
    equipment: string;
    partNumber: string;
    description: string;
    quantity: number | null;
    unit: string;
    unitPriceExclVat: number | null;
    totalExclVat: number | null;
    deliveryDate: string;
  };
}

export interface PoConfirmRequest {
  draftId: string;
  header: {
    poNo: string;
    poDate: string;
    supplier: string;
    nuit: string;
    buyer: string;
    currency: PoCurrency;
    project: string;
    deliveryDate: string;
    subtotalExclVat: number | null;
    vatAmount: number | null;
    vatRate: number | null;
    totalInclVat: number | null;
  };
  lines: PoConfirmLinePayload[];
  allowOverwriteExistingPo?: boolean;
}

export interface PoUploadHistoryItem {
  id: string;
  poNo: string;
  poDate: string;
  supplier: string;
  nuit: string;
  buyer: string;
  currency: PoCurrency;
  subtotalExclVat: number | null;
  vatAmount: number | null;
  totalInclVat: number | null;
  project: string;
  linkedRdas: string[];
  linkedWarehouses: string[];
  itemsUpdatedCount: number;
  fileName: string;
  fileSizeBytes: number;
  uploadedBy: string;
  uploadedByUsername: string;
  uploadedAt: string;
  rdaSheetSynced: boolean;
  trackingSheetSynced: boolean;
  syncNotes: string[];
}

export interface PoConfirmResponse {
  success: boolean;
  upload: PoUploadHistoryItem;
  rdaUpdatedCount: number;
  trackingUpdatedCount: number;
  rdaSheetSynced: boolean;
  trackingSheetSynced: boolean;
  syncNotes: string[];
  error?: string;
}

export interface PoExportExcelLinePayload {
  lineIndex: number;
  rdaNo: string;
  description: string;
  partNumber: string;
  project: string;
  assetNo: string;
  equipment: string;
  quantity: number | null;
  unit: string;
  unitPriceExclVat: number | null;
  totalExclVat: number | null;
  deliveryDate: string;
  supplierName: string;
  poNo: string;
  poDate: string;
}

export interface PoExportExcelRequest {
  fileName?: string;
  extractionMode?: 'LOCAL_TEXT' | 'LOCAL_OCR' | 'LOCAL_HYBRID';
  header: {
    poNo: string;
    poDate: string;
    supplier: string;
    nuit: string;
    buyer: string;
    currency: PoCurrency;
    project: string;
    rdaNo: string;
    assetNo: string;
    equipment: string;
    deliveryDate: string;
    subtotalExclVat: number | null;
    vatAmount: number | null;
    vatRate: number | null;
    totalInclVat: number | null;
  };
  lines: PoExportExcelLinePayload[];
  divergences?: PoDocumentDivergence[];
}
