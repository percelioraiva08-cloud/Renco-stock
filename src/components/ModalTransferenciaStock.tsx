import React, { useState, useMemo } from 'react';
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
  ShieldAlert,
} from 'lucide-react';
import { SheetsDatabase, StockItem } from '../types';
import { sheetsService } from '../services/sheetsService';
import { useLanguage } from '../i18n/LanguageContext';

interface ModalTransferenciaStockProps {
  isOpen: boolean;
  onClose: () => void;
  database: SheetsDatabase;
  onTransferSuccess?: () => void;
  defaultPartNumber?: string;
  defaultOrigin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  currentUserNome?: string;
}

export const ModalTransferenciaStock: React.FC<ModalTransferenciaStockProps> = ({
  isOpen,
  onClose,
  database,
  onTransferSuccess,
  defaultPartNumber = '',
  defaultOrigin = 'PEMBA',
  currentUserNome = 'Warehouse Manager',
}) => {
  const { t } = useLanguage();
  const [searchTerm, setSearchTerm] = useState(defaultPartNumber);
  const [selectedStockItem, setSelectedStockItem] = useState<StockItem | null>(null);

  const [partNumber, setPartNumber] = useState(defaultPartNumber);
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitM, setUnitM] = useState('UN');
  const [originWarehouse, setOriginWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(defaultOrigin);
  const [destinationWarehouse, setDestinationWarehouse] = useState<'PEMBA' | 'AFUNGI' | 'MAPUTO'>(
    defaultOrigin === 'PEMBA' ? 'AFUNGI' : 'PEMBA'
  );
  const [requestedBy, setRequestedBy] = useState(currentUserNome);
  const [notes, setNotes] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Lista de itens de stock filtrados para autocompletar
  const filteredStockList = useMemo(() => {
    if (!searchTerm.trim()) return [];
    const term = searchTerm.toLowerCase();
    const stocks = Array.isArray(database.stocks) ? database.stocks : [];
    return stocks
      .filter((s) => {
        const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').toLowerCase();
        const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').toLowerCase();
        return pn.includes(term) || desc.includes(term);
      })
      .slice(0, 8);
  }, [database.stocks, searchTerm]);

  // Seletor de item
  const handleSelectStock = (item: StockItem) => {
    setSelectedStockItem(item);
    const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim();
    const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').trim();
    const un = String(item['UN. M'] || item['UN'] || 'UN').trim();
    setPartNumber(pn);
    setDescription(desc);
    setUnitM(un);
    setSearchTerm(`${pn} - ${desc}`);
  };

  // Cálculo do saldo disponível no armazém de origem selecionado
  const availableStockInOrigin = useMemo(() => {
    if (!selectedStockItem && !partNumber && !description) return 0;
    const stocks = Array.isArray(database.stocks) ? database.stocks : [];
    const cleanPn = partNumber.trim().toUpperCase();
    const cleanDesc = description.trim().toUpperCase();

    const originLocKey = originWarehouse === 'PEMBA' ? 'PEMBA' : originWarehouse === 'AFUNGI' ? 'AFUNGI' : 'MAPUTO';

    const match = stocks.find((s) => {
      const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
      const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
      const loc = String(s['LOCATION'] || 'PEMBA').trim().toUpperCase();
      
      const isMatchLoc =
        loc.includes(originLocKey) ||
        (originLocKey === 'PEMBA' && !loc.includes('AFUNGI') && !loc.includes('MAPUTO'));
      return isMatchLoc && ((cleanPn && pn === cleanPn) || (cleanDesc && desc === cleanDesc));
    });

    if (match) {
      return Number(match.STOCK || (match as any).QUANTIDADE || 0);
    }

    // Se o item selecionado for o mestre
    if (selectedStockItem) {
      return Number(selectedStockItem.STOCK || 0);
    }

    return 0;
  }, [database.stocks, selectedStockItem, partNumber, description, originWarehouse]);

  // Alternar armazéns de origem e destino
  const handleSwapWarehouses = () => {
    setOriginWarehouse(destinationWarehouse);
    setDestinationWarehouse(originWarehouse);
  };

  // Submissão da Transferência
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!partNumber.trim() && !description.trim()) {
      setErrorMsg(t('modals.providePnOrDescMat'));
      return;
    }

    if (quantity <= 0) {
      setErrorMsg(t('modals.transferQtyGtZero'));
      return;
    }

    if (originWarehouse === destinationWarehouse) {
      setErrorMsg(t('modals.sameOriginDestErr1'));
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

      setSuccessMsg(`Transferência de ${quantity} ${unitM} do Armazém ${originWarehouse} para ${destinationWarehouse} concluída com sucesso!`);
      if (onTransferSuccess) onTransferSuccess();

      setTimeout(() => {
        setIsSubmitting(false);
        onClose();
      }, 1500);
    } catch (err: any) {
      setErrorMsg(err?.message || t('modals.errSubmitTransfer'));
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-2xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Cabeçalho */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-indigo-950 text-white p-5 flex items-center justify-between border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
              <ArrowLeftRight className="w-6 h-6" />
            </div>
            <div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-500 text-slate-950">
                {t('modals.multiWhSystemUpper')}</span>
              <h3 className="text-lg font-black text-white mt-0.5">
                {t('modals.stockTransferBetweenWh')}</h3>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Seleção de Armazéns de Origem e Destino */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
            <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 block">
              {t('modals.materialTransferFlow')}</span>

            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-3">
              {/* Origem */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
                <label className="block text-[10px] font-bold uppercase text-slate-500">
                  {t('modals.originWhExit')}</label>
                <select
                  value={originWarehouse}
                  onChange={(e) => {
                    const val = e.target.value as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
                    setOriginWarehouse(val);
                    if (val === destinationWarehouse) {
                      setDestinationWarehouse(val === 'PEMBA' ? 'AFUNGI' : 'PEMBA');
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-hidden"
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
                  className="p-2.5 bg-slate-900 text-amber-400 hover:bg-slate-800 rounded-xl transition cursor-pointer shadow-xs flex items-center justify-center"
                  title={t('modals.swapOriginDest')}
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
              </div>

              {/* Destino */}
              <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1">
                <label className="block text-[10px] font-bold uppercase text-slate-500">
                  {t('modals.destWhEntry')}</label>
                <select
                  value={destinationWarehouse}
                  onChange={(e) => {
                    const val = e.target.value as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
                    setDestinationWarehouse(val);
                    if (val === originWarehouse) {
                      setOriginWarehouse(val === 'PEMBA' ? 'AFUNGI' : 'PEMBA');
                    }
                  }}
                  className="w-full px-2.5 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-hidden"
                >
                  <option value="AFUNGI">{t('modals.afungiWhUpperEmoji')}</option>
                  <option value="PEMBA">{t('modals.pembaWhUpperEmoji')}</option>
                  <option value="MAPUTO">{t('modals.maputoWhUpperEmoji')}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Pesquisa e Seleção do Artigo em Stock */}
          <div className="space-y-2 relative">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              {t('modals.searchInventoryItemReq')}</label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setPartNumber(e.target.value);
                }}
                placeholder={t('modals.searchPnOrDesc')}
                className="w-full pl-9 pr-4 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium focus:outline-hidden focus:ring-2 focus:ring-amber-500 focus:bg-white"
              />
            </div>

            {/* Sugestões de Autocompletar */}
            {filteredStockList.length > 0 && searchTerm.trim() && !selectedStockItem && (
              <div className="absolute z-30 left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl max-h-48 overflow-y-auto divide-y divide-slate-100">
                {filteredStockList.map((stk, idx) => {
                  const pn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim();
                  const desc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim();
                  const qty = Number(stk.STOCK || 0);

                  return (
                    <button
                      key={stk._id || idx}
                      type="button"
                      onClick={() => handleSelectStock(stk)}
                      className="w-full p-2.5 text-left hover:bg-amber-50/80 transition flex items-center justify-between cursor-pointer"
                    >
                      <div>
                        <p className="font-mono font-bold text-slate-900 text-xs">{pn || 'SEM P/N'}</p>
                        <p className="text-[11px] text-slate-500 truncate max-w-sm">{desc}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold text-[10px] text-slate-700">
                        {t('b4a.stockColon')} {qty} {stk['UN. M'] || 'UN'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Dados do Artigo Selecionado */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                Part Number (P/N)
              </label>
              <input
                type="text"
                value={partNumber}
                onChange={(e) => setPartNumber(e.target.value)}
                placeholder="Ex: CAT-1R-0716"
                className="w-full px-3 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {t('saidas.materialDescription')}</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('b5.phLubeFilter')}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
              />
            </div>
          </div>

          {/* Quantidade e Unidade */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {t('modals.quantityToTransferReq')}</label>
              <input
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                className="w-full px-3 py-2 text-xs font-black bg-slate-50 border border-slate-200 rounded-xl"
                required
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {t('ops.unitOfMeasure')}</label>
              <input
                type="text"
                value={unitM}
                onChange={(e) => setUnitM(e.target.value)}
                placeholder="Ex: UN, LT, KG"
                className="w-full px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl uppercase"
              />
            </div>

            <div className="col-span-2 sm:col-span-1 bg-amber-50/80 p-2.5 rounded-xl border border-amber-200 flex flex-col justify-center">
              <span className="text-[10px] font-bold uppercase text-amber-800">
                {t('modals.originBalanceParen')}{originWarehouse}):
              </span>
              <span className="text-sm font-black text-slate-900">
                {availableStockInOrigin} {unitM}
              </span>
            </div>
          </div>

          {/* Requisitante e Observações */}
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {t('modals.transferResponsible1')}</label>
              <input
                type="text"
                value={requestedBy}
                onChange={(e) => setRequestedBy(e.target.value)}
                placeholder="Ex: Percélio Raiva (Warehouse Manager)"
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                {t('modals.notesWaybillOptional')}</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                placeholder={t('modals.transferReasonPlaceholder2')}
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl font-medium resize-none"
              />
            </div>
          </div>

          {/* Botões do Rodapé */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
            >
              {t('common.cancel')}</button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>{isSubmitting ? t('modals.processingDots') : t('modals.confirmTransfer')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
