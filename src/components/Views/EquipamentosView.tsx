import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Truck,
  Search,
  Upload,
  History,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Calendar,
  Building2,
  MapPin,
  FileSpreadsheet,
  Info,
  Wrench,
  Clock,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Download,
  Cog,
  Package,
  Eye,
  X,
  FileWarning,
  Printer,
} from 'lucide-react';
import {
  EquipamentoRecord,
  EquipamentosMasterMeta,
  RequisitanteRecord,
  SaidaRecord,
  UserRole,
} from '../../types';
import { DamageReportModal } from '../DamageReportModal';
import { DamageReportLanguage } from '../../utils/damageReportPdf';
import {
  evaluateExpiryDate,
  getEquipmentKey,
} from '../../utils/equipmentImport';
import {
  buildEquipamentoSearchIndex,
  normalizeSearchCode,
  searchEquipamentosSmart,
} from '../../utils/smartSearch';
import { parseDateFlexible } from '../../utils/rdaUtils';
import { parseNumericQty } from '../../utils/stockUtils';
import { getActiveLocale } from '../../i18n/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

interface EquipamentosViewProps {
  equipamentos: EquipamentoRecord[];
  equipamentosMeta?: EquipamentosMasterMeta | null;
  saidas?: SaidaRecord[];
  requisitantes?: RequisitanteRecord[];
  activeWarehouseContext?: string;
  currentUserName?: string;
  userRole: UserRole;
  onOpenImportModal?: (mode: 'upload' | 'restore', preselectedFile?: File) => void;
}

interface EquipmentSaidaStats {
  records: SaidaRecord[];
  count: number;
  totalQty: number;
  totalEur: number;
  lastSaida: SaidaRecord | null;
}

type PageSizeOption = 50 | 100 | 250 | 'ALL';

const cleanDisplay = (val: unknown): string => {
  if (val === undefined || val === null) return '';
  return String(val).trim();
};

const formatDateShort = (raw: unknown): string => {
  const s = cleanDisplay(raw);
  return s || '—';
};

