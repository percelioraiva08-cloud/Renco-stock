/**
 * RENCO Pemba - Gestão de Stock | Projeto 8900
 * Google Apps Script Web App - Versão v3.0
 *
 * NOVIDADES v3.0
 *  - Suporte completo e extração de TIPO DE MANUTENÇÃO (Preventiva, Corretiva, Má Operação) na folha SAIDA (Coluna U).
 *  - Relatórios de custos e totais discriminados por mês e por Comessa/Projeto.
 *  - _id (UUID), updatedAt e deleted em TODAS as abas (cada um na sua coluna).
 *  - Eliminação lógica (soft-delete) em todas as abas. O getAll NÃO devolve linhas eliminadas
 *    e devolve deletedIds por aba para o app limpar a cache.
 *  - Edição e eliminação por _id. Só se _id não existir usa-se fallback (Part Number, Nº RDA, etc.).
 *    Cada operação afeta SEMPRE uma única linha.
 *  - Se o registo não for encontrado devolve success:false (nunca "sucesso falso").
 *  - Idempotência: se o _id já existe, não duplica a linha nem soma o stock outra vez.
 *  - Lock: se o servidor estiver ocupado devolve {success:false, error:'busy'} para o app tentar de novo.
 *  - Editar/eliminar Entrada ou Saída ajusta INPUT / OUTPUT / STOCK do artigo.
 *  - migrateIds: preenche _id e updatedAt nas linhas antigas.
 *
 * INSTRUÇÕES DE IMPLANTAÇÃO
 *  1. Faça uma CÓPIA da folha (Ficheiro > Criar uma cópia) antes de começar.
 *  2. Extensões > Apps Script. Se existir 'macros.gs', apague-o.
 *  3. Ctrl+A no Code.gs, apague, cole este código e guarde (Ctrl+S).
 *  4. Implementar > Gerir implementações > Lápis > Versão: Nova versão > Implementar.
 *  5. Teste: abra o URL /exec?action=ping  -> tem de mostrar "version":"v3.0".
 *  6. Corra a migração uma vez (botão na app, ou /exec?action=migrateIds no navegador).
 */

var VERSION = 'v3.0';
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

// Cabeçalhos usados apenas ao CRIAR abas novas (as colunas _id, updatedAt, deleted são acrescentadas automaticamente)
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
    'DAYS OF WAITING RECEIVED', 'OBSERVATIONS', 'FINAL',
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

// Como localizar um registo SEM _id (fallback). 'primary' = primeiro campo com valor; 'secondary' = desempates.
var FALLBACK = {
  STOCKS:       { primary: ['PN', 'DESC'], secondary: ['DESC', 'FLEET Nº'] },
  ENTRADAS:     { primary: ['PN', 'DESC'], secondary: ['DATE', 'QTD', 'NRDA', 'DESC'] },
  SAIDA:        { primary: ['PN', 'DESC'], secondary: ['DATE', 'QTD', 'ASSET Nº', 'DESC'] },
  RDA:          { primary: ['NRDA'], secondary: ['PN', 'DESC'] },
  EQUIPAMENTOS: { primary: ['FLEET Nº', 'ASSET Nº', 'PLATE-Nº', 'SERIAL-Nº'], secondary: ['ASSET Nº', 'FLEET Nº'] },
  USUARIOS:     { primary: ['EMAIL'], secondary: [] }
};

/* ============================================================
 * UTILITÁRIOS
 * ============================================================ */

function norm(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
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
  'ORDEM DE TRABALHO': 'ORDEM DE TRABALHO', 'ORDEM TRABALHO': 'ORDEM DE TRABALHO', 'OT': 'ORDEM DE TRABALHO', 'Nº ORDEM DE TRABALHO': 'ORDEM DE TRABALHO', 'TYPE OPERATION': 'ORDEM DE TRABALHO',
  'TIPO DE MANUTENÇÃO': 'TIPO DE MANUTENÇÃO', 'TIPO DE MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPO MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPOMANUTENCAO': 'TIPO DE MANUTENÇÃO', 'TIPO_MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'MANUTENCAO': 'TIPO DE MANUTENÇÃO', 'MANUTENÇÃO': 'TIPO DE MANUTENÇÃO', 'MAINTENANCE TYPE': 'TIPO DE MANUTENÇÃO', 'TIPO DE INTERVENÇÃO': 'TIPO DE MANUTENÇÃO', 'TIPO INTERVENCAO': 'TIPO DE MANUTENÇÃO',
  'REGISTADO_POR': 'REGISTADO POR', 'CRIADO POR': 'REGISTADO POR',
  'REGISTADO_POR_USER': 'REGISTADO POR USER', 'CRIADO POR USER': 'REGISTADO POR USER',
  'REGISTADO_EM': 'REGISTADO EM', 'CRIADO EM': 'REGISTADO EM',
  'ÚLTIMA EDIÇÃO POR': 'ULTIMA EDICAO POR', 'ULTIMA EDIÇÃO POR': 'ULTIMA EDICAO POR', 'EDITADO POR': 'ULTIMA EDICAO POR',
  'ÚLTIMA EDIÇÃO EM': 'ULTIMA EDICAO EM', 'ULTIMA EDIÇÃO EM': 'ULTIMA EDICAO EM', 'EDITADO EM': 'ULTIMA EDICAO EM'
};

