import React, { useMemo, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  BarChart,
  Bar,
} from 'recharts';
import { TrendingUp, Calendar, Layers, BarChart3, ArrowUpRight } from 'lucide-react';
import { SheetsDatabase } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { getShortMonthName } from '../i18n/formatters';

interface MonthlyConsumptionChartProps {
  database: SheetsDatabase;
  warehouseContext?: string;
}

export const MonthlyConsumptionChart: React.FC<MonthlyConsumptionChartProps> = ({
  database,
  warehouseContext = 'ALL',
}) => {
  const { t, language } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const [selectedYear, setSelectedYear] = useState<string>('2026');
  const [chartType, setChartType] = useState<'cumulative' | 'monthly'>('cumulative');

  // Extrair anos disponíveis nos registos de saídas ou usar padrão
  const availableYears = useMemo(() => {
    const yearsSet = new Set<string>(['2025', '2026']);
    const saidas = database?.saidas || [];
    saidas.forEach((s: any) => {
      const dStr = s.DATE || s['DATA'] || s['RECEPTION DATE'] || '';
      if (dStr) {
        const parts = dStr.split(/[-/]/);
        for (const p of parts) {
          if (p.length === 4 && (p.startsWith('20') || p.startsWith('19'))) {
            yearsSet.add(p);
          }
        }
      }
    });
    return Array.from(yearsSet).sort().reverse();
  }, [database]);

  // Processar dados de consumo mensal e acumulado
  const chartData = useMemo(() => {
    const saidas = database?.saidas || [];
    const monthlyQty = new Array(12).fill(0);
    const monthlyValMzn = new Array(12).fill(0);

    saidas.forEach((s: any) => {
      const dStr = String(s.DATE || s['DATA'] || s['RECEPTION DATE'] || '').trim();
      if (!dStr) return;

      // Verificar ano
      if (!dStr.includes(selectedYear)) return;

      // Filtrar por armazém se necessário
      if (warehouseContext && warehouseContext !== 'ALL' && warehouseContext !== 'GLOBAL') {
        const itemWh = String(s.warehouse_id || s.LOCATION || '').toUpperCase();
        if (!itemWh.includes(warehouseContext.toUpperCase())) return;
      }

      // Extrair mês (0-11)
      let monthIdx = -1;
      if (dStr.includes('/')) {
        const parts = dStr.split('/');
        // formato DD/MM/YYYY ou MM/DD/YYYY
        const m = parseInt(parts[1], 10);
        if (!isNaN(m) && m >= 1 && m <= 12) monthIdx = m - 1;
      } else if (dStr.includes('-')) {
        const parts = dStr.split('-');
        // formato YYYY-MM-DD
        if (parts[0].length === 4) {
          const m = parseInt(parts[1], 10);
          if (!isNaN(m) && m >= 1 && m <= 12) monthIdx = m - 1;
        } else if (parts[2]?.length === 4) {
          // formato DD-MM-YYYY
          const m = parseInt(parts[1], 10);
          if (!isNaN(m) && m >= 1 && m <= 12) monthIdx = m - 1;
        }
      }

      if (monthIdx >= 0 && monthIdx < 12) {
        const q = Number(String(s.QTD ?? s['QUANTIDADE'] ?? '').replace(/\s/g, '').replace(',', '.')) || 0;
        const val = Number(s['TOTAL PRICE MZN'] || s['TOTAL\n PRICE MZN'] || 0) || (q * (Number(s['UNIT PRICE MZN']) || 0));
        monthlyQty[monthIdx] += q;
        monthlyValMzn[monthIdx] += val;
      }
    });

    let runningQty = 0;
    let runningVal = 0;

    return Array.from({ length: 12 }, (_, idx) => {
      const name = getShortMonthName(idx, language);
      const mens_qty = monthlyQty[idx];
      const mens_val = monthlyValMzn[idx];
      runningQty += mens_qty;
      runningVal += mens_val;

      return {
        month: name,
        consumoMensal: Math.round(mens_qty * 10) / 10,
        consumoAcumulado: Math.round(runningQty * 10) / 10,
        valorMensalMzn: Math.round(mens_val),
        valorAcumuladoMzn: Math.round(runningVal),
      };
    });
  }, [database, selectedYear, warehouseContext, language]);

  const totalAnnualConsumption = chartData[11]?.consumoAcumulado || 0;
  const totalAnnualValuation = chartData[11]?.valorAcumuladoMzn || 0;

  return (
    <div className="glass-panel rounded-2xl p-3 sm:p-4 space-y-3">
      {/* Cabeçalho do Gráfico */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                {t('shell.cumulativeConsumptionMonth')}{selectedYear})
              </h3>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {t('shell.consumptionPatternsDesc')}</p>
            </div>
          </div>
        </div>

        {/* Controlos de Filtro e Tipo de Visualização */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Seletor de Ano */}
          <select
            value={selectedYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-md px-2 py-0.5 text-[10px] font-bold text-slate-900 dark:text-white outline-none cursor-pointer"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                Ano {yr}
              </option>
            ))}
          </select>

          {/* Alternador de Tipo de Gráfico */}
          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-md border border-slate-300 dark:border-slate-700 text-[10px] font-bold">
            <button
              type="button"
              onClick={() => setChartType('cumulative')}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                chartType === 'cumulative'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('shell.cumulative')}</button>
            <button
              type="button"
              onClick={() => setChartType('monthly')}
              className={`px-2 py-0.5 rounded transition cursor-pointer ${
                chartType === 'monthly'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('shell.monthly')}</button>
          </div>
        </div>
      </div>

      {/* Estatísticas Rápidas de Consumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
        <div className="kpi-glass-card p-2 sm:p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
          <div>
            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              {t('shell.totalConsumedParen')}{selectedYear})
            </span>
            <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white font-mono mt-0.5">
              {totalAnnualConsumption.toLocaleString()} unidades
            </div>
          </div>
          <div className="p-1.5 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
            <Layers className="w-3.5 h-3.5" />
          </div>
        </div>

        <div className="kpi-glass-card p-2 sm:p-2.5 rounded-xl bg-slate-50/70 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 flex items-center justify-between">
          <div>
            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
              {t('shell.totalExitsValueParen')}{selectedYear})
            </span>
            <div className="text-xs sm:text-sm font-black text-amber-600 dark:text-amber-400 font-mono mt-0.5">
              {totalAnnualValuation.toLocaleString()} MZN
            </div>
          </div>
          <div className="p-1.5 rounded-md bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
            <BarChart3 className="w-3.5 h-3.5" />
          </div>
        </div>
      </div>

      {/* Gráfico Recharts - Reduzido e Compacto */}
      <div className="w-full h-44 sm:h-52 pt-1">
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'cumulative' ? (
            <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
              <defs>
                <linearGradient id="colorAcumulado" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="month" stroke="#64748b" fontSize={9} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={9} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '0.5rem',
                  color: '#fff',
                  fontSize: '10px',
                  padding: '4px 8px',
                }}
                formatter={(value: any, name: string) => [
                  `${Number(value).toLocaleString()} ${name === 'consumoAcumulado' ? 'unidades' : 'MZN'}`,
                  name === 'consumoAcumulado' ? 'Consumo Acumulado' : 'Valor Acumulado (MZN)',
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '9px', paddingTop: '4px' }} />
              <Area
                type="monotone"
                dataKey="consumoAcumulado"
                name="Consumo Acumulado (Qtd)"
                stroke="#10b981"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#colorAcumulado)"
                isAnimationActive={!prefersReducedMotion}
                animationDuration={650}
                animationEasing="ease-out"
              />
            </AreaChart>
          ) : (
            <BarChart data={chartData} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.2} />
              <XAxis dataKey="month" stroke="#64748b" fontSize={9} tickLine={false} />
              <YAxis stroke="#64748b" fontSize={9} tickLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '0.5rem',
                  color: '#fff',
                  fontSize: '10px',
                  padding: '4px 8px',
                }}
                formatter={(value: any, name: string) => [
                  `${Number(value).toLocaleString()} ${name === 'consumoMensal' ? 'unidades' : 'MZN'}`,
                  name === 'consumoMensal' ? 'Consumo Mensal' : 'Valor Mensal (MZN)',
                ]}
              />
              <Legend wrapperStyle={{ fontSize: '9px', paddingTop: '4px' }} />
              <Bar
                dataKey="consumoMensal"
                name="Consumo Mensal (Qtd)"
                fill="#10b981"
                radius={[4, 4, 0, 0]}
                isAnimationActive={!prefersReducedMotion}
                animationDuration={650}
                animationEasing="ease-out"
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
};
