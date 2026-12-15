import React, { useEffect, useState } from 'react';
import { Download, Printer, X, FileText, CheckCircle2 } from 'lucide-react';
import { StockTransferRecord } from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { Language } from '../i18n/types';
import {
  exportTransferVoucherPdf,
  formatEuropeanAmount,
  formatTransferQty,
  getTransferVoucherCopy,
  normalizeTransferForVoucher,
  printTransferVoucherPdf,
} from '../utils/transferVoucherPdf';

interface TransferVoucherModalProps {
  isOpen: boolean;
  onClose: () => void;
  transfer: StockTransferRecord | null;
  fallbackSequence?: number;
}

const VOUCHER_LANGS: Language[] = ['pt', 'es', 'en', 'it'];

export const TransferVoucherModal: React.FC<TransferVoucherModalProps> = ({
  isOpen,
  onClose,
  transfer,
  fallbackSequence,
}) => {
  const { t, language } = useLanguage();
  const [docLang, setDocLang] = useState<Language>(language);
  const [downloadedNotice, setDownloadedNotice] = useState(false);

  useEffect(() => {
    setDocLang(language);
  }, [language, transfer?.id]);

  if (!isOpen || !transfer) return null;

  const copy = getTransferVoucherCopy(docLang);
  const data = normalizeTransferForVoucher(transfer, fallbackSequence);

  const handleDownloadPdf = () => {
    exportTransferVoucherPdf(transfer, { language: docLang, fallbackSequence });
    setDownloadedNotice(true);
    setTimeout(() => setDownloadedNotice(false), 2600);
  };

  const handlePrintPdf = () => {
    printTransferVoucherPdf(transfer, { language: docLang, fallbackSequence });
  };

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950/85 backdrop-blur-sm animate-in fade-in">
      {/* Barra superior de ações */}
      <div className="shrink-0 bg-slate-900 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 rounded-xl bg-orange-500/20 text-orange-400 border border-orange-500/30">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-black text-white truncate">
              {t('transferVoucher.modalTitle')}
            </h3>
            <p className="text-[11px] text-slate-400 font-mono truncate">
              {data.id} · {data.originFullLabel} → {data.destinationWarehouseName}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor rápido de idioma do documento */}
          <div
            className="flex items-center bg-slate-800 border border-slate-700 rounded-xl p-0.5"
            title={t('transferVoucher.docLanguage')}
          >
            {VOUCHER_LANGS.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setDocLang(code)}
                className={`px-2 py-1 text-[10px] font-black uppercase rounded-lg transition cursor-pointer ${
                  docLang === code
                    ? 'bg-orange-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {code}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('transferVoucher.printBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-slate-950 text-xs font-black flex items-center gap-1.5 shadow-md transition cursor-pointer"
          >
            {downloadedNotice ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('transferVoucher.pdfDownloaded')}</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4" />
                <span>{t('transferVoucher.downloadPdfBtn')}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Pré-visualização Fiel A4 da Nota de Transferência */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center items-start">
        <div className="bg-white text-slate-900 w-full max-w-[794px] min-h-[1040px] rounded-lg shadow-2xl border border-slate-200 px-6 sm:px-11 py-8 sm:py-10 flex flex-col justify-between">
          <div>
            {/* 1. Topo: RENCO · ARMAZÉM <ORIGEM>  |  Nota de transferência · TR-... */}
            <div className="flex items-center justify-between gap-4 text-[11px] mb-2">
              <div className="tracking-wide uppercase">
                <span className="font-black text-[#E06C1F]">RENCO</span>
                <span className="text-slate-400 mx-1">·</span>
                <span className="font-medium text-slate-500">
                  {copy.headerWarehousePrefix} {data.originWarehouseName.toUpperCase()}
                </span>
              </div>
              <div className="text-slate-500 font-medium text-right">
                {copy.transferNoteLabel} · <span className="font-mono">{data.id}</span>
              </div>
            </div>

            {/* 2. Título Principal: 01 Transferência para Pemba */}
            <div className="flex items-baseline gap-2.5 pb-2.5 border-b-[2.5px] border-[#E06C1F]">
              <span className="text-2xl sm:text-[28px] font-black text-[#E06C1F] leading-none">
                {data.sequenceText}
              </span>
              <h1 className="text-2xl sm:text-[28px] font-black text-[#1B4982] leading-tight">
                {copy.titleTransferTo} {data.destinationWarehouseName}
              </h1>
            </div>

            {/* 3. Quatro Cartões KPI Pastel */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 mt-5">
              {/* Cartão 1: Peças / Repuestos */}
              <div className="rounded-xl bg-[#E0ECFF] px-3 py-4 text-center">
                <div className="text-xl sm:text-[22px] font-black text-[#1D4ED8] leading-tight">
                  {data.partsCount}
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-1">
                  {copy.kpiParts}
                </div>
              </div>

              {/* Cartão 2: Unidades */}
              <div className="rounded-xl bg-[#DCFCE7] px-3 py-4 text-center">
                <div className="text-xl sm:text-[22px] font-black text-[#15803D] leading-tight">
                  {formatTransferQty(data.totalUnits)}
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-1">
                  {copy.kpiUnits}
                </div>
              </div>

              {/* Cartão 3: Valor total (€) */}
              <div className="rounded-xl bg-[#FEE2E2] px-3 py-4 text-center">
                <div className="text-xl sm:text-[22px] font-black text-[#D92D20] leading-tight">
                  € {formatEuropeanAmount(data.totalValueEur)}
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-1">
                  {copy.kpiTotalValue}
                </div>
              </div>

              {/* Cartão 4: Data de envio */}
              <div className="rounded-xl bg-[#FFEDD5] px-3 py-4 text-center">
                <div className="text-xl sm:text-[22px] font-black text-[#E06C1F] leading-tight">
                  {data.date || '-'}
                </div>
                <div className="text-[11px] font-medium text-slate-500 mt-1">
                  {copy.kpiDispatchDate}
                </div>
              </div>
            </div>

            {/* 4. Bloco de Metadados (3 linhas) */}
            <div className="mt-5 space-y-1.5 text-xs text-slate-700">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-bold text-slate-900">{copy.metaTransfer}</span>
                <span className="font-mono text-slate-700">{data.id}</span>
                <span className="text-slate-400">·</span>
                <span className="font-bold text-slate-900">{copy.metaFrom}</span>
                <span>{data.originFullLabel}</span>
                <span className="text-slate-400">→</span>
                <span className="font-bold text-slate-900">{copy.metaTo}</span>
                <span>{data.destinationWarehouseName}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-bold text-slate-900">{copy.metaSentBy}</span>
                <span>{data.sentBy}</span>
                <span className="text-slate-400">·</span>
                <span className="font-bold text-slate-900">{copy.metaReceivedBy}</span>
                <span>{data.receivedBy}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="font-bold text-slate-900">{copy.metaReasonGuide}</span>
                <span>{data.reasonOrGuide}</span>
              </div>
            </div>

            {/* 5. Tabela de Artigos com Cabeçalho Azul-Marinho e Linha TOTAL Pêssego */}
            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[#1B4982] text-white">
                    <th className="py-2.5 px-2.5 text-left font-bold w-8">{copy.colNum}</th>
                    <th className="py-2.5 px-2.5 text-left font-bold">{copy.colPartNumber}</th>
                    <th className="py-2.5 px-2.5 text-left font-bold">{copy.colDescription}</th>
                    <th className="py-2.5 px-2.5 text-right font-bold">{copy.colQty}</th>
                    <th className="py-2.5 px-2.5 text-center font-bold">{copy.colUm}</th>
                    <th className="py-2.5 px-2.5 text-right font-bold">{copy.colUnitCost}</th>
                    <th className="py-2.5 px-2.5 text-right font-bold">{copy.colTotal}</th>
                    <th className="py-2.5 px-2.5 text-left font-bold">{copy.colOriginRef}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item, idx) => (
                    <tr
                      key={`${item.partNumber}-${idx}`}
                      className="border-b border-slate-200 bg-white"
                    >
                      <td className="py-2.5 px-2.5 text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-2.5 font-bold font-mono text-slate-900">
                        {item.partNumber || '-'}
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-800">{item.description || '-'}</td>
                      <td className="py-2.5 px-2.5 text-right font-bold text-slate-900">
                        {formatTransferQty(item.quantity)}
                      </td>
                      <td className="py-2.5 px-2.5 text-center text-slate-600 uppercase">
                        {item.unitM || ''}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-slate-700 tabular-nums">
                        {formatEuropeanAmount(item.unitCostEur)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold text-slate-900 tabular-nums">
                        {formatEuropeanAmount(item.totalEur)}
                      </td>
                      <td className="py-2.5 px-2.5 text-slate-600 font-mono text-[11px]">
                        {item.originRef || '-'}
                      </td>
                    </tr>
                  ))}

                  {/* Linha TOTAL */}
                  <tr className="bg-[#FFEDD5] border-t border-b border-orange-200 font-black text-[#1B4982]">
                    <td className="py-2.5 px-2.5" />
                    <td className="py-2.5 px-2.5" />
                    <td className="py-2.5 px-2.5 uppercase">{copy.totalLabel}</td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums">
                      {formatTransferQty(data.totalUnits)}
                    </td>
                    <td className="py-2.5 px-2.5" />
                    <td className="py-2.5 px-2.5" />
                    <td className="py-2.5 px-2.5 text-right tabular-nums">
                      {formatEuropeanAmount(data.totalValueEur)}
                    </td>
                    <td className="py-2.5 px-2.5" />
                  </tr>
                </tbody>
              </table>
            </div>

            {/* 6. Bloco de Assinaturas (Entrega / Recebe) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8 mt-10">
              <div>
                <div className="border-t border-slate-400 pt-1.5 text-[11px] text-slate-500">
                  {copy.sigDeliver} · {data.originWarehouseName}
                </div>
              </div>
              <div>
                <div className="border-t border-slate-400 pt-1.5 text-[11px] text-slate-500">
                  {copy.sigReceive} · {data.destinationWarehouseName}
                </div>
              </div>
            </div>

            {/* 7. Nota de Rastreabilidade e Custeio (€) */}
            <p className="mt-4 text-[10.5px] leading-relaxed text-slate-500">
              {copy.traceabilityNote}
            </p>
          </div>

          {/* 8. Rodapé com linha laranja */}
          <div className="mt-16 pt-2.5 border-t-[2px] border-[#E06C1F] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-500">
            <div>
              {copy.footerBrand} · {data.originWarehouseName} → {data.destinationWarehouseName}
            </div>
            <div>
              {copy.footerGeneratedOn} {data.date} · {data.sentBy}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
