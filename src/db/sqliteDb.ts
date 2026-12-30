/**
 * Módulo de Base de Dados Relacional SQLite Nativa
 * Fornece integridade ACID, consultas de alto desempenho em milissegundos e 100% de autonomia local.
 */

import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { getRawTotalEur, getTotalEur, getTotalMzn, getUnitEur, getUnitMzn } from '../utils/stockValues.ts';

const DATA_DIR = path.join(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'armazem_stock.db');

function removeWalSidecarFiles() {
  for (const suffix of ['-wal', '-shm']) {
    const p = `${DB_PATH}${suffix}`;
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {}
  }
}

function tryOpenAndVerifyDb(): InstanceType<typeof Database> {
  const db = new Database(DB_PATH);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.pragma('foreign_keys = ON');
    const check = db.pragma('quick_check', { simple: true });
    if (String(check || '').toLowerCase() !== 'ok') {
      throw new Error(`SQLite quick_check falhou: ${String(check)}`);
    }
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {}
    throw err;
  }
}

function openHealthySqliteDatabase(): InstanceType<typeof Database> {
  try {
    return tryOpenAndVerifyDb();
  } catch (err: any) {
    console.warn('[SQLite Recovery] Erro ao abrir armazem_stock.db, a remover WAL/SHM corrompidos:', err?.message || err);
    removeWalSidecarFiles();
  }

  try {
    return tryOpenAndVerifyDb();
  } catch (err2: any) {
    console.warn('[SQLite Recovery] Ficheiro DB corrompido, a recriar base SQLite limpa:', err2?.message || err2);
    removeWalSidecarFiles();
    try {
      if (fs.existsSync(DB_PATH)) {
        fs.unlinkSync(DB_PATH);
      }
    } catch {}
    return tryOpenAndVerifyDb();
  }
}

export const sqlite = openHealthySqliteDatabase();

