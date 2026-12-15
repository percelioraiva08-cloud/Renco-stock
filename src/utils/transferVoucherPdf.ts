import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StockTransferItemLine, StockTransferRecord } from '../types';
import { Language } from '../i18n/types';
import { getActiveLanguage } from '../i18n/formatters';

export interface TransferVoucherCopy {
  headerWarehousePrefix: string;
  transferNoteLabel: string;
  titleTransferTo: string;
  kpiParts: string;
  kpiUnits: string;
  kpiTotalValue: string;
  kpiDispatchDate: string;
  metaTransfer: string;
  metaFrom: string;
  metaTo: string;
  metaSentBy: string;
  metaReceivedBy: string;
  metaReasonGuide: string;
  colNum: string;
  colPartNumber: string;
  colDescription: string;
  colQty: string;
  colUm: string;
  colUnitCost: string;
  colTotal: string;
  colOriginRef: string;
  totalLabel: string;
  sigDeliver: string;
  sigReceive: string;
  traceabilityNote: string;
  footerBrand: string;
  footerGeneratedOn: string;
}

const VOUCHER_COPY: Record<Language, TransferVoucherCopy> = {
  pt: {
    headerWarehousePrefix: 'ARMAZÉM',
    transferNoteLabel: 'Nota de transferência',
    titleTransferTo: 'Transferência para',
    kpiParts: 'Peças',
    kpiUnits: 'Unidades',
    kpiTotalValue: 'Valor total',
    kpiDispatchDate: 'Data de envio',
    metaTransfer: 'Transferência:',
    metaFrom: 'De:',
    metaTo: 'Para:',
    metaSentBy: 'Envia:',
    metaReceivedBy: 'Recebe:',
    metaReasonGuide: 'Motivo / guia:',
    colNum: '#',
    colPartNumber: 'Part number',
    colDescription: 'Descrição',
    colQty: 'Qtd.',
    colUm: 'UM',
    colUnitCost: 'Custo unit. €',
    colTotal: 'Total €',
    colOriginRef: 'Origem (RDA · PO)',
    totalLabel: 'TOTAL',
    sigDeliver: 'Entrega (nome e assinatura)',
    sigReceive: 'Recebe (nome e assinatura)',
    traceabilityNote:
      'O responsável que recebe deve dar a entrada no seu armazém com estes códigos, quantidades e custos para manter a rastreabilidade. Custo valorizado com o método de custeio do armazém de origem (€).',
    footerBrand: 'RENCO FLOTAS',
    footerGeneratedOn: 'Gerado em',
  },
  es: {
    headerWarehousePrefix: 'ALMACÉN',
    transferNoteLabel: 'Nota de transferencia',
    titleTransferTo: 'Transferencia a',
    kpiParts: 'Repuestos',
    kpiUnits: 'Unidades',
    kpiTotalValue: 'Valor total',
    kpiDispatchDate: 'Fecha de envío',
    metaTransfer: 'Transferencia:',
    metaFrom: 'De:',
    metaTo: 'A:',
    metaSentBy: 'Envía:',
    metaReceivedBy: 'Recibe:',
    metaReasonGuide: 'Motivo / guía:',
    colNum: '#',
    colPartNumber: 'Part number',
    colDescription: 'Descripción',
    colQty: 'Cant.',
    colUm: 'UM',
    colUnitCost: 'Costo unit. €',
    colTotal: 'Total €',
    colOriginRef: 'Origen (RDA · PO)',
    totalLabel: 'TOTAL',
    sigDeliver: 'Entrega (nombre y firma)',
    sigReceive: 'Recibe (nombre y firma)',
    traceabilityNote:
      'El responsable que recibe debe dar la entrada en su almacén con estos códigos, cantidades y costos para mantener la trazabilidad. Costo valorado con el método de costeo del almacén de origen (€).',
    footerBrand: 'RENCO FLOTAS',
    footerGeneratedOn: 'Generado el',
  },
  en: {
    headerWarehousePrefix: 'WAREHOUSE',
    transferNoteLabel: 'Transfer note',
    titleTransferTo: 'Transfer to',
    kpiParts: 'Spare parts',
    kpiUnits: 'Units',
    kpiTotalValue: 'Total value',
    kpiDispatchDate: 'Dispatch date',
    metaTransfer: 'Transfer:',
    metaFrom: 'From:',
    metaTo: 'To:',
    metaSentBy: 'Sent by:',
    metaReceivedBy: 'Received by:',
    metaReasonGuide: 'Reason / waybill:',
    colNum: '#',
    colPartNumber: 'Part number',
    colDescription: 'Description',
    colQty: 'Qty',
    colUm: 'UM',
    colUnitCost: 'Unit cost €',
    colTotal: 'Total €',
    colOriginRef: 'Origin (RDA · PO)',
    totalLabel: 'TOTAL',
    sigDeliver: 'Delivered by (name & signature)',
    sigReceive: 'Received by (name & signature)',
    traceabilityNote:
      'The receiving supervisor must register the stock entry in their warehouse using these exact codes, quantities, and costs to preserve full traceability. Cost valued using the origin warehouse costing method (€).',
    footerBrand: 'RENCO FLOTAS',
    footerGeneratedOn: 'Generated on',
  },
  it: {
    headerWarehousePrefix: 'MAGAZZINO',
    transferNoteLabel: 'Nota di trasferimento',
    titleTransferTo: 'Trasferimento a',
    kpiParts: 'Ricambi',
    kpiUnits: 'Unità',
    kpiTotalValue: 'Valore totale',
    kpiDispatchDate: 'Data di invio',
    metaTransfer: 'Trasferimento:',
    metaFrom: 'Da:',
    metaTo: 'A:',
    metaSentBy: 'Invia:',
    metaReceivedBy: 'Riceve:',
    metaReasonGuide: 'Motivo / bolla:',
    colNum: '#',
    colPartNumber: 'Part number',
    colDescription: 'Descrizione',
    colQty: 'Qtà',
    colUm: 'UM',
    colUnitCost: 'Costo unit. €',
    colTotal: 'Totale €',
    colOriginRef: 'Origine (RDA · PO)',
    totalLabel: 'TOTALE',
    sigDeliver: 'Consegna (nome e firma)',
    sigReceive: 'Riceve (nome e firma)',
    traceabilityNote:
      'Il responsabile che riceve deve registrare il carico nel proprio magazzino con questi codici, quantità e costi per mantenere la tracciabilità. Costo valorizzato con il metodo di costo del magazzino di origine (€).',
    footerBrand: 'RENCO FLOTAS',
    footerGeneratedOn: 'Generato il',
  },
};

