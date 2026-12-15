import React, { useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import {
  ChevronDown,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  Percent,
  Warehouse,
  Boxes,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Zap,
  Clock,
  Layers,
  ArrowUpRight,
  ArrowDownLeft,
  Truck,
  ShieldCheck,
  Filter,
  FileText,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { SheetsDatabase, StockTransferRecord, UserRole, WarehouseContext } from '../../types';
import { TransferVoucherModal } from '../TransferVoucherModal';
import { useExchangeRate, getItemEurValuation } from '../../utils/currencyService';
import { getTotalEur, sumTotalEur } from '../../utils/stockValues';
import {
  WarehouseId,
  WAREHOUSE_THEMES,
  getWarehouseTheme,
  determineRecordWarehouse,
} from '../../utils/warehouseUtils';
import { parseDateComponents } from '../../utils/dateUtils';
import { useLanguage } from '../../i18n/LanguageContext';
import { getShortMonthName, getActiveLocale } from '../../i18n/formatters';

interface GlobalDashboardMZProps {
  database: SheetsDatabase;
  userRole: UserRole;
  userName: string;
  activeWarehouseContext: WarehouseContext;
  setActiveWarehouseContext: (ctx: WarehouseContext) => void;
  onNavigateTab: (tab: any) => void;
  onOpenTransferModal: (partNumber?: string, defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  onSync?: () => void;
  isSyncing?: boolean;
}

// Capacidades Nominais de Armazenamento Físico (Projeto 8900 RENCO Moçambique)
const WAREHOUSE_CAPACITIES = {
  PEMBA: 30000,   // Unidades no Armazém Central de Pemba
  AFUNGI: 30000,  // Unidades no Estaleiro/Parque de Obra GNL em Palma
  MAPUTO: 30000,  // Unidades no Hub de Apoio Logístico Sul
  NATIONAL: 90000, // Capacidade Consolidada Moçambique (30.000 x 3)
};

// Formatação Euro com separador de milhares em espaço (pt-PT)
const formatEur = (val: number, decimals: number = 0): string => {
  if (isNaN(val) || val === null || val === undefined) return '0 €';
  return `${val.toLocaleString(getActiveLocale(), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} €`;
};

const formatCompactEur = (val: number): string => {
  if (val >= 1000000) {
    return `${(val / 1000000).toFixed(2).replace('.', ',')} M €`;
  }
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace('.', ',')} k €`;
  }
  return `${Math.round(val).toLocaleString(getActiveLocale())} €`;
};

export const GlobalDashboardMZ: React.FC<GlobalDashboardMZProps> = React.memo(({
  database,
  userRole,
  userName,
  activeWarehouseContext,
  setActiveWarehouseContext,
  onNavigateTab,
  onOpenTransferModal,
  onSync,
  isSyncing = false,
}) => {
  const { t, language } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const canViewFinancials = userRole === 'ADMIN' || userRole === 'MANAGER';

  // Filtro de visualização local do Dashboard ('ALL' = 3 armazéns consolidados, ou foco em um armazém)
  const [viewScope, setViewScope] = useState<'ALL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO'>('ALL');
  
  // Seletor de período
  const [selectedPeriod, setSelectedPeriod] = useState<'mes_actual' | 'trimestre' | 'ano' | 'tudo'>('mes_actual');
  const [isPeriodDropdownOpen, setIsPeriodDropdownOpen] = useState(false);

  // Filtro de armazém na tabela de movimentações recentes
  const [movementsFilter, setMovementsFilter] = useState<'ALL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO'>('ALL');

  // Modo de visualização do gráfico de volume comparativo e gargalos logísticos
  const [volumeChartMode, setVolumeChartMode] = useState<'volume' | 'count' | 'value'>('volume');

  const periodLabels: Record<string, string> = {
    mes_actual: 'Mês actual',
    trimestre: 'Último trimestre',
    ano: 'Ano 2026',
    tudo: 'Todo o histórico',
  };

  const stocks = Array.isArray(database?.stocks) ? database.stocks : [];
  const entradas = Array.isArray(database?.entradas) ? database.entradas : [];
  const saidas = Array.isArray(database?.saidas) ? database.saidas : [];
  const rda = Array.isArray(database?.rda) ? database.rda : [];
  const equipamentos = Array.isArray(database?.equipamentos) ? database.equipamentos : [];
  const transferencias = Array.isArray(database?.transferencias) ? database.transferencias : [];
  const [selectedTransferVoucher, setSelectedTransferVoucher] = useState<{
    transfer: StockTransferRecord;
    seq: number;
  } | null>(null);

  // =========================================================================
  // PROCESSAMENTO DE ALTO DESEMPENHO (SINGLE-PASS DATA AGGREGATION)
  // Calcula todas as métricas consolidadas e por armazém em < 2ms
  // =========================================================================
  const { warehouseData, nationalData, monthlyChartData, movementsList } = useMemo(() => {
    // Função auxiliar para filtrar registros pelo período selecionado no Dashboard
    const matchesPeriod = (dateVal: any): boolean => {
      if (selectedPeriod === 'tudo') return true;
      const comp = parseDateComponents(dateVal);
      if (!comp) return true; // Se não houver data, mantém por padrão

      const currentYear = new Date().getFullYear();
      const currentMonth = new Date().getMonth() + 1; // mês atual (1-12)

      if (selectedPeriod === 'ano') {
        return comp.year === currentYear;
      }
      if (selectedPeriod === 'mes_actual') {
        return comp.year === currentYear && comp.month === currentMonth;
      }
      if (selectedPeriod === 'trimestre') {
        // Último trimestre de 2026 (Ago, Set, Out - meses 8, 9, 10 ou últimos 3 meses)
        const diffMonths = (currentYear - comp.year) * 12 + (currentMonth - comp.month);
        return diffMonths >= 0 && diffMonths < 3;
      }
      return true;
    };

    const byWh: Record<WarehouseId, {
      stockQty: number;
      skus: number;
      valEur: number;
      zeroCount: number;
      lowCount: number;
      entradasCount: number;
      entradasQty: number;
      entradasValEur: number;
      saidasCount: number;
      saidasQty: number;
      saidasValEur: number;
      rdaCount: number;
      equipamentosCount: number;
      categoriesMap: Map<string, number>;
      criticalItems: { nome: string; codigo: string; qtd: number; status: string }[];
    }> = {
      PEMBA: {
        stockQty: 0,
        skus: 0,
        valEur: 0,
        zeroCount: 0,
        lowCount: 0,
        entradasCount: 0,
        entradasQty: 0,
        entradasValEur: 0,
        saidasCount: 0,
        saidasQty: 0,
        saidasValEur: 0,
        rdaCount: 0,
        equipamentosCount: 0,
        categoriesMap: new Map(),
        criticalItems: [],
      },
      AFUNGI: {
        stockQty: 0,
        skus: 0,
        valEur: 0,
        zeroCount: 0,
        lowCount: 0,
        entradasCount: 0,
        entradasQty: 0,
        entradasValEur: 0,
        saidasCount: 0,
        saidasQty: 0,
        saidasValEur: 0,
        rdaCount: 0,
        equipamentosCount: 0,
        categoriesMap: new Map(),
        criticalItems: [],
      },
      MAPUTO: {
        stockQty: 0,
        skus: 0,
        valEur: 0,
        zeroCount: 0,
        lowCount: 0,
        entradasCount: 0,
        entradasQty: 0,
        entradasValEur: 0,
        saidasCount: 0,
        saidasQty: 0,
        saidasValEur: 0,
        rdaCount: 0,
        equipamentosCount: 0,
        categoriesMap: new Map(),
        criticalItems: [],
      },
    };

    // 1. Processar Stocks em única passagem
    for (let i = 0; i < stocks.length; i++) {
      const s = stocks[i];
      const wh = determineRecordWarehouse(s, 'PEMBA');
      const target = byWh[wh] || byWh.PEMBA;

      const qty = Number(s.STOCK || (s as any).QUANTIDADE || 0) || 0;
      const valEur = getTotalEur(s);
      const cat = String(s.CATEGORIA || 'OUTROS').trim() || 'OUTROS';
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || s['MATERIAL'] || 'Artigo').trim();
      const code = String(s['N.S / PART NUMBER'] || s['FLEET Nº'] || 'S/N').trim();

      target.stockQty += qty;
      target.skus += 1;
      target.valEur += valEur;

      target.categoriesMap.set(cat, (target.categoriesMap.get(cat) || 0) + valEur);

      if (qty <= 0) {
        target.zeroCount += 1;
        if (target.criticalItems.length < 3) {
          target.criticalItems.push({ nome: desc, codigo: `P/N: ${code}`, qtd: qty, status: 'Sem Stock' });
        }
      } else if (qty < 5) {
        target.lowCount += 1;
        if (target.criticalItems.length < 3) {
          target.criticalItems.push({ nome: desc, codigo: `P/N: ${code}`, qtd: qty, status: 'Crítico' });
        }
      }
    }

    // 2. Processar Entradas em única passagem & calcular totais mensais
    const monthTotals = {
      PEMBA: [0, 0, 0, 0, 0, 0],
      AFUNGI: [0, 0, 0, 0, 0, 0],
      MAPUTO: [0, 0, 0, 0, 0, 0],
    };
    const monthIndices = [4, 5, 6, 7, 8, 9];
    const monthNames = monthIndices.map((idx) => getShortMonthName(idx, language));

    const recentEntradasCandidates: { record: any; wh: WarehouseId; valEur: number; dateMs: number; rowNo: number; idx: number }[] = [];

    for (let i = 0; i < entradas.length; i++) {
      const e = entradas[i];
      const eDate = e.DATE || (e as any)['DATA RECEPÇÃO'] || (e as any)['DATA ENTRADA'] || (e as any)['DATA'];
      if (!matchesPeriod(eDate)) continue;

      const wh = determineRecordWarehouse(e, 'PEMBA');
      const target = byWh[wh] || byWh.PEMBA;

      const qty = Number(e['QUANTIDADE RECEBIDA'] || e['QUANTIDADE SAÍDA'] || e['QTD'] || e['QUANTIDADE'] || 1) || 1;
      const valEur = getTotalEur(e);

      target.entradasCount += 1;
      target.entradasQty += qty;
      target.entradasValEur += valEur;

      // Classificar mês para evolução temporal
      const dateStr = String(eDate || '').trim();
      if (dateStr) {
        const parts = dateStr.split(/[-/.]/);
        if (parts.length >= 2) {
          let m = parseInt(parts[1], 10);
          if (m >= 1 && m <= 12) {
            const pos = monthIndices.indexOf(m - 1);
            if (pos !== -1) {
              monthTotals[wh][pos] += valEur;
            }
          }
        }
      }

      const comp = parseDateComponents(eDate);
      const dateMs = comp ? Date.UTC(comp.year, comp.month - 1, comp.day) : 0;
      recentEntradasCandidates.push({
        record: e,
        wh,
        valEur,
        dateMs,
        rowNo: Number((e as any)._rowNumber) || i,
        idx: i,
      });
    }

    recentEntradasCandidates.sort((a, b) => {
      if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
      if (b.rowNo !== a.rowNo) return b.rowNo - a.rowNo;
      return b.idx - a.idx;
    });
    const maxEntradaDateMs = recentEntradasCandidates.reduce((m, c) => Math.max(m, c.dateMs), 0);
    const latestDateEntradas = maxEntradaDateMs > 0
      ? recentEntradasCandidates.filter((c) => c.dateMs === maxEntradaDateMs)
      : [];
    const recentEntradasList =
      latestDateEntradas.length >= 8
        ? latestDateEntradas
        : recentEntradasCandidates.slice(0, 8);

    // 3. Processar Saídas em única passagem
    const recentSaidasList: any[] = [];
    for (let i = 0; i < saidas.length; i++) {
      const s = saidas[i];
      const sDate = s.DATE || (s as any)['DATA SAÍDA'] || (s as any)['DATA'];
      if (!matchesPeriod(sDate)) continue;

      const wh = determineRecordWarehouse(s, 'PEMBA');
      const target = byWh[wh] || byWh.PEMBA;

      const qty = Number(s['QUANTIDADE SAÍDA'] || s['QTD'] || s['QUANTIDADE'] || 1) || 1;
      const valEur = getTotalEur(s);

      target.saidasCount += 1;
      target.saidasQty += qty;
      target.saidasValEur += valEur;

      if (i >= saidas.length - 8) {
        recentSaidasList.push({ record: s, wh, valEur });
      }
    }

    // 4. Processar RDAs por Nº de RDA único (Distinct RDA Number)
    const pendingRdaSet = new Set<string>();
    const lateRdaSet = new Set<string>();
    const rdaSetByWh: Record<WarehouseId, Set<string>> = {
      PEMBA: new Set<string>(),
      AFUNGI: new Set<string>(),
      MAPUTO: new Set<string>(),
    };

    for (let i = 0; i < rda.length; i++) {
      const r = rda[i];
      const rDate = (r as any).DATE || (r as any)['DATA'] || (r as any)['DATA DA REQUISIÇÃO'] || (r as any)['CREATION DATE'];
      if (!matchesPeriod(rDate)) continue;

      const wh = determineRecordWarehouse(r, 'PEMBA');
      
      const rdaNo = String(
        r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA'] || (r as any)['RDA NR'] || (r as any)['NR RDA'] || (r as any)['Nº DA RDA'] || ''
      ).trim().toUpperCase();

      const uniqueRdaKey = rdaNo || `ITEM_ROW_${i}`;
      rdaSetByWh[wh].add(uniqueRdaKey);

      const st = String(r.STATUS || '').toUpperCase();
      const pendingQty = Number(r['QTD PENDING'] || (r as any)['QTD \n PENDING'] || 0) || 0;
      const isPending = st === 'M.PEDENTE' || st === 'STANDBY' || st === 'WAITING' || st === 'PENDENTE' || pendingQty > 0 || (!['RECEBIDAS', 'RECEBIDA', 'CANCELADA'].includes(st) && st !== '');

      if (isPending) {
        pendingRdaSet.add(uniqueRdaKey);
      }

      const days = Number(r['DAYS OF WAITING PO'] || (r as any)['DAYS OF \nWAITING PO'] || 0) || 0;
      if (days > 30) {
        lateRdaSet.add(uniqueRdaKey);
      }
    }

    byWh.PEMBA.rdaCount = rdaSetByWh.PEMBA.size;
    byWh.AFUNGI.rdaCount = rdaSetByWh.AFUNGI.size;
    byWh.MAPUTO.rdaCount = rdaSetByWh.MAPUTO.size;

    const totalPendingRda = pendingRdaSet.size;
    const lateRda = lateRdaSet.size;

    // 5. Processar Equipamentos
    for (let i = 0; i < equipamentos.length; i++) {
      const eq = equipamentos[i];
      const loc = (eq as any)['Current Location'] || eq['Location'];
      const wh = determineRecordWarehouse({ LOCATION: loc }, 'PEMBA');
      byWh[wh].equipamentosCount += 1;
    }

    // 6. Totais Nacionais
    const nationalValEur = byWh.PEMBA.valEur + byWh.AFUNGI.valEur + byWh.MAPUTO.valEur;
    const nationalStockQty = byWh.PEMBA.stockQty + byWh.AFUNGI.stockQty + byWh.MAPUTO.stockQty;
    const nationalSkus = byWh.PEMBA.skus + byWh.AFUNGI.skus + byWh.MAPUTO.skus;
    const nationalZeroCount = byWh.PEMBA.zeroCount + byWh.AFUNGI.zeroCount + byWh.MAPUTO.zeroCount;
    const nationalLowCount = byWh.PEMBA.lowCount + byWh.AFUNGI.lowCount + byWh.MAPUTO.lowCount;
    const nationalEntradasValEur = byWh.PEMBA.entradasValEur + byWh.AFUNGI.entradasValEur + byWh.MAPUTO.entradasValEur;
    const nationalSaidasValEur = byWh.PEMBA.saidasValEur + byWh.AFUNGI.saidasValEur + byWh.MAPUTO.saidasValEur;
    const nationalEntradasQty = byWh.PEMBA.entradasQty + byWh.AFUNGI.entradasQty + byWh.MAPUTO.entradasQty;
    const nationalSaidasQty = byWh.PEMBA.saidasQty + byWh.AFUNGI.saidasQty + byWh.MAPUTO.saidasQty;

    // Quotas percentuais
    const pembaShare = nationalValEur > 0 ? (byWh.PEMBA.valEur / nationalValEur) * 100 : 100;
    const afungiShare = nationalValEur > 0 ? (byWh.AFUNGI.valEur / nationalValEur) * 100 : 0;
    const maputoShare = nationalValEur > 0 ? (byWh.MAPUTO.valEur / nationalValEur) * 100 : 0;

    // Formatar categorias por armazém
    const formatCategories = (catMap: Map<string, number>, colors: string[]) => {
      const sorted = Array.from(catMap.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4);
      const catSum = sorted.reduce((acc, curr) => acc + curr[1], 0) || 1;
      return sorted.map(([nome, val], idx) => ({
        nome,
        valorEur: val,
        valorFmt: formatCompactEur(val),
        pct: Math.max(8, Math.round((val / catSum) * 100)),
        cor: colors[idx % colors.length],
      }));
    };

    const pembaCategories = formatCategories(byWh.PEMBA.categoriesMap, WAREHOUSE_THEMES.PEMBA.categoryColors);
    const afungiCategories = formatCategories(byWh.AFUNGI.categoriesMap, WAREHOUSE_THEMES.AFUNGI.categoryColors);
    const maputoCategories = formatCategories(byWh.MAPUTO.categoriesMap, WAREHOUSE_THEMES.MAPUTO.categoryColors);

    // Formatar dados do gráfico mensal
    const monthly = monthNames.map((mName, idx) => {
      const pVal = monthTotals.PEMBA[idx];
      const aVal = monthTotals.AFUNGI[idx];
      const mVal = monthTotals.MAPUTO[idx];
      return {
        mes: mName,
        pemba: Number((pVal > 0 ? pVal / 1000 : 0).toFixed(1)),
        afungi: Number((aVal > 0 ? aVal / 1000 : 0).toFixed(1)),
        maputo: Number((mVal > 0 ? mVal / 1000 : 0).toFixed(1)),
      };
    });

    // Formatar últimas movimentações combinadas
    const movs: {
      id: string;
      data: string;
      armazem: WarehouseId;
      tipo: 'Entrada' | 'Saída';
      item: string;
      qtd: string;
      custoEur: string;
      utilizador: string;
    }[] = [];

    recentEntradasList.forEach(({ record: e, wh, valEur }, idx) => {
      const desc = String(e['DESCRIPTION / SHORT TEXT'] || 'Artigo').trim();
      const part = String(e['N.S / PART NUMBER'] || '').trim();
      movs.push({
        id: `ent-${idx}`,
        data: String(e.DATE || (e as any)['DATA RECEPÇÃO'] || (e as any)['DATA ENTRADA'] || 'Recente'),
        armazem: wh,
        tipo: 'Entrada',
        item: part ? `[${part}] ${desc}` : desc,
        qtd: `${Number(e.QTD || 1)} ${e['UN. M'] || 'UN'}`,
        custoEur: valEur > 0 ? formatEur(valEur, 2) : '—',
        utilizador: String(e.REQUESTOR || e.SUPPLIER || 'Armazém').trim(),
      });
    });

    recentSaidasList.reverse().forEach(({ record: s, wh, valEur }, idx) => {
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || 'Artigo').trim();
      const part = String(s['N.S / PART NUMBER'] || '').trim();
      movs.push({
        id: `sai-${idx}`,
        data: String(s.DATE || 'Recente'),
        armazem: wh,
        tipo: 'Saída',
        item: part ? `[${part}] ${desc}` : desc,
        qtd: `${Number(s.QTD || 1)} ${s['UN. M'] || 'UN'}`,
        custoEur: valEur > 0 ? formatEur(valEur, 2) : '—',
        utilizador: String(s.REQUESTOR || 'Operador').trim(),
      });
    });

    return {
      warehouseData: {
        PEMBA: {
          ...byWh.PEMBA,
          sharePct: pembaShare,
          categories: pembaCategories,
          rate: Math.min(100, Number(((byWh.PEMBA.skus / WAREHOUSE_CAPACITIES.PEMBA) * 100).toFixed(1))),
          capacity: WAREHOUSE_CAPACITIES.PEMBA,
          theme: WAREHOUSE_THEMES.PEMBA,
        },
        AFUNGI: {
          ...byWh.AFUNGI,
          sharePct: afungiShare,
          categories: afungiCategories,
          rate: Math.min(100, Number(((byWh.AFUNGI.skus / WAREHOUSE_CAPACITIES.AFUNGI) * 100).toFixed(1))),
          capacity: WAREHOUSE_CAPACITIES.AFUNGI,
          theme: WAREHOUSE_THEMES.AFUNGI,
        },
        MAPUTO: {
          ...byWh.MAPUTO,
          sharePct: maputoShare,
          categories: maputoCategories,
          rate: Math.min(100, Number(((byWh.MAPUTO.skus / WAREHOUSE_CAPACITIES.MAPUTO) * 100).toFixed(1))),
          capacity: WAREHOUSE_CAPACITIES.MAPUTO,
          theme: WAREHOUSE_THEMES.MAPUTO,
        },
      },
      nationalData: {
        totalStockQty: nationalStockQty,
        totalSkus: nationalSkus,
        totalValEur: nationalValEur,
        totalZeroCount: nationalZeroCount,
        totalLowCount: nationalLowCount,
        totalPendingRda,
        lateRda,
        totalEntradasValEur: nationalEntradasValEur,
        totalSaidasValEur: nationalSaidasValEur,
        totalEntradasQty: nationalEntradasQty,
        totalSaidasQty: nationalSaidasQty,
        linhasSemValor: sumTotalEur(stocks).linhasSemValor,
        rate: Math.min(100, Number(((nationalSkus / WAREHOUSE_CAPACITIES.NATIONAL) * 100).toFixed(1))),
        capacity: WAREHOUSE_CAPACITIES.NATIONAL,
        theme: WAREHOUSE_THEMES.ALL,
      },
      monthlyChartData: monthly,
      movementsList: movs.slice(0, 8),
    };
  }, [stocks, entradas, saidas, rda, equipamentos, selectedPeriod, language]);

  // Análise Avançada de Fluxos e Diagnóstico Imediato de Gargalos Logísticos
  const bottlenecksAnalysis = useMemo(() => {
    const list = [
      { key: 'PEMBA' as WarehouseId, nome: 'Pemba', sub: 'Armazém Central Sede (Proj. 8900)' },
      { key: 'AFUNGI' as WarehouseId, nome: 'Afungi', sub: 'Parque de Obra GNL Palma' },
      { key: 'MAPUTO' as WarehouseId, nome: 'Maputo', sub: 'Hub Logístico de Apoio Sul' },
    ].map(({ key, nome, sub }) => {
      const w = warehouseData[key];
      const eQty = w.entradasQty || 0;
      const sQty = w.saidasQty || 0;
      const eCnt = w.entradasCount || 0;
      const sCnt = w.saidasCount || 0;
      const eVal = w.entradasValEur || 0;
      const sVal = w.saidasValEur || 0;

      const netQty = eQty - sQty;
      const netValEur = eVal - sVal;
      const turnoverRatio = eQty > 0 ? Math.round((sQty / eQty) * 100) : (sQty > 0 ? 100 : 0);

      let statusType: 'RETENCAO' | 'ROTURA' | 'EQUILIBRADO' | 'ESTAVEL' = 'EQUILIBRADO';
      let statusBadge = '🟢 Fluxo Equilibrado';
      let statusDesc = 'Entrada e distribuição em equilíbrio operacional.';
      let statusColor = 'emerald';
      let badgeBg = 'bg-emerald-50 dark:bg-emerald-950/40';
      let badgeText = 'text-emerald-700 dark:text-emerald-300';
      let badgeBorder = 'border-emerald-200 dark:border-emerald-800';

      if (eQty === 0 && sQty === 0 && eCnt === 0 && sCnt === 0) {
        statusType = 'ESTAVEL';
        statusBadge = '⚪ Sem Movimento Recente';
        statusDesc = 'Sem entradas ou saídas registadas no período.';
        statusColor = 'slate';
        badgeBg = 'bg-slate-100 dark:bg-slate-800';
        badgeText = 'text-slate-600 dark:text-slate-400';
        badgeBorder = 'border-slate-200 dark:border-slate-700';
      } else if (sQty > eQty * 1.3 || (eQty === 0 && sQty > 0)) {
        statusType = 'ROTURA';
        statusBadge = '⚡ Risco de Rotura (Drenagem)';
        statusDesc = `Saídas superam entradas (${turnoverRatio}% escoamento). Risco de esgotamento.`;
        statusColor = 'rose';
        badgeBg = 'bg-rose-50 dark:bg-rose-950/40';
        badgeText = 'text-rose-700 dark:text-rose-300';
        badgeBorder = 'border-rose-200 dark:border-rose-800';
      } else if (eQty > sQty * 1.3 || (sQty === 0 && eQty > 0)) {
        statusType = 'RETENCAO';
        statusBadge = '⚠️ Gargalo de Retenção';
        statusDesc = `Entradas acumulam (+${Math.abs(netQty).toLocaleString(getActiveLocale())} un.). Escoamento lento.`;
        statusColor = 'amber';
        badgeBg = 'bg-amber-50 dark:bg-amber-950/40';
        badgeText = 'text-amber-700 dark:text-amber-300';
        badgeBorder = 'border-amber-200 dark:border-amber-800';
      }

      return {
        key,
        nome,
        sub,
        entradasQty: eQty,
        saidasQty: sQty,
        entradasCount: eCnt,
        saidasCount: sCnt,
        entradasValEur: eVal,
        saidasValEur: sVal,
        netQty,
        netValEur,
        turnoverRatio,
        statusType,
        statusBadge,
        statusDesc,
        statusColor,
        badgeBg,
        badgeText,
        badgeBorder,
      };
    });

    // Identificação do gargalo predominante da rede logística Moçambique
    const retentionWh = list.find((l) => l.statusType === 'RETENCAO');
    const roturaWh = list.find((l) => l.statusType === 'ROTURA');

    let bottleneckSummary = 'Operação logística Moçambique em equilíbrio entre os três armazéns.';
    if (retentionWh && roturaWh) {
      bottleneckSummary = `Gargalo prioritário: Acumulação de stock em ${retentionWh.nome} (+${Math.abs(retentionWh.netQty).toLocaleString(getActiveLocale())} un.) combinada com consumo acelerado em ${roturaWh.nome} (Défice de -${Math.abs(roturaWh.netQty).toLocaleString(getActiveLocale())} un.). Recomenda-se remessa preventiva ${retentionWh.nome} → ${roturaWh.nome}.`;
    } else if (retentionWh) {
      bottleneckSummary = `Gargalo identificado: Retenção de stock no armazém de ${retentionWh.nome} (+${Math.abs(retentionWh.netQty).toLocaleString(getActiveLocale())} un. retidas). As entradas superam as requisições de saída.`;
    } else if (roturaWh) {
      bottleneckSummary = `Atenção logística: Taxa de drenagem acelerada em ${roturaWh.nome} (${roturaWh.turnoverRatio}% escoamento). Necessária emissão de novas RDAs ou remessas inter-armazém.`;
    }

    return { list, summary: bottleneckSummary, retentionWh, roturaWh };
  }, [warehouseData]);

  // Gráfico Entradas vs Saídas com cores por armazém e suporte a modo de volume
  const barChartData = useMemo(() => {
    return bottlenecksAnalysis.list.map((b) => {
      let entradasVal = b.entradasQty;
      let saidasVal = b.saidasQty;

      if (volumeChartMode === 'count') {
        entradasVal = b.entradasCount;
        saidasVal = b.saidasCount;
      } else if (volumeChartMode === 'value') {
        entradasVal = Math.round(b.entradasValEur / 1000);
        saidasVal = Math.round(b.saidasValEur / 1000);
      }

      return {
        armazem: b.nome,
        key: b.key,
        color: WAREHOUSE_THEMES[b.key].primaryHex,
        entradas: entradasVal,
        saidas: saidasVal,
        entradasQty: b.entradasQty,
        saidasQty: b.saidasQty,
        entradasCount: b.entradasCount,
        saidasCount: b.saidasCount,
        entradasValEur: b.entradasValEur,
        saidasValEur: b.saidasValEur,
        netQty: b.netQty,
        statusBadge: b.statusBadge,
        statusType: b.statusType,
      };
    });
  }, [bottlenecksAnalysis, volumeChartMode]);

  // Dados do Gráfico Donut de Quota de Estoque
  const donutChartData = useMemo(() => {
    return [
      {
        name: 'Pemba (Sede)',
        key: 'PEMBA',
        value: Math.round(warehouseData.PEMBA.valEur),
        pct: warehouseData.PEMBA.sharePct,
        color: WAREHOUSE_THEMES.PEMBA.primaryHex,
      },
      {
        name: 'Afungi (Palma)',
        key: 'AFUNGI',
        value: Math.round(warehouseData.AFUNGI.valEur),
        pct: warehouseData.AFUNGI.sharePct,
        color: WAREHOUSE_THEMES.AFUNGI.primaryHex,
      },
      {
        name: 'Maputo (Base Sul)',
        key: 'MAPUTO',
        value: Math.round(warehouseData.MAPUTO.valEur),
        pct: warehouseData.MAPUTO.sharePct,
        color: WAREHOUSE_THEMES.MAPUTO.primaryHex,
      },
    ].filter((d) => d.pct > 0 || d.value > 0);
  }, [warehouseData]);

  // Filtragem de movimentações com botão de filtro por armazém
  const filteredMovements = useMemo(() => {
    if (movementsFilter === 'ALL') return movementsList;
    return movementsList.filter((m) => m.armazem === movementsFilter);
  }, [movementsList, movementsFilter]);

  // Handler para navegar diretamente para a visão local do armazém
  const handleOpenLocalWarehouse = useCallback((wh: WarehouseId) => {
    setActiveWarehouseContext(wh);
  }, [setActiveWarehouseContext]);

  return (
    <div className="space-y-3 max-w-[1600px] mx-auto pb-10 text-slate-800 dark:text-slate-200">
      {/* ─────────────────────────────────────────────────────────────────
          HEADER PRINCIPAL EXECUTIVO COM PALETA DE CORES POR ARMAZÉM
      ─────────────────────────────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 pb-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-500 flex items-center gap-1">
              <span>🇲ℤ</span>
              <span>{t('shell.nationalConsolidatedViewUpper')}</span>
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{t('shell.threeActiveBases')}</span>
            </span>
            <span className="text-[9px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-200/60 dark:border-slate-700/60 flex items-center gap-1">
              <Zap className="w-2.5 h-2.5 text-amber-500" />
              <span>{t('shell.aggregationUnder2ms')}</span>
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight leading-tight mt-0.5">
            {t('shell.globalDashboardMz')}</h1>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
            <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-blue-600" /> {t('shell.pembaHq')}</span>
            <span>·</span>
            <span className="flex items-center gap-1 text-purple-600 dark:text-purple-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-purple-600" /> {t('shell.afungiPalma')}</span>
            <span>·</span>
            <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-600" /> {t('shell.maputoSouthBase')}</span>
          </p>
        </div>

        {/* CONTROLES DE ESCOPO / FILTRO COM CORES DISTINTAS */}
        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {/* Seletor de visualização com botões coloridos específicos */}
          <div className="bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl flex items-center border border-slate-200 dark:border-slate-700 shadow-2xs">
            {/* Global Moçambique */}
            <button
              type="button"
              onClick={() => setViewScope('ALL')}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewScope === 'ALL'
                  ? 'bg-slate-950 text-white shadow-xs dark:bg-amber-500 dark:text-slate-950 ring-1 ring-amber-500/30'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>🇲ℤ</span>
              <span>{t('shell.allMz')}</span>
            </button>

            {/* Pemba - Azul */}
            <button
              type="button"
              onClick={() => setViewScope('PEMBA')}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewScope === 'PEMBA'
                  ? 'bg-blue-600 text-white shadow-xs shadow-blue-500/30 ring-1 ring-blue-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-blue-500" />
              <span>Pemba</span>
            </button>

            {/* Afungi - Roxo */}
            <button
              type="button"
              onClick={() => setViewScope('AFUNGI')}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewScope === 'AFUNGI'
                  ? 'bg-purple-600 text-white shadow-xs shadow-purple-500/30 ring-1 ring-purple-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-purple-600 dark:hover:text-purple-400'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-purple-500" />
              <span>Afungi</span>
            </button>

            {/* Maputo - Verde */}
            <button
              type="button"
              onClick={() => setViewScope('MAPUTO')}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                viewScope === 'MAPUTO'
                  ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-500/30 ring-1 ring-emerald-400'
                  : 'text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Maputo</span>
            </button>
          </div>

          {/* Dropdown de Período */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsPeriodDropdownOpen(!isPeriodDropdownOpen)}
              className="btn-glass-secondary px-3 py-1.5 rounded-xl text-[10px] font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Clock className="w-3 h-3 text-slate-400" />
              <span>{periodLabels[selectedPeriod]}</span>
              <ChevronDown className="w-3 h-3 text-slate-400" />
            </button>

            {isPeriodDropdownOpen && (
              <div className="glass-popover absolute right-0 mt-1 w-40 rounded-2xl py-1 z-30 text-[10px]">
                {Object.entries(periodLabels).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSelectedPeriod(key as any);
                      setIsPeriodDropdownOpen(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ${
                      selectedPeriod === key ? 'font-black text-amber-600 bg-amber-50/50 dark:bg-amber-950/20' : ''
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {onSync && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing}
              className="btn-glass-secondary p-2 rounded-xl cursor-pointer"
              title={t('shell.syncRealtimeDbTooltip')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-amber-500' : ''}`} />
            </button>
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={viewScope}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, filter: 'blur(6px)' }}
          transition={prefersReducedMotion ? { duration: 0.15 } : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          {/* ─────────────────────────────────────────────────────────────────
              BANNER INFORMATIVO DE ESCOPO QUANDO FILTRADO POR UM ARMAZÉM
          ─────────────────────────────────────────────────────────────────── */}
      {viewScope !== 'ALL' && (
        <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs transition-all ${
          viewScope === 'PEMBA'
            ? 'bg-blue-50/70 border-blue-200 dark:bg-blue-950/40 dark:border-blue-800 text-blue-900 dark:text-blue-200'
            : viewScope === 'AFUNGI'
            ? 'bg-purple-50/70 border-purple-200 dark:bg-purple-950/40 dark:border-purple-800 text-purple-900 dark:text-purple-200'
            : 'bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
        }`}>
          <div className="flex items-center gap-2">
            <span className="text-base">{WAREHOUSE_THEMES[viewScope].icon}</span>
            <div>
              <span className="font-black uppercase tracking-wider">
                {t('shell.viewingFocusOn')} {WAREHOUSE_THEMES[viewScope].fullName}
              </span>
              <span className="text-[10px] opacity-80 block">
                {WAREHOUSE_THEMES[viewScope].location} {t('shell.dotShareOf')}{' '}
                <strong>{warehouseData[viewScope].sharePct.toFixed(1)}%</strong> {t('shell.ofConsolidatedNationalValue')}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenLocalWarehouse(viewScope)}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-black text-white shadow-xs cursor-pointer flex items-center gap-1 transition ${WAREHOUSE_THEMES[viewScope].btnClass}`}
            >
              <span>{t('shell.goToLocalMgmt')} {WAREHOUSE_THEMES[viewScope].name}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setViewScope('ALL')}
              className="text-[10px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white underline cursor-pointer"
            >
              {t('shell.backToConsolidated')}</button>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────────
          ROW 1: 5 KPI CARDS EXECUTIVOS COM CORES DE IDENTIDADE
      ─────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {/* KPI 1: STOCK TOTAL */}
        <div className="glass-panel kpi-glass-card rounded-2xl p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                {t('shell.nationalTotalStockUpper')}</span>
              <Boxes className="w-3.5 h-3.5 text-blue-500" />
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono mt-1 leading-tight">
              {nationalData.totalStockQty.toLocaleString(getActiveLocale())}
            </div>
          </div>
          <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
              <ArrowUp className="w-3 h-3" />
              <span>{nationalData.totalSkus.toLocaleString(getActiveLocale())} SKUs</span>
            </span>
            <div className="flex items-center gap-1 text-[8px] font-mono text-slate-400">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            </div>
          </div>
        </div>

        {/* KPI 2: VALOR DO INVENTÁRIO (EURO €) ou TOTAL RECEBIDO (OPERACIONAL) */}
        <div className="glass-panel kpi-glass-card rounded-2xl p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                {canViewFinancials ? t('shell.inventoryValueUpper') : t('shell.totalReceivedUpper')}
              </span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono mt-1 leading-tight">
              {canViewFinancials ? formatEur(nationalData.totalValEur, 2) : `${nationalData.totalEntradasQty.toLocaleString(getActiveLocale())} un`}
            </div>
            {canViewFinancials && nationalData.linhasSemValor > 0 && (
              <span className="text-[9px] font-bold text-amber-600 dark:text-amber-400 block mt-0.5">
                ⚠️ {nationalData.linhasSemValor} {t('shell.rowsMissingTotalPrice')}</span>
            )}
          </div>
          <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
              <span>{canViewFinancials ? formatCompactEur(nationalData.totalValEur) : `${entradas.length} guias`}</span>
            </span>
            <span className="text-[9px] font-mono text-slate-400">
              {canViewFinancials ? 'Google Sheets (EUR)' : t('shell.consolidatedMz')}
            </span>
          </div>
        </div>

        {/* KPI 3: CUSTO DAS SAÍDAS ou TOTAL EXPEDIDO (OPERACIONAL) */}
        <div className="glass-panel kpi-glass-card rounded-2xl p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                {canViewFinancials ? t('shell.exitsCostUpper') : t('shell.totalDispatchedUpper')}
              </span>
              <ArrowDownLeft className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono mt-1 leading-tight">
              {canViewFinancials ? formatEur(nationalData.totalSaidasValEur) : `${nationalData.totalSaidasQty.toLocaleString(getActiveLocale())} un`}
            </div>
          </div>
          <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
              {saidas.length} {t('shell.movementsLower')}</span>
            <span className="text-[9px] font-mono text-amber-600 dark:text-amber-400 font-bold">
              {t('shell.consolidatedMz')}</span>
          </div>
        </div>

        {/* KPI 4: ITENS CRÍTICOS (STOCK ZERO) */}
        <div className="glass-panel kpi-glass-card rounded-2xl p-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                {t('shell.criticalItemsUpper')}</span>
              <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <div className="text-lg sm:text-xl font-black text-rose-600 dark:text-rose-400 font-mono mt-1 leading-tight">
              {nationalData.totalZeroCount}
            </div>
          </div>
          <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-0.5">
              <ArrowDown className="w-3 h-3" />
              <span>{nationalData.totalLowCount} {t('shell.inLowAlert')}</span>
            </span>
            <span className="text-[9px] font-mono text-rose-500 font-semibold">
              {t('shell.stockout')}</span>
          </div>
        </div>

        {/* KPI 5: RDAs PENDENTES */}
        <div className="glass-panel kpi-glass-card rounded-2xl p-3 flex flex-col justify-between col-span-2 sm:col-span-1">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">
                {t('shell.pendingRdasUpper')}</span>
              <Truck className="w-3.5 h-3.5 text-orange-500" />
            </div>
            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white font-mono mt-1 leading-tight">
              {nationalData.totalPendingRda}
            </div>
          </div>
          <div className="flex items-center justify-between mt-2.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
              {nationalData.lateRda} {t('shell.over30Days')}</span>
            <span className="text-[9px] font-mono text-slate-400">
              {t('shell.openOrders')}</span>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 2: TAXA DE OCUPAÇÃO FÍSICA DOS 3 ARMAZÉNS COM CORES EXCLUSIVAS
      ─────────────────────────────────────────────────────────────────── */}
      <div className="glass-panel rounded-2xl p-3">
        <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-slate-100 dark:border-slate-800 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-amber-500" />
            <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {t('shell.warehouseOccupancyRate')}</h2>
            <span className="text-[10px] text-slate-400 hidden sm:inline">
              {t('shell.installedCapVsSkus')}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono">
            <span className="text-slate-400 hidden sm:inline">{t('shell.mozambiqueAvgColon')}</span>
            <span className="font-bold text-slate-700 dark:text-slate-300">
              {nationalData.totalSkus.toLocaleString(getActiveLocale())} / {nationalData.capacity.toLocaleString(getActiveLocale())} itens
            </span>
            <span className="px-2 py-0.5 rounded-full font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
              {nationalData.rate}%
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {/* Card Ocupação Pemba - Azul */}
          <div className="p-3 rounded-xl bg-blue-50/40 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-900/60 flex flex-col justify-between hover:shadow-xs transition relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-blue-600" />
            <div className="flex items-center justify-between mb-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0 shadow-xs" />
                <div>
                  <span className="font-black text-xs text-slate-900 dark:text-white">Pemba</span>
                  <span className="text-[9px] text-slate-400 block">{t('shell.hqCaboDelgado')}</span>
                </div>
              </div>
              <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${warehouseData.PEMBA.theme.badgeClass}`}>
                {warehouseData.PEMBA.rate >= 85 ? t('shell.highOccupancy') : t('dynamic.status.operational')}
              </span>
            </div>

            <div className="my-1.5">
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-[9px] font-bold uppercase text-slate-400">{t('shell.occupancyItemsColon')}</span>
                <span className="text-lg font-black font-mono text-blue-600 dark:text-blue-400 leading-none">
                  {warehouseData.PEMBA.rate}%
                </span>
              </div>
              <div className="w-full bg-blue-100 dark:bg-blue-950/60 h-2 rounded-full overflow-hidden">
                <div
                  className="progress-bar-reveal bg-blue-600 h-full rounded-full transition-all duration-700 ease-out shadow-2xs"
                  style={{ width: `${warehouseData.PEMBA.rate}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400 pt-1.5 border-t border-blue-100 dark:border-blue-900/50">
              <span>{t('shell.itemsColon')} <strong className="text-slate-900 dark:text-white">{warehouseData.PEMBA.skus.toLocaleString(getActiveLocale())}</strong></span>
              <span>Cap: <strong>{warehouseData.PEMBA.capacity.toLocaleString(getActiveLocale())}</strong> itens</span>
            </div>
          </div>

          {/* Card Ocupação Afungi - Roxo */}
          <div className="p-3 rounded-xl bg-purple-50/40 dark:bg-purple-950/20 border border-purple-200/80 dark:border-purple-900/60 flex flex-col justify-between hover:shadow-xs transition relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-purple-600" />
            <div className="flex items-center justify-between mb-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0 shadow-xs" />
                <div>
                  <span className="font-black text-xs text-slate-900 dark:text-white">Afungi</span>
                  <span className="text-[9px] text-slate-400 block">{t('shell.palmaLngFront')}</span>
                </div>
              </div>
              <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${warehouseData.AFUNGI.theme.badgeClass}`}>
                {warehouseData.AFUNGI.rate > 0 ? t('shell.activeSite') : t('shell.freeCapacity')}
              </span>
            </div>

            <div className="my-1.5">
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-[9px] font-bold uppercase text-slate-400">{t('shell.occupancyItemsColon')}</span>
                <span className="text-lg font-black font-mono text-purple-600 dark:text-purple-400 leading-none">
                  {warehouseData.AFUNGI.rate}%
                </span>
              </div>
              <div className="w-full bg-purple-100 dark:bg-purple-950/60 h-2 rounded-full overflow-hidden">
                <div
                  className="progress-bar-reveal bg-purple-600 h-full rounded-full transition-all duration-700 ease-out shadow-2xs"
                  style={{ width: `${Math.max(warehouseData.AFUNGI.rate, 2)}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400 pt-1.5 border-t border-purple-100 dark:border-purple-900/50">
              <span>{t('shell.itemsColon')} <strong className="text-slate-900 dark:text-white">{warehouseData.AFUNGI.skus.toLocaleString(getActiveLocale())}</strong></span>
              <span>Cap: <strong>{warehouseData.AFUNGI.capacity.toLocaleString(getActiveLocale())}</strong> itens</span>
            </div>
          </div>

          {/* Card Ocupação Maputo - Verde */}
          <div className="p-3 rounded-xl bg-emerald-50/40 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/60 flex flex-col justify-between hover:shadow-xs transition relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-600" />
            <div className="flex items-center justify-between mb-1.5 pt-0.5">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0 shadow-xs" />
                <div>
                  <span className="font-black text-xs text-slate-900 dark:text-white">Maputo</span>
                  <span className="text-[9px] text-slate-400 block">{t('shell.southLogisticsHub')}</span>
                </div>
              </div>
              <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border ${warehouseData.MAPUTO.theme.badgeClass}`}>
                {warehouseData.MAPUTO.rate > 0 ? t('shell.operationalHub') : t('shell.freeCapacity')}
              </span>
            </div>

            <div className="my-1.5">
              <div className="flex items-baseline justify-between mb-1">
                <span className="text-[9px] font-bold uppercase text-slate-400">{t('shell.occupancyItemsColon')}</span>
                <span className="text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 leading-none">
                  {warehouseData.MAPUTO.rate}%
                </span>
              </div>
              <div className="w-full bg-emerald-100 dark:bg-emerald-950/60 h-2 rounded-full overflow-hidden">
                <div
                  className="progress-bar-reveal bg-emerald-600 h-full rounded-full transition-all duration-700 ease-out shadow-2xs"
                  style={{ width: `${Math.max(warehouseData.MAPUTO.rate, 2)}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 dark:text-slate-400 pt-1.5 border-t border-emerald-100 dark:border-emerald-900/50">
              <span>{t('shell.itemsColon')} <strong className="text-slate-900 dark:text-white">{warehouseData.MAPUTO.skus.toLocaleString(getActiveLocale())}</strong></span>
              <span>Cap: <strong>{warehouseData.MAPUTO.capacity.toLocaleString(getActiveLocale())}</strong> itens</span>
            </div>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 3: COMPARATIVO FINANCEIRO + DISTRIBUIÇÃO DONUT
      ─────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Tabela Comparativo Financeiro */}
        <div className="lg:col-span-8 glass-panel rounded-2xl p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <div>
              <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-500" />
                <span>{t('shell.financialOpComparison')}</span>
              </h2>
              <p className="text-[10px] text-slate-400">
                {t('shell.unifiedDbRealTimeEur')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('global_stock')}
              className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>{t('shell.viewGlobalInventory')}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[11px]">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[9px] font-black uppercase text-slate-400">
                  <th className="pb-2">{t('shell.warehouseUpper')}</th>
                  <th className="pb-2 text-right">{canViewFinancials ? t('shell.stockValueUpper') : t('shell.stockUnitsUpper')}</th>
                  <th className="pb-2 text-right">{canViewFinancials ? t('shell.entriesCostUpper') : t('shell.entriesUnitsUpper')}</th>
                  <th className="pb-2 text-right">{canViewFinancials ? t('shell.exitsCostShortUpper') : t('shell.exitsUnitsUpper')}</th>
                  <th className="pb-2 text-right">SKUS</th>
                  <th className="pb-2 text-right">{t('shell.criticalUpper')}</th>
                  <th className="pb-2 text-right">{t('shell.occupancyUpper')}</th>
                  <th className="pb-2 pl-3 w-28">{canViewFinancials ? t('shell.pctValue') : t('shell.pctItems')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono text-[10px]">
                {/* Linha Pemba - Azul */}
                <tr className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition">
                  <td className="py-2.5 font-sans font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                    <div>
                      <span>Pemba</span>
                      <span className="text-[8px] text-slate-400 block font-normal">Cabo Delgado</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-right font-black text-blue-600 dark:text-blue-400">
                    {canViewFinancials ? formatEur(warehouseData.PEMBA.valEur) : `${warehouseData.PEMBA.stockQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.PEMBA.entradasValEur) : `${warehouseData.PEMBA.entradasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.PEMBA.saidasValEur) : `${warehouseData.PEMBA.saidasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">{warehouseData.PEMBA.skus}</td>
                  <td className="py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                    {warehouseData.PEMBA.zeroCount}
                  </td>
                  <td className="py-2.5 text-right font-bold text-blue-600 dark:text-blue-400">
                    {warehouseData.PEMBA.rate}%
                  </td>
                  <td className="py-2.5 pl-3">
                    <div className="flex items-center gap-1.5">
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div
                          className="progress-bar-reveal bg-blue-600 h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: `${warehouseData.PEMBA.sharePct}%` }}
                        />
                      </div>
                      <span className="text-[9px] font-sans font-bold text-slate-600 dark:text-slate-300 w-8 text-right">
                        {warehouseData.PEMBA.sharePct.toFixed(0)}%
                      </span>
                    </div>
                  </td>
                </tr>

                {/* Linha Afungi - Roxo */}
                <tr className="hover:bg-purple-50/40 dark:hover:bg-purple-950/20 transition">
                  <td className="py-2.5 font-sans font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
                    <div>
                      <span>Afungi</span>
                      <span className="text-[8px] text-slate-400 block font-normal">{t('syncLogs.afungiBadge')}</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-right font-black text-purple-600 dark:text-purple-400">
                    {canViewFinancials ? formatEur(warehouseData.AFUNGI.valEur) : `${warehouseData.AFUNGI.stockQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.AFUNGI.entradasValEur) : `${warehouseData.AFUNGI.entradasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.AFUNGI.saidasValEur) : `${warehouseData.AFUNGI.saidasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">{warehouseData.AFUNGI.skus}</td>
                  <td className="py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                    {warehouseData.AFUNGI.zeroCount}
                  </td>
                  <td className="py-2.5 text-right font-bold text-purple-600 dark:text-purple-400">
                    {warehouseData.AFUNGI.rate}%
                  </td>
                  <td className="py-2.5 pl-3">
                    <div className="flex items-center gap-1.5">
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div
                          className="progress-bar-reveal bg-purple-600 h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: `${Math.max(warehouseData.AFUNGI.sharePct, 2)}%` }}
                        />
                      </div>
                      <span className="text-[9px] font-sans font-bold text-slate-600 dark:text-slate-300 w-8 text-right">
                        {warehouseData.AFUNGI.sharePct.toFixed(0)}%
                      </span>
                    </div>
                  </td>
                </tr>

                {/* Linha Maputo - Verde */}
                <tr className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition">
                  <td className="py-2.5 font-sans font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0" />
                    <div>
                      <span>Maputo</span>
                      <span className="text-[8px] text-slate-400 block font-normal">{t('shell.southBase')}</span>
                    </div>
                  </td>
                  <td className="py-2.5 text-right font-black text-emerald-600 dark:text-emerald-400">
                    {canViewFinancials ? formatEur(warehouseData.MAPUTO.valEur) : `${warehouseData.MAPUTO.stockQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.MAPUTO.entradasValEur) : `${warehouseData.MAPUTO.entradasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">
                    {canViewFinancials ? formatEur(warehouseData.MAPUTO.saidasValEur) : `${warehouseData.MAPUTO.saidasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right">{warehouseData.MAPUTO.skus}</td>
                  <td className="py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                    {warehouseData.MAPUTO.zeroCount}
                  </td>
                  <td className="py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                    {warehouseData.MAPUTO.rate}%
                  </td>
                  <td className="py-2.5 pl-3">
                    <div className="flex items-center gap-1.5">
                      <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div
                          className="progress-bar-reveal bg-emerald-600 h-full rounded-full transition-all duration-700 ease-out"
                          style={{ width: `${Math.max(warehouseData.MAPUTO.sharePct, 2)}%` }}
                        />
                      </div>
                      <span className="text-[9px] font-sans font-bold text-slate-600 dark:text-slate-300 w-8 text-right">
                        {warehouseData.MAPUTO.sharePct.toFixed(0)}%
                      </span>
                    </div>
                  </td>
                </tr>

                {/* Total Moçambique */}
                <tr className="border-t-2 border-slate-200 dark:border-slate-700 font-bold bg-slate-50/70 dark:bg-slate-800/40">
                  <td className="py-2.5 font-sans font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                    <span>{t('shell.totalMozambique')}</span>
                  </td>
                  <td className="py-2.5 text-right font-black text-slate-900 dark:text-white">
                    {canViewFinancials ? formatEur(nationalData.totalValEur) : `${nationalData.totalStockQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right font-black">
                    {canViewFinancials ? formatEur(nationalData.totalEntradasValEur) : `${nationalData.totalEntradasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right font-black">
                    {canViewFinancials ? formatEur(nationalData.totalSaidasValEur) : `${nationalData.totalSaidasQty.toLocaleString(getActiveLocale())} un`}
                  </td>
                  <td className="py-2.5 text-right font-black">{nationalData.totalSkus}</td>
                  <td className="py-2.5 text-right font-black text-rose-600 dark:text-rose-400">
                    {nationalData.totalZeroCount}
                  </td>
                  <td className="py-2.5 text-right font-black text-amber-600 dark:text-amber-400">
                    {nationalData.rate}%
                  </td>
                  <td className="py-2.5 pl-3 font-sans font-black text-slate-900 dark:text-white">
                    100%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* Gráfico Donut de Distribuição */}
        <div className="lg:col-span-4 glass-panel rounded-2xl p-3.5 flex flex-col justify-between">
          <div>
            <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {t('shell.warehouseDistribution')}</h2>
            <p className="text-[10px] text-slate-400">{t('shell.shareOfTotalValueDesc')}</p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 py-3 my-auto">
            {/* Donut Chart via Recharts */}
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutChartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={36}
                    outerRadius={54}
                    paddingAngle={3}
                    dataKey="value"
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={650}
                    animationEasing="ease-out"
                  >
                    {donutChartData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: any, name: any) => [formatEur(Number(val)), name]}
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '0.5rem',
                      color: '#fff',
                      fontSize: '10px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-[11px] font-black font-mono text-slate-900 dark:text-white leading-tight">
                  {formatCompactEur(nationalData.totalValEur)}
                </span>
                <span className="text-[8px] font-semibold text-slate-400 uppercase">total</span>
              </div>
            </div>

            {/* Legenda com Cores Específicas */}
            <div className="space-y-2 text-[10px] w-full sm:w-auto">
              {/* Pemba */}
              <div className="flex items-center justify-between gap-3 p-1 rounded-md hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300 font-bold">Pemba</span>
                </div>
                <div className="text-right font-mono">
                  <span className="font-black text-blue-600 dark:text-blue-400">
                    {warehouseData.PEMBA.sharePct.toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Afungi */}
              <div className="flex items-center justify-between gap-3 p-1 rounded-md hover:bg-purple-50/50 dark:hover:bg-purple-950/30 transition">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300 font-bold">Afungi</span>
                </div>
                <div className="text-right font-mono">
                  <span className="font-black text-purple-600 dark:text-purple-400">
                    {warehouseData.AFUNGI.sharePct.toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Maputo */}
              <div className="flex items-center justify-between gap-3 p-1 rounded-md hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30 transition">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shrink-0" />
                  <span className="text-slate-700 dark:text-slate-300 font-bold">Maputo</span>
                </div>
                <div className="text-right font-mono">
                  <span className="font-black text-emerald-600 dark:text-emerald-400">
                    {warehouseData.MAPUTO.sharePct.toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 flex items-center justify-between">
            <span>{t('shell.consolidatedDb')}</span>
            <span className="font-bold text-slate-600 dark:text-slate-300">{nationalData.totalSkus} {t('shell.totalSkus')}</span>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 4: OS 3 CARTÕES DETALHADOS COM CORES DISTINTAS POR ARMAZÉM
      ─────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* ===============================================================
            CARD 1: ARMAZÉM DE PEMBA (AZUL ROYAL)
        ================================================================ */}
        <div className="glass-panel kpi-glass-card border-blue-200/80 dark:border-blue-500/25 rounded-2xl p-3.5 flex flex-col justify-between relative overflow-hidden">
          {/* Barra superior de destaque em azul */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-600 to-indigo-600" />

          <div>
            <div className="flex items-start justify-between pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xl">🏛️</span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>Pemba</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      Sede
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400">{t('shell.caboDelgadoProj8900')}</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-blue-50 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                {t('dynamic.status.operational')}</span>
            </div>

            <div className="mt-3 p-2.5 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40">
              <span className="text-[9px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400 block">
                {t('shell.stockValuationEurUpper')}</span>
              <div className="text-lg font-black font-mono text-blue-700 dark:text-blue-300 leading-tight mt-0.5">
                {formatEur(warehouseData.PEMBA.valEur, 2)}
              </div>
              <div className="text-[9px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                <span>{t('shell.nationalShareColon')} <strong>{warehouseData.PEMBA.sharePct.toFixed(1)}%</strong></span>
                <span>{t('shell.occupancyColon')} <strong>{warehouseData.PEMBA.rate}%</strong></span>
              </div>
            </div>

            {/* 6 KPIs Rápidos de Pemba */}
            <div className="grid grid-cols-3 gap-1.5 mt-2.5 text-center text-[10px]">
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.stock')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">
                  {warehouseData.PEMBA.stockQty.toLocaleString(getActiveLocale())}
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">SKUs</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.PEMBA.skus}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('shell.critical')}</span>
                <span className="font-black font-mono text-rose-600 dark:text-rose-400">{warehouseData.PEMBA.zeroCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.entrada')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.PEMBA.entradasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.saida')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.PEMBA.saidasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">RDAs PB</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.PEMBA.rdaCount}</span>
              </div>
            </div>

            {/* Categorias Principais com Tons de Azul */}
            <div className="mt-3">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.topCatPemba')}</span>
              <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 mb-1.5">
                {warehouseData.PEMBA.categories.map((c, i) => (
                  <div key={i} style={{ width: `${c.pct}%`, backgroundColor: c.cor }} />
                ))}
              </div>
              <div className="space-y-1 text-[10px]">
                {warehouseData.PEMBA.categories.map((c, i) => (
                  <div key={i} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate max-w-[150px]">
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c.cor }} />
                      <span className="truncate">{c.nome}</span>
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">{c.valorFmt}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Itens Críticos de Pemba */}
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.stockoutsCriticalUpper')}</span>
              <div className="space-y-1 text-[10px]">
                {warehouseData.PEMBA.criticalItems.map((item, i) => (
                  <div key={i} className="flex items-center justify-between py-0.5">
                    <div className="truncate pr-2">
                      <div className="font-bold text-slate-800 dark:text-slate-200 truncate">{item.nome}</div>
                      <div className="text-[9px] text-slate-400 font-mono">{item.codigo} {t('shell.dotQtyColon')} {item.qtd}</div>
                    </div>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-600 border border-rose-200 shrink-0">
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenLocalWarehouse('PEMBA')}
            className="mt-3.5 w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-[11px] rounded-xl shadow-xs shadow-blue-500/20 transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{t('shell.accessPemba')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* ===============================================================
            CARD 2: ARMAZÉM DE AFUNGI (ROXO VIOLETA)
        ================================================================ */}
        <div className="glass-panel kpi-glass-card border-purple-200/80 dark:border-purple-500/25 rounded-2xl p-3.5 flex flex-col justify-between relative overflow-hidden">
          {/* Barra superior de destaque em roxo */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-purple-600 to-fuchsia-600" />

          <div>
            <div className="flex items-start justify-between pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xl">🌊</span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>Afungi</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                      GNL
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400">{t('shell.palmaWorkFront')}</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-purple-50 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                {t('shell.operationalSite')}</span>
            </div>

            <div className="mt-3 p-2.5 rounded-xl bg-purple-50/50 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40">
              <span className="text-[9px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400 block">
                {t('shell.stockValuationEurUpper')}</span>
              <div className="text-lg font-black font-mono text-purple-700 dark:text-purple-300 leading-tight mt-0.5">
                {formatEur(warehouseData.AFUNGI.valEur, 2)}
              </div>
              <div className="text-[9px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                <span>{t('shell.nationalShareColon')} <strong>{warehouseData.AFUNGI.sharePct.toFixed(1)}%</strong></span>
                <span>{t('shell.occupancyColon')} <strong>{warehouseData.AFUNGI.rate}%</strong></span>
              </div>
            </div>

            {/* 6 KPIs Rápidos de Afungi */}
            <div className="grid grid-cols-3 gap-1.5 mt-2.5 text-center text-[10px]">
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.stock')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">
                  {warehouseData.AFUNGI.stockQty.toLocaleString(getActiveLocale())}
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">SKUs</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.AFUNGI.skus}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('shell.critical')}</span>
                <span className="font-black font-mono text-rose-600 dark:text-rose-400">{warehouseData.AFUNGI.zeroCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.entrada')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.AFUNGI.entradasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.saida')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.AFUNGI.saidasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('shell.equipment')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.AFUNGI.equipamentosCount}</span>
              </div>
            </div>

            {/* Categorias Principais com Tons de Roxo */}
            <div className="mt-3">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.topCatAfungi')}</span>
              <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 mb-1.5">
                {warehouseData.AFUNGI.categories.length > 0 ? (
                  warehouseData.AFUNGI.categories.map((c, i) => (
                    <div key={i} style={{ width: `${c.pct}%`, backgroundColor: c.cor }} />
                  ))
                ) : (
                  <div className="w-full bg-purple-200 dark:bg-purple-900" />
                )}
              </div>
              <div className="space-y-1 text-[10px]">
                {warehouseData.AFUNGI.categories.length > 0 ? (
                  warehouseData.AFUNGI.categories.map((c, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate max-w-[150px]">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c.cor }} />
                        <span className="truncate">{c.nome}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">{c.valorFmt}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-[9px] text-slate-400 py-1">
                    {t('shell.afungiDesc')}</div>
                )}
              </div>
            </div>

            {/* Informações de Apoio da Frente de Obra */}
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.logisticsFleetUpper')}</span>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-[10px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('shell.palmaYardColon')}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{warehouseData.AFUNGI.equipamentosCount} ativos</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('shell.afPurchaseOrders')}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{warehouseData.AFUNGI.rdaCount} registradas</span>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenLocalWarehouse('AFUNGI')}
            className="mt-3.5 w-full py-2 bg-purple-600 hover:bg-purple-700 text-white font-black text-[11px] rounded-xl shadow-xs shadow-purple-500/20 transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{t('shell.accessAfungi')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* ===============================================================
            CARD 3: ARMAZÉM DE MAPUTO (VERDE ESMERALDA)
        ================================================================ */}
        <div className="glass-panel kpi-glass-card border-emerald-200/80 dark:border-emerald-500/25 rounded-2xl p-3.5 flex flex-col justify-between relative overflow-hidden">
          {/* Barra superior de destaque em verde */}
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-600 to-teal-600" />

          <div>
            <div className="flex items-start justify-between pt-1">
              <div className="flex items-center gap-2">
                <span className="text-xl">🏙️</span>
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>Maputo</span>
                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                      Sul
                    </span>
                  </h3>
                  <p className="text-[10px] text-slate-400">{t('shell.maputoCityHub')}</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-50 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                {t('shell.southCentralBase')}</span>
            </div>

            <div className="mt-3 p-2.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-100 dark:border-emerald-900/40">
              <span className="text-[9px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block">
                {t('shell.stockValuationEurUpper')}</span>
              <div className="text-lg font-black font-mono text-emerald-700 dark:text-emerald-300 leading-tight mt-0.5">
                {formatEur(warehouseData.MAPUTO.valEur, 2)}
              </div>
              <div className="text-[9px] text-slate-500 dark:text-slate-400 mt-1 flex items-center justify-between">
                <span>{t('shell.nationalShareColon')} <strong>{warehouseData.MAPUTO.sharePct.toFixed(1)}%</strong></span>
                <span>{t('shell.occupancyColon')} <strong>{warehouseData.MAPUTO.rate}%</strong></span>
              </div>
            </div>

            {/* 6 KPIs Rápidos de Maputo */}
            <div className="grid grid-cols-3 gap-1.5 mt-2.5 text-center text-[10px]">
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.stock')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">
                  {warehouseData.MAPUTO.stockQty.toLocaleString(getActiveLocale())}
                </span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">SKUs</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.MAPUTO.skus}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('shell.critical')}</span>
                <span className="font-black font-mono text-rose-600 dark:text-rose-400">{warehouseData.MAPUTO.zeroCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.entrada')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.MAPUTO.entradasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('bottomNav.saida')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.MAPUTO.saidasCount}</span>
              </div>
              <div className="bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                <span className="text-[8px] uppercase font-bold text-slate-400 block">{t('shell.purchasesMp')}</span>
                <span className="font-black font-mono text-slate-900 dark:text-white">{warehouseData.MAPUTO.rdaCount}</span>
              </div>
            </div>

            {/* Categorias Principais com Tons de Verde */}
            <div className="mt-3">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.topCatMaputo')}</span>
              <div className="w-full h-1.5 rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800 mb-1.5">
                {warehouseData.MAPUTO.categories.length > 0 ? (
                  warehouseData.MAPUTO.categories.map((c, i) => (
                    <div key={i} style={{ width: `${c.pct}%`, backgroundColor: c.cor }} />
                  ))
                ) : (
                  <div className="w-full bg-emerald-200 dark:bg-emerald-900" />
                )}
              </div>
              <div className="space-y-1 text-[10px]">
                {warehouseData.MAPUTO.categories.length > 0 ? (
                  warehouseData.MAPUTO.categories.map((c, i) => (
                    <div key={i} className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate max-w-[150px]">
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: c.cor }} />
                        <span className="truncate">{c.nome}</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">{c.valorFmt}</span>
                    </div>
                  ))
                ) : (
                  <div className="text-[9px] text-slate-400 py-1">
                    {t('shell.maputoHubDesc')}</div>
                )}
              </div>
            </div>

            {/* Apoio ao Fornecimento Local */}
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block mb-1">
                {t('shell.purchasesSouthTransit')}</span>
              <div className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-[10px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('shell.localPurchaseOrders')}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{warehouseData.MAPUTO.rdaCount} ordens</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('shell.logisticsPointColon')}</span>
                  <span className="font-bold text-slate-900 dark:text-white">{t('shell.portMaputoCentral')}</span>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenLocalWarehouse('MAPUTO')}
            className="mt-3.5 w-full py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] rounded-xl shadow-xs shadow-emerald-500/20 transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>{t('shell.accessMaputo')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 5: GRÁFICO COMPARATIVO DE VOLUME: ENTRADAS VS SAÍDAS & DIAGNÓSTICO DE GARGALOS LOGÍSTICOS
          Compara visualmente o volume total entre Pemba, Afungi e Maputo para identificar gargalos num único olhar
      ─────────────────────────────────────────────────────────────────── */}
      <div className="glass-panel rounded-2xl p-4 space-y-4">
        {/* Cabeçalho com Título, Subtítulo e Seletor de Modo de Volume */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
              <h2 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wider">
                {t('shell.comparativeVolumeTitle')}</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                {t('shell.logisticsBottlenecksDiag')}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('shell.visualFlowCompDesc')}</p>
          </div>

          {/* Seletor de Modo: Volume de Unidades | Nº de Transações | Volume Financeiro */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl text-[11px] font-bold shrink-0 self-start md:self-auto border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setVolumeChartMode('volume')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                volumeChartMode === 'volume'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Boxes className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('shell.qtyUnits')}</span>
            </button>
            <button
              type="button"
              onClick={() => setVolumeChartMode('count')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                volumeChartMode === 'count'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-blue-600" />
              <span>{t('shell.transactionsSlips')}</span>
            </button>
            <button
              type="button"
              onClick={() => setVolumeChartMode('value')}
              className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                volumeChartMode === 'value'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-black'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5 text-purple-600" />
              <span>{t('shell.valueInKEur')}</span>
            </button>
          </div>
        </div>

        {/* Faixa Executiva de Diagnóstico de Gargalos Logísticos */}
        <div className="p-3 rounded-xl bg-linear-to-r from-slate-50 via-slate-100/60 to-slate-50 dark:from-slate-800/60 dark:via-slate-800/40 dark:to-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
          <div className="flex items-start gap-2.5">
            <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0 mt-0.5 sm:mt-0">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <span className="font-black text-slate-900 dark:text-white mr-1.5">{t('shell.opDiagnosticMz')}</span>
              <span className="text-slate-600 dark:text-slate-300">{bottlenecksAnalysis.summary}</span>
            </div>
          </div>
          {bottlenecksAnalysis.retentionWh && (
            <button
              type="button"
              onClick={() => onOpenTransferModal(undefined, bottlenecksAnalysis.retentionWh?.key)}
              className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline px-2.5 py-1 rounded-lg bg-emerald-100/70 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 shrink-0 self-start sm:self-auto cursor-pointer flex items-center gap-1"
            >
              <Truck className="w-3.5 h-3.5" />
              <span>{t('shell.relieveBottleneckTransfer')}</span>
            </button>
          )}
        </div>

        {/* Layout Principal: Gráfico de Barras à Esquerda e 3 Cartões de Diagnóstico à Direita */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          {/* Lado Esquerdo: Gráfico de Barras de Alto Desempenho */}
          <div className="xl:col-span-7 bg-slate-50/70 dark:bg-slate-850/60 border border-slate-200/70 dark:border-slate-800/80 rounded-xl p-3.5 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <span>{t('shell.directVisualComp')}</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-black">{t('shell.iconEntries')}</span>
                <span className="text-slate-400">vs</span>
                <span className="text-orange-600 dark:text-orange-400 font-black">{t('shell.iconExits')}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-500 bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700">
                {volumeChartMode === 'volume' ? t('shell.physicalUnits') : volumeChartMode === 'count' ? t('shell.slipsCount') : t('shell.kEurCumulative')}
              </span>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barChartData} margin={{ top: 12, right: 16, left: -10, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.1} vertical={false} />
                  <XAxis
                    dataKey="armazem"
                    tick={{ fontSize: 11, fill: '#64748b', fontWeight: 700 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || !payload.length) return null;
                      const d = payload[0].payload;
                      const net = d.entradasQty - d.saidasQty;
                      return (
                        <div className="bg-slate-950 text-white border border-slate-800 p-2.5 rounded-xl shadow-xl text-xs space-y-1.5 font-sans min-w-[210px]">
                          <div className="flex items-center justify-between border-b border-slate-800 pb-1">
                            <span className="font-bold text-sm text-white">{d.armazem}</span>
                            <span className="text-[10px] font-mono text-slate-400">{d.key}</span>
                          </div>
                          <div className="text-[11px] font-semibold text-slate-300">
                            {d.statusBadge}
                          </div>
                          <div className="space-y-1 pt-1 text-[11px]">
                            <div className="flex items-center justify-between text-emerald-400">
                              <span>{t('shell.iconEntriesColon')}</span>
                              <span className="font-mono font-bold">
                                {d.entradasQty.toLocaleString(getActiveLocale())} {t('shell.unParen')}{d.entradasCount} {t('shell.slipsCloseDot')} {formatCompactEur(d.entradasValEur)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-orange-400">
                              <span>{t('shell.iconExitsColon')}</span>
                              <span className="font-mono font-bold">
                                {d.saidasQty.toLocaleString(getActiveLocale())} {t('shell.unParen')}{d.saidasCount} {t('shell.slipsCloseDot')} {formatCompactEur(d.saidasValEur)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between pt-1 border-t border-slate-800 text-slate-300 font-bold">
                              <span>{t('shell.netBalanceColon')}</span>
                              <span className={`font-mono ${net >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {net > 0 ? `+${net.toLocaleString(getActiveLocale())}` : net.toLocaleString(getActiveLocale())} un.
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="entradas"
                    name="Entradas"
                    fill="#0d9488"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                  <Bar
                    dataKey="saidas"
                    name="Saídas"
                    fill="#ea580c"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={650}
                    animationEasing="ease-out"
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center justify-between pt-2.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 font-medium">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#0d9488]" />
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {t('shell.nationalEntries')} {nationalData.totalEntradasQty ? nationalData.totalEntradasQty.toLocaleString(getActiveLocale()) : entradas.length} {t('shell.unParen')}{entradas.length} {t('shell.slipsClose')}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#ea580c]" />
                  <span className="font-bold text-slate-800 dark:text-slate-200">
                    {t('shell.nationalExitsColon')} {nationalData.totalSaidasQty ? nationalData.totalSaidasQty.toLocaleString(getActiveLocale()) : saidas.length} {t('shell.unParen')}{saidas.length} {t('shell.slipsClose')}</span>
                </div>
              </div>
              <span className="text-[10px] text-slate-400 hidden sm:inline">
                {t('shell.hoverBarsFlow')}</span>
            </div>
          </div>

          {/* Lado Direito: 3 Cartões de Diagnóstico de Gargalos (Pemba, Afungi, Maputo) */}
          <div className="xl:col-span-5 grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-1 gap-2.5">
            {bottlenecksAnalysis.list.map((b) => {
              const theme = getWarehouseTheme(b.key);
              return (
                <div
                  key={b.key}
                  className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-850/60 border border-slate-200/80 dark:border-slate-800/80 hover:border-slate-300 dark:hover:border-slate-700 transition flex flex-col justify-between"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded text-[9.5px] font-black border ${theme.badgeClass}`}>
                          {b.nome}
                        </span>
                        <span className="text-[10px] text-slate-400">{b.sub}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${b.badgeBg} ${b.badgeText} ${b.badgeBorder}`}>
                          {b.statusBadge}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenLocalWarehouse(b.key)}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition cursor-pointer"
                      title={`Aceder Armazém ${b.nome}`}
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
                    {b.statusDesc}
                  </p>

                  <div className="grid grid-cols-4 gap-1.5 pt-2 mt-2 border-t border-slate-200/70 dark:border-slate-800/80 text-[10px] font-mono">
                    <div>
                      <span className="text-slate-400 block text-[9px]">{t('bottomNav.entrada')}</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">
                        {b.entradasQty.toLocaleString(getActiveLocale())}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9px]">{t('bottomNav.saida')}</span>
                      <span className="font-bold text-orange-600 dark:text-orange-400">
                        {b.saidasQty.toLocaleString(getActiveLocale())}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9px]">Saldo</span>
                      <span className={`font-bold ${b.netQty >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {b.netQty > 0 ? `+${b.netQty.toLocaleString(getActiveLocale())}` : b.netQty.toLocaleString(getActiveLocale())}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[9px]">{t('shell.outflow')}</span>
                      <span className="font-bold text-slate-700 dark:text-slate-300">
                        {b.turnoverRatio}%
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 6: EVOLUÇÃO TEMPORAL HISTÓRICA (6 MESES) + TRANSFERÊNCIAS EM TRÂNSITO
      ─────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {/* Gráfico de Evolução Temporal com Linhas Distintas (Pemba Azul, Afungi Roxo, Maputo Verde) */}
        <div className="glass-panel rounded-2xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  {t('shell.historicalEvolutionLoc')}</h2>
                <p className="text-[10px] text-slate-400">
                  {t('shell.receiptsLast6mDesc')}</p>
              </div>
              <span className="text-[9px] font-mono text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">
                {t('shell.months6')}</span>
            </div>
          </div>

          <div className="h-44 w-full mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyChartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorPembaGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={WAREHOUSE_THEMES.PEMBA.primaryHex} stopOpacity={0.25} />
                    <stop offset="95%" stopColor={WAREHOUSE_THEMES.PEMBA.primaryHex} stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" opacity={0.1} vertical={false} />
                <XAxis dataKey="mes" tick={{ fontSize: 10, fill: '#64748b', fontWeight: 600 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 9, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  formatter={(val: any, name: any) => [`${val} k €`, name]}
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: '1px solid #334155',
                    borderRadius: '0.5rem',
                    color: '#fff',
                    fontSize: '10px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="pemba"
                  name="Pemba (Sede)"
                  stroke={WAREHOUSE_THEMES.PEMBA.primaryHex}
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#colorPembaGradient)"
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={650}
                  animationEasing="ease-out"
                />
                <Line
                  type="monotone"
                  dataKey="afungi"
                  name="Afungi"
                  stroke={WAREHOUSE_THEMES.AFUNGI.primaryHex}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={{ r: 2 }}
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={650}
                  animationEasing="ease-out"
                />
                <Line
                  type="monotone"
                  dataKey="maputo"
                  name="Maputo"
                  stroke={WAREHOUSE_THEMES.MAPUTO.primaryHex}
                  strokeWidth={2}
                  strokeDasharray="2 2"
                  dot={{ r: 2 }}
                  isAnimationActive={!prefersReducedMotion}
                  animationDuration={650}
                  animationEasing="ease-out"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="flex items-center justify-center gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 bg-blue-600 rounded-full" />
              <span>Pemba</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 border-t-2 border-dashed border-purple-600" />
              <span>Afungi</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-1 border-t-2 border-dotted border-emerald-600" />
              <span>Maputo</span>
            </div>
          </div>
        </div>

        {/* Card 3: Transferências em Trânsito com Rotas Coloridas */}
        <div className="glass-panel rounded-2xl p-3.5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
                  {t('shell.transfersInTransit')}</h2>
                <p className="text-[10px] text-slate-400">{t('shell.interWhRoutesDesc')}</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenTransferModal()}
                className="text-[10px] font-black text-amber-600 dark:text-amber-400 hover:underline cursor-pointer bg-amber-50 dark:bg-amber-950/60 px-2.5 py-1 rounded-lg border border-amber-200 dark:border-amber-800 shadow-2xs"
              >
                {t('shell.plusTransfer')}</button>
            </div>

            <div className="mt-2.5 space-y-2">
              {transferencias.length === 0 ? (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-slate-400 text-[11px]">
                  <Truck className="w-6 h-6 mx-auto mb-1 text-slate-300 dark:text-slate-600" />
                  <span>{t('shell.noShipmentsInTransit')}</span>
                  <button
                    type="button"
                    onClick={() => onOpenTransferModal()}
                    className="block mx-auto mt-1.5 font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    {t('shell.startStockTransfer')}</button>
                </div>
              ) : (
                transferencias.slice(0, 3).map((tr, idx) => {
                  const origTheme = getWarehouseTheme(tr.originWarehouse);
                  const destTheme = getWarehouseTheme(tr.destinationWarehouse);
                  const seqNum = tr.sequenceNumber || transferencias.length - idx;

                  return (
                    <div
                      key={tr.id}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span className={`px-1.5 py-0.2 rounded font-black text-[9px] border ${origTheme.badgeClass}`}>
                            {tr.originWarehouse}
                          </span>
                          <span className="text-slate-400">➔</span>
                          <span className={`px-1.5 py-0.2 rounded font-black text-[9px] border ${destTheme.badgeClass}`}>
                            {tr.destinationWarehouse}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                          {tr.quantity} {tr.unitM || 'UN'} · {tr.partNumber || tr.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedTransferVoucher({ transfer: tr, seq: seqNum })}
                          className="px-2 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/60 hover:bg-orange-100 dark:hover:bg-orange-900/60 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800 text-[10px] font-black flex items-center gap-1 transition cursor-pointer"
                          title={t('transferVoucher.viewVoucherBtn')}
                        >
                          <FileText className="w-3 h-3" />
                          <span>{t('transferVoucher.voucherShortBtn')}</span>
                        </button>
                        <span
                          className={`text-[9px] font-black px-2 py-0.5 rounded-full ${
                            tr.status === 'CONCLUIDO'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {tr.status}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[10px]">
            <span className="text-slate-400">{t('shell.mozambiqueLogistics')}</span>
            <button
              type="button"
              onClick={() => onNavigateTab('global_stock')}
              className="text-blue-600 dark:text-blue-400 font-bold hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>{t('shell.viewUnifiedStock')}</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────
          ROW 6: ÚLTIMAS MOVIMENTAÇÕES COM BADGES COLORIDOS POR ARMAZÉM
      ─────────────────────────────────────────────────────────────────── */}
      <div className="glass-panel rounded-2xl p-3.5">
        <div className="flex items-center justify-between mb-2.5 flex-wrap gap-2">
          <div>
            <h2 className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {t('shell.latestRecordedMovements')}</h2>
            <p className="text-[10px] text-slate-400">
              {t('shell.sheetsRecordsThreeWh')}</p>
          </div>

          <div className="flex items-center gap-2">
            {/* Filtro Rápido de Armazém nas Movimentações */}
            <div className="bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg flex items-center text-[10px] border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setMovementsFilter('ALL')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition ${
                  movementsFilter === 'ALL'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {t('common.all')}</button>
              <button
                type="button"
                onClick={() => setMovementsFilter('PEMBA')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition ${
                  movementsFilter === 'PEMBA'
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:text-blue-600'
                }`}
              >
                Pemba
              </button>
              <button
                type="button"
                onClick={() => setMovementsFilter('AFUNGI')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition ${
                  movementsFilter === 'AFUNGI'
                    ? 'bg-purple-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:text-purple-600'
                }`}
              >
                Afungi
              </button>
              <button
                type="button"
                onClick={() => setMovementsFilter('MAPUTO')}
                className={`px-2 py-0.5 rounded font-bold cursor-pointer transition ${
                  movementsFilter === 'MAPUTO'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:text-emerald-600'
                }`}
              >
                Maputo
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('entradas')}
              className="text-[10px] font-black text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer ml-1"
            >
              <span>{t('rdaTracking.viewAllParen')}{entradas.length + saidas.length})</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-[9px] font-black uppercase text-slate-400">
                <th className="pb-2">{t('shell.dateRecordUpper')}</th>
                <th className="pb-2">{t('shell.warehouseUpper')}</th>
                <th className="pb-2">TIPO</th>
                <th className="pb-2">{t('shell.itemMaterialUpper')}</th>
                <th className="pb-2">QTD</th>
                <th className="pb-2 text-right">{t('shell.costEurUpper')}</th>
                <th className="pb-2 text-right">{t('shell.userSupplierUpper')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {filteredMovements.map((mov) => {
                const whTheme = getWarehouseTheme(mov.armazem);

                return (
                  <tr key={mov.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                    <td className="py-2.5 font-mono text-slate-500 text-[10px]">{mov.data}</td>
                    <td className="py-2.5">
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black border ${whTheme.badgeClass}`}>
                        <span>{whTheme.icon}</span>
                        <span>{mov.armazem}</span>
                      </span>
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[9px] font-black ${
                          mov.tipo === 'Entrada'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {mov.tipo}
                      </span>
                    </td>
                    <td className="py-2.5 text-slate-800 dark:text-slate-200 truncate max-w-[280px]">
                      {mov.item}
                    </td>
                    <td className="py-2.5 font-mono font-bold text-slate-900 dark:text-white">{mov.qtd}</td>
                    <td className="py-2.5 font-mono font-bold text-right text-slate-900 dark:text-white">
                      {mov.custoEur}
                    </td>
                    <td className="py-2.5 text-right text-slate-600 dark:text-slate-400 truncate max-w-[150px]">
                      {mov.utilizador}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
        </motion.div>
      </AnimatePresence>

      <TransferVoucherModal
        isOpen={Boolean(selectedTransferVoucher)}
        onClose={() => setSelectedTransferVoucher(null)}
        transfer={selectedTransferVoucher?.transfer || null}
        fallbackSequence={selectedTransferVoucher?.seq}
      />
    </div>
  );
});

GlobalDashboardMZ.displayName = 'GlobalDashboardMZ';
