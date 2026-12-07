import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import ExcelJS from 'exceljs';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  SheetsDatabase,
  StockItem,
  EntradaRecord,
  SaidaRecord,
  RDARecord,
  EquipamentoRecord,
  UsuarioRecord,
} from '../types';
import {
  normalizeStockItem,
  normalizeEntrada,
  normalizeSaida,
  normalizeRDA,
  normalizeEquipamento,
} from './sheetsService';
import { getTotalEur, parseEuNumber } from '../utils/stockValues';
import { getActiveLocale } from '../i18n/formatters';

export interface ParsedSheetInfo {
  sheetName: string;
  detectedType: 'stocks' | 'entradas' | 'saidas' | 'rda' | 'equipamentos' | 'usuarios' | 'ignorar';
  rowCount: number;
  headers: string[];
  sampleRows: Record<string, any>[];
  rawRows: Record<string, any>[];
}

export interface ExcelImportResult {
  fileName: string;
  sheetCount: number;
  sheets: ParsedSheetInfo[];
  detectedCounts: {
    stocks: number;
    entradas: number;
    saidas: number;
    rda: number;
    equipamentos: number;
    usuarios: number;
  };
  database: SheetsDatabase;
}

/**
 * Deteta o tipo de aba pelo nome da planilha no Excel
 */
export function detectSheetType(
  sheetName: string
): 'stocks' | 'entradas' | 'saidas' | 'rda' | 'equipamentos' | 'usuarios' | 'ignorar' {
  const s = sheetName.toLowerCase().trim();

  // STOCKS
  if (
    s.includes('stock') ||
    s.includes('estoqu') ||
    s.includes('inventar') ||
    s.includes('materia') ||
    s.includes('artigo') ||
    s.includes('itens') ||
    s.includes('items')
  ) {
    return 'stocks';
  }

  // ENTRADAS
  if (
    s.includes('entrad') ||
    s.includes('input') ||
    s.includes('receb') ||
    s.includes('inbound')
  ) {
    return 'entradas';
  }

  // SAIDAS
  if (
    s.includes('said') ||
    s.includes('saíd') ||
    s.includes('output') ||
    s.includes('consum') ||
    s.includes('outbound')
  ) {
    return 'saidas';
  }

  // RDA
  if (
    s.includes('rda') ||
    s.includes('requisi') ||
    s.includes('pedido') ||
    s.includes('requisic')
  ) {
    return 'rda';
  }

  // EQUIPAMENTOS / FROTA
  if (
    s.includes('equ') ||
    s.includes('frot') ||
    s.includes('maquin') ||
    s.includes('máquin') ||
    s.includes('veic') ||
    s.includes('asset')
  ) {
    return 'equipamentos';
  }

  // USUARIOS
  if (
    s.includes('user') ||
    s.includes('usuari') ||
    s.includes('usuári') ||
    s.includes('utiliz') ||
    s.includes('operad')
  ) {
    return 'usuarios';
  }

  return 'ignorar';
}

/**
 * Encontra a linha de cabeçalho mais provável em uma matriz de dados brutos
 */
function findHeaderRow(rows: any[][]): number {
  if (!rows || rows.length === 0) return 0;
  const maxScan = Math.min(rows.length, 15);
  let bestRow = 0;
  let bestScore = -1;

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    let score = 0;
    let nonEmptyCount = 0;

    for (let c = 0; c < row.length; c++) {
      const val = String(row[c] || '').trim().toUpperCase();
      if (val.length > 0) {
        nonEmptyCount++;
        if (
          val.includes('DESC') ||
          val.includes('PART') ||
          val.includes('STOCK') ||
          val.includes('DATE') ||
          val.includes('DATA') ||
          val.includes('QTD') ||
          val.includes('QUANT') ||
          val.includes('FLEET') ||
          val.includes('FROTA') ||
          val.includes('RDA') ||
          val.includes('PRICE') ||
          val.includes('PRECO') ||
          val.includes('PREÇO') ||
          val.includes('VALOR') ||
          val.includes('LOCAL') ||
          val.includes('BRAND') ||
          val.includes('MARCA') ||
          val.includes('UN') ||
          val.includes('MODEL')
        ) {
          score += 5;
        }
      }
    }

    if (nonEmptyCount >= 2) {
      score += nonEmptyCount;
    }

    if (score > bestScore) {
      bestScore = score;
      bestRow = r;
    }
  }

  return bestRow;
}

/**
 * Converte uma planilha do Excel (Worksheet) em array de objetos baseado no cabeçalho inteligente
 */
export function parseWorksheet(worksheet: XLSX.WorkSheet): {
  headers: string[];
  rows: Record<string, any>[];
} {
  const rawData: any[][] = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (!rawData || rawData.length === 0) {
    return { headers: [], rows: [] };
  }

  const headerRowIdx = findHeaderRow(rawData);
  const headerRow = rawData[headerRowIdx] || [];
  const headers: string[] = [];

  for (let c = 0; c < headerRow.length; c++) {
    const title = String(headerRow[c] || '').trim();
    headers.push(title || `COL_${c + 1}`);
  }

  const rows: Record<string, any>[] = [];
  for (let r = headerRowIdx + 1; r < rawData.length; r++) {
    const dataRow = rawData[r];
    if (!dataRow || !Array.isArray(dataRow)) continue;

    let hasContent = false;
    const rowObj: Record<string, any> = { _rowNumber: r + 1 };

    for (let c = 0; c < headers.length; c++) {
      const colName = headers[c];
      const cellVal = dataRow[c];
      if (cellVal !== undefined && cellVal !== null && String(cellVal).trim() !== '') {
        hasContent = true;
        // Tratamento para datas numéricas do Excel
        if (
          typeof cellVal === 'number' &&
          cellVal > 25000 &&
          cellVal < 60000 &&
          (colName.toUpperCase().includes('DATE') || colName.toUpperCase().includes('DATA'))
        ) {
          try {
            const dateObj = XLSX.SSF.parse_date_code(cellVal);
            if (dateObj) {
              const y = dateObj.y;
              const m = String(dateObj.m).padStart(2, '0');
              const d = String(dateObj.d).padStart(2, '0');
              rowObj[colName] = `${d}/${m}/${y}`;
              continue;
            }
          } catch {
            // fallback
          }
        }
        rowObj[colName] = cellVal;
      } else {
        rowObj[colName] = '';
      }
    }

    if (hasContent) {
      rows.push(rowObj);
    }
  }

  return { headers, rows };
}

/**
 * Lê e analisa um ficheiro Excel (.xlsx ou .xls) com todos os seus "livros" (abas)
 */
export async function parseExcelFile(file: File): Promise<ExcelImportResult> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    cellDates: true,
  });

  const parsedSheets: ParsedSheetInfo[] = [];

  let stocks: StockItem[] = [];
  let entradas: EntradaRecord[] = [];
  let saidas: SaidaRecord[] = [];
  let rda: RDARecord[] = [];
  let equipamentos: EquipamentoRecord[] = [];
  let usuarios: UsuarioRecord[] = [];

  workbook.SheetNames.forEach((name) => {
    const ws = workbook.Sheets[name];
    if (!ws) return;

    const { headers, rows } = parseWorksheet(ws);
    const detectedType = detectSheetType(name);

    parsedSheets.push({
      sheetName: name,
      detectedType,
      rowCount: rows.length,
      headers,
      sampleRows: rows.slice(0, 3),
      rawRows: rows,
    });

    if (detectedType === 'stocks') {
      const items = rows.map((r, i) => normalizeStockItem(r, i));
      stocks = stocks.concat(items);
    } else if (detectedType === 'entradas') {
      const items = rows.map((r, i) => normalizeEntrada(r, i));
      entradas = entradas.concat(items);
    } else if (detectedType === 'saidas') {
      const items = rows.map((r, i) => normalizeSaida(r, i));
      saidas = saidas.concat(items);
    } else if (detectedType === 'rda') {
      const items = rows
        .map((r, i) => normalizeRDA(r, i))
        .filter((r) => {
          const rdaNo = String(r['Nº RDA'] || '').trim();
          const desc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim();
          return (rdaNo !== '' && rdaNo !== '-' && rdaNo !== '0' && rdaNo !== 'N/A') || desc !== '';
        });
      rda = rda.concat(items);
    } else if (detectedType === 'equipamentos') {
      const items = rows.map((r, i) => normalizeEquipamento(r, i));
      equipamentos = equipamentos.concat(items);
    } else if (detectedType === 'usuarios') {
      usuarios = usuarios.concat(rows as any);
    }
  });

  // Se nenhuma aba foi reconhecida como STOCKS mas existe pelo menos uma aba com dados,
  // tenta verificar se a primeira ou alguma aba tem colunas típicas de stock
  if (stocks.length === 0 && parsedSheets.length > 0) {
    for (const sheet of parsedSheets) {
      if (sheet.detectedType === 'ignorar' && sheet.rowCount > 0) {
        const headerStr = sheet.headers.join(' ').toUpperCase();
        if (
          headerStr.includes('DESC') ||
          headerStr.includes('PART') ||
          headerStr.includes('STOCK') ||
          headerStr.includes('MARCA')
        ) {
          sheet.detectedType = 'stocks';
          stocks = sheet.rawRows.map((r, i) => normalizeStockItem(r, i));
          break;
        }
      }
    }
  }

  const database: SheetsDatabase = {
    stocks,
    entradas,
    saidas,
    rda,
    equipamentos,
    usuarios,
    lastSyncTime: new Date().toISOString(),
    spreadsheetName: file.name.replace(/\.[^/.]+$/, ''),
  };

  return {
    fileName: file.name,
    sheetCount: workbook.SheetNames.length,
    sheets: parsedSheets,
    detectedCounts: {
      stocks: stocks.length,
      entradas: entradas.length,
      saidas: saidas.length,
      rda: rda.length,
      equipamentos: equipamentos.length,
      usuarios: usuarios.length,
    },
    database,
  };
}

/**
 * Exporta a base de dados atual completa para um ficheiro Excel (.xlsx) com abas separadas e colunas 100% limpas e oficiais
 */
