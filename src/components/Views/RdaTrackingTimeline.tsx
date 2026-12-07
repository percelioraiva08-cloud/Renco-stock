import React, { useMemo } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Minus,
  Truck,
  XCircle,
} from 'lucide-react';
import { RdaTrackingGroup, RdaTrackingRow } from '../../types/rdaTracking';
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';

interface RdaTrackingTimelineProps {
  group: RdaTrackingGroup;
  item: RdaTrackingRow;
}

type StepStatus = 'COMPLETED' | 'CURRENT' | 'SKIPPED' | 'PENDING' | 'READY' | 'CANCELLED';
type StepZone = 'ORIGIN' | 'TRANSIT' | 'DESTINATION';

interface TimelineStep {
  id: 'ORIGIN' | 'ITALY' | 'MAPUTO' | 'PEMBA' | 'RECEIVED';
  zone: StepZone;
  zoneLabel: string;
  title: string;
  status: StepStatus;
  statusText: string;
  dateStr: string;
  detail: string;
  daysSince?: number | null;
  accent: 'slate' | 'amber' | 'indigo' | 'sky' | 'emerald' | 'rose';
  legDaysFromPrev?: number | null;
}

function isReceivedStatus(status: string): boolean {
  const s = String(status || '').trim().toUpperCase();
  return (
    s === 'RECEIVED' ||
    s === 'RECEBIDO' ||
    s === 'RECEBIDA' ||
    s === 'RECEBIDO NO DESTINO FINAL'
  );
}

function isCancelledStatus(status: string): boolean {
  const s = String(status || '').trim().toUpperCase();
  return s === 'CANCELED' || s === 'CANCELLED' || s === 'CANCELADO' || s === 'CANCELADA';
}

function parseDateMs(val: string): number | null {
  if (!val) return null;
  const s = String(val).trim();
  const dm = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dm) {
    let year = Number(dm[3]);
    if (year < 100) year += 2000;
    const d = new Date(year, Number(dm[2]) - 1, Number(dm[1]));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  const ym = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ym) {
    const d = new Date(Number(ym[1]), Number(ym[2]) - 1, Number(ym[3]));
    return isNaN(d.getTime()) ? null : d.getTime();
  }
  return null;
}

function diffDays(startMs: number | null, endMs: number | null): number | null {
  if (startMs === null || endMs === null) return null;
  const days = Math.floor((endMs - startMs) / 86400000);
  return days >= 0 && days <= 1825 ? days : null;
}

function formatDaysAgo(days: number | null | undefined): string {
  if (days === null || days === undefined) return '';
  if (days === 0) return getActiveTranslation('rdaTracking.todayLower');
  if (days === 1) return getActiveTranslation('rdaTracking.oneDayAgo');
  return getActiveTranslation('rdaTracking.daysAgo', { count: days });
}

