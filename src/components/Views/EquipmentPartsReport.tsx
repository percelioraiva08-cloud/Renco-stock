import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  GitFork,
  Loader2,
  Package,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  Tag,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { SheetsDatabase, UserRole, WarehouseContext } from '../../types';
import {
  computeEquipmentPartsReport,
  DataQualityIssue,
  DEFAULT_EQUIPMENT_PARTS_FILTERS,
  EquipmentPartsFilters,
  EquipmentPartsReportResult,
  EquipmentReportRow,
  PART_CLASSIFICATIONS_META,
  PartClassCode,
} from '../../utils/equipmentPartsReport';
import {
  describeActiveFilters,
  exportEquipmentPartsExcel,
  exportEquipmentPartsExecutivePdf,
  exportRowsToCsv,
  formatEurStrict,
  formatNumberPt,
} from '../../utils/equipmentPartsExport';
import {
  ClassificationsDonutChart,
  PartEquipmentHeatmap,
  TopEquipmentsBarChart,
} from './EquipmentPartsCharts';
import { EquipmentDossierPanel } from './EquipmentDossierPanel';
import type {
  EquipmentPartsWorkerRequest,
  EquipmentPartsWorkerResponse,
} from '../../workers/equipmentPartsReport.worker';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

interface EquipmentPartsReportProps {
  database: SheetsDatabase;
  userRole?: UserRole;
  activeWarehouseContext?: WarehouseContext | string;
}

type ReportSectionId =
  | 'SUMMARY'
  | 'BY_EQUIPMENT'
  | 'DEVIATIONS'
  | 'WITHOUT_RDA'
  | 'BY_PART'
  | 'STOCK_TO_EQUIP'
  | 'MULTI_EQUIP'
  | 'CLASSIFICATIONS'
  | 'DATA_QUALITY';

const PAGE_SIZE = 50;
const WORKER_ROW_THRESHOLD = 10000;

interface PaginationBarProps {
  page: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
}