// Converte nomes de colunas / chaves do app numa chave canónica comparável
function fieldKey(h) {
  var n = norm(h);
  if (KEY_ALIASES[n]) return KEY_ALIASES[n];
  if (n.indexOf('PART NUMBER') >= 0 || n.indexOf('P/N') >= 0) return 'PN';
  if (n.indexOf('DESCRIPTION') >= 0) return 'DESC';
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

function formatRdaDateOfficial(dateInput) {
  if (!dateInput && dateInput !== 0) return '';
  var d = null;
  if (dateInput instanceof Date) {
    d = dateInput;
  } else {
    var s = String(dateInput).trim();
    var m;
    if (!s || s === '-' || s === '--' || s === 'N/A') return '';
    if ((m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/))) {
      var day = Number(m[1]), month = Number(m[2]), yr = Number(m[3]);
      if (yr < 100) yr += 2000;
      if (month > 12 && day <= 12) { var tmp = day; day = month; month = tmp; }
      d = new Date(yr, month - 1, day);
    } else if ((m = s.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/))) {
      d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    } else if ((m = s.match(/^(\d{1,2})[\/\-\.]([A-Za-zçÇ\.]+?)[\/\-\.](\d{2,4})$/))) {
      var monthMap = { 'jan': 0, 'jan.': 0, 'fev': 1, 'fev.': 1, 'mar': 2, 'mar.': 2, 'abr': 3, 'abr.': 3, 'mai': 4, 'mai.': 4, 'jun': 5, 'jun.': 5, 'jul': 6, 'jul.': 6, 'ago': 7, 'ago.': 7, 'set': 8, 'set.': 8, 'out': 9, 'out.': 9, 'nov': 10, 'nov.': 10, 'dez': 11, 'dez.': 11 };
      var mo = monthMap[m[2].toLowerCase()];
      var yr2 = Number(m[3]);
      if (yr2 < 100) yr2 += 2000;
      if (mo !== undefined) d = new Date(yr2, mo, Number(m[1]));
      else d = new Date(s);
    } else {
      d = new Date(s);
    }
  }
  if (!d || isNaN(d.getTime())) return String(dateInput);
  var dd = ('0' + d.getDate()).slice(-2);
  var mm = ('0' + (d.getMonth() + 1)).slice(-2);
  var yyyy = String(d.getFullYear());
  return dd + '/' + mm + '/' + yyyy;
}

function extractProjectNumber(projInput) {
  if (!projInput) return '8900';
  var str = String(projInput).trim();
  var match = str.match(/\b\d{4}\b/);
  if (match) return match[0];
  return str.split('-')[0].trim();
}

function computeDaysFromRdaDate(dateStr) {
  if (!dateStr) return '';
  try {
    var d = null;
    var s = String(dateStr).trim();
    var m;
    if ((m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/))) {
      var day = Number(m[1]), month = Number(m[2]), yr = Number(m[3]);
      if (yr < 100) yr += 2000;
      d = new Date(yr, month - 1, day);
    } else if ((m = s.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/))) {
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

/* ============================================================
 * CONTEXTO DE UMA ABA (cabeçalhos + valores)
 * ============================================================ */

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

// Abre a aba e garante as colunas _id, updatedAt, deleted (cada uma na sua coluna)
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
  ctx.sheet.getRange(r + 1, c + 1).setValue(v);
  ctx.values[r][c] = v;
}

function buildRow(ctx, nm, ov, id, now) {
  return ctx.headers.map(function (h, i) {
    var k = ctx.hk[i];
    if (k === '_ID') return id;
    if (k === 'UPDATEDAT') return now;
    if (k === 'DELETED') return 'FALSE';
    if (i === 1) { // Coluna B -> ORDEM DE TRABALHO
      var otVal = (ov && ov['ORDEM DE TRABALHO']) || nm['ORDEM DE TRABALHO'] || nm['TYPE OPERATION'];
      if (otVal !== undefined && otVal !== null && String(otVal).trim() !== '') return otVal;
    }
    if (i === 20) { // Coluna U -> TIPO DE MANUTENÇÃO
      var tipoVal = (ov && ov['TIPO DE MANUTENÇÃO']) || nm['TIPO DE MANUTENÇÃO'] || nm['TIPO MANUTENCAO'];
      if (tipoVal !== undefined && tipoVal !== null && String(tipoVal).trim() !== '') return tipoVal;
    }
    if (ov && ov[k] !== undefined) return ov[k];
    return nm[k] !== undefined ? nm[k] : '';
  });
}

