import { getActiveLocale } from '../i18n/formatters';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  Filter,
  History,
  Info,
  Layers,
  Search,
  Truck,
  Wrench,
} from 'lucide-react';
import {
  EntradaRecord,
  EquipamentoRecord,
  RDARecord,
  SaidaRecord,
  StockItem,
  UserRole,
} from '../types';
import {
  buildItemHistory,
  canHistoryUserViewEuroValues,
  exportItemHistoryExcel,
  exportItemHistoryPdf,
  formatItemHistorySummaryText,
  ItemHistoryMovement,
} from '../utils/stockItemHistory';
import { useLanguage } from '../i18n/LanguageContext';

export interface StockItemHistoryPanelProps {
  selectedItem: StockItem;
  entradas?: EntradaRecord[];
  saidas?: SaidaRecord[];
  rda?: RDARecord[];
  equipamentos?: EquipamentoRecord[];
  userRole: UserRole;
}

type HistoryTab = 'resumo' | 'cronologia' | 'equipamentos';
type PeriodFilter = '3m' | '6m' | '12m' | 'all';
type TypeFilter = 'all' | 'entradas' | 'saidas' | 'transferencias';

const PAGE_STEP = 20;

function formatQty(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}

function formatEurVal(n: number | null | undefined): string {
  if (n === null || n === undefined || n <= 0) return '—';
  return `€ ${n.toLocaleString(getActiveLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const StockItemHistoryPanel: React.FC<StockItemHistoryPanelProps> = ({
  selectedItem,
  entradas = [],
  saidas = [],
  rda = [],
  equipamentos = [],
  userRole,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<HistoryTab>('resumo');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [equipmentFilter, setEquipmentFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_STEP);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);
  const [openTooltipId, setOpenTooltipId] = useState<string | null>(null);

  const canViewEuro = canHistoryUserViewEuroValues(userRole);

  // Calcula apenas quando a ficha abre ou quando os dados do artigo mudam
  const history = useMemo(() => {
    return buildItemHistory(selectedItem, entradas, saidas, rda, equipamentos);
  }, [selectedItem, entradas, saidas, rda, equipamentos]);

  const { resumo, movimentos, equipamentos: equipGroups } = history;

  // Opções únicas de equipamento nos movimentos
  const equipmentOptions = useMemo(() => {
    const set = new Set<string>();
    let hasGeneral = false;
    movimentos.forEach((m) => {
      if (m.fleetNo) {
        set.add(m.fleetNo);
      } else if (m.qtdAssinada < 0) {
        hasGeneral = true;
      }
    });
    const list = Array.from(set).sort();
    return { list, hasGeneral };
  }, [movimentos]);

  // Filtragem da Cronologia
  const filteredMovements = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const cutoffMs =
      periodFilter === '3m'
        ? todayStart - 90 * 86400000
        : periodFilter === '6m'
        ? todayStart - 180 * 86400000
        : periodFilter === '12m'
        ? todayStart - 365 * 86400000
        : null;

    const q = searchQuery.trim().toLowerCase();

    return movimentos.filter((m) => {
      if (cutoffMs !== null) {
        if (m.timestamp === null || m.timestamp < cutoffMs) return false;
      }

      if (typeFilter === 'entradas') {
        if (!(m.tipo === 'ENTRADA' || (m.tipo === 'TRANSFERENCIA' && m.qtdAssinada > 0))) return false;
      } else if (typeFilter === 'saidas') {
        if (!(m.tipo === 'SAIDA' || (m.tipo === 'TRANSFERENCIA' && m.qtdAssinada < 0))) return false;
      } else if (typeFilter === 'transferencias') {
        if (m.tipo !== 'TRANSFERENCIA') return false;
      }

      if (equipmentFilter === '__GERAL__') {
        if (m.fleetNo || m.qtdAssinada >= 0) return false;
      } else if (equipmentFilter !== 'ALL') {
        if (m.fleetNo !== equipmentFilter) return false;
      }

      if (q) {
        const haystack = [
          m.dataStr,
          m.tipo,
          m.detalheResumo,
          m.rdaNo,
          m.poNo,
          m.fornecedor,
          m.localAquisicao,
          m.requisitante,
          m.fleetNo,
          m.assetNo,
          m.ordemTrabalho,
          m.tipoManutencao,
          m.projeto,
          m.commesseMoz,
          m.observacoes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [movimentos, periodFilter, typeFilter, equipmentFilter, searchQuery]);

  const visibleMovements = useMemo(
    () => filteredMovements.slice(0, visibleCount),
    [filteredMovements, visibleCount]
  );

  const handleResetFilters = () => {
    setPeriodFilter('all');
    setTypeFilter('all');
    setEquipmentFilter('ALL');
    setSearchQuery('');
    setVisibleCount(PAGE_STEP);
  };

  const handleCopySummary = async () => {
    const text = formatItemHistorySummaryText(history, canViewEuro);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      // Silencioso caso clipboard esteja bloqueado
    }
  };

  const renderMovementBadge = (m: ItemHistoryMovement) => {
    if (m.tipo === 'TRANSFERENCIA') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-200">
          <ArrowLeftRight className="w-2.5 h-2.5" />
          {t('b4b.transferCaps')}</span>
      );
    }
    if (m.tipo === 'ENTRADA') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200">
          <ArrowDownLeft className="w-2.5 h-2.5" />
          {t('ops.entryUpper')}</span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200">
        <ArrowUpRight className="w-2.5 h-2.5" />
        SAÍDA
      </span>
    );
  };

  const renderMovementDetail = (m: ItemHistoryMovement) => {
    if (m.qtdAssinada >= 0) {
      return (
        <div className="space-y-0.5 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-emerald-700 dark:text-emerald-300">
              {t('b4b.originColon')} {m.origem === 'RDA' ? t('bottomNav.rda') : m.origem === 'INVENTARIO' ? t('b4a.inventory') : m.origem === 'TRANSFERENCIA' ? t('dynamic.movement.transfer') : t('b4a.singleMisc')}
            </span>
            {m.rdaNo && m.rdaNo !== '—' && (
              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px] text-slate-800 dark:text-slate-200">
                {t('bottomNav.rda')} {m.rdaNo}
                {m.rdaStatus && m.rdaStatus !== '—' ? ` · ${m.rdaStatus}` : ''}
                {(m.rdaDataPedido && m.rdaDataPedido !== '—') || (m.rdaDataRececao && m.rdaDataRececao !== '—')
                  ? ` (${m.rdaDataPedido || '—'} → ${m.rdaDataRececao || '—'})`
                  : ''}
              </span>
            )}
            {m.poNo && m.poNo !== '—' && (
              <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400">PO: {m.poNo}</span>
            )}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2.5 gap-y-0.5">
            <span>{t('b4b.suppShortColon')} <strong className="text-slate-700 dark:text-slate-200">{m.fornecedor || '—'}</strong></span>
            <span>{t('b4b.acqSiteColon')} {m.localAquisicao || '—'}</span>
            <span>{t('b4b.opShortColon')} {m.typeOperation || '—'}</span>
            <span>Req: {m.requisitante || '—'}</span>
          </div>
          {m.equipamentoCompraNota && (
            <div className="text-[10px] font-semibold text-blue-700 dark:text-blue-300">
              {m.equipamentoCompraNota}
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="space-y-0.5 text-[11px] leading-snug text-slate-700 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1">
            <Truck className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
            {m.fleetNo
              ? m.assetNo
                ? `${m.fleetNo} (${m.assetNo})`
                : m.fleetNo
              : t('b4b.noEquipIndicatedGen')}
          </span>
          {m.ordemTrabalho && m.ordemTrabalho !== '—' && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px]">
              OT: {m.ordemTrabalho}
            </span>
          )}
          {m.tipoManutencao && m.tipoManutencao !== '—' && (
            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
              {m.tipoManutencao}
            </span>
          )}
        </div>
        {m.equipamentoInfo && m.equipamentoInfo !== '—' && (
          <div className="text-[10.5px] text-slate-600 dark:text-slate-300">
            {m.equipamentoInfo}
          </div>
        )}
        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2.5 gap-y-0.5">
          <span>{t('b4b.projCcColon')} <strong className="text-slate-700 dark:text-slate-200">{m.projeto || '—'}</strong></span>
          {m.commesseMoz && m.commesseMoz !== '—' && <span>Commesse: {m.commesseMoz}</span>}
          <span>Req: {m.requisitante || '—'}</span>
          {m.observacoes && <span>{t('b4b.obsShortColon')} {m.observacoes}</span>}
        </div>
      </div>
    );
  };

  const renderMetricLabel = (id: string, label: string, description: string) => {
    const isOpen = openTooltipId === id;
    return (
      <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
        <span>{label}</span>
        <span className="relative inline-flex items-center group">
          <button
            type="button"
            aria-label={`Explicação: ${label}. ${description}`}
            aria-expanded={isOpen}
            onClick={(e) => {
              e.stopPropagation();
              setOpenTooltipId((prev) => (prev === id ? null : id));
            }}
            onBlur={() => {
              setOpenTooltipId((prev) => (prev === id ? null : prev));
            }}
            className="text-slate-400 hover:text-blue-600 dark:text-slate-500 dark:hover:text-blue-400 focus:outline-none focus:text-blue-600 dark:focus:text-blue-400 transition-colors cursor-help p-0.5 rounded"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
          <span
            role="tooltip"
            className={`absolute left-0 bottom-full mb-1.5 w-64 max-w-[75vw] p-2.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-normal leading-relaxed shadow-xl border border-slate-700 z-30 pointer-events-none transition-all duration-150 ${
              isOpen
                ? 'opacity-100 visible translate-y-0'
                : 'opacity-0 invisible translate-y-1 group-hover:opacity-100 group-hover:visible group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:visible group-focus-within:translate-y-0'
            }`}
          >
            <strong className="block text-[10.5px] font-bold text-blue-300 mb-0.5">{label}</strong>
            <span>{description}</span>
          </span>
        </span>
      </span>
    );
  };

  return (
    <div className="p-3.5 sm:p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl space-y-3">
      {/* Cabeçalho e Ações de Exportação */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-700">
        <div className="flex items-center gap-2">
          <History className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
              {t('b4b.materialHistoryReport')}</h4>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              {resumo.numeroMovimentos} {t('b4b.crossCheckedMovsWh')} {resumo.armazem}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleCopySummary}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition cursor-pointer"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-300">{t('b4b.summaryCopied')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                <span>{t('b4b.copySummary')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => exportItemHistoryPdf(history, canViewEuro)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{t('b4b.exportPdfReport')}</span>
          </button>

          <button
            type="button"
            onClick={() => exportItemHistoryExcel(history, canViewEuro)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>{t('b4a.exportExcel')}</span>
          </button>
        </div>
      </div>

      {/* Aviso de Divergência (se saldo do histórico != STOCK da folha) */}
      {resumo.temDivergencia && resumo.divergenciaAviso && (
        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 flex items-center justify-between gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>{resumo.divergenciaAviso}</span>
          </div>
          <span className="relative inline-flex items-center group shrink-0">
            <button
              type="button"
              aria-label={t('b4b.stockDiffTitle')}
              aria-expanded={openTooltipId === 'divergencia-banner'}
              onClick={(e) => {
                e.stopPropagation();
                setOpenTooltipId((prev) => (prev === 'divergencia-banner' ? null : 'divergencia-banner'));
              }}
              onBlur={() => {
                setOpenTooltipId((prev) => (prev === 'divergencia-banner' ? null : prev));
              }}
              className="text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-white focus:outline-none p-0.5 rounded cursor-help"
            >
              <Info className="w-4 h-4" />
            </button>
            <span
              role="tooltip"
              className={`absolute right-0 bottom-full mb-1.5 w-64 max-w-[75vw] p-2.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-normal leading-relaxed shadow-xl border border-slate-700 z-30 pointer-events-none transition-all duration-150 ${
                openTooltipId === 'divergencia-banner'
                  ? 'opacity-100 visible translate-y-0'
                  : 'opacity-0 invisible translate-y-1 group-hover:opacity-100 group-hover:visible group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:visible group-focus-within:translate-y-0'
              }`}
            >
              <strong className="block text-[10.5px] font-bold text-amber-300 mb-0.5">
                {t('b4b.stockDivergence')}</strong>
              <span>
                {t('b4b.stockDiffExplanation')}</span>
            </span>
          </span>
        </div>
      )}

      {/* 3 Separadores: Resumo | Cronologia | Equipamentos */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-700 pb-2 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('resumo')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
            activeTab === 'resumo'
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{t('b4b.summary')}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cronologia')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
            activeTab === 'cronologia'
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>{t('b4b.chronologyOpen')}{movimentos.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('equipamentos')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
            activeTab === 'equipamentos'
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Truck className="w-3.5 h-3.5" />
          <span>{t('b4b.equipmentsOpen')}{equipGroups.length})</span>
        </button>
      </div>

      {/* SEPARADOR 1: MINI INFORME (RESUMO EM LINHAS CURTAS) */}
      {activeTab === 'resumo' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 space-y-2 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'primeira-entrada',
                'Primeira entrada',
                'Registo cronologicamente mais antigo encontrado na folha ENTRADAS para este artigo e armazém, indicando data, quantidade e origem (RDA, Inventário, Avulsa ou Transferência).'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.primeiraEntrada
                  ? `${resumo.primeiraEntrada.data} (+${formatQty(resumo.primeiraEntrada.qtd)} ${resumo.unidade} · ${resumo.primeiraEntrada.origem})`
                  : '—'}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'ultima-entrada',
                'Última entrada',
                'Entrada mais recente registada na folha ENTRADAS para este artigo e armazém, útil para confirmar o último reabastecimento e a respetiva origem.'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.ultimaEntrada
                  ? `${resumo.ultimaEntrada.data} (+${formatQty(resumo.ultimaEntrada.qtd)} ${resumo.unidade} · ${resumo.ultimaEntrada.origem})`
                  : '—'}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'ultima-saida',
                'Última saída',
                'Consumo ou transferência de saída mais recente registada na folha SAÍDAS neste armazém, mostrando quantidade e equipamento (Fleet Nº) ou consumo geral.'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.ultimaSaida
                  ? `${resumo.ultimaSaida.data} (-${formatQty(resumo.ultimaSaida.qtd)} ${resumo.unidade} · ${resumo.ultimaSaida.equipamento})`
                  : '—'}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'dias-ultimo-movimento',
                'Dias desde último movimento',
                'Dias decorridos desde a data do movimento mais recente (entrada ou saída válida) até à data atual. Permite avaliar se o artigo está ativo ou parado.'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.diasDesdeUltimoMovimento !== null
                  ? `${resumo.diasDesdeUltimoMovimento} dia(s)`
                  : '—'}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'totais-entrado-saido',
                'Total entrado / Total saído',
                'Soma acumulada de todas as entradas (+QTD) e saídas (−QTD) únicas deste artigo no armazém atual, sem contar linhas duplicadas (_rowNumber).'
              )}
              <strong className="font-mono text-right">
                <span className="text-emerald-700 dark:text-emerald-400">
                  +{formatQty(resumo.totalEntrado)} {resumo.unidade}
                </span>
                {' / '}
                <span className="text-amber-700 dark:text-amber-400">
                  -{formatQty(resumo.totalSaido)} {resumo.unidade}
                </span>
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'saldo-vs-folha',
                'Saldo histórico vs Folha STOCK',
                'Compara o saldo calculado pelo histórico (Total Entrado − Total Saído) com a quantidade atual registada na coluna STOCK do Google Sheets. Diferenças disparam o alerta de divergência.'
              )}
              <strong
                className={`font-mono text-right ${
                  resumo.temDivergencia
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-indigo-700 dark:text-indigo-300'
                }`}
              >
                {formatQty(resumo.saldoHistorico)} vs {formatQty(resumo.stockFolha)} {resumo.unidade}
              </strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'movs-consumo-medio',
                'Nº movimentos / Consumo médio (12m)',
                'Contagem total de movimentos no histórico e média mensal de consumo real nos últimos 12 meses: (total de saídas reais nos últimos 365 dias ÷ 12), excluindo transferências.'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.numeroMovimentos} movs · {resumo.consumoMedioMensal12m.toFixed(2)} {resumo.unidade}{t('b4b.perMonth')}</strong>
            </div>

            <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
              {renderMetricLabel(
                'maior-consumidor',
                'Equipamento maior consumidor',
                'Equipamento (Fleet Nº / Asset Nº) com maior quantidade total consumida deste artigo, ou "Consumo geral" para saídas sem Fleet Nº preenchido.'
              )}
              <strong className="text-slate-900 dark:text-slate-100 font-mono text-right">
                {resumo.equipamentoMaisConsumiu
                  ? `${resumo.equipamentoMaisConsumiu.equipamento} (${formatQty(resumo.equipamentoMaisConsumiu.quantidade)} ${resumo.unidade})`
                  : '—'}
              </strong>
            </div>

            {canViewEuro && (
              <>
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  {renderMetricLabel(
                    'valor-entrado-eur',
                    'Valor total entrado €',
                    'Soma direta dos valores preenchidos na coluna TOTAL PRICE EUR (> 0) em todas as entradas deste artigo neste armazém.'
                  )}
                  <strong className="text-emerald-700 dark:text-emerald-300 font-mono text-right">
                    {resumo.valorTotalEntradoEur > 0 ? formatEurVal(resumo.valorTotalEntradoEur) : '—'}
                  </strong>
                </div>
                <div className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800">
                  {renderMetricLabel(
                    'valor-saido-eur',
                    'Valor total saído €',
                    'Soma direta dos valores preenchidos na coluna TOTAL PRICE EUR (> 0) em todas as saídas deste artigo neste armazém.'
                  )}
                  <strong className="text-amber-700 dark:text-amber-300 font-mono text-right">
                    {resumo.valorTotalSaidoEur > 0 ? formatEurVal(resumo.valorTotalSaidoEur) : '—'}
                  </strong>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SEPARADOR 2: CRONOLOGIA (MAIS RECENTE PRIMEIRO) */}
      {activeTab === 'cronologia' && (
        <div className="space-y-3">
          {/* Barra de Filtros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 bg-white dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">
                {t('b4b.period')}</label>
              <select
                value={periodFilter}
                onChange={(e) => {
                  setPeriodFilter(e.target.value as PeriodFilter);
                  setVisibleCount(PAGE_STEP);
                }}
                className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none"
              >
                <option value="all">Tudo</option>
                <option value="3m">{t('b4b.last3mLower')}</option>
                <option value="6m">{t('b4b.last6mLower')}</option>
                <option value="12m">{t('b4b.last12mLower')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">
                {t('movements.type')}</label>
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as TypeFilter);
                  setVisibleCount(PAGE_STEP);
                }}
                className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none"
              >
                <option value="all">{t('common.all')}</option>
                <option value="entradas">{t('bottomNav.entrada')}</option>
                <option value="saidas">{t('bottomNav.saida')}</option>
                <option value="transferencias">{t('b4b.transfers')}</option>
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">
                {t('alerts.equipment')}</label>
              <select
                value={equipmentFilter}
                onChange={(e) => {
                  setEquipmentFilter(e.target.value);
                  setVisibleCount(PAGE_STEP);
                }}
                className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none"
              >
                <option value="ALL">{t('b4b.allEquipment')}</option>
                {equipmentOptions.list.map((fl) => (
                  <option key={fl} value={fl}>
                    {fl}
                  </option>
                ))}
                {equipmentOptions.hasGeneral && (
                  <option value="__GERAL__">{t('b4b.noEquipGenCons')}</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-0.5">
                {t('bottomNav.search')}</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleCount(PAGE_STEP);
                  }}
                  placeholder={t('b4b.rdaPoWoSuppPh')}
                  className="w-full text-xs pl-7 pr-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1">
            <span className="flex items-center gap-1">
              <Filter className="w-3 h-3" />
              {t('common.showing')} {visibleMovements.length} {t('common.of')} {filteredMovements.length} {t('b4b.movementsParen')}</span>
            {(periodFilter !== 'all' ||
              typeFilter !== 'all' ||
              equipmentFilter !== 'ALL' ||
              searchQuery.trim() !== '') && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
              >
                {t('b4a.clearFilters')}</button>
            )}
          </div>

          {visibleMovements.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
              {t('b4b.noMovsSelectedFilters')}</div>
          ) : (
            <>
              {/* Tabela Desktop */}
              <div className="hidden md:block overflow-x-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2 px-2.5 whitespace-nowrap">{t('movements.date')}</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">{t('movements.type')}</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4b.qtyPlusMinus')}</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4b.cumBalanceShort')}</th>
                      <th className="py-2 px-2.5">{t('b4a.detail')}</th>
                      {canViewEuro && (
                        <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4b.valueEurSymbol')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleMovements.map((m) => (
                      <tr
                        key={m.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"
                      >
                        <td className="py-2 px-2.5 font-mono whitespace-nowrap text-slate-700 dark:text-slate-200">
                          {m.semData ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px]">
                              {t('b4b.noDateLower')}</span>
                          ) : (
                            m.dataStr
                          )}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap">{renderMovementBadge(m)}</td>
                        <td
                          className={`py-2 px-2.5 font-mono font-bold text-right whitespace-nowrap ${
                            m.qtdAssinada >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {m.qtdAssinada >= 0 ? '+' : '-'}
                          {formatQty(m.qtdAbs)} {m.unidade}
                        </td>
                        <td className="py-2 px-2.5 font-mono font-bold text-right whitespace-nowrap text-slate-800 dark:text-slate-100">
                          {formatQty(m.saldoAcumulado)} {m.unidade}
                        </td>
                        <td className="py-2 px-2.5 min-w-[260px]">{renderMovementDetail(m)}</td>
                        {canViewEuro && (
                          <td className="py-2 px-2.5 font-mono text-right whitespace-nowrap text-slate-800 dark:text-slate-200">
                            {formatEurVal(m.valorEur)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Cartões Mobile */}
              <div className="md:hidden space-y-2">
                {visibleMovements.map((m) => (
                  <div
                    key={m.id}
                    className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {renderMovementBadge(m)}
                        <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                          {m.dataStr}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-mono font-extrabold ${
                          m.qtdAssinada >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {m.qtdAssinada >= 0 ? '+' : '-'}
                        {formatQty(m.qtdAbs)} {m.unidade}
                      </span>
                    </div>

                    {renderMovementDetail(m)}

                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[10.5px]">
                      <span className="text-slate-500 dark:text-slate-400 font-mono">
                        {t('b4b.cumBalanceColon')}{' '}
                        <strong className="text-slate-800 dark:text-slate-100">
                          {formatQty(m.saldoAcumulado)} {m.unidade}
                        </strong>
                      </span>
                      {canViewEuro && (
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {t('b4b.valueColon')} {formatEurVal(m.valorEur)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Botão Ver mais */}
              {visibleCount < filteredMovements.length && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_STEP)}
                    className="px-4 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    {t('modals.seeMorePlus')}{Math.min(PAGE_STEP, filteredMovements.length - visibleCount)})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* SEPARADOR 3: EQUIPAMENTOS ONDE FOI USADO */}
      {activeTab === 'equipamentos' && (
        <div className="space-y-2.5">
          {equipGroups.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
              {t('b4b.noOutsOrPurchasesEquip')}</div>
          ) : (
            <>
              {/* Tabela Desktop */}
              <div className="hidden md:block overflow-x-auto bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                      <th className="py-2 px-2.5">{t('alerts.equipment')}</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4b.numOutbounds')}</th>
                      <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4a.qtyTotal')}</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">{t('b4b.firstLastDate')}</th>
                      <th className="py-2 px-2.5 whitespace-nowrap">{t('b4b.freqMaint')}</th>
                      <th className="py-2 px-2.5">{t('b4b.projects')}</th>
                      {canViewEuro && (
                        <th className="py-2 px-2.5 text-right whitespace-nowrap">{t('b4b.valueEurSymbol')}</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {equipGroups.map((eq) => (
                      <tr
                        key={eq.groupKey}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 align-top"
                      >
                        <td className="py-2 px-2.5">
                          <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            {eq.isGeneralConsumption ? (
                              <Wrench className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <Truck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                            )}
                            <span>{eq.equipamentoDisplay}</span>
                          </div>
                          {!eq.isGeneralConsumption && (
                            <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {[
                                eq.tipo !== '—' ? eq.tipo : '',
                                eq.marca !== '—' ? eq.marca : '',
                                eq.modelo !== '—' ? eq.modelo : '',
                                eq.matricula !== '—' ? `Matr: ${eq.matricula}` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </div>
                          )}
                          {eq.compradoParaNotas.length > 0 && (
                            <div className="mt-1 inline-block px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                              {eq.compradoParaNotas.join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono text-slate-700 dark:text-slate-200">
                          {eq.numSaidas}
                        </td>
                        <td className="py-2 px-2.5 text-right font-mono font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                          {formatQty(eq.quantidadeTotal)} {resumo.unidade}
                        </td>
                        <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {eq.numSaidas > 0 ? `${eq.primeiraData} → ${eq.ultimaData}` : '—'}
                        </td>
                        <td className="py-2 px-2.5 text-slate-700 dark:text-slate-200">
                          {eq.manutencaoMaisFrequente}
                        </td>
                        <td className="py-2 px-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {eq.projetos.join(', ') || '—'}
                        </td>
                        {canViewEuro && (
                          <td className="py-2 px-2.5 text-right font-mono text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {eq.valorTotalEur > 0 ? formatEurVal(eq.valorTotalEur) : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Cartões Mobile */}
              <div className="md:hidden space-y-2">
                {equipGroups.map((eq) => (
                  <div
                    key={eq.groupKey}
                    className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {eq.equipamentoDisplay}
                        </div>
                        {!eq.isGeneralConsumption && (
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            {[eq.tipo, eq.marca, eq.modelo, eq.matricula]
                              .filter((v) => v && v !== '—')
                              .join(' · ') || '—'}
                          </div>
                        )}
                      </div>
                      <span className="font-mono font-extrabold text-amber-700 dark:text-amber-300 shrink-0">
                        {formatQty(eq.quantidadeTotal)} {resumo.unidade}
                      </span>
                    </div>

                    {eq.compradoParaNotas.length > 0 && (
                      <div className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-semibold inline-block">
                        {eq.compradoParaNotas.join(' · ')}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1 text-[10.5px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                      <span>{t('b4a.outboundColon')} <strong>{eq.numSaidas}</strong></span>
                      <span>{t('b4b.maintShortColon')} <strong>{eq.manutencaoMaisFrequente}</strong></span>
                      <span>{t('b4b.periodColon')} {eq.numSaidas > 0 ? `${eq.primeiraData} → ${eq.ultimaData}` : '—'}</span>
                      <span>{t('b4b.projShortColon')} {eq.projetos.join(', ') || '—'}</span>
                      {canViewEuro && (
                        <span className="col-span-2 font-mono">
                          {t('b4b.valueEurColon')} <strong>{eq.valorTotalEur > 0 ? formatEurVal(eq.valorTotalEur) : '—'}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