export function exportDatabaseToExcel(db: SheetsDatabase, fileName?: string): void {
  const wb = XLSX.utils.book_new();

  // 1. Aba STOCKS
  if (db.stocks && db.stocks.length > 0) {
    const cleanStocks = db.stocks.map((s) => {
      const stockQty = Number(s['STOCK'] !== undefined ? s['STOCK'] : (s as any)['QUANTIDADE'] || 0) || 0;
      const inputQty = Number(s['INPUT'] !== undefined ? s['INPUT'] : (s as any)['ENTRADAS'] || 0) || 0;
      const outputQty = Number(s['OUTPUT'] !== undefined ? s['OUTPUT'] : (s as any)['SAIDAS'] || 0) || 0;
      const unitMzn = Number(s['UNIT PRICE MZN'] || (s as any)['UNIT\n PRICE MZN'] || (s as any)['PREÇO UN MZN'] || 0) || 0;
      const totalMzn = Number(s['TOTAL PRICE MZN'] || (s as any)['TOTAL\n PRICE MZN'] || (stockQty * unitMzn) || 0) || 0;
      const unitEur = Number(s['UNIT PRICE EUR'] || (s as any)['UNIT\n PRICE EUR'] || (s as any)['PREÇO UN EUR'] || 0) || 0;
      const totalEur = getTotalEur(s);

      return {
        'N.S / PART NUMBER': String(s['N.S / PART NUMBER'] || (s as any)['N.S PART NUMBER'] || (s as any)['PART NUMBER'] || (s as any)['P/N'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(s['DESCRIPTION / SHORT TEXT'] || (s as any)['DESCRIPTION'] || (s as any)['DESCRICAO'] || (s as any)['MATERIAL'] || '').trim(),
        'BRAND': String(s['BRAND'] || (s as any)['MARCA'] || '').trim(),
        'LOCATION': String(s['LOCATION'] || (s as any)['LOCALIZAÇÃO'] || 'ARMAZÉM PEMBA').trim(),
        'CATEGORIA': String(s['CATEGORIA'] || (s as any)['CATEGORY'] || 'CONSUMABLES & GENERAL PARTS').trim(),
        'MACHINE BRAND & MODEL': String(s['MACHINE BRAND & MODEL'] || (s as any)['MACHINE \n BRAND & MODEL'] || (s as any)['MÁQUINA'] || '').trim(),
        'TYPE OF EQUIPMENT': String(s['TYPE OF EQUIPMENT'] || (s as any)['TYPE OF \nEQUIPMENT'] || (s as any)['TYPE OF \n EQUIPMENT'] || (s as any)['EQUIPAMENTO'] || '').trim(),
        'INPUT': inputQty,
        'OUTPUT': outputQty,
        'STOCK': stockQty,
        'UN. M': String(s['UN. M'] || (s as any)['UN\nM'] || (s as any)['UN'] || 'UN').trim(),
        'STATUS': String(s['STATUS'] || (stockQty <= 0 ? 'STOCK ZERO' : stockQty < 5 ? 'STOCK BAIXO' : stockQty <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO')).trim(),
        'UNIT PRICE MZN': unitMzn,
        'TOTAL PRICE MZN': totalMzn,
        'UNIT PRICE EUR': unitEur,
        'TOTAL PRICE EUR': totalEur,
        'SUPPLIER': String(s['SUPPLIER'] || (s as any)['FORNECEDOR'] || '').trim(),
        'CROSS REFERENCE': String(s['CROSS REFERENCE'] || (s as any)['CROSS\n REFERENCE'] || '').trim(),
        'OBSERVATIONS': String(s['OBSERVATIONS'] || (s as any)['OBSERVAÇÕES'] || '').trim(),
      };
    });
    const ws = XLSX.utils.json_to_sheet(cleanStocks);
    XLSX.utils.book_append_sheet(wb, ws, 'STOCKS');
  } else {
    const ws = XLSX.utils.json_to_sheet([
      {
        'N.S / PART NUMBER': '',
        'DESCRIPTION / SHORT TEXT': '',
        'BRAND': '',
        'LOCATION': 'ARMAZÉM PEMBA',
        'CATEGORIA': 'CONSUMABLES & GENERAL PARTS',
        'INPUT': 0,
        'OUTPUT': 0,
        'STOCK': 0,
        'UN. M': 'UN',
        'STATUS': 'STOCK ZERO',
        'UNIT PRICE MZN': 0,
        'TOTAL PRICE MZN': 0,
        'UNIT PRICE EUR': 0,
        'TOTAL PRICE EUR': 0,
        'SUPPLIER': '',
        'CROSS REFERENCE': '',
        'OBSERVATIONS': '',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'STOCKS');
  }

  // 2. Aba ENTRADAS
  if (db.entradas && db.entradas.length > 0) {
    const cleanEntradas = db.entradas.map((e) => ({
      'DATE': formatRdaDateOfficial(e['DATE'] || (e as any)['DATA']),
      'Nº GUIA / FATURA': String(e['Nº GUIA / FATURA'] || (e as any)['GUIA'] || (e as any)['FATURA'] || '').trim(),
      'Nº RDA': String(e['Nº RDA'] || (e as any)['RDA Nº'] || (e as any)['RDA'] || '').trim(),
      'N.S / PART NUMBER': String(e['N.S / PART NUMBER'] || (e as any)['N.S PART NUMBER'] || (e as any)['PART NUMBER'] || (e as any)['P/N'] || '').trim(),
      'DESCRIPTION / SHORT TEXT': String(e['DESCRIPTION / SHORT TEXT'] || (e as any)['DESCRIPTION'] || (e as any)['DESCRICAO'] || (e as any)['MATERIAL'] || '').trim(),
      'QTD': Number(e['QTD'] || (e as any)['QUANTIDADE'] || 1) || 1,
      'UN. M': String(e['UN. M'] || (e as any)['UN'] || 'UN').trim(),
      'SUPPLIER': String(e['SUPPLIER'] || (e as any)['FORNECEDOR'] || '').trim(),
      'LOCAL DE AQUISIÇÃO': String(e['LOCAL DE AQUISIÇÃO'] || (e as any)['PURCHASE SITE'] || (e as any)['LOCAL DE COMPRA'] || 'PEMBA').trim(),
      'LOCATION': String(e['LOCATION'] || (e as any)['LOCALIZAÇÃO'] || 'ARMAZÉM PEMBA').trim(),
      'OBSERVATIONS': String(e['OBSERVATIONS'] || (e as any)['OBSERVAÇÕES'] || '').trim(),
    }));
    const ws = XLSX.utils.json_to_sheet(cleanEntradas);
    XLSX.utils.book_append_sheet(wb, ws, 'ENTRADAS');
  }

  // 3. Aba SAIDA (Linha B = ORDEM DE TRABALHO, Linha U = TIPO DE MANUTENÇÃO)
  if (db.saidas && db.saidas.length > 0) {
    const cleanSaidas = db.saidas.map((s: any) => {
      let otVal = String(
        s['ORDEM DE TRABALHO'] ||
        s['Nº ORDEM DE TRABALHO'] ||
        s['ORDEM TRABALHO'] ||
        s['ORDEM\nTRABALHO'] ||
        s['ORDEM\n DE TRABALHO'] ||
        s['TYPE OPERATION'] ||
        s['OT'] ||
        s['COL_2'] ||
        ''
      ).trim();

      if (!otVal || otVal === '-' || otVal === 'N/A' || otVal.toLowerCase() === 'saída' || otVal.toLowerCase() === 'saida') {
        for (const k of Object.keys(s)) {
          const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
          if ((lk.includes('ordem') && lk.includes('trabalho')) || lk === 'ot' || lk === 'workorder') {
            if (s[k] !== undefined && s[k] !== null && String(s[k]).trim() !== '') {
              otVal = String(s[k]).trim();
              break;
            }
          }
        }
      }

      let tipoManut = String(
        s['TIPO DE MANUTENÇÃO'] ||
        s['TIPO MANUTENCAO'] ||
        s['TIPO DE MANUTENCAO'] ||
        s['tipoManutencao'] ||
        s['tipo_manutencao'] ||
        s['TIPO_MANUTENCAO'] ||
        s['TIPO \nMANUTENÇAO'] ||
        s['TIPO\nMANUTENCAO'] ||
        s['TIPO\n MANUTENÇÃO'] ||
        s['TIPO MANUT'] ||
        s['COL_21'] ||
        ''
      ).trim();

      if (!tipoManut || tipoManut === '-' || tipoManut === 'N/A') {
        for (const k of Object.keys(s)) {
          const lk = k.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
          if (lk.includes('tipo') && (lk.includes('manut') || lk.includes('interv') || lk.includes('maintenance'))) {
            if (s[k] !== undefined && s[k] !== null && String(s[k]).trim() !== '') {
              tipoManut = String(s[k]).trim();
              break;
            }
          }
        }
      }

      const tipoLower = tipoManut.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (tipoLower.includes('prev')) tipoManut = 'M.PREVENTIVA';
      else if (tipoLower.includes('corr')) tipoManut = 'M.CORRETIVA';
      else if (tipoLower.includes('oper') || tipoLower.includes('mau')) tipoManut = 'M.OPERAÇAO';

      return {
        'DATE': formatRdaDateOfficial(s['DATE'] || (s as any)['DATA']), // Coluna A (1)
        'ORDEM DE TRABALHO': otVal, // Coluna B (2) -> Linha B
        'REQUESTOR': String(s['REQUESTOR'] || (s as any)['REQUISITANTE'] || '').trim(), // Coluna C (3)
        'FLEET Nº': String(s['FLEET Nº'] || (s as any)['FLEET'] || (s as any)['FROTA'] || '').trim(), // Coluna D (4)
        'ASSET Nº': String(s['ASSET Nº'] || (s as any)['ASSET'] || (s as any)['PATRIMÓNIO'] || '').trim(), // Coluna E (5)
        'PROJECT C.C': String(s['PROJECT C.C'] || (s as any)['PROJECT'] || (s as any)['PROJETO'] || '8900').trim(), // Coluna F (6)
        'COMMESSE MOZ': String(s['COMMESSE MOZ'] || (s as any)['COMMESSE'] || '').trim(), // Coluna G (7)
        'N.S / PART NUMBER': String(s['N.S / PART NUMBER'] || (s as any)['N.S PART NUMBER'] || (s as any)['PART NUMBER'] || (s as any)['P/N'] || '').trim(), // Coluna H (8)
        'DESCRIPTION / SHORT TEXT': String(s['DESCRIPTION / SHORT TEXT'] || (s as any)['DESCRIPTION'] || (s as any)['DESCRICAO'] || (s as any)['MATERIAL'] || '').trim(), // Coluna I (9)
        'BRAND': String(s['BRAND'] || (s as any)['MARCA'] || '').trim(), // Coluna J (10)
        'CATEGORIA': String(s['CATEGORIA'] || (s as any)['CATEGORY'] || '').trim(), // Coluna K (11)
        'QTD': Number(s['QTD'] || (s as any)['QUANTIDADE'] || 1) || 1, // Coluna L (12)
        'UN. M': String(s['UN. M'] || (s as any)['UN'] || 'UN').trim(), // Coluna M (13)
        'UNIT PRICE MZN': Number(s['UNIT PRICE MZN'] || (s as any)['UNIT\n PRICE MZN'] || (s as any)['PREÇO UN MZN'] || 0) || 0, // Coluna N (14)
        'TOTAL PRICE MZN': Number(s['TOTAL PRICE MZN'] || (s as any)['TOTAL\n PRICE MZN'] || 0) || 0, // Coluna O (15)
        'UNIT PRICE EUR': Number(s['UNIT PRICE EUR'] || (s as any)['UNIT\n PRICE EUR'] || (s as any)['PREÇO UN EUR'] || 0) || 0, // Coluna P (16)
        'TOTAL PRICE EUR': Number(s['TOTAL PRICE EUR'] || (s as any)['TOTAL PRICE \n EUR'] || (s as any)['TOTAL\n PRICE EUR'] || 0) || 0, // Coluna Q (17)
        'LOCATION': String(s['LOCATION'] || (s as any)['LOCALIZAÇÃO'] || 'ARMAZÉM PEMBA').trim(), // Coluna R (18)
        'MACHINE BRAND': String(s['MACHINE BRAND'] || '').trim(), // Coluna S (19)
        'Nº SAÍDA': String(s['Nº SAÍDA'] || (s as any)['SAIDA Nº'] || (s as any)['Nº SAIDA'] || '').trim(), // Coluna T (20)
        'TIPO DE MANUTENÇÃO': tipoManut, // Coluna U (21)
        'OBSERVATIONS': String(s['OBSERVATIONS'] || (s as any)['OBSERVAÇÕES'] || '').trim(), // Coluna V (22)
      };
    });
    const ws = XLSX.utils.json_to_sheet(cleanSaidas);
    XLSX.utils.book_append_sheet(wb, ws, 'SAIDA');
  }

  // 4. Aba RDA
  if (db.rda && db.rda.length > 0) {
    const cleanRDA = db.rda.map((r) => {
      const qReq = Number(r['QTD REQUESTED'] || (r as any)['QTD\n REQUESTED'] || (r as any)['QTD SOLICITADA'] || (r as any)['QTD'] || 1) || 1;
      const qRec = Number(r['QTD RECEIVED'] || (r as any)['QTD\n RECEIVED'] || (r as any)['QTD RECEBIDA'] || 0) || 0;
      const qPend = Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE']) !== undefined && !isNaN(Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE']))
        ? Number(r['QTD PENDING'] || (r as any)['QTD\n PENDING'] || (r as any)['PENDENTE'])
        : Math.max(0, qReq - qRec);

      const uMzn = Number(r['UNIT PRICE MZN'] || (r as any)['UNIT\n PRICE MZN'] || (r as any)['PREÇO UN MZN'] || 0) || 0;
      const totMzn = Number(r['TOTAL PRICE MZN'] || (r as any)['TOTAL\n PRICE MZN'] || (qReq * uMzn) || 0) || 0;
      const uEur = Number(r['UNIT PRICE EUR'] || (r as any)['UNIT\n PRICE EUR'] || (r as any)['PREÇO UN EUR'] || 0) || 0;
      const totEur = Number(r['TOTAL PRICE EUR'] || (r as any)['TOTAL PRICE \n EUR'] || (r as any)['TOTAL\n PRICE EUR'] || (qReq * uEur) || 0) || 0;

      return {
        'CLASS RDA': String(r['CLASS RDA'] || (r as any)['CLASS \n RDA'] || (r as any)['CLASS'] || 'CON').trim(),
        'TYPE OF EQUIPMENT': String(r['TYPE OF EQUIPMENT'] || (r as any)['TYPE OF \n EQUIPMENT'] || (r as any)['TYPE OF \nEQUIPMENT'] || (r as any)['EQUIPAMENTO'] || 'NÃO CLASSIFICADO').trim(),
        'CATEGORIA': String(r['CATEGORIA'] || (r as any)['CATEGORY'] || 'CONSUMABLES & GENERAL PARTS').trim(),
        'PURCHASE SITE': String(r['PURCHASE SITE'] || (r as any)['PURCHASE\n SITE'] || (r as any)['LOCAL DE COMPRA'] || 'PEMBA').trim(),
        'STATUS': String(r['STATUS'] || (r as any)['ESTADO'] || 'M.PEDENTE').trim(),
        'Nº RDA': String(r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA NR'] || (r as any)['RDA'] || (r as any)['NR RDA'] || '').trim(),
        'RDA DATE': formatRdaDateOfficial(r['RDA DATE'] || (r as any)['RDA \n DATE'] || (r as any)['DATA RDA']),
        'REQUESTOR': String(r['REQUESTOR'] || (r as any)['REQUISITANTE'] || '').trim(),
        'PROJECT': String(r['PROJECT'] || (r as any)['PROJETO'] || '8900').trim(),
        'FLEET Nº': String(r['FLEET Nº'] || (r as any)['FLEET'] || (r as any)['FROTA'] || '').trim(),
        'ASSET Nº': String(r['ASSET Nº'] || (r as any)['ASSET'] || (r as any)['PATRIMÓNIO'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(r['DESCRIPTION / SHORT TEXT'] || (r as any)['DESCRIPTION'] || (r as any)['DESCRICAO'] || (r as any)['SHORT TEXT'] || (r as any)['MATERIAL'] || '').trim(),
        'BRAND': String(r['BRAND'] || (r as any)['MARCA'] || '').trim(),
        'N.S PART NUMBER': String(r['N.S PART NUMBER'] || (r as any)['N.S \n PART NUMBER'] || (r as any)['PART NUMBER'] || (r as any)['P/N'] || '').trim(),
        'SUPPLIER NAME': String(r['SUPPLIER NAME'] || (r as any)['SUPPLIER \n NAME'] || (r as any)['FORNECEDOR'] || '').trim(),
        'QTD REQUESTED': qReq,
        'QTD RECEIVED': qRec,
        'QTD PENDING': qPend,
        'UN. M': String(r['UN. M'] || (r as any)['UN\nM'] || (r as any)['UN'] || 'UN').trim(),
        'UNIT PRICE MZN': uMzn,
        'TOTAL PRICE MZN': totMzn,
        'UNIT PRICE EUR': uEur,
        'TOTAL PRICE EUR': totEur,
        'PO Nº': String(r['PO Nº'] || (r as any)['PO \n Nº'] || (r as any)['PO'] || (r as any)['Nº PO'] || '').trim(),
        'PO DATE': r['PO DATE'] || (r as any)['PO \n DATE'] || (r as any)['DATA PO'] ? formatRdaDateOfficial(r['PO DATE'] || (r as any)['PO \n DATE'] || (r as any)['DATA PO'], true) : '',
        'DAYS OF WAITING PO': Number(r['DAYS OF WAITING PO'] || (r as any)['DAYS OF \nWAITING PO'] || 0) || 0,
        'RECEPTION DATE': r['RECEPTION DATE'] || (r as any)['DATA RECEPÇÃO'] ? formatRdaDateOfficial(r['RECEPTION DATE'] || (r as any)['DATA RECEPÇÃO'], true) : '',
        'DAYS OF WAITING RECEIVED': Number(r['DAYS OF WAITING RECEIVED'] || (r as any)['DAYS OF \nWAITING RECEIVED'] || 0) || 0,
        'OBSERVATIONS': String(r['OBSERVATIONS'] || (r as any)['OBSERVAÇÕES'] || '').trim(),
      };
    });
    const ws = XLSX.utils.json_to_sheet(cleanRDA);
    XLSX.utils.book_append_sheet(wb, ws, 'RDA');
  }

  // 5. Aba EQUIPAMENTOS
  if (db.equipamentos && db.equipamentos.length > 0) {
    const ws = XLSX.utils.json_to_sheet(db.equipamentos);
    XLSX.utils.book_append_sheet(wb, ws, 'EQU.PB-AF');
  }

  const exportName =
    fileName ||
    (db.fixedFileName
      ? (db.fixedFileName.endsWith('.xlsx') ? db.fixedFileName : `${db.fixedFileName}.xlsx`)
      : (db.spreadsheetName
          ? (db.spreadsheetName.endsWith('.xlsx') ? db.spreadsheetName : `${db.spreadsheetName}.xlsx`)
          : `GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900.xlsx`));

  XLSX.writeFile(wb, exportName);
}

export interface RDAItemExportData {
  description: string;
  partNumber?: string;
  supplierItemCode?: string;
  brand?: string;
  category?: string;
  machineBrandModel?: string;
  typeEquipment?: string;
  fleetNo?: string;
  quantity: number;
  qtyToStock?: number;
  unit: string;
  unitPriceMzn?: number;
  totalPriceMzn?: number;
  unitPriceEur?: number;
  totalPriceEur?: number;
  currency?: string;
  observations?: string;
}

export interface RDAExportData {
  rdaNumber: string;
  date: string;
  requiredOnSiteDate?: string;
  requestor: string;
  toRecipient?: string;
  country?: string;
  company?: string;
  project: string;
  areaSite?: string;
  supplierName?: string;
  purchaseSite?: string;
  status?: string;
  poNo?: string;
  poDate?: string;
  assetNo?: string;
  serialNo?: string;
  commodityType?: string;
  commodityCode?: string;
  machineManufacturer?: string;
  machineBrandModel?: string;
  machineModel?: string;
  yearOfConstruction?: string;
  scopeOfPurchase?: string;
  location?: string;
  observations?: string;
  items: RDAItemExportData[];
}

/**
 * Formata datas no padrão oficial da RDA no formato estrito DD/MM/YYYY (ex: "14/03/2026")
 */
export function formatRdaDateOfficial(
  rawDate: string | number | Date | undefined | null,
  allowEmpty = false
): string {
  if (rawDate === undefined || rawDate === null || rawDate === '') {
    if (allowEmpty) return '';
    const now = new Date();
    const d = String(now.getDate()).padStart(2, '0');
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const y = String(now.getFullYear());
    return `${d}/${m}/${y}`;
  }

  if (rawDate instanceof Date) {
    if (isNaN(rawDate.getTime())) {
      if (allowEmpty) return '';
      const now = new Date();
      return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    }
    const d = String(rawDate.getDate()).padStart(2, '0');
    const m = String(rawDate.getMonth() + 1).padStart(2, '0');
    const y = String(rawDate.getFullYear());
    return `${d}/${m}/${y}`;
  }

  // Se for número (ex: número de série do Excel ou timestamp)
  if (typeof rawDate === 'number' && !isNaN(rawDate)) {
    if (rawDate > 10000 && rawDate < 100000) {
      const epoch = new Date(Date.UTC(1899, 11, 30));
      const d = new Date(epoch.getTime() + rawDate * 86400000);
      const day = String(d.getUTCDate()).padStart(2, '0');
      const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
      const yr = String(d.getUTCFullYear());
      return `${day}/${mon}/${yr}`;
    } else if (rawDate > 100000000) {
      const d = new Date(rawDate);
      const day = String(d.getDate()).padStart(2, '0');
      const mon = String(d.getMonth() + 1).padStart(2, '0');
      const yr = String(d.getFullYear());
      return `${day}/${mon}/${yr}`;
    }
  }

  const str = String(rawDate).trim();
  if (!str) return allowEmpty ? '' : formatRdaDateOfficial(new Date());

  // 1. Se já for estritamente DD/MM/YYYY (ex: 14/03/2026)
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    return str;
  }
  // 2. Se for D/M/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    const parts = str.split('/');
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
  }

  // 3. Se for DD-MM-YYYY ou DD.MM.YYYY
  if (/^\d{1,2}[-.]\d{1,2}[-.]\d{4}$/.test(str)) {
    const parts = str.split(/[-.]/);
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
  }

  // 4. Se for DD/MM/YY ou DD-MM-YY
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2}$/.test(str)) {
    const parts = str.split(/[/-]/);
    const yr = Number(parts[2]) > 50 ? `19${parts[2]}` : `20${parts[2]}`;
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${yr}`;
  }

  // 5. Se for ISO YYYY-MM-DD ou YYYY/MM/DD
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str)) {
    const parts = str.slice(0, 10).split(/[-/]/);
    return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
  }

  // 6. Se for formato com abreviatura de mês (ex: "15-set.-26", "14-mar-2026", "14-mar.-2026")
  const monthMap: Record<string, string> = {
    jan: '01', fev: '02', feb: '02', mar: '03', abr: '04', apr: '04',
    mai: '05', may: '05', jun: '06', jul: '07', ago: '08', aug: '08',
    set: '09', sep: '09', out: '10', oct: '10', nov: '11', dez: '12', dec: '12',
  };
  const textualMatch = str.match(/^(\d{1,2})[\s\-_./]+([a-zA-Z]{3,4})\.?[\s\-_./]+(\d{2,4})$/i);
  if (textualMatch) {
    const day = textualMatch[1].padStart(2, '0');
    const monthRaw = textualMatch[2].toLowerCase().slice(0, 3);
    const m = monthMap[monthRaw] || '01';
    let yr = textualMatch[3];
    if (yr.length === 2) {
      yr = Number(yr) > 50 ? `19${yr}` : `20${yr}`;
    }
    return `${day}/${m}/${yr}`;
  }

  // 7. Parse genérico
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = String(parsed.getFullYear());
    return `${d}/${m}/${y}`;
  }

  return str;
}

/**
 * Tabela de projetos oficiais da RENCO Moçambique com código e nome completo
 */
export const RENCO_OFFICIAL_PROJECTS: Record<string, string> = {
  '7716': '7716 - GENERALE MOZAMBICO',
  '7748': '7748 - TERRENO MURREBUE',
  '7775': '7775 - MOZAMBICO BASE INDUSTRIALE',
  '7781': '7781 - GESTIONE MECUFI BEACH RESORT',
  '7835': '7835 - MANUTENZIONE STRAORDINARIA MECUFI',
  '7854': '7854 - VILLA PEMBA',
  '7865': '7865 - GEST. PALAZZINA GINGONE',
  '7933': '7933 - GEST.PALAZZINA HINOS',
  '7959': '7959 - GEST. ITALSEC',
  '7966': '7966 - MAINT PEMBA HANGAR',
  '7984': '7984 - MAINT STRAOR. ALTO GINGONE',
  '7985': '7985 - TERRENO RENCO IREM PALMA',
  '8058': '8058 - FIT OUT WORK ALTO GINGONE',
  '8074': '8074 - INVESTIMENTO NIASSA ECOLODGE',
  '8075': '8075 - COSTRUZ. CAMPO 1500',
  '8081': '8081 - COSTRUZ. PBT FASE 1',
  '8092': '8092 - BASE RENCOTEK PALMA',
  '8095': '8095 - MANUTENZ. STRAORD. HINOS',
  '8125': '8125 - ENI ROVUMA CIVIL WORKS& EQUIPM.',
  '8129': '8129 - CAMPO CCSJV OFF SHORE',
  '8130': '8130 - CAMPO CCSJV ON SHORE',
  '8143': '8143 - PRODUZ. CALCESTRUZZO PALMA',
  '8145': '8145 - GEST. BASE RENCOTEK PALMA',
  '8156': '8156 - SVILUPPO HOTEL MAPUTO',
  '8157': '8157 - SVILUPPO POLO AGROALIM. PEMBA',
  '8158': '8158 - SVILUPPO ZERUM FARM FOTOVOLT.',
  '8162': '8162 - GENERALE MOZESTATE',
  '8173': '8173 - GESTIONE CAMPO 1500 PALMA',
  '8175': '8175 - TEMPORARY BUILDING CCS OFF SHORE',
  '8179': '8179 - TEMPORARY BUILDING CCS ON SHORE',
  '8180': '8180 - IMPLEMENTAZ. JDE',
  '8200': '8200 - GESTIONE PEMBA BULK TERMINAL',
  '8201': '8201 - GENERALE CD PROPERTIES',
  '8205': '8205 - MANUTENZ. STRAORD. PBT',
  '8213': '8213 - GESTIONE IMP. CALCESTRUZZO',
  '8223': '8223 - PALAZZINA ALTO GINGONE',
  '8224': '8224 - MANUTENZ. STRAORD. PALAZZ 2',
  '8256': '8256 - GEST. PALAZZINA 2 ALTO GINGONE',
  '8340': '8340 - EPC ZENUM FARM',
  '8362': '8362 - PBT 2a FASE COSTRUZIONE',
  '8840': '8840 - MAPUTO DRAINAGE',
  '8880': '8880 - TEMPORARY UTILITIES CCSJV',
  '8900': '8900 - MANUTENZ. MEZZI CABO DELGADO',
};

/**
 * Retorna o código e o nome completo do projeto formatados (ex: '8900 - MANUTENZ. MEZZI CABO DELGADO')
 */
export function formatFullProjectCodeAndName(projectInput?: string): string {
  const raw = String(projectInput || '').trim();
  if (!raw) return '8900 - MANUTENZ. MEZZI CABO DELGADO';

  const code = extractProjectNumber(raw);
  if (RENCO_OFFICIAL_PROJECTS[code]) {
    return RENCO_OFFICIAL_PROJECTS[code];
  }

  // Se o utilizador já tiver passado código e nome com traço/hífen
  if (raw.includes('-') || raw.includes(':')) {
    const parts = raw.split(/[-:]/);
    const pCode = parts[0].trim();
    const pName = parts.slice(1).join('-').trim();
    if (pCode && pName) {
      return `${pCode} - ${pName}`;
    }
  }

  // Se tiver dígitos no início e texto a seguir
  const match = raw.match(/^(\d{3,5})\s*(.*)$/);
  if (match) {
    const pCode = match[1];
    const pName = match[2].trim();
    if (pName) {
      return `${pCode} - ${pName.replace(/^[-–—]\s*/, '')}`;
    }
    if (RENCO_OFFICIAL_PROJECTS[pCode]) {
      return RENCO_OFFICIAL_PROJECTS[pCode];
    }
  }

  return raw;
}

/**
 * Extrai o código numérico/identificador do projeto (ex: '8900 - MANUTENZ. MEZZI' -> '8900', '8130- CAMPO' -> '8130')
 */
export function extractProjectNumber(project?: string): string {
  const clean = String(project || '').trim();
  const match = clean.match(/^(\d{3,5})/) || clean.match(/(\d{3,5})/);
  return match && match[1] ? match[1] : '8900';
}

/**
 * Calcula o nome padrão oficial de ficheiro da RDA: Moz_[PROJECT]_RDA_[ÁREA][NÚMERO].xlsx
 */
export function computeOfficialRdaFileName(data: RDAExportData, customFileName?: string): string {
  if (customFileName && customFileName !== 'MODELO_OFICIAL_RDA_PEMBA.xlsx' && !customFileName.endsWith('.zip')) return customFileName;
  const rawRda = String(data.rdaNumber || '').trim().replace(/^RDA[_\-\s]*/i, '');
  const projectCode = extractProjectNumber(data.project);

  let rdaTag = '';
  const matchWithLetters = rawRda.match(/^([A-Za-z]{2})[\s\-_]*(\d+)/);
  if (matchWithLetters) {
    const letters = matchWithLetters[1].toUpperCase();
    const digits = matchWithLetters[2];
    rdaTag = `${letters}${digits}`;
  } else {
    const areaSource = (data.areaSite || 'pb').toUpperCase();
    const areaPrefix = areaSource.includes('AF')
      ? 'AF'
      : areaSource.includes('MP')
      ? 'MP'
      : 'PB';
    const numericPart = parseInt(rawRda.replace(/\D/g, ''), 10) || 1;
    rdaTag = `${areaPrefix}${numericPart}`;
  }

  return `Moz_${projectCode}_RDA_${rdaTag}.xlsx`;
}

/**
 * Gera e descarrega um Ficheiro Excel Oficial (.xlsx) preenchido para uma RDA emitida
 */
export function exportSingleRDAOfficialExcel(data: RDAExportData, customFileName?: string): string {
  const targetFileName = computeOfficialRdaFileName(data, customFileName);

  // Disparar exportação oficial completa com 6 abas
  generateAndDownloadRDAExcel(data, targetFileName).catch((err) => {
    console.error('Erro ao gerar ficheiro oficial RDA:', err);
  });

  return targetFileName;
}

function toExcelSerialDate(dateStr?: string): number {
  if (!dateStr) return 46291;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return 46291;
  const epoch = new Date(Date.UTC(1899, 11, 30));
  return Math.floor((d.getTime() - epoch.getTime()) / 86400000);
}

/**
 * Preenchimento cirúrgico do modelo oficial da RENCO Moçambique (Moz_8130_RDA_AF000.xlsx)
 * Preserva 100% de todas as 6 abas, fórmulas automáticas (F21..F51), logótipos e folhas auxiliares
 */
export function fillRencoOfficialTemplate(wb: XLSX.WorkBook, data: RDAExportData): boolean {
  const ws = wb.Sheets['RDA'];
  if (!ws) return false;

  // Extrair apenas o número puro da RDA (ex: "PB0433" -> 433, "46" -> 46)
  const rdaNumeric = parseInt(String(data.rdaNumber || '').replace(/\D/g, ''), 10) || 1;

  // Cabeçalho - Dados da Empresa, Projeto e País
  ws['E4'] = { t: 's', v: data.country || 'Mozambique' };
  ws['L4'] = { t: 's', v: data.company || 'RENCOTEK LDA-085' };
  ws['L5'] = { t: 's', v: formatFullProjectCodeAndName(data.project) };

  // Identificação da RDA
  ws['D10'] = { t: 's', v: data.areaSite || 'PB - Pemba' };
  ws['D11'] = { t: 's', v: data.toRecipient || 'LUCA CASOLI' };
  ws['D12'] = { t: 'n', v: rdaNumeric }; // RDA n° (put only number)
  if (data.date) {
    ws['D13'] = { t: 's', v: formatRdaDateOfficial(data.date) };
  }
  if (data.requiredOnSiteDate) {
    ws['D14'] = { t: 's', v: formatRdaDateOfficial(data.requiredOnSiteDate, true) };
  }

  // Requisitante & Informações Técnicas JDE
  if (data.requestor) ws['K10'] = { t: 's', v: data.requestor.toUpperCase().trim() };
  ws['K11'] = { t: 's', v: data.serialNo?.trim() || 'N/A' };
  ws['K12'] = { t: 's', v: data.commodityType?.trim() || 'CONSUMABLES' };
  ws['K13'] = { t: 's', v: data.commodityCode?.trim() || 'OTHER CONSUMABLES - I0300242-001EA' };
  ws['K14'] = { t: 's', v: data.assetNo?.trim() || 'N/A' };
  ws['K15'] = { t: 's', v: data.machineManufacturer?.trim() || data.items[0]?.brand || 'N/A' };
  ws['K16'] = { t: 's', v: data.machineModel?.trim() || 'N/A' };
  ws['K17'] = { t: 's', v: data.yearOfConstruction?.trim() || 'N/A' };
  ws['K18'] = { t: 's', v: data.scopeOfPurchase?.trim() || 'WC - Workshop Consumables' };

  // Linhas de Itens (linhas 21 até 51 na folha RDA)
  for (let r = 21; r <= 51; r++) {
    const itemIndex = r - 21;
    const item = data.items[itemIndex];
    if (item) {
      ws[`B${r}`] = { t: 'n', v: itemIndex + 1 };
      ws[`C${r}`] = { t: 's', v: item.description || '' };
      ws[`E${r}`] = { t: 's', v: item.partNumber || '' };
      ws[`I${r}`] = { t: 'n', v: Number(item.quantity) || 1 };
      ws[`J${r}`] = { t: 's', v: item.unit || 'UN' };
      if (item.observations) ws[`K${r}`] = { t: 's', v: item.observations };
      else delete ws[`K${r}`];
      if (item.supplierItemCode) ws[`L${r}`] = { t: 's', v: item.supplierItemCode };
      else delete ws[`L${r}`];
      if (item.unitPriceMzn) ws[`M${r}`] = { t: 'n', v: item.unitPriceMzn };
      else delete ws[`M${r}`];
      ws[`N${r}`] = { t: 's', v: item.currency || 'MZN' };
    } else {
      // Limpar linhas vazias mantendo a fórmula da coluna F intacta para futuros cálculos
      delete ws[`C${r}`];
      delete ws[`E${r}`];
      delete ws[`I${r}`];
      delete ws[`J${r}`];
      delete ws[`K${r}`];
      delete ws[`L${r}`];
      delete ws[`M${r}`];
      delete ws[`N${r}`];
    }
  }

  return true;
}

/**
 * Preenche um ficheiro modelo existente com os dados da RDA
 */
export function fillWorkbookTemplate(wb: XLSX.WorkBook, data: RDAExportData): boolean {
  if (!wb.SheetNames || wb.SheetNames.length === 0) return false;

  // Deteção direta do Modelo Oficial RENCO Moçambique
  if (
    wb.Sheets['RDA'] &&
    (wb.Sheets['FORM TO PRINT'] ||
      wb.Sheets['JDE Rda Form'] ||
      wb.Sheets['Company-Project'] ||
      wb.Sheets['RDA']['H8']?.v?.toString().includes('REQUEST FOR PURCHASE'))
  ) {
    return fillRencoOfficialTemplate(wb, data);
  }

  const targetSheetName =
    wb.SheetNames.find((n) => /rda|requis|compra|ordem/i.test(n)) || wb.SheetNames[0];
  const ws = wb.Sheets[targetSheetName];
  if (!ws) return false;

  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1:Z60');

  const replacements: Record<string, string> = {
    '{{N_RDA}}': data.rdaNumber,
    '{{RDA}}': data.rdaNumber,
    '{{NUMERO}}': data.rdaNumber,
    '{{DATA}}': data.date,
    '{{DATE}}': data.date,
    '{{REQUISITANTE}}': data.requestor,
    '{{REQUESTOR}}': data.requestor,
    '{{PROJETO}}': data.project,
    '{{PROJECT}}': data.project,
    '{{COMMESSE}}': data.project,
    '{{FORNECEDOR}}': data.supplierName || '',
    '{{SUPPLIER}}': data.supplierName || '',
    '{{LOCAL}}': data.purchaseSite || '',
    '{{PURCHASE_SITE}}': data.purchaseSite || '',
    '{{PO}}': data.poNo || '',
    '{{EQUIPAMENTO}}': data.items[0]?.machineBrandModel || data.assetNo || '',
    '{{FROTA}}': data.items[0]?.fleetNo || '',
    '{{OBS}}': data.observations || '',
  };

  // 1. Substituir placeholders {{TAG}} e procurar células-rótulo
  for (let R = range.s.r; R <= Math.min(range.e.r, 40); ++R) {
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const cellAddress = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[cellAddress];
      if (!cell || typeof cell.v !== 'string') continue;

      let val = cell.v;
      let modified = false;
      for (const [placeholder, repVal] of Object.entries(replacements)) {
        if (val.includes(placeholder)) {
          val = val.replaceAll(placeholder, repVal);
          modified = true;
        }
      }
      if (modified) {
        cell.v = val;
        continue;
      }

      // Preenchimento de células adjacentes por deteção de rótulo
      const cleanUpper = val.toUpperCase().trim();
      const nextCellAddr = XLSX.utils.encode_cell({ r: R, c: C + 1 });
      const nextCell = ws[nextCellAddr];
      const belowCellAddr = XLSX.utils.encode_cell({ r: R + 1, c: C });
      const belowCell = ws[belowCellAddr];

      if (cleanUpper.includes('Nº RDA') || cleanUpper.includes('RDA Nº') || cleanUpper === 'RDA:') {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.rdaNumber };
        else if (!belowCell || !belowCell.v) ws[belowCellAddr] = { t: 's', v: data.rdaNumber };
      } else if (cleanUpper.includes('REQUISITANTE') || cleanUpper.includes('REQUESTOR')) {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.requestor };
      } else if (cleanUpper === 'DATA:' || cleanUpper === 'DATA' || cleanUpper === 'DATE:') {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.date };
      } else if (cleanUpper.includes('PROJETO') || cleanUpper.includes('PROJECT')) {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.project };
      } else if (cleanUpper.includes('FORNECEDOR') || cleanUpper.includes('SUPPLIER')) {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.supplierName || '' };
      } else if (cleanUpper.includes('LOCAL DE COMPRA') || cleanUpper.includes('PURCHASE SITE')) {
        if (!nextCell || !nextCell.v) ws[nextCellAddr] = { t: 's', v: data.purchaseSite || '' };
      }
    }
  }

  // 2. Localizar linha de cabeçalho da tabela de materiais
  let headerRow = -1;
  let colItem = -1;
  let colPart = -1;
  let colDesc = -1;
  let colQty = -1;
  let colUnit = -1;
  let colPrice = -1;
  let colTotal = -1;

  for (let R = range.s.r; R <= Math.min(range.e.r, 35); ++R) {
    let matches = 0;
    for (let C = range.s.c; C <= range.e.c; ++C) {
      const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
      if (!cell || typeof cell.v !== 'string') continue;
      const cv = cell.v.toUpperCase();
      if (cv.includes('DESCRI') || cv.includes('MATERIAL') || cv.includes('SHORT TEXT')) {
        colDesc = C;
        matches++;
      } else if (cv.includes('PART') || cv.includes('P/N') || cv.includes('N.S') || cv.includes('CÓDIGO')) {
        colPart = C;
        matches++;
      } else if (cv.includes('QTD') || cv.includes('QUANT') || cv.includes('QTY')) {
        colQty = C;
        matches++;
      } else if (cv.includes('UN') || cv.includes('U.M') || cv.includes('UNIT')) {
        colUnit = C;
        matches++;
      } else if (cv.includes('PREÇO') || cv.includes('PRICE') || cv.includes('VALOR')) {
        colPrice = C;
        matches++;
      } else if (cv.includes('TOTAL')) {
        colTotal = C;
        matches++;
      } else if (cv === 'ITEM' || cv === 'Nº' || cv === 'NO') {
        colItem = C;
        matches++;
      }
    }
    if (matches >= 2) {
      headerRow = R;
      break;
    }
  }

  // Se não encontrou cabeçalho, usa colunas padrão a partir da linha 12
  const startRow = headerRow !== -1 ? headerRow + 1 : 12;
  const actualColItem = colItem !== -1 ? colItem : 0;
  const actualColPart = colPart !== -1 ? colPart : 1;
  const actualColDesc = colDesc !== -1 ? colDesc : 2;
  const actualColQty = colQty !== -1 ? colQty : 3;
  const actualColUnit = colUnit !== -1 ? colUnit : 4;
  const actualColPrice = colPrice !== -1 ? colPrice : 5;
  const actualColTotal = colTotal !== -1 ? colTotal : 6;

  data.items.forEach((item, idx) => {
    const curR = startRow + idx;
    ws[XLSX.utils.encode_cell({ r: curR, c: actualColItem })] = { t: 'n', v: idx + 1 };
    ws[XLSX.utils.encode_cell({ r: curR, c: actualColPart })] = { t: 's', v: item.partNumber || '' };
    ws[XLSX.utils.encode_cell({ r: curR, c: actualColDesc })] = { t: 's', v: item.description };
    ws[XLSX.utils.encode_cell({ r: curR, c: actualColQty })] = { t: 'n', v: item.quantity };
    ws[XLSX.utils.encode_cell({ r: curR, c: actualColUnit })] = { t: 's', v: item.unit || 'UN' };
    if (item.unitPriceMzn) ws[XLSX.utils.encode_cell({ r: curR, c: actualColPrice })] = { t: 'n', v: item.unitPriceMzn };
    if (item.totalPriceMzn) ws[XLSX.utils.encode_cell({ r: curR, c: actualColTotal })] = { t: 'n', v: item.totalPriceMzn };
  });

  const endRow = Math.max(range.e.r, startRow + data.items.length + 3);
  ws['!ref'] = XLSX.utils.encode_range({ s: range.s, e: { r: endRow, c: Math.max(range.e.c, 10) } });

  return true;
}

export function escapeXml(unsafe: any): string {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Constrói o livro oficial completo com as 6 abas oficiais da RENCO Moçambique (Moz_8130_RDA_AF000.xlsx)
 * com cabeçalhos azul-marinho, formatações de células, bordas, larguras de colunas e fórmulas exatas.
 */
export function buildMasterRdaWorkbook(wb: ExcelJS.Workbook): void {
  wb.creator = 'RENCO MOÇAMBIQUE';
  wb.lastModifiedBy = 'Percélio Raiva (Warehouse Manager)';
  wb.created = new Date();
  wb.modified = new Date();

  // Estilos, Cores e Bordas
  const navyHeader: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF002060' },
  };
  const blueHeader: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1F4E78' },
  };
  const softBlueFill: ExcelJS.FillPattern = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFD9E1F2' },
  };
  const whiteTextBold: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 11,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
  const blackBold: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 10,
    bold: true,
    color: { argb: 'FF000000' },
  };
  const blackRegular: Partial<ExcelJS.Font> = {
    name: 'Calibri',
    size: 10,
    color: { argb: 'FF000000' },
  };
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFB0C4DE' } },
    left: { style: 'thin', color: { argb: 'FFB0C4DE' } },
    bottom: { style: 'thin', color: { argb: 'FFB0C4DE' } },
    right: { style: 'thin', color: { argb: 'FFB0C4DE' } },
  };
  const darkBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF000000' } },
    left: { style: 'thin', color: { argb: 'FF000000' } },
    bottom: { style: 'thin', color: { argb: 'FF000000' } },
    right: { style: 'thin', color: { argb: 'FF000000' } },
  };

  // 1. FOLHA RDA
  const wsRDA = wb.addWorksheet('RDA', { views: [{ showGridLines: true }] });
  wsRDA.columns = [
    { width: 4 },  // A
    { width: 8 },  // B (ITEM)
    { width: 42 }, // C (DESCRIPTION)
    { width: 24 }, // D (VALUE / SITE / RDA NO)
    { width: 26 }, // E (MANUF CODE)
    { width: 60 }, // F (JDE Description)
    { width: 9 },  // G
    { width: 10 }, // H
    { width: 10 }, // I (QTY)
    { width: 10 }, // J (UNIT)
    { width: 30 }, // K (NOTES / REQUESTER)
    { width: 24 }, // L (SUPPLIER ITEM CODE)
    { width: 18 }, // M (PRICE)
    { width: 12 }, // N (CURRENCY)
  ];

  // Título Cabeçalho
  wsRDA.getCell('B2').value = 'RENCO MOÇAMBIQUE, LIMITADA';
  wsRDA.getCell('B2').font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FF002060' } };

  // Country & Company
  wsRDA.getCell('C4').value = 'Country:';
  wsRDA.getCell('C4').font = blackBold;
  wsRDA.getCell('E4').value = 'Mozambique';
  wsRDA.getCell('E4').font = blackRegular;

  wsRDA.getCell('J4').value = 'Company:';
  wsRDA.getCell('J4').font = blackBold;
  wsRDA.getCell('L4').value = 'RENCOTEK LDA-085';
  wsRDA.getCell('L4').font = blackRegular;

  // Project
  wsRDA.getCell('J5').value = 'Project:';
  wsRDA.getCell('J5').font = blackBold;
  wsRDA.getCell('L5').value = '8900 - MANUTENZ. MEZZI CABO DELGADO';
  wsRDA.getCell('L5').font = blackRegular;

  // Banner
  wsRDA.mergeCells('C8:N8');
  const bannerCell = wsRDA.getCell('C8');
  bannerCell.value = 'REQUEST FOR PURCHASE - RDA';
  bannerCell.fill = navyHeader;
  bannerCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
  bannerCell.alignment = { horizontal: 'center', vertical: 'middle' };
  wsRDA.getRow(8).height = 24;

  // Info Block 1 (Esquerda)
  const leftLabels = [
    { row: 10, label: 'AREA / SITE', defaultVal: 'PB - Pemba' },
    { row: 11, label: 'To:', defaultVal: 'LUCA CASOLI' },
    { row: 12, label: 'RDA n° (put only number)', defaultVal: 46 },
    { row: 13, label: 'DATE', defaultVal: new Date(), numFmt: 'dd/mm/yyyy' },
    { row: 14, label: 'Required On Site DATE', defaultVal: new Date(), numFmt: 'dd/mm/yyyy' },
  ];

  leftLabels.forEach((item) => {
    const lbl = wsRDA.getCell('C' + item.row);
    lbl.value = item.label;
    lbl.font = blackBold;
    lbl.fill = softBlueFill;
    lbl.border = darkBorder;
    lbl.alignment = { vertical: 'middle' };

    const val = wsRDA.getCell('D' + item.row);
    val.value = item.defaultVal;
    val.font = blackRegular;
    val.border = darkBorder;
    val.alignment = { vertical: 'middle' };
    if (item.numFmt) val.numFmt = item.numFmt;
    wsRDA.getRow(item.row).height = 20;
  });

  // Info Block 2 (Direita)
  const rightLabels = [
    { row: 10, label: 'REQUESTER', defaultVal: 'ALESSANDRO RIU' },
    { row: 11, label: 'S/N°:', defaultVal: 'N/A' },
    { row: 12, label: 'JDE COMMODITY TYPE', defaultVal: 'CONSUMABLES' },
    { row: 13, label: 'JDE COMMODITY CODE', defaultVal: 'OTHER CONSUMABLES - I0300242-001EA' },
    { row: 14, label: 'INTEGRA ASSET N°', defaultVal: 'N/A' },
    { row: 15, label: 'MACHINE MANUFACTURER', defaultVal: 'N/A' },
    { row: 16, label: 'MACHINE MODEL', defaultVal: 'N/A' },
    { row: 17, label: 'YEAR OF COSTRUCTION', defaultVal: 'N/A' },
    { row: 18, label: 'SCOPE OF PURCHASE', defaultVal: 'WC - Workshop Consumables' },
  ];

  rightLabels.forEach((item) => {
    const lbl = wsRDA.getCell('J' + item.row);
    lbl.value = item.label;
    lbl.font = blackBold;
    lbl.fill = softBlueFill;
    lbl.border = darkBorder;
    lbl.alignment = { vertical: 'middle' };

    const val = wsRDA.getCell('K' + item.row);
    val.value = item.defaultVal;
    val.font = blackRegular;
    val.border = darkBorder;
    val.alignment = { vertical: 'middle' };
    wsRDA.getRow(item.row).height = 20;
  });

  // Cabeçalhos Tabela (Linha 20)
  const headers = [
    { col: 'B', title: 'ITEM', align: 'center' as const },
    { col: 'C', title: 'DESCRIPTION', align: 'left' as const },
    { col: 'E', title: 'MANUFACTURER PRODUCT CODE', align: 'left' as const },
    { col: 'F', title: 'JDE Description', align: 'left' as const },
    { col: 'I', title: 'QTY', align: 'center' as const },
    { col: 'J', title: 'Unit of Measure', align: 'center' as const },
    { col: 'K', title: 'NOTES', align: 'left' as const },
    { col: 'L', title: 'SUPPLIER ITEM CODE', align: 'left' as const },
    { col: 'M', title: 'NET UNIT PRICE', align: 'right' as const },
    { col: 'N', title: 'CURRENCY', align: 'center' as const },
  ];

  wsRDA.getRow(20).height = 24;
  headers.forEach((h) => {
    const c = wsRDA.getCell(h.col + '20');
    c.value = h.title;
    c.fill = navyHeader;
    c.font = whiteTextBold;
    c.alignment = { horizontal: h.align, vertical: 'middle', wrapText: true };
    c.border = darkBorder;
  });

  // Linhas de Itens (Linhas 21 a 51)
  for (let r = 21; r <= 51; r++) {
    wsRDA.getRow(r).height = 19;
    ['B', 'C', 'E', 'F', 'I', 'J', 'K', 'L', 'M', 'N'].forEach((col) => {
      const c = wsRDA.getCell(col + r);
      c.font = blackRegular;
      c.border = thinBorder;
      c.alignment = { vertical: 'middle' };
      if (['B', 'I', 'J', 'N'].includes(col)) c.alignment.horizontal = 'center';
      if (col === 'M') {
        c.alignment.horizontal = 'right';
        c.numFmt = '#,##0.00';
      }
    });

    const formulaF = `IF(I${r}="","",CONCATENATE($K$14," | RDA_",LEFT($D$10,2),TEXT($D$12,"0000")," | ",$K$15," ",$K$16," ","Year: ",$K$17," S/N: ",$K$11," | ",C${r}," - Code: ",IF(L${r}="",E${r},L${r})," | Category: ",$K$12," | Purchase Scope: ",LEFT($K$18,2)))`;
    wsRDA.getCell('F' + r).value = { formula: formulaF };
  }

  // 2. FOLHA JDE Rda Form
  const wsJDE = wb.addWorksheet('JDE Rda Form', { views: [{ showGridLines: true }] });
  wsJDE.columns = [
    { width: 8 },  // A
    { width: 42 }, // B
    { width: 26 }, // C
    { width: 10 }, // D
    { width: 10 }, // E
    { width: 16 }, // F
    { width: 18 }, // G
    { width: 12 }, // H
    { width: 30 }, // I
    { width: 24 }, // J
  ];

  const jdeHeaders = [
    'ITEM',
    'DESCRIPTION',
    'MANUFACTURER PRODUCT CODE',
    'QTY',
    'UOM',
    'UNIT PRICE',
    'TOTAL PRICE',
    'CURRENCY',
    'NOTES',
    'SUPPLIER ITEM CODE',
  ];
  wsJDE.getRow(1).height = 24;
  jdeHeaders.forEach((th, idx) => {
    const colLetter = String.fromCharCode(65 + idx);
    const c = wsJDE.getCell(colLetter + '1');
    c.value = th;
    c.fill = blueHeader;
    c.font = whiteTextBold;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = darkBorder;
  });

  for (let r = 2; r <= 32; r++) {
    const rdaRow = r + 19;
    wsJDE.getRow(r).height = 19;
    wsJDE.getCell('A' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!B${rdaRow})` };
    wsJDE.getCell('B' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!C${rdaRow})` };
    wsJDE.getCell('C' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!E${rdaRow})` };
    wsJDE.getCell('D' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!I${rdaRow})` };
    wsJDE.getCell('E' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!J${rdaRow})` };
    wsJDE.getCell('F' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!M${rdaRow})` };
    wsJDE.getCell('G' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!I${rdaRow}*RDA!M${rdaRow})` };
    wsJDE.getCell('H' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!N${rdaRow})` };
    wsJDE.getCell('I' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!K${rdaRow})` };
    wsJDE.getCell('J' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!L${rdaRow})` };

    for (let c = 0; c < 10; c++) {
      const colLetter = String.fromCharCode(65 + c);
      const cell = wsJDE.getCell(colLetter + r);
      cell.font = blackRegular;
      cell.border = thinBorder;
      if (['F', 'G'].includes(colLetter)) cell.numFmt = '#,##0.00';
    }
  }

  // 3. FOLHA FORM TO PRINT
  const wsPrint = wb.addWorksheet('FORM TO PRINT', { views: [{ showGridLines: true }] });
  wsPrint.columns = [
    { width: 4 },
    { width: 8 },
    { width: 38 },
    { width: 22 },
    { width: 22 },
    { width: 10 },
    { width: 10 },
    { width: 16 },
    { width: 18 },
    { width: 24 },
  ];

  wsPrint.getCell('B2').value = 'RENCO MOÇAMBIQUE, LIMITADA';
  wsPrint.getCell('B2').font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FF002060' } };
  wsPrint.getCell('B4').value = 'RDA:';
  wsPrint.getCell('B4').font = blackBold;
  wsPrint.getCell('C4').value = { formula: `CONCATENATE("RDA_",LEFT(RDA!$D$10,2),TEXT(RDA!$D$12,"0000"))` };
  wsPrint.getCell('C4').font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF002060' } };

  wsPrint.getCell('G4').value = 'DATE:';
  wsPrint.getCell('G4').font = blackBold;
  wsPrint.getCell('H4').value = { formula: `RDA!$D$13` };
  wsPrint.getCell('H4').numFmt = 'dd/mm/yyyy';

  wsPrint.getCell('B5').value = 'REQUESTER:';
  wsPrint.getCell('B5').font = blackBold;
  wsPrint.getCell('C5').value = { formula: `RDA!$K$10` };

  wsPrint.getCell('G5').value = 'PROJECT:';
  wsPrint.getCell('G5').font = blackBold;
  wsPrint.getCell('H5').value = { formula: `RDA!$L$5` };

  const printHeaders = ['ITEM', 'DESCRIPTION', 'PART NUMBER', 'QTY', 'UNIT', 'UNIT PRICE', 'TOTAL', 'NOTES'];
  wsPrint.getRow(8).height = 22;
  ['B', 'C', 'D', 'F', 'G', 'H', 'I', 'J'].forEach((col, idx) => {
    const c = wsPrint.getCell(col + '8');
    c.value = printHeaders[idx];
    c.fill = navyHeader;
    c.font = whiteTextBold;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = darkBorder;
  });

  for (let r = 9; r <= 38; r++) {
    const rdaRow = r + 12;
    wsPrint.getRow(r).height = 19;
    wsPrint.getCell('B' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!B${rdaRow})` };
    wsPrint.getCell('C' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!C${rdaRow})` };
    wsPrint.getCell('D' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!E${rdaRow})` };
    wsPrint.getCell('F' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!I${rdaRow})` };
    wsPrint.getCell('G' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!J${rdaRow})` };
    wsPrint.getCell('H' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!M${rdaRow})` };
    wsPrint.getCell('I' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!I${rdaRow}*RDA!M${rdaRow})` };
    wsPrint.getCell('J' + r).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!K${rdaRow})` };

    ['B', 'C', 'D', 'F', 'G', 'H', 'I', 'J'].forEach((col) => {
      const cell = wsPrint.getCell(col + r);
      cell.font = blackRegular;
      cell.border = thinBorder;
      if (['H', 'I'].includes(col)) cell.numFmt = '#,##0.00';
    });
  }

  // Assinaturas
  wsPrint.getCell('B40').value = 'Requisitioned by:';
  wsPrint.getCell('B40').font = blackBold;
  wsPrint.getCell('F40').value = 'Warehouse Approval:';
  wsPrint.getCell('F40').font = blackBold;
  wsPrint.getCell('I40').value = 'Management Approval:';
  wsPrint.getCell('I40').font = blackBold;

  // 4. FOLHA SHIPPING MARK
  const wsShip = wb.addWorksheet('SHIPPING MARK', { views: [{ showGridLines: true }] });
  wsShip.columns = [{ width: 20 }, { width: 50 }];
  wsShip.getCell('A2').value = 'RENCO SHIPPING MARK';
  wsShip.getCell('A2').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF002060' } };

  const shipFields = [
    { row: 4, label: 'PROJECT:', f: `RDA!$L$5` },
    { row: 5, label: 'RDA REF:', f: `CONCATENATE("RDA_",LEFT(RDA!$D$10,2),TEXT(RDA!$D$12,"0000"))` },
    { row: 6, label: 'DESTINATION:', f: `RDA!$D$10` },
    { row: 7, label: 'REQUESTER:', f: `RDA!$K$10` },
  ];
  shipFields.forEach((sf) => {
    wsShip.getCell('A' + sf.row).value = sf.label;
    wsShip.getCell('A' + sf.row).font = blackBold;
    wsShip.getCell('B' + sf.row).value = { formula: sf.f };
    wsShip.getCell('B' + sf.row).font = { name: 'Calibri', size: 11, bold: true };
    wsShip.getRow(sf.row).height = 22;
  });

  // 5. FOLHA JDE COMMODITY CODE (9 colunas exatas do modelo)
  const wsCommodity = wb.addWorksheet('JDE COMMODITY CODE', { views: [{ showGridLines: true }] });
  wsCommodity.columns = [
    { width: 24 }, // A: Categorie_Principali
    { width: 48 }, // B: SPARE_PARTS_CODE
    { width: 48 }, // C: CONSUMABLES_CODE
    { width: 48 }, // D: SERVICES_MAINTENANCE_CODE
    { width: 48 }, // E: TOOLS_CODE
    { width: 32 }, // F: SPARE_PARTS_TYPE
    { width: 32 }, // G: CONSUMABLES_TYPE
    { width: 32 }, // H: SERVICES_MAINTENANCE_TYPE
    { width: 32 }, // I: TOOLS_TYPE
  ];
  wsCommodity.getRow(1).height = 24;
  const commHeaders = [
    'Categorie_Principali',
    'SPARE_PARTS_CODE',
    'CONSUMABLES_CODE',
    'SERVICES_MAINTENANCE_CODE',
    'TOOLS_CODE',
    'SPARE_PARTS_TYPE',
    'CONSUMABLES_TYPE',
    'SERVICES_MAINTENANCE_TYPE',
    'TOOLS_TYPE',
  ];
  commHeaders.forEach((t, i) => {
    const col = String.fromCharCode(65 + i);
    const c = wsCommodity.getCell(col + '1');
    c.value = t;
    c.fill = navyHeader;
    c.font = whiteTextBold;
    c.border = darkBorder;
  });

  const sparePartsList = [
    'ALL-TERRAIN MOBILE CRANES - I0300205-010RI',
    'AMBULANCES - I0300201-005RI',
    'ARTICULATED DUMPERS - I0300206-002RI',
    'ASPHALT-LAYING MACHINES - I0300203-003RI',
    'BACKHOE LOADERS - I0300203-016RI',
    'BOX TRAILERS & SEMI-TRAIL. - I0300206-013RI',
    'BRIDGE CRANES - I0300205-002RI',
    'CAR - I0300201-001RI',
    'CARRYDECKS - I0300205-009RI',
    'CATERPILLAR BULLDOZERS - I0300203-001RI',
    'CEMENT INJECTION PUMP - I0300202-006RI',
    'CENTERED TRAILERS & SEMI-TRAIL - I0300206-010RI',
    'CHASSIS CABS - I0300201-006RI',
    'CISTERN TRUCK - I0300206-004RI',
    'COACH AND MINIBUS - I0300201-002RI',
    'COMPACT SKID STEER LOADERS - I0300203-009RI',
    'COMPACT TRACK EXCAVATORS - I0300203-007RI',
    'COMPACT TRACK LOADERS - I0300203-010RI',
    'COMPACTORS - I0300201-011RI',
    'COMPRESSORS - I0300231-202RI',
    'CONCRETE MIXER - I0300202-009RI',
    'CONCRETE MIXER TRUCKS - I0300202-001RI',
    'CONCRETE MIXERS - I0300202-005RI',
    'CONCRETE MIXING SYSTEMS - I0300202-003RI',
    'CONCRETE MOBILE MIXER - I0300202-007RI',
    'CONCRETE PUMP MIXER TRUCK - I0300202-002RI',
    'CONCRETE PUMP TRUCKS - I0300202-008RI',
    'CONVEYORS - I0300203-022RI',
    'CRANE TRUCK - I0300205-001RI',
    'CRAWLER CRANES - I0300205-006RI',
    'DIESEL ELECTRIC SETS - I0300207-001RI',
    'DUMP TRUCK - I0300206-007RI',
    'DUMPER TRUCK - I0300206-001RI',
    'GANTRY CRANE - I0300205-004RI',
    'GENERATORS WITH LIGHT TOWERS - I0300207-003RI',
    'GOLF CART - I0300201-003RI',
    'HARROWS - I0300203-021RI',
    'HEADQUART. VEHICLE PURCHASE - X0100901-003RI',
    'HOISTS - I0300204-008RI',
    'HYDROVOROUS MOTOR PUMPS - I0300207-004RI',
    'JIB CRANE - I0300205-003RI',
    'LEISURE VESSEL > 24MT - I0300223-001RI',
    'LIFT TRUCKS - I0300204-001RI',
    'MATERIAL HANDLER - I0300205-011RI',
    'MILLING MACHINES - I0300203-008RI',
    'MINI CONCRETE MIXERS - I0300202-004RI',
    'MINICOMPACTORS - I0300201-008RI',
    'MINIDUMPERS - I0300206-009RI',
    'MOBILE DIESEL ELECTRIC SETS - I0300207-002RI',
    'MOTOR GRADERS - I0300203-011RI',
    'MOTORBIKE - I0300201-004RI',
    'PALLET TRUCKS - I0300204-007RI',
    'PICK-UP - I0300201-010RI',
    'PLEASURE BOAT FROM 10 TO 24MT - I0300223-002RI',
    'PLEASURE CRAFT < 10MT - I0300223-003RI',
    'REACH STACKER - I0300205-012RI',
    'RIGID FRAME DUMPER - I0300206-003RI',
    'ROAD RECLAIMERS - I0300203-015RI',
    'ROAD ROLLERS < 10 TON - I0300203-018RI',
    'ROAD ROLLERS > 10 TON - I0300203-019RI',
    'ROTATING TELEHANDLERS - I0300204-006RI',
    'ROUGH TERRAIN MOBILE CRANES - I0300205-008RI',
    'SCISSOR ELEVATOR PLATFORMS - I0300204-004RI',
    'SPARE PARTS GENERAL EQUIPMENT - I0300230-900RI',
    'SPECIAL: PILE DRIVERS - I0300203-020RI',
    'TANK TRAILERS & SEMI-TRAILERS - I0300206-011RI',
    'TELESCOPIC ARM ELEV. PLATFORMS - I0300204-003RI',
    'TELESCOPIC BRANDING TAPES - I0300203-023RI',
    'TELESCOPIC LIFTERS - I0300204-005RI',
    'TIPPER DUMPER TRAIL. & SEMI-TR - I0300206-014RI',
    'TOWER CRANE - I0300205-005RI',
    'TRACK EXCAVATORS - I0300203-006RI',
    'TRACK LOADERS - I0300203-013RI',
    'TRACKED OVERHEAD PLATFORMS - I0300204-002RI',
    'TRACTORS - I0300206-005RI',
    'TRAILERS & BOXED SEMI-TRAILERS - I0300206-006RI',
    'TRAILERS & SEMI-TRAIL. W/RAMPS - I0300206-012RI',
    'TRENCHER - I0300203-017RI',
    'TRUCK MOUNTED MOBILE CRANES - I0300205-007RI',
    'TRUCK MOUNTED PLATFORMS - I0300204-009RI',
    'TRUCK WORKSHOP - I0300201-007RI',
    'TRUCKS - I0300206-016RI',
    'TRUCKS WITH DRAWER - I0300206-015RI',
    'VAN TRUCK - I0300206-008RI',
    'VANS - I0300201-009RI',
    'WHEELED BULLDOZERS - I0300203-002RI',
    'WHEELED EXCAVATORS - I0300203-005RI',
    'WHEELED LOADERS - I0300203-014RI',
    'WHEELED MOTORSCRAPERS - I0300203-012RI',
  ];

  const consumablesList = [
    'CUTTING, DRILLING CONSUMABLES - I0300239-007EA',
    'ELECTRIC CONSUMABLES - I0300240-005EA',
    'LUBRICANT AND GREASE - I0300241-002EA',
    'MECHANICAL CONSUMABLES - I0300242-001EA',
    'OTHER CONSUMABLES - I0300242-001EA',
    'WELDING CONSUMABLES - I0300238-007EA',
  ];

  const servicesList = [
    'CERTIFICATION - EQUIPMENT/MACH - I0300236-002',
    'INSTALLATION ASSISTANCE - I0300236-001',
    'MAINT. ASSISTANCE AND SERVICE - I0300236-500',
    'MAINT. BOAT - I0300223-500',
    'MAINT. CAR & COACH - I0300201-500',
    'MAINT. CEMENT CONSTR.MACHINERY - I0300202-500',
    'MAINT. CRANE - I0300205-500',
    'MAINT. ELEVATORS - I0300204-500',
    'MAINT. GENERATOR - I0300207-500',
    'MAINT. IND.MECH.EQ.PURC. - I0300231-500',
    'MAINT. OF MEANS OF TRANSPORT - I0300206-500',
    'MAINT.CIVIL EQUIPMENT PURCHASE - I0300232-500',
    'MAINT.EARTH MOVEMENT MACHINERY - I0300203-500',
    'MAINT.ELECTR.INSTRUM.EQ.PURCH. - I0300233-500',
    'MAINT.GENERAL EQUIPMENT PURCH. - I0300230-500',
    'MAINT.LIFTING & HSE EQ. PURCH. - I0300235-500',
    'MAINT.VARIOUS EQUIPMENT RENTAL - I0300222-500',
    'MANUALS-I0300236-004',
    'VARIOUS SERVICES - I0300236-003',
  ];

  const toolsList = [
    'MECHANICAL TOOLS VARIOUS - I0300231-900EA',
    'GENERAL EQUIPMENT MISCELLANEOU - I0300230-900EA',
    'CIVIL EQ. VARIOUS - I0300232-900EA',
    'ELECTRICAL EQ. VARIOIUS - I0300233-900EA',
  ];

  const categories = ['SPARE_PARTS', 'CONSUMABLES', 'SERVICES_MAINTENANCE', 'TOOLS'];
  const spareTypes = ['CM - Corrective Maintenance', 'PM - Preventive Maintenance', 'ST - Spare Parts Stock'];
  const consTypes = ['EC - Equipment Consumables', 'WC - Workshop Consumables'];
  const servTypes = ['CM - Corrective Maintenance', 'DA - Diagnosis', 'TS - Troubleshooting'];
  const toolTypes = ['ET - Equipment Tools', 'WT - Workshop Tools'];

  const maxRows = Math.max(sparePartsList.length, servicesList.length, consumablesList.length, 4);

  for (let r = 2; r <= maxRows + 1; r++) {
    const idx = r - 2;
    wsCommodity.getRow(r).height = 19;
    const rowVals = [
      categories[idx] || '',
      sparePartsList[idx] || '',
      consumablesList[idx] || '',
      servicesList[idx] || '',
      toolsList[idx] || '',
      spareTypes[idx] || '',
      consTypes[idx] || '',
      servTypes[idx] || '',
      toolTypes[idx] || '',
    ];

    rowVals.forEach((val, c) => {
      const col = String.fromCharCode(65 + c);
      const cell = wsCommodity.getCell(col + r);
      cell.value = val;
      cell.font = blackRegular;
      cell.border = thinBorder;
    });
  }

  // 6. FOLHA Company-Project
  const wsProj = wb.addWorksheet('Company-Project', { views: [{ showGridLines: true }] });
  wsProj.columns = [{ width: 22 }, { width: 35 }, { width: 45 }];
  wsProj.getRow(1).height = 24;
  ['Paesi', 'Company Moz.', 'Commesse Moz.'].forEach((t, i) => {
    const col = String.fromCharCode(65 + i);
    const c = wsProj.getCell(col + '1');
    c.value = t;
    c.fill = navyHeader;
    c.font = whiteTextBold;
    c.border = darkBorder;
  });

  const projRows: [string, string, string][] = [
    ['Italiano', 'CENTRAL SOLAR DE MECUFI-078', '7716-GENERALE MOZAMBICO'],
    ['Albania', 'MOZ ESTATE-084', '7748-TERRENO MURREBUE'],
    ['Armenia', 'RENCOTEK LDA-085', '7775-MOZAMBICO BASE INDUSTRIALE'],
    ['Russia', 'RENCO MOZAMBIQUE LDA-086', '7781-GESTIONE MECUFI BEACH RESORT '],
    ['Denmark', 'RENCO IREM CONSTRUCOES-087', '7835-MANUTENZIONE STRAORDINARIA MECUFI'],
    ['Kazakhstan', 'RENCO ENERGIA-088', '7854-VILLA PEMBA'],
    ['Greece', 'NIASSA SANCTUARY-089', '7865-GEST. PALAZZINA GINGONE'],
    ['Mozambique', 'REAL MOZ LDA-090', '7959-GEST. ITALSEC'],
    ['Congo', 'ITALSEC MOZAMBIQUE LDA-091', '7933-GEST.PALAZZINA HINOS'],
    ['', 'CD PROPERTIES-095', '7966-MAINT PEMBA HANGAR'],
    ['', 'PEMBA BULK TERMINAL-096', '7984-MAINT STRAOR. ALTO GINGONE'],
    ['', '', '7985-TERRENO RENCO IREM PALMA'],
    ['', '', '8058-FIT OUT WORK ALTO GINGONE'],
    ['', '', '8074-INVESTIMENTO NIASSA ECOLODGE'],
    ['', '', '8075-COSTRUZ. CAMPO 1500'],
    ['', '', '8081-COSTRUZ. PBT FASE 1'],
    ['', '', '8092-BASE RENCOTEK PALMA'],
    ['', '', '8095-MANUTENZ. STRAORD. HINOS'],
    ['', '', '8125 ENI ROVUMA CIVIL WORKS& EQUIPM.'],
    ['', '', '8129-CAMPO CCSJV OFF SHORE'],
    ['', '', '8130- CAMPO CCSJV ON SHORE'],
    ['', '', '8143-PRODUZ. CALCESTRUZZO PALMA '],
    ['', '', '8145-GEST. BASE RENCOTEK PALMA'],
    ['', '', '8180-IMPLEMENTAZ. JDE'],
    ['', '', '8156-SVILUPPO HOTEL MAPUTO'],
    ['', '', '8157-SVILUPPO POLO AGROALIM. PEMBA '],
    ['', '', '8158-SVILUPPO ZERUM FARM FOTOVOLT.'],
    ['', '', '8162-GENERALE MOZESTATE'],
    ['', '', '8175-TEMPORARY BUILDING CCS OFF SHORE'],
    ['', '', '8179-TEMPORARY BUILDING CCS ON SHORE'],
    ['', '', '8173-GESTIONE CAMPO 1500 PALMA'],
    ['', '', '8200-GESTIONE PEMBA BULK TERMINAL'],
    ['', '', '8201-GENERALE CD PROPERTIES'],
    ['', '', '8205-MANUTENZ. STRAORD. PBT'],
    ['', '', '8213-GESTIONE IMP. CALCESTRUZZO'],
    ['', '', '8223-PALAZZINA ALTO GINGONE'],
    ['', '', '8224-MANUTENZ. STRAORD. PALAZZ 2'],
    ['', '', '8256-GEST. PALAZZINA 2 ALTO GINGONE'],
    ['', '', '8362-PBT 2a FASE COSTRUZIONE'],
    ['', '', '8340 - EPC ZENUM FARM'],
    ['', '', '8840 - MAPUTO DRAINAGE'],
    ['', '', '8880 - TEMPORARY UTILITIES CCSJV'],
    ['', '', '8900 - MANUTENZ. MEZZI CABO DELGADO'],
  ];

  projRows.forEach((row, idx) => {
    const r = idx + 2;
    wsProj.getRow(r).height = 19;
    row.forEach((v, c) => {
      const col = String.fromCharCode(65 + c);
      const cell = wsProj.getCell(col + r);
      cell.value = v;
      cell.font = blackRegular;
      cell.border = thinBorder;
    });
  });
}

/**
 * Preenche com 100% de precisão visual e de dados o modelo oficial da RDA usando ExcelJS
 */
export async function fillRencoOfficialExcelJS(
  templateBuffer: ArrayBuffer | Uint8Array | null,
  data: RDAExportData
): Promise<Blob> {
  const wb = new ExcelJS.Workbook();

  let loadedSuccessfully = false;
  if (templateBuffer && templateBuffer.byteLength > 0) {
    try {
      await wb.xlsx.load(templateBuffer as any);
      if (wb.getWorksheet('RDA') || wb.worksheets.length >= 1) {
        loadedSuccessfully = true;
      }
    } catch (loadErr) {
      console.warn('Aviso: ao carregar modelo em ExcelJS, reconstruindo modelo mestre:', loadErr);
    }
  }

  if (!loadedSuccessfully) {
    buildMasterRdaWorkbook(wb);
  }

  const wsRDA = wb.getWorksheet('RDA') || wb.worksheets[0];
  if (!wsRDA) {
    throw new Error('Folha RDA não encontrada no ficheiro Excel.');
  }

  const rdaNumeric = parseInt(String(data.rdaNumber || '').replace(/\D/g, ''), 10) || 1;
  const projectNumber = extractProjectNumber(data.project);
  const formattedRdaDate = formatRdaDateOfficial(data.date);

  // Atualizar dados gerais e cabeçalho na folha RDA
  const fullProjectFormatted = formatFullProjectCodeAndName(data.project);
  wsRDA.getCell('E4').value = data.country || 'Mozambique';
  wsRDA.getCell('L4').value = data.company || 'RENCOTEK LDA-085';
  wsRDA.getCell('L5').value = fullProjectFormatted;

  wsRDA.getCell('D10').value = data.areaSite || 'PB - Pemba';
  wsRDA.getCell('D11').value = data.toRecipient || 'LUCA CASOLI';
  wsRDA.getCell('D12').value = rdaNumeric;
  wsRDA.getCell('D13').value = formattedRdaDate;
  if (data.requiredOnSiteDate) {
    wsRDA.getCell('D14').value = formatRdaDateOfficial(data.requiredOnSiteDate, true);
  }

  wsRDA.getCell('K10').value = data.requestor || 'ALESSANDRO RIU';
  wsRDA.getCell('K11').value = data.serialNo || 'N/A';
  wsRDA.getCell('K12').value = data.commodityType || 'CONSUMABLES';
  wsRDA.getCell('K13').value = data.commodityCode || 'OTHER CONSUMABLES - I0300242-001EA';
  wsRDA.getCell('K14').value = data.assetNo || 'N/A';
  wsRDA.getCell('K15').value = data.machineManufacturer || 'N/A';
  wsRDA.getCell('K16').value = data.machineModel || 'N/A';
  wsRDA.getCell('K17').value = data.yearOfConstruction || 'N/A';
  wsRDA.getCell('K18').value = data.scopeOfPurchase || 'WC - Workshop Consumables';

  // Preencher até 30 itens nas linhas 21 a 51
  for (let r = 21; r <= 51; r++) {
    const itemIndex = r - 21;
    const item = data.items[itemIndex];

    if (item) {
      wsRDA.getCell('B' + r).value = itemIndex + 1;
      wsRDA.getCell('C' + r).value = item.description || '';
      wsRDA.getCell('E' + r).value = item.partNumber || '';
      wsRDA.getCell('I' + r).value = Number(item.quantity) || 1;
      wsRDA.getCell('J' + r).value = item.unit || 'UN';
      wsRDA.getCell('K' + r).value = item.observations || '';
      wsRDA.getCell('L' + r).value = item.supplierItemCode || '';
      if (item.unitPriceMzn !== undefined && item.unitPriceMzn !== null && String(item.unitPriceMzn) !== '') {
        wsRDA.getCell('M' + r).value = Number(item.unitPriceMzn);
      } else {
        wsRDA.getCell('M' + r).value = null;
      }
      wsRDA.getCell('N' + r).value = item.currency || 'MZN';
    } else {
      wsRDA.getCell('B' + r).value = null;
      wsRDA.getCell('C' + r).value = null;
      wsRDA.getCell('E' + r).value = null;
      wsRDA.getCell('I' + r).value = null;
      wsRDA.getCell('J' + r).value = null;
      wsRDA.getCell('K' + r).value = null;
      wsRDA.getCell('L' + r).value = null;
      wsRDA.getCell('M' + r).value = null;
      wsRDA.getCell('N' + r).value = null;
    }

    // Preservar/garantir a fórmula exata do código descritivo em F com o ASSET real (K14)
    const formulaF = `IF(I${r}="","",CONCATENATE($K$14," | RDA_",LEFT($D$10,2),TEXT($D$12,"0000")," | ",$K$15," ",$K$16," ","Year: ",$K$17," S/N: ",$K$11," | ",C${r}," - Code: ",IF(L${r}="",E${r},L${r})," | Category: ",$K$12," | Purchase Scope: ",LEFT($K$18,2)))`;
    wsRDA.getCell('F' + r).value = { formula: formulaF };
  }

  // Atualizar também a folha FORM TO PRINT se existir no modelo
  const wsPrint = wb.getWorksheet('FORM TO PRINT');
  if (wsPrint) {
    wsPrint.getCell('C4').value = { formula: 'RDA!E4', result: data.country || 'Mozambique' };
    wsPrint.getCell('H4').value = { formula: 'RDA!L4', result: data.company || 'RENCOTEK LDA-085' };
    wsPrint.getCell('H5').value = { formula: 'RDA!L5', result: data.project || '8900 - MANUTENZ. MEZZI CABO DELGADO' };
    wsPrint.getCell('D9').value = { formula: 'RDA!D10', result: data.areaSite || 'PB - Pemba' };
    wsPrint.getCell('G9').value = { formula: 'RDA!K10', result: data.requestor || 'ALESSANDRO RIU' };
    wsPrint.getCell('D10').value = { formula: 'RDA!D11', result: data.toRecipient || 'LUCA CASOLI' };
    wsPrint.getCell('G10').value = { formula: 'RDA!K11', result: data.serialNo || 'N/A' };
    wsPrint.getCell('D11').value = { formula: 'RDA!D12', result: rdaNumeric };
    wsPrint.getCell('G11').value = { formula: 'RDA!K12', result: data.commodityType || 'CONSUMABLES' };
    wsPrint.getCell('D12').value = { formula: 'RDA!D13', result: data.date || '' };
    wsPrint.getCell('G12').value = { formula: 'RDA!K13', result: data.commodityCode || '' };
    wsPrint.getCell('D13').value = { formula: 'RDA!D14', result: data.requiredOnSiteDate || '' };
    wsPrint.getCell('G13').value = { formula: 'RDA!K14', result: data.assetNo || 'N/A' };
    wsPrint.getCell('G14').value = { formula: 'RDA!K15', result: data.machineManufacturer || 'N/A' };
    wsPrint.getCell('G15').value = { formula: 'RDA!K16', result: data.machineModel || 'N/A' };
    wsPrint.getCell('G16').value = { formula: 'RDA!K17', result: data.yearOfConstruction || 'N/A' };
    wsPrint.getCell('G17').value = { formula: 'RDA!K18', result: data.scopeOfPurchase || 'WC - Workshop Consumables' };

    for (let i = 0; i < 10; i++) {
      const rdaRow = 21 + i;
      const printRow = 20 + i;
      const item = data.items[i];
      if (item) {
        wsPrint.getCell('B' + printRow).value = i + 1;
        wsPrint.getCell('C' + printRow).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!C${rdaRow})`, result: item.description || '' };
        wsPrint.getCell('D' + printRow).value = { formula: `IF(RDA!E${rdaRow}="","",RDA!E${rdaRow})`, result: item.partNumber || '' };
        wsPrint.getCell('E' + printRow).value = { formula: `IF(RDA!I${rdaRow}="","",RDA!I${rdaRow})`, result: Number(item.quantity) || 1 };
        wsPrint.getCell('F' + printRow).value = item.qtyToStock !== undefined && item.qtyToStock !== null ? Number(item.qtyToStock) : 0;
        wsPrint.getCell('G' + printRow).value = { formula: `IF(RDA!J${rdaRow}="","",RDA!J${rdaRow})`, result: item.unit || 'UN' };
        wsPrint.getCell('H' + printRow).value = { formula: `IF(RDA!K${rdaRow}="","",RDA!K${rdaRow})`, result: item.observations || '' };
      } else {
        wsPrint.getCell('C' + printRow).value = { formula: `IF(RDA!C${rdaRow}="","",RDA!C${rdaRow})` };
        wsPrint.getCell('D' + printRow).value = { formula: `IF(RDA!E${rdaRow}="","",RDA!E${rdaRow})` };
        wsPrint.getCell('E' + printRow).value = { formula: `IF(RDA!I${rdaRow}="","",RDA!I${rdaRow})` };
        wsPrint.getCell('F' + printRow).value = null;
        wsPrint.getCell('G' + printRow).value = { formula: `IF(RDA!J${rdaRow}="","",RDA!J${rdaRow})` };
        wsPrint.getCell('H' + printRow).value = { formula: `IF(RDA!K${rdaRow}="","",RDA!K${rdaRow})` };
      }
    }
  }

  const outBuffer = await wb.xlsx.writeBuffer();
  return new Blob([outBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function triggerBrowserDownload(blob: Blob, fileName: string) {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Consulta o status do modelo oficial de RDA no servidor
 */
export async function getRdaTemplateStatus(): Promise<{ hasTemplate: boolean; template: any | null }> {
  try {
    const res = await fetch('/api/rda-template');
    if (!res.ok) return { hasTemplate: false, template: null };
    const data = await res.json();
    return {
      hasTemplate: Boolean(data.hasTemplate),
      template: data.template || null,
    };
  } catch {
    return { hasTemplate: false, template: null };
  }
}

/**
 * Carrega e grava o ficheiro modelo oficial (.xlsx) no servidor
 */
export async function uploadRdaTemplate(
  file: File,
  uploadedBy?: string
): Promise<{ success: boolean; message: string; template?: any }> {
  try {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const base64 = (reader.result as string) || '';
          const res = await fetch('/api/rda-template', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileBase64: base64,
              fileName: file.name,
              uploadedBy: uploadedBy || 'Percélio Raiva (Warehouse Manager)',
            }),
          });
          const data = await res.json();
          resolve(data);
        } catch (err: any) {
          reject(err);
        }
      };
      reader.onerror = () => reject(new Error('Falha ao ler o ficheiro no navegador.'));
      reader.readAsDataURL(file);
    });
  } catch (err: any) {
    return { success: false, message: err.message || 'Erro ao carregar modelo.' };
  }
}