var SKIP_FIELDS = { '_ID': 1, 'UPDATEDAT': 1, '_UPDATEDAT': 1, 'DELETED': 1, '_DELETED': 1, '_ROWNUMBER': 1, 'ROW_NUMBER': 1, 'DATA': 1 };

function applyFields(ctx, r, nm) {
  for (var k in nm) {
    if (!k || SKIP_FIELDS[k]) continue;
    var c = ctx.hk.indexOf(k);
    if (c >= 0) {
      if (AUTHOR_CREATE_ONLY_KEYS[k] && String(ctx.values[r][c] || '').trim() !== '') continue;
      setCell(ctx, r, c, nm[k]);
    }
  }
}

// Grava _id (se faltar) e updatedAt
function stampMeta(ctx, r, id, now) {
  var cId = ctx.hk.indexOf('_ID'), cUp = ctx.hk.indexOf('UPDATEDAT');
  if (cId >= 0 && !String(ctx.values[r][cId] || '').trim()) setCell(ctx, r, cId, id || Utilities.getUuid());
  if (cUp >= 0) setCell(ctx, r, cUp, now);
}

/* ============================================================
 * PEDIDO (payload) -> objeto normalizado
 * ============================================================ */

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
    data: data,
    id: String(id || '').trim(),
    sheetName: p.sheetName || p.sheet || data.sheetName || '',
    hints: {
      partNumber: p.partNumber || p.part_number || '',
      nRda: p.n_rda || p.nRda || '',
      rowNumber: Number(p.row_number || data.row_number || 0) || 0
    }
  };
}

/* ============================================================
 * LOCALIZAR REGISTO (por _id; fallback só se o _id não existir)
 * ============================================================ */

function lookupKey(nm, hints, k) {
  var v;
  if (k === 'PN') v = hints.partNumber || nm.PN;
  else if (k === 'NRDA') v = hints.nRda || nm.NRDA;
  else v = nm[k];
  return norm(v);
}

function findRow(ctx, key, req, nm) {
  var start = ctx.headerIdx + 1, n = ctx.values.length, r, i;

  // 1) _id
  var rid = findRowById(ctx, req.id);
  if (rid >= 0) return { r: rid, via: 'id', matches: 1 };

  // 2) número de linha (só RDA e só se o Nº RDA coincidir)
  if (key === 'RDA' && req.hints.rowNumber > 0) {
    var rr = req.hints.rowNumber - 1, cN = ctx.hk.indexOf('NRDA');
    if (rr >= start && rr < n && rowHasData(ctx, rr) && !isDeletedRow(ctx, rr)) {
      var want = lookupKey(nm, req.hints, 'NRDA'), have = cN >= 0 ? norm(ctx.values[rr][cN]) : '';
      if (!want || !have || want === have) return { r: rr, via: 'row', matches: 1 };
    }
  }

  // 3) fallback pelos campos naturais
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
    var narrowed = cand.filter(function (x) { return norm(ctx.values[x][sc]) === sv; });
    if (narrowed.length) cand = narrowed;
  }
  return { r: cand[0], via: 'fallback', matches: cand.length };
}

/* ============================================================
 * STOCK: ajuste automático de INPUT / OUTPUT / STOCK / STATUS
 * ============================================================ */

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

  // Quando o artigo não existe previamente no Stock, NÃO adiciona nova linha na folha Stock.
  // Fica estritamente registado na folha respetiva (Entradas ou Saídas).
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

/* ============================================================
 * OVERRIDES POR TIPO DE REGISTO (valores por defeito / cálculos)
 * ============================================================ */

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
  var tipo = nm['TIPO DE MANUTENÇÃO'] || nm['TIPO MANUTENCAO'] || nm['TIPO DE MANUTENCAO'] || nm.TIPOMANUTENCAO || nm.MANUTENCAO || nm.tipoManutencao || nm.tipo_manutencao || 'M.Preventiva';
  Logger.log('💡 [AppsScript saidaOverrides] TIPO DE MANUTENÇÃO recebido: "' + tipo + '" | Objeto nm: ' + JSON.stringify(nm));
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
    PROJECT: extractProjectNumber(nm.PROJECT || '8900'),
    'CLASS RDA': nm['CLASS RDA'] || nm.COMMODITYCODE || nm.CATEGORIA || '',
    BRAND: '', // regra original: BRAND em branco ao emitir RDA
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

/* ============================================================
 * OPERAÇÕES GENÉRICAS
 * ============================================================ */

