import React, { useEffect, useRef, useMemo, useState } from 'react';
import * as d3 from 'd3';
import { SheetsDatabase } from '../types';
import { determineRecordWarehouse } from '../utils/warehouseUtils';
import { TrendingUp, Filter } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { getShortMonthName } from '../i18n/formatters';

interface D3ConsumptionTrendsChartProps {
  database: SheetsDatabase;
}

export const D3ConsumptionTrendsChart: React.FC<D3ConsumptionTrendsChartProps> = ({ database }) => {
  const { t, language } = useLanguage();
  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const saidas = Array.isArray(database?.saidas) ? database.saidas : [];

  // Extract unique projects from saidas
  const projectsList = useMemo(() => {
    const pSet = new Set<string>();
    pSet.add('TODOS');
    saidas.forEach((s) => {
      const p = String(s['PROJECT C.C'] || s['PROJECT'] || s['PROJETO'] || '8900').trim();
      if (p) pSet.add(p);
    });
    return Array.from(pSet);
  }, [saidas]);

  const [selectedProject, setSelectedProject] = useState<string>('TODOS');
  const [metricType, setMetricType] = useState<'qty' | 'count'>('qty');

  // Compute last 6 months data for Pemba, Afungi, Maputo
  const chartData = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; year: number; month: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth() + 1;
      const label = `${getShortMonthName(m - 1, language)}/${String(y).slice(-2)}`;
      const key = `${y}-${String(m).padStart(2, '0')}`;
      months.push({ key, label, year: y, month: m });
    }

    const dataMap = new Map<string, { PEMBA: number; AFUNGI: number; MAPUTO: number }>();
    months.forEach((m) => {
      dataMap.set(m.key, { PEMBA: 0, AFUNGI: 0, MAPUTO: 0 });
    });

    saidas.forEach((s) => {
      if (selectedProject !== 'TODOS') {
        const proj = String(s['PROJECT C.C'] || s['PROJECT'] || s['PROJETO'] || '').trim();
        if (proj !== selectedProject) return;
      }

      const wh = determineRecordWarehouse(s, 'PEMBA');
      const rawDate = s.DATE || s['DATA'] || '';
      let y = now.getFullYear();
      let m = now.getMonth() + 1;

      if (rawDate) {
        const str = String(rawDate).trim();
        const ymMatch = str.match(/^(\d{4})[\/\-](\d{1,2})/);
        const dmMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (ymMatch) {
          y = parseInt(ymMatch[1], 10);
          m = parseInt(ymMatch[2], 10);
        } else if (dmMatch) {
          m = parseInt(dmMatch[2], 10);
          y = parseInt(dmMatch[3], 10);
        }
      }

      const key = `${y}-${String(m).padStart(2, '0')}`;
      if (dataMap.has(key)) {
        const entry = dataMap.get(key)!;
        const val = metricType === 'qty' ? (Number(s['QTD'] || 1) || 1) : 1;
        if (wh === 'PEMBA') entry.PEMBA += val;
        else if (wh === 'AFUNGI') entry.AFUNGI += val;
        else if (wh === 'MAPUTO') entry.MAPUTO += val;
      }
    });

    return months.map((m) => {
      const vals = dataMap.get(m.key)!;
      return {
        month: m.label,
        key: m.key,
        PEMBA: vals.PEMBA,
        AFUNGI: vals.AFUNGI,
        MAPUTO: vals.MAPUTO,
      };
    });
  }, [saidas, selectedProject, metricType, language]);

  // Render D3 Chart
  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    d3.select(container).selectAll('*').remove();

    const margin = { top: 30, right: 30, bottom: 40, left: 50 };
    const width = container.clientWidth || 600;
    const height = 320;
    const innerWidth = width - margin.left - margin.right;
    const innerHeight = height - margin.top - margin.bottom;

    const svg = d3
      .select(container)
      .append('svg')
      .attr('width', width)
      .attr('height', height)
      .append('g')
      .attr('transform', `translate(${margin.left},${margin.top})`);

    const x = d3
      .scalePoint()
      .domain(chartData.map((d) => d.month))
      .range([0, innerWidth])
      .padding(0.5);

    const maxVal = d3.max(chartData, (d) => Math.max(d.PEMBA, d.AFUNGI, d.MAPUTO)) || 10;
    const y = d3
      .scaleLinear()
      .domain([0, maxVal * 1.15])
      .nice()
      .range([innerHeight, 0]);

    // Grid lines
    svg
      .append('g')
      .attr('class', 'grid')
      .attr('stroke', '#e2e8f0')
      .attr('stroke-opacity', 0.6)
      .call(
        d3
          .axisLeft(y)
          .ticks(5)
          .tickSize(-innerWidth)
          .tickFormat(() => '')
      );

    // Axes
    svg
      .append('g')
      .attr('transform', `translate(0,${innerHeight})`)
      .call(d3.axisBottom(x))
      .selectAll('text')
      .attr('fill', '#64748b')
      .attr('font-size', '11px');

    svg
      .append('g')
      .call(d3.axisLeft(y).ticks(5))
      .selectAll('text')
      .attr('fill', '#64748b')
      .attr('font-size', '11px');

    const series = [
      { name: 'Pemba', key: 'PEMBA' as const, color: '#2563eb' },
      { name: 'Afungi', key: 'AFUNGI' as const, color: '#9333ea' },
      { name: 'Maputo', key: 'MAPUTO' as const, color: '#10b981' },
    ];

    const tooltip = d3.select(tooltipRef.current);

    series.forEach((s) => {
      const line = d3
        .line<{ month: string; PEMBA: number; AFUNGI: number; MAPUTO: number }>()
        .x((d) => x(d.month) || 0)
        .y((d) => y(d[s.key]) || 0)
        .curve(d3.curveMonotoneX);

      svg
        .append('path')
        .datum(chartData)
        .attr('fill', 'none')
        .attr('stroke', s.color)
        .attr('stroke-width', 3)
        .attr('d', line);

      svg
        .selectAll(`.dot-${s.key}`)
        .data(chartData)
        .enter()
        .append('circle')
        .attr('class', `dot-${s.key}`)
        .attr('cx', (d) => x(d.month) || 0)
        .attr('cy', (d) => y(d[s.key]) || 0)
        .attr('r', 5)
        .attr('fill', s.color)
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 2)
        .on('mouseover', (event, d) => {
          tooltip
            .style('opacity', 1)
            .html(`
              <div class="p-2.5 bg-slate-900 text-white rounded-lg shadow-xl text-xs space-y-1 border border-slate-700">
                <p class="font-bold border-b border-slate-700 pb-1">${d.month} — Armazém ${s.name}</p>
                <p>Consumo: <span class="font-mono font-bold text-emerald-400">${d[s.key]}</span> ${metricType === 'qty' ? 'unidades' : 'saídas'}</p>
                <p class="text-[10px] text-slate-400">Projeto: ${selectedProject}</p>
              </div>
            `)
            .style('left', `${event.offsetX + 15}px`)
            .style('top', `${event.offsetY - 30}px`);
        })
        .on('mouseout', () => {
          tooltip.style('opacity', 0);
        });
    });
  }, [chartData, metricType, selectedProject]);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="w-4.5 h-4.5 text-blue-600" />
            <span>{t('b4b.d3TrendsTitle')}</span>
          </h3>
          <p className="text-xs text-slate-500">{t('b4b.compOutbounds3Sites')}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg">
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={selectedProject}
              onChange={(e) => setSelectedProject(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
            >
              {projectsList.map((p) => (
                <option key={p} value={p}>
                  {p === 'TODOS' ? t('b4b.allProjects') : `Projeto ${p}`}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setMetricType('qty')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                metricType === 'qty' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('movements.quantity')}</button>
            <button
              type="button"
              onClick={() => setMetricType('count')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                metricType === 'count' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {t('b4b.numOutbounds')}</button>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-4 text-xs font-semibold text-slate-700 dark:text-slate-300 px-1">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-blue-600 inline-block" /> Pemba
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-purple-600 inline-block" /> Afungi
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" /> Maputo
        </span>
      </div>

      <div className="relative w-full overflow-hidden">
        <div ref={containerRef} className="w-full" />
        <div ref={tooltipRef} className="absolute pointer-events-none opacity-0 transition-opacity duration-150 z-50" />
      </div>
    </div>
  );
};