const PaginationBar: React.FC<PaginationBarProps> = ({
  page,
  totalItems,
  pageSize = PAGE_SIZE,
  onPageChange,
}) => {
  const { t } = useLanguage();
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(totalItems, page * pageSize);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-400 print:hidden">
      <span className="tabular-nums">
        {t('common.showing')} <strong className="text-slate-900 dark:text-slate-100">{start}–{end}</strong> {t('common.of')}{' '}
        <strong className="text-slate-900 dark:text-slate-100">{formatNumberPt(totalItems)}</strong> {t('reports.records')}</span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          {t('ops.previous')}</button>
        <span className="px-2 font-mono tabular-nums">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-700"
        >
          {t('ops.next')}<ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

export const EquipmentPartsReport: React.FC<EquipmentPartsReportProps> = ({
  database,
  userRole = 'ADMIN',
  activeWarehouseContext = 'ALL',
}) => {
  const { t } = useLanguage();
  // REGRA ESTRITA DE VISIBILIDADE EUR: apenas ADMIN e MANAGER
  const canViewEur = userRole === 'ADMIN' || userRole === 'MANAGER';

  const [filters, setFilters] = useState<EquipmentPartsFilters>(DEFAULT_EQUIPMENT_PARTS_FILTERS);
  const [activeSection, setActiveSection] = useState<ReportSectionId>('SUMMARY');
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(true);

  // Secção B (Por Equipamento): filtro de estado, ordenação, expansão e paginação
  const [eqMovementFilter, setEqMovementFilter] = useState<
    | 'ALL'
    | 'HAS_STOCK'
    | 'PENDING_RDA'
    | 'WITH_MOVEMENT'
    | 'WITH_RDA'
    | 'ONLY_APPLIED'
    | 'NO_MOVEMENT'
  >('ALL');
  const [eqSortField, setEqSortField] = useState<
    | 'label'
    | 'project'
    | 'distinctPartsCount'
    | 'rdaCount'
    | 'qtyRequested'
    | 'qtyReceived'
    | 'qtyPending'
    | 'qtyExitedSameEquip'
    | 'qtyExitedOtherEquip'
    | 'totalMaterialsCurrentStockQty'
    | 'balance'
  >('qtyRequested');
  const [eqSortDir, setEqSortDir] = useState<'asc' | 'desc'>('desc');
  const [expandedEquipKey, setExpandedEquipKey] = useState<string | null>(null);
  const [focusedFilteredEquipKey, setFocusedFilteredEquipKey] = useState<string | null>(null);

  // Secção B (POR EQUIPAMENTO): campo dedicado para filtrar e selecionar equipamento
  const [sectionBEquipQuery, setSectionBEquipQuery] = useState<string>('');
  const [selectedSectionBEquipKey, setSelectedSectionBEquipKey] = useState<string | null>(null);
  const [sectionBDropdownOpen, setSectionBDropdownOpen] = useState<boolean>(false);
  const sectionBSelectorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (
        sectionBSelectorRef.current &&
        !sectionBSelectorRef.current.contains(ev.target as Node)
      ) {
        setSectionBDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Secção D (Sem RDA): subfiltros locais (subgrupo e situação)
  const [onlyNoMovement, setOnlyNoMovement] = useState<boolean>(false);
  const [situationFilter, setSituationFilter] = useState<string>('ALL');

  // Secção H (Classificação A–G): classe focada
  const [focusedClassCode, setFocusedClassCode] = useState<PartClassCode>('A');

  // Secção I (Qualidade): filtro por categoria de alerta
  const [dqCategoryFilter, setDqCategoryFilter] = useState<'ALL' | DataQualityIssue['category']>('ALL');

  // Paginação por secção
  const [pages, setPages] = useState<Record<string, number>>({
    BY_EQUIPMENT: 1,
    DEVIATIONS: 1,
    WITHOUT_RDA: 1,
    BY_PART: 1,
    STOCK_TO_EQUIP: 1,
    MULTI_EQUIP: 1,
    CLASSIFICATIONS: 1,
    DATA_QUALITY: 1,
  });

  const setSectionPage = (key: string, next: number) =>
    setPages((prev) => ({ ...prev, [key]: next }));

  // Reset de página quando os filtros mudam
  useEffect(() => {
    setPages({
      BY_EQUIPMENT: 1,
      DEVIATIONS: 1,
      WITHOUT_RDA: 1,
      BY_PART: 1,
      STOCK_TO_EQUIP: 1,
      MULTI_EQUIP: 1,
      CLASSIFICATIONS: 1,
      DATA_QUALITY: 1,
    });
  }, [filters, activeWarehouseContext, eqMovementFilter, onlyNoMovement, situationFilter, dqCategoryFilter, focusedClassCode]);

  const totalInputRows = useMemo(() => {
    return (
      (database?.rda?.length || 0) +
      (database?.saidas?.length || 0) +
      (database?.entradas?.length || 0) +
      (database?.stocks?.length || 0) +
      (database?.equipamentos?.length || 0)
    );
  }, [database]);

  const shouldUseWorker = totalInputRows > WORKER_ROW_THRESHOLD && typeof Worker !== 'undefined';

  // Cálculo síncrono via useMemo para bases até 10.000 linhas
  const syncReport = useMemo<EquipmentPartsReportResult | null>(() => {
    if (shouldUseWorker) return null;
    return computeEquipmentPartsReport(database, filters, activeWarehouseContext);
  }, [database, filters, activeWarehouseContext, shouldUseWorker]);

  // Web Worker offload quando a base excede 10.000 linhas
  const [workerReport, setWorkerReport] = useState<EquipmentPartsReportResult | null>(null);
  const [isComputingWorker, setIsComputingWorker] = useState<boolean>(false);
  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef<number>(0);

  useEffect(() => {
    if (!shouldUseWorker) {
      setIsComputingWorker(false);
      return;
    }

    let cancelled = false;
    setIsComputingWorker(true);
    const reqId = ++requestIdRef.current;

    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(
          new URL('../../workers/equipmentPartsReport.worker.ts', import.meta.url),
          { type: 'module' }
        );
      }

      const worker = workerRef.current;
      const handleMessage = (ev: MessageEvent<EquipmentPartsWorkerResponse>) => {
        if (cancelled || ev.data.id !== reqId) return;
        if (ev.data.result) {
          setWorkerReport(ev.data.result);
        } else {
          // Fallback seguro se o worker devolver erro
          setWorkerReport(computeEquipmentPartsReport(database, filters, activeWarehouseContext));
        }
        setIsComputingWorker(false);
      };

      const handleError = () => {
        if (cancelled) return;
        setWorkerReport(computeEquipmentPartsReport(database, filters, activeWarehouseContext));
        setIsComputingWorker(false);
      };

      worker.addEventListener('message', handleMessage);
      worker.addEventListener('error', handleError);

      const payload: EquipmentPartsWorkerRequest = {
        id: reqId,
        database,
        filters,
        activeWarehouseContext,
      };
      worker.postMessage(payload);

      return () => {
        cancelled = true;
        worker.removeEventListener('message', handleMessage);
        worker.removeEventListener('error', handleError);
      };
    } catch {
      // Fallback caso o ambiente bloqueie Web Workers
      setWorkerReport(computeEquipmentPartsReport(database, filters, activeWarehouseContext));
      setIsComputingWorker(false);
    }
  }, [database, filters, activeWarehouseContext, shouldUseWorker]);

  useEffect(() => {
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  const report = shouldUseWorker ? workerReport : syncReport;

  // Contadores rápidos da Secção B (Por Equipamento)
  const equipmentMovementCounts = useMemo(() => {
    const all = report?.byEquipment || [];
    let hasStock = 0;
    let pendingRda = 0;
    let withMovement = 0;
    let withRda = 0;
    let onlyApplied = 0;
    let noMovement = 0;
    for (const r of all) {
      const anyStock = r.hasMaterialInStock || r.compatibleStockItems.length > 0;
      if (anyStock) hasStock += 1;
      if (r.hasPendingRda) pendingRda += 1;
      if (r.hasMovement) withMovement += 1;
      if (!r.hasMovement && !anyStock) noMovement += 1;
      if (r.rdaCount > 0) withRda += 1;
      else if (r.qtyExitedSameEquip > 0 || r.qtyExitedOtherEquip > 0) onlyApplied += 1;
    }
    return { total: all.length, hasStock, pendingRda, withMovement, withRda, onlyApplied, noMovement };
  }, [report]);

  // Filtragem e Ordenação da Secção B
  const sortedByEquipment = useMemo(() => {
    if (!report) return [];
    const qLocal = sectionBEquipQuery.trim().toUpperCase();
    const filtered = report.byEquipment.filter((r) => {
      if (eqMovementFilter === 'HAS_STOCK') {
        if (!(r.hasMaterialInStock || r.compatibleStockItems.length > 0)) return false;
      } else if (eqMovementFilter === 'PENDING_RDA') {
        if (!r.hasPendingRda) return false;
      } else if (eqMovementFilter === 'WITH_MOVEMENT') {
        if (!r.hasMovement) return false;
      } else if (eqMovementFilter === 'WITH_RDA') {
        if (r.rdaCount <= 0) return false;
      } else if (eqMovementFilter === 'ONLY_APPLIED') {
        if (!(r.rdaCount === 0 && (r.qtyExitedSameEquip > 0 || r.qtyExitedOtherEquip > 0))) return false;
      } else if (eqMovementFilter === 'NO_MOVEMENT') {
        if (!(!r.hasMovement && !r.hasMaterialInStock && r.compatibleStockItems.length === 0)) return false;
      }

      if (qLocal && !selectedSectionBEquipKey) {
        const hay = `${r.label} ${r.fleetNo} ${r.assetNo} ${r.plateNo} ${r.serialNo} ${r.brandModel} ${r.typeEquipment} ${r.project}`.toUpperCase();
        if (!hay.includes(qLocal)) return false;
      }
      return true;
    });
    const copy = [...filtered];
    copy.sort((a, b) => {
      const mul = eqSortDir === 'asc' ? 1 : -1;
      const va = a[eqSortField];
      const vb = b[eqSortField];
      if (typeof va === 'number' && typeof vb === 'number') {
        const diff = (va - vb) * mul;
        if (diff !== 0) return diff;
        // Desempate: mostrar com pendente/stock/movimento primeiro e por label
        return (
          Number(b.hasPendingRda) - Number(a.hasPendingRda) ||
          Number(b.hasMaterialInStock) - Number(a.hasMaterialInStock) ||
          Number(b.hasMovement) - Number(a.hasMovement) ||
          a.label.localeCompare(b.label)
        );
      }
      return String(va || '').localeCompare(String(vb || '')) * mul;
    });
    return copy;
  }, [report, eqMovementFilter, eqSortField, eqSortDir, sectionBEquipQuery, selectedSectionBEquipKey]);

  // Sugestões do campo de input de equipamentos na Secção B (POR EQUIPAMENTO)
  const sectionBEquipSuggestions = useMemo(() => {
    if (!report) return [];
    const q = sectionBEquipQuery.trim().toUpperCase();
    const list = q
      ? report.byEquipment.filter((r) => {
          const hay = `${r.label} ${r.fleetNo} ${r.assetNo} ${r.plateNo} ${r.serialNo} ${r.brandModel} ${r.typeEquipment} ${r.project}`.toUpperCase();
          return hay.includes(q);
        })
      : report.byEquipment;
    return list.slice(0, 40);
  }, [report, sectionBEquipQuery]);

  // Equipamento selecionado na Secção B (POR EQUIPAMENTO) -> abre automaticamente Stock Relacionado, RDAs e Aplicação
  const selectedSectionBEquipment: EquipmentReportRow | null = useMemo(() => {
    if (!report) return null;
    if (selectedSectionBEquipKey) {
      const exact = report.byEquipment.find((e) => e.equipmentKey === selectedSectionBEquipKey);
      if (exact) return exact;
    }
    if (
      (sectionBEquipQuery.trim().length > 0 || filters.equipmentExactQuery.trim().length > 0) &&
      sortedByEquipment.length === 1
    ) {
      return sortedByEquipment[0];
    }
    return null;
  }, [
    report,
    selectedSectionBEquipKey,
    sectionBEquipQuery,
    filters.equipmentExactQuery,
    sortedByEquipment,
  ]);

  // Equipamento em destaque quando o utilizador filtra um equipamento na barra de filtros
  const hasEquipmentSearchActive = filters.equipmentExactQuery.trim().length > 0;
  const focusedFilteredEquipment: EquipmentReportRow | null = useMemo(() => {
    if (!report || !hasEquipmentSearchActive || report.byEquipment.length === 0) return null;
    if (focusedFilteredEquipKey) {
      const hit = report.byEquipment.find((e) => e.equipmentKey === focusedFilteredEquipKey);
      if (hit) return hit;
    }
    return report.byEquipment[0];
  }, [report, hasEquipmentSearchActive, focusedFilteredEquipKey]);

  // Filtro local da Secção D (Sem RDA)
  const filteredWithoutRda = useMemo(() => {
    if (!report) return [];
    return report.equipmentsWithoutRda.filter((e) => {
      if (onlyNoMovement && !e.noMovementAtAll) return false;
      if (situationFilter !== 'ALL') {
        const sit = String(e.situation || '').toUpperCase().trim();
        if (sit !== situationFilter) return false;
      }
      return true;
    });
  }, [report, onlyNoMovement, situationFilter]);

  // Filtro local da Secção I (Qualidade dos dados)
  const filteredDqIssues = useMemo(() => {
    if (!report) return [];
    if (dqCategoryFilter === 'ALL') return report.dataQuality.issues;
    return report.dataQuality.issues.filter((i) => i.category === dqCategoryFilter);
  }, [report, dqCategoryFilter]);

  const toggleEquipmentSort = (field: typeof eqSortField) => {
    if (eqSortField === field) {
      setEqSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setEqSortField(field);
      setEqSortDir(field === 'label' || field === 'project' ? 'asc' : 'desc');
    }
  };

  const toggleClassFilter = (code: PartClassCode) => {
    setFilters((prev) => {
      const exists = prev.classes.includes(code);
      return {
        ...prev,
        classes: exists ? prev.classes.filter((c) => c !== code) : [...prev.classes, code],
      };
    });
  };

  const resetFilters = () => {
    setFilters(DEFAULT_EQUIPMENT_PARTS_FILTERS);
    setEqMovementFilter('ALL');
    setSectionBEquipQuery('');
    setSelectedSectionBEquipKey(null);
    setOnlyNoMovement(false);
    setSituationFilter('ALL');
    setDqCategoryFilter('ALL');
  };

  const activeFiltersChips = useMemo(
    () => describeActiveFilters(filters, String(activeWarehouseContext || 'ALL')),
    [filters, activeWarehouseContext]
  );

  // Estado de carregamento inicial (quando worker está a calcular pela primeira vez)
  if (!report) {
    return (
      <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
        <Loader2 className="h-8 w-8 animate-spin text-orange-600" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          {t('b4b.crossCheckingOpen')}{formatNumberPt(totalInputRows)} {t('b4b.recordsEllipsis')}</p>
      </div>
    );
  }

  const s = report.summary;

  const sectionTabs: Array<{
    id: ReportSectionId;
    letter: string;
    label: string;
    count?: number;
    tone?: 'amber' | 'red' | 'default';
  }> = [
    { id: 'SUMMARY', letter: 'A', label: t('b4b.execSummary') },
    { id: 'BY_EQUIPMENT', letter: 'B', label: t('b4b.byEquipment'), count: report.byEquipment.length },
    {
      id: 'DEVIATIONS',
      letter: 'C',
      label: t('b4b.rdaOutDeviations'),
      count: report.deviations.length,
      tone: report.deviations.length > 0 ? 'amber' : 'default',
    },
    {
      id: 'WITHOUT_RDA',
      letter: 'D',
      label: t('b4b.equipNoRdaShort'),
      count: report.equipmentsWithoutRda.length,
    },
    { id: 'BY_PART', letter: 'E', label: t('b4b.byPartPn'), count: report.byPart.length },
    {
      id: 'STOCK_TO_EQUIP',
      letter: 'F',
      label: t('b4b.stockToEquip'),
      count: report.stockToEquipment.length,
    },
    {
      id: 'MULTI_EQUIP',
      letter: 'G',
      label: t('b4b.multiEquipment'),
      count: report.multiEquipmentParts.length,
    },
    { id: 'CLASSIFICATIONS', letter: 'H', label: t('b4b.classAG') },
    {
      id: 'DATA_QUALITY',
      letter: 'I',
      label: t('b4b.dataQualityShort'),
      count: report.dataQuality.totalIssues,
      tone: report.dataQuality.totalIssues > 0 ? 'red' : 'default',
    },
  ];

  // Helpers de paginação slice
  const slicePage = <T,>(arr: T[], sectionKey: string): T[] => {
    const p = pages[sectionKey] || 1;
    const start = (p - 1) * PAGE_SIZE;
    return arr.slice(start, start + PAGE_SIZE);
  };

  const focusedClassObj =
    report.classifications.find((c) => c.code === focusedClassCode) || report.classifications[0];

  const situationChoices = [
    'IN USE',
    'NO USE',
    'BRAKE DOWN',
    'DEMOB',
    'DISMISSAL',
    ...report.filterOptions.situations.filter(
      (sit) => !['IN USE', 'NO USE', 'BRAKE DOWN', 'DEMOB', 'DISMISSAL'].includes(sit.toUpperCase())
    ),
  ];

  return (
    <div className="space-y-4 print:space-y-3">
      {/* CABEÇALHO EXECUTIVO */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 dark:bg-orange-600 text-white">
                <Wrench className="h-4 w-4" />
              </span>
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {t('b4b.equipPartsReportTitle')}</h2>
              {isComputingWorker && (
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  <Loader2 className="h-3 w-3 animate-spin" /> {t('settings.updating')}</span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              {t('b4b.exactCrossCheckFooter')}{' '}
              <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
                {new Date(report.generatedAt).toLocaleString(getActiveLocale())}
              </span>
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] text-slate-600 dark:text-slate-300">
              {activeFiltersChips.map((chip, idx) => (
                <span
                  key={idx}
                  className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 px-2 py-0.5 font-medium"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => exportEquipmentPartsExcel(report, filters, canViewEur)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-4 w-4" />
              {t('b4b.exportExcel9Sheets')}</button>
            <button
              type="button"
              onClick={() => exportEquipmentPartsExecutivePdf(report, filters, canViewEur)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 dark:hover:bg-slate-600"
            >
              <FileText className="h-4 w-4" />
              {t('b4b.execPdfA4')}</button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              <Printer className="h-4 w-4" />
              {t('table.print')}</button>
          </div>
        </div>
      </div>

      {/* BARRA DE FILTROS COMPLETA */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm print:hidden">
        <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5">
          <button
            type="button"
            onClick={() => setFiltersExpanded((v) => !v)}
            className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300"
          >
            <Filter className="h-3.5 w-3.5 text-orange-600" />
            {t('b4b.reportFilters')}{filtersExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {t('b4a.resetFilters')}</button>
        </div>

        {filtersExpanded && (
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
              {/* Categoria */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('table.category')}</label>
                <select
                  value={filters.category}
                  onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                >
                  <option value="FILTERS">{t('b4b.filtersDefault')}</option>
                  <option value="ALL">{t('b4b.allParts')}</option>
                  {report.filterOptions.categories
                    .filter((c) => c !== 'FILTERS')
                    .map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                </select>
              </div>

              {/* Armazém */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('ops.warehouse')}</label>
                <select
                  value={filters.warehouse}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      warehouse: e.target.value as EquipmentPartsFilters['warehouse'],
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                >
                  <option value="ALL">{t('shell.allParen')}{String(activeWarehouseContext || 'ALL')})</option>
                  <option value="PEMBA">Pemba</option>
                  <option value="AFUNGI">Afungi</option>
                  <option value="MAPUTO">Maputo</option>
                </select>
              </div>

              {/* Projeto */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('rdaTracking.project')}</label>
                <select
                  value={filters.project}
                  onChange={(e) => setFilters((f) => ({ ...f, project: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                >
                  <option value="ALL">{t('rdaTracking.allProjects')}</option>
                  {report.filterOptions.projects.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tipo de Equipamento */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.equipType')}</label>
                <select
                  value={filters.equipmentType}
                  onChange={(e) => setFilters((f) => ({ ...f, equipmentType: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                >
                  <option value="ALL">{t('b4b.allTypesLower')}</option>
                  {report.filterOptions.equipmentTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {/* Pesquisa de Equipamento */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.equipFleetAssetBrand')}</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    list="renco-eq-exact-list"
                    value={filters.equipmentExactQuery}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, equipmentExactQuery: e.target.value }))
                    }
                    placeholder={t('b4b.fleetSearchPh')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                  />
                  <datalist id="renco-eq-exact-list">
                    {report.filterOptions.equipments.slice(0, 1000).map((eq) => (
                      <option
                        key={eq.key}
                        value={
                          eq.fleetNo && eq.fleetNo !== 'RENTAL'
                            ? eq.fleetNo
                            : eq.assetNo || eq.plateNo || eq.key
                        }
                      >
                        {eq.label}
                      </option>
                    ))}
                  </datalist>
                </div>
              </div>

              {/* PN / Descrição */}
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.pnDescShort')}</label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={filters.partQuery}
                    onChange={(e) => setFilters((f) => ({ ...f, partQuery: e.target.value }))}
                    placeholder={t('b4b.exFilterPart')}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-1.5 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100 focus:border-orange-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 2ª Linha de Filtros: Período, Estado RDA, Origem e Switches */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 items-end">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.dateFromRdaOut')}</label>
                <input
                  type="date"
                  value={filters.dateFrom}
                  onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.dateToRdaOut')}</label>
                <input
                  type="date"
                  value={filters.dateTo}
                  onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4b.rdaStatus')}</label>
                <select
                  value={filters.rdaStatus}
                  onChange={(e) => setFilters((f) => ({ ...f, rdaStatus: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="ALL">{t('rdaTracking.allStatuses')}</option>
                  {report.filterOptions.rdaStatuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {t('b4a.inboundOrigin')}</label>
                <select
                  value={filters.origin}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      origin: e.target.value as EquipmentPartsFilters['origin'],
                    }))
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="ALL">{t('b4a.allOrigins')}</option>
                  <option value="RDA">{t('bottomNav.rda')}</option>
                  <option value="INVENTARIO">{t('b4b.invOpeningBalance')}</option>
                  <option value="AVULSA">{t('b4a.singleMisc')}</option>
                  <option value="TRANSFERENCIA">{t('dynamic.movement.transfer')}</option>
                </select>
              </div>

              {/* Interruptores */}
              <div className="sm:col-span-2 flex flex-wrap items-center gap-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={filters.exactOnly}
                    onChange={(e) => setFilters((f) => ({ ...f, exactOnly: e.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  {t('b4b.exactMatchesOnly')}</label>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={filters.includeCanceledRda}
                    onChange={(e) =>
                      setFilters((f) => ({ ...f, includeCanceledRda: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                  />
                  {t('b4b.includeCanceledRdas')}</label>
              </div>
            </div>

            {/* Seletor rápido de Classificação A–G */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {t('b4a.classificationColon')}</span>
              {(['A', 'B', 'C', 'D', 'E', 'F', 'G'] as PartClassCode[]).map((code) => {
                const meta = PART_CLASSIFICATIONS_META[code];
                const active = filters.classes.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    title={meta.description}
                    onClick={() => toggleClassFilter(code)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold transition ${
                      active
                        ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: meta.color }}
                    />
                    {code}: {meta.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* RAIO-X IMEDIATO DO EQUIPAMENTO FILTRADO (FORA DA SECÇÃO B)        */}
      {/* ================================================================= */}
      {hasEquipmentSearchActive && activeSection !== 'BY_EQUIPMENT' && (
        <div className="rounded-2xl border-2 border-orange-300/80 dark:border-orange-700/70 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
          {!focusedFilteredEquipment ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                {t('b4b.noEquipFoundFor')}{' '}
                <strong className="font-mono text-slate-900 dark:text-white">
                  "{filters.equipmentExactQuery}"
                </strong>{' '}
                {t('b4b.inCurrentWhFilters')}</span>
              <button
                type="button"
                onClick={() => setFilters((f) => ({ ...f, equipmentExactQuery: '' }))}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
                {t('rdaTracking.clearSearch')}</button>
            </div>
          ) : (() => {
            const eq = focusedFilteredEquipment;
            const inStockMats = eq.materials.filter((m) => m.currentStockQty > 0);
            const pendingRdas = eq.rdas.filter((r) => r.isPending);
            const totalInStockUnits = Math.round(
              (inStockMats.reduce((sum, m) => sum + m.currentStockQty, 0) +
                eq.compatibleStockItems.reduce((sum, c) => sum + c.currentStockQty, 0)) * 100
            ) / 100;
            const hasAnyStock = inStockMats.length > 0 || eq.compatibleStockItems.length > 0;

            return (
              <>
                {/* Seletor rápido quando a pesquisa devolve vários equipamentos */}
                {report.byEquipment.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2.5 text-xs">
                    <span className="font-semibold text-slate-500 dark:text-slate-400">
                      {formatNumberPt(report.byEquipment.length)} {t('b4b.equipFoundColon')}</span>
                    {report.byEquipment.slice(0, 8).map((cand) => {
                      const selected = cand.equipmentKey === eq.equipmentKey;
                      return (
                        <button
                          key={cand.equipmentKey}
                          type="button"
                          onClick={() => setFocusedFilteredEquipKey(cand.equipmentKey)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                            selected
                              ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/50 text-orange-900 dark:text-orange-200'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span>{cand.fleetNo && cand.fleetNo !== 'RENTAL' ? cand.fleetNo : cand.label.slice(0, 22)}</span>
                          {(cand.hasMaterialInStock || cand.compatibleStockItems.length > 0) && (
                            <span className="h-2 w-2 rounded-full bg-emerald-500" title={t('b4b.hasStockMat')} />
                          )}
                          {cand.hasPendingRda && (
                            <span className="h-2 w-2 rounded-full bg-amber-500" title={t('b4b.hasUnrecRda')} />
                          )}
                        </button>
                      );
                    })}
                    {report.byEquipment.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setActiveSection('BY_EQUIPMENT')}
                        className="text-[11px] font-semibold text-orange-600 hover:underline"
                      >
                        +{report.byEquipment.length - 8} {t('b4b.inTableArrow')}</button>
                    )}
                  </div>
                )}

                {/* Cabeçalho do equipamento em destaque */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded bg-orange-100 dark:bg-orange-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-orange-800 dark:text-orange-200">
                        <Truck className="h-3 w-3" />
                        {t('b4b.filteredEquipStatus')}</span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        {eq.label}
                      </h3>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span><strong>Fleet:</strong> {eq.fleetNo || '—'}</span>
                      <span><strong>Asset:</strong> {eq.assetNo || '—'}</span>
                      <span><strong>{t('b4b.plateColon')}</strong> {eq.plateNo || '—'}</span>
                      <span><strong>{t('b4b.projWhColon')}</strong> {eq.project || '—'} ({eq.warehouse})</span>
                      <span><strong>{t('b4b.situationColon')}</strong> {eq.situation || '—'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={() => {
                        setEqMovementFilter('ALL');
                        setSelectedSectionBEquipKey(eq.equipmentKey);
                        setSectionBEquipQuery(eq.label);
                        setExpandedEquipKey(eq.equipmentKey);
                        setActiveSection('BY_EQUIPMENT');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                    >
                      {t('b4b.viewFullDetail')}<ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFocusedFilteredEquipKey(null);
                        setFilters((f) => ({ ...f, equipmentExactQuery: '' }));
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      {t('common.clear')}</button>
                  </div>
                </div>

                {/* Alerta automático se a categoria (ex: Filtros) estiver a ocultar stock ou RDAs pendentes */}
                {filters.category !== 'ALL' &&
                  (eq.otherCategoriesStockCount > 0 || eq.otherCategoriesPendingRdaCount > 0) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>
                          {t('b4b.filteringOnlyByCat')}{' '}
                          <strong>{filters.category === 'FILTERS' ? t('cat.filters') : filters.category}</strong>{t('b4b.equipAlsoHas')}{' '}
                          {eq.otherCategoriesStockCount > 0 && (
                            <strong>{formatNumberPt(eq.otherCategoriesStockCount)} {t('b4b.partsInStock')}</strong>
                          )}
                          {eq.otherCategoriesStockCount > 0 && eq.otherCategoriesPendingRdaCount > 0 && ' e '}
                          {eq.otherCategoriesPendingRdaCount > 0 && (
                            <strong>{formatNumberPt(eq.otherCategoriesPendingRdaCount)} {t('b4b.rdasUnreceived')}</strong>
                          )}{' '}
                          {t('b4b.inOtherCats')}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFilters((f) => ({ ...f, category: 'ALL' }))}
                        className="shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                      >
                        {t('b4b.viewAllParts')}</button>
                    </div>
                  )}

                {/* 2 Cartões de Veredito Imediato: MATERIAL EM STOCK vs RDAs NÃO RECEBIDAS */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {/* CARTÃO 1: MATERIAL EM STOCK */}
                  <div
                    className={`rounded-xl border p-3.5 ${
                      hasAnyStock
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Boxes
                          className={`h-4 w-4 shrink-0 ${
                            hasAnyStock ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                          }`}
                        />
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('b4b.inStockForEquip')}</div>
                          <div
                            className={`text-sm font-bold ${
                              hasAnyStock
                                ? 'text-emerald-800 dark:text-emerald-300'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {hasAnyStock
                              ? `SIM — ${formatNumberPt(inStockMats.length + eq.compatibleStockItems.length)} peça(s) em stock (${formatNumberPt(totalInStockUnits)} un.)`
                              : t('b4b.noStockMatCat')}
                          </div>
                        </div>
                      </div>
                      {!hasAnyStock && filters.category !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setFilters((f) => ({ ...f, category: 'ALL' }))}
                          className="shrink-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                        >
                          {t('b4b.allParts')}</button>
                      )}
                    </div>

                    {hasAnyStock && (
                      <div className="mt-2.5 max-h-56 overflow-y-auto divide-y divide-emerald-200/60 dark:divide-emerald-900/50 rounded-lg border border-emerald-200/70 dark:border-emerald-900/60 bg-white dark:bg-slate-900 text-xs">
                        {inStockMats.map((m) => (
                          <div key={m.partKey} className="flex items-center justify-between gap-2 px-2.5 py-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {m.partNumber || t('b4b.noPnAbbr')}
                                </span>
                                {m.hasDirectStock && (
                                  <span className="rounded bg-teal-100 dark:bg-teal-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                                    {t('b4b.equipStockShort')}</span>
                                )}
                                {m.hasRda && (
                                  <span className="rounded bg-blue-100 dark:bg-blue-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-200">
                                    {t('b4b.viaRda')}</span>
                                )}
                                {m.hasApplied && (
                                  <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                    {t('b4b.alreadyApplied')}</span>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                                {m.description}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {t('b4b.locColon')} {m.stockLocations}
                                {canViewEur && m.stockEur > 0 ? ` • ${formatEurStrict(m.stockEur)}` : ''}
                              </div>
                            </div>
                            <span className="shrink-0 rounded bg-emerald-100 dark:bg-emerald-900/60 px-2 py-1 font-mono font-bold tabular-nums text-emerald-800 dark:text-emerald-200">
                              {formatNumberPt(m.currentStockQty)} {m.unit}
                            </span>
                          </div>
                        ))}
                        {eq.compatibleStockItems.map((c) => (
                          <div key={`comp-${c.partKey}`} className="flex items-center justify-between gap-2 px-2.5 py-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {c.partNumber || t('b4b.noPnAbbr')}
                                </span>
                                <span className="rounded bg-cyan-100 dark:bg-cyan-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-800 dark:text-cyan-200">
                                  {t('b4b.compatBrandModel')}</span>
                              </div>
                              <div className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                                {c.description}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {t('b4b.locColon')} {c.stockLocations}
                                {c.declaredText ? ` • Ref: ${c.declaredText}` : ''}
                                {canViewEur && c.stockEur > 0 ? ` • ${formatEurStrict(c.stockEur)}` : ''}
                              </div>
                            </div>
                            <span className="shrink-0 rounded bg-cyan-100 dark:bg-cyan-900/60 px-2 py-1 font-mono font-bold tabular-nums text-cyan-800 dark:text-cyan-200">
                              {formatNumberPt(c.currentStockQty)} {c.unit}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* CARTÃO 2: RDAs AINDA NÃO RECEBIDAS (PENDENTES) */}
                  <div
                    className={`rounded-xl border p-3.5 ${
                      pendingRdas.length > 0
                        ? 'border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/25'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {pendingRdas.length > 0 ? (
                          <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        )}
                        <div>
                          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                            {t('b4b.rdasNotRecPending')}</div>
                          <div
                            className={`text-sm font-bold ${
                              pendingRdas.length > 0
                                ? 'text-amber-900 dark:text-amber-200'
                                : 'text-emerald-800 dark:text-emerald-300'
                            }`}
                          >
                            {pendingRdas.length > 0
                              ? `SIM — ${formatNumberPt(pendingRdas.length)} linha(s) de RDA por receber (${formatNumberPt(eq.qtyPending)} un. pendentes)`
                              : eq.rdaCount > 0
                              ? `NÃO — Todas as ${formatNumberPt(eq.rdaCount)} RDA(s) já foram recebidas`
                              : t('b4b.noPendingRdasCat')}
                          </div>
                        </div>
                      </div>
                    </div>

                    {pendingRdas.length > 0 && (
                      <div className="mt-2.5 max-h-56 overflow-y-auto divide-y divide-amber-200/70 dark:divide-amber-900/50 rounded-lg border border-amber-200/80 dark:border-amber-900/60 bg-white dark:bg-slate-900 text-xs">
                        {pendingRdas.map((r) => (
                          <div key={r.id} className="flex items-start justify-between gap-2 px-2.5 py-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  {r.rdaNo}
                                </span>
                                <span className="text-[11px] text-slate-500">{r.rdaDate}</span>
                                <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                  {r.status || t('rda.badgePending')}
                                </span>
                                {r.poNo && (
                                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                                    PO: {r.poNo}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-slate-700 dark:text-slate-300">
                                <span className="font-mono font-semibold">{r.partNumber || t('b4b.noPnAbbr')}</span> —{' '}
                                {r.description}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                {r.supplier ? `Fornecedor: ${r.supplier} • ` : ''}
                                {t('b4b.currentStockColon')} <strong className={r.currentStockQty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>{formatNumberPt(r.currentStockQty)}</strong>
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums text-[11px]">
                              <div className="rounded bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 font-bold text-red-800 dark:text-red-200">
                                {t('b4b.pendShortColon')} {formatNumberPt(r.qtyPending > 0 ? r.qtyPending : Math.max(0, r.qtyRequested - r.qtyReceived))}
                              </div>
                              <div className="mt-0.5 text-[10px] text-slate-500">
                                Ped {formatNumberPt(r.qtyRequested)} {t('b4b.slashRec')} {formatNumberPt(r.qtyReceived)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {/* NAVEGAÇÃO DOS 9 SUB-SEPARADORES (A–I) */}
      <div className="overflow-x-auto pb-1 print:hidden">
        <div className="inline-flex min-w-full gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/90 p-1.5">
          {sectionTabs.map((tab) => {
            const isActive = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  isActive
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-white/60 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold ${
                    isActive
                      ? 'bg-orange-600 text-white'
                      : tab.tone === 'amber'
                      ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                      : tab.tone === 'red'
                      ? 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-200'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {tab.letter}
                </span>
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                      tab.tone === 'amber'
                        ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200'
                        : tab.tone === 'red'
                        ? 'bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-200'
                        : 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {formatNumberPt(tab.count)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* SECÇÃO A: RESUMO EXECUTIVO                                        */}
      {/* ================================================================= */}
      {activeSection === 'SUMMARY' && (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => {
                setEqMovementFilter('WITH_RDA');
                setActiveSection('BY_EQUIPMENT');
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left shadow-xs transition hover:border-emerald-400 dark:hover:border-emerald-700"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.equipWithRda')}</span>
                <Truck className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatNumberPt(s.equipmentsWithRda)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('common.of')} {formatNumberPt(s.totalEquipmentsInScope)} {t('b4b.equipViewListArrow')}</p>
            </button>

            <button
              type="button"
              onClick={() => {
                setEqMovementFilter('NO_MOVEMENT');
                setActiveSection('BY_EQUIPMENT');
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-left shadow-xs transition hover:border-slate-400 dark:hover:border-slate-600"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.equipNoRda')}</span>
                <AlertTriangle className="h-4 w-4 text-slate-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatNumberPt(s.equipmentsWithoutRda)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {formatNumberPt(s.equipmentsWithoutRdaOrSaida)} {t('b4b.noRdaOutsViewList')}</p>
            </button>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.partsReqRec')}</span>
                <Package className="h-4 w-4 text-blue-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatNumberPt(s.totalQtyRequested)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4b.receivedColon')} <strong>{formatNumberPt(s.totalQtyReceived)}</strong> {t('b4b.bulletPending')}{' '}
                <strong>{formatNumberPt(s.totalQtyPending)}</strong>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.outsAppliedToEquip')}</span>
                <ArrowRight className="h-4 w-4 text-orange-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatNumberPt(s.totalQtyExitedToEquip)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4b.generalConsNoEquip')} <strong>{formatNumberPt(s.totalQtyGeneralConsumption)}</strong>
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.stockItemsLinked')}</span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatNumberPt(s.stockItemsWithEquipLink)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4b.withRdaOrEquipApp')}</p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{t('b4b.stockItemsUnlinked')}</span>
                <Boxes className="h-4 w-4 text-slate-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-800 dark:text-slate-200">
                {formatNumberPt(s.stockItemsWithoutEquipLink)}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4b.totalQtyInStockColon')} <strong>{formatNumberPt(s.totalStockQty)}</strong>
              </p>
            </div>

            <div
              onClick={() => setActiveSection('DEVIATIONS')}
              className="cursor-pointer rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 p-4 shadow-xs transition hover:border-amber-400"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-amber-800 dark:text-amber-300">
                <span>{t('b4b.rdaOutDeviations')}</span>
                <GitFork className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-200">
                {formatNumberPt(s.totalDeviationsCount)}
              </div>
              <p className="mt-1 text-[11px] text-amber-800/80 dark:text-amber-300/80">
                {formatNumberPt(s.totalDeviatedQty)} {t('b4b.pcsDivertedOtherEquip')}</p>
            </div>

            {canViewEur ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 dark:bg-slate-800 p-4 text-white shadow-xs">
                <div className="flex items-center justify-between text-xs font-medium text-slate-300">
                  <span>{t('b4b.stockValTotalEur')}</span>
                  <Tag className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="mt-2 font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-400">
                  {formatEurStrict(s.totalStockEur)}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {s.stockLinesWithoutEur > 0
                    ? `${formatNumberPt(s.stockLinesWithoutEur)} linha(s) s/ TOTAL PRICE EUR`
                    : t('b4b.onlyDirectEurGt0')}
                </p>
              </div>
            ) : (
              <div
                onClick={() => setActiveSection('DATA_QUALITY')}
                className="cursor-pointer rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/20 p-4 shadow-xs transition hover:border-red-400"
              >
                <div className="flex items-center justify-between text-xs font-semibold text-red-700 dark:text-red-300">
                  <span>{t('b4b.qualityAlerts')}</span>
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                </div>
                <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-red-800 dark:text-red-200">
                  {formatNumberPt(report.dataQuality.totalIssues)}
                </div>
                <p className="mt-1 text-[11px] text-red-700/80 dark:text-red-300/80">
                  {t('b4b.clickInspectInconsistencies')}</p>
              </div>
            )}
          </div>

          {/* Valor EUR do Stock por Classificação (apenas ADMIN/MANAGER) */}
          {canViewEur && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xs">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('b4b.stockValByClassAG')}</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                {report.classifications.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setFocusedClassCode(c.code);
                      setActiveSection('CLASSIFICATIONS');
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 p-2.5 text-left transition hover:border-slate-400 dark:hover:border-slate-600"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-bold text-white"
                        style={{ backgroundColor: c.color }}
                      >
                        {c.code}
                      </span>
                      <span className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {c.shortLabel}
                      </span>
                    </div>
                    <div className="mt-2 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatEurStrict(c.stockEur)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatNumberPt(c.pnCount)} PNs • {formatNumberPt(c.stockQty)} un
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Gráficos Recharts */}
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
            <div className="xl:col-span-7">
              <TopEquipmentsBarChart
                rows={report.byEquipment}
                onSelectEquipment={(code) =>
                  setFilters((f) => ({ ...f, equipmentExactQuery: code }))
                }
              />
            </div>
            <div className="xl:col-span-5">
              <ClassificationsDonutChart
                classifications={report.classifications}
                canViewEur={canViewEur}
                selectedClasses={filters.classes}
                onToggleClass={toggleClassFilter}
              />
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO B: POR EQUIPAMENTO (STOCK + RDAs PENDENTES + HISTÓRICO)    */}
      {/* ================================================================= */}
      {activeSection === 'BY_EQUIPMENT' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('b4b.secBEquipStockRda')}{formatNumberPt(sortedByEquipment.length)} {t('common.of')} {formatNumberPt(equipmentMovementCounts.total)})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.equipOverviewDesc')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              {filters.category === 'FILTERS' && (
                <button
                  type="button"
                  onClick={() => setFilters((f) => ({ ...f, category: 'ALL' }))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-2.5 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                >
                  {t('b4b.currentCatFiltersBtn')}</button>
              )}
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(
                    'RENCO_Por_Equipamento',
                    [
                      'Equipamento',
                      'Fleet',
                      'Asset',
                      'Matricula',
                      'Situacao',
                      'Tem Material em Stock',
                      'Tem RDA Por Receber',
                      'RDAs Por Receber',
                      'Projeto',
                      'Armazem',
                      'N Pecas (PNs)',
                      'RDAs Total',
                      'Qtd Pedida',
                      'Qtd Recebida',
                      'Qtd Por Receber',
                      'Saida Este Equip',
                      'Saida Outro Equip',
                      'Stock Atual PNs',
                      'Saldo',
                    ],
                    sortedByEquipment.map((r) => [
                      r.label,
                      r.fleetNo,
                      r.assetNo,
                      r.plateNo,
                      r.situation,
                      r.hasMaterialInStock || r.compatibleStockItems.length > 0 ? 'SIM' : 'NAO',
                      r.hasPendingRda ? 'SIM' : 'NAO',
                      r.pendingRdaCount,
                      r.project,
                      r.warehouse,
                      r.distinctPartsCount,
                      r.rdaCount,
                      r.qtyRequested,
                      r.qtyReceived,
                      r.qtyPending,
                      r.qtyExitedSameEquip,
                      r.qtyExitedOtherEquip,
                      r.totalMaterialsCurrentStockQty,
                      r.balance,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>

          {/* CAMPO DEDICADO DE INPUT PARA FILTRAR E SELECIONAR EQUIPAMENTO */}
          <div className="rounded-xl border border-orange-200/80 dark:border-orange-900/60 bg-orange-50/40 dark:bg-orange-950/15 p-3 space-y-2 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="renco-section-b-equip-input"
                className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                <Truck className="h-3.5 w-3.5 text-orange-600" />
                {t('b4b.selectEquipPrompt')}</label>
              {selectedSectionBEquipment && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSectionBEquipKey(null);
                    setSectionBEquipQuery('');
                    if (filters.equipmentExactQuery.trim()) {
                      setFilters((f) => ({ ...f, equipmentExactQuery: '' }));
                    }
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 dark:text-orange-300 hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  {t('b4b.clearSelectedEquip')}</button>
              )}
            </div>

            <div ref={sectionBSelectorRef} className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="renco-section-b-equip-input"
                type="text"
                value={sectionBEquipQuery}
                onFocus={() => setSectionBDropdownOpen(true)}
                onChange={(e) => {
                  const val = e.target.value;
                  setSectionBEquipQuery(val);
                  setSelectedSectionBEquipKey(null);
                  setSectionBDropdownOpen(true);
                }}
                placeholder={t('b4b.searchEquipSelectPh')}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2 pl-9 pr-9 text-xs font-medium text-slate-900 dark:text-slate-100 shadow-2xs focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20"
              />
              {(sectionBEquipQuery || selectedSectionBEquipKey) && (
                <button
                  type="button"
                  aria-label={t('b4b.clearEquipSearch')}
                  onClick={() => {
                    setSectionBEquipQuery('');
                    setSelectedSectionBEquipKey(null);
                    setSectionBDropdownOpen(false);
                  }}
                  className="absolute right-2.5 top-2 rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {/* Dropdown de seleção imediata de equipamento */}
              {sectionBDropdownOpen && (
                <div className="absolute left-0 right-0 z-30 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {sectionBEquipSuggestions.length === 0 ? (
                    <div className="px-3.5 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      {t('b4b.noEquipFoundForQuote')}{sectionBEquipQuery}".
                    </div>
                  ) : (
                    sectionBEquipSuggestions.map((eq) => {
                      const hasStock = eq.hasMaterialInStock || eq.compatibleStockItems.length > 0;
                      const isSelected = selectedSectionBEquipment?.equipmentKey === eq.equipmentKey;
                      return (
                        <button
                          key={eq.equipmentKey}
                          type="button"
                          onClick={() => {
                            setSelectedSectionBEquipKey(eq.equipmentKey);
                            setSectionBEquipQuery(eq.label);
                            setSectionBDropdownOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition ${
                            isSelected
                              ? 'bg-orange-50 dark:bg-orange-950/40'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900 dark:text-white">
                              {eq.label}
                            </div>
                            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {[
                                eq.fleetNo ? `Fleet: ${eq.fleetNo}` : '',
                                eq.assetNo ? `Asset: ${eq.assetNo}` : '',
                                eq.plateNo ? `Mat: ${eq.plateNo}` : '',
                                eq.brandModel || '',
                                eq.project ? `${eq.project} (${eq.warehouse})` : eq.warehouse,
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                            {hasStock && (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                                {t('b4b.stockOpen')}{formatNumberPt(eq.inStockPartsCount + eq.compatibleStockItems.length)})
                              </span>
                            )}
                            {eq.hasPendingRda && (
                              <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                {t('b4b.rdaPendOpen')}{formatNumberPt(eq.pendingRdaCount)})
                              </span>
                            )}
                            {eq.qtyExitedSameEquip > 0 && (
                              <span className="rounded bg-blue-100 dark:bg-blue-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-200">
                                {t('b4b.applShort')} {formatNumberPt(eq.qtyExitedSameEquip)}
                              </span>
                            )}
                            {!hasStock && !eq.hasMovement && (
                              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                                {t('b4b.noMovements')}</span>
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>
          </div>

          {/* PAINEL AUTOMÁTICO DO EQUIPAMENTO SELECIONADO: 1. Stock Relacionado | 2. Histórico de RDAs | 3. Aplicação */}
          {selectedSectionBEquipment && (
            <EquipmentDossierPanel
              equipment={selectedSectionBEquipment}
              canViewEur={canViewEur}
              activeCategory={filters.category}
              onShowAllCategories={() => setFilters((f) => ({ ...f, category: 'ALL' }))}
              onClearSelection={() => {
                setSelectedSectionBEquipKey(null);
                setSectionBEquipQuery('');
                if (filters.equipmentExactQuery.trim()) {
                  setFilters((f) => ({ ...f, equipmentExactQuery: '' }));
                }
              }}
            />
          )}

          {/* Filtros rápidos de estado do equipamento */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 print:hidden">
            <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-1 text-xs">
              {(
                [
                  ['ALL', `Todos (${formatNumberPt(equipmentMovementCounts.total)})`],
                  ['HAS_STOCK', `Com Material em Stock (${formatNumberPt(equipmentMovementCounts.hasStock)})`],
                  ['PENDING_RDA', `Com RDA Por Receber (${formatNumberPt(equipmentMovementCounts.pendingRda)})`],
                  ['WITH_MOVEMENT', `Com RDA ou Aplicado (${formatNumberPt(equipmentMovementCounts.withMovement)})`],
                  ['NO_MOVEMENT', `Sem Stock nem RDA (${formatNumberPt(equipmentMovementCounts.noMovement)})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEqMovementFilter(key)}
                  className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    eqMovementFilter === key
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs ring-1 ring-slate-200 dark:ring-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {sortedByEquipment.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400 space-y-2">
              <p>{t('b4b.noEquipSelectedFilters')}</p>
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t('b4a.resetFilters')}</button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="w-8 px-2 py-2.5" />
                      {(
                        [
                          ['label', 'Equipamento', 'text-left'],
                          ['project', 'Projeto / Arm.', 'text-left'],
                          ['distinctPartsCount', 'Peças', 'text-right'],
                          ['rdaCount', 'RDAs', 'text-right'],
                          ['qtyRequested', 'Pedida', 'text-right'],
                          ['qtyReceived', 'Recebida', 'text-right'],
                          ['qtyPending', 'Por Receber', 'text-right'],
                          ['qtyExitedSameEquip', 'Aplicada', 'text-right'],
                          ['qtyExitedOtherEquip', 'Desvio', 'text-right'],
                          ['totalMaterialsCurrentStockQty', 'Stock Atual', 'text-right'],
                          ['balance', 'Saldo', 'text-right'],
                        ] as Array<[typeof eqSortField, string, string]>
                      ).map(([field, label, align]) => (
                        <th key={field} className={`px-2.5 py-2.5 ${align}`}>
                          <button
                            type="button"
                            onClick={() => toggleEquipmentSort(field)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                          >
                            {label}
                            <ArrowDownUp className="h-3 w-3 opacity-60" />
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {slicePage(sortedByEquipment, 'BY_EQUIPMENT').map((row: EquipmentReportRow) => {
                      const isOpen =
                        expandedEquipKey === row.equipmentKey || sortedByEquipment.length === 1;
                      const isSelectedRow =
                        selectedSectionBEquipment?.equipmentKey === row.equipmentKey;
                      const pendingRdas = row.rdas.filter((r) => r.isPending);
                      const hasAnyStock =
                        row.hasMaterialInStock || row.compatibleStockItems.length > 0;
                      const hasAnyContent =
                        row.hasMovement ||
                        row.materials.length > 0 ||
                        row.compatibleStockItems.length > 0;

                      return (
                        <React.Fragment key={row.equipmentKey}>
                          <tr
                            onClick={() => {
                              setSelectedSectionBEquipKey(row.equipmentKey);
                              setSectionBEquipQuery(row.label);
                              setExpandedEquipKey(
                                expandedEquipKey === row.equipmentKey ? null : row.equipmentKey
                              );
                            }}
                            className={`cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                              isSelectedRow
                                ? 'bg-orange-50/60 dark:bg-orange-950/25'
                                : !hasAnyContent
                                ? 'bg-slate-50/40 dark:bg-slate-900/30'
                                : ''
                            }`}
                          >
                            <td className="px-2 py-2.5 text-slate-400">
                              {isOpen ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </td>
                            <td className="px-2.5 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {row.label}
                                </span>
                                {row.hasMaterialInStock && (
                                  <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                                    {t('b4b.inStockOpen')}{formatNumberPt(row.inStockPartsCount)})
                                  </span>
                                )}
                                {!row.hasMaterialInStock && row.compatibleStockItems.length > 0 && (
                                  <span className="rounded bg-cyan-100 dark:bg-cyan-900/50 px-1.5 py-0.5 text-[10px] font-bold text-cyan-800 dark:text-cyan-200">
                                    {t('b4b.compatStockOpen')}{formatNumberPt(row.compatibleStockItems.length)})
                                  </span>
                                )}
                                {row.hasPendingRda && (
                                  <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                    {t('b4b.rdaToReceiveOpen')}{formatNumberPt(row.pendingRdaCount)})
                                  </span>
                                )}
                                {!hasAnyContent && (
                                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                                    {t('b4b.noStockNoRda')}</span>
                                )}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span>{row.typeEquipment || '—'}</span>
                                {row.brandModel && <span>• {row.brandModel}</span>}
                                {row.plateNo && <span>{t('b4b.bulletPlate')} {row.plateNo}</span>}
                                {row.situation && <span>• {row.situation}</span>}
                                {row.hasApproximateMatch && (
                                  <span className="rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                                    {t('b4b.approxMatchShort')}</span>
                                )}
                              </div>
                            </td>
                            <td className="px-2.5 py-2.5 text-slate-700 dark:text-slate-300">
                              <div>{row.project || '—'}</div>
                              <div className="text-[10px] text-slate-400">{row.warehouse}</div>
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                              {row.distinctPartsCount > 0 ? formatNumberPt(row.distinctPartsCount) : <span className="text-slate-400">0</span>}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                              {formatNumberPt(row.rdaCount)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-semibold">
                              {formatNumberPt(row.qtyRequested)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                              {formatNumberPt(row.qtyReceived)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                              {row.hasPendingRda ? (
                                <span className="rounded bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 font-bold text-red-700 dark:text-red-300">
                                  {formatNumberPt(row.qtyPending > 0 ? row.qtyPending : row.pendingRdaCount)}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                              {formatNumberPt(row.qtyExitedSameEquip)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                              {row.qtyExitedOtherEquip > 0 ? (
                                <span className="rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 font-bold text-amber-800 dark:text-amber-200">
                                  {formatNumberPt(row.qtyExitedOtherEquip)}
                                </span>
                              ) : (
                                <span className="text-slate-400">0</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-mono tabular-nums">
                              {row.distinctPartsCount > 0 ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 font-bold ${
                                    row.totalMaterialsCurrentStockQty > 0
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-cyan-50 dark:bg-cyan-950/50 text-cyan-700 dark:text-cyan-300'
                                  }`}
                                >
                                  {formatNumberPt(row.totalMaterialsCurrentStockQty)}
                                </span>
                              ) : row.compatibleStockItems.length > 0 ? (
                                <span className="rounded bg-cyan-50 dark:bg-cyan-950/50 px-1.5 py-0.5 font-bold text-cyan-700 dark:text-cyan-300">
                                  {formatNumberPt(
                                    row.compatibleStockItems.reduce((s, c) => s + c.currentStockQty, 0)
                                  )}{' '}
                                  comp.
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td
                              className={`px-2.5 py-2.5 text-right font-mono tabular-nums font-bold ${
                                row.balance > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : row.balance < 0
                                  ? 'text-orange-600 dark:text-orange-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {formatNumberPt(row.balance)}
                            </td>
                          </tr>

                          {/* Detalhe expansível: Veredito Stock & RDAs Pendentes + Materiais + RDAs + Saídas */}
                          {isOpen && (
                            <tr className="bg-slate-50/90 dark:bg-slate-950/60">
                              <td colSpan={12} className="p-4 space-y-4">
                                {/* Identificação resumida do equipamento */}
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs">
                                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                                    <span><strong>Fleet:</strong> {row.fleetNo || '—'}</span>
                                    <span><strong>Asset:</strong> {row.assetNo || '—'}</span>
                                    <span><strong>{t('b4b.plateColon')}</strong> {row.plateNo || '—'}</span>
                                    <span><strong>{t('b4b.serialColon')}</strong> {row.serialNo || '—'}</span>
                                    <span><strong>{t('b4b.situationColon')}</strong> {row.situation || '—'}</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    <span
                                      className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                                        hasAnyStock
                                          ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                      }`}
                                    >
                                      {hasAnyStock
                                        ? `Stock disponível: ${formatNumberPt(row.inStockPartsCount + row.compatibleStockItems.length)} peça(s)`
                                        : t('b4b.noStockMat')}
                                    </span>
                                    <span
                                      className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                                        row.hasPendingRda
                                          ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                                          : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      {row.hasPendingRda
                                        ? `${formatNumberPt(row.pendingRdaCount)} RDA(s) por receber`
                                        : t('b4b.noPendingRdas')}
                                    </span>
                                  </div>
                                </div>

                                {/* Aviso de outras categorias se houver stock/RDAs ocultos por Filtros */}
                                {filters.category !== 'ALL' &&
                                  (row.otherCategoriesStockCount > 0 || row.otherCategoriesPendingRdaCount > 0) && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2 text-xs text-blue-900 dark:text-blue-200">
                                      <span>
                                        {t('b4b.thereAreStill')}{' '}
                                        {row.otherCategoriesStockCount > 0 && (
                                          <strong>{formatNumberPt(row.otherCategoriesStockCount)} {t('b4b.partsInStock')}</strong>
                                        )}
                                        {row.otherCategoriesStockCount > 0 && row.otherCategoriesPendingRdaCount > 0 && ' e '}
                                        {row.otherCategoriesPendingRdaCount > 0 && (
                                          <strong>{formatNumberPt(row.otherCategoriesPendingRdaCount)} {t('b4b.rdasUnreceived')}</strong>
                                        )}{' '}
                                        {t('b4b.forEquipOutsideCat')} <strong>{filters.category}</strong>.
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setFilters((f) => ({ ...f, category: 'ALL' }));
                                        }}
                                        className="rounded-lg bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-800"
                                      >
                                        {t('b4b.viewAllCategories')}</button>
                                    </div>
                                  )}

                                {!hasAnyContent ? (
                                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 text-center space-y-2">
                                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                                      {t('b4b.equipEmptyAllFilters')}</p>
                                    {filters.category !== 'ALL' && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setFilters((f) => ({ ...f, category: 'ALL' }));
                                        }}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-orange-600 px-3 py-1.5 text-xs font-semibold text-white"
                                      >
                                        {t('b4b.viewAllPartCatsNotJust')} {filters.category})
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <>
                                    {/* Alerta em destaque de RDAs AINDA NÃO RECEBIDAS se existirem */}
                                    {pendingRdas.length > 0 && (
                                      <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3">
                                        <h4 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                                          <Clock className="h-3.5 w-3.5 text-amber-600" />
                                          {t('b4b.rdasNotRecYetOpen')}{pendingRdas.length}) — {formatNumberPt(row.qtyPending)} {t('b4b.pcsPending')}</h4>
                                        <div className="divide-y divide-amber-200/70 dark:divide-amber-900/50 rounded-lg border border-amber-200/80 dark:border-amber-900/50 bg-white dark:bg-slate-900 text-xs">
                                          {pendingRdas.map((r) => (
                                            <div key={`pend-${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                              <div className="min-w-0">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className="font-mono font-bold text-slate-900 dark:text-white">{r.rdaNo}</span>
                                                  <span className="text-slate-500">{r.rdaDate}</span>
                                                  <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                                    {r.status || t('rda.badgePending')}
                                                  </span>
                                                  {r.poNo && (
                                                    <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                                                      PO: {r.poNo}
                                                    </span>
                                                  )}
                                                  {r.supplier && (
                                                    <span className="text-[11px] text-slate-500">• {r.supplier}</span>
                                                  )}
                                                </div>
                                                <div className="mt-0.5 text-slate-700 dark:text-slate-300">
                                                  <span className="font-mono font-semibold">{r.partNumber || t('b4b.noPnAbbr')}</span> — {r.description}
                                                </div>
                                              </div>
                                              <div className="shrink-0 flex items-center gap-3 font-mono tabular-nums text-[11px]">
                                                <span>{t('b4b.reqShortColon')} <strong>{formatNumberPt(r.qtyRequested)}</strong></span>
                                                <span className="text-emerald-700 dark:text-emerald-400">{t('b4b.recShortColon')} <strong>{formatNumberPt(r.qtyReceived)}</strong></span>
                                                <span className="rounded bg-red-100 dark:bg-red-900/50 px-2 py-0.5 font-bold text-red-800 dark:text-red-200">
                                                  {t('b4b.toReceiveColon')} {formatNumberPt(r.qtyPending > 0 ? r.qtyPending : Math.max(0, r.qtyRequested - r.qtyReceived))}
                                                </span>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* 1) TABELA CONSOLIDADA: MATERIAIS DO EQUIPAMENTO + STOCK ATUAL */}
                                    {row.materials.length > 0 && (
                                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-800 dark:text-slate-200">
                                          {t('b4b.equipMaterialOpen')}{row.materials.length} PN)
                                        </h4>
                                        <div className="overflow-x-auto">
                                          <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                                            <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                              <tr>
                                                <th className="px-2.5 py-2 text-left">{t('b4b.pnDescFull')}</th>
                                                <th className="px-2.5 py-2 text-left">{t('b4b.originLink')}</th>
                                                <th className="px-2.5 py-2 text-right">{t('b4b.requestedFem')}</th>
                                                <th className="px-2.5 py-2 text-right">{t('b4a.receivedFem')}</th>
                                                <th className="px-2.5 py-2 text-right">{t('b4b.toReceive')}</th>
                                                <th className="px-2.5 py-2 text-right">{t('b4b.appliedFem')}</th>
                                                <th className="px-2.5 py-2 text-right">{t('table.stock')}</th>
                                                <th className="px-2.5 py-2 text-left">{t('b4b.stockLocation')}</th>
                                                {canViewEur && <th className="px-2.5 py-2 text-right">{t('b4b.stockEur')}</th>}
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                              {row.materials.map((mat) => (
                                                <tr key={mat.partKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                                                  <td className="px-2.5 py-2">
                                                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                                                      {mat.partNumber || t('b4b.noPnAbbr')}
                                                    </div>
                                                    <div className="max-w-xs truncate text-[11px] text-slate-500 dark:text-slate-400">
                                                      {mat.description}
                                                    </div>
                                                  </td>
                                                  <td className="px-2.5 py-2">
                                                    <div className="flex flex-wrap gap-1">
                                                      {mat.hasDirectStock && (
                                                        <span className="rounded bg-teal-100 dark:bg-teal-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800 dark:text-teal-200">
                                                          {t('b4b.equipStockShort')}</span>
                                                      )}
                                                      {mat.hasPendingRda && (
                                                        <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                                          {t('b4b.rdaToReceiveOpen')}{mat.pendingRdaNumbers.slice(0, 2).join(', ')})
                                                        </span>
                                                      )}
                                                      {mat.hasRda && !mat.hasPendingRda && (
                                                        <span className="rounded bg-blue-100 dark:bg-blue-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-200">
                                                          RDA ({mat.rdaNumbers.slice(0, 2).join(', ')}{mat.rdaNumbers.length > 2 ? '…' : ''})
                                                        </span>
                                                      )}
                                                      {mat.hasApplied && (
                                                        <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                                          {t('b4b.appliedOpen')}{mat.applicationCount}×)
                                                        </span>
                                                      )}
                                                    </div>
                                                  </td>
                                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                                                    {formatNumberPt(mat.qtyRequested)}
                                                  </td>
                                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                                    {formatNumberPt(mat.qtyReceived)}
                                                  </td>
                                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                                    {mat.hasPendingRda ? (
                                                      <span className="rounded bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 font-bold text-red-700 dark:text-red-300">
                                                        {formatNumberPt(mat.qtyPending > 0 ? mat.qtyPending : Math.max(0, mat.qtyRequested - mat.qtyReceived))}
                                                      </span>
                                                    ) : (
                                                      <span className="text-slate-400">0</span>
                                                    )}
                                                  </td>
                                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                                    {formatNumberPt(mat.qtyAppliedSameEquip)}
                                                    {mat.qtyDeviatedOtherEquip > 0 && (
                                                      <div className="text-[10px] font-semibold text-amber-600">
                                                        +{formatNumberPt(mat.qtyDeviatedOtherEquip)} desvio
                                                      </div>
                                                    )}
                                                  </td>
                                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                                                    <span
                                                      className={`inline-block rounded px-2 py-0.5 font-bold ${
                                                        mat.currentStockQty > 0
                                                          ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                                                          : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300'
                                                      }`}
                                                    >
                                                      {formatNumberPt(mat.currentStockQty)} {mat.unit}
                                                    </span>
                                                  </td>
                                                  <td className="px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                                                    {mat.stockLocations}
                                                  </td>
                                                  {canViewEur && (
                                                    <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                                                      {mat.stockEur > 0 ? formatEurStrict(mat.stockEur) : '—'}
                                                    </td>
                                                  )}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      </div>
                                    )}

                                    {/* 1.5) STOCK COMPATÍVEL POR MARCA & MODELO (SE EXISTIR) */}
                                    {row.compatibleStockItems.length > 0 && (
                                      <div className="rounded-xl border border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/40 dark:bg-cyan-950/20 p-3">
                                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-cyan-900 dark:text-cyan-200">
                                          {t('b4b.compatStockBrandModelOpen')}{row.compatibleStockItems.length} PN)
                                        </h4>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                                          {row.compatibleStockItems.map((c) => (
                                            <div
                                              key={c.partKey}
                                              className="flex items-start justify-between gap-2 rounded-lg border border-cyan-200/70 dark:border-cyan-900/60 bg-white dark:bg-slate-900 p-2.5"
                                            >
                                              <div className="min-w-0">
                                                <div className="font-mono font-bold text-slate-900 dark:text-white">
                                                  {c.partNumber || t('b4b.noPnAbbr')}
                                                </div>
                                                <div className="truncate text-[11px] text-slate-600 dark:text-slate-400">
                                                  {c.description}
                                                </div>
                                                <div className="mt-0.5 text-[10px] text-slate-500">
                                                  {c.stockLocations}
                                                  {canViewEur && c.stockEur > 0 ? ` • ${formatEurStrict(c.stockEur)}` : ''}
                                                </div>
                                              </div>
                                              <span className="shrink-0 rounded bg-cyan-100 dark:bg-cyan-900/60 px-2 py-0.5 font-mono font-bold tabular-nums text-cyan-800 dark:text-cyan-200">
                                                {formatNumberPt(c.currentStockQty)} {c.unit}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* 2) DETALHE CRONOLÓGICO DE RDAs E SAÍDAS */}
                                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                      {/* Lista de RDAs */}
                                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                                          {t('b4b.allEquipRdasOpen')}{row.rdas.length})
                                        </h4>
                                        {row.rdas.length === 0 ? (
                                          <p className="text-xs text-slate-400">{t('b4b.noRdasRecorded')}</p>
                                        ) : (
                                          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                                            {row.rdas.map((r) => (
                                              <div key={r.id} className="py-2 flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                  <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                                                      {r.rdaNo}
                                                    </span>
                                                    <span className="text-slate-400">{r.rdaDate}</span>
                                                    {r.isPending ? (
                                                      <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                                        {t('b4b.notReceivedOpen')}{r.status || t('rda.badgePending')})
                                                      </span>
                                                    ) : (
                                                      <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                                        {r.status || t('rda.badgeReceived')}
                                                      </span>
                                                    )}
                                                    {r.matchType === 'APPROXIMATE' && (
                                                      <span className="rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                                                        {t('b4b.approxAssocCaps')}</span>
                                                    )}
                                                  </div>
                                                  <div className="mt-0.5 truncate text-slate-700 dark:text-slate-300">
                                                    <span className="font-mono font-semibold">{r.partNumber || '—'}</span> —{' '}
                                                    {r.description}
                                                  </div>
                                                  <div className="mt-0.5 text-[10px] text-slate-500">
                                                    {t('b4b.currentStockColon')} <strong className={r.currentStockQty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>{formatNumberPt(r.currentStockQty)}</strong> ({r.stockLocations})
                                                  </div>
                                                </div>
                                                <div className="shrink-0 text-right font-mono tabular-nums text-[11px]">
                                                  <div>
                                                    {t('b4b.reqShortColon')} <strong>{formatNumberPt(r.qtyRequested)}</strong>
                                                  </div>
                                                  <div className="text-emerald-700 dark:text-emerald-400">
                                                    {t('b4b.recShortColon')} <strong>{formatNumberPt(r.qtyReceived)}</strong>
                                                  </div>
                                                  {r.isPending && (
                                                    <div className="font-bold text-red-600 dark:text-red-400">
                                                      {t('b4b.pendShortColon')} {formatNumberPt(r.qtyPending > 0 ? r.qtyPending : Math.max(0, r.qtyRequested - r.qtyReceived))}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>

                                      {/* Lista de Saídas */}
                                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                                          {t('b4b.linkedOutsOpen')}{row.saidas.length})
                                        </h4>
                                        {row.saidas.length === 0 ? (
                                          <p className="text-xs text-slate-400">{t('b4b.noOutsRecorded')}</p>
                                        ) : (
                                          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                                            {row.saidas.map((sai) => (
                                              <div key={sai.id} className="py-2 flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                  <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-mono text-slate-500">{sai.date}</span>
                                                    {sai.relation === 'SAME_EQUIPMENT' ? (
                                                      <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                                        {t('b4b.sameEquipment')}</span>
                                                    ) : (
                                                      <span className="rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                                                        {t('b4b.otherEquipmentColon')} {sai.destinationEquipmentLabel}
                                                      </span>
                                                    )}
                                                    {sai.rdaNoRef && (
                                                      <span className="text-[10px] text-slate-400">
                                                        Ref: {sai.rdaNoRef}
                                                      </span>
                                                    )}
                                                  </div>
                                                  <div className="mt-0.5 truncate text-slate-700 dark:text-slate-300">
                                                    <span className="font-mono font-semibold">{sai.partNumber || '—'}</span> —{' '}
                                                    {sai.description}
                                                  </div>
                                                  <div className="mt-0.5 text-[10px] text-slate-500">
                                                    {t('b4b.currentStockColon')} <strong className={sai.currentStockQty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>{formatNumberPt(sai.currentStockQty)}</strong> ({sai.stockLocations})
                                                  </div>
                                                </div>
                                                <div className="shrink-0 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                                                  {t('ops.qtyColon')} {formatNumberPt(sai.qty)}
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </>
                                )}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-2.5 md:hidden">
                {slicePage(sortedByEquipment, 'BY_EQUIPMENT').map((row) => {
                  const isOpen =
                    expandedEquipKey === row.equipmentKey || sortedByEquipment.length === 1;
                  const hasAnyStock =
                    row.hasMaterialInStock || row.compatibleStockItems.length > 0;
                  const hasAnyContent =
                    row.hasMovement ||
                    row.materials.length > 0 ||
                    row.compatibleStockItems.length > 0;
                  return (
                    <div
                      key={row.equipmentKey}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSectionBEquipKey(row.equipmentKey);
                          setSectionBEquipQuery(row.label);
                          setExpandedEquipKey(
                            expandedEquipKey === row.equipmentKey ? null : row.equipmentKey
                          );
                        }}
                        className="flex w-full items-start justify-between gap-2 text-left"
                      >
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{row.label}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {hasAnyStock && (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                                {t('b4b.inStockOpen')}{formatNumberPt(row.inStockPartsCount + row.compatibleStockItems.length)})
                              </span>
                            )}
                            {row.hasPendingRda && (
                              <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                {t('b4b.rdaToReceiveOpen')}{formatNumberPt(row.pendingRdaCount)})
                              </span>
                            )}
                            {!hasAnyContent && (
                              <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-600 dark:text-slate-400">
                                {t('b4b.noStockNoRda')}</span>
                            )}
                          </div>
                        </div>
                        {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 font-mono tabular-nums text-[11px]">
                        <div className="rounded bg-white dark:bg-slate-900 p-1.5">
                          <span className="block text-[10px] text-slate-400">{t('b4b.toReceive')}</span>
                          <strong className={row.hasPendingRda ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}>
                            {formatNumberPt(row.qtyPending)}
                          </strong>
                        </div>
                        <div className="rounded bg-white dark:bg-slate-900 p-1.5">
                          <span className="block text-[10px] text-slate-400">{t('b4b.appliedFem')}</span>
                          <strong>{formatNumberPt(row.qtyExitedSameEquip)}</strong>
                        </div>
                        <div className="rounded bg-white dark:bg-slate-900 p-1.5">
                          <span className="block text-[10px] text-slate-400">{t('table.stock')}</span>
                          <strong className={hasAnyStock ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}>
                            {row.distinctPartsCount > 0
                              ? formatNumberPt(row.totalMaterialsCurrentStockQty)
                              : row.compatibleStockItems.length > 0
                              ? `${formatNumberPt(row.compatibleStockItems.reduce((s, c) => s + c.currentStockQty, 0))} comp.`
                              : '—'}
                          </strong>
                        </div>
                      </div>
                      {isOpen && (
                        <div className="mt-3 space-y-2 border-t border-slate-200 dark:border-slate-700 pt-2">
                          {!hasAnyContent ? (
                            <div className="rounded bg-white dark:bg-slate-900 p-2.5 text-slate-600 dark:text-slate-300">
                              {t('b4b.noStockRdaOrOuts')}</div>
                          ) : (
                            <>
                              {row.materials.length > 0 && (
                                <>
                                  <div className="font-semibold text-slate-700 dark:text-slate-300">
                                    {t('b4b.materialsCurrentStockOpen')}{row.materials.length})
                                  </div>
                                  {row.materials.slice(0, 12).map((mat) => (
                                    <div key={mat.partKey} className="rounded bg-white dark:bg-slate-900 p-2 space-y-0.5">
                                      <div className="flex justify-between gap-2 font-mono font-bold">
                                        <span className="truncate">{mat.partNumber || t('b4b.noPnAbbr')}</span>
                                        <span className={mat.currentStockQty > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>
                                          {t('b4a.stockColon')} {formatNumberPt(mat.currentStockQty)} {mat.unit}
                                        </span>
                                      </div>
                                      <div className="truncate text-slate-600 dark:text-slate-400">{mat.description}</div>
                                      <div className="text-[10px] text-slate-500">
                                        {t('b4b.reqShortColon')} {formatNumberPt(mat.qtyRequested)} {t('b4b.bulletRec')} {formatNumberPt(mat.qtyReceived)}
                                        {mat.hasPendingRda ? ` • Por Receber: ${formatNumberPt(mat.qtyPending)}` : ''} {t('b4b.bulletAppl')} {formatNumberPt(mat.qtyAppliedSameEquip)}
                                      </div>
                                    </div>
                                  ))}
                                </>
                              )}
                              {row.compatibleStockItems.length > 0 && (
                                <>
                                  <div className="font-semibold text-cyan-800 dark:text-cyan-300">
                                    {t('b4b.compatStockBMOpen')}{row.compatibleStockItems.length})
                                  </div>
                                  {row.compatibleStockItems.slice(0, 8).map((c) => (
                                    <div key={c.partKey} className="rounded bg-white dark:bg-slate-900 p-2 space-y-0.5">
                                      <div className="flex justify-between gap-2 font-mono font-bold">
                                        <span className="truncate">{c.partNumber || t('b4b.noPnAbbr')}</span>
                                        <span className="text-cyan-700 dark:text-cyan-300">
                                          {formatNumberPt(c.currentStockQty)} {c.unit}
                                        </span>
                                      </div>
                                      <div className="truncate text-slate-600 dark:text-slate-400">{c.description}</div>
                                    </div>
                                  ))}
                                </>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <PaginationBar
                page={pages.BY_EQUIPMENT}
                totalItems={sortedByEquipment.length}
                onPageChange={(p) => setSectionPage('BY_EQUIPMENT', p)}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO C: DESVIOS RDA → SAÍDA (DESTAQUE ÂMBAR)                    */}
      {/* ================================================================= */}
      {activeSection === 'DEVIATIONS' && (
        <div className="rounded-2xl border border-amber-300/80 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                <GitFork className="h-4 w-4 text-amber-600" />
                {t('b4b.secCRdaDeviations')}{formatNumberPt(report.deviations.length)})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {t('b4b.rdaDeviationSubtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  'RENCO_Desvios_RDA_Saida',
                  ['RDA', 'Data RDA', 'PN', 'Descricao', 'Qtd', 'Equip Pedido', 'Equip Destino', 'Data Saida', 'Armazem'],
                  report.deviations.map((d) => [
                    d.rdaNo,
                    d.rdaDate,
                    d.partNumber,
                    d.description,
                    d.qty,
                    d.requestedEquipmentLabel,
                    d.destinationEquipmentLabel,
                    d.saidaDate,
                    d.warehouse,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 print:hidden"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
          </div>

          {report.deviations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-8 text-center text-sm text-emerald-700 dark:text-emerald-300">
              {t('b4b.noRdaOutDeviations')}</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-amber-200/70 dark:divide-amber-900/50 text-xs">
                  <thead className="bg-amber-50 dark:bg-amber-950/40 text-[11px] font-semibold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                    <tr>
                      <th className="px-3 py-2.5 text-left">{t('b4b.rdaDate')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.partPnDescFull')}</th>
                      <th className="px-3 py-2.5 text-right">{t('table.quantity')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.reqEquipA')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.destEquipB')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.outDate')}</th>
                      <th className="px-3 py-2.5 text-left">{t('ops.warehouse')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {slicePage(report.deviations, 'DEVIATIONS').map((d) => (
                      <tr key={d.id} className="hover:bg-amber-50/50 dark:hover:bg-amber-950/20">
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">{d.rdaNo}</div>
                          <div className="text-[11px] text-slate-500">{d.rdaDate}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {d.partNumber || '—'}
                          </div>
                          <div className="max-w-xs truncate text-[11px] text-slate-500">{d.description}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-amber-800 dark:text-amber-300">
                          {formatNumberPt(d.qty)}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                          {d.requestedEquipmentLabel}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-amber-900 dark:text-amber-200">
                          → {d.destinationEquipmentLabel}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">
                          {d.saidaDate}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">{d.warehouse}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2.5 md:hidden">
                {slicePage(report.deviations, 'DEVIATIONS').map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 p-3 text-xs"
                  >
                    <div className="flex justify-between font-mono font-bold">
                      <span>{d.rdaNo}</span>
                      <span className="text-amber-800 dark:text-amber-200">{t('ops.qtyColon')} {formatNumberPt(d.qty)}</span>
                    </div>
                    <div className="mt-1 font-medium text-slate-800 dark:text-slate-200">
                      {d.partNumber || '—'} — {d.description}
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-700 dark:text-slate-300">
                      {t('b4b.orderColon')} <strong>{d.requestedEquipmentLabel}</strong> {t('b4b.arrowIssuedTo')}{' '}
                      <strong className="text-amber-800 dark:text-amber-300">{d.destinationEquipmentLabel}</strong>
                    </div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      RDA: {d.rdaDate} {t('b4b.bulletOut')} {d.saidaDate} • {d.warehouse}
                    </div>
                  </div>
                ))}
              </div>

              <PaginationBar
                page={pages.DEVIATIONS}
                totalItems={report.deviations.length}
                onPageChange={(p) => setSectionPage('DEVIATIONS', p)}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO D: EQUIPAMENTOS SEM RDA                                    */}
      {/* ================================================================= */}
      {activeSection === 'WITHOUT_RDA' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('b4b.secDEquipNoRda')}{formatNumberPt(filteredWithoutRda.length)})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.equipNeverRdaOpen')}{formatNumberPt(s.equipmentsWithoutRdaOrSaida)} {t('b4b.withoutAnyMovClose')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setOnlyNoMovement(false)}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    !onlyNoMovement
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t('b4b.allWithoutRdaOpen')}{formatNumberPt(report.equipmentsWithoutRda.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setOnlyNoMovement(true)}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    onlyNoMovement
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t('b4b.noRdaNoOutOpen')}{formatNumberPt(s.equipmentsWithoutRdaOrSaida)})
                </button>
              </div>
              <select
                value={situationFilter}
                onChange={(e) => setSituationFilter(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="ALL">{t('b4b.situationAll')}</option>
                {situationChoices.map((sit) => (
                  <option key={sit} value={sit.toUpperCase()}>
                    {sit}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() =>
                  exportRowsToCsv(
                    'RENCO_Equipamentos_Sem_RDA',
                    ['Equipamento', 'Fleet', 'Asset', 'Matricula', 'Tipo', 'Marca/Modelo', 'Projeto', 'Situacao', 'Armazem', 'Sem Movimento', 'Saidas'],
                    filteredWithoutRda.map((e) => [
                      e.label,
                      e.fleetNo,
                      e.assetNo,
                      e.plateNo,
                      e.typeEquipment,
                      e.brandModel,
                      e.project,
                      e.situation,
                      e.warehouse,
                      e.noMovementAtAll ? 'SIM' : 'NAO',
                      e.saidaQty,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>
          </div>

          {filteredWithoutRda.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              {t('b4b.noEquipSubgroup')}</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left">{t('alerts.equipment')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.typeBrandModel')}</th>
                      <th className="px-3 py-2.5 text-left">{t('rdaTracking.project')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.situation')}</th>
                      <th className="px-3 py-2.5 text-left">{t('ops.movement')}</th>
                      <th className="px-3 py-2.5 text-right">{t('b4b.outboundsQty')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {slicePage(filteredWithoutRda, 'WITHOUT_RDA').map((e) => (
                      <tr key={e.equipmentKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900 dark:text-white">{e.label}</div>
                          <div className="text-[11px] text-slate-500">
                            {[e.assetNo && `Asset: ${e.assetNo}`, e.plateNo && `Mat: ${e.plateNo}`]
                              .filter(Boolean)
                              .join(' • ') || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="text-slate-800 dark:text-slate-200">{e.typeEquipment || '—'}</div>
                          <div className="text-[11px] text-slate-500">{e.brandModel || '—'}</div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-700 dark:text-slate-300">
                          <div>{e.project || '—'}</div>
                          <div className="text-[10px] text-slate-400">{e.warehouse}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            {e.situation}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {e.noMovementAtAll ? (
                            <span className="rounded bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              {t('b4b.noRdaNoOut')}</span>
                          ) : (
                            <span className="rounded bg-blue-100 dark:bg-blue-900/40 px-2 py-0.5 text-[11px] font-semibold text-blue-800 dark:text-blue-200">
                              Tem {e.saidaCount} {t('b4b.directOutbounds')}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                          {formatNumberPt(e.saidaQty)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 md:hidden">
                {slicePage(filteredWithoutRda, 'WITHOUT_RDA').map((e) => (
                  <div
                    key={e.equipmentKey}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">{e.label}</span>
                      <span className="rounded bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold">
                        {e.situation}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {e.typeEquipment || '—'} • {e.brandModel || '—'} • {e.project || '—'}
                    </div>
                    <div className="mt-1.5 text-[11px] font-medium">
                      {e.noMovementAtAll
                        ? t('b4b.noRdaNoOut')
                        : `${e.saidaCount} saída(s) direta(s) (${formatNumberPt(e.saidaQty)} un)`}
                    </div>
                  </div>
                ))}
              </div>

              <PaginationBar
                page={pages.WITHOUT_RDA}
                totalItems={filteredWithoutRda.length}
                onPageChange={(p) => setSectionPage('WITHOUT_RDA', p)}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO E: POR PEÇA (PN)                                           */}
      {/* ================================================================= */}
      {activeSection === 'BY_PART' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('b4b.secEByPartPn')}{formatNumberPt(report.byPart.length)})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.currentStockWhLocSub')}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                const headers = [
                  'Part Number',
                  'Descricao',
                  'Categoria',
                  'Stock Atual',
                  'Armazens/Localizacoes',
                  'Origem',
                  'Classes',
                  'Aplicado em',
                  'Requisitado RDA',
                  'Compatibilidade Declarada',
                ];
                if (canViewEur) headers.push('Valor Stock EUR');
                exportRowsToCsv(
                  'RENCO_Por_Peca_PN',
                  headers,
                  report.byPart.map((p) => {
                    const row: Array<string | number> = [
                      p.partNumber || '—',
                      p.description,
                      p.category,
                      p.stockQty,
                      p.stockByWarehouse.map((w) => `${w.warehouse}(${w.location}):${w.qty}`).join(' | '),
                      p.origins.join(', '),
                      p.classes.join(', '),
                      p.appliedEquipments.map((e) => `${e.label}(${e.qty};${e.lastDate})`).join(' | '),
                      p.rdaEquipments.map((e) => `${e.label}(${e.qtyRequested})`).join(' | '),
                      p.declaredCompatible.join(' | '),
                    ];
                    if (canViewEur) row.push(p.stockEur);
                    return row;
                  })
                );
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:hidden"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
          </div>

          {report.byPart.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              {t('b4b.noPartsSelectedFilters')}</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left">{t('b4b.pnDescShort')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.stockWhLoc')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.originClasses')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.appliedInQtyDate')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.rdasCompat')}</th>
                      {canViewEur && <th className="px-3 py-2.5 text-right">{t('b4b.stockEur')}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {slicePage(report.byPart, 'BY_PART').map((p) => (
                      <tr key={p.partKey} className="align-top hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2.5 max-w-[230px]">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {p.partNumber || t('b4b.noPnAbbr')}
                          </div>
                          <div className="text-slate-600 dark:text-slate-300">{p.description}</div>
                          <div className="mt-0.5 text-[10px] text-slate-400">{p.category}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div
                            className={`font-mono font-bold tabular-nums ${
                              p.stockQty <= 0
                                ? 'text-cyan-700 dark:text-cyan-400'
                                : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {formatNumberPt(p.stockQty)} {p.unit}
                            {p.stockQty <= 0 && (
                              <span className="ml-1.5 rounded bg-cyan-100 dark:bg-cyan-900/40 px-1.5 py-0.5 text-[10px] font-semibold">
                                {t('status.stockZero')}</span>
                            )}
                          </div>
                          <div className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                            {p.stockByWarehouse.slice(0, 3).map((w, idx) => (
                              <div key={idx}>
                                {w.warehouse} • {w.location}:{' '}
                                <span className="font-mono font-semibold">{formatNumberPt(w.qty)}</span>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {p.origins.map((o) => (
                              <span
                                key={o}
                                className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300"
                              >
                                {o}
                              </span>
                            ))}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {p.classes.map((c) => (
                              <span
                                key={c}
                                title={PART_CLASSIFICATIONS_META[c].description}
                                className="inline-flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white"
                                style={{ backgroundColor: PART_CLASSIFICATIONS_META[c].color }}
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 max-w-[240px]">
                          {p.appliedEquipments.length === 0 ? (
                            <span className="text-slate-400">{t('b4b.neverAppliedEquip')}</span>
                          ) : (
                            <div className="space-y-1">
                              {p.appliedEquipments.slice(0, 4).map((eq) => (
                                <div key={eq.equipmentKey} className="text-[11px]">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    {eq.label}
                                  </span>{' '}
                                  <span className="font-mono text-orange-700 dark:text-orange-300">
                                    ({formatNumberPt(eq.qty)})
                                  </span>{' '}
                                  <span className="text-slate-400">{eq.lastDate}</span>
                                </div>
                              ))}
                              {p.appliedEquipments.length > 4 && (
                                <div className="text-[10px] font-medium text-slate-400">
                                  +{p.appliedEquipments.length - 4} {t('b4b.equipmentParen')}</div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 max-w-[240px]">
                          {p.rdaEquipments.length > 0 && (
                            <div className="mb-1 text-[11px]">
                              <span className="font-semibold text-blue-700 dark:text-blue-400">RDAs: </span>
                              {p.rdaEquipments
                                .slice(0, 3)
                                .map((e) => `${e.label} (${formatNumberPt(e.qtyRequested)})`)
                                .join(', ')}
                            </div>
                          )}
                          {p.declaredCompatible.length > 0 && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              <span className="font-semibold">{t('b4b.compatShort')} </span>
                              {p.declaredCompatible.slice(0, 3).join(' • ')}
                            </div>
                          )}
                          {p.rdaEquipments.length === 0 && p.declaredCompatible.length === 0 && (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        {canViewEur && (
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {p.stockEur > 0 ? formatEurStrict(p.stockEur) : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2.5 md:hidden">
                {slicePage(report.byPart, 'BY_PART').map((p) => (
                  <div
                    key={p.partKey}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {p.partNumber || t('b4b.noPnAbbr')}
                        </div>
                        <div className="text-slate-600 dark:text-slate-300">{p.description}</div>
                      </div>
                      <div className="text-right font-mono font-bold tabular-nums">
                        <div>
                          {formatNumberPt(p.stockQty)} {p.unit}
                        </div>
                        {canViewEur && p.stockEur > 0 && (
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            {formatEurStrict(p.stockEur)}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {p.origins.map((o) => (
                        <span key={o} className="rounded bg-slate-200 dark:bg-slate-700 px-1.5 py-0.5 text-[10px] font-semibold">
                          {o}
                        </span>
                      ))}
                      {p.classes.map((c) => (
                        <span
                          key={c}
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                          style={{ backgroundColor: PART_CLASSIFICATIONS_META[c].color }}
                        >
                          {c}
                        </span>
                      ))}
                    </div>
                    {p.appliedEquipments.length > 0 && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        <strong>{t('b4b.appliedColon')}</strong>{' '}
                        {p.appliedEquipments
                          .slice(0, 3)
                          .map((e) => `${e.label} (${e.qty})`)
                          .join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <PaginationBar
                page={pages.BY_PART}
                totalItems={report.byPart.length}
                onPageChange={(p) => setSectionPage('BY_PART', p)}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO F: DO STOCK (INVENTÁRIO) PARA O EQUIPAMENTO                */}
      {/* ================================================================= */}
      {activeSection === 'STOCK_TO_EQUIP' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('b4b.secFFromStockToEquip')}{formatNumberPt(report.stockToEquipment.length)})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.openingStockTraceSub')}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  'RENCO_Stock_Para_Equipamento',
                  ['Origem', 'PN', 'Descricao', 'Qtd', 'Equipamento', 'Data', 'Armazem', 'WO', 'Requisitante'],
                  report.stockToEquipment.map((r) => [
                    r.originLabel,
                    r.partNumber,
                    r.description,
                    r.qty,
                    r.equipmentLabel,
                    r.date,
                    r.warehouse,
                    r.workOrder,
                    r.requestor,
                  ])
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:hidden"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
          </div>

          {report.stockToEquipment.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
              {t('b4b.noInvOriginApps')}</div>
          ) : (
            <>
              <div className="hidden md:block overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left">{t('rdaTracking.origin')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.pnDescFull')}</th>
                      <th className="px-3 py-2.5 text-right">{t('table.quantity')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.appliedEquip')}</th>
                      <th className="px-3 py-2.5 text-left">{t('movements.date')}</th>
                      <th className="px-3 py-2.5 text-left">{t('b4b.whRequestor')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {slicePage(report.stockToEquipment, 'STOCK_TO_EQUIP').map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-3 py-2.5">
                          <span className="rounded bg-blue-100 dark:bg-blue-900/40 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-200">
                            {r.originLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {r.partNumber || '—'}
                          </div>
                          <div className="max-w-xs truncate text-[11px] text-slate-500">{r.description}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {formatNumberPt(r.qty)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                          {r.equipmentLabel}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">{r.date}</td>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                          {r.warehouse}
                          {r.requestor ? ` • ${r.requestor}` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 md:hidden">
                {slicePage(report.stockToEquipment, 'STOCK_TO_EQUIP').map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs"
                  >
                    <div className="flex justify-between">
                      <span className="font-mono font-bold">{r.partNumber || '—'}</span>
                      <span className="font-mono font-bold">{t('ops.qtyColon')} {formatNumberPt(r.qty)}</span>
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">{r.description}</div>
                    <div className="mt-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                      → {r.equipmentLabel} ({r.date})
                    </div>
                  </div>
                ))}
              </div>

              <PaginationBar
                page={pages.STOCK_TO_EQUIP}
                totalItems={report.stockToEquipment.length}
                onPageChange={(p) => setSectionPage('STOCK_TO_EQUIP', p)}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO G: PEÇAS MULTI-EQUIPAMENTO + MAPA DE CALOR                 */}
      {/* ================================================================= */}
      {activeSection === 'MULTI_EQUIP' && (
        <div className="space-y-4">
          <PartEquipmentHeatmap
            matrix={report.heatmapMatrix}
            onSelectPart={(pn) => setFilters((f) => ({ ...f, partQuery: pn }))}
          />

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('b4b.secGMultiEquipParts')}{formatNumberPt(report.multiEquipmentParts.length)})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {t('b4b.sharedPartsSubtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const headers = ['PN', 'Descricao', 'Categoria', 'N Equipamentos', 'Qtd Aplicada', 'Stock Atual', 'Equipamentos'];
                  if (canViewEur) headers.push('Valor Stock EUR');
                  exportRowsToCsv(
                    'RENCO_Multi_Equipamento',
                    headers,
                    report.multiEquipmentParts.map((m) => {
                      const row: Array<string | number> = [
                        m.partNumber,
                        m.description,
                        m.category,
                        m.equipmentCount,
                        m.totalAppliedQty,
                        m.stockQty,
                        m.equipments.map((e) => `${e.label}(${e.qty})`).join(' | '),
                      ];
                      if (canViewEur) row.push(m.stockEur);
                      return row;
                    })
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:hidden"
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </button>
            </div>

            {report.multiEquipmentParts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                {t('b4b.noPartsMultiEquip')}</div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2.5 text-left">{t('b4b.pnDescFull')}</th>
                        <th className="px-3 py-2.5 text-right">{t('b4b.numEquipShort')}</th>
                        <th className="px-3 py-2.5 text-right">{t('b4b.qtyApplied')}</th>
                        <th className="px-3 py-2.5 text-right">{t('table.stock')}</th>
                        {canViewEur && <th className="px-3 py-2.5 text-right">{t('b4b.stockValEur')}</th>}
                        <th className="px-3 py-2.5 text-left">{t('b4b.equipmentsQty')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slicePage(report.multiEquipmentParts, 'MULTI_EQUIP').map((m) => (
                        <tr key={m.partKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-3 py-2.5">
                            <div className="font-mono font-bold text-slate-900 dark:text-white">
                              {m.partNumber || t('b4b.noPnAbbr')}
                            </div>
                            <div className="max-w-xs truncate text-[11px] text-slate-500">{m.description}</div>
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <span className="rounded bg-violet-100 dark:bg-violet-900/40 px-2 py-0.5 font-mono font-bold text-violet-800 dark:text-violet-200">
                              {m.equipmentCount}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold">
                            {formatNumberPt(m.totalAppliedQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                            {formatNumberPt(m.stockQty)}
                          </td>
                          {canViewEur && (
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold">
                              {m.stockEur > 0 ? formatEurStrict(m.stockEur) : '—'}
                            </td>
                          )}
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {m.equipments.slice(0, 6).map((e) => (
                                <span
                                  key={e.equipmentKey}
                                  className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[11px]"
                                >
                                  {e.label} <strong>({formatNumberPt(e.qty)})</strong>
                                </span>
                              ))}
                              {m.equipments.length > 6 && (
                                <span className="text-[11px] text-slate-400">
                                  +{m.equipments.length - 6} mais
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2 md:hidden">
                  {slicePage(report.multiEquipmentParts, 'MULTI_EQUIP').map((m) => (
                    <div
                      key={m.partKey}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-3 text-xs"
                    >
                      <div className="flex justify-between font-mono font-bold">
                        <span>{m.partNumber || t('b4b.noPnAbbr')}</span>
                        <span className="text-violet-700 dark:text-violet-300">{m.equipmentCount} equip.</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">{m.description}</div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        {t('b4b.appliedFemColon')} <strong>{formatNumberPt(m.totalAppliedQty)}</strong> {t('b4b.bulletStock')}{' '}
                        <strong>{formatNumberPt(m.stockQty)}</strong>
                      </div>
                    </div>
                  ))}
                </div>

                <PaginationBar
                  page={pages.MULTI_EQUIP}
                  totalItems={report.multiEquipmentParts.length}
                  onPageChange={(p) => setSectionPage('MULTI_EQUIP', p)}
                />
              </>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO H: CLASSIFICAÇÃO DAS PEÇAS (A–G)                           */}
      {/* ================================================================= */}
      {activeSection === 'CLASSIFICATIONS' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {report.classifications.map((c) => {
              const isSelected = focusedClassCode === c.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setFocusedClassCode(c.code)}
                  className={`rounded-xl border p-4 text-left transition ${
                    isSelected
                      ? 'border-slate-900 dark:border-white bg-slate-900 dark:bg-slate-800 text-white shadow-md'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-xs font-bold text-white"
                      style={{ backgroundColor: c.color }}
                    >
                      {c.code}
                    </span>
                    <span className="font-mono text-lg font-bold tabular-nums">
                      {formatNumberPt(c.pnCount)} PNs
                    </span>
                  </div>
                  <div className="mt-2 text-xs font-bold">{c.shortLabel}</div>
                  <p
                    className={`mt-1 text-[11px] leading-snug ${
                      isSelected ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {c.description}
                  </p>
                  <div className="mt-3 flex items-center justify-between border-t border-current/10 pt-2 font-mono text-xs tabular-nums">
                    <span>{t('b4a.stockColon')} {formatNumberPt(c.stockQty)}</span>
                    {canViewEur && <strong>{formatEurStrict(c.stockEur)}</strong>}
                  </div>
                </button>
              );
            })}
          </div>

          {focusedClassObj && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-xs font-bold text-white"
                    style={{ backgroundColor: focusedClassObj.color }}
                  >
                    {focusedClassObj.code}
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {t('b4b.class')} {focusedClassObj.code} — {focusedClassObj.shortLabel} ({formatNumberPt(focusedClassObj.pnCount)})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {focusedClassObj.description}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const headers = ['PN', 'Descricao', 'Categoria', 'Origem', 'Stock Atual', 'Qtd Pedida', 'Qtd Aplicada', 'Equipamentos'];
                    if (canViewEur) headers.push('Valor Stock EUR');
                    exportRowsToCsv(
                      `RENCO_Classe_${focusedClassObj.code}`,
                      headers,
                      focusedClassObj.parts.map((p) => {
                        const row: Array<string | number> = [
                          p.partNumber || '—',
                          p.description,
                          p.category,
                          p.origins.join(', '),
                          p.stockQty,
                          p.totalRequestedQty,
                          p.totalAppliedQty,
                          p.appliedEquipments.map((e) => `${e.label}(${e.qty})`).join(' | '),
                        ];
                        if (canViewEur) row.push(p.stockEur);
                        return row;
                      })
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 print:hidden"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('b4b.exportCsvClass')} {focusedClassObj.code}
                </button>
              </div>

              {focusedClassObj.parts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-sm text-slate-500">
                  {t('b4b.noPartsInClass')}</div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 text-left">{t('b4b.pnDescShort')}</th>
                          <th className="px-3 py-2 text-left">{t('rdaTracking.origin')}</th>
                          <th className="px-3 py-2 text-right">{t('bottomNav.stock')}</th>
                          <th className="px-3 py-2 text-right">{t('b4b.requestedRda')}</th>
                          <th className="px-3 py-2 text-right">{t('b4b.appliedFem')}</th>
                          {canViewEur && <th className="px-3 py-2 text-right">{t('b4b.stockEur')}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {slicePage(focusedClassObj.parts, 'CLASSIFICATIONS').map((p) => (
                          <tr key={p.partKey} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2">
                              <div className="font-mono font-bold text-slate-900 dark:text-white">
                                {p.partNumber || t('b4b.noPnAbbr')}
                              </div>
                              <div className="max-w-md truncate text-[11px] text-slate-500">{p.description}</div>
                            </td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                              {p.origins.join(', ')}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                              {formatNumberPt(p.stockQty)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {formatNumberPt(p.totalRequestedQty)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                              {formatNumberPt(p.totalAppliedQty)}
                            </td>
                            {canViewEur && (
                              <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold">
                                {p.stockEur > 0 ? formatEurStrict(p.stockEur) : '—'}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar
                    page={pages.CLASSIFICATIONS}
                    totalItems={focusedClassObj.parts.length}
                    onPageChange={(p) => setSectionPage('CLASSIFICATIONS', p)}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SECÇÃO I: QUALIDADE DOS DADOS (DESTAQUE VERMELHO)                 */}
      {/* ================================================================= */}
      {activeSection === 'DATA_QUALITY' && (
        <div className="space-y-4">
          {/* Resumo clicável por categoria de problema */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {(
              [
                ['RDA_NO_FLEET_ASSET', 'RDAs s/ Fleet/Asset', report.dataQuality.counts.rdasWithoutFleetOrAsset],
                ['RDA_RENTAL_FLEET', 'RDAs c/ "RENTAL"', report.dataQuality.counts.rdasWithRentalFleet],
                ['EQUIPMENT_NOT_FOUND', 'Equip. não na base', report.dataQuality.counts.equipmentNotFoundInBase],
                ['APPROXIMATE_MATCH', 'Assoc. aproximadas', report.dataQuality.counts.approximateMatches],
                ['SAIDA_NO_EQUIPMENT', 'Saídas s/ equip.', report.dataQuality.counts.saidasWithoutEquipment],
                ['UNMATCHED_PN', 'PNs fora do Stock', report.dataQuality.counts.unmatchedPartNumbers],
                ['INVALID_DATE', 'Datas inválidas', report.dataQuality.counts.invalidDates],
              ] as Array<[DataQualityIssue['category'], string, number]>
            ).map(([cat, label, count]) => {
              const active = dqCategoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setDqCategoryFilter(active ? 'ALL' : cat)}
                  className={`rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-red-600 bg-red-600 text-white'
                      : count > 0
                      ? 'border-red-200 dark:border-red-900/70 bg-red-50/60 dark:bg-red-950/20 text-red-900 dark:text-red-200 hover:border-red-400'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <div className="font-mono text-xl font-bold tabular-nums">{formatNumberPt(count)}</div>
                  <div className="mt-1 text-[11px] font-semibold leading-tight">{label}</div>
                </button>
              );
            })}
          </div>

          <div className="rounded-2xl border border-red-200/80 dark:border-red-900/70 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-red-800 dark:text-red-200">
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  {t('b4b.secIDataQuality')}{formatNumberPt(filteredDqIssues.length)})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {dqCategoryFilter === 'ALL'
                    ? t('b4b.showingAllInconsistencies')
                    : `Filtrado por: ${dqCategoryFilter}`}
                </p>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                {dqCategoryFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setDqCategoryFilter('ALL')}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    {t('b4b.viewAllMasc')}</button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    exportRowsToCsv(
                      'RENCO_Qualidade_Dados',
                      ['Categoria', 'Fonte', 'Referencia', 'Data', 'PN', 'Descricao', 'Valor Encontrado', 'Detalhe', 'Armazem'],
                      filteredDqIssues.map((q) => [
                        q.category,
                        q.source,
                        q.reference,
                        q.date,
                        q.partNumber,
                        q.description,
                        q.rawValue,
                        q.detail,
                        q.warehouse,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-2.5 py-1.5 text-xs font-semibold text-red-800 dark:text-red-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  CSV
                </button>
              </div>
            </div>

            {filteredDqIssues.length === 0 ? (
              <div className="rounded-xl border border-dashed border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 p-8 text-center text-sm text-emerald-700 dark:text-emerald-300">
                {t('b4b.noDataQualityAlerts')}</div>
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto">
                  <table className="min-w-full divide-y divide-red-100 dark:divide-red-950 text-xs">
                    <thead className="bg-red-50/80 dark:bg-red-950/40 text-[11px] font-semibold uppercase tracking-wide text-red-900 dark:text-red-200">
                      <tr>
                        <th className="px-3 py-2 text-left">{t('b4b.sourceType')}</th>
                        <th className="px-3 py-2 text-left">{t('b4b.refDate')}</th>
                        <th className="px-3 py-2 text-left">{t('b4b.partPnDescShort')}</th>
                        <th className="px-3 py-2 text-left">{t('b4b.foundValue')}</th>
                        <th className="px-3 py-2 text-left">{t('b4b.diagnostic')}</th>
                        <th className="px-3 py-2 text-left">{t('ops.warehouse')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {slicePage(filteredDqIssues, 'DATA_QUALITY').map((q) => (
                        <tr key={q.id} className="hover:bg-red-50/40 dark:hover:bg-red-950/20">
                          <td className="px-3 py-2">
                            <span className="rounded bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 text-[10px] font-bold text-red-800 dark:text-red-200">
                              {q.source}
                            </span>
                            <div className="mt-0.5 text-[10px] text-slate-500">{q.category}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono font-semibold text-slate-900 dark:text-white">
                              {q.reference}
                            </div>
                            <div className="text-[11px] text-slate-500">{q.date}</div>
                          </td>
                          <td className="px-3 py-2 max-w-[220px]">
                            <div className="font-mono font-semibold">{q.partNumber || '—'}</div>
                            <div className="truncate text-[11px] text-slate-500">{q.description}</div>
                          </td>
                          <td className="px-3 py-2 font-mono text-red-700 dark:text-red-300">
                            {q.rawValue || '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{q.detail}</td>
                          <td className="px-3 py-2 text-slate-500">{q.warehouse}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-2 md:hidden">
                  {slicePage(filteredDqIssues, 'DATA_QUALITY').map((q) => (
                    <div
                      key={q.id}
                      className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 p-3 text-xs"
                    >
                      <div className="flex justify-between font-bold">
                        <span className="text-red-800 dark:text-red-200">
                          {q.source} • {q.reference}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">{q.date}</span>
                      </div>
                      <div className="mt-1 font-medium text-slate-800 dark:text-slate-200">{q.detail}</div>
                      <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                        PN: {q.partNumber || '—'} {t('b4b.bulletValue')} {q.rawValue || '—'}
                      </div>
                    </div>
                  ))}
                </div>

                <PaginationBar
                  page={pages.DATA_QUALITY}
                  totalItems={filteredDqIssues.length}
                  onPageChange={(p) => setSectionPage('DATA_QUALITY', p)}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
