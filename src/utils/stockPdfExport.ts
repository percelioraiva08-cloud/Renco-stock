import { getActiveLocale } from '../i18n/formatters';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { StockItem } from '../types';

export interface ExportPdfOptions {
  items: StockItem[];
  userName?: string;
  reportTitle?: string;
  sourceSheet?: string;
}

/**
 * Formata número com separador de milhares
 */
function formatNumber(num: number): string {
  return new Intl.NumberFormat(getActiveLocale()).format(num);
}

/**
 * Gera e transfere documento PDF profissional com os artigos selecionados de stock
 */
export function exportSelectedStocksToPdf({
  items,
  userName = 'Storekeeper',
  reportTitle = 'RELATÓRIO DE ARTIGOS DE STOCK SELECIONADOS',
  sourceSheet = 'Folha STOCKS',
}: ExportPdfOptions): void {
  if (!items || items.length === 0) {
    throw new Error('Nenhum artigo selecionado para exportação.');
  }

  // Cria documento A4 em modo paisagem (Landscape) para melhor leitura de tabelas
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

  // Cabeçalho da Empresa
  // Faixa decorativa superior
  doc.setFillColor(30, 41, 59); // slate-800
  doc.rect(0, 0, pageWidth, 22, 'F');

  // Barra de realce laranja RENCO
  doc.setFillColor(234, 88, 12); // orange-600
  doc.rect(0, 22, pageWidth, 1.8, 'F');

  // Nome da Empresa e Armazém
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text('RENCO PEMBA — ARMAZÉM GERAL | PROJETO 8900', 14, 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225); // slate-300
  doc.text('SISTEMA INTEGRADO DE GESTÃO DE STOCK E LOGÍSTICA', 14, 16);

  // Tratar e formatar nome do emissor / utilizador:
  // Garante que nunca duplica (Warehouse Manager) nem (Storekeeper)
  let baseName = (userName || 'Percélio Raiva').trim();
  baseName = baseName
    .replace(/\s*\(\s*warehouse\s+manager\s*\)/gi, '')
    .replace(/\s*-\s*warehouse\s+manager/gi, '')
    .replace(/\s*warehouse\s+manager/gi, '')
    .replace(/\s*\(\s*administrador\s*\)/gi, '')
    .replace(/\s*-\s*administrador/gi, '')
    .replace(/\s*administrador/gi, '')
    .replace(/\s*\(\s*admin\s*\)/gi, '')
    .replace(/\s*-\s*admin/gi, '')
    .replace(/\s*\(\s*storekeeper\s*\)/gi, '')
    .replace(/\s*-\s*storekeeper/gi, '')
    .replace(/\s*storekeeper/gi, '')
    .replace(/\s*\(\s*operador\s*\)/gi, '')
    .replace(/\s*-\s*operador/gi, '')
    .replace(/\s*operador/gi, '')
    .trim();

  let formattedUserName = 'Percélio Raiva (Warehouse Manager)';
  if (baseName && !/perc[eé]lio\s+raiva/i.test(baseName)) {
    formattedUserName = `${baseName} (Storekeeper)`;
  }

  // Data e hora de emissão no canto direito do cabeçalho
  doc.setFontSize(8.5);
  doc.text(`Emissão: ${dateFormatted} às ${timeFormatted}`, pageWidth - 14, 10, { align: 'right' });
  doc.text(`Responsável: ${formattedUserName}`, pageWidth - 14, 16, { align: 'right' });

  // Bloco de Informação do Relatório
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text(reportTitle, 14, 31);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105); // slate-600
  doc.text(
    `Total de Artigos Selecionados: ${items.length} itens`,
    14,
    37
  );

  // Calcular totais
  let totalSaldoFisico = 0;
  items.forEach((it) => {
    totalSaldoFisico += Number(it.STOCK) || 0;
  });

  // Montar linhas da tabela autoTable
  // Colunas requeridas pelo utilizador:
  // 1. Descrição
  // 2. Part Number
  // 3. Marca
  // 4. Categoria
  // 5. Localização
  // 6. Saldo Físico
  const tableData = items.map((item, index) => {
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
    const stockQty = Number(item.STOCK) || 0;
    const unM = String(item['UN. M'] || 'UN').trim().toUpperCase();
    const status = String(item['STATUS'] || (item as any)['STOCK STATUS'] || (stockQty <= 0 ? 'STOCK ZERO' : 'NORMAL')).trim();

    return [
      String(index + 1),
      desc,
      pn,
      brand,
      category,
      location,
      `${formatNumber(stockQty)} ${unM}`,
      status,
    ];
  });

  const autoTableFunc = typeof autoTable === 'function'
    ? autoTable
    : (autoTable as any)?.autoTable || (autoTable as any)?.default;

  if (autoTableFunc) {
    autoTableFunc(doc, {
    startY: 42,
    head: [[
      '#',
      'DESCRIÇÃO DO MATERIAL',
      'PART NUMBER (P/N)',
      'MARCA',
      'CATEGORIA',
      'LOCALIZAÇÃO',
      'SALDO FÍSICO',
      'STATUS',
    ]],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 41, 59], // slate-800
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
      halign: 'left',
      valign: 'middle',
      cellPadding: 2.5,
    },
    styles: {
      fontSize: 8,
      cellPadding: 2,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240], // slate-200
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' }, // #
      1: { cellWidth: 80, fontStyle: 'bold' }, // Descrição
      2: { cellWidth: 42, font: 'courier' }, // Part Number
      3: { cellWidth: 32 }, // Marca
      4: { cellWidth: 38 }, // Categoria
      5: { cellWidth: 26 }, // Localização
      6: { cellWidth: 25, halign: 'right', fontStyle: 'bold' }, // Saldo Físico
      7: { cellWidth: 22, halign: 'center' }, // Status
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252], // slate-50
    },
    didDrawPage: (data) => {
      // Rodapé em todas as páginas
      const pageNumber = (doc as any).internal.getCurrentPageInfo().pageNumber;
      const totalPages = (doc as any).internal.getNumberOfPages();

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184); // slate-400

      // Linha separadora
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(14, pageHeight - 10, pageWidth - 14, pageHeight - 10);

      // Texto de confidencialidade e identificação à esquerda
      doc.text(
        'RENCO S.p.A. — Gestão de Inventário e Movimentações Pemba | Documento Oficial de Consulta',
        14,
        pageHeight - 6
      );

      // Número de página à direita
      doc.text(`Página ${pageNumber} de ${totalPages}`, pageWidth - 14, pageHeight - 6, {
        align: 'right',
      });
    },
    margin: { top: 42, bottom: 14, left: 14, right: 14 },
  });
  }

  // Guardar/Descarregar o ficheiro PDF gerado
  const dateSlug = now.toISOString().slice(0, 10);
  const timeSlug = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const fileName = `RENCO_Stock_Selecionado_${dateSlug}_${timeSlug}.pdf`;
  doc.save(fileName);
}