export const EquipamentosView: React.FC<EquipamentosViewProps> = ({
  equipamentos = [],
  equipamentosMeta,
  saidas = [],
  requisitantes = [],
  activeWarehouseContext,
  currentUserName,
  userRole,
  onOpenImportModal,
}) => {
  const { t } = useLanguage();
  const isAdmin = userRole === 'ADMIN';

  const [searchTerm, setSearchTerm] = useState('');
  const [filterProject, setFilterProject] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterCompany, setFilterCompany] = useState<string>('ALL');
  const [filterSituation, setFilterSituation] = useState<string>('ALL');
  const [filterExpiry, setFilterExpiry] = useState<'ALL' | 'URGENT_15' | 'SOON_45'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<PageSizeOption>(100);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [selectedEquipment, setSelectedEquipment] = useState<EquipamentoRecord | null>(null);
  const [damageReportOpen, setDamageReportOpen] = useState(false);
  const [damageReportLang, setDamageReportLang] = useState<DamageReportLanguage>('pt');
  const [damageReportEquipment, setDamageReportEquipment] = useState<EquipamentoRecord | null>(null);

  const openDamageReport = (lang: DamageReportLanguage, eq: EquipamentoRecord | null = null) => {
    setDamageReportLang(lang);
    setDamageReportEquipment(eq);
    setDamageReportOpen(true);
  };

  // Índice de pesquisa único O(1) para correspondência exata de Fleet / Asset / Matrícula / Série
  const equipSearchIndex = useMemo(
    () => buildEquipamentoSearchIndex(equipamentos || []),
    [equipamentos]
  );

  // Pré-indexação das saídas por chave única / Asset / Plate / Fleet (sem misturar COM1 e COM10 nem RENTAL)
  const saidasByEquipmentKey = useMemo(() => {
    const result = new Map<string, EquipmentSaidaStats>();
    if (!Array.isArray(saidas) || saidas.length === 0 || !Array.isArray(equipamentos) || equipamentos.length === 0) {
      return result;
    }

    const byKey = new Map<string, string>();
    const byAsset = new Map<string, string>();
    const byPlate = new Map<string, string>();
    const byFleet = new Map<string, string>();

    for (const eq of equipamentos) {
      const k = getEquipmentKey(eq);
      if (!k) continue;
      const keyNorm = normalizeSearchCode(eq.equipmentKey || k);
      const assetNorm = normalizeSearchCode(eq['Asset Nº']);
      const plateNorm = normalizeSearchCode(eq['Plate-Nº']);
      const fleetNormRaw = normalizeSearchCode(eq['Fleet Nº']);
      const fleetNorm = fleetNormRaw && fleetNormRaw !== 'RENTAL' ? fleetNormRaw : '';

      if (keyNorm && !byKey.has(keyNorm)) byKey.set(keyNorm, k);
      if (assetNorm && !byAsset.has(assetNorm)) byAsset.set(assetNorm, k);
      if (plateNorm && !byPlate.has(plateNorm)) byPlate.set(plateNorm, k);
      if (fleetNorm && !byFleet.has(fleetNorm)) byFleet.set(fleetNorm, k);
    }

    const grouped = new Map<string, SaidaRecord[]>();
    for (const s of saidas) {
      if (!s) continue;
      const sKey = normalizeSearchCode((s as any).equipmentKey);
      const sAsset = normalizeSearchCode(s['ASSET Nº']);
      const sPlate = normalizeSearchCode(s['PLATE Nº']);
      const sFleetRaw = normalizeSearchCode(s['FLEET Nº']);
      const sFleet = sFleetRaw && sFleetRaw !== 'RENTAL' ? sFleetRaw : '';

      let matchedEqKey: string | undefined;
      if (sKey && byKey.has(sKey)) matchedEqKey = byKey.get(sKey);
      else if (sAsset && byAsset.has(sAsset)) matchedEqKey = byAsset.get(sAsset);
      else if (sPlate && byPlate.has(sPlate)) matchedEqKey = byPlate.get(sPlate);
      else if (sFleet && byFleet.has(sFleet)) matchedEqKey = byFleet.get(sFleet);

      if (!matchedEqKey) continue;
      const list = grouped.get(matchedEqKey);
      if (list) list.push(s);
      else grouped.set(matchedEqKey, [s]);
    }

    grouped.forEach((records, k) => {
      records.sort((a, b) => {
        const da = parseDateFlexible(a['DATE'])?.getTime() || 0;
        const db = parseDateFlexible(b['DATE'])?.getTime() || 0;
        if (db !== da) return db - da;
        return (Number(b._rowNumber) || 0) - (Number(a._rowNumber) || 0);
      });

      let totalQty = 0;
      let totalEur = 0;
      for (const r of records) {
        totalQty += parseNumericQty(r['QTD']);
        totalEur += Number(r['TOTAL PRICE EUR']) || 0;
      }

      result.set(k, {
        records,
        count: records.length,
        totalQty,
        totalEur,
        lastSaida: records[0] || null,
      });
    });

    return result;
  }, [equipamentos, saidas]);

  const enrichedList = useMemo(() => {
    const now = new Date();
    return (equipamentos || []).map((eq) => {
      const key = getEquipmentKey(eq);
      const thirdPart = evaluateExpiryDate(eq['THIRD PART INSPECTION EXPIRED'], now);
      const ccsJv = evaluateExpiryDate(eq['CCS-JV INSPECTION EXPIRED'], now);
      const insurance = evaluateExpiryDate(eq['INSURANCE EXPIRED'], now);

      const statuses = [thirdPart.status, ccsJv.status, insurance.status];
      const hasExpired = statuses.includes('EXPIRED');
      const hasUrgent15 = hasExpired || statuses.includes('URGENT_15');
      const hasSoon45 = hasUrgent15 || statuses.includes('SOON_45');

      const saidaStats = saidasByEquipmentKey.get(key) || {
        records: [],
        count: 0,
        totalQty: 0,
        totalEur: 0,
        lastSaida: null,
      };

      return {
        eq,
        key,
        thirdPart,
        ccsJv,
        insurance,
        hasExpired,
        hasUrgent15,
        hasSoon45,
        saidaStats,
      };
    });
  }, [equipamentos, saidasByEquipmentKey]);

  const enrichedByEqRef = useMemo(() => {
    const map = new Map<EquipamentoRecord, (typeof enrichedList)[number]>();
    for (const item of enrichedList) {
      map.set(item.eq, item);
    }
    return map;
  }, [enrichedList]);

  // Opções únicas para os filtros
  const filterOptions = useMemo(() => {
    const projects = new Set<string>();
    const types = new Set<string>();
    const companies = new Set<string>();
    const situations = new Set<string>();

    for (const item of enrichedList) {
      const p = String(item.eq.PROJECT || '').trim();
      const t = String(item.eq['TYPE EQUIPMENT'] || item.eq['Type Discription'] || '').trim();
      const c = String(item.eq.COMPANY || '').trim();
      const s = String(item.eq['ACTUAL SITUATION'] || item.eq.Condition || '').trim();
      if (p) projects.add(p);
      if (t) types.add(t);
      if (c) companies.add(c);
      if (s) situations.add(s);
    }

    return {
      projects: Array.from(projects).sort(),
      types: Array.from(types).sort(),
      companies: Array.from(companies).sort(),
      situations: Array.from(situations).sort(),
    };
  }, [enrichedList]);

  // KPIs & Alertas globais
  const stats = useMemo(() => {
    const total = enrichedList.length;
    let emUso = 0;
    let avariados = 0;
    let demobDismissal = 0;
    let alugados = 0;

    let expiredCount = 0;
    let urgent15Count = 0;
    let soon45Count = 0;

    let missingFleet = 0;
    let missingType = 0;
    let missingSerial = 0;
    let missingProject = 0;
    let textDates = 0;

    for (const item of enrichedList) {
      const eq = item.eq;
      const sit = String(eq['ACTUAL SITUATION'] || eq.Condition || '').toUpperCase();
      const fleet = String(eq['Fleet Nº'] || '').trim().toUpperCase();
      const comp = String(eq.COMPANY || '').trim().toUpperCase();
      const typeVal = String(eq['TYPE EQUIPMENT'] || '').trim();

      if (fleet === 'RENTAL' || comp.includes('RENTAL')) {
        alugados++;
      }

      if (sit.includes('DEMOB') || sit.includes('DISMISSAL')) {
        demobDismissal++;
      } else if (
        sit.includes('BRAKE DOWN') ||
        sit.includes('BREAK DOWN') ||
        sit.includes('BREAKDOWN') ||
        sit.includes('AVARIAD') ||
        sit.includes('DAMAGED')
      ) {
        avariados++;
      } else if (
        sit.includes('USE') ||
        sit.includes('OPER') ||
        sit.includes('WORK') ||
        sit.includes('ACTIVE') ||
        sit === ''
      ) {
        if (!sit.includes('NO OPERATION') && !sit.includes('STOP')) {
          emUso++;
        }
      }

      if (item.hasExpired) expiredCount++;
      if (item.hasUrgent15) urgent15Count++;
      if (item.hasSoon45) soon45Count++;

      if (!fleet || fleet === '—') missingFleet++;
      if (!typeVal) missingType++;
      if (!String(eq['Serial-Nº'] || '').trim()) missingSerial++;
      if (!String(eq.PROJECT || '').trim()) missingProject++;

      if (
        (item.thirdPart.rawValue && !item.thirdPart.parsedDate) ||
        (item.ccsJv.rawValue && !item.ccsJv.parsedDate) ||
        (item.insurance.rawValue && !item.insurance.parsedDate)
      ) {
        textDates++;
      }
    }

    return {
      total,
      emUso,
      avariados,
      demobDismissal,
      alugados,
      expiredCount,
      urgent15Count,
      soon45Count,
      missingFleet,
      missingType,
      missingSerial,
      missingProject,
      textDates,
    };
  }, [enrichedList]);

  // Filtragem combinada com prioridade exata do motor smartSearch + fallback para motor/CC/Item
  const filteredItems = useMemo(() => {
    let base: typeof enrichedList;
    const rawQuery = searchTerm.trim();

    if (rawQuery) {
      const smartRes = searchEquipamentosSmart(equipSearchIndex, rawQuery, {
        limit: enrichedList.length || 5000,
      });
      const ordered: typeof enrichedList = [];
      const seen = new Set<EquipamentoRecord>();

      for (const hit of smartRes.displayResults) {
        const found = enrichedByEqRef.get(hit.item);
        if (found && !seen.has(hit.item)) {
          seen.add(hit.item);
          ordered.push(found);
        }
      }

      // Correspondência complementar em campos técnicos extras (Motor, CC, Item, QR Code)
      const qLower = rawQuery.toLowerCase();
      const qNorm = normalizeSearchCode(rawQuery);
      for (const entry of enrichedList) {
        if (seen.has(entry.eq)) continue;
        const eq = entry.eq;
        const extraFields = [
          eq.ITEM,
          eq.LOCATION,
          eq['ENGINE BRAND'],
          eq['ENGINE MODEL'],
          eq['ENGINE SERIAL NUMBER'],
          eq.NºMotor,
          eq['QR CODE'],
          eq['PIVOT STATUS'],
        ];
        const hitExtra = extraFields.some((val) => {
          const s = cleanDisplay(val);
          if (!s) return false;
          if (s.toLowerCase().includes(qLower)) return true;
          return qNorm ? normalizeSearchCode(s).includes(qNorm) : false;
        });
        if (hitExtra) {
          seen.add(entry.eq);
          ordered.push(entry);
        }
      }

      base = ordered;
    } else {
      base = enrichedList;
    }

    if (filterProject !== 'ALL') {
      base = base.filter((i) => String(i.eq.PROJECT || '').trim() === filterProject);
    }
    if (filterType !== 'ALL') {
      base = base.filter(
        (i) => String(i.eq['TYPE EQUIPMENT'] || i.eq['Type Discription'] || '').trim() === filterType
      );
    }
    if (filterCompany !== 'ALL') {
      base = base.filter((i) => String(i.eq.COMPANY || '').trim() === filterCompany);
    }
    if (filterSituation !== 'ALL') {
      base = base.filter(
        (i) => String(i.eq['ACTUAL SITUATION'] || i.eq.Condition || '').trim() === filterSituation
      );
    }
    if (filterExpiry === 'URGENT_15') {
      base = base.filter((i) => i.hasUrgent15);
    } else if (filterExpiry === 'SOON_45') {
      base = base.filter((i) => i.hasSoon45);
    }

    return base;
  }, [
    enrichedList,
    enrichedByEqRef,
    equipSearchIndex,
    searchTerm,
    filterProject,
    filterType,
    filterCompany,
    filterSituation,
    filterExpiry,
  ]);

  const effectiveLimit = pageSize === 'ALL' ? Math.max(1, filteredItems.length) : pageSize;
  const totalPages = pageSize === 'ALL' ? 1 : Math.max(1, Math.ceil(filteredItems.length / effectiveLimit));
  const safePage = Math.min(page, totalPages);
  const pageItems =
    pageSize === 'ALL'
      ? filteredItems
      : filteredItems.slice((safePage - 1) * effectiveLimit, safePage * effectiveLimit);

  const resetFilters = () => {
    setSearchTerm('');
    setFilterProject('ALL');
    setFilterType('ALL');
    setFilterCompany('ALL');
    setFilterSituation('ALL');
    setFilterExpiry('ALL');
    setPage(1);
  };

  const toggleExpandRow = (key: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleExportExcel = () => {
    const rows = filteredItems.map(({ eq, saidaStats }) => ({
      ITEM: eq.ITEM ?? '',
      COMPANY: eq.COMPANY ?? '',
      PROJECT: eq.PROJECT ?? '',
      'LOCATION (C.C.)': eq.LOCATION ?? '',
      'FLEET Nº': eq['Fleet Nº'] ?? '',
      'ASSET Nº': eq['Asset Nº'] ?? '',
      'SERIAL Nº': eq['Serial-Nº'] ?? '',
      'PLATE Nº': eq['Plate-Nº'] ?? '',
      'TYPE EQUIPMENT': eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '',
      BRAND: eq.Brand ?? '',
      MODEL: eq.Model ?? '',
      'MANUFACTURE YEAR': eq['MANUFACTURE YEAR'] ?? eq.Year ?? '',
      CAPACITY: eq.CAPACITY ?? '',
      'ENGINE BRAND': eq['ENGINE BRAND'] ?? '',
      'ENGINE MODEL': eq['ENGINE MODEL'] ?? '',
      'ENGINE SERIAL NUMBER': eq['ENGINE SERIAL NUMBER'] ?? eq.NºMotor ?? '',
      'ACTUAL SITUATION': eq['ACTUAL SITUATION'] ?? eq.Condition ?? '',
      'EQUIP. CONDITION': eq['EQUIP. CONDITION'] ?? '',
      'MOB DATE': eq['MOB DATE'] ?? '',
      'DEMOB DATE': eq['DEMOB DATE'] ?? '',
      DISMISSAL: eq.DISMISSAL ?? '',
      '3RD PART INSPECTION': eq['THIRD PART INSPECTION'] ?? '',
      '3RD PART EXPIRED': eq['THIRD PART INSPECTION EXPIRED'] ?? '',
      'CCS-JV INSPECTION': eq['CCS-JV INSPECTION'] ?? '',
      'CCS-JV EXPIRED': eq['CCS-JV INSPECTION EXPIRED'] ?? '',
      'INSURANCE DATE': eq['INSURANCE DATE'] ?? '',
      'INSURANCE EXPIRED': eq['INSURANCE EXPIRED'] ?? '',
      'QR CODE': eq['QR CODE'] ?? '',
      'PIVOT STATUS': eq['PIVOT STATUS'] ?? '',
      'SAÍDAS REGISTADAS': saidaStats.count,
      'ÚLTIMA SAÍDA': saidaStats.lastSaida
        ? `${saidaStats.lastSaida['DATE'] || ''} (${saidaStats.lastSaida['DESCRIPTION / SHORT TEXT'] || ''})`
        : '',
      'CONSUMO TOTAL EUR': Number(saidaStats.totalEur.toFixed(2)),
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Equipamentos Detalhados');
    const dateTag = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `RENCO_Lista_Equipamentos_${dateTag}.xlsx`);
  };

  const renderExpiryRow = (
    label: string,
    issuedRaw: unknown,
    evalRes: ReturnType<typeof evaluateExpiryDate>
  ) => {
    const issued = cleanDisplay(issuedRaw);
    const hasExpiredValue = Boolean(evalRes.rawValue);
    if (!issued && !hasExpiredValue) return null;

    let badgeClass =
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    let statusText = evalRes.rawValue || 'Válido';

    if (evalRes.status === 'NONE') {
      badgeClass =
        'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
      statusText = evalRes.rawValue || issued;
    } else if (evalRes.status === 'EXPIRED') {
      badgeClass =
        'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 font-bold';
      statusText = `Expirado (${evalRes.rawValue})`;
    } else if (evalRes.status === 'URGENT_15') {
      badgeClass =
        'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 font-bold';
      statusText = `${evalRes.daysRemaining}d (${evalRes.rawValue})`;
    } else if (evalRes.status === 'SOON_45') {
      badgeClass =
        'bg-yellow-50 dark:bg-yellow-950/40 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-800 font-semibold';
      statusText = `${evalRes.daysRemaining}d (${evalRes.rawValue})`;
    }

    return (
      <div className="flex items-center justify-between gap-2 text-[10px]">
        <span className="text-slate-500 dark:text-slate-400 shrink-0">
          {label}
          {issued && hasExpiredValue ? ` (${issued})` : ''}:
        </span>
        <span className={`px-1.5 py-0.5 rounded border tabular-nums truncate ${badgeClass}`}>
          {statusText}
        </span>
      </div>
    );
  };

  const selectedEnriched = selectedEquipment ? enrichedByEqRef.get(selectedEquipment) : undefined;

  return (
    <div className="space-y-4">
      {/* Cabeçalho da Vista */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-600/10 text-cyan-600 dark:text-cyan-400 flex items-center justify-center border border-cyan-500/20 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
              <span>{t('b4b.detailedEquipList')}</span>
              <span className="text-xs font-mono tabular-nums text-cyan-700 dark:text-cyan-300">
                · {equipamentos.length} {t('reports.records')}</span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('b4b.dossierSubtitle')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openDamageReport('pt', null)}
            className="px-3.5 py-2 rounded-xl bg-[#EB5A0C] hover:bg-[#d64e08] text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title={t('b4b.openDamageReportPt')}
          >
            <FileWarning className="w-3.5 h-3.5" />
            <span>{t('b4b.damageReportPt')}</span>
          </button>

          <button
            type="button"
            onClick={() => openDamageReport('en', null)}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            title="Open and print Tool / Part Damage Report (English)"
          >
            <Printer className="w-3.5 h-3.5 text-orange-400" />
            <span>{t('b4b.damageReportEn')}</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredItems.length === 0}
            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t('b4b.exportExcelOpen')}{filteredItems.length})</span>
          </button>
        </div>
      </div>

      {/* Secção "Base de Equipamentos" (EXCLUSIVO ADMIN) */}
      {isAdmin && (
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-blue-200 dark:border-blue-800/80 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-blue-600 text-white shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm font-black text-slate-900 dark:text-white tracking-wide">
                    {t('b4b.equipMasterFileTitle')}</h2>
                  <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    {t('b4b.dotAdminOnly')}</span>
                </div>
                {equipamentosMeta ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold">{t('b4a.numEquipment')}</span>
                      <strong className="text-slate-900 dark:text-white tabular-nums">{equipamentosMeta.count}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold">{t('b4a.file')}</span>
                      <strong className="text-slate-900 dark:text-white truncate block max-w-[180px]" title={equipamentosMeta.fileName}>
                        {equipamentosMeta.fileName}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold">{t('b4a.fileDate')}</span>
                      <strong className="text-slate-900 dark:text-white tabular-nums">{equipamentosMeta.fileDate || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold">{t('b4b.importDate')}</span>
                      <strong className="text-slate-900 dark:text-white tabular-nums">
                        {equipamentosMeta.importedAt
                          ? new Date(equipamentosMeta.importedAt).toLocaleString(getActiveLocale())
                          : '—'}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] font-bold">{t('b4a.importedBy')}</span>
                      <strong className="text-slate-900 dark:text-white">{equipamentosMeta.importedBy || '—'}</strong>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t('b4b.noMasterImportedPrefix')} <strong>.xlsx</strong>, <strong>.xls</strong> ou <strong>.csv</strong> {t('b4b.toReplaceCurrentDb')}</p>
                )}
              </div>
            </div>

            {onOpenImportModal && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenImportModal('restore')}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <History className="w-3.5 h-3.5 text-amber-600" />
                  <span>{t('b4a.restorePrevVersion')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenImportModal('upload')}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('b4a.replaceEquipDbBtn')}</span>
                </button>
              </div>
            )}
          </div>

          {onOpenImportModal && (
            <label
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const f = e.dataTransfer.files?.[0];
                if (f) onOpenImportModal('upload', f);
              }}
              className="flex flex-col sm:flex-row items-center justify-between gap-2 p-2.5 rounded-xl border-2 border-dashed border-blue-300/80 dark:border-blue-800/80 hover:border-blue-500 bg-white dark:bg-slate-900/60 cursor-pointer transition text-xs text-slate-600 dark:text-slate-300"
            >
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-blue-600 shrink-0" />
                <span>
                  {t('b4b.dragMasterFileOpen')}<strong>{t('b4a.excelFormats')}</strong>{t('b4b.orClickChoosePreview')}</span>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-blue-600/10 text-blue-700 dark:text-blue-300 font-bold text-[11px] shrink-0">
                {t('b4a.chooseFile')}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onOpenImportModal('upload', f);
                  e.currentTarget.value = '';
                }}
              />
            </label>
          )}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
            <span>Total</span>
            <Truck className="w-4 h-4 text-cyan-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-slate-900 dark:text-white">
            {stats.total.toLocaleString(getActiveLocale())}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {stats.alugados} {t('b4b.rentedRental')}</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/60 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-400 uppercase">
            <span>{t('b4b.inUse')}</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-emerald-700 dark:text-emerald-400">
            {stats.emUso.toLocaleString(getActiveLocale())}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t('b4b.operationalPlural')}</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/60 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-rose-700 dark:text-rose-400 uppercase">
            <span>{t('b4b.brokenDownPlural')}</span>
            <Wrench className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-rose-600 dark:text-rose-400">
            {stats.avariados.toLocaleString(getActiveLocale())}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{t('b4b.breakdownMaint')}</div>
        </div>

        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase">
            <span>{t('b4b.availablePlural')}</span>
            <Package className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black font-mono text-slate-900 dark:text-white">
            {Math.max(0, stats.total - stats.emUso - stats.avariados - stats.demobDismissal).toLocaleString(getActiveLocale())}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {stats.demobDismissal} demob / dismissal
          </div>
        </div>
      </div>

      {/* Painel de Alertas de Inspeções & Seguros (15 e 45 dias) + Qualidade de Dados */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{t('b4b.expiryAlertsTitle')}</span>
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setFilterExpiry(filterExpiry === 'URGENT_15' ? 'ALL' : 'URGENT_15');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer flex items-center gap-1.5 tabular-nums whitespace-nowrap shrink-0 ${
                filterExpiry === 'URGENT_15'
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{t('b4b.expiredOr15d')} {stats.urgent15Count} ({stats.expiredCount} exp.)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFilterExpiry(filterExpiry === 'SOON_45' ? 'ALL' : 'SOON_45');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer flex items-center gap-1.5 tabular-nums whitespace-nowrap shrink-0 ${
                filterExpiry === 'SOON_45'
                  ? 'bg-amber-600 text-white border-amber-600'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>{t('b4b.expiresIn45dColon')} {stats.soon45Count}</span>
            </button>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
          <h3 className="text-xs font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
            <Info className="w-4 h-4 text-blue-500 shrink-0" />
            <span>{t('b4b.fleetDataQuality')}</span>
          </h3>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
            <span>
              {t('b4b.noFleetNoColon')} <strong className="text-slate-900 dark:text-white">{stats.missingFleet}</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {t('b4b.noSerialNoColon')} <strong className="text-slate-900 dark:text-white">{stats.missingSerial}</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {t('b4b.noEquipTypeColon')} <strong className="text-slate-900 dark:text-white">{stats.missingType}</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {t('b4b.noProjectColon')} <strong className="text-slate-900 dark:text-white">{stats.missingProject}</strong>
            </span>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {t('b4b.textDatesColon')} <strong className="text-slate-900 dark:text-white">{stats.textDates}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              placeholder={t('b4b.equipSearchFullPh')}
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-cyan-500 text-slate-900 dark:text-white"
            />
          </div>

          <select
            value={filterProject}
            onChange={(e) => {
              setFilterProject(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-semibold text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">{t('b4b.projectAll')}</option>
            {filterOptions.projects.map((p) => (
              <option key={p} value={p}>
                {t('b4a.projectColon')} {p}
              </option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => {
              setFilterType(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-semibold text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">{t('b4b.typeAll')}</option>
            {filterOptions.types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={filterCompany}
            onChange={(e) => {
              setFilterCompany(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-semibold text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">{t('b4b.companyAll')}</option>
            {filterOptions.companies.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={filterSituation}
            onChange={(e) => {
              setFilterSituation(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-semibold text-slate-800 dark:text-slate-200"
          >
            <option value="ALL">{t('b4b.situationAll')}</option>
            {filterOptions.situations.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="tabular-nums">
              {t('common.showing')} <strong className="text-slate-800 dark:text-slate-200">{pageItems.length}</strong> {t('common.of')}{' '}
              <strong className="text-slate-800 dark:text-slate-200">{filteredItems.length}</strong> filtrados
              {filteredItems.length !== equipamentos.length && ` (${equipamentos.length} total)`}
            </span>
            {(searchTerm ||
              filterProject !== 'ALL' ||
              filterType !== 'ALL' ||
              filterCompany !== 'ALL' ||
              filterSituation !== 'ALL' ||
              filterExpiry !== 'ALL') && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
              >
                {t('b4a.clearFilters')}</button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-slate-400 font-semibold">{t('b4b.showColon')}</span>
            {([50, 100, 250, 'ALL'] as PageSizeOption[]).map((opt) => (
              <button
                key={String(opt)}
                type="button"
                onClick={() => {
                  setPageSize(opt);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  pageSize === opt
                    ? 'bg-cyan-600 text-white border-cyan-600'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {opt === 'ALL' ? `Todos (${filteredItems.length})` : opt}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tabela Completa e Detalhada de Equipamentos (Read-Only) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/60 text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="p-3 whitespace-nowrap">{t('b4b.itemFleetPlate')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.assetSerialQr')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.equipTypeBrandModelCap')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.engineSpecTitle')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.projCcCompany')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.sitMobDemobDates')}</th>
                <th className="p-3 whitespace-nowrap">{t('b4b.inspectionsInsurance')}</th>
                <th className="p-3 whitespace-nowrap text-right">{t('b4b.consumptionActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500">
                    {t('b4b.noEquipCurrentFilters')}</td>
                </tr>
              ) : (
                pageItems.map((item) => {
                  const { eq, key, thirdPart, ccsJv, insurance, saidaStats } = item;
                  const sit = String(eq['ACTUAL SITUATION'] || eq.Condition || '—').trim();
                  const sitUpper = sit.toUpperCase();
                  const isBadSit =
                    sitUpper.includes('DISMISSAL') ||
                    sitUpper.includes('DEMOB') ||
                    sitUpper.includes('BRAKE DOWN') ||
                    sitUpper.includes('BREAK DOWN') ||
                    sitUpper.includes('AVARIAD');
                  const isExpanded = expandedKeys.has(key);

                  const yearVal = eq['MANUFACTURE YEAR'] || eq.Year;
                  const engineSerial = eq['ENGINE SERIAL NUMBER'] || eq.NºMotor;

                  return (
                    <React.Fragment key={key}>
                      <tr
                        onClick={() => setSelectedEquipment(eq)}
                        className="hover:bg-cyan-50/40 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        {/* 1. Item · Fleet · Matrícula */}
                        <td className="p-3 align-top space-y-0.5 min-w-[140px]">
                          <div className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
                            {eq['Fleet Nº'] || '—'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                            {eq.ITEM ? `Item #${eq.ITEM}` : t('b4b.itemDash')}
                            {eq['Plate-Nº'] ? ` · ${eq['Plate-Nº']}` : ''}
                          </div>
                        </td>

                        {/* 2. Asset · Nº Série · QR */}
                        <td className="p-3 align-top font-mono text-[11px] space-y-0.5 tabular-nums min-w-[165px]">
                          <div>
                            <span className="text-slate-400">Asset:</span>{' '}
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {eq['Asset Nº'] || '—'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400">{t('b4b.serialColon')}</span>{' '}
                            <span className="text-slate-700 dark:text-slate-300 break-all">
                              {eq['Serial-Nº'] || '—'}
                            </span>
                          </div>
                          {eq['QR CODE'] && (
                            <div className="text-[10px] text-slate-500">
                              QR: {eq['QR CODE']}
                            </div>
                          )}
                        </td>

                        {/* 3. Equipamento */}
                        <td className="p-3 align-top space-y-0.5 min-w-[200px]">
                          <div className="font-bold text-slate-900 dark:text-white">
                            {eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '—'}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                            {[eq.Brand, eq.Model, yearVal].filter(Boolean).join(' · ') || '—'}
                          </div>
                          {eq.CAPACITY && (
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              {t('b4b.capShort')} {eq.CAPACITY}
                            </div>
                          )}
                        </td>

                        {/* 4. Motorização */}
                        <td className="p-3 align-top space-y-0.5 min-w-[160px] text-[11px]">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                            <Cog className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>
                              {[eq['ENGINE BRAND'], eq['ENGINE MODEL']].filter(Boolean).join(' ') || '—'}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums break-all">
                            {t('b4b.engineSnColon')} {engineSerial || '—'}
                          </div>
                        </td>

                        {/* 5. Projeto · C.C. · Empresa */}
                        <td className="p-3 align-top space-y-0.5 min-w-[165px]">
                          <div className="font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1 flex-wrap">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{eq.PROJECT || '—'}</span>
                            {eq.LOCATION && (
                              <span className="text-[10px] font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                                · CC {eq.LOCATION}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">
                            {eq.COMPANY || '—'}
                          </div>
                          {eq['PIVOT STATUS'] && (
                            <div className="text-[10px] text-slate-400">
                              Pivot: {eq['PIVOT STATUS']}
                            </div>
                          )}
                        </td>

                        {/* 6. Situação & Datas Mob/Demob */}
                        <td className="p-3 align-top space-y-1 min-w-[175px]">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                              isBadSit
                                ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            }`}
                          >
                            {sit}
                          </span>
                          {eq['EQUIP. CONDITION'] && (
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {t('b4b.condShort')} {eq['EQUIP. CONDITION']}
                            </div>
                          )}
                          {(eq['MOB DATE'] || eq['DEMOB DATE'] || eq.DISMISSAL) && (
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums space-y-0.5 pt-0.5">
                              {eq['MOB DATE'] && <div>Mob: {eq['MOB DATE']}</div>}
                              {eq['DEMOB DATE'] && <div>Demob: {eq['DEMOB DATE']}</div>}
                              {eq.DISMISSAL && <div className="text-rose-600 dark:text-rose-400">Dismissal: {eq.DISMISSAL}</div>}
                            </div>
                          )}
                        </td>

                        {/* 7. Inspeções & Seguro */}
                        <td className="p-3 align-top min-w-[205px]">
                          <div className="flex flex-col gap-1">
                            {renderExpiryRow('3rd Part', eq['THIRD PART INSPECTION'], thirdPart)}
                            {renderExpiryRow('CCS-JV', eq['CCS-JV INSPECTION'], ccsJv)}
                            {renderExpiryRow('Seguro', eq['INSURANCE DATE'], insurance)}
                            {!thirdPart.rawValue &&
                              !ccsJv.rawValue &&
                              !insurance.rawValue &&
                              !eq['THIRD PART INSPECTION'] &&
                              !eq['CCS-JV INSPECTION'] &&
                              !eq['INSURANCE DATE'] && (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                          </div>
                        </td>

                        {/* 8. Consumo & Ações */}
                        <td className="p-3 align-top text-right min-w-[155px] space-y-1.5">
                          {saidaStats.count > 0 ? (
                            <div className="space-y-0.5">
                              <div className="text-[11px] font-bold text-slate-900 dark:text-white tabular-nums flex items-center justify-end gap-1">
                                <Package className="w-3 h-3 text-orange-500 shrink-0" />
                                <span>{saidaStats.count} {t('b4b.outboundLower')}{saidaStats.count > 1 ? 's' : ''}</span>
                                <span className="text-slate-400 font-normal">
                                  ({saidaStats.totalQty} {t('b4b.pcsClose')}</span>
                              </div>
                              {saidaStats.totalEur > 0 && (
                                <div className="text-[10px] font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  € {saidaStats.totalEur.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </div>
                              )}
                              {saidaStats.lastSaida && (
                                <div className="text-[10px] text-slate-500 truncate max-w-[150px] ml-auto" title={saidaStats.lastSaida['DESCRIPTION / SHORT TEXT']}>
                                  {t('b4b.lastShortColon')} {saidaStats.lastSaida['DATE'] || t('b4b.noDateAbbr')}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">{t('b4a.noOutbounds')}</div>
                          )}

                          <div className="flex items-center justify-end gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={(e) => toggleExpandRow(key, e)}
                              title={t('b4b.expandTechSummary')}
                              className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              <span>{isExpanded ? t('rdaTracking.hide') : t('common.details')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedEquipment(eq);
                              }}
                              title={t('b4b.openEquipDossier')}
                              className="px-2 py-1 rounded-lg bg-cyan-600/10 hover:bg-cyan-600/20 text-cyan-700 dark:text-cyan-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Ficha</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openDamageReport('pt', eq);
                              }}
                              title={t('b4b.issueDamageReportTooltip')}
                              className="px-2 py-1 rounded-lg bg-orange-600/10 hover:bg-orange-600/20 text-orange-700 dark:text-orange-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <FileWarning className="w-3 h-3" />
                              <span>Dano</span>
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Linha Expandida Inline com Todos os Campos + Últimas Saídas */}
                      {isExpanded && (
                        <tr className="bg-slate-50/80 dark:bg-slate-950/60">
                          <td colSpan={8} className="p-3.5 border-t border-slate-200/70 dark:border-slate-800/80">
                            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 text-[11px]">
                              <div className="space-y-1">
                                <div className="text-[10px] font-bold text-slate-400 uppercase">{t('b4b.fullId')}</div>
                                <div><span className="text-slate-500">{t('b4b.uniqueKeyColon')}</span> <strong className="font-mono text-slate-800 dark:text-slate-200">{key}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.itemColon')}</span> <strong className="tabular-nums">{formatDateShort(eq.ITEM)}</strong> · <span className="text-slate-500">Fleet:</span> <strong className="font-mono">{formatDateShort(eq['Fleet Nº'])}</strong></div>
                                <div><span className="text-slate-500">Asset:</span> <strong className="font-mono">{formatDateShort(eq['Asset Nº'])}</strong> · <span className="text-slate-500">{t('b4b.plateColon')}</span> <strong className="font-mono">{formatDateShort(eq['Plate-Nº'])}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.serialNumColon')}</span> <strong className="font-mono break-all">{formatDateShort(eq['Serial-Nº'])}</strong></div>
                                <div><span className="text-slate-500">QR Code:</span> <strong className="font-mono">{formatDateShort(eq['QR CODE'])}</strong></div>
                              </div>

                              <div className="space-y-1">
                                <div className="text-[10px] font-bold text-slate-400 uppercase">{t('b4b.specsAndEngine')}</div>
                                <div><span className="text-slate-500">{t('b4a.typeColon')}</span> <strong>{formatDateShort(eq['TYPE EQUIPMENT'] || eq['Type Discription'])}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.brandModelColon')}</span> <strong>{[eq.Brand, eq.Model].filter(Boolean).join(' · ') || '—'}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.mfgYearColon')}</span> <strong className="tabular-nums">{formatDateShort(yearVal)}</strong> · <span className="text-slate-500">{t('b4b.capacityColon')}</span> <strong>{formatDateShort(eq.CAPACITY)}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.engineColon')}</span> <strong>{[eq['ENGINE BRAND'], eq['ENGINE MODEL']].filter(Boolean).join(' ') || '—'}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.engineSerialColon')}</span> <strong className="font-mono break-all">{formatDateShort(engineSerial)}</strong></div>
                              </div>

                              <div className="space-y-1">
                                <div className="text-[10px] font-bold text-slate-400 uppercase">{t('b4b.opMobInspections')}</div>
                                <div><span className="text-slate-500">{t('b4b.companyColon')}</span> <strong>{formatDateShort(eq.COMPANY)}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.projectCcColon')}</span> <strong>{formatDateShort(eq.PROJECT)}</strong> {eq.LOCATION ? `(CC ${eq.LOCATION})` : ''}</div>
                                <div><span className="text-slate-500">MOB / DEMOB / DISMISSAL:</span> <strong className="tabular-nums">{[eq['MOB DATE'] || '—', eq['DEMOB DATE'] || '—', eq.DISMISSAL || '—'].join(' / ')}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.thirdPartColon')}</span> <strong className="tabular-nums">{eq['THIRD PART INSPECTION'] || '—'} → {eq['THIRD PART INSPECTION EXPIRED'] || '—'}</strong></div>
                                <div><span className="text-slate-500">{t('b4b.ccsJvInsurance')}</span> <strong className="tabular-nums">{eq['CCS-JV INSPECTION EXPIRED'] || '—'} · {eq['INSURANCE EXPIRED'] || '—'}</strong></div>
                              </div>

                              <div className="space-y-1">
                                <div className="text-[10px] font-bold text-slate-400 uppercase">{t('b4b.lastAppliedOutsOpen')}{saidaStats.count})</div>
                                {saidaStats.records.length === 0 ? (
                                  <div className="text-slate-400">{t('b4b.noOutForEquip')}</div>
                                ) : (
                                  <div className="space-y-1">
                                    {saidaStats.records.slice(0, 3).map((s, idx) => (
                                      <div key={`${s._id || s._rowNumber || idx}`} className="text-[10px] border-b border-slate-200/60 dark:border-slate-800 pb-1 last:border-none">
                                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate" title={s['DESCRIPTION / SHORT TEXT']}>
                                          {s['N.S / PART NUMBER'] ? `${s['N.S / PART NUMBER']} · ` : ''}
                                          {s['DESCRIPTION / SHORT TEXT']}
                                        </div>
                                        <div className="text-slate-500 tabular-nums">
                                          {s['DATE'] || t('b4b.noDateLower')} {t('shell.dotQtyColon')} {s['QTD']} {s['UN. M'] || ''} {s['TIPO MANUTENCAO'] ? `· ${s['TIPO MANUTENCAO']}` : ''}
                                        </div>
                                      </div>
                                    ))}
                                    {saidaStats.count > 3 && (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedEquipment(eq)}
                                        className="text-[10px] font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
                                      >
                                        {t('b4b.viewAllTheFem')} {saidaStats.count} {t('b4b.outsInDossierArrow')}</button>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        {pageSize !== 'ALL' && totalPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/50 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs tabular-nums">
            <span className="text-slate-500">
              {t('b4a.page')} <strong>{safePage}</strong> {t('common.of')} <strong>{totalPages}</strong> {t('b4b.dotShowing')}{' '}
              <strong>{(safePage - 1) * effectiveLimit + 1}</strong>–
              <strong>{Math.min(safePage * effectiveLimit, filteredItems.length)}</strong> {t('common.of')}{' '}
              <strong>{filteredItems.length}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal de Detalhes Completos do Equipamento (Read-Only) */}
      {selectedEquipment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/70 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Truck className="w-4 h-4 text-cyan-400 shrink-0" />
                <span className="font-bold text-sm truncate">
                  {selectedEquipment['Fleet Nº'] || t('alerts.equipment')} — {selectedEquipment['TYPE EQUIPMENT'] || selectedEquipment['Type Discription']}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEquipment(null)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-5 text-xs">
              {/* Secção 1: Identificação & Especificações Master File */}
              <div>
                <h3 className="text-[11px] font-black text-slate-500 uppercase tracking-wider mb-2">
                  {t('b4b.masterTechSheet')}</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {(
                    [
                      ['Chave Única', getEquipmentKey(selectedEquipment)],
                      ['ITEM', selectedEquipment.ITEM],
                      ['COMPANY', selectedEquipment.COMPANY],
                      ['PROJECT', selectedEquipment.PROJECT],
                      ['LOCATION (Centro de Custo)', selectedEquipment.LOCATION],
                      ['FLEET N°', selectedEquipment['Fleet Nº']],
                      ['ASSET N.', selectedEquipment['Asset Nº']],
                      ['SERIAL No', selectedEquipment['Serial-Nº']],
                      ['PLATE N.', selectedEquipment['Plate-Nº']],
                      ['TYPE EQUIPMENT', selectedEquipment['TYPE EQUIPMENT'] || selectedEquipment['Type Discription']],
                      ['BRAND', selectedEquipment.Brand],
                      ['MODEL', selectedEquipment.Model],
                      ['MANUFACTURE YEAR', selectedEquipment['MANUFACTURE YEAR'] || selectedEquipment.Year],
                      ['CAPACITY', selectedEquipment.CAPACITY],
                      ['ENGINE BRAND', selectedEquipment['ENGINE BRAND']],
                      ['ENGINE MODEL', selectedEquipment['ENGINE MODEL']],
                      ['ENGINE SERIAL NUMBER', selectedEquipment['ENGINE SERIAL NUMBER'] || selectedEquipment.NºMotor],
                      ['ACTUAL SITUATION', selectedEquipment['ACTUAL SITUATION'] || selectedEquipment.Condition],
                      ['EQUIP. CONDITION', selectedEquipment['EQUIP. CONDITION']],
                      ['MOB DATE', selectedEquipment['MOB DATE']],
                      ['DEMOB DATE', selectedEquipment['DEMOB DATE']],
                      ['DISMISSAL', selectedEquipment.DISMISSAL],
                      ['3RD PART INSPECTION', selectedEquipment['THIRD PART INSPECTION']],
                      ['3RD PART EXPIRED', selectedEquipment['THIRD PART INSPECTION EXPIRED']],
                      ['CCS-JV INSPECTION', selectedEquipment['CCS-JV INSPECTION']],
                      ['CCS-JV EXPIRED', selectedEquipment['CCS-JV INSPECTION EXPIRED']],
                      ['INSURANCE DATE', selectedEquipment['INSURANCE DATE']],
                      ['INSURANCE EXPIRED', selectedEquipment['INSURANCE EXPIRED']],
                      ['QR CODE', selectedEquipment['QR CODE']],
                      ['PIVOT STATUS', selectedEquipment['PIVOT STATUS']],
                    ] as Array<[string, any]>
                  ).map(([label, val]) => (
                    <div
                      key={label}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60"
                    >
                      <div className="text-[10px] font-bold text-slate-400 uppercase">{label}</div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5 break-words tabular-nums">
                        {val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : '—'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Secção 2: Histórico de Saídas / Material Aplicado */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <h3 className="text-[11px] font-black text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-orange-500" />
                    <span>{t('b4b.outAppliedHistoryOpen')}{selectedEnriched?.saidaStats.count || 0})</span>
                  </h3>
                  {selectedEnriched && selectedEnriched.saidaStats.count > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {t('b4b.totalQtyShortColon')} <strong>{selectedEnriched.saidaStats.totalQty}</strong>
                      {selectedEnriched.saidaStats.totalEur > 0 && (
                        <>
                          {' · '}{t('b4b.totalEurColon')}{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            € {selectedEnriched.saidaStats.totalEur.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </strong>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {!selectedEnriched || selectedEnriched.saidaStats.records.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-center text-slate-500">
                    {t('b4b.noMatOutForEquip')}</div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-950/60 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="p-2">{t('movements.date')}</th>
                          <th className="p-2">{t('b4a.partNumber')}</th>
                          <th className="p-2">{t('audit.description')}</th>
                          <th className="p-2 text-right">{t('table.quantity')}</th>
                          <th className="p-2">{t('dynamic.status.maintenance')}</th>
                          <th className="p-2">O.T.</th>
                          <th className="p-2">{t('movements.requestor')}</th>
                          <th className="p-2 text-right">{t('table.totalPriceEur')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {selectedEnriched.saidaStats.records.map((s, idx) => (
                          <tr key={`${s._id || s._rowNumber || idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="p-2 whitespace-nowrap">{s['DATE'] || t('b4b.noDateLower')}</td>
                            <td className="p-2 font-mono whitespace-nowrap">{s['N.S / PART NUMBER'] || '—'}</td>
                            <td className="p-2">{s['DESCRIPTION / SHORT TEXT'] || '—'}</td>
                            <td className="p-2 text-right font-semibold whitespace-nowrap">
                              {s['QTD']} {s['UN. M'] || ''}
                            </td>
                            <td className="p-2 whitespace-nowrap">
                              {s['TIPO MANUTENCAO'] || s['TIPO DE MANUTENÇÃO'] || '—'}
                            </td>
                            <td className="p-2 font-mono whitespace-nowrap">
                              {s['ORDEM DE TRABALHO'] || s['Nº ORDEM DE TRABALHO'] || '—'}
                            </td>
                            <td className="p-2 whitespace-nowrap">{s['REQUESTOR'] || '—'}</td>
                            <td className="p-2 text-right font-mono whitespace-nowrap">
                              {Number(s['TOTAL PRICE EUR']) > 0
                                ? `€ ${Number(s['TOTAL PRICE EUR']).toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openDamageReport('pt', selectedEquipment)}
                  className="px-3.5 py-1.5 rounded-xl bg-[#EB5A0C] hover:bg-[#d64e08] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  <span>{t('b4b.damageReportPt')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openDamageReport('en', selectedEquipment)}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-orange-400" />
                  <span>{t('b4b.damageReportEn')}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEquipment(null)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                {t('common.close')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Relatório de Dano (Português / Inglês - 2 Folhas A4) */}
      <DamageReportModal
        isOpen={damageReportOpen}
        onClose={() => setDamageReportOpen(false)}
        initialEquipment={damageReportEquipment}
        equipamentos={equipamentos}
        requisitantes={requisitantes}
        activeWarehouseContext={activeWarehouseContext}
        currentUserName={currentUserName}
        initialLanguage={damageReportLang}
      />
    </div>
  );
};
