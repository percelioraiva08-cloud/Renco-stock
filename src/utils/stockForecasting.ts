/**
 * MÓDULO DE PREVISÃO E GESTÃO PREDITIVA DE STOCKS
 * 
 * Este módulo implementa a metodologia rigorosa em 5 etapas para dimensionamento
 * e diagnóstico de níveis de stock por Part Number (PN):
 * 1. LIMPEZA: Filtra apenas saídas/consumos (ignora transferências e ajustes) e remove outliers (> média + 3σ).
 * 2. PROCURA: Calcula consumo diário (d), desvio-padrão (σ), coeficiente de variação (CV), tendência (3/6/12 meses) e sazonalidade.
 * 3. CLASSIFICAÇÃO: Matriz ABC (valor/volume) e XYZ (variabilidade CV), sinalizando baixa rotação e obsolescência (>180 dias).
 * 4. NÍVEIS DE STOCK:
 *    - Stock de Segurança (SS) = Z * σ * sqrt(Lead Time)
 *    - Stock Mínimo = Math.ceil(SS)
 *    - Ponto de Reposição (ROP) = Math.ceil((d * Lead Time) + SS)
 *    - Stock Normal = Math.ceil(ROP + (d * Ciclo / 2))
 *    - Stock Máximo = Math.ceil(ROP + (d * Ciclo))
 *    - Limite Excessivo = Math.ceil(Math.min(Stock Máximo * 1.25, ROP + (d * Ciclo * 2)))
 * 5. DIAGNÓSTICO: Atribui estados (🔴 RUPTURA, 🟠 BAIXO, 🟢 NORMAL, 🟡 ALTO, 🔵 EXCESSIVO, ⚪ SEM MOVIMENTO).
 */

import { SaidaRecord, StockItem } from '../types';

export interface ForecastingParameters {
  leadTimeDays: number; // Tempo de Aprovisionamento / Reabastecimento (ex.: 15 a 30 dias)
  replenishmentCycleDays: number; // Ciclo de Reposição / Lote de Compra (ex.: 30 dias)
  serviceLevelZ: number; // Fator Z do Nível de Serviço (1.65 = 95%, 2.33 = 99% crítico)
  isCriticalOverride?: boolean; // Forçar nível crítico para a peça
  analysisWindowDays: number; // Janela de análise padrão (ex.: 90, 180, 365 dias)
}

export const DEFAULT_FORECAST_PARAMS: ForecastingParameters = {
  leadTimeDays: 20,
  replenishmentCycleDays: 30,
  serviceLevelZ: 1.65, // 95% por defeito
  analysisWindowDays: 180,
};

export type StockDiagnosticStatus =
  | 'RUPTURA'
  | 'BAIXO'
  | 'NORMAL'
  | 'ALTO'
  | 'EXCESSIVO'
  | 'SEM_MOVIMENTO';

export interface ForecastItemResult {
  partNumber: string;
  description: string;
  brand: string;
  category: string;
  location: string;
  unitM: string;
  currentStock: number;
  unitPriceMzn: number;
  totalValuationMzn: number;

  // 1. Limpeza de Dados
  totalRawOutputs: number; // Saídas brutas totais
  totalCleanOutputs: number; // Saídas puras (sem transferências/ajustes e sem outliers)
  outlierCount: number; // Quantidade de consumos anómalos detetados
  outlierReason?: string; // Explicação da limpeza de outliers

  // 2. Análise da Procura
  dailyConsumptionRate: number; // Consumo médio diário (d)
  stdDevDaily: number; // Desvio-padrão diário (σ)
  cv: number; // Coeficiente de Variação (CV = σ / d)
  trend: 'CRESCENTE' | 'ESTÁVEL' | 'DECRESCENTE';
  trendPercentage: number; // Variação % recente (ex. +15%)
  daysSinceLastMovement: number; // Dias desde a última saída
  isInactiveOver180: boolean; // Sem movimento há mais de 180 dias
  isLowRotation: boolean; // Baixa rotação

