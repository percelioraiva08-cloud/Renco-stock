import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeftRight,
  X,
  AlertCircle,
  CheckCircle2,
  MapPin,
  Send,
  Plus,
  Trash2,
  FileText,
  Download,
  Eye,
  History,
} from 'lucide-react';
import {
  SheetsDatabase,
  StockItem,
  StockTransferItemLine,
  StockTransferRecord,
  UserRole,
  WarehouseContext,
} from '../types';
import { sheetsService } from '../services/sheetsService';
import { authService } from '../services/authService';
import { buildStockSearchIndex, normalizeSearchCode } from '../utils/smartSearch';
import { determineRecordWarehouse } from '../utils/warehouseUtils';
import { parseNumericQty } from '../utils/stockUtils';
import { ExactStockCard, StockSmartPicker } from './SmartPicker';
import { TransferVoucherModal } from './TransferVoucherModal';
import {
  exportTransferVoucherPdf,
  formatEuropeanAmount,
  formatWarehouseDisplayName,
} from '../utils/transferVoucherPdf';
import { useLanguage } from '../i18n/LanguageContext';

interface TransferenciaContextualModalProps {
  isOpen: boolean;
  onClose: () => void;
  database: SheetsDatabase;
  activeWarehouseContext?: WarehouseContext;
  defaultPartNumber?: string;
  defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  currentUserNome?: string;
  userRole?: UserRole | string;
  onTransferSuccess?: () => void;
}

