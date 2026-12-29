/**
 * Código Oficial do Google Apps Script v3.2 — EXCLUSIVO Folha de Gestão de Armazém Pemba
 * Inclui módulo "RASTREIO DE RDA" (aba 'RASTREIO RDA' · Destino Final: Armazém Pemba) e suporte a importação de PO em PDF.
 * Para Afungi e Maputo utilize getOfficialAppsScriptCode(warehouseName) (v3.0 padrão, sem RASTREIO RDA).
 */
export const OFFICIAL_APPS_SCRIPT_CODE = `/**
 * RENCO Pemba - Gestão de Stock | Projeto 8900
 * Google Apps Script Web App - Versão v3.2 (EXCLUSIVO FOLHA GESTÃO DE ARMAZÉM PEMBA)
 *
 * NOVIDADES v3.2 (EXCLUSIVO ARMAZÉM PEMBA — IMPORTAÇÃO DE PO EM PDF & RASTREIO DE RDA)
 *  - Suporte nativo para gravação de PO a partir de PDF na aba 'RASTREIO RDA':
 *    • POST action=updateRastreioRDA agora aceita também PO Nº (Coluna D), PO DATE (Coluna E),
 *      SUPPLIER APROV (Coluna I) e PREV ENTREGA (Coluna J) — apenas quando preenchidos (nunca apaga dados existentes com campos vazios).
 *    • Mantém atualização das colunas K (ENTRADA W.H MAPUTO), L (ENTRADA W.H ITALY), M (ENTRADA W.H PEMBA) e O (STATUS).
 *    • NUNCA escreve nas colunas calculadas G (DAYS OF WAITING PO) nem N (PREV VENCIDA).
 *  - Melhoria na atualização da aba 'RDA' (PO DATE, SUPPLIER NAME, UNIT/TOTAL PRICE MZN e EUR sem IVA, ASSET Nº, MACHINE BRAND & MODEL).
 *
 * NOVIDADES v3.1 (EXCLUSIVO ARMAZÉM PEMBA — DESTINO FINAL: PEMBA)
 *  - Suporte nativo para o módulo "RASTREIO DE RDA" na aba 'RASTREIO RDA' (colunas A a O) da folha de Gestão de Armazém Pemba:
 *    • GET ?action=getRastreioRDA  -> lê todas as linhas da aba 'RASTREIO RDA' (colunas A:O) com número de linha real.
 *    • POST action=updateRastreioRDA -> atualiza linhas por Nº RDA + PO Nº (item único ou todos os itens da RDA).
 *  - NOTA: Não é necessário instalar o módulo RASTREIO DE RDA nas folhas de Afungi ou Maputo.
 *
 * NOVIDADES v3.0
 *  - Suporte completo e extração de TIPO DE MANUTENÇÃO (M.PREVENTIVA, M.CORRETIVA, M.OPERAÇAO) na folha SAIDA (Coluna U).
 *  - Relatórios de custos e totais discriminados por mês e por Comessa/Projeto.
 *  - _id (UUID), updatedAt e deleted em TODAS as abas (cada um na sua coluna).
 *  - Eliminação lógica (soft-delete) em todas as abas. O getAll NÃO devolve linhas eliminadas
 *    e devolve deletedIds por aba para o app limpar a cache.
 *  - Edição e eliminação por _id. Só se _id não existir usa-se fallback (Part Number, Nº RDA, etc.).
 *    Cada operação afeta SEMPRE uma única linha.
 *  - Se o registo não for encontrado devolve success:false (nunca "sucesso falso").
 *  - Idempotência: se o _id já existe, não duplica a linha nem soma o stock outra vez.
 *  - Lock: se o servidor estiver ocupado devolve {success:false, error:'busy'} para o app tentar de novo.
 *  - Editar/eliminar Entrada ajusta INPUT / STOCK; operações na folha SAIDA e RDA nunca alteram STOCKS.
 *  - migrateIds: preenche _id e updatedAt nas linhas antigas.
 *
 * INSTRUÇÕES DE IMPLANTAÇÃO
 *  1. Faça uma CÓPIA da folha (Ficheiro > Criar uma cópia) antes de começar.
 *  2. Extensões > Apps Script. Se existir 'macros.gs', apague-o.
 *  3. Ctrl+A no Code.gs, apague, cole este código e guarde (Ctrl+S).
 *  4. Implementar > Gerir implementações > Lápis > Versão: Nova versão > Implementar.
 *  5. Teste: abra o URL /exec?action=ping  -> tem de mostrar "version":"v3.2".
 *  6. Corra a migração uma vez (botão na app, ou /exec?action=migrateIds no navegador).
 */

var VERSION = 'v3.2';
var META = ['_id', 'updatedAt', 'deleted'];
var SHEET_KEYS = ['STOCKS', 'ENTRADAS', 'SAIDA', 'RDA', 'EQUIPAMENTOS', 'USUARIOS'];

var SHEETS_CONFIG = {
  STOCKS: 'STOCKS',
  ENTRADAS: 'ENTRADAS',
  SAIDA: 'SAIDA',
  RDA: 'RDA',
  EQUIPAMENTOS: 'EQU.PB-AF',
  USUARIOS: 'USUARIOS'
};

var HEADERS = {
  STOCKS: [
    'FLEET Nº', 'LOCATION', 'DESCRIPTION / SHORT TEXT', 'BRAND', 'N.S / PART NUMBER',
    'MACHINE BRAND & MODEL', 'INPUT', 'OUTPUT', 'STOCK', 'UN. M', 'STATUS', 'CATEGORIA',
    'UNIT PRICE MZN', 'TOTAL PRICE MZN', 'UNIT PRICE EUR', 'TOTAL PRICE EUR',
    'SUPPLIER', 'CROSS REFERENCE', 'OBSERVATIONS'
  ],
  ENTRADAS: [
    'DATE', 'TYPE OPERATION', 'REQUESTOR', 'Nº RDA', 'Nº PO', 'PROJECT',
    'DESCRIPTION / SHORT TEXT', 'BRAND', 'N.S / PART NUMBER', 'MACHINE BRAND & MODEL',
    'TYPE OF EQUIPMENT', 'QTD', 'UN. M', 'FLEET Nº', 'CATEGORIA', 'LOCATION',
    'UNIT PRICE MZN', 'TOTAL PRICE MZN', 'UNIT PRICE EUR', 'TOTAL PRICE EUR',
    'SUPPLIER', 'COMMESSE MOZ', 'CROSS REFERENCE', 'OBSERVATIONS',
    'REGISTADO POR', 'REGISTADO POR USER', 'REGISTADO EM', 'ULTIMA EDICAO POR', 'ULTIMA EDICAO EM'
  ],
  SAIDA: [
    'DATE', 'ORDEM DE TRABALHO', 'REQUESTOR', 'FLEET Nº', 'ASSET Nº', 'PROJECT C.C', 'COMMESSE MOZ',
    'N.S / PART NUMBER', 'DESCRIPTION / SHORT TEXT', 'BRAND', 'CATEGORIA', 'QTD', 'UN. M',
    'UNIT PRICE MZN', 'TOTAL PRICE MZN', 'UNIT PRICE EUR', 'TOTAL PRICE EUR', 'LOCATION',
    'MACHINE BRAND', 'Nº SAÍDA', 'TIPO DE MANUTENÇÃO', 'OBSERVATIONS',
    'REGISTADO POR', 'REGISTADO POR USER', 'REGISTADO EM', 'ULTIMA EDICAO POR', 'ULTIMA EDICAO EM'
  ],
  RDA: [
    'RDA DATE', 'Nº RDA', 'REQUESTOR', 'PO Nº', 'PO DATE', 'PROJECT',
    'DAYS OF WAITING PO', 'ASSET Nº', 'CLASS RDA', 'DESCRIPTION / SHORT TEXT', 'BRAND',
    'N.S PART NUMBER', 'MACHINE BRAND & MODEL', 'TYPE OF EQUIPMENT', 'FLEET Nº',
    'QTD REQUESTED', 'QTD RECEIVED', 'QTD PENDING', 'UN. M', 'CATEGORIA',
    'SUPPLIER NAME', 'PURCHASE SITE', 'UNIT PRICE MZN', 'TOTAL PRICE MZN',
    'UNIT PRICE EUR', 'TOTAL PRICE EUR', 'STATUS', 'RECEPTION DATE', 'CROSS REFERENCE',
    'DAYS OF WAITING RECEIVED', 'OBSERVATIONS', 'FINAL', 'LOCATION',
    'REGISTADO POR', 'REGISTADO POR USER', 'REGISTADO EM', 'ULTIMA EDICAO POR', 'ULTIMA EDICAO EM'
  ],
  EQUIPAMENTOS: [
    'Type Discription', 'Nº RDA', 'Fleet Nº', 'Asset Nº', 'Brand', 'Model',
    'Plate-Nº', 'Serial-Nº', 'NºMotor', 'Year', 'Condition', 'Current Location'
  ],
  USUARIOS: ['Email', 'Nome', 'Funcao', 'Status']
};

var AUTHOR_COLS = ['REGISTADO POR', 'REGISTADO POR USER', 'REGISTADO EM', 'ULTIMA EDICAO POR', 'ULTIMA EDICAO EM'];
var AUTHOR_CREATE_ONLY_KEYS = { 'REGISTADO POR': 1, 'REGISTADO POR USER': 1, 'REGISTADO EM': 1 };

var FALLBACK = {
  STOCKS:       { primary: ['PN', 'DESC'], secondary: ['DESC', 'FLEET Nº'] },
  ENTRADAS:     { primary: ['PN', 'DESC'], secondary: ['DATE', 'QTD', 'NRDA', 'DESC'] },
  SAIDA:        { primary: ['PN', 'DESC'], secondary: ['DATE', 'QTD', 'ASSET Nº', 'DESC'] },
  RDA:          { primary: ['NRDA'], secondary: ['PN', 'DESC'] },
  EQUIPAMENTOS: { primary: ['FLEET Nº', 'ASSET Nº', 'PLATE-Nº', 'SERIAL-Nº'], secondary: ['ASSET Nº', 'FLEET Nº'] },
  USUARIOS:     { primary: ['EMAIL'], secondary: [] }
};

function norm(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[\\r\\n]+/g, ' ').replace(/\\s+/g, ' ').trim().toUpperCase();
}

var KEY_ALIASES = {
  'REQUISITANTE': 'REQUESTOR',
  'SUPPLIER NAME': 'SUPPLIER', 'SUPPLIERNAME': 'SUPPLIER',
  'PO Nº': 'PO', 'Nº PO': 'PO', 'PO': 'PO',
  'PROJECT C.C': 'PROJECT',
  'RDA DATE': 'DATE', 'RDADATE': 'DATE',
  'Nº RDA': 'NRDA', 'RDA Nº': 'NRDA', 'NR RDA': 'NRDA', 'NºRDA': 'NRDA', 'RDA': 'NRDA',
  'NRDA': 'NRDA', 'N_RDA': 'NRDA', 'RDANUMBER': 'NRDA',
  'PARTNUMBER': 'PN',
  'DESCRICAO': 'DESC', 'DESCRIÇÃO': 'DESC',
  'ASSETNO': 'ASSET Nº', 'ASSET': 'ASSET Nº',
  'FLEETNO': 'FLEET Nº',
  'CATEGORY': 'CATEGORIA',
  'UNIT': 'UN. M', 'UN M': 'UN. M',
  'RECEPTIO DATE': 'RECEPTION DATE', 'RECEPTION DATE': 'RECEPTION DATE', 'RECEPTION_DATE': 'RECEPTION DATE', 'RECEPTIONDATE': 'RECEPTION DATE',
  'DATA RECEPÇÃO': 'RECEPTION DATE', 'DATA RECEPCAO': 'RECEPTION DATE', 'DATA DE RECEPÇÃO': 'RECEPTION DATE', 'DATA DE RECEPCAO': 'RECEPTION DATE',
  'DATA RECEÇÃO': 'RECEPTION DATE', 'DATA DE RECEÇÃO': 'RECEPTION DATE',
  'OBSERVAÇÕES': 'OBSERVATIONS', 'OBSERVACOES': 'OBSERVATIONS', 'OBSERVAÇÃO': 'OBSERVATIONS', 'OBSERVACAO': 'OBSERVATIONS', 'OBS': 'OBSERVATIONS',
  'ORDEM DE TRABALHO': 'ORDEM DE TRABALHO', 'ORDEM TRABALHO': 'ORDEM DE TRABALHO', 'ORDEM\\nTRABALHO': 'ORDEM DE TRABALHO', 'OT': 'ORDEM DE TRABALHO', 'Nº ORDEM DE TRABALHO': 'ORDEM DE TRABALHO', 'TYPE OPERATION': 'ORDEM DE TRABALHO',
  'TIPO DE MANUTENÇÃO': 'TIPO DE MANUTENÇÃO', 'TIPO DE MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPO DE MANUTENÇAO': 'TIPO DE MANUTENÇÃO', 'TIPO MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPO MANUTENÇAO': 'TIPO DE MANUTENÇÃO', 'TIPO \\nMANUTENÇAO': 'TIPO DE MANUTENÇÃO', 'TIPO\\nMANUTENÇAO': 'TIPO DE MANUTENÇÃO', 'TIPOMANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPO_MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'MANUTENÇÃO': 'TIPO DE MANUTENÇÃO', 'MAINTENANCE TYPE': 'TIPO DE MANUTENÇÃO', 'TIPO DE INTERVENÇÃO': 'TIPO DE MANUTENÇÃO', 'TIPO INTERVENCAO': 'TIPO DE MANUTENÇÃO',
  'REGISTADO_POR': 'REGISTADO POR', 'CRIADO POR': 'REGISTADO POR',
  'REGISTADO_POR_USER': 'REGISTADO POR USER', 'CRIADO POR USER': 'REGISTADO POR USER',
  'REGISTADO_EM': 'REGISTADO EM', 'CRIADO EM': 'REGISTADO EM',
  'ÚLTIMA EDIÇÃO POR': 'ULTIMA EDICAO POR', 'ULTIMA EDIÇÃO POR': 'ULTIMA EDICAO POR', 'EDITADO POR': 'ULTIMA EDICAO POR',
  'ÚLTIMA EDIÇÃO EM': 'ULTIMA EDICAO EM', 'ULTIMA EDIÇÃO EM': 'ULTIMA EDICAO EM', 'EDITADO EM': 'ULTIMA EDICAO EM'
};

function fieldKey(h) {
  var n = norm(h);
  if (KEY_ALIASES[n]) return KEY_ALIASES[n];
  if (n.indexOf('PART NUMBER') >= 0 || n.indexOf('P/N') >= 0) return 'PN';
  if (n.indexOf('DESCRIPTION') >= 0) return 'DESC';
  if ((n.indexOf('RECEPT') >= 0 && n.indexOf('DATE') >= 0) || (n.indexOf('DATA') >= 0 && n.indexOf('RECEP') >= 0)) return 'RECEPTION DATE';
  if (n.indexOf('OBSERVA') >= 0) return 'OBSERVATIONS';
  if (n.indexOf('MANUTEN') >= 0 || n.indexOf('MAINTEN') >= 0 || n.indexOf('INTERVEN') >= 0) return 'TIPO DE MANUTENÇÃO';
  if (n.indexOf('ORDEM') >= 0 || n.indexOf('WORK ORDER') >= 0) return 'ORDEM DE TRABALHO';
  return n;
}

function normItem(item) {
  var o = {};
  if (!item || typeof item !== 'object') return o;
  for (var k in item) {
    if (item[k] === undefined) continue;
    o[fieldKey(k)] = item[k];
  }
  return o;
}

function num(v) { return Number(v) || 0; }
function nowIso() { return new Date().toISOString(); }
function newId(prefix) { return prefix + '_' + Utilities.getUuid(); }
function fail(msg, extra) {
  var o = { success: false, error: msg };
  if (extra) for (var k in extra) o[k] = extra[k];
  return o;
}

var DATE_HEADER_SET = {
  'DATE': 1,
  'RDA DATE': 1,
  'PO DATE': 1,
  'RECEPTION DATE': 1,
  'RECEPTIO DATE': 1,
  'RECEPTION_DATE': 1,
  'DATA RECEPÇÃO': 1,
  'DATA RECEPCAO': 1,
  'DATA DE RECEPÇÃO': 1,
  'DATA DE RECEPCAO': 1,
  'DATA RECEÇÃO': 1,
  'DATA DE RECEÇÃO': 1,
  'DATA': 1,
  'DATA SAIDA': 1,
  'DATA SAÍDA': 1,
  'DATA DE SAIDA': 1,
  'DATA DE SAÍDA': 1,
  'DATA DA SAIDA': 1,
  'DATA DA SAÍDA': 1,
  'DATA ENTRADA': 1,
  'DATA DE ENTRADA': 1,
  'MOB DATE': 1,
  'DEMOB DATE': 1,
  'INSURANCE DATE': 1,
  'LAST MOVEMENT': 1
};

function isDateHeaderKey(hkKey, headerName, colIndex, sheetKey) {
  if (colIndex === 0 && (sheetKey === 'SAIDA' || sheetKey === 'ENTRADAS' || sheetKey === 'RDA')) return true;
  var k = norm(hkKey);
  var h = norm(headerName);
  if (k === 'RECEPTION DATE' || (h.indexOf('RECEPT') >= 0 && h.indexOf('DATE') >= 0) || (h.indexOf('DATA') >= 0 && h.indexOf('RECEP') >= 0)) return true;
  return !!(DATE_HEADER_SET[k] || DATE_HEADER_SET[h]);
}

function parseDateParts(dateInput) {
  if (!dateInput && dateInput !== 0) return null;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = ss ? ss.getSpreadsheetTimeZone() : Session.getScriptTimeZone();

  if (dateInput instanceof Date) {
    if (isNaN(dateInput.getTime())) return null;
    var formatted = Utilities.formatDate(dateInput, tz, 'dd/MM/yyyy');
    var fp = formatted.split('/');
    return { day: Number(fp[0]), month: Number(fp[1]), year: Number(fp[2]) };
  }

  if (typeof dateInput === 'number' && !isNaN(dateInput)) {
    if (dateInput > 10000 && dateInput < 100000) {
      var epoch = new Date(Date.UTC(1899, 11, 30));
      var dEx = new Date(epoch.getTime() + dateInput * 86400000);
      return { day: dEx.getUTCDate(), month: dEx.getUTCMonth() + 1, year: dEx.getUTCFullYear() };
    }
    if (dateInput > 100000000) {
      var dTs = new Date(dateInput);
      if (!isNaN(dTs.getTime())) {
        var fTs = Utilities.formatDate(dTs, tz, 'dd/MM/yyyy');
        var fpTs = fTs.split('/');
        return { day: Number(fpTs[0]), month: Number(fpTs[1]), year: Number(fpTs[2]) };
      }
    }
    return null;
  }

  var s = String(dateInput).trim();
  if (!s || s === '-' || s === '--' || s === '.' || s === 'N/A' || s === 'na' || s === 'null' || s === 'undefined') return null;

  if (s.indexOf('T') >= 0) {
    s = s.split('T')[0].trim();
  } else if (s.indexOf(' ') >= 0) {
    var partsSp = s.split(' ');
    var firstTok = partsSp[0].trim();
    if ((firstTok.indexOf('/') >= 0 || firstTok.indexOf('-') >= 0 || firstTok.indexOf('.') >= 0) && !/^[A-Za-zçÇ\\.]+$/.test(partsSp[1] || '')) {
      s = firstTok;
    }
  }

  var m;
  if ((m = s.match(/^(\\d{1,2})[\\/\\-\\.](\\d{1,2})[\\/\\-\\.](\\d{2,4})$/))) {
    var day = Number(m[1]), month = Number(m[2]), yr = Number(m[3]);
    if (yr < 100) yr += (yr > 50 ? 1900 : 2000);
    if (month > 12 && day <= 12) { var tmp = day; day = month; month = tmp; }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { day: day, month: month, year: yr };
  }
  if ((m = s.match(/^(\\d{4})[\\/\\-\\.](\\d{1,2})[\\/\\-\\.](\\d{1,2})$/))) {
    var yrY = Number(m[1]), moY = Number(m[2]), dayY = Number(m[3]);
    if (moY >= 1 && moY <= 12 && dayY >= 1 && dayY <= 31) return { day: dayY, month: moY, year: yrY };
  }
  if ((m = s.match(/^(\\d{1,2})[\\/\\-\\.\\s]+([A-Za-zçÇ\\.]+?)[\\/\\-\\.\\s]+(\\d{2,4})$/))) {
    var monthMap = {
      'jan': 1, 'jan.': 1, 'janeiro': 1, 'january': 1,
      'fev': 2, 'fev.': 2, 'fevereiro': 2, 'feb': 2, 'feb.': 2, 'february': 2,
      'mar': 3, 'mar.': 3, 'março': 3, 'marco': 3, 'march': 3,
      'abr': 4, 'abr.': 4, 'abril': 4, 'apr': 4, 'apr.': 4, 'april': 4,
      'mai': 5, 'mai.': 5, 'maio': 5, 'may': 5,
      'jun': 6, 'jun.': 6, 'junho': 6, 'june': 6,
      'jul': 7, 'jul.': 7, 'julho': 7, 'july': 7,
      'ago': 8, 'ago.': 8, 'agosto': 8, 'aug': 8, 'aug.': 8, 'august': 8,
      'set': 9, 'set.': 9, 'setembro': 9, 'sep': 9, 'sep.': 9, 'september': 9,
      'out': 10, 'out.': 10, 'outubro': 10, 'oct': 10, 'oct.': 10, 'october': 10,
      'nov': 11, 'nov.': 11, 'novembro': 11, 'november': 11,
      'dez': 12, 'dez.': 12, 'dezembro': 12, 'dec': 12, 'dec.': 12, 'december': 12
    };
    var mo = monthMap[m[2].toLowerCase()];
    var yr2 = Number(m[3]);
    if (yr2 < 100) yr2 += (yr2 > 50 ? 1900 : 2000);
    var day2 = Number(m[1]);
    if (mo && day2 >= 1 && day2 <= 31) return { day: day2, month: mo, year: yr2 };
  }

  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    var fP = Utilities.formatDate(parsed, tz, 'dd/MM/yyyy');
    var fpP = fP.split('/');
    return { day: Number(fpP[0]), month: Number(fpP[1]), year: Number(fpP[2]) };
  }
  return null;
}

function formatRdaDateOfficial(dateInput) {
  if (!dateInput && dateInput !== 0) return '';
  var p = parseDateParts(dateInput);
  if (!p) {
    var s = String(dateInput).trim();
    if (!s || s === '-' || s === '--' || s === '.' || s === 'N/A' || s === 'na' || s === 'null' || s === 'undefined') return '';
    return s;
  }
  var dd = ('0' + p.day).slice(-2);
  var mm = ('0' + p.month).slice(-2);
  var yyyy = String(p.year);
  return dd + '/' + mm + '/' + yyyy;
}

function toSheetDateValue(dateInput) {
  if (dateInput === undefined || dateInput === null || dateInput === '') return '';
  var p = parseDateParts(dateInput);
  if (!p) {
    var s = String(dateInput).trim();
    if (!s || s === '-' || s === '--' || s === '.' || s === 'N/A' || s === 'na' || s === 'null' || s === 'undefined') return '';
    return s;
  }
  return new Date(p.year, p.month - 1, p.day, 12, 0, 0);
}

function formatRowDateColumns(ctx, rowOneBased, key) {
  if (!ctx || !ctx.sheet || rowOneBased <= 0) return;
  var sheetKey = key || mapSheetKey(ctx.sheet.getName()) || '';
  var firstDataRow = ctx.headerIdx + 2;
  var maxRows = Math.max(rowOneBased, ctx.sheet.getMaxRows());
  for (var c = 0; c < ctx.headers.length; c++) {
    if (isDateHeaderKey(ctx.hk[c], ctx.headers[c], c, sheetKey)) {
      ctx.sheet.getRange(rowOneBased, c + 1).setNumberFormat('dd/mm/yyyy');
      if ((sheetKey === 'SAIDA' || sheetKey === 'ENTRADAS' || sheetKey === 'RDA') && maxRows >= firstDataRow) {
        ctx.sheet.getRange(firstDataRow, c + 1, maxRows - firstDataRow + 1, 1).setNumberFormat('dd/mm/yyyy');
      }
    }
  }
}

function formatSheetDateColumns(ctx, key) {
  if (!ctx || !ctx.sheet) return 0;
  var sheetKey = key || mapSheetKey(ctx.sheet.getName()) || '';
  var first = ctx.headerIdx + 1;
  var last = ctx.values.length;
  if (last <= first) return 0;
  var numRows = last - first;
  var maxRows = Math.max(numRows, ctx.sheet.getMaxRows() - first);
  var formattedCols = 0;
  for (var c = 0; c < ctx.headers.length; c++) {
    if (!isDateHeaderKey(ctx.hk[c], ctx.headers[c], c, sheetKey)) continue;
    var colVals = [];
    var changed = false;
    for (var r = first; r < last; r++) {
      var cur = ctx.values[r][c];
      if (cur !== undefined && cur !== null && String(cur).trim() !== '') {
        var dtVal = toSheetDateValue(cur);
        colVals.push([dtVal]);
        if (!(cur instanceof Date)) changed = true;
      } else {
        colVals.push(['']);
      }
    }
    var range = ctx.sheet.getRange(first + 1, c + 1, numRows, 1);
    if (changed) range.setValues(colVals);
    ctx.sheet.getRange(first + 1, c + 1, maxRows, 1).setNumberFormat('dd/mm/yyyy');
    formattedCols++;
  }
  return formattedCols;
}

function extractProjectNumber(projInput) {
  if (!projInput) return '8900';
  var str = String(projInput).trim();
  var match = str.match(/\\b\\d{3,6}\\b/);
  if (match) return match[0];
  var digits = str.replace(/[^\\d]/g, '');
  if (digits) return digits;
  return str.split('-')[0].trim();
}

function computeDaysFromRdaDate(dateStr) {
  if (!dateStr) return '';
  try {
    var d = null;
    var s = String(dateStr).trim();
    var m;
    if ((m = s.match(/^(\\d{1,2})[\\/\\-\\.](\\d{1,2})[\\/\\-\\.](\\d{2,4})$/))) {
      var day = Number(m[1]), month = Number(m[2]), yr = Number(m[3]);
      if (yr < 100) yr += 2000;
      d = new Date(yr, month - 1, day);
    } else if ((m = s.match(/^(\\d{4})[\\/\\-\\.](\\d{1,2})[\\/\\-\\.](\\d{1,2})/))) {
      d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    if (!d || isNaN(d.getTime())) return '';
    return Math.floor(Math.max(0, new Date().getTime() - d.getTime()) / 86400000);
  } catch (e) { return ''; }
}

function stockStatus(n) {
  return n === 0 ? 'STOCK ZERO' : n < 5 ? 'STOCK BAIXO' : n <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO';
}

function createJsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function findSheetFlexible(ss, targetName) {
  if (!ss || !targetName) return null;
  var exact = ss.getSheetByName(targetName);
  if (exact) return exact;
  var sheets = ss.getSheets();
  var t = String(targetName).trim().toUpperCase();
  for (var i = 0; i < sheets.length; i++) {
    var s = sheets[i].getName().trim().toUpperCase();
    if (s === t) return sheets[i];
    if (t === 'SAIDA' && (s === 'SAÍDA' || s === 'SAIDAS' || s === 'SAÍDAS')) return sheets[i];
    if (t === 'RDA' && (s.indexOf('RDA') !== -1 || s.indexOf('PEDIDO') !== -1 || s.indexOf('REQ') !== -1)) return sheets[i];
    if (t === 'EQU.PB-AF' && (s.indexOf('EQU') !== -1 || s.indexOf('FROTA') !== -1)) return sheets[i];
    if (t === 'USUARIOS' && (s === 'UTILIZADORES' || s === 'USERS')) return sheets[i];
  }
  return null;
}

function mapSheetKey(name) {
  var n = norm(name);
  if (!n) return null;
  if (SHEETS_CONFIG[n]) return n;
  if (n === 'STOCK') return 'STOCKS';
  if (n === 'ENTRADA') return 'ENTRADAS';
  if (n === 'SAIDAS' || n === 'SAÍDA' || n === 'SAÍDAS') return 'SAIDA';
  if (n === 'RDAS') return 'RDA';
  if (n.indexOf('EQU') === 0) return 'EQUIPAMENTOS';
  if (n === 'USUARIO' || n === 'USERS' || n === 'UTILIZADORES') return 'USUARIOS';
  for (var i = 0; i < SHEET_KEYS.length; i++) {
    if (norm(SHEETS_CONFIG[SHEET_KEYS[i]]) === n) return SHEET_KEYS[i];
  }
  return null;
}

function detectHeaderRow(values) {
  var maxScan = Math.min(values.length, 10), best = 0, bestScore = -1;
  for (var r = 0; r < maxScan; r++) {
    var score = 0;
    for (var c = 0; c < values[r].length; c++) {
      if (String(values[r][c] || '').trim()) score++;
    }
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

function readCtx(sheet) {
  var values = sheet.getLastRow() > 0 ? sheet.getDataRange().getValues() : [];
  var headerIdx = values.length ? detectHeaderRow(values) : 0;
  var headers = (values[headerIdx] || []).map(function (h) { return String(h || '').trim(); });
  var hk = headers.map(fieldKey);
  var metaCols = [];
  for (var i = 0; i < hk.length; i++) {
    if (hk[i] === '_ID' || hk[i] === 'UPDATEDAT' || hk[i] === 'DELETED') metaCols.push(i);
  }
  return { sheet: sheet, values: values, headerIdx: headerIdx, headers: headers, hk: hk, metaCols: metaCols };
}

function loadCtx(ss, key, createIfMissing) {
  var sheet = findSheetFlexible(ss, SHEETS_CONFIG[key]);
  if (!sheet) {
    if (!createIfMissing) return null;
    sheet = ss.insertSheet(SHEETS_CONFIG[key]);
  }
  if (sheet.getLastRow() === 0) sheet.appendRow(HEADERS[key]);

  var ctx = readCtx(sheet);
  var missing = [];
  if (key === 'ENTRADAS' || key === 'SAIDA' || key === 'RDA') {
    for (var a = 0; a < AUTHOR_COLS.length; a++) {
      if (ctx.hk.indexOf(fieldKey(AUTHOR_COLS[a])) < 0) missing.push(AUTHOR_COLS[a]);
    }
  }
  for (var i = 0; i < META.length; i++) {
    if (ctx.hk.indexOf(fieldKey(META[i])) < 0) missing.push(META[i]);
  }
  if (missing.length) {
    var startCol = ctx.headers.length + 1;
    var needTotalCols = ctx.headers.length + missing.length;
    if (needTotalCols > sheet.getMaxColumns()) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), needTotalCols - sheet.getMaxColumns());
    }
    sheet.getRange(ctx.headerIdx + 1, startCol, 1, missing.length).setValues([missing]);
    var formatRows = Math.max(sheet.getLastRow() + 200, 100);
    sheet.getRange(1, startCol, formatRows, missing.length).setNumberFormat('@');
    ctx = readCtx(sheet);
  }
  return ctx;
}

function isDeletedRow(ctx, r) {
  var c = ctx.hk.indexOf('DELETED');
  if (c < 0) return false;
  var v = norm(ctx.values[r][c]);
  return v === 'TRUE' || v === '1' || v === 'VERDADEIRO' || v === 'YES' || v === 'SIM';
}

function rowHasData(ctx, r) {
  var row = ctx.values[r];
  for (var c = 0; c < row.length; c++) {
    if (ctx.metaCols.indexOf(c) >= 0) continue;
    var v = row[c];
    if (v !== undefined && v !== null && String(v).trim() !== '') return true;
  }
  return false;
}

function findRowById(ctx, id) {
  var c = ctx.hk.indexOf('_ID');
  if (c < 0 || !id) return -1;
  var want = String(id).trim().toUpperCase();
  for (var r = ctx.headerIdx + 1; r < ctx.values.length; r++) {
    if (String(ctx.values[r][c] || '').trim().toUpperCase() === want) return r;
  }
  return -1;
}

function rowToNm(ctx, r) {
  var o = {};
  for (var c = 0; c < ctx.hk.length; c++) {
    if (ctx.hk[c]) o[ctx.hk[c]] = ctx.values[r][c];
  }
  return o;
}

function rowIdOf(ctx, r) {
  var c = ctx.hk.indexOf('_ID');
  return c >= 0 ? String(ctx.values[r][c] || '').trim() : '';
}

function setCell(ctx, r, c, v) {
  if (c < 0) return;
  var sheetKey = ctx.sheet ? (mapSheetKey(ctx.sheet.getName()) || '') : '';
  var rng = ctx.sheet.getRange(r + 1, c + 1);
  if (isDateHeaderKey(ctx.hk[c], ctx.headers[c], c, sheetKey)) {
    var dv = (v !== undefined && v !== null && String(v).trim() !== '') ? toSheetDateValue(v) : '';
    rng.setValue(dv);
    rng.setNumberFormat('dd/mm/yyyy');
    ctx.values[r][c] = dv;
  } else {
    rng.setValue(v);
    ctx.values[r][c] = v;
  }
}

function buildRow(ctx, nm, ov, id, now) {
  var sheetKey = ctx.sheet ? (mapSheetKey(ctx.sheet.getName()) || '') : '';
  var isSaida = sheetKey === 'SAIDA';
  return ctx.headers.map(function (h, i) {
    var k = ctx.hk[i];
    if (k === '_ID') return id;
    if (k === 'UPDATEDAT') return now;
    if (k === 'DELETED') return 'FALSE';
    if ((isSaida && i === 1) || k === 'ORDEM DE TRABALHO') {
      var otVal = (ov && ov['ORDEM DE TRABALHO']) || nm['ORDEM DE TRABALHO'] || nm['TYPE OPERATION'];
      if (otVal !== undefined && otVal !== null && String(otVal).trim() !== '') return otVal;
    }
    if ((isSaida && i === 20) || k === 'TIPO DE MANUTENÇÃO') {
      var tipoVal = (ov && ov['TIPO DE MANUTENÇÃO']) || nm['TIPO DE MANUTENÇÃO'] || nm['TIPO MANUTENÇAO'] || nm['TIPO MANUTENCAO'];
      if (tipoVal !== undefined && tipoVal !== null && String(tipoVal).trim() !== '') return tipoVal;
    }
    var rawVal = (ov && ov[k] !== undefined) ? ov[k] : (nm[k] !== undefined ? nm[k] : '');
    if (isDateHeaderKey(k, h, i, sheetKey) && rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
      return toSheetDateValue(rawVal);
    }
    return rawVal;
  });
}

var SKIP_FIELDS = { '_ID': 1, 'UPDATEDAT': 1, '_UPDATEDAT': 1, 'DELETED': 1, '_DELETED': 1, '_ROWNUMBER': 1, 'ROW_NUMBER': 1, 'DATA': 1 };

function applyFields(ctx, r, nm) {
  for (var k in nm) {
    if (!k || SKIP_FIELDS[k]) continue;
    var c = ctx.hk.indexOf(k);
    if (c >= 0) setCell(ctx, r, c, nm[k]);
  }
}

function stampMeta(ctx, r, id, now) {
  var cId = ctx.hk.indexOf('_ID'), cUp = ctx.hk.indexOf('UPDATEDAT');
  if (cId >= 0 && !String(ctx.values[r][cId] || '').trim()) setCell(ctx, r, cId, id || Utilities.getUuid());
  if (cUp >= 0) setCell(ctx, r, cUp, now);
}

function unwrapData(d) {
  var out = d, guard = 0;
  while (out && typeof out === 'object' && out.data && typeof out.data === 'object' && guard < 3) {
    var merged = {}, k;
    for (k in out) if (k !== 'data') merged[k] = out[k];
    for (k in out.data) merged[k] = out.data[k];
    out = merged;
    guard++;
  }
  return (out && typeof out === 'object') ? out : {};
}

function parseRequest(p) {
  p = p || {};
  var data = unwrapData(p.data || p.payload || {});
  var id = p._id || data._id || data.id || '';
  return {
    raw: p,
    data: data,
    id: String(id || '').trim(),
    sheetName: p.sheetName || p.sheet || data.sheetName || '',
    hints: {
      partNumber: p.partNumber || p.part_number || data['N.S PART NUMBER'] || data['N.S / PART NUMBER'] || data.PN || '',
      nRda: p.n_rda || p.nRda || p.nRDA || p.rdaNo || data.n_rda || data.nRda || data.rdaNo || data['Nº RDA'] || data['RDA'] || '',
      rowNumber: Number(p.row_number || p.rowNumber || data.row_number || data.rowNumber || data._rdaRowNumber || 0) || 0
    }
  };
}

function lookupKey(nm, hints, k) {
  var v;
  if (k === 'PN') v = hints.partNumber || nm.PN;
  else if (k === 'NRDA') v = hints.nRda || nm.NRDA;
  else v = nm[k];
  return norm(v);
}

function findRow(ctx, key, req, nm) {
  var start = ctx.headerIdx + 1, n = ctx.values.length, r, i;
  var rid = findRowById(ctx, req.id);
  if (rid >= 0) return { r: rid, via: 'id', matches: 1 };

  // Se for RDA e tiver rowNumber explícito, confirma se o Nº RDA corresponde (evita linha errada se houver linhas inseridas)
  if (key === 'RDA' && req.hints.rowNumber > 0) {
    var rr = req.hints.rowNumber - 1;
    var wantRdaCheck = norm(req.hints.nRda || nm.NRDA);
    var cNCheck = ctx.hk.indexOf('NRDA');
    if (rr >= start && rr < n && rowHasData(ctx, rr) && !isDeletedRow(ctx, rr)) {
      if (!wantRdaCheck || cNCheck < 0 || norm(ctx.values[rr][cNCheck]) === wantRdaCheck) {
        return { r: rr, via: 'rowNumber_direct', matches: 1 };
      }
    }
  }

  // Fallback por Nº RDA (com desempate por Part Number / Descrição em RDAs com vários itens)
  if (key === 'RDA') {
    var wantRda = norm(req.hints.nRda || nm.NRDA);
    var cN = ctx.hk.indexOf('NRDA');
    if (wantRda && cN >= 0) {
      var rdaCand = [];
      for (r = start; r < n; r++) {
        if (rowHasData(ctx, r) && !isDeletedRow(ctx, r)) {
          var haveRda = norm(ctx.values[r][cN]);
          if (haveRda === wantRda || haveRda.indexOf(wantRda) >= 0 || wantRda.indexOf(haveRda) >= 0) {
            rdaCand.push(r);
          }
        }
      }
      if (rdaCand.length === 1) return { r: rdaCand[0], via: 'rda_number_match', matches: 1 };
      if (rdaCand.length > 1) {
        var wantPn = lookupKey(nm, req.hints, 'PN');
        var cPnR = ctx.hk.indexOf('PN');
        if (wantPn && cPnR >= 0) {
          var pnMatches = rdaCand.filter(function (x) { return norm(ctx.values[x][cPnR]) === wantPn; });
          if (pnMatches.length) rdaCand = pnMatches;
        }
        var wantDesc = lookupKey(nm, req.hints, 'DESC');
        var cDescR = ctx.hk.indexOf('DESC');
        if (rdaCand.length > 1 && wantDesc && cDescR >= 0) {
          var descMatches = rdaCand.filter(function (x) { return norm(ctx.values[x][cDescR]) === wantDesc; });
          if (descMatches.length) rdaCand = descMatches;
        }
        return { r: rdaCand[0], via: 'rda_number_match', matches: rdaCand.length };
      }
    }
  }

  var spec = FALLBACK[key], pk = null, pv = '';
  for (i = 0; i < spec.primary.length; i++) {
    var v = lookupKey(nm, req.hints, spec.primary[i]);
    if (v) { pk = spec.primary[i]; pv = v; break; }
  }
  if (!pk) return null;
  var c = ctx.hk.indexOf(pk);
  if (c < 0) return null;

  var cand = [];
  for (r = start; r < n; r++) {
    if (!rowHasData(ctx, r) || isDeletedRow(ctx, r)) continue;
    if (norm(ctx.values[r][c]) === pv) cand.push(r);
  }
  if (!cand.length) return null;

  for (i = 0; i < spec.secondary.length && cand.length > 1; i++) {
    var sk = spec.secondary[i];
    if (sk === pk) continue;
    var sc = ctx.hk.indexOf(sk), sv = lookupKey(nm, req.hints, sk);
    if (sc < 0 || !sv) continue;
    var svComp = sk === 'DATE' ? formatRdaDateOfficial(sv) : sv;
    var narrowed = cand.filter(function (x) {
      var cellComp = sk === 'DATE' ? formatRdaDateOfficial(ctx.values[x][sc]) : norm(ctx.values[x][sc]);
      return cellComp === svComp;
    });
    if (narrowed.length) cand = narrowed;
  }
  return { r: cand[0], via: 'fallback', matches: cand.length };
}

function adjustStock(ss, nm, dIn, dOut) {
  var pn = norm(nm.PN), desc = norm(nm.DESC);
  if (!pn && !desc) return null;
  if (!dIn && !dOut) return null;

  var ctx = loadCtx(ss, 'STOCKS', true);
  var cPN = ctx.hk.indexOf('PN'), cDesc = ctx.hk.indexOf('DESC');
  var cIn = ctx.hk.indexOf('INPUT'), cOut = ctx.hk.indexOf('OUTPUT');
  var cStock = ctx.hk.indexOf('STOCK'), cStatus = ctx.hk.indexOf('STATUS');
  var found = -1;

  for (var r = ctx.headerIdx + 1; r < ctx.values.length; r++) {
    if (!rowHasData(ctx, r) || isDeletedRow(ctx, r)) continue;
    if (pn) {
      if (cPN >= 0 && norm(ctx.values[r][cPN]) === pn) { found = r; break; }
    } else if (cDesc >= 0 && norm(ctx.values[r][cDesc]) === desc) { found = r; break; }
  }

  var now = nowIso();
  if (found >= 0) {
    var newIn = Math.max(0, (cIn >= 0 ? num(ctx.values[found][cIn]) : 0) + dIn);
    var newOut = Math.max(0, (cOut >= 0 ? num(ctx.values[found][cOut]) : 0) + dOut);
    var st = Math.max(0, newIn - newOut);
    setCell(ctx, found, cIn, newIn);
    setCell(ctx, found, cOut, newOut);
    setCell(ctx, found, cStock, st);
    setCell(ctx, found, cStatus, stockStatus(st));
    stampMeta(ctx, found, '', now);
    return { updatedRow: found + 1, stock: st };
  }
  return null;
}

function syncStockAfterEdit(ss, key, b, a) {
  var oq = num(b.QTD), nq = num(a.QTD);
  var sameKey = (norm(b.PN) || norm(b.DESC)) === (norm(a.PN) || norm(a.DESC));
  if (sameKey) {
    var delta = nq - oq;
    if (!delta) return;
    if (key === 'ENTRADAS') adjustStock(ss, a, delta, 0); else adjustStock(ss, a, 0, delta);
  } else {
    if (key === 'ENTRADAS') { adjustStock(ss, b, -oq, 0); adjustStock(ss, a, nq, 0); }
    else { adjustStock(ss, b, 0, -oq); adjustStock(ss, a, 0, nq); }
  }
}

function entradaOverrides(nm) {
  var qtd = num(nm.QTD), up = num(nm['UNIT PRICE MZN']), ue = num(nm['UNIT PRICE EUR']);
  return {
    DATE: formatRdaDateOfficial(nm.DATE),
    'TYPE OPERATION': nm['TYPE OPERATION'] || 'ENTRADA',
    PROJECT: extractProjectNumber(nm.PROJECT || '8900'),
    QTD: qtd, 'UN. M': nm['UN. M'] || 'UN',
    LOCATION: nm.LOCATION || 'ARMAZÉM PEMBA',
    'UNIT PRICE MZN': up, 'TOTAL PRICE MZN': num(nm['TOTAL PRICE MZN']) || qtd * up,
    'UNIT PRICE EUR': ue, 'TOTAL PRICE EUR': num(nm['TOTAL PRICE EUR']) || qtd * ue
  };
}

function saidaOverrides(nm) {
  var qtd = num(nm.QTD), up = num(nm['UNIT PRICE MZN']), ue = num(nm['UNIT PRICE EUR']);
  var ot = nm['ORDEM DE TRABALHO'] || nm['ORDEM TRABALHO'] || nm.OT || nm['TYPE OPERATION'] || '';
  var tipo = nm['TIPO DE MANUTENÇÃO'] || nm['TIPO MANUTENÇAO'] || nm['TIPO MANUTENCAO'] || nm['TIPO DE MANUTENÇAO'] || nm['TIPO DE MANUTENCAO'] || nm.TIPOMANUTENCAO || nm.MANUTENCAO || '';
  var obs = nm.OBSERVATIONS || nm['OBSERVAÇÕES'] || nm.OBS || '';
  return {
    DATE: formatRdaDateOfficial(nm.DATE),
    'ORDEM DE TRABALHO': ot,
    'TIPO DE MANUTENÇÃO': tipo,
    'TYPE OPERATION': ot,
    PROJECT: extractProjectNumber(nm.PROJECT || '8900'),
    QTD: qtd, 'UN. M': nm['UN. M'] || 'UN',
    'UNIT PRICE MZN': up, 'TOTAL PRICE MZN': num(nm['TOTAL PRICE MZN']) || qtd * up,
    'UNIT PRICE EUR': ue, 'TOTAL PRICE EUR': num(nm['TOTAL PRICE EUR']) || qtd * ue,
    OBSERVATIONS: obs
  };
}

function rdaOverrides(nm) {
  var dateF = formatRdaDateOfficial(nm.DATE);
  var poDateF = nm['PO DATE'] ? formatRdaDateOfficial(nm['PO DATE']) : '';
  var recDateF = nm['RECEPTION DATE'] ? formatRdaDateOfficial(nm['RECEPTION DATE']) : '';
  var qReq = (nm['QTD REQUESTED'] !== undefined && nm['QTD REQUESTED'] !== '') ? nm['QTD REQUESTED']
    : (nm['QTY REQ'] !== undefined ? nm['QTY REQ'] : (num(nm.QTD) || 1));
  var qRec = (nm['QTD RECEIVED'] !== undefined) ? nm['QTD RECEIVED'] : '';
  var qPen = (nm['QTD PENDING'] !== undefined && nm['QTD PENDING'] !== '') ? nm['QTD PENDING'] : (Number(qReq) - (Number(qRec) || 0));
  var machine = nm['MACHINE BRAND & MODEL'] || '';
  if (!machine && (nm.MACHINEMANUFACTURER || nm.MACHINEMODEL)) {
    var mf = nm.MACHINEMANUFACTURER && nm.MACHINEMANUFACTURER !== 'N/A' ? nm.MACHINEMANUFACTURER : '';
    var mm = nm.MACHINEMODEL && nm.MACHINEMODEL !== 'N/A' ? nm.MACHINEMODEL : '';
    machine = mf ? (mm ? mf + ' - ' + mm : mf) : mm;
  }
  var days = nm['DAYS OF WAITING RECEIVED'] !== undefined ? nm['DAYS OF WAITING RECEIVED']
    : (nm['DAYS OF WAITING RECEIVE'] !== undefined ? nm['DAYS OF WAITING RECEIVE'] : computeDaysFromRdaDate(dateF));
  return {
    DATE: dateF,
    'PO DATE': poDateF,
    'RECEPTION DATE': recDateF,
    PROJECT: extractProjectNumber(nm.PROJECT || '8900'),
    'CLASS RDA': nm['CLASS RDA'] || nm.COMMODITYCODE || nm.CATEGORIA || '',
    BRAND: nm.BRAND || '',
    'MACHINE BRAND & MODEL': machine,
    'TYPE OF EQUIPMENT': nm['TYPE OF EQUIPMENT'] || nm.COMMODITYTYPE || '',
    'QTD REQUESTED': qReq, 'QTD RECEIVED': qRec, 'QTD PENDING': qPen,
    'UN. M': nm['UN. M'] || 'UN',
    CATEGORIA: nm.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
    'PURCHASE SITE': nm['PURCHASE SITE'] || 'PEMBA',
    STATUS: nm.STATUS || 'EMITIDA',
    'DAYS OF WAITING RECEIVED': days
  };
}

function addRecord(ss, key, req, prefix, ovFn, afterFn) {
  var ctx = loadCtx(ss, key, true);
  var nm = normItem(req.data);
  if (req.id && findRowById(ctx, req.id) >= 0) {
    return { success: true, duplicatePrevented: true, id: req.id, message: 'Registo já existia' };
  }
  var id = req.id || newId(prefix), now = nowIso();
  ctx.sheet.appendRow(buildRow(ctx, nm, ovFn ? ovFn(nm) : null, id, now));
  var rn = ctx.sheet.getLastRow();
  formatRowDateColumns(ctx, rn, key);
  if (afterFn) afterFn(nm);
  return { success: true, id: id, updatedAt: now, lastRowNumber: rn };
}

function addBatchRDA(ss, req) {
  var rows = (req && req.data && Array.isArray(req.data.rows)) ? req.data.rows : (Array.isArray(req && req.data) ? req.data : []);
  if (!rows.length) return { success: true, count: 0 };
  var added = 0;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i] || {};
    var res = addRecord(ss, 'RDA', {
      data: row,
      id: String(row._id || row.id || '').trim(),
      hints: { partNumber: '', nRda: '', rowNumber: 0 }
    }, 'rda', rdaOverrides, null);
    if (res && res.success) added++;
  }
  return { success: true, count: added };
}

function updateRecord(ss, key, req) {
  var ctx = loadCtx(ss, key, false);
  if (!ctx) return fail('Aba ' + SHEETS_CONFIG[key] + ' não encontrada');
  var data = req.data || {};
  var nm = normItem(data);
  var found = findRow(ctx, key, req, nm);
  if (!found) return fail('Registo não encontrado');

  var r = found.r, now = nowIso(), before = rowToNm(ctx, r);

  // Mapeamento direto + normalizado de headers para atualizar cada campo com base em ctx.headers e ctx.hk
  for (var i = 0; i < ctx.headers.length; i++) {
    var h = ctx.headers[i];
    if (!h) continue;
    var hUpper = String(h).trim().toUpperCase();
    var hkKey = ctx.hk[i];

    var val = undefined;
    if (data[h] !== undefined && String(data[h]).trim() !== '') val = data[h];
    else if (data[hUpper] !== undefined && String(data[hUpper]).trim() !== '') val = data[hUpper];
    else if (hkKey && !SKIP_FIELDS[hkKey] && nm[hkKey] !== undefined && String(nm[hkKey]).trim() !== '') {
      val = nm[hkKey];
    } else {
      if (hkKey === 'PROJECT' && (data.PROJECT !== undefined || data.COMISSA !== undefined || data.project !== undefined)) {
        val = data.PROJECT !== undefined ? data.PROJECT : (data.COMISSA !== undefined ? data.COMISSA : data.project);
      } else if (hUpper === 'Nº RDA' && (data.NRDA !== undefined || data.RDA !== undefined)) {
        val = data.NRDA || data.RDA;
      } else if (hUpper === 'N.S PART NUMBER' && (data.PN !== undefined || data.PART_NUMBER !== undefined || data['N.S / PART NUMBER'] !== undefined)) {
        val = data.PN || data.PART_NUMBER || data['N.S / PART NUMBER'];
      } else if (hUpper === 'DESCRIPTION / SHORT TEXT' && (data.DESC !== undefined || data.DESCRIPTION !== undefined || data.DESCRICAO !== undefined)) {
        val = data.DESC || data.DESCRIPTION || data.DESCRICAO;
      } else if (hUpper === 'QTD RECEIVED' && (data['QTD RECEIVED'] !== undefined || data.qtd !== undefined || data.QTD !== undefined)) {
        val = data['QTD RECEIVED'] !== undefined ? data['QTD RECEIVED'] : (data.qtd !== undefined ? data.qtd : data.QTD);
      } else if (hUpper === 'STATUS' && (data.status !== undefined || data.STATUS !== undefined)) {
        val = data.STATUS || data.status;
      } else if ((hUpper === 'RECEPTION DATE' || hkKey === 'RECEPTION DATE') && (data.receptionDate !== undefined || data['RECEPTION DATE'] !== undefined || data['RECEPTIO DATE'] !== undefined || data['RECEPTIO\\n DATE'] !== undefined || data['DATA RECEPÇÃO'] !== undefined || data['DATA RECEPCAO'] !== undefined || data['DATA DE RECEPÇÃO'] !== undefined || data.DATA_RECEPCAO !== undefined)) {
        val = data['RECEPTION DATE'] || data['RECEPTIO DATE'] || data['RECEPTIO\\n DATE'] || data['DATA RECEPÇÃO'] || data['DATA RECEPCAO'] || data['DATA DE RECEPÇÃO'] || data.receptionDate || data.DATA_RECEPCAO;
      } else if ((hUpper === 'OBSERVATIONS' || hkKey === 'OBSERVATIONS') && (data.observations !== undefined || data.OBSERVATIONS !== undefined || data.obs !== undefined)) {
        var obsCand = data.OBSERVATIONS !== undefined ? data.OBSERVATIONS : (data.observations !== undefined ? data.observations : data.obs);
        val = obsCand !== null && obsCand !== undefined ? String(obsCand).trim() : '';
      } else if (hUpper === 'LOCATION' && (data.location !== undefined || data.LOCATION !== undefined)) {
        val = data.LOCATION || data.location;
      } else if (hUpper === 'BRAND' && (data.brand !== undefined || data.BRAND !== undefined)) {
        val = data.BRAND || data.brand;
      } else if (hUpper === 'SUPPLIER NAME' && (data.SUPPLIER !== undefined || data['SUPPLIER NAME'] !== undefined)) {
        val = data['SUPPLIER NAME'] || data.SUPPLIER;
      } else if (hUpper === 'PO Nº' && (data.PO !== undefined || data['PO Nº'] !== undefined || data['Nº PO'] !== undefined)) {
        val = data['PO Nº'] || data['Nº PO'] || data.PO;
      } else if ((hUpper === 'PO DATE' || hkKey === 'PO DATE') && (data['PO DATE'] !== undefined || data.poDate !== undefined)) {
        val = data['PO DATE'] || data.poDate;
      } else if ((hUpper === 'UNIT PRICE MZN' || hkKey === 'UNIT PRICE MZN') && data['UNIT PRICE MZN'] !== undefined) {
        val = data['UNIT PRICE MZN'];
      } else if ((hUpper === 'TOTAL PRICE MZN' || hkKey === 'TOTAL PRICE MZN') && data['TOTAL PRICE MZN'] !== undefined) {
        val = data['TOTAL PRICE MZN'];
      } else if ((hUpper === 'UNIT PRICE EUR' || hkKey === 'UNIT PRICE EUR') && data['UNIT PRICE EUR'] !== undefined) {
        val = data['UNIT PRICE EUR'];
      } else if ((hUpper === 'TOTAL PRICE EUR' || hkKey === 'TOTAL PRICE EUR') && data['TOTAL PRICE EUR'] !== undefined) {
        val = data['TOTAL PRICE EUR'];
      } else if (hkKey === 'TIPO DE MANUTENÇÃO' && data['TIPO DE MANUTENÇÃO'] === '') {
        val = '';
      } else if (hkKey === 'ORDEM DE TRABALHO' && data['ORDEM DE TRABALHO'] === '') {
        val = '';
      }
    }

    var allowEmptyClear = (key === 'SAIDA' && (hkKey === 'TIPO DE MANUTENÇÃO' || hkKey === 'ORDEM DE TRABALHO')) || (key === 'RDA' && hkKey === 'OBSERVATIONS' && data.OBSERVATIONS === '');
    if (val !== undefined && val !== null && (String(val).trim() !== '' || allowEmptyClear)) {
      if (AUTHOR_CREATE_ONLY_KEYS[hkKey] && String(ctx.values[r][i] || '').trim() !== '') {
        continue;
      }
      if (key === 'RDA' && (i === 0 || hkKey === 'DATE')) {
        if (!data['RDA DATE']) continue;
      }
      if (key === 'RDA' && hkKey === 'PROJECT') {
        val = extractProjectNumber(val);
      }
      if (key === 'RDA' && (hkKey === 'QTD REQUESTED' || hkKey === 'QTD RECEIVED' || hkKey === 'QTD PENDING')) {
        val = Number(val) || 0;
      }
      setCell(ctx, r, i, val);
    }
  }

  if (key === 'RDA') {
    var findRdaCol = function (hdrKey, fallbackIdx) {
      var idxCol = ctx.hk.indexOf(hdrKey);
      if (idxCol >= 0) return idxCol;
      if (hdrKey === 'RECEPTION DATE') {
        for (var hi = 0; hi < ctx.headers.length; hi++) {
          var hn = norm(ctx.headers[hi]);
          if ((hn.indexOf('RECEPT') >= 0 && hn.indexOf('DATE') >= 0) || (hn.indexOf('DATA') >= 0 && hn.indexOf('RECEP') >= 0)) {
            return hi;
          }
        }
      }
      if (hdrKey === 'OBSERVATIONS') {
        for (var oi = 0; oi < ctx.headers.length; oi++) {
          if (norm(ctx.headers[oi]).indexOf('OBSERVA') >= 0) return oi;
        }
      }
      if (fallbackIdx >= 0 && fallbackIdx < ctx.headers.length && !String(ctx.headers[fallbackIdx] || '').trim()) {
        return fallbackIdx;
      }
      return -1;
    };
    var rdaSet = function (hdrKey, fallbackIdx, valToSet) {
      var targetCol = findRdaCol(hdrKey, fallbackIdx);
      if (targetCol >= 0) setCell(ctx, r, targetCol, valToSet);
    };
    var comissaVal = data.PROJECT !== undefined && String(data.PROJECT).trim() !== ''
      ? data.PROJECT
      : (data.COMISSA || data.project || data.comissa);
    if (comissaVal !== undefined && comissaVal !== null && String(comissaVal).trim() !== '') {
      var cleanComissa = extractProjectNumber(comissaVal);
      if (cleanComissa) rdaSet('PROJECT', -1, cleanComissa);
    }
    var qRec = data['QTD RECEIVED'] !== undefined ? data['QTD RECEIVED'] : data.qtd;
    if (qRec !== undefined && qRec !== null && String(qRec).trim() !== '') {
      rdaSet('QTD RECEIVED', -1, Number(qRec) || 0);
    }
    if (data['QTD PENDING'] !== undefined && data['QTD PENDING'] !== null && String(data['QTD PENDING']).trim() !== '') {
      rdaSet('QTD PENDING', -1, Number(data['QTD PENDING']) || 0);
    }
    var statusVal = data.STATUS || data.status;
    if (statusVal) {
      rdaSet('STATUS', -1, String(statusVal).trim());
    }
    var recDateVal = data['RECEPTION DATE'] || data['RECEPTIO DATE'] || data['RECEPTIO\\n DATE'] || data['RECEPTIO \\n DATE'] || data['DATA RECEPÇÃO'] || data['DATA RECEPCAO'] || data['DATA DE RECEPÇÃO'] || data.receptionDate;
    if (recDateVal) {
      rdaSet('RECEPTION DATE', -1, formatRdaDateOfficial(recDateVal));
    }
    var descVal = data['DESCRIPTION / SHORT TEXT'] || data.DESCRIPTION || data.DESC;
    if (descVal) {
      rdaSet('DESC', -1, String(descVal).trim());
    }
    var brandVal = data.BRAND || data.brand;
    if (brandVal) {
      rdaSet('BRAND', -1, String(brandVal).trim());
    }
    var pnVal = data['N.S PART NUMBER'] || data['N.S / PART NUMBER'] || data.PN;
    if (pnVal) {
      rdaSet('PN', -1, String(pnVal).trim());
    }
    if (data.OBSERVATIONS !== undefined || data.observations !== undefined || data.obs !== undefined) {
      var rawObs = data.OBSERVATIONS !== undefined ? data.OBSERVATIONS : (data.observations !== undefined ? data.observations : data.obs);
      var cleanObsVal = rawObs !== null && rawObs !== undefined ? String(rawObs).trim() : '';
      var obsCol = findRdaCol('OBSERVATIONS', -1);
      if (cleanObsVal !== '' && obsCol >= 0) {
        setCell(ctx, r, obsCol, cleanObsVal);
      } else if (data.OBSERVATIONS === '' && obsCol >= 0) {
        setCell(ctx, r, obsCol, '');
      }
    }
    var locVal = data.LOCATION || data.location;
    if (locVal) {
      rdaSet('LOCATION', -1, String(locVal).trim());
    }
  }

  stampMeta(ctx, r, req.id, now);
  if (key === 'ENTRADAS') syncStockAfterEdit(ss, key, before, rowToNm(ctx, r));
  return { success: true, id: rowIdOf(ctx, r), updatedAt: now, updatedRow: r + 1 };
}

function deleteRecord(ss, key, req) {
  var ctx = loadCtx(ss, key, false);
  if (!ctx) return fail('Aba ' + SHEETS_CONFIG[key] + ' não encontrada');
  var nm = normItem(req.data);
  var found = findRow(ctx, key, req, nm);
  if (!found) return fail('Registo não encontrado');

  var r = found.r, now = nowIso();
  if (isDeletedRow(ctx, r)) {
    return { success: true, alreadyDeleted: true, id: rowIdOf(ctx, r) || req.id, updatedAt: now };
  }
  var before = rowToNm(ctx, r);
  setCell(ctx, r, ctx.hk.indexOf('DELETED'), 'TRUE');
  stampMeta(ctx, r, req.id, now);
  if (key === 'ENTRADAS') adjustStock(ss, before, -num(before.QTD), 0);
  return { success: true, id: rowIdOf(ctx, r) || req.id, updatedAt: now, count: 1 };
}

function addStockItem(ss, req) {
  var ctx = loadCtx(ss, 'STOCKS', true);
  var nm = normItem(req.data);
  if (!norm(nm.PN) && !norm(nm.DESC)) return fail('Part Number ou descrição obrigatórios');
  if (req.id && findRowById(ctx, req.id) >= 0) {
    return { success: true, duplicatePrevented: true, id: req.id };
  }
  if (norm(nm.PN)) {
    var existing = findRow(ctx, 'STOCKS', { id: '', hints: { partNumber: '', nRda: '', rowNumber: 0 } }, { PN: nm.PN });
    if (existing) {
      var up = updateRecord(ss, 'STOCKS', { id: rowIdOf(ctx, existing.r), data: req.data, hints: { partNumber: String(nm.PN), nRda: '', rowNumber: 0 } });
      up.upserted = true;
      return up;
    }
  }
  var inV = num(nm.INPUT), outV = num(nm.OUTPUT), stockV = Math.max(0, inV - outV);
  var id = req.id || newId('stk'), now = nowIso();
  var ov = {
    PN: norm(nm.PN), INPUT: inV, OUTPUT: outV, STOCK: stockV, STATUS: nm.STATUS || stockStatus(stockV),
    'UN. M': nm['UN. M'] || 'UN', LOCATION: nm.LOCATION || 'ARMAZÉM PEMBA',
    CATEGORIA: nm.CATEGORIA || 'CONSUMABLES & GENERAL PARTS'
  };
  ctx.sheet.appendRow(buildRow(ctx, nm, ov, id, now));
  return { success: true, id: id, updatedAt: now, lastRowNumber: ctx.sheet.getLastRow() };
}

function upsertUsuario(ss, req) {
  var ctx = loadCtx(ss, 'USUARIOS', true);
  var nm = normItem(req.data);
  var email = String(nm.EMAIL || '').trim();
  if (!email) return fail('E-mail é obrigatório');

  var now = nowIso(), r = findRowById(ctx, req.id);
  if (r < 0) {
    var cE = ctx.hk.indexOf('EMAIL');
    for (var i = ctx.headerIdx + 1; i < ctx.values.length; i++) {
      if (cE >= 0 && rowHasData(ctx, i) && !isDeletedRow(ctx, i) && String(ctx.values[i][cE] || '').trim().toLowerCase() === email.toLowerCase()) { r = i; break; }
    }
  }
  if (r >= 0) {
    applyFields(ctx, r, nm);
    setCell(ctx, r, ctx.hk.indexOf('DELETED'), 'FALSE');
    stampMeta(ctx, r, req.id, now);
    return { success: true, id: rowIdOf(ctx, r), updatedAt: now, saved: true, email: email };
  }
  var id = req.id || newId('usr');
  var ov = { FUNCAO: nm.FUNCAO || 'OPERADOR', STATUS: nm.STATUS || 'Ativo' };
  ctx.sheet.appendRow(buildRow(ctx, nm, ov, id, now));
  return { success: true, id: id, updatedAt: now, saved: true, email: email };
}

function migrateIds(ss) {
  var report = {}, now = nowIso();
  for (var k = 0; k < SHEET_KEYS.length; k++) {
    var key = SHEET_KEYS[k];
    var ctx = loadCtx(ss, key, false);
    if (!ctx) { report[key] = 'aba não encontrada'; continue; }

    var first = ctx.headerIdx + 1, last = ctx.values.length;
    if (last <= first) { report[key] = 0; continue; }

    var cId = ctx.hk.indexOf('_ID'), cUp = ctx.hk.indexOf('UPDATEDAT'), cDel = ctx.hk.indexOf('DELETED');
    var idCol = [], upCol = [], delCol = [], filled = 0;

    for (var r = first; r < last; r++) {
      var has = rowHasData(ctx, r);
      var idv = ctx.values[r][cId], upv = ctx.values[r][cUp], dv = ctx.values[r][cDel];
      if (has && !String(idv || '').trim()) { idv = Utilities.getUuid(); filled++; }
      if (has && !String(upv || '').trim()) upv = now;
      if (has && String(dv === undefined || dv === null ? '' : dv).trim() === '') dv = 'FALSE';
      idCol.push([idv]); upCol.push([upv]); delCol.push([dv]);
    }
    var n = last - first;
    ctx.sheet.getRange(first + 1, cId + 1, n, 1).setNumberFormat('@').setValues(idCol);
    ctx.sheet.getRange(first + 1, cUp + 1, n, 1).setNumberFormat('@').setValues(upCol);
    ctx.sheet.getRange(first + 1, cDel + 1, n, 1).setValues(delCol);
    formatSheetDateColumns(ctx, key);
    report[key] = filled;
  }
  SpreadsheetApp.flush();
  return { success: true, message: 'Migração concluída', filled: report };
}

function formatDatesInAllSheets(ss) {
  var report = {};
  for (var k = 0; k < SHEET_KEYS.length; k++) {
    var key = SHEET_KEYS[k];
    var ctx = loadCtx(ss, key, false);
    if (!ctx) { report[key] = 'aba não encontrada'; continue; }
    report[key] = formatSheetDateColumns(ctx, key);
  }
  SpreadsheetApp.flush();
  return { success: true, message: 'Colunas de data formatadas para dd/mm/yyyy (ex: 13/11/2026).', formattedColumns: report };
}

function formatSaidaDatesOnly(ss) {
  var ctx = loadCtx(ss, 'SAIDA', false);
  if (!ctx) return fail('Aba SAIDA não encontrada');
  var cols = formatSheetDateColumns(ctx, 'SAIDA');
  SpreadsheetApp.flush();
  return { success: true, message: 'Todas as datas da aba SAIDA foram formatadas para dd/mm/yyyy (ex: 13/11/2026).', formattedColumns: { SAIDA: cols } };
}

function setupMissingSheetsAndHeaders(ss) {
  var created = [];
  for (var k = 0; k < SHEET_KEYS.length; k++) {
    var key = SHEET_KEYS[k];
    var existed = !!findSheetFlexible(ss, SHEETS_CONFIG[key]);
    var ctx = loadCtx(ss, key, true);
    if (!existed) {
      ctx.sheet.getRange(1, 1, 1, ctx.headers.length).setFontWeight('bold').setBackground('#f3f4f6');
      created.push(SHEETS_CONFIG[key]);
    }
  }
  return created;
}

function bulkUploadSaidas(ss, req) {
  var sheet = findSheetFlexible(ss, SHEETS_CONFIG['SAIDA']);
  if (!sheet) sheet = ss.insertSheet(SHEETS_CONFIG['SAIDA']);
  var expectedHeaders = [
    'DATE', 'ORDEM DE TRABALHO', 'REQUESTOR', 'FLEET Nº', 'ASSET Nº', 'PROJECT C.C', 'COMMESSE MOZ',
    'N.S / PART NUMBER', 'DESCRIPTION / SHORT TEXT', 'BRAND', 'CATEGORIA', 'QTD', 'UN. M',
    'UNIT PRICE MZN', 'TOTAL PRICE MZN', 'UNIT PRICE EUR', 'TOTAL PRICE EUR', 'LOCATION', 'MACHINE BRAND',
    'Nº SAÍDA', 'TIPO DE MANUTENÇÃO', 'OBSERVATIONS', '_id', 'updatedAt', 'deleted'
  ];

  sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold').setBackground('#f3f4f6');

  var rows = req.data || req.rows || [];
  if (!rows || !rows.length) return { success: true, count: 0 };

  var now = nowIso();
  var matrix = rows.map(function (item, idx) {
    var ot = String(item['ORDEM DE TRABALHO'] || item['Nº ORDEM DE TRABALHO'] || item['ORDEM TRABALHO'] || item['ORDEM\\nTRABALHO'] || item.OT || '').trim();
    var tipo = String(item['TIPO DE MANUTENÇÃO'] || item['TIPO MANUTENCAO'] || item['TIPO MANUTENÇAO'] || item['TIPO \\nMANUTENÇAO'] || item['TIPO DE MANUTENCAO'] || item['TIPO DE MANUTENÇAO'] || '').trim();
    var id = String(item._id || item.id || ('sai_' + (idx + 1) + '_' + Utilities.getUuid()));
    var qVal = Number(item['QTD'] || item['QUANTIDADE'] || 1) || 1;
    var uMzn = Number(item['UNIT PRICE MZN'] || 0) || 0;
    var tMzn = Number(item['TOTAL PRICE MZN'] || (qVal * uMzn)) || 0;
    var uEur = Number(item['UNIT PRICE EUR'] || 0) || 0;
    var tEur = Number(item['TOTAL PRICE EUR'] || (qVal * uEur)) || 0;

    return [
      toSheetDateValue(item.DATE), ot, String(item.REQUESTOR || '').trim(),
      String(item['FLEET Nº'] || '').trim(), String(item['ASSET Nº'] || '').trim(),
      extractProjectNumber(item['PROJECT C.C'] || '8900'), String(item['COMMESSE MOZ'] || '').trim(),
      String(item['N.S / PART NUMBER'] || '').trim(), String(item['DESCRIPTION / SHORT TEXT'] || '').trim(),
      String(item.BRAND || '').trim(), String(item.CATEGORIA || 'CONSUMABLES & GENERAL PARTS').trim(),
      qVal, String(item['UN. M'] || 'UN').trim(), uMzn, tMzn, uEur, tEur,
      String(item.LOCATION || 'ARMAZÉM MAPUTO').trim(), String(item['MACHINE BRAND'] || '').trim(),
      String(item['Nº SAÍDA'] || (idx + 1)).trim(), tipo, String(item.OBSERVATIONS || '').trim(),
      id, now, 'FALSE'
    ];
  });

  var lastRow = sheet.getLastRow();
  if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
  sheet.getRange(2, 1, matrix.length, expectedHeaders.length).setValues(matrix);
  var maxDataRows = Math.max(matrix.length, sheet.getMaxRows() - 1);
  if (maxDataRows > 0) sheet.getRange(2, 1, maxDataRows, 1).setNumberFormat('dd/mm/yyyy');
  SpreadsheetApp.flush();

  return { success: true, count: matrix.length, message: matrix.length + ' saídas carregadas com sucesso.' };
}

function executeAction(ss, action, req) {
  var sheetKey;
  switch (action) {
    case 'addEntrada': case 'ENTRADA': return addRecord(ss, 'ENTRADAS', req, 'ent', entradaOverrides, null);
    case 'addSaida': case 'SAIDA': return addRecord(ss, 'SAIDA', req, 'sai', saidaOverrides, null);
    case 'bulkUploadSaidas': case 'uploadSaidas': case 'syncAllSaidas': return bulkUploadSaidas(ss, req);
    case 'addRDA': case 'RDA': return addRecord(ss, 'RDA', req, 'rda', rdaOverrides, null);
    case 'addBatchRDA': return addBatchRDA(ss, req);
    case 'addStockItem': return addStockItem(ss, req);
    case 'addEquipamento': return addRecord(ss, 'EQUIPAMENTOS', req, 'equ', null, null);
    case 'addUsuario': case 'updateUsuario': return upsertUsuario(ss, req);
    case 'updateRDA': return updateRecord(ss, 'RDA', req);
    case 'updateStockItem': return updateRecord(ss, 'STOCKS', req);
    case 'updateEntrada': return updateRecord(ss, 'ENTRADAS', req);
    case 'updateSaida': return updateRecord(ss, 'SAIDA', req);
    case 'updateEquipamento': return updateRecord(ss, 'EQUIPAMENTOS', req);
    case 'deleteRDA': case 'deleteRecord':
      sheetKey = req.sheetName ? mapSheetKey(req.sheetName) : 'RDA';
      if (!sheetKey) return fail('Aba desconhecida');
      return deleteRecord(ss, sheetKey, req);
    case 'deleteStockItem': return deleteRecord(ss, 'STOCKS', req);
    case 'deleteEntrada': return deleteRecord(ss, 'ENTRADAS', req);
    case 'deleteSaida': return deleteRecord(ss, 'SAIDA', req);
    case 'deleteEquipamento': return deleteRecord(ss, 'EQUIPAMENTOS', req);
    case 'deleteUsuario': return deleteRecord(ss, 'USUARIOS', req);
    case 'migrateIds': return migrateIds(ss);
    case 'formatDates': return formatDatesInAllSheets(ss);
    case 'formatSaidaDates': return formatSaidaDatesOnly(ss);
    case 'ping': return { success: true, version: VERSION, message: 'Google Sheets API Online (' + VERSION + ')', timestamp: nowIso() };
    case 'getAll':
      var s = getSheetData(ss, 'STOCKS'), en = getSheetData(ss, 'ENTRADAS'), sa = getSheetData(ss, 'SAIDA');
      var rd = getSheetData(ss, 'RDA'), eq = getSheetData(ss, 'EQUIPAMENTOS'), us = getSheetData(ss, 'USUARIOS');
      return {
        success: true, version: VERSION, timestamp: nowIso(), spreadsheetName: ss.getName(),
        allSheetsInSpreadsheet: ss.getSheets().map(function (x) { return x.getName(); }),
        detectedSheets: { stocks: s.sheetName, entradas: en.sheetName, saidas: sa.sheetName, rda: rd.sheetName, equipamentos: eq.sheetName, usuarios: us.sheetName },
        counts: { stocks: s.data.length, entradas: en.data.length, saidas: sa.data.length, rda: rd.data.length, equipamentos: eq.data.length, usuarios: us.data.length },
        data: { stocks: s.data, entradas: en.data, saidas: sa.data, rda: rd.data, equipamentos: eq.data, usuarios: us.data },
        deletedIds: { stocks: s.deletedIds, entradas: en.deletedIds, saidas: sa.deletedIds, rda: rd.deletedIds, equipamentos: eq.deletedIds, usuarios: us.deletedIds }
      };
    case 'getSaidas':
      var sd = getSheetData(ss, 'SAIDA');
      return { success: true, sheet: SHEETS_CONFIG['SAIDA'], total: sd.data.length, data: sd.data, deletedIds: sd.deletedIds };
    // === RASTREIO_RDA_POST_START ===
    case 'getRastreioRDA':
      return getRastreioRDAData(ss, req.sheetName);
    case 'updateRastreioRDA':
      return updateRastreioRDARecords(ss, req);
    // === RASTREIO_RDA_POST_END ===
  }
  return fail('Ação POST não reconhecida: ' + action);
}

// === RASTREIO_RDA_MODULE_START ===
// ============================================================
// MÓDULO RASTREIO DE RDA — EXCLUSIVO FOLHA GESTÃO DE ARMAZÉM PEMBA
// Aba 'RASTREIO RDA', Colunas A:O | Destino Final: Pemba
// Escrita estritamente limitada às colunas D, E, I, J (PO, apenas não-vazios) e K, L, M, O (rastreio).
// Colunas calculadas G (DAYS OF WAITING PO) e N (PREV VENCIDA) são APENAS lidas.
// ============================================================
function findRastreioSheet(ss, requestedName) {
  var names = [];
  if (requestedName) names.push(String(requestedName).trim());
  names.push('RASTREIO RDA', 'RASTREIO DE RDA', 'RDA TRACKING', 'RASTREIO_RDA');
  for (var i = 0; i < names.length; i++) {
    if (!names[i]) continue;
    var exact = ss.getSheetByName(names[i]);
    if (exact) return exact;
  }
  var all = ss.getSheets();
  for (var k = 0; k < names.length; k++) {
    var want = norm(names[k]);
    if (!want) continue;
    for (var s = 0; s < all.length; s++) {
      if (norm(all[s].getName()) === want) return all[s];
    }
  }
  for (var j = 0; j < all.length; j++) {
    var upper = norm(all[j].getName());
    if (upper.indexOf('RASTREIO') >= 0 && upper.indexOf('RDA') >= 0) return all[j];
  }
  return null;
}

function detectRastreioHeaderRow(values) {
  var maxScan = Math.min(values.length, 10);
  for (var r = 0; r < maxScan; r++) {
    var joined = '';
    for (var c = 0; c < values[r].length; c++) {
      joined += ' ' + norm(values[r][c]);
    }
    if (joined.indexOf('RDA') >= 0 && (joined.indexOf('STATUS') >= 0 || joined.indexOf('REQUESTOR') >= 0 || joined.indexOf('PO') >= 0 || joined.indexOf('PROJECT') >= 0)) {
      return r;
    }
  }
  return detectHeaderRow(values);
}

function resolveRastreioWritableCols(rawHeaders) {
  var cols = {
    rda: 1,
    po: 3,
    poCol: 4,
    poDate: 5,
    supplier: 9,
    prevEntrega: 10,
    maputo: 11,
    italy: 12,
    pemba: 13,
    status: 15
  };
  if (!rawHeaders || !rawHeaders.length) return cols;
  for (var i = 0; i < rawHeaders.length; i++) {
    var h = norm(rawHeaders[i]);
    if (!h) continue;
    if (h === 'Nº RDA' || h === 'N RDA' || h === 'NR RDA' || h === 'RDA Nº' || h === 'RDA NO') cols.rda = i;
    else if (h === 'PO Nº' || h === 'PO NO' || h === 'Nº PO' || h === 'PO') { cols.po = i; cols.poCol = i + 1; }
    else if (h === 'PO DATE' || h === 'DATA PO' || h === 'DATA DA PO') cols.poDate = i + 1;
    else if (h.indexOf('SUPPLIER') >= 0 || h.indexOf('FORNECEDOR') >= 0) cols.supplier = i + 1;
    else if ((h.indexOf('PREV') >= 0 && h.indexOf('VENC') < 0) || h.indexOf('ENTREGA') >= 0 || h.indexOf('DELIVERY') >= 0) cols.prevEntrega = i + 1;
    else if (h.indexOf('MAPUTO') >= 0 && (h.indexOf('ENTRADA') >= 0 || h.indexOf('W.H') >= 0 || h.indexOf('WH') >= 0)) cols.maputo = i + 1;
    else if ((h.indexOf('ITALY') >= 0 || h.indexOf('ITALIA') >= 0 || h.indexOf('ITÁLIA') >= 0) && (h.indexOf('ENTRADA') >= 0 || h.indexOf('W.H') >= 0 || h.indexOf('WH') >= 0)) cols.italy = i + 1;
    else if (h.indexOf('PEMBA') >= 0 && (h.indexOf('ENTRADA') >= 0 || h.indexOf('W.H') >= 0 || h.indexOf('WH') >= 0)) cols.pemba = i + 1;
    else if (h === 'STATUS' || h === 'ESTADO') cols.status = i + 1;
  }
  return cols;
}

function getRastreioRDAData(ss, requestedName) {
  var sheet = findRastreioSheet(ss, requestedName);
  if (!sheet) return fail('Aba RASTREIO RDA não encontrada na folha.');
  var lastRow = sheet.getLastRow();
  if (lastRow < 1) {
    return { success: true, version: VERSION, sheet: sheet.getName(), sheetName: sheet.getName(), total: 0, data: [] };
  }
  var numCols = Math.max(15, Math.min(sheet.getLastColumn(), 25));
  var values = sheet.getRange(1, 1, lastRow, numCols).getValues();
  var headerIdx = detectRastreioHeaderRow(values);
  var rawHeaders = values[headerIdx] || [];
  var headers = rawHeaders.map(function (h) { return String(h || '').trim(); });
  var colMap = resolveRastreioWritableCols(rawHeaders);
  var data = [];

  var dateCols = { 0: 1, 4: 1, 9: 1, 10: 1, 11: 1, 12: 1 };
  var canonical = [
    'RDA DATE', 'Nº RDA', 'REQUESTOR', 'PO Nº', 'PO DATE', 'PROJECT',
    'DAYS OF WAITING PO', 'ASSET Nº', 'SUPPLIER APROV', 'PREV ENTREGA',
    'ENTRADA W.H MAPUTO', 'ENTRADA W.H ITALY', 'ENTRADA W.H PEMBA',
    'PREV VENCIDA', 'STATUS'
  ];

  for (var r = headerIdx + 1; r < values.length; r++) {
    var row = values[r];
    var rdaVal = String(row[colMap.rda] === undefined || row[colMap.rda] === null ? '' : row[colMap.rda]).trim();
    var hasAny = false;
    for (var chk = 0; chk < Math.min(row.length, 15); chk++) {
      if (row[chk] !== undefined && row[chk] !== null && String(row[chk]).trim() !== '') {
        hasAny = true;
        break;
      }
    }
    if (!hasAny || !rdaVal || norm(rdaVal) === 'Nº RDA' || norm(rdaVal) === 'N RDA') continue;

    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < Math.min(row.length, 15); c++) {
      var v = row[c];
      if (v instanceof Date) {
        v = formatRdaDateOfficial(v);
      } else if (dateCols[c] && v !== undefined && v !== null && String(v).trim() !== '') {
        var fmt = formatRdaDateOfficial(v);
        if (fmt) v = fmt;
      }
      obj[canonical[c]] = (v === undefined || v === null) ? '' : v;
      if (headers[c] && headers[c] !== canonical[c]) {
        obj[headers[c]] = obj[canonical[c]];
      }
    }
    data.push(obj);
  }
  return {
    success: true,
    version: VERSION,
    sheet: sheet.getName(),
    sheetName: sheet.getName(),
    total: data.length,
    data: data
  };
}

function updateRastreioRDARecords(ss, req) {
  var d = (req && req.data && typeof req.data === 'object') ? req.data : {};
  var raw = (req && req.raw && typeof req.raw === 'object') ? req.raw : {};
  var sheet = findRastreioSheet(ss, req.sheetName || d.sheetName || raw.sheetName);
  if (!sheet) return fail('Aba RASTREIO RDA não encontrada na folha.');

  var nRda = norm(
    d.nRda || d.rdaNo || d['Nº RDA'] ||
    raw.nRda || raw.rdaNo || raw['Nº RDA'] ||
    (req.hints && req.hints.nRda) || ''
  );
  if (!nRda) return fail('Nº RDA é obrigatório para atualizar o rastreio.');

  var poNo = norm(d.poNo || d['PO Nº'] || raw.poNo || raw['PO Nº'] || '');
  var applyToAll = Boolean(d.applyToAll || d.applyToAllItems || raw.applyToAll || raw.applyToAllItems);
  var requestedRows = [];
  var rawRowNumbers = Array.isArray(d.rowNumbers) ? d.rowNumbers : (Array.isArray(raw.rowNumbers) ? raw.rowNumbers : null);
  var rawSingleRow = Number(d.rowNumber || raw.rowNumber || (req.hints && req.hints.rowNumber) || 0);
  if (rawRowNumbers) {
    for (var ri = 0; ri < rawRowNumbers.length; ri++) {
      var rn = Number(rawRowNumbers[ri]);
      if (rn > 1) requestedRows.push(rn);
    }
  } else if (rawSingleRow > 1) {
    requestedRows.push(rawSingleRow);
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return fail('Aba RASTREIO RDA sem dados.');
  var values = sheet.getRange(1, 1, lastRow, Math.max(15, sheet.getLastColumn())).getValues();
  var headerIdx = detectRastreioHeaderRow(values);
  var colMap = resolveRastreioWritableCols(values[headerIdx] || []);

  var targets = [];
  for (var r = headerIdx + 1; r < values.length; r++) {
    var rowRda = norm(values[r][colMap.rda]);
    if (rowRda !== nRda) continue;
    var oneBased = r + 1;
    if (applyToAll) {
      targets.push(oneBased);
    } else if (requestedRows.length > 0) {
      if (requestedRows.indexOf(oneBased) >= 0) targets.push(oneBased);
    } else if (poNo) {
      if (norm(values[r][colMap.po]) === poNo) targets.push(oneBased);
    } else {
      targets.push(oneBased);
      break;
    }
  }

  if (!targets.length) {
    return fail('Linha não encontrada na aba RASTREIO RDA para Nº RDA ' + nRda + '.');
  }

  var updates = (d.updates && typeof d.updates === 'object')
    ? d.updates
    : ((raw.updates && typeof raw.updates === 'object') ? raw.updates : d);

  // Colunas permitidas:
  // - Dados da PO (apenas escritos se não vazios, nunca apagam dados existentes): D (PO Nº), E (PO DATE), I (SUPPLIER APROV), J (PREV ENTREGA)
  // - Dados de rastreio: K (ENTRADA W.H MAPUTO), L (ENTRADA W.H ITALY), M (ENTRADA W.H PEMBA) e O (STATUS)
  // NUNCA escrever em G (DAYS OF WAITING PO) nem N (PREV VENCIDA).
  var poNoUpdateRaw = updates.poNo !== undefined ? updates.poNo : (updates['PO Nº'] !== undefined ? updates['PO Nº'] : undefined);
  var poDateUpdateRaw = updates.poDate !== undefined ? updates.poDate : (updates['PO DATE'] !== undefined ? updates['PO DATE'] : undefined);
  var supplierUpdateRaw = updates.supplierAprov !== undefined ? updates.supplierAprov : (updates['SUPPLIER APROV'] !== undefined ? updates['SUPPLIER APROV'] : undefined);
  var prevEntregaUpdateRaw = updates.prevEntrega !== undefined ? updates.prevEntrega : (updates['PREV ENTREGA'] !== undefined ? updates['PREV ENTREGA'] : undefined);

  var poNoVal = poNoUpdateRaw !== undefined && poNoUpdateRaw !== null ? String(poNoUpdateRaw).trim() : '';
  var poDateVal = poDateUpdateRaw !== undefined && poDateUpdateRaw !== null ? String(poDateUpdateRaw).trim() : '';
  var supplierVal = supplierUpdateRaw !== undefined && supplierUpdateRaw !== null ? String(supplierUpdateRaw).trim() : '';
  var prevEntregaVal = prevEntregaUpdateRaw !== undefined && prevEntregaUpdateRaw !== null ? String(prevEntregaUpdateRaw).trim() : '';

  var hasStatus = updates.status !== undefined || updates['STATUS'] !== undefined;
  var hasMaputo = updates.entradaMaputo !== undefined || updates['ENTRADA W.H MAPUTO'] !== undefined;
  var hasItaly = updates.entradaItaly !== undefined || updates['ENTRADA W.H ITALY'] !== undefined;
  var hasPemba = updates.entradaPemba !== undefined || updates['ENTRADA W.H PEMBA'] !== undefined;

  var statusVal = hasStatus ? String(updates.status !== undefined ? updates.status : updates['STATUS']).trim() : undefined;
  var maputoVal = hasMaputo ? (updates.entradaMaputo !== undefined ? updates.entradaMaputo : updates['ENTRADA W.H MAPUTO']) : undefined;
  var italyVal = hasItaly ? (updates.entradaItaly !== undefined ? updates.entradaItaly : updates['ENTRADA W.H ITALY']) : undefined;
  var pembaVal = hasPemba ? (updates.entradaPemba !== undefined ? updates.entradaPemba : updates['ENTRADA W.H PEMBA']) : undefined;

  function writeDateCol(rowNum, colNum, rawVal) {
    var rng = sheet.getRange(rowNum, colNum);
    if (rawVal === null || rawVal === '' || String(rawVal).trim() === '') {
      rng.clearContent();
    } else {
      rng.setValue(toSheetDateValue(rawVal));
      rng.setNumberFormat('dd/mm/yyyy');
    }
  }

  function writeNonEmptyDateCol(rowNum, colNum, rawVal) {
    if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') return;
    var rng = sheet.getRange(rowNum, colNum);
    rng.setValue(toSheetDateValue(rawVal));
    rng.setNumberFormat('dd/mm/yyyy');
  }

  for (var t = 0; t < targets.length; t++) {
    var rowNum = targets[t];
    if (poNoVal) sheet.getRange(rowNum, colMap.poCol).setValue(poNoVal);         // Coluna D (nunca limpa com vazio)
    if (poDateVal) writeNonEmptyDateCol(rowNum, colMap.poDate, poDateVal);       // Coluna E (nunca limpa com vazio)
    if (supplierVal) sheet.getRange(rowNum, colMap.supplier).setValue(supplierVal); // Coluna I (nunca limpa com vazio)
    if (prevEntregaVal) writeNonEmptyDateCol(rowNum, colMap.prevEntrega, prevEntregaVal); // Coluna J (nunca limpa com vazio)
    if (hasMaputo) writeDateCol(rowNum, colMap.maputo, maputoVal); // Coluna K
    if (hasItaly) writeDateCol(rowNum, colMap.italy, italyVal);     // Coluna L
    if (hasPemba) writeDateCol(rowNum, colMap.pemba, pembaVal);     // Coluna M
    if (hasStatus) sheet.getRange(rowNum, colMap.status).setValue(statusVal); // Coluna O
  }

  SpreadsheetApp.flush();
  return {
    success: true,
    version: VERSION,
    sheet: sheet.getName(),
    sheetName: sheet.getName(),
    updatedRows: targets,
    count: targets.length,
    updatedCount: targets.length,
    updatedAt: nowIso(),
    message: 'Estado atualizado com sucesso (' + targets.length + ' linha(s)).'
  };
}
// === RASTREIO_RDA_MODULE_END ===

function processBatchOperations(ss, operations) {
  if (!operations || !operations.length) return { success: true, total: 0, succeeded: 0, failed: 0, results: [] };
  var results = [], ok = 0, bad = 0, seen = {};
  for (var i = 0; i < operations.length; i++) {
    var op = operations[i] || {};
    var reqId = op.requestId || op.id || ('op_' + i + '_' + Date.now());
    if (seen[reqId]) { results.push({ requestId: reqId, success: true, skippedDuplicate: true }); ok++; continue; }
    try {
      var action = op.type || op.action;
      var p = {};
      for (var k in op) p[k] = op[k];
      p.data = op.payload || op.data;
      var res = executeAction(ss, action, parseRequest(p));
      res.requestId = reqId;
      if (res.success) { seen[reqId] = true; ok++; } else { bad++; }
      results.push(res);
    } catch (err) {
      bad++;
      results.push({ requestId: reqId, success: false, error: err.toString() });
    }
  }
  SpreadsheetApp.flush();
  return { success: bad === 0, batch: true, total: operations.length, succeeded: ok, failed: bad, results: results };
}

function getSheetData(ss, key, sinceParam) {
  var sheet = findSheetFlexible(ss, SHEETS_CONFIG[key]);
  if (!sheet) return { data: [], deletedIds: [], sheetName: null };
  var ctx = readCtx(sheet);
  var data = [], deletedIds = [];
  var cId = ctx.hk.indexOf('_ID');
  var cUp = ctx.hk.indexOf('UPDATEDAT');

  var sinceTime = 0;
  if (sinceParam) {
    var parsedTime = new Date(sinceParam).getTime();
    if (!isNaN(parsedTime) && parsedTime > 0) {
      sinceTime = parsedTime;
    }
  }

  for (var r = ctx.headerIdx + 1; r < ctx.values.length; r++) {
    if (!rowHasData(ctx, r)) continue;

    if (isDeletedRow(ctx, r)) {
      var did = cId >= 0 ? String(ctx.values[r][cId] || '').trim() : '';
      if (did) {
        if (sinceTime > 0 && cUp >= 0) {
          var delUpVal = ctx.values[r][cUp];
          var delUpTime = delUpVal instanceof Date ? delUpVal.getTime() : (delUpVal ? new Date(delUpVal).getTime() : 0);
          if (!isNaN(delUpTime) && delUpTime > 0 && delUpTime <= sinceTime) {
            continue;
          }
        }
        deletedIds.push(did);
      }
      continue;
    }

    if (sinceTime > 0 && cUp >= 0) {
      var rowUpVal = ctx.values[r][cUp];
      var rowUpTime = rowUpVal instanceof Date ? rowUpVal.getTime() : (rowUpVal ? new Date(rowUpVal).getTime() : 0);
      if (!isNaN(rowUpTime) && rowUpTime > 0 && rowUpTime <= sinceTime) {
        continue;
      }
    }

    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < ctx.headers.length; c++) {
      var h = ctx.headers[c];
      if (!h) continue;
      var v = ctx.values[r][c];
      if (v instanceof Date) {
        v = (ctx.hk[c] === 'UPDATEDAT') ? v.toISOString() : formatRdaDateOfficial(v);
      } else if (isDateHeaderKey(ctx.hk[c], h) && v !== undefined && v !== null && String(v).trim() !== '') {
        v = formatRdaDateOfficial(v);
      }
      obj[h] = v;
    }
    data.push(obj);
  }
  return { data: data, deletedIds: deletedIds, sheetName: sheet.getName() };
}

function withLock(fn) {
  var lock = LockService.getScriptLock(), got = false;
  try { got = lock.tryLock(25000); } catch (e) { got = false; }
  if (!got) return { success: false, error: 'busy', retry: true };
  try { return fn(); } finally { try { lock.releaseLock(); } catch (e2) { } }
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || 'getAll';
    var since = (e && e.parameter && (e.parameter.since || e.parameter.sinceTimestamp || e.parameter.lastSyncTime)) || null;
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      return createJsonResponse({ success: true, version: VERSION, message: 'Google Sheets API Online (' + VERSION + ')', timestamp: nowIso() });
    }
    if (action === 'initTemplates') {
      return createJsonResponse(withLock(function () {
        return { success: true, message: 'Estrutura configurada com sucesso.', initialized: setupMissingSheetsAndHeaders(ss) };
      }));
    }
    if (action === 'migrateIds') {
      return createJsonResponse(withLock(function () { return migrateIds(ss); }));
    }
    if (action === 'formatDates') {
      return createJsonResponse(withLock(function () { return formatDatesInAllSheets(ss); }));
    }
    if (action === 'formatSaidaDates') {
      return createJsonResponse(withLock(function () { return formatSaidaDatesOnly(ss); }));
    }
    if (action === 'getAll') {
      var s = getSheetData(ss, 'STOCKS', since), en = getSheetData(ss, 'ENTRADAS', since), sa = getSheetData(ss, 'SAIDA', since);
      var rd = getSheetData(ss, 'RDA', since), eq = getSheetData(ss, 'EQUIPAMENTOS', since), us = getSheetData(ss, 'USUARIOS', since);
      var totalDataCount = s.data.length + en.data.length + sa.data.length + rd.data.length + eq.data.length + us.data.length;
      return createJsonResponse({
        success: true,
        version: VERSION,
        timestamp: nowIso(),
        spreadsheetName: ss.getName(),
        isIncremental: !!since,
        since: since,
        noChanges: (since && totalDataCount === 0),
        allSheetsInSpreadsheet: ss.getSheets().map(function (x) { return x.getName(); }),
        detectedSheets: { stocks: s.sheetName, entradas: en.sheetName, saidas: sa.sheetName, rda: rd.sheetName, equipamentos: eq.sheetName, usuarios: us.sheetName },
        counts: { stocks: s.data.length, entradas: en.data.length, saidas: sa.data.length, rda: rd.data.length, equipamentos: eq.data.length, usuarios: us.data.length },
        data: { stocks: s.data, entradas: en.data, saidas: sa.data, rda: rd.data, equipamentos: eq.data, usuarios: us.data },
        deletedIds: { stocks: s.deletedIds, entradas: en.deletedIds, saidas: sa.deletedIds, rda: rd.deletedIds, equipamentos: eq.deletedIds, usuarios: us.deletedIds }
      });
    }

    // === RASTREIO_RDA_GET_START ===
    if (action === 'getRastreioRDA') {
      var reqSheet = (e && e.parameter && (e.parameter.sheet || e.parameter.sheetName)) || '';
      return createJsonResponse(getRastreioRDAData(ss, reqSheet));
    }
    // === RASTREIO_RDA_GET_END ===

    var single = { getStocks: 'STOCKS', getEntradas: 'ENTRADAS', getSaidas: 'SAIDA', getRDA: 'RDA', getEquipamentos: 'EQUIPAMENTOS', getUsuarios: 'USUARIOS' }[action];
    if (single) {
      var sd = getSheetData(ss, single, since);
      return createJsonResponse({
        success: true,
        sheet: SHEETS_CONFIG[single],
        isIncremental: !!since,
        since: since,
        noChanges: (since && sd.data.length === 0),
        total: sd.data.length,
        data: sd.data,
        deletedIds: sd.deletedIds
      });
    }
    return createJsonResponse({ success: false, error: 'Ação não reconhecida: ' + action });
  } catch (err) {
    return createJsonResponse({ success: false, error: err.toString() });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) return createJsonResponse({ success: false, error: 'Corpo vazio' });
    var payload = JSON.parse(e.postData.contents);
    var action = payload.action;
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    var result = withLock(function () {
      var res;
      if (action === 'batch' || action === 'batchOperations') {
        res = processBatchOperations(ss, payload.operations || []);
      } else {
        res = executeAction(ss, action, parseRequest(payload));
        if (res && res.success) {
          res.message = res.message || 'Operação concluída (' + action + ')';
          res.result = { id: res.id, updatedAt: res.updatedAt };
        }
      }
      SpreadsheetApp.flush();
      return res;
    });
    return createJsonResponse(result);
  } catch (err) {
    return createJsonResponse({ success: false, error: err.toString() });
  }
}
`;

