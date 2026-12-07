import { getActiveLocale } from '../i18n/formatters';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  EquipmentPartsFilters,
  EquipmentPartsReportResult,
  PART_CLASSIFICATIONS_META,
} from './equipmentPartsReport';

function formatDateFileStamp(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}${m}${d}_${hh}${mm}`;
}

export function formatEurStrict(value: number): string {
  return new Intl.NumberFormat(getActiveLocale(), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

export function formatNumberPt(value: number): string {
  return new Intl.NumberFormat(getActiveLocale(), {
    maximumFractionDigits: 2,
  }).format(value || 0);
}

export function describeActiveFilters(
  filters: EquipmentPartsFilters,
  activeWarehouseContext: string
): string[] {
  const parts: string[] = [];
  parts.push(`Contexto: ${activeWarehouseContext || 'ALL'}`);
  parts.push(`Categoria: ${filters.category === 'FILTERS' ? 'Filtros' : filters.category === 'ALL' ? 'Todas as peças' : filters.category}`);
  if (filters.warehouse !== 'ALL') parts.push(`Armazém: ${filters.warehouse}`);
  if (filters.project !== 'ALL') parts.push(`Projeto: ${filters.project}`);
  if (filters.equipmentType !== 'ALL') parts.push(`Tipo: ${filters.equipmentType}`);
  if (filters.equipmentExactQuery.trim()) parts.push(`Equipamento: ${filters.equipmentExactQuery.trim()}`);
  if (filters.partQuery.trim()) parts.push(`Peça/PN: ${filters.partQuery.trim()}`);
  if (filters.dateFrom || filters.dateTo) {
    parts.push(`Período: ${filters.dateFrom || 'Início'} até ${filters.dateTo || 'Hoje'}`);
  }
  if (filters.rdaStatus !== 'ALL') parts.push(`Estado RDA: ${filters.rdaStatus}`);
  if (filters.origin !== 'ALL') parts.push(`Origem: ${filters.origin}`);
  if (filters.classes.length > 0) parts.push(`Classes: ${filters.classes.join(', ')}`);
  parts.push(filters.exactOnly ? 'Associações: Só exatas' : 'Associações: Exatas + aproximadas');
  if (filters.includeCanceledRda) parts.push('Inclui RDAs canceladas');
  return parts;
}

/**
 * Exportação CSV (UTF-8 com BOM para Excel abrir acentos corretamente)
 */
export function exportRowsToCsv(
  filenameBase: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): void {
  const escapeCell = (val: string | number | boolean | null | undefined): string => {
    const str = val === null || val === undefined ? '' : String(val);
    if (/[";,\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((r) => r.map(escapeCell).join(';')),
  ];

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenameBase}_${formatDateFileStamp()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Exportação Excel multi-folha (uma folha por secção A–I, respeitando filtros e visibilidade EUR)
 */
export function exportEquipmentPartsExcel(
  report: EquipmentPartsReportResult,
  filters: EquipmentPartsFilters,
  canViewEur: boolean
): void {
  const wb = XLSX.utils.book_new();
  const s = report.summary;
  const activeFiltersList = describeActiveFilters(filters, String(report.activeWarehouseContext));

  // Folha 1: A) Resumo Executivo
  const summaryRows: Array<Record<string, string | number>> = [
    { Indicador: 'Relatório', Valor: 'RENCO — Peças e Filtros por Equipamento' },
    { Indicador: 'Gerado em', Valor: new Date(report.generatedAt).toLocaleString(getActiveLocale()) },
    { Indicador: 'Filtros Ativos', Valor: activeFiltersList.join(' | ') },
    { Indicador: '---', Valor: '---' },
    { Indicador: 'Equipamentos no Escopo', Valor: s.totalEquipmentsInScope },
    { Indicador: 'Equipamentos com RDA', Valor: s.equipmentsWithRda },
    { Indicador: 'Equipamentos sem RDA', Valor: s.equipmentsWithoutRda },
    { Indicador: 'Equipamentos sem RDA nem Saídas', Valor: s.equipmentsWithoutRdaOrSaida },
    { Indicador: 'Qtd Requisitada (RDAs)', Valor: s.totalQtyRequested },
    { Indicador: 'Qtd Recebida (RDAs)', Valor: s.totalQtyReceived },
    { Indicador: 'Qtd Pendente (RDAs)', Valor: s.totalQtyPending },
    { Indicador: 'Qtd Saída Total (Consumo)', Valor: s.totalQtyExited },
    { Indicador: 'Qtd Aplicada a Equipamentos', Valor: s.totalQtyExitedToEquip },
    { Indicador: 'Qtd Consumo Geral (Sem Equip.)', Valor: s.totalQtyGeneralConsumption },
    { Indicador: 'Desvios RDA → Saída (Registos)', Valor: s.totalDeviationsCount },
    { Indicador: 'Desvios RDA → Saída (Qtd)', Valor: s.totalDeviatedQty },
    { Indicador: 'Itens em Stock com Ligação', Valor: s.stockItemsWithEquipLink },
    { Indicador: 'Itens em Stock sem Ligação', Valor: s.stockItemsWithoutEquipLink },
    { Indicador: 'Qtd Total em Stock (Filtrado)', Valor: s.totalStockQty },
  ];
  if (canViewEur) {
    summaryRows.push({ Indicador: 'Valor Total em Stock (EUR — TOTAL PRICE EUR)', Valor: s.totalStockEur });
    summaryRows.push({ Indicador: 'Linhas de Stock sem TOTAL PRICE EUR', Valor: s.stockLinesWithoutEur });
  }
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'A_Resumo_Executivo');

  // Folha 2: B) Por Equipamento (inclui todos os equipamentos, com ou sem movimento, e Stock Atual dos PNs)
  const eqRows = report.byEquipment.map((r) => ({
    'Equipamento': r.label,
    'Fleet Nº': r.fleetNo || '—',
    'Asset Nº': r.assetNo || '—',
    'Matrícula': r.plateNo || '—',
    'Tipo': r.typeEquipment || '—',
    'Situação': r.situation || '—',
    'Tem Material em Stock':
      r.hasMaterialInStock || r.compatibleStockItems.length > 0 ? 'SIM' : 'NÃO',
    'Tem RDA Por Receber': r.hasPendingRda ? 'SIM' : 'NÃO',
    'RDAs Por Receber': r.pendingRdaCount,
    'Estado Movimento':
      r.rdaCount > 0 && r.qtyExitedSameEquip > 0
        ? 'RDA + Aplicado'
        : r.rdaCount > 0
        ? 'Só RDA'
        : r.qtyExitedSameEquip > 0 || r.qtyExitedOtherEquip > 0
        ? 'Só Aplicado'
        : r.hasMaterialInStock || r.compatibleStockItems.length > 0
        ? 'Só em Stock'
        : 'Sem Stock nem RDA',
    'Projeto': r.project || '—',
    'Armazém': r.warehouse,
    'Nº Peças (PNs)': r.distinctPartsCount,
    'Nº RDAs': r.rdaCount,
    'Qtd Pedida': r.qtyRequested,
    'Qtd Recebida': r.qtyReceived,
    'Qtd Por Receber': r.qtyPending,
    'Saída ESTE Equip.': r.qtyExitedSameEquip,
    'Saída OUTRO Equip.': r.qtyExitedOtherEquip,
    'Stock Atual (PNs)': r.totalMaterialsCurrentStockQty,
    'Saldo (Rec - Saída Este)': r.balance,
    'Associação Aproximada': r.hasApproximateMatch ? 'SIM' : 'NÃO',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(eqRows.length ? eqRows : [{ Mensagem: 'Sem registos para os filtros atuais' }]),
    'B_Por_Equipamento'
  );

  // Folha 3: C) Desvios RDA -> Saída
  const devRows = report.deviations.map((d) => ({
    'RDA Nº': d.rdaNo,
    'Data RDA': d.rdaDate,
    'Part Number': d.partNumber || '—',
    'Descrição': d.description,
    'Qtd Desviada': d.qty,
    'Equipamento Pedido (RDA)': d.requestedEquipmentLabel,
    'Equipamento Destino (Saída)': d.destinationEquipmentLabel,
    'Data Saída': d.saidaDate,
    'Armazém': d.warehouse,
    'Tipo Match RDA': d.matchType === 'APPROXIMATE' ? 'APROXIMADO' : 'EXATO',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(devRows.length ? devRows : [{ Mensagem: 'Nenhum desvio detetado' }]),
    'C_Desvios_RDA_Saida'
  );

  // Folha 4: D) Equipamentos sem RDA
  const noRdaRows = report.equipmentsWithoutRda.map((e) => ({
    'Equipamento': e.label,
    'Fleet Nº': e.fleetNo || '—',
    'Asset Nº': e.assetNo || '—',
    'Matrícula': e.plateNo || '—',
    'Tipo': e.typeEquipment || '—',
    'Marca / Modelo': e.brandModel || '—',
    'Projeto': e.project || '—',
    'Situação': e.situation,
    'Armazém': e.warehouse,
    'Sem RDA nem Saídas': e.noMovementAtAll ? 'SIM' : 'NÃO',
    'Nº Saídas': e.saidaCount,
    'Qtd Saídas': e.saidaQty,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(noRdaRows.length ? noRdaRows : [{ Mensagem: 'Todos os equipamentos têm RDA' }]),
    'D_Equipamentos_Sem_RDA'
  );

  // Folha 5: E) Por Peça (PN)
  const partRows = report.byPart.map((p) => {
    const base: Record<string, string | number> = {
      'Part Number': p.partNumber || '—',
      'Descrição': p.description,
      'Categoria': p.category,
      'Un.': p.unit,
      'Stock Atual': p.stockQty,
      'Armazéns / Localizações': p.stockByWarehouse
        .map((w) => `${w.warehouse}${w.location ? ` (${w.location})` : ''}: ${w.qty}`)
        .join(' | ') || 'Stock Zero',
      'Origem': p.origins.join(', '),
      'Classes A–G': p.classes.join(', ') || '—',
      'Qtd Pedida RDA': p.totalRequestedQty,
      'Qtd Recebida RDA': p.totalReceivedQty,
      'Qtd Aplicada Equip.': p.totalAppliedQty,
      'Consumo Geral': p.totalGeneralConsumptionQty,
      'Equipamentos Aplicados': p.appliedEquipments
        .map((e) => `${e.label} (${e.qty}; ${e.lastDate})`)
        .join(' | ') || '—',
      'Equipamentos RDA': p.rdaEquipments
        .map((e) => `${e.label} (Ped: ${e.qtyRequested})`)
        .join(' | ') || '—',
      'Compatibilidade Declarada': p.declaredCompatible.join(' | ') || '—',
    };
    if (canViewEur) {
      base['Valor Stock EUR'] = p.stockEur;
    }
    return base;
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(partRows.length ? partRows : [{ Mensagem: 'Sem peças para os filtros atuais' }]),
    'E_Por_Peca_PN'
  );

  // Folha 6: F) Do Stock para o Equipamento
  const steRows = report.stockToEquipment.map((r) => ({
    'Origem': r.originLabel,
    'Part Number': r.partNumber || '—',
    'Descrição': r.description,
    'Qtd Aplicada': r.qty,
    'Equipamento Destino': r.equipmentLabel,
    'Data': r.date,
    'Armazém': r.warehouse,
    'Ordem de Trabalho': r.workOrder || '—',
    'Requisitante': r.requestor || '—',
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(steRows.length ? steRows : [{ Mensagem: 'Sem aplicações de stock de inventário' }]),
    'F_Stock_para_Equip'
  );

  // Folha 7: G) Multi-Equipamento
  const multiRows = report.multiEquipmentParts.map((m) => {
    const base: Record<string, string | number> = {
      'Part Number': m.partNumber || '—',
      'Descrição': m.description,
      'Categoria': m.category,
      'Nº Equipamentos': m.equipmentCount,
      'Qtd Total Aplicada': m.totalAppliedQty,
      'Stock Atual': m.stockQty,
      'Equipamentos (Qtd)': m.equipments.map((e) => `${e.label}: ${e.qty}`).join(' | '),
    };
    if (canViewEur) {
      base['Valor Stock EUR'] = m.stockEur;
    }
    return base;
  });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(multiRows.length ? multiRows : [{ Mensagem: 'Sem peças multi-equipamento' }]),
    'G_Multi_Equipamento'
  );

  // Folha 8: H) Classificação A–G
  const classRows = report.classifications.map((c) => {
    const base: Record<string, string | number> = {
      'Classe': c.code,
      'Nome': c.shortLabel,
      'Definição': c.description,
      'Nº de PNs': c.pnCount,
      'Qtd em Stock': c.stockQty,
    };
    if (canViewEur) {
      base['Valor Stock EUR'] = c.stockEur;
    }
    return base;
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(classRows), 'H_Classificacao_A_G');

  // Folha 9: I) Qualidade dos Dados
  const dqRows = report.dataQuality.issues.map((q) => ({
    'Categoria': q.category,
    'Fonte': q.source,
    'Referência': q.reference,
    'Data': q.date,
    'Part Number': q.partNumber || '—',
    'Descrição': q.description,
    'Valor Encontrado': q.rawValue,
    'Detalhe': q.detail,
    'Armazém': q.warehouse,
  }));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dqRows.length ? dqRows : [{ Mensagem: 'Sem alertas de qualidade dos dados' }]),
    'I_Qualidade_Dados'
  );

  XLSX.writeFile(wb, `RENCO_Pecas_Equipamentos_${formatDateFileStamp()}.xlsx`);
}

/**
 * Exportação PDF Executivo A4 (Resumo Executivo + Classificação A–G + Top 10 Equipamentos + Top 10 Desvios)
 */
export function exportEquipmentPartsExecutivePdf(
  report: EquipmentPartsReportResult,
  filters: EquipmentPartsFilters,
  canViewEur: boolean
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const s = report.summary;

  // Cabeçalho executivo
  doc.setFillColor(15, 23, 42); // Slate 900
  doc.rect(0, 0, pageWidth, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('RENCO — RELATÓRIO DE PEÇAS E FILTROS POR EQUIPAMENTO', 14, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Resumo Executivo | Gerado em ${new Date(report.generatedAt).toLocaleString(getActiveLocale())} | Contexto: ${String(
      report.activeWarehouseContext || 'ALL'
    )}`,
    14,
    19
  );
  const filterSummary = describeActiveFilters(filters, String(report.activeWarehouseContext)).join(' • ');
  doc.setFontSize(7.5);
  doc.text(doc.splitTextToSize(`Filtros: ${filterSummary}`, pageWidth - 28).slice(0, 2), 14, 24);

  // Secção 1: KPIs
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('1. Indicadores Principais', 14, 36);

  const kpiRows: Array<[string, string, string, string]> = [
    [
      'Equipamentos com RDA',
      formatNumberPt(s.equipmentsWithRda),
      'Equipamentos sem RDA',
      `${formatNumberPt(s.equipmentsWithoutRda)} (${formatNumberPt(s.equipmentsWithoutRdaOrSaida)} s/ mov.)`,
    ],
    [
      'Qtd Requisitada (RDA)',
      formatNumberPt(s.totalQtyRequested),
      'Qtd Recebida / Pendente',
      `${formatNumberPt(s.totalQtyReceived)} / ${formatNumberPt(s.totalQtyPending)}`,
    ],
    [
      'Qtd Aplicada a Equip.',
      formatNumberPt(s.totalQtyExitedToEquip),
      'Consumo Geral (s/ equip.)',
      formatNumberPt(s.totalQtyGeneralConsumption),
    ],
    [
      'Desvios RDA → Saída',
      `${formatNumberPt(s.totalDeviationsCount)} (${formatNumberPt(s.totalDeviatedQty)} un)`,
      'Itens Stock c/ vs s/ Ligação',
      `${formatNumberPt(s.stockItemsWithEquipLink)} / ${formatNumberPt(s.stockItemsWithoutEquipLink)}`,
    ],
  ];
  if (canViewEur) {
    kpiRows.push([
      'Valor Stock Filtrado (EUR)',
      formatEurStrict(s.totalStockEur),
      'Linhas Stock s/ EUR',
      formatNumberPt(s.stockLinesWithoutEur),
    ]);
  }

  autoTable(doc, {
    startY: 39,
    head: [['Indicador', 'Valor', 'Indicador', 'Valor']],
    body: kpiRows,
    theme: 'grid',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    columnStyles: {
      0: { fontStyle: 'bold', cellWidth: 46 },
      1: { halign: 'right', cellWidth: 42 },
      2: { fontStyle: 'bold', cellWidth: 48 },
      3: { halign: 'right', cellWidth: 46 },
    },
    margin: { left: 14, right: 14 },
  });

  // Secção 2: Classificações A–G
  let nextY = ((doc as any).lastAutoTable?.finalY || 80) + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('2. Classificação das Peças (A–G)', 14, nextY);

  const classHead = canViewEur
    ? [['Classe', 'Designação', 'Nº PNs', 'Qtd Stock', 'Valor Stock (EUR)']]
    : [['Classe', 'Designação', 'Nº PNs', 'Qtd Stock']];

  const classBody = report.classifications.map((c) => {
    const base = [
      c.code,
      `${c.shortLabel} — ${PART_CLASSIFICATIONS_META[c.code].description}`,
      formatNumberPt(c.pnCount),
      formatNumberPt(c.stockQty),
    ];
    if (canViewEur) base.push(formatEurStrict(c.stockEur));
    return base;
  });

  autoTable(doc, {
    startY: nextY + 3,
    head: classHead,
    body: classBody,
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    columnStyles: canViewEur
      ? { 0: { fontStyle: 'bold', cellWidth: 14 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } }
      : { 0: { fontStyle: 'bold', cellWidth: 14 }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    margin: { left: 14, right: 14 },
  });

  // Secção 3: Top 10 Equipamentos
  nextY = ((doc as any).lastAutoTable?.finalY || 140) + 8;
  if (nextY > 230) {
    doc.addPage();
    nextY = 18;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('3. Top 10 Equipamentos (RDAs vs Saídas)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Equipamento', 'Projeto', 'RDAs', 'Pedida', 'Receb.', 'Saída Este', 'Desvio', 'Saldo']],
    body: report.byEquipment
      .filter((r) => r.hasMovement)
      .slice(0, 10)
      .map((r) => [
      r.label,
      r.project || '—',
      formatNumberPt(r.rdaCount),
      formatNumberPt(r.qtyRequested),
      formatNumberPt(r.qtyReceived),
      formatNumberPt(r.qtyExitedSameEquip),
      formatNumberPt(r.qtyExitedOtherEquip),
      formatNumberPt(r.balance),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 7.5 },
    bodyStyles: { fontSize: 7.5 },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  // Secção 4: Principais Desvios RDA -> Saída
  if (report.deviations.length > 0) {
    nextY = ((doc as any).lastAutoTable?.finalY || 210) + 8;
    if (nextY > 235) {
      doc.addPage();
      nextY = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(`4. Desvios RDA → Saída (Top ${Math.min(10, report.deviations.length)} de ${report.deviations.length})`, 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['RDA', 'PN', 'Qtd', 'Pedido para', 'Saiu para', 'Data Saída']],
      body: report.deviations.slice(0, 10).map((d) => [
        d.rdaNo,
        d.partNumber || d.description.slice(0, 18),
        formatNumberPt(d.qty),
        d.requestedEquipmentLabel,
        d.destinationEquipmentLabel,
        d.saidaDate,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [180, 83, 9], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5 },
      columnStyles: { 2: { halign: 'right' } },
      margin: { left: 14, right: 14 },
    });
  }

  // Rodapé de paginação
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `RENCO Spare Parts Management • Qualidade dos Dados: ${report.dataQuality.totalIssues} alerta(s)`,
      14,
      doc.internal.pageSize.getHeight() - 8
    );
    doc.text(
      `Página ${i} de ${pageCount}`,
      pageWidth - 14,
      doc.internal.pageSize.getHeight() - 8,
      { align: 'right' }
    );
  }

  doc.save(`RENCO_Resumo_Pecas_Equipamentos_${formatDateFileStamp()}.pdf`);
}
