import React, { useRef, useState, useEffect } from 'react';
import { Printer, Download, X, FileSpreadsheet, CheckCircle2, AlertCircle } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { RDAExportData, extractProjectNumber, formatFullProjectCodeAndName, generateAndDownloadRDAExcel } from '../services/excelService';
import { useLanguage } from '../i18n/LanguageContext';

interface FormToPrintModalProps {
  isOpen: boolean;
  onClose: () => void;
  data: RDAExportData;
  onUpdateQtyToStock?: (itemIndex: number, qty: number) => void;
}

export const FormToPrintModal: React.FC<FormToPrintModalProps> = ({
  isOpen,
  onClose,
  data,
  onUpdateQtyToStock,
}) => {
  const { t } = useLanguage();
  const printRef = useRef<HTMLDivElement>(null);
  const [items, setItems] = useState(data?.items || []);
  const [isDownloadingExcel, setIsDownloadingExcel] = useState(false);
  const [logoBase64, setLogoBase64] = useState<string | null>(null);

  useEffect(() => {
    if (data?.items) {
      setItems(data.items);
    }
  }, [data?.items]);

  // Carregar imagem do logotipo oficial para embedding no PDF
  useEffect(() => {
    const fetchLogo = async () => {
      try {
        const res = await fetch('/renco_logo_official.png');
        if (res.ok) {
          const blob = await res.blob();
          const reader = new FileReader();
          reader.onloadend = () => {
            setLogoBase64(reader.result as string);
          };
          reader.readAsDataURL(blob);
        }
      } catch (e) {
        console.warn('Logótipo oficial não carregado:', e);
      }
    };
    fetchLogo();
  }, []);

  if (!isOpen || !data) return null;

  const projectCode = extractProjectNumber(data.project);
  const rdaNumericStr = String(data.rdaNumber || '1').replace(/\D/g, '');
  const areaSiteLower = (data.areaSite || 'pb').toLowerCase();
  const areaPrefix = areaSiteLower.startsWith('af')
    ? 'AF'
    : areaSiteLower.startsWith('mp')
    ? 'MP'
    : 'PB';
  const formattedRdaRef = `RDA_${areaPrefix}${rdaNumericStr.padStart(3, '0')}`;
  const pdfFileName = `Moz_${projectCode}_${formattedRdaRef}.pdf`;

  const handleUpdateQty = (idx: number, newQty: number) => {
    setItems((prev) => {
      const next = [...prev];
      if (next[idx]) {
        next[idx] = { ...next[idx], qtyToStock: newQty };
      }
      return next;
    });
    if (onUpdateQtyToStock) {
      onUpdateQtyToStock(idx, newQty);
    }
  };

  // Função para Impressão Direta (Browser window.print)
  const handlePrint = () => {
    window.print();
  };

  // Função para descarregar o ficheiro Excel Oficial (.xlsx) com a folha FORM TO PRINT
  const handleDownloadExcel = async () => {
    setIsDownloadingExcel(true);
    try {
      const updatedData: RDAExportData = {
        ...data,
        items: items,
      };
      await generateAndDownloadRDAExcel(updatedData);
    } catch (err) {
      console.error('Erro ao baixar ficheiro Excel:', err);
    } finally {
      setIsDownloadingExcel(false);
    }
  };

  // Função para descarregar o ficheiro PDF diretamente no formato idêntico ao modelo da imagem
  const handleDownloadPDF = () => {
    try {
      const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
      const doc = new JsPDFClass({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      // Cores idênticas à imagem de modelo
      const orangeColor: [number, number, number] = [255, 85, 0];
      const darkBoxColor: [number, number, number] = [38, 38, 38];
      const blackColor: [number, number, number] = [0, 0, 0];
      const whiteColor: [number, number, number] = [255, 255, 255];

      // Borda Externa Principal (A4 Landscape = 297mm x 210mm)
      doc.setDrawColor(...blackColor);
      doc.setLineWidth(0.8);
      doc.rect(8, 8, 281, 194);

      // 1. Cabeçalho Superior
      // Caixa Esquerda: COUNTRY
      doc.setFillColor(...orangeColor);
      doc.rect(9, 9, 30, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(...blackColor);
      doc.text('COUNTRY', 24, 14.5, { align: 'center' });

      doc.setFillColor(...darkBoxColor);
      doc.rect(39, 9, 60, 8, 'F');
      doc.setFont('helvetica', 'bolditalic');
      doc.setFontSize(8.5);
      doc.setTextColor(...orangeColor);
      doc.text((data.country || 'Mozambique').toUpperCase(), 69, 14.5, { align: 'center' });

      // Logótipo Centro (RENCO)
      if (logoBase64) {
        try {
          doc.addImage(logoBase64, 'PNG', 125, 9, 48, 12);
        } catch {
          doc.setFont('helvetica', 'black');
          doc.setFontSize(22);
          doc.setTextColor(...orangeColor);
          doc.text('RENCO', 149, 18, { align: 'center' });
        }
      } else {
        doc.setFont('helvetica', 'black');
        doc.setFontSize(22);
        doc.setTextColor(...orangeColor);
        doc.text('RENCO', 149, 18, { align: 'center' });
      }

      // Caixa Direita: COMPANY e PROJECT
      doc.setFillColor(...orangeColor);
      doc.rect(198, 9, 32, 5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...blackColor);
      doc.text('COMPANY', 214, 12.8, { align: 'center' });

      doc.setDrawColor(...blackColor);
      doc.rect(230, 9, 58, 5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(...blackColor);
      doc.text((data.company || 'RENCOTEK LDA-085').toUpperCase(), 259, 12.8, { align: 'center' });

      doc.setFillColor(...orangeColor);
      doc.rect(198, 14, 32, 5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...blackColor);
      doc.text('PROJECT', 214, 17.8, { align: 'center' });

      doc.rect(230, 14, 58, 5);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6);
      doc.setTextColor(...blackColor);
      const fullProjName = formatFullProjectCodeAndName(data.project).toUpperCase();
      const projText = doc.splitTextToSize(fullProjName, 56);
      doc.text(projText[0] || fullProjName, 232, 17.8);

      // Barra de Título Laranja
      doc.setFillColor(...orangeColor);
      doc.rect(9, 21, 279, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...blackColor);
      doc.text('REQUEST FOR PURCHASE (RDA)', 148.5, 25.2, { align: 'center' });

      // 2. Grids de Detalhes da Requisição
      // Caixa Esquerda (5 Linhas)
      const leftLabels = ['AREA/SITE', 'To:', 'RDA n° (put only number)', 'DATE', 'Required On Site DATE'];
      const leftValues = [
        data.areaSite || 'PB - Pemba',
        data.toRecipient || 'LUCA CASOLI',
        String(data.rdaNumber || '435'),
        data.date || '27/09/2026',
        data.requiredOnSiteDate || '29/09/2026',
      ];

      let ly = 29;
      for (let i = 0; i < 5; i++) {
        doc.setFillColor(...darkBoxColor);
        doc.rect(25, ly, 65, 4.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...orangeColor);
        doc.text(leftLabels[i], 57.5, ly + 3.2, { align: 'center' });

        doc.setDrawColor(...blackColor);
        doc.rect(90, ly, 26, 4.5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...blackColor);
        doc.text(leftValues[i], 103, ly + 3.2, { align: 'center' });

        ly += 4.5;
      }

      // Caixa Direita (9 Linhas)
      const rightLabels = [
        'REQUESTER',
        'S/N°:',
        'JDE COMMODITY TYPE',
        'JDE COMMODITY CODE',
        'INTEGRA ASSET N°',
        'MACHINE MANUFACTURER',
        'MACHINE MODEL',
        'YEAR OF COSTRUCTION',
        'SCOPE OF PURCHASE:',
      ];
      const rightValues = [
        data.requestor || 'ALESSANDRO RIU',
        data.serialNo || '',
        data.commodityType || '',
        data.commodityCode || '',
        data.assetNo || '',
        data.machineManufacturer || '',
        data.machineModel || '',
        data.yearOfConstruction || '',
        data.scopeOfPurchase || '',
      ];

      let ry = 29;
      for (let i = 0; i < 9; i++) {
        doc.setFillColor(...darkBoxColor);
        doc.rect(145, ry, 38, 4.2, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(...orangeColor);
        doc.text(rightLabels[i], 164, ry + 3, { align: 'center' });

        if (i === 0) {
          // REQUESTER em destaque laranja
          doc.setFillColor(...orangeColor);
          doc.rect(183, ry, 60, 4.2, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7.5);
          doc.setTextColor(...blackColor);
          doc.text(rightValues[i].toUpperCase(), 213, ry + 3.2, { align: 'center' });
        } else {
          doc.setDrawColor(...blackColor);
          doc.rect(183, ry, 60, 4.2);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(...blackColor);
          const trVal = doc.splitTextToSize(rightValues[i], 58);
          doc.text(trVal[0] || '', 213, ry + 3, { align: 'center' });
        }

        ry += 4.2;
      }

      // 3. Tabela de Materiais
      const tableBody = [];
      for (let i = 0; i < 10; i++) {
        const item = items[i];
        tableBody.push([
          String(i + 1),
          item ? item.description : '',
          item ? (item.partNumber || '') : '',
          item ? String(item.quantity) : '',
          item ? String(item.qtyToStock !== undefined ? item.qtyToStock : 0) : '0',
          item ? (item.unit || 'UN') : '',
          item ? (item.observations || '') : '',
        ]);
      }

      const autoTableFunc =
        typeof autoTable === 'function'
          ? autoTable
          : (doc as any)?.autoTable || (autoTable as any)?.default;

      if (autoTableFunc) {
        try {
          autoTableFunc(doc, {
            startY: 68,
            margin: { left: 9, right: 9 },
            head: [['ITEM', 'DESCRIPTION', 'MANUFACTURER PRODUCT CODE', 'QTY TO REQUISIT', 'QTY TO STOCK', 'Unit of Measure', 'NOTES']],
            body: tableBody,
            styles: {
              fontSize: 7,
              cellPadding: 2,
              textColor: [0, 0, 0],
              lineColor: [0, 0, 0],
              lineWidth: 0.3,
              fontStyle: 'bold',
            },
            headStyles: {
              fillColor: [255, 85, 0],
              textColor: [0, 0, 0],
              fontStyle: 'bold',
              halign: 'center',
              valign: 'middle',
            },
            columnStyles: {
              0: { halign: 'center', cellWidth: 16 },
              1: { cellWidth: 68 },
              2: { cellWidth: 28, halign: 'center' },
              3: { halign: 'center', cellWidth: 26 },
              4: { halign: 'center', cellWidth: 26, fillColor: [255, 255, 255] },
              5: { halign: 'center', cellWidth: 40 },
              6: { cellWidth: 'auto' },
            },
            theme: 'grid',
          });
        } catch (tableErr) {
          console.warn('Erro ao utilizar autoTable, utilizando desenho direto:', tableErr);
        }
      }

      // 4. Rodapé e Assinaturas
      const autoTableFinalY = (doc as any).lastAutoTable?.finalY || 160;
      const finalY = Math.max(autoTableFinalY + 2, 162);

      // Assinaturas (Bloco Esquerdo)
      doc.setDrawColor(...blackColor);
      doc.setLineWidth(0.4);
      doc.rect(9, finalY, 175, 30);

      doc.line(9, finalY + 10, 184, finalY + 10);
      doc.line(9, finalY + 20, 184, finalY + 20);

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(...blackColor);
      doc.text('REQUESTER (Name & Signature):', 11, finalY + 7);
      doc.text('PLANT & EQUIPMENT COORDINATOR (Name & Signature):', 11, finalY + 17);
      doc.text('PROCUREMENT COORDINATOR (Name & Signature):', 11, finalY + 27);

      // Note Box (Bloco Direito)
      doc.rect(184, finalY, 104, 30);
      doc.text('Note:', 186, finalY + 7);

      doc.save(pdfFileName);
    } catch (err: any) {
      console.error('Erro ao gerar ficheiro PDF:', err);
      window.print();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:p-0 print:bg-white print:static print:inset-auto print:block">
      {/* Estilos CSS dedicados exclusivamente para Impressão limpa idêntica ao modelo da imagem */}
      <style>{`
        @media print {
          @page {
            size: A4 landscape;
            margin: 5mm;
          }
          body * {
            visibility: hidden !important;
          }
          #form-to-print-document, #form-to-print-document * {
            visibility: visible !important;
          }
          #form-to-print-document {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            box-shadow: none !important;
            border: none !important;
            background: white !important;
            color: black !important;
          }
          .no-print {
            display: none !important;
          }
          .qty-stock-input {
            border: none !important;
            background: transparent !important;
            text-align: center !important;
            font-weight: bold !important;
            box-shadow: none !important;
            padding: 0 !important;
          }
        }
      `}</style>

      {/* Container Principal do Modal */}
      <div className="bg-white dark:bg-slate-900 w-full max-w-6xl rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 my-auto flex flex-col max-h-[95vh] overflow-hidden print:max-h-none print:border-none print:shadow-none print:rounded-none">
        
        {/* Barra de Ações do Topo (Oculta na Impressão) */}
        <div className="no-print p-4 sm:p-5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-600 flex items-center justify-center shrink-0 shadow-md">
              <Printer className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-white">
                  {t('b4b.formToPrintTitle')}</h3>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-orange-500/20 text-orange-300 border border-orange-400/30">
                  {formattedRdaRef}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                {t('b4b.exactRdaFormatPrefix')} <strong>QTY TO STOCK</strong> {t('b4b.andClickOn')} <strong>{t('b4b.downloadPdf')}</strong> ou <strong>{t('table.print')}</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
            <button
              type="button"
              onClick={handleDownloadExcel}
              disabled={isDownloadingExcel}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              title={t('b4b.downloadOfficialExcel')}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{isDownloadingExcel ? t('b4b.downloading') : t('b4b.downloadExcelXlsx')}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 shadow-sm cursor-pointer"
              title={t('b4b.downloadPdfExactLayout')}
            >
              <Download className="w-4 h-4" />
              <span>{t('b4b.downloadPdf')}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 shadow-sm cursor-pointer"
              title={t('b4b.openPrintDialog')}
            >
              <Printer className="w-4 h-4" />
              <span>{t('b4b.printTemplate')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition cursor-pointer"
              title={t('modals.closeWindow')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Corpo do Documento Imprimível (Réplica Exata da Imagem) */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 bg-slate-200 dark:bg-slate-950 print:bg-white print:p-0">
          <div
            id="form-to-print-document"
            ref={printRef}
            className="bg-white text-slate-900 mx-auto w-[280mm] p-4 shadow-xl border-2 border-slate-900 rounded-none space-y-2 print:shadow-none print:border-2 print:border-black print:p-2 print:m-0 print:w-full text-xs font-sans"
          >
            {/* 1. Cabeçalho Superior da Imagem (COUNTRY | RENCO LOGO | COMPANY & PROJECT) */}
            <div className="grid grid-cols-12 gap-1 items-stretch">
              {/* Box Esquerdo: COUNTRY */}
              <div className="col-span-4 flex border-2 border-slate-900 h-9">
                <div className="bg-[#FF5500] text-slate-950 font-black px-3 py-1 flex items-center justify-center text-[11px] uppercase tracking-wider border-r-2 border-slate-900 min-w-[90px]">
                  COUNTRY
                </div>
                <div className="bg-[#262626] text-[#FF5500] italic font-black px-3 py-1 flex-1 flex items-center justify-center text-xs tracking-wide">
                  {data.country || 'Mozambique'}
                </div>
              </div>

              {/* Logótipo Centro (RENCO) */}
              <div className="col-span-4 flex items-center justify-center py-0.5">
                <img
                  src="/renco_logo_official.png"
                  alt="RENCO"
                  className="h-10 w-auto object-contain"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>

              {/* Box Direito: COMPANY e PROJECT */}
              <div className="col-span-4 space-y-0.5">
                <div className="flex border border-slate-900 h-4.5">
                  <div className="bg-[#FF5500] text-slate-950 font-black px-2 py-0.5 flex items-center justify-center text-[10px] uppercase border-r border-slate-900 w-24">
                    COMPANY
                  </div>
                  <div className="bg-white text-slate-950 font-black px-2 py-0.5 flex-1 flex items-center text-[10px] uppercase truncate">
                    {data.company || 'RENCOTEK LDA-085'}
                  </div>
                </div>

                <div className="flex border border-slate-900 h-4.5">
                  <div className="bg-[#FF5500] text-slate-950 font-black px-2 py-0.5 flex items-center justify-center text-[10px] uppercase border-r border-slate-900 w-24">
                    PROJECT
                  </div>
                  <div className="bg-white text-slate-950 font-black px-2 py-0.5 flex-1 flex items-center text-[9.5px] uppercase truncate" title={formatFullProjectCodeAndName(data.project)}>
                    {formatFullProjectCodeAndName(data.project)}
                  </div>
                </div>
              </div>
            </div>

            {/* Barra de Título Laranja da Imagem */}
            <div className="bg-[#FF5500] text-slate-950 font-black text-center py-1 text-xs tracking-wider uppercase border-2 border-slate-900">
              REQUEST FOR PURCHASE (RDA)
            </div>

            {/* 2. Seção Intermédia com 2 Caixas de Detalhes (Idênticas à Imagem) */}
            <div className="grid grid-cols-12 gap-3 items-start">
              {/* Caixa Esquerda (5 Linhas) */}
              <div className="col-span-5 space-y-0.5 text-[10.5px]">
                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-48 text-center border-r border-slate-900">
                    AREA/SITE
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center border-r border-slate-900">
                    {data.areaSite || t('b4b.pbPemba')}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-48 text-center border-r border-slate-900">
                    To:
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center uppercase border-r border-slate-900">
                    {data.toRecipient || 'LUCA CASOLI'}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-48 text-center border-r border-slate-900">
                    RDA n° (put only number)
                  </div>
                  <div className="bg-white text-slate-950 font-black px-2 py-0.5 flex-1 text-center border-r border-slate-900">
                    {data.rdaNumber || '435'}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-48 text-center border-r border-slate-900">
                    DATE
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center border-r border-slate-900">
                    {data.date || '27/09/2026'}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-48 text-center border-r border-slate-900">
                    Required On Site DATE
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center border-r border-slate-900">
                    {data.requiredOnSiteDate || '29/09/2026'}
                  </div>
                </div>
              </div>

              {/* Caixa Direita (9 Linhas) */}
              <div className="col-span-7 space-y-0.5 text-[10px]">
                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    REQUESTER
                  </div>
                  <div className="bg-[#FF5500] text-slate-950 font-black px-2 py-0.5 flex-1 uppercase text-center flex items-center justify-center">
                    {data.requestor || 'ALESSANDRO RIU'}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    S/N°:
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center uppercase">
                    {data.serialNo || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    JDE COMMODITY TYPE
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center">
                    {data.commodityType || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    JDE COMMODITY CODE
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center truncate" title={data.commodityCode}>
                    {data.commodityCode || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    INTEGRA ASSET N°
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center uppercase">
                    {data.assetNo || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    MACHINE MANUFACTURER
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center uppercase">
                    {data.machineManufacturer || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    MACHINE MODEL
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center uppercase">
                    {data.machineModel || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    YEAR OF COSTRUCTION
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center uppercase">
                    {data.yearOfConstruction || ''}
                  </div>
                </div>

                <div className="flex border border-slate-900">
                  <div className="bg-[#262626] text-[#FF5500] font-black px-2 py-0.5 w-44 border-r border-slate-900 text-center flex items-center justify-center">
                    SCOPE OF PURCHASE:
                  </div>
                  <div className="bg-white text-slate-950 font-bold px-2 py-0.5 flex-1 text-center flex items-center justify-center">
                    {data.scopeOfPurchase || ''}
                  </div>
                </div>
              </div>
            </div>

            {/* 3. Tabela Principal de Materiais (Com Fundo Laranja no Cabeçalho e 10 Linhas) */}
            <div className="border-2 border-slate-900 overflow-hidden">
              <table className="w-full text-left text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[#FF5500] text-slate-950 font-black uppercase tracking-wider text-center border-b-2 border-slate-900">
                    <th className="py-1 px-1 border-r border-slate-900 w-12">ITEM</th>
                    <th className="py-1 px-2 border-r border-slate-900 min-w-[200px]">DESCRIPTION</th>
                    <th className="py-1 px-2 border-r border-slate-900 w-36">MANUFACTURER PRODUCT CODE</th>
                    <th className="py-1 px-1 border-r border-slate-900 w-28">QTY TO REQUISIT</th>
                    <th className="py-1 px-1 border-r border-slate-900 w-28">QTY TO STOCK</th>
                    <th className="py-1 px-2 border-r border-slate-900 w-36">Unit of Measure</th>
                    <th className="py-1 px-2">NOTES</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900 font-sans font-bold">
                  {Array.from({ length: 10 }).map((_, idx) => {
                    const it = items[idx];
                    return (
                      <tr key={idx} className="h-6 hover:bg-slate-50">
                        <td className="py-0.5 px-1 border-r border-slate-900 text-center text-slate-950">
                          {idx + 1}
                        </td>
                        <td className="py-0.5 px-2 border-r border-slate-900 text-slate-950">
                          {it?.description || ''}
                        </td>
                        <td className="py-0.5 px-2 border-r border-slate-900 text-center font-mono text-[10px] text-slate-950">
                          {it?.partNumber || ''}
                        </td>
                        <td className="py-0.5 px-1 border-r border-slate-900 text-center text-slate-950">
                          {it ? it.quantity : ''}
                        </td>
                        
                        {/* Campo editável para QTY TO STOCK */}
                        <td className="py-0 px-0 border-r border-slate-900 text-center">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={it?.qtyToStock !== undefined ? it.qtyToStock : 0}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              const newQty = isNaN(val) ? 0 : val;
                              handleUpdateQty(idx, newQty);
                            }}
                            className="qty-stock-input w-full h-full text-center font-black text-slate-950 bg-amber-50/50 focus:bg-white focus:outline-2 focus:outline-orange-500"
                            placeholder="0"
                          />
                        </td>

                        <td className="py-0.5 px-2 border-r border-slate-900 text-center text-slate-950">
                          {it ? (it.unit || 'UN') : ''}
                        </td>
                        <td className="py-0.5 px-2 text-slate-950 font-normal italic">
                          {it?.observations || ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* 4. Bloco Inferior de Assinaturas & Nota (Exato da Imagem) */}
            <div className="grid grid-cols-12 gap-0 border-2 border-slate-900">
              <div className="col-span-7 border-r-2 border-slate-900 divide-y-2 divide-slate-900">
                <div className="p-1 font-black text-[10.5px] uppercase text-slate-950 h-8 flex items-end">
                  REQUESTER (Name &amp; Signature):
                </div>
                <div className="p-1 font-black text-[10.5px] uppercase text-slate-950 h-8 flex items-end">
                  PLANT &amp; EQUIPMENT COORDINATOR (Name &amp; Signature):
                </div>
                <div className="p-1 font-black text-[10.5px] uppercase text-slate-950 h-8 flex items-end">
                  PROCUREMENT COORDINATOR (Name &amp; Signature):
                </div>
              </div>

              <div className="col-span-5 p-1 font-black text-[10.5px] text-slate-950">
                Note:
              </div>
            </div>
          </div>
        </div>

        {/* Rodapé do Modal */}
        <div className="no-print p-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-500">
            {t('b4b.exactRencoTemplateNote')}</div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold rounded-xl transition flex items-center gap-2 shadow-xs cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>{t('b4b.downloadPdf')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition cursor-pointer"
            >
              {t('common.close')}</button>
          </div>
        </div>

      </div>
    </div>
  );
};