function addRecord(ss, key, req, prefix, ovFn, afterFn) {
  var ctx = loadCtx(ss, key, true);
  var nm = normItem(req.data);
  if (req.id && findRowById(ctx, req.id) >= 0) {
    return { success: true, duplicatePrevented: true, id: req.id, message: 'Registo já existia (duplicado evitado)' };
  }
  var id = req.id || newId(prefix), now = nowIso();
  ctx.sheet.appendRow(buildRow(ctx, nm, ovFn ? ovFn(nm) : null, id, now));
  var rn = ctx.sheet.getLastRow();
  if (afterFn) afterFn(nm);
  return { success: true, id: id, updatedAt: now, lastRowNumber: rn };
}

function updateRecordFast(ss, key, req) {
  var ctx = loadCtx(ss, key, false);
  if (!ctx) return fail('Aba ' + SHEETS_CONFIG[key] + ' não encontrada');
  var sheet = ctx.sheet;
  var nm = normItem(req.data);
  var rowNo = Number(req.hints && req.hints.rowNumber) || Number(req.data && req.data._rowNumber) || 0;
  
  var targetRow = -1;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  
  if (rowNo > 0 && rowNo <= sheet.getLastRow()) {
    targetRow = rowNo;
  } else {
    var searchId = req.id || nm._ID || nm.ID;
    if (searchId) {
      var finder = sheet.createTextFinder(searchId);
      var res = finder.findAll();
      if (res.length > 0) targetRow = res[0].getRow();
    }
    if (targetRow < 0 && (nm.NRDA || nm['Nº RDA'])) {
      var rdaVal = norm(nm.NRDA || nm['Nº RDA']);
      var finder2 = sheet.createTextFinder(rdaVal);
      var res2 = finder2.findAll();
      if (res2.length > 0) targetRow = res2[0].getRow();
    }
  }

  if (targetRow < 0) {
    return updateRecord(ss, key, req);
  }

  var now = nowIso();
  var lastCol = sheet.getLastColumn();
  var rowValues = sheet.getRange(targetRow, 1, 1, lastCol).getValues()[0];

  for (var k in nm) {
    if (!k || k === '_ID' || k === 'UPDATEDAT' || k === 'DELETED') continue;
    var fk = fieldKey(k);
    for (var c = 0; c < headers.length; c++) {
      if (fieldKey(headers[c]) === fk) {
        if (AUTHOR_CREATE_ONLY_KEYS[fk] && String(rowValues[c] || '').trim() !== '') break;
        rowValues[c] = nm[k];
        break;
      }
    }
  }

  for (var c2 = 0; c2 < headers.length; c2++) {
    var hk = fieldKey(headers[c2]);
    if (hk === '_ID' && !String(rowValues[c2] || '').trim()) rowValues[c2] = req.id || newId('rda');
    if (hk === 'UPDATEDAT') rowValues[c2] = now;
  }

  sheet.getRange(targetRow, 1, 1, lastCol).setValues([rowValues]);
  SpreadsheetApp.flush();

  Logger.log('⚡ [updateRecordFast] Linha ' + targetRow + ' atualizada em O(1) na aba ' + SHEETS_CONFIG[key]);
  return { success: true, updatedRow: targetRow, updatedAt: now };
}

function updateRecord(ss, key, req) {
  var ctx = loadCtx(ss, key, false);
  if (!ctx) return fail('Aba ' + SHEETS_CONFIG[key] + ' não encontrada');
  var nm = normItem(req.data);
  var found = findRow(ctx, key, req, nm);
  if (!found) return fail('Registo não encontrado na aba ' + SHEETS_CONFIG[key]);

  var r = found.r, now = nowIso(), before = rowToNm(ctx, r);
  applyFields(ctx, r, nm);
  stampMeta(ctx, r, req.id, now);
  if (key === 'ENTRADAS' || key === 'SAIDA') syncStockAfterEdit(ss, key, before, rowToNm(ctx, r));
  return { success: true, id: rowIdOf(ctx, r), updatedAt: now, updatedRow: r + 1, via: found.via, matches: found.matches };
}

function deleteRecord(ss, key, req) {
  var ctx = loadCtx(ss, key, false);
  if (!ctx) return fail('Aba ' + SHEETS_CONFIG[key] + ' não encontrada');
  var nm = normItem(req.data);
  var found = findRow(ctx, key, req, nm);
  if (!found) return fail('Registo não encontrado na aba ' + SHEETS_CONFIG[key]);

  var r = found.r, now = nowIso();
  if (isDeletedRow(ctx, r)) {
    return { success: true, alreadyDeleted: true, id: rowIdOf(ctx, r) || req.id, updatedAt: now };
  }
  var before = rowToNm(ctx, r);
  setCell(ctx, r, ctx.hk.indexOf('DELETED'), 'TRUE');
  stampMeta(ctx, r, req.id, now);
  if (key === 'ENTRADAS') adjustStock(ss, before, -num(before.QTD), 0);
  if (key === 'SAIDA') adjustStock(ss, before, 0, -num(before.QTD));
  return { success: true, id: rowIdOf(ctx, r) || req.id, updatedAt: now, count: 1, via: found.via, matches: found.matches };
}