// Inicialização de Tabelas Relacionais com Tipagem Estrita
export function initSqliteTables() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS warehouses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      default_location TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    INSERT OR IGNORE INTO warehouses (id, name, default_location, updated_at) VALUES
      ('PEMBA', 'Armazém Pemba (Principal)', 'PEMBA', CURRENT_TIMESTAMP),
      ('AFUNGI', 'Armazém Afungi (LNG Camp)', 'AFUNGI', CURRENT_TIMESTAMP),
      ('MAPUTO', 'Armazém Maputo (Sede Central)', 'MAPUTO', CURRENT_TIMESTAMP);

    CREATE TABLE IF NOT EXISTS stocks (
      id TEXT PRIMARY KEY,
      part_number TEXT NOT NULL,
      description TEXT NOT NULL,
      brand TEXT,
      location TEXT,
      category TEXT,
      machine_brand_model TEXT,
      type_of_equipment TEXT,
      input_qty REAL DEFAULT 0,
      output_qty REAL DEFAULT 0,
      stock_qty REAL DEFAULT 0,
      unit_m TEXT DEFAULT 'UN',
      status TEXT,
      unit_price_mzn REAL DEFAULT 0,
      total_price_mzn REAL DEFAULT 0,
      unit_price_eur REAL DEFAULT 0,
      total_price_eur REAL DEFAULT 0,
      supplier TEXT,
      cross_reference TEXT,
      observations TEXT,
      warehouse_id TEXT NOT NULL DEFAULT 'PEMBA',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_stocks_warehouse ON stocks(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_stocks_pn ON stocks(part_number);

    CREATE TABLE IF NOT EXISTS entradas (
      id TEXT PRIMARY KEY,
      date TEXT,
      guia_fatura TEXT,
      n_rda TEXT,
      n_po TEXT,
      part_number TEXT,
      description TEXT NOT NULL,
      brand TEXT,
      category TEXT,
      qtd REAL DEFAULT 1,
      unit_m TEXT DEFAULT 'UN',
      unit_price_mzn REAL DEFAULT 0,
      total_price_mzn REAL DEFAULT 0,
      unit_price_eur REAL DEFAULT 0,
      total_price_eur REAL DEFAULT 0,
      supplier TEXT,
      purchase_site TEXT,
      location TEXT,
      project TEXT,
      observations TEXT,
      warehouse_id TEXT NOT NULL DEFAULT 'PEMBA',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_entradas_warehouse ON entradas(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_entradas_rda ON entradas(n_rda);

    CREATE TABLE IF NOT EXISTS saidas (
      id TEXT PRIMARY KEY,
      date TEXT,
      ordem_trabalho TEXT,
      requestor TEXT,
      fleet_no TEXT,
      asset_no TEXT,
      project_cc TEXT,
      commesse_moz TEXT,
      part_number TEXT,
      description TEXT NOT NULL,
      brand TEXT,
      category TEXT,
      qtd REAL DEFAULT 1,
      unit_m TEXT DEFAULT 'UN',
      unit_price_mzn REAL DEFAULT 0,
      total_price_mzn REAL DEFAULT 0,
      unit_price_eur REAL DEFAULT 0,
      total_price_eur REAL DEFAULT 0,
      location TEXT,
      machine_brand TEXT,
      n_saida TEXT,
      tipo_manutencao TEXT,
      observations TEXT,
      warehouse_id TEXT NOT NULL DEFAULT 'PEMBA',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_saidas_warehouse ON saidas(warehouse_id);

    CREATE TABLE IF NOT EXISTS rda (
      id TEXT PRIMARY KEY,
      class_rda TEXT,
      type_of_equipment TEXT,
      category TEXT,
      purchase_site TEXT,
      status TEXT,
      n_rda TEXT NOT NULL,
      rda_date TEXT,
      requestor TEXT,
      project TEXT,
      fleet_no TEXT,
      asset_no TEXT,
      description TEXT NOT NULL,
      brand TEXT,
      part_number TEXT,
      machine_brand_model TEXT,
      location TEXT,
      supplier_name TEXT,
      qtd_requested REAL DEFAULT 0,
      qtd_received REAL DEFAULT 0,
      qtd_pending REAL DEFAULT 0,
      unit_m TEXT DEFAULT 'UN',
      unit_price_mzn REAL DEFAULT 0,
      total_price_mzn REAL DEFAULT 0,
      unit_price_eur REAL DEFAULT 0,
      total_price_eur REAL DEFAULT 0,
      po_no TEXT,
      po_date TEXT,
      days_waiting_po INTEGER DEFAULT 0,
      reception_date TEXT,
      days_waiting_received INTEGER DEFAULT 0,
      observations TEXT,
      warehouse_id TEXT NOT NULL DEFAULT 'PEMBA',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rda_warehouse ON rda(warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_rda_n_rda ON rda(n_rda);

    CREATE TABLE IF NOT EXISTS usuarios (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      nome TEXT NOT NULL,
      email TEXT,
      password TEXT NOT NULL,
      funcao TEXT NOT NULL DEFAULT 'OPERADOR',
      cargo TEXT,
      departamento TEXT,
      status TEXT NOT NULL DEFAULT 'ATIVO',
      armazem_acesso TEXT DEFAULT 'TODOS',
      created_at TEXT NOT NULL,
      last_login TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_name TEXT,
      user_role TEXT,
      action TEXT NOT NULL,
      action_type TEXT NOT NULL,
      details TEXT,
      warehouse_id TEXT,
      created_at TEXT NOT NULL
    );
  `);
}

initSqliteTables();

// Determinador auxiliar de armazém (prioriza warehouse_id explícito antes da localização física)
function determineWarehouseKey(item: any): 'PEMBA' | 'AFUNGI' | 'MAPUTO' {
  const explicitWh = String(
    item.warehouse_id ||
    item._warehouse_id ||
    item.warehouseId ||
    item.warehouse ||
    ''
  ).toUpperCase().trim();

  if (explicitWh === 'AFUNGI' || explicitWh.includes('AFUNGI')) return 'AFUNGI';
  if (explicitWh === 'MAPUTO' || explicitWh.includes('MAPUTO') || explicitWh === 'MPT') return 'MAPUTO';
  if (explicitWh === 'PEMBA' || explicitWh.includes('PEMBA')) return 'PEMBA';

  const loc = String(
    item.LOCATION ||
    item['LOCALIZAÇÃO'] ||
    item['LOCALIZACAO'] ||
    item['Armazém'] ||
    item['PURCHASE SITE'] ||
    item['PURCHASE\n SITE'] ||
    item['LOCAL DE COMPRA'] ||
    ''
  ).toUpperCase();

  if (loc.includes('MAPUTO') || loc.includes('MPT') || loc.includes('SEDE') || loc.includes('MHL') || loc.includes('BARLOWORLD')) return 'MAPUTO';
  if (loc.includes('AFUNGI') || loc.includes('LNG') || loc.includes('PALMA') || loc.includes('DUNDA')) return 'AFUNGI';
  return 'PEMBA';
}

// Sincronização e Carga Atómica da Base de Dados na Tabela SQLite
export function syncDatabaseToSqlite(dbData: any): { success: boolean; count: number } {
  if (!dbData || typeof dbData !== 'object') return { success: false, count: 0 };

  const insertStock = sqlite.prepare(`
    INSERT OR REPLACE INTO stocks (
      id, part_number, description, brand, location, category,
      machine_brand_model, type_of_equipment, input_qty, output_qty,
      stock_qty, unit_m, status, unit_price_mzn, total_price_mzn,
      unit_price_eur, total_price_eur, supplier, cross_reference,
      observations, warehouse_id, updated_at
    ) VALUES (
      @id, @part_number, @description, @brand, @location, @category,
      @machine_brand_model, @type_of_equipment, @input_qty, @output_qty,
      @stock_qty, @unit_m, @status, @unit_price_mzn, @total_price_mzn,
      @unit_price_eur, @total_price_eur, @supplier, @cross_reference,
      @observations, @warehouse_id, @updated_at
    )
  `);

  const insertEntrada = sqlite.prepare(`
    INSERT OR REPLACE INTO entradas (
      id, date, guia_fatura, n_rda, n_po, part_number, description,
      brand, category, qtd, unit_m, unit_price_mzn, total_price_mzn,
      unit_price_eur, total_price_eur, supplier, purchase_site, location,
      project, observations, warehouse_id, updated_at
    ) VALUES (
      @id, @date, @guia_fatura, @n_rda, @n_po, @part_number, @description,
      @brand, @category, @qtd, @unit_m, @unit_price_mzn, @total_price_mzn,
      @unit_price_eur, @total_price_eur, @supplier, @purchase_site, @location,
      @project, @observations, @warehouse_id, @updated_at
    )
  `);

  const insertSaida = sqlite.prepare(`
    INSERT OR REPLACE INTO saidas (
      id, date, ordem_trabalho, requestor, fleet_no, asset_no, project_cc,
      commesse_moz, part_number, description, brand, category, qtd,
      unit_m, unit_price_mzn, total_price_mzn, unit_price_eur, total_price_eur,
      location, machine_brand, n_saida, tipo_manutencao, observations,
      warehouse_id, updated_at
    ) VALUES (
      @id, @date, @ordem_trabalho, @requestor, @fleet_no, @asset_no, @project_cc,
      @commesse_moz, @part_number, @description, @brand, @category, @qtd,
      @unit_m, @unit_price_mzn, @total_price_mzn, @unit_price_eur, @total_price_eur,
      @location, @machine_brand, @n_saida, @tipo_manutencao, @observations,
      @warehouse_id, @updated_at
    )
  `);

  const insertRDA = sqlite.prepare(`
    INSERT OR REPLACE INTO rda (
      id, class_rda, type_of_equipment, category, purchase_site, status,
      n_rda, rda_date, requestor, project, fleet_no, asset_no, description,
      brand, part_number, machine_brand_model, location, supplier_name,
      qtd_requested, qtd_received, qtd_pending, unit_m, unit_price_mzn,
      total_price_mzn, unit_price_eur, total_price_eur, po_no, po_date,
      days_waiting_po, reception_date, days_waiting_received, observations,
      warehouse_id, updated_at
    ) VALUES (
      @id, @class_rda, @type_of_equipment, @category, @purchase_site, @status,
      @n_rda, @rda_date, @requestor, @project, @fleet_no, @asset_no, @description,
      @brand, @part_number, @machine_brand_model, @location, @supplier_name,
      @qtd_requested, @qtd_received, @qtd_pending, @unit_m, @unit_price_mzn,
      @total_price_mzn, @unit_price_eur, @total_price_eur, @po_no, @po_date,
      @days_waiting_po, @reception_date, @days_waiting_received, @observations,
      @warehouse_id, @updated_at
    )
  `);

  const now = new Date().toISOString();
  let count = 0;

  const transaction = sqlite.transaction(() => {
    // Limpa registos antigos das tabelas substituídas para impedir dados fantasma de sessões anteriores
    if (Array.isArray(dbData.stocks) && dbData.stocks.length > 0) {
      sqlite.prepare('DELETE FROM stocks').run();
    }
    if (Array.isArray(dbData.entradas)) {
      sqlite.prepare('DELETE FROM entradas').run();
    }
    if (Array.isArray(dbData.saidas)) {
      sqlite.prepare('DELETE FROM saidas').run();
    }
    if (Array.isArray(dbData.rda)) {
      sqlite.prepare('DELETE FROM rda').run();
    }

    // 1. Stocks
    if (Array.isArray(dbData.stocks)) {
      for (const s of dbData.stocks) {
        const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim();
        const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim();
        if (!desc && !pn) continue;

        const wh = determineWarehouseKey(s);
        const id = s._id || s.id || `${wh.toLowerCase()}_stk_${pn.replace(/[^a-zA-Z0-9_-]/g, '_')}_${count}`;

        insertStock.run({
          id,
          part_number: pn,
          description: desc,
          brand: String(s.BRAND || s.MARCA || ''),
          location: String(s.LOCATION || `ARMAZÉM ${wh}`),
          category: String(s.CATEGORIA || s.CATEGORY || 'CONSUMABLES & GENERAL PARTS'),
          machine_brand_model: String(s['MACHINE BRAND & MODEL'] || ''),
          type_of_equipment: String(s['TYPE OF EQUIPMENT'] || ''),
          input_qty: Number(s.INPUT || s.ENTRADAS || 0) || 0,
          output_qty: Number(s.OUTPUT || s.SAIDAS || 0) || 0,
          stock_qty: Number(s.STOCK !== undefined ? s.STOCK : s.QUANTIDADE || 0) || 0,
          unit_m: String(s['UN. M'] || s.UN || 'UN'),
          status: String(s.STATUS || ''),
          unit_price_mzn: getUnitMzn(s),
          total_price_mzn: getTotalMzn(s),
          unit_price_eur: getUnitEur(s),
          total_price_eur: getTotalEur(s),
          supplier: String(s.SUPPLIER || s.FORNECEDOR || ''),
          cross_reference: String(s['CROSS REFERENCE'] || ''),
          observations: String(s.OBSERVATIONS || s.OBSERVAÇÕES || ''),
          warehouse_id: wh,
          updated_at: s.updatedAt || now,
        });
        count++;
      }
    }

    // 2. Entradas
    if (Array.isArray(dbData.entradas)) {
      let idx = 0;
      for (const e of dbData.entradas) {
        const desc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim();
        if (!desc) continue;
        const wh = determineWarehouseKey(e);
        const id = e._id || e.id || `${wh.toLowerCase()}_ent_${idx++}`;

        insertEntrada.run({
          id,
          date: String(e.DATE || e.DATA || ''),
          guia_fatura: String(e['Nº GUIA / FATURA'] || e.GUIA || ''),
          n_rda: String(e['Nº RDA'] || e.RDA || ''),
          n_po: String(e['Nº PO'] || e.PO || ''),
          part_number: String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || ''),
          description: desc,
          brand: String(e.BRAND || ''),
          category: String(e.CATEGORIA || 'CONSUMABLES & GENERAL PARTS'),
          qtd: Number(e.QTD || 1) || 1,
          unit_m: String(e['UN. M'] || 'UN'),
          unit_price_mzn: getUnitMzn(e),
          total_price_mzn: getTotalMzn(e),
          unit_price_eur: getUnitEur(e),
          total_price_eur: getRawTotalEur(e),
          supplier: String(e.SUPPLIER || ''),
          purchase_site: String(e['LOCAL DE AQUISIÇÃO'] || wh),
          location: String(e.LOCATION || `ARMAZÉM ${wh}`),
          project: String(e.PROJECT || '8900'),
          observations: String(e.OBSERVATIONS || ''),
          warehouse_id: wh,
          updated_at: e.updatedAt || now,
        });
      }
    }

    // 3. Saídas
    if (Array.isArray(dbData.saidas)) {
      let idx = 0;
      for (const s of dbData.saidas) {
        const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim();
        if (!desc) continue;
        const wh = determineWarehouseKey(s);
        const id = s._id || s.id || `${wh.toLowerCase()}_sai_${idx++}`;

        insertSaida.run({
          id,
          date: String(s.DATE || s.DATA || ''),
          ordem_trabalho: String(s['ORDEM DE TRABALHO'] || s.OT || ''),
          requestor: String(s.REQUESTOR || s.REQUISITANTE || ''),
          fleet_no: String(s['FLEET Nº'] || s.FROTA || ''),
          asset_no: String(s['ASSET Nº'] || ''),
          project_cc: String(s['PROJECT C.C'] || s.PROJETO || '8900'),
          commesse_moz: String(s['COMMESSE MOZ'] || ''),
          part_number: String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || ''),
          description: desc,
          brand: String(s.BRAND || ''),
          category: String(s.CATEGORIA || 'CONSUMABLES & GENERAL PARTS'),
          qtd: Number(s.QTD || 1) || 1,
          unit_m: String(s['UN. M'] || 'UN'),
          unit_price_mzn: getUnitMzn(s),
          total_price_mzn: getTotalMzn(s),
          unit_price_eur: getUnitEur(s),
          total_price_eur: getRawTotalEur(s),
          location: String(s.LOCATION || `ARMAZÉM ${wh}`),
          machine_brand: String(s['MACHINE BRAND'] || ''),
          n_saida: String(s['Nº SAÍDA'] || ''),
          tipo_manutencao: String(s['TIPO DE MANUTENÇÃO'] || ''),
          observations: String(s.OBSERVATIONS || ''),
          warehouse_id: wh,
          updated_at: s.updatedAt || now,
        });
      }
    }

    // 4. RDA
    if (Array.isArray(dbData.rda)) {
      let idx = 0;
      for (const r of dbData.rda) {
        const desc = String(r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'] || '').trim();
        const rdaNo = String(r['Nº RDA'] || r.RDA || '').trim();
        if (!desc && !rdaNo) continue;

        const wh = determineWarehouseKey(r);
        const id = r._id || r.id || `${wh.toLowerCase()}_rda_${idx++}`;

        insertRDA.run({
          id,
          class_rda: String(r['CLASS RDA'] || 'CON'),
          type_of_equipment: String(r['TYPE OF EQUIPMENT'] || ''),
          category: String(r.CATEGORIA || 'CONSUMABLES & GENERAL PARTS'),
          purchase_site: String(r['PURCHASE SITE'] || wh),
          status: String(r.STATUS || ''),
          n_rda: rdaNo || 'RDA',
          rda_date: String(r['RDA DATE'] || ''),
          requestor: String(r.REQUESTOR || ''),
          project: String(r.PROJECT || '8900'),
          fleet_no: String(r['FLEET Nº'] || ''),
          asset_no: String(r['ASSET Nº'] || ''),
          description: desc || 'Material',
          brand: String(r.BRAND || ''),
          part_number: String(r['N.S PART NUMBER'] || r['PART NUMBER'] || ''),
          machine_brand_model: String(r['MACHINE BRAND & MODEL'] || ''),
          location: String(r.LOCATION || `ARMAZÉM ${wh}`),
          supplier_name: String(r['SUPPLIER NAME'] || ''),
          qtd_requested: Number(r['QTD REQUESTED'] || 1) || 1,
          qtd_received: Number(r['QTD RECEIVED'] || 0) || 0,
          qtd_pending: Number(r['QTD PENDING'] || 0) || 0,
          unit_m: String(r['UN. M'] || 'UN'),
          unit_price_mzn: getUnitMzn(r),
          total_price_mzn: getTotalMzn(r),
          unit_price_eur: getUnitEur(r),
          total_price_eur: getRawTotalEur(r),
          po_no: String(r['PO Nº'] || ''),
          po_date: String(r['PO DATE'] || ''),
          days_waiting_po: Number(r['DAYS OF WAITING PO'] || 0) || 0,
          reception_date: String(r['RECEPTION DATE'] || ''),
          days_waiting_received: Number(r['DAYS OF WAITING RECEIVED'] || 0) || 0,
          observations: String(r.OBSERVATIONS || ''),
          warehouse_id: wh,
          updated_at: r.updatedAt || now,
        });
      }
    }
  });

  transaction();
  try {
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
  } catch {}
  return { success: true, count };
}

// Reconstrução de SheetsDatabase a partir do SQLite
export function getDatabaseFromSqlite(warehouseFilter?: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): any {
  let whereClause = '';
  let params: any = [];

  if (warehouseFilter && ['PEMBA', 'AFUNGI', 'MAPUTO'].includes(warehouseFilter)) {
    whereClause = ' WHERE warehouse_id = ?';
    params = [warehouseFilter];
  }

  const rawStocks = sqlite.prepare(`SELECT * FROM stocks${whereClause}`).all(...params);
  const rawEntradas = sqlite.prepare(`SELECT * FROM entradas${whereClause}`).all(...params);
  const rawSaidas = sqlite.prepare(`SELECT * FROM saidas${whereClause}`).all(...params);
  const rawRda = sqlite.prepare(`SELECT * FROM rda${whereClause}`).all(...params);

  const stocks = rawStocks.map((s: any) => ({
    _id: s.id,
    'N.S / PART NUMBER': s.part_number,
    'DESCRIPTION / SHORT TEXT': s.description,
    BRAND: s.brand,
    LOCATION: s.location,
    CATEGORIA: s.category,
    'MACHINE BRAND & MODEL': s.machine_brand_model,
    'TYPE OF EQUIPMENT': s.type_of_equipment,
    INPUT: s.input_qty,
    OUTPUT: s.output_qty,
    STOCK: s.stock_qty,
    'UN. M': s.unit_m,
    STATUS: s.status,
    'UNIT PRICE MZN': s.unit_price_mzn,
    'TOTAL PRICE MZN': s.total_price_mzn,
    'UNIT PRICE EUR': s.unit_price_eur,
    'TOTAL PRICE EUR': s.total_price_eur,
    SUPPLIER: s.supplier,
    'CROSS REFERENCE': s.cross_reference,
    OBSERVATIONS: s.observations,
    warehouse_id: s.warehouse_id,
    updatedAt: s.updated_at,
  }));

  const entradas = rawEntradas.map((e: any) => ({
    _id: e.id,
    DATE: e.date,
    'Nº GUIA / FATURA': e.guia_fatura,
    'Nº RDA': e.n_rda,
    'Nº PO': e.n_po,
    'N.S / PART NUMBER': e.part_number,
    'DESCRIPTION / SHORT TEXT': e.description,
    BRAND: e.brand,
    CATEGORIA: e.category,
    QTD: e.qtd,
    'UN. M': e.unit_m,
    'UNIT PRICE MZN': e.unit_price_mzn,
    'TOTAL PRICE MZN': e.total_price_mzn,
    'UNIT PRICE EUR': e.unit_price_eur,
    'TOTAL PRICE EUR': e.total_price_eur,
    SUPPLIER: e.supplier,
    'LOCAL DE AQUISIÇÃO': e.purchase_site,
    LOCATION: e.location,
    PROJECT: e.project,
    OBSERVATIONS: e.observations,
    warehouse_id: e.warehouse_id,
    updatedAt: e.updated_at,
  }));

  const saidas = rawSaidas.map((s: any) => ({
    _id: s.id,
    DATE: s.date,
    'ORDEM DE TRABALHO': s.ordem_trabalho,
    REQUESTOR: s.requestor,
    'FLEET Nº': s.fleet_no,
    'ASSET Nº': s.asset_no,
    'PROJECT C.C': s.project_cc,
    'COMMESSE MOZ': s.commesse_moz,
    'N.S / PART NUMBER': s.part_number,
    'DESCRIPTION / SHORT TEXT': s.description,
    BRAND: s.brand,
    CATEGORIA: s.category,
    QTD: s.qtd,
    'UN. M': s.unit_m,
    'UNIT PRICE MZN': s.unit_price_mzn,
    'TOTAL PRICE MZN': s.total_price_mzn,
    'UNIT PRICE EUR': s.unit_price_eur,
    'TOTAL PRICE EUR': s.total_price_eur,
    LOCATION: s.location,
    'MACHINE BRAND': s.machine_brand,
    'Nº SAÍDA': s.n_saida,
    'TIPO DE MANUTENÇÃO': s.tipo_manutencao,
    OBSERVATIONS: s.observations,
    warehouse_id: s.warehouse_id,
    updatedAt: s.updated_at,
  }));

  const rda = rawRda.map((r: any) => ({
    _id: r.id,
    'CLASS RDA': r.class_rda,
    'TYPE OF EQUIPMENT': r.type_of_equipment,
    CATEGORIA: r.category,
    'PURCHASE SITE': r.purchase_site,
    STATUS: r.status,
    'Nº RDA': r.n_rda,
    'RDA DATE': r.rda_date,
    REQUESTOR: r.requestor,
    PROJECT: r.project,
    'FLEET Nº': r.fleet_no,
    'ASSET Nº': r.asset_no,
    'DESCRIPTION / SHORT TEXT': r.description,
    BRAND: r.brand,
    'N.S PART NUMBER': r.part_number,
    'MACHINE BRAND & MODEL': r.machine_brand_model,
    LOCATION: r.location,
    'SUPPLIER NAME': r.supplier_name,
    'QTD REQUESTED': r.qtd_requested,
    'QTD RECEIVED': r.qtd_received,
    'QTD PENDING': r.qtd_pending,
    'UN. M': r.unit_m,
    'UNIT PRICE MZN': r.unit_price_mzn,
    'TOTAL PRICE MZN': r.total_price_mzn,
    'UNIT PRICE EUR': r.unit_price_eur,
    'TOTAL PRICE EUR': r.total_price_eur,
    'PO Nº': r.po_no,
    'PO DATE': r.po_date,
    'DAYS OF WAITING PO': r.days_waiting_po,
    'RECEPTION DATE': r.reception_date,
    'DAYS OF WAITING RECEIVED': r.days_waiting_received,
    OBSERVATIONS: r.observations,
    warehouse_id: r.warehouse_id,
    updatedAt: r.updated_at,
  }));

  return {
    stocks,
    entradas,
    saidas,
    rda,
    equipamentos: [],
    usuarios: [],
    requisitantes: [],
    lastSyncTime: new Date().toISOString(),
    spreadsheetName: 'Base Relacional SQLite (armazem_stock.db)',
    isFixedDatabase: true,
    isSqliteDatabase: true,
  };
}

// Estatísticas Rápidas do SQLite Engine
export function getSqliteStats() {
  const stockCount = (sqlite.prepare('SELECT COUNT(*) as count FROM stocks').get() as any)?.count || 0;
  const entradaCount = (sqlite.prepare('SELECT COUNT(*) as count FROM entradas').get() as any)?.count || 0;
  const saidaCount = (sqlite.prepare('SELECT COUNT(*) as count FROM saidas').get() as any)?.count || 0;
  const rdaCount = (sqlite.prepare('SELECT COUNT(*) as count FROM rda').get() as any)?.count || 0;

  const dbSizeMB = fs.existsSync(DB_PATH) ? Number((fs.statSync(DB_PATH).size / (1024 * 1024)).toFixed(2)) : 0;

  return {
    engine: 'SQLite3 (WAL Mode)',
    dbPath: DB_PATH,
    dbSizeMB,
    stockCount,
    entradaCount,
    saidaCount,
    rdaCount,
    totalRecords: stockCount + entradaCount + saidaCount + rdaCount,
    status: 'ACTIVE_ONLINE',
  };
}
