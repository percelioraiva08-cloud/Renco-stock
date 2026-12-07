import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  ClipboardCheck,
  Printer,
  FileText,
  RefreshCw,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  X,
  Shuffle,
  Boxes,
  MapPin,
  Tag,
  ArrowRight,
  TrendingDown,
  TrendingUp,
  Sliders,
  Check,
  Calendar,
  User,
  Info,
} from 'lucide-react';
import { StockItem, STOCK_CATEGORIES } from '../types';
import { exportPhysicalAuditToPdf, AuditPdfItem } from '../utils/physicalAuditPdf';
import { useLanguage } from '../i18n/LanguageContext';
import { getActiveLocale } from '../i18n/formatters';

interface ModalPhysicalAuditProps {
  isOpen: boolean;
  onClose: () => void;
  stocks: StockItem[];
  userName?: string;
  getItemKey: (item: StockItem) => string;
}

interface BatchAuditRow {
  item: StockItem;
  physicalStock: string; // string for input handling, empty by default
  notes: string;
}

interface SavedAuditBatch {
  id: string;
  batchNumber: number;
  cycleNumber: number;
  date: string;
  itemCount: number;
  auditorName: string;
}

const STORAGE_CYCLE_NUMBER_KEY = 'renco_audit_cycle_number';
const STORAGE_AUDITED_KEYS_KEY = 'renco_audit_audited_keys';
const STORAGE_CURRENT_BATCH_KEY = 'renco_audit_current_batch_v2';
const STORAGE_BATCH_HISTORY_KEY = 'renco_audit_batch_history_v2';