export const RdaTrackingTimeline: React.FC<RdaTrackingTimelineProps> = ({ group, item }) => {
  const { t } = useLanguage();
  const model = useMemo(() => {
    const now = new Date();
    const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

    const effectiveStatus = item.status || group.status || '';
    const isReceived = isReceivedStatus(effectiveStatus);
    const isCancelled = isCancelledStatus(effectiveStatus);

    const rdaDate = item.rdaDate || group.rdaDate || '';
    const poNo = item.poNo || group.poNo || '';
    const poDate = item.poDate || group.poDate || '';
    const supplier = item.supplierAprov || group.supplierAprov || '';

    const italyDate = item.entradaItaly || '';
    const maputoDate = item.entradaMaputo || '';
    const pembaDate = item.entradaPemba || '';

    const rdaMs = parseDateMs(rdaDate);
    const poMs = parseDateMs(poDate);
    const italyMs = parseDateMs(italyDate);
    const maputoMs = parseDateMs(maputoDate);
    const pembaMs = parseDateMs(pembaDate);

    // Determine latest chronological physical checkpoint
    const hubCandidates: Array<{
      hub: 'ITALY' | 'MAPUTO' | 'PEMBA';
      ms: number;
      dateStr: string;
      priority: number;
    }> = [];
    if (pembaMs !== null) {
      hubCandidates.push({ hub: 'PEMBA', ms: pembaMs, dateStr: pembaDate, priority: 3 });
    }
    if (maputoMs !== null) {
      hubCandidates.push({ hub: 'MAPUTO', ms: maputoMs, dateStr: maputoDate, priority: 2 });
    }
    if (italyMs !== null) {
      hubCandidates.push({ hub: 'ITALY', ms: italyMs, dateStr: italyDate, priority: 1 });
    }
    hubCandidates.sort((a, b) => (b.ms !== a.ms ? b.ms - a.ms : b.priority - a.priority));
    const latestHub = hubCandidates[0]?.hub ?? null;

    const hasPo = Boolean(poNo || poDate);
    const hasReachedPemba = Boolean(pembaDate) || isReceived;
    const hasReachedMaputoOrBeyond = Boolean(maputoDate) || hasReachedPemba;
    const hasReachedAnyTransit = Boolean(italyDate) || hasReachedMaputoOrBeyond;

    // 1. ORIGIN STEP
    let originStatus: StepStatus;
    let originStatusText: string;
    if (isCancelled && !hasReachedAnyTransit) {
      originStatus = 'CANCELLED';
      originStatusText = t('rdaTracking.cancelledFem');
    } else if (hasReachedAnyTransit) {
      originStatus = 'COMPLETED';
      originStatusText = hasPo ? t('rdaTracking.poIssued') : t('rdaTracking.dispatched');
    } else if (hasPo) {
      originStatus = 'CURRENT';
      originStatusText = t('rdaTracking.initialTransit');
    } else {
      originStatus = 'CURRENT';
      originStatusText = t('rdaTracking.waitingPo');
    }

    const originDate = poDate || rdaDate;
    const originDetail = poNo
      ? `PO ${poNo}${supplier ? ` · ${supplier}` : ''}`
      : supplier || t('rdaTracking.noPoIssued');
    const originDays =
      originStatus === 'CURRENT'
        ? diffDays(poMs ?? rdaMs, todayMs)
        : null;

    // 2. W.H ITALY (TRANSIT POINT 1)
    let italyStatus: StepStatus;
    let italyStatusText: string;
    if (italyDate) {
      if (!isReceived && !isCancelled && latestHub === 'ITALY') {
        italyStatus = 'CURRENT';
        italyStatusText = t('rdaTracking.currentLocationShort');
      } else {
        italyStatus = 'COMPLETED';
        italyStatusText = t('rdaTracking.transitCompleted');
      }
    } else if (hasReachedMaputoOrBeyond) {
      italyStatus = 'SKIPPED';
      italyStatusText = t('rdaTracking.directRoute');
    } else {
      italyStatus = 'PENDING';
      italyStatusText = t('rdaTracking.waiting');
    }

    // 3. W.H MAPUTO (TRANSIT POINT 2)
    let maputoStatus: StepStatus;
    let maputoStatusText: string;
    if (maputoDate) {
      if (!isReceived && !isCancelled && latestHub === 'MAPUTO') {
        maputoStatus = 'CURRENT';
        maputoStatusText = t('rdaTracking.currentLocationShort');
      } else {
        maputoStatus = 'COMPLETED';
        maputoStatusText = t('rdaTracking.transitCompleted');
      }
    } else if (hasReachedPemba) {
      maputoStatus = 'SKIPPED';
      maputoStatusText = t('rdaTracking.directRoute');
    } else {
      maputoStatus = 'PENDING';
      maputoStatusText = t('rdaTracking.waiting');
    }

    // 4. W.H PEMBA (FINAL DESTINATION ARRIVAL)
    let pembaStatus: StepStatus;
    let pembaStatusText: string;
    if (pembaDate) {
      if (!isReceived && !isCancelled) {
        pembaStatus = 'CURRENT';
        pembaStatusText = t('rdaTracking.arrivedToClose');
      } else {
        pembaStatus = 'COMPLETED';
        pembaStatusText = t('rdaTracking.entryRecorded');
      }
    } else if (isReceived) {
      pembaStatus = 'COMPLETED';
      pembaStatusText = t('rdaTracking.destinationReached');
    } else {
      pembaStatus = 'PENDING';
      pembaStatusText = t('rdaTracking.awaitingArrival');
    }

    // 5. FINAL CLOSURE (RECEBIDO NO DESTINO FINAL)
    let receivedStatus: StepStatus;
    let receivedStatusText: string;
    if (isCancelled) {
      receivedStatus = 'CANCELLED';
      receivedStatusText = t('rdaTracking.cancelledFem');
    } else if (isReceived) {
      receivedStatus = 'COMPLETED';
      receivedStatusText = t('rdaTracking.closedReceivedShort');
    } else if (pembaDate) {
      receivedStatus = 'READY';
      receivedStatusText = t('rdaTracking.readyToClose');
    } else {
      receivedStatus = 'PENDING';
      receivedStatusText = t('rdaTracking.openStatus');
    }

    // Real transit leg durations (days between consecutive known dates)
    const originAnchorMs = poMs ?? rdaMs;
    const legToItaly = italyMs !== null ? diffDays(originAnchorMs, italyMs) : null;
    const legToMaputo =
      maputoMs !== null ? diffDays(italyMs ?? originAnchorMs, maputoMs) : null;
    const legToPemba =
      pembaMs !== null ? diffDays(maputoMs ?? italyMs ?? originAnchorMs, pembaMs) : null;

    const steps: TimelineStep[] = [
      {
        id: 'ORIGIN',
        zone: 'ORIGIN',
        zoneLabel: t('rdaTracking.origin'),
        title: t('table.rdaPo'),
        status: originStatus,
        statusText: originStatusText,
        dateStr: originDate || '—',
        detail: originDetail,
        daysSince: originDays,
        accent: originStatus === 'CANCELLED' ? 'rose' : 'amber',
      },
      {
        id: 'ITALY',
        zone: 'TRANSIT',
        zoneLabel: t('rdaTracking.transitPointTitle'),
        title: 'W.H Italy',
        status: italyStatus,
        statusText: italyStatusText,
        dateStr: italyDate || (italyStatus === 'SKIPPED' ? t('rdaTracking.noPassage') : '—'),
        detail:
          italyStatus === 'CURRENT'
            ? t('rdaTracking.inTransitSince', { ago: formatDaysAgo(diffDays(italyMs, todayMs)) })
            : italyStatus === 'SKIPPED'
              ? t('rdaTracking.skippedItaly')
              : italyDate
                ? t('rdaTracking.transitCheckpointEn')
                : t('rdaTracking.noEntryYet'),
        daysSince: italyStatus === 'CURRENT' ? diffDays(italyMs, todayMs) : null,
        accent: 'indigo',
        legDaysFromPrev: legToItaly,
      },
      {
        id: 'MAPUTO',
        zone: 'TRANSIT',
        zoneLabel: t('rdaTracking.transitPointTitle'),
        title: 'W.H Maputo',
        status: maputoStatus,
        statusText: maputoStatusText,
        dateStr: maputoDate || (maputoStatus === 'SKIPPED' ? t('rdaTracking.noPassage') : '—'),
        detail:
          maputoStatus === 'CURRENT'
            ? t('rdaTracking.inTransitSince', { ago: formatDaysAgo(diffDays(maputoMs, todayMs)) })
            : maputoStatus === 'SKIPPED'
              ? t('rdaTracking.directShipmentPemba')
              : maputoDate
                ? t('rdaTracking.transitCheckpointEn')
                : t('rdaTracking.noEntryYet'),
        daysSince: maputoStatus === 'CURRENT' ? diffDays(maputoMs, todayMs) : null,
        accent: 'sky',
        legDaysFromPrev: legToMaputo,
      },
      {
        id: 'PEMBA',
        zone: 'DESTINATION',
        zoneLabel: t('rdaTracking.finalDestTitle'),
        title: 'W.H Pemba',
        status: pembaStatus,
        statusText: pembaStatusText,
        dateStr: pembaDate || (isReceived ? t('rdaTracking.confirmed') : '—'),
        detail:
          pembaStatus === 'CURRENT'
            ? t('rdaTracking.arrivedSince', { ago: formatDaysAgo(diffDays(pembaMs, todayMs)) })
            : pembaDate
              ? t('rdaTracking.finalDestPembaShort')
              : t('rdaTracking.awaitingFinalEntry'),
        daysSince: pembaStatus === 'CURRENT' ? diffDays(pembaMs, todayMs) : null,
        accent: 'emerald',
        legDaysFromPrev: legToPemba,
      },
      {
        id: 'RECEIVED',
        zone: 'DESTINATION',
        zoneLabel: t('rdaTracking.closureLabel'),
        title: t('rdaTracking.received'),
        status: receivedStatus,
        statusText: receivedStatusText,
        dateStr: isReceived ? pembaDate || t('rdaTracking.completedMasc') : effectiveStatus || t('rdaTracking.inProgress'),
        detail: isReceived
          ? t('dynamic.status.receivedFinal')
          : pembaDate
            ? t('rdaTracking.awaitingCloseReceived')
            : t('rdaTracking.inTransitLower'),
        accent: isCancelled ? 'rose' : 'emerald',
      },
    ];

    // Headline summary: instant answer to "Where is the material right now?"
    let locationTitle: string;
    let locationSubtitle: string;
    let locationTone: 'emerald' | 'indigo' | 'sky' | 'amber' | 'rose';
    let currentStepNumber = 1;

    if (isCancelled) {
      locationTitle = t('rdaTracking.rdaCancelledTitle');
      locationSubtitle = t('rdaTracking.currentSheetStatus', { status: effectiveStatus || 'CANCELED' });
      locationTone = 'rose';
      currentStepNumber = 0;
    } else if (isReceived) {
      locationTitle = t('rdaTracking.receivedAtFinalPemba');
      locationSubtitle = pembaDate
        ? t('rdaTracking.processClosedArrival', { date: pembaDate })
        : t('rdaTracking.processClosedFinal');
      locationTone = 'emerald';
      currentStepNumber = 5;
    } else if (latestHub === 'PEMBA') {
      const d = diffDays(pembaMs, todayMs);
      locationTitle = t('rdaTracking.atFinalPembaToClose');
      locationSubtitle = t('rdaTracking.arrivalReadyClose', { date: pembaDate, ago: d !== null ? ` (${formatDaysAgo(d)})` : '' });
      locationTone = 'emerald';
      currentStepNumber = 4;
    } else if (latestHub === 'MAPUTO') {
      const d = diffDays(maputoMs, todayMs);
      locationTitle = t('rdaTracking.atTransitMaputo');
      locationSubtitle = t('rdaTracking.entryNextPemba', { date: maputoDate, ago: d !== null ? ` (${formatDaysAgo(d)})` : '' });
      locationTone = 'sky';
      currentStepNumber = 3;
    } else if (latestHub === 'ITALY') {
      const d = diffDays(italyMs, todayMs);
      locationTitle = t('rdaTracking.atTransitItaly');
      locationSubtitle = t('rdaTracking.entryTransitMz', { date: italyDate, ago: d !== null ? ` (${formatDaysAgo(d)})` : '' });
      locationTone = 'indigo';
      currentStepNumber = 2;
    } else if (hasPo) {
      const d = diffDays(poMs ?? rdaMs, todayMs);
      locationTitle = t('rdaTracking.atOriginPoIssued');
      locationSubtitle = t('rdaTracking.poAwaitingFirstPoint', {
        po: poNo || t('rdaTracking.recordedFem'),
        datePart: poDate ? t('rdaTracking.onDatePart', { date: poDate }) : '',
        ago: d !== null ? ` (${formatDaysAgo(d)})` : '',
      });
      locationTone = 'amber';
      currentStepNumber = 1;
    } else {
      const d = diffDays(rdaMs, todayMs);
      locationTitle = t('rdaTracking.atOriginAwaitingPo');
      locationSubtitle = t('rdaTracking.noPoAssignedYet', {
        datePart: rdaDate ? t('rdaTracking.issuedOnDate', { date: rdaDate }) : t('rdaTracking.rdaDateNotRecorded'),
        ago: d !== null ? ` (${formatDaysAgo(d)})` : '',
      });
      locationTone = 'amber';
      currentStepNumber = 1;
    }

    return {
      steps,
      locationTitle,
      locationSubtitle,
      locationTone,
      currentStepNumber,
      isReceived,
      isCancelled,
    };
  }, [group, item, t]);

  const toneHeaderClasses: Record<
    'emerald' | 'indigo' | 'sky' | 'amber' | 'rose',
    { iconBg: string; titleText: string }
  > = {
    emerald: {
      iconBg: 'bg-emerald-600 text-white',
      titleText: 'text-emerald-800 dark:text-emerald-300',
    },
    indigo: {
      iconBg: 'bg-indigo-600 text-white',
      titleText: 'text-indigo-800 dark:text-indigo-300',
    },
    sky: {
      iconBg: 'bg-sky-600 text-white',
      titleText: 'text-sky-800 dark:text-sky-300',
    },
    amber: {
      iconBg: 'bg-amber-500 text-slate-950',
      titleText: 'text-amber-800 dark:text-amber-300',
    },
    rose: {
      iconBg: 'bg-rose-600 text-white',
      titleText: 'text-rose-800 dark:text-rose-300',
    },
  };

  const getNodeVisual = (step: TimelineStep) => {
    if (step.status === 'CANCELLED') {
      return {
        circle: 'bg-rose-600 text-white',
        statusColor: 'text-rose-600 dark:text-rose-400',
        titleColor: 'text-slate-900 dark:text-white',
        icon: <XCircle className="w-4 h-4" />,
      };
    }
    if (step.status === 'COMPLETED') {
      return {
        circle: 'bg-emerald-600 text-white',
        statusColor: 'text-emerald-700 dark:text-emerald-400',
        titleColor: 'text-slate-900 dark:text-white',
        icon: <Check className="w-4 h-4 stroke-[2.5]" />,
      };
    }
    if (step.status === 'CURRENT') {
      const activeCircle =
        step.accent === 'indigo'
          ? 'bg-indigo-600 text-white ring-4 ring-indigo-500/25'
          : step.accent === 'sky'
            ? 'bg-sky-600 text-white ring-4 ring-sky-500/25'
            : step.accent === 'emerald'
              ? 'bg-emerald-600 text-white ring-4 ring-emerald-500/25'
              : 'bg-amber-500 text-slate-950 ring-4 ring-amber-500/25';

      const activeText =
        step.accent === 'indigo'
          ? 'text-indigo-700 dark:text-indigo-300'
          : step.accent === 'sky'
            ? 'text-sky-700 dark:text-sky-300'
            : step.accent === 'emerald'
              ? 'text-emerald-700 dark:text-emerald-300'
              : 'text-amber-700 dark:text-amber-300';

      const activeIcon =
        step.id === 'ORIGIN' ? (
          <FileText className="w-4 h-4" />
        ) : step.id === 'PEMBA' ? (
          <MapPin className="w-4 h-4" />
        ) : (
          <Truck className="w-4 h-4" />
        );

      return {
        circle: activeCircle,
        statusColor: activeText,
        titleColor: 'text-slate-900 dark:text-white',
        icon: activeIcon,
      };
    }
    if (step.status === 'READY') {
      return {
        circle:
          'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-2 border-emerald-500/60',
        statusColor: 'text-emerald-700 dark:text-emerald-400',
        titleColor: 'text-slate-900 dark:text-white',
        icon: <CheckCircle2 className="w-4 h-4" />,
      };
    }
    if (step.status === 'SKIPPED') {
      return {
        circle:
          'bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border border-dashed border-slate-300 dark:border-slate-700',
        statusColor: 'text-slate-400 dark:text-slate-500',
        titleColor: 'text-slate-500 dark:text-slate-400',
        icon: <Minus className="w-3.5 h-3.5" />,
      };
    }
    return {
      circle:
        'bg-white dark:bg-slate-900 text-slate-400 dark:text-slate-500 border border-slate-300 dark:border-slate-700',
      statusColor: 'text-slate-400 dark:text-slate-500',
      titleColor: 'text-slate-500 dark:text-slate-400',
      icon: <Clock className="w-3.5 h-3.5" />,
    };
  };

  const isConnectorTraversed = (leftStep: TimelineStep, rightStep: TimelineStep): boolean => {
    if (leftStep.status === 'COMPLETED' || leftStep.status === 'SKIPPED') {
      return (
        rightStep.status === 'COMPLETED' ||
        rightStep.status === 'CURRENT' ||
        rightStep.status === 'SKIPPED' ||
        rightStep.status === 'READY'
      );
    }
    return false;
  };

  const headerTone = toneHeaderClasses[model.locationTone];

  return (
    <section
      aria-label={t('rdaTracking.timelineAriaLabel')}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 overflow-hidden"
    >
      {/* Top Location Summary Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-white/80 dark:bg-slate-900/70">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${headerTone.iconBg}`}
          >
            {model.isCancelled ? (
              <XCircle className="w-4 h-4" />
            ) : model.isReceived ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <MapPin className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('rdaTracking.materialCurrentLoc')}</div>
            <div className={`text-sm font-bold leading-snug ${headerTone.titleText}`}>
              {model.locationTitle}
            </div>
            <p className="text-[11.5px] text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
              {model.locationSubtitle}
            </p>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 shrink-0 font-mono tabular-nums self-start sm:self-center">
          <span>
            {model.currentStepNumber > 0 ? `Etapa ${model.currentStepNumber}/5` : t('rdaTracking.closedFem')}
          </span>
          <span aria-hidden="true">·</span>
          <span>{t('rdaTracking.rowHash')}{item.rowNumber}</span>
        </div>
      </div>

      {/* DESKTOP HORIZONTAL TRACK (Origem -> Pontos de Trânsito -> Destino Final) */}
      <div className="hidden sm:block px-5 pt-4 pb-5">
        {/* 3 Macro Zone Headers aligned to the 5-column step grid */}
        <div className="grid grid-cols-5 gap-2 mb-3 text-[11px] font-semibold">
          <div className="col-span-1 text-amber-700 dark:text-amber-400 pb-1.5 border-b border-amber-500/30">
            {t('rdaTracking.origin')}</div>
          <div className="col-span-2 text-indigo-700 dark:text-indigo-300 pb-1.5 border-b border-indigo-500/30 text-center">
            {t('rdaTracking.transitPoints')}</div>
          <div className="col-span-2 text-emerald-700 dark:text-emerald-400 pb-1.5 border-b border-emerald-500/30 text-right">
            {t('rdaTracking.finalDestPembaDot')}</div>
        </div>

        {/* Connected 5-Stop Stepper */}
        <div className="grid grid-cols-5 gap-1">
          {model.steps.map((step, idx) => {
            const visual = getNodeVisual(step);
            const prevStep = idx > 0 ? model.steps[idx - 1] : null;
            const nextStep = idx < model.steps.length - 1 ? model.steps[idx + 1] : null;
            const leftTraversed = prevStep ? isConnectorTraversed(prevStep, step) : false;
            const rightTraversed = nextStep ? isConnectorTraversed(step, nextStep) : false;
            const leftBypassed =
              prevStep && (prevStep.status === 'SKIPPED' || step.status === 'SKIPPED');
            const rightBypassed =
              nextStep && (step.status === 'SKIPPED' || nextStep.status === 'SKIPPED');

            return (
              <div key={step.id} className="flex flex-col items-center text-center min-w-0">
                {/* Node + Left/Right Horizontal Rails */}
                <div className="relative w-full flex items-center justify-center h-9">
                  {/* Left half-rail */}
                  {idx > 0 && (
                    <div
                      aria-hidden="true"
                      className={`absolute left-0 right-1/2 top-1/2 -translate-y-1/2 ${
                        leftTraversed
                          ? leftBypassed
                            ? 'border-t-2 border-dashed border-emerald-500/60'
                            : 'h-[2px] bg-emerald-500 dark:bg-emerald-400'
                          : 'border-t-2 border-dashed border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  )}

                  {/* Right half-rail */}
                  {idx < model.steps.length - 1 && (
                    <div
                      aria-hidden="true"
                      className={`absolute left-1/2 right-0 top-1/2 -translate-y-1/2 ${
                        rightTraversed
                          ? rightBypassed
                            ? 'border-t-2 border-dashed border-emerald-500/60'
                            : 'h-[2px] bg-emerald-500 dark:bg-emerald-400'
                          : 'border-t-2 border-dashed border-slate-300 dark:border-slate-700'
                      }`}
                    />
                  )}

                  {/* Leg transit duration indicator over incoming segment */}
                  {step.legDaysFromPrev !== null && step.legDaysFromPrev !== undefined && (
                    <span
                      title={t('rdaTracking.transitTimeToStep', { step: step.title })}
                      className="absolute -top-2.5 left-0 -translate-x-1/2 text-[10px] font-mono tabular-nums font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 px-1"
                    >
                      +{step.legDaysFromPrev}d
                    </span>
                  )}

                  {/* Step Circle */}
                  <div
                    className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center transition-transform duration-150 ${visual.circle}`}
                  >
                    {visual.icon}
                  </div>
                </div>

                {/* Step Title, Explicit State, Date & Detail */}
                <div className="mt-2 px-1 w-full min-w-0 space-y-0.5">
                  <div className={`text-xs font-bold leading-tight truncate ${visual.titleColor}`}>
                    {step.title}
                  </div>
                  <div className={`text-[11px] font-semibold leading-tight ${visual.statusColor}`}>
                    {step.statusText}
                  </div>
                  <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 tabular-nums truncate pt-0.5">
                    {step.dateStr}
                  </div>
                  <div
                    className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate"
                    title={step.detail}
                  >
                    {step.detail}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* MOBILE VERTICAL TRACK */}
      <div className="sm:hidden px-4 py-4">
        <ol className="space-y-0">
          {model.steps.map((step, idx) => {
            const visual = getNodeVisual(step);
            const nextStep = idx < model.steps.length - 1 ? model.steps[idx + 1] : null;
            const downTraversed = nextStep ? isConnectorTraversed(step, nextStep) : false;
            const isLast = idx === model.steps.length - 1;

            return (
              <li key={step.id} className="relative flex gap-3.5 pb-4 last:pb-0">
                {/* Vertical connector line */}
                {!isLast && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[15px] top-8 bottom-0 ${
                      downTraversed
                        ? 'w-[2px] bg-emerald-500 dark:bg-emerald-400'
                        : 'border-l-2 border-dashed border-slate-300 dark:border-slate-700'
                    }`}
                  />
                )}

                {/* Node */}
                <div
                  className={`relative z-10 w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${visual.circle}`}
                >
                  {visual.icon}
                </div>

                {/* Content */}
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                      <span className={`text-xs font-bold ${visual.titleColor}`}>{step.title}</span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        · {step.zoneLabel}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                      {step.dateStr}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <span className={`text-[11px] font-semibold ${visual.statusColor}`}>
                      {step.statusText}
                    </span>
                    {step.legDaysFromPrev !== null && step.legDaysFromPrev !== undefined && (
                      <span className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        +{step.legDaysFromPrev}{t('rdaTracking.dTransit')}</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {step.detail}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};