function addStockItem(ss, req) {
  var ctx = loadCtx(ss, 'STOCKS', true);
  var nm = normItem(req.data);
  if (!norm(nm.PN) && !norm(nm.DESC)) return fail('Part Number ou descrição obrigatórios');
  if (req.id && findRowById(ctx, req.id) >= 0) {
    return { success: true, duplicatePrevented: true, id: req.id };
  }
  // Já existe um stock com este Part Number? Atualiza em vez de duplicar.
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

// Cria ou atualiza utilizador (por _id, senão por e-mail)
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

/* ============================================================
 * MIGRAÇÃO: preencher _id / updatedAt / deleted nas linhas antigas
 * ============================================================ */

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
    report[key] = filled;
  }
  SpreadsheetApp.flush();
  return { success: true, message: 'Migração concluída (valores = linhas preenchidas por aba)', filled: report };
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
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS_CONFIG['SAIDA']);
  }
  var expectedHeaders = [
    'DATE', 'ORDEM DE TRABALHO', 'REQUESTOR', 'FLEET Nº', 'ASSET Nº', 'PROJECT C.C', 'COMMESSE MOZ',
    'N.S / PART NUMBER', 'DESCRIPTION / SHORT TEXT', 'BRAND', 'CATEGORIA', 'QTD', 'UN. M',
    'UNIT PRICE MZN', 'TOTAL PRICE MZN', 'UNIT PRICE EUR', 'TOTAL PRICE EUR', 'LOCATION', 'MACHINE BRAND',
    'Nº SAÍDA', 'TIPO DE MANUTENÇÃO', 'OBSERVATIONS',
    'REGISTADO POR', 'REGISTADO POR USER', 'REGISTADO EM', 'ULTIMA EDICAO POR', 'ULTIMA EDICAO EM',
    '_id', 'updatedAt', 'deleted'
  ];

  // Garante linha 1 com os cabeçalhos oficiais (Linha B = ORDEM DE TRABALHO, Linha U = TIPO DE MANUTENÇÃO)
  sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold').setBackground('#f3f4f6');

  var rows = (req.data && (req.data.rows || req.data.data)) || req.rows || req.data || [];
  if (!Array.isArray(rows)) {
    rows = req.data && req.data.rows ? req.data.rows : [];
  }
  if (!rows || !rows.length) {
    return { success: true, count: 0, message: 'Nenhuma linha de saída fornecida.' };
  }

  var now = nowIso();
  var matrix = rows.map(function (item, idx) {
    var ot = String(item['ORDEM DE TRABALHO'] || item['Nº ORDEM DE TRABALHO'] || item['ORDEM TRABALHO'] || item.OT || item['TYPE OPERATION'] || '').trim();
    var tipo = String(item['TIPO DE MANUTENÇÃO'] || item['TIPO MANUTENCAO'] || item['TIPO DE MANUTENCAO'] || '').trim();
    var id = String(item._id || item.id || ('sai_' + (idx + 1) + '_' + Utilities.getUuid()));
    var qVal = Number(item['QTD'] || item['QUANTIDADE'] || 1) || 1;
    var uMzn = Number(item['UNIT PRICE MZN'] || item['PREÇO UN MZN'] || 0) || 0;
    var tMzn = Number(item['TOTAL PRICE MZN'] || (qVal * uMzn)) || 0;
    var uEur = Number(item['UNIT PRICE EUR'] || item['PREÇO UN EUR'] || 0) || 0;
    var tEur = Number(item['TOTAL PRICE EUR'] || (qVal * uEur)) || 0;

    return [
      formatRdaDateOfficial(item.DATE),                           // Col A (1) -> DATE
      ot,                                                         // Col B (2) -> ORDEM DE TRABALHO
      String(item.REQUESTOR || item.REQUISITANTE || '').trim(),   // Col C (3) -> REQUESTOR
      String(item['FLEET Nº'] || item['FLEET'] || '').trim(),     // Col D (4) -> FLEET Nº
      String(item['ASSET Nº'] || item['ASSET'] || '').trim(),     // Col E (5) -> ASSET Nº
      extractProjectNumber(item['PROJECT C.C'] || item['PROJECT'] || '8900'), // Col F (6) -> PROJECT C.C
      String(item['COMMESSE MOZ'] || item['COMMESSE'] || '').trim(),         // Col G (7) -> COMMESSE MOZ
      String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || item['P/N'] || '').trim(), // Col H (8) -> N.S / PART NUMBER
      String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').trim(),         // Col I (9) -> DESCRIPTION / SHORT TEXT
      String(item.BRAND || item.MARCA || '').trim(),               // Col J (10) -> BRAND
      String(item.CATEGORIA || item.CATEGORY || 'CONSUMABLES & GENERAL PARTS').trim(), // Col K (11) -> CATEGORIA
      qVal,                                                        // Col L (12) -> QTD
      String(item['UN. M'] || item['UN'] || 'UN').trim(),          // Col M (13) -> UN. M
      uMzn,                                                        // Col N (14) -> UNIT PRICE MZN
      tMzn,                                                        // Col O (15) -> TOTAL PRICE MZN
      uEur,                                                        // Col P (16) -> UNIT PRICE EUR
      tEur,                                                        // Col Q (17) -> TOTAL PRICE EUR
      String(item.LOCATION || 'ARMAZÉM PEMBA').trim(),             // Col R (18) -> LOCATION
      String(item['MACHINE BRAND'] || '').trim(),                 // Col S (19) -> MACHINE BRAND
      String(item['Nº SAÍDA'] || item['SAIDA Nº'] || (idx + 1)).trim(), // Col T (20) -> Nº SAÍDA
      tipo,                                                        // Col U (21) -> TIPO DE MANUTENÇÃO
      String(item.OBSERVATIONS || '').trim(),                      // Col V (22) -> OBSERVATIONS
      String(item['REGISTADO POR'] || '').trim(),                  // Col W -> REGISTADO POR
      String(item['REGISTADO POR USER'] || '').trim(),             // Col X -> REGISTADO POR USER
      String(item['REGISTADO EM'] || '').trim(),                   // Col Y -> REGISTADO EM
      String(item['ULTIMA EDICAO POR'] || '').trim(),              // Col Z -> ULTIMA EDICAO POR
      String(item['ULTIMA EDICAO EM'] || '').trim(),               // Col AA -> ULTIMA EDICAO EM
      id,                                                          // Col AB -> _id
      now,                                                         // Col AC -> updatedAt
      'FALSE'                                                      // Col AD -> deleted
    ];
  });

  var lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
  }
  sheet.getRange(2, 1, matrix.length, expectedHeaders.length).setValues(matrix);
  SpreadsheetApp.flush();

  return {
    success: true,
    count: matrix.length,
    message: 'Todas as ' + matrix.length + ' saídas foram carregadas com sucesso para o Google Sheets (Coluna B = ORDEM DE TRABALHO, Coluna U = TIPO DE MANUTENÇÃO).'
  };
}

