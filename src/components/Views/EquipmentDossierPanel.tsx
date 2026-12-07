import React from 'react';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  Truck,
  Wrench,
  X,
} from 'lucide-react';
import { EquipmentReportRow } from '../../utils/equipmentPartsReport';
import { formatEurStrict, formatNumberPt } from '../../utils/equipmentPartsExport';
import { useLanguage } from '../../i18n/LanguageContext';

interface EquipmentDossierPanelProps {
  equipment: EquipmentReportRow;
  canViewEur: boolean;
  activeCategory: string;
  onShowAllCategories: () => void;
  onClearSelection: () => void;
}

interface RelatedStockRow {
  partKey: string;
  partNumber: string;
  description: string;
  unit: string;
  currentStockQty: number;
  stockLocations: string;
  stockStatus: string;
  stockEur: number;
  compatibilityLabel: 'Compatível Direto (Stock)' | 'Compatível (Marca/Modelo)' | 'Stock c/ Histórico no Equip.';
  declaredRef?: string;
}

export const EquipmentDossierPanel: React.FC<EquipmentDossierPanelProps> = ({
  equipment,
  canViewEur,
  activeCategory,
  onShowAllCategories,
  onClearSelection,
}) => {
  const { t } = useLanguage();
  // 1) Secção 'Stock Relacionado': itens em stock compatíveis com o equipamento (diretos, marca/modelo, ou com saldo atual > 0)
  const relatedStockRows: RelatedStockRow[] = [];
  const seenPartKeys = new Set<string>();

  for (const m of equipment.materials) {
    if (m.hasDirectStock || m.currentStockQty > 0) {
      seenPartKeys.add(m.partKey);
      relatedStockRows.push({
        partKey: m.partKey,
        partNumber: m.partNumber,
        description: m.description,
        unit: m.unit || 'UN',
        currentStockQty: m.currentStockQty,
        stockLocations: m.stockLocations,
        stockStatus: m.stockStatus,
        stockEur: m.stockEur,
        compatibilityLabel: m.hasDirectStock
          ? 'Compatível Direto (Stock)'
          : 'Stock c/ Histórico no Equip.',
      });
    }
  }

  for (const c of equipment.compatibleStockItems) {
    if (seenPartKeys.has(c.partKey)) continue;
    seenPartKeys.add(c.partKey);
    relatedStockRows.push({
      partKey: c.partKey,
      partNumber: c.partNumber,
      description: c.description,
      unit: c.unit || 'UN',
      currentStockQty: c.currentStockQty,
      stockLocations: c.stockLocations,
      stockStatus: c.stockStatus,
      stockEur: c.stockEur,
      compatibilityLabel: 'Compatível (Marca/Modelo)',
      declaredRef: c.declaredText,
    });
  }

  relatedStockRows.sort(
    (a, b) =>
      Number(b.currentStockQty > 0) - Number(a.currentStockQty > 0) ||
      b.currentStockQty - a.currentStockQty ||
      a.partNumber.localeCompare(b.partNumber)
  );

  // 2) Secção 'Histórico de RDAs': pendentes / não recebidas primeiro, depois recebidas
  const sortedRdas = [...equipment.rdas].sort(
    (a, b) => Number(b.isPending) - Number(a.isPending) || b.rdaTimestamp - a.rdaTimestamp
  );
  const pendingRdasCount = sortedRdas.filter((r) => r.isPending).length;
  const receivedRdasCount = sortedRdas.length - pendingRdasCount;

  // 3) Secção 'Aplicação': itens já aplicados a este equipamento (saídas)
  const appliedSaidas = equipment.saidas.filter((s) => s.relation === 'SAME_EQUIPMENT');
  const deviatedSaidas = equipment.saidas.filter((s) => s.relation === 'OTHER_EQUIPMENT');
  const allApplicationSaidas = [...appliedSaidas, ...deviatedSaidas];

  const totalStockUnits = Math.round(
    relatedStockRows.reduce((sum, r) => sum + r.currentStockQty, 0) * 100
  ) / 100;
  const availableStockCount = relatedStockRows.filter((r) => r.currentStockQty > 0).length;

  const hasNothingAtAll =
    relatedStockRows.length === 0 &&
    sortedRdas.length === 0 &&
    allApplicationSaidas.length === 0;

  return (
    <div className="rounded-2xl border-2 border-orange-300/90 dark:border-orange-700/70 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-4 shadow-sm">
      {/* CABEÇALHO DO EQUIPAMENTO SELECIONADO */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded bg-orange-100 dark:bg-orange-900/50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-orange-800 dark:text-orange-200">
              <Truck className="h-3 w-3" />
              {t('b4b.selectedEquip')}</span>
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              {equipment.label}
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            <span><strong>Fleet:</strong> {equipment.fleetNo || '—'}</span>
            <span><strong>Asset:</strong> {equipment.assetNo || '—'}</span>
            <span><strong>{t('b4b.plateColon')}</strong> {equipment.plateNo || '—'}</span>
            <span><strong>{t('b4b.serialColon')}</strong> {equipment.serialNo || '—'}</span>
            <span><strong>{t('b4b.brandModelTightColon')}</strong> {equipment.brandModel || '—'}</span>
            <span><strong>{t('b4b.projWhColon')}</strong> {equipment.project || '—'} ({equipment.warehouse})</span>
            <span><strong>{t('b4b.situationColon')}</strong> {equipment.situation || '—'}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearSelection}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 print:hidden"
        >
          <X className="h-3.5 w-3.5" />
          {t('ops.clearSelection')}</button>
      </div>

      {/* RESUMO RÁPIDO EM 3 CARTÕES */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            availableStockCount > 0
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/25'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <span>{t('b4b.relatedStock')}</span>
            <Boxes className={`h-4 w-4 ${availableStockCount > 0 ? 'text-emerald-600' : 'text-slate-400'}`} />
          </div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {formatNumberPt(availableStockCount)} <span className="text-xs font-medium text-slate-500">{t('b4b.partsWithStock')}</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatNumberPt(totalStockUnits)} {t('b4b.pcsAvailableOpen')}{formatNumberPt(relatedStockRows.length)} {t('b4b.inTotalClose')}</div>
        </div>

        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            pendingRdasCount > 0
              ? 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <span>{t('b4b.rdaHistory')}</span>
            {pendingRdasCount > 0 ? (
              <Clock className="h-4 w-4 text-amber-600" />
            ) : (
              <FileText className="h-4 w-4 text-blue-600" />
            )}
          </div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {formatNumberPt(sortedRdas.length)}{' '}
            <span className="text-xs font-medium text-slate-500">RDA(s)</span>
          </div>
          <div className="text-[11px] tabular-nums">
            {pendingRdasCount > 0 ? (
              <span className="font-bold text-amber-800 dark:text-amber-300">
                {formatNumberPt(pendingRdasCount)} {t('b4b.pendingNotRecOpen')}{formatNumberPt(equipment.qtyPending)} {t('b4b.pcsClose')}</span>
            ) : (
              <span className="text-emerald-700 dark:text-emerald-400">
                {sortedRdas.length > 0 ? t('b4b.allReceived') : t('b4b.noPendingRdas')}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <span>{t('b4b.applicationOuts')}</span>
            <Wrench className="h-4 w-4 text-orange-600" />
          </div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {formatNumberPt(equipment.qtyExitedSameEquip)}{' '}
            <span className="text-xs font-medium text-slate-500">{t('b4b.pcsApplied')}</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatNumberPt(appliedSaidas.length)} {t('b4b.outboundRecordsLower')}{equipment.qtyExitedOtherEquip > 0
              ? ` • ${formatNumberPt(equipment.qtyExitedOtherEquip)} un. desviadas`
              : ''}
          </div>
        </div>
      </div>

      {/* ALERTA DE OUTRAS CATEGORIAS (EX: FILTRO ATIVO EM 'FILTROS') */}
      {activeCategory !== 'ALL' &&
        (equipment.otherCategoriesStockCount > 0 || equipment.otherCategoriesPendingRdaCount > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>
                {t('b4b.catFilterIsOn')}{' '}
                <strong>{activeCategory === 'FILTERS' ? t('cat.filters') : activeCategory}</strong>{t('b4b.thereAreAlso')}{' '}
                {equipment.otherCategoriesStockCount > 0 && (
                  <strong>{formatNumberPt(equipment.otherCategoriesStockCount)} {t('b4b.partsInStock')}</strong>
                )}
                {equipment.otherCategoriesStockCount > 0 && equipment.otherCategoriesPendingRdaCount > 0 && ' e '}
                {equipment.otherCategoriesPendingRdaCount > 0 && (
                  <strong>{formatNumberPt(equipment.otherCategoriesPendingRdaCount)} {t('b4b.rdasUnreceived')}</strong>
                )}{' '}
                {t('b4b.inOtherCatsEquip')}</span>
            </div>
            <button
              type="button"
              onClick={onShowAllCategories}
              className="shrink-0 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              {t('b4b.viewAllParts')}</button>
          </div>
        )}

      {/* ESTADO VAZIO CLARO QUANDO NÃO HÁ NADA */}
      {hasNothingAtAll ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-6 py-10 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400">
            <Inbox className="h-6 w-6" />
          </div>
          <h5 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
            {t('b4b.equipNoMovs')}</h5>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            {t('b4b.noItemFoundIn')} <strong>{t('b4b.relatedStock')}</strong>{t('b4b.noRecordIn')}{' '}
            <strong>{t('b4b.rdaHistory')}</strong> {t('b4b.recOrPendNoItem')}{' '}
            <strong>{t('b4b.application')}</strong> {t('b4b.forCurrentFiltersDot')}</p>
          {activeCategory !== 'ALL' && (
            <button
              type="button"
              onClick={onShowAllCategories}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90"
            >
              {t('b4b.viewAllPartCatsNotJust')} {activeCategory === 'FILTERS' ? t('cat.filters') : activeCategory})
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* =============================================================== */}
          {/* 1. SECÇÃO: STOCK RELACIONADO                                    */}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Boxes className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h5 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  {t('b4b.sec1RelatedStock')}{formatNumberPt(relatedStockRows.length)})
                </h5>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('b4b.compatOrLinkedItemsSub')}</span>
            </div>

            {relatedStockRows.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.noCompatStockEquip')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-2.5 py-2 text-left">{t('b4b.pnDescFull')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.compatibility')}</th>
                      <th className="px-2.5 py-2 text-right">{t('table.stock')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.whLocation')}</th>
                      <th className="px-2.5 py-2 text-left">{t('audit.status')}</th>
                      {canViewEur && <th className="px-2.5 py-2 text-right">{t('b4a.valueEur')}</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {relatedStockRows.map((item) => (
                      <tr key={item.partKey} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {item.partNumber || t('b4b.noPnAbbr')}
                          </div>
                          <div className="max-w-sm truncate text-[11px] text-slate-600 dark:text-slate-400">
                            {item.description}
                          </div>
                          {item.declaredRef && (
                            <div className="text-[10px] text-slate-400">{t('b4b.stockRefColon')} {item.declaredRef}</div>
                          )}
                        </td>
                        <td className="px-2.5 py-2">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              item.compatibilityLabel === 'Compatível Direto (Stock)'
                                ? 'bg-teal-100 dark:bg-teal-900/50 text-teal-800 dark:text-teal-200'
                                : item.compatibilityLabel === 'Compatível (Marca/Modelo)'
                                ? 'bg-cyan-100 dark:bg-cyan-900/50 text-cyan-800 dark:text-cyan-200'
                                : 'bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-200'
                            }`}
                          >
                            {item.compatibilityLabel}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          <span
                            className={`inline-block rounded px-2 py-0.5 font-bold ${
                              item.currentStockQty > 0
                                ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200'
                                : 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {formatNumberPt(item.currentStockQty)} {item.unit}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                          {item.stockLocations}
                        </td>
                        <td className="px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                          {item.stockStatus}
                        </td>
                        {canViewEur && (
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                            {item.stockEur > 0 ? formatEurStrict(item.stockEur) : '—'}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* =============================================================== */}
          {/* 2. SECÇÃO: HISTÓRICO DE RDAs (INCLUINDO PENDENTES/NÃO RECEBIDAS)*/}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <h5 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  {t('b4b.sec2RdaHistory')}{formatNumberPt(sortedRdas.length)})
                </h5>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {pendingRdasCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 font-bold text-amber-900 dark:text-amber-200">
                    <Clock className="h-3 w-3" />
                    {formatNumberPt(pendingRdasCount)} {t('b4b.pendingNotReceived')}</span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    {t('b4b.noPending')}</span>
                )}
                {receivedRdasCount > 0 && (
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-600 dark:text-slate-300">
                    {formatNumberPt(receivedRdasCount)} {t('b4b.receivedParen')}</span>
                )}
              </div>
            </div>

            {sortedRdas.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.noRdaForEquip')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-2.5 py-2 text-left">{t('b4b.rdaNumDate')}</th>
                      <th className="px-2.5 py-2 text-left">{t('audit.status')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.pnDescFull')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.poSupplier')}</th>
                      <th className="px-2.5 py-2 text-right">{t('b4b.requestedFem')}</th>
                      <th className="px-2.5 py-2 text-right">{t('b4a.receivedFem')}</th>
                      <th className="px-2.5 py-2 text-right">{t('b4b.toReceive')}</th>
                      <th className="px-2.5 py-2 text-right">{t('table.stock')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {sortedRdas.map((r) => (
                      <tr
                        key={r.id}
                        className={
                          r.isPending
                            ? 'bg-amber-50/60 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/35'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-bold text-slate-900 dark:text-white">
                            {r.rdaNo}
                          </div>
                          <div className="text-[11px] text-slate-500">{r.rdaDate}</div>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex flex-wrap gap-1">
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
                                {t('b4b.approximateCaps')}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {r.partNumber || t('b4b.noPnAbbr')}
                          </div>
                          <div className="max-w-xs truncate text-[11px] text-slate-600 dark:text-slate-400">
                            {r.description}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                          <div>{r.poNo ? `PO: ${r.poNo}` : '—'}</div>
                          {r.supplier && <div className="max-w-[160px] truncate text-[10px] text-slate-500">{r.supplier}</div>}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400">
                          {formatNumberPt(r.qtyRequested)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatNumberPt(r.qtyReceived)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {r.isPending ? (
                            <span className="rounded bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 font-bold text-red-700 dark:text-red-300">
                              {formatNumberPt(
                                r.qtyPending > 0
                                  ? r.qtyPending
                                  : Math.max(0, r.qtyRequested - r.qtyReceived)
                              )}
                            </span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          <span
                            className={`font-semibold ${
                              r.currentStockQty > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatNumberPt(r.currentStockQty)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* =============================================================== */}
          {/* 3. SECÇÃO: APLICAÇÃO (ITENS JÁ APLICADOS / SAÍDAS)              */}
          {/* =============================================================== */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                <h5 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
                  {t('b4b.sec3AppliedItems')}{formatNumberPt(appliedSaidas.length)})
                </h5>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {t('b4b.totalAppliedEquipColon')} <strong>{formatNumberPt(equipment.qtyExitedSameEquip)} un.</strong>
              </span>
            </div>

            {allApplicationSaidas.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 dark:border-slate-800 px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.noAppliedItemsEquip')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-2.5 py-2 text-left">{t('movements.date')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.pnDescFull')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.destLabel')}</th>
                      <th className="px-2.5 py-2 text-left">{t('b4b.woRequestor')}</th>
                      <th className="px-2.5 py-2 text-right">{t('b4b.qtyApplied')}</th>
                      <th className="px-2.5 py-2 text-right">{t('table.stock')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {allApplicationSaidas.map((sai) => (
                      <tr
                        key={sai.id}
                        className={
                          sai.relation === 'OTHER_EQUIPMENT'
                            ? 'bg-amber-50/50 dark:bg-amber-950/20'
                            : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-2.5 py-2 font-mono text-slate-600 dark:text-slate-300">
                          {sai.date || '—'}
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {sai.partNumber || t('b4b.noPnAbbr')}
                          </div>
                          <div className="max-w-xs truncate text-[11px] text-slate-600 dark:text-slate-400">
                            {sai.description}
                          </div>
                        </td>
                        <td className="px-2.5 py-2">
                          <div className="flex flex-wrap items-center gap-1">
                            {sai.relation === 'SAME_EQUIPMENT' ? (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-900/50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                {t('b4b.sameEquipment')}</span>
                            ) : (
                              <span className="rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
                                {t('b4b.otherEquipmentColon')} {sai.destinationEquipmentLabel}
                              </span>
                            )}
                            {sai.rdaNoRef && (
                              <span className="text-[10px] text-slate-400">Ref: {sai.rdaNoRef}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-[11px] text-slate-600 dark:text-slate-400">
                          <div>{sai.workOrder || '—'}</div>
                          {sai.requestor && <div className="text-[10px] text-slate-500">{sai.requestor}</div>}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {formatNumberPt(sai.qty)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          <span
                            className={`font-semibold ${
                              sai.currentStockQty > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400'
                            }`}
                          >
                            {formatNumberPt(sai.currentStockQty)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
