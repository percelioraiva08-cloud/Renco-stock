import { getActiveLocale } from '../i18n/formatters';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Gera e transfere o documento PDF oficial do Manual do Utilizador da Aplicação RENCO ARMAZÉM
 */
export function generateUserManualPdf(): void {
  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 210mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 297mm
  const now = new Date();
  const dateStr = now.toLocaleDateString(getActiveLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' });

  // Utilitário para adicionar marca d'água / rodapé padrão em cada página
  const applyHeaderFooter = (pageNum: number, totalPages: number, titleStr: string) => {
    // Cabeçalho superior (exceto na capa)
    if (pageNum > 1) {
      doc.setFillColor(15, 23, 42); // slate-900
      doc.rect(0, 0, pageWidth, 16, 'F');
      
      doc.setFillColor(234, 88, 12); // orange-600 (RENCO)
      doc.rect(0, 16, pageWidth, 1.2, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      doc.text('RENCO ARMAZÉM — MANUAL DO UTILIZADOR', 12, 11);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(203, 213, 225);
      doc.text(titleStr, pageWidth - 12, 11, { align: 'right' });
    }

    // Rodapé inferior
    doc.setFillColor(241, 245, 249); // slate-100
    doc.rect(0, pageHeight - 12, pageWidth, 12, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(0, pageHeight - 12, pageWidth, pageHeight - 12);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(`RENCO Moçambique Industrial • Gestão de Armazém & Logística • Emissão: ${dateStr}`, 12, pageHeight - 5);

    doc.setFont('helvetica', 'bold');
    doc.text(`Página ${pageNum} de ${totalPages}`, pageWidth - 12, pageHeight - 5, { align: 'right' });
  };

  // =========================================================================
  // PÁGINA 1: CAPA OFICIAL E APRESENTAÇÃO EXECUTIVA
  // =========================================================================

  // Topo escuro e banner laranja
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 70, 'F');
  
  doc.setFillColor(234, 88, 12); // orange-600
  doc.rect(0, 70, pageWidth, 4, 'F');

  // Ícone / Badge de Logótipo
  doc.setFillColor(30, 41, 59);
  doc.roundedRect(12, 14, 28, 28, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(234, 88, 12);
  doc.text('R', 26, 34, { align: 'center' });

  // Título Principal
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text('RENCO ARMAZÉM', 46, 27);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(251, 146, 60); // orange-400
  doc.text('SISTEMA INTEGRADO DE GESTÃO DE INVENTÁRIO E LOGÍSTICA', 46, 35);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text('Manual Completo de Instruções, Operação e Formação de Equipas', 46, 43);

  // Cartão de Metadados da Formação
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(12, 82, pageWidth - 24, 32, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('📌 METADADOS DO SISTEMA E DOCUMENTO', 18, 90);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('• Versão da Aplicação: v3.9.0 (Build Pemba Industrial)', 18, 97);
  doc.text('• Polos Operacionais: Pemba, Afungi e Maputo', 18, 103);
  doc.text('• Moedas Suportadas: Meticais (MZN) e Euros (EUR)', 18, 109);

  doc.text(`• Data da Formação: ${dateStr}`, 115, 97);
  doc.text('• Suporte Técnico: percelioraiva08@gmail.com', 115, 103);
  doc.text('• Ambientes: Web App & Sincronização Google Sheets/Excel', 115, 109);

  // Índice dos Módulos Principais
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('📋 ÍNDICE GERAL DE FORMAÇÃO DA APLICAÇÃO', 12, 126);

  const indexData = [
    ['Módulo 1', 'Dashboard (Painel Inicial)', 'Métricas de Valorização (MZN/EUR), Alertas Críticos, Movimentação do Mês e RDAs.'],
    ['Módulo 2', 'Gestão de Inventário (Stock)', 'Pesquisa por Part Number (P/N), Descrição, Marca, Categoria e Localização no Armazém.'],
    ['Módulo 3', 'Registo de Entradas', 'Entrada de material por Guia/Fatura/RDA com conversão cambial MZN/EUR automática.'],
    ['Módulo 4', 'Registo de Saídas', 'Consumos por Frota/OT/Tipo de Manutenção com abate imediato e controlo de saldo.'],
    ['Módulo 5', 'Gestão & Emissão de RDA', 'Acompanhamento do Lead Time (Dias PO e Receção) e Edição de Âmbito de Campos.'],
    ['Módulo 6', 'Transferências entre Hubs', 'Movimentação de stock entre Armazéns Pemba, Afungi e Maputo.'],
    ['Módulo 7', 'Relatórios & Exportação', 'Geração de PDF oficial, Ficheiros Excel (.xlsx) e Sincronização Google Sheets.'],
    ['Módulo 8', 'Definições APP & Segurança', 'Controlo de Acesso RBAC, Notificações de Acesso Negado e Atualizações.'],
  ];

  autoTable(doc, {
    startY: 130,
    head: [['Módulo', 'Nome da Funcionalidade', 'Descrição do Aprendizado']],
    body: indexData,
    theme: 'grid',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 2.2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 22, fontStyle: 'bold' },
      1: { cellWidth: 50, fontStyle: 'bold' },
      2: { cellWidth: 'auto' }
    },
    margin: { left: 12, right: 12 }
  });

  // Caixa de Boas-Vindas
  const lastIndexY = (doc as any).lastAutoTable.finalY + 8;
  doc.setFillColor(238, 242, 255); // indigo-50
  doc.setDrawColor(199, 210, 254);
  doc.roundedRect(12, lastIndexY, pageWidth - 24, 25, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(67, 56, 202); // indigo-700
  doc.text('💡 BEM-VINDO À FORMAÇÃO RENCO ARMAZÉM', 18, lastIndexY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Este manual foi elaborado para ensinar todos os utilizadores (Fieis de Armazém, Encarregados de Oficina,', 18, lastIndexY + 13);
  doc.text('Supervisores de Logística e Gestores) a operarem a aplicação com máxima eficiência, precisão e segurança.', 18, lastIndexY + 18);

  applyHeaderFooter(1, 5, 'Apresentação & Índice');

  // =========================================================================
  // PÁGINA 2: ESTRUTURA DO SISTEMA E SEGURANÇA RBAC
  // =========================================================================
  doc.addPage();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('1. ESTRUTURA DO SISTEMA E CONTROLO DE PERMISSÕES (RBAC)', 12, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text('O Renco Armazém garante que cada operador aceda exclusivamente às informações do seu polo de trabalho,', 12, 33);
  doc.text('mantendo a integridade total dos dados centrais da empresa.', 12, 38);

  // Diagrama Visual em Caixas Representando os Perfis
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(12, 44, 58, 48, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('👑 ADMINISTRADOR', 16, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('• Acesso a todos os armazéns', 16, 60);
  doc.text('• Gestão de Utilizadores', 16, 66);
  doc.text('• Teste de Perfil (RBAC)', 16, 72);
  doc.text('• Configuração do Servidor', 16, 78);
  doc.text('• Alteração de Permissões', 16, 84);

  doc.setFillColor(241, 245, 249);
  doc.roundedRect(76, 44, 58, 48, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('📦 FIEL DE ARMAZÉM', 80, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('• Armazém Atribuído (Pemba/Afungi)', 80, 60);
  doc.text('• Lançamento de Entradas', 80, 66);
  doc.text('• Lançamento de Saídas', 80, 72);
  doc.text('• Emissão de RDAs', 80, 78);
  doc.text('• Exportação de Relatórios', 80, 84);

  doc.setFillColor(241, 245, 249);
  doc.roundedRect(140, 44, 58, 48, 3, 3, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('🔧 OPERADOR / OFICINA', 144, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('• Leitura e Consulta de Stock', 144, 60);
  doc.text('• Requisição de Consumo', 144, 66);
  doc.text('• Verificação de Frotas/OTs', 144, 72);
  doc.text('• Emissão de RDA para Peças', 144, 78);
  doc.text('• Bloqueio de Definições', 144, 84);

  // Destaque da Notificação de Segurança de Armazém
  doc.setFillColor(254, 242, 242); // red-50
  doc.setDrawColor(254, 202, 202);
  doc.roundedRect(12, 98, pageWidth - 24, 28, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(185, 28, 28); // red-700
  doc.text('🛑 NOTIFICAÇÃO POP-UP DE SEGURANÇA (ACESSO NÃO AUTORIZADO)', 18, 106);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('Quando um utilizador com permissões restritas tenta mudar para outro armazém (ex.: selecionar Afungi sem ter autorização),', 18, 113);
  doc.text('o sistema exibe imediatamente um pop-up de aviso informando que não tem autorização para aceder àquele armazém', 18, 118);
  doc.text('e reajusta automaticamente a visualização para o armazém autorizado.', 18, 123);

  // Módulos 1 e 2
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('2. MÓDULO DASHBOARD & GESTÃO DE INVENTÁRIO (STOCK)', 12, 136);

  const moduleData = [
    ['Dashboard (Início)', '1. Selecionar o Armazém ativo na barra superior.\n2. Consultar o Valor Total do Stock em MZN e EUR.\n3. Verificar alertas de Stock Zero (vermelho) e Stock Baixo (laranja).\n4. Acompanhar as movimentações recentes do mês.'],
    ['Consulta de Inventário', '1. Aceder ao menu Stock na barra inferior.\n2. Utilizar a barra de pesquisa por Part Number (P/N) ou Descrição.\n3. Aplicar filtros por Categoria (Filters, Tyres, Consumables...).\n4. Verificar o Saldo Físico e a Localização Exata na Prateleira.'],
  ];

  autoTable(doc, {
    startY: 140,
    head: [['Módulo', 'Passo a Passo Operacional']],
    body: moduleData,
    theme: 'striped',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 3 },
    headStyles: { fillColor: [30, 41, 59], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 45, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 12, right: 12 }
  });

  applyHeaderFooter(2, 5, 'Estrutura & Inventário');

  // =========================================================================
  // PÁGINA 3: LANÇAMENTO DE ENTRADAS E SAÍDAS DE MATERIAL
  // =========================================================================
  doc.addPage();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('3. REGISTO DE ENTRADAS E SAÍDAS DE MATERIAL', 12, 26);

  // Tabela Guia de Entradas
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(234, 88, 12);
  doc.text('📥 LANÇAMENTO DE ENTRADAS DE MATERIAL (RECEÇÃO)', 12, 34);

  const entradasSteps = [
    ['Passo 1', 'Clicar no botão "Nova Entrada" no topo ou no menu superior.'],
    ['Passo 2', 'Introduzir o Nº da Guia / Fatura ou associar o Nº da RDA de origem.'],
    ['Passo 3', 'Selecionar o Part Number (P/N) ou Descrição do material a dar entrada.'],
    ['Passo 4', 'Preencher a Quantidade Recebida e o Preço Unitário (MZN/EUR).'],
    ['Passo 5', 'Indicar o Fornecedor e o Local de Aquisição (Pemba, Maputo, etc.).'],
    ['Passo 6', 'Clicar em "Gravar Entrada". O saldo físico no stock é incrementado na hora.']
  ];

  autoTable(doc, {
    startY: 37,
    head: [['Etapa', 'Instrução do Lançamento de Entrada']],
    body: entradasSteps,
    theme: 'grid',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 2 },
    headStyles: { fillColor: [16, 185, 129], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 25, fontStyle: 'bold' } },
    margin: { left: 12, right: 12 }
  });

  // Tabela Guia de Saídas
  const lastEntradasY = (doc as any).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(234, 88, 12);
  doc.text('📤 LANÇAMENTO DE SAÍDAS DE MATERIAL (CONSUMO & MANUTENÇÃO)', 12, lastEntradasY);

  const saidasSteps = [
    ['Passo 1', 'Clicar no botão "Nova Saída" ou escolher "Saídas" na barra inferior.'],
    ['Passo 2', 'Selecionar o Equipamento/Frota (Fleet Nº), Património (Asset Nº) ou Matrícula.'],
    ['Passo 3', 'Introduzir o Nº da Ordem de Trabalho (OT) e o Nome do Requisitante.'],
    ['Passo 4', 'Selecionar o Tipo de Manutenção: M.PREVENTIVA, M.CORRETIVA ou M.OPERAÇAO.'],
    ['Passo 5', 'Adicionar um ou mais materiais indicando a quantidade a retirar.'],
    ['Passo 6', 'Caso a quantidade seja superior ao stock, selecione "Autorizar com saldo insuficiente" se autorizado.'],
    ['Passo 7', 'Confirmar a saída. A Ordem de Trabalho e o Tipo de Manutenção são gravados no histórico e Google Sheets.']
  ];

  autoTable(doc, {
    startY: lastEntradasY + 3,
    head: [['Etapa', 'Instrução do Lançamento de Saída']],
    body: saidasSteps,
    theme: 'grid',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 2 },
    headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 25, fontStyle: 'bold' } },
    margin: { left: 12, right: 12 }
  });

  // Caixas Explicativas dos Tipos de Manutenção
  const lastSaidasY = (doc as any).lastAutoTable.finalY + 8;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(12, lastSaidasY, pageWidth - 24, 30, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('🏷️ TIPOS DE MANUTENÇÃO DISPONÍVEIS NA APLICAÇÃO:', 18, lastSaidasY + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text('• M.PREVENTIVA: Intervenções programadas de revisão de frota e substituição de filtros/óleos.', 18, lastSaidasY + 13);
  doc.text('• M.CORRETIVA: Reparação de avarias não planeadas para repor o equipamento em serviço.', 18, lastSaidasY + 18);
  doc.text('• M.OPERAÇAO: Danos decorrentes de utilização inadequada pelo operador.', 18, lastSaidasY + 23);

  applyHeaderFooter(3, 5, 'Entradas & Saídas');

  // =========================================================================
  // PÁGINA 4: GESTÃO DE RDA E PAINEL DE EDIÇÃO DE CAMPOS
  // =========================================================================
  doc.addPage();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('4. GESTÃO DE RDA (REQUISIÇÕES DE COMPRA DE MATERIAL)', 12, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(51, 65, 85);
  doc.text('A Requisição de Material (RDA) controla todo o ciclo de vida da compra, desde a solicitação interna', 12, 33);
  doc.text('até à introdução do Pedido de Compra (PO) e receção física no armazém.', 12, 38);

  // Cartão Ilustrativo do Lead Time de RDA
  doc.setFillColor(239, 246, 255); // blue-50
  doc.setDrawColor(191, 219, 254);
  doc.roundedRect(12, 44, pageWidth - 24, 28, 3, 3, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(29, 78, 216); // blue-700
  doc.text('⏱️ CÁLCULO AUTOMÁTICO DE LEAD TIME (DIAS PO E RECEÇÃO)', 18, 52);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 41, 59);
  doc.text('• Dias em Espera PO: Contagem de dias decorridos desde a emissão da RDA até à atribuição do Nº de PO.', 18, 59);
  doc.text('• Dias até à Receção: Contagem de dias desde a introdução da PO até à data de entrada física no armazém.', 18, 64);
  doc.text('• As contagens mantêm-se ativas (em tempo real) até que a PO e a Data de Receção sejam preenchidas.', 18, 69);

  // Painel de Edição de Campos e Escolha de Âmbito
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('🎯 PAINEL DE EDIÇÃO DE RDA: OPÇÃO DE ÂMBITO DOS CAMPOS', 12, 80);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('Ao editar uma RDA com múltiplos artigos, o utilizador dispõe de um seletor no topo do formulário:', 12, 86);

  const scopeOptions = [
    ['Opção 1: "Para Todos os Itens"', 'Aplica o PO, Data do PO, Data de Receção, Fornecedor e Purchase Site a TODOS os artigos pertencentes à mesma RDA simultaneamente.'],
    ['Opção 2: "Somente Item a Editar"', 'Guarda as alterações na PO, Data do PO, Receção, Fornecedor e Purchase Site EXCLUSIVAMENTE para o artigo selecionado, preservando os restantes.']
  ];

  autoTable(doc, {
    startY: 89,
    head: [['Modo de Aplicação', 'Comportamento no Sistema']],
    body: scopeOptions,
    theme: 'grid',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 3 },
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 12, right: 12 }
  });

  // Módulo de Transferências e Exportações
  const lastRdaY = (doc as any).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('5. TRANSFERÊNCIAS ENTRE HUBS & EXPORTAÇÕES', 12, lastRdaY);

  const transferData = [
    ['Transferência de Stock', '1. Aceder a Transferência de Stock.\n2. Escolher o Armazém Origem (ex.: Pemba) e Armazém Destino (ex.: Afungi).\n3. Definir a Quantidade. O saldo é abatido na origem e creditado no destino.'],
    ['Exportação de Dados', '1. Relatórios PDF: Emite resumos de inventário, auditoria e consumos por frota.\n2. Ficheiro Excel (.xlsx): Descarrega a base de dados consolidada.\n3. Sincronização Google Sheets: Atualização direta em lote com a nuvem.']
  ];

  autoTable(doc, {
    startY: lastRdaY + 3,
    head: [['Funcionalidade', 'Procedimento Operacional']],
    body: transferData,
    theme: 'striped',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 3 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 45, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 12, right: 12 }
  });

  applyHeaderFooter(4, 5, 'Gestão de RDA & Transferências');

  // =========================================================================
  // PÁGINA 5: DEFINIÇÕES APP, GUIA DE TREINAMENTO E CONCLUSÃO
  // =========================================================================
  doc.addPage();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('6. DEFINIÇÕES APP & GUIA PRÁTICO DE TREINAMENTO', 12, 26);

  // Painel Definições APP
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('⚙️ DEFINIÇÕES APP (DESIGN WINDOWS 11 PRO)', 12, 34);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  doc.text('O menu "Definições APP" integra as configurações do sistema num formato compacto e intuitivo:', 12, 40);
  doc.text('• Update & Sobre o Sistema: Diagnóstico do servidor, verificação de versão e estado da conetividade.', 12, 46);
  doc.text('• Sistema & Nuvem: Configuração do URL da Web App do Google Apps Script e sincronização forçada.', 12, 51);
  doc.text('• Gestão de Utilizadores e Permissões (Exclusivo Admin): Atribuição de perfis e armazéns autorizados.', 12, 56);

  // Casos Práticos para Apresentar à Equipa
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(234, 88, 12);
  doc.text('🎓 EXERCÍCIOS PRÁTICOS PARA APRESENTAR E ENSINAR A EQUIPA', 12, 68);

  const trainingCases = [
    ['Exercício 1: Lançar Saída de Filtro', '1. Abrir o app e selecionar "Saídas" na barra de baixo.\n2. Escolher a Frota "CR-01", OT "OT-2026-001" e Tipo de Manutenção "M.PREVENTIVA".\n3. Adicionar 2 Unidades de Filtro de Óleo.\n4. Gravar e verificar a atualização automática do stock e do indicador visual.'],
    ['Exercício 2: Atualizar PO numa RDA', '1. Aceder ao menu RDA e selecionar uma RDA existente.\n2. Clicar em "Editar RDA".\n3. Selecionar "Para Todos os Itens" no topo do modal.\n4. Inserir o Nº de PO "PO-9988" e a Data do PO.\n5. Gravar. Confirmar que todos os artigos da RDA ficaram com o PO atualizado.'],
    ['Exercício 3: Teste de Acesso Negado', '1. Iniciar sessão com perfil de Fiel de Pemba.\n2. Tentar alterar o armazém no topo para "Afungi".\n3. Observar o pop-up de aviso informando que não tem autorização para aquele armazém.']
  ];

  autoTable(doc, {
    startY: 71,
    head: [['Caso Prático de Formação', 'Passos Recomendados para Demonstrar']],
    body: trainingCases,
    theme: 'grid',
    styles: { fontSize: 8, font: 'helvetica', cellPadding: 3 },
    headStyles: { fillColor: [234, 88, 12], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 50, fontStyle: 'bold' },
      1: { cellWidth: 'auto' }
    },
    margin: { left: 12, right: 12 }
  });

  // Assinaturas e Aprovação da Formação
  const lastTrainingY = (doc as any).lastAutoTable.finalY + 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('TERMO DE VALIDAÇÃO E FORMAÇÃO CONCLUÍDA', 12, lastTrainingY);

  doc.setDrawColor(203, 213, 225);
  doc.line(12, lastTrainingY + 16, 95, lastTrainingY + 16);
  doc.line(115, lastTrainingY + 16, 198, lastTrainingY + 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Formador / Warehouse Manager', 12, lastTrainingY + 21);
  doc.text('Percélio Raiva (RENCO)', 12, lastTrainingY + 25);

  doc.text('Responsável de Operações / Oficina', 115, lastTrainingY + 21);
  doc.text('Supervisão Industrial RENCO', 115, lastTrainingY + 25);

  applyHeaderFooter(5, 5, 'Definições & Formação Prática');

  // Guardar e Descarregar o PDF
  doc.save(`Manual_Completo_Utilizador_Renco_Armazem_${dateStr.replace(/\//g, '-')}.pdf`);
}