  // 3. Classificação ABC / XYZ
  abcClass: 'A' | 'B' | 'C';
  xyzClass: 'X' | 'Y' | 'Z';
  abcXyzMatrix: string; // Ex.: "AX", "CZ"

  // 4. Níveis de Stock Dimensionados
  safetyStock: number; // Stock de Segurança (SS)
  minStock: number; // STOCK MÍNIMO (SS arredondado)
  rop: number; // PONTO DE REPOSIÇÃO (ROP)
  normalStock: number; // STOCK NORMAL (Operação saudável)
  maxStock: number; // STOCK MÁXIMO
  excessLimit: number; // LIMITE EXCESSIVO

  // Coerência & Fatores
  effectiveZ: number; // Z aplicado (ex.: 2.33 para críticos ou 1.65)
  leadTimeDays: number;
  replenishmentCycleDays: number;

  // 5. Diagnóstico & Indicador de Estado
  status: StockDiagnosticStatus;
  statusLabel: string;
  statusColorHex: string;
  statusBadgeBg: string;
  statusBadgeText: string;
  statusIcon: string; // Emoji / Código de cor (🔴, 🟠, 🟢, 🟡, 🔵, ⚪)

  // Resumo explicativo para 2-3 exemplos
  calculationReasoning: string;
}

/**
 * Filtra e limpa os registos de saída:
 * - Mantém apenas consumos reais (exclui transferências e ajustes).
 * - Identifica e remove outliers (> média + 3 * σ).
 */
export function cleanSaidasRecords(saidas: SaidaRecord[], partNumber: string): {
  cleanSaidas: SaidaRecord[];
  rawCount: number;
  cleanCount: number;
  outliersRemoved: number;
  outlierExplanation?: string;
} {
  const targetPn = String(partNumber || '').trim().toUpperCase();

  // 1. Filtrar por Part Number e apenas Operações de Consumo / Saída Real
  const pnsSaidas = saidas.filter((s) => {
    const pn = String(s['N.S / PART NUMBER'] || (s as any).partNumber || '').trim().toUpperCase();
    if (pn !== targetPn) return false;

    const opType = String(s['TYPE OPERATION'] || (s as any).typeOperation || '').trim().toUpperCase();
    // Ignorar transferências e ajustes internos
    if (
      opType.includes('TRANSFER') ||
      opType.includes('TRANSFERENCIA') ||
      opType.includes('TRANSFERÊNCIA') ||
      opType.includes('AJUSTE') ||
      opType.includes('INVENTARIO') ||
      opType.includes('INVENTÁRIO')
    ) {
      return false;
    }
    return true;
  });

  const rawCount = pnsSaidas.length;
  if (rawCount === 0) {
    return { cleanSaidas: [], rawCount: 0, cleanCount: 0, outliersRemoved: 0 };
  }

  // Extrair quantidades
  const quantities = pnsSaidas.map(
    (s) => Math.max(0, Number(s.QTD || (s as any).QUANTIDADE || (s as any).quantidade || 0))
  );

  const mean = quantities.reduce((a, b) => a + b, 0) / rawCount;
  const variance =
    quantities.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / rawCount;
  const stdDev = Math.sqrt(variance);

  const outlierThreshold = mean + 3 * stdDev;

  let outliersRemoved = 0;
  let maxOutlierVal = 0;

  const cleanSaidas = pnsSaidas.filter((s, idx) => {
    const qty = quantities[idx];
    if (stdDev > 0 && qty > outlierThreshold && rawCount >= 3) {
      outliersRemoved++;
      if (qty > maxOutlierVal) maxOutlierVal = qty;
      return false; // Capar/excluir outlier pontual
    }
    return true;
  });

  let outlierExplanation: string | undefined;
  if (outliersRemoved > 0) {
    outlierExplanation = `Excluídos ${outliersRemoved} registos anómalos (> média + 3σ = ${outlierThreshold.toFixed(1)} un; max anómalo: ${maxOutlierVal} un).`;
  }

  return {
    cleanSaidas,
    rawCount,
    cleanCount: cleanSaidas.length,
    outliersRemoved,
    outlierExplanation,
  };
}