function bulkUploadRDA(ss, req) {
  var sheet = findSheetFlexible(ss, SHEETS_CONFIG['RDA']);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS_CONFIG['RDA']);
  }
  var rows = (req.data && (req.data.rows || req.data.data)) || req.rows || req.data || [];
  if (!Array.isArray(rows)) {
    rows = req.data && req.data.rows ? req.data.rows : [];
  }
  if (!rows || !rows.length) {
    return { success: true, count: 0, message: 'Nenhuma linha de RDA fornecida.' };
  }
  var now = nowIso();
  var matrix = rows.map(function (item, idx) {
    var id = String(item._id || item.id || ('rda_' + Date.now() + '_' + idx + '_' + Utilities.getUuid()));
    var qReq = Number(item['QTD REQUESTED'] || item.QTD || 1) || 1;
    var qRec = Number(item['QTD RECEIVED'] || 0) || 0;
    var qPen = Math.max(0, qReq - qRec);
    var pMzn = Number(item['UNIT PRICE MZN'] || 0) || 0;
    var tMzn = Number(item['TOTAL PRICE MZN'] || (qReq * pMzn)) || 0;
    var pEur = Number(item['UNIT PRICE EUR'] || 0) || 0;
    var tEur = Number(item['TOTAL PRICE EUR'] || (qReq * pEur)) || 0;

    return [
      formatRdaDateOfficial(item['RDA DATE'] || item.DATE),
      String(item['Nº RDA'] || item['RDA'] || '').trim(),
      String(item.REQUESTOR || '').trim(),
      String(item['PO Nº'] || '').trim(),
      formatRdaDateOfficial(item['PO DATE']),
      extractProjectNumber(item.PROJECT || '8900'),
      item['DAYS OF WAITING PO'] !== undefined ? item['DAYS OF WAITING PO'] : '',
      String(item['ASSET Nº'] || '--').trim(),
      String(item['CLASS RDA'] || '').trim(),
      String(item['DESCRIPTION / SHORT TEXT'] || item.DESCRIPTION || '').trim(),
      String(item.BRAND || '').trim(),
      String(item['N.S PART NUMBER'] || item['PART NUMBER'] || '').trim(),
      String(item['MACHINE BRAND & MODEL'] || '').trim(),
      String(item['TYPE OF EQUIPMENT'] || '').trim(),
      String(item['FLEET Nº'] || '').trim(),
      qReq,
      qRec > 0 ? qRec : '',
      qPen,
      String(item['UN. M'] || 'UN').trim(),
      String(item.CATEGORIA || 'CONSUMABLES & GENERAL PARTS').trim(),
      String(item['SUPPLIER NAME'] || 'A DEFINIR').trim(),
      String(item['PURCHASE SITE'] || 'PEMBA').trim(),
      pMzn > 0 ? pMzn : '',
      tMzn > 0 ? tMzn : '',
      pEur > 0 ? pEur : '',
      tEur > 0 ? tEur : '',
      String(item.STATUS || 'EMITIDA').trim(),
      formatRdaDateOfficial(item['RECEPTION DATE']),
      String(item['CROSS REFERENCE'] || '').trim(),
      item['DAYS OF WAITING RECEIVE'] !== undefined ? item['DAYS OF WAITING RECEIVE'] : '',
      String(item.OBSERVATIONS || '').trim(),
      String(item.FINAL || '').trim(),
      String(item['REGISTADO POR'] || '').trim(),
      String(item['REGISTADO POR USER'] || '').trim(),
      String(item['REGISTADO EM'] || '').trim(),
      String(item['ULTIMA EDICAO POR'] || '').trim(),
      String(item['ULTIMA EDICAO EM'] || '').trim(),
      id,
      now,
      'FALSE'
    ];
  });

  var lastRow = sheet.getLastRow();
  var startRow = Math.max(2, lastRow + 1);
  sheet.getRange(startRow, 1, matrix.length, matrix[0].length).setValues(matrix);
  SpreadsheetApp.flush();

  Logger.log('🚀 [bulkUploadRDA] Adicionadas ' + matrix.length + ' linhas de RDA com setValues.');
  return { success: true, count: matrix.length, message: matrix.length + ' linhas de RDA adicionadas com sucesso.' };
}