export const TransferenciaContextualModal: React.FC<TransferenciaContextualModalProps> = ({
  isOpen,
  onClose,
  database,
  activeWarehouseContext = 'PEMBA',
  defaultPartNumber = '',
  defaultOrigin,
  currentUserNome = 'Warehouse Manager',
  userRole,
  onTransferSuccess,
}) => {
  const { t, language } = useLanguage();

  const initialOrigin: 'PEMBA' | 'AFUNGI' | 'MAPUTO' = useMemo(() => {
    if (defaultOrigin) return defaultOrigin;
    if (activeWarehouseContext === 'AFUNGI') return 'AFUNGI';
    if (activeWarehouseContext === 'MAPUTO') return 'MAPUTO';
    return 'PEMBA';
  }, [defaultOrigin, activeWarehouseContext]);

  const initialDestination: 'PEMBA' | 'AFUNGI' | 'MAPUTO' = useMemo(() => {
    if (initialOrigin === 'PEMBA') return 'AFUNGI';
    if (initialOrigin === 'AFUNGI') return 'PEMBA';
    return 'PEMBA';
  }, [initialOrigin]);

  const [activeTab, setActiveTab] = useState<'new' | 'history'>('new');
  const [searchTerm, setSearchTerm] = useState(defaultPartNumber);
  const [selectedStockItem, setSelectedStockItem] = useState<StockItem | null>(null);

  const [partNumber, setPartNumber] = useState(defaultPartNumber);
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitM, setUnitM] = useState('UN');
  const [unitCostEur, setUnitCostEur] = useState<string>('0');
  const [originRef, setOriginRef] = useState<string>('');
  const [queuedItems, setQueuedItems] = useState<StockTransferItemLine[]>([]);

  const [originWarehouse, setOriginWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(initialOrigin);
  const [destinationWarehouse, setDestinationWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(initialDestination);
  const [originLabel, setOriginLabel] = useState<string>('');

  const [requestedBy, setRequestedBy] = useState(currentUserNome);
  const [receivedBy, setReceivedBy] = useState('');
  const [reasonOrGuide, setReasonOrGuide] = useState('traslado');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [activeVoucher, setActiveVoucher] = useState<StockTransferRecord | null>(null);
  const [activeVoucherSeq, setActiveVoucherSeq] = useState<number | undefined>(undefined);

  const transferHistory = useMemo(() => {
    return Array.isArray(database?.transferencias) ? database.transferencias : [];
  }, [database?.transferencias]);

  // Re-alinha campos padrão ao abrir o modal
  useEffect(() => {
    if (isOpen) {
      setActiveTab('new');
      setSearchTerm(defaultPartNumber);
      setPartNumber(defaultPartNumber);
      setDescription('');
      setQuantity(1);
      setUnitM('UN');
      setUnitCostEur('0');
      setOriginRef('');
      setQueuedItems([]);
      setSelectedStockItem(null);
      setOriginWarehouse(initialOrigin);
      setDestinationWarehouse(initialDestination);
      setOriginLabel('');
      setRequestedBy(currentUserNome);
      setReceivedBy('');
      setReasonOrGuide('traslado');
      setErrorMsg(null);
      setSuccessMsg(null);

      if (defaultPartNumber.trim()) {
        const meta = sheetsService.lookupTransferItemMetadata(
          database,
          defaultPartNumber.trim(),
          '',
          initialOrigin
        );
        if (meta.unitM) setUnitM(meta.unitM);
        if (meta.unitCostEur > 0) setUnitCostEur(String(meta.unitCostEur));
        if (meta.originRef) setOriginRef(meta.originRef);
      }
    }
  }, [isOpen, defaultPartNumber, initialOrigin, initialDestination, currentUserNome]);

  const stockIndex = useMemo(
    () =>
      buildStockSearchIndex(Array.isArray(database.stocks) ? database.stocks : [], {
        activeWarehouse: originWarehouse,
      }),
    [database.stocks, originWarehouse]
  );

  // Aplicar dados do artigo exato + lookup automático de custo € e Origem (RDA · PO)
  const applySelectedStockMeta = (item: StockItem, updateSearchDisplay: boolean) => {
    setSelectedStockItem(item);
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim();
    const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').trim();
    const un = String(item['UN. M'] || item['UN'] || 'UN').trim();
    setPartNumber(pn);
    setDescription(desc);
    setUnitM(un);
    if (updateSearchDisplay) {
      setSearchTerm(pn || desc);
    }

    const meta = sheetsService.lookupTransferItemMetadata(database, pn, desc, originWarehouse);
    setUnitCostEur(meta.unitCostEur > 0 ? String(meta.unitCostEur) : '0');
    setOriginRef(meta.originRef || '');
  };

  const availableStockInOrigin = useMemo(() => {
    if (!selectedStockItem && !partNumber && !description) return 0;
    const stocks = Array.isArray(database.stocks) ? database.stocks : [];
    const normPn = normalizeSearchCode(partNumber || selectedStockItem?.['N.S / PART NUMBER']);
    const normDesc = normalizeSearchCode(description || selectedStockItem?.['DESCRIPTION / SHORT TEXT']);

    if (
      selectedStockItem &&
      determineRecordWarehouse(selectedStockItem, 'PEMBA') === originWarehouse
    ) {
      return parseNumericQty(selectedStockItem.STOCK ?? (selectedStockItem as any).QUANTIDADE);
    }

    const match = stocks.find((s) => {
      if (determineRecordWarehouse(s, 'PEMBA') !== originWarehouse) return false;
      const pn = normalizeSearchCode(s['N.S / PART NUMBER'] || s['PART NUMBER']);
      const desc = normalizeSearchCode(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION']);
      return (normPn && pn === normPn) || (!normPn && normDesc && desc === normDesc);
    });

    if (match) {
      return parseNumericQty(match.STOCK ?? (match as any).QUANTIDADE);
    }

    return 0;
  }, [database.stocks, selectedStockItem, partNumber, description, originWarehouse]);

  const handleSwapWarehouses = () => {
    setOriginWarehouse(destinationWarehouse);
    setDestinationWarehouse(originWarehouse);
  };

  const parseOriginRefParts = (refStr: string): { rda: string; po: string } => {
    const cleaned = refStr.trim();
    if (!cleaned) return { rda: '', po: '' };
    const parts = cleaned.split(/[·|/,-]+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { rda: parts[0], po: parts.slice(1).join(' ') };
    }
    return { rda: cleaned, po: '' };
  };

  const buildCurrentDraftLine = (): StockTransferItemLine | null => {
    const cleanPn = partNumber.trim();
    const cleanDesc = description.trim();
    if (!cleanPn && !cleanDesc) return null;
    const qty = Math.max(0.01, Number(quantity) || 1);
    const parsedUnitCost = Math.max(0, Number(String(unitCostEur).replace(',', '.')) || 0);
    const totalEur = Number((parsedUnitCost * qty).toFixed(2));
    const { rda, po } = parseOriginRefParts(originRef);
    return {
      partNumber: cleanPn,
      description: cleanDesc,
      quantity: qty,
      unitM: unitM.trim() || 'UN',
      unitCostEur: parsedUnitCost,
      totalEur,
      originRda: rda,
      originPo: po,
      originRef: originRef.trim(),
    };
  };

  const handleAddItemToQueue = () => {
    setErrorMsg(null);
    const line = buildCurrentDraftLine();
    if (!line) {
      setErrorMsg(t('modals.providePnOrDescItem'));
      return;
    }
    setQueuedItems((prev) => [...prev, line]);
    setSearchTerm('');
    setSelectedStockItem(null);
    setPartNumber('');
    setDescription('');
    setQuantity(1);
    setUnitM('UN');
    setUnitCostEur('0');
    setOriginRef('');
  };

  const handleRemoveQueuedItem = (idx: number) => {
    setQueuedItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const previewItems = useMemo(() => {
    const draft = buildCurrentDraftLine();
    if (queuedItems.length === 0) return draft ? [draft] : [];
    return draft ? [...queuedItems, draft] : queuedItems;
  }, [queuedItems, partNumber, description, quantity, unitM, unitCostEur, originRef]);

  const previewTotals = useMemo(() => {
    const totalUnits = previewItems.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
    const totalEur = previewItems.reduce((sum, it) => sum + Number(it.totalEur || 0), 0);
    return { parts: previewItems.length, totalUnits, totalEur };
  }, [previewItems]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (originWarehouse === destinationWarehouse) {
      setErrorMsg(t('modals.sameOriginDestErr2'));
      return;
    }

    const draft = buildCurrentDraftLine();
    const itemsToSubmit = queuedItems.length > 0 ? (draft ? [...queuedItems, draft] : queuedItems) : draft ? [draft] : [];

    if (itemsToSubmit.length === 0) {
      setErrorMsg(t('modals.providePnOrDescItem'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sheetsService.submitStockTransfer({
        items: itemsToSubmit,
        originWarehouse,
        destinationWarehouse,
        originLabel: originLabel.trim() || undefined,
        requestedBy: requestedBy.trim() || currentUserNome,
        receivedBy: receivedBy.trim(),
        reasonOrGuide: reasonOrGuide.trim() || 'traslado',
        notes: reasonOrGuide.trim() || 'traslado',
      });

      if (!res.success || !res.transfer) {
        setErrorMsg(res.error || t('modals.errTransfer'));
        setIsSubmitting(false);
        return;
      }

      const created = res.transfer;

      authService.logActivity({
        action: 'Transferência Entre Armazéns',
        actionType: 'TRANSFER',
        details: `Nota ${created.id}: ${itemsToSubmit.length} artigo(s), ${created.quantity} un. (€ ${formatEuropeanAmount(created.totalValueEur || 0)}) de ${originWarehouse} para ${destinationWarehouse}`,
        target: created.id,
        warehouse: `${originWarehouse} -> ${destinationWarehouse}`,
        origin: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
        metadata: {
          pn: created.partNumber,
          description: created.description,
          quantity: created.quantity,
          unitM: created.unitM,
          requestor: created.requestedBy,
          originWarehouse,
          destinationWarehouse,
        },
      });

      setSuccessMsg(
        t('transferVoucher.transferCreatedSuccess', {
          id: created.id,
          origin: formatWarehouseDisplayName(originWarehouse),
          dest: formatWarehouseDisplayName(destinationWarehouse),
        })
      );

      setQueuedItems([]);
      setSearchTerm('');
      setSelectedStockItem(null);
      setPartNumber('');
      setDescription('');
      setQuantity(1);
      setUnitCostEur('0');
      setOriginRef('');
      setIsSubmitting(false);

      if (onTransferSuccess) onTransferSuccess();

      // Abre automaticamente o Comprovativo de Transferência oficial pronto a descarregar/imprimir
      setActiveVoucher(created);
      setActiveVoucherSeq(created.sequenceNumber);
    } catch (err: any) {
      setErrorMsg(err?.message || t('modals.errTransferBetweenWh'));
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] text-slate-900 dark:text-slate-100">
          {/* Cabeçalho */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
                <ArrowLeftRight className="w-6 h-6" />
              </div>
              <div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500 text-slate-950">
                  {t('modals.contextualTransferUpper')} {activeWarehouseContext}
                </span>
                <h3 className="text-lg font-black text-white mt-0.5">
                  {t('modals.directTransferMz')}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Abas: Nova Transferência / Comprovativos */}
              <div className="flex items-center bg-slate-800/90 border border-slate-700 rounded-xl p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('new')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                    activeTab === 'new'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('transferVoucher.tabNewTransfer')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('history')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1.5 ${
                    activeTab === 'history'
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>
                    {t('transferVoucher.tabVouchers')} ({transferHistory.length})
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {activeTab === 'history' ? (
            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              {transferHistory.length === 0 ? (
                <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl bg-slate-50 dark:bg-slate-800/40">
                  <FileText className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                  <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                    {t('transferVoucher.noVouchersYet')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('new')}
                    className="mt-3 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black cursor-pointer"
                  >
                    {t('transferVoucher.createFirstTransfer')}
                  </button>
                </div>
              ) : (
                transferHistory.map((tr, idx) => {
                  const seqNum = tr.sequenceNumber || transferHistory.length - idx;
                  const partsCount = Array.isArray(tr.items) && tr.items.length > 0 ? tr.items.length : 1;
                  const valEur =
                    typeof tr.totalValueEur === 'number'
                      ? tr.totalValueEur
                      : Number(((tr.unitCostEur || 0) * (tr.quantity || 0)).toFixed(2));
                  return (
                    <div
                      key={tr.id || idx}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300 font-black text-xs">
                            {String(seqNum).padStart(2, '0')}
                          </span>
                          <span className="font-mono font-black text-xs text-slate-900 dark:text-white">
                            {tr.id}
                          </span>
                          <span className="text-xs font-bold text-[#1B4982] dark:text-blue-400">
                            {tr.originLabel || formatWarehouseDisplayName(tr.originWarehouse)} →{' '}
                            {formatWarehouseDisplayName(tr.destinationWarehouse)}
                          </span>
                          <span className="text-[11px] text-slate-500">{tr.date}</span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                          <span>
                            <strong>{partsCount}</strong> {t('transferVoucher.itemsShort')} ·{' '}
                            <strong>{tr.quantity}</strong> {tr.unitM || 'UN'}
                          </span>
                          <span className="font-bold text-rose-600 dark:text-rose-400">
                            € {formatEuropeanAmount(valEur)}
                          </span>
                          <span className="text-slate-500">
                            {tr.requestedBy}
                            {tr.receivedBy ? ` → ${tr.receivedBy}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveVoucher(tr);
                            setActiveVoucherSeq(seqNum);
                          }}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{t('transferVoucher.viewVoucherBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            exportTransferVoucherPdf(tr, { language, fallbackSequence: seqNum })
                          }
                          className="px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-slate-950 text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            /* Formulário Nova Transferência */
            <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
              {errorMsg && (
                <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/50 text-rose-900 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {successMsg && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-300 text-xs font-bold flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                  {transferHistory[0] && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveVoucher(transferHistory[0]);
                        setActiveVoucherSeq(transferHistory[0].sequenceNumber);
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-black cursor-pointer shrink-0"
                    >
                      {t('transferVoucher.openVoucherBtn')}
                    </button>
                  )}
                </div>
              )}

              {/* Fluxo de Transferência */}
              <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-500" />
                    <span>{t('modals.nationalTransferFlow')}</span>
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-900 dark:text-amber-300">
                    {t('modals.autoDetectedOrigin')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3">
                  {/* Origem */}
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      {t('modals.originWhExitReq')}
                    </label>
                    <select
                      value={originWarehouse}
                      onChange={(e) => {
                        const val = e.target.value as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
                        setOriginWarehouse(val);
                        if (val === destinationWarehouse) {
                          setDestinationWarehouse(val === 'PEMBA' ? 'AFUNGI' : 'PEMBA');
                        }
                      }}
                      className="w-full px-2.5 py-2 text-xs font-black bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
                    >
                      <option value="PEMBA">{t('modals.pembaWhUpperEmoji')}</option>
                      <option value="AFUNGI">{t('modals.afungiWhUpperEmoji')}</option>
                      <option value="MAPUTO">{t('modals.maputoWhUpperEmoji')}</option>
                    </select>
                  </div>

                  {/* Trocar */}
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={handleSwapWarehouses}
                      className="p-2.5 bg-slate-900 dark:bg-slate-800 text-amber-400 hover:bg-slate-800 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer shadow-xs flex items-center justify-center border border-slate-700"
                      title={t('modals.swapOriginDest')}
                    >
                      <ArrowLeftRight className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Destino */}
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                    <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                      {t('modals.destWhEntryReq')}
                    </label>
                    <select
                      value={destinationWarehouse}
                      onChange={(e) => {
                        const val = e.target.value as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
                        setDestinationWarehouse(val);
                        if (val === originWarehouse) {
                          setOriginWarehouse(val === 'PEMBA' ? 'AFUNGI' : 'PEMBA');
                        }
                      }}
                      className="w-full px-2.5 py-2 text-xs font-black bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white focus:outline-hidden"
                    >
                      {originWarehouse !== 'PEMBA' && (
                        <option value="PEMBA">{t('modals.pembaWhUpperEmoji')}</option>
                      )}
                      {originWarehouse !== 'AFUNGI' && (
                        <option value="AFUNGI">{t('modals.afungiWhUpperEmoji')}</option>
                      )}
                      {originWarehouse !== 'MAPUTO' && (
                        <option value="MAPUTO">{t('modals.maputoWhUpperEmoji')}</option>
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* Pesquisa e Autocompletar do Artigo */}
              <div className="space-y-2 relative">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  {t('modals.searchInventoryItemReq')}
                </label>
                <StockSmartPicker
                  value={searchTerm}
                  onChange={(val) => {
                    setSearchTerm(val);
                    setPartNumber(val);
                  }}
                  onSelectStock={(stk) => applySelectedStockMeta(stk, true)}
                  onAutoExactStock={(stk) => applySelectedStockMeta(stk, false)}
                  onClearExactStock={() => setSelectedStockItem(null)}
                  stockIndex={stockIndex}
                  displayMode="PN"
                  showSearchIcon
                  placeholder={t('modals.searchExactPnOrDesc')}
                  inputClassName="w-full pl-9 pr-8 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white dark:focus:bg-slate-900"
                />
                {selectedStockItem && (
                  <ExactStockCard
                    item={selectedStockItem}
                    stockIndex={stockIndex}
                    userRole={userRole}
                  />
                )}
              </div>

              {/* Dados do Artigo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('modals.partNumberSkuReq')}
                  </label>
                  <input
                    type="text"
                    value={partNumber}
                    onChange={(e) => setPartNumber(e.target.value)}
                    placeholder="Ex: 0991XX15038"
                    className="w-full px-3 py-2 text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                    required={queuedItems.length === 0}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('ops.materialDescReq')}
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t('b5.phLubeFilter')}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                    required={queuedItems.length === 0}
                  />
                </div>
              </div>

              {/* Quantidade, Unidade, Custo Unit € e Origem (RDA · PO) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('modals.qtyToTransferReq')}
                  </label>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(0.01, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 text-xs font-black bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                    required={queuedItems.length === 0}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('ops.unitOfMeasure')}
                  </label>
                  <input
                    type="text"
                    value={unitM}
                    onChange={(e) => setUnitM(e.target.value)}
                    placeholder="UN"
                    className="w-full px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl uppercase text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.unitCostEurLabel')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={unitCostEur}
                    onChange={(e) => setUnitCostEur(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.originRdaPoLabel')}
                  </label>
                  <input
                    type="text"
                    value={originRef}
                    onChange={(e) => setOriginRef(e.target.value)}
                    placeholder="Ex: AF315 · 26003109"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Barra de Saldo na Origem + Botão Adicionar Múltiplos Artigos */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 rounded-xl border border-amber-200 dark:border-amber-800/60">
                <div className="text-xs">
                  <span className="font-bold uppercase text-amber-800 dark:text-amber-300 mr-1.5">
                    {t('modals.originBalanceParen')}
                    {originWarehouse}):
                  </span>
                  <span className="font-black text-slate-900 dark:text-white">
                    {availableStockInOrigin} {unitM}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddItemToQueue}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 text-[11px] font-black flex items-center gap-1.5 hover:opacity-90 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('transferVoucher.addAnotherItemBtn')}</span>
                </button>
              </div>

              {/* Lista de Artigos Adicionados à Nota (Multi-Item) */}
              {queuedItems.length > 0 && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                  <div className="bg-[#1B4982] text-white px-3 py-2 text-[11px] font-black flex items-center justify-between">
                    <span>
                      {t('transferVoucher.itemsInVoucher')} ({queuedItems.length})
                    </span>
                    <span>
                      €{' '}
                      {formatEuropeanAmount(
                        queuedItems.reduce((s, it) => s + Number(it.totalEur || 0), 0)
                      )}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-900">
                    {queuedItems.map((it, idx) => (
                      <div
                        key={`${it.partNumber}-${idx}`}
                        className="px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <span className="font-mono font-bold text-slate-900 dark:text-white mr-2">
                            {idx + 1}. {it.partNumber}
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">{it.description}</span>
                          {it.originRef && (
                            <span className="ml-2 text-[10px] font-mono text-slate-400">
                              ({it.originRef})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-bold">
                            {it.quantity} {it.unitM}
                          </span>
                          <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                            € {formatEuropeanAmount(it.totalEur)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveQueuedItem(idx)}
                            className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg cursor-pointer"
                            title={t('common.delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Metadados do Comprovativo: Envia, Recebe, Origem Detalhada, Motivo / Guia */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.sentByLabel')}
                  </label>
                  <input
                    type="text"
                    value={requestedBy}
                    onChange={(e) => setRequestedBy(e.target.value)}
                    placeholder="Ex: Luis Peña"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.receivedByLabel')}
                  </label>
                  <input
                    type="text"
                    value={receivedBy}
                    onChange={(e) => setReceivedBy(e.target.value)}
                    placeholder="Ex: Percélio"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.originDetailLabel')}
                  </label>
                  <input
                    type="text"
                    value={originLabel}
                    onChange={(e) => setOriginLabel(e.target.value)}
                    placeholder={`Ex: Taller (${formatWarehouseDisplayName(originWarehouse)})`}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                    {t('transferVoucher.reasonGuideLabel')}
                  </label>
                  <input
                    type="text"
                    value={reasonOrGuide}
                    onChange={(e) => setReasonOrGuide(e.target.value)}
                    placeholder="Ex: traslado"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Resumo Live + Botões do Rodapé */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  <strong className="text-slate-900 dark:text-white">{previewTotals.parts}</strong>{' '}
                  {t('transferVoucher.itemsShort')} ·{' '}
                  <strong className="text-slate-900 dark:text-white">{previewTotals.totalUnits}</strong>{' '}
                  {t('transferVoucher.unitsShort')} ·{' '}
                  <strong className="text-rose-600 dark:text-rose-400">
                    € {formatEuropeanAmount(previewTotals.totalEur)}
                  </strong>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-slate-950 font-black text-xs rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {isSubmitting
                        ? t('modals.processingDots')
                        : t('transferVoucher.confirmAndIssueVoucher')}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Modal do Comprovativo Oficial (Pré-visualização A4 + PDF + Impressão) */}
      <TransferVoucherModal
        isOpen={Boolean(activeVoucher)}
        onClose={() => setActiveVoucher(null)}
        transfer={activeVoucher}
        fallbackSequence={activeVoucherSeq}
      />
    </>
  );
};
