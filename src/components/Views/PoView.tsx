import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  FileUp,
  FileText,
  FileSpreadsheet,
  Search,
  AlertTriangle,
  CheckCircle2,
  X,
  Download,
  Eye,
  RefreshCw,
  ArrowRight,
  SkipForward,
  RotateCcw,
  ShieldAlert,
  Loader2,
  FileCheck2,
  Clock,
  User,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  PoConfirmLinePayload,
  PoConfirmRequest,
  PoConfirmResponse,
  PoCurrency,
  PoDocumentDivergence,
  PoExportExcelRequest,
  PoExtractedHeader,
  PoExtractResponse,
  PoMatchStatus,
  PoMatchedLineProposal,
  PoRdaCandidateSnapshot,
  PoUploadHistoryItem,
} from '../../types/po';
import type { UserRole } from '../../types';
import { poService } from '../../services/poService';
import { useLanguage } from '../../i18n/LanguageContext';

interface PoViewProps {
  userRole: UserRole;
  onPoConfirmed?: () => void;
}

interface EditableProposalRow {
  lineIndex: number;
  skip: boolean;
  matchStatus: PoMatchStatus;
  matchReason: string;
  selectedCandidate: PoRdaCandidateSnapshot | null;
  candidates: PoRdaCandidateSnapshot[];
  serverDivergences: PoDocumentDivergence[];
  rdaNoHint: string;
  description: string;
  partNumber: string;
  quantity: string;
  unit: string;
  unitPriceExclVat: string;
  totalPriceExclVat: string;
  deliveryDate: string;
  project: string;
  assetNo: string;
  equipment: string;
  supplierName: string;
  poNo: string;
  poDate: string;
}

type ActiveSubTab = 'upload' | 'history';

const EMPTY_MARK = '—';

function formatMoney(val: number | null | undefined, currency: PoCurrency): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return EMPTY_MARK;
  const formatted = val.toLocaleString('pt-PT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${formatted} ${currency}` : formatted;
}

