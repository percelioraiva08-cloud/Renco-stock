import React, { useMemo } from 'react';
import { RdaTrackingGroup, RdaTrackingRow } from '../../types/rdaTracking';
import { useLanguage } from '../../i18n/LanguageContext';

interface RdaTrackingTimelineProps {
  group: RdaTrackingGroup;
  item: RdaTrackingRow;
}

export type TrackingState =
  | 'AWAITING_PO'
  | 'IN_PROGRESS'
  | 'DELIVERED_UNCONFIRMED'
  | 'RECEIVED'
  | 'OVERDUE'
  | 'CANCELLED';

interface ParsedDate {
  ms: number;
  formatted: string;
}

export const EMPTY_PLACEHOLDER = '—';

export function cleanTrackingText(val?: string | number | null): string {
  if (val === undefined || val === null) return '';
  const s = String(val).trim();
  if (!s) return '';
  const upper = s.toUpperCase();
  if (
    s === '-' ||
    s === '—' ||
    s === '--' ||
    upper === 'N/A' ||
    upper === '#N/A' ||
    upper === '#REF!' ||
    upper === '#VALUE!' ||
    upper === '#DIV/0!'
  ) {
    return '';
  }
  return s;
}

export function isSerProvStatus(status?: string | null): boolean {
  const normalized = String(status || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  return (
    normalized === 'SER.PROV' ||
    normalized === 'SER.PROV.' ||
    normalized === 'SERV.PROV' ||
    normalized === 'SERV.PROV.' ||
    normalized === 'SERPROV'
  );
}

export function resolveRdaDestination(
  rdaNo?: string | null,
  warehouseId?: string | null
): string {
  const code = String(rdaNo || '').trim().toUpperCase();
  if (code) {
    if (/^PB(?:\b|[\d\-_\/\s])/.test(code) || code === 'PB' || code.includes('PB')) {
      return 'W.H Pemba';
    }
    if (/^AF(?:\b|[\d\-_\/\s])/.test(code) || code === 'AF') {
      return 'W.H Afungi';
    }
    if (/^MP(?:\b|[\d\-_\/\s])/.test(code) || code === 'MP') {
      return 'W.H Maputo';
    }
  }
  const wh = String(warehouseId || '').trim().toUpperCase();
  if (wh === 'AFUNGI') return 'W.H Afungi';
  if (wh === 'MAPUTO') return 'W.H Maputo';
  return 'W.H Pemba';
}

export function parseTrackingDate(val?: string | null): ParsedDate | null {
  const s = cleanTrackingText(val);
  if (!s) return null;

  let day: number | null = null;
  let month: number | null = null;
  let year: number | null = null;

  const dmy = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:\s.*)?$/);
  if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
    if (year < 100) year += 2000;
  } else {
    const ymd = s.match(/^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:[T\s].*)?$/);
    if (ymd) {
      year = Number(ymd[1]);
      month = Number(ymd[2]);
      day = Number(ymd[3]);
    }
  }

  if (day === null || month === null || year === null) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(year, month - 1, day);
  if (
    isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const yyyy = String(year).padStart(4, '0');

  return {
    ms: date.getTime(),
    formatted: `${dd}/${mm}/${yyyy}`,
  };
}

export function formatDateDDMMYYYY(val?: string | null): string {
  const cleaned = cleanTrackingText(val);
  if (!cleaned) return EMPTY_PLACEHOLDER;
  const parsed = parseTrackingDate(cleaned);
  return parsed ? parsed.formatted : cleaned;
}

