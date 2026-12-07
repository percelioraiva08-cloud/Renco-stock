import { getActiveLocale } from '../i18n/formatters';
import React, { useRef } from 'react';
import { X, Printer, Download } from 'lucide-react';
import jsPDF from 'jspdf';
import { SaidaRecord } from '../types';
import { formatDateOnly } from '../utils/dateUtils';
import { getSaidaWorkOrder } from './Views/SaidasView';
import { useLanguage } from '../i18n/LanguageContext';

interface FichaSaidaMaterialModalProps {
  isOpen: boolean;
  onClose: () => void;
  saida: SaidaRecord | null;
  allSaidas?: SaidaRecord[];
}

export const FichaSaidaMaterialModal: React.FC<FichaSaidaMaterialModalProps> = ({
  isOpen,
  onClose,
  saida,
  allSaidas = [],
}) => {
  const { t } = useLanguage();
  const printRef = useRef<HTMLDivElement>(null);

  if (!isOpen || !saida) return null;

  // Itens da mesma ordem de trabalho ou apenas o selecionado
  const ot = getSaidaWorkOrder(saida);
  const itemsToPrint = allSaidas.length > 0 && ot
    ? allSaidas.filter((s) => getSaidaWorkOrder(s) === ot)
    : [saida];

  const commesseCode = String(saida['COMMESSE MOZ'] || '').split(/[-–/]/)[0].trim() || '8900';
  const dateStr = formatDateOnly(saida['DATE']) || new Date().toLocaleDateString(getActiveLocale());
  const workOrder = ot || String(saida['ORDEM DE TRABALHO'] || saida['OT'] || '---');
  const rawTipoManut = String(saida['TIPO DE MANUTENÇÃO'] || saida['TIPO MANUTENÇÃO'] || (saida as any)['TIPO MANUTENCAO'] || '').trim();
  const tipoManutLower = rawTipoManut.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tipoManut = tipoManutLower.includes('corr')
    ? 'M.CORRETIVA'
    : tipoManutLower.includes('oper') || tipoManutLower.includes('mau') || tipoManutLower.includes('ma ')
    ? 'M.OPERAÇAO'
    : rawTipoManut && !tipoManutLower.includes('prev')
    ? rawTipoManut
    : 'M.PREVENTIVA';

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPDF = () => {
    try {
      const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
      const doc = new JsPDFClass({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      const orangeColor: [number, number, number] = [255, 85, 0];
      const blackColor: [number, number, number] = [0, 0, 0];
      const grayColor: [number, number, number] = [245, 245, 245];

      // Borda Externa (A4 Landscape = 297mm x 210mm)
      doc.setDrawColor(...blackColor);
      doc.setLineWidth(0.6);
      doc.rect(10, 10, 277, 190);

      // 1. Top Header: RENCO + STORE EXIT AUTHORIZATION + DATE
      doc.setFillColor(...orangeColor);
      doc.rect(10, 10, 75, 14, 'F');
      doc.setFont('helvetica', 'black');
      doc.setFontSize(22);
      doc.setTextColor(...blackColor);
      doc.text('RENCO', 47.5, 20, { align: 'center' });

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text('STORE EXIT AUTHORIZATION', 160, 19, { align: 'center' });

      doc.rect(215, 10, 72, 14);
      doc.setFontSize(8);
      doc.text('DATE', 251, 14, { align: 'center' });
      doc.setFont('helvetica', 'normal');
      doc.text(dateStr, 251, 20, { align: 'center' });

      // 2. Details Header: COMESA, Work Order, Maintenance Type
      doc.rect(10, 24, 75, 8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(`COMESA: ${commesseCode}`, 14, 29);

      doc.rect(85, 24, 100, 8);
      doc.text(`WORK ORDER (OT): ${workOrder}`, 89, 29);

      doc.rect(185, 24, 102, 8);
      doc.text(`MAINTENANCE TYPE: ${tipoManut.toUpperCase()}`, 189, 29);

      // 3. Table Header
      const tableHeadersY = 32;
      doc.setFillColor(...grayColor);
      doc.rect(10, tableHeadersY, 60, 10, 'F');
      doc.rect(70, tableHeadersY, 130, 10, 'F');
      doc.rect(200, tableHeadersY, 45, 10, 'F');
      doc.rect(245, tableHeadersY, 14, 10, 'F');
      doc.rect(259, tableHeadersY, 28, 5, 'F');
      doc.rect(259, tableHeadersY + 5, 14, 5, 'F');
      doc.rect(273, tableHeadersY + 5, 14, 5, 'F');

      doc.setDrawColor(...blackColor);
      doc.rect(10, tableHeadersY, 60, 10);
      doc.rect(70, tableHeadersY, 130, 10);
      doc.rect(200, tableHeadersY, 45, 10);
      doc.rect(245, tableHeadersY, 14, 10);
      doc.rect(259, tableHeadersY, 28, 10);
      doc.rect(259, tableHeadersY + 5, 14, 5);
      doc.rect(273, tableHeadersY + 5, 14, 5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text('PART NUMBER', 40, tableHeadersY + 6, { align: 'center' });
      doc.text('DESCRIPTION', 135, tableHeadersY + 6, { align: 'center' });
      doc.text('EQUIPMENT S/N - FLEET NUMBER', 222.5, tableHeadersY + 5, { align: 'center' });
      doc.text('UN', 252, tableHeadersY + 6, { align: 'center' });
      doc.text('QTY', 273, tableHeadersY + 3.5, { align: 'center' });
      doc.text('DELIVERED', 266, tableHeadersY + 8.5, { align: 'center' });
      doc.text('STOCK', 280, tableHeadersY + 8.5, { align: 'center' });

      // 4. Clean Rows (10 rows for manual filling or populated items)
      let currentY = tableHeadersY + 10;
      const rowHeight = 12;

      for (let i = 0; i < 10; i++) {
        const item = itemsToPrint[i];
        doc.rect(10, currentY, 60, rowHeight);
        doc.rect(70, currentY, 130, rowHeight);
        doc.rect(200, currentY, 45, rowHeight);
        doc.rect(245, currentY, 14, rowHeight);
        doc.rect(259, currentY, 14, rowHeight);
        doc.rect(273, currentY, 14, rowHeight);

        if (item) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8.5);
          doc.text(String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || ''), 12, currentY + 7.5);
          doc.text(String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').slice(0, 65), 72, currentY + 7.5);
          
          const eqFleet = `${item['ASSET Nº'] || item['FLEET Nº'] || item['MACHINE BRAND'] || ''}`.trim();
          doc.text(eqFleet, 202, currentY + 7.5);

          doc.text(String(item['UN. M'] || 'UN'), 252, currentY + 7.5, { align: 'center' });
          doc.text(String(item['QTD'] || ''), 266, currentY + 7.5, { align: 'center' });
        }

        currentY += rowHeight;
      }

      // 5. Signatures Footer
      const sigY = currentY;
      const sigHeight = 22;
      doc.rect(10, sigY, 95, sigHeight);
      doc.rect(105, sigY, 130, sigHeight);
      doc.rect(235, sigY, 52, sigHeight);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('REQUESTED BY', 57.5, sigY + 5, { align: 'center' });
      doc.text('NAME & SIGNATURE', 57.5, sigY + 17, { align: 'center' });

      doc.text('AUTHORIZED BY', 170, sigY + 5, { align: 'center' });
      doc.text('NAME & SIGNATURE', 170, sigY + 17, { align: 'center' });

      doc.text('STORE', 261, sigY + 5, { align: 'center' });
      doc.text('NAME & SIGNATURE', 261, sigY + 17, { align: 'center' });

      doc.save(`Store_Exit_${commesseCode}_OT_${workOrder}.pdf`);
    } catch (err) {
      console.error('Erro ao gerar PDF limpo de Saída de Material:', err);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-200 overflow-y-auto"
      onClick={onClose}
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #store-exit-print-container, #store-exit-print-container * {
            visibility: visible;
          }
          #store-exit-print-container {
            position: absolute;
            left: 0;
            top: 0;
            width: 100% !important;
            margin: 0 !important;
            padding: 5mm !important;
            background: white !important;
          }
          .no-print {
            display: none !important;
          }
        }
      `}</style>

      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-5xl w-full overflow-hidden flex flex-col max-h-[95vh] my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Actions Bar */}
        <div className="no-print p-4 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
              <Printer className="w-4 h-4 text-orange-400" />
              <span>{t('b4b.exitSheetBlankTitle')}</span>
            </h3>
            <p className="text-xs text-slate-400">
              {t('b4b.exitSheetIncludeNote')}</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{t('b4b.downloadPdf')}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t('table.print')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white rounded-xl transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Area */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-100 print:bg-white print:p-0">
          <div
            id="store-exit-print-container"
            ref={printRef}
            className="bg-white text-slate-950 mx-auto w-[280mm] p-6 shadow-xl border-2 border-slate-900 space-y-4 print:shadow-none print:border-2 print:border-black print:p-2 print:w-full font-sans text-xs"
          >
            {/* Header: RENCO | TITLE | DATE */}
            <div className="grid grid-cols-12 gap-0 border-2 border-slate-900">
              <div className="col-span-3 bg-[#FF5500] text-slate-950 font-black text-2xl flex items-center justify-center py-3 border-r-2 border-slate-900 tracking-wider">
                RENCO
              </div>
              <div className="col-span-6 font-black text-sm uppercase flex items-center justify-center px-4 border-r-2 border-slate-900 text-center tracking-wide">
                STORE EXIT AUTHORIZATION
              </div>
              <div className="col-span-3 grid grid-rows-2 text-center text-[10px]">
                <div className="bg-slate-200 border-b border-slate-900 font-bold py-1 uppercase">
                  DATE
                </div>
                <div className="font-bold py-1 text-xs">
                  {dateStr}
                </div>
              </div>
            </div>

            {/* COMESA, Work Order, Maintenance Type Bar */}
            <div className="grid grid-cols-12 gap-0 border-2 border-t-0 border-slate-900 text-[11px] font-bold">
              <div className="col-span-3 bg-slate-200 px-3 py-1.5 border-r-2 border-slate-900 flex items-center">
                COMESA: {commesseCode}
              </div>
              <div className="col-span-4 px-3 py-1.5 border-r-2 border-slate-900 flex items-center">
                {t('b4b.woWorkOrderCaps')} {workOrder}
              </div>
              <div className="col-span-5 px-3 py-1.5 flex items-center uppercase text-slate-800">
                {t('b4b.typeCapsColon')} {tipoManut}
              </div>
            </div>

            {/* Main Table */}
            <div className="border-2 border-slate-900">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-200 text-slate-950 font-black uppercase text-center border-b-2 border-slate-900">
                    <th className="py-2 px-2 border-r-2 border-slate-900 w-[22%]">PART NUMBER</th>
                    <th className="py-2 px-3 border-r-2 border-slate-900 w-[46%]">DESCRIPTION</th>
                    <th className="py-2 px-2 border-r-2 border-slate-900 w-[18%]">EQUIPMENT S/N - FLEET NUMBER</th>
                    <th className="py-2 px-1 border-r-2 border-slate-900 w-[6%]">UN</th>
                    <th className="py-0 border-slate-900 w-[8%]">
                      <div className="border-b border-slate-900 py-0.5 text-[10px]">QTY</div>
                      <div className="grid grid-cols-2 text-[9px]">
                        <span className="border-r border-slate-900 py-0.5">DEL</span>
                        <span className="py-0.5">STK</span>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900 font-bold">
                  {Array.from({ length: 10 }).map((_, idx) => {
                    const item = itemsToPrint[idx];
                    return (
                      <tr key={idx} className="h-8">
                        <td className="py-1 px-2 border-r-2 border-slate-900 font-mono text-[11px]">
                          {item ? String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '') : ''}
                        </td>
                        <td className="py-1 px-3 border-r-2 border-slate-900 font-normal">
                          {item ? String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '') : ''}
                        </td>
                        <td className="py-1 px-2 border-r-2 border-slate-900 text-center uppercase">
                          {item ? String(item['ASSET Nº'] || item['FLEET Nº'] || item['MACHINE BRAND'] || '') : ''}
                        </td>
                        <td className="py-1 px-1 border-r-2 border-slate-900 text-center">
                          {item ? String(item['UN. M'] || 'UN') : ''}
                        </td>
                        <td className="py-0 px-0 grid grid-cols-2 text-center h-full">
                          <div className="border-r border-slate-900 flex items-center justify-center py-1">
                            {item ? String(item['QTD'] || '') : ''}
                          </div>
                          <div className="flex items-center justify-center py-1"></div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Footer Signatures */}
            <div className="grid grid-cols-12 gap-0 border-2 border-slate-900 text-[11px]">
              <div className="col-span-6 border-r-2 border-slate-950 p-2 space-y-4">
                <div className="font-black uppercase">REQUESTED BY</div>
                <div className="text-center font-bold uppercase pt-2 border-t border-dashed border-slate-700">
                  NAME & SIGNATURE
                </div>
              </div>

              <div className="col-span-4 border-r-2 border-slate-950 p-2 space-y-4">
                <div className="font-black uppercase">AUTHORIZED BY</div>
                <div className="text-center font-bold uppercase pt-2 border-t border-dashed border-slate-700">
                  NAME & SIGNATURE
                </div>
              </div>

              <div className="col-span-2 p-2 space-y-4">
                <div className="font-black uppercase">STORE</div>
                <div className="text-center font-bold uppercase pt-2 border-t border-dashed border-slate-700">
                  NAME & SIGNATURE
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="no-print p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500">
            {t('b4b.exitSheetBlankDesc')}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>{t('b4b.downloadPdf')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
            >
              {t('common.close')}</button>
          </div>
        </div>
      </div>
    </div>
  );
};