export function isPembaAppsScriptTarget(warehouseName?: string): boolean {
  const norm = String(warehouseName || '').trim().toUpperCase();
  if (!norm) return true;
  if (norm.includes('PEMBA') || norm.includes('RASTREIO')) return true;
  if (norm.includes('AFUNGI') || norm.includes('MAPUTO')) return false;
  return true;
}

/**
 * Devolve o código Code.gs adequado à folha selecionada:
 * - Armazém Pemba: Versão v3.2 (com módulo exclusivo RASTREIO DE RDA · Destino Final: Pemba e suporte a PO em PDF).
 * - Afungi / Maputo: Versão v3.0 padrão (sem o módulo RASTREIO DE RDA).
 */
export function getOfficialAppsScriptCode(warehouseName?: string): string {
  if (isPembaAppsScriptTarget(warehouseName)) {
    return OFFICIAL_APPS_SCRIPT_CODE
      .replace(/\s*\/\/ === RASTREIO_RDA_(?:POST|GET|MODULE)_(?:START|END) ===/g, '');
  }

  const label = String(warehouseName || 'Afungi / Maputo').trim();
  return OFFICIAL_APPS_SCRIPT_CODE
    .replace(
      /Google Apps Script Web App - Versão v3\.2 \(EXCLUSIVO FOLHA GESTÃO DE ARMAZÉM PEMBA\)[\s\S]*?NOVIDADES v3\.0/,
      `Google Apps Script Web App - Versão v3.0 (Folha Armazém ${label} — Padrão)\n *\n * NOTA: O módulo "RASTREIO DE RDA" (v3.2) é exclusivo da folha de Gestão de Armazém Pemba (destino final: Pemba).\n *\n * NOVIDADES v3.0`
    )
    .replace("var VERSION = 'v3.2';", "var VERSION = 'v3.0';")
    .replace('"version":"v3.2"', '"version":"v3.0"')
    .replace(/\s*\/\/ === RASTREIO_RDA_POST_START ===[\s\S]*?\/\/ === RASTREIO_RDA_POST_END ===/, '')
    .replace(/\s*\/\/ === RASTREIO_RDA_MODULE_START ===[\s\S]*?\/\/ === RASTREIO_RDA_MODULE_END ===/, '')
    .replace(/\s*\/\/ === RASTREIO_RDA_GET_START ===[\s\S]*?\/\/ === RASTREIO_RDA_GET_END ===/, '');
}

