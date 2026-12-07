import React, { useState, useRef } from 'react';
import {
  X,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  FileText,
  Layers,
  Download,
  Eye,
  Check,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Database,
} from 'lucide-react';
import {
  parseExcelFile,
  exportDatabaseToExcel,
  ExcelImportResult,
} from '../services/excelService';
import { SheetsDatabase } from '../types';
import {
  normalizeStockItem,
  normalizeEntrada,
  normalizeSaida,
  normalizeRDA,
  normalizeEquipamento,
  sheetsService,
} from '../services/sheetsService';
import { extractEquipamentosFromDatabase } from '../utils/equipmentUtils';
import { useLanguage } from '../i18n/LanguageContext';
import { getWarehouseFromRdaNumber } from '../utils/rdaUtils';
import { getCurrentAuthorSnapshot } from '../utils/authorUtils';

interface ModalImportExcelProps {
  isOpen: boolean;
  onClose: () => void;
  currentDatabase: SheetsDatabase;
  onImportSuccess: (importedDb: SheetsDatabase, summaryMessage: string) => void;
  userRole?: string;
  initialWarehouse?: 'GLOBAL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO';
}

export const ModalImportExcel: React.FC<ModalImportExcelProps> = ({
  isOpen,
  onClose,
  currentDatabase,
  onImportSuccess,
  userRole = 'ADMIN',
  initialWarehouse = 'PEMBA',
}) => {
  const { t } = useLanguage();
  const isAdmin = userRole === 'ADMIN';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseResult, setParseResult] = useState<ExcelImportResult | null>(null);
  const [parseError, setParseError] = useState<string>('');
  const [sheetMappings, setSheetMappings] = useState<Record<string, string>>({});
  const [expandedSheet, setExpandedSheet] = useState<string | null>(null);
  const [targetWarehouse, setTargetWarehouse] = useState<'GLOBAL' | 'PEMBA' | 'AFUNGI' | 'MAPUTO'>(initialWarehouse);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [setAsMasterFixed, setSetAsMasterFixed] = useState(true);
  const [isApplying, setIsApplying] = useState(false);

  // Se não for admin, não permite drag/drop nem parsing
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isAdmin) return;
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      await processSelectedFile(file);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!isAdmin) return;
    if (e.target.files && e.target.files.length > 0) {
      const file = e.target.files[0];
      await processSelectedFile(file);
    }
  };

  const processSelectedFile = async (file: File) => {
    if (!isAdmin) {
      setParseError('Apenas o Warehouse Manager (Percélio Raiva) pode carregar ficheiros Excel.');
      return;
    }
    const isExcel =
      file.name.endsWith('.xlsx') ||
      file.name.endsWith('.xls') ||
      file.name.endsWith('.csv') ||
      file.type.includes('spreadsheet') ||
      file.type.includes('excel');

    if (!isExcel) {
      setParseError(t('excel.invalidFile'));
      return;
    }

    setParseError('');
    setIsParsing(true);
    try {
      const result = await parseExcelFile(file);
      setParseResult(result);

      // Initial auto-detected mapping
      const initialMappings: Record<string, string> = {};
      result.sheets.forEach((s) => {
        initialMappings[s.sheetName] = s.detectedType;
      });
      setSheetMappings(initialMappings);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setParseError(`${t('excel.readError')}: ${msg}`);
      setParseResult(null);
    } finally {
      setIsParsing(false);
    }
  };

  const handleMappingChange = (sheetName: string, newType: string) => {
    setSheetMappings((prev) => ({
      ...prev,
      [sheetName]: newType,
    }));
  };

  const handleConfirmImport = async () => {
    if (!isAdmin) {
      alert('Acesso Restrito: Apenas o Warehouse Manager tem permissão para carregar dados.');
      return;
    }
    if (!parseResult) return;

    setIsApplying(true);
    try {
      const tagWarehouse = (item: any) => {
        if (targetWarehouse === 'AFUNGI') {
          return { ...item, LOCATION: 'AFUNGI' };
        } else if (targetWarehouse === 'MAPUTO') {
          return { ...item, LOCATION: 'MAPUTO' };
        } else if (targetWarehouse === 'PEMBA') {
          return { ...item, LOCATION: item.LOCATION || 'PEMBA' };
        }
        return item;
      };

      let parsedStocks: any[] = [];
      let parsedEntradas: any[] = [];
      let parsedSaidas: any[] = [];
      let parsedRDA: any[] = [];
      let parsedEquipamentos: any[] = [];
      let parsedUsuarios: any[] = [];

      const authorSnap = getCurrentAuthorSnapshot();
      const stampImportedAuthor = (item: any) => {
        const hasAuthor = Boolean(String(item?.['REGISTADO POR'] || item?.['REGISTADO POR USER'] || '').trim());
        if (hasAuthor) return tagWarehouse(item);
        return tagWarehouse({
          ...item,
          'REGISTADO POR': authorSnap.name,
          'REGISTADO POR USER': authorSnap.username,
          'REGISTADO EM': authorSnap.timestampIso,
        });
      };

      parseResult.sheets.forEach((sheet) => {
        const assignedType = sheetMappings[sheet.sheetName] || sheet.detectedType;
        if (assignedType === 'stocks') {
          const items = sheet.rawRows.map((r, i) => tagWarehouse(normalizeStockItem(r, i)));
          parsedStocks = parsedStocks.concat(items);
        } else if (assignedType === 'entradas') {
          const items = sheet.rawRows.map((r, i) => stampImportedAuthor(normalizeEntrada(r, i)));
          parsedEntradas = parsedEntradas.concat(items);
        } else if (assignedType === 'saidas') {
          const items = sheet.rawRows.map((r, i) => stampImportedAuthor(normalizeSaida(r, i)));
          parsedSaidas = parsedSaidas.concat(items);
        } else if (assignedType === 'rda') {
          const items = sheet.rawRows
            .map((r, i) => stampImportedAuthor(normalizeRDA(r, i)))
            .filter((r) => {
              const rdaNo = String(r['Nº RDA'] || '').trim();
              const desc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim();
              return (rdaNo !== '' && rdaNo !== '-' && rdaNo !== '0' && rdaNo !== 'N/A') || desc !== '';
            });
          parsedRDA = parsedRDA.concat(items);
        } else if (assignedType === 'equipamentos') {
          const items = sheet.rawRows.map((r, i) => normalizeEquipamento(r, i));
          parsedEquipamentos = parsedEquipamentos.concat(items);
        } else if (assignedType === 'usuarios') {
          parsedUsuarios = parsedUsuarios.concat(sheet.rawRows as any);
        }
      });

      if (parsedEquipamentos.length === 0) {
        parsedEquipamentos = extractEquipamentosFromDatabase({
          stocks: parsedStocks,
          entradas: parsedEntradas,
          saidas: parsedSaidas,
          rda: parsedRDA,
        });
      }

      // Se for selecionado um armazém específico (Pemba, Afungi ou Maputo):
      // Preservamos os dados dos outros armazéns e substituímos/acrescentamos apenas no armazém selecionado
      let finalStocks: any[] = [];
      let finalEntradas: any[] = [];
      let finalSaidas: any[] = [];
      let finalRDA: any[] = [];

      const belongsToTargetWarehouse = (x: any) => {
        if (targetWarehouse === 'GLOBAL') return true;
        const rdaNo = String(x['Nº RDA'] || x['RDA'] || '').trim();
        const loc = String(x.LOCATION || x['PROJECT C.C'] || '').trim();
        const wh = getWarehouseFromRdaNumber(rdaNo, loc, 'PEMBA');
        return wh === targetWarehouse;
      };

      if (targetWarehouse === 'GLOBAL') {
        finalStocks = importMode === 'merge' ? [...currentDatabase.stocks, ...parsedStocks] : parsedStocks;
        finalEntradas = importMode === 'merge' ? [...currentDatabase.entradas, ...parsedEntradas] : parsedEntradas;
        finalSaidas = importMode === 'merge' ? [...currentDatabase.saidas, ...parsedSaidas] : parsedSaidas;
        finalRDA = importMode === 'merge' ? [...currentDatabase.rda, ...parsedRDA] : parsedRDA;
      } else {
        const otherStocks = (currentDatabase.stocks || []).filter((s) => !belongsToTargetWarehouse(s));
        const currentWhStocks = (currentDatabase.stocks || []).filter(belongsToTargetWarehouse);
        finalStocks = [...otherStocks, ...(importMode === 'merge' ? [...currentWhStocks, ...parsedStocks] : parsedStocks)];

        const otherEntradas = (currentDatabase.entradas || []).filter((e) => !belongsToTargetWarehouse(e));
        const currentWhEntradas = (currentDatabase.entradas || []).filter(belongsToTargetWarehouse);
        finalEntradas = [...otherEntradas, ...(importMode === 'merge' ? [...currentWhEntradas, ...parsedEntradas] : parsedEntradas)];

        const otherSaidas = (currentDatabase.saidas || []).filter((s) => !belongsToTargetWarehouse(s));
        const currentWhSaidas = (currentDatabase.saidas || []).filter(belongsToTargetWarehouse);
        finalSaidas = [...otherSaidas, ...(importMode === 'merge' ? [...currentWhSaidas, ...parsedSaidas] : parsedSaidas)];

        const otherRDA = (currentDatabase.rda || []).filter((r) => !belongsToTargetWarehouse(r));
        const currentWhRDA = (currentDatabase.rda || []).filter(belongsToTargetWarehouse);
        finalRDA = [...otherRDA, ...(importMode === 'merge' ? [...currentWhRDA, ...parsedRDA] : parsedRDA)];

        // Gravação direta na base de dados dedicada do armazém no servidor
        const whDb: SheetsDatabase = {
          stocks: parsedStocks,
          entradas: parsedEntradas,
          saidas: parsedSaidas,
          rda: parsedRDA,
          equipamentos: parsedEquipamentos.length > 0 ? parsedEquipamentos : currentDatabase.equipamentos,
          usuarios: parsedUsuarios.length > 0 ? parsedUsuarios : currentDatabase.usuarios,
          lastSyncTime: new Date().toISOString(),
          spreadsheetName: parseResult.fileName.replace(/\.[^/.]+$/, ''),
          isFixedDatabase: true,
          fixedFileName: parseResult.fileName,
          fixedAt: new Date().toISOString(),
        };

        await sheetsService.saveWarehouseDatabase(
          targetWarehouse,
          whDb,
          'Percélio Raiva (Warehouse Manager)',
          `Importação Excel para Armazém ${targetWarehouse} (${parseResult.fileName})`
        );
      }

      const finalDb: SheetsDatabase = {
        stocks: finalStocks,
        entradas: finalEntradas,
        saidas: finalSaidas,
        rda: finalRDA,
        equipamentos: parsedEquipamentos.length > 0 ? parsedEquipamentos : currentDatabase.equipamentos,
        usuarios: parsedUsuarios.length > 0 ? parsedUsuarios : currentDatabase.usuarios,
        lastSyncTime: new Date().toISOString(),
        spreadsheetName: parseResult.fileName.replace(/\.[^/.]+$/, ''),
        isFixedDatabase: setAsMasterFixed,
        fixedFileName: parseResult.fileName,
        fixedAt: new Date().toISOString(),
      };

      const whLabel = targetWarehouse === 'GLOBAL' ? 'Global' : `Armazém ${targetWarehouse}`;
      const summary = `[${whLabel}] ${parsedStocks.length} artigos, ${parsedEntradas.length} entradas, ${parsedSaidas.length} saídas & ${parsedRDA.length} RDAs (${parseResult.fileName})`;
      onImportSuccess(finalDb, summary);
      onClose();
    } catch (err: unknown) {
      setParseError(`${t('common.error')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApplying(false);
    }
  };

  const handleExportCurrent = () => {
    exportDatabaseToExcel(currentDatabase);
  };

  if (!isOpen) return null;

  if (!isAdmin) {
    return (
      <div
        id="modal-import-excel-denied-backdrop"
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      >
        <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl border border-rose-200">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">{t('modals.restrictedWhManager')}</h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            {t('modals.onlyThePrefix')} <strong>Warehouse Manager (Percélio Raiva)</strong> {t('modals.hasPermUploadSync')}</p>
          <button
            onClick={onClose}
            className="w-full py-2.5 px-4 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition cursor-pointer"
          >
            {t('modals.understoodClose')}</button>
        </div>
      </div>
    );
  }

  return (
    <div
      id="modal-import-excel-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto"
    >
      <div
        id="modal-import-excel-content"
        className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-gray-200 overflow-hidden flex flex-col my-auto max-h-[92vh]"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-gray-100 bg-gray-50/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-xs">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">
                {t('excel.modalTitle')}
              </h3>
              <p className="text-xs text-gray-500">
                {t('excel.modalSubtitle')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 text-xs">
          {/* Top Options info */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl text-blue-900">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                {t('excel.supportsMultiSheets')}
              </span>
            </div>
            <button
              onClick={handleExportCurrent}
              type="button"
              className="text-[11px] font-bold text-blue-700 hover:text-blue-950 flex items-center gap-1.5 self-start sm:self-auto bg-white hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200 shadow-2xs transition cursor-pointer shrink-0"
              title="Download Excel copy"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('excel.exportCurrent')}</span>
            </button>
          </div>

          {/* Opção A: Seletor de Base de Dados / Armazém de Destino */}
          <div className="p-3 bg-slate-50 border border-slate-200/90 rounded-2xl space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-600" />
                <span>{t('modals.destDbWarehouseColon')}</span>
              </label>
              <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-full uppercase tracking-wider">
                {t('modals.optionAFederatedSync')}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { id: 'PEMBA', name: 'Armazém Pemba', file: 'ficheiro_principal_stock_pemba.xlsx', icon: '📍', color: 'emerald' },
                { id: 'AFUNGI', name: 'Armazém Afungi', file: 'ficheiro_principal_stock_afungi.xlsx', icon: '📍', color: 'purple' },
                { id: 'MAPUTO', name: 'Armazém Maputo', file: 'ficheiro_principal_stock_maputo.xlsx', icon: '📍', color: 'blue' },
                { id: 'GLOBAL', name: 'Global Consolidado', file: 'Multi-Armazém (Todos)', icon: '🌐', color: 'slate' },
              ].map((wh) => {
                const isSelected = targetWarehouse === wh.id;
                return (
                  <button
                    key={wh.id}
                    type="button"
                    onClick={() => setTargetWarehouse(wh.id as any)}
                    className={`p-2 rounded-xl text-left border transition cursor-pointer flex flex-col justify-between ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/80 ring-1 ring-emerald-600/30 shadow-2xs'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 flex items-center gap-1">
                        <span>{wh.icon}</span>
                        <span>{wh.name}</span>
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <span className="text-[9px] text-slate-500 font-mono truncate block mt-1">
                      {wh.file}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Drag and Drop Zone */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-6 sm:p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-2.5 ${
              isDragging
                ? 'border-emerald-500 bg-emerald-50/60 scale-[0.99]'
                : 'border-gray-300 hover:border-emerald-500 bg-gray-50/50 hover:bg-emerald-50/20'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileInputChange}
              className="hidden"
            />

            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-xs">
              <Upload className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <p className="text-sm font-bold text-gray-800">
                {t('excel.dragDrop')}
              </p>
              <p className="text-xs text-gray-500">
                {t('excel.orClickSelect')}
              </p>
            </div>

            <p className="text-[11px] text-gray-400">
              {t('excel.acceptedFormats')}
            </p>
          </div>

          {/* Loading Indicator */}
          {isParsing && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-center text-emerald-800 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
              <span className="font-semibold">{t('excel.parsing')}</span>
            </div>
          )}

          {/* Error Message */}
          {parseError && (
            <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold block">{t('common.warning')}</span>
                <p className="text-[11px]">{parseError}</p>
              </div>
            </div>
          )}

          {/* Parsed Result Display */}
          {parseResult && !isParsing && (
            <div className="space-y-4 pt-2 border-t border-gray-100">
              {/* Summary banner */}
              <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <h4 className="font-bold text-emerald-950 text-xs sm:text-sm truncate">
                      {t('excel.fileLoaded')} {parseResult.fileName}
                    </h4>
                    <p className="text-[11px] text-emerald-800">
                      {parseResult.sheetCount} {t('excel.sheetsFound')}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setParseResult(null);
                    setParseError('');
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                    }
                  }}
                  className="px-2.5 py-1.5 text-[11px] font-bold text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg flex items-center gap-1.5 transition cursor-pointer shrink-0 shadow-2xs"
                  title={t('modals.removeChooseAnotherFile')}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>{t('modals.removeReplaceFile')}</span>
                </button>
              </div>

              {/* Detected counts cards */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase block">STOCKS</span>
                  <strong className="text-base font-black text-gray-900">
                    {parseResult.detectedCounts.stocks}
                  </strong>
                  <span className="text-[10px] text-gray-400 block">{t('stockCat.items')}</span>
                </div>
                <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase block">{t('shell.entriesUpper')}</span>
                  <strong className="text-base font-black text-blue-700">
                    {parseResult.detectedCounts.entradas}
                  </strong>
                  <span className="text-[10px] text-gray-400 block">{t('reports.records')}</span>
                </div>
                <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase block">{t('modals.exitsUpper')}</span>
                  <strong className="text-base font-black text-amber-700">
                    {parseResult.detectedCounts.saidas}
                  </strong>
                  <span className="text-[10px] text-gray-400 block">{t('reports.records')}</span>
                </div>
                <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl">
                  <span className="text-[10px] text-gray-500 font-bold uppercase block">RDAS</span>
                  <strong className="text-base font-black text-purple-700">
                    {parseResult.detectedCounts.rda}
                  </strong>
                  <span className="text-[10px] text-gray-400 block">{t('search.rdaRequests')}</span>
                </div>
              </div>

              {/* Multi-Sheets / Livros Inspection */}
              <div className="space-y-2">
                <span className="font-bold text-gray-800 text-xs block">
                  {t('excel.detectedSheets')}
                </span>
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {parseResult.sheets.map((sheet) => {
                    const currentType = sheetMappings[sheet.sheetName] || sheet.detectedType;
                    const isExpanded = expandedSheet === sheet.sheetName;

                    return (
                      <div
                        key={sheet.sheetName}
                        className="p-3 bg-white border border-gray-200 rounded-xl space-y-2 hover:border-gray-300 transition"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-gray-500 shrink-0" />
                            <div>
                              <span className="font-bold text-gray-900 text-xs">
                                {sheet.sheetName}
                              </span>
                              <span className="text-gray-500 text-[11px] ml-2">
                                ({sheet.rowCount} {t('reports.records')})
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end sm:self-auto">
                            <select
                              value={currentType}
                              onChange={(e) => handleMappingChange(sheet.sheetName, e.target.value)}
                              className="text-xs p-1.5 bg-gray-50 border border-gray-300 rounded-lg font-medium text-gray-700 focus:bg-white focus:border-blue-500 outline-none"
                            >
                              <option value="stocks">{t('excel.mapStocks')}</option>
                              <option value="entradas">{t('excel.mapEntradas')}</option>
                              <option value="saidas">{t('excel.mapSaidas')}</option>
                              <option value="rda">{t('excel.mapRda')}</option>
                              <option value="equipamentos">{t('excel.mapEquip')}</option>
                              <option value="usuarios">{t('excel.mapUsers')}</option>
                              <option value="ignorar">{t('excel.ignoreSheet')}</option>
                            </select>

                            <button
                              type="button"
                              onClick={() => setExpandedSheet(isExpanded ? null : sheet.sheetName)}
                              className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg transition"
                              title="Preview"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Collapsible preview */}
                        {isExpanded && (
                          <div className="pt-2 border-t border-gray-100 text-[11px] text-gray-600 space-y-1">
                            <div>
                              <span className="font-semibold text-gray-700">{t('common.details')}: </span>
                              <span className="font-mono text-[10px] text-gray-500">
                                {sheet.headers.slice(0, 8).join(', ')}
                                {sheet.headers.length > 8 ? ` (+${sheet.headers.length - 8})` : ''}
                              </span>
                            </div>
                            {sheet.sampleRows.length > 0 && (
                              <div className="bg-gray-50 p-2 rounded-lg border border-gray-200 overflow-x-auto font-mono text-[10px]">
                                <pre>{JSON.stringify(sheet.sampleRows[0], null, 2)}</pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Import Mode: Replace or Merge */}
              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
                <span className="font-bold text-gray-800 block text-xs">
                  {t('excel.importMode')}
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-gray-200 cursor-pointer hover:border-emerald-500">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace'}
                      onChange={() => setImportMode('replace')}
                      className="text-emerald-600"
                    />
                    <div>
                      <strong className="block text-gray-900 text-xs">{t('excel.modeReplace')}</strong>
                      <span className="text-[10px] text-gray-500 leading-tight block">
                        {t('excel.modeReplaceDesc')}
                      </span>
                    </div>
                  </label>

                  <label className="flex items-center gap-2 p-2 bg-white rounded-lg border border-gray-200 cursor-pointer hover:border-emerald-500">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'merge'}
                      onChange={() => setImportMode('merge')}
                      className="text-emerald-600"
                    />
                    <div>
                      <strong className="block text-gray-900 text-xs">{t('excel.modeMerge')}</strong>
                      <span className="text-[10px] text-gray-500 leading-tight block">
                        {t('excel.modeMergeDesc')}
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Definir como Ficheiro Fixo Permanente */}
              <div className="p-3 bg-emerald-50/80 rounded-xl border border-emerald-200 flex items-start gap-2.5">
                <input
                  type="checkbox"
                  id="set-as-master-fixed"
                  checked={setAsMasterFixed}
                  onChange={(e) => setSetAsMasterFixed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                />
                <label htmlFor="set-as-master-fixed" className="cursor-pointer">
                  <strong className="block text-xs text-emerald-950 font-bold">
                    {t('modals.setPermanentFile')}</strong>
                  <span className="block text-[11px] text-emerald-800 leading-snug">
                    {t('modals.permanentFileInstallNote')}</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 border-t border-gray-100 bg-gray-50/80 flex flex-col sm:flex-row items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-4 py-2.5 text-xs font-semibold text-gray-600 hover:text-gray-800 bg-white border border-gray-300 rounded-xl transition cursor-pointer"
          >
            {t('common.cancel')}
          </button>

          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={!parseResult || isParsing || isApplying}
            className="w-full sm:w-auto px-6 py-2.5 text-xs font-bold text-white bg-emerald-800 hover:bg-emerald-900 border border-emerald-700/50 disabled:opacity-50 disabled:pointer-events-none rounded-xl shadow-md shadow-emerald-900/20 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>
              {isApplying
                ? t('excel.importing')
                : parseResult
                ? `${t('excel.importBooks')} (${parseResult.sheetCount})`
                : t('settings.uploadExcelBtn')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