/* ============================================================
 * DESPACHO DE AÇÕES (usado por POST simples e por lote)
 * ============================================================ */

function executeAction(ss, action, req) {
  var sheetKey;
  switch (action) {
    case 'addEntrada': case 'ENTRADA':
      return addRecord(ss, 'ENTRADAS', req, 'ent', entradaOverrides, null);
    case 'addSaida': case 'SAIDA':
      return addRecord(ss, 'SAIDA', req, 'sai', saidaOverrides, null);
    case 'bulkUploadSaidas': case 'uploadSaidas': case 'syncAllSaidas':
      return bulkUploadSaidas(ss, req);
    case 'addBatchRDA': case 'batchRDA':
      return bulkUploadRDA(ss, req);
    case 'addRDA': case 'RDA':
      return addRecord(ss, 'RDA', req, 'rda', rdaOverrides, null);
    case 'addStockItem':
      return addStockItem(ss, req);
    case 'addEquipamento':
      return addRecord(ss, 'EQUIPAMENTOS', req, 'equ', null, null);
    case 'addUsuario': case 'updateUsuario':
      return upsertUsuario(ss, req);

    case 'updateRDA': return updateRecordFast(ss, 'RDA', req);
    case 'updateStockItem': return updateRecord(ss, 'STOCKS', req);
    case 'updateEntrada': return updateRecord(ss, 'ENTRADAS', req);
    case 'updateSaida': return updateRecord(ss, 'SAIDA', req);
    case 'updateEquipamento': return updateRecord(ss, 'EQUIPAMENTOS', req);

    case 'deleteRDA': case 'deleteRecord':
      sheetKey = req.sheetName ? mapSheetKey(req.sheetName) : 'RDA';
      if (!sheetKey) return fail('Aba desconhecida: ' + req.sheetName);
      return deleteRecord(ss, sheetKey, req);
    case 'deleteStockItem': return deleteRecord(ss, 'STOCKS', req);
    case 'deleteEntrada': return deleteRecord(ss, 'ENTRADAS', req);
    case 'deleteSaida': return deleteRecord(ss, 'SAIDA', req);
    case 'deleteEquipamento': return deleteRecord(ss, 'EQUIPAMENTOS', req);
    case 'deleteUsuario': return deleteRecord(ss, 'USUARIOS', req);

    case 'migrateIds': return migrateIds(ss);

    case 'ping':
      return { success: true, version: VERSION, message: 'Google Sheets API Online - RENCO Pemba (' + VERSION + ')', timestamp: nowIso() };
    case 'getAll':
      var s = getSheetData(ss, 'STOCKS'), en = getSheetData(ss, 'ENTRADAS'), sa = getSheetData(ss, 'SAIDA');
      var rd = getSheetData(ss, 'RDA'), eq = getSheetData(ss, 'EQUIPAMENTOS'), us = getSheetData(ss, 'USUARIOS');
      return {
        success: true, version: VERSION, timestamp: nowIso(),
        spreadsheetName: ss.getName(),
        allSheetsInSpreadsheet: ss.getSheets().map(function (x) { return x.getName(); }),
        detectedSheets: { stocks: s.sheetName, entradas: en.sheetName, saidas: sa.sheetName, rda: rd.sheetName, equipamentos: eq.sheetName, usuarios: us.sheetName },
        counts: { stocks: s.data.length, entradas: en.data.length, saidas: sa.data.length, rda: rd.data.length, equipamentos: eq.data.length, usuarios: us.data.length },
        data: { stocks: s.data, entradas: en.data, saidas: sa.data, rda: rd.data, equipamentos: eq.data, usuarios: us.data },
        deletedIds: { stocks: s.deletedIds, entradas: en.deletedIds, saidas: sa.deletedIds, rda: rd.deletedIds, equipamentos: eq.deletedIds, usuarios: us.deletedIds }
      };
    case 'getSaidas':
      var sd = getSheetData(ss, 'SAIDA');
      return { success: true, sheet: SHEETS_CONFIG['SAIDA'], total: sd.data.length, data: sd.data, deletedIds: sd.deletedIds };
  }
  return fail('Ação POST não reconhecida: ' + action);
}

