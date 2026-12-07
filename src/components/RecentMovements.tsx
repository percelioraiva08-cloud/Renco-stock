import React, { useState } from 'react';
import { Plus, Minus, ArrowRight, ArrowDownLeft, ArrowUpRight, ArrowDownUp } from 'lucide-react';
import { EntradaRecord, SaidaRecord, UserRole } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDateOnly, parseDateComponents } from '../utils/dateUtils';

interface RecentMovementsProps {
  entradas: EntradaRecord[];
  saidas: SaidaRecord[];
  onOpenEntrada: () => void;
  onOpenSaida: () => void;
  onViewAllEntradas: () => void;
  onViewAllSaidas: () => void;
  onSync: () => void;
  hasSheetsConfig: boolean;
  userRole: UserRole;
}

export const RecentMovements: React.FC<RecentMovementsProps> = React.memo(({
  entradas = [],
  saidas = [],
  onOpenEntrada,
  onOpenSaida,
  onViewAllEntradas,
  onViewAllSaidas,
  onSync,
  hasSheetsConfig,
  userRole,
}) => {
  const safeEntradas = Array.isArray(entradas) ? entradas : [];
  const safeSaidas = Array.isArray(saidas) ? saidas : [];
  const { t } = useLanguage();
  // Começa a mostrar do ÚLTIMO até o PRIMEIRO por padrão
  const [orderMode, setOrderMode] = useState<'lastToFirst' | 'firstToLast'>('lastToFirst');
  const isReadOnly = userRole === 'LEITOR';
  const isValidDesc = (it: any) => {
    if (!it) return false;
    const desc = String(
      it['DESCRIPTION / SHORT TEXT'] ||
      it['DESCRIPTION'] ||
      it['DESCRICAO'] ||
      it['MATERIAL'] ||
      it['ARTIGO'] ||
      it['SHORT TEXT'] ||
      it['N.S / PART NUMBER'] ||
      ''
    ).trim();
    if (!desc) return false;
    const lower = desc.toLowerCase();
    return (
      desc !== '-' &&
      desc !== '.' &&
      lower !== 'n/a' &&
      lower !== '#n/a' &&
      !lower.includes('sem descri') &&
      !lower.includes('sem descricao')
    );
  };

  const getItemDateMs = (it: any): number => {
    if (!it) return 0;
    const rawDate =
      it['DATE'] ||
      it['DATA'] ||
      it['DATA ENTRADA'] ||
      it['DATA DE ENTRADA'] ||
      it['DATA RECEPÇÃO'] ||
      it['DATA RECEPCAO'] ||
      it['RECEPTION DATE'];
    const comp = parseDateComponents(rawDate);
    if (!comp) return 0;
    return Date.UTC(comp.year, comp.month - 1, comp.day);
  };

  const validEntradas = safeEntradas.filter(isValidDesc);
  const validSaidas = safeSaidas.filter(isValidDesc);

  const { recentEntradas, latestEntradaDateMs } = React.useMemo(() => {
    const decorated = validEntradas.map((item, idx) => ({
      item,
      idx,
      rowNo: Number(item._rowNumber) || idx,
      dateMs: getItemDateMs(item),
    }));

    let maxDateMs = 0;
    decorated.forEach((d) => {
      if (d.dateMs > maxDateMs) maxDateMs = d.dateMs;
    });

    if (orderMode === 'lastToFirst') {
      const sortedDesc = [...decorated].sort((a, b) => {
        if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
        if (b.rowNo !== a.rowNo) return b.rowNo - a.rowNo;
        return b.idx - a.idx;
      });
      if (maxDateMs > 0) {
        const latestItems = sortedDesc.filter((d) => d.dateMs === maxDateMs);
        const resultList =
          latestItems.length >= 6
            ? latestItems.map((d) => d.item)
            : sortedDesc.slice(0, 6).map((d) => d.item);
        return { recentEntradas: resultList, latestEntradaDateMs: maxDateMs };
      }
      return { recentEntradas: sortedDesc.slice(0, 6).map((d) => d.item), latestEntradaDateMs: 0 };
    }

    const sortedAsc = [...decorated].sort((a, b) => {
      if (a.dateMs !== b.dateMs) {
        if (a.dateMs === 0) return 1;
        if (b.dateMs === 0) return -1;
        return a.dateMs - b.dateMs;
      }
      if (a.rowNo !== b.rowNo) return a.rowNo - b.rowNo;
      return a.idx - b.idx;
    });
    return { recentEntradas: sortedAsc.slice(0, 6).map((d) => d.item), latestEntradaDateMs: maxDateMs };
  }, [validEntradas, orderMode]);

  const recentSaidas = React.useMemo(() => {
    const list = orderMode === 'lastToFirst' ? [...validSaidas].reverse() : [...validSaidas];
    return list.slice(0, 6);
  }, [validSaidas, orderMode]);

  const formatDateShort = (dStr: string) => {
    return formatDateOnly(dStr);
  };

  return (
    <div className="space-y-4">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-xs sm:text-sm font-bold text-gray-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
              <ArrowDownUp className="w-4 h-4 text-emerald-600" />
              {t('recent.title')}
            </h3>
            <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800">
              {orderMode === 'lastToFirst' ? t('shell.lastToFirst') : t('shell.firstToLast')}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
            {t('recent.subtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            onClick={() => setOrderMode((prev) => (prev === 'lastToFirst' ? 'firstToLast' : 'lastToFirst'))}
            className="btn-glass-secondary text-[10.5px] font-semibold px-2.5 py-1 rounded-xl flex items-center gap-1.5 cursor-pointer"
            title={t('shell.clickToggleOrder')}
          >
            <ArrowDownUp className="w-3.5 h-3.5 text-slate-500" />
            <span>{orderMode === 'lastToFirst' ? t('shell.orderLastToFirst') : t('shell.orderFirstToLast')}</span>
          </button>
          <span className="text-[10px] font-black tracking-wider text-slate-400 uppercase px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hidden sm:inline-block">
            {t('shell.entriesExitsSheetsUpper')}</span>
        </div>
      </div>

      {/* Two Columns Grid - Side-by-side on both mobile and PC */}
      <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:gap-5">
        {/* LEFT: ENTRADAS RECENTES (+ STOCK) */}
        <div className="glass-panel rounded-2xl flex flex-col justify-between overflow-hidden transition-colors">
          <div>
            <div className="p-2 sm:p-2.5 border-b border-gray-100/80 dark:border-white/10 flex justify-between items-center bg-gray-50/60 dark:bg-white/[0.04]">
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <h4 className="text-[10px] sm:text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider truncate">
                  <span className="inline sm:hidden">{t('shell.entriesPlusStock')}</span>
                  <span className="hidden sm:inline">{t('recent.entradasTitle')}</span>
                </h4>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 ml-1">
                {!isReadOnly && (
                  <button
                    id="recent-add-entrada-btn"
                    onClick={onOpenEntrada}
                    className="text-[10px] sm:text-xs font-bold text-green-600 hover:text-green-700 flex items-center gap-0.5 sm:gap-1 transition cursor-pointer"
                    title={t('actions.register')}
                  >
                    <Plus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">{t('actions.register')}</span>
                  </button>
                )}
                {recentEntradas.length > 0 && (
                  <button
                    onClick={onViewAllEntradas}
                    className="text-[9px] sm:text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    <span className="hidden sm:inline">{t('recent.viewAll')}</span>
                    <span className="inline sm:hidden">Todas</span>
                  </button>
                )}
              </div>
            </div>

            {/* List or Empty State */}
            <div className="p-1.5 sm:p-4">
              {recentEntradas.length === 0 ? (
                <div className="py-4 sm:py-8 px-2 sm:px-4 flex flex-col items-center justify-center text-center">
                  <p className="text-[10px] sm:text-xs text-gray-400 font-medium">{t('recent.noEntradasToday')}</p>
                  <p className="text-[8.5px] sm:text-[10px] text-gray-400 mt-0.5 sm:mt-1">{t('recent.awaitingSync')}</p>
                  {!hasSheetsConfig && (
                    <button
                      onClick={onSync}
                      className="mt-2 sm:mt-3 text-[10px] sm:text-[11px] font-bold text-blue-600 underline cursor-pointer"
                    >
                      {t('recent.connectSheets')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 sm:space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
                  {recentEntradas.map((item, idx) => {
                    const itemDateMs = getItemDateMs(item);
                    const isLatest =
                      orderMode === 'lastToFirst' &&
                      (latestEntradaDateMs > 0 ? itemDateMs === latestEntradaDateMs : idx === 0);
                    return (
                    <div
                      key={item._id || `${item._rowNumber || idx}_${idx}`}
                      className="flex items-center justify-between p-1.5 sm:p-2.5 rounded-md sm:rounded-lg bg-gray-50/80 hover:bg-gray-100/80 border border-gray-200/60 transition group"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                        <div className="w-5 h-5 sm:w-7 sm:h-7 rounded bg-green-100 text-green-700 flex items-center justify-center shrink-0">
                          <ArrowDownLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10px] sm:text-xs font-bold text-gray-800 truncate leading-tight">
                              {item['DESCRIPTION / SHORT TEXT'] || (item as any)['DESCRIPTION'] || (item as any)['MATERIAL'] || t('recent.noDesc')}
                            </span>
                            {isLatest && (
                              <span className="shrink-0 text-[8px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                                {t('shell.mostRecent')}</span>
                            )}
                          </div>
                          <div className="text-[8.5px] sm:text-[11px] text-gray-500 truncate leading-tight mt-0.5 flex items-center gap-1.5">
                            {item._rowNumber && (
                              <span className="font-mono text-slate-500 text-[8.5px] sm:text-[9.5px] bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded font-semibold border border-slate-200/80 dark:border-slate-700">
                                Linha {item._rowNumber}
                              </span>
                            )}
                            <span className="font-mono">{formatDateShort(item['DATE'] || (item as any)['DATA RECEPÇÃO'] || (item as any)['DATA'] || '')}</span>
                            {item['FLEET Nº'] && <span>• {item['FLEET Nº']}</span>}
                            {item['N.S / PART NUMBER'] && (
                              <span className="text-gray-400 font-mono hidden sm:inline">(P/N: {item['N.S / PART NUMBER']})</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 ml-1 sm:ml-3">
                        <span className="px-1 sm:px-2 py-0.5 rounded text-[9.5px] sm:text-xs font-mono font-bold bg-green-50 text-green-700 border border-green-200 whitespace-nowrap">
                          +{item['QTD']} {item['UN. M'] || 'UN'}
                        </span>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {recentEntradas.length > 0 && (
            <div className="p-2 sm:p-3 border-t border-gray-100 bg-gray-50/50 flex justify-center">
              <button
                onClick={onViewAllEntradas}
                className="text-[9.5px] sm:text-xs font-bold text-gray-600 hover:text-green-700 flex items-center gap-1 sm:gap-1.5 transition cursor-pointer text-center"
              >
                <span className="hidden sm:inline">{t('recent.viewAllEntradasFull', `Ver histórico completo (${entradas.length} entradas)`)}</span>
                <span className="inline sm:hidden">{t('shell.viewAllLowerParen')}{entradas.length})</span>
                <ArrowRight className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* RIGHT: SAÍDAS RECENTES (- STOCK) */}
        <div className="glass-panel rounded-2xl flex flex-col justify-between overflow-hidden transition-colors">
          <div>
            <div className="p-2 sm:p-2.5 border-b border-gray-100/80 dark:border-white/10 flex justify-between items-center bg-gray-50/60 dark:bg-white/[0.04]">
              <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                <ArrowUpRight className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                <h4 className="text-[10px] sm:text-xs font-bold text-gray-900 dark:text-white uppercase tracking-wider truncate">
                  <span className="inline sm:hidden">{t('shell.exitsMinusConsumption')}</span>
                  <span className="hidden sm:inline">{t('recent.saidasTitle')}</span>
                </h4>
              </div>
              <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 ml-1">
                {!isReadOnly && (
                  <button
                    id="recent-add-saida-btn"
                    onClick={onOpenSaida}
                    className="text-[10px] sm:text-xs font-bold text-orange-600 hover:text-orange-700 flex items-center gap-0.5 sm:gap-1 transition cursor-pointer"
                    title={t('actions.register')}
                  >
                    <Minus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    <span className="hidden sm:inline">{t('actions.register')}</span>
                  </button>
                )}
                {recentSaidas.length > 0 && (
                  <button
                    onClick={onViewAllSaidas}
                    className="text-[9px] sm:text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                  >
                    <span className="hidden sm:inline">{t('recent.viewAll')}</span>
                    <span className="inline sm:hidden">Todas</span>
                  </button>
                )}
              </div>
            </div>

            {/* List or Empty State */}
            <div className="p-1.5 sm:p-4">
              {recentSaidas.length === 0 ? (
                <div className="py-4 sm:py-8 px-2 sm:px-4 flex flex-col items-center justify-center text-center">
                  <p className="text-[10px] sm:text-xs text-gray-400 font-medium">{t('recent.noSaidasToday')}</p>
                  <p className="text-[8.5px] sm:text-[10px] text-gray-400 mt-0.5 sm:mt-1">{t('recent.awaitingSync')}</p>
                  {!hasSheetsConfig && (
                    <button
                      onClick={onSync}
                      className="mt-2 sm:mt-3 text-[10px] sm:text-[11px] font-bold text-orange-600 underline cursor-pointer"
                    >
                      {t('recent.connectSheets')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 sm:space-y-2">
                  {recentSaidas.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-1.5 sm:p-2.5 rounded-md sm:rounded-lg bg-gray-50/80 hover:bg-gray-100/80 border border-gray-200/60 transition group"
                    >
                      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
                        <div className="w-5 h-5 sm:w-7 sm:h-7 rounded bg-orange-100 text-orange-700 flex items-center justify-center shrink-0">
                          <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[10px] sm:text-xs font-bold text-gray-800 truncate leading-tight">
                              {item['DESCRIPTION / SHORT TEXT'] || t('recent.noDesc')}
                            </span>
                            {idx === 0 && orderMode === 'lastToFirst' && (
                              <span className="shrink-0 text-[8px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded bg-orange-100 text-orange-800 border border-orange-300">
                                {t('shell.mostRecent')}</span>
                            )}
                          </div>
                          <div className="text-[8.5px] sm:text-[11px] text-gray-500 truncate leading-tight mt-0.5 flex items-center gap-1.5">
                            {item._rowNumber && (
                              <span className="font-mono text-slate-500 text-[8.5px] sm:text-[9.5px] bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded font-semibold border border-slate-200/80 dark:border-slate-700">
                                Linha {item._rowNumber}
                              </span>
                            )}
                            <span className="font-mono">{formatDateShort(item['DATE'])}</span>
                            {(item['FLEET Nº'] || item['MACHINE BRAND'] || item['MODEL']) && (
                              <span>
                                • {[item['FLEET Nº'], item['MACHINE BRAND'], item['MODEL']].filter(Boolean).join(' ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 ml-1 sm:ml-3">
                        <span className="px-1 sm:px-2 py-0.5 rounded text-[9.5px] sm:text-xs font-mono font-bold bg-orange-50 text-orange-700 border border-orange-200 whitespace-nowrap">
                          -{item['QTD']} {item['UN. M'] || 'UN'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {recentSaidas.length > 0 && (
            <div className="p-2 sm:p-3 border-t border-gray-100 bg-gray-50/50 flex justify-center">
              <button
                onClick={onViewAllSaidas}
                className="text-[9.5px] sm:text-xs font-bold text-gray-600 hover:text-orange-700 flex items-center gap-1 sm:gap-1.5 transition cursor-pointer text-center"
              >
                <span className="hidden sm:inline">{t('recent.viewAllSaidasFull', `Ver histórico completo (${saidas.length} saídas)`)}</span>
                <span className="inline sm:hidden">{t('shell.viewAllLowerParen')}{saidas.length})</span>
                <ArrowRight className="w-2.5 h-2.5 sm:w-3.5 sm:h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