/**
 * Remove o modelo oficial de RDA do servidor
 */
export async function deleteRdaTemplate(): Promise<{ success: boolean; message: string }> {
  try {
    const res = await fetch('/api/rda-template', { method: 'DELETE' });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { success: false, message: err.message };
  }
}

/**
 * Gera e descarrega a RDA em Excel:
 * Garante 100% de fidelidade ao modelo original com todas as 6 abas, cores azul-marinho, fórmulas e logotipos.
 */
export async function generateAndDownloadRDAExcel(
  data: RDAExportData,
  customFileName?: string
): Promise<{ success: boolean; usedTemplate: boolean; fileName: string }> {
  const targetFileName = computeOfficialRdaFileName(data, customFileName);

  let templateBuffer: ArrayBuffer | null = null;
  try {
    const templateRes = await fetch('/api/rda-template/download');
    if (templateRes.ok) {
      templateBuffer = await templateRes.arrayBuffer();
    } else {
      const publicRes = await fetch('/modelo_oficial_rda.xlsx');
      if (publicRes.ok) {
        templateBuffer = await publicRes.arrayBuffer();
      }
    }
  } catch (err) {
    console.warn('Aviso: falha ao descarregar ficheiro modelo, usando motor mestre integrado:', err);
  }

  try {
    const filledBlob = await fillRencoOfficialExcelJS(templateBuffer, data);
    triggerBrowserDownload(filledBlob, targetFileName);
    return { success: true, usedTemplate: true, fileName: targetFileName };
  } catch (err: any) {
    console.error('Erro ao gerar RDA com ExcelJS:', err);
    throw err;
  }
}