function processBatchOperations(ss, operations) {
  if (!operations || !operations.length) {
    return { success: true, batch: true, message: 'Nenhuma operação fornecida no lote.', total: 0, succeeded: 0, failed: 0, results: [] };
  }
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

/* ============================================================
 * LEITURA
 * ============================================================ */

function getSheetData(ss, key) {
  var sheet = findSheetFlexible(ss, SHEETS_CONFIG[key]);
  if (!sheet) return { data: [], deletedIds: [], sheetName: null };
  var ctx = readCtx(sheet);
  var data = [], deletedIds = [];
  var cId = ctx.hk.indexOf('_ID');

  for (var r = ctx.headerIdx + 1; r < ctx.values.length; r++) {
    if (!rowHasData(ctx, r)) continue;
    if (isDeletedRow(ctx, r)) {
      var did = cId >= 0 ? String(ctx.values[r][cId] || '').trim() : '';
      if (did) deletedIds.push(did);
      continue;
    }
    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < ctx.headers.length; c++) {
      var h = ctx.headers[c];
      if (!h) continue;
      var v = ctx.values[r][c];
      if (v instanceof Date) v = (ctx.hk[c] === 'UPDATEDAT') ? v.toISOString() : formatRdaDateOfficial(v);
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
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'ping') {
      return createJsonResponse({
        success: true, version: VERSION,
        message: 'Google Sheets API Online - RENCO Pemba Projeto 8900 (' + VERSION + ')',
        timestamp: nowIso()
      });
    }

    if (action === 'initTemplates') {
      return createJsonResponse(withLock(function () {
        return { success: true, message: 'Estrutura de tabelas e abas configurada com sucesso.', initialized: setupMissingSheetsAndHeaders(ss) };
      }));
    }

    if (action === 'migrateIds') {
      return createJsonResponse(withLock(function () { return migrateIds(ss); }));
    }

    if (action === 'getAll') {
      var s = getSheetData(ss, 'STOCKS'), en = getSheetData(ss, 'ENTRADAS'), sa = getSheetData(ss, 'SAIDA');
      var rd = getSheetData(ss, 'RDA'), eq = getSheetData(ss, 'EQUIPAMENTOS'), us = getSheetData(ss, 'USUARIOS');
      return createJsonResponse({
        success: true, version: VERSION, timestamp: nowIso(),
        spreadsheetName: ss.getName(),
        allSheetsInSpreadsheet: ss.getSheets().map(function (x) { return x.getName(); }),
        detectedSheets: { stocks: s.sheetName, entradas: en.sheetName, saidas: sa.sheetName, rda: rd.sheetName, equipamentos: eq.sheetName, usuarios: us.sheetName },
        counts: { stocks: s.data.length, entradas: en.data.length, saidas: sa.data.length, rda: rd.data.length, equipamentos: eq.data.length, usuarios: us.data.length },
        data: { stocks: s.data, entradas: en.data, saidas: sa.data, rda: rd.data, equipamentos: eq.data, usuarios: us.data },
        deletedIds: { stocks: s.deletedIds, entradas: en.deletedIds, saidas: sa.deletedIds, rda: rd.deletedIds, equipamentos: eq.deletedIds, usuarios: us.deletedIds }
      });
    }

    var single = { getStocks: 'STOCKS', getEntradas: 'ENTRADAS', getSaidas: 'SAIDA', getRDA: 'RDA', getEquipamentos: 'EQUIPAMENTOS', getUsuarios: 'USUARIOS' }[action];
    if (single) {
      var sd = getSheetData(ss, single);
      return createJsonResponse({ success: true, sheet: SHEETS_CONFIG[single], total: sd.data.length, data: sd.data, deletedIds: sd.deletedIds });
    }

    return createJsonResponse({ success: false, error: 'Ação não reconhecida: ' + action });
  } catch (err) {
    return createJsonResponse({ success: false, error: err.toString() });
  }
}

/* ============================================================
 * ESCRITA
 * ============================================================ */

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({ success: false, error: 'Corpo da requisição vazio' });
    }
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