export function formatDisplayText(val?: string | number | null): string {
  const cleaned = cleanTrackingText(val);
  return cleaned || EMPTY_PLACEHOLDER;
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

export function computeRdaTrackingStatus(
  params: {
    status?: string | null;
    poNo?: string | null;
    poDate?: string | null;
    prevEntrega?: string | null;
    entradaPemba?: string | null;
    prevVencida?: number | null;
  },
  t: (key: string, vars?: Record<string, string | number>) => string
): {
  state: TrackingState;
  label: string;
  toneClass: string;
  receiptConfirmation: string;
} {
  const now = new Date();
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const effectiveStatus = cleanTrackingText(params.status);
  const poNo = cleanTrackingText(params.poNo);
  const poDateRaw = cleanTrackingText(params.poDate);
  const prevEntregaRaw = cleanTrackingText(params.prevEntrega);
  const pembaEntryRaw = cleanTrackingText(params.entradaPemba);

  const isCancelled = isCancelledStatus(effectiveStatus);
  const isReceived = isReceivedStatus(effectiveStatus);
  const hasArrivedPemba = Boolean(pembaEntryRaw);
  const hasPo = Boolean(poNo || poDateRaw);

  const prevEntregaParsed = parseTrackingDate(prevEntregaRaw);
  const isOverdue =
    !isCancelled &&
    !isReceived &&
    !hasArrivedPemba &&
    ((prevEntregaParsed !== null && prevEntregaParsed.ms < todayMs) ||
      (prevEntregaParsed === null && Number(params.prevVencida || 0) > 0));

  let state: TrackingState;
  if (isCancelled) {
    state = 'CANCELLED';
  } else if (isReceived) {
    state = 'RECEIVED';
  } else if (hasArrivedPemba) {
    state = 'DELIVERED_UNCONFIRMED';
  } else if (isOverdue) {
    state = 'OVERDUE';
  } else if (!hasPo) {
    state = 'AWAITING_PO';
  } else {
    state = 'IN_PROGRESS';
  }

  const statusLabelMap: Record<TrackingState, string> = {
    AWAITING_PO: t('rdaTracking.statusAwaitingPo'),
    IN_PROGRESS: t('rdaTracking.statusInProgress'),
    DELIVERED_UNCONFIRMED: t('rdaTracking.statusDeliveredUnconfirmed'),
    RECEIVED: t('rdaTracking.statusReceived'),
    OVERDUE: t('rdaTracking.statusOverdue'),
    CANCELLED: t('rdaTracking.statusCancelled'),
  };

  const statusToneMap: Record<TrackingState, string> = {
    AWAITING_PO: 'text-amber-700 dark:text-amber-400',
    IN_PROGRESS: 'text-sky-700 dark:text-sky-400',
    DELIVERED_UNCONFIRMED: 'text-teal-700 dark:text-teal-400',
    RECEIVED: 'text-emerald-700 dark:text-emerald-400',
    OVERDUE: 'text-red-700 dark:text-red-400',
    CANCELLED: 'text-slate-500 dark:text-slate-400',
  };

  let receiptConfirmation: string;
  if (state === 'RECEIVED') {
    receiptConfirmation = t('rdaTracking.receiptConfirmed');
  } else if (state === 'DELIVERED_UNCONFIRMED') {
    receiptConfirmation = t('rdaTracking.receiptPendingConfirmation');
  } else if (state === 'CANCELLED') {
    receiptConfirmation = EMPTY_PLACEHOLDER;
  } else {
    receiptConfirmation = t('rdaTracking.receiptAwaitingArrival');
  }

  return {
    state,
    label: statusLabelMap[state],
    toneClass: statusToneMap[state],
    receiptConfirmation,
  };
}

interface FieldRow {
  label: string;
  value: string;
  mono?: boolean;
  toneClass?: string;
}

const FieldList: React.FC<{ rows: FieldRow[] }> = ({ rows }) => (
  <dl className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
    {rows.map((row) => (
      <div
        key={row.label}
        className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-3"
      >
        <dt className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {row.label}:
        </dt>
        <dd
          title={row.value !== EMPTY_PLACEHOLDER ? row.value : undefined}
          className={`text-right break-words min-w-0 ${
            row.mono ? 'font-mono tabular-nums' : ''
          } ${
            row.toneClass
              ? `font-semibold ${row.toneClass}`
              : row.value === EMPTY_PLACEHOLDER
                ? 'text-slate-400 dark:text-slate-500 font-normal'
                : 'text-slate-900 dark:text-slate-100 font-medium'
          }`}
        >
          {row.value}
        </dd>
      </div>
    ))}
  </dl>
);

export function formatRdaCurrencyValue(mzn?: number | null, eur?: number | null): string {
  const parts: string[] = [];
  const fmt = (n: number) =>
    n.toLocaleString('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (typeof mzn === 'number' && Number.isFinite(mzn) && mzn > 0) {
    parts.push(`${fmt(mzn)} MZN`);
  }
  if (typeof eur === 'number' && Number.isFinite(eur) && eur > 0) {
    parts.push(`${fmt(eur)} EUR`);
  }
  return parts.length > 0 ? parts.join(' / ') : EMPTY_PLACEHOLDER;
}

export const RdaTrackingTimeline: React.FC<RdaTrackingTimelineProps> = ({ group, item }) => {
  const { t } = useLanguage();

  const model = useMemo(() => {
    const purchaseSite = cleanTrackingText(item.purchaseSite) || cleanTrackingText(group.purchaseSite);
    const supplier = cleanTrackingText(item.supplierAprov) || cleanTrackingText(group.supplierAprov);
    const rdaNo = cleanTrackingText(item.rdaNo) || cleanTrackingText(group.rdaNo);
    const rdaDateRaw = cleanTrackingText(item.rdaDate) || cleanTrackingText(group.rdaDate);
    const requestor = cleanTrackingText(item.requestor) || cleanTrackingText(group.requestor);
    const project = cleanTrackingText(item.project) || cleanTrackingText(group.project);
    const poNo = cleanTrackingText(item.poNo) || cleanTrackingText(group.poNo);
    const poDateRaw = cleanTrackingText(item.poDate) || cleanTrackingText(group.poDate);

    const prevEntregaRaw = cleanTrackingText(item.prevEntrega) || cleanTrackingText(group.prevEntrega);
    const pembaEntryRaw = cleanTrackingText(item.entradaPemba);
    const effectiveStatus = cleanTrackingText(item.status) || cleanTrackingText(group.status);

    const destinationTitle = resolveRdaDestination(rdaNo, item.warehouseId);

    const computed = computeRdaTrackingStatus(
      {
        status: effectiveStatus,
        poNo,
        poDate: poDateRaw,
        prevEntrega: prevEntregaRaw,
        entradaPemba: pembaEntryRaw,
        prevVencida: item.prevVencida,
      },
      t
    );

    const rdaValueMzn =
      (typeof item.totalPriceMzn === 'number' && item.totalPriceMzn > 0
        ? item.totalPriceMzn
        : group.totalValueMzn) || 0;
    const rdaValueEur =
      (typeof item.totalPriceEur === 'number' && item.totalPriceEur > 0
        ? item.totalPriceEur
        : group.totalValueEur) || 0;
    const formattedRdaValue = formatRdaCurrencyValue(rdaValueMzn, rdaValueEur);

    const originRows: FieldRow[] = [
      {
        label: t('inv.supplier'),
        value: formatDisplayText(supplier),
      },
      {
        label: t('rdaTracking.rdaNumber'),
        value: formatDisplayText(rdaNo),
        mono: true,
      },
      {
        label: t('rdaTracking.rdaDateLabel'),
        value: formatDateDDMMYYYY(rdaDateRaw),
        mono: true,
      },
      {
        label: t('rdaTracking.requestorLabel'),
        value: formatDisplayText(requestor),
      },
      {
        label: t('rdaTracking.projectLabel'),
        value: formatDisplayText(project),
      },
      {
        label: t('rdaTracking.poNumberLabel'),
        value: formatDisplayText(poNo),
        mono: true,
      },
      {
        label: t('rdaTracking.poDateLabel'),
        value: formatDateDDMMYYYY(poDateRaw),
        mono: true,
      },
      {
        label: t('rdaTracking.rdaValueLabel'),
        value: formattedRdaValue,
        mono: true,
      },
    ];

    const destinationRows: FieldRow[] = [
      {
        label: t('rdaTracking.expectedDeliveryLabel'),
        value: formatDateDDMMYYYY(prevEntregaRaw),
        mono: true,
      },
      {
        label: t('rdaTracking.pembaEntryLabel'),
        value: formatDateDDMMYYYY(pembaEntryRaw),
        mono: true,
      },
      {
        label: t('rdaTracking.statusLabel'),
        value: computed.label,
        toneClass: computed.toneClass,
      },
      {
        label: t('rdaTracking.receiptConfirmationLabel'),
        value: computed.receiptConfirmation,
      },
    ];

    return {
      originTitle: purchaseSite || t('rdaTracking.originNotSpecified'),
      hasOrigin: Boolean(purchaseSite),
      destinationTitle,
      statusLabel: computed.label,
      statusToneClass: computed.toneClass,
      originRows,
      destinationRows,
    };
  }, [group, item, t]);

  return (
    <section aria-label={t('rdaTracking.timelineAriaLabel')} className="space-y-3">
      {/* Header Bar */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          {t('rdaTracking.trackingTitle')}
        </h3>
        <div className="flex items-center gap-2 text-xs">
          <span className={`font-semibold ${model.statusToneClass}`}>
            {model.statusLabel}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {t('rdaTracking.rowHash')}
            {item.rowNumber}
          </span>
        </div>
      </div>

      {/* Origin -> Final Destination Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2.5 sm:gap-0">
        {/* Card 1: Origin */}
        <article className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('rdaTracking.origin')}
            </div>
            <h4
              className={`text-sm font-semibold mt-0.5 leading-snug break-words ${
                model.hasOrigin
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 font-medium'
              }`}
            >
              {model.originTitle}
            </h4>
          </div>
          <FieldList rows={model.originRows} />
        </article>

        {/* Connector: Desktop Horizontal Arrow / Mobile Vertical Arrow */}
        <div
          aria-hidden="true"
          className="flex items-center justify-center sm:px-3 py-0.5 sm:py-0 text-slate-400 dark:text-slate-500"
        >
          {/* Desktop horizontal line + arrow */}
          <svg
            className="hidden sm:block w-10 h-5 shrink-0"
            viewBox="0 0 40 20"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <line
              x1="2"
              y1="10"
              x2="35"
              y2="10"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M30 5L36 10L30 15"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>

          {/* Mobile vertical line + arrow */}
          <svg
            className="block sm:hidden w-5 h-7 shrink-0"
            viewBox="0 0 20 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <line
              x1="10"
              y1="2"
              x2="10"
              y2="23"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M5 18L10 24L15 18"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        {/* Card 2: Final Destination */}
        <article className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col">
          <div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('rdaTracking.finalDestination')}
            </div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5 leading-snug">
              {model.destinationTitle}
            </h4>
          </div>
          <FieldList rows={model.destinationRows} />
        </article>
      </div>
    </section>
  );
};
