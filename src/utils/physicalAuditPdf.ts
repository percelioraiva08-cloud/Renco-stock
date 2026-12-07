import { getActiveLocale } from '../i18n/formatters';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StockItem } from '../types';

export interface AuditPdfItem {
  item: StockItem;
  physicalStock?: number | null;
  difference?: number | null;
  notes?: string;
}

export interface PhysicalAuditPdfOptions {
  items: AuditPdfItem[];
  cycleNumber: number;
  batchNumber: number;
  totalCycleItems: number;
  alreadyAuditedCount: number;
  auditorName?: string;
  warehouseManager?: string;
  sourceSheet?: string;
}

/**
 * Formata número com separador de milhares em português
 */
function formatNumber(num: number): string {
  return new Intl.NumberFormat(getActiveLocale()).format(num);
}

/**
 * Gera e descarrega o documento PDF oficial de Auditoria e Contagem Física Cíclica (30 Artigos)
 */
export function exportPhysicalAuditToPdf({
  items,
  cycleNumber,
  batchNumber,
  totalCycleItems,
  alreadyAuditedCount,
  auditorName = 'Percélio Raiva',
  warehouseManager = 'Percélio Raiva (Warehouse Manager)',
}: PhysicalAuditPdfOptions): void {
  if (!items || items.length === 0) {
    throw new Error('Nenhum artigo disponível no lote de auditoria para impressão.');
  }

  // A4 em orientação Paisagem (Landscape) para caber todas as informações com leitura clara
  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const now = new Date();

  const dateFormatted = now.toLocaleDateString(getActiveLocale(), {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const timeFormatted = now.toLocaleTimeString(getActiveLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Barra de topo da Empresa (Slate 900)
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 24, 'F');

  // Faixa de destaque Laranja RENCO
  doc.setFillColor(234, 88, 12); // orange-600
  doc.rect(0, 24, pageWidth, 2, 'F');

  // Título e Subtítulo da Empresa no Topo
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(255, 255, 255);
  doc.text('RENCO PEMBA — ARMAZÉM GERAL | PROJETO 8900', 14, 9);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240); // slate-200
  doc.text('FOLHA OFICIAL DE CONTAGEM E AUDITORIA FÍSICA CÍCLICA DE STOCK', 14, 15);
  doc.text('Confronto de Saldo no Sistema vs. Verificação Física no Armazém', 14, 20);

  // Metadados do Canto Superior Direito
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`Data/Hora: ${dateFormatted} às ${timeFormatted}`, pageWidth - 14, 9, { align: 'right' });
  doc.text(`Responsável: ${warehouseManager}`, pageWidth - 14, 15, { align: 'right' });
  doc.text(`Auditor/Conferente: ${auditorName}`, pageWidth - 14, 20, { align: 'right' });

  // 2. Caixa de Informações do Ciclo e Amostragem (Linha 28 a 40 mm)
  doc.setFillColor(241, 245, 249); // slate-100
  doc.setDrawColor(203, 213, 225); // slate-300
  doc.setLineWidth(0.3);
  doc.roundedRect(14, 28, pageWidth - 28, 14, 2, 2, 'FD');

  const progressPercent = totalCycleItems > 0 ? Math.round((alreadyAuditedCount / totalCycleItems) * 100) : 0;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42); // slate-900

  // Informação do Ciclo
  doc.text(`CICLO DE AUDITORIA: Nº ${cycleNumber}`, 18, 34);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Lote Atual: #${batchNumber} (${items.length} Artigos Selecionados Aleatoriamente)`, 18, 39);

  // Progresso do Ciclo
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Progresso do Ciclo: ${alreadyAuditedCount} de ${totalCycleItems} artigos auditados (${progressPercent}%)`,
    pageWidth / 2 - 20,
    34
  );
  doc.setFont('helvetica', 'normal');
  const remaining = Math.max(0, totalCycleItems - alreadyAuditedCount);
  doc.text(
    remaining === 0
      ? 'Status: LOTE FINAL DO CICLO — Inventário 100% coberto!'
      : `Restam ${remaining} artigos diferentes para completar o ciclo`,
    pageWidth / 2 - 20,
    39
  );

  // Instrução rápida para o conferente
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(180, 83, 9); // amber-700
  doc.text('INSTRUÇÃO DE CAMPO:', pageWidth - 18, 34, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Preencher a coluna "STOCK FÍSICO" e "DIFERENÇA" à caneta', pageWidth - 18, 39, { align: 'right' });

  // 3. Montar Linhas da Tabela
  const tableData = items.map((auditEntry, index) => {
    const item = auditEntry.item;
    const desc = String(
      item['DESCRIPTION / SHORT TEXT'] ||
      item['DESCRIPTION'] ||
      item['DESCRICAO'] ||
      '--'
    ).trim();

    const pn = String(item['N.S / PART NUMBER'] || '--').trim();
    const brand = String(item['BRAND'] || '--').trim();
    const category = String(item['CATEGORIA'] || 'GERAL').trim().toUpperCase();
    const location = String(item['LOCATION'] || 'PEMBA').trim();
    const unM = String(item['UN. M'] || 'UN').trim().toUpperCase();
    const sysStock = Number(item.STOCK) || 0;

    // Se já foi preenchido no sistema digitalmente, exibe; caso contrário fica em branco com espaço
    const physStockText =
      auditEntry.physicalStock !== undefined && auditEntry.physicalStock !== null
        ? String(auditEntry.physicalStock)
        : '';

    const diffText =
      auditEntry.difference !== undefined && auditEntry.difference !== null
        ? `${auditEntry.difference > 0 ? '+' : ''}${auditEntry.difference}`
        : '';

    const obsText = auditEntry.notes || '';

    return [
      String(index + 1),
      desc,
      pn,
      brand,
      category,
      location,
      unM,
      `${formatNumber(sysStock)}`, // DESTACADO
      physStockText, // EM BRANCO PARA PREENCHIMENTO FÍSICO
      diffText, // DIFERENÇA EM BRANCO
      obsText, // OBSERVAÇÕES EM BRANCO
    ];
  });

  const autoTableFunc = typeof autoTable === 'function'
    ? autoTable
    : (autoTable as any)?.autoTable || (autoTable as any)?.default;

  if (autoTableFunc) {
    autoTableFunc(doc, {
    startY: 44,
    head: [[
      '#',
      'DESCRIÇÃO DO MATERIAL',
      'PART NUMBER',
      'MARCA',
      'CATEGORIA',
      'LOCALIZAÇÃO',
      'UN',
      'STOCK SISTEMA\n(REGISTO)',
      'STOCK FÍSICO\n(CONTAGEM)',
      'DIFERENÇA\n(+ / -)',
      'OBSERVAÇÕES / ESTADO',
    ]],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 41, 59], // slate-800
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.5,
      halign: 'center',
      valign: 'middle',
      cellPadding: 2,
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225], // slate-300
      lineWidth: 0.25,
      overflow: 'linebreak',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center', fontStyle: 'bold' }, // #
      1: { cellWidth: 62, fontStyle: 'bold' }, // Descrição
      2: { cellWidth: 32, font: 'courier' }, // Part Number
      3: { cellWidth: 22 }, // Marca
      4: { cellWidth: 26 }, // Categoria
      5: { cellWidth: 22, halign: 'center', fontStyle: 'bold' }, // Localização
      6: { cellWidth: 10, halign: 'center' }, // UN. M
      // 7: STOCK SISTEMA — DESTACADO COM REALCE EM CINZA ESCURO / AZULADO E TEXTO EM NEGRITO
      7: {
        cellWidth: 24,
        halign: 'center',
        fontStyle: 'bold',
        fillColor: [238, 242, 255], // indigo-50 suave
        textColor: [30, 58, 138], // blue-900 destacado
      },
      // 8: STOCK FÍSICO — EM BRANCO PARA ESCREVER
      8: {
        cellWidth: 24,
        halign: 'center',
        fontStyle: 'bold',
        fillColor: [255, 255, 255], // Puro branco para escrita à caneta
      },
      // 9: DIFERENÇA (+/-) — EM BRANCO
      9: {
        cellWidth: 18,
        halign: 'center',
        fontStyle: 'bold',
        fillColor: [255, 255, 255],
      },
      // 10: OBSERVAÇÕES — ESPAÇO PARA ANOTAÇÃO
      10: {
        cellWidth: 21,
        halign: 'left',
        fontSize: 6.8,
        fillColor: [255, 255, 255],
      },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252], // slate-50
    },
    didDrawPage: (data) => {
      const pageNumber = (doc as any).internal.getCurrentPageInfo().pageNumber;
      const totalPages = (doc as any).internal.getNumberOfPages();

      // Bloco de Assinaturas na última página
      if (pageNumber === totalPages) {
        const signY = pageHeight - 25;

        doc.setDrawColor(148, 163, 184); // slate-400
        doc.setLineWidth(0.4);

        // Assinatura Conferente / Auditor
        doc.line(20, signY, 120, signY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(30, 41, 59);
        doc.text('CONFERENTE / AUDITOR FÍSICO DE STOCK', 70, signY + 3.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text(`Nome: ${auditorName}  |  Data: ____/____/2026`, 70, signY + 7, { align: 'center' });

        // Assinatura Gestor de Armazém
        doc.line(pageWidth - 120, signY, pageWidth - 20, signY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(30, 41, 59);
        doc.text('VISTO DO GESTOR DE ARMAZÉM (WAREHOUSE MANAGER)', pageWidth - 70, signY + 3.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text('Percélio Raiva  |  Data: ____/____/2026', pageWidth - 70, signY + 7, { align: 'center' });
      }

      // Rodapé oficial em todas as páginas
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184); // slate-400

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(14, pageHeight - 9, pageWidth - 14, pageHeight - 9);

      doc.text(
        'RENCO S.p.A. — Gestão Integrada de Logística e Armazém Pemba | Folha de Confronto Físico vs. Sistema',
        14,
        pageHeight - 5.5
      );

      doc.text(
        `Ciclo ${cycleNumber} - Lote #${batchNumber} | Página ${pageNumber} de ${totalPages}`,
        pageWidth - 14,
        pageHeight - 5.5,
        { align: 'right' }
      );
    },
    margin: { top: 44, bottom: 28, left: 14, right: 14 },
  });
  }

  // Salvar documento com nome representativo
  const dateSlug = now.toISOString().slice(0, 10);
  const fileName = `RENCO_Auditoria_Ciclo${cycleNumber}_Lote${batchNumber}_${dateSlug}.pdf`;
  doc.save(fileName);
}