export function getTransferVoucherCopy(lang?: Language): TransferVoucherCopy {
  const active = lang || getActiveLanguage() || 'pt';
  return VOUCHER_COPY[active] || VOUCHER_COPY.pt;
}

export function formatWarehouseDisplayName(wh?: string): string {
  const key = String(wh || '').trim().toUpperCase();
  if (key === 'PEMBA') return 'Pemba';
  if (key === 'AFUNGI') return 'Afungi';
  if (key === 'MAPUTO') return 'Maputo';
  return wh || 'Pemba';
}

export function formatEuropeanAmount(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  const fixed = n.toFixed(2);
  const [intPart, decPart] = fixed.split('.');
  const withDots = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${withDots},${decPart}`;
}

export function formatTransferQty(val: number): string {
  const n = Number.isFinite(val) ? val : 0;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace('.', ',');
}

export interface NormalizedTransferVoucherData {
  id: string;
  sequenceText: string;
  date: string;
  originWarehouseName: string;
  originFullLabel: string;
  destinationWarehouseName: string;
  sentBy: string;
  receivedBy: string;
  reasonOrGuide: string;
  items: StockTransferItemLine[];
  partsCount: number;
  totalUnits: number;
  totalValueEur: number;
}

export function normalizeTransferForVoucher(
  transfer: StockTransferRecord,
  fallbackSequence?: number
): NormalizedTransferVoucherData {
  const seq = Number(transfer.sequenceNumber || fallbackSequence || 1);
  const sequenceText = String(Math.max(1, seq)).padStart(2, '0');
  const originWarehouseName = formatWarehouseDisplayName(transfer.originWarehouse);
  const destinationWarehouseName = formatWarehouseDisplayName(transfer.destinationWarehouse);
  const originFullLabel = transfer.originLabel?.trim() || originWarehouseName;

  const items: StockTransferItemLine[] =
    Array.isArray(transfer.items) && transfer.items.length > 0
      ? transfer.items.map((it) => {
          const qty = Number(it.quantity || 0);
          const unitCostEur = Number(it.unitCostEur || 0);
          const totalEur =
            typeof it.totalEur === 'number' && Number.isFinite(it.totalEur) && it.totalEur > 0
              ? it.totalEur
              : Number((qty * unitCostEur).toFixed(2));
          const originRef =
            (it.originRef || '').trim() ||
            [it.originRda, it.originPo].filter(Boolean).join(' · ');
          return {
            partNumber: String(it.partNumber || '').trim(),
            description: String(it.description || '').trim(),
            quantity: qty,
            unitM: String(it.unitM || '').trim(),
            unitCostEur,
            totalEur,
            originRda: it.originRda || '',
            originPo: it.originPo || '',
            originRef,
          };
        })
      : [
          {
            partNumber: String(transfer.partNumber || '').trim(),
            description: String(transfer.description || '').trim(),
            quantity: Number(transfer.quantity || 0),
            unitM: String(transfer.unitM || '').trim(),
            unitCostEur: Number(transfer.unitCostEur || 0),
            totalEur:
              typeof transfer.totalValueEur === 'number' && Number.isFinite(transfer.totalValueEur)
                ? transfer.totalValueEur
                : Number((Number(transfer.quantity || 0) * Number(transfer.unitCostEur || 0)).toFixed(2)),
            originRda: transfer.originRda || '',
            originPo: transfer.originPo || '',
            originRef: [transfer.originRda, transfer.originPo].filter(Boolean).join(' · '),
          },
        ];

  const totalUnits = items.reduce((acc, it) => acc + Number(it.quantity || 0), 0);
  const totalValueEur = Number(
    items.reduce((acc, it) => acc + Number(it.totalEur || 0), 0).toFixed(2)
  );

  return {
    id: transfer.id || 'TR-00000000-000000',
    sequenceText,
    date: transfer.date || '',
    originWarehouseName,
    originFullLabel,
    destinationWarehouseName,
    sentBy: String(transfer.requestedBy || '').trim() || '-',
    receivedBy: String(transfer.receivedBy || '').trim() || '-',
    reasonOrGuide: String(transfer.reasonOrGuide || transfer.notes || '').trim() || '-',
    items,
    partsCount: items.length,
    totalUnits,
    totalValueEur,
  };
}

/**
 * Desenha uma seta limpa vetorial (->) no jsPDF para evitar problemas de encoding com '→' na fonte Helvetica
 */
function drawTinyArrow(doc: any, x: number, yMid: number, color: [number, number, number]) {
  doc.setDrawColor(color[0], color[1], color[2]);
  doc.setLineWidth(0.3);
  doc.line(x, yMid, x + 3.2, yMid);
  doc.line(x + 2.2, yMid - 0.8, x + 3.2, yMid);
  doc.line(x + 2.2, yMid + 0.8, x + 3.2, yMid);
}

/**
 * Gera o documento jsPDF (A4 vertical) replicando fielmente o modelo oficial de Nota de Transferência RENCO.
 */
export function buildTransferVoucherPdfDoc(
  transfer: StockTransferRecord,
  options?: { language?: Language; fallbackSequence?: number }
): { doc: any; fileName: string; data: NormalizedTransferVoucherData } {
  const copy = getTransferVoucherCopy(options?.language);
  const data = normalizeTransferForVoucher(transfer, options?.fallbackSequence);

  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2; // 182mm

  const ORANGE: [number, number, number] = [224, 108, 31];
  const NAVY: [number, number, number] = [27, 73, 130];
  const SLATE_DARK: [number, number, number] = [30, 41, 59];
  const SLATE_MUTED: [number, number, number] = [100, 116, 139];
  const BORDER_LIGHT: [number, number, number] = [226, 232, 240];

  // 1. Cabeçalho superior pequeno: RENCO · ARMAZÉM <ORIGEM>  |  Nota de transferência · TR-...
  let y = 13;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...ORANGE);
  doc.text('RENCO', marginX, y);
  const rencoW = doc.getTextWidth('RENCO');

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...SLATE_MUTED);
  const headerOriginText = ` · ${copy.headerWarehousePrefix} ${data.originWarehouseName.toUpperCase()}`;
  doc.text(headerOriginText, marginX + rencoW, y);

  doc.setFontSize(7.5);
  doc.text(`${copy.transferNoteLabel} · ${data.id}`, pageWidth - marginX, y, { align: 'right' });

  // 2. Título Principal: "01 Transferência para Pemba"
  y = 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18.5);
  doc.setTextColor(...ORANGE);
  doc.text(data.sequenceText, marginX, y);
  const seqW = doc.getTextWidth(data.sequenceText);

  doc.setTextColor(...NAVY);
  doc.text(` ${copy.titleTransferTo} ${data.destinationWarehouseName}`, marginX + seqW, y);

  // Linha horizontal laranja de destaque
  y = 25.5;
  doc.setFillColor(...ORANGE);
  doc.rect(marginX, y, contentWidth, 0.8, 'F');

  // 3. Quatro cartões KPI arredondados com fundos pastel
  y = 30;
  const cardGap = 3.6;
  const cardW = (contentWidth - cardGap * 3) / 4;
  const cardH = 18.5;

  const kpiCards: Array<{
    bg: [number, number, number];
    fg: [number, number, number];
    value: string;
    label: string;
  }> = [
    {
      bg: [224, 236, 255],
      fg: [29, 78, 216],
      value: String(data.partsCount),
      label: copy.kpiParts,
    },
    {
      bg: [220, 252, 231],
      fg: [21, 128, 61],
      value: formatTransferQty(data.totalUnits),
      label: copy.kpiUnits,
    },
    {
      bg: [254, 226, 226],
      fg: [217, 45, 32],
      value: `€ ${formatEuropeanAmount(data.totalValueEur)}`,
      label: copy.kpiTotalValue,
    },
    {
      bg: [255, 237, 213],
      fg: [224, 108, 31],
      value: data.date || '-',
      label: copy.kpiDispatchDate,
    },
  ];

  kpiCards.forEach((card, idx) => {
    const cx = marginX + idx * (cardW + cardGap);
    doc.setFillColor(...card.bg);
    doc.roundedRect(cx, y, cardW, cardH, 3.2, 3.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...card.fg);
    doc.text(card.value, cx + cardW / 2, y + 8.8, { align: 'center' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...SLATE_MUTED);
    doc.text(card.label, cx + cardW / 2, y + 14.2, { align: 'center' });
  });

  // 4. Bloco de Metadados (3 linhas)
  y = 55;
  doc.setFontSize(8.5);

  const drawLabelValue = (
    startX: number,
    lineY: number,
    label: string,
    value: string
  ): number => {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...SLATE_DARK);
    doc.text(label, startX, lineY);
    const lw = doc.getTextWidth(label + ' ');

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(value, startX + lw, lineY);
    return startX + lw + doc.getTextWidth(value);
  };

  // Linha 1: Transferência: TR-... · De: Afungi -> Para: Pemba
  let cursorX = marginX;
  cursorX = drawLabelValue(cursorX, y, copy.metaTransfer, data.id);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...SLATE_MUTED);
  doc.text(' · ', cursorX, y);
  cursorX += doc.getTextWidth(' · ');

  cursorX = drawLabelValue(cursorX, y, copy.metaFrom, data.originFullLabel);
  cursorX += 2;
  drawTinyArrow(doc, cursorX, y - 1, SLATE_MUTED);
  cursorX += 5.2;
  drawLabelValue(cursorX, y, copy.metaTo, data.destinationWarehouseName);

  // Linha 2: Envia: ... · Recebe: ...
  y += 5;
  cursorX = marginX;
  cursorX = drawLabelValue(cursorX, y, copy.metaSentBy, data.sentBy);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...SLATE_MUTED);
  doc.text(' · ', cursorX, y);
  cursorX += doc.getTextWidth(' · ');
  drawLabelValue(cursorX, y, copy.metaReceivedBy, data.receivedBy);

  // Linha 3: Motivo / guia: ...
  y += 5;
  drawLabelValue(marginX, y, copy.metaReasonGuide, data.reasonOrGuide);

  // 5. Tabela de Artigos com Linha TOTAL em pêssego suave
  const tableRows: any[][] = data.items.map((item, idx) => [
    String(idx + 1),
    item.partNumber || '-',
    item.description || '-',
    formatTransferQty(item.quantity),
    item.unitM || '',
    formatEuropeanAmount(item.unitCostEur),
    formatEuropeanAmount(item.totalEur),
    item.originRef || '-',
  ]);

  // Linha TOTAL final (exatamente como no modelo)
  tableRows.push([
    '',
    '',
    copy.totalLabel,
    formatTransferQty(data.totalUnits),
    '',
    '',
    formatEuropeanAmount(data.totalValueEur),
    '',
  ]);

  const totalRowIdx = tableRows.length - 1;

  autoTable(doc, {
    startY: y + 5,
    margin: { left: marginX, right: marginX, bottom: 24 },
    head: [
      [
        copy.colNum,
        copy.colPartNumber,
        copy.colDescription,
        copy.colQty,
        copy.colUm,
        copy.colUnitCost,
        copy.colTotal,
        copy.colOriginRef,
      ],
    ],
    body: tableRows,
    theme: 'plain',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8,
      cellPadding: { top: 2.8, right: 2.2, bottom: 2.8, left: 2.2 },
    },
    bodyStyles: {
      fontSize: 8,
      textColor: SLATE_DARK,
      cellPadding: { top: 2.8, right: 2.2, bottom: 2.8, left: 2.2 },
      lineColor: BORDER_LIGHT,
      lineWidth: { bottom: 0.25 },
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'left', textColor: SLATE_MUTED },
      1: { cellWidth: 28, halign: 'left', fontStyle: 'bold' },
      2: { cellWidth: 46, halign: 'left' },
      3: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      4: { cellWidth: 12, halign: 'center' },
      5: { cellWidth: 22, halign: 'right' },
      6: { cellWidth: 20, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 32, halign: 'left', textColor: [71, 85, 105] },
    },
    didParseCell: (hookData: any) => {
      if (hookData.section === 'head') {
        if ([3, 5, 6].includes(hookData.column.index)) {
          hookData.cell.styles.halign = 'right';
        } else if (hookData.column.index === 4) {
          hookData.cell.styles.halign = 'center';
        }
      }
      if (hookData.section === 'body' && hookData.row.index === totalRowIdx) {
        hookData.cell.styles.fillColor = [255, 237, 213];
        hookData.cell.styles.textColor = NAVY;
        hookData.cell.styles.fontStyle = 'bold';
        hookData.cell.styles.lineWidth = { top: 0.25, bottom: 0.3 };
        hookData.cell.styles.lineColor = [253, 186, 116];
      }
    },
  });

  // 6. Bloco de Assinaturas (2 colunas lado a lado)
  const lastTableY = (doc as any).lastAutoTable?.finalY || y + 36;
  let sigY = lastTableY + 12;
  if (sigY > pageHeight - 44) {
    doc.addPage();
    sigY = 26;
  }

  const sigGap = 12;
  const sigColW = (contentWidth - sigGap) / 2;

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(marginX, sigY, marginX + sigColW, sigY);
  doc.line(marginX + sigColW + sigGap, sigY, pageWidth - marginX, sigY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...SLATE_MUTED);
  doc.text(`${copy.sigDeliver} · ${data.originWarehouseName}`, marginX, sigY + 4.2);
  doc.text(
    `${copy.sigReceive} · ${data.destinationWarehouseName}`,
    marginX + sigColW + sigGap,
    sigY + 4.2
  );

  // 7. Nota de Rastreabilidade e Método de Custeio (€)
  const noteY = sigY + 10.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(...SLATE_MUTED);
  const noteLines = doc.splitTextToSize(copy.traceabilityNote, contentWidth);
  doc.text(noteLines, marginX, noteY);

  // 8. Rodapé fixo em todas as páginas (linha laranja + RENCO FLOTAS · Origem -> Destino | Gerado em DD/MM/YYYY · Envia)
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footerLineY = pageHeight - 13.5;
    doc.setFillColor(...ORANGE);
    doc.rect(marginX, footerLineY, contentWidth, 0.55, 'F');

    const footerTextY = pageHeight - 9.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_MUTED);

    const leftPrefix = `${copy.footerBrand} · ${data.originWarehouseName} `;
    doc.text(leftPrefix, marginX, footerTextY);
    const leftW = doc.getTextWidth(leftPrefix);
    drawTinyArrow(doc, marginX + leftW, footerTextY - 0.85, SLATE_MUTED);
    doc.text(` ${data.destinationWarehouseName}`, marginX + leftW + 3.8, footerTextY);

    const pageSuffix = totalPages > 1 ? ` · ${p}/${totalPages}` : '';
    const rightFooter = `${copy.footerGeneratedOn} ${data.date} · ${data.sentBy}${pageSuffix}`;
    doc.text(rightFooter, pageWidth - marginX, footerTextY, { align: 'right' });
  }

  const safeId = data.id.replace(/[^A-Za-z0-9_-]/g, '_');
  const fileName = `Nota_Transferencia_${safeId}.pdf`;
  return { doc, fileName, data };
}

/**
 * Descarrega imediatamente o PDF oficial do Comprovativo de Transferência de Material
 */
export function exportTransferVoucherPdf(
  transfer: StockTransferRecord,
  options?: { language?: Language; fallbackSequence?: number }
): void {
  const { doc, fileName } = buildTransferVoucherPdfDoc(transfer, options);
  doc.save(fileName);
}

/**
 * Imprime diretamente o PDF oficial através de um iframe oculto (100% compatível com iFrames sem window.open)
 */
export function printTransferVoucherPdf(
  transfer: StockTransferRecord,
  options?: { language?: Language; fallbackSequence?: number }
): void {
  const { doc } = buildTransferVoucherPdfDoc(transfer, options);
  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = blobUrl;

  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      doc.save(`Nota_Transferencia_${transfer.id}.pdf`);
    }
    setTimeout(() => {
      try {
        document.body.removeChild(iframe);
        URL.revokeObjectURL(blobUrl);
      } catch {}
    }, 60000);
  };
}