export const ModalPhysicalAudit: React.FC<ModalPhysicalAuditProps> = ({
  isOpen,
  onClose,
  stocks = [],
  userName = 'Storekeeper',
  getItemKey,
}) => {
  const { t } = useLanguage();
  // 1. Filtrar artigos elegíveis (válidos, com descrição real)
  const eligibleStocks = useMemo(() => {
    return stocks.filter((item) => {
      if (!item) return false;
      const desc = String(
        item['DESCRIPTION / SHORT TEXT'] ||
        item['DESCRIPTION'] ||
        item['DESCRICAO'] ||
        ''
      ).trim();
      if (!desc) return false;
      const lower = desc.toLowerCase();
      if (
        desc === '-' ||
        desc === '.' ||
        lower.startsWith('total') ||
        lower === 'n/a' ||
        lower === '#n/a'
      ) {
        return false;
      }
      return true;
    });
  }, [stocks]);

  // Total de artigos elegíveis no armazém
  const totalEligibleCount = eligibleStocks.length;

  // 2. Estado persistente do Ciclo
  const [cycleNumber, setCycleNumber] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CYCLE_NUMBER_KEY);
      return saved ? Math.max(1, parseInt(saved, 10)) : 1;
    } catch {
      return 1;
    }
  });

  const [auditedKeys, setAuditedKeys] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_AUDITED_KEYS_KEY);
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr)) {
          return new Set(arr);
        }
      }
    } catch (e) {
      console.error('Erro ao ler artigos auditados salvos:', e);
    }
    return new Set<string>();
  });

  const [batchHistory, setBatchHistory] = useState<SavedAuditBatch[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_BATCH_HISTORY_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Filtro opcional por categoria para amostragem específica
  const [filterCategory, setFilterCategory] = useState<string>('TODAS');

  // Lote de 30 itens atualmente gerado
  const [currentBatchRows, setCurrentBatchRows] = useState<BatchAuditRow[]>([]);
  const [currentBatchNumber, setCurrentBatchNumber] = useState<number>(1);
  const [isGenerating, setIsGenerating] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<{ text: string; type: 'success' | 'info' | 'warn' } | null>(null);

  // Itens restantes no ciclo atual (que ainda não foram sorteados)
  const remainingInCycle = useMemo(() => {
    return eligibleStocks.filter((item) => {
      const key = getItemKey(item);
      if (auditedKeys.has(key)) return false;
      if (filterCategory !== 'TODAS') {
        const itemCat = String(item['CATEGORIA'] || '').trim().toUpperCase();
        return itemCat === filterCategory.toUpperCase();
      }
      return true;
    });
  }, [eligibleStocks, auditedKeys, filterCategory, getItemKey]);

  // Itens já auditados válidos no inventário atual
  const auditedCountInCycle = useMemo(() => {
    // Interseção entre chaves do set e artigos elegíveis atuais
    let count = 0;
    eligibleStocks.forEach((item) => {
      if (auditedKeys.has(getItemKey(item))) count++;
    });
    return count;
  }, [eligibleStocks, auditedKeys, getItemKey]);

  const cycleProgressPercent = totalEligibleCount > 0
    ? Math.min(100, Math.round((auditedCountInCycle / totalEligibleCount) * 100))
    : 0;

  const isCycleCompleted = totalEligibleCount > 0 && auditedCountInCycle >= totalEligibleCount;

  // Salvar estado no localStorage sempre que houver alterações
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CYCLE_NUMBER_KEY, String(cycleNumber));
      localStorage.setItem(STORAGE_AUDITED_KEYS_KEY, JSON.stringify(Array.from(auditedKeys)));
      localStorage.setItem(STORAGE_BATCH_HISTORY_KEY, JSON.stringify(batchHistory));
    } catch (e) {
      console.error('Erro ao persistir estado de auditoria:', e);
    }
  }, [cycleNumber, auditedKeys, batchHistory]);

  // Recupera lote em aberto salvo, ou gera o primeiro lote de 30 itens se estiver vazio
  useEffect(() => {
    if (!isOpen) return;

    if (currentBatchRows.length === 0) {
      try {
        const savedBatch = localStorage.getItem(STORAGE_CURRENT_BATCH_KEY);
        if (savedBatch) {
          const parsed = JSON.parse(savedBatch);
          if (Array.isArray(parsed.rows) && parsed.rows.length > 0) {
            setCurrentBatchRows(parsed.rows);
            setCurrentBatchNumber(parsed.batchNumber || 1);
            return;
          }
        }
      } catch (e) {
        console.error('Erro ao ler lote ativo:', e);
      }

      // Se não há lote salvo, gera automaticamente o primeiro lote de 30 itens
      generateNewBatch(false);
    }
  }, [isOpen]);

  // Salva o lote ativo quando modificado
  const saveCurrentBatchToStorage = (rows: BatchAuditRow[], batchNum: number) => {
    try {
      localStorage.setItem(
        STORAGE_CURRENT_BATCH_KEY,
        JSON.stringify({
          rows,
          batchNumber: batchNum,
          cycleNumber,
        })
      );
    } catch (e) {
      console.error('Erro ao salvar lote ativo:', e);
    }
  };

  /**
   * Função para gerar aleatoriamente 30 itens que ainda NÃO foram auditados neste ciclo
   */
  const generateNewBatch = (userTriggered = true) => {
    if (eligibleStocks.length === 0) {
      setFeedbackMsg({ text: t('modals.noEligibleAuditItems'), type: 'warn' });
      return;
    }

    setIsGenerating(true);

    // Se o ciclo já completou 100% de todos os itens do armazém
    if (isCycleCompleted || remainingInCycle.length === 0) {
      if (userTriggered) {
        setFeedbackMsg({
          text: `🎉 Todos os ${totalEligibleCount} artigos do armazém já foram auditados no Ciclo #${cycleNumber}! Inicie o próximo ciclo para reiniciar a contagem completa.`,
          type: 'info',
        });
      }
      setIsGenerating(false);
      return;
    }

    // Amostragem aleatória sem reposição (Fisher-Yates shuffle dos itens restantes)
    const pool = [...remainingInCycle];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // Selecionar 30 itens (ou o restante se restarem menos de 30)
    const sampleSize = Math.min(30, pool.length);
    const selected = pool.slice(0, sampleSize);

    const newRows: BatchAuditRow[] = selected.map((item) => ({
      item,
      physicalStock: '',
      notes: '',
    }));

    const nextBatchNum = batchHistory.length + 1;
    setCurrentBatchRows(newRows);
    setCurrentBatchNumber(nextBatchNum);
    saveCurrentBatchToStorage(newRows, nextBatchNum);

    setIsGenerating(false);

    if (userTriggered) {
      setFeedbackMsg({
        text: `Lote #${nextBatchNum} gerado com sucesso com ${newRows.length} artigos aleatórios não repetidos!`,
        type: 'success',
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    }
  };

  /**
   * Conclui o lote atual:
   * Marca os artigos como auditados no ciclo, arquiva o lote no histórico e permite avançar
   */
  const handleCompleteCurrentBatch = () => {
    if (currentBatchRows.length === 0) return;

    // Adiciona as chaves dos 30 itens ao conjunto de auditados
    const newAuditedKeys = new Set(auditedKeys);
    currentBatchRows.forEach((r) => {
      const key = getItemKey(r.item);
      newAuditedKeys.add(key);
    });

    setAuditedKeys(newAuditedKeys);

    // Salva no histórico de lotes
    const historyEntry: SavedAuditBatch = {
      id: `batch_${Date.now()}`,
      batchNumber: currentBatchNumber,
      cycleNumber,
      date: new Date().toISOString(),
      itemCount: currentBatchRows.length,
      auditorName: userName,
    };

    setBatchHistory((prev) => [historyEntry, ...prev]);

    // Limpa lote ativo do storage
    localStorage.removeItem(STORAGE_CURRENT_BATCH_KEY);

    setFeedbackMsg({
      text: `Lote #${currentBatchNumber} com ${currentBatchRows.length} artigos concluído com sucesso e registado no Ciclo #${cycleNumber}!`,
      type: 'success',
    });

    // Se ainda restam artigos no ciclo, gera automaticamente o próximo lote
    setTimeout(() => {
      generateNewBatch(false);
    }, 600);
  };

  /**
   * Reinicia o ciclo de contagem (para começar do zero com confirmação)
   */
  const handleResetCycle = () => {
    const confirmReset = window.confirm(
      `Tem a certeza de que pretende reiniciar o Ciclo #${cycleNumber}?\n\nIsto limpará o registo de itens auditados neste ciclo e iniciará um novo sorteio a partir do primeiro lote.`
    );
    if (!confirmReset) return;

    setAuditedKeys(new Set<string>());
    setCurrentBatchRows([]);
    localStorage.removeItem(STORAGE_CURRENT_BATCH_KEY);
    localStorage.removeItem(STORAGE_AUDITED_KEYS_KEY);

    setFeedbackMsg({
      text: `Ciclo #${cycleNumber} reiniciado com sucesso! Todos os artigos estão prontos para novo sorteio.`,
      type: 'info',
    });

    setTimeout(() => {
      generateNewBatch(false);
    }, 300);
  };

  /**
   * Inicia o próximo ciclo (ex: Ciclo 1 -> Ciclo 2)
   */
  const handleStartNextCycle = () => {
    const nextCycle = cycleNumber + 1;
    setCycleNumber(nextCycle);
    setAuditedKeys(new Set<string>());
    setCurrentBatchRows([]);
    localStorage.removeItem(STORAGE_CURRENT_BATCH_KEY);
    localStorage.removeItem(STORAGE_AUDITED_KEYS_KEY);

    setFeedbackMsg({
      text: `🎉 Parabéns! Ciclo #${nextCycle} iniciado! O inventário completo está disponível para nova auditoria cíclica.`,
      type: 'success',
    });

    setTimeout(() => {
      generateNewBatch(false);
    }, 300);
  };

  /**
   * Atualiza valor de contagem física inserido manualmente
   */
  const handlePhysicalCountChange = (index: number, val: string) => {
    setCurrentBatchRows((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        physicalStock: val,
      };
      saveCurrentBatchToStorage(next, currentBatchNumber);
      return next;
    });
  };

  /**
   * Atualiza anotações/observações
   */
  const handleNotesChange = (index: number, notes: string) => {
    setCurrentBatchRows((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        notes,
      };
      saveCurrentBatchToStorage(next, currentBatchNumber);
      return next;
    });
  };

  /**
   * Exporta documento PDF oficial pronto para imprimir ou arquivar
   */
  const handleExportPdf = () => {
    if (currentBatchRows.length === 0) return;

    try {
      const auditPdfItems: AuditPdfItem[] = currentBatchRows.map((r) => {
        const sysStock = Number(r.item.STOCK) || 0;
        const physNum = r.physicalStock.trim() !== '' ? Number(r.physicalStock) : null;
        const diff = physNum !== null && !isNaN(physNum) ? physNum - sysStock : null;

        return {
          item: r.item,
          physicalStock: physNum,
          difference: diff,
          notes: r.notes,
        };
      });

      exportPhysicalAuditToPdf({
        items: auditPdfItems,
        cycleNumber,
        batchNumber: currentBatchNumber,
        totalCycleItems: totalEligibleCount,
        alreadyAuditedCount: auditedCountInCycle,
        auditorName: userName,
        warehouseManager: 'Percélio Raiva (Warehouse Manager)',
        sourceSheet: 'Folha STOCKS',
      });

      setFeedbackMsg({
        text: `Folha de Auditoria do Lote #${currentBatchNumber} exportada para PDF com sucesso!`,
        type: 'success',
      });
      setTimeout(() => setFeedbackMsg(null), 4000);
    } catch (err: any) {
      console.error('Erro ao gerar PDF da auditoria:', err);
      alert('Erro ao exportar PDF: ' + (err?.message || 'Falha ao processar ficheiro.'));
    }
  };

  /**
   * Impressão direta no navegador (window.print)
   */
  const handleDirectPrint = () => {
    window.print();
  };

  // Estatísticas do lote atual caso esteja a ser preenchido digitalmente
  const currentBatchStats = useMemo(() => {
    let filledCount = 0;
    let matchedCount = 0;
    let surplusCount = 0;
    let deficitCount = 0;

    currentBatchRows.forEach((r) => {
      if (r.physicalStock.trim() !== '') {
        filledCount++;
        const phys = Number(r.physicalStock);
        const sys = Number(r.item.STOCK) || 0;
        if (!isNaN(phys)) {
          if (phys === sys) matchedCount++;
          else if (phys > sys) surplusCount++;
          else deficitCount++;
        }
      }
    });

    return {
      total: currentBatchRows.length,
      filledCount,
      matchedCount,
      surplusCount,
      deficitCount,
    };
  }, [currentBatchRows]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-7xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col max-h-[94vh] overflow-hidden">
        
        {/* CABEÇALHO DO MODAL */}
        <div className="bg-slate-900 text-white px-5 py-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-500/40 text-orange-400 flex items-center justify-center shadow-inner">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black tracking-tight text-white flex items-center gap-2">
                  <span>{t('audit.title')}</span>
                  <span className="text-xs bg-orange-500 text-slate-950 font-black px-2 py-0.5 rounded-full uppercase tracking-wider">
                    30 Artigos
                  </span>
                </h2>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  {t('modals.cycleHash')}{cycleNumber}
                </span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {t('modals.batchHash')}{currentBatchNumber}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('audit.subtitle')}
              </p>
            </div>
          </div>

          {/* Botões de Ação do Topo */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={currentBatchRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-xs transition border border-rose-500 disabled:opacity-40 cursor-pointer"
              title={t('modals.exportAuditPdfTooltip')}
            >
              <FileText className="w-4 h-4" />
              <span>{t('audit.exportPdf')}</span>
            </button>

            <button
              type="button"
              onClick={handleDirectPrint}
              disabled={currentBatchRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white transition border border-slate-700 disabled:opacity-40 cursor-pointer"
              title={t('modals.printLocalPrinter')}
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">{t('table.print')}</span>
            </button>

            <button
              type="button"
              onClick={() => generateNewBatch(true)}
              disabled={isGenerating || isCycleCompleted}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-500 text-white shadow-xs transition border border-blue-500 disabled:opacity-40 cursor-pointer"
              title={t('modals.randomize30Tooltip')}
            >
              <Shuffle className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{t('audit.startNew')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white flex items-center justify-center transition border border-slate-700 cursor-pointer ml-1"
              title={t('modals.closeWindow')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* BARRA DE PROGRESSO GLOBAL DO CICLO DE AUDITORIA */}
        <div className="bg-slate-900/95 text-slate-200 px-5 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex-1">
            <div className="flex items-center justify-between text-xs mb-1.5 font-bold">
              <div className="flex items-center gap-2">
                <span className="text-white">{t('modals.cycleProgressHash')}{cycleNumber}:</span>
                <span className="font-mono text-orange-400">
                  {auditedCountInCycle} {t('common.of')} {totalEligibleCount} {t('ops.itemsParen')}{cycleProgressPercent}%)
                </span>
                <span className="text-[11px] text-slate-400 font-normal">
                  ({Math.max(0, totalEligibleCount - auditedCountInCycle)} {t('modals.remainingClose')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-400">{t('modals.activeBatchColon')}</span>
                <span className="font-mono font-bold text-white bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                  {currentBatchRows.length} itens
                </span>
              </div>
            </div>

            {/* Barra de Progresso visual */}
            <div className="w-full bg-slate-800 rounded-full h-2.5 overflow-hidden border border-slate-700/60 flex">
              <div
                className="bg-gradient-to-r from-orange-500 to-amber-400 h-full transition-all duration-500 rounded-full"
                style={{ width: `${Math.max(2, cycleProgressPercent)}%` }}
              />
            </div>
          </div>

          {/* Botões de Gestão do Ciclo */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {isCycleCompleted ? (
              <button
                type="button"
                onClick={handleStartNextCycle}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-black bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-xs ring-2 ring-emerald-400/40 cursor-pointer animate-pulse"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t('modals.startCycleHash')}{cycleNumber + 1}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCompleteCurrentBatch}
                disabled={currentBatchRows.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition shadow-xs border border-emerald-500 disabled:opacity-40 cursor-pointer"
                title={t('modals.mark30AuditedTooltip')}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{t('modals.completeBatchNext')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleResetCycle}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-900/40 text-slate-400 hover:text-rose-300 transition border border-slate-700 cursor-pointer"
              title={t('modals.restartCycleTooltip')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* FEEDBACK BANNER (se houver mensagem) */}
        {feedbackMsg && (
          <div
            className={`px-5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 border-b animate-fadeIn ${
              feedbackMsg.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : feedbackMsg.type === 'warn'
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                : 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800'
            }`}
          >
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 shrink-0" />
              <span>{feedbackMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackMsg(null)}
              className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* RESUMO RÁPIDO DE RECONCILIAÇÃO (SE HOUVER CONTAGEM PREENCHIDA) */}
        {currentBatchStats.filledCount > 0 && (
          <div className="bg-slate-100 dark:bg-slate-800/80 px-5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold">
            <span className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <span>{t('modals.digitalReconciliation')}</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {currentBatchStats.filledCount} {t('common.of')} {currentBatchStats.total} preenchidos
              </span>
            </span>

            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{currentBatchStats.matchedCount} {t('modals.compliantCount')}</span>
              </span>
              <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>{currentBatchStats.surplusCount} {t('modals.surpluses')}</span>
              </span>
              <span className="flex items-center gap-1 text-rose-600 dark:text-rose-400">
                <TrendingDown className="w-3.5 h-3.5" />
                <span>{currentBatchStats.deficitCount} {t('modals.shortages')}</span>
              </span>
            </div>
          </div>
        )}

        {/* ÁREA DA TABELA DE AUDITORIA */}
        <div className="flex-1 overflow-auto p-4 sm:p-5">
          {currentBatchRows.length === 0 ? (
            <div className="text-center py-16 px-4">
              <div className="w-16 h-16 rounded-2xl bg-orange-100 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 mx-auto flex items-center justify-center mb-4">
                <ClipboardCheck className="w-8 h-8" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">
                {t('modals.noAuditBatchYet')}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-6">
                {t('modals.generateAuditBatchHint')}</p>
              <button
                type="button"
                onClick={() => generateNewBatch(true)}
                className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
              >
                {t('modals.generate30Random')}</button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs bg-white dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-800 text-white font-bold border-b border-slate-700 text-[11px] select-none">
                      <th className="py-2.5 px-3 text-center w-10">#</th>
                      <th className="py-2.5 px-3 min-w-[240px]">{t('audit.colDescription')}</th>
                      <th className="py-2.5 px-3 min-w-[130px]">PART NUMBER (P/N)</th>
                      <th className="py-2.5 px-3 min-w-[100px]">{t('modal.brand')}</th>
                      <th className="py-2.5 px-3 min-w-[120px]">{t('modal.category')}</th>
                      <th className="py-2.5 px-3 min-w-[90px] text-center">{t('modals.locationUpper')}</th>
                      <th className="py-2.5 px-3 text-center w-14">UN</th>
                      {/* COLUNA STOCK SISTEMA — DESTACADO */}
                      <th className="py-2.5 px-3 text-center min-w-[110px] bg-blue-700 text-white font-black tracking-wide border-x border-blue-600">
                        {t('modals.systemStockUpper')}</th>
                      {/* COLUNA STOCK FÍSICO — EM BRANCO */}
                      <th className="py-2.5 px-3 text-center min-w-[120px] bg-slate-900 text-orange-300 border-r border-slate-700">
                        {t('modals.physicalStockUpper')}</th>
                      {/* DIFERENÇA */}
                      <th className="py-2.5 px-3 text-center min-w-[90px]">{t('modals.differenceUpper')}</th>
                      <th className="py-2.5 px-3 min-w-[150px]">{t('audit.colNotes')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-slate-800 dark:text-slate-200">
                    {currentBatchRows.map((row, index) => {
                      const item = row.item;
                      const desc = String(
                        item['DESCRIPTION / SHORT TEXT'] ||
                        item['DESCRIPTION'] ||
                        item['DESCRICAO'] ||
                        '--'
                      ).trim();

                      const pn = String(item['N.S / PART NUMBER'] || '--').trim();
                      const brand = String(item['BRAND'] || '--').trim();
                      const cat = String(item['CATEGORIA'] || 'GERAL').trim().toUpperCase();
                      const loc = String(item['LOCATION'] || 'PEMBA').trim();
                      const un = String(item['UN. M'] || 'UN').trim().toUpperCase();
                      const sysStock = Number(item.STOCK) || 0;

                      // Diferença se o utilizador preencher a contagem física
                      const physNum = row.physicalStock.trim() !== '' ? Number(row.physicalStock) : null;
                      const hasPhysVal = physNum !== null && !isNaN(physNum);
                      const diff = hasPhysVal ? physNum - sysStock : null;

                      return (
                        <tr
                          key={getItemKey(item) + `_${index}`}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/60 transition ${
                            index % 2 === 1 ? 'bg-slate-50/50 dark:bg-slate-800/20' : ''
                          }`}
                        >
                          {/* # */}
                          <td className="py-2 px-3 text-center font-mono font-bold text-slate-500 dark:text-slate-400">
                            {index + 1}
                          </td>

                          {/* Descrição */}
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900 dark:text-white leading-snug">
                              {desc}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 sm:hidden">
                              P/N: {pn} | Loc: {loc}
                            </div>
                          </td>

                          {/* Part Number */}
                          <td className="py-2 px-3 font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {pn}
                          </td>

                          {/* Marca */}
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                            {brand}
                          </td>

                          {/* Categoria */}
                          <td className="py-2 px-3">
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                              {cat}
                            </span>
                          </td>

                          {/* Localização */}
                          <td className="py-2 px-3 text-center">
                            <span className="font-bold text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60 px-2 py-0.5 rounded">
                              {loc}
                            </span>
                          </td>

                          {/* UN */}
                          <td className="py-2 px-3 text-center font-mono text-slate-500 dark:text-slate-400 font-bold">
                            {un}
                          </td>

                          {/* STOCK SISTEMA — DESTACADO VISUALMENTE */}
                          <td className="py-2 px-3 text-center bg-blue-50 dark:bg-blue-950/40 border-x border-blue-200 dark:border-blue-900/60 font-black text-blue-900 dark:text-blue-200 text-sm shadow-inner">
                            <div className="flex items-center justify-center gap-1">
                              <span>{new Intl.NumberFormat(getActiveLocale()).format(sysStock)}</span>
                              <span className="text-[10px] font-normal text-blue-600 dark:text-blue-300">{un}</span>
                            </div>
                          </td>

                          {/* STOCK FÍSICO — EM BRANCO PARA PREENCHIMENTO */}
                          <td className="py-2 px-3 text-center bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
                            <div className="flex items-center justify-center">
                              <input
                                type="number"
                                step="any"
                                value={row.physicalStock}
                                onChange={(e) => handlePhysicalCountChange(index, e.target.value)}
                                placeholder="-- Em branco --"
                                className="w-24 text-center py-1 px-2 text-xs font-bold rounded-lg border-2 border-slate-300 dark:border-slate-700 focus:border-orange-500 focus:ring-2 focus:ring-orange-400/30 bg-slate-50 dark:bg-slate-800/70 text-slate-900 dark:text-white outline-none transition placeholder:text-slate-400 placeholder:font-normal"
                              />
                            </div>
                          </td>

                          {/* DIFERENÇA */}
                          <td className="py-2 px-3 text-center">
                            {hasPhysVal && diff !== null ? (
                              <span
                                className={`inline-flex items-center gap-0.5 font-bold px-2 py-0.5 rounded text-xs ${
                                  diff === 0
                                    ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                                    : diff > 0
                                    ? 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                                    : 'bg-rose-100 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300'
                                }`}
                              >
                                {diff > 0 ? `+${diff}` : diff}
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-600 font-mono text-[11px]">—</span>
                            )}
                          </td>

                          {/* OBSERVAÇÕES / ESTADO */}
                          <td className="py-2 px-3">
                            <input
                              type="text"
                              value={row.notes}
                              onChange={(e) => handleNotesChange(index, e.target.value)}
                              placeholder={t('modals.auditorNotesPlaceholder')}
                              className="w-full py-1 px-2 text-xs rounded border border-slate-200 dark:border-slate-700 bg-transparent text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-blue-500 outline-none"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* RODAPÉ INFORMATIVO E BOTÕES DE CONCLUSÃO */}
        <div className="bg-slate-100 dark:bg-slate-900/90 px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="text-slate-600 dark:text-slate-400 flex items-center gap-2">
            <span className="font-bold text-slate-800 dark:text-slate-200">
              {t('modals.fieldAuditReadyTitle')}</span>
            <span>
              {t('modals.auditPdfDesc')}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportPdf}
              className="flex items-center gap-1.5 px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold rounded-xl shadow-xs transition border border-rose-500 cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              <span>{t('modals.downloadPdfPrint')}</span>
            </button>

            <button
              type="button"
              onClick={handleCompleteCurrentBatch}
              disabled={currentBatchRows.length === 0}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-xs transition border border-emerald-500 disabled:opacity-40 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{t('modals.completeBatchHash')}{currentBatchNumber}</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
