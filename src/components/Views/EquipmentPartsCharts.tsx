import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
} from 'recharts';
import {
  EquipmentReportRow,
  PartClassificationSummary,
  HeatmapMatrixData,
  PartClassCode,
} from '../../utils/equipmentPartsReport';
import { formatEurStrict, formatNumberPt } from '../../utils/equipmentPartsExport';
import { useLanguage } from '../../i18n/LanguageContext';

interface TopEquipmentsBarChartProps {
  rows: EquipmentReportRow[];
  onSelectEquipment?: (fleetOrLabel: string) => void;
}

export const TopEquipmentsBarChart: React.FC<TopEquipmentsBarChartProps> = ({
  rows,
  onSelectEquipment,
}) => {
  const { t } = useLanguage();
  const chartData = useMemo(() => {
    return rows
      .filter((r) => r.hasMovement)
      .slice(0, 15)
      .map((r) => ({
      name: r.fleetNo && r.fleetNo !== 'RENTAL' ? r.fleetNo : r.label.slice(0, 18),
      fullLabel: r.label,
      searchKey: r.fleetNo && r.fleetNo !== 'RENTAL' ? r.fleetNo : r.assetNo || r.plateNo || r.label,
      Pedida: r.qtyRequested,
      Recebida: r.qtyReceived,
      Saída: r.qtyExitedSameEquip,
      Desvio: r.qtyExitedOtherEquip,
    }));
  }, [rows]);

  if (chartData.length === 0) {
    return (
      <div className="flex h-72 items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
        {t('b4b.noEquipChartData')}</div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('b4b.top15EquipChartTitle')}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('b4b.accumQtyDesc')}</p>
        </div>
      </div>
      <div className="h-80 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 16, left: 0, bottom: 42 }}
            onClick={(state: any) => {
              if (onSelectEquipment && state?.activePayload?.[0]?.payload?.searchKey) {
                onSelectEquipment(state.activePayload[0].payload.searchKey);
              }
            }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.45} />
            <XAxis
              dataKey="name"
              angle={-32}
              textAnchor="end"
              interval={0}
              height={54}
              tick={{ fontSize: 11, fill: '#64748b' }}
            />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
            <Tooltip
              contentStyle={{
                backgroundColor: '#0f172a',
                borderColor: '#334155',
                borderRadius: '0.5rem',
                color: '#f8fafc',
                fontSize: '12px',
              }}
              labelFormatter={(_label, payload) =>
                payload?.[0]?.payload?.fullLabel || String(_label)
              }
            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
            <Bar dataKey="Pedida" fill="#3b82f6" radius={[3, 3, 0, 0]} maxBarSize={22} />
            <Bar dataKey="Recebida" fill="#10b981" radius={[3, 3, 0, 0]} maxBarSize={22} />
            <Bar dataKey="Saída" fill="#f97316" radius={[3, 3, 0, 0]} maxBarSize={22} />
            <Bar dataKey="Desvio" fill="#eab308" radius={[3, 3, 0, 0]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

interface ClassificationsDonutChartProps {
  classifications: PartClassificationSummary[];
  canViewEur: boolean;
  selectedClasses: PartClassCode[];
  onToggleClass?: (code: PartClassCode) => void;
}

export const ClassificationsDonutChart: React.FC<ClassificationsDonutChartProps> = ({
  classifications,
  canViewEur,
  selectedClasses,
  onToggleClass,
}) => {
  const { t } = useLanguage();
  const [metric, setMetric] = useState<'pnCount' | 'stockQty' | 'stockEur'>('pnCount');
  const activeMetric = !canViewEur && metric === 'stockEur' ? 'pnCount' : metric;

  const data = useMemo(() => {
    return classifications
      .map((c) => ({
        code: c.code,
        name: `${c.code} — ${c.shortLabel}`,
        value:
          activeMetric === 'stockEur'
            ? c.stockEur
            : activeMetric === 'stockQty'
            ? c.stockQty
            : c.pnCount,
        pnCount: c.pnCount,
        stockQty: c.stockQty,
        stockEur: c.stockEur,
        color: c.color,
      }))
      .filter((d) => d.value > 0);
  }, [classifications, activeMetric]);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('b4b.distByClassAG')}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('b4b.clickClassFilter')}</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMetric('pnCount')}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              activeMetric === 'pnCount'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            PNs
          </button>
          <button
            type="button"
            onClick={() => setMetric('stockQty')}
            className={`rounded-md px-2.5 py-1 font-medium transition ${
              activeMetric === 'stockQty'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            {t('table.quantity')}</button>
          {canViewEur && (
            <button
              type="button"
              onClick={() => setMetric('stockEur')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                activeMetric === 'stockEur'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              EUR
            </button>
          )}
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
          {t('b4b.noMetricData')}</div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className="h-64 lg:col-span-6">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={92}
                  paddingAngle={2}
                  onClick={(entry: any) => {
                    if (onToggleClass && entry?.code) {
                      onToggleClass(entry.code as PartClassCode);
                    }
                  }}
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.code}
                      fill={entry.color}
                      stroke={selectedClasses.includes(entry.code) ? '#0f172a' : 'transparent'}
                      strokeWidth={selectedClasses.includes(entry.code) ? 2.5 : 0}
                      className="cursor-pointer"
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    borderColor: '#334155',
                    borderRadius: '0.5rem',
                    color: '#f8fafc',
                    fontSize: '12px',
                  }}
                  formatter={(value: any) =>
                    activeMetric === 'stockEur'
                      ? formatEurStrict(Number(value))
                      : formatNumberPt(Number(value))
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="space-y-1.5 lg:col-span-6">
            {classifications.map((c) => {
              const isSelected = selectedClasses.includes(c.code);
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => onToggleClass?.(c.code)}
                  className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                    isSelected
                      ? 'border-slate-900 dark:border-slate-200 bg-slate-100 dark:bg-slate-800'
                      : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: c.color }}
                    />
                    <span className="font-bold text-slate-900 dark:text-slate-100">{c.code}</span>
                    <span className="truncate text-slate-600 dark:text-slate-300">
                      {c.shortLabel}
                    </span>
                  </span>
                  <span className="ml-2 shrink-0 font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200">
                    {activeMetric === 'stockEur'
                      ? formatEurStrict(c.stockEur)
                      : activeMetric === 'stockQty'
                      ? formatNumberPt(c.stockQty)
                      : `${c.pnCount} PN`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

interface PartEquipmentHeatmapProps {
  matrix: HeatmapMatrixData;
  onSelectPart?: (pn: string) => void;
}

interface HeatmapScatterPoint {
  xIndex: number;
  yIndex: number;
  partKey: string;
  partNumber: string;
  description: string;
  equipmentKey: string;
  equipmentLabel: string;
  applicationCount: number;
  qty: number;
  value: number;
  lastDate: string;
}

function getHeatmapTileColors(value: number, maxValue: number): {
  fill: string;
  stroke: string;
  text: string;
} {
  if (value <= 0 || maxValue <= 0) {
    return {
      fill: 'rgba(148, 163, 184, 0.14)',
      stroke: 'rgba(148, 163, 184, 0.22)',
      text: '#94a3b8',
    };
  }
  const ratio = value / maxValue;
  if (ratio >= 0.85) {
    return { fill: '#c2410c', stroke: '#9a3412', text: '#ffffff' }; // orange-700
  }
  if (ratio >= 0.6) {
    return { fill: '#ea580c', stroke: '#c2410c', text: '#ffffff' }; // orange-600
  }
  if (ratio >= 0.35) {
    return { fill: '#fb923c', stroke: '#f97316', text: '#431407' }; // orange-400
  }
  if (ratio >= 0.15) {
    return { fill: '#fcd34d', stroke: '#f59e0b', text: '#78350f' }; // amber-300
  }
  return { fill: '#fef3c7', stroke: '#fcd34d', text: '#92400e' }; // amber-100
}

export const PartEquipmentHeatmap: React.FC<PartEquipmentHeatmapProps> = ({
  matrix,
  onSelectPart,
}) => {
  const { t } = useLanguage();
  const [metric, setMetric] = useState<'frequency' | 'qty'>('frequency');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const maxValue = metric === 'frequency' ? matrix.maxApplications : matrix.maxQty;

  const scatterData = useMemo<HeatmapScatterPoint[]>(() => {
    const points: HeatmapScatterPoint[] = [];
    matrix.parts.forEach((part, yIndex) => {
      matrix.equipments.forEach((eq, xIndex) => {
        const cell = matrix.cells[`${part.partKey}__${eq.equipmentKey}`];
        const applicationCount = cell?.applicationCount || 0;
        const qty = cell?.qty || 0;
        points.push({
          xIndex,
          yIndex,
          partKey: part.partKey,
          partNumber: part.partNumber,
          description: part.description,
          equipmentKey: eq.equipmentKey,
          equipmentLabel: eq.label,
          applicationCount,
          qty,
          value: metric === 'frequency' ? applicationCount : qty,
          lastDate: cell?.lastDate || '',
        });
      });
    });
    return points;
  }, [matrix, metric]);

  const totalApplications = useMemo(
    () => matrix.parts.reduce((acc, p) => acc + p.totalApplications, 0),
    [matrix.parts]
  );

  if (matrix.parts.length === 0 || matrix.equipments.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
        {t('b4b.noHeatmapParts')}</div>
    );
  }

  const rowHeight = 36;
  const colWidth = 72;
  const yAxisWidth = 152;
  const topMargin = 58;
  const bottomMargin = 16;
  const rightMargin = 20;
  const chartHeight = Math.max(260, matrix.parts.length * rowHeight + topMargin + bottomMargin);
  const minChartWidth = Math.max(
    640,
    yAxisWidth + rightMargin + matrix.equipments.length * colWidth
  );

  const xTicks = matrix.equipments.map((_, i) => i);
  const yTicks = matrix.parts.map((_, i) => i);

  const tileWidth = Math.max(36, colWidth - 10);
  const tileHeight = rowHeight - 8;

  const renderHeatTile = (props: any) => {
    const { cx, cy, payload } = props;
    if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return null;
    const pt = payload as HeatmapScatterPoint;
    const cellId = `${pt.partKey}__${pt.equipmentKey}`;
    const isHovered = hoveredKey === cellId;
    const colors = getHeatmapTileColors(pt.value, maxValue);
    const displayLabel =
      pt.value > 0
        ? metric === 'frequency'
          ? `${pt.applicationCount}×`
          : formatNumberPt(pt.qty)
        : '·';

    return (
      <g
        transform={`translate(${cx}, ${cy})`}
        onMouseEnter={() => setHoveredKey(cellId)}
        onMouseLeave={() => setHoveredKey(null)}
        onClick={() => {
          if (pt.value > 0 && onSelectPart) {
            onSelectPart(pt.partNumber);
          }
        }}
        style={{ cursor: pt.value > 0 && onSelectPart ? 'pointer' : 'default' }}
      >
        <rect
          x={-tileWidth / 2}
          y={-tileHeight / 2}
          width={tileWidth}
          height={tileHeight}
          rx={6}
          ry={6}
          fill={colors.fill}
          stroke={isHovered ? '#0f172a' : colors.stroke}
          strokeWidth={isHovered ? 2 : 1}
        />
        <text
          x={0}
          y={4}
          textAnchor="middle"
          fill={colors.text}
          fontSize={pt.value > 0 ? 11 : 13}
          fontWeight={pt.value > 0 ? 700 : 400}
          fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
        >
          {displayLabel}
        </text>
      </g>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900/70 p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('b4b.heatmapTitle')}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Top {matrix.parts.length} {t('b4b.pnMultiEquipTop')} {matrix.equipments.length}{' '}
            {t('b4b.equipmentsOpenLower')}{formatNumberPt(totalApplications)} {t('b4b.recordedAppsHeatmapSuffix')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Seletor Frequência vs Quantidade */}
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMetric('frequency')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metric === 'frequency'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t('b4b.freqNumAppl')}</button>
            <button
              type="button"
              onClick={() => setMetric('qty')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metric === 'qty'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t('b4b.qtyUnits')}</button>
          </div>

          {/* Legenda de intensidade */}
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>0</span>
            <span
              className="h-3.5 w-4 rounded-xs border border-slate-300/70 dark:border-slate-700"
              style={{ backgroundColor: 'rgba(148, 163, 184, 0.14)' }}
            />
            <span className="h-3.5 w-4 rounded-xs" style={{ backgroundColor: '#fef3c7' }} />
            <span className="h-3.5 w-4 rounded-xs" style={{ backgroundColor: '#fcd34d' }} />
            <span className="h-3.5 w-4 rounded-xs" style={{ backgroundColor: '#fb923c' }} />
            <span className="h-3.5 w-4 rounded-xs" style={{ backgroundColor: '#ea580c' }} />
            <span className="h-3.5 w-4 rounded-xs" style={{ backgroundColor: '#c2410c' }} />
            <span className="font-mono tabular-nums">
              {t('b4b.maxShortColon')} {metric === 'frequency' ? `${maxValue}×` : formatNumberPt(maxValue)}
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div style={{ minWidth: `${minChartWidth}px`, height: `${chartHeight}px` }}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart
              margin={{ top: topMargin, right: rightMargin, bottom: bottomMargin, left: 8 }}
            >
              <CartesianGrid
                strokeDasharray="2 2"
                stroke="#cbd5e1"
                opacity={0.35}
                vertical={false}
              />
              <XAxis
                type="number"
                dataKey="xIndex"
                domain={[-0.5, matrix.equipments.length - 0.5]}
                ticks={xTicks}
                interval={0}
                orientation="top"
                axisLine={{ stroke: '#cbd5e1', strokeOpacity: 0.6 }}
                tickLine={false}
                tick={({ x, y, payload }: any) => {
                  const eq = matrix.equipments[payload?.value];
                  if (!eq) return <g />;
                  const shortLabel =
                    eq.label.length > 13 ? `${eq.label.slice(0, 12)}…` : eq.label;
                  return (
                    <g transform={`translate(${x},${y})`}>
                      <text
                        x={0}
                        y={-6}
                        textAnchor="start"
                        transform="rotate(-32)"
                        className="fill-slate-600 dark:fill-slate-300"
                        fontSize={10.5}
                        fontWeight={600}
                      >
                        <title>{eq.label}</title>
                        {shortLabel}
                      </text>
                    </g>
                  );
                }}
              />
              <YAxis
                type="number"
                dataKey="yIndex"
                domain={[-0.5, matrix.parts.length - 0.5]}
                ticks={yTicks}
                interval={0}
                reversed
                width={yAxisWidth}
                axisLine={{ stroke: '#cbd5e1', strokeOpacity: 0.6 }}
                tickLine={false}
                tick={({ x, y, payload }: any) => {
                  const part = matrix.parts[payload?.value];
                  if (!part) return <g />;
                  const pnLabel =
                    part.partNumber.length > 18
                      ? `${part.partNumber.slice(0, 17)}…`
                      : part.partNumber;
                  return (
                    <g
                      transform={`translate(${x},${y})`}
                      onClick={() => onSelectPart?.(part.partNumber)}
                      style={{ cursor: onSelectPart ? 'pointer' : 'default' }}
                    >
                      <text
                        x={-8}
                        y={4}
                        textAnchor="end"
                        className="fill-slate-800 dark:fill-slate-100"
                        fontSize={11}
                        fontWeight={700}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                      >
                        <title>{`${part.partNumber} — ${part.description}`}</title>
                        {pnLabel}
                      </text>
                    </g>
                  );
                }}
              />
              <ZAxis type="number" dataKey="value" range={[100, 100]} />
              <Tooltip
                cursor={false}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const pt = payload[0].payload as HeatmapScatterPoint;
                  return (
                    <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 shadow-lg">
                      <div className="font-mono font-bold text-orange-400">{pt.partNumber}</div>
                      <div className="max-w-[240px] truncate text-[11px] text-slate-300">
                        {pt.description}
                      </div>
                      <div className="mt-1.5 border-t border-slate-700/80 pt-1.5 space-y-0.5">
                        <div>
                          <span className="text-slate-400">{t('b4b.equipColon')} </span>
                          <span className="font-semibold text-white">{pt.equipmentLabel}</span>
                        </div>
                        <div className="font-mono tabular-nums">
                          <span className="text-slate-400">{t('b4b.freqColon')} </span>
                          <span className="font-bold text-amber-300">
                            {pt.applicationCount}{' '}
                            {pt.applicationCount === 1 ? t('b4b.applicationLower') : t('b4b.applicationsLower')}
                          </span>
                        </div>
                        <div className="font-mono tabular-nums">
                          <span className="text-slate-400">{t('b4b.totalQtyColon')} </span>
                          <span className="font-semibold text-white">
                            {formatNumberPt(pt.qty)} un
                          </span>
                        </div>
                        {pt.lastDate && (
                          <div className="font-mono text-[11px] text-slate-400">
                            {t('b4a.lastOutboundColon')} {pt.lastDate}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
              <Scatter
                name="Aplicações"
                data={scatterData}
                shape={renderHeatTile}
                isAnimationActive={false}
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