/**
 * Calcula a previsão completa e dimensionamento de níveis de stock para uma lista de items.
 */
export function calculateStockForecasting(
  stocks: StockItem[],
  saidas: SaidaRecord[],
  locationFilter: string = 'TODOS',
  params: ForecastingParameters = DEFAULT_FORECAST_PARAMS
): ForecastItemResult[] {
  const now = new Date();
  const windowDays = Math.max(30, params.analysisWindowDays || 180);

  // 1. Filtrar inventário por localização se aplicável
  const filteredStocks = stocks.filter((stk) => {
    if (locationFilter !== 'TODOS') {
      const loc = String(stk.LOCATION || (stk as any).location || 'PEMBA').trim().toUpperCase();
      if (loc !== locationFilter.toUpperCase()) return false;
    }
    return true;
  });

  const rawResults: Array<{
    item: StockItem;
    pn: string;
    cleanSaidas: SaidaRecord[];
    outliersRemoved: number;
    outlierExplanation?: string;
    totalCleanQty: number;
    dailyCons: number;
    stdDev: number;
    cv: number;
    trend: 'CRESCENTE' | 'ESTÁVEL' | 'DECRESCENTE';
    trendPct: number;
    daysInactive: number;
    valuationMzn: number;
  }> = [];

  // Calcular métricas primárias para cada item
  filteredStocks.forEach((stk) => {
    const pn = String(stk['N.S / PART NUMBER'] || (stk as any).partNumber || '').trim().toUpperCase();
    if (!pn) return;

    const cleanData = cleanSaidasRecords(saidas, pn);
    const itemSaidas = cleanData.cleanSaidas;

    let totalCleanQty = 0;
    const dailyQuantitiesMap = new Map<string, number>();
    let latestSaidaDate: Date | null = null;

    let qtyFirstHalf = 0;
    let qtySecondHalf = 0;
    const halfWindow = windowDays / 2;

    itemSaidas.forEach((s) => {
      const qty = Math.max(0, Number(s.QTD || (s as any).QUANTIDADE || (s as any).quantidade || 0));
      const dateStr = s.DATE || (s as any).date || '';
      const sDate = dateStr ? new Date(dateStr) : null;

      if (sDate && !isNaN(sDate.getTime())) {
        const diffDays = (now.getTime() - sDate.getTime()) / (1000 * 3600 * 24);
        if (diffDays <= windowDays) {
          totalCleanQty += qty;
          const dayKey = sDate.toISOString().split('T')[0];
          dailyQuantitiesMap.set(dayKey, (dailyQuantitiesMap.get(dayKey) || 0) + qty);

          if (!latestSaidaDate || sDate > latestSaidaDate) {
            latestSaidaDate = sDate;
          }

          if (diffDays <= halfWindow) {
            qtySecondHalf += qty; // Recente (últimos 90 dias)
          } else {
            qtyFirstHalf += qty; // Anterior (90 a 180 dias)
          }
        }
      } else {
        totalCleanQty += qty;
      }
    });

    const daysInactive = latestSaidaDate
      ? Math.max(0, Math.floor((now.getTime() - (latestSaidaDate as Date).getTime()) / (1000 * 3600 * 24)))
      : 999;

    const dailyCons = totalCleanQty / windowDays;

    const dailyValues = Array.from(dailyQuantitiesMap.values());
    const zeroDaysCount = Math.max(0, windowDays - dailyValues.length);
    const allDailyValues = [...dailyValues, ...Array(zeroDaysCount).fill(0)];

    const meanDaily = dailyCons;
    const varianceDaily =
      allDailyValues.reduce((sum, v) => sum + Math.pow(v - meanDaily, 2), 0) / windowDays;
    const stdDevDaily = Math.sqrt(varianceDaily);

    const cv = meanDaily > 0 ? stdDevDaily / meanDaily : 0;

    let trend: 'CRESCENTE' | 'ESTÁVEL' | 'DECRESCENTE' = 'ESTÁVEL';
    let trendPct = 0;
    if (qtyFirstHalf > 0 || qtySecondHalf > 0) {
      if (qtyFirstHalf === 0 && qtySecondHalf > 0) {
        trend = 'CRESCENTE';
        trendPct = 100;
      } else if (qtyFirstHalf > 0) {
        trendPct = Math.round(((qtySecondHalf - qtyFirstHalf) / qtyFirstHalf) * 100);
        if (trendPct >= 20) trend = 'CRESCENTE';
        else if (trendPct <= -20) trend = 'DECRESCENTE';
      }
    }

    const priceMzn = Number(stk['UNIT PRICE MZN'] || (stk as any).unitPriceMzn || 0);
    const valuationMzn = (Number(stk.STOCK || 0) || 0) * priceMzn;

    rawResults.push({
      item: stk,
      pn,
      cleanSaidas: itemSaidas,
      outliersRemoved: cleanData.outliersRemoved,
      outlierExplanation: cleanData.outlierExplanation,
      totalCleanQty,
      dailyCons,
      stdDev: stdDevDaily,
      cv,
      trend,
      trendPct,
      daysInactive,
      valuationMzn,
    });
  });

  // Classificação ABC por Valor Total de Consumo em MZN (ou Volume se Preço = 0)
  const rankedItems = [...rawResults].sort((a, b) => {
    const valA = a.totalCleanQty * Number(a.item['UNIT PRICE MZN'] || 0) || a.totalCleanQty;
    const valB = b.totalCleanQty * Number(b.item['UNIT PRICE MZN'] || 0) || b.totalCleanQty;
    return valB - valA;
  });

  const totalConsumptionVal = rankedItems.reduce((acc, curr) => {
    const val = curr.totalCleanQty * Number(curr.item['UNIT PRICE MZN'] || 0) || curr.totalCleanQty;
    return acc + val;
  }, 0);

  let accumulatedVal = 0;
  const abcMap = new Map<string, 'A' | 'B' | 'C'>();

  rankedItems.forEach((r) => {
    const itemVal = r.totalCleanQty * Number(r.item['UNIT PRICE MZN'] || 0) || r.totalCleanQty;
    accumulatedVal += itemVal;
    const pct = totalConsumptionVal > 0 ? accumulatedVal / totalConsumptionVal : 1;

    if (pct <= 0.8) {
      abcMap.set(r.pn, 'A');
    } else if (pct <= 0.95) {
      abcMap.set(r.pn, 'B');
    } else {
      abcMap.set(r.pn, 'C');
    }
  });

  // Montar Resultados Finais e Dimensionamento dos Níveis de Stock
  const results: ForecastItemResult[] = rawResults.map((r) => {
    const stk = r.item;
    const pn = r.pn;
    const currentStock = Math.max(0, Number(stk.STOCK || (stk as any).stock || 0));
    const priceMzn = Number(stk['UNIT PRICE MZN'] || (stk as any).unitPriceMzn || 0);

    const abcClass = abcMap.get(pn) || 'C';

    let xyzClass: 'X' | 'Y' | 'Z' = 'X';
    if (r.cv > 1.0) xyzClass = 'Z';
    else if (r.cv >= 0.5) xyzClass = 'Y';

    const isCritical =
      params.isCriticalOverride ||
      abcClass === 'A' ||
      (stk.CATEGORIA && String(stk.CATEGORIA).toUpperCase().includes('POWERTRAIN')) ||
      (stk.STATUS && String(stk.STATUS).toUpperCase().includes('CRÍTICO'));

    const effectiveZ = isCritical ? 2.33 : params.serviceLevelZ; // 99% vs 95%

    let trendFactor = 1.0;
    if (r.trend === 'CRESCENTE') trendFactor = 1.15;
    else if (r.trend === 'DECRESCENTE') trendFactor = 0.85;

    const adjustedDailyCons = r.dailyCons * trendFactor;

    // Stock de Segurança (SS) = Z * σ * sqrt(LT)
    const rawSS = effectiveZ * r.stdDev * Math.sqrt(params.leadTimeDays);

    // 1. STOCK MÍNIMO = SS (Arredondado para cima / Math.ceil)
    let minStock = Math.ceil(rawSS);
    if (r.dailyCons > 0 && minStock === 0) {
      minStock = 1;
    }

    // 2. PONTO DE REPOSIÇÃO (ROP) = (d * Lead Time) + SS
    const rawRop = (adjustedDailyCons * params.leadTimeDays) + rawSS;
    let rop = Math.ceil(rawRop);
    if (rop < minStock) rop = minStock;

    // 3. STOCK NORMAL = ROP + (d * Ciclo / 2)
    const rawNormal = rop + (adjustedDailyCons * (params.replenishmentCycleDays / 2));
    let normalStock = Math.ceil(rawNormal);
    if (normalStock <= rop) normalStock = rop + 1;

    // 4. STOCK MÁXIMO = ROP + (d * Ciclo)
    const rawMax = rop + (adjustedDailyCons * params.replenishmentCycleDays);
    let maxStock = Math.ceil(rawMax);
    if (maxStock <= normalStock) maxStock = normalStock + 1;

    // 5. LIMITE EXCESSIVO = Math.min(Stock Máximo * 1.25, ROP + (d * 2 * Ciclo))
    const cap1 = maxStock * 1.25;
    const cap2 = rop + (adjustedDailyCons * (params.replenishmentCycleDays * 2));
    let excessLimit = Math.ceil(Math.min(cap1, cap2));
    if (excessLimit <= maxStock) excessLimit = maxStock + 1;

    // Garantir COERÊNCIA ABSOLUTA: Mínimo <= ROP <= Normal <= Máximo <= Excessivo
    if (r.dailyCons === 0) {
      minStock = 0;
      rop = 0;
      normalStock = Math.max(1, currentStock);
      maxStock = Math.max(2, currentStock * 1.5);
      excessLimit = Math.max(3, maxStock * 1.25);
    }

    // DIAGNÓSTICO DE ESTADO
    let status: StockDiagnosticStatus = 'NORMAL';
    let statusLabel = 'NORMAL';
    let statusColorHex = '#10b981';
    let statusBadgeBg = 'bg-emerald-500/10 dark:bg-emerald-500/20';
    let statusBadgeText = 'text-emerald-700 dark:text-emerald-300';
    let statusIcon = '🟢';

    if (r.dailyCons === 0 && r.daysInactive > 180) {
      status = 'SEM_MOVIMENTO';
      statusLabel = 'SEM MOVIMENTO (>180d)';
      statusColorHex = '#94a3b8';
      statusBadgeBg = 'bg-slate-500/10 dark:bg-slate-500/20';
      statusBadgeText = 'text-slate-700 dark:text-slate-300';
      statusIcon = '⚪';
    } else if (currentStock <= 0 || currentStock < minStock) {
      status = 'RUPTURA';
      statusLabel = currentStock <= 0 ? 'RUPTURA DE STOCK' : 'CRÍTICO (ABAIXO DO MÍNIMO)';
      statusColorHex = '#ef4444';
      statusBadgeBg = 'bg-rose-500/10 dark:bg-rose-500/20';
      statusBadgeText = 'text-rose-700 dark:text-rose-300';
      statusIcon = '🔴';
    } else if (currentStock >= minStock && currentStock < rop) {
      status = 'BAIXO';
      statusLabel = 'BAIXO (ENCOMENDAR)';
      statusColorHex = '#f59e0b';
      statusBadgeBg = 'bg-amber-500/10 dark:bg-amber-500/20';
      statusBadgeText = 'text-amber-700 dark:text-amber-300';
      statusIcon = '🟠';
    } else if (currentStock >= rop && currentStock <= maxStock) {
      status = 'NORMAL';
      statusLabel = 'NORMAL (SAUDÁVEL)';
      statusColorHex = '#10b981';
      statusBadgeBg = 'bg-emerald-500/10 dark:bg-emerald-500/20';
      statusBadgeText = 'text-emerald-700 dark:text-emerald-300';
      statusIcon = '🟢';
    } else if (currentStock > maxStock && currentStock <= excessLimit) {
      status = 'ALTO';
      statusLabel = 'ALTO (SOBRE-ESTOCADO)';
      statusColorHex = '#eab308';
      statusBadgeBg = 'bg-yellow-500/10 dark:bg-yellow-500/20';
      statusBadgeText = 'text-yellow-700 dark:text-yellow-300';
      statusIcon = '🟡';
    } else if (currentStock > excessLimit) {
      status = 'EXCESSIVO';
      statusLabel = 'EXCESSIVO (EXCEDENTE PARADO)';
      statusColorHex = '#3b82f6';
      statusBadgeBg = 'bg-blue-500/10 dark:bg-blue-500/20';
      statusBadgeText = 'text-blue-700 dark:text-blue-300';
      statusIcon = '🔵';
    }

    const reasoning = `PN ${pn}: Consumo diário d=${r.dailyCons.toFixed(3)} un/dia (σ=${r.stdDev.toFixed(2)}, CV=${r.cv.toFixed(2)} [Matriz ${abcClass}${xyzClass}]). ` +
      `Fator Z=${effectiveZ} (Nível Serviço ${effectiveZ === 2.33 ? '99%' : '95%'}). ` +
      `SS=${rawSS.toFixed(1)} → Mínimo=${minStock} un. ROP=${rop} un (Lead Time=${params.leadTimeDays}d). ` +
      `Normal=${normalStock} un, Máximo=${maxStock} un, Excessivo > ${excessLimit} un. ` +
      `Stock atual (${currentStock} un) encontra-se em estado ${statusIcon} ${statusLabel}.` +
      (r.outliersRemoved > 0 ? ` [${r.outlierExplanation}]` : '');

    return {
      partNumber: pn,
      description: stk['DESCRIPTION / SHORT TEXT'] || (stk as any).description || 'N/A',
      brand: stk.BRAND || (stk as any).brand || 'N/A',
      category: stk.CATEGORIA || (stk as any).category || 'OUTROS',
      location: stk.LOCATION || (stk as any).location || 'PEMBA',
      unitM: stk['UN. M'] || 'UN',
      currentStock,
      unitPriceMzn: priceMzn,
      totalValuationMzn: currentStock * priceMzn,

      totalRawOutputs: r.cleanSaidas.length + r.outliersRemoved,
      totalCleanOutputs: r.totalCleanQty,
      outlierCount: r.outliersRemoved,
      outlierReason: r.outlierExplanation,

      dailyConsumptionRate: r.dailyCons,
      stdDevDaily: r.stdDev,
      cv: r.cv,
      trend: r.trend,
      trendPercentage: r.trendPct,
      daysSinceLastMovement: r.daysInactive,
      isInactiveOver180: r.daysInactive > 180,
      isLowRotation: r.dailyCons > 0 && r.dailyCons < 0.05,

      abcClass,
      xyzClass,
      abcXyzMatrix: `${abcClass}${xyzClass}`,

      safetyStock: Math.ceil(rawSS),
      minStock,
      rop,
      normalStock,
      maxStock,
      excessLimit,

      effectiveZ,
      leadTimeDays: params.leadTimeDays,
      replenishmentCycleDays: params.replenishmentCycleDays,

      status,
      statusLabel,
      statusColorHex,
      statusBadgeBg,
      statusBadgeText,
      statusIcon,

      calculationReasoning: reasoning,
    };
  });

  return results;
}