/**
 * Extrai o identificador oficial da RDA com o prefixo de letras (PB, AF, MP) e número de 3 dígitos
 * Ex: PB046, AF012, MP005
 */
export function computeRdaIdentifier(data: RDAExportData): string {
  const rawRda = String(data.rdaNumber || '1').trim();
  const rawUpper = rawRda.toUpperCase();

  // Verifica se o texto do número de RDA já contém explicitamente o prefixo com letras (PB, AF, MP ou outro)
  const letterMatch = rawUpper.match(/(PB|AF|MP)[\s\-_]*0*(\d+)/);
  if (letterMatch) {
    const letters = letterMatch[1];
    const digits = letterMatch[2];
    return `${letters}${digits.length < 3 ? digits.padStart(3, '0') : digits}`;
  }

  const genericMatch = rawUpper.match(/^([A-Z]{2})[\s\-_]*0*(\d+)/);
  if (genericMatch) {
    const letters = genericMatch[1];
    const digits = genericMatch[2];
    return `${letters}${digits.length < 3 ? digits.padStart(3, '0') : digits}`;
  }

  // Caso contrário, calcula o prefixo a partir da área / site selecionada
  const areaSiteLower = String(data.areaSite || 'pb').toLowerCase();
  const prefix = areaSiteLower.includes('af')
    ? 'AF'
    : areaSiteLower.includes('mp')
    ? 'MP'
    : 'PB';

  const digits = rawRda.replace(/\D/g, '') || '1';
  return `${prefix}${digits.length < 3 ? digits.padStart(3, '0') : digits}`;
}

