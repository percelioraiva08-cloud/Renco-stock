import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Server,
  FileSpreadsheet,
  ShieldAlert,
  ShieldCheck,
  Lock,
  ExternalLink,
  Wrench,
  Clock,
  ChevronDown,
  ChevronUp,
  Download,
  Info,
  Check,
  Sparkles,
} from 'lucide-react';
import {
  WarehouseDiagnosticReport,
  fetchWarehouseDiagnostics,
  runWarehouseDiagnostics,
  normalizeWarehouseData,
} from '../services/sheetsService';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface MaputoDiagnosticPanelProps {
  onDataChanged?: () => void;
}

export const MaputoDiagnosticPanel: React.FC<MaputoDiagnosticPanelProps> = ({ onDataChanged }) => {
  const { t } = useLanguage();
  const [report, setReport] = useState<WarehouseDiagnosticReport | null>(null);
  const [history, setHistory] = useState<WarehouseDiagnosticReport[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isNormalizing, setIsNormalizing] = useState<boolean>(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showInconsistencies, setShowInconsistencies] = useState<boolean>(false);
  const [showLogs, setShowLogs] = useState<boolean>(true);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  const loadDiagnostics = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetchWarehouseDiagnostics('MAPUTO');
      if (res.success && res.report) {
        setReport(res.report);
        if (res.history) setHistory(res.history);
      }
    } catch (e: any) {
      console.warn('Erro ao carregar diagnóstico:', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  const handleRunLiveDiagnostics = async () => {
    setIsRunning(true);
    setFeedbackMsg(null);
    try {
      const res = await runWarehouseDiagnostics('MAPUTO');
      if (res.success && res.report) {
        setReport(res.report);
        if (res.history) setHistory(res.history);
        setFeedbackMsg({
          type: res.report.overallHealth === 'CRITICAL_BLOCK' ? 'error' : 'success',
          text: `Diagnóstico executado ao vivo com sucesso (${res.report.overallHealth === 'HEALTHY' ? 'Armazém Saudável' : res.report.overallHealth === 'WARNING' ? 'Avisos Detectados' : 'Bloqueio de Permissão Detectado'}).`,
        });
      } else {
        setFeedbackMsg({ type: 'error', text: res.error || t('b4b.diagAuditFailed') });
      }
    } catch (e: any) {
      setFeedbackMsg({ type: 'error', text: e.message || t('b4b.errNetDiag') });
    } finally {
      setIsRunning(false);
    }
  };

  const handleNormalizeData = async () => {
    if (!confirm('Normalizar e reparar dados estruturais do Armazém Maputo? Isto irá padronizar a tag LOCATION para "ARMAZÉM MAPUTO" e corrigir valores numéricos.')) return;
    setIsNormalizing(true);
    try {
      const res = await normalizeWarehouseData('MAPUTO');
      if (res.success) {
        setFeedbackMsg({
          type: 'success',
          text: res.message || t('b4b.maputoNormalizedOk'),
        });
        await handleRunLiveDiagnostics();
        if (onDataChanged) onDataChanged();
      } else {
        setFeedbackMsg({ type: 'error', text: res.error || t('b4b.errNormalizeData') });
      }
    } catch (e: any) {
      setFeedbackMsg({ type: 'error', text: e.message || t('b4b.normalizeFailed') });
    } finally {
      setIsNormalizing(false);
    }
  };

  const getHealthBadge = () => {
    if (!report) return null;
    switch (report.overallHealth) {
      case 'HEALTHY':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 shadow-2xs">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>{t('b4b.op100Validated')}</span>
          </span>
        );
      case 'WARNING':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200 border border-amber-300 dark:border-amber-800 shadow-2xs">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            <span>{t('b4b.fallbackWarningTitle')}</span>
          </span>
        );
      case 'CRITICAL_BLOCK':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-900 dark:bg-rose-950/80 dark:text-rose-200 border border-rose-300 dark:border-rose-800 shadow-2xs animate-pulse">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
            <span>{t('b4b.blockSheetsPerms')}</span>
          </span>
        );
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-5">
      {/* Top Header Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-xs">
              <Activity className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <span>{t('b4b.maputoSpecDiag')}</span>
                {getHealthBadge()}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.maputoDiagSub')}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleNormalizeData}
            disabled={isNormalizing || isRunning}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            title={t('b4b.normalizeTagsBtn')}
          >
            <Wrench className={`w-3.5 h-3.5 ${isNormalizing ? 'animate-spin' : ''}`} />
            <span>{isNormalizing ? t('b4b.repairing') : t('b4b.autoRepairData')}</span>
          </button>

          <button
            type="button"
            onClick={handleRunLiveDiagnostics}
            disabled={isRunning || isNormalizing}
            className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? t('b4b.probingSheets') : t('b4b.runDiagnostic')}</span>
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center gap-2.5 animate-in fade-in ${
            feedbackMsg.type === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-900 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800'
          }`}
        >
          {feedbackMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{feedbackMsg.text}</span>
        </div>
      )}

      {/* Grid of 3 Diagnostic Pillars */}
      {report && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Pillar 1: Permissões Google Sheets */}
          <div
            className={`p-4 rounded-xl border space-y-3 ${
              report.permissionStatus.status === 'OK'
                ? 'bg-emerald-50/40 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40'
                : report.permissionStatus.status === 'FORBIDDEN' || report.permissionStatus.status === 'AUTH_REQUIRED'
                ? 'bg-rose-50/50 border-rose-200 dark:bg-rose-950/30 dark:border-rose-900/50'
                : 'bg-amber-50/40 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-blue-600" />
                <span>{t('b4b.step1SheetsPerms')}</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                  report.permissionStatus.status === 'OK'
                    ? 'bg-emerald-200/70 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200'
                    : report.permissionStatus.status === 'FORBIDDEN' || report.permissionStatus.status === 'AUTH_REQUIRED'
                    ? 'bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-200 animate-pulse'
                    : 'bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-200'
                }`}
              >
                {report.permissionStatus.status}
              </span>
            </div>

            <p className="text-xs text-slate-800 dark:text-slate-200 font-medium leading-relaxed">
              {report.permissionStatus.message}
            </p>

            {report.permissionStatus.actionableFix && (
              <div className="p-2.5 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="text-[10px] font-bold text-blue-600 uppercase flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{t('b4b.quickRecFix')}</span>
                </span>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-normal">
                  {report.permissionStatus.actionableFix}
                </p>
              </div>
            )}

            <div className="text-[10.5px] font-mono text-slate-500 truncate" title={report.permissionStatus.targetUrl}>
              <span className="text-slate-400">URL: </span>
              {report.permissionStatus.targetUrl ? report.permissionStatus.targetUrl.slice(0, 45) + '...' : t('b4b.noneParen')}
            </div>
          </div>

          {/* Pillar 2: Integridade Estrutural dos Dados */}
          <div
            className={`p-4 rounded-xl border space-y-3 ${
              report.structuralIntegrity.status === 'OK'
                ? 'bg-emerald-50/40 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/40'
                : 'bg-amber-50/40 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/40'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-blue-600" />
                <span>{t('b4b.step2StructIntegrity')}</span>
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase ${
                  report.structuralIntegrity.status === 'OK'
                    ? 'bg-emerald-200/70 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200'
                    : 'bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-200'
                }`}
              >
                {report.structuralIntegrity.inconsistenciesCount === 0 ? t('b4b.intact') : `${report.structuralIntegrity.inconsistenciesCount} Alertas`}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2 bg-white/70 dark:bg-slate-900/70 rounded-lg border border-slate-200/70 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">{t('b4b.maputoStocks')}</span>
                <span className="text-sm font-bold text-slate-900 dark:text-white font-mono">{report.structuralIntegrity.totalStocks}</span>
              </div>
              <div className="p-2 bg-white/70 dark:bg-slate-900/70 rounded-lg border border-slate-200/70 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 uppercase font-bold block">{t('b4b.maputoRdas')}</span>
                <span className="text-sm font-bold text-blue-600 font-mono">{report.structuralIntegrity.totalRda}</span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-600 dark:text-slate-400">
                {report.structuralIntegrity.totalEntradas} {t('b4a.inboundsMidDot')} {report.structuralIntegrity.totalSaidas} {t('b4a.outboundsLower')}</span>
              {report.structuralIntegrity.inconsistenciesCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowInconsistencies(!showInconsistencies)}
                  className="font-bold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                >
                  <span>{showInconsistencies ? t('rdaTracking.hide') : t('b4b.viewDetails')}</span>
                  {showInconsistencies ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                </button>
              )}
            </div>
          </div>

          {/* Pillar 3: Ficheiros Físicos no Servidor */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600" />
                <span>{t('b4b.step3MaputoFiles')}</span>
              </span>
              <span className="px-2 py-0.5 rounded text-[9.5px] font-bold bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                {t('b4b.dataFolder')}</span>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">{report.filesStatus.jsonDbPath}</span>
                <span className="font-bold text-emerald-600 text-[10px]">{report.filesStatus.jsonDbSizeKB} KB</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300">{report.filesStatus.excelPath}</span>
                <span className="font-bold text-blue-600 text-[10px]">{report.filesStatus.excelSizeKB} KB</span>
              </div>
            </div>

            <div className="pt-1 flex items-center justify-between">
              <span className="text-[10px] text-slate-400">
                {report.filesStatus.lastModified ? `Atualizado: ${new Date(report.filesStatus.lastModified).toLocaleTimeString(getActiveLocale())}` : ''}
              </span>
              <a
                href="/api/warehouses/MAPUTO/download-excel"
                download="ficheiro_principal_stock_maputo.xlsx"
                className="px-2.5 py-1 bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded text-[10.5px] font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>{t('b4b.downloadExcel')}</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Inconsistencies Table (if any) */}
      {report && showInconsistencies && report.structuralIntegrity.inconsistencies.length > 0 && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/30 dark:bg-slate-950 space-y-3 animate-in fade-in">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200 uppercase flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <span>{t('b4b.structInconsistenciesOpen')}{report.structuralIntegrity.inconsistenciesCount})</span>
            </h4>
            <button
              type="button"
              onClick={handleNormalizeData}
              className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-bold transition cursor-pointer flex items-center gap-1"
            >
              <Wrench className="w-3 h-3" />
              <span>{t('b4b.autoRepairBtn')}</span>
            </button>
          </div>

          <div className="overflow-x-auto max-h-60 rounded-lg border border-amber-200/80 dark:border-slate-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-amber-100/70 dark:bg-slate-900 text-amber-900 dark:text-amber-300 text-[10px] uppercase font-bold sticky top-0">
                <tr>
                  <th className="p-2">{t('rdaTracking.table')}</th>
                  <th className="p-2">Linha</th>
                  <th className="p-2">{t('b4b.issueType')}</th>
                  <th className="p-2">{t('b4b.itemIdentifier')}</th>
                  <th className="p-2">{t('b4b.errorDesc')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-200/50 dark:divide-slate-800 bg-white/70 dark:bg-slate-900">
                {report.structuralIntegrity.inconsistencies.map((inc, i) => (
                  <tr key={i} className="hover:bg-amber-50/50 dark:hover:bg-slate-800/40">
                    <td className="p-2 font-bold uppercase text-[10px] text-blue-600">{inc.table}</td>
                    <td className="p-2 font-mono text-[11px] text-slate-500">{inc.rowNumber || '-'}</td>
                    <td className="p-2">
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        {inc.issueType}
                      </span>
                    </td>
                    <td className="p-2 font-semibold text-slate-900 dark:text-white truncate max-w-xs">{inc.itemIdentifier || '-'}</td>
                    <td className="p-2 text-slate-600 dark:text-slate-300">{inc.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Real-time Diagnostics Log Stream */}
      {report && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-blue-600" />
              <span>{t('b4b.maputoDiagChrono')}</span>
              <span className="text-[10px] text-slate-400 font-normal">({report.logs.length} {t('b4b.eventsCloseParen')}</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowLogs(!showLogs)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <span>{showLogs ? t('offline.collapseQueue') : t('b4b.expand')}</span>
              {showLogs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {showLogs && (
            <div className="bg-slate-950 text-slate-200 p-3.5 rounded-xl font-mono text-[11px] max-h-72 overflow-y-auto space-y-2 border border-slate-800 shadow-inner">
              {report.logs.map((log, index) => {
                let badgeClass = 'text-slate-400';
                if (log.level === 'SUCCESS') badgeClass = 'text-emerald-400 font-bold';
                else if (log.level === 'WARN') badgeClass = 'text-amber-400 font-bold';
                else if (log.level === 'ERROR') badgeClass = 'text-rose-400 font-bold';
                else if (log.level === 'INFO') badgeClass = 'text-blue-400';

                return (
                  <div key={index} className="flex items-start gap-2 border-b border-slate-800/60 pb-1.5 last:border-b-0">
                    <span className="text-slate-500 text-[10px] whitespace-nowrap mt-0.5">
                      {new Date(log.time).toLocaleTimeString(getActiveLocale())}
                    </span>
                    <span className={`px-1.5 py-0.2 rounded text-[9.5px] uppercase border border-slate-700/80 shrink-0 ${badgeClass}`}>
                      {log.level}
                    </span>
                    <div className="flex-1">
                      <span className="text-slate-100 font-semibold">{log.title}: </span>
                      <span className="text-slate-400">{log.details}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Actionable Google Workspace Step-by-Step Helper */}
      <div className="p-4 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-2">
        <h4 className="text-xs font-bold text-blue-900 dark:text-blue-200 uppercase flex items-center gap-1.5">
          <Info className="w-4 h-4 text-blue-600" />
          <span>{t('b4b.howFixMaputoPerms')}</span>
        </h4>
        <ol className="list-decimal list-inside text-xs text-slate-700 dark:text-slate-300 space-y-1.5 leading-relaxed pl-1">
          <li>
            {t('b4b.openMaputoSheetStep')} <strong>{t('b4b.extensionsAppsScript')}</strong>.
          </li>
          <li>
            {t('b4b.topRightClick')} <strong>{t('b4b.deployManageMenu')}</strong> {t('b4b.andClickIcon')} <strong>{t('b4b.pencilEdit')}</strong>.
          </li>
          <li>
            Em <strong>{t('b4b.whoHasAccess')}</strong>{t('b4b.makeSureSelect')} <strong>{t('b4b.anyoneAccess')}</strong> {t('b4b.andSelectOpen')} <em>{t('b4b.versionNewVersion')}</em>{t('b4b.closeAndClick')} <strong>{t('b4b.deployBtn')}</strong> {t('b4b.andCopyUrlSettings')}</li>
        </ol>
      </div>
    </div>
  );
};