function parseEditableNumber(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const cleaned = s.replace(/[^\d,.\-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === ',') return null;
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  let normalized = cleaned;
  if (lastComma > lastDot) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma) {
    const decimals = cleaned.length - lastDot - 1;
    const dotCount = (cleaned.match(/\./g) || []).length;
    if (dotCount > 1 || (decimals === 3 && lastComma === -1 && cleaned.length > 4)) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function numToInput(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return String(val);
}

function formatDateTimePt(iso: string): string {
  if (!iso) return EMPTY_MARK;
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString('pt-PT', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const PoView: React.FC<PoViewProps> = ({ userRole, onPoConfirmed }) => {
  const { t } = useLanguage();
  const canWrite = userRole !== 'LEITOR';

  const [subTab, setSubTab] = useState<ActiveSubTab>('upload');

  // Upload & extraction state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [extractResult, setExtractResult] = useState<PoExtractResponse | null>(null);

  // Editable header state
  const [header, setHeader] = useState<PoExtractedHeader | null>(null);
  const [subtotalInput, setSubtotalInput] = useState('');
  const [vatInput, setVatInput] = useState('');
  const [vatRateInput, setVatRateInput] = useState('');
  const [totalInclVatInput, setTotalInclVatInput] = useState('');

  // Editable lines state
  const [rows, setRows] = useState<EditableProposalRow[]>([]);
  const [allowOverwriteExistingPo, setAllowOverwriteExistingPo] = useState(false);

  // RDA Picker modal state
  const [pickerLineIndex, setPickerLineIndex] = useState<number | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerWarehouse, setPickerWarehouse] = useState<string>('');
  const [pickerResults, setPickerResults] = useState<PoRdaCandidateSnapshot[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  // Save & Excel export state
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmResponse, setConfirmResponse] = useState<PoConfirmResponse | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccessFile, setExportSuccessFile] = useState<string | null>(null);
  const [showRawText, setShowRawText] = useState(false);

  // History state
  const [uploads, setUploads] = useState<PoUploadHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyError, setHistoryError] = useState<string | null>(null);

  // PDF Preview modal state
  const [pdfPreview, setPdfPreview] = useState<{ blobUrl: string; fileName: string } | null>(null);
  const [pdfLoadingId, setPdfLoadingId] = useState<string | null>(null);

  const loadHistory = useCallback(async (q = '') => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const list = await poService.listUploads({ q: q.trim() || undefined, limit: 100 });
      setUploads(list);
    } catch (err: any) {
      setHistoryError(err?.message || t('po.errorLoadHistory'));
    } finally {
      setHistoryLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (subTab === 'history') {
      void loadHistory(historyQuery);
    }
  }, [subTab, loadHistory]);

  useEffect(() => {
    return () => {
      if (pdfPreview?.blobUrl) {
        URL.revokeObjectURL(pdfPreview.blobUrl);
      }
    };
  }, [pdfPreview]);

  const hydrateFromExtract = (res: PoExtractResponse) => {
    setExtractResult(res);
    setHeader({ ...res.header });
    setSubtotalInput(numToInput(res.header.subtotalExclVat));
    setVatInput(numToInput(res.header.vatAmount));
    setVatRateInput(numToInput(res.header.vatRate));
    setTotalInclVatInput(numToInput(res.header.totalInclVat));
    setAllowOverwriteExistingPo(false);
    setSaveError(null);
    setConfirmResponse(null);
    setExportError(null);
    setExportSuccessFile(null);
    setShowRawText(false);

    const usedLineIndices = new Set<number>();
    const editable: EditableProposalRow[] = (res.lines || []).map((p: PoMatchedLineProposal, idx: number) => {
      let resolvedLineIndex =
        Number.isFinite(Number(p.lineIndex)) && Number(p.lineIndex) > 0
          ? Number(p.lineIndex)
          : idx + 1;
      while (usedLineIndices.has(resolvedLineIndex)) {
        resolvedLineIndex += 1;
      }
      usedLineIndices.add(resolvedLineIndex);

      return {
        lineIndex: resolvedLineIndex,
        skip: p.matchStatus === 'SKIPPED',
        matchStatus: p.matchStatus,
        matchReason:
          p.selectedCandidate?.matchReasons?.join(' · ') ||
          (p.matchStatus === 'AMBIGUOUS'
            ? t('po.statusAmbiguous')
            : p.matchStatus === 'UNMATCHED'
              ? t('po.statusUnmatched')
              : t('po.statusMatched')),
        selectedCandidate: p.selectedCandidate,
        candidates: p.candidates || [],
        serverDivergences: p.divergences || [],
        rdaNoHint: p.extracted.rdaRef || res.header.rdaNo || '',
        description: p.extracted.description || '',
        partNumber: p.extracted.partNumber || '',
        quantity: numToInput(p.extracted.quantity),
        unit: p.extracted.unit || '',
        unitPriceExclVat: numToInput(p.extracted.unitPriceExclVat),
        totalPriceExclVat: numToInput(p.extracted.totalExclVat),
        deliveryDate: p.extracted.deliveryDate || res.header.deliveryDate || '',
        project: p.extracted.project || res.header.project || '',
        assetNo: p.extracted.assetNo || res.header.assetNo || '',
        equipment: p.extracted.equipment || res.header.equipment || '',
        supplierName: res.header.supplier || '',
        poNo: res.header.poNo || '',
        poDate: res.header.poDate || '',
      };
    });
    setRows(editable);
  };

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setExtractError(t('po.errorPdfOnly'));
      return;
    }
    setExtracting(true);
    setExtractError(null);
    setSaveError(null);
    setConfirmResponse(null);
    try {
      const res = await poService.extractPoPdf(file);
      hydrateFromExtract(res);
    } catch (err: any) {
      setExtractError(err?.message || t('po.errorExtract'));
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleReset = () => {
    setExtractResult(null);
    setHeader(null);
    setRows([]);
    setExtractError(null);
    setSaveError(null);
    setConfirmResponse(null);
    setExportError(null);
    setExportSuccessFile(null);
    setShowRawText(false);
    setAllowOverwriteExistingPo(false);
  };

  const handleAddManualLine = () => {
    if (!header) return;
    const nextIndex = rows.reduce((max, r) => Math.max(max, r.lineIndex), 0) + 1;
    setRows((prev) => [
      ...prev,
      {
        lineIndex: nextIndex,
        skip: false,
        matchStatus: 'UNMATCHED',
        matchReason: t('po.statusUnmatched'),
        selectedCandidate: null,
        candidates: [],
        serverDivergences: [],
        rdaNoHint: header.rdaNo || '',
        description: '',
        partNumber: '',
        quantity: '',
        unit: '',
        unitPriceExclVat: '',
        totalPriceExclVat: '',
        deliveryDate: header.deliveryDate || '',
        project: header.project || '',
        assetNo: header.assetNo || '',
        equipment: header.equipment || '',
        supplierName: header.supplier || '',
        poNo: header.poNo || '',
        poDate: header.poDate || '',
      },
    ]);
  };

  const handleRemoveLine = (lineIndex: number) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.lineIndex !== lineIndex));
  };

  const updateHeaderField = <K extends keyof PoExtractedHeader>(
    key: K,
    value: PoExtractedHeader[K]
  ) => {
    if (!header) return;
    const prevVal = header[key];
    setHeader({ ...header, [key]: value });
    if (key === 'poNo' || key === 'poDate' || key === 'supplier' || key === 'deliveryDate') {
      setRows((prev) =>
        prev.map((row) => {
          const rowField: 'poNo' | 'poDate' | 'supplierName' | 'deliveryDate' =
            key === 'poNo'
              ? 'poNo'
              : key === 'poDate'
                ? 'poDate'
                : key === 'supplier'
                  ? 'supplierName'
                  : 'deliveryDate';
          if (row[rowField] === String(prevVal || '') || !row[rowField]) {
            return { ...row, [rowField]: String(value || '') };
          }
          return row;
        })
      );
    }
  };

  const updateRowField = (
    lineIndex: number,
    field: keyof EditableProposalRow,
    value: string | boolean
  ) => {
    setRows((prev) =>
      prev.map((r) => {
        if (r.lineIndex !== lineIndex) return r;
        const next: EditableProposalRow = { ...r, [field]: value } as EditableProposalRow;
        if (field === 'quantity' || field === 'unitPriceExclVat') {
          const q = parseEditableNumber(field === 'quantity' ? String(value) : r.quantity);
          const u = parseEditableNumber(
            field === 'unitPriceExclVat' ? String(value) : r.unitPriceExclVat
          );
          if (q !== null && u !== null && q > 0 && u >= 0) {
            next.totalPriceExclVat = String(Math.round(q * u * 100) / 100);
          }
        }
        return next;
      })
    );
  };

  const runPickerSearch = useCallback(async (q: string, wh: string) => {
    setPickerLoading(true);
    try {
      const list = await poService.searchRdaCandidates({
        q: q.trim() || undefined,
        warehouse: wh || undefined,
        limit: 80,
      });
      setPickerResults(list);
    } catch {
      setPickerResults([]);
    } finally {
      setPickerLoading(false);
    }
  }, []);

  const openRdaPicker = (row: EditableProposalRow) => {
    setPickerLineIndex(row.lineIndex);
    const initialQ = row.rdaNoHint || row.partNumber || '';
    setPickerQuery(initialQ);
    setPickerWarehouse('');
    if (row.candidates.length > 0 && !initialQ) {
      setPickerResults(row.candidates);
    } else {
      void runPickerSearch(initialQ, '');
    }
  };

  const selectCandidateForLine = (candidate: PoRdaCandidateSnapshot) => {
    if (pickerLineIndex === null) return;
    setRows((prev) =>
      prev.map((r) =>
        r.lineIndex === pickerLineIndex
          ? {
              ...r,
              selectedCandidate: candidate,
              matchStatus: 'MANUAL',
              matchReason: t('po.selectedManually'),
              skip: false,
            }
          : r
      )
    );
    setPickerLineIndex(null);
  };

  const validation = useMemo(() => {
    const activeRows = rows.filter((r) => !r.skip);
    const unmatchedRows = activeRows.filter((r) => !r.selectedCandidate);
    const targetCounts = new Map<string, number>();
    for (const r of activeRows) {
      if (r.selectedCandidate) {
        const k = r.selectedCandidate.recordKey;
        targetCounts.set(k, (targetCounts.get(k) || 0) + 1);
      }
    }
    const duplicateTargets = Array.from(targetCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([k]) => k);

    const normalizedPo = String(header?.poNo || '').trim().toUpperCase();
    const existingPoConflicts = activeRows.filter((r) => {
      const existingPo = String(r.selectedCandidate?.poNo || '').trim().toUpperCase();
      return Boolean(existingPo && normalizedPo && existingPo !== normalizedPo);
    });

    const currencyValid = header?.currency === 'MZN' || header?.currency === 'EUR';
    const poNoValid = Boolean(String(header?.poNo || '').trim());

    const canConfirm =
      canWrite &&
      Boolean(extractResult?.draftId) &&
      poNoValid &&
      currencyValid &&
      activeRows.length > 0 &&
      unmatchedRows.length === 0 &&
      duplicateTargets.length === 0 &&
      (existingPoConflicts.length === 0 || allowOverwriteExistingPo);

    return {
      activeRows,
      unmatchedRows,
      duplicateTargets,
      existingPoConflicts,
      currencyValid,
      poNoValid,
      canConfirm,
    };
  }, [rows, header, canWrite, extractResult, allowOverwriteExistingPo]);

  const allDivergences = useMemo<PoDocumentDivergence[]>(() => {
    const list: PoDocumentDivergence[] = [...(extractResult?.documentDivergences || [])];
    const seen = new Set<string>();
    const pushUnique = (d: PoDocumentDivergence) => {
      const key = `${d.lineIndex ?? ''}|${d.field}|${d.message}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(d);
    };

    const poNoNorm = String(header?.poNo || '').trim().toUpperCase();
    for (const row of rows) {
      if (row.skip) continue;
      for (const sd of row.serverDivergences) {
        pushUnique(sd);
      }
      const cand = row.selectedCandidate;
      if (!cand) continue;
      if (cand.poNo && poNoNorm && cand.poNo.trim().toUpperCase() !== poNoNorm) {
        pushUnique({
          severity: 'HIGH',
          source: 'RDA_DB',
          lineIndex: row.lineIndex,
          field: `${t('po.lineShort')} #${row.lineIndex} · PO Nº`,
          poValue: header?.poNo || '',
          currentDbValue: cand.poNo,
          message: t('po.divOtherPo', { rda: cand.rdaNo, po: cand.poNo }),
        });
      }
      const qNum = parseEditableNumber(row.quantity);
      const rdaQty = parseEditableNumber(cand.qtdRequested);
      if (qNum !== null && rdaQty !== null && Math.abs(qNum - rdaQty) > 0.001) {
        pushUnique({
          severity: 'MEDIUM',
          source: 'RDA_DB',
          lineIndex: row.lineIndex,
          field: `${t('po.lineShort')} #${row.lineIndex} · ${t('po.quantity')}`,
          poValue: String(qNum),
          currentDbValue: String(rdaQty),
          message: t('po.divQtyMismatch', { rda: cand.rdaNo }),
        });
      }
    }
    return list;
  }, [extractResult, rows, header, t]);

  const handleConfirmSave = async () => {
    if (!extractResult || !header || !validation.canConfirm) return;
    setSaving(true);
    setSaveError(null);
    try {
      const lines: PoConfirmLinePayload[] = rows.map((r) => ({
        lineIndex: r.lineIndex,
        skip: r.skip,
        targetWarehouse: r.selectedCandidate?.warehouse || 'PEMBA',
        targetRecordId: r.selectedCandidate?.id || '',
        targetRowNumber: r.selectedCandidate?.rowNumber ?? null,
        targetRdaNo: r.selectedCandidate?.rdaNo || r.rdaNoHint,
        fields: {
          poNo: r.poNo.trim() || header.poNo.trim(),
          poDate: r.poDate.trim() || header.poDate.trim(),
          supplierName: r.supplierName.trim() || header.supplier.trim(),
          project: r.project.trim(),
          assetNo: r.assetNo.trim(),
          equipment: r.equipment.trim(),
          partNumber: r.partNumber.trim(),
          description: r.description.trim(),
          quantity: parseEditableNumber(r.quantity),
          unit: r.unit.trim(),
          unitPriceExclVat: parseEditableNumber(r.unitPriceExclVat),
          totalExclVat: parseEditableNumber(r.totalPriceExclVat),
          deliveryDate: r.deliveryDate.trim() || header.deliveryDate.trim(),
        },
      }));

      const payload: PoConfirmRequest = {
        draftId: extractResult.draftId,
        header: {
          poNo: header.poNo.trim(),
          poDate: header.poDate.trim(),
          supplier: header.supplier.trim(),
          nuit: header.nuit.trim(),
          buyer: header.buyer.trim(),
          currency: header.currency,
          project: header.project.trim(),
          deliveryDate: header.deliveryDate.trim(),
          subtotalExclVat: parseEditableNumber(subtotalInput),
          vatAmount: parseEditableNumber(vatInput),
          vatRate: parseEditableNumber(vatRateInput),
          totalInclVat: parseEditableNumber(totalInclVatInput),
        },
        lines,
        allowOverwriteExistingPo,
      };

      const resp = await poService.confirmPoUpload(payload);
      setConfirmResponse(resp);
      onPoConfirmed?.();
      void loadHistory(historyQuery);
    } catch (err: any) {
      setSaveError(err?.message || t('po.errorConfirm'));
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = async () => {
    if (!header) return;
    setExportingExcel(true);
    setExportError(null);
    setExportSuccessFile(null);
    try {
      const exportRows = rows.some((r) => !r.skip) ? rows.filter((r) => !r.skip) : rows;
      const payload: PoExportExcelRequest = {
        fileName: extractResult?.fileName || 'po.pdf',
        extractionMode: extractResult?.extractionMode,
        header: {
          poNo: header.poNo.trim(),
          poDate: header.poDate.trim(),
          supplier: header.supplier.trim(),
          nuit: header.nuit.trim(),
          buyer: header.buyer.trim(),
          currency: header.currency,
          project: header.project.trim(),
          rdaNo: header.rdaNo.trim(),
          assetNo: header.assetNo.trim(),
          equipment: header.equipment.trim(),
          deliveryDate: header.deliveryDate.trim(),
          subtotalExclVat: parseEditableNumber(subtotalInput),
          vatAmount: parseEditableNumber(vatInput),
          vatRate: parseEditableNumber(vatRateInput),
          totalInclVat: parseEditableNumber(totalInclVatInput),
        },
        lines: exportRows.map((r) => ({
          lineIndex: r.lineIndex,
          rdaNo: r.selectedCandidate?.rdaNo || r.rdaNoHint || header.rdaNo || '',
          description: r.description.trim(),
          partNumber: r.partNumber.trim(),
          project: r.project.trim() || header.project.trim(),
          assetNo: r.assetNo.trim() || header.assetNo.trim(),
          equipment: r.equipment.trim() || header.equipment.trim(),
          quantity: parseEditableNumber(r.quantity),
          unit: r.unit.trim(),
          unitPriceExclVat: parseEditableNumber(r.unitPriceExclVat),
          totalExclVat: parseEditableNumber(r.totalPriceExclVat),
          deliveryDate: r.deliveryDate.trim() || header.deliveryDate.trim(),
          supplierName: r.supplierName.trim() || header.supplier.trim(),
          poNo: r.poNo.trim() || header.poNo.trim(),
          poDate: r.poDate.trim() || header.poDate.trim(),
        })),
        divergences: allDivergences,
      };

      const result = await poService.exportPoExcel(payload);
      const a = document.createElement('a');
      a.href = result.blobUrl;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(result.blobUrl), 5000);
      setExportSuccessFile(result.fileName);
    } catch (err: any) {
      setExportError(err?.message || t('po.errorExportExcel'));
    } finally {
      setExportingExcel(false);
    }
  };

  const handleOpenPdf = async (uploadId: string, downloadOnly = false) => {
    setPdfLoadingId(uploadId);
    try {
      const result = await poService.fetchPdfBlobUrl(uploadId);
      if (downloadOnly) {
        const a = document.createElement('a');
        a.href = result.blobUrl;
        a.download = result.fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(result.blobUrl), 5000);
      } else {
        if (pdfPreview?.blobUrl) URL.revokeObjectURL(pdfPreview.blobUrl);
        setPdfPreview(result);
      }
    } catch (err: any) {
      setHistoryError(err?.message || t('po.errorOpenPdf'));
    } finally {
      setPdfLoadingId(null);
    }
  };

  const currency: PoCurrency = header?.currency || '';
  const priceColUnitLabel =
    currency === 'EUR'
      ? 'UNIT PRICE EUR'
      : currency === 'MZN'
        ? 'UNIT PRICE MZN'
        : t('po.unitPriceExclVat');
  const priceColTotalLabel =
    currency === 'EUR'
      ? 'TOTAL PRICE EUR'
      : currency === 'MZN'
        ? 'TOTAL PRICE MZN'
        : t('po.totalPriceExclVat');

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-5 space-y-5">
      {/* Page Header & Sub-Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
            {t('po.title')}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {t('po.subtitle')}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 p-0.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubTab('upload')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
              subTab === 'upload'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t('po.tabUpload')}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
              subTab === 'history'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t('po.tabHistory')}
          </button>
        </div>
      </div>

      {/* TAB 1: UPLOAD & CONFIRM */}
      {subTab === 'upload' && (
        <div className="space-y-5">
          {!canWrite && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('po.readOnlyWarning')}</span>
            </div>
          )}

          {/* Dropzone when no active extract */}
          {!extractResult && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!extracting) setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (extracting) return;
                  const f = e.dataTransfer.files?.[0];
                  void handleFileSelected(f);
                }}
                className={`rounded-xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors ${
                  isDragging
                    ? 'border-slate-900 dark:border-slate-200 bg-slate-50 dark:bg-slate-800/60'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={extracting}
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  className="hidden"
                />

                {extracting ? (
                  <div className="space-y-3 max-w-md mx-auto">
                    <Loader2 className="w-8 h-8 animate-spin text-slate-700 dark:text-slate-200 mx-auto" />
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {t('po.extractingTitle')}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t('po.extractingDesc')}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4 max-w-lg mx-auto">
                    <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center mx-auto text-slate-700 dark:text-slate-200">
                      <FileUp className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                        {t('po.dropzoneTitle')}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {t('po.dropzoneDesc')}
                      </p>
                    </div>
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-semibold transition cursor-pointer"
                      >
                        {t('po.selectPdfBtn')}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      {t('po.dropzoneHint')}
                    </p>
                  </div>
                )}
              </div>

              {extractError && (
                <div className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3.5 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{extractError}</span>
                </div>
              )}
            </section>
          )}

          {/* Post-Confirmation Success Screen */}
          {confirmResponse && (
            <section className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t('po.savedTitle')}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {t('po.savedSummary', {
                        po: confirmResponse.upload.poNo,
                        count: confirmResponse.rdaUpdatedCount,
                        rdas: confirmResponse.upload.linkedRdas.join(', ') || EMPTY_MARK,
                      })}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleOpenPdf(confirmResponse.upload.id, false)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {t('po.viewPdf')}
                  </button>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-semibold hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
                  >
                    {t('po.uploadAnother')}
                  </button>
                </div>
              </div>

              {/* Sync status details */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {t('po.syncRdaSheetTitle')}
                  </span>
                  <span
                    className={
                      confirmResponse.rdaSheetSynced
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-amber-700 dark:text-amber-400 font-semibold'
                    }
                  >
                    {confirmResponse.rdaSheetSynced
                      ? `${t('po.syncedOk')} (${confirmResponse.rdaUpdatedCount})`
                      : `${confirmResponse.rdaUpdatedCount}`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    {t('po.syncTrackingSheetTitle')}
                  </span>
                  <span
                    className={
                      confirmResponse.trackingSheetSynced
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-amber-700 dark:text-amber-400 font-semibold'
                    }
                  >
                    {confirmResponse.trackingSheetSynced
                      ? `${t('po.syncedOk')} (${confirmResponse.trackingUpdatedCount})`
                      : `${confirmResponse.trackingUpdatedCount}`}
                  </span>
                </div>
              </div>

              {confirmResponse.syncNotes.length > 0 && (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                  {confirmResponse.syncNotes.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Review & Editable Confirmation Screen */}
          {extractResult && header && !confirmResponse && (
            <div className="space-y-5">
              {/* Top Action Bar */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap text-xs">
                      <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[300px]">
                        {extractResult.fileName}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {t('po.detectedDocs')}:{' '}
                        {[
                          header.documentsDetected?.hasPo ? 'PO' : null,
                          header.documentsDetected?.hasQuotation ? t('po.docQuotation') : null,
                          header.documentsDetected?.hasRdaForm ? t('po.docRdaForm') : null,
                        ]
                          .filter(Boolean)
                          .join(', ') || 'PDF'}
                      </span>
                      {extractResult.extractionMode && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            {extractResult.extractionMode === 'LOCAL_OCR'
                              ? t('po.extractionModeLocalOcr')
                              : extractResult.extractionMode === 'LOCAL_HYBRID'
                                ? t('po.extractionModeLocalHybrid')
                                : t('po.extractionModeLocalText')}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {t('po.reviewNotice')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {extractResult.rawTextPreview && (
                      <button
                        type="button"
                        onClick={() => setShowRawText((v) => !v)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {showRawText ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        {t('po.rawTextToggle')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleExportExcel()}
                      disabled={exportingExcel || saving}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-40 cursor-pointer"
                    >
                      {exportingExcel ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                      )}
                      {exportingExcel ? t('po.exportingExcelBtn') : t('po.exportExcelBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={handleReset}
                      disabled={saving || exportingExcel}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('po.cancelNewPdf')}
                    </button>
                  </div>
                </div>

                {exportSuccessFile && (
                  <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{t('po.exportExcelDone', { file: exportSuccessFile })}</span>
                  </div>
                )}

                {exportError && (
                  <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{exportError}</span>
                  </div>
                )}

                {showRawText && extractResult.rawTextPreview && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <pre className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-[11px] font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                      {extractResult.rawTextPreview}
                    </pre>
                  </div>
                )}
              </div>

              {/* Duplicate PO Warning */}
              {extractResult.duplicatePoWarning && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 p-4 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <div className="font-semibold">{t('po.duplicatePoTitle')}</div>
                    <p className="mt-0.5">
                      {t('po.duplicatePoDesc', {
                        po: extractResult.duplicatePoWarning.poNo,
                        user: extractResult.duplicatePoWarning.uploadedBy,
                        date: formatDateTimePt(extractResult.duplicatePoWarning.uploadedAt),
                        rdas: extractResult.duplicatePoWarning.linkedRdas.join(', ') || EMPTY_MARK,
                      })}
                    </p>
                  </div>
                </div>
              )}

              {/* Divergences Panel */}
              {allDivergences.length > 0 && (
                <section className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 overflow-hidden">
                  <div className="px-4 py-3 border-b border-amber-100 dark:border-amber-900/40 bg-amber-50/60 dark:bg-amber-950/25 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {t('po.divergencesTitle')} ({allDivergences.length})
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {allDivergences.map((div, idx) => (
                      <div
                        key={idx}
                        className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                            <span
                              className={
                                div.severity === 'HIGH'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }
                            >
                              [{div.severity === 'HIGH' ? t('po.sevError') : t('po.sevWarning')}]
                            </span>
                            <span>{div.field}</span>
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">{div.message}</div>
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                          {div.poValue ? <span>PO: {div.poValue}</span> : null}
                          {div.quotationValue ? (
                            <span>
                              {t('po.docQuotation')}: {div.quotationValue}
                            </span>
                          ) : null}
                          {div.rdaFormValue ? (
                            <span>
                              {t('po.docRdaForm')}: {div.rdaFormValue}
                            </span>
                          ) : null}
                          {div.currentDbValue ? <span>RDA: {div.currentDbValue}</span> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Editable PO Header & VAT Summary */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
                    {t('po.headerSectionTitle')}
                  </h3>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('po.noFxNote')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.poNo')} *
                    </label>
                    <input
                      type="text"
                      value={header.poNo}
                      onChange={(e) => updateHeaderField('poNo', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.poDate')} (DD/MM/AAAA)
                    </label>
                    <input
                      type="text"
                      value={header.poDate}
                      placeholder="DD/MM/AAAA"
                      onChange={(e) => updateHeaderField('poDate', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.currency')} *
                    </label>
                    <select
                      value={header.currency}
                      onChange={(e) => updateHeaderField('currency', e.target.value as PoCurrency)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    >
                      <option value="">{t('po.selectCurrency')}</option>
                      <option value="MZN">MZN (Moçambique — UNIT/TOTAL PRICE MZN)</option>
                      <option value="EUR">EUR (Itália — UNIT/TOTAL PRICE EUR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.deliveryDate')} ({t('po.trackingPrevLabel')})
                    </label>
                    <input
                      type="text"
                      value={header.deliveryDate}
                      placeholder="DD/MM/AAAA"
                      onChange={(e) => updateHeaderField('deliveryDate', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.supplier')}
                    </label>
                    <input
                      type="text"
                      value={header.supplier}
                      onChange={(e) => updateHeaderField('supplier', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.nuit')}
                    </label>
                    <input
                      type="text"
                      value={header.nuit}
                      onChange={(e) => updateHeaderField('nuit', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.buyer')}
                    </label>
                    <input
                      type="text"
                      value={header.buyer}
                      onChange={(e) => updateHeaderField('buyer', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.projectJob')}
                    </label>
                    <input
                      type="text"
                      value={header.project}
                      onChange={(e) => updateHeaderField('project', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.rdaNoHeader')}
                    </label>
                    <input
                      type="text"
                      value={header.rdaNo}
                      onChange={(e) => updateHeaderField('rdaNo', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.assetNo')}
                    </label>
                    <input
                      type="text"
                      value={header.assetNo}
                      onChange={(e) => updateHeaderField('assetNo', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      {t('po.equipment')}
                    </label>
                    <input
                      type="text"
                      value={header.equipment}
                      onChange={(e) => updateHeaderField('equipment', e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
                    />
                  </div>
                </div>

                {/* VAT Breakdown Bar */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                      {t('po.totalsVatTitle')}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t('po.savedExclVatNote')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t('po.subtotalExclVat')} {currency ? `(${currency})` : ''}
                      </label>
                      <input
                        type="text"
                        value={subtotalInput}
                        onChange={(e) => setSubtotalInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t('po.vatAmount')} {currency ? `(${currency})` : ''}
                      </label>
                      <input
                        type="text"
                        value={vatInput}
                        onChange={(e) => setVatInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t('po.vatRate')} (%)
                      </label>
                      <input
                        type="text"
                        value={vatRateInput}
                        onChange={(e) => setVatRateInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t('po.totalInclVat')} {currency ? `(${currency})` : ''}
                      </label>
                      <input
                        type="text"
                        value={totalInclVatInput}
                        onChange={(e) => setTotalInclVatInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </section>

              {/* Item-by-Item Current vs New Comparison Cards */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wide">
                      {t('po.itemsSectionTitle')} ({rows.length})
                    </h3>
                    <button
                      type="button"
                      onClick={handleAddManualLine}
                      className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('po.addLineBtn')}
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('po.emptyPreservesNote')}
                  </span>
                </div>

                {rows.map((row, rowIdx) => {
                  const cand = row.selectedCandidate;
                  const isDupTarget =
                    !row.skip &&
                    cand &&
                    validation.duplicateTargets.includes(cand.recordKey);
                  const hasOtherPo =
                    !row.skip &&
                    cand?.poNo &&
                    header.poNo.trim() &&
                    cand.poNo.trim().toUpperCase() !== header.poNo.trim().toUpperCase();

                  const currentUnitPrice =
                    currency === 'EUR' ? cand?.unitPriceEur : cand?.unitPriceMzn;
                  const currentTotalPrice =
                    currency === 'EUR' ? cand?.totalPriceEur : cand?.totalPriceMzn;

                  const comparisonFields: Array<{
                    label: string;
                    currentVal: string;
                    field: keyof EditableProposalRow;
                    mono?: boolean;
                    placeholder?: string;
                  }> = [
                    {
                      label: 'PO Nº',
                      currentVal: cand?.poNo || EMPTY_MARK,
                      field: 'poNo',
                      mono: true,
                    },
                    {
                      label: 'PO DATE',
                      currentVal: cand?.poDate || EMPTY_MARK,
                      field: 'poDate',
                      mono: true,
                      placeholder: 'DD/MM/AAAA',
                    },
                    {
                      label: 'SUPPLIER NAME',
                      currentVal: cand?.supplierName || EMPTY_MARK,
                      field: 'supplierName',
                    },
                    {
                      label: 'PROJECT',
                      currentVal: cand?.project || EMPTY_MARK,
                      field: 'project',
                      mono: true,
                    },
                    {
                      label: 'ASSET Nº',
                      currentVal: cand?.assetNo || EMPTY_MARK,
                      field: 'assetNo',
                      mono: true,
                    },
                    {
                      label: t('po.equipment'),
                      currentVal: cand?.equipment || EMPTY_MARK,
                      field: 'equipment',
                    },
                    {
                      label: t('po.description'),
                      currentVal: cand?.description || EMPTY_MARK,
                      field: 'description',
                    },
                    {
                      label: t('po.partNumber'),
                      currentVal: cand?.partNumber || EMPTY_MARK,
                      field: 'partNumber',
                      mono: true,
                    },
                    {
                      label: t('po.quantity'),
                      currentVal:
                        cand?.qtdRequested !== null &&
                        cand?.qtdRequested !== undefined &&
                        String(cand.qtdRequested).trim() !== ''
                          ? String(cand.qtdRequested)
                          : EMPTY_MARK,
                      field: 'quantity',
                      mono: true,
                    },
                    {
                      label: t('po.unit'),
                      currentVal: cand?.unitM || EMPTY_MARK,
                      field: 'unit',
                    },
                    {
                      label: `${priceColUnitLabel} (${t('po.exclVatShort')})`,
                      currentVal: formatMoney(currentUnitPrice, currency),
                      field: 'unitPriceExclVat',
                      mono: true,
                    },
                    {
                      label: `${priceColTotalLabel} (${t('po.exclVatShort')})`,
                      currentVal: formatMoney(currentTotalPrice, currency),
                      field: 'totalPriceExclVat',
                      mono: true,
                    },
                    {
                      label: t('po.deliveryDate'),
                      currentVal: EMPTY_MARK,
                      field: 'deliveryDate',
                      mono: true,
                      placeholder: 'DD/MM/AAAA',
                    },
                  ];

                  return (
                    <article
                      key={`po-row-${row.lineIndex}-${rowIdx}`}
                      className={`rounded-xl border bg-white dark:bg-slate-900 overflow-hidden transition ${
                        row.skip
                          ? 'border-slate-200 dark:border-slate-800 opacity-60'
                          : !cand || isDupTarget
                            ? 'border-red-300 dark:border-red-800'
                            : hasOtherPo
                              ? 'border-amber-300 dark:border-amber-800'
                              : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Line Header */}
                      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 flex items-center gap-2.5 flex-wrap text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                            #{row.lineIndex}
                          </span>
                          {row.skip ? (
                            <span className="font-semibold text-slate-500">
                              {t('po.statusSkipped')}
                            </span>
                          ) : cand ? (
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {t('po.statusMatched')}:{' '}
                              <span className="font-mono">
                                {cand.rdaNo} ({cand.warehouse})
                              </span>
                            </span>
                          ) : (
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              {row.matchStatus === 'AMBIGUOUS'
                                ? t('po.statusAmbiguous')
                                : t('po.statusUnmatched')}
                            </span>
                          )}
                          {row.rdaNoHint && !cand && (
                            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              ({t('po.detectedRef')}: {row.rdaNoHint})
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openRdaPicker(row)}
                            className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Search className="w-3.5 h-3.5" />
                            {cand ? t('po.changeRda') : t('po.chooseRda')}
                          </button>
                          <button
                            type="button"
                            onClick={() => updateRowField(row.lineIndex, 'skip', !row.skip)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <SkipForward className="w-3.5 h-3.5" />
                            {row.skip ? t('po.includeLine') : t('po.skipLine')}
                          </button>
                          {rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(row.lineIndex)}
                              title={t('po.removeLineBtn')}
                              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Match Reason / Warnings */}
                      {!row.skip && (
                        <div className="px-4 py-2 text-[11px] border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                          <span>{row.matchReason}</span>
                          {isDupTarget && (
                            <span className="font-semibold text-red-700 dark:text-red-400">
                              {t('po.errorDuplicateTarget')}
                            </span>
                          )}
                          {hasOtherPo && cand && (
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                              {t('po.existingPoLineWarn', { po: cand.poNo })}
                            </span>
                          )}
                        </div>
                      )}

                      {/* Quick Candidate Suggestions when Ambiguous */}
                      {!row.skip && !cand && row.candidates.length > 0 && (
                        <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 bg-amber-50/40 dark:bg-amber-950/20 space-y-2">
                          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {t('po.candidatesFoundHint')}
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {row.candidates.map((c) => (
                              <button
                                key={c.recordKey}
                                type="button"
                                onClick={() => {
                                  setRows((prev) =>
                                    prev.map((r) =>
                                      r.lineIndex === row.lineIndex
                                        ? {
                                            ...r,
                                            selectedCandidate: c,
                                            matchStatus: 'MANUAL',
                                            matchReason: t('po.selectedManually'),
                                          }
                                        : r
                                    )
                                  );
                                }}
                                className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-500 transition text-xs space-y-0.5 cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                                    {c.rdaNo} · {c.warehouse}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500">
                                    {c.partNumber || EMPTY_MARK}
                                  </span>
                                </div>
                                <div className="text-slate-700 dark:text-slate-300 truncate">
                                  {c.description || EMPTY_MARK}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono flex gap-3">
                                  <span>JOB: {c.project || EMPTY_MARK}</span>
                                  <span>ASSET: {c.assetNo || EMPTY_MARK}</span>
                                  <span>PO: {c.poNo || EMPTY_MARK}</span>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Side-by-Side Current vs New Editable Table */}
                      {!row.skip && (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                <th className="py-2 px-4 w-48">{t('po.colField')}</th>
                                <th className="py-2 px-4">{t('po.colCurrentRda')}</th>
                                <th className="py-2 px-2 w-8 text-center" aria-hidden="true" />
                                <th className="py-2 px-4">{t('po.colNewPo')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                              {comparisonFields.map((cf) => {
                                const newVal = String(row[cf.field] ?? '');
                                const changed =
                                  newVal.trim() !== '' &&
                                  cf.currentVal !== EMPTY_MARK &&
                                  newVal.trim().toUpperCase() !== cf.currentVal.trim().toUpperCase();
                                return (
                                  <tr
                                    key={cf.field}
                                    className="hover:bg-slate-50/40 dark:hover:bg-slate-800/20"
                                  >
                                    <td className="py-2 px-4 font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
                                      {cf.label}
                                    </td>
                                    <td
                                      className={`py-2 px-4 text-slate-700 dark:text-slate-300 break-words ${
                                        cf.mono ? 'font-mono tabular-nums' : ''
                                      } ${cf.currentVal === EMPTY_MARK ? 'text-slate-400' : ''}`}
                                    >
                                      {cf.currentVal}
                                    </td>
                                    <td
                                      className="py-2 px-2 text-center text-slate-400"
                                      aria-hidden="true"
                                    >
                                      <ArrowRight className="w-3.5 h-3.5 mx-auto" />
                                    </td>
                                    <td className="py-1.5 px-4">
                                      <input
                                        type="text"
                                        value={newVal}
                                        placeholder={cf.placeholder || t('po.keepCurrentPlaceholder')}
                                        onChange={(e) =>
                                          updateRowField(row.lineIndex, cf.field, e.target.value)
                                        }
                                        className={`w-full rounded-md border px-2.5 py-1 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500 ${
                                          cf.mono ? 'font-mono tabular-nums' : ''
                                        } ${
                                          changed
                                            ? 'border-amber-400 dark:border-amber-700'
                                            : 'border-slate-200 dark:border-slate-700'
                                        }`}
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </article>
                  );
                })}
              </section>

              {/* Existing PO Overwrite Confirmation */}
              {validation.existingPoConflicts.length > 0 && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                  <div className="font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>{t('po.overwriteConflictTitle')}</span>
                  </div>
                  <p>{t('po.overwriteConflictDesc')}</p>
                  <label className="inline-flex items-center gap-2 font-semibold cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={allowOverwriteExistingPo}
                      onChange={(e) => setAllowOverwriteExistingPo(e.target.checked)}
                      className="rounded border-amber-500"
                    />
                    <span>{t('po.overwriteConfirmCheck')}</span>
                  </label>
                </div>
              )}

              {/* Validation & Save Footer */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="text-xs space-y-1">
                  <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                    • {t('po.excelReadyHint')}
                  </div>
                  {!validation.poNoValid && (
                    <div className="text-slate-500 dark:text-slate-400">
                      • {t('po.blockMissingPoNo')}
                    </div>
                  )}
                  {!validation.currencyValid && (
                    <div className="text-slate-500 dark:text-slate-400">
                      • {t('po.blockMissingCurrency')}
                    </div>
                  )}
                  {validation.activeRows.length === 0 && (
                    <div className="text-slate-500 dark:text-slate-400">
                      • {t('po.blockNoActiveLines')}
                    </div>
                  )}
                  {validation.unmatchedRows.length > 0 && (
                    <div className="text-slate-500 dark:text-slate-400">
                      • {t('po.blockUnmatchedLines', { count: validation.unmatchedRows.length })}
                    </div>
                  )}
                  {validation.duplicateTargets.length > 0 && (
                    <div className="text-red-700 dark:text-red-400 font-medium">
                      • {t('po.blockDuplicateTargets')}
                    </div>
                  )}
                  {validation.canConfirm && (
                    <div className="text-emerald-700 dark:text-emerald-400 font-medium">
                      • {t('po.readyToSave', { count: validation.activeRows.length })}
                    </div>
                  )}
                  {saveError && (
                    <div className="text-red-700 dark:text-red-400 font-semibold pt-1">
                      {saveError}
                    </div>
                  )}
                  {exportError && (
                    <div className="text-red-700 dark:text-red-400 font-semibold pt-1">
                      {exportError}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={exportingExcel || saving}
                    onClick={() => void handleExportExcel()}
                    className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition disabled:opacity-40 cursor-pointer"
                  >
                    {exportingExcel ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {t('po.exportingExcelBtn')}
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="w-4 h-4" />
                        {t('po.exportExcelBtn')}
                      </>
                    )}
                  </button>

                  {canWrite && (
                    <button
                      type="button"
                      disabled={!validation.canConfirm || saving || exportingExcel}
                      onClick={() => void handleConfirmSave()}
                      className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-2 transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {saving ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          {t('po.savingBtn')}
                        </>
                      ) : (
                        <>
                          <FileCheck2 className="w-4 h-4" />
                          {t('po.confirmSaveBtn')}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: ARCHIVED PO PDFs HISTORY */}
      {subTab === 'history' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void loadHistory(historyQuery);
                }}
                placeholder={t('po.historySearchPlaceholder')}
                className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadHistory(historyQuery)}
              disabled={historyLoading}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              {t('po.refreshHistory')}
            </button>
          </div>

          {historyError && (
            <div className="p-4 text-xs text-red-700 dark:text-red-400 border-b border-slate-100 dark:border-slate-800">
              {historyError}
            </div>
          )}

          {historyLoading ? (
            <div className="p-10 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
              {t('po.loadingHistory')}
            </div>
          ) : uploads.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('po.historyEmpty')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">PO Nº</th>
                    <th className="py-2.5 px-4">{t('po.poDate')}</th>
                    <th className="py-2.5 px-4">{t('po.supplier')}</th>
                    <th className="py-2.5 px-4">{t('po.linkedRdasCol')}</th>
                    <th className="py-2.5 px-4 text-right">{t('po.subtotalExclVat')}</th>
                    <th className="py-2.5 px-4 text-right">{t('po.vatAmount')}</th>
                    <th className="py-2.5 px-4">{t('po.uploadedByCol')}</th>
                    <th className="py-2.5 px-4 text-right">{t('po.pdfCol')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {uploads.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {u.poNo}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {u.poDate || EMPTY_MARK}
                      </td>
                      <td className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-[220px] truncate">
                        {u.supplier || EMPTY_MARK}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {u.linkedRdas.join(', ') || EMPTY_MARK}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatMoney(u.subtotalExclVat, u.currency)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatMoney(u.vatAmount, u.currency)}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{u.uploadedBy}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono mt-0.5">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatDateTimePt(u.uploadedAt)}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={pdfLoadingId === u.id}
                            onClick={() => void handleOpenPdf(u.id, false)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={t('po.viewPdf')}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={pdfLoadingId === u.id}
                            onClick={() => void handleOpenPdf(u.id, true)}
                            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={t('po.downloadPdf')}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* MODAL: Searchable RDA Line Picker */}
      {pickerLineIndex !== null && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl max-h-[85vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {t('po.pickerTitle', { line: pickerLineIndex })}
              </h3>
              <button
                type="button"
                onClick={() => setPickerLineIndex(null)}
                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
              <input
                type="text"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void runPickerSearch(pickerQuery, pickerWarehouse);
                }}
                placeholder={t('po.pickerSearchPlaceholder')}
                className="flex-1 min-w-[200px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-slate-500"
              />
              <select
                value={pickerWarehouse}
                onChange={(e) => {
                  setPickerWarehouse(e.target.value);
                  void runPickerSearch(pickerQuery, e.target.value);
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="">{t('po.allWarehouses')}</option>
                <option value="PEMBA">PEMBA</option>
                <option value="AFUNGI">AFUNGI</option>
                <option value="MAPUTO">MAPUTO</option>
              </select>
              <button
                type="button"
                onClick={() => void runPickerSearch(pickerQuery, pickerWarehouse)}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
              >
                {t('po.searchBtn')}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {pickerLoading ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                  {t('po.searchingRdas')}
                </div>
              ) : pickerResults.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {t('po.pickerNoResults')}
                </div>
              ) : (
                pickerResults.map((cand) => (
                  <button
                    key={cand.recordKey}
                    type="button"
                    onClick={() => selectCandidateForLine(cand)}
                    className="w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition text-xs space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {cand.rdaNo} · {cand.warehouse}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        PN: {cand.partNumber || EMPTY_MARK}
                      </span>
                    </div>
                    <div className="text-slate-800 dark:text-slate-200">
                      {cand.description || EMPTY_MARK}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>JOB: {cand.project || EMPTY_MARK}</span>
                      <span>ASSET: {cand.assetNo || EMPTY_MARK}</span>
                      <span>
                        QTD: {cand.qtdRequested ?? EMPTY_MARK} {cand.unitM || ''}
                      </span>
                      <span>PO: {cand.poNo || EMPTY_MARK}</span>
                      <span>STATUS: {cand.status || EMPTY_MARK}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: In-App PDF Viewer */}
      {pdfPreview && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="w-full max-w-5xl h-[88vh] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {pdfPreview.fileName}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={pdfPreview.blobUrl}
                  download={pdfPreview.fileName}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('po.downloadPdf')}
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(pdfPreview.blobUrl);
                    setPdfPreview(null);
                  }}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={pdfPreview.blobUrl}
              title={pdfPreview.fileName}
              className="flex-1 w-full bg-slate-100 dark:bg-slate-950"
            />
          </div>
        </div>
      )}
    </div>
  );
};
