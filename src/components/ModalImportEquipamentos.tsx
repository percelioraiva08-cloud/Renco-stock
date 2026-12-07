import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  X,
  Upload,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldAlert,
  RefreshCw,
  Truck,
  History,
  RotateCcw,
  Layers,
  ArrowRightLeft,
} from 'lucide-react';
import {
  AppUser,
  EquipamentoRecord,
  EquipamentosMasterBackupEntry,
  EquipamentosMasterMeta,
  UserRole,
} from '../types';
import {
  buildEquipamentosMasterMetaPreview,
  computeEquipamentosDiff,
  EquipmentParseResult,
  parseEquipmentFileBuffer,
} from '../utils/equipmentImport';
import { sheetsService } from '../services/sheetsService';
import { authService } from '../services/authService';
import { getActiveLocale } from '../i18n/formatters';
import { useLanguage } from '../i18n/LanguageContext';

interface ModalImportEquipamentosProps {
  isOpen: boolean;
  onClose: () => void;
  currentEquipamentos: EquipamentoRecord[];
  currentMeta?: EquipamentosMasterMeta | null;
  userRole: UserRole;
  currentUser?: AppUser | null;
  initialMode?: 'upload' | 'restore';
  initialFile?: File | null;
  onReplaced: (
    meta: EquipamentosMasterMeta,
    equipamentos: EquipamentoRecord[],
    summaryText: string
  ) => void;
}

