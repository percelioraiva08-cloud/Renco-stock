import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeftRight,
  X,
  Building2,
  PackageCheck,
  AlertCircle,
  CheckCircle2,
  Search,
  ArrowRight,
  Info,
  ShieldCheck,
  MapPin,
  Send,
} from 'lucide-react';
import { SheetsDatabase, StockItem, UserRole, WarehouseContext } from '../types';
import { sheetsService } from '../services/sheetsService';
import { authService } from '../services/authService';
import { buildStockSearchIndex, normalizeSearchCode } from '../utils/smartSearch';
import { determineRecordWarehouse } from '../utils/warehouseUtils';
import { parseNumericQty } from '../utils/stockUtils';
import { ExactStockCard, StockSmartPicker } from './SmartPicker';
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
  const { t } = useLanguage();
  // Determina a origem padrão pré-preenchida com base no contexto ativo do armazém
  const initialOrigin: 'PEMBA' | 'AFUNGI' | 'MAPUTO' = useMemo(() => {
    if (defaultOrigin) return defaultOrigin;
    if (activeWarehouseContext === 'AFUNGI') return 'AFUNGI';
    if (activeWarehouseContext === 'MAPUTO') return 'MAPUTO';
    return 'PEMBA';
  }, [defaultOrigin, activeWarehouseContext]);

  const initialDestination: 'PEMBA' | 'AFUNGI' | 'MAPUTO' = useMemo(() => {
    if (initialOrigin === 'PEMBA') return 'AFUNGI';
    if (initialOrigin === 'AFUNGI') return 'MAPUTO';
    return 'PEMBA';
  }, [initialOrigin]);

  const [searchTerm, setSearchTerm] = useState(defaultPartNumber);
  const [selectedStockItem, setSelectedStockItem] = useState<StockItem | null>(null);

  const [partNumber, setPartNumber] = useState(defaultPartNumber);
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitM, setUnitM] = useState('UN');

  const [originWarehouse, setOriginWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(initialOrigin);
  const [destinationWarehouse, setDestinationWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(initialDestination);

  const [requestedBy, setRequestedBy] = useState(currentUserNome);
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Re-alinha campos padrão ao abrir o modal
  useEffect(() => {
    if (isOpen) {
      setSearchTerm(defaultPartNumber);
      setPartNumber(defaultPartNumber);
      setSelectedStockItem(null);
      setOriginWarehouse(initialOrigin);
      setDestinationWarehouse(initialDestination);
      setErrorMsg(null);
      setSuccessMsg(null);
    }
  }, [isOpen, defaultPartNumber, initialOrigin, initialDestination]);

  // Índice inteligente de stock (sem limite de 8/15/150 e priorizando armazém de origem)
  const stockIndex = useMemo(
    () =>
      buildStockSearchIndex(Array.isArray(database.stocks) ? database.stocks : [], {
        activeWarehouse: originWarehouse,
      }),
    [database.stocks, originWarehouse]
  );

  // Aplicar dados do artigo exato ao preencher ou clicar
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
  };

  // Saldo disponível em stock no armazém de origem selecionado (igualdade exata normalizada)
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

  // Inverter armazéns de origem e destino
  const handleSwapWarehouses = () => {
    setOriginWarehouse(destinationWarehouse);
    setDestinationWarehouse(originWarehouse);
  };

  // Submissão da Transferência Contextual
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!partNumber.trim() && !description.trim()) {
      setErrorMsg(t('modals.providePnOrDescItem'));
      return;
    }

    if (quantity <= 0) {
      setErrorMsg(t('modals.transferQtyGtZero'));
      return;
    }

    if (originWarehouse === destinationWarehouse) {
      setErrorMsg(t('modals.sameOriginDestErr2'));
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await sheetsService.submitStockTransfer({
        partNumber: partNumber.trim(),
        description: description.trim(),
        quantity,
        unitM,
        originWarehouse,
        destinationWarehouse,
        requestedBy: requestedBy.trim() || currentUserNome,
        notes: notes.trim(),
      });

      if (!res.success) {
        setErrorMsg(res.error || t('modals.errTransfer'));
        setIsSubmitting(false);
        return;
      }

      authService.logActivity({
        action: 'Transferência Entre Armazéns',
        actionType: 'TRANSFER',
        details: `Transferência de ${quantity} ${unitM} (${partNumber.trim()} - ${description.trim()}) de ${originWarehouse} para ${destinationWarehouse}`,
        target: res.transfer?.id || partNumber.trim(),
        warehouse: `${originWarehouse} -> ${destinationWarehouse}`,
        origin: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online',
        metadata: {
          pn: partNumber.trim(),
          description: description.trim(),
          quantity,
          unitM,
          requestor: requestedBy.trim() || currentUserNome,
          originWarehouse,
          destinationWarehouse,
        },
      });

      setSuccessMsg(
        `Transferência de ${quantity} ${unitM} do Armazém ${originWarehouse} para ${destinationWarehouse} concluída com sucesso!`
      );

      if (onTransferSuccess) onTransferSuccess();

      setTimeout(() => {
        setIsSubmitting(false);
        onClose();
      }, 1500);
    } catch (err: any) {
      setErrorMsg(err?.message || t('modals.errTransferBetweenWh'));
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-slate-900 dark:text-slate-100">
        {/* Cabeçalho */}
        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
              <ArrowLeftRight className="w-6 h-6" />
            </div>
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500 text-slate-950">
                {t('modals.contextualTransferUpper')} {activeWarehouseContext}
              </span>
              <h3 className="text-lg font-black text-white mt-0.5">
                {t('modals.directTransferMz')}</h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/50 text-rose-900 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/50 text-emerald-900 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Fluxo de Transferência: Origem Pré-preenchida & Destino Selecionável */}
          <div className="bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-500" />
                <span>{t('modals.nationalTransferFlow')}</span>
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/20 text-amber-900 dark:text-amber-300">
                {t('modals.autoDetectedOrigin')}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3">
              {/* Origem (Pré-preenchida dinamicamente) */}
              <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  {t('modals.originWhExitReq')}</label>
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

              {/* Botão Trocar */}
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

              {/* Destino (Menu Selecionável) */}
              <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400">
                  {t('modals.destWhEntryReq')}</label>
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
                  {originWarehouse !== 'PEMBA' && <option value="PEMBA">{t('modals.pembaWhUpperEmoji')}</option>}
                  {originWarehouse !== 'AFUNGI' && <option value="AFUNGI">{t('modals.afungiWhUpperEmoji')}</option>}
                  {originWarehouse !== 'MAPUTO' && <option value="MAPUTO">{t('modals.maputoWhUpperEmoji')}</option>}
                </select>
              </div>
            </div>
          </div>

          {/* Pesquisa e Autocompletar Inteligente do Artigo em Stock */}
          <div className="space-y-2 relative">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
              {t('modals.searchInventoryItemReq')}</label>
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
                {t('modals.partNumberSkuReq')}</label>
              <input
                type="text"
                value={partNumber}
                onChange={(e) => setPartNumber(e.target.value)}
                placeholder="Ex: CAT-1R-0716"
                className="w-full px-3 py-2 text-xs font-mono font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                {t('ops.materialDescReq')}</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('b5.phLubeFilter')}
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          {/* Quantidade, Unidade e Saldo na Origem */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                {t('modals.qtyToTransferReq')}</label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-black bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                {t('ops.unitOfMeasure')}</label>
              <input
                type="text"
                value={unitM}
                onChange={(e) => setUnitM(e.target.value)}
                placeholder="Ex: UN, LT, KG"
                className="w-full px-3 py-2 text-xs font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl uppercase text-slate-900 dark:text-white"
              />
            </div>

            <div className="col-span-2 sm:col-span-1 bg-amber-50/80 dark:bg-amber-950/40 p-2.5 rounded-xl border border-amber-200 dark:border-amber-800 flex flex-col justify-center">
              <span className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                {t('modals.originBalanceParen')}{originWarehouse}):
              </span>
              <span className="text-sm font-black text-slate-900 dark:text-white">
                {availableStockInOrigin} {unitM}
              </span>
            </div>
          </div>

          {/* Requisitante e Observações */}
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                {t('modals.transferResponsible2')}</label>
              <input
                type="text"
                value={requestedBy}
                onChange={(e) => setRequestedBy(e.target.value)}
                placeholder="Ex: Warehouse Manager"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 uppercase mb-1">
                {t('modals.notesTransportSlip')}</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder={t('modals.transferReasonPlaceholder1')}
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium resize-none text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* Botões do Rodapé */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
            >
              {t('common.cancel')}</button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{isSubmitting ? t('modals.processingDots') : t('modals.confirmTransfer')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
