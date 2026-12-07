import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Activity,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  FileSpreadsheet,
  HardDrive,
  RotateCcw,
  Zap,
  Fingerprint,
  Check,
} from 'lucide-react';
import { SheetsDatabase, MasterFileStatus } from '../types';
import { sheetsService, computeDatabaseHashes } from '../services/sheetsService';
import { computeWarehouseBreakdown } from '../utils/integrityHash';
import { sumTotalEur } from '../utils/stockValues';
import { formatEur } from '../utils/currencyService';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface RealtimeSheetsDiagnosticPanelProps {
  database: SheetsDatabase;
  onSync?: () => void;
  isSyncing?: boolean;
  onForceResetDatabase?: (freshDb: SheetsDatabase) => void;
}

export const RealtimeSheetsDiagnosticPanel: React.FC<RealtimeSheetsDiagnosticPanelProps> = ({
  database,
  onSync,
  isSyncing = false,
  onForceResetDatabase,
}) => {
  const { t } = useLanguage();
  const [serverStatus, setServerStatus] = useState<MasterFileStatus | null>(null);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Estados da Reposição Forçada de Dados
  const [isForceResetting, setIsForceResetting] = useState<boolean>(false);
  const [forceResetFeedback, setForceResetFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Métrica local calculada na hora
  const localSum = useMemo(() => sumTotalEur(database?.stocks || []), [database?.stocks]);
  const localItemsCount = database?.stocks?.length || 0;
  const localValueEur = localSum.total;

  // Métrica local por armazém (Pemba, Afungi, Maputo)
  const localWarehouses = useMemo(() => computeWarehouseBreakdown(database), [database]);
  const serverWarehouses = serverStatus?.warehouses || null;

  // Cálculo de Hash MD5 do conteúdo local
  const localHashes = useMemo(() => computeDatabaseHashes(database), [database]);
  const localHash = localHashes.contentHash;
  const serverHash = serverStatus?.contentHash || null;

  // Função para consultar o status em tempo real no servidor/Google Sheets
  const handleCheckSheetsStatus = useCallback(async () => {
    setIsCheckingStatus(true);
    setErrorMessage(null);
    try {
      const status = await sheetsService.fetchMasterDatabaseStatus(true);
      if (status) {
        setServerStatus(status);
        setLastCheckedAt(new Date());
      } else {
        setErrorMessage(t('b4b.metaFetchFailed'));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || t('b4b.errServerComm'));
    } finally {
      setIsCheckingStatus(false);
    }
  }, []);

  // Executa uma verificação ao carregar o painel
  useEffect(() => {
    handleCheckSheetsStatus();
  }, [handleCheckSheetsStatus]);

  // Função de Reposição Forçada de Dados (Ignora cache local e força leitura direta e completa do Google Sheets -> Servidor Express)
  const handleForceResetData = async () => {
    setIsForceResetting(true);
    setForceResetFeedback(null);
    setErrorMessage(null);

    try {
      // 1. Limpa totalmente a cache local (memória, localStorage, delta cache, IndexedDB) preservando logins e URLs
      await sheetsService.resetLocalDataCache();
      try {
        localStorage.removeItem('renco_last_sync_timestamp');
      } catch {}

      // 2. Força leitura completa em tempo real do Google Sheets (reconstrói Servidor Express, JSONs por armazém e SQLite)
      let freshDb: SheetsDatabase | null = null;
      let sourceLabel = 'Google Sheets em Tempo Real';
      const gs = await sheetsService.syncFromGoogleSheets();
      if (gs.success && gs.data && Array.isArray(gs.data.stocks) && gs.data.stocks.length > 0) {
        freshDb = gs.data;
      }

      // 3. Fallback controlado para o servidor Express apenas se o Google Sheets falhar completamente
      if (!freshDb || !Array.isArray(freshDb.stocks) || freshDb.stocks.length === 0) {
        const serverDb = await sheetsService.fetchMasterDatabaseFromServer();
        if (serverDb && Array.isArray(serverDb.stocks) && serverDb.stocks.length > 0) {
          freshDb = serverDb;
          sourceLabel = 'Servidor Express (Master Atualizado)';
        }
      }

      if (freshDb && Array.isArray(freshDb.stocks) && freshDb.stocks.length > 0) {
        // Garante que a assinatura canónica e timestamp ficam sincronizados localmente
        const digest = computeDatabaseHashes(freshDb);
        freshDb.contentHash = freshDb.contentHash || digest.contentHash;
        freshDb.tabHashes = freshDb.tabHashes || digest.tabHashes;
        try {
          localStorage.setItem('renco_last_sync_timestamp', Date.now().toString());
          if (freshDb.contentHash) {
            localStorage.setItem('renco_applied_master_sig_v1', String(freshDb.contentHash));
          }
        } catch {}

        sheetsService.saveDatabase(freshDb, false);

        if (onForceResetDatabase) {
          onForceResetDatabase(freshDb);
        } else if (onSync) {
          onSync();
        }

        const whResults = sheetsService.getLastWarehouseSyncResults?.();
        const failedWh = whResults
          ? Object.entries(whResults).filter(([, v]) => v && v.success === false)
          : [];

        if (failedWh.length > 0) {
          setForceResetFeedback({
            type: 'error',
            message: `Reposição parcial (${freshDb.stocks.length} SKUs de ${sourceLabel}). Falha em: ${failedWh.map(([k, v]) => `${k} (${v.error || 'erro'})`).join(', ')}.`,
          });
        } else {
          setForceResetFeedback({
            type: 'success',
            message: `Reposição forçada concluída! ${freshDb.stocks.length} artigos recarregados diretamente do ${sourceLabel}.`,
          });
        }

        await handleCheckSheetsStatus();
      } else {
        setForceResetFeedback({
          type: 'error',
          message: t('b4b.sheetsOrExpressFailed'),
        });
      }
    } catch (err: any) {
      setForceResetFeedback({
        type: 'error',
        message: `Falha na reposição forçada: ${err?.message || 'Erro de comunicação.'}`,
      });
    } finally {
      setIsForceResetting(false);
      setTimeout(() => setForceResetFeedback(null), 10000);
    }
  };

  // Metadados do servidor
  const serverItemsCount = serverStatus?.itemCount ?? null;
  const serverValueEur = serverStatus?.totalValuationEUR ?? null;

  // Cálculo de divergências
  const itemsDiff = serverItemsCount !== null ? localItemsCount - serverItemsCount : 0;
  const valueDiff = serverValueEur !== null ? Math.round((localValueEur - serverValueEur) * 100) / 100 : 0;

  const hasWarehousesDivergence = useMemo(() => {
    if (!serverWarehouses) return false;
    return (['PEMBA', 'AFUNGI', 'MAPUTO'] as const).some((wh) => {
      const l = localWarehouses[wh];
      const s = serverWarehouses[wh];
      if (!s) return false;
      return l.itemCount !== s.itemCount || Math.abs(l.totalValuationEUR - s.totalValuationEUR) >= 0.01;
    });
  }, [localWarehouses, serverWarehouses]);

  const hasItemsDivergence = serverItemsCount !== null && itemsDiff !== 0;
  const hasValueDivergence = serverValueEur !== null && Math.abs(valueDiff) >= 0.01;
  const hasHashDivergence = Boolean(serverHash && localHash && serverHash !== localHash);

  const hasDivergence = hasItemsDivergence || hasValueDivergence || hasHashDivergence || hasWarehousesDivergence;

  const formatDate = (isoStr?: string | null) => {
    if (!isoStr) return '—';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      return d.toLocaleString(getActiveLocale(), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return isoStr;
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-sm space-y-4">
      {/* Cabeçalho do Painel */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
            <Activity className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white uppercase tracking-wide">
                {t('b4b.realtimeMd5Diag')}</h3>
              {hasHashDivergence ? (
                <span className="px-2 py-0.5 text-[9px] font-black rounded-full bg-rose-500 text-white animate-pulse border border-rose-600">
                  {t('b4b.divergentMd5Short')}</span>
              ) : (
                <span className="px-2 py-0.5 text-[9px] font-bold rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  {t('b4b.validMd5Check')}</span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('b4b.md5ComparisonDesc')}</p>
          </div>
        </div>

        {/* Botões de Ação Principais */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCheckSheetsStatus}
            disabled={isCheckingStatus || isForceResetting}
            className="px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title={t('b4b.fetchLatestServerMeta')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin text-blue-600' : ''}`} />
            <span>{isCheckingStatus ? t('b4b.querying') : t('b4b.queryMetadata')}</span>
          </button>

          {onSync && (
            <button
              type="button"
              onClick={onSync}
              disabled={isSyncing || isForceResetting}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>{isSyncing ? t('shell.syncing') : t('inventory.syncNow')}</span>
            </button>
          )}

          {/* Botão de Reposição Forçada de Dados / Correção Imediata */}
          <button
            type="button"
            onClick={handleForceResetData}
            disabled={isForceResetting || isSyncing}
            className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 border border-rose-500"
            title={t('b4b.ignoreLocalCacheDesc')}
          >
            <Zap className={`w-3.5 h-3.5 ${isForceResetting ? 'animate-bounce text-amber-300' : ''}`} />
            <span>{isForceResetting ? t('b4b.reloading') : t('b4b.immediateDataFix')}</span>
          </button>
        </div>
      </div>

      {errorMessage && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
          <span>{errorMessage}</span>
        </div>
      )}

      {forceResetFeedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 animate-in fade-in duration-200 ${
            forceResetFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
          }`}
        >
          {forceResetFeedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
          )}
          <span>{forceResetFeedback.message}</span>
        </div>
      )}

      {/* Grid de Comparação Lado a Lado */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {/* Card 1: Memória Local Ativa */}
        <div className="p-3.5 bg-slate-50/80 dark:bg-slate-950/60 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <HardDrive className="w-3.5 h-3.5 text-blue-600" />
              <span>{t('b4b.localCacheBrowser')}</span>
            </span>
            <span className="text-[9px] font-mono text-slate-400">IndexedDB</span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span className="text-[9px] font-bold text-slate-400 block uppercase">{t('b4b.totalItemsFull')}</span>
              <span className="text-base font-black font-mono text-slate-900 dark:text-white">
                {localItemsCount.toLocaleString(getActiveLocale())} <span className="text-[10px] font-normal text-slate-400">SKUs</span>
              </span>
            </div>

            <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span className="text-[9px] font-bold text-slate-400 block uppercase">{t('b4a.totalValueEurParen')}</span>
              <span className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
                {formatEur(localValueEur)}
              </span>
              {localSum.linhasSemValor > 0 && (
                <span className="text-[9px] text-amber-600 block truncate" title={`${localSum.linhasSemValor} artigos sem valor preenchido`}>
                  ⚠️ {localSum.linhasSemValor} {t('b4b.noValueLower')}</span>
              )}
            </div>
          </div>

          <div className="p-2 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between text-[10px]">
            <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Fingerprint className="w-3 h-3 text-blue-500" />
              <span>{t('b4b.localMd5Colon')}</span>
            </span>
            <span className="font-mono font-bold text-blue-600 dark:text-blue-400" title={localHash}>
              {localHash ? `${localHash.substring(0, 16)}...` : 'N/A'}
            </span>
          </div>

          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800/60">
            <span>{t('b4b.lastLocalReadColon')}</span>
            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
              {formatDate(database?.lastSyncTime)}
            </span>
          </div>
        </div>

        {/* Card 2: Metadados do Google Sheets (Servidor) */}
        <div className="p-3.5 bg-slate-50/80 dark:bg-slate-950/60 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t('b4b.googleSheetsMaster')}</span>
            </span>
            <span className="text-[9px] font-mono text-emerald-600 font-bold">Google Apps Script</span>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span className="text-[9px] font-bold text-slate-400 block uppercase">{t('b4b.totalItemsFull')}</span>
              <span className="text-base font-black font-mono text-slate-900 dark:text-white">
                {serverItemsCount !== null ? serverItemsCount.toLocaleString(getActiveLocale()) : '—'}{' '}
                <span className="text-[10px] font-normal text-slate-400">SKUs</span>
              </span>
            </div>

            <div className="p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800">
              <span className="text-[9px] font-bold text-slate-400 block uppercase">{t('b4a.totalValueEurParen')}</span>
              <span className="text-base font-black font-mono text-emerald-600 dark:text-emerald-400">
                {serverValueEur !== null ? formatEur(serverValueEur) : '—'}
              </span>
            </div>
          </div>

          <div className="p-2 bg-slate-100 dark:bg-slate-900 rounded-lg border border-slate-200/60 dark:border-slate-800/80 flex items-center justify-between text-[10px]">
            <span className="font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
              <Fingerprint className="w-3 h-3 text-emerald-500" />
              <span>{t('b4b.serverMd5Colon')}</span>
            </span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400" title={serverHash || t('b4b.unavailable')}>
              {serverHash ? `${serverHash.substring(0, 16)}...` : '—'}
            </span>
          </div>

          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-slate-800/60">
            <span>{t('b4b.lastServerReadColon')}</span>
            <span className="font-mono font-bold text-slate-700 dark:text-slate-300">
              {formatDate(serverStatus?.lastModified || serverStatus?.lastSavedAt)}
            </span>
          </div>
        </div>
      </div>

      {/* Comparação Detalhada por Armazém (Pemba, Afungi, Maputo) */}
      <div className="p-3.5 bg-slate-50/80 dark:bg-slate-950/60 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
            {t('b4b.detailByWhLocalServer')}</span>
          <span className="text-[10px] font-mono text-slate-400">
            {t('shell.totalColon')} {localItemsCount} SKUs • {formatEur(localValueEur)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-800 overflow-hidden text-xs">
          <div className="grid grid-cols-4 font-bold text-[10px] text-slate-500 dark:text-slate-400 uppercase px-3 py-1.5 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/60 dark:border-slate-800">
            <span>{t('ops.warehouse')}</span>
            <span className="text-right">{t('banner.location')}</span>
            <span className="text-right">{t('b4b.serverSheets')}</span>
            <span className="text-right">{t('audit.status')}</span>
          </div>

          {(['PEMBA', 'AFUNGI', 'MAPUTO'] as const).map((wh) => {
            const loc = localWarehouses[wh];
            const srv = serverWarehouses?.[wh] || null;
            const whMismatch = srv
              ? loc.itemCount !== srv.itemCount || Math.abs(loc.totalValuationEUR - srv.totalValuationEUR) >= 0.01
              : false;

            return (
              <div
                key={wh}
                className="grid grid-cols-4 items-center font-mono px-3 py-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800/80 text-[11px]"
              >
                <span className="font-bold text-slate-800 dark:text-slate-200">{wh}</span>
                <span className="text-right">
                  {loc.itemCount} <span className="text-slate-400 text-[10px]">SKUs</span> • {formatEur(loc.totalValuationEUR)}
                </span>
                <span className="text-right">
                  {srv ? (
                    <>
                      {srv.itemCount} <span className="text-slate-400 text-[10px]">SKUs</span> • {formatEur(srv.totalValuationEUR)}
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                <span className={`text-right font-bold ${!srv ? 'text-slate-400' : whMismatch ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {!srv ? '—' : whMismatch ? t('b4b.divergentWarn') : t('b4b.exactCheck')}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Destaque Visual de Conformidade ou Divergência */}
      {serverStatus && serverItemsCount !== null ? (
        !hasDivergence ? (
          /* Estado 1: 100% CONFORME (Verde) */
          <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 rounded-xl flex items-center justify-between gap-3 text-emerald-800 dark:text-emerald-200">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-500 text-white rounded-lg shrink-0 shadow-2xs">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <span className="text-xs font-black uppercase tracking-wider block text-emerald-700 dark:text-emerald-300">
                  {t('b4b.md5Compliance100Caps')}</span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                  {t('b4b.totalItemsOpen')}{localItemsCount} {t('b4b.skusTotalValuePart')}{formatEur(localValueEur)}{t('b4b.andMd5HashOpen')}{localHash.substring(0, 8)}{t('b4b.matchServerPerfect')}</span>
              </div>
            </div>
            {lastCheckedAt && (
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 shrink-0 hidden sm:block">
                {t('b4b.checkedAt')} {lastCheckedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>
        ) : (
          /* Estado 2: DIVERGÊNCIA DETETADA (Alerta Amarelo/Vermelho) */
          <div className="p-4 bg-amber-50/90 dark:bg-amber-950/40 border-2 border-amber-400 dark:border-amber-600 rounded-xl space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-rose-600 text-white rounded-lg shrink-0 shadow-2xs mt-0.5">
                  <ShieldAlert className="w-5 h-5 animate-pulse" />
                </div>
                <div>
                  <span className="text-xs font-black uppercase tracking-wider block text-rose-900 dark:text-rose-200">
                    {t('b4b.divergentMd5Caps')}</span>
                  <span className="text-[11px] text-amber-800 dark:text-amber-300">
                    {hasHashDivergence
                      ? t('b4b.md5MismatchDesc')
                      : t('b4b.localMetaMismatchDesc')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onSync && (
                  <button
                    type="button"
                    onClick={onSync}
                    disabled={isSyncing || isForceResetting}
                    className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                    <span>{t('b4b.resync')}</span>
                  </button>
                )}
                {/* Botão de Correção Imediata */}
                <button
                  type="button"
                  onClick={handleForceResetData}
                  disabled={isForceResetting || isSyncing}
                  className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 animate-bounce"
                  title={t('b4b.clearCorruptCacheDesc')}
                >
                  <Zap className={`w-3.5 h-3.5 ${isForceResetting ? 'animate-spin' : ''}`} />
                  <span>{isForceResetting ? t('b4b.fixing') : t('b4b.immediateDataFix')}</span>
                </button>
              </div>
            </div>

            {/* Tabela de Desvios */}
            <div className="bg-white/80 dark:bg-slate-900/80 rounded-lg p-2.5 border border-amber-200 dark:border-amber-800/60 text-xs">
              <div className="grid grid-cols-4 font-bold text-[10px] text-slate-500 dark:text-slate-400 uppercase border-b pb-1 mb-1.5">
                <span>{t('b4b.metric')}</span>
                <span className="text-right">{t('banner.location')}</span>
                <span className="text-right">{t('b4b.googleSheetsServer')}</span>
                <span className="text-right">{t('b4b.deviationStatus')}</span>
              </div>

              {/* Hash MD5 */}
              <div className="grid grid-cols-4 font-mono py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-700 dark:text-slate-300">{t('b4b.md5HashContent')}</span>
                <span className="text-right text-[10px]" title={localHash}>{localHash ? localHash.substring(0, 8) : '—'}</span>
                <span className="text-right text-[10px]" title={serverHash || ''}>{serverHash ? serverHash.substring(0, 8) : '—'}</span>
                <span className={`text-right font-bold ${hasHashDivergence ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600'}`}>
                  {hasHashDivergence ? t('b4b.divergentWarn') : t('b4b.compliantCheck')}
                </span>
              </div>

              {hasItemsDivergence && (
                <div className="grid grid-cols-4 font-mono py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-bold text-slate-700 dark:text-slate-300">{t('b4a.totalItemsAlt')}</span>
                  <span className="text-right">{localItemsCount}</span>
                  <span className="text-right">{serverItemsCount}</span>
                  <span className={`text-right font-bold ${itemsDiff > 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                    {itemsDiff > 0 ? `+${itemsDiff}` : itemsDiff}
                  </span>
                </div>
              )}

              {hasValueDivergence && (
                <div className="grid grid-cols-4 font-mono py-1">
                  <span className="font-bold text-slate-700 dark:text-slate-300">{t('b4a.totalValueEurParen')}</span>
                  <span className="text-right">{formatEur(localValueEur)}</span>
                  <span className="text-right">{formatEur(serverValueEur!)}</span>
                  <span className={`text-right font-bold ${valueDiff > 0 ? 'text-amber-600' : 'text-rose-600'}`}>
                    {valueDiff > 0 ? `+${formatEur(valueDiff)}` : formatEur(valueDiff)}
                  </span>
                </div>
              )}
            </div>
          </div>
        )
      ) : (
        <div className="p-3 bg-slate-100 dark:bg-slate-800 rounded-xl text-center text-xs text-slate-500">
          {t('b4b.loadingMd5')}</div>
      )}
    </div>
  );
};