export const ModalImportEquipamentos: React.FC<ModalImportEquipamentosProps> = ({
  isOpen,
  onClose,
  currentEquipamentos,
  currentMeta,
  userRole,
  currentUser,
  initialMode = 'upload',
  initialFile = null,
  onReplaced,
}) => {
  const { t } = useLanguage();
  const isAdmin = userRole === 'ADMIN';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [activeMode, setActiveMode] = useState<'upload' | 'restore'>(initialMode);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{ name: string; buffer: ArrayBuffer } | null>(null);
  const [parseResult, setParseResult] = useState<EquipmentParseResult | null>(null);
  const [errorMessage, setErrorMessage] = useState('');

  // Backups para restauração
  const [backups, setBackups] = useState<EquipamentosMasterBackupEntry[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveMode(initialMode);
    setErrorMessage('');
    if (isAdmin) {
      setLoadingBackups(true);
      sheetsService
        .fetchEquipamentosMasterBackups()
        .then((list) => setBackups(list))
        .finally(() => setLoadingBackups(false));
    }
  }, [isOpen, initialMode, isAdmin]);

  const diffResult = useMemo(() => {
    if (!parseResult || !parseResult.success) return null;
    return computeEquipamentosDiff(parseResult.equipamentos, currentEquipamentos || []);
  }, [parseResult, currentEquipamentos]);

  if (!isOpen) return null;

  const handleParseFile = async (file: File, sheetName?: string) => {
    if (!isAdmin) {
      setErrorMessage(t('b4b.onlyAdminUploadMaster'));
      return;
    }
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
      setErrorMessage(t('b4b.invalidFormatExcel'));
      return;
    }

    setErrorMessage('');
    setIsParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      setSelectedFile({ name: file.name, buffer });
      const result = parseEquipmentFileBuffer(buffer, file.name, { sheetName });
      setParseResult(result);
    } catch (err: any) {
      setErrorMessage(`Erro ao ler ficheiro: ${err?.message || String(err)}`);
      setParseResult(null);
    } finally {
      setIsParsing(false);
    }
  };

  useEffect(() => {
    if (isOpen && initialFile && isAdmin) {
      void handleParseFile(initialFile);
    }
  }, [isOpen, initialFile, isAdmin]);

  const handleSelectAmbiguousSheet = (sheetName: string) => {
    if (!selectedFile) return;
    setIsParsing(true);
    setErrorMessage('');
    try {
      const result = parseEquipmentFileBuffer(selectedFile.buffer, selectedFile.name, { sheetName });
      setParseResult(result);
    } catch (err: any) {
      setErrorMessage(`Erro ao ler folha "${sheetName}": ${err?.message || String(err)}`);
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmReplace = async () => {
    if (!isAdmin || !parseResult || !parseResult.success || parseResult.blockingErrors.length > 0) return;

    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const actorName = currentUser?.nome || currentUser?.username || 'Administrador';
      const metaPreview = buildEquipamentosMasterMetaPreview(parseResult, actorName);

      const res = await sheetsService.replaceEquipamentosMasterOnServer({
        equipamentos: parseResult.equipamentos,
        meta: metaPreview,
        userId: currentUser?.id,
        username: currentUser?.username,
      });

      if (!res.success || !res.meta) {
        setErrorMessage(res.error || t('b4b.saveEquipDbFailed'));
        return;
      }

      const diffSummary = diffResult?.summaryText || `${parseResult.equipamentos.length} equipamentos`;
      authService.logActivity({
        userId: currentUser?.id,
        userName: actorName,
        userRole: currentUser?.funcao || 'ADMIN',
        action: 'Substituição da Base de Equipamentos',
        actionType: 'EXCEL_IMPORT',
        details: `Master File "${res.meta.fileName}" (${res.meta.count} equipamentos${res.meta.fileDate ? `, data do ficheiro: ${res.meta.fileDate}` : ''}) substituiu a base anterior. Diff: ${diffSummary}.`,
      });

      onReplaced(res.meta, parseResult.equipamentos, diffSummary);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || t('b4b.errReplaceEquipDb'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRestoreVersion = async (backup: EquipamentosMasterBackupEntry) => {
    if (!isAdmin) return;
    setRestoringId(backup.backupId);
    setErrorMessage('');
    try {
      const actorName = currentUser?.nome || currentUser?.username || 'Administrador';
      const res = await sheetsService.restoreEquipamentosMasterBackup({
        backupId: backup.backupId,
        userId: currentUser?.id,
        username: currentUser?.username,
      });

      if (!res.success || !res.meta || !res.equipamentos) {
        setErrorMessage(res.error || t('b4b.restoreSelectedVerFailed'));
        return;
      }

      authService.logActivity({
        userId: currentUser?.id,
        userName: actorName,
        userRole: currentUser?.funcao || 'ADMIN',
        action: 'Restauro da Base de Equipamentos',
        actionType: 'EXCEL_IMPORT',
        details: `Base de Equipamentos restaurada para "${backup.meta.fileName}" (${backup.meta.count} equipamentos, versão de ${new Date(backup.backedUpAt).toLocaleString(getActiveLocale())}).`,
      });

      onReplaced(res.meta, res.equipamentos, `Restaurada versão anterior (${res.meta.count} equipamentos)`);
      onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || t('b4b.errRestorePrevVer'));
    } finally {
      setRestoringId(null);
    }
  };

  const previewRows = parseResult?.equipamentos.slice(0, 20) || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/75 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-6xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center">
              <Truck className="w-5 h-5 text-blue-300" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">
                {t('b4b.equipMasterReplaceTitle')}</h3>
              <p className="text-[11px] text-slate-300">
                {t('b4b.officialFleetSourceNote')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Se não for ADMIN */}
        {!isAdmin ? (
          <div className="p-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">{t('shell.restrictedToAdmin')}</h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {t('b4b.onlyUsersWithProfile')} <strong>ADMIN</strong> {t('b4b.canUploadReplaceEquipDb')}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 text-white rounded-xl text-xs font-bold cursor-pointer"
            >
              {t('common.close')}</button>
          </div>
        ) : (
          <>
            {/* Tabs: Carregar Novo vs Restaurar Versão Anterior */}
            <div className="px-4 pt-3 pb-2 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveMode('upload')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    activeMode === 'upload'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('b4b.replaceDbBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMode('restore')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    activeMode === 'restore'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{t('b4b.restorePrevVerOpen')}{backups.length})</span>
                </button>
              </div>

              {currentMeta && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('b4b.activeDbColon')} <strong className="text-slate-800 dark:text-slate-200">{currentMeta.fileName}</strong> ({currentMeta.count} {t('b4b.equipCloseParen')}</div>
              )}
            </div>

            {/* Body */}
            <div className="p-4 overflow-y-auto flex-1 space-y-4 text-xs">
              {errorMessage && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {activeMode === 'restore' ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>
                      {t('b4b.serverKeepsLastPrefix')} <strong>{t('b4b.versions5')}</strong> {t('b4b.beforeEachReplaceNote')}</span>
                  </div>

                  {loadingBackups ? (
                    <div className="py-10 text-center text-slate-500 flex items-center justify-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{t('b4b.loadingSavedVersions')}</span>
                    </div>
                  ) : backups.length === 0 ? (
                    <div className="py-10 text-center text-slate-500 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl">
                      {t('b4b.noPrevVersionsServer')}</div>
                  ) : (
                    <div className="space-y-2">
                      {backups.map((b) => (
                        <div
                          key={b.backupId}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                              <span className="font-bold text-slate-900 dark:text-white">{b.meta.fileName}</span>
                              <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-[10px] font-bold">
                                {b.meta.count} equipamentos
                              </span>
                              {b.meta.fileDate && (
                                <span className="text-[10px] text-slate-500">{t('b4b.fileDateColon')} {b.meta.fileDate}</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {t('b4b.importedByLower')} <strong>{b.meta.importedBy}</strong> {t('b4b.bulletReplacedAt')}{' '}
                              {b.backedUpAt ? new Date(b.backedUpAt).toLocaleString(getActiveLocale()) : '—'}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={restoringId === b.backupId}
                            onClick={() => handleRestoreVersion(b)}
                            className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {restoringId === b.backupId ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3.5 h-3.5" />
                            )}
                            <span>{t('b4b.restoreThisVer')}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Dropzone (padrão ModalImportExcel, sem mapeamento multi-folha) */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.[0]) {
                        void handleParseFile(e.dataTransfer.files[0]);
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all ${
                      isDragging
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 bg-slate-50/70 dark:bg-slate-800/40'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.[0]) {
                          void handleParseFile(e.target.files[0]);
                        }
                        e.target.value = '';
                      }}
                    />

                    {isParsing ? (
                      <div className="flex flex-col items-center gap-2 py-2">
                        <RefreshCw className="w-7 h-7 text-blue-600 animate-spin" />
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {t('b4b.processingEquipMaster')}</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-2">
                        <div className="w-11 h-11 rounded-2xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                          <FileSpreadsheet className="w-6 h-6" />
                        </div>
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          {t('b4b.dragEquipMasterOrClick')}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t('b4b.supports')} <strong>.xlsx</strong>, <strong>.xls</strong> e <strong>.csv</strong> {t('b4b.encodingSep')} <code>;</code> ou <code>,</code>{t('b4b.autoHeaderDetect15')}</div>
                      </div>
                    )}
                  </div>

                  {/* Escolha manual de folha se .xlsx for ambíguo */}
                  {parseResult?.needsSheetSelection && parseResult.availableSheets && (
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-3">
                      <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
                        <Layers className="w-4 h-4" />
                        <span>{t('b4b.multiSheetPrompt')}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {parseResult.availableSheets.map((sheetName) => (
                          <button
                            key={sheetName}
                            type="button"
                            onClick={() => handleSelectAmbiguousSheet(sheetName)}
                            className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-bold text-slate-800 dark:text-slate-100 cursor-pointer transition"
                          >
                            {sheetName}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Erros bloqueantes */}
                  {parseResult && parseResult.blockingErrors.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 space-y-1.5">
                      <div className="font-bold text-rose-800 dark:text-rose-200 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4" />
                        <span>{t('b4b.blockingErrsReplace')}</span>
                      </div>
                      <ul className="list-disc pl-5 text-rose-700 dark:text-rose-300 space-y-0.5">
                        {parseResult.blockingErrors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Pré-visualização completa quando válido */}
                  {parseResult && parseResult.success && (
                    <div className="space-y-4">
                      {/* Resumo Numérico + Metadata do Ficheiro */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800">
                          <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 uppercase block">
                            {t('b4b.equipmentsRead')}</span>
                          <span className="text-xl font-black text-slate-900 dark:text-white">
                            {parseResult.equipamentos.length}
                          </span>
                          <span className="text-[10px] text-slate-500 block truncate">
                            {parseResult.selectedSheet
                              ? `Folha: ${parseResult.selectedSheet}`
                              : `CSV (${parseResult.encoding || 'utf-8'}, "${parseResult.delimiter || ';'}")`}
                          </span>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          <span className="text-[10px] font-bold text-slate-500 uppercase block">
                            {t('b4a.fileDate')}</span>
                          <span className="text-sm font-black text-slate-900 dark:text-white mt-0.5 block">
                            {parseResult.fileDate || t('b4b.notInTitle')}
                          </span>
                          <span className="text-[10px] text-slate-500 block truncate">
                            {t('b4b.headerRow')} {parseResult.headerRowIndex + 1}
                          </span>
                        </div>

                        <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 col-span-2">
                          <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase flex items-center gap-1">
                            <ArrowRightLeft className="w-3 h-3" />
                            <span>{t('b4b.compVsCurrentDbOpen')}{currentEquipamentos.length} {t('b4b.equipCloseParen')}</span>
                          </span>
                          <span className="text-sm font-black text-slate-900 dark:text-white mt-1 block">
                            {diffResult?.summaryText}
                          </span>
                          <span className="text-[10px] text-slate-500 block">
                            {diffResult?.unchangedCount || 0} {t('b4b.unchangedFullReplace')}</span>
                        </div>
                      </div>

                      {/* Contagens por PROJECT e por ACTUAL SITUATION */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                            {t('b4b.byProjectCaps')}</div>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(parseResult.byProject)
                              .sort((a, b) => b[1] - a[1])
                              .map(([proj, count]) => (
                                <span
                                  key={proj}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200"
                                >
                                  {proj}: <span className="text-blue-600 dark:text-blue-400">{count}</span>
                                </span>
                              ))}
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
                          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase mb-2">
                            {t('b4b.byActualSituation')}</div>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(parseResult.bySituation)
                              .sort((a, b) => b[1] - a[1])
                              .map(([sit, count]) => (
                                <span
                                  key={sit}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-800 dark:text-slate-200"
                                >
                                  {sit}: <span className="text-emerald-600 dark:text-emerald-400">{count}</span>
                                </span>
                              ))}
                          </div>
                        </div>
                      </div>

                      {/* Avisos não bloqueantes */}
                      {parseResult.warnings.length > 0 && (
                        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-1.5">
                          <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>{t('b4b.nonBlockingQualityWarns')}</span>
                          </div>
                          <ul className="space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
                            {parseResult.warnings.map((w) => (
                              <li key={w.code}>
                                • {w.message}
                                {w.samples.length > 0 && (
                                  <span className="text-amber-700 dark:text-amber-400 font-mono ml-1">
                                    {t('b4b.egOpen')} {w.samples.slice(0, 3).join(', ')})
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Primeiras 20 linhas */}
                      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        <div className="px-3 py-2 bg-slate-100 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {t('b4b.previewFirstOpen')} {previewRows.length} {t('common.of')} {parseResult.equipamentos.length} {t('b4b.rowsCloseParen')}</span>
                          {parseResult.stoppedReason && (
                            <span className="text-[10px] text-slate-500">{parseResult.stoppedReason}</span>
                          )}
                        </div>
                        <div className="overflow-x-auto max-h-64">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <thead className="bg-slate-50 dark:bg-slate-900 sticky top-0 text-[10px] uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="p-2">Item</th>
                                <th className="p-2">{t('rdaTracking.project')}</th>
                                <th className="p-2">Fleet N°</th>
                                <th className="p-2">Asset N.</th>
                                <th className="p-2">Serial No</th>
                                <th className="p-2">Plate N.</th>
                                <th className="p-2">{t('b4b.equipType')}</th>
                                <th className="p-2">{t('modals.brandSlashModel')}</th>
                                <th className="p-2">{t('b4b.ccLocation')}</th>
                                <th className="p-2">{t('b4b.actualSituation')}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {previewRows.map((eq, idx) => (
                                <tr key={eq.equipmentKey || idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                  <td className="p-2 font-mono text-slate-500">{eq.ITEM || idx + 1}</td>
                                  <td className="p-2 font-bold text-blue-700 dark:text-blue-300">{eq.PROJECT || '—'}</td>
                                  <td className="p-2 font-mono font-bold">{eq['Fleet Nº'] || '—'}</td>
                                  <td className="p-2 font-mono">{eq['Asset Nº'] || '—'}</td>
                                  <td className="p-2 font-mono">{eq['Serial-Nº'] || '—'}</td>
                                  <td className="p-2 font-mono">{eq['Plate-Nº'] || '—'}</td>
                                  <td className="p-2">{eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '—'}</td>
                                  <td className="p-2">{[eq.Brand, eq.Model].filter(Boolean).join(' ') || '—'}</td>
                                  <td className="p-2 font-mono">{eq.LOCATION || '—'}</td>
                                  <td className="p-2 font-semibold">{eq['ACTUAL SITUATION'] || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                {t('common.cancel')}</button>

              {activeMode === 'upload' && (
                <button
                  type="button"
                  disabled={
                    isSubmitting ||
                    isParsing ||
                    !parseResult ||
                    !parseResult.success ||
                    parseResult.blockingErrors.length > 0
                  }
                  onClick={handleConfirmReplace}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-2 transition cursor-pointer shadow-sm"
                >
                  {isSubmitting ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  <span>{t('b4b.confirmReplace')}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
