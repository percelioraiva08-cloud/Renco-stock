import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Search,
  Filter,
  Trash2,
  Download,
  Info,
  ShieldAlert,
  Server,
  Terminal,
  FileSpreadsheet,
  Copy,
  Check,
  Bug,
} from 'lucide-react';
import { authService } from '../services/authService';
import { UserDiagnosticLog } from '../services/userDiagnosticLogger';
import { fetchWarehouseDiagnostics, WarehouseDiagnosticReport, DiagnosticLogEvent } from '../services/sheetsService';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface UnifiedMaputoLog {
  id: string;
  timestamp: string;
  source: string;
  actionOrLevel: string;
  details: string;
  type: 'ERROR' | 'WARN' | 'INFO' | 'SUCCESS';
  rawObj?: any;
}

export const MaputoSyncLogsSection: React.FC = () => {
  const { t } = useLanguage();
  const [logs, setLogs] = useState<UnifiedMaputoLog[]>([]);
  const [serverLogs, setServerLogs] = useState<DiagnosticLogEvent[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [filterType, setFilterType] = useState<'ALL' | 'ERRORS_ONLY' | 'SYNC_ONLY' | 'PREVENTED'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [testFeedback, setTestFeedback] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      // 1. Ler logs de diagnóstico locais do authService
      const localLogs: UserDiagnosticLog[] = authService.getDiagnosticLogs();

      // Filtrar apenas registos associados ao endpoint de Maputo, sincronização, erros de folha ou servidor
      const maputoLocal = localLogs.filter((l) => {
        const text = `${l.source} ${l.action} ${l.details} ${(l.usernames || []).join(' ')}`.toLowerCase();
        return (
          text.includes('maputo') ||
          text.includes('endpoint') ||
          text.includes('sincronização') ||
          text.includes('sync') ||
          text.includes('google sheets') ||
          text.includes('database_maputo') ||
          text.includes('ficheiro_principal_stock_maputo') ||
          l.action === 'OVERWRITE_PREVENTED' ||
          l.source === 'sheetsService'
        );
      });

      const convertedLocal: UnifiedMaputoLog[] = maputoLocal.map((l) => {
        let type: UnifiedMaputoLog['type'] = 'INFO';
        if (l.action === 'OVERWRITE_PREVENTED' || l.details.toLowerCase().includes('erro') || l.details.toLowerCase().includes('falha') || l.details.toLowerCase().includes('blocked')) {
          type = 'ERROR';
        } else if (l.details.toLowerCase().includes('aviso') || l.details.toLowerCase().includes('warning') || l.details.toLowerCase().includes('timeout')) {
          type = 'WARN';
        } else if (l.action === 'SYNC' || l.action === 'SAVE') {
          type = 'SUCCESS';
        }

        return {
          id: l.id,
          timestamp: l.timestamp,
          source: l.source,
          actionOrLevel: l.action,
          details: l.details,
          type,
          rawObj: l,
        };
      });

      // 2. Buscar logs de auditoria do servidor para Maputo
      try {
        const diagRes = await fetchWarehouseDiagnostics('MAPUTO');
        if (diagRes.success && diagRes.report && Array.isArray(diagRes.report.logs)) {
          setServerLogs(diagRes.report.logs);

          const convertedServer: UnifiedMaputoLog[] = diagRes.report.logs.map((s, idx) => ({
            id: `server-maputo-log-${idx}-${Date.now()}`,
            timestamp: s.time || new Date().toISOString(),
            source: 'servidor_maputo',
            actionOrLevel: s.title || s.level,
            details: s.details,
            type: s.level === 'ERROR' ? 'ERROR' : s.level === 'WARN' ? 'WARN' : s.level === 'SUCCESS' ? 'SUCCESS' : 'INFO',
            rawObj: s,
          }));

          // Unificar mantendo a ordenação cronológica decrescente
          const combined = [...convertedServer, ...convertedLocal].sort((a, b) => {
            return new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
          });

          setLogs(combined);
          return;
        }
      } catch (err) {
        console.warn('Nota ao carregar logs do servidor Maputo:', err);
      }

      setLogs(convertedLocal);
    } catch (e: any) {
      console.error('Erro ao carregar logs de Maputo:', e);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  // Registar um evento de teste de diagnóstico de Maputo para validação do utilizador
  const handleAddTestLog = () => {
    authService.addDiagnosticLog(
      'sheetsService',
      'SYNC',
      [{ username: 'sistema_debug', nome: 'Sonda de Teste Maputo' }],
      'Diagnóstico manual disparado pelo utilizador: Verificação do endpoint do Armazém Maputo e teste de escrita em logs.'
    );
    setTestFeedback('Log de teste de diagnóstico registado com sucesso!');
    setTimeout(() => setTestFeedback(null), 3500);
    loadLogs();
  };

  // Limpar logs
  const handleClearLogs = () => {
    if (!confirm('Eliminar os logs de diagnóstico locais do Armazém Maputo?')) return;
    authService.clearDiagnosticLogs();
    setLogs([]);
  };

  // Exportar logs filtrados
  const handleExportLogs = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(filteredLogs, null, 2));
    const anchor = document.createElement('a');
    anchor.setAttribute('href', dataStr);
    anchor.setAttribute('download', `RENCO_Logs_Diagnostico_Maputo_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '_')}.json`);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  // Copiar log individual
  const handleCopyLog = (log: UnifiedMaputoLog) => {
    const text = `[${new Date(log.timestamp).toLocaleString(getActiveLocale())}] [${log.source.toUpperCase()}] [${log.actionOrLevel}]: ${log.details}`;
    navigator.clipboard.writeText(text);
    setCopiedId(log.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Filtragem dos logs
  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      // Filtro de Categoria
      if (filterType === 'ERRORS_ONLY' && l.type !== 'ERROR' && l.type !== 'WARN') return false;
      if (filterType === 'SYNC_ONLY' && !l.actionOrLevel.toUpperCase().includes('SYNC') && !l.details.toLowerCase().includes('sincroniz')) return false;
      if (filterType === 'PREVENTED' && l.actionOrLevel !== 'OVERWRITE_PREVENTED') return false;

      // Filtro de Pesquisa por Texto
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const combined = `${l.timestamp} ${l.source} ${l.actionOrLevel} ${l.details}`.toLowerCase();
        if (!combined.includes(q)) return false;
      }

      return true;
    });
  }, [logs, filterType, searchTerm]);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xs space-y-4">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
            <Bug className="w-4.5 h-4.5" />
          </div>
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <span>{t('b4b.maputoEndpointLogs')}</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                {filteredLogs.length} eventos
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('b4b.maputoLogsSub')}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleAddTestLog}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
            title={t('b4b.addTestDiagEvent')}
          >
            <Activity className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{t('b4b.logTest')}</span>
          </button>

          <button
            type="button"
            onClick={loadLogs}
            disabled={isLoading}
            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('b4a.refreshLogs')}</span>
          </button>

          {logs.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleExportLogs}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                title={t('b4b.downloadMaputoLogsTooltip')}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('b4b.exportJson')}</span>
              </button>

              <button
                type="button"
                onClick={handleClearLogs}
                className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 dark:text-rose-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1"
                title={t('b4b.clearLocalLogsHist')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {testFeedback && (
        <div className="p-2.5 bg-emerald-50 text-emerald-900 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-medium flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{testFeedback}</span>
        </div>
      )}

      {/* Filtros de Pesquisa e Categoria */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t('b4b.searchLogsPh')}
            className="w-full text-xs pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setFilterType('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
              filterType === 'ALL'
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {t('b4b.allLogs')}</button>

          <button
            type="button"
            onClick={() => setFilterType('ERRORS_ONLY')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 flex items-center gap-1 ${
              filterType === 'ERRORS_ONLY'
                ? 'bg-rose-600 text-white'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 hover:bg-rose-100'
            }`}
          >
            <AlertCircle className="w-3 h-3" />
            <span>{t('b4b.errorsAndBlocks')}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilterType('SYNC_ONLY')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 flex items-center gap-1 ${
              filterType === 'SYNC_ONLY'
                ? 'bg-indigo-600 text-white'
                : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 hover:bg-indigo-100'
            }`}
          >
            <RefreshCw className="w-3 h-3" />
            <span>{t('b4b.synchronization')}</span>
          </button>

          <button
            type="button"
            onClick={() => setFilterType('PREVENTED')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 flex items-center gap-1 ${
              filterType === 'PREVENTED'
                ? 'bg-amber-600 text-white'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 hover:bg-amber-100'
            }`}
          >
            <ShieldAlert className="w-3 h-3" />
            <span>{t('b4b.overwriteProtection')}</span>
          </button>
        </div>
      </div>

      {/* Lista / Feed de Logs */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-slate-950 text-slate-100 font-mono text-xs shadow-inner">
        <div className="p-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-2 font-bold uppercase tracking-wider">
            <Terminal className="w-3.5 h-3.5 text-indigo-400" />
            <span>{t('b4b.maputoRealtimeStream')}</span>
          </span>
          <span>{filteredLogs.length} {t('b4b.displayedRecords')}</span>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-900/80 p-1">
          {filteredLogs.length > 0 ? (
            filteredLogs.map((log) => {
              const isError = log.type === 'ERROR';
              const isWarn = log.type === 'WARN';
              const isSuccess = log.type === 'SUCCESS';

              return (
                <div key={log.id} className="p-2.5 hover:bg-slate-900/80 transition flex items-start gap-2.5 group">
                  {/* Ícone por tipo */}
                  <div className="shrink-0 mt-0.5">
                    {isError ? (
                      <AlertCircle className="w-4 h-4 text-rose-400" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    ) : isSuccess ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Info className="w-4 h-4 text-blue-400" />
                    )}
                  </div>

                  {/* Detalhes do Log */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap text-[10.5px]">
                      <span className="text-slate-400 font-semibold">
                        {new Date(log.timestamp).toLocaleString(getActiveLocale())}
                      </span>

                      <span
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold uppercase tracking-wide ${
                          isError
                            ? 'bg-rose-950 text-rose-300 border border-rose-800'
                            : isWarn
                            ? 'bg-amber-950 text-amber-300 border border-amber-800'
                            : isSuccess
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : 'bg-blue-950 text-blue-300 border border-blue-800'
                        }`}
                      >
                        {log.actionOrLevel}
                      </span>

                      <span className="px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded text-[9.5px]">
                        {log.source}
                      </span>
                    </div>

                    <p className="text-slate-200 leading-relaxed break-words whitespace-pre-wrap text-[11.5px]">
                      {log.details}
                    </p>
                  </div>

                  {/* Botão de Copiar */}
                  <button
                    type="button"
                    onClick={() => handleCopyLog(log)}
                    className="p-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white transition opacity-60 group-hover:opacity-100 shrink-0"
                    title={t('b4b.copyLogLine')}
                  >
                    {copiedId === log.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-slate-500 italic space-y-2">
              <Bug className="w-8 h-8 text-slate-700 mx-auto" />
              <p>{t('b4b.noMaputoSyncEvents')}</p>
              <button
                type="button"
                onClick={handleAddTestLog}
                className="mt-2 text-xs text-indigo-400 hover:underline inline-flex items-center gap-1 font-sans"
              >
                <span>{t('b4b.clickLogTest')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