let cachedLogoBase64: string | null = null;
export async function getOfficialLogoBase64(): Promise<string | null> {
  if (cachedLogoBase64) return cachedLogoBase64;
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch('/renco_logo_official.png');
    if (res.ok) {
      const blob = await res.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          cachedLogoBase64 = reader.result as string;
          resolve(cachedLogoBase64);
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    }
  } catch {}
  return null;
}

/**
 * Gera o documento PDF oficial da RDA no formato de impressão (FORM TO PRINT - Landscape A4)
 */
export async function generateRdaPdfBlob(
  data: RDAExportData,
  logoBase64Param?: string | null
): Promise<Blob> {
  const logo = logoBase64Param || (await getOfficialLogoBase64());
  const JsPDFClass = (jsPDF as any).jsPDF || jsPDF;
  const doc = new JsPDFClass({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const orangeColor: [number, number, number] = [255, 85, 0];
  const darkBoxColor: [number, number, number] = [38, 38, 38];
  const blackColor: [number, number, number] = [0, 0, 0];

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
  if (logo) {
    try {
      doc.addImage(logo, 'PNG', 125, 9, 48, 12);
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
  const rdaNumericStr = String(data.rdaNumber || '1').replace(/\D/g, '') || '1';
  const leftLabels = ['AREA/SITE', 'To:', 'RDA n° (put only number)', 'DATE', 'Required On Site DATE'];
  const leftValues = [
    data.areaSite || 'PB - Pemba',
    data.toRecipient || 'LUCA CASOLI',
    rdaNumericStr,
    data.date || new Date().toLocaleDateString(getActiveLocale()),
    data.requiredOnSiteDate || '',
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
  const itemsList = Array.isArray(data.items) ? data.items : [];
  for (let i = 0; i < 10; i++) {
    const item = itemsList[i];
    tableBody.push([
      String(i + 1),
      item ? item.description : '',
      item ? item.partNumber || '' : '',
      item ? String(item.quantity) : '',
      item ? String(item.qtyToStock !== undefined ? item.qtyToStock : 0) : '0',
      item ? item.unit || 'UN' : '',
      item ? item.observations || '' : '',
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
      console.warn('Erro em autoTable no PDF:', tableErr);
    }
  }

  // 4. Rodapé e Assinaturas
  const autoTableFinalY = (doc as any).lastAutoTable?.finalY || 160;
  const finalY = Math.max(autoTableFinalY + 2, 162);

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

  // Note Box
  doc.rect(184, finalY, 104, 30);
  doc.text('Note:', 186, finalY + 7);

  return doc.output('blob');
}

/**
 * Gera o ficheiro Excel oficial como Blob
 */
export async function generateRdaExcelBlob(data: RDAExportData): Promise<Blob> {
  let templateBuffer: ArrayBuffer | null = null;
  try {
    const templateRes = await fetch('/api/rda-template/download');
    if (templateRes.ok) {
      templateBuffer = await templateRes.arrayBuffer();
    } else {
      const publicRes = await fetch('/modelo_oficial_rda.xlsx');
      if (publicRes.ok) {
        templateBuffer = await publicRes.arrayBuffer();
      }
    }
  } catch (err) {
    console.warn('Aviso ao descarregar ficheiro modelo para Blob:', err);
  }

  return fillRencoOfficialExcelJS(templateBuffer, data);
}

/**
 * Gera e descarrega automaticamente o pacote compactado (.ZIP) com a pasta/ficheiro contendo:
 * 1. O ficheiro Excel (.xlsx) no modelo oficial
 * 2. O ficheiro PDF (.pdf) no formato de impressão oficial (FORM TO PRINT)
 * 
 * Nome da pasta/ZIP: <nr_de_rda>_<numero_do_projecto>.zip
 * Exemplo: PB046_8900.zip (se for PB), AF012_8130.zip (se for AF), MP005_8900.zip (se for MP)
 */
export async function generateAndDownloadRdaZipPackage(
  data: RDAExportData,
  logoBase64Param?: string | null
): Promise<{ success: boolean; zipFileName: string; folderName: string; excelFileName: string; pdfFileName: string }> {
  const rdaIdentifier = computeRdaIdentifier(data); // ex: PB046, AF012, MP005
  const projectNumber = extractProjectNumber(data.project); // ex: 8900

  // Nome da pasta / ficheiro ZIP: <nr_de_rda>_<numero_do_projecto>.zip (ex: PB046_8900.zip)
  const folderName = `${rdaIdentifier}_${projectNumber}`;
  const zipFileName = `${folderName}.zip`;

  // Nomes dos ficheiros no interior da pasta
  const excelFileName = `${rdaIdentifier}_${projectNumber}.xlsx`;
  const pdfFileName = `${rdaIdentifier}_${projectNumber}.pdf`;

  try {
    // 1. Gera Excel e PDF em paralelo para máxima velocidade (<100ms)
    const [excelBlob, pdfBlob] = await Promise.all([
      generateRdaExcelBlob(data),
      generateRdaPdfBlob(data, logoBase64Param),
    ]);

    // 2. Cria o arquivo ZIP estruturado como Pasta de Ficheiros contendo:
    // - Apenas Excel (.xlsx)
    // - Apenas PDF de Impressão (.pdf)
    const zip = new JSZip();
    zip.file(excelFileName, excelBlob);
    zip.file(pdfFileName, pdfBlob);

    const zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    // 3. Dispara o download automático no navegador
    triggerBrowserDownload(zipBlob, zipFileName);

    return {
      success: true,
      zipFileName,
      folderName,
      excelFileName,
      pdfFileName,
    };
  } catch (err: any) {
    console.error('Erro ao gerar pacote ZIP da RDA:', err);
    throw err;
  }
}

/**
 * Guarda diretamente como Pasta Real no Sistema de Ficheiros do Computador (Windows / Mac) sem ZIP.
 * Cria a pasta nativa com o nome: <nr_de_rda>_<numero_do_projecto> (ex: PB046_8900)
 * e escreve dentro dela:
 * - Apenas Excel (.xlsx)
 * - Apenas PDF de Impressão (.pdf)
 */
export async function saveRdaToNativeFolder(
  data: RDAExportData,
  logoBase64Param?: string | null
): Promise<{ success: boolean; folderName: string; excelFileName: string; pdfFileName: string }> {
  const rdaIdentifier = computeRdaIdentifier(data);
  const projectNumber = extractProjectNumber(data.project);

  const folderName = `${rdaIdentifier}_${projectNumber}`;
  const excelFileName = `${rdaIdentifier}_${projectNumber}.xlsx`;
  const pdfFileName = `${rdaIdentifier}_${projectNumber}.pdf`;

  const [excelBlob, pdfBlob] = await Promise.all([
    generateRdaExcelBlob(data),
    generateRdaPdfBlob(data, logoBase64Param),
  ]);

  if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
    try {
      // Abre o diálogo nativo do Windows / Mac para o utilizador escolher onde criar a pasta
      const parentDirHandle = await (window as any).showDirectoryPicker({
        mode: 'readwrite',
      });

      // Cria a pasta real <nr_de_rda>_<numero_do_projecto> no local escolhido
      const rdaDirHandle = await parentDirHandle.getDirectoryHandle(folderName, { create: true });

      // 1. Grava o ficheiro Excel dentro da pasta
      const excelFileHandle = await rdaDirHandle.getFileHandle(excelFileName, { create: true });
      const excelWritable = await excelFileHandle.createWritable();
      await excelWritable.write(excelBlob);
      await excelWritable.close();

      // 2. Grava o ficheiro PDF de impressão dentro da pasta
      const pdfFileHandle = await rdaDirHandle.getFileHandle(pdfFileName, { create: true });
      const pdfWritable = await pdfFileHandle.createWritable();
      await pdfWritable.write(pdfBlob);
      await pdfWritable.close();

      return {
        success: true,
        folderName,
        excelFileName,
        pdfFileName,
      };
    } catch (pickerErr: any) {
      if (pickerErr?.name === 'AbortError') {
        throw new Error('Cancelou a seleção da pasta.');
      }
      console.warn('File System Access falhou ou foi cancelado, a recorrer a download duplo direto:', pickerErr);
    }
  }

  // Se o browser não suportar File System Access API ou em iframes restritos, descarrega ambos os ficheiros
  await downloadBothFilesIndividually(data, logoBase64Param);
  return {
    success: true,
    folderName,
    excelFileName,
    pdfFileName,
  };
}

/**
 * Descarrega ambos os ficheiros (Excel + PDF) soltos simultaneamente sem ZIP
 */
export async function downloadBothFilesIndividually(
  data: RDAExportData,
  logoBase64Param?: string | null
): Promise<void> {
  const rdaIdentifier = computeRdaIdentifier(data);
  const projectNumber = extractProjectNumber(data.project);
  const excelFileName = `${rdaIdentifier}_${projectNumber}.xlsx`;
  const pdfFileName = `${rdaIdentifier}_${projectNumber}.pdf`;

  const [excelBlob, pdfBlob] = await Promise.all([
    generateRdaExcelBlob(data),
    generateRdaPdfBlob(data, logoBase64Param),
  ]);

  triggerBrowserDownload(excelBlob, excelFileName);
  await new Promise((r) => setTimeout(r, 300));
  triggerBrowserDownload(pdfBlob, pdfFileName);
}

/**
 * Descarrega apenas o PDF de impressão
 */
export async function downloadRdaPdf(data: RDAExportData, customFileName?: string): Promise<void> {
  const rdaIdentifier = computeRdaIdentifier(data);
  const projectNumber = extractProjectNumber(data.project);
  const fileName = customFileName || `${rdaIdentifier}_${projectNumber}.pdf`;
  const blob = await generateRdaPdfBlob(data);
  triggerBrowserDownload(blob, fileName);
}

export { fillRencoOfficialExcelJS as fillRencoOfficialZip };




