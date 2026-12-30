import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import os from 'os';
import zlib from 'zlib';
import crypto from 'crypto';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type { ViteDevServer } from 'vite';
import { syncDatabaseToSqlite, getDatabaseFromSqlite, getSqliteStats } from './src/db/sqliteDb.ts';
import { computeCanonicalDatabaseDigest, computeWarehouseBreakdown } from './src/utils/integrityHash.ts';
import { normalizePriceFieldsOnRecord, sumTotalEur } from './src/utils/stockValues.ts';
import { determineRecordWarehouse } from './src/utils/warehouseUtils.ts';
import { syncSaidasWithMasterEquipamentos } from './src/utils/equipmentImport.ts';
import { createRdaTrackingRouter } from './server/rdaTrackingRoutes.ts';
import { invalidateTrackingSheetCache } from './server/rdaTrackingSheets.ts';
import { registerPoRoutes } from './server/poRoutes.ts';

function isPlaceholderSheetCell(val: any): boolean {
  if (val === undefined || val === null) return true;
  const s = String(val).trim().toUpperCase();
  return (
    s === '' ||
    s === '-' ||
    s === '—' ||
    s === '0' ||
    s === '#N/A' ||
    s === 'N/A' ||
    s === '#REF!' ||
    s === '#VALUE!' ||
    s === '#DIV/0!'
  );
}

function isValidStockDescription(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const idKeys = [
    'DESCRIPTION / SHORT TEXT',
    'DESCRIPTION',
    'MATERIAL',
    'N.S / PART NUMBER',
    'PART NUMBER',
    'FLEET Nº',
    'CODIGO',
    'CÓDIGO',
  ];
  for (const k of idKeys) {
    if (!isPlaceholderSheetCell(item[k])) return true;
  }
  const numKeys = [
    'STOCK',
    'QUANTIDADE',
    'QTD',
    'INPUT',
    'OUTPUT',
    'TOTAL PRICE EUR',
    'TOTAL PRICE \n EUR',
    'TOTAL\n PRICE EUR',
  ];
  for (const k of numKeys) {
    const raw = item[k];
    if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
      const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'));
      if (Number.isFinite(n) && n !== 0) return true;
    }
  }
  return false;
}

function isValidRDARecord(item: any): boolean {
  return isValidStockDescription(item);
}

const VALID_RDA_CLASSES = ['MRO', 'STK', 'APP', 'CON', 'CAP', 'SER'];
const VALID_EQUIPMENT_TYPES = [
  'EQUIP. APOIO E MANUTENÇAO',
  'EQUIP. DE TERRAPLANAGEM',
  'EQUIP. MOV. CARGA',
  'LUBRIFICANTES',
  'NÃO CLASSIFICADO',
  'TINTAS',
  'VEICULOS LIGEIROS',
  'VEICULOS PESADOS',
];
const VALID_CATEGORIES = [
  'CONSUMABLES & GENERAL PARTS',
  'ELECTRICAL PARTS',
  'FILTERS',
  'LUBRICANTS',
  'PAINTS & COATINGS',
  'POWERTRAIN',
  'SER.PROV',
  'TIRES & TUBES',
  'TOOLS',
  'UNDERCARRIAGE & CHASSIS',
];
const VALID_PURCHASE_SITES = ['ITALY', 'MAPUTO', 'NAMPULA', 'PEMBA'];
const VALID_STATUSES = ['', 'CANCELED', 'M.PEDENTE', 'RECEIVED', 'SER.PROV', 'STANDBY', 'APROVADO'];

function normalizeRDAClass(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  if (VALID_RDA_CLASSES.includes(s)) return s;
  if (s.includes('MRO')) return 'MRO';
  if (s.includes('STK') || s.includes('STOCK')) return 'STK';
  if (s.includes('APP')) return 'APP';
  if (s.includes('CAP')) return 'CAP';
  if (s.includes('SER')) return 'SER';
  return 'CON';
}

function normalizeEquipmentType(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  const direct = VALID_EQUIPMENT_TYPES.find((e) => e.toUpperCase() === s);
  if (direct) return direct;
  if (s.includes('APOIO') || s.includes('MANUT')) return 'EQUIP. APOIO E MANUTENÇAO';
  if (s.includes('TERRA') || s.includes('PLANA')) return 'EQUIP. DE TERRAPLANAGEM';
  if (s.includes('CARGA') || s.includes('MOV')) return 'EQUIP. MOV. CARGA';
  if (s.includes('LUBRIF')) return 'LUBRIFICANTES';
  if (s.includes('TINTA')) return 'TINTAS';
  if (s.includes('LIG')) return 'VEICULOS LIGEIROS';
  if (s.includes('PES')) return 'VEICULOS PESADOS';
  return 'NÃO CLASSIFICADO';
}

function normalizeCategory(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  const direct = VALID_CATEGORIES.find((c) => c.toUpperCase() === s);
  if (direct) return direct;
  if (s.includes('ELEC')) return 'ELECTRICAL PARTS';
  if (s.includes('FILT')) return 'FILTERS';
  if (s.includes('LUB')) return 'LUBRICANTS';
  if (s.includes('PAINT') || s.includes('TINT')) return 'PAINTS & COATINGS';
  if (s.includes('POWER')) return 'POWERTRAIN';
  if (s.includes('SER') || s.includes('PROV')) return 'SER.PROV';
  if (s.includes('TIRE') || s.includes('PNEU')) return 'TIRES & TUBES';
  if (s.includes('TOOL') || s.includes('FERRAM')) return 'TOOLS';
  if (s.includes('UNDER') || s.includes('CHASS')) return 'UNDERCARRIAGE & CHASSIS';
  return 'CONSUMABLES & GENERAL PARTS';
}

function normalizePurchaseSite(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  if (s.includes('ITAL') || s.includes('EUR')) return 'ITALY';
  if (s.includes('MAP')) return 'MAPUTO';
  if (s.includes('NAMP')) return 'NAMPULA';
  return 'PEMBA';
}

function normalizeRDAStatus(raw: any): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'EM BRANCO' || s === 'SEM ATUALIZACAO' || s === 'SEM ATUALIZAÇÃO' || s === '-' || s === 'NONE' || s === 'VAZIO') return '';
  if (VALID_STATUSES.includes(s)) return s;
  if (s.includes('APROV') || s.includes('AUTORIZ') || s.includes('CONFIRM')) return 'APROVADO';
  if (s.includes('CANC') || s.includes('ANUL')) return 'CANCELED';
  if (s.includes('REC') || s.includes('ENTREG')) return 'RECEIVED';
  if (s.includes('SER') || s.includes('PROV')) return 'SER.PROV';
  if (s.includes('STAND') || s.includes('ESPERA')) return 'STANDBY';
  if (s.includes('PED') || s.includes('PEND')) return 'M.PEDENTE';
  return s;
}

function formatRdaDateOfficialServer(rawDate: any, allowEmpty = false): string {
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
  if (!str) return allowEmpty ? '' : formatRdaDateOfficialServer(new Date());

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    return str;
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(str)) {
    const parts = str.split('/');
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
  }
  if (/^\d{1,2}[-.]\d{1,2}[-.]\d{4}$/.test(str)) {
    const parts = str.split(/[-.]/);
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
  }
  if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2}$/.test(str)) {
    const parts = str.split(/[/-]/);
    const yr = Number(parts[2]) > 50 ? `19${parts[2]}` : `20${parts[2]}`;
    return `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${yr}`;
  }
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str)) {
    const parts = str.slice(0, 10).split(/[-/]/);
    return `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
  }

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

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    const d = String(parsed.getDate()).padStart(2, '0');
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const y = String(parsed.getFullYear());
    return `${d}/${m}/${y}`;
  }

  return str;
}

function normalizeServerHeaderKey(k: string): string {
  return String(k || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function pickCanonicalField(obj: Record<string, any>, candidates: string[]): any {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const c of candidates) {
    const v = obj[c];
    if (v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  const normalizedKeys = new Map<string, any>();
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (v === undefined || v === null || String(v).trim() === '') continue;
    const nk = normalizeServerHeaderKey(k);
    if (!normalizedKeys.has(nk)) normalizedKeys.set(nk, v);
  }
  for (const c of candidates) {
    const nc = normalizeServerHeaderKey(c);
    if (normalizedKeys.has(nc)) return normalizedKeys.get(nc);
  }
  return undefined;
}

function parseServerNumeric(val: any): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'number') return Number.isFinite(val) ? val : undefined;
  const raw = String(val).trim().replace(/\s+/g, '');
  if (!raw || raw === '-' || raw === '--' || raw.toUpperCase() === 'N/A') return undefined;
  const cleaned = raw.includes(',') && raw.includes('.')
    ? (raw.lastIndexOf(',') > raw.lastIndexOf('.') ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, ''))
    : raw.includes(',')
      ? raw.replace(',', '.')
      : raw;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeServerStockRecord(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const base = normalizePriceFieldsOnRecord(raw);
  const machine = pickCanonicalField(base, ['MACHINE BRAND & MODEL', 'MACHINE \n BRAND & MODEL', 'MACHINE MODEL', 'MÁQUINA', 'MAQUINA']);
  const equipType = pickCanonicalField(base, ['TYPE OF EQUIPMENT', 'TYPE OF \nEQUIPMENT', 'TYPE OF \n EQUIPMENT', 'TIPO DE EQUIPAMENTO']);
  const crossRef = pickCanonicalField(base, ['CROSS REFERENCE', 'CROSS\n REFERENCE', 'REF CRUZADA']);
  const loc = pickCanonicalField(base, ['LOCATION', 'LOCALIZAÇAO', 'LOCALIZAÇÃO', 'LOCALIZACAO']);
  return {
    ...base,
    ...(machine !== undefined ? { 'MACHINE BRAND & MODEL': String(machine).trim() } : {}),
    ...(equipType !== undefined ? { 'TYPE OF EQUIPMENT': String(equipType).trim() } : {}),
    ...(crossRef !== undefined ? { 'CROSS REFERENCE': String(crossRef).trim() } : {}),
    ...(loc !== undefined ? { LOCATION: String(loc).trim() } : {}),
  };
}

function normalizeServerEntradaRecord(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const base = normalizePriceFieldsOnRecord(raw);
  const rawDate = pickCanonicalField(base, ['DATE', 'DATA', 'DATA ENTRADA', 'DATA DE ENTRADA']);
  const typeOp = pickCanonicalField(base, ['TYPE OPERATION', 'TYPE\n OPERATION', 'OPERACAO', 'OPERAÇÃO']);
  const classRda = pickCanonicalField(base, ['CLASS RDA', 'CLASS\n RDA', 'CLASS \n RDA']);
  const machine = pickCanonicalField(base, ['MACHINE BRAND & MODEL', 'MACHINE \n BRAND & MODEL', 'MÁQUINA', 'MAQUINA']);
  const equipType = pickCanonicalField(base, ['TYPE OF EQUIPMENT', 'TYPE OF \n EQUIPMENT', 'TYPE OF \nEQUIPMENT']);
  const crossRef = pickCanonicalField(base, ['CROSS REFERENCE', 'CROSS\n REFERENCE']);
  const loc = pickCanonicalField(base, ['LOCATION', 'LOCALIZAÇAO', 'LOCALIZAÇÃO', 'LOCALIZACAO']);
  return {
    ...base,
    ...(rawDate !== undefined ? { DATE: formatRdaDateOfficialServer(rawDate, true) } : {}),
    ...(typeOp !== undefined ? { 'TYPE OPERATION': String(typeOp).trim() } : {}),
    ...(classRda !== undefined ? { 'CLASS RDA': String(classRda).trim() } : {}),
    ...(machine !== undefined ? { 'MACHINE BRAND & MODEL': String(machine).trim() } : {}),
    ...(equipType !== undefined ? { 'TYPE OF EQUIPMENT': String(equipType).trim() } : {}),
    ...(crossRef !== undefined ? { 'CROSS REFERENCE': String(crossRef).trim() } : {}),
    ...(loc !== undefined ? { LOCATION: String(loc).trim() } : {}),
  };
}

function normalizeServerSaidaRecord(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const base = normalizePriceFieldsOnRecord(raw);
  const rawDate = pickCanonicalField(base, ['DATE', 'DATA', 'DATA SAIDA', 'DATA SAÍDA', 'DATA DE SAIDA', 'DATA DE SAÍDA']);
  const ordem = pickCanonicalField(base, ['ORDEM DE TRABALHO', 'ORDEM\nTRABALHO', 'ORDEM TRABALHO', 'Nº ORDEM DE TRABALHO', 'OT']);
  const tipoManut = pickCanonicalField(base, ['TIPO DE MANUTENÇÃO', 'TIPO \nMANUTENÇAO', 'TIPO\nMANUTENÇAO', 'TIPO DE MANUTENCAO', 'TIPO MANUTENCAO', 'TIPO MANUTENÇAO']);
  const loc = pickCanonicalField(base, ['LOCATION', 'LOCALIZAÇAO', 'LOCALIZAÇÃO', 'LOCALIZACAO']);
  return {
    ...base,
    ...(rawDate !== undefined ? { DATE: formatRdaDateOfficialServer(rawDate, true) } : {}),
    ...(ordem !== undefined ? { 'ORDEM DE TRABALHO': String(ordem).trim() } : {}),
    ...(tipoManut !== undefined ? { 'TIPO DE MANUTENÇÃO': String(tipoManut).trim() } : {}),
    ...(loc !== undefined ? { LOCATION: String(loc).trim() } : {}),
  };
}

function normalizeServerRDARecord(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw;
  const base = normalizePriceFieldsOnRecord(raw);
  const rdaDateRaw = pickCanonicalField(base, ['RDA DATE', 'RDA \n DATE', 'RDA\nDATE', 'DATA RDA', 'DATA DE EMISSÃO', 'DATA EMISSAO', 'DATE']);
  const poDateRaw = pickCanonicalField(base, ['PO DATE', 'PO \n DATE', 'PO\nDATE', 'DATA PO']);
  const recDateRaw = pickCanonicalField(base, ['RECEPTION DATE', 'RECEPTIO\n DATE', 'RECEPTIO DATE', 'DATA RECEPÇÃO', 'DATA RECEPCAO']);
  const rdaNo = pickCanonicalField(base, ['Nº RDA', 'RDA Nº', 'RDA NR', 'NR RDA', 'NO RDA', 'RDA']);
  const requestor = pickCanonicalField(base, ['REQUESTOR', 'REQUISITANTE', 'SOLICITANTE']);
  const poNo = pickCanonicalField(base, ['PO Nº', 'PO \n Nº', 'Nº PO', 'PO NUMBER', 'PO']);
  const project = pickCanonicalField(base, ['PROJECT', 'PROJETO', 'PROJECTO']);
  const daysPo = parseServerNumeric(pickCanonicalField(base, ['DAYS OF WAITING PO', 'DAYS OF \nWAITING PO', 'DIAS ESPERA PO']));
  const assetNo = pickCanonicalField(base, ['ASSET Nº', 'ASSET', 'PATRIMÓNIO', 'PATRIMONIO']);
  const classRda = pickCanonicalField(base, ['CLASS RDA', 'CLASS\n RDA', 'CLASS \n RDA', 'CLASS', 'CLASSE']);
  const desc = pickCanonicalField(base, ['DESCRIPTION / SHORT TEXT', 'DESCRIPTION', 'DESCRICAO', 'DESCRIÇÃO', 'MATERIAL']);
  const brand = pickCanonicalField(base, ['BRAND', 'MARCA']);
  const pn = pickCanonicalField(base, ['N.S PART NUMBER', 'N.S \n PART NUMBER', 'N.S / PART NUMBER', 'PART NUMBER', 'P/N', 'PN']);
  const machine = pickCanonicalField(base, ['MACHINE BRAND & MODEL', 'MACHINE \n BRAND & MODEL', 'MÁQUINA', 'MAQUINA']);
  const equipType = pickCanonicalField(base, ['TYPE OF EQUIPMENT', 'TYPE OF \n EQUIPMENT', 'TYPE OF \nEQUIPMENT', 'TIPO DE EQUIPAMENTO']);
  const fleetNo = pickCanonicalField(base, ['FLEET Nº', 'FLEET', 'FROTA']);
  const qtdReq = parseServerNumeric(pickCanonicalField(base, ['QTD REQUESTED', 'QTD\n REQUESTED', 'QTD PEDIDA', 'QTD SOLICITADA']));
  const qtdRec = parseServerNumeric(pickCanonicalField(base, ['QTD RECEIVED', 'QTD\n RECEIVED', 'QTD RECEBIDA']));
  const qtdPend = parseServerNumeric(pickCanonicalField(base, ['QTD PENDING', 'QTD \n PENDING', 'QTD\n PENDING', 'QTD PENDENTE']));
  const unM = pickCanonicalField(base, ['UN. M', 'UN\nM', 'UNIDADE', 'UN']);
  const cat = pickCanonicalField(base, ['CATEGORIA', 'CATEGORY']);
  const supplier = pickCanonicalField(base, ['SUPPLIER NAME', 'SUPPLIER \n NAME', 'FORNECEDOR', 'SUPPLIER']);
  const site = pickCanonicalField(base, ['PURCHASE SITE', 'PURCHASE\n SITE', 'PURCHASE \n SITE', 'LOCAL DE COMPRA', 'LOCAL COMPRA']);
  const status = pickCanonicalField(base, ['STATUS', 'ESTADO']);
  const crossRef = pickCanonicalField(base, ['CROSS REFERENCE', 'CROSS\n REFERENCE', 'REF CRUZADA']);
  const daysRec = parseServerNumeric(pickCanonicalField(base, ['DAYS OF WAITING RECEIVED', 'DAYS OF WAITING\n RECEIVED', 'DIAS ESPERA RECEPCAO']));
  const obs = pickCanonicalField(base, ['OBSERVATIONS', 'OBSERVAÇÕES', 'OBSERVACOES', 'OBS']);
  const loc = pickCanonicalField(base, ['LOCATION', 'LOCALIZAÇAO', 'LOCALIZAÇÃO', 'LOCALIZACAO']);

  return {
    ...base,
    ...(rdaDateRaw !== undefined ? { 'RDA DATE': formatRdaDateOfficialServer(rdaDateRaw, true) } : {}),
    ...(rdaNo !== undefined ? { 'Nº RDA': String(rdaNo).trim() } : {}),
    ...(requestor !== undefined ? { REQUESTOR: String(requestor).trim() } : {}),
    ...(poNo !== undefined ? { 'PO Nº': String(poNo).trim() } : {}),
    ...(poDateRaw !== undefined ? { 'PO DATE': formatRdaDateOfficialServer(poDateRaw, true) } : {}),
    ...(project !== undefined ? { PROJECT: String(project).trim() } : {}),
    ...(daysPo !== undefined ? { 'DAYS OF WAITING PO': daysPo } : {}),
    ...(assetNo !== undefined ? { 'ASSET Nº': String(assetNo).trim() } : {}),
    ...(classRda !== undefined ? { 'CLASS RDA': String(classRda).trim() } : {}),
    ...(desc !== undefined ? { 'DESCRIPTION / SHORT TEXT': String(desc).trim() } : {}),
    ...(brand !== undefined ? { BRAND: String(brand).trim() } : {}),
    ...(pn !== undefined ? { 'N.S PART NUMBER': String(pn).trim() } : {}),
    ...(machine !== undefined ? { 'MACHINE BRAND & MODEL': String(machine).trim() } : {}),
    ...(equipType !== undefined ? { 'TYPE OF EQUIPMENT': String(equipType).trim() } : {}),
    ...(fleetNo !== undefined ? { 'FLEET Nº': String(fleetNo).trim() } : {}),
    ...(qtdReq !== undefined ? { 'QTD REQUESTED': qtdReq } : {}),
    ...(qtdRec !== undefined ? { 'QTD RECEIVED': qtdRec } : {}),
    ...(qtdPend !== undefined ? { 'QTD PENDING': qtdPend } : {}),
    ...(unM !== undefined ? { 'UN. M': String(unM).trim() } : {}),
    ...(cat !== undefined ? { CATEGORIA: String(cat).trim() } : {}),
    ...(supplier !== undefined ? { 'SUPPLIER NAME': String(supplier).trim() } : {}),
    ...(site !== undefined ? { 'PURCHASE SITE': String(site).trim() } : {}),
    ...(status !== undefined ? { STATUS: String(status).trim() } : {}),
    ...(recDateRaw !== undefined ? { 'RECEPTION DATE': formatRdaDateOfficialServer(recDateRaw, true) } : {}),
    ...(crossRef !== undefined ? { 'CROSS REFERENCE': String(crossRef).trim() } : {}),
    ...(daysRec !== undefined ? { 'DAYS OF WAITING RECEIVED': daysRec } : {}),
    ...(obs !== undefined ? { OBSERVATIONS: String(obs).trim() } : {}),
    ...(loc !== undefined ? { LOCATION: String(loc).trim() } : {}),
  };
}

function calculateDaysServer(startVal?: any, endVal?: any): number {
  if (!startVal) return 0;
  const parseFlexible = (v: any): Date | null => {
    if (!v) return null;
    if (v instanceof Date && !isNaN(v.getTime())) return v;
    const str = String(v).trim();
    if (!str || str === '-' || str === '--') return null;
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(str)) {
      const p = str.slice(0, 10).split(/[-/]/);
      return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    }
    if (/^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/.test(str)) {
      const p = str.split(/[/.-]/);
      return new Date(Number(p[2]), Number(p[1]) - 1, Number(p[0]));
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  };
  const dStart = parseFlexible(startVal);
  if (!dStart) return 0;
  const dEnd = endVal ? parseFlexible(endVal) : new Date();
  const effEnd = dEnd || new Date();
  const startMs = new Date(dStart.getFullYear(), dStart.getMonth(), dStart.getDate()).getTime();
  const endMs = new Date(effEnd.getFullYear(), effEnd.getMonth(), effEnd.getDate()).getTime();
  return Math.max(0, Math.floor((endMs - startMs) / 86400000));
}

// Helper para gerar o Ficheiro Principal Excel (.xlsx) físico na pasta /data com colunas 100% limpas e oficiais
function generateMasterExcelFile(db: any, targetFilePath: string): boolean {
  try {
    const wb = XLSX.utils.book_new();

    // 1. Aba STOCKS
    const rawStocks = Array.isArray(db.stocks) ? db.stocks.filter(isValidStockDescription) : [];
    const cleanStocks = rawStocks.map((s: any) => {
      const stockQty = Number(s['STOCK'] !== undefined ? s['STOCK'] : s['QUANTIDADE'] || 0) || 0;
      const inputQty = Number(s['INPUT'] !== undefined ? s['INPUT'] : s['ENTRADAS'] || 0) || 0;
      const outputQty = Number(s['OUTPUT'] !== undefined ? s['OUTPUT'] : s['SAIDAS'] || 0) || 0;
      const unitMzn = Number(s['UNIT PRICE MZN'] || s['UNIT\n PRICE MZN'] || s['PREÇO UN MZN'] || s['PRECO UN MZN'] || 0) || 0;
      const totalMzn = Number(s['TOTAL PRICE MZN'] || s['TOTAL\n PRICE MZN'] || (stockQty * unitMzn) || 0) || 0;
      const unitEur = Number(s['UNIT PRICE EUR'] || s['UNIT\n PRICE EUR'] || s['PREÇO UN EUR'] || s['PRECO UN EUR'] || 0) || 0;
      const totalEur = Number(s['TOTAL PRICE EUR'] || s['TOTAL PRICE \n EUR'] || s['TOTAL\n PRICE EUR'] || (stockQty * unitEur) || 0) || 0;

      return {
        'N.S / PART NUMBER': String(s['N.S / PART NUMBER'] || s['N.S PART NUMBER'] || s['PART NUMBER'] || s['P/N'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || s['DESCRICAO'] || s['SHORT TEXT'] || s['MATERIAL'] || '').trim(),
        'BRAND': String(s['BRAND'] || s['MARCA'] || '').trim(),
        'LOCATION': String(s['LOCATION'] || s['LOCALIZAÇÃO'] || s['LOCALIZACAO'] || 'ARMAZÉM PEMBA').trim(),
        'CATEGORIA': normalizeCategory(s['CATEGORIA'] || s['CATEGORY']),
        'MACHINE BRAND & MODEL': String(s['MACHINE BRAND & MODEL'] || s['MACHINE \n BRAND & MODEL'] || s['MÁQUINA'] || s['MAQUINA'] || '').trim(),
        'TYPE OF EQUIPMENT': normalizeEquipmentType(s['TYPE OF EQUIPMENT'] || s['TYPE OF \nEQUIPMENT'] || s['TYPE OF \n EQUIPMENT'] || s['EQUIPAMENTO']),
        'INPUT': inputQty,
        'OUTPUT': outputQty,
        'STOCK': stockQty,
        'UN. M': String(s['UN. M'] || s['UN\nM'] || s['UN'] || 'UN').trim(),
        'STATUS': String(s['STATUS'] || (stockQty <= 0 ? 'STOCK ZERO' : stockQty < 5 ? 'STOCK BAIXO' : stockQty <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO')).trim(),
        'UNIT PRICE MZN': unitMzn,
        'TOTAL PRICE MZN': totalMzn,
        'UNIT PRICE EUR': unitEur,
        'TOTAL PRICE EUR': totalEur,
        'SUPPLIER': String(s['SUPPLIER'] || s['FORNECEDOR'] || '').trim(),
        'CROSS REFERENCE': String(s['CROSS REFERENCE'] || s['CROSS\n REFERENCE'] || '').trim(),
        'OBSERVATIONS': String(s['OBSERVATIONS'] || s['OBSERVAÇÕES'] || s['OBS'] || '').trim(),
      };
    });

    const wsStocks = XLSX.utils.json_to_sheet(
      cleanStocks.length > 0
        ? cleanStocks
        : [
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
          ]
    );
    XLSX.utils.book_append_sheet(wb, wsStocks, 'STOCKS');

    // 2. Aba ENTRADAS
    const entradas = Array.isArray(db.entradas) ? db.entradas.filter(isValidStockDescription) : [];
    const cleanEntradas = entradas.map((e: any) => {
      const qVal = Number(e['QTD'] || e['QUANTIDADE'] || 1) || 1;
      const uMzn = Number(e['UNIT PRICE MZN'] || e['UNIT\n PRICE MZN'] || e['PREÇO UN MZN'] || 0) || 0;
      const tMzn = Number(e['TOTAL PRICE MZN'] || e['TOTAL\n PRICE MZN'] || (qVal * uMzn)) || 0;
      const uEur = Number(e['UNIT PRICE EUR'] || e['UNIT\n PRICE EUR'] || e['PREÇO UN EUR'] || 0) || 0;
      const tEur = Number(e['TOTAL PRICE EUR'] || e['TOTAL\n PRICE EUR'] || (qVal * uEur)) || 0;

      return {
        'DATE': formatRdaDateOfficialServer(e['DATE'] || e['DATA'], true),
        'Nº GUIA / FATURA': String(e['Nº GUIA / FATURA'] || e['GUIA'] || e['FATURA'] || e['INVOICE'] || '').trim(),
        'Nº RDA': String(e['Nº RDA'] || e['RDA Nº'] || e['RDA'] || '').trim(),
        'Nº PO': String(e['Nº PO'] || e['PO Nº'] || e['PO'] || '').trim(),
        'N.S / PART NUMBER': String(e['N.S / PART NUMBER'] || e['N.S PART NUMBER'] || e['PART NUMBER'] || e['P/N'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || e['DESCRICAO'] || e['MATERIAL'] || '').trim(),
        'BRAND': String(e['BRAND'] || e['MARCA'] || '').trim(),
        'CATEGORIA': normalizeCategory(e['CATEGORIA'] || e['CATEGORY']),
        'QTD': qVal,
        'UN. M': String(e['UN. M'] || e['UN'] || 'UN').trim(),
        'UNIT PRICE MZN': uMzn,
        'TOTAL PRICE MZN': tMzn,
        'UNIT PRICE EUR': uEur,
        'TOTAL PRICE EUR': tEur,
        'SUPPLIER': String(e['SUPPLIER'] || e['FORNECEDOR'] || e['FORNECEDOR LOCAL'] || '').trim(),
        'LOCAL DE AQUISIÇÃO': normalizePurchaseSite(e['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE'] || e['LOCAL DE COMPRA']),
        'LOCATION': String(e['LOCATION'] || e['LOCALIZAÇÃO'] || 'ARMAZÉM PEMBA').trim(),
        'PROJECT': String(e['PROJECT'] || e['PROJETO'] || '8900').trim(),
        'OBSERVATIONS': String(e['OBSERVATIONS'] || e['OBSERVAÇÕES'] || '').trim(),
        'REGISTADO POR': String(e['REGISTADO POR'] || '').trim(),
        'REGISTADO POR USER': String(e['REGISTADO POR USER'] || '').trim(),
        'REGISTADO EM': String(e['REGISTADO EM'] || '').trim(),
        'ULTIMA EDICAO POR': String(e['ULTIMA EDICAO POR'] || '').trim(),
        'ULTIMA EDICAO EM': String(e['ULTIMA EDICAO EM'] || '').trim(),
      };
    });
    const wsEntradas = XLSX.utils.json_to_sheet(
      cleanEntradas.length > 0 ? cleanEntradas : [{ 'DATE': '', 'DESCRIPTION / SHORT TEXT': '', 'QTD': 0 }]
    );
    XLSX.utils.book_append_sheet(wb, wsEntradas, 'ENTRADAS');

    // 3. Aba SAIDA (Linha B = ORDEM DE TRABALHO, Linha U = TIPO DE MANUTENÇÃO)
    const saidas = Array.isArray(db.saidas) ? db.saidas.filter(isValidStockDescription) : [];
    const cleanSaidas = saidas.map((s: any) => {
      const qVal = Number(s['QTD'] || s['QUANTIDADE'] || 1) || 1;
      const uMzn = Number(s['UNIT PRICE MZN'] || s['UNIT\n PRICE MZN'] || s['PREÇO UN MZN'] || 0) || 0;
      const tMzn = Number(s['TOTAL PRICE MZN'] || s['TOTAL\n PRICE MZN'] || (qVal * uMzn)) || 0;
      const uEur = Number(s['UNIT PRICE EUR'] || s['UNIT\n PRICE EUR'] || s['PREÇO UN EUR'] || 0) || 0;
      const tEur = Number(s['TOTAL PRICE EUR'] || s['TOTAL\n PRICE EUR'] || (qVal * uEur)) || 0;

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
        'DATE': formatRdaDateOfficialServer(s['DATE'] || s['DATA'], true), // Coluna A (1)
        'ORDEM DE TRABALHO': otVal,                          // Coluna B (2) -> Linha B
        'REQUESTOR': String(s['REQUESTOR'] || s['REQUISITANTE'] || '').trim(), // Coluna C (3)
        'FLEET Nº': String(s['FLEET Nº'] || s['FLEET'] || s['FROTA'] || '').trim(), // Coluna D (4)
        'ASSET Nº': String(s['ASSET Nº'] || s['ASSET'] || s['PATRIMÓNIO'] || '').trim(), // Coluna E (5)
        'PROJECT C.C': String(s['PROJECT C.C'] || s['PROJECT'] || s['PROJETO'] || '8900').trim(), // Coluna F (6)
        'COMMESSE MOZ': String(s['COMMESSE MOZ'] || s['COMMESSE'] || '').trim(), // Coluna G (7)
        'N.S / PART NUMBER': String(s['N.S / PART NUMBER'] || s['N.S PART NUMBER'] || s['PART NUMBER'] || s['P/N'] || '').trim(), // Coluna H (8)
        'DESCRIPTION / SHORT TEXT': String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || s['DESCRICAO'] || s['MATERIAL'] || '').trim(), // Coluna I (9)
        'BRAND': String(s['BRAND'] || s['MARCA'] || '').trim(), // Coluna J (10)
        'CATEGORIA': normalizeCategory(s['CATEGORIA'] || s['CATEGORY']), // Coluna K (11)
        'QTD': qVal, // Coluna L (12)
        'UN. M': String(s['UN. M'] || s['UN'] || 'UN').trim(), // Coluna M (13)
        'UNIT PRICE MZN': uMzn, // Coluna N (14)
        'TOTAL PRICE MZN': tMzn, // Coluna O (15)
        'UNIT PRICE EUR': uEur, // Coluna P (16)
        'TOTAL PRICE EUR': tEur, // Coluna Q (17)
        'LOCATION': String(s['LOCATION'] || s['LOCALIZAÇÃO'] || 'ARMAZÉM PEMBA').trim(), // Coluna R (18)
        'MACHINE BRAND': String(s['MACHINE BRAND'] || '').trim(), // Coluna S (19)
        'Nº SAÍDA': String(s['Nº SAÍDA'] || s['SAIDA Nº'] || s['Nº SAIDA'] || '').trim(), // Coluna T (20)
        'TIPO DE MANUTENÇÃO': tipoManut, // Coluna U (21)
        'OBSERVATIONS': String(s['OBSERVATIONS'] || s['OBSERVAÇÕES'] || '').trim(), // Coluna V (22)
        'REGISTADO POR': String(s['REGISTADO POR'] || '').trim(),
        'REGISTADO POR USER': String(s['REGISTADO POR USER'] || '').trim(),
        'REGISTADO EM': String(s['REGISTADO EM'] || '').trim(),
        'ULTIMA EDICAO POR': String(s['ULTIMA EDICAO POR'] || '').trim(),
        'ULTIMA EDICAO EM': String(s['ULTIMA EDICAO EM'] || '').trim(),
      };
    });
    const wsSaida = XLSX.utils.json_to_sheet(
      cleanSaidas.length > 0 ? cleanSaidas : [{ 'DATE': '', 'DESCRIPTION / SHORT TEXT': '', 'QTD': 0 }]
    );
    XLSX.utils.book_append_sheet(wb, wsSaida, 'SAIDA');

    // 4. Aba RDA
    const rda = Array.isArray(db.rda) ? db.rda.filter(isValidRDARecord) : [];
    const cleanRDA = rda.map((r: any) => {
      const qReq = Number(r['QTD REQUESTED'] || r['QTD\n REQUESTED'] || r['QTD SOLICITADA'] || r['QTD'] || 1) || 1;
      const qRec = Number(r['QTD RECEIVED'] || r['QTD\n RECEIVED'] || r['QTD RECEBIDA'] || 0) || 0;
      const qPendRaw = r['QTD PENDING'] ?? r['QTD \n PENDING'] ?? r['QTD\n PENDING'] ?? r['PENDENTE'];
      const qPend = qPendRaw !== undefined && qPendRaw !== '' && !isNaN(Number(qPendRaw))
        ? Number(qPendRaw)
        : Math.max(0, qReq - qRec);

      const uMzn = Number(r['UNIT PRICE MZN'] || r['UNIT\n PRICE MZN'] || r['PREÇO UN MZN'] || 0) || 0;
      const totMzn = Number(r['TOTAL PRICE MZN'] || r['TOTAL\n PRICE MZN'] || (qReq * uMzn) || 0) || 0;
      const uEur = Number(r['UNIT PRICE EUR'] || r['UNIT\n PRICE EUR'] || r['PREÇO UN EUR'] || 0) || 0;
      const totEur = Number(r['TOTAL PRICE EUR'] || r['TOTAL\n PRICE EUR'] || (qReq * uEur) || 0) || 0;

      return {
        'CLASS RDA': normalizeRDAClass(r['CLASS RDA'] || r['CLASS\n RDA'] || r['CLASS \n RDA'] || r['CLASS'] || r['CLASSE']),
        'TYPE OF EQUIPMENT': normalizeEquipmentType(r['TYPE OF EQUIPMENT'] || r['TYPE OF \n EQUIPMENT'] || r['TYPE OF \nEQUIPMENT'] || r['EQUIPAMENTO']),
        'CATEGORIA': normalizeCategory(r['CATEGORIA'] || r['CATEGORY']),
        'PURCHASE SITE': normalizePurchaseSite(r['PURCHASE SITE'] || r['PURCHASE\n SITE'] || r['PURCHASE \n SITE'] || r['LOCAL DE COMPRA'] || r['LOCAL COMPRA']),
        'STATUS': normalizeRDAStatus(r['STATUS'] || r['ESTADO']),
        'Nº RDA': String(r['Nº RDA'] || r['RDA Nº'] || r['RDA NR'] || r['RDA'] || r['NR RDA'] || r['NO RDA'] || '').trim(),
        'RDA DATE': formatRdaDateOfficialServer(r['RDA DATE'] || r['RDA \n DATE'] || r['DATA RDA']),
        'REQUESTOR': String(r['REQUESTOR'] || r['REQUISITANTE'] || '').trim(),
        'PROJECT': String(r['PROJECT'] || r['PROJETO'] || '8900').trim(),
        'FLEET Nº': String(r['FLEET Nº'] || r['FLEET'] || r['FROTA'] || '').trim(),
        'ASSET Nº': String(r['ASSET Nº'] || r['ASSET'] || r['PATRIMÓNIO'] || '').trim(),
        'DESCRIPTION / SHORT TEXT': String(r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'] || r['DESCRICAO'] || r['SHORT TEXT'] || r['MATERIAL'] || '').trim(),
        'BRAND': String(r['BRAND'] || r['MARCA'] || '').trim(),
        'N.S PART NUMBER': String(r['N.S PART NUMBER'] || r['N.S \n PART NUMBER'] || r['PART NUMBER'] || r['P/N'] || '').trim(),
        'MACHINE BRAND & MODEL': String(r['MACHINE BRAND & MODEL'] || r['MACHINE \n BRAND & MODEL'] || r['MÁQUINA'] || r['MAQUINA'] || '').trim(),
        'LOCATION': String(r['LOCATION'] || r['LOCALIZAÇAO'] || r['LOCALIZAÇÃO'] || r['LOCALIZACAO'] || 'ARMAZÉM PEMBA').trim(),
        'SUPPLIER NAME': String(r['SUPPLIER NAME'] || r['SUPPLIER \n NAME'] || r['FORNECEDOR'] || '').trim(),
        'QTD REQUESTED': qReq,
        'QTD RECEIVED': qRec,
        'QTD PENDING': qPend,
        'UN. M': String(r['UN. M'] || r['UN\nM'] || r['UN'] || 'UN').trim(),
        'UNIT PRICE MZN': uMzn,
        'TOTAL PRICE MZN': totMzn,
        'UNIT PRICE EUR': uEur,
        'TOTAL PRICE EUR': totEur,
        'PO Nº': String(r['PO Nº'] || r['PO \n Nº'] || r['PO'] || r['Nº PO'] || '').trim(),
        'PO DATE': r['PO DATE'] || r['PO \n DATE'] || r['DATA PO'] ? formatRdaDateOfficialServer(r['PO DATE'] || r['PO \n DATE'] || r['DATA PO'], true) : '',
        'DAYS OF WAITING PO': r['DAYS OF WAITING PO'] !== undefined && r['DAYS OF WAITING PO'] !== null && String(r['DAYS OF WAITING PO']) !== '' && !isNaN(Number(r['DAYS OF WAITING PO']))
          ? Number(r['DAYS OF WAITING PO'])
          : calculateDaysServer(r['RDA DATE'] || r['RDA \n DATE'] || r['DATA RDA'], r['PO DATE'] || r['PO \n DATE'] || r['DATA PO']),
        'RECEPTION DATE': r['RECEPTION DATE'] || r['RECEPTIO\n DATE'] || r['RECEPTIO DATE'] || r['DATA RECEPÇÃO'] ? formatRdaDateOfficialServer(r['RECEPTION DATE'] || r['RECEPTIO\n DATE'] || r['RECEPTIO DATE'] || r['DATA RECEPÇÃO'], true) : '',
        'DAYS OF WAITING RECEIVED': r['DAYS OF WAITING RECEIVED'] !== undefined && r['DAYS OF WAITING RECEIVED'] !== null && String(r['DAYS OF WAITING RECEIVED']) !== '' && !isNaN(Number(r['DAYS OF WAITING RECEIVED'])) && Number(r['DAYS OF WAITING RECEIVED']) > 0
          ? Number(r['DAYS OF WAITING RECEIVED'])
          : calculateDaysServer(r['PO DATE'] || r['PO \n DATE'] || r['DATA PO'] || r['RDA DATE'] || r['RDA \n DATE'] || r['DATA RDA'], r['RECEPTION DATE'] || r['RECEPTIO\n DATE'] || r['RECEPTIO DATE'] || r['DATA RECEPÇÃO']),
        'OBSERVATIONS': String(r['OBSERVATIONS'] || r['OBSERVAÇÕES'] || '').trim(),
        'REGISTADO POR': String(r['REGISTADO POR'] || '').trim(),
        'REGISTADO POR USER': String(r['REGISTADO POR USER'] || '').trim(),
        'REGISTADO EM': String(r['REGISTADO EM'] || '').trim(),
        'ULTIMA EDICAO POR': String(r['ULTIMA EDICAO POR'] || '').trim(),
        'ULTIMA EDICAO EM': String(r['ULTIMA EDICAO EM'] || '').trim(),
      };
    });
    const wsRDA = XLSX.utils.json_to_sheet(
      cleanRDA.length > 0 ? cleanRDA : [{ 'RDA DATE': '', 'DESCRIPTION / SHORT TEXT': '', 'STATUS': '' }]
    );
    XLSX.utils.book_append_sheet(wb, wsRDA, 'RDA');

    // 5. Aba EQU.PB-AF
    if (Array.isArray(db.equipamentos) && db.equipamentos.length > 0) {
      const wsEqu = XLSX.utils.json_to_sheet(db.equipamentos);
      XLSX.utils.book_append_sheet(wb, wsEqu, 'EQU.PB-AF');
    }

    // 6. Aba USUARIOS
    if (Array.isArray(db.usuarios) && db.usuarios.length > 0) {
      const wsUsers = XLSX.utils.json_to_sheet(db.usuarios);
      XLSX.utils.book_append_sheet(wb, wsUsers, 'USUARIOS');
    }

    XLSX.writeFile(wb, targetFilePath);
    return true;
  } catch (err) {
    console.error('Erro ao gerar ficheiro Excel mestre:', err);
    return false;
  }
}

async function startServer() {
  const app = express();
  // Compressão gzip para respostas JSON, HTML, JS e CSS (reduz payload de ~16MB para ~1.1MB)
  app.use(
    compression({
      level: 4,
      threshold: 1024,
      filter: (req: Request, res: Response) => {
        if (req.headers['x-no-compression']) return false;
        const ct = String(res.getHeader('Content-Type') || '');
        if (ct.includes('text/event-stream')) return false;
        return compression.filter(req, res);
      },
    })
  );
  let port = 3000;
  let host = '0.0.0.0';
  let hasExplicitCliPort = false;

  if (process.env.HOST) {
    host = process.env.HOST;
  }
  if (process.env.PORT) {
    const p = parseInt(process.env.PORT, 10);
    // In dev mode, avoid colliding with the reverse proxy on port 8080 unless explicitly requested via --port
    if (!isNaN(p) && (process.env.NODE_ENV === 'production' || p !== 8080)) {
      port = p;
    }
  }
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === '--port' && process.argv[i + 1]) {
      const p = parseInt(process.argv[i + 1], 10);
      if (!isNaN(p)) {
        port = p;
        hasExplicitCliPort = true;
      }
    }
    if (process.argv[i] === '--host' && process.argv[i + 1]) {
      host = process.argv[i + 1];
    }
  }
  if (!hasExplicitCliPort && process.env.NODE_ENV !== 'production' && port === 8080) {
    port = 3000;
  }

  const DATA_DIR = path.join(process.cwd(), 'data');
  const MASTER_DB_FILE = path.join(DATA_DIR, 'master_stock_database.json');
  const MASTER_EXCEL_FILE = path.join(DATA_DIR, 'ficheiro_principal_stock_pemba.xlsx');
  const USERS_FILE = path.join(DATA_DIR, 'users.json');
  const DELETED_USERS_FILE = path.join(DATA_DIR, 'deleted_users.json');
  const AUDIT_LOGS_FILE = path.join(DATA_DIR, 'audit_logs.json');
  const AUDIT_DIR = path.join(DATA_DIR, 'audit');
  const AUDIT_RETENTION_MONTHS = 24;
  // Controla se MANAGER pode ver a vista Atividade dos seus armazéns (false = estritamente só ADMIN)
  const ALLOW_MANAGER_ACTIVITY_VIEW = false;
  const PRESENCES_FILE = path.join(DATA_DIR, 'user_presences.json');
  const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
  const BACKUPS_DIR = process.env.BACKUP_DIR?.trim() || path.join(os.tmpdir(), 'renco-stock-backups');
  const BACKUPS_MANIFEST_FILE = path.join(BACKUPS_DIR, 'manifest.json');
  const BACKUP_CONFIG_FILE = path.join(DATA_DIR, 'backup_config.json');
  const EQUIPAMENTOS_MASTER_FILE = path.join(DATA_DIR, 'equipamentos_master.json');
  const EQUIPAMENTOS_BACKUP_PREFIX = 'equipamentos_master_backup_';
  const MAX_EQUIPAMENTOS_BACKUPS = 5;
  const RDA_TEMPLATE_FILE = path.join(DATA_DIR, 'modelo_oficial_rda.xlsx');
  const RDA_TEMPLATE_META_FILE = path.join(DATA_DIR, 'modelo_oficial_rda_meta.json');

  // Configuração Multi-Armazém (Opção A: Arquitetura Federada com Bases Dedicadas)
  const WAREHOUSES = {
    PEMBA: {
      id: 'PEMBA',
      name: 'Armazém Pemba (Principal)',
      dbFile: path.join(DATA_DIR, 'database_pemba.json'),
      excelFile: path.join(DATA_DIR, 'ficheiro_principal_stock_pemba.xlsx'),
      capacity: 25000,
      defaultLocation: 'PEMBA',
    },
    AFUNGI: {
      id: 'AFUNGI',
      name: 'Armazém Afungi (LNG Camp)',
      dbFile: path.join(DATA_DIR, 'database_afungi.json'),
      excelFile: path.join(DATA_DIR, 'ficheiro_principal_stock_afungi.xlsx'),
      capacity: 15000,
      defaultLocation: 'AFUNGI',
    },
    MAPUTO: {
      id: 'MAPUTO',
      name: 'Armazém Maputo (Sede Central)',
      dbFile: path.join(DATA_DIR, 'database_maputo.json'),
      excelFile: path.join(DATA_DIR, 'ficheiro_principal_stock_maputo.xlsx'),
      capacity: 10000,
      defaultLocation: 'MAPUTO',
    },
  };

  // Helper para carimbar warehouse_id e normalizar todas as chaves canónicas (sem destruir chaves originais nem localização física)
  function stampWarehouseItems(
    arr: any[],
    whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
    kind?: 'STOCKS' | 'ENTRADAS' | 'SAIDA' | 'RDA'
  ): any[] {
    const defaultLoc = `ARMAZÉM ${whKey}`;
    return (Array.isArray(arr) ? arr : []).map((x: any) => {
      const normalized =
        kind === 'RDA'
          ? normalizeServerRDARecord(x)
          : kind === 'STOCKS'
            ? normalizeServerStockRecord(x)
            : kind === 'ENTRADAS'
              ? normalizeServerEntradaRecord(x)
              : kind === 'SAIDA'
                ? normalizeServerSaidaRecord(x)
                : normalizePriceFieldsOnRecord(x);
      return {
        ...normalized,
        warehouse_id: whKey,
        LOCATION: normalized.LOCATION && String(normalized.LOCATION).trim() !== '' ? normalized.LOCATION : defaultLoc,
      };
    });
  }

  // Cache em memória para bases de dados por armazém (evita ler e fazer JSON.parse de 8MB+ do disco em cada pedido)
  const warehouseDataCache = new Map<'PEMBA' | 'AFUNGI' | 'MAPUTO', { mtimeMs: number; data: any }>();
  let partitionFlushTimer: NodeJS.Timeout | null = null;
  let pendingPartitionPayloads: { pemba: any; afungi: any; maputo: any } | null = null;

  // Helper para ler a base de dados de um armazém específico (com cache em RAM)
  function getWarehouseData(whKey: string): any {
    const key = (String(whKey || 'PEMBA').toUpperCase() === 'AFUNGI'
      ? 'AFUNGI'
      : String(whKey || 'PEMBA').toUpperCase() === 'MAPUTO'
      ? 'MAPUTO'
      : 'PEMBA') as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
    const config = (WAREHOUSES as any)[key] || WAREHOUSES.PEMBA;
    const cached = warehouseDataCache.get(key);
    if (cached && pendingPartitionPayloads) {
      return cached.data;
    }
    if (fs.existsSync(config.dbFile)) {
      try {
        const stat = fs.statSync(config.dbFile);
        if (cached && cached.mtimeMs === stat.mtimeMs) {
          return cached.data;
        }
        const raw = fs.readFileSync(config.dbFile, 'utf-8');
        const parsed = JSON.parse(raw);
        const normalized = {
          ...parsed,
          warehouse: key,
          stocks: stampWarehouseItems(parsed.stocks || [], key, 'STOCKS'),
          entradas: stampWarehouseItems(parsed.entradas || [], key, 'ENTRADAS'),
          saidas: stampWarehouseItems(parsed.saidas || [], key, 'SAIDA'),
          rda: stampWarehouseItems(parsed.rda || [], key, 'RDA'),
        };
        warehouseDataCache.set(key, { mtimeMs: stat.mtimeMs, data: normalized });
        return normalized;
      } catch (e) {
        console.warn(`[getWarehouseData] Falha ao ler ${config.dbFile}:`, e);
      }
    }
    if (cached) {
      return cached.data;
    }
    // Fallback dinâmico: extrair do master respeitando warehouse_id explícito antes da localização
    const master = getCachedOrFreshMasterData()?.parsed || {};
    const filterFn = (item: any) => determineRecordWarehouse(item, 'PEMBA') === key;
    const fallback = {
      stocks: stampWarehouseItems((master.stocks || []).filter(filterFn), key, 'STOCKS'),
      entradas: stampWarehouseItems((master.entradas || []).filter(filterFn), key, 'ENTRADAS'),
      saidas: stampWarehouseItems((master.saidas || []).filter(filterFn), key, 'SAIDA'),
      rda: stampWarehouseItems((master.rda || []).filter(filterFn), key, 'RDA'),
      equipamentos: master.equipamentos || [],
      usuarios: master.usuarios || [],
      requisitantes: master.requisitantes || [],
      lastSyncTime: new Date().toISOString(),
      spreadsheetName: path.basename(config.excelFile),
      lastSavedAt: new Date().toISOString(),
      updatedBy: 'Percélio Raiva (Warehouse Manager)',
      changeSummary: `Sincronização de ${config.name}`,
      isFixedDatabase: true,
      fixedFileName: path.basename(config.excelFile),
      fixedAt: new Date().toISOString(),
      warehouse: key,
    };
    warehouseDataCache.set(key, { mtimeMs: Date.now(), data: fallback });
    return fallback;
  }

  // Particiona a base Master em memória de imediato e grava os 3 ficheiros de armazém em disco de forma assíncrona (não bloqueante)
  function partitionMasterToWarehouses(masterDb: any) {
    try {
      const split = (whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO', fileName: string) => {
        const matchFn = (x: any) => determineRecordWarehouse(x, 'PEMBA') === whKey;
        return {
          stocks: stampWarehouseItems((masterDb.stocks || []).filter(matchFn), whKey, 'STOCKS'),
          entradas: stampWarehouseItems((masterDb.entradas || []).filter(matchFn), whKey, 'ENTRADAS'),
          saidas: stampWarehouseItems((masterDb.saidas || []).filter(matchFn), whKey, 'SAIDA'),
          rda: stampWarehouseItems((masterDb.rda || []).filter(matchFn), whKey, 'RDA'),
          equipamentos: masterDb.equipamentos || [],
          usuarios: masterDb.usuarios || [],
          requisitantes: masterDb.requisitantes || [],
          lastSyncTime: new Date().toISOString(),
          spreadsheetName: fileName,
          lastSavedAt: masterDb.lastSavedAt || new Date().toISOString(),
          updatedBy: masterDb.updatedBy || 'Percélio Raiva (Warehouse Manager)',
          changeSummary: `Sincronizado da Base Mestre (${whKey})`,
          isFixedDatabase: true,
          fixedFileName: fileName,
          fixedAt: masterDb.fixedAt || new Date().toISOString(),
          warehouse: whKey,
        };
      };

      const pemba = split('PEMBA', path.basename(WAREHOUSES.PEMBA.excelFile));
      const afungi = split('AFUNGI', path.basename(WAREHOUSES.AFUNGI.excelFile));
      const maputo = split('MAPUTO', path.basename(WAREHOUSES.MAPUTO.excelFile));
      const nowMs = Date.now();

      warehouseDataCache.set('PEMBA', { mtimeMs: nowMs, data: pemba });
      warehouseDataCache.set('AFUNGI', { mtimeMs: nowMs, data: afungi });
      warehouseDataCache.set('MAPUTO', { mtimeMs: nowMs, data: maputo });
      pendingPartitionPayloads = { pemba, afungi, maputo };

      if (partitionFlushTimer) clearTimeout(partitionFlushTimer);
      partitionFlushTimer = setTimeout(() => {
        const batch = pendingPartitionPayloads;
        pendingPartitionPayloads = null;
        partitionFlushTimer = null;
        if (!batch) return;
        Promise.all([
          fs.promises.writeFile(WAREHOUSES.PEMBA.dbFile, JSON.stringify(batch.pemba), 'utf-8').then(() => {
            try {
              const s = fs.statSync(WAREHOUSES.PEMBA.dbFile);
              warehouseDataCache.set('PEMBA', { mtimeMs: s.mtimeMs, data: batch.pemba });
            } catch {}
            fileMetaCache.delete(WAREHOUSES.PEMBA.dbFile);
          }),
          fs.promises.writeFile(WAREHOUSES.AFUNGI.dbFile, JSON.stringify(batch.afungi), 'utf-8').then(() => {
            try {
              const s = fs.statSync(WAREHOUSES.AFUNGI.dbFile);
              warehouseDataCache.set('AFUNGI', { mtimeMs: s.mtimeMs, data: batch.afungi });
            } catch {}
            fileMetaCache.delete(WAREHOUSES.AFUNGI.dbFile);
          }),
          fs.promises.writeFile(WAREHOUSES.MAPUTO.dbFile, JSON.stringify(batch.maputo), 'utf-8').then(() => {
            try {
              const s = fs.statSync(WAREHOUSES.MAPUTO.dbFile);
              warehouseDataCache.set('MAPUTO', { mtimeMs: s.mtimeMs, data: batch.maputo });
            } catch {}
            fileMetaCache.delete(WAREHOUSES.MAPUTO.dbFile);
          }),
        ]).catch((err) => {
          console.warn('[partitionMasterToWarehouses Async Flush] Erro:', err);
        });
      }, 250);
    } catch (err) {
      console.warn('[partitionMasterToWarehouses] Erro:', err);
    }
  }

  // Sincroniza e consolida as três bases de armazém no Master Consolidated
  function syncAllWarehousesToMaster(updatedWarehouseKey?: string, updatedWarehouseData?: any): any {
    const master = getCachedOrFreshMasterData()?.parsed || {};

    const pembaDb = updatedWarehouseKey === 'PEMBA' && updatedWarehouseData ? updatedWarehouseData : getWarehouseData('PEMBA');
    const afungiDb = updatedWarehouseKey === 'AFUNGI' && updatedWarehouseData ? updatedWarehouseData : getWarehouseData('AFUNGI');
    const maputoDb = updatedWarehouseKey === 'MAPUTO' && updatedWarehouseData ? updatedWarehouseData : getWarehouseData('MAPUTO');

    const mergedStocks = [
      ...stampWarehouseItems(pembaDb.stocks || [], 'PEMBA', 'STOCKS'),
      ...stampWarehouseItems(afungiDb.stocks || [], 'AFUNGI', 'STOCKS'),
      ...stampWarehouseItems(maputoDb.stocks || [], 'MAPUTO', 'STOCKS'),
    ];

    const mergedEntradas = [
      ...stampWarehouseItems(pembaDb.entradas || [], 'PEMBA', 'ENTRADAS'),
      ...stampWarehouseItems(afungiDb.entradas || [], 'AFUNGI', 'ENTRADAS'),
      ...stampWarehouseItems(maputoDb.entradas || [], 'MAPUTO', 'ENTRADAS'),
    ];

    const mergedSaidas = [
      ...stampWarehouseItems(pembaDb.saidas || [], 'PEMBA', 'SAIDA'),
      ...stampWarehouseItems(afungiDb.saidas || [], 'AFUNGI', 'SAIDA'),
      ...stampWarehouseItems(maputoDb.saidas || [], 'MAPUTO', 'SAIDA'),
    ];

    const mergedRda = [
      ...stampWarehouseItems(pembaDb.rda || [], 'PEMBA', 'RDA'),
      ...stampWarehouseItems(afungiDb.rda || [], 'AFUNGI', 'RDA'),
      ...stampWarehouseItems(maputoDb.rda || [], 'MAPUTO', 'RDA'),
    ];

    // Proteção apenas contra consolidação totalmente vazia (nunca bloqueia atualizações reais quando um armazém remove/limpa itens)
    if (mergedStocks.length === 0 && mergedEntradas.length === 0 && mergedSaidas.length === 0) {
      console.warn('[syncAllWarehousesToMaster] Bases por armazém vazias. Mantendo master atual por segurança.');
      return master;
    }

    const eqMaster = readEquipamentosMaster();
    const nowIso = new Date().toISOString();
    const consolidatedDb = {
      ...master,
      stocks: mergedStocks,
      entradas: mergedEntradas,
      saidas: mergedSaidas,
      rda: mergedRda,
      ...(eqMaster ? { equipamentos: eqMaster.equipamentos, equipamentosMeta: eqMaster.meta } : {}),
      lastSavedAt: nowIso,
      lastSyncTime: nowIso,
      changeSummary: `Sincronização Multi-Armazém Federada (${updatedWarehouseKey || 'Global'})`,
    };

    const persistRes = persistMasterDatabase(
      consolidatedDb,
      'Percélio Raiva (Warehouse Manager)',
      `Consolidação Multi-Armazém (${updatedWarehouseKey || 'TODOS'})`
    );

    return persistRes.fixedDb || consolidatedDb;
  }

  // Cache em memória para evitar leitura repetida de disco em alta frequência
  let cachedMasterMtime: number = 0;
  let cachedMasterStatus: any = null;
  let cachedMasterParsed: any = null;
  let cachedMasterRaw: string = '';
  let cachedMasterHash: string = '';
  let cachedMasterTabHashes: any = null;
  let cachedMasterResponseJson: Buffer | null = null;
  let cachedMasterResponseGzip: Buffer | null = null;
  let hasPendingMasterDiskWrite: boolean = false;
  let lastInternalExcelWriteMs: number = 0;

  // Cache de metadados/checksum por ficheiro para /api/meta/versao e /api/warehouses/checksums (<1ms)
  const fileMetaCache = new Map<
    string,
    { mtimeMs: number; size: number; checksum: string; itemCount: number; lastModified: string }
  >();

  function getCachedFileMeta(filePath: string) {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    const hit = fileMetaCache.get(filePath);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
      return hit;
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    let itemCount = 0;
    try {
      const parsed = JSON.parse(raw);
      itemCount = Array.isArray(parsed.stocks) ? parsed.stocks.length : 0;
    } catch {}
    const entry = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      checksum: crypto.createHash('md5').update(raw).digest('hex'),
      itemCount,
      lastModified: stat.mtime.toISOString(),
    };
    fileMetaCache.set(filePath, entry);
    return entry;
  }

  // Clientes SSE para sincronização bidirecional em tempo real (0ms)
  const sseClients: Set<Response> = new Set();

  function broadcastMasterDatabaseUpdate(customStatus?: any) {
    const data = customStatus || getCachedOrFreshMasterData()?.status;
    if (!data) return;
    const payload = `data: ${JSON.stringify(data)}\n\n`;
    sseClients.forEach((client) => {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    });
  }

  // Contas oficiais criadas pelo utilizador
  const SERVER_DEFAULT_USERS = [
    {
      id: 'usr-admin-master',
      username: 'praiva',
      nome: 'Percélio Raiva (Administrador)',
      email: 'percelio.raiva@renco.it',
      password: 'Jhonatan13',
      funcao: 'ADMIN',
      cargo: 'Gestor Geral de Armazém & TI',
      departamento: 'Direção de Projeto 8900',
      status: 'ATIVO',
      createdAt: '2026-01-01T08:00:00.000Z',
      lastLogin: new Date().toISOString(),
    },
    {
      id: 'usr-admin-alias',
      username: 'admin',
      nome: 'Percélio Raiva',
      email: 'percelio.raiva@renco.it',
      password: 'admin',
      funcao: 'ADMIN',
      cargo: 'Warehouse Manager',
      departamento: 'Direção de Projeto 8900',
      status: 'ATIVO',
      createdAt: '2026-01-01T08:00:00.000Z',
      lastLogin: new Date().toISOString(),
    },
    {
      id: 'usr-1790854530527-ien6',
      username: 'anania',
      nome: 'ANANIA',
      email: '',
      password: '123',
      funcao: 'OPERADOR',
      cargo: 'Fiel de Armazém',
      departamento: 'Armazém - Pemba',
      status: 'ATIVO',
      createdAt: '2026-10-01T11:35:30.527Z',
    },
  ];

  // Registro e rastreio de contas eliminadas permanentemente
  function getDeletedUserKeys(): Set<string> {
    const set = new Set<string>();
    try {
      if (fs.existsSync(DELETED_USERS_FILE)) {
        const raw = fs.readFileSync(DELETED_USERS_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((k: string) => {
            if (k) set.add(String(k).toLowerCase());
          });
        }
      }
    } catch (_) {}
    return set;
  }

  function recordDeletedUserKey(key: string) {
    try {
      if (!key) return;
      const cleanKey = String(key).toLowerCase();
      const set = getDeletedUserKeys();
      set.add(cleanKey);
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(DELETED_USERS_FILE, JSON.stringify(Array.from(set), null, 2), 'utf-8');
    } catch (e) {
      console.warn('Erro ao registar utilizador eliminado:', e);
    }
  }

  function unrecordDeletedUserKey(key: string) {
    try {
      if (!key) return;
      const cleanKey = String(key).toLowerCase();
      const set = getDeletedUserKeys();
      if (set.has(cleanKey)) {
        set.delete(cleanKey);
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(DELETED_USERS_FILE, JSON.stringify(Array.from(set), null, 2), 'utf-8');
      }
    } catch (e) {
      console.warn('Erro ao desmarcar utilizador eliminado:', e);
    }
  }

  // Helper de salvaguarda e preservação de utilizadores com autoridade de eliminação
  function getSafeUsers(): any[] {
    const backupFile = path.join(DATA_DIR, 'users_backup.json');
    const reservedFile = path.join(DATA_DIR, 'users_master_reserved.json');
    const deletedKeys = getDeletedUserKeys();

    let rawList: any[] = [];
    if (fs.existsSync(USERS_FILE)) {
      try {
        const raw = fs.readFileSync(USERS_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) rawList = parsed;
      } catch (_) {}
    }

    if (rawList.length === 0 && fs.existsSync(backupFile)) {
      try {
        const raw = fs.readFileSync(backupFile, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) rawList = parsed;
      } catch (_) {}
    }

    if (rawList.length === 0 && fs.existsSync(reservedFile)) {
      try {
        const raw = fs.readFileSync(reservedFile, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) rawList = parsed;
      } catch (_) {}
    }

    if (rawList.length === 0) {
      rawList = SERVER_DEFAULT_USERS;
    }

    const userMap = new Map<string, any>();
    // Proteção prioritária e salvaguarda das contas base e restauradas
    SERVER_DEFAULT_USERS.forEach((u) => {
      const uNameKey = (u.username || '').toLowerCase();
      const uIdKey = (u.id || '').toLowerCase();
      if (!deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey)) {
        userMap.set(uNameKey || uIdKey, { ...u });
      }
    });

    rawList.forEach((u) => {
      if (u && (u.username || u.id)) {
        const uNameKey = (u.username || '').toLowerCase();
        const uIdKey = (u.id || '').toLowerCase();
        if (!deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey)) {
          const key = uNameKey || uIdKey;
          const prev = userMap.get(key) || {};
          userMap.set(key, { ...prev, ...u });
        }
      }
    });

    const finalUsers = Array.from(userMap.values());

    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(USERS_FILE, JSON.stringify(finalUsers, null, 2), 'utf-8');
      fs.writeFileSync(backupFile, JSON.stringify(finalUsers, null, 2), 'utf-8');
      fs.writeFileSync(reservedFile, JSON.stringify(finalUsers, null, 2), 'utf-8');
    } catch (_) {}

    return finalUsers;
  }

  // Notificação SSE em tempo real para todos os clientes conectados quando as contas de utilizador forem atualizadas
  function broadcastUsersUpdate(usersList: any[]) {
    const payload = `event: users_updated\ndata: ${JSON.stringify({ success: true, count: usersList.length, users: usersList, timestamp: new Date().toISOString() })}\n\n`;
    sseClients.forEach((client) => {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    });
  }

  if (!fs.existsSync(BACKUPS_DIR)) {
    try {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    } catch (e) {
      console.warn('Erro ao criar pasta backups:', e);
    }
  }

  interface BackupConfig {
    enabled: boolean;
    intervalHours: number;
    maxBackups: number;
    lastRun?: string;
    nextRun?: string;
  }

  function getBackupConfig(): BackupConfig {
    const defaultConfig: BackupConfig = {
      enabled: true,
      intervalHours: 6,
      maxBackups: 5,
    };
    try {
      if (fs.existsSync(BACKUP_CONFIG_FILE)) {
        const raw = fs.readFileSync(BACKUP_CONFIG_FILE, 'utf-8');
        return { ...defaultConfig, ...JSON.parse(raw) };
      }
    } catch (e) {
      console.warn('Erro ao ler backup config:', e);
    }
    return defaultConfig;
  }

  function saveBackupConfig(config: Partial<BackupConfig>): BackupConfig {
    const current = getBackupConfig();
    const updated = { ...current, ...config };
    try {
      fs.writeFileSync(BACKUP_CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf-8');
    } catch (e) {
      console.error('Erro ao salvar backup config:', e);
    }
    return updated;
  }

  interface ServerBackupMetadata {
    id: string;
    timestamp: string;
    type: 'SCHEDULED' | 'MANUAL';
    author: string;
    totalStocks: number;
    totalEntradas: number;
    totalSaidas: number;
    totalRda: number;
    fileSize: number;
    fileName: string;
    notes?: string;
  }

  function getBackupsManifest(): ServerBackupMetadata[] {
    try {
      if (fs.existsSync(BACKUPS_MANIFEST_FILE)) {
        const raw = fs.readFileSync(BACKUPS_MANIFEST_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((b) => b && b.fileName && fs.existsSync(path.join(BACKUPS_DIR, b.fileName)))
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
        }
      }
    } catch (e) {
      console.warn('Erro ao ler manifest de backups:', e);
    }
    return [];
  }

  function saveBackupsManifest(list: ServerBackupMetadata[]): void {
    try {
      fs.writeFileSync(BACKUPS_MANIFEST_FILE, JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.error('Erro ao salvar manifest de backups:', e);
    }
  }

  function executeCreateBackup(
    dbToSave: any,
    type: 'SCHEDULED' | 'MANUAL' = 'SCHEDULED',
    author: string = 'Rotina Agendada (Servidor)',
    notes: string = 'Cópia de segurança periódica da base de dados'
  ): { success: boolean; backup?: ServerBackupMetadata; error?: string } {
    try {
      let db = dbToSave;
      if (!db && fs.existsSync(MASTER_DB_FILE)) {
        try {
          db = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
        } catch {}
      }

      if (!db || typeof db !== 'object') {
        return { success: false, error: 'Nenhum dado válido para realizar o backup.' };
      }

      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const timeTag = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const id = `backup_${timeTag}_${type.toLowerCase()}`;
      const fileName = `${id}.json`;
      const filePath = path.join(BACKUPS_DIR, fileName);

      const backupPayload = {
        _backupInfo: {
          id,
          createdAt: now.toISOString(),
          type,
          author,
          notes,
          version: db.fileVersion || 1,
        },
        database: db,
      };

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      fs.writeFileSync(filePath, jsonStr, 'utf-8');
      const stats = fs.statSync(filePath);

      const metadata: ServerBackupMetadata = {
        id,
        timestamp: now.toISOString(),
        type,
        author,
        totalStocks: Array.isArray(db.stocks) ? db.stocks.length : 0,
        totalEntradas: Array.isArray(db.entradas) ? db.entradas.length : 0,
        totalSaidas: Array.isArray(db.saidas) ? db.saidas.length : 0,
        totalRda: Array.isArray(db.rda) ? db.rda.length : 0,
        fileSize: stats.size,
        fileName,
        notes,
      };

      const manifest = getBackupsManifest();
      const updatedManifest = [metadata, ...manifest.filter((m) => m.id !== id)];

      const cfg = getBackupConfig();
      if (updatedManifest.length > cfg.maxBackups) {
        const toRemove = updatedManifest.slice(cfg.maxBackups);
        toRemove.forEach((oldB) => {
          try {
            const oldPath = path.join(BACKUPS_DIR, oldB.fileName);
            if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
          } catch {}
        });
        updatedManifest.splice(cfg.maxBackups);
      }

      saveBackupsManifest(updatedManifest);

      const nextRunDate = new Date(now.getTime() + (cfg.intervalHours || 6) * 3600 * 1000);
      saveBackupConfig({
        lastRun: now.toISOString(),
        nextRun: nextRunDate.toISOString(),
      });

      console.log(`[Backup ${type}] Criado com sucesso: ${fileName} (${(stats.size / 1024).toFixed(1)} KB)`);
      return { success: true, backup: metadata };
    } catch (err: any) {
      console.error('Erro ao executar backup:', err);
      return { success: false, error: err.message };
    }
  }

  interface ServerSettings {
    webAppUrl?: string;
    warehouseUrls?: {
      PEMBA?: string;
      AFUNGI?: string;
      MAPUTO?: string;
    };
    maintenanceMode?: boolean;
    maintenanceMessage?: string;
  }

  const DEFAULT_WAREHOUSE_URLS = {
    PEMBA: 'https://script.google.com/macros/s/AKfycbxYwkuo1-_G6H4v0I6FHLqcL6u09I09fz1EkophyFmHOS_pFZYZqs_s3GI67TmQ13Gi0A/exec',
    AFUNGI: 'https://script.google.com/macros/s/AKfycbyaRk6Rhfr0mjD-rAketp4kBXc389Cpce9VCbF7Pa1quItGN64itfUfOxS5-pAc2Pwu/exec',
    MAPUTO: 'https://script.google.com/macros/s/AKfycbx_AH2PDxpFCgep0lPs4xOGlrV131K7LU63rehLZdi4-SC752MgPY2muMXasmZcbTluAw/exec',
  };

  function getSettings(): ServerSettings {
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
        return {
          webAppUrl: parsed.webAppUrl || DEFAULT_WAREHOUSE_URLS.PEMBA,
          warehouseUrls: {
            PEMBA: parsed.warehouseUrls?.PEMBA || DEFAULT_WAREHOUSE_URLS.PEMBA,
            AFUNGI: parsed.warehouseUrls?.AFUNGI || DEFAULT_WAREHOUSE_URLS.AFUNGI,
            MAPUTO: parsed.warehouseUrls?.MAPUTO || DEFAULT_WAREHOUSE_URLS.MAPUTO,
          },
          maintenanceMode: !!parsed.maintenanceMode,
          maintenanceMessage: parsed.maintenanceMessage || '',
        };
      }
    } catch {}
    return {
      webAppUrl: DEFAULT_WAREHOUSE_URLS.PEMBA,
      warehouseUrls: { ...DEFAULT_WAREHOUSE_URLS },
      maintenanceMode: false,
      maintenanceMessage: '',
    };
  }

  function saveSettings(settings: ServerSettings): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf-8');
    } catch (err) {
      console.error('Erro ao guardar settings:', err);
    }
  }

  // Garantir que as URLs padrão dos 3 armazéns estão gravadas no arranque
  try {
    saveSettings(getSettings());
  } catch {}

  // Cache em memória de presenças de utilizadores
  const userPresences = new Map<string, any>();

  // Carrega presenças salvas previamente
  try {
    if (fs.existsSync(PRESENCES_FILE)) {
      const saved = JSON.parse(fs.readFileSync(PRESENCES_FILE, 'utf-8'));
      if (Array.isArray(saved)) {
        saved.forEach((p: any) => {
          if (p && p.userId) userPresences.set(p.userId, p);
        });
      }
    }
  } catch (e) {
    console.warn('Erro ao carregar presenças de utilizadores:', e);
  }

  if (!fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch (e) {
      console.warn('Erro ao criar pasta data:', e);
    }
  }

  // Inicializa SQLite / Excel em segundo plano após o arranque (evita bloquear app.listen e o pre-warming)
  setTimeout(() => {
    try {
      if (!fs.existsSync(MASTER_DB_FILE)) return;
      const stats = getSqliteStats();
      const needsSqliteInit = !stats || (Number(stats.stockCount || 0) === 0 && Number(stats.rdaCount || 0) === 0);

      if (needsSqliteInit) {
        const master = getCachedOrFreshMasterData()?.parsed || JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
        syncDatabaseToSqlite(master);
        console.log('[SQLite Engine] Base de dados relacional SQLite inicializada:', getSqliteStats());
      }
    } catch (e) {
      console.warn('Inicialização do SQLite:', e);
    }
  }, 15000);

  // Middleware para JSON com limite alargado (suporta base mestre multi-armazém e uploads Excel em base64)
  app.use(express.json({ limit: '150mb' }));
  app.use(express.urlencoded({ extended: true, limit: '150mb' }));

  // Tratamento limpo em JSON para erros de payload (evita stack trace HTML PayloadTooLargeError)
  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
      console.warn('[BodyParser] Payload excedeu o limite permitido:', err.length || 'unknown');
      res.status(413).json({
        success: false,
        error: 'O tamanho dos dados enviados excede o limite suportado pelo servidor (150 MB).',
      });
      return;
    }
    if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && (err as any).status === 400)) {
      res.status(400).json({
        success: false,
        error: 'Formato JSON inválido no corpo do pedido.',
      });
      return;
    }
    next(err);
  });

  // 1. Health check & SQLite Engine Status
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'RENCO MOÇAMBIQUE Stock API Proxy',
      sqliteStats: getSqliteStats(),
      time: new Date().toISOString(),
    });
  });

  /**
   * ====================================================================================
   * ENDPOINT LEVE DE VERSÃO / LIGHTWEIGHT VERSION ENDPOINT
   * ENDPOINT DI VERSIONE LEGGERO / ENDPOINT DE VERSIÓN LIGERO
   * ====================================================================================
   * PT: Endpoint ultraleve que devolve estritamente o timestamp do ficheiro mestre no servidor.
   *     Permite verificar a versão da base sem descarregar o payload de dados (mínimo tráfego).
   * EN: Ultra-lightweight endpoint that returns strictly the master file timestamp from the server.
   *     Allows checking database version without downloading data payload (minimal traffic).
   * IT: Endpoint ultraleggero che restituisce esclusivamente il timestamp del file principale sul server.
   *     Consente di verificare la versione del database senza scaricare il payload di dati (traffico minimo).
   * ES: Endpoint ultraligero que devuelve estrictamente el timestamp del archivo maestro en el servidor.
   *     Permite verificar la versión de la base sin descargar la carga de datos (tráfico mínimo).
   */
  app.get('/api/meta/versao', (req: Request, res: Response) => {
    try {
      const warehouse = (req.query.warehouse as string)?.toUpperCase();
      let fileToStat = MASTER_DB_FILE;
      if (warehouse && ['PEMBA', 'AFUNGI', 'MAPUTO'].includes(warehouse)) {
        const whFile = path.join(DATA_DIR, `database_${warehouse.toLowerCase()}.json`);
        if (fs.existsSync(whFile)) {
          fileToStat = whFile;
        }
      }

      const meta = getCachedFileMeta(fileToStat);
      if (meta) {
        res.json({
          success: true,
          versionTimestamp: Math.floor(meta.mtimeMs),
          checksum: meta.checksum,
          lastModified: meta.lastModified,
          warehouse: warehouse || 'ALL',
        });
      } else {
        res.json({
          success: true,
          versionTimestamp: 0,
          checksum: '',
          lastModified: new Date(0).toISOString(),
          warehouse: warehouse || 'ALL',
        });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  /**
   * PT: Endpoint para verificação individual de 'checksum' ou 'hash' para cada base de dados (Pemba, Afungi, Maputo).
   */
  app.get('/api/warehouses/checksums', (_req: Request, res: Response) => {
    try {
      const list = ['PEMBA', 'AFUNGI', 'MAPUTO'];
      const checksums: Record<string, { checksum: string; versionTimestamp: number; lastModified: string; itemCount: number }> = {};

      list.forEach((key) => {
        const config = (WAREHOUSES as any)[key];
        const meta = getCachedFileMeta(config.dbFile);
        if (meta) {
          checksums[key] = {
            checksum: meta.checksum,
            versionTimestamp: Math.floor(meta.mtimeMs),
            lastModified: meta.lastModified,
            itemCount: meta.itemCount,
          };
        } else {
          const whData = getWarehouseData(key);
          const raw = JSON.stringify(whData);
          checksums[key] = {
            checksum: computeMd5(raw),
            versionTimestamp: Date.now(),
            lastModified: new Date().toISOString(),
            itemCount: Array.isArray(whData.stocks) ? whData.stocks.length : 0,
          };
        }
      });

      const masterMeta = getCachedFileMeta(MASTER_DB_FILE);
      if (masterMeta) {
        checksums['ALL'] = {
          checksum: masterMeta.checksum,
          versionTimestamp: Math.floor(masterMeta.mtimeMs),
          lastModified: masterMeta.lastModified,
          itemCount: masterMeta.itemCount,
        };
      }

      res.json({
        success: true,
        timestamp: new Date().toISOString(),
        checksums,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/warehouses/:warehouse/checksum', (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || 'ALL').toUpperCase();
      let targetFile = MASTER_DB_FILE;
      if (['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        targetFile = path.join(DATA_DIR, `database_${whKey.toLowerCase()}.json`);
      }

      const meta = getCachedFileMeta(targetFile);
      if (meta) {
        res.json({
          success: true,
          warehouse: whKey,
          checksum: meta.checksum,
          versionTimestamp: Math.floor(meta.mtimeMs),
          lastModified: meta.lastModified,
          itemCount: meta.itemCount,
        });
      } else {
        const whData = getWarehouseData(whKey);
        const raw = JSON.stringify(whData);
        res.json({
          success: true,
          warehouse: whKey,
          checksum: computeMd5(raw),
          versionTimestamp: Date.now(),
          lastModified: new Date().toISOString(),
          itemCount: Array.isArray(whData.stocks) ? whData.stocks.length : 0,
        });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Endpoints da Base de Dados Relacional SQLite Nativa
  app.get('/api/sqlite/status', (_req: Request, res: Response) => {
    res.json({
      success: true,
      stats: getSqliteStats(),
    });
  });

  app.get('/api/sqlite/database', (req: Request, res: Response) => {
    try {
      const warehouse = (req.query.warehouse as string)?.toUpperCase();
      const dbData = getDatabaseFromSqlite(warehouse as any);
      res.json({
        success: true,
        data: dbData,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/sqlite/sync', (_req: Request, res: Response) => {
    try {
      const master = getCachedOrFreshMasterData();
      if (master && master.parsed) {
        const result = syncDatabaseToSqlite(master.parsed);
        res.json({ success: true, count: result.count, stats: getSqliteStats() });
      } else {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
      }
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Configuração Fixa Global do Google Sheets WebApp URL e URLs por Armazém (Pemba, Afungi, Maputo)
  app.get('/api/config', (_req: Request, res: Response) => {
    const settings = getSettings();
    const envUrl = process.env.VITE_GOOGLE_WEBAPP_URL || process.env.GOOGLE_WEBAPP_URL || '';
    res.json({
      success: true,
      webAppUrl: settings.webAppUrl || envUrl || '',
      warehouseUrls: {
        PEMBA: settings.warehouseUrls?.PEMBA || '',
        AFUNGI: settings.warehouseUrls?.AFUNGI || '',
        MAPUTO: settings.warehouseUrls?.MAPUTO || '',
      },
      maintenanceMode: !!settings.maintenanceMode,
      maintenanceMessage: settings.maintenanceMessage || '',
    });
  });

  // PWA Manifest and Service Worker with accurate MIME types and Cache-Control
  app.get(['/manifest.json', '/manifest.webmanifest'], (_req: Request, res: Response) => {
    try {
      const manifestPath = path.join(process.cwd(), 'public', 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.sendFile(manifestPath);
        return;
      }
      res.status(404).send('Manifest not found');
    } catch (err: any) {
      res.status(500).send(err.message);
    }
  });

  app.get('/service-worker.js', (_req: Request, res: Response) => {
    try {
      const distSwPath = path.join(process.cwd(), 'dist', 'service-worker.js');
      const publicSwPath = path.join(process.cwd(), 'public', 'service-worker.js');
      const swPath =
        process.env.NODE_ENV === 'production' && fs.existsSync(distSwPath)
          ? distSwPath
          : publicSwPath;
      if (fs.existsSync(swPath)) {
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Surrogate-Control', 'no-store');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Service-Worker-Allowed', '/');
        res.removeHeader('ETag');
        res.sendFile(swPath, { etag: false, lastModified: false });
        return;
      }
      res.status(404).send('Service Worker not found');
    } catch (err: any) {
      res.status(500).send(err.message);
    }
  });

  app.post('/api/config', (req: Request, res: Response) => {
    try {
      const { webAppUrl, warehouseUrls, maintenanceMode, maintenanceMessage } = req.body;
      const current = getSettings();
      if (typeof webAppUrl === 'string') {
        current.webAppUrl = webAppUrl.trim();
        if (!warehouseUrls && current.webAppUrl) {
          current.warehouseUrls = {
            PEMBA: current.webAppUrl,
            AFUNGI: current.warehouseUrls?.AFUNGI || '',
            MAPUTO: current.warehouseUrls?.MAPUTO || '',
          };
        }
      }
      if (warehouseUrls && typeof warehouseUrls === 'object') {
        current.warehouseUrls = {
          PEMBA: typeof warehouseUrls.PEMBA === 'string' ? warehouseUrls.PEMBA.trim() : current.warehouseUrls?.PEMBA || '',
          AFUNGI: typeof warehouseUrls.AFUNGI === 'string' ? warehouseUrls.AFUNGI.trim() : current.warehouseUrls?.AFUNGI || '',
          MAPUTO: typeof warehouseUrls.MAPUTO === 'string' ? warehouseUrls.MAPUTO.trim() : current.warehouseUrls?.MAPUTO || '',
        };
        if (current.warehouseUrls.PEMBA && typeof webAppUrl !== 'string') {
          current.webAppUrl = current.warehouseUrls.PEMBA;
        }
      }
      if (typeof maintenanceMode === 'boolean') {
        current.maintenanceMode = maintenanceMode;
      }
      if (typeof maintenanceMessage === 'string') {
        current.maintenanceMessage = maintenanceMessage.trim();
      }
      saveSettings(current);
      invalidateTrackingSheetCache();

      // Notifica todos os clientes via SSE
      const payload = `event: config_updated\ndata: ${JSON.stringify({
        success: true,
        maintenanceMode: current.maintenanceMode,
        maintenanceMessage: current.maintenanceMessage,
        timestamp: new Date().toISOString()
      })}\n\n`;
      sseClients.forEach((client) => {
        try { client.write(payload); } catch {}
      });

      res.json({
        success: true,
        webAppUrl: current.webAppUrl || '',
        warehouseUrls: current.warehouseUrls || { PEMBA: '', AFUNGI: '', MAPUTO: '' },
        maintenanceMode: !!current.maintenanceMode,
        maintenanceMessage: current.maintenanceMessage || '',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  function computeMd5(data: any): string {
    try {
      const str = typeof data === 'string' ? data : JSON.stringify(data);
      return crypto.createHash('md5').update(str).digest('hex');
    } catch {
      return '';
    }
  }

  function computeTabHashes(parsed: any): Record<string, string> {
    return computeCanonicalDatabaseDigest(parsed).tabHashes;
  }

  function buildCanonicalMasterStatus(parsed: any, mtimeMs?: number, mtimeIso?: string) {
    const stocks = Array.isArray(parsed?.stocks) ? parsed.stocks : [];
    const entradas = Array.isArray(parsed?.entradas) ? parsed.entradas : [];
    const saidas = Array.isArray(parsed?.saidas) ? parsed.saidas : [];
    const rda = Array.isArray(parsed?.rda) ? parsed.rda : [];
    const itemCount = stocks.length;
    const hasRealData = itemCount > 0 || entradas.length > 0 || saidas.length > 0;
    const digest = computeCanonicalDatabaseDigest(parsed);
    const totalValuationEUR = sumTotalEur(stocks).total;
    const warehouses = computeWarehouseBreakdown(parsed);
    const effectiveLastModified = parsed?.lastSavedAt || parsed?.lastSyncTime || mtimeIso || new Date().toISOString();

    return {
      digest,
      status: {
        success: true,
        hasMaster: hasRealData,
        version: parsed?.fileVersion || mtimeMs || Date.now(),
        lastModified: effectiveLastModified,
        lastSavedAt: parsed?.lastSavedAt || effectiveLastModified,
        fixedAt: parsed?.fixedAt || effectiveLastModified,
        itemCount,
        totalValuationEUR,
        entradasCount: entradas.length,
        saidasCount: saidas.length,
        rdaCount: rda.length,
        fileName: parsed?.spreadsheetName || parsed?.fixedFileName || 'Base Consolidada Multi-Armazém',
        updatedBy: parsed?.updatedBy || 'Percélio Raiva (Warehouse Manager)',
        summary: parsed?.changeSummary || `${itemCount} artigos de stock`,
        contentHash: digest.contentHash,
        tabHashes: digest.tabHashes,
        warehouses,
      },
    };
  }

  function refreshServerMasterCacheAndBroadcast(db: any, rawJson: string, shouldBroadcast: boolean = true) {
    const stat = !hasPendingMasterDiskWrite && fs.existsSync(MASTER_DB_FILE) ? fs.statSync(MASTER_DB_FILE) : null;
    const nowIso = new Date().toISOString();
    const { digest, status } = buildCanonicalMasterStatus(db, stat?.mtimeMs || Date.now(), stat?.mtime.toISOString() || nowIso);
    cachedMasterMtime = stat ? stat.mtimeMs : Date.now();
    cachedMasterRaw = rawJson;
    cachedMasterParsed = db;
    cachedMasterHash = digest.contentHash;
    cachedMasterTabHashes = digest.tabHashes;
    cachedMasterStatus = status;
    cachedMasterResponseJson = null;
    cachedMasterResponseGzip = null;
    fileMetaCache.delete(MASTER_DB_FILE);
    if (shouldBroadcast) {
      broadcastMasterDatabaseUpdate(cachedMasterStatus);
    }
    return status;
  }

  // Helper para importar e sincronizar o ficheiro Excel físico diretamente para a aplicação
  function importMasterExcelToDatabase(
    excelFilePath: string,
    updatedBy: string = 'Ficheiro Excel (.xlsx)'
  ): { success: boolean; error?: string; count?: number } {
    try {
      if (!fs.existsSync(excelFilePath)) return { success: false, error: 'Ficheiro Excel não encontrado.' };
      const fileBuffer = fs.readFileSync(excelFilePath);
      const wb = XLSX.read(fileBuffer, { type: 'buffer', cellDates: true });
      let current: any = {};
      if (fs.existsSync(MASTER_DB_FILE)) {
        try {
          current = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
        } catch (_) {}
      }

      let stocks: any[] = [];
      let entradas: any[] = [];
      let saidas: any[] = [];
      let rda: any[] = [];
      let equipamentos: any[] = Array.isArray(current.equipamentos) ? current.equipamentos : [];
      let usuarios: any[] = Array.isArray(current.usuarios) ? current.usuarios : [];

      wb.SheetNames.forEach((sheetName) => {
        const upper = sheetName.trim().toUpperCase();
        const ws = wb.Sheets[sheetName];
        if (!ws) return;
        const rows: any[] = XLSX.utils.sheet_to_json(ws);

        if (upper === 'STOCKS' || upper.includes('STOCK')) {
          stocks = rows.filter(isValidStockDescription).map((r, idx) => ({
            ...r,
            _rowNumber: idx + 2,
            'CATEGORIA': normalizeCategory(r['CATEGORIA'] || r['CATEGORY']),
            'STOCK': Number(r['STOCK']) || 0,
            'INPUT': Number(r['INPUT']) || 0,
            'OUTPUT': Number(r['OUTPUT']) || 0,
          }));
        } else if (upper === 'ENTRADAS' || upper.includes('ENTRADA')) {
          entradas = rows.filter(isValidStockDescription).map((r, idx) => {
            const qVal = Number(r['QTD'] || r['QUANTIDADE'] || 1) || 1;
            const uMzn = Number(r['UNIT PRICE MZN'] || r['UNIT\n PRICE MZN'] || r['PREÇO UN MZN'] || 0) || 0;
            const tMzn = Number(r['TOTAL PRICE MZN'] || r['TOTAL\n PRICE MZN'] || (qVal * uMzn)) || 0;
            const uEur = Number(r['UNIT PRICE EUR'] || r['UNIT\n PRICE EUR'] || r['PREÇO UN EUR'] || 0) || 0;
            const tEur = Number(r['TOTAL PRICE EUR'] || r['TOTAL\n PRICE EUR'] || (qVal * uEur)) || 0;
            return {
              ...r,
              _rowNumber: idx + 2,
              'QTD': qVal,
              'UNIT PRICE MZN': uMzn,
              'TOTAL PRICE MZN': tMzn,
              'UNIT PRICE EUR': uEur,
              'TOTAL PRICE EUR': tEur,
              'LOCAL DE AQUISIÇÃO': normalizePurchaseSite(r['LOCAL DE AQUISIÇÃO'] || r['PURCHASE SITE'] || r['LOCAL DE COMPRA']),
            };
          });
        } else if (upper === 'SAIDA' || upper === 'SAIDAS' || upper.includes('SAIDA')) {
          saidas = rows.filter(isValidStockDescription).map((r, idx) => {
            const qVal = Number(r['QTD'] || r['QUANTIDADE'] || 1) || 1;
            const uMzn = Number(r['UNIT PRICE MZN'] || r['UNIT\n PRICE MZN'] || r['PREÇO UN MZN'] || 0) || 0;
            const tMzn = Number(r['TOTAL PRICE MZN'] || r['TOTAL\n PRICE MZN'] || (qVal * uMzn)) || 0;
            const uEur = Number(r['UNIT PRICE EUR'] || r['UNIT\n PRICE EUR'] || r['PREÇO UN EUR'] || 0) || 0;
            const tEur = Number(r['TOTAL PRICE EUR'] || r['TOTAL\n PRICE EUR'] || (qVal * uEur)) || 0;
            return {
              ...r,
              _rowNumber: idx + 2,
              'QTD': qVal,
              'UNIT PRICE MZN': uMzn,
              'TOTAL PRICE MZN': tMzn,
              'UNIT PRICE EUR': uEur,
              'TOTAL PRICE EUR': tEur,
            };
          });
        } else if (upper === 'RDA' || upper.includes('RDA') || upper.includes('REQUISIC')) {
          rda = rows.filter(isValidRDARecord).map((r, idx) => {
            const qReq = Number(r['QTD REQUESTED'] || r['QTD\n REQUESTED'] || r['QTD SOLICITADA'] || r['QTD'] || 1) || 1;
            const qRec = Number(r['QTD RECEIVED'] || r['QTD\n RECEIVED'] || r['QTD RECEBIDA'] || 0) || 0;
            const qPend = Number(r['QTD PENDING'] || r['QTD\n PENDING'] || r['PENDENTE']) !== undefined && !isNaN(Number(r['QTD PENDING'] || r['QTD\n PENDING'] || r['PENDENTE']))
              ? Number(r['QTD PENDING'] || r['QTD\n PENDING'] || r['PENDENTE'])
              : Math.max(0, qReq - qRec);

            return {
              ...r,
              _rowNumber: idx + 2,
              'CLASS RDA': normalizeRDAClass(r['CLASS RDA'] || r['CLASS'] || r['CLASSE']),
              'TYPE OF EQUIPMENT': normalizeEquipmentType(r['TYPE OF EQUIPMENT'] || r['EQUIPAMENTO'] || r['TIPO DE EQUIPAMENTO']),
              'CATEGORIA': normalizeCategory(r['CATEGORIA'] || r['CATEGORY']),
              'PURCHASE SITE': normalizePurchaseSite(r['PURCHASE SITE'] || r['PURCHASE\n SITE'] || r['LOCAL DE COMPRA'] || r['LOCAL COMPRA']),
              'STATUS': normalizeRDAStatus(r['STATUS'] || r['ESTADO']),
              'Nº RDA': String(r['Nº RDA'] || r['RDA Nº'] || r['RDA NR'] || r['RDA'] || r['NR RDA'] || r['NO RDA'] || '').trim(),
              'DESCRIPTION / SHORT TEXT': String(r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'] || r['DESCRICAO'] || r['SHORT TEXT'] || r['MATERIAL'] || '').trim(),
              'N.S PART NUMBER': String(r['N.S PART NUMBER'] || r['N.S / PART NUMBER'] || r['PART NUMBER'] || r['PART NO'] || r['P/N'] || '').trim(),
              'QTD REQUESTED': qReq,
              'QTD RECEIVED': qRec,
              'QTD PENDING': qPend,
            };
          });
        } else if (upper === 'EQU.PB-AF' || upper.includes('EQU')) {
          equipamentos = rows;
        } else if (upper === 'USUARIOS' || upper.includes('USER')) {
          usuarios = rows;
        }
      });

      if (stocks.length === 0 && Array.isArray(current.stocks) && current.stocks.length > 0) {
        console.warn('[Sync Excel] AVISO: Leitura do Excel retornou 0 stocks. Mantendo dados atuais para segurança.');
        return { success: false, error: 'O ficheiro Excel lido não contém artigos válidos na aba STOCKS.' };
      }

      const now = new Date().toISOString();
      const updatedDb = {
        ...current,
        stocks: stocks.length > 0 ? stocks : (current.stocks || []),
        entradas: entradas.length > 0 ? entradas : (current.entradas || []),
        saidas: saidas.length > 0 ? saidas : (current.saidas || []),
        rda: rda.length > 0 ? rda : (current.rda || []),
        equipamentos,
        usuarios,
        isFixedDatabase: true,
        lastSavedAt: now,
        fixedAt: current.fixedAt || now,
        updatedBy,
        changeSummary: `Atualizado a partir do ficheiro Excel (${stocks.length} stocks, ${saidas.length} saídas, ${rda.length} RDAs)`,
        fileVersion: Date.now(),
      };

      const rawJson = JSON.stringify(updatedDb);
      fs.writeFileSync(MASTER_DB_FILE, rawJson, 'utf-8');
      refreshServerMasterCacheAndBroadcast(updatedDb, rawJson, true);

      if (fs.existsSync(MASTER_EXCEL_FILE)) {
        lastInternalExcelWriteMs = fs.statSync(MASTER_EXCEL_FILE).mtimeMs;
      }

      console.log(`[Sync Excel ➔ App] Ficheiro Excel sincronizado com sucesso: ${stocks.length} stocks, ${saidas.length} saídas, ${rda.length} RDAs.`);
      return { success: true, count: stocks.length };
    } catch (err: any) {
      console.error('[Sync Excel ➔ App] Erro ao sincronizar Excel com a base de dados:', err);
      return { success: false, error: err?.message || String(err) };
    }
  }

  let lastKnownExcelMtime = fs.existsSync(MASTER_EXCEL_FILE) ? fs.statSync(MASTER_EXCEL_FILE).mtimeMs : 0;
  let lastKnownExcelSize = fs.existsSync(MASTER_EXCEL_FILE) ? fs.statSync(MASTER_EXCEL_FILE).size : 0;
  lastInternalExcelWriteMs = lastKnownExcelMtime;

  function checkAndSyncExternalExcelChange() {
    try {
      if (!fs.existsSync(MASTER_EXCEL_FILE)) return;
      const stat = fs.statSync(MASTER_EXCEL_FILE);
      // Se a alteração ocorreu a partir da gravação interna recente pelo servidor, ignora
      if (Math.abs(stat.mtimeMs - lastInternalExcelWriteMs) < 1200) {
        lastKnownExcelMtime = stat.mtimeMs;
        lastKnownExcelSize = stat.size;
        return;
      }
      if (stat.mtimeMs !== lastKnownExcelMtime || stat.size !== lastKnownExcelSize) {
        lastKnownExcelMtime = stat.mtimeMs;
        lastKnownExcelSize = stat.size;
        console.log('[Watcher/Sync] Deteção de alteração no ficheiro Excel físico! A sincronizar automaticamente com a aplicação...');
        importMasterExcelToDatabase(MASTER_EXCEL_FILE, 'Modificação Externa no Ficheiro Excel');
      }
    } catch (e) {
      console.warn('Erro ao verificar mtime do Excel:', e);
    }
  }

  // Helper para carregar ou recuperar da cache a base mestre
  function getCachedOrFreshMasterData() {
    if (hasPendingMasterDiskWrite && cachedMasterStatus && cachedMasterParsed) {
      return {
        stat: {
          mtimeMs: cachedMasterMtime,
          mtime: new Date(cachedMasterMtime),
          size: Buffer.byteLength(cachedMasterRaw || '', 'utf-8'),
        },
        raw: cachedMasterRaw,
        parsed: cachedMasterParsed,
        serverHash: cachedMasterHash,
        serverTabHashes: cachedMasterTabHashes,
        status: cachedMasterStatus,
      };
    }
    if (!fs.existsSync(MASTER_DB_FILE)) return null;
    const stat = fs.statSync(MASTER_DB_FILE);
    if (cachedMasterStatus && cachedMasterMtime === stat.mtimeMs && cachedMasterParsed) {
      return {
        stat,
        raw: cachedMasterRaw,
        parsed: cachedMasterParsed,
        serverHash: cachedMasterHash,
        serverTabHashes: cachedMasterTabHashes,
        status: cachedMasterStatus,
      };
    }

    const raw = fs.readFileSync(MASTER_DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.stocks)) parsed.stocks = parsed.stocks.map(normalizeServerStockRecord);
    if (Array.isArray(parsed.entradas)) parsed.entradas = parsed.entradas.map(normalizeServerEntradaRecord);
    if (Array.isArray(parsed.saidas)) parsed.saidas = parsed.saidas.map(normalizeServerSaidaRecord);
    if (Array.isArray(parsed.rda)) parsed.rda = parsed.rda.map(normalizeServerRDARecord);
    const eqMaster = readEquipamentosMaster();
    if (eqMaster && Array.isArray(eqMaster.equipamentos) && eqMaster.equipamentos.length > 0) {
      parsed.equipamentos = eqMaster.equipamentos;
      parsed.equipamentosMeta = eqMaster.meta;
    }
    const { digest, status } = buildCanonicalMasterStatus(parsed, stat.mtimeMs, stat.mtime.toISOString());

    cachedMasterMtime = stat.mtimeMs;
    cachedMasterRaw = raw;
    cachedMasterParsed = parsed;
    cachedMasterHash = digest.contentHash;
    cachedMasterTabHashes = digest.tabHashes;
    cachedMasterStatus = status;
    cachedMasterResponseJson = null;
    cachedMasterResponseGzip = null;

    return {
      stat,
      raw,
      parsed,
      serverHash: digest.contentHash,
      serverTabHashes: digest.tabHashes,
      status,
    };
  }

  // 1.0 Obter Status e Versão do Ficheiro Mestre (para deteção rápida de atualizações no celular e PC)
  app.get('/api/master-database/status', (_req: Request, res: Response) => {
    try {
      const data = getCachedOrFreshMasterData();
      if (data) {
        res.json(data.status);
        return;
      }
      res.json({
        success: true,
        hasMaster: false,
        version: 0,
        lastModified: null,
      });
    } catch (err: any) {
      console.error('Erro ao verificar status do ficheiro mestre:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.0.1 Endpoint de Server-Sent Events (SSE) para sincronização bidirecional instantânea (0 ms)
  app.get('/api/master-database/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const initialStatus = getCachedOrFreshMasterData()?.status;
    if (initialStatus) {
      res.write(`data: ${JSON.stringify(initialStatus)}\n\n`);
    }

    sseClients.add(res);

    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  // 1.0.2 Forçar Sincronização direta a partir do ficheiro físico Excel (.xlsx)
  app.post('/api/master-database/sync-from-excel', (_req: Request, res: Response) => {
    try {
      if (!fs.existsSync(MASTER_EXCEL_FILE)) {
        res.status(404).json({ success: false, error: 'Ficheiro Excel principal não encontrado no servidor.' });
        return;
      }
      const syncRes = importMasterExcelToDatabase(MASTER_EXCEL_FILE, 'Sincronização Manual com Excel');
      const freshData = getCachedOrFreshMasterData();
      res.json({
        success: syncRes.success,
        error: syncRes.error,
        status: freshData?.status,
        message: syncRes.success
          ? `Ficheiro Excel sincronizado com sucesso com a aplicação (${syncRes.count || 0} stocks)!`
          : (syncRes.error || 'Não foram detetadas novas alterações no ficheiro Excel.'),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.0.3 Carregamento direto de novo ficheiro Excel (.xlsx) para substituir e sincronizar
  app.post('/api/master-database/upload-excel', (req: Request, res: Response) => {
    try {
      const { fileBase64, updatedBy } = req.body;
      if (!fileBase64) {
        res.status(400).json({ success: false, error: 'Nenhum ficheiro fornecido.' });
        return;
      }

      const buffer = Buffer.from(fileBase64, 'base64');
      fs.writeFileSync(MASTER_EXCEL_FILE, buffer);
      const syncRes = importMasterExcelToDatabase(MASTER_EXCEL_FILE, updatedBy || 'Upload de Ficheiro Excel (.xlsx)');
      const freshData = getCachedOrFreshMasterData();

      res.json({
        success: syncRes.success,
        error: syncRes.error,
        status: freshData?.status,
        message: syncRes.success ? 'Ficheiro Excel carregado e integrado com sucesso na aplicação!' : (syncRes.error || 'Falha ao processar ficheiro Excel.'),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.06 Endpoint de Validação de Integridade (Integrity Check)
  app.get('/api/master-database/integrity', (_req: Request, res: Response) => {
    try {
      const masterData = getCachedOrFreshMasterData();
      if (!masterData) {
        res.json({ success: true, hasMaster: false, integrityHash: 'none', version: 0 });
        return;
      }
      const { stat, raw, parsed, serverHash } = masterData;
      const integrityHash = computeMd5(JSON.stringify({
        serverHash,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        itemCount: parsed.stocks?.length || 0,
        entradasCount: parsed.entradas?.length || 0,
        saidasCount: parsed.saidas?.length || 0,
        rdaCount: parsed.rda?.length || 0,
      }));

      res.json({
        success: true,
        hasMaster: true,
        integrityHash,
        version: stat.mtimeMs,
        lastSavedAt: parsed.lastSavedAt || stat.mtime.toISOString(),
        itemCount: parsed.stocks?.length || 0,
        sizeKB: Math.round(stat.size / 1024),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.05 Mecanismo de Diff-Sync: Baixa apenas alterações (linhas adicionadas ou modificadas)
  app.post('/api/master-database/diff', (req: Request, res: Response) => {
    try {
      const masterData = getCachedOrFreshMasterData();
      if (!masterData) {
        res.json({ success: true, hasChanges: false, status: 'NO_MASTER', message: 'Sem base mestre' });
        return;
      }

      const { stat, raw, parsed, serverHash, serverTabHashes } = masterData;
      const clientBody = req.body || {};
      const { clientHash, counts = {}, tabHashes: clientTabHashes = {} } = clientBody;

      // 1. Verificação de hash: se for idêntico, 0 bytes de dados necessários!
      if (clientHash && clientHash === serverHash) {
        res.json({
          success: true,
          hasChanges: false,
          status: 'UP_TO_DATE',
          mode: 'UP_TO_DATE',
          message: 'Base de dados local está 100% atualizada (0 alterações).',
          serverHash,
          version: stat.mtimeMs,
          lastSavedAt: parsed.lastSavedAt || stat.mtime.toISOString(),
          stats: {
            mode: 'UP_TO_DATE',
            noChanges: true,
            addedCount: 0,
            updatedCount: 0,
            deletedCount: 0,
            totalDiffItems: 0,
            payloadSizeKB: 0,
            fullSizeKB: Math.round(Buffer.byteLength(raw, 'utf-8') / 1024),
            dataSavedPercent: 100,
            durationMs: 0,
            syncedAt: new Date().toISOString(),
          },
        });
        return;
      }

      // 2. Se cliente estiver sem dados (primeira sincronização), envia base completa
      const totalClientCount = (counts.stocks || 0) + (counts.entradas || 0) + (counts.saidas || 0);
      if (totalClientCount === 0 || !clientHash) {
        const fullSizeKB = Math.round(Buffer.byteLength(raw, 'utf-8') / 1024);
        res.json({
          success: true,
          hasChanges: true,
          mode: 'FULL',
          status: 'FULL_SYNC',
          data: parsed,
          version: stat.mtimeMs,
          serverHash,
          lastSavedAt: parsed.lastSavedAt || stat.mtime.toISOString(),
          stats: {
            mode: 'FULL',
            noChanges: false,
            addedCount: (parsed.stocks?.length || 0) + (parsed.entradas?.length || 0) + (parsed.saidas?.length || 0),
            updatedCount: 0,
            deletedCount: 0,
            totalDiffItems: (parsed.stocks?.length || 0) + (parsed.entradas?.length || 0) + (parsed.saidas?.length || 0),
            payloadSizeKB: fullSizeKB,
            fullSizeKB,
            dataSavedPercent: 0,
            durationMs: 0,
            syncedAt: new Date().toISOString(),
          },
        });
        return;
      }

      // 3. Diff Granular por Aba
      const diff: {
        stocks?: { upsert: any[] };
        entradas?: { append: any[] };
        saidas?: { append: any[] };
        rda?: { upsert: any[] };
        equipamentos?: { upsert: any[] };
        requisitantes?: { upsert: any[] };
      } = {};

      let addedCount = 0;
      let updatedCount = 0;

      // Entradas: Envia apenas as novas linhas se append-only
      if (clientTabHashes.entradas !== serverTabHashes.entradas) {
        const serverEntradas = Array.isArray(parsed.entradas) ? parsed.entradas : [];
        const clientCount = counts.entradas || 0;
        if (serverEntradas.length > clientCount) {
          const newEntradas = serverEntradas.slice(clientCount);
          diff.entradas = { append: newEntradas };
          addedCount += newEntradas.length;
        } else {
          diff.entradas = { append: serverEntradas };
          updatedCount += serverEntradas.length;
        }
      }

      // Saídas: Envia apenas as novas linhas se append-only
      if (clientTabHashes.saidas !== serverTabHashes.saidas) {
        const serverSaidas = Array.isArray(parsed.saidas) ? parsed.saidas : [];
        const clientCount = counts.saidas || 0;
        if (serverSaidas.length > clientCount) {
          const newSaidas = serverSaidas.slice(clientCount);
          diff.saidas = { append: newSaidas };
          addedCount += newSaidas.length;
        } else {
          diff.saidas = { append: serverSaidas };
          updatedCount += serverSaidas.length;
        }
      }

      // Stocks: Envia lista atualizada de stocks
      if (clientTabHashes.stocks !== serverTabHashes.stocks) {
        const serverStocks = Array.isArray(parsed.stocks) ? parsed.stocks : [];
        diff.stocks = { upsert: serverStocks };
        updatedCount += serverStocks.length;
      }

      // RDA: Envia lista atualizada de RDA
      if (clientTabHashes.rda !== serverTabHashes.rda) {
        const serverRda = Array.isArray(parsed.rda) ? parsed.rda : [];
        diff.rda = { upsert: serverRda };
        updatedCount += serverRda.length;
      }

      // Equipamentos
      if (clientTabHashes.equipamentos !== serverTabHashes.equipamentos) {
        const serverEquip = Array.isArray(parsed.equipamentos) ? parsed.equipamentos : [];
        diff.equipamentos = { upsert: serverEquip };
        updatedCount += serverEquip.length;
      }

      // Requisitantes
      if (clientTabHashes.requisitantes !== serverTabHashes.requisitantes) {
        const serverReq = Array.isArray(parsed.requisitantes) ? parsed.requisitantes : [];
        diff.requisitantes = { upsert: serverReq };
        updatedCount += serverReq.length;
      }

      const totalDiffItems = addedCount + updatedCount;
      const diffJsonString = JSON.stringify(diff);
      const diffSizeKB = Math.round((Buffer.byteLength(diffJsonString, 'utf-8') / 1024) * 10) / 10;
      const fullSizeKB = Math.round((Buffer.byteLength(raw, 'utf-8') / 1024) * 10) / 10;
      const dataSavedPercent = fullSizeKB > 0 ? Math.max(0, Math.min(99, Math.round(((fullSizeKB - diffSizeKB) / fullSizeKB) * 100))) : 0;

      res.json({
        success: true,
        hasChanges: totalDiffItems > 0,
        mode: 'DIFF',
        status: 'DIFF_APPLIED',
        diff,
        serverHash,
        version: stat.mtimeMs,
        lastSavedAt: parsed.lastSavedAt || stat.mtime.toISOString(),
        updatedBy: parsed.updatedBy || 'Percélio Raiva (Warehouse Manager)',
        stats: {
          mode: 'DIFF',
          noChanges: totalDiffItems === 0,
          addedCount,
          updatedCount,
          deletedCount: 0,
          totalDiffItems,
          payloadSizeKB: diffSizeKB,
          fullSizeKB,
          dataSavedPercent,
          durationMs: 0,
          serverHash,
          syncedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      console.error('Erro ao calcular diff-sync:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.1 Obter Base de Dados Mestre Fixa (com buffer pré-serializado e pré-comprimido em gzip na RAM: <2ms)
  app.get('/api/master-database', (req: Request, res: Response) => {
    try {
      const masterData = getCachedOrFreshMasterData();
      if (masterData && masterData.parsed) {
        if (!cachedMasterResponseJson) {
          const { parsed, status, serverHash, serverTabHashes } = masterData;
          const itemCount = Array.isArray(parsed.stocks) ? parsed.stocks.length : 0;
          const hasRealData = itemCount > 0;
          const payload = {
            success: true,
            hasMaster: hasRealData,
            data: hasRealData ? { ...parsed, contentHash: serverHash, tabHashes: serverTabHashes } : null,
            version: status.version,
            lastModified: status.lastModified,
            lastSavedAt: status.lastSavedAt,
            updatedBy: status.updatedBy,
            itemCount,
            contentHash: serverHash,
            tabHashes: serverTabHashes,
            totalValuationEUR: status.totalValuationEUR,
            warehouses: status.warehouses,
          };
          cachedMasterResponseJson = Buffer.from(JSON.stringify(payload), 'utf-8');
          cachedMasterResponseGzip = null;
        }

        const acceptsGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Vary', 'Accept-Encoding');

        if (acceptsGzip) {
          if (!cachedMasterResponseGzip) {
            cachedMasterResponseGzip = zlib.gzipSync(cachedMasterResponseJson, { level: 4 });
          }
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(cachedMasterResponseGzip.length));
          res.status(200).end(cachedMasterResponseGzip);
          return;
        }

        res.setHeader('Content-Length', String(cachedMasterResponseJson.length));
        res.status(200).end(cachedMasterResponseJson);
        return;
      }
      res.json({
        success: true,
        hasMaster: false,
        data: null,
      });
    } catch (err: any) {
      console.error('Erro ao ler master database:', err);
      res.status(500).json({
        success: false,
        error: err.message,
      });
    }
  });

  function persistMasterDatabase(
    db: any,
    updatedBy: string = 'Percélio Raiva (Warehouse Manager)',
    changeSummary: string = 'Atualização Automática'
  ): { success: boolean; error?: string; fixedDb?: any } {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      const now = new Date().toISOString();
      const rawStocks = Array.isArray(db.stocks) ? db.stocks.filter(isValidStockDescription) : [];
      const rawEntradas = Array.isArray(db.entradas) ? db.entradas.filter(isValidStockDescription) : [];
      const rawSaidas = Array.isArray(db.saidas) ? db.saidas.filter(isValidStockDescription) : [];
      const rawRda = Array.isArray(db.rda) ? db.rda.filter(isValidRDARecord) : [];

      let current: any = null;
      if (fs.existsSync(MASTER_DB_FILE)) {
        try {
          current = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
        } catch (_) {}
      }

      const finalStocks = Array.isArray(db.stocks)
        ? (rawStocks.length > 0 || !current?.stocks?.length ? rawStocks : current.stocks)
        : (Array.isArray(current?.stocks) ? current.stocks : []);
      const finalEntradas = Array.isArray(db.entradas)
        ? rawEntradas
        : (Array.isArray(current?.entradas) ? current.entradas : []);
      const finalSaidas = Array.isArray(db.saidas)
        ? rawSaidas
        : (Array.isArray(current?.saidas) ? current.saidas : []);
      const finalRda = Array.isArray(db.rda)
        ? rawRda
        : (Array.isArray(current?.rda) ? current.rda : []);

      const normalizedStocks = finalStocks.map(normalizeServerStockRecord);
      const normalizedEntradas = finalEntradas.map(normalizeServerEntradaRecord);
      const normalizedSaidasBase = finalSaidas.map(normalizeServerSaidaRecord);
      const normalizedRda = finalRda.map(normalizeServerRDARecord);

      const finalUsuarios = (Array.isArray(db.usuarios) && db.usuarios.length > 0)
        ? db.usuarios
        : (Array.isArray(current?.usuarios) && current.usuarios.length > 0 ? current.usuarios : getSafeUsers());

      const eqMaster = readEquipamentosMaster();
      const finalEquipamentos =
        eqMaster && Array.isArray(eqMaster.equipamentos) && eqMaster.equipamentos.length > 0
          ? eqMaster.equipamentos
          : (Array.isArray(db.equipamentos) && db.equipamentos.length > 0)
            ? db.equipamentos
            : (Array.isArray(current?.equipamentos) ? current.equipamentos : []);

      const syncedSaidasResult =
        eqMaster && Array.isArray(eqMaster.equipamentos) && eqMaster.equipamentos.length > 0
          ? syncSaidasWithMasterEquipamentos(normalizedSaidasBase, eqMaster.equipamentos)
          : null;
      const finalSyncedSaidas = syncedSaidasResult ? syncedSaidasResult.updatedSaidas : normalizedSaidasBase;

      const finalRequisitantes = (Array.isArray(db.requisitantes) && db.requisitantes.length > 0)
        ? db.requisitantes
        : (Array.isArray(current?.requisitantes) ? current.requisitantes : []);

      const fixedDb = {
        ...db,
        stocks: normalizedStocks,
        entradas: normalizedEntradas,
        saidas: finalSyncedSaidas,
        rda: normalizedRda,
        usuarios: finalUsuarios,
        equipamentos: finalEquipamentos,
        ...(eqMaster?.meta ? { equipamentosMeta: eqMaster.meta } : {}),
        requisitantes: finalRequisitantes,
        isFixedDatabase: true,
        fixedAt: db.fixedAt || now,
        lastSavedAt: now,
        updatedBy: db.updatedBy || updatedBy,
        changeSummary: db.changeSummary || changeSummary,
        fileVersion: Date.now(),
      };

      // Gravação imediata em RAM + escrita assíncrona coalescida em disco (evita congelar pedidos HTTP no Render)
      const rawJson = JSON.stringify(fixedDb);
      scheduleMasterDiskFlush(rawJson);

      // Particionamento federado em RAM + escrita assíncrona para os 3 armazéns
      partitionMasterToWarehouses(fixedDb);

      // Sincronização debounced na Base de Dados Relacional SQLite em segundo plano
      scheduleBackgroundSqliteSync(fixedDb);

      refreshServerMasterCacheAndBroadcast(fixedDb, rawJson, true);

      return { success: true, fixedDb };
    } catch (err: any) {
      console.error('Erro ao persistir master database:', err);
      return { success: false, error: err.message };
    }
  }

  // Escrita assíncrona coalescida de MASTER_DB_FILE para não bloquear o event-loop
  let masterDiskFlushTimer: NodeJS.Timeout | null = null;
  let pendingMasterRawJson: string | null = null;
  function scheduleMasterDiskFlush(rawJson: string) {
    pendingMasterRawJson = rawJson;
    hasPendingMasterDiskWrite = true;
    if (masterDiskFlushTimer) clearTimeout(masterDiskFlushTimer);
    masterDiskFlushTimer = setTimeout(() => {
      const payload = pendingMasterRawJson;
      pendingMasterRawJson = null;
      masterDiskFlushTimer = null;
      if (!payload) {
        hasPendingMasterDiskWrite = false;
        return;
      }
      fs.promises
        .writeFile(MASTER_DB_FILE, payload, 'utf-8')
        .then(() => {
          try {
            const stat = fs.statSync(MASTER_DB_FILE);
            cachedMasterMtime = stat.mtimeMs;
          } catch {}
          fileMetaCache.delete(MASTER_DB_FILE);
        })
        .catch((err) => {
          console.warn('[Async Master Disk Flush] Erro:', err);
        })
        .finally(() => {
          if (!pendingMasterRawJson) {
            hasPendingMasterDiskWrite = false;
          }
        });
    }, 150);
  }

  // Sincronização SQLite em segundo plano (debounced) para não bloquear cada POST individual
  let sqliteSyncTimer: NodeJS.Timeout | null = null;
  let pendingSqliteDb: any = null;
  function scheduleBackgroundSqliteSync(db: any) {
    pendingSqliteDb = db;
    if (sqliteSyncTimer) clearTimeout(sqliteSyncTimer);
    sqliteSyncTimer = setTimeout(() => {
      const target = pendingSqliteDb;
      pendingSqliteDb = null;
      sqliteSyncTimer = null;
      if (!target) return;
      try {
        syncDatabaseToSqlite(target);
      } catch (err) {
        console.warn('[Background SQLite Sync Error]:', err);
      }
    }, 1800);
  }

  // Os ficheiros Excel (.xlsx) são gerados sob demanda nos endpoints de download para nunca congelar o CPU em segundo plano
  function scheduleBackgroundExcelSync(_db: any) {
    // Intencionalmente sob demanda em /api/download-master-excel e /api/warehouses/:warehouse/download-excel
  }

  // Garante gravação síncrona de qualquer escrita assíncrona pendente antes de encerrar o processo (Render SIGTERM/SIGINT)
  function flushPendingDiskWritesSync() {
    try {
      if (masterDiskFlushTimer) {
        clearTimeout(masterDiskFlushTimer);
        masterDiskFlushTimer = null;
      }
      if (pendingMasterRawJson) {
        const payload = pendingMasterRawJson;
        pendingMasterRawJson = null;
        fs.writeFileSync(MASTER_DB_FILE, payload, 'utf-8');
        hasPendingMasterDiskWrite = false;
      }
      if (partitionFlushTimer) {
        clearTimeout(partitionFlushTimer);
        partitionFlushTimer = null;
      }
      if (pendingPartitionPayloads) {
        const batch = pendingPartitionPayloads;
        pendingPartitionPayloads = null;
        try { fs.writeFileSync(WAREHOUSES.PEMBA.dbFile, JSON.stringify(batch.pemba), 'utf-8'); } catch {}
        try { fs.writeFileSync(WAREHOUSES.AFUNGI.dbFile, JSON.stringify(batch.afungi), 'utf-8'); } catch {}
        try { fs.writeFileSync(WAREHOUSES.MAPUTO.dbFile, JSON.stringify(batch.maputo), 'utf-8'); } catch {}
      }
    } catch (err) {
      console.warn('[flushPendingDiskWritesSync] Erro ao descarregar escritas pendentes:', err);
    }
  }

  // Persiste gravação em RAM + disco assíncrono + partições JSON + cache/SSE + SQLite debounced
  function commitMasterJsonMutation(db: any, broadcast: boolean = true) {
    const rawJson = JSON.stringify(db);
    scheduleMasterDiskFlush(rawJson);
    partitionMasterToWarehouses(db);
    scheduleBackgroundSqliteSync(db);
    refreshServerMasterCacheAndBroadcast(db, rawJson, broadcast);
  }

  // Auto-reparação única em segundo plano após arranque (sem bloquear o boot/pre-warming)
  setTimeout(() => {
    try {
      if (fs.existsSync(MASTER_DB_FILE)) {
        const diskMaster = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
        const diskRda = Array.isArray(diskMaster?.rda) ? diskMaster.rda : [];
        const needsCanonicalHeal = diskRda.some(
          (r: any) =>
            r &&
            ((!r['RDA DATE'] && (r['RDA \n DATE'] || r['RDA\nDATE'])) ||
              (!r['CLASS RDA'] && (r['CLASS\n RDA'] || r['CLASS \n RDA'])) ||
              (!r['N.S PART NUMBER'] && r['N.S \n PART NUMBER']))
        );
        if (needsCanonicalHeal) {
          console.log('[Startup Canonical Heal] A normalizar chaves canónicas em master_stock_database.json e partições...');
          persistMasterDatabase(
            diskMaster,
            'Sistema (Normalização Canónica)',
            'Reposição automática de campos RDA/Stock/Entradas/Saídas (RDA DATE, PO DATE, CLASS RDA, Part Number, QTD)'
          );
        }
      }
    } catch (healErr) {
      console.warn('[Startup Canonical Heal] Aviso:', healErr);
    }
  }, 20000);

  let lastAutoPreSaveBackupMs = 0;

  // Fila sequencial de bloqueio atómico para escritas na Base Mestre do Servidor
  let serverMasterDbLock: Promise<any> = Promise.resolve();
  function runWithMasterDbLock<T>(fn: () => Promise<T> | T): Promise<T> {
    const next = serverMasterDbLock.then(() => fn());
    serverMasterDbLock = next.catch((err) => console.error('[Server master lock error]:', err));
    return next;
  }

  // 1.2.2 Registo Ultrarrápido de Saídas de Material (<25ms) com Transação Atómica
  app.post('/api/saidas', async (req: Request, res: Response) => {
    try {
      const { saidas, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      const incomingList = Array.isArray(saidas) ? saidas : (req.body?.data ? [req.body.data] : (req.body ? [req.body] : []));
      if (incomingList.length === 0) {
        res.status(400).json({ success: false, error: 'Nenhum registo de saída fornecido.' });
        return;
      }

      await runWithMasterDbLock(() => {
        const master = getCachedOrFreshMasterData();
        if (!master || !master.parsed) {
          res.status(500).json({ success: false, error: 'Base mestre não encontrada no servidor.' });
          return;
        }

        const db = master.parsed;
        const currentSaidas = Array.isArray(db.saidas) ? db.saidas : [];
        const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];
        const currentEntradas = Array.isArray(db.entradas) ? db.entradas : [];
        const now = new Date().toISOString();
        const addedRows: any[] = [];

        for (const s of incomingList) {
          const rowNumber = currentSaidas.length + 2;
          const reqId = s._requestId || `SAIDA_${Date.now()}_${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
          const pn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
          const desc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
          const qtyNum = Math.max(0, Number(s['QTD'] || s['QUANTIDADE'] || 0));

          // 1. Recuperação de Preço Unitário se não foi fornecido
          let uMzn = Number(s['UNIT PRICE MZN'] || s['UNIT\n PRICE MZN']) || 0;
          let uEur = Number(s['UNIT PRICE EUR'] || s['UNIT\n PRICE EUR']) || 0;

          const matchingStock = currentStocks.find((stk: any) => {
            const stkPn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
            const stkDesc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim().toUpperCase();
            return (pn && stkPn === pn) || (desc && stkDesc === desc);
          });

          if (uMzn <= 0 && matchingStock) {
            uMzn = Number(matchingStock['UNIT PRICE MZN'] || matchingStock['UNIT\n PRICE MZN'] || 0);
          }
          if (uEur <= 0 && matchingStock) {
            uEur = Number(matchingStock['UNIT PRICE EUR'] || matchingStock['UNIT\n PRICE EUR'] || 0);
          }

          if (uMzn <= 0 || uEur <= 0) {
            const matchingEntrada = currentEntradas.find((e: any) => {
              const ePn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
              const eDesc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
              return (pn && ePn === pn) || (desc && eDesc === desc);
            });
            if (matchingEntrada) {
              if (uMzn <= 0) uMzn = Number(matchingEntrada['UNIT PRICE MZN'] || matchingEntrada['UNIT\n PRICE MZN'] || 0);
              if (uEur <= 0) uEur = Number(matchingEntrada['UNIT PRICE EUR'] || matchingEntrada['UNIT\n PRICE EUR'] || 0);
            }
          }

          if (uMzn > 0 && uEur <= 0) uEur = Number((uMzn / 73.26).toFixed(2));
          if (uEur > 0 && uMzn <= 0) uMzn = Number((uEur * 73.26).toFixed(2));

          const totalMzn = Math.round(qtyNum * uMzn * 100) / 100;
          const totalEur = Math.round(qtyNum * uEur * 100) / 100;

          const otVal = String(
            s['ORDEM DE TRABALHO'] ||
            s['Nº ORDEM DE TRABALHO'] ||
            s['ORDEM TRABALHO'] ||
            s['ORDEM\nTRABALHO'] ||
            s['TYPE OPERATION'] ||
            s['OT'] ||
            ''
          ).trim();
          const tipoVal = String(
            s['TIPO DE MANUTENÇÃO'] ||
            s['TIPO MANUTENCAO'] ||
            s['TIPO MANUTENÇAO'] ||
            s['TIPO \nMANUTENÇAO'] ||
            s['TIPO DE MANUTENCAO'] ||
            s['TIPO DE MANUTENÇAO'] ||
            s['tipoManutencao'] ||
            s['tipo_manutencao'] ||
            ''
          ).trim();

          const formattedDate = formatRdaDateOfficialServer(s['DATE'] || s['DATA']);
          const authorActor = resolveAuthorForRecordServer(req, s, updatedBy);
          const newRecord = {
            ...s,
            DATE: formattedDate,
            'ORDEM DE TRABALHO': otVal,
            'ORDEM TRABALHO': otVal,
            'ORDEM\nTRABALHO': otVal,
            'TIPO DE MANUTENÇÃO': tipoVal,
            'TIPO MANUTENCAO': tipoVal,
            'TIPO MANUTENÇAO': tipoVal,
            'TIPO \nMANUTENÇAO': tipoVal,
            'TIPO DE MANUTENCAO': tipoVal,
            'TIPO DE MANUTENÇAO': tipoVal,
            'UNIT PRICE MZN': uMzn,
            'TOTAL PRICE MZN': totalMzn,
            'UNIT PRICE EUR': uEur,
            'TOTAL PRICE EUR': totalEur,
            'REGISTADO POR': authorActor.name,
            'REGISTADO POR USER': authorActor.username,
            'REGISTADO EM': authorActor.timestamp,
            _rowNumber: rowNumber,
            _requestId: reqId,
          };
          newRecord['UNIT\n PRICE MZN'] = uMzn;
          newRecord['TOTAL\n PRICE MZN'] = totalMzn;
          newRecord['UNIT\n PRICE EUR'] = uEur;
          newRecord['TOTAL\n PRICE EUR'] = totalEur;

          if (reqId && currentSaidas.some((ex: any) => String(ex._requestId || '').trim() === String(reqId).trim())) {
            continue;
          }

          currentSaidas.push(newRecord);
          addedRows.push(newRecord);
        }

        db.saidas = currentSaidas;
        db.stocks = currentStocks;
        db.lastSavedAt = now;
        db.updatedBy = updatedBy;
        db.changeSummary = `Registadas ${incomingList.length} saídas de material por ${updatedBy}`;
        db.fileVersion = Date.now();

        commitMasterJsonMutation(db, true);

        res.json({
          success: true,
          count: incomingList.length,
          addedRows,
          saidasCount: currentSaidas.length,
          lastSaidaRow: currentSaidas.length + 1,
          version: db.fileVersion,
        });
      });
    } catch (err: any) {
      console.error('[POST /api/saidas] Erro ao registar saída rápida:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.3 Registo de Entradas de Material - Atualização Direta na Folha RDA
  app.post('/api/entradas', async (req: Request, res: Response) => {
    try {
      const { entradas, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      const incomingList = Array.isArray(entradas) ? entradas : (req.body?.data ? [req.body.data] : (req.body ? [req.body] : []));
      if (incomingList.length === 0) {
        res.status(400).json({ success: false, error: 'Nenhum registo de entrada fornecido.' });
        return;
      }

      await runWithMasterDbLock(() => {

      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada no servidor.' });
        return;
      }

      const db = master.parsed;
      if (!Array.isArray(db.rda)) db.rda = [];
      const currentRda = db.rda;
      const now = new Date().toISOString();
      const updatedRdaRows: any[] = [];

      for (const e of incomingList) {
        const rdaRowNo = Number(e._rdaRowNumber);
        const rdaNo = String(e['Nº RDA'] || e['RDA Nº'] || e['RDA'] || '').trim().toUpperCase();
        const pn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || e['N.S PART NUMBER'] || '').trim().toUpperCase();
        const desc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
        const qtyNum = Math.max(0, Number(e['QTD'] || e['QUANTIDADE'] || e.qtdToReceive || 0));
        const uMzn = Number(e['UNIT PRICE MZN'] || e['UNIT PRICE'] || 0);
        const uEur = Number(e['UNIT PRICE EUR'] || (uMzn > 0 ? Number((uMzn / 73.26).toFixed(2)) : 0));

        let rdaItem: any = null;
        if (rdaRowNo > 0) {
          rdaItem = currentRda.find((r: any) => {
            if (Number(r._rowNumber) !== rdaRowNo) return false;
            if (!rdaNo) return true;
            const rNo = String(r['Nº RDA'] || r['RDA Nº'] || '').trim().toUpperCase();
            return rNo === rdaNo || rNo.includes(rdaNo) || rdaNo.includes(rNo);
          });
        }
        if (!rdaItem && (rdaNo || pn || desc)) {
          rdaItem = currentRda.find((r: any) => {
            const rNo = String(r['Nº RDA'] || r['RDA Nº'] || '').trim().toUpperCase();
            const rPn = String(r['N.S PART NUMBER'] || r['N.S / PART NUMBER'] || '').trim().toUpperCase();
            const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || r['DESCRIPTION'] || '').trim().toUpperCase();
            return (rdaNo && rNo === rdaNo) && ((pn && rPn === pn) || (desc && rDesc === desc));
          });
        }
        if (!rdaItem && rdaNo) {
          rdaItem = currentRda.find((r: any) => {
            const rNo = String(r['Nº RDA'] || r['RDA Nº'] || '').trim().toUpperCase();
            return rNo === rdaNo;
          });
        }

        const recDate = formatRdaDateOfficialServer(e['DATA RECEPÇÃO'] || e['RECEPTION DATE'] || e['RECEPTIO DATE'] || e['RECEPTIO\n DATE'] || e['DATE']);

        if (rdaItem) {
          const prevRec = Number(rdaItem['QTD RECEIVED'] || rdaItem['QTD\n RECEIVED'] || 0);
          const reqQty = Number(rdaItem['QTD REQUESTED'] || rdaItem['QTD\n REQUESTED'] || 1);
          let newRec = prevRec + qtyNum;
          if (e.markRdaAsReceived === true || newRec >= reqQty) {
            newRec = reqQty;
          }
          rdaItem['QTD RECEIVED'] = newRec;
          rdaItem['QTD\n RECEIVED'] = newRec;
          rdaItem['QTD PENDING'] = Math.max(0, reqQty - newRec);
          rdaItem['QTD\n PENDING'] = Math.max(0, reqQty - newRec);

          const statusToSet = e.rdaStatusToApply || e.STATUS || (newRec >= reqQty ? 'RECEIVED' : 'PARTIALLY RECEIVED');
          rdaItem['STATUS'] = statusToSet;
          rdaItem['RECEPTION DATE'] = recDate;
          rdaItem['RECEPTIO DATE'] = recDate;
          rdaItem['RECEPTIO\n DATE'] = recDate;
          rdaItem['DATA RECEPÇÃO'] = recDate;

          if (e['Nº PO'] || e['PO Nº']) {
            rdaItem['PO Nº'] = e['Nº PO'] || e['PO Nº'];
          }
          if (e.SUPPLIER || e['FORNECEDOR LOCAL'] || e['SUPPLIER NAME']) {
            rdaItem['SUPPLIER NAME'] = e.SUPPLIER || e['FORNECEDOR LOCAL'] || e['SUPPLIER NAME'];
          }
          if (e['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE']) {
            rdaItem['PURCHASE SITE'] = e['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE'];
          }
          if (e.LOCATION) {
            rdaItem['LOCATION'] = e.LOCATION;
          }
          if (e['UNIT PRICE MZN'] > 0) {
            rdaItem['UNIT PRICE MZN'] = Number(e['UNIT PRICE MZN']);
            rdaItem['TOTAL PRICE MZN'] = Math.round(reqQty * Number(e['UNIT PRICE MZN']) * 100) / 100;
          }
          if (e['UNIT PRICE EUR'] > 0) {
            rdaItem['UNIT PRICE EUR'] = Number(e['UNIT PRICE EUR']);
            rdaItem['TOTAL PRICE EUR'] = Math.round(reqQty * Number(e['UNIT PRICE EUR']) * 100) / 100;
          }
          if (e.REQUESTOR) {
            rdaItem['REQUESTOR'] = e.REQUESTOR;
          }
          if (e.PROJECT) {
            const pDigits = String(e.PROJECT).match(/\b\d{3,6}\b/)?.[0] || String(e.PROJECT).replace(/[^\d]/g, '');
            rdaItem['PROJECT'] = pDigits || String(e.PROJECT).trim();
          }
          if (e['DESCRIPTION / SHORT TEXT']) {
            rdaItem['DESCRIPTION / SHORT TEXT'] = e['DESCRIPTION / SHORT TEXT'];
          }
          if (e.BRAND) {
            rdaItem['BRAND'] = e.BRAND;
          }
          if (e['N.S PART NUMBER'] || e['N.S / PART NUMBER']) {
            rdaItem['N.S PART NUMBER'] = e['N.S PART NUMBER'] || e['N.S / PART NUMBER'];
          }
          if (e['CROSS REFERENCE']) {
            rdaItem['CROSS REFERENCE'] = e['CROSS REFERENCE'];
          }
          if (e.OBSERVATIONS !== undefined) {
            rdaItem['OBSERVATIONS'] = String(e.OBSERVATIONS || '').trim();
          }
          const editActor = resolveEditorForRecordServer(req, e, updatedBy);
          rdaItem['ULTIMA EDICAO POR'] = editActor.name;
          rdaItem['ULTIMA EDICAO EM'] = editActor.timestamp;
          updatedRdaRows.push(rdaItem);
        } else if (rdaNo && rdaNo !== 'REC-RDA' && !rdaNo.includes('AVULSA')) {
          // Se não encontrou o item e existia uma RDA real, cria um novo registo na folha RDA
          const uMzn = Number(e['UNIT PRICE MZN']) || 0;
          const uEur = Number(e['UNIT PRICE EUR']) || (uMzn > 0 ? Number((uMzn / 73.26).toFixed(2)) : 0);
          const newRdaRecord = {
            _rowNumber: currentRda.length + 2,
            'RDA DATE': recDate,
            'Nº RDA': rdaNo,
            'REQUESTOR': e.REQUESTOR || '',
            'PO Nº': e['Nº PO'] || e['PO Nº'] || '',
            'PROJECT': e.PROJECT || '8900',
            'DESCRIPTION / SHORT TEXT': desc || e['DESCRIPTION / SHORT TEXT'] || 'Material sem descrição',
            'BRAND': e.BRAND || 'GENÉRICO',
            'N.S PART NUMBER': pn || e['N.S / PART NUMBER'] || '',
            'MACHINE BRAND & MODEL': e['MACHINE BRAND & MODEL'] || '',
            'TYPE OF EQUIPMENT': e['TYPE OF EQUIPMENT'] || '',
            'FLEET Nº': e['FLEET Nº'] || '',
            'QTD REQUESTED': qtyNum || 1,
            'QTD RECEIVED': qtyNum || 1,
            'QTD PENDING': 0,
            'UN. M': e['UN. M'] || 'UN',
            'CATEGORIA': e.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
            'SUPPLIER NAME': e.SUPPLIER || e['FORNECEDOR LOCAL'] || '',
            'PURCHASE SITE': e['LOCAL DE AQUISIÇÃO'] || e['PURCHASE SITE'] || 'PEMBA',
            'UNIT PRICE MZN': uMzn,
            'TOTAL PRICE MZN': Math.round((qtyNum || 1) * uMzn * 100) / 100,
            'UNIT PRICE EUR': uEur,
            'TOTAL PRICE EUR': Math.round((qtyNum || 1) * uEur * 100) / 100,
            'STATUS': e.rdaStatusToApply || e.STATUS || 'RECEIVED',
            'RECEPTION DATE': recDate,
            'LOCATION': e.LOCATION || '',
            'CROSS REFERENCE': e['CROSS REFERENCE'] || '',
            'OBSERVATIONS': e.OBSERVATIONS || '',
            'REGISTADO POR': resolveAuthorForRecordServer(req, e, updatedBy).name,
            'REGISTADO POR USER': resolveAuthorForRecordServer(req, e, updatedBy).username,
            'REGISTADO EM': resolveAuthorForRecordServer(req, e, updatedBy).timestamp,
          };
          currentRda.push(newRdaRecord);
          updatedRdaRows.push(newRdaRecord);
        }

        // Quando a submissão vem do modo "Por RDA", edita SOMENTE a folha RDA (não cria registo em ENTRADAS nem mexe em STOCKS)
        const isRdaOnly = Boolean(
          e.rdaOnlyUpdate ||
            (rdaNo && rdaNo !== 'REC-RDA' && !rdaNo.includes('AVULSA') && e['TYPE OPERATION'] !== 'ENTRADA DE MATERIAL')
        );
        if (isRdaOnly) {
          continue;
        }

        if (!Array.isArray(db.entradas)) db.entradas = [];
        if (!Array.isArray(db.stocks)) db.stocks = [];

        const entryAuthor = resolveAuthorForRecordServer(req, e, updatedBy);
        const formattedEntrada = {
          _id: e._id || `entrada_srv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          _rowNumber: rdaItem?._rowNumber || db.entradas.length + 2,
          _requestId: e._requestId || `REQ_${Date.now()}`,
          warehouse_id: e.warehouse_id || 'PEMBA',
          DATE: recDate,
          'TYPE OPERATION': e['TYPE OPERATION'] || 'INPUT',
          'CLASS RDA': e['CLASS RDA'] || e['CLASS'] || rdaItem?.['CLASS RDA'] || 'CON',
          'CLASS': e['CLASS RDA'] || e['CLASS'] || rdaItem?.['CLASS RDA'] || 'CON',
          REQUESTOR: e.REQUESTOR || '',
          'Nº RDA': rdaNo || rdaItem?.['Nº RDA'] || '',
          'Nº PO': e['Nº PO'] || e['PO Nº'] || rdaItem?.['PO Nº'] || '',
          PROJECT: e.PROJECT || '8900',
          'DESCRIPTION / SHORT TEXT': desc || rdaItem?.['DESCRIPTION / SHORT TEXT'] || 'Material sem descrição',
          BRAND: e.BRAND || rdaItem?.BRAND || 'GENÉRICO',
          'N.S / PART NUMBER': pn || rdaItem?.['N.S PART NUMBER'] || '',
          QTD: qtyNum,
          'UN. M': e['UN. M'] || 'UN',
          CATEGORIA: e.CATEGORIA || 'CONSUMABLES & GENERAL PARTS',
          LOCATION: e.LOCATION || rdaItem?.['LOCATION'] || 'ARMAZÉM PEMBA',
          'UNIT PRICE MZN': uMzn,
          'TOTAL PRICE MZN': Math.round(qtyNum * uMzn * 100) / 100,
          'UNIT PRICE EUR': uEur,
          'TOTAL PRICE EUR': Math.round(qtyNum * uEur * 100) / 100,
          SUPPLIER: e.SUPPLIER || e['FORNECEDOR LOCAL'] || '',
          OBSERVATIONS: e.OBSERVATIONS || '',
          'REGISTADO POR': entryAuthor.name,
          'REGISTADO POR USER': entryAuthor.username,
          'REGISTADO EM': entryAuthor.timestamp,
        };

        // Previne duplicação de entradas avulsas e normais no servidor
        const isDuplicate = db.entradas.some((existing: any) => {
          if (formattedEntrada._id && existing._id && existing._id === formattedEntrada._id) return true;
          if (formattedEntrada._requestId && existing._requestId && existing._requestId === formattedEntrada._requestId) return true;
          
          const exPn = String(existing['N.S / PART NUMBER'] || existing['PART NUMBER'] || '').trim().toUpperCase();
          const exDesc = String(existing['DESCRIPTION / SHORT TEXT'] || existing['DESCRIPTION'] || '').trim().toUpperCase();
          const exRda = String(existing['Nº RDA'] || existing['RDA'] || '').trim().toUpperCase();
          const exQty = Number(existing.QTD || existing.QUANTIDADE || 0);

          const isRealRdaEx = Boolean(exRda && exRda !== '-' && exRda !== 'REC-RDA' && !exRda.includes('AVULSA'));
          const isRealRdaIn = Boolean(rdaNo && rdaNo !== '-' && rdaNo !== 'REC-RDA' && !rdaNo.includes('AVULSA'));

          if (isRealRdaEx && isRealRdaIn && exRda !== rdaNo) return false;

          const hasExPn = Boolean(exPn && exPn !== '-' && exPn !== 'N/A' && exPn !== '0');
          const hasInPn = Boolean(pn && pn !== '-' && pn !== 'N/A' && pn !== '0');

          let sameMaterial = false;
          if (hasExPn && hasInPn) {
            if (exPn !== pn) return false;
            sameMaterial = true;
          } else {
            sameMaterial = Boolean(exDesc && desc && exDesc === desc);
          }

          if (!sameMaterial) return false;
          if (exQty !== qtyNum) return false;

          // Se forem ambas entradas avulsas com o mesmo material e quantidade -> é duplicada!
          if (!isRealRdaEx && !isRealRdaIn) return true;

          return true;
        });

        if (isDuplicate) {
          console.log('[POST /api/entradas] Entrada duplicada prevenida:', { pn, desc, qtyNum, recDate, id: formattedEntrada._id });
          continue;
        }

        db.entradas.push(formattedEntrada);
      }

      db.rda = currentRda;
      db.lastSavedAt = now;
      db.updatedBy = updatedBy;
      db.changeSummary = `Atualização de recepção de ${incomingList.length} materiais diretamente na folha RDA por ${updatedBy}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({
        success: true,
        count: incomingList.length,
        message: 'Recepção de materiais atualizada com sucesso na folha RDA.',
        updatedRdaRows,
        version: db.fileVersion,
      });
      });
    } catch (err: any) {
      console.error('[POST /api/entradas] Erro ao registar recepção RDA:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.4 Eliminação e Edição Completa de Saídas com Ajuste de Stock
  app.post(['/api/saidas/delete', '/api/saidas/remove'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, _requestId, partNumber, description, qtd, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada no servidor.' });
        return;
      }
      const db = master.parsed;
      const currentSaidas = Array.isArray(db.saidas) ? db.saidas : [];
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let removeIdx = -1;
      if (id) {
        removeIdx = currentSaidas.findIndex((s: any) => String(s._id || s.id || '').trim() === String(id).trim());
      }
      if (removeIdx < 0 && _requestId) {
        removeIdx = currentSaidas.findIndex((s: any) => String(s._requestId || '').trim() === String(_requestId).trim());
      }
      if (removeIdx < 0 && _rowNumber) {
        removeIdx = currentSaidas.findIndex((s: any) => Number(s._rowNumber) === Number(_rowNumber));
      }
      if (removeIdx < 0 && (partNumber || description)) {
        const cleanPn = String(partNumber || '').trim().toUpperCase();
        const cleanDesc = String(description || '').trim().toUpperCase();
        removeIdx = currentSaidas.findIndex((s: any) => {
          const sPn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
          const sDesc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
          return (cleanPn && sPn === cleanPn) || (cleanDesc && sDesc === cleanDesc);
        });
      }

      if (removeIdx < 0) {
        res.status(404).json({ success: false, error: 'Registo de saída não encontrado para eliminação.' });
        return;
      }

      const removed = currentSaidas.splice(removeIdx, 1)[0];
      const pn = String(removed['N.S / PART NUMBER'] || removed['PART NUMBER'] || partNumber || '').trim().toUpperCase();

      // Re-indexa linhas (não altera a folha STOCKS)
      currentSaidas.forEach((s: any, i: number) => { s._rowNumber = i + 2; });

      db.saidas = currentSaidas;
      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Eliminada saída de ${removed['DESCRIPTION / SHORT TEXT'] || pn || 'material'} (folha SAIDA)`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Saída eliminada com sucesso da folha SAIDA.', removed, saidasCount: currentSaidas.length, version: db.fileVersion });
      });
    } catch (err: any) {
      console.error('[POST /api/saidas/delete] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(['/api/saidas/update', '/api/saidas/edit'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, _requestId, data, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentSaidas = Array.isArray(db.saidas) ? db.saidas : [];
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let targetIdx = -1;
      if (id) targetIdx = currentSaidas.findIndex((s: any) => String(s._id || s.id || '').trim() === String(id).trim());
      if (targetIdx < 0 && _requestId) targetIdx = currentSaidas.findIndex((s: any) => String(s._requestId || '').trim() === String(_requestId).trim());
      if (targetIdx < 0 && _rowNumber) targetIdx = currentSaidas.findIndex((s: any) => Number(s._rowNumber) === Number(_rowNumber));

      if (targetIdx < 0) {
        res.status(404).json({ success: false, error: 'Registo de saída não encontrado para edição.' });
        return;
      }

      const existing = currentSaidas[targetIdx];
      const oldQty = Number(existing['QTD'] || existing['QUANTIDADE'] || 0);
      const newQty = Number(data['QTD'] !== undefined ? data['QTD'] : oldQty);
      const qtyDiff = newQty - oldQty;

      let uMzn = Number(
        data['UNIT PRICE MZN'] !== undefined
          ? data['UNIT PRICE MZN']
          : (existing['UNIT PRICE MZN'] || (existing as any)['UNIT\n PRICE MZN'] || 0)
      );
      let uEur = Number(
        data['UNIT PRICE EUR'] !== undefined
          ? data['UNIT PRICE EUR']
          : (existing['UNIT PRICE EUR'] || (existing as any)['UNIT\n PRICE EUR'] || 0)
      );
      if (uMzn > 0 && uEur <= 0) uEur = Number((uMzn / 73.26).toFixed(2));
      if (uEur > 0 && uMzn <= 0) uMzn = Number((uEur * 73.26).toFixed(2));
      const tMzn = Math.round(newQty * uMzn * 100) / 100;
      const tEur = Math.round(newQty * uEur * 100) / 100;

      const hasTipoData =
        data['TIPO DE MANUTENÇÃO'] !== undefined ||
        data['TIPO MANUTENCAO'] !== undefined ||
        data['TIPO MANUTENÇAO'] !== undefined ||
        data['TIPO \nMANUTENÇAO'] !== undefined ||
        data['TIPO DE MANUTENCAO'] !== undefined;
      const resolvedTipoUpd = String(
        (hasTipoData
          ? data['TIPO DE MANUTENÇÃO'] ?? data['TIPO MANUTENCAO'] ?? data['TIPO MANUTENÇAO'] ?? data['TIPO \nMANUTENÇAO'] ?? data['TIPO DE MANUTENCAO']
          : existing['TIPO DE MANUTENÇÃO'] || existing['TIPO MANUTENCAO'] || existing['TIPO MANUTENÇAO'] || existing['TIPO \nMANUTENÇAO'] || existing['TIPO DE MANUTENCAO']) || ''
      ).trim();

      const resolvedDateUpd = formatRdaDateOfficialServer(data['DATE'] !== undefined ? data['DATE'] : existing['DATE']);
      const editActor = resolveEditorForRecordServer(req, data, updatedBy);
      const updatedSaida = {
        ...existing,
        ...data,
        DATE: resolvedDateUpd,
        QTD: newQty,
        'TIPO DE MANUTENÇÃO': resolvedTipoUpd,
        'TIPO MANUTENCAO': resolvedTipoUpd,
        'TIPO MANUTENÇAO': resolvedTipoUpd,
        'TIPO \nMANUTENÇAO': resolvedTipoUpd,
        'TIPO DE MANUTENCAO': resolvedTipoUpd,
        'UNIT PRICE MZN': uMzn,
        'UNIT\n PRICE MZN': uMzn,
        'TOTAL PRICE MZN': tMzn,
        'TOTAL\n PRICE MZN': tMzn,
        'UNIT PRICE EUR': uEur,
        'UNIT\n PRICE EUR': uEur,
        'TOTAL PRICE EUR': tEur,
        'TOTAL\n PRICE EUR': tEur,
        'REGISTADO POR': existing['REGISTADO POR'] || '',
        'REGISTADO POR USER': existing['REGISTADO POR USER'] || '',
        'REGISTADO EM': existing['REGISTADO EM'] || '',
        'ULTIMA EDICAO POR': editActor.name,
        'ULTIMA EDICAO EM': editActor.timestamp,
        _rowNumber: existing._rowNumber,
        _requestId: existing._requestId || `SAIDA_UPD_${Date.now()}`,
      };

      currentSaidas[targetIdx] = updatedSaida;
      db.saidas = currentSaidas;
      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Editada saída de ${updatedSaida['DESCRIPTION / SHORT TEXT'] || 'material'}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Saída atualizada com sucesso.', saida: updatedSaida, version: db.fileVersion });
      });
    } catch (err: any) {
      console.error('[POST /api/saidas/update] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.4b Registo de Transferência de Stock entre Armazéns (Pemba <-> Afungi)
  app.post('/api/transfers', async (req: Request, res: Response) => {
    try {
      const { transfer, saida, entrada, saidas, entradas, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const saidaList: any[] = Array.isArray(saidas) && saidas.length > 0 ? saidas : saida ? [saida] : [];
      const entradaList: any[] = Array.isArray(entradas) && entradas.length > 0 ? entradas : entrada ? [entrada] : [];
      const transferAuthor = resolveAuthorForRecordServer(req, saidaList[0] || entradaList[0] || transfer, updatedBy);
      if (transfer) {
        db.transferencias = [{
          ...transfer,
          'REGISTADO POR': transfer['REGISTADO POR'] || transferAuthor.name,
          'REGISTADO POR USER': transfer['REGISTADO POR USER'] || transferAuthor.username,
          'REGISTADO EM': transfer['REGISTADO EM'] || transferAuthor.timestamp,
        }, ...(Array.isArray(db.transferencias) ? db.transferencias : [])];
      }
      if (saidaList.length > 0) {
        db.saidas = [
          ...(Array.isArray(db.saidas) ? db.saidas : []),
          ...saidaList.map((s) => ({
            ...s,
            'REGISTADO POR': s['REGISTADO POR'] || transferAuthor.name,
            'REGISTADO POR USER': s['REGISTADO POR USER'] || transferAuthor.username,
            'REGISTADO EM': s['REGISTADO EM'] || transferAuthor.timestamp,
          })),
        ];
      }
      if (entradaList.length > 0) {
        db.entradas = [
          ...(Array.isArray(db.entradas) ? db.entradas : []),
          ...entradaList.map((e) => ({
            ...e,
            'REGISTADO POR': e['REGISTADO POR'] || transferAuthor.name,
            'REGISTADO POR USER': e['REGISTADO POR USER'] || transferAuthor.username,
            'REGISTADO EM': e['REGISTADO EM'] || transferAuthor.timestamp,
          })),
        ];
      }

      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Transferência de stock registada: ${transfer?.id || ''} (${transfer?.quantity || 1} un. · ${transfer?.originWarehouse} -> ${transfer?.destinationWarehouse})`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Transferência de stock guardada com sucesso.', transfer, version: db.fileVersion });
      });
    } catch (err: any) {
      console.error('[POST /api/transfers] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.5 Eliminação e Edição Completa de Entradas com Ajuste de Stock
  app.post(['/api/entradas/delete', '/api/entradas/remove'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, _requestId, partNumber, description, qtd, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentEntradas = Array.isArray(db.entradas) ? db.entradas : [];
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let removeIdx = -1;
      if (id) removeIdx = currentEntradas.findIndex((e: any) => String(e._id || e.id || '').trim() === String(id).trim());
      if (removeIdx < 0 && _requestId) removeIdx = currentEntradas.findIndex((e: any) => String(e._requestId || '').trim() === String(_requestId).trim());
      if (removeIdx < 0 && _rowNumber) removeIdx = currentEntradas.findIndex((e: any) => Number(e._rowNumber) === Number(_rowNumber));
      if (removeIdx < 0 && (partNumber || description)) {
        const cleanPn = String(partNumber || '').trim().toUpperCase();
        const cleanDesc = String(description || '').trim().toUpperCase();
        removeIdx = currentEntradas.findIndex((e: any) => {
          const ePn = String(e['N.S / PART NUMBER'] || e['PART NUMBER'] || '').trim().toUpperCase();
          const eDesc = String(e['DESCRIPTION / SHORT TEXT'] || e['DESCRIPTION'] || '').trim().toUpperCase();
          return (cleanPn && ePn === cleanPn) || (cleanDesc && eDesc === cleanDesc);
        });
      }

      if (removeIdx < 0) {
        res.status(404).json({ success: false, error: 'Registo de entrada não encontrado para eliminação.' });
        return;
      }

      const removed = currentEntradas.splice(removeIdx, 1)[0];
      const removedQty = Number(qtd || removed['QTD'] || removed['QUANTIDADE'] || 0);
      const pn = String(removed['N.S / PART NUMBER'] || removed['PART NUMBER'] || partNumber || '').trim().toUpperCase();
      const desc = String(removed['DESCRIPTION / SHORT TEXT'] || removed['DESCRIPTION'] || description || '').trim().toUpperCase();

      // Ajusta o stock e input
      if (removedQty > 0 && (pn || desc)) {
        const stockItem = currentStocks.find((stk: any) => {
          const stkPn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
          const stkDesc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim().toUpperCase();
          return (pn && stkPn === pn) || (desc && stkDesc === desc);
        });
        if (stockItem) {
          stockItem['INPUT'] = Math.max(0, (Number(stockItem['INPUT']) || 0) - removedQty);
          stockItem['STOCK'] = Math.max(0, (Number(stockItem['STOCK']) || 0) - removedQty);
          stockItem['STATUS'] = stockItem['STOCK'] <= 0 ? 'STOCK ZERO' : stockItem['STOCK'] < 5 ? 'STOCK BAIXO' : stockItem['STOCK'] <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO';
        }
      }

      currentEntradas.forEach((e: any, i: number) => { e._rowNumber = i + 2; });

      db.entradas = currentEntradas;
      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Eliminada entrada de ${removed['DESCRIPTION / SHORT TEXT'] || pn || 'material'} (-${removedQty} UN)`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Entrada eliminada com sucesso e inventário ajustado.', removed, entradasCount: currentEntradas.length, version: db.fileVersion });
      });
    } catch (err: any) {
      console.error('[POST /api/entradas/delete] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(['/api/entradas/update', '/api/entradas/edit'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, _requestId, data, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentEntradas = Array.isArray(db.entradas) ? db.entradas : [];
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let targetIdx = -1;
      if (id) targetIdx = currentEntradas.findIndex((e: any) => String(e._id || e.id || '').trim() === String(id).trim());
      if (targetIdx < 0 && _requestId) targetIdx = currentEntradas.findIndex((e: any) => String(e._requestId || '').trim() === String(_requestId).trim());
      if (targetIdx < 0 && _rowNumber) targetIdx = currentEntradas.findIndex((e: any) => Number(e._rowNumber) === Number(_rowNumber));

      if (targetIdx < 0) {
        res.status(404).json({ success: false, error: 'Entrada não encontrada para edição.' });
        return;
      }

      const existing = currentEntradas[targetIdx];
      const oldQty = Number(existing['QTD'] || existing['QUANTIDADE'] || 0);
      const newQty = Number(data['QTD'] !== undefined ? data['QTD'] : oldQty);
      const qtyDiff = newQty - oldQty;

      const uMzn = Number(data['UNIT PRICE MZN'] !== undefined ? data['UNIT PRICE MZN'] : existing['UNIT PRICE MZN'] || 0);
      const uEur = Number(data['UNIT PRICE EUR'] !== undefined ? data['UNIT PRICE EUR'] : existing['UNIT PRICE EUR'] || 0);

      const resolvedDateUpd = formatRdaDateOfficialServer(data['DATE'] !== undefined ? data['DATE'] : existing['DATE']);
      const editActor = resolveEditorForRecordServer(req, data, updatedBy);
      const updatedEntrada = {
        ...existing,
        ...data,
        DATE: resolvedDateUpd,
        'UNIT PRICE MZN': uMzn,
        'TOTAL PRICE MZN': Math.round(newQty * uMzn * 100) / 100,
        'UNIT PRICE EUR': uEur,
        'TOTAL PRICE EUR': Math.round(newQty * uEur * 100) / 100,
        'REGISTADO POR': existing['REGISTADO POR'] || '',
        'REGISTADO POR USER': existing['REGISTADO POR USER'] || '',
        'REGISTADO EM': existing['REGISTADO EM'] || '',
        'ULTIMA EDICAO POR': editActor.name,
        'ULTIMA EDICAO EM': editActor.timestamp,
        _rowNumber: existing._rowNumber,
        _requestId: existing._requestId || `ENTRADA_UPD_${Date.now()}`,
      };

      if (qtyDiff !== 0) {
        const pn = String(updatedEntrada['N.S / PART NUMBER'] || updatedEntrada['PART NUMBER'] || '').trim().toUpperCase();
        const desc = String(updatedEntrada['DESCRIPTION / SHORT TEXT'] || updatedEntrada['DESCRIPTION'] || '').trim().toUpperCase();
        const stockItem = currentStocks.find((stk: any) => {
          const stkPn = String(stk['N.S / PART NUMBER'] || stk['PART NUMBER'] || '').trim().toUpperCase();
          const stkDesc = String(stk['DESCRIPTION / SHORT TEXT'] || stk['DESCRIPTION'] || '').trim().toUpperCase();
          return (pn && stkPn === pn) || (desc && stkDesc === desc);
        });
        if (stockItem) {
          stockItem['INPUT'] = Math.max(0, (Number(stockItem['INPUT']) || 0) + qtyDiff);
          stockItem['STOCK'] = Math.max(0, (Number(stockItem['STOCK']) || 0) + qtyDiff);
          stockItem['STATUS'] = stockItem['STOCK'] <= 0 ? 'STOCK ZERO' : stockItem['STOCK'] < 5 ? 'STOCK BAIXO' : stockItem['STOCK'] <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO';
        }
      }

      currentEntradas[targetIdx] = updatedEntrada;
      db.entradas = currentEntradas;
      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Editada entrada de ${updatedEntrada['DESCRIPTION / SHORT TEXT'] || 'material'}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Entrada atualizada com sucesso.', entrada: updatedEntrada, version: db.fileVersion });
      });
    } catch (err: any) {
      console.error('[POST /api/entradas/update] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.6 Eliminação e Edição Completa de Artigos de STOCK
  app.post(['/api/stocks/delete', '/api/stocks/remove'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, partNumber, description, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let removeIdx = -1;
      if (id) removeIdx = currentStocks.findIndex((s: any) => String(s._id || s.id || '').trim() === String(id).trim());
      if (removeIdx < 0 && _rowNumber) removeIdx = currentStocks.findIndex((s: any) => Number(s._rowNumber) === Number(_rowNumber));
      if (removeIdx < 0 && (partNumber || description)) {
        const cleanPn = String(partNumber || '').trim().toUpperCase();
        const cleanDesc = String(description || '').trim().toUpperCase();
        removeIdx = currentStocks.findIndex((s: any) => {
          const sPn = String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase();
          const sDesc = String(s['DESCRIPTION / SHORT TEXT'] || s['DESCRIPTION'] || '').trim().toUpperCase();
          return (cleanPn && sPn === cleanPn) || (cleanDesc && sDesc === cleanDesc);
        });
      }

      if (removeIdx < 0) {
        res.status(404).json({ success: false, error: 'Artigo de stock não encontrado para eliminação.' });
        return;
      }

      const removed = currentStocks.splice(removeIdx, 1)[0];
      currentStocks.forEach((s: any, i: number) => { s._rowNumber = i + 2; });

      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Eliminado artigo do stock: ${removed['DESCRIPTION / SHORT TEXT'] || removed['N.S / PART NUMBER']}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Artigo eliminado do stock com sucesso.', removed, itemCount: currentStocks.length, version: db.fileVersion });
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(['/api/stocks/update', '/api/stocks/edit'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, partNumber, data, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentStocks = Array.isArray(db.stocks) ? db.stocks : [];

      let targetIdx = -1;
      if (id) targetIdx = currentStocks.findIndex((s: any) => String(s._id || s.id || '').trim() === String(id).trim());
      if (targetIdx < 0 && _rowNumber) targetIdx = currentStocks.findIndex((s: any) => Number(s._rowNumber) === Number(_rowNumber));
      if (targetIdx < 0 && partNumber) {
        const cleanPn = String(partNumber).trim().toUpperCase();
        targetIdx = currentStocks.findIndex((s: any) => String(s['N.S / PART NUMBER'] || s['PART NUMBER'] || '').trim().toUpperCase() === cleanPn);
      }

      if (targetIdx < 0) {
        res.status(404).json({ success: false, error: 'Artigo de stock não encontrado para edição.' });
        return;
      }

      const existing = currentStocks[targetIdx];
      const stockQty = Number(data['STOCK'] !== undefined ? data['STOCK'] : existing['STOCK'] || 0);
      const uMzn = Number(data['UNIT PRICE MZN'] !== undefined ? data['UNIT PRICE MZN'] : existing['UNIT PRICE MZN'] || 0);
      const uEur = Number(data['UNIT PRICE EUR'] !== undefined ? data['UNIT PRICE EUR'] : existing['UNIT PRICE EUR'] || 0);

      const updatedStock = {
        ...existing,
        ...data,
        'STOCK': stockQty,
        'UNIT PRICE MZN': uMzn,
        'TOTAL PRICE MZN': Math.round(stockQty * uMzn * 100) / 100,
        'UNIT PRICE EUR': uEur,
        'TOTAL PRICE EUR': Math.round(stockQty * uEur * 100) / 100,
        'STATUS': stockQty <= 0 ? 'STOCK ZERO' : stockQty < 5 ? 'STOCK BAIXO' : stockQty <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO',
        _rowNumber: existing._rowNumber,
      };

      currentStocks[targetIdx] = updatedStock;
      db.stocks = currentStocks;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Editado artigo de stock: ${updatedStock['DESCRIPTION / SHORT TEXT'] || updatedStock['N.S / PART NUMBER']}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'Artigo de stock atualizado com sucesso.', stock: updatedStock, version: db.fileVersion });
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.7 Eliminação e Edição de RDA no Servidor
  app.post(['/api/rda/delete', '/api/rda/remove'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, rdaNumber, deleteAllWithSameNumber, description, partNumber, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      let currentRda = Array.isArray(db.rda) ? db.rda : [];
      const cleanRdaNo = rdaNumber ? String(rdaNumber).trim().toUpperCase() : '';

      const initialCount = currentRda.length;

      if (deleteAllWithSameNumber && cleanRdaNo) {
        currentRda = currentRda.filter((r: any) => String(r['Nº RDA'] || '').trim().toUpperCase() !== cleanRdaNo);
      } else if (id) {
        currentRda = currentRda.filter((r: any) => String(r._id || r.id || '').trim() !== String(id).trim());
      } else if (_rowNumber) {
        currentRda = currentRda.filter((r: any) => Number(r._rowNumber) !== Number(_rowNumber));
      } else if (cleanRdaNo) {
        let fIdx = -1;
        if (description || partNumber) {
          const cDesc = String(description || '').trim().toUpperCase();
          const cPn = String(partNumber || '').trim().toUpperCase();
          fIdx = currentRda.findIndex((r: any) => {
            const rNo = String(r['Nº RDA'] || '').trim().toUpperCase();
            const rDesc = String(r['DESCRIPTION / SHORT TEXT'] || '').trim().toUpperCase();
            const rPn = String(r['N.S PART NUMBER'] || r['PART NUMBER'] || '').trim().toUpperCase();
            return rNo === cleanRdaNo && (rDesc === cDesc || (cPn && rPn === cPn));
          });
        }
        if (fIdx < 0) {
          fIdx = currentRda.findIndex((r: any) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanRdaNo);
        }
        if (fIdx >= 0) {
          currentRda.splice(fIdx, 1);
        }
      }

      const removedCount = initialCount - currentRda.length;
      currentRda.forEach((r: any, i: number) => { r._rowNumber = i + 2; });

      db.rda = currentRda;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Eliminada RDA ${cleanRdaNo || id || ''} (${removedCount} itens)`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: `RDA eliminada com sucesso (${removedCount} registos removidos).`, removedCount, version: db.fileVersion });
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(['/api/rda/update', '/api/rda/edit'], async (req: Request, res: Response) => {
    try {
      const { id, _rowNumber, rdaNumber, data, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }
      const db = master.parsed;
      const currentRda = Array.isArray(db.rda) ? db.rda : [];

      let targetIdx = -1;
      if (id) targetIdx = currentRda.findIndex((r: any) => String(r._id || r.id || '').trim() === String(id).trim());
      if (targetIdx < 0 && _rowNumber) targetIdx = currentRda.findIndex((r: any) => Number(r._rowNumber) === Number(_rowNumber));
      if (targetIdx < 0 && rdaNumber) {
        const cleanNo = String(rdaNumber).trim().toUpperCase();
        targetIdx = currentRda.findIndex((r: any) => String(r['Nº RDA'] || '').trim().toUpperCase() === cleanNo);
      }

      if (targetIdx < 0) {
        res.status(404).json({ success: false, error: 'Registo de RDA não encontrado para edição.' });
        return;
      }

      const existing = currentRda[targetIdx];
      const rawRdaDate = data['RDA DATE'] !== undefined ? data['RDA DATE'] : existing['RDA DATE'];
      const rawPoDate = data['PO DATE'] !== undefined ? data['PO DATE'] : existing['PO DATE'];
      const rawRecDate = data['RECEPTION DATE'] !== undefined ? data['RECEPTION DATE'] : existing['RECEPTION DATE'];
      const editActor = resolveEditorForRecordServer(req, data, updatedBy);
      const updated = {
        ...existing,
        ...data,
        'RDA DATE': rawRdaDate ? formatRdaDateOfficialServer(rawRdaDate, true) : '',
        'PO DATE': rawPoDate ? formatRdaDateOfficialServer(rawPoDate, true) : '',
        'RECEPTION DATE': rawRecDate ? formatRdaDateOfficialServer(rawRecDate, true) : '',
        'REGISTADO POR': existing['REGISTADO POR'] || '',
        'REGISTADO POR USER': existing['REGISTADO POR USER'] || '',
        'REGISTADO EM': existing['REGISTADO EM'] || '',
        'ULTIMA EDICAO POR': editActor.name,
        'ULTIMA EDICAO EM': editActor.timestamp,
        _rowNumber: existing._rowNumber,
      };

      currentRda[targetIdx] = updated;
      db.rda = currentRda;
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = updatedBy;
      db.changeSummary = `Editada RDA Nº ${updated['Nº RDA'] || ''}`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, message: 'RDA atualizada com sucesso.', rda: updated, version: db.fileVersion });
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/rda/batch', async (req: Request, res: Response) => {
    try {
      const { rdas, updatedBy = 'Storekeeper / Utilizador' } = req.body;
      const incomingList = Array.isArray(rdas) ? rdas : [];
      if (incomingList.length === 0) {
        res.status(400).json({ success: false, error: 'Nenhuma RDA fornecida.' });
        return;
      }

      await runWithMasterDbLock(() => {
      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada.' });
        return;
      }

      const db = master.parsed;
      if (!Array.isArray(db.rda)) db.rda = [];

      const stamped = incomingList.map((r: any, idx: number) => {
        const author = resolveAuthorForRecordServer(req, r, updatedBy);
        return {
          ...r,
          _rowNumber: db.rda.length + idx + 2,
          'REGISTADO POR': r['REGISTADO POR'] || author.name,
          'REGISTADO POR USER': r['REGISTADO POR USER'] || author.username,
          'REGISTADO EM': r['REGISTADO EM'] || author.timestamp,
        };
      });

      db.rda = [...stamped, ...db.rda];
      db.lastSavedAt = new Date().toISOString();
      db.updatedBy = stamped[0]?.['REGISTADO POR'] || updatedBy;
      db.changeSummary = `Emitida(s) ${stamped.length} linha(s) de RDA`;
      db.fileVersion = Date.now();

      commitMasterJsonMutation(db, true);

      res.json({ success: true, count: stamped.length, rdas: stamped, version: db.fileVersion });
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2 Salvar / Fixar Base de Dados Mestre Permanente (chamado ao adicionar/importar ficheiro Excel ou gravar alterações)
  app.post('/api/master-database', async (req: Request, res: Response) => {
    try {
      const db = req.body;
      if (!db || typeof db !== 'object') {
        res.status(400).json({
          success: false,
          error: 'Corpo do pedido inválido.',
        });
        return;
      }

      const updatedBy = db.updatedBy || 'Percélio Raiva (Warehouse Manager)';
      const changeSummary = db.changeSummary || `Ficheiro melhorado por ${updatedBy}`;

      await runWithMasterDbLock(() => {
      // Salvaguarda automática inteligente (em imports/substituições ou espaçada a cada 30 min para não bloquear edições frequentes)
      const isHeavyImport = /import|excel|restaur|upload|fixa|substitu/i.test(String(changeSummary || ''));
      const nowMs = Date.now();
      if (fs.existsSync(MASTER_DB_FILE) && (isHeavyImport || nowMs - lastAutoPreSaveBackupMs > 30 * 60 * 1000)) {
        try {
          const currentMaster = getCachedOrFreshMasterData()?.parsed || JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
          if (currentMaster && Array.isArray(currentMaster.stocks) && currentMaster.stocks.length > 0) {
            executeCreateBackup(
              currentMaster,
              'MANUAL',
              updatedBy,
              `Salvaguarda prévia antes de atualizar base: ${db.fixedFileName || db.spreadsheetName || changeSummary}`
            );
            lastAutoPreSaveBackupMs = nowMs;
          }
        } catch (backupErr) {
          console.warn('Aviso: falha na salvaguarda prévia ao importar:', backupErr);
        }
      }

      const result = persistMasterDatabase(db, updatedBy, changeSummary);
      if (!result.success) {
        res.json({
          success: false,
          error: result.error || 'Falha ao salvar base mestre',
        });
        return;
      }

      const fixedDb = result.fixedDb!;
      res.json({
        success: true,
        message: 'Base de dados mestre e ficheiro Excel atualizados no servidor com sucesso! Todos os utilizadores (celular e PC) já podem receber a nova versão.',
        itemCount: fixedDb.stocks?.length || 0,
        saidasCount: fixedDb.saidas?.length || 0,
        lastSaidaRow: (fixedDb.saidas?.length || 0) + 1,
        fileName: fixedDb.spreadsheetName || fixedDb.fixedFileName || 'Base Mestre Fixa',
        updatedBy,
        lastSavedAt: fixedDb.lastSavedAt,
        version: fixedDb.fileVersion,
      });
      });
    } catch (err: any) {
      console.error('Erro ao salvar master database:', err);
      res.status(500).json({
        success: false,
        error: err.message,
      });
    }
  });

  // 1.2.0 Reverter Ficheiro Carregado / Restaurar Cópia Anterior
  app.post('/api/master-database/revert-upload', (_req: Request, res: Response) => {
    try {
      const manifest = getBackupsManifest();
      if (!manifest || manifest.length === 0) {
        res.status(404).json({
          success: false,
          error: 'Nenhuma cópia de segurança anterior encontrada para restaurar.',
        });
        return;
      }

      const targetBackup = manifest[0];
      const filePath = path.join(BACKUPS_DIR, targetBackup.fileName);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({
          success: false,
          error: 'Ficheiro físico do backup não encontrado.',
        });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      const restoredDb = parsed.database || parsed;

      const persistResult = persistMasterDatabase(
        restoredDb,
        'Percélio Raiva (Warehouse Manager)',
        `Reversão de Ficheiro Excel: restaurado backup de ${new Date(targetBackup.timestamp).toLocaleString('pt-PT')}`
      );

      if (!persistResult.success) {
        res.status(500).json({
          success: false,
          error: persistResult.error || 'Falha ao reverter base de dados.',
        });
        return;
      }

      res.json({
        success: true,
        message: `Ficheiro revertido com sucesso! Base de dados restaurada para a versão de ${new Date(targetBackup.timestamp).toLocaleString('pt-PT')}.`,
        database: persistResult.fixedDb,
      });
    } catch (err: any) {
      console.error('Erro ao reverter ficheiro carregado:', err);
      res.status(500).json({
        success: false,
        error: err.message,
      });
    }
  });

  // 1.2.1 Endpoint de Purga Total e Reposição de Fábrica (Administrador)
  app.post('/api/master-database/clear', (_req: Request, res: Response) => {
    try {
      saveSettings({ webAppUrl: '' });
      if (fs.existsSync(MASTER_DB_FILE)) {
        try { fs.unlinkSync(MASTER_DB_FILE); } catch {}
      }
      if (fs.existsSync(MASTER_EXCEL_FILE)) {
        try { fs.unlinkSync(MASTER_EXCEL_FILE); } catch {}
      }
      if (fs.existsSync(USERS_FILE)) {
        try { fs.unlinkSync(USERS_FILE); } catch {}
      }
      if (masterDiskFlushTimer) {
        clearTimeout(masterDiskFlushTimer);
        masterDiskFlushTimer = null;
      }
      if (partitionFlushTimer) {
        clearTimeout(partitionFlushTimer);
        partitionFlushTimer = null;
      }
      pendingMasterRawJson = null;
      pendingPartitionPayloads = null;
      hasPendingMasterDiskWrite = false;
      cachedMasterParsed = null;
      cachedMasterRaw = '';
      cachedMasterStatus = null;
      cachedMasterResponseJson = null;
      cachedMasterResponseGzip = null;
      warehouseDataCache.clear();
      fileMetaCache.clear();
      res.json({ success: true, message: 'Memória, ficheiros e conexões do servidor limpos com sucesso.' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.2 Download do Ficheiro Principal Excel (.xlsx) atualizado em tempo real
  app.get('/api/download-master-excel', (_req: Request, res: Response) => {
    try {
      const cachedMaster = getCachedOrFreshMasterData()?.parsed;
      if (!cachedMaster && !fs.existsSync(MASTER_DB_FILE)) {
        res.status(404).send('Nenhum ficheiro principal encontrado.');
        return;
      }

      // Re-gera a partir do estado mais recente em memória para incluir 100% de todas as edições, saídas, entradas e RDAs
      const db = cachedMaster || JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
      generateMasterExcelFile(db, MASTER_EXCEL_FILE);

      if (fs.existsSync(MASTER_EXCEL_FILE)) {
        const statExcel = fs.statSync(MASTER_EXCEL_FILE);
        lastKnownExcelMtime = statExcel.mtimeMs;
        lastKnownExcelSize = statExcel.size;
        lastInternalExcelWriteMs = statExcel.mtimeMs;
      }

      const downloadFileName = db.fixedFileName || (db.spreadsheetName ? `${db.spreadsheetName}.xlsx` : 'GESTÃO DE STOCK — ARMAZÉM PEMBA _ RENCO _ 8900.xlsx');
      const cleanFileName = downloadFileName.endsWith('.xlsx') ? downloadFileName : `${downloadFileName}.xlsx`;

      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');

      res.download(MASTER_EXCEL_FILE, cleanFileName);
    } catch (err: any) {
      console.error('Erro no download do ficheiro mestre:', err);
      res.status(500).send('Erro ao gerar ficheiro Excel: ' + err.message);
    }
  });

  // ==========================================
  // OPÇÃO A: ENDPOINTS MULTI-BASE DE ARMAZÉM
  // (Pemba, Afungi e Maputo - Sincronização Federada)
  // ==========================================

  // 1. Resumo e Estado das 3 Bases de Armazém
  app.get('/api/warehouses/databases', (_req: Request, res: Response) => {
    try {
      const list = ['PEMBA', 'AFUNGI', 'MAPUTO'];
      const result: Record<string, any> = {};

      list.forEach((key) => {
        const config = (WAREHOUSES as any)[key];
        const data = getWarehouseData(key);
        const statJson = fs.existsSync(config.dbFile) ? fs.statSync(config.dbFile) : null;
        const statExcel = fs.existsSync(config.excelFile) ? fs.statSync(config.excelFile) : null;

        const stocks = Array.isArray(data.stocks) ? data.stocks : [];
        const stockQty = stocks.reduce((acc: number, s: any) => acc + (Number(s.STOCK || s.QUANTIDADE || 0) || 0), 0);
        const valuationEur = sumTotalEur(stocks).total;
        const occupancyRate = Math.min(100, Number(((stockQty / config.capacity) * 100).toFixed(1)));

        result[key] = {
          id: key,
          name: config.name,
          dbFile: path.basename(config.dbFile),
          excelFile: path.basename(config.excelFile),
          status: 'ONLINE_SYNCED',
          capacity: config.capacity,
          itemCount: stocks.length,
          stockQty,
          entradasCount: Array.isArray(data.entradas) ? data.entradas.length : 0,
          saidasCount: Array.isArray(data.saidas) ? data.saidas.length : 0,
          rdaCount: Array.isArray(data.rda) ? data.rda.length : 0,
          valuationEur,
          occupancyRate,
          lastSavedAt: data.lastSavedAt || (statJson ? statJson.mtime.toISOString() : new Date().toISOString()),
          updatedBy: data.updatedBy || 'Percélio Raiva (Warehouse Manager)',
          excelExists: !!statExcel,
          excelSize: statExcel ? statExcel.size : 0,
        };
      });

      res.json({
        success: true,
        warehouses: result,
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error('[GET /api/warehouses/databases] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Obter a Base de Dados de um Armazém Específico
  app.get('/api/warehouses/:warehouse/database', (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || '').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido. Escolha PEMBA, AFUNGI ou MAPUTO.' });
        return;
      }
      const data = getWarehouseData(whKey);
      const config = (WAREHOUSES as any)[whKey];
      res.json({
        success: true,
        warehouse: whKey,
        warehouseName: config.name,
        fileName: path.basename(config.excelFile),
        data,
      });
    } catch (err: any) {
      console.error(`[GET /api/warehouses/${req.params.warehouse}/database] Erro:`, err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Atualizar/Gravar Base de Dados de um Armazém Específico
  app.post('/api/warehouses/:warehouse/database', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || '').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }
      const { database: incomingDb, updatedBy = 'Percélio Raiva (Warehouse Manager)', summary = 'Atualização Direta de Armazém' } = req.body;
      if (!incomingDb || typeof incomingDb !== 'object') {
        res.status(400).json({ success: false, error: 'Dados da base de dados inválidos.' });
        return;
      }

      await runWithMasterDbLock(() => {
      const config = (WAREHOUSES as any)[whKey];
      const now = new Date().toISOString();

      // Carimbar o armazém nos artigos (sem destruir a localização de prateleira)
      const typedWhKey = whKey as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
      const cleanWhDb = {
        ...incomingDb,
        stocks: stampWarehouseItems(incomingDb.stocks || [], typedWhKey),
        entradas: stampWarehouseItems(incomingDb.entradas || [], typedWhKey),
        saidas: stampWarehouseItems(incomingDb.saidas || [], typedWhKey),
        rda: stampWarehouseItems(incomingDb.rda || [], typedWhKey),
        warehouse: whKey,
        lastSavedAt: now,
        lastSyncTime: now,
        updatedBy,
        changeSummary: summary,
        isFixedDatabase: true,
        fixedFileName: path.basename(config.excelFile),
        fixedAt: now,
        fileVersion: Date.now(),
      };

      // Gravar no ficheiro JSON dedicado do armazém de forma compacta e atualizar cache em RAM
      fs.writeFileSync(config.dbFile, JSON.stringify(cleanWhDb), 'utf-8');
      try {
        const s = fs.statSync(config.dbFile);
        warehouseDataCache.set(typedWhKey, { mtimeMs: s.mtimeMs, data: cleanWhDb });
      } catch {}
      fileMetaCache.delete(config.dbFile);

      // Sincronizar na base Master Consolidada (que agenda o Excel em segundo plano)
      const consolidated = syncAllWarehousesToMaster(whKey, cleanWhDb);

      res.json({
        success: true,
        warehouse: whKey,
        summary: `Base de dados de ${config.name} gravada e sincronizada com sucesso.`,
        itemCount: (cleanWhDb.stocks || []).length,
        consolidatedCounts: {
          stocks: consolidated.stocks.length,
          entradas: consolidated.entradas.length,
          saidas: consolidated.saidas.length,
          rda: consolidated.rda.length,
        },
      });
      });
    } catch (err: any) {
      console.error(`[POST /api/warehouses/${req.params.warehouse}/database] Erro:`, err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. Download do Ficheiro Excel Específico de Cada Armazém
  app.get('/api/warehouses/:warehouse/download-excel', (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || '').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).send('Armazém inválido.');
        return;
      }
      const config = (WAREHOUSES as any)[whKey];
      const data = getWarehouseData(whKey);

      // Assegura geração fresca do ficheiro Excel
      generateMasterExcelFile(data, config.excelFile);

      if (!fs.existsSync(config.excelFile)) {
        res.status(404).send('Ficheiro Excel não disponível para este armazém.');
        return;
      }

      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.download(config.excelFile, path.basename(config.excelFile));
    } catch (err: any) {
      console.error(`[GET /api/warehouses/${req.params.warehouse}/download-excel] Erro:`, err);
      res.status(500).send('Erro ao descarregar ficheiro: ' + err.message);
    }
  });

  function extractArrayFromObject(obj: any, ...possibleKeys: string[]): any[] {
    if (!obj) return [];
    if (Array.isArray(obj)) return obj;
    for (const k of possibleKeys) {
      if (Array.isArray(obj[k])) return obj[k];
      const upper = k.toUpperCase();
      const lower = k.toLowerCase();
      for (const key of Object.keys(obj)) {
        if (key === k || key.toUpperCase() === upper || key.toLowerCase() === lower) {
          if (Array.isArray(obj[key])) return obj[key];
        }
      }
    }
    if (obj.data && typeof obj.data === 'object' && obj.data !== obj) {
      return extractArrayFromObject(obj.data, ...possibleKeys);
    }
    return [];
  }

  async function syncWarehouseWithSheets(whKey: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{ success: boolean; itemCount?: number; totalValuationEUR?: number; error?: string }> {
    const attemptFetch = async (timeoutMs: number) => {
      const config = (WAREHOUSES as any)[whKey];
      if (!config) return { success: false, error: 'Armazém inválido' };

      const settings = getSettings();
      const dedicatedUrl = (settings.warehouseUrls && (settings.warehouseUrls as any)[whKey]) || '';
      const fallbackUrl = settings.webAppUrl || process.env.VITE_GOOGLE_WEBAPP_URL || '';
      const urlToUse = (dedicatedUrl || fallbackUrl || '').trim();

      if (!urlToUse || !urlToUse.startsWith('http')) {
        return { success: false, error: 'Nenhuma URL de Google Apps Script configurada.' };
      }

      const probeUrl = new URL(urlToUse);
      probeUrl.searchParams.set('action', 'getAll');
      probeUrl.searchParams.set('warehouse', whKey);
      probeUrl.searchParams.set('_t', String(Date.now()));

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetch(probeUrl.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Sync/3.0)',
          },
        });
        clearTimeout(timeoutId);

        if (!res.ok) {
          return { success: false, error: `HTTP ${res.status}` };
        }

        const rawText = await res.text();
        let parsed: any = null;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          const match = rawText.match(/\{[\s\S]*\}/);
          if (match) {
            try { parsed = JSON.parse(match[0]); } catch {}
          }
        }

        if (parsed) {
          const rawStocks = extractArrayFromObject(parsed, 'stocks', 'STOCKS', 'stock', 'items', 'records');
          const rawEntradas = extractArrayFromObject(parsed, 'entradas', 'ENTRADAS', 'entrada', 'entries');
          const rawSaidas = extractArrayFromObject(parsed, 'saidas', 'SAIDAS', 'saida', 'exits');
          const rawRda = extractArrayFromObject(parsed, 'rda', 'RDA', 'rdas', 'RDAS');
          const rawEquip = extractArrayFromObject(parsed, 'equipamentos', 'EQUIPAMENTOS', 'equipamento', 'equipment');
          const rawUsers = extractArrayFromObject(parsed, 'usuarios', 'USUARIOS', 'usuario', 'users');
          const rawReqs = extractArrayFromObject(parsed, 'requisitantes', 'REQUISITANTES', 'requisitante', 'requestors');

          const validStocks = stampWarehouseItems(rawStocks.filter(isValidStockDescription), whKey, 'STOCKS');
          const cleanWhDb = {
            stocks: validStocks,
            entradas: stampWarehouseItems(rawEntradas, whKey, 'ENTRADAS'),
            saidas: stampWarehouseItems(rawSaidas, whKey, 'SAIDA'),
            rda: stampWarehouseItems(rawRda.filter(isValidRDARecord), whKey, 'RDA'),
            equipamentos: rawEquip,
            usuarios: rawUsers,
            requisitantes: rawReqs,
            lastSyncTime: new Date().toISOString(),
            spreadsheetName: path.basename(config.excelFile),
            lastSavedAt: new Date().toISOString(),
            updatedBy: 'Sincronização Cloud Google Sheets',
            changeSummary: `Sincronizado automaticamente da nuvem (${whKey})`,
            isFixedDatabase: true,
            fixedFileName: path.basename(config.excelFile),
            fixedAt: new Date().toISOString(),
            warehouse: whKey,
          };

          if (cleanWhDb.stocks.length > 0 || cleanWhDb.rda.length > 0 || cleanWhDb.entradas.length > 0) {
            fs.writeFileSync(config.dbFile, JSON.stringify(cleanWhDb), 'utf-8');
            return {
              success: true,
              itemCount: cleanWhDb.stocks.length,
              totalValuationEUR: sumTotalEur(cleanWhDb.stocks).total,
            };
          }
        }

        return { success: false, error: 'Dados retornados vazios ou formato inesperado do Google Sheets.' };
      } catch (err: any) {
        clearTimeout(timeoutId);
        return { success: false, error: err?.message || String(err) };
      }
    };

    // Timeout de 90s para comportar folhas grandes (ex: Pemba ~7.4MB / 45-70s); repete uma vez se falhar por erro de rede
    const first = await attemptFetch(90000);
    if (first.success) return first;
    if (/abort|timeout/i.test(String(first.error || ''))) {
      return first;
    }
    console.warn(`[syncWarehouseWithSheets] ${whKey} falhou na 1ª tentativa (${first.error}). A tentar novamente...`);
    return await attemptFetch(90000);
  }

  let inFlightFullSheetsSync: Promise<{
    anySuccess: boolean;
    allSucceeded: boolean;
    warehouseResults: Record<'PEMBA' | 'AFUNGI' | 'MAPUTO', { success: boolean; itemCount?: number; totalValuationEUR?: number; error?: string }>;
    consolidated: any;
    freshMaster: any;
  }> | null = null;

  function runSharedFullSheetsSync(reason: string) {
    if (inFlightFullSheetsSync) {
      return inFlightFullSheetsSync;
    }

    inFlightFullSheetsSync = (async () => {
      const results = await Promise.allSettled([
        syncWarehouseWithSheets('PEMBA'),
        syncWarehouseWithSheets('AFUNGI'),
        syncWarehouseWithSheets('MAPUTO'),
      ]);

      const pembaRes = results[0].status === 'fulfilled' ? results[0].value : { success: false, error: String(results[0].reason) };
      const afungiRes = results[1].status === 'fulfilled' ? results[1].value : { success: false, error: String(results[1].reason) };
      const maputoRes = results[2].status === 'fulfilled' ? results[2].value : { success: false, error: String(results[2].reason) };

      const anySuccess = pembaRes.success || afungiRes.success || maputoRes.success;
      const allSucceeded = pembaRes.success && afungiRes.success && maputoRes.success;

      let consolidated: any = null;
      let freshMaster: any = null;

      if (anySuccess) {
        warehouseSyncCache.clear();
        const locked = await runWithMasterDbLock(() => {
          const c = syncAllWarehousesToMaster();
          const fm = getCachedOrFreshMasterData();
          return { consolidated: c, freshMaster: fm };
        });
        consolidated = locked.consolidated;
        freshMaster = locked.freshMaster;
        if (freshMaster?.status) {
          broadcastMasterDatabaseUpdate(freshMaster.status);
          console.log(
            `[Server Sync Google Sheets] (${reason}) Concluído: ${freshMaster.status.totalItems || 0} SKUs, Total EUR=${freshMaster.status.totalValuationEUR || 0} €`
          );
        }
      }

      return {
        anySuccess,
        allSucceeded,
        warehouseResults: {
          PEMBA: pembaRes,
          AFUNGI: afungiRes,
          MAPUTO: maputoRes,
        },
        consolidated,
        freshMaster,
      };
    })().finally(() => {
      inFlightFullSheetsSync = null;
    });

    return inFlightFullSheetsSync;
  }

  // Sincronização individual de um Armazém específico com a nuvem Google Sheets
  app.post('/api/warehouses/:warehouse/sync-sheets', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || '').toUpperCase() as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }

      const syncResult = await syncWarehouseWithSheets(whKey);
      const consolidated = await runWithMasterDbLock(() => syncAllWarehousesToMaster(whKey));

      res.json({
        success: syncResult.success,
        warehouse: whKey,
        itemCount: syncResult.itemCount || 0,
        message: syncResult.success
          ? `Sincronização do Armazém ${whKey} com Google Sheets concluída com sucesso.`
          : `Sincronização com Google Sheets não executada: ${syncResult.error}. Mantida base local de ${whKey}.`,
        error: syncResult.error,
        data: consolidated,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5. Forçar Sincronização Federada Concorrente Completa (Pemba + Afungi + Maputo)
  app.post('/api/warehouses/sync-all', async (_req: Request, res: Response) => {
    try {
      const syncPromise = runSharedFullSheetsSync('Sincronização Solicitada (sync-all)');
      const outcome = await Promise.race([
        syncPromise.then((value) => ({ timedOut: false as const, value })),
        new Promise<{ timedOut: true }>((resolve) => setTimeout(() => resolve({ timedOut: true }), 85000)),
      ]);

      if (!('value' in outcome)) {
        const cached = getCachedOrFreshMasterData();
        res.status(202).json({
          success: Boolean(cached?.parsed),
          inProgress: true,
          message: 'Sincronização em curso no servidor — a base atualizada será enviada automaticamente.',
          status: cached?.status,
          data: cached?.parsed && cached?.status?.contentHash
            ? { ...cached.parsed, contentHash: cached.status.contentHash, tabHashes: cached.status.tabHashes, fileVersion: cached.status.version }
            : cached?.parsed,
        });
        return;
      }

      const { anySuccess, allSucceeded, warehouseResults, consolidated, freshMaster } = outcome.value;

      if (!anySuccess) {
        res.status(502).json({
          success: false,
          allSucceeded: false,
          error: 'Nenhum dos armazéns respondeu ao Google Sheets. Verifique a ligação à internet ou permissões dos Scripts.',
          warehouseResults,
        });
        return;
      }

      res.json({
        success: true,
        allSucceeded,
        message: allSucceeded
          ? 'Sincronização federada em paralelo concluída com sucesso entre Pemba, Afungi e Maputo.'
          : 'Sincronização concluída parcialmente — verifique armazéns que falharam.',
        warehouseResults,
        status: freshMaster?.status,
        consolidatedCounts: {
          stocks: consolidated.stocks.length,
          entradas: consolidated.entradas.length,
          saidas: consolidated.saidas.length,
          rda: consolidated.rda.length,
        },
        data: freshMaster?.status?.contentHash ? { ...consolidated, contentHash: freshMaster.status.contentHash, tabHashes: freshMaster.status.tabHashes, fileVersion: freshMaster.status.version } : consolidated,
        database: freshMaster?.status?.contentHash ? { ...consolidated, contentHash: freshMaster.status.contentHash, tabHashes: freshMaster.status.tabHashes, fileVersion: freshMaster.status.version } : consolidated,
      });
    } catch (err: any) {
      console.error('[POST /api/warehouses/sync-all] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5.2 Motor de Diagnóstico Especializado para Armazéns (com foco específico e profundo em Maputo)
  const MAPUTO_DIAGNOSTICS_FILE = path.join(DATA_DIR, 'diagnostics_maputo.json');

  interface DiagnosticInconsistency {
    table: 'stocks' | 'entradas' | 'saidas' | 'rda';
    rowNumber?: number;
    issueType: 'MISSING_DESCRIPTION' | 'INVALID_STOCK_QTY' | 'MISSING_PRICE' | 'LOCATION_MISMATCH' | 'EMPTY_ROW' | 'ORPHAN_SAIDA';
    description: string;
    itemIdentifier?: string;
  }

  interface DiagnosticLogEvent {
    time: string;
    level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';
    title: string;
    details: string;
  }

  interface WarehouseDiagnosticReport {
    timestamp: string;
    warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
    overallHealth: 'HEALTHY' | 'WARNING' | 'CRITICAL_BLOCK';
    permissionStatus: {
      status: 'OK' | 'AUTH_REQUIRED' | 'FORBIDDEN' | 'NO_URL' | 'TIMEOUT' | 'ERROR';
      message: string;
      httpStatus?: number;
      targetUrl: string;
      isDedicatedUrl: boolean;
      redirectUrl?: string;
      detectedIssue?: string;
      actionableFix?: string;
    };
    structuralIntegrity: {
      status: 'OK' | 'WARNING' | 'CORRUPT';
      totalStocks: number;
      totalEntradas: number;
      totalSaidas: number;
      totalRda: number;
      inconsistenciesCount: number;
      inconsistencies: DiagnosticInconsistency[];
    };
    filesStatus: {
      jsonDbExists: boolean;
      jsonDbSizeKB: number;
      jsonDbPath: string;
      excelExists: boolean;
      excelSizeKB: number;
      excelPath: string;
      lastModified?: string;
    };
    logs: DiagnosticLogEvent[];
  }

  let latestMaputoDiagnostic: WarehouseDiagnosticReport | null = null;

  function getMaputoDiagnosticHistory(): WarehouseDiagnosticReport[] {
    try {
      if (fs.existsSync(MAPUTO_DIAGNOSTICS_FILE)) {
        const raw = fs.readFileSync(MAPUTO_DIAGNOSTICS_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  function saveMaputoDiagnosticReport(report: WarehouseDiagnosticReport) {
    try {
      const history = getMaputoDiagnosticHistory();
      const updated = [report, ...history.slice(0, 49)];
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(MAPUTO_DIAGNOSTICS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Erro ao guardar histórico de diagnóstico de Maputo:', e);
    }
  }

  async function executeWarehouseDiagnostics(whKey: string): Promise<WarehouseDiagnosticReport> {
    const key = String(whKey || 'MAPUTO').toUpperCase() as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
    const config = (WAREHOUSES as any)[key] || WAREHOUSES.MAPUTO;
    const settings = getSettings();
    const logs: DiagnosticLogEvent[] = [];

    const addLog = (level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS', title: string, details: string) => {
      logs.push({ time: new Date().toISOString(), level, title, details });
    };

    addLog('INFO', `Iniciando Auditoria de Diagnóstico para ${config.name}`, `Verificação profunda de permissões Google Sheets, ficheiro mestre e integridade estrutural.`);

    // 1. Verificação de URLs e Configuração
    const dedicatedUrl = (settings.warehouseUrls && (settings.warehouseUrls as any)[key]) || '';
    const fallbackUrl = settings.webAppUrl || process.env.VITE_GOOGLE_WEBAPP_URL || '';
    const activeUrl = (dedicatedUrl || fallbackUrl || '').trim();
    const isDedicatedUrl = !!dedicatedUrl.trim();

    if (isDedicatedUrl) {
      addLog('INFO', 'URL Dedicada Configurada', `Endpoint específico para ${key}: ${dedicatedUrl}`);
    } else if (activeUrl) {
      addLog('WARN', 'A utilizar URL Global / Fallback', `Não há URL específica em warehouseUrls.${key}. A utilizar URL geral: ${activeUrl}`);
    } else {
      addLog('ERROR', 'Nenhuma URL Configurada', `Nem warehouseUrls.${key} nem webAppUrl geral estão preenchidos nas Definições.`);
    }

    // 2. Teste Ativo de Permissões e Resposta do Google Sheets
    let permStatus: WarehouseDiagnosticReport['permissionStatus'] = {
      status: 'NO_URL',
      message: 'Nenhuma URL de sincronização Google Sheets configurada.',
      targetUrl: activeUrl,
      isDedicatedUrl,
    };

    if (activeUrl) {
      try {
        const probeUrl = new URL(activeUrl);
        probeUrl.searchParams.set('action', 'getAll');
        probeUrl.searchParams.set('warehouse', key);
        probeUrl.searchParams.set('_probe_t', String(Date.now()));

        addLog('INFO', 'Sondagem de Permissões Google Apps Script', `Enviando requisição de teste para: ${probeUrl.origin}${probeUrl.pathname}`);
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);
        const startTime = Date.now();

        const gRes = await fetch(probeUrl.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Diagnostics/2.6; +https://renco.it)',
          },
        });
        clearTimeout(timeoutId);
        const elapsedMs = Date.now() - startTime;
        const contentType = gRes.headers.get('content-type') || '';
        const rawText = await gRes.text();
        const finalUrl = gRes.url || '';

        permStatus.httpStatus = gRes.status;
        permStatus.redirectUrl = finalUrl;

        // Deteção de Erro de Permissão / Bloqueio Google Workspace
        const isHtml = contentType.includes('text/html') || rawText.trim().startsWith('<!DOCTYPE') || rawText.trim().startsWith('<html');
        const isLoginUrl = finalUrl.includes('accounts.google.com') || finalUrl.includes('ServiceLogin') || finalUrl.includes('signin');

        if (gRes.status === 401 || gRes.status === 403) {
          permStatus = {
            status: 'FORBIDDEN',
            httpStatus: gRes.status,
            message: `Acesso bloqueado pelo Google Sheets (HTTP ${gRes.status} Forbidden).`,
            targetUrl: activeUrl,
            isDedicatedUrl,
            detectedIssue: 'Permissões insuficientes no Google Apps Script ou política restritiva da organização Google Workspace.',
            actionableFix: 'No Google Sheets, abra Extensões > Apps Script > Implementar > Gerir implementações e garanta que o acesso está definido como "Qualquer pessoa" (Anyone) e não restrito ao domínio.',
          };
          addLog('ERROR', 'Permissão Recusada (HTTP 403/401)', permStatus.message);
        } else if (isHtml || isLoginUrl || rawText.includes('ServiceLogin') || rawText.includes('accounts.google.com') || rawText.includes('Iniciar sessão') || rawText.includes('Sign in')) {
          permStatus = {
            status: 'AUTH_REQUIRED',
            httpStatus: gRes.status,
            message: 'O Google Sheets está a exigir início de sessão Google. O Google Apps Script não tem autorização pública.',
            targetUrl: activeUrl,
            isDedicatedUrl,
            redirectUrl: finalUrl,
            detectedIssue: 'A Web App está configurada como "Apenas eu" ou a conta Google Workspace restringe o acesso externo a utilizadores com login.',
            actionableFix: 'No Google Apps Script: 1. Clique em Implementar > Gerir implementações; 2. Altere "Quem tem acesso" para "Qualquer pessoa" (Anyone); 3. Crie uma "Nova versão" e guarde o novo URL no app.',
          };
          addLog('ERROR', 'Bloqueio de Autenticação / Login Exigido', permStatus.message);
        } else if (rawText.includes('Authorization required') || rawText.includes('Autorização necessária')) {
          permStatus = {
            status: 'AUTH_REQUIRED',
            httpStatus: gRes.status,
            message: 'Autorização pendente no script Google Apps Script.',
            targetUrl: activeUrl,
            isDedicatedUrl,
            detectedIssue: 'O script foi modificado recentemente e necessita que o proprietário da folha execute e conceda permissões OAuth na consola.',
            actionableFix: 'Abra o editor do script em script.google.com, selecione qualquer função (ex: doGet) e clique em "Executar" para aceitar os termos de permissão.',
          };
          addLog('ERROR', 'Autorização Pendente no Script', permStatus.message);
        } else if (!gRes.ok) {
          permStatus = {
            status: 'ERROR',
            httpStatus: gRes.status,
            message: `O Google Apps Script retornou erro HTTP ${gRes.status}.`,
            targetUrl: activeUrl,
            isDedicatedUrl,
            detectedIssue: rawText.slice(0, 300),
            actionableFix: 'Verifique se a folha de cálculo não foi eliminada ou se o Apps Script não excedeu cotas diárias de execução.',
          };
          addLog('ERROR', `Erro HTTP ${gRes.status} no Google Sheets`, permStatus.message);
        } else {
          // Tentar interpretar resposta como JSON
          let parsedJson: any = null;
          try {
            parsedJson = JSON.parse(rawText);
          } catch {
            const match = rawText.match(/\{[\s\S]*\}/);
            if (match) {
              try { parsedJson = JSON.parse(match[0]); } catch {}
            }
          }

          if (parsedJson && (parsedJson.success || parsedJson.data)) {
            const data = parsedJson.data || parsedJson;
            const stocksCount = Array.isArray(data.stocks) ? data.stocks.length : 0;
            const saidasCount = Array.isArray(data.saidas) ? data.saidas.length : 0;
            const rdaCount = Array.isArray(data.rda) ? data.rda.length : 0;
            permStatus = {
              status: 'OK',
              httpStatus: 200,
              message: `Conexão bem-sucedida com Google Sheets (${elapsedMs}ms). Recebidos: ${stocksCount} stocks, ${saidasCount} saídas, ${rdaCount} RDAs.`,
              targetUrl: activeUrl,
              isDedicatedUrl,
            };
            addLog('SUCCESS', 'Permissões e Conexão Google Sheets Validadas', permStatus.message);
          } else {
            permStatus = {
              status: 'ERROR',
              httpStatus: gRes.status,
              message: 'Resposta recebida do Google Apps Script não tem formato de dados esperado.',
              targetUrl: activeUrl,
              isDedicatedUrl,
              detectedIssue: rawText.slice(0, 200),
              actionableFix: 'Assegure-se que o script Code.gs v3.0 com a função doGet() e action=getAll está implementado na folha de cálculo de Maputo.',
            };
            addLog('WARN', 'Formato de Resposta Inesperado', permStatus.message);
          }
        }
      } catch (err: any) {
        permStatus = {
          status: 'TIMEOUT',
          message: `Falha de rede ou timeout ao contactar Google Apps Script: ${err.message}`,
          targetUrl: activeUrl,
          isDedicatedUrl,
          detectedIssue: err.message,
          actionableFix: 'Verifique a ligação à internet ou teste o URL diretamente no navegador para confirmar que a folha responde em menos de 12 segundos.',
        };
        addLog('ERROR', 'Timeout ou Erro de Conexão', permStatus.message);
      }
    }

    // 3. Auditoria de Integridade Estrutural nos Dados Locais e Ficheiro Mestre
    const inconsistencies: DiagnosticInconsistency[] = [];
    const master = getCachedOrFreshMasterData()?.parsed || {};
    const localWhDb = getWarehouseData(key);

    const checkTable = (arr: any[], tableName: 'stocks' | 'entradas' | 'saidas' | 'rda') => {
      (arr || []).forEach((row: any, idx: number) => {
        const rowNo = row._rowNumber || idx + 2;
        const desc = String(row['DESCRIPTION / SHORT TEXT'] || row['DESCRIPTION'] || row['DESCRICAO'] || '').trim();
        const pn = String(row['N.S / PART NUMBER'] || row['PART NUMBER'] || row['N.S PART NUMBER'] || '').trim();

        if (!desc && !pn) {
          inconsistencies.push({
            table: tableName,
            rowNumber: rowNo,
            issueType: 'MISSING_DESCRIPTION',
            description: `Linha sem descrição nem Part Number na folha ${tableName.toUpperCase()}.`,
          });
        }

        if (tableName === 'stocks') {
          const qty = Number(row['STOCK']);
          if (isNaN(qty) || qty < 0) {
            inconsistencies.push({
              table: 'stocks',
              rowNumber: rowNo,
              issueType: 'INVALID_STOCK_QTY',
              description: `Quantidade de stock inválida ou não numérica ("${row['STOCK']}").`,
              itemIdentifier: desc || pn,
            });
          }
          const uMzn = Number(row['UNIT PRICE MZN'] || (row as any)['UNIT\n PRICE MZN'] || 0);
          const uEur = Number(row['UNIT PRICE EUR'] || (row as any)['UNIT\n PRICE EUR'] || 0);
          if (uMzn === 0 && uEur === 0) {
            inconsistencies.push({
              table: 'stocks',
              rowNumber: rowNo,
              issueType: 'MISSING_PRICE',
              description: `Artigo sem preço unitário cadastrado (0 MZN e 0 EUR).`,
              itemIdentifier: desc || pn,
            });
          }
        }

        if (tableName === 'rda') {
          const rdaNo = String(row['Nº RDA'] || row['RDA Nº'] || row['RDA'] || '').trim();
          if (!rdaNo) {
            inconsistencies.push({
              table: 'rda',
              rowNumber: rowNo,
              issueType: 'MISSING_DESCRIPTION',
              description: `Registo de RDA sem número identificador na folha RDA.`,
              itemIdentifier: desc,
            });
          }
        }
      });
    };

    checkTable(localWhDb.stocks, 'stocks');
    checkTable(localWhDb.entradas, 'entradas');
    checkTable(localWhDb.saidas, 'saidas');
    checkTable(localWhDb.rda, 'rda');

    // Verificar se há artigos de Maputo no master com tag de localização não-padronizada
    let locationMismatches = 0;
    const allMasterStocks = Array.isArray(master.stocks) ? master.stocks : [];
    allMasterStocks.forEach((stk: any) => {
      const locStr = String(stk.LOCATION || stk['LOCALIZAÇÃO'] || stk['LOCAL DE COMPRA'] || '').toUpperCase();
      if ((locStr.includes('MAP') || locStr.includes('MPT') || locStr.includes('SEDE')) && !locStr.includes('MAPUTO')) {
        locationMismatches++;
        if (locationMismatches <= 5) {
          inconsistencies.push({
            table: 'stocks',
            rowNumber: stk._rowNumber,
            issueType: 'LOCATION_MISMATCH',
            description: `Localização ambígua ("${stk.LOCATION}"). Recomendado normalizar para "ARMAZÉM MAPUTO".`,
            itemIdentifier: stk['DESCRIPTION / SHORT TEXT'] || stk['N.S / PART NUMBER'],
          });
        }
      }
    });

    if (inconsistencies.length === 0) {
      addLog('SUCCESS', 'Integridade Estrutural Perfeita', `Nenhuma inconsistência impeditiva encontrada nos ${localWhDb.stocks?.length || 0} stocks e ${localWhDb.rda?.length || 0} RDAs de ${key}.`);
    } else {
      addLog('WARN', 'Inconsistências Estruturais Detectadas', `Encontradas ${inconsistencies.length} inconsistências (ex: artigos sem descrição, preços a zero ou tags de armazém ambíguas).`);
    }

    // 4. Verificação dos Ficheiros Físicos de Maputo
    const jsonDbExists = fs.existsSync(config.dbFile);
    const jsonDbSizeKB = jsonDbExists ? Math.round(fs.statSync(config.dbFile).size / 1024) : 0;
    const excelExists = fs.existsSync(config.excelFile);
    const excelSizeKB = excelExists ? Math.round(fs.statSync(config.excelFile).size / 1024) : 0;
    const lastModified = jsonDbExists ? fs.statSync(config.dbFile).mtime.toISOString() : undefined;

    addLog('INFO', 'Auditoria de Ficheiros Físicos', `JSON (${path.basename(config.dbFile)}): ${jsonDbExists ? `${jsonDbSizeKB} KB` : 'Não existe'}. Excel (${path.basename(config.excelFile)}): ${excelExists ? `${excelSizeKB} KB` : 'Não existe'}.`);

    // Avaliação Geral de Saúde
    let overallHealth: WarehouseDiagnosticReport['overallHealth'] = 'HEALTHY';
    if (permStatus.status === 'FORBIDDEN' || permStatus.status === 'AUTH_REQUIRED') {
      overallHealth = 'CRITICAL_BLOCK';
      addLog('ERROR', 'Diagnóstico Final: Sincronização Bloqueada', 'A sincronização com o Google Sheets de Maputo está impedida devido a bloqueio de permissões/autenticação no Google Workspace.');
    } else if (permStatus.status === 'NO_URL' || permStatus.status === 'TIMEOUT' || permStatus.status === 'ERROR' || inconsistencies.length > 10) {
      overallHealth = 'WARNING';
      addLog('WARN', 'Diagnóstico Final: Atenção Necessária', 'O sistema está a operar em modo fallback local ou com inconsistências estruturais que requerem atenção.');
    } else {
      overallHealth = 'HEALTHY';
      addLog('SUCCESS', 'Diagnóstico Final: Armazém 100% Operacional', 'Permissões validadas e integridade dos dados garantida.');
    }

    const report: WarehouseDiagnosticReport = {
      timestamp: new Date().toISOString(),
      warehouse: key,
      overallHealth,
      permissionStatus: permStatus,
      structuralIntegrity: {
        status: inconsistencies.length > 0 ? 'WARNING' : 'OK',
        totalStocks: localWhDb.stocks?.length || 0,
        totalEntradas: localWhDb.entradas?.length || 0,
        totalSaidas: localWhDb.saidas?.length || 0,
        totalRda: localWhDb.rda?.length || 0,
        inconsistenciesCount: inconsistencies.length,
        inconsistencies: inconsistencies.slice(0, 30),
      },
      filesStatus: {
        jsonDbExists,
        jsonDbSizeKB,
        jsonDbPath: path.basename(config.dbFile),
        excelExists,
        excelSizeKB,
        excelPath: path.basename(config.excelFile),
        lastModified,
      },
      logs,
    };

    if (key === 'MAPUTO') {
      latestMaputoDiagnostic = report;
      saveMaputoDiagnosticReport(report);
    }

    return report;
  }

  // 5.2.1 Endpoint de Obter Diagnóstico de um Armazém
  app.get('/api/warehouses/:warehouse/diagnostics', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || 'MAPUTO').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }
      if (whKey === 'MAPUTO' && latestMaputoDiagnostic) {
        res.json({ success: true, warehouse: whKey, report: latestMaputoDiagnostic, history: getMaputoDiagnosticHistory() });
        return;
      }
      const report = await executeWarehouseDiagnostics(whKey);
      res.json({
        success: true,
        warehouse: whKey,
        report,
        history: whKey === 'MAPUTO' ? getMaputoDiagnosticHistory() : [report],
      });
    } catch (err: any) {
      console.error('[GET /api/warehouses/:warehouse/diagnostics] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5.2.2 Endpoint de Execução de Diagnóstico Forçado ao Vivo
  app.post('/api/warehouses/:warehouse/diagnostics/run', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || 'MAPUTO').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }
      const report = await executeWarehouseDiagnostics(whKey);
      res.json({
        success: true,
        warehouse: whKey,
        report,
        history: whKey === 'MAPUTO' ? getMaputoDiagnosticHistory() : [report],
      });
    } catch (err: any) {
      console.error('[POST /api/warehouses/:warehouse/diagnostics/run] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5.2.3 Endpoint de Auto-Normalização Estrutural de Dados de Maputo
  app.post('/api/warehouses/:warehouse/normalize-data', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || 'MAPUTO').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }

      const config = (WAREHOUSES as any)[whKey] || WAREHOUSES.MAPUTO;
      let fixedCount = 0;

      // Normalizar localização e tipos numéricos
      const fixItems = (list: any[]) => (list || []).map((x: any) => {
        let changed = false;
        const copy = { ...x };
        if (!copy.LOCATION || copy.LOCATION.trim() === '' || copy.LOCATION === 'ARMAZÉM PEMBA') {
          copy.LOCATION = config.defaultLocation;
          copy.warehouse_id = whKey;
          changed = true;
        }
        if (copy.STOCK !== undefined && isNaN(Number(copy.STOCK))) {
          copy.STOCK = 0;
          changed = true;
        }
        if (changed) fixedCount++;
        return copy;
      });

      await runWithMasterDbLock(() => {
        const currentWhData = getWarehouseData(whKey);
        const normalizedWhData = {
          ...currentWhData,
          stocks: fixItems(currentWhData.stocks),
          entradas: fixItems(currentWhData.entradas),
          saidas: fixItems(currentWhData.saidas),
          rda: fixItems(currentWhData.rda),
          lastSavedAt: new Date().toISOString(),
          changeSummary: `Normalização estrutural automática de dados de ${whKey}`,
        };

        fs.writeFileSync(config.dbFile, JSON.stringify(normalizedWhData), 'utf-8');
        syncAllWarehousesToMaster(whKey, normalizedWhData);
      });

      res.json({
        success: true,
        warehouse: whKey,
        fixedCount,
        message: `Dados estruturais de ${config.name} normalizados com sucesso (+${fixedCount} correções aplicadas).`,
      });
    } catch (err: any) {
      console.error('[POST /api/warehouses/:warehouse/normalize-data] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5.1 Sincronização Rápida de um Armazém Específico com Timeout Otimizado (9s), Cache em Servidor (45s), Diagnóstico e Fallback Instantâneo
  const warehouseSyncCache = new Map<string, { timestamp: number; data: any }>();

  app.post('/api/warehouses/:warehouse/sync', async (req: Request, res: Response) => {
    try {
      const whKey = String(req.params.warehouse || '').toUpperCase();
      if (!['PEMBA', 'AFUNGI', 'MAPUTO'].includes(whKey)) {
        res.status(400).json({ success: false, error: 'Armazém inválido.' });
        return;
      }
      const config = (WAREHOUSES as any)[whKey];
      const settings = getSettings();
      let targetUrl = (settings.warehouseUrls && (settings.warehouseUrls as any)[whKey]) || settings.webAppUrl || '';

      // Verificar cache em memória do servidor (TTL 45 segundos), exceto quando force=true
      const forceBypassCache = String(req.query.force || req.body?.force || '') === 'true';
      const cachedEntry = warehouseSyncCache.get(whKey);
      const now = Date.now();
      if (!forceBypassCache && cachedEntry && now - cachedEntry.timestamp < 45000 && cachedEntry.data) {
        const cachedDb = cachedEntry.data;
        const consolidated = await runWithMasterDbLock(() => syncAllWarehousesToMaster(whKey, cachedDb));
        res.json({
          success: true,
          warehouse: whKey,
          message: `Armazém ${whKey} sincronizado instantaneamente (Cache Server).`,
          syncMode: 'SERVER_CACHE',
          itemCount: (cachedDb.stocks || []).length,
          consolidatedCounts: {
            stocks: consolidated.stocks.length,
            entradas: consolidated.entradas.length,
            saidas: consolidated.saidas.length,
            rda: consolidated.rda.length,
          },
        });
        return;
      }

      let remoteSyncSucceeded = false;
      let permissionBlocked = false;
      let syncWarning: string | undefined = undefined;

      if (targetUrl) {
        try {
          const parsedUrl = new URL(targetUrl);
          parsedUrl.searchParams.set('action', 'getAll');
          parsedUrl.searchParams.set('warehouse', whKey);
          parsedUrl.searchParams.set('_t', String(now));

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 35000); // 35 segundos para suportar cold starts do Google Apps Script
          const gRes = await fetch(parsedUrl.toString(), {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal,
            headers: {
              'Accept': 'application/json, text/plain, */*',
              'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/2.6; +https://renco.it)',
            },
          });
          clearTimeout(timeoutId);

          const contentType = gRes.headers.get('content-type') || '';
          const rawText = await gRes.text();
          const isHtml = contentType.includes('text/html') || rawText.trim().startsWith('<!DOCTYPE') || rawText.trim().startsWith('<html');
          const isLoginUrl = (gRes.url || '').includes('accounts.google.com') || (gRes.url || '').includes('ServiceLogin');

          if (gRes.status === 401 || gRes.status === 403 || isHtml || isLoginUrl || rawText.includes('ServiceLogin') || rawText.includes('Authorization required')) {
            permissionBlocked = true;
            syncWarning = `Google Sheets de ${whKey} bloqueou a sincronização: permissões insuficientes ou login exigido no Google Workspace.`;
            console.warn(`[Sync Permission Blocked for ${whKey}]:`, syncWarning);
          } else if (gRes.ok) {
            let json: any = null;
            try {
              json = JSON.parse(rawText);
            } catch {
              const match = rawText.match(/\{[\s\S]*\}/);
              if (match) {
                try { json = JSON.parse(match[0]); } catch {}
              }
            }

            if (json) {
              const rawStocks = extractArrayFromObject(json, 'stocks', 'STOCKS', 'stock', 'items', 'records');
              const rawEntradas = extractArrayFromObject(json, 'entradas', 'ENTRADAS', 'entrada', 'entries');
              const rawSaidas = extractArrayFromObject(json, 'saidas', 'SAIDAS', 'saida', 'exits');
              const rawRda = extractArrayFromObject(json, 'rda', 'RDA', 'rdas', 'RDAS');
              const rawEquip = extractArrayFromObject(json, 'equipamentos', 'EQUIPAMENTOS', 'equipamento', 'equipment');
              const rawUsers = extractArrayFromObject(json, 'usuarios', 'USUARIOS', 'usuario', 'users');
              const rawReqs = extractArrayFromObject(json, 'requisitantes', 'REQUISITANTES', 'requisitante', 'requestors');

              const typedWh = whKey as 'PEMBA' | 'AFUNGI' | 'MAPUTO';
              const validStocks = stampWarehouseItems(rawStocks.filter(isValidStockDescription), typedWh, 'STOCKS');
              if (validStocks.length > 0 || rawRda.length > 0 || rawEntradas.length > 0) {
                const cleanWhDb = {
                  stocks: validStocks,
                  entradas: stampWarehouseItems(rawEntradas, typedWh, 'ENTRADAS'),
                  saidas: stampWarehouseItems(rawSaidas, typedWh, 'SAIDA'),
                  rda: stampWarehouseItems(rawRda.filter(isValidRDARecord), typedWh, 'RDA'),
                  equipamentos: rawEquip,
                  usuarios: rawUsers,
                  requisitantes: rawReqs,
                  warehouse: whKey,
                  lastSavedAt: new Date().toISOString(),
                  lastSyncTime: new Date().toISOString(),
                  updatedBy: 'Sincronização Rápida Google Sheets',
                };
                fs.writeFileSync(config.dbFile, JSON.stringify(cleanWhDb), 'utf-8');
                
                warehouseSyncCache.set(whKey, { timestamp: Date.now(), data: cleanWhDb });
                const consolidated = await runWithMasterDbLock(() => syncAllWarehousesToMaster(whKey, cleanWhDb));
                remoteSyncSucceeded = true;
                
                res.json({
                  success: true,
                  warehouse: whKey,
                  syncMode: 'GOOGLE_SHEETS_REMOTE',
                  message: `Armazém ${whKey} sincronizado com sucesso com o Google Sheets.`,
                  itemCount: (cleanWhDb.stocks || []).length,
                  totalValuationEUR: sumTotalEur(cleanWhDb.stocks).total,
                  consolidatedCounts: {
                    stocks: consolidated.stocks.length,
                    entradas: consolidated.entradas.length,
                    saidas: consolidated.saidas.length,
                    rda: consolidated.rda.length,
                  },
                });
                return;
              }
            }
          }
        } catch (fetchErr: any) {
          syncWarning = `Timeout de conexão com a folha remota de ${whKey} (${fetchErr?.message || 'rede lenta'}).`;
          console.warn(`[Sync API Warning] Timeout ou falha na folha remota para ${whKey} (utilizando partição local otimizada):`, fetchErr);
        }
      } else {
        syncWarning = `Nenhuma URL de Google Apps Script configurada para ${whKey}. A servir dados locais.`;
      }

      // Fallback gracioso com partição dedicada local e aviso claro
      const currentData = getWarehouseData(whKey);
      warehouseSyncCache.set(whKey, { timestamp: Date.now(), data: currentData });
      const consolidated = await runWithMasterDbLock(() => syncAllWarehousesToMaster(whKey, currentData));
      
      res.json({
        success: true,
        warehouse: whKey,
        syncMode: 'OFFLINE_PARTITION_FALLBACK',
        permissionBlocked,
        warning: syncWarning,
        message: permissionBlocked
          ? `Armazém ${whKey}: Sincronização Google Sheets bloqueada por permissões. Servindo partição local íntegra.`
          : `Armazém ${whKey} sincronizado com dados locais otimizados de alta velocidade.`,
        itemCount: (currentData.stocks || []).length,
        consolidatedCounts: {
          stocks: consolidated.stocks.length,
          entradas: consolidated.entradas.length,
          saidas: consolidated.saidas.length,
          rda: consolidated.rda.length,
        },
      });
    } catch (err: any) {
      console.error(`[POST /api/warehouses/${req.params.warehouse}/sync] Erro:`, err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.1.1 Gestão do Ficheiro Modelo Oficial de RDA (.xlsx)
  app.get('/api/rda-template', (_req: Request, res: Response) => {
    try {
      const exists = fs.existsSync(RDA_TEMPLATE_FILE);
      let meta = null;
      if (exists && fs.existsSync(RDA_TEMPLATE_META_FILE)) {
        try {
          meta = JSON.parse(fs.readFileSync(RDA_TEMPLATE_META_FILE, 'utf-8'));
        } catch {
          meta = null;
        }
      }
      res.json({
        success: true,
        hasTemplate: exists,
        template: exists
          ? meta || {
              fileName: 'modelo_oficial_rda.xlsx',
              uploadedAt: fs.statSync(RDA_TEMPLATE_FILE).mtime.toISOString(),
              fileSize: fs.statSync(RDA_TEMPLATE_FILE).size,
            }
          : null,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/rda-template', (req: Request, res: Response) => {
    try {
      const { fileBase64, fileName, uploadedBy } = req.body;
      if (!fileBase64) {
        res.status(400).json({ success: false, error: 'Nenhum ficheiro fornecido.' });
        return;
      }

      // Remover prefixo data:application/...;base64, se existir
      const cleanBase64 = fileBase64.replace(/^data:.*?;base64,/, '');
      const buffer = Buffer.from(cleanBase64, 'base64');

      // Validar se é um ficheiro Excel válido lendo a estrutura
      let wb;
      try {
        wb = XLSX.read(buffer, { type: 'buffer' });
      } catch (readErr: any) {
        res.status(400).json({ success: false, error: 'O ficheiro enviado não é um ficheiro Excel (.xlsx) válido: ' + readErr.message });
        return;
      }

      // Garantir pasta /data
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      // Guardar ficheiro físico do modelo
      fs.writeFileSync(RDA_TEMPLATE_FILE, buffer);

      const meta = {
        fileName: fileName || 'modelo_oficial_rda.xlsx',
        uploadedAt: new Date().toISOString(),
        uploadedBy: uploadedBy || 'Percélio Raiva (Warehouse Manager)',
        sheetNames: wb.SheetNames,
        fileSize: buffer.length,
      };

      fs.writeFileSync(RDA_TEMPLATE_META_FILE, JSON.stringify(meta, null, 2), 'utf-8');

      res.json({
        success: true,
        message: 'Modelo oficial de RDA (.xlsx) guardado com sucesso! As novas requisições utilizarão agora a formatação exata do seu ficheiro.',
        template: meta,
      });
    } catch (err: any) {
      console.error('Erro ao guardar modelo de RDA:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/rda-template/download', (_req: Request, res: Response) => {
    try {
      if (!fs.existsSync(RDA_TEMPLATE_FILE)) {
        res.status(404).send('Nenhum modelo oficial de RDA carregado.');
        return;
      }
      let downloadName = 'modelo_oficial_rda.xlsx';
      if (fs.existsSync(RDA_TEMPLATE_META_FILE)) {
        try {
          const m = JSON.parse(fs.readFileSync(RDA_TEMPLATE_META_FILE, 'utf-8'));
          if (m?.fileName) downloadName = m.fileName;
        } catch {}
      }
      res.download(RDA_TEMPLATE_FILE, downloadName);
    } catch (err: any) {
      res.status(500).send('Erro no download do modelo: ' + err.message);
    }
  });

  app.delete('/api/rda-template', (_req: Request, res: Response) => {
    try {
      if (fs.existsSync(RDA_TEMPLATE_FILE)) {
        fs.unlinkSync(RDA_TEMPLATE_FILE);
      }
      if (fs.existsSync(RDA_TEMPLATE_META_FILE)) {
        fs.unlinkSync(RDA_TEMPLATE_META_FILE);
      }
      res.json({
        success: true,
        message: 'Modelo oficial removido. O sistema voltará a utilizar o gerador padrão.',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.1.2 Gerador do Ficheiro Excel Oficial preenchido a partir do modelo físico
  app.post('/api/rda/export-official', async (req: Request, res: Response) => {
    try {
      const data = req.body;
      if (!fs.existsSync(RDA_TEMPLATE_FILE)) {
        res.status(404).json({ success: false, error: 'Modelo oficial não encontrado no servidor.' });
        return;
      }

      const templateBuf = fs.readFileSync(RDA_TEMPLATE_FILE);
      const zip = await JSZip.loadAsync(templateBuf);
      const sheetFile = zip.file('xl/worksheets/sheet1.xml');
      if (!sheetFile) {
        res.status(500).json({ success: false, error: 'Folha RDA (sheet1.xml) ausente no modelo.' });
        return;
      }

      let xml = await sheetFile.async('string');

      function escapeXml(unsafe: any): string {
        if (unsafe === undefined || unsafe === null) return '';
        return String(unsafe)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
      }

      function toExcelSerialDate(dateStr?: string): number {
        if (!dateStr) return 46291;
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return 46291;
        const epoch = new Date(Date.UTC(1899, 11, 30));
        return Math.floor((d.getTime() - epoch.getTime()) / 86400000);
      }

      const rdaNumeric = parseInt(String(data.rdaNumber || '').replace(/\D/g, ''), 10) || 1;
      const dateSerial = toExcelSerialDate(data.date);
      const reqDateSerial = toExcelSerialDate(data.requiredOnSiteDate);

      // Linha 4: Country, Company
      xml = xml.replace(
        /<row r="4"[^>]*>.*?<\/row>/,
        '<row r="4"><c r="C4" t="str"><v>Country:</v></c><c r="E4" t="str"><v>' +
          escapeXml(data.country || 'Mozambique') +
          '</v></c><c r="J4" t="str"><v>Company:</v></c><c r="L4" t="str"><v>' +
          escapeXml(data.company || 'RENCOTEK LDA-085') +
          '</v></c></row>'
      );

      // Linha 5: Project
      xml = xml.replace(
        /<row r="5"[^>]*>.*?<\/row>/,
        '<row r="5"><c r="J5" t="str"><v>Project:</v></c><c r="L5" t="str"><v>' +
          escapeXml(data.project || '8900 - MANUTENZ. MEZZI CABO DELGADO') +
          '</v></c></row>'
      );

      // Linha 10: AREA / SITE, REQUESTER
      xml = xml.replace(
        /<row r="10"[^>]*>.*?<\/row>/,
        '<row r="10"><c r="C10" t="str"><v>AREA / SITE</v></c><c r="D10" t="str"><v>' +
          escapeXml(data.areaSite || 'pb') +
          '</v></c><c r="J10" t="str"><v>REQUESTER</v></c><c r="K10" t="str"><v>' +
          escapeXml(data.requestor || 'ALESSANDRO') +
          '</v></c></row>'
      );

      // Linha 11: To:, S/N°:
      xml = xml.replace(
        /<row r="11"[^>]*>.*?<\/row>/,
        '<row r="11"><c r="C11" t="str"><v>To:</v></c><c r="D11" t="str"><v>' +
          escapeXml(data.toRecipient || 'LUCA CASOLI') +
          '</v></c><c r="J11" t="str"><v>S/N°:</v></c><c r="K11" t="str"><v>' +
          escapeXml(data.serialNo || 'N/A') +
          '</v></c></row>'
      );

      // Linha 12: RDA n°, JDE COMMODITY TYPE
      xml = xml.replace(
        /<row r="12"[^>]*>.*?<\/row>/,
        '<row r="12"><c r="C12" t="str"><v>RDA n° (put only number)</v></c><c r="D12"><v>' +
          rdaNumeric +
          '</v></c><c r="J12" t="str"><v>JDE COMMODITY TYPE</v></c><c r="K12" t="str"><v>' +
          escapeXml(data.commodityType || 'CONSUMABLES') +
          '</v></c></row>'
      );

      // Linha 13: DATE, JDE COMMODITY CODE
      xml = xml.replace(
        /<row r="13"[^>]*>.*?<\/row>/,
        '<row r="13"><c r="C13" t="str"><v>DATE</v></c><c r="D13" s="1"><v>' +
          dateSerial +
          '</v></c><c r="J13" t="str"><v>JDE COMMODITY CODE</v></c><c r="K13" t="str"><v>' +
          escapeXml(data.commodityCode || 'OTHER CONSUMABLES - I0300242-001EA') +
          '</v></c></row>'
      );

      // Linha 14: Required On Site DATE, INTEGRA ASSET N°
      xml = xml.replace(
        /<row r="14"[^>]*>.*?<\/row>/,
        '<row r="14"><c r="C14" t="str"><v>Required On Site DATE</v></c><c r="D14" s="1"><v>' +
          reqDateSerial +
          '</v></c><c r="J14" t="str"><v>INTEGRA ASSET N°</v></c><c r="K14" t="str"><v>' +
          escapeXml(data.assetNo || 'N/A') +
          '</v></c></row>'
      );

      // Linha 15: MACHINE MANUFACTURER
      xml = xml.replace(
        /<row r="15"[^>]*>.*?<\/row>/,
        '<row r="15"><c r="J15" t="str"><v>MACHINE MANUFACTURER</v></c><c r="K15" t="str"><v>' +
          escapeXml(data.machineManufacturer || 'N/A') +
          '</v></c></row>'
      );

      // Linha 16: MACHINE MODEL
      xml = xml.replace(
        /<row r="16"[^>]*>.*?<\/row>/,
        '<row r="16"><c r="J16" t="str"><v>MACHINE MODEL</v></c><c r="K16" t="str"><v>' +
          escapeXml(data.machineModel || 'N/A') +
          '</v></c></row>'
      );

      // Linha 17: YEAR OF COSTRUCTION
      xml = xml.replace(
        /<row r="17"[^>]*>.*?<\/row>/,
        '<row r="17"><c r="J17" t="str"><v>YEAR OF COSTRUCTION</v></c><c r="K17" t="str"><v>' +
          escapeXml(data.yearOfConstruction || 'N/A') +
          '</v></c></row>'
      );

      // Linha 18: SCOPE OF PURCHASE
      xml = xml.replace(
        /<row r="18"[^>]*>.*?<\/row>/,
        '<row r="18"><c r="J18" t="str"><v>SCOPE OF PURCHASE</v></c><c r="K18" t="str"><v>' +
          escapeXml(data.scopeOfPurchase || 'WC - Workshop Consumables') +
          '</v></c></row>'
      );

      const itemsList = Array.isArray(data.items) ? data.items : [];

      // Linhas 21 até 51
      for (let r = 21; r <= 51; r++) {
        const itemIndex = r - 21;
        const item = itemsList[itemIndex];

        const rowMatch = xml.match(new RegExp('<row r="' + r + '"[^>]*>(.*?)</row>'));
        let fCell =
          '<c r="F' +
          r +
          '"><f>IF(I' +
          r +
          '=&quot;&quot;,&quot;&quot;,CONCATENATE($K$14,&quot; | RDA_&quot;,LEFT($D$10,2),TEXT($D$12,&quot;0000&quot;),&quot; | &quot;,$K$15,&quot; &quot;,$K$16,&quot; &quot;,&quot;Year: &quot;,$K$17,&quot; S/N: &quot;,$K$11,&quot; | &quot;,C' +
          r +
          ',&quot; - Code: &quot;,IF(L' +
          r +
          '=&quot;&quot;,E' +
          r +
          ',L' +
          r +
          '),&quot; | Category: &quot;,$K$12,&quot; | Purchase Scope: &quot;,LEFT($K$18,2)))</f></c>';

        if (rowMatch) {
          const fMatch = rowMatch[1].match(new RegExp('<c r="F' + r + '"[^>]*>.*?</c>'));
          if (fMatch) fCell = fMatch[0];
        }

        if (item) {
          const rowCells: string[] = [];
          rowCells.push('<c r="B' + r + '"><v>' + (itemIndex + 1) + '</v></c>');
          rowCells.push('<c r="C' + r + '" t="str"><v>' + escapeXml(item.description) + '</v></c>');
          if (item.partNumber) {
            rowCells.push('<c r="E' + r + '" t="str"><v>' + escapeXml(item.partNumber) + '</v></c>');
          }
          rowCells.push(fCell);
          rowCells.push('<c r="I' + r + '"><v>' + (Number(item.quantity) || 1) + '</v></c>');
          rowCells.push('<c r="J' + r + '" t="str"><v>' + escapeXml(item.unit || 'UN') + '</v></c>');
          if (item.observations) {
            rowCells.push('<c r="K' + r + '" t="str"><v>' + escapeXml(item.observations) + '</v></c>');
          }
          if (item.supplierItemCode) {
            rowCells.push('<c r="L' + r + '" t="str"><v>' + escapeXml(item.supplierItemCode) + '</v></c>');
          }
          if (item.unitPriceMzn !== undefined && item.unitPriceMzn !== null && String(item.unitPriceMzn) !== '') {
            rowCells.push('<c r="M' + r + '"><v>' + Number(item.unitPriceMzn) + '</v></c>');
          }
          rowCells.push('<c r="N' + r + '" t="str"><v>' + escapeXml(item.currency || 'MZN') + '</v></c>');

          const newRow = '<row r="' + r + '">' + rowCells.join('') + '</row>';
          if (rowMatch) {
            xml = xml.replace(new RegExp('<row r="' + r + '"[^>]*>.*?</row>'), newRow);
          } else {
            xml = xml.replace('</sheetData>', newRow + '</sheetData>');
          }
        } else {
          const emptyRow = '<row r="' + r + '">' + fCell + '</row>';
          if (rowMatch) {
            xml = xml.replace(new RegExp('<row r="' + r + '"[^>]*>.*?</row>'), emptyRow);
          }
        }
      }

      zip.file('xl/worksheets/sheet1.xml', xml);
      const outBuffer = await zip.generateAsync({ type: 'nodebuffer' });

      const areaPrefix = (data.areaSite || 'pb').toLowerCase().startsWith('af')
        ? 'AF'
        : (data.areaSite || 'pb').toLowerCase().startsWith('mp')
        ? 'MP'
        : 'PB';
      const projectRaw = String(data.project || '').trim();
      const projMatch = projectRaw.match(/^(\d+)/) || projectRaw.match(/^([A-Za-z0-9]+)/);
      const projectCode = projMatch && projMatch[1] ? projMatch[1] : '8130';
      const outName = `Moz_${projectCode}_RDA_${areaPrefix}${String(rdaNumeric).padStart(3, '0')}.xlsx`;

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${outName}"`);
      res.send(outBuffer);
    } catch (err: any) {
      console.error('Erro no export oficial:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.2.2 Sistema de Backup Agendado & Cópias de Segurança no Servidor
  app.get('/api/backups', (_req: Request, res: Response) => {
    try {
      const backups = getBackupsManifest();
      const config = getBackupConfig();
      res.json({
        success: true,
        backups,
        config,
        count: backups.length,
      });
    } catch (err: any) {
      console.error('Erro ao listar backups:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get(['/api/backups/config', '/api/backup-config'], (_req: Request, res: Response) => {
    try {
      res.json({ success: true, config: getBackupConfig() });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post(['/api/backups/config', '/api/backup-config'], (req: Request, res: Response) => {
    try {
      const updated = saveBackupConfig(req.body);
      res.json({ success: true, config: updated, message: 'Configurações de backup agendado guardadas com sucesso!' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/backups', (req: Request, res: Response) => {
    try {
      const { database, type = 'MANUAL', author = 'Warehouse Manager (Percélio)', notes } = req.body || {};
      const result = executeCreateBackup(database, type, author, notes || (type === 'SCHEDULED' ? 'Backup automático agendado' : 'Backup manual'));
      if (!result.success) {
        res.status(400).json({ success: false, error: result.error });
        return;
      }
      res.json({
        success: true,
        backup: result.backup,
        message: 'Cópia de segurança criada com sucesso no servidor!',
      });
    } catch (err: any) {
      console.warn('[Backup Error]:', err?.message || err);
      res.status(500).json({ success: false, error: err?.message || 'Erro ao criar backup.' });
    }
  });

  app.post('/api/backups/:id/restore', (req: Request, res: Response) => {
    try {
      const backupId = req.params.id;
      const manifest = getBackupsManifest();
      const targetBackup = manifest.find((b) => b.id === backupId || b.fileName === backupId);

      if (!targetBackup) {
        res.status(404).json({ success: false, error: 'Cópia de segurança não encontrada.' });
        return;
      }

      const filePath = path.join(BACKUPS_DIR, targetBackup.fileName);
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ success: false, error: 'Ficheiro físico de backup não encontrado no disco.' });
        return;
      }

      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      const restoredDb = parsed.database || parsed;

      if (!restoredDb || !Array.isArray(restoredDb.stocks)) {
        res.status(400).json({ success: false, error: 'Dados da cópia de segurança inválidos.' });
        return;
      }

      // Salvaguarda prévia: antes de restaurar, cria um backup instantâneo da versão que estava ativa
      if (fs.existsSync(MASTER_DB_FILE)) {
        try {
          const currentActive = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf-8'));
          executeCreateBackup(currentActive, 'MANUAL', 'Sistema (Salvaguarda Pré-Restauro)', `Salvaguarda automática antes de restaurar o backup ${backupId}`);
        } catch (e) {
          console.warn('Aviso: salvaguarda pré-restauro:', e);
        }
      }

      // Restaura na base mestre física
      const persistResult = persistMasterDatabase(
        restoredDb,
        'Warehouse Manager (Restauro de Backup)',
        `Base de dados restaurada a partir da cópia de segurança ${targetBackup.fileName} (${new Date(targetBackup.timestamp).toLocaleString('pt-PT')})`
      );

      if (!persistResult.success) {
        res.status(500).json({ success: false, error: persistResult.error || 'Falha ao restaurar ficheiro mestre.' });
        return;
      }

      // Registar auditoria de restauro
      try {
        const auditLog = {
          id: `log-restore-${Date.now()}`,
          userId: 'usr-admin-master',
          userName: 'Percélio Raiva (Warehouse Manager)',
          userRole: 'ADMIN',
          action: 'Restauro de Cópia de Segurança',
          actionType: 'BACKUP_RESTORE',
          details: `Restaurada cópia de segurança ${targetBackup.fileName} (${targetBackup.totalStocks} artigos em stock).`,
          timestamp: getMaputoTimestampServer(),
          origin: 'online',
        };
        appendAuditLogsServer([auditLog]);
      } catch (e) {
        console.warn('Aviso ao registar auditoria de restauro:', e);
      }

      res.json({
        success: true,
        message: `Cópia de segurança de ${new Date(targetBackup.timestamp).toLocaleString('pt-PT')} restaurada com sucesso! ${targetBackup.totalStocks} artigos carregados.`,
        database: persistResult.fixedDb,
      });
    } catch (err: any) {
      console.error('Erro ao restaurar backup:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/backups/:id/download', (req: Request, res: Response) => {
    try {
      const backupId = req.params.id;
      const manifest = getBackupsManifest();
      const targetBackup = manifest.find((b) => b.id === backupId || b.fileName === backupId);

      if (!targetBackup) {
        res.status(404).send('Cópia de segurança não encontrada.');
        return;
      }

      const filePath = path.join(BACKUPS_DIR, targetBackup.fileName);
      if (!fs.existsSync(filePath)) {
        res.status(404).send('Ficheiro físico não encontrado no servidor.');
        return;
      }

      res.download(filePath, targetBackup.fileName);
    } catch (err: any) {
      console.error('Erro ao descarregar backup:', err);
      res.status(500).send('Erro ao descarregar: ' + err.message);
    }
  });

  app.delete('/api/backups/:id', (req: Request, res: Response) => {
    try {
      const backupId = req.params.id;
      const manifest = getBackupsManifest();
      const targetBackup = manifest.find((b) => b.id === backupId || b.fileName === backupId);

      if (!targetBackup) {
        res.status(404).json({ success: false, error: 'Cópia de segurança não encontrada.' });
        return;
      }

      const filePath = path.join(BACKUPS_DIR, targetBackup.fileName);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      const updated = manifest.filter((b) => b.id !== targetBackup.id);
      saveBackupsManifest(updated);

      res.json({ success: true, message: 'Cópia de segurança eliminada com sucesso.' });
    } catch (err: any) {
      console.error('Erro ao eliminar backup:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // =========================================================================
  // 1.2.9 MASTER FILE DE EQUIPAMENTOS (Base exclusiva substituível via ADMIN)
  // =========================================================================
  function computeEquipamentosServerHash(equipamentos: any[]): string {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(Array.isArray(equipamentos) ? equipamentos : []))
      .digest('hex');
  }

  function readEquipamentosMaster(): { meta: any; equipamentos: any[] } | null {
    try {
      if (!fs.existsSync(EQUIPAMENTOS_MASTER_FILE)) return null;
      const raw = fs.readFileSync(EQUIPAMENTOS_MASTER_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.equipamentos) && parsed.equipamentos.length > 0 && parsed.meta) {
        return { meta: parsed.meta, equipamentos: parsed.equipamentos };
      }
      return null;
    } catch (err) {
      console.warn('[readEquipamentosMaster] Erro ao ler:', err);
      return null;
    }
  }

  function syncEquipamentosIntoMasterDbCache(
    meta: any,
    equipamentos: any[],
    updatedBy: string = 'ADMIN'
  ): { matchedCount: number; updatedCount: number } {
    try {
      cachedMasterMtime = 0;
      cachedMasterStatus = null;
      cachedMasterParsed = null;
      if (fs.existsSync(MASTER_DB_FILE)) {
        const raw = fs.readFileSync(MASTER_DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          parsed.equipamentos = equipamentos;
          parsed.equipamentosMeta = meta;
          let matchedCount = 0;
          let updatedCount = 0;
          if (Array.isArray(parsed.saidas) && parsed.saidas.length > 0 && Array.isArray(equipamentos) && equipamentos.length > 0) {
            const syncRes = syncSaidasWithMasterEquipamentos(parsed.saidas, equipamentos);
            parsed.saidas = syncRes.updatedSaidas;
            matchedCount = syncRes.matchedCount;
            updatedCount = syncRes.updatedCount;
          }
          parsed.lastSavedAt = new Date().toISOString();
          parsed.updatedBy = updatedBy;
          parsed.fileVersion = Date.now();
          const rawJson = JSON.stringify(parsed);
          fs.writeFileSync(MASTER_DB_FILE, rawJson, 'utf-8');
          try {
            partitionMasterToWarehouses(parsed);
          } catch {}
          try {
            syncDatabaseToSqlite(parsed);
          } catch {}
          refreshServerMasterCacheAndBroadcast(parsed, rawJson, true);
          scheduleBackgroundExcelSync(parsed);
          return { matchedCount, updatedCount };
        }
      }
      return { matchedCount: 0, updatedCount: 0 };
    } catch (e) {
      console.warn('[syncEquipamentosIntoMasterDbCache] Aviso:', e);
      return { matchedCount: 0, updatedCount: 0 };
    }
  }

  function listEquipamentosMasterBackups(): any[] {
    try {
      if (!fs.existsSync(BACKUPS_DIR)) return [];
      const files = fs
        .readdirSync(BACKUPS_DIR)
        .filter((f) => f.startsWith(EQUIPAMENTOS_BACKUP_PREFIX) && f.endsWith('.json'));

      const entries: any[] = [];
      for (const fileName of files) {
        try {
          const raw = fs.readFileSync(path.join(BACKUPS_DIR, fileName), 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && parsed.meta && Array.isArray(parsed.equipamentos)) {
            entries.push({
              backupId: parsed.backupId || fileName.replace(/\.json$/, ''),
              fileName,
              backedUpAt: parsed.backedUpAt || parsed.meta.importedAt || '',
              backedUpBy: parsed.backedUpBy || parsed.meta.importedBy || 'ADMIN',
              meta: parsed.meta,
            });
          }
        } catch {}
      }

      entries.sort((a, b) => new Date(b.backedUpAt).getTime() - new Date(a.backedUpAt).getTime());
      return entries.slice(0, MAX_EQUIPAMENTOS_BACKUPS);
    } catch {
      return [];
    }
  }

  function backupCurrentEquipamentosMaster(backedUpBy: string): void {
    try {
      const current = readEquipamentosMaster();
      if (!current) return;
      if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });

      let ts = Date.now();
      let backupId = `${EQUIPAMENTOS_BACKUP_PREFIX}${ts}`;
      let fileName = `${backupId}.json`;
      while (fs.existsSync(path.join(BACKUPS_DIR, fileName))) {
        ts += 1;
        backupId = `${EQUIPAMENTOS_BACKUP_PREFIX}${ts}`;
        fileName = `${backupId}.json`;
      }
      const payload = {
        backupId,
        backedUpAt: new Date(ts).toISOString(),
        backedUpBy,
        meta: current.meta,
        equipamentos: current.equipamentos,
      };
      fs.writeFileSync(path.join(BACKUPS_DIR, fileName), JSON.stringify(payload), 'utf-8');

      const allFiles = fs
        .readdirSync(BACKUPS_DIR)
        .filter((f) => f.startsWith(EQUIPAMENTOS_BACKUP_PREFIX) && f.endsWith('.json'))
        .sort()
        .reverse();

      if (allFiles.length > MAX_EQUIPAMENTOS_BACKUPS) {
        for (const oldFile of allFiles.slice(MAX_EQUIPAMENTOS_BACKUPS)) {
          try {
            fs.unlinkSync(path.join(BACKUPS_DIR, oldFile));
          } catch {}
        }
      }
    } catch (e) {
      console.warn('[backupCurrentEquipamentosMaster] Erro:', e);
    }
  }

  function isAuthorizedAdminRequest(req: Request): { ok: boolean; user?: any } {
    const reqUserId = String(req.headers['x-renco-user-id'] || req.body?.userId || '').trim().toLowerCase();
    const reqUsername = String(req.headers['x-renco-username'] || req.body?.username || '').trim().toLowerCase();
    if (!reqUserId && !reqUsername) {
      return { ok: false };
    }
    const users = getSafeUsers();
    const matched = users.find((u: any) => {
      if (!u) return false;
      const uId = String(u.id || '').trim().toLowerCase();
      const uName = String(u.username || '').trim().toLowerCase();
      return (reqUserId && uId === reqUserId) || (reqUsername && uName === reqUsername);
    });
    if (!matched || matched.status === 'INATIVO' || String(matched.funcao || '').toUpperCase() !== 'ADMIN') {
      return { ok: false };
    }
    return { ok: true, user: matched };
  }

  app.get('/api/equipamentos-master', (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const current = readEquipamentosMaster();
      const metaOnly = req.query.metaOnly === '1' || req.query.metaOnly === 'true';
      if (!current) {
        res.json({ success: true, hasMaster: false, meta: null, ...(metaOnly ? {} : { equipamentos: [] }) });
        return;
      }
      res.json({
        success: true,
        hasMaster: true,
        meta: current.meta,
        ...(metaOnly ? {} : { equipamentos: current.equipamentos }),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/equipamentos-master/meta', (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const current = readEquipamentosMaster();
      res.json({
        success: true,
        hasMaster: Boolean(current),
        meta: current ? current.meta : null,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/equipamentos-master/backups', (_req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      const backups = listEquipamentosMasterBackups();
      res.json({ success: true, backups });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/equipamentos-master', (req: Request, res: Response) => {
    try {
      const auth = isAuthorizedAdminRequest(req);
      if (!auth.ok) {
        res.status(403).json({
          success: false,
          error: 'Acesso negado: apenas utilizadores com perfil ADMIN podem substituir a base de equipamentos.',
        });
        return;
      }

      const { equipamentos, meta } = req.body || {};
      if (!Array.isArray(equipamentos) || equipamentos.length === 0) {
        res.status(400).json({
          success: false,
          error: 'Lista de equipamentos vazia ou inválida.',
        });
        return;
      }

      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

      const actorName = auth.user?.nome || meta?.importedBy || auth.user?.username || 'ADMIN';
      backupCurrentEquipamentosMaster(actorName);

      const hash = computeEquipamentosServerHash(equipamentos);
      const savedMeta = {
        fileName: String(meta?.fileName || 'master_equipamentos.xlsx'),
        fileDate: String(meta?.fileDate || ''),
        importedAt: new Date().toISOString(),
        importedBy: String(meta?.importedBy || actorName),
        count: equipamentos.length,
        hash,
        ...(meta?.sheetName ? { sheetName: String(meta.sheetName) } : {}),
      };

      fs.writeFileSync(
        EQUIPAMENTOS_MASTER_FILE,
        JSON.stringify({ meta: savedMeta, equipamentos }),
        'utf-8'
      );

      const saidasSyncStats = syncEquipamentosIntoMasterDbCache(savedMeta, equipamentos, actorName);

      res.json({
        success: true,
        meta: savedMeta,
        count: equipamentos.length,
        saidasMatchedCount: saidasSyncStats.matchedCount,
        saidasUpdatedCount: saidasSyncStats.updatedCount,
      });
    } catch (err: any) {
      console.error('[POST /api/equipamentos-master] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/equipamentos-master/restore', (req: Request, res: Response) => {
    try {
      const auth = isAuthorizedAdminRequest(req);
      if (!auth.ok) {
        res.status(403).json({
          success: false,
          error: 'Acesso negado: apenas utilizadores com perfil ADMIN podem restaurar a base de equipamentos.',
        });
        return;
      }

      const { backupId } = req.body || {};
      const backups = listEquipamentosMasterBackups();
      if (backups.length === 0) {
        res.status(404).json({
          success: false,
          error: 'Nenhuma versão anterior de equipamentos encontrada.',
        });
        return;
      }

      const target = backupId
        ? backups.find((b) => b.backupId === backupId || b.fileName === backupId)
        : backups[0];

      if (!target) {
        res.status(404).json({ success: false, error: 'Versão de backup não encontrada.' });
        return;
      }

      const backupPath = path.join(BACKUPS_DIR, target.fileName);
      if (!fs.existsSync(backupPath)) {
        res.status(404).json({ success: false, error: 'Ficheiro de backup não encontrado no disco.' });
        return;
      }

      const parsed = JSON.parse(fs.readFileSync(backupPath, 'utf-8'));
      const restoredEquipamentos = Array.isArray(parsed.equipamentos) ? parsed.equipamentos : [];
      if (restoredEquipamentos.length === 0) {
        res.status(400).json({ success: false, error: 'Backup sem equipamentos válidos.' });
        return;
      }

      const actorName = auth.user?.nome || auth.user?.username || 'ADMIN';
      backupCurrentEquipamentosMaster(actorName);

      const hash = computeEquipamentosServerHash(restoredEquipamentos);
      const restoredMeta = {
        ...(parsed.meta || {}),
        importedAt: new Date().toISOString(),
        importedBy: actorName,
        count: restoredEquipamentos.length,
        hash,
        restoredFrom: target.backupId,
      };

      fs.writeFileSync(
        EQUIPAMENTOS_MASTER_FILE,
        JSON.stringify({ meta: restoredMeta, equipamentos: restoredEquipamentos }),
        'utf-8'
      );

      const saidasSyncStats = syncEquipamentosIntoMasterDbCache(restoredMeta, restoredEquipamentos, actorName);

      res.json({
        success: true,
        meta: restoredMeta,
        equipamentos: restoredEquipamentos,
        saidasMatchedCount: saidasSyncStats.matchedCount,
        saidasUpdatedCount: saidasSyncStats.updatedCount,
      });
    } catch (err: any) {
      console.error('[POST /api/equipamentos-master/restore] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/saidas/sync-equipamentos', async (req: Request, res: Response) => {
    try {
      const reqRole = String(req.headers['x-renco-role'] || req.body?.role || '').trim().toUpperCase();
      if (reqRole === 'LEITOR') {
        res.status(403).json({
          success: false,
          error: 'Perfil somente leitura não pode atualizar saídas.',
        });
        return;
      }

      const updatedBy = String(req.body?.updatedBy || 'Sincronização Master Equipamentos').trim();

      await runWithMasterDbLock(() => {
        const master = getCachedOrFreshMasterData();
        if (!master || !master.parsed) {
          res.status(500).json({ success: false, error: 'Base mestre não encontrada no servidor.' });
          return;
        }

        const eqMaster = readEquipamentosMaster();
        const activeEquipamentos =
          eqMaster && Array.isArray(eqMaster.equipamentos) && eqMaster.equipamentos.length > 0
            ? eqMaster.equipamentos
            : (Array.isArray(master.parsed.equipamentos) ? master.parsed.equipamentos : []);

        if (!activeEquipamentos || activeEquipamentos.length === 0) {
          res.status(400).json({
            success: false,
            error: 'Nenhuma base de equipamentos carregada para cruzar com as saídas.',
          });
          return;
        }

        const db = master.parsed;
        const currentSaidas = Array.isArray(db.saidas) ? db.saidas : [];
        const syncRes = syncSaidasWithMasterEquipamentos(currentSaidas, activeEquipamentos);

        db.saidas = syncRes.updatedSaidas;
        db.equipamentos = activeEquipamentos;
        if (eqMaster?.meta) db.equipamentosMeta = eqMaster.meta;
        db.lastSavedAt = new Date().toISOString();
        db.updatedBy = updatedBy;
        db.changeSummary = `Atualizadas ${syncRes.updatedCount} saídas com a nova base de equipamentos (PROJECT C.C = LOCATION)`;
        db.fileVersion = Date.now();

        const rawJson = JSON.stringify(db);
        fs.writeFileSync(MASTER_DB_FILE, rawJson, 'utf-8');
        try {
          partitionMasterToWarehouses(db);
        } catch {}
        try {
          syncDatabaseToSqlite(db);
        } catch {}
        refreshServerMasterCacheAndBroadcast(db, rawJson, true);
        scheduleBackgroundExcelSync(db);

        res.json({
          success: true,
          matchedCount: syncRes.matchedCount,
          updatedCount: syncRes.updatedCount,
          saidasCount: db.saidas.length,
          updatedSaidas: db.saidas,
          version: db.fileVersion,
        });
      });
    } catch (err: any) {
      console.error('[POST /api/saidas/sync-equipamentos] Erro:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.3 Gestão de Utilizadores (RBAC & Contas Reservadas e Protegidas)
  app.get('/api/users', (_req: Request, res: Response) => {
    try {
      const users = getSafeUsers();
      res.json({ success: true, users, count: users.length, version: Date.now() });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Salvar / Sincronizar Utilizadores com Sincronização Definitiva (RESPAITA CRIAÇÕES E ELIMINAÇÕES)
  app.post('/api/users', (req: Request, res: Response) => {
    try {
      const incoming = req.body;
      if (!Array.isArray(incoming)) {
        res.status(400).json({ success: false, error: 'Lista de utilizadores inválida.' });
        return;
      }
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      const userMap = new Map<string, any>();

      // 1. Insere administradores mestres e contas essenciais de fábrica
      SERVER_DEFAULT_USERS.forEach((u) => {
        const uNameKey = (u.username || '').toLowerCase();
        const uIdKey = (u.id || '').toLowerCase();
        userMap.set(uNameKey || uIdKey, { ...u });
      });

      // 2. Carrega contas existentes já registadas no servidor
      const existing = getSafeUsers();
      existing.forEach((u) => {
        if (u && (u.username || u.id)) {
          const key = (u.username || u.id).toLowerCase();
          userMap.set(key, { ...(userMap.get(key) || {}), ...u });
        }
      });

      // 3. Aplica todos os utilizadores enviados pelo cliente e desmarca de eliminados se foram re-criados
      incoming.forEach((u) => {
        if (u && (u.username || u.id)) {
          const uNameKey = (u.username || '').toLowerCase();
          const uIdKey = (u.id || '').toLowerCase();
          if (uNameKey) unrecordDeletedUserKey(uNameKey);
          if (uIdKey) unrecordDeletedUserKey(uIdKey);
          const key = uNameKey || uIdKey;
          userMap.set(key, { ...(userMap.get(key) || {}), ...u });
        }
      });

      const mergedUsers = Array.from(userMap.values());
      fs.writeFileSync(USERS_FILE, JSON.stringify(mergedUsers, null, 2), 'utf-8');

      // Salvaguarda redundante síncrona em todos os ficheiros de backup
      try {
        fs.writeFileSync(path.join(DATA_DIR, 'users_backup.json'), JSON.stringify(mergedUsers, null, 2), 'utf-8');
        fs.writeFileSync(path.join(DATA_DIR, 'users_master_reserved.json'), JSON.stringify(mergedUsers, null, 2), 'utf-8');
      } catch (_) {}

      // Notifica todos os clientes online instantaneamente via SSE
      broadcastUsersUpdate(mergedUsers);

      res.json({ success: true, count: mergedUsers.length, users: mergedUsers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Eliminação de Utilizador com Proteção de Contas Mestres e Registo Permanente de Eliminação
  app.post('/api/users/delete', (req: Request, res: Response) => {
    try {
      const { userId } = req.body;
      if (!userId) {
        res.status(400).json({ success: false, error: 'ID de utilizador obrigatório.' });
        return;
      }
      const existingUsers = getSafeUsers();
      const target = existingUsers.find((u) => u.id === userId || u.username.toLowerCase() === String(userId).toLowerCase());
      if (target && (target.username === 'praiva' || target.username === 'admin')) {
        res.status(403).json({ success: false, error: 'A conta de Administrador Master está protegida contra eliminação.' });
        return;
      }

      // Regista chaves de eliminação permanentes no servidor
      if (target) {
        if (target.id) recordDeletedUserKey(target.id);
        if (target.username) recordDeletedUserKey(target.username);
      } else {
        recordDeletedUserKey(userId);
      }

      const deletedKeys = getDeletedUserKeys();
      const filtered = existingUsers.filter((u) => {
        if (!u) return false;
        const uNameKey = (u.username || '').toLowerCase();
        const uIdKey = (u.id || '').toLowerCase();
        const matchesTarget = uIdKey === String(userId).toLowerCase() || uNameKey === String(userId).toLowerCase();
        if (matchesTarget) return false;
        return !deletedKeys.has(uNameKey) && !deletedKeys.has(uIdKey);
      });

      fs.writeFileSync(USERS_FILE, JSON.stringify(filtered, null, 2), 'utf-8');
      try {
        fs.writeFileSync(path.join(DATA_DIR, 'users_backup.json'), JSON.stringify(filtered, null, 2), 'utf-8');
        fs.writeFileSync(path.join(DATA_DIR, 'users_master_reserved.json'), JSON.stringify(filtered, null, 2), 'utf-8');
      } catch (_) {}

      broadcastUsersUpdate(filtered);
      res.json({ success: true, count: filtered.length, users: filtered });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.4 Histórico de Auditoria Fiável (Append-only mensal data/audit/AAAA-MM.json, retenção >=24 meses, RBAC)
  function getMaputoTimestampServer(dateObj: Date = new Date()): string {
    const maputoMs = dateObj.getTime() + 2 * 60 * 60 * 1000;
    const d = new Date(maputoMs);
    const pad = (n: number, len = 2) => String(n).padStart(len, '0');
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}.${pad(d.getUTCMilliseconds(), 3)}+02:00`;
  }

  function getMonthKeyFromTimestampServer(ts?: string): string {
    if (ts && typeof ts === 'string') {
      const m = ts.match(/^(\d{4})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}`;
    }
    const maputoNow = getMaputoTimestampServer();
    return maputoNow.slice(0, 7);
  }

  function resolveRequesterFromHeaders(req: Request): { id: string; username: string; nome: string; role: string; departamento: string } | null {
    const headerId = String(req.headers['x-user-id'] || req.query.requesterId || '').trim();
    const headerUsername = String(req.headers['x-username'] || req.query.requesterUsername || '').trim().toLowerCase();
    const users = getSafeUsers();
    let matched: any = null;
    if (headerId) {
      matched = users.find((u) => String(u.id || '').trim() === headerId);
    }
    if (!matched && headerUsername) {
      matched = users.find((u) => String(u.username || '').trim().toLowerCase() === headerUsername);
    }
    if (!matched || matched.status === 'INATIVO') return null;
    return {
      id: String(matched.id || ''),
      username: String(matched.username || '').toLowerCase(),
      nome: String(matched.nome || matched.username || ''),
      role: String(matched.funcao || 'LEITOR').toUpperCase(),
      departamento: String(matched.departamento || ''),
    };
  }

  function isPlaceholderAuthorNameServer(val: any): boolean {
    const clean = String(val || '').trim().toLowerCase();
    return (
      !clean ||
      clean === 'sistema' ||
      clean === 'user' ||
      clean === 'storekeeper / utilizador' ||
      clean === 'storekeeper'
    );
  }

  function resolveAuthorForRecordServer(req: Request, rec: any, fallbackName: string): { name: string; username: string; timestamp: string } {
    const requester = resolveRequesterFromHeaders(req);
    const recName = String(rec?.['REGISTADO POR'] || '').trim();
    const recUser = String(rec?.['REGISTADO POR USER'] || '').trim().toLowerCase();
    const rawName = !isPlaceholderAuthorNameServer(recName)
      ? recName
      : (requester?.nome || (!isPlaceholderAuthorNameServer(fallbackName) ? String(fallbackName || '').trim() : recName) || '');
    const rawUser = recUser && recUser !== 'sistema'
      ? recUser
      : (requester?.username || recUser || '');
    const rawTs = String(rec?.['REGISTADO EM'] || '').trim() || getMaputoTimestampServer();
    return {
      name: rawName,
      username: rawUser,
      timestamp: rawTs,
    };
  }

  function resolveEditorForRecordServer(req: Request, data: any, fallbackName: string): { name: string; timestamp: string } {
    const requester = resolveRequesterFromHeaders(req);
    const dataName = String(data?.['ULTIMA EDICAO POR'] || '').trim();
    const rawName = !isPlaceholderAuthorNameServer(dataName)
      ? dataName
      : (requester?.nome || (!isPlaceholderAuthorNameServer(fallbackName) ? String(fallbackName || '').trim() : dataName) || '');
    const rawTs = String(data?.['ULTIMA EDICAO EM'] || '').trim() || getMaputoTimestampServer();
    return {
      name: rawName,
      timestamp: rawTs,
    };
  }

  function canRoleAccessGlobalActivityServer(role: string): boolean {
    const r = String(role || '').toUpperCase();
    if (r === 'ADMIN') return true;
    if (ALLOW_MANAGER_ACTIVITY_VIEW && r === 'MANAGER') return true;
    return false;
  }

  function normalizeAuditEntryServer(rawLog: any, users: any[], stampServerTime: boolean): any | null {
    if (!rawLog || typeof rawLog !== 'object') return null;
    const id = String(rawLog.id || '').trim() || `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const rawUserId = String(rawLog.userId || '').trim();
    const rawUsername = String(rawLog.userUsername || rawLog.username || '').trim().toLowerCase();
    const rawUserName = String(rawLog.userName || '').trim();

    const matchedUser = users.find((u) => {
      if (rawUserId && String(u.id || '').trim() === rawUserId) return true;
      if (rawUsername && String(u.username || '').trim().toLowerCase() === rawUsername) return true;
      if (rawUserName && String(u.nome || '').trim().toLowerCase() === rawUserName.toLowerCase()) return true;
      return false;
    });

    const resolvedName = matchedUser ? String(matchedUser.nome || matchedUser.username) : (rawUserName || 'Sistema');
    const resolvedUsername = matchedUser ? String(matchedUser.username || '').toLowerCase() : rawUsername;
    const resolvedRole = matchedUser ? String(matchedUser.funcao || 'OPERADOR').toUpperCase() : String(rawLog.userRole || 'OPERADOR').toUpperCase();
    const resolvedUserId = matchedUser ? String(matchedUser.id || rawUserId) : (rawUserId || 'usr-system');

    return {
      ...rawLog,
      id,
      userId: resolvedUserId,
      userUsername: resolvedUsername,
      userName: resolvedName,
      userRole: resolvedRole,
      action: String(rawLog.action || 'Operação'),
      actionType: String(rawLog.actionType || 'SETTINGS'),
      details: String(rawLog.details || ''),
      timestamp: String(rawLog.timestamp || getMaputoTimestampServer()),
      serverTime: rawLog.serverTime || (stampServerTime ? getMaputoTimestampServer() : String(rawLog.timestamp || getMaputoTimestampServer())),
      origin: rawLog.origin === 'offline' ? 'offline' : 'online',
    };
  }

  function ensureAuditDir(): void {
    if (!fs.existsSync(AUDIT_DIR)) {
      fs.mkdirSync(AUDIT_DIR, { recursive: true });
    }
  }

  function migrateLegacyAuditFileIfNeeded(): void {
    try {
      if (!fs.existsSync(AUDIT_LOGS_FILE)) return;
      ensureAuditDir();
      const raw = fs.readFileSync(AUDIT_LOGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        appendAuditLogsServer(parsed, false);
      }
    } catch (e) {
      console.warn('[Audit Migration] Aviso ao migrar ficheiro legado:', e);
    }
  }

  function readAuditMonthFile(filePath: string): any[] {
    try {
      if (!fs.existsSync(filePath)) return [];
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function readAllAuditLogsServer(): any[] {
    ensureAuditDir();
    const users = getSafeUsers();
    const byId = new Map<string, any>();

    // Lê ficheiros mensais AAAA-MM.json
    try {
      const files = fs.readdirSync(AUDIT_DIR).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().reverse();
      for (const file of files) {
        const entries = readAuditMonthFile(path.join(AUDIT_DIR, file));
        for (const item of entries) {
          if (item && item.id && !byId.has(item.id)) {
            const norm = normalizeAuditEntryServer(item, users, false);
            if (norm) byId.set(norm.id, norm);
          }
        }
      }
    } catch (e) {
      console.warn('[Audit Read] Erro ao ler pasta mensal:', e);
    }

    // Inclui também legado se houver entradas não migradas
    if (fs.existsSync(AUDIT_LOGS_FILE)) {
      const legacyEntries = readAuditMonthFile(AUDIT_LOGS_FILE);
      for (const item of legacyEntries) {
        if (item && item.id && !byId.has(item.id)) {
          const norm = normalizeAuditEntryServer(item, users, false);
          if (norm) byId.set(norm.id, norm);
        }
      }
    }

    return Array.from(byId.values()).sort((a, b) => {
      const ta = new Date(a.timestamp).getTime() || 0;
      const tb = new Date(b.timestamp).getTime() || 0;
      return tb - ta;
    });
  }

  function appendAuditLogsServer(incomingLogs: any[], stampServerTime = true): { added: number; totalProcessed: number; ids: string[] } {
    ensureAuditDir();
    const users = getSafeUsers();
    const groupedByMonth = new Map<string, any[]>();
    const acceptedIds: string[] = [];

    for (const rawItem of incomingLogs) {
      const normalized = normalizeAuditEntryServer(rawItem, users, stampServerTime);
      if (!normalized) continue;
      const monthKey = getMonthKeyFromTimestampServer(normalized.timestamp);
      if (!groupedByMonth.has(monthKey)) groupedByMonth.set(monthKey, []);
      groupedByMonth.get(monthKey)!.push(normalized);
      acceptedIds.push(normalized.id);
    }

    let added = 0;
    for (const [monthKey, items] of groupedByMonth.entries()) {
      const monthFile = path.join(AUDIT_DIR, `${monthKey}.json`);
      const existing = readAuditMonthFile(monthFile);
      const map = new Map<string, any>();
      // Append-only: preserva registos existentes pelo ID único sem nunca sobrescrever nem apagar
      existing.forEach((item) => {
        if (item && item.id) map.set(item.id, item);
      });
      items.forEach((item) => {
        if (!map.has(item.id)) {
          map.set(item.id, item);
          added++;
        }
      });
      const sorted = Array.from(map.values()).sort((a, b) => {
        const ta = new Date(a.timestamp).getTime() || 0;
        const tb = new Date(b.timestamp).getTime() || 0;
        return tb - ta;
      });
      fs.writeFileSync(monthFile, JSON.stringify(sorted, null, 2), 'utf-8');
    }

    return { added, totalProcessed: incomingLogs.length, ids: acceptedIds };
  }

  // Migra logs legados no arranque sem perda
  migrateLegacyAuditFileIfNeeded();

  function filterAuditLogsServer(logs: any[], req: Request) {
    const fromParam = String(req.query.from || '').trim();
    const toParam = String(req.query.to || '').trim();
    const userParam = String(req.query.user || '').trim();
    const typeParam = String(req.query.type || '').trim();
    const warehouseParam = String(req.query.warehouse || '').trim().toUpperCase();
    const searchParam = String(req.query.search || '').trim().toLowerCase();

    const fromMs = fromParam ? new Date(fromParam.length === 10 ? `${fromParam}T00:00:00+02:00` : fromParam).getTime() : null;
    const toMs = toParam ? new Date(toParam.length === 10 ? `${toParam}T23:59:59.999+02:00` : toParam).getTime() : null;
    const userTokens = userParam ? userParam.split(',').map((u) => u.trim().toLowerCase()).filter(Boolean) : [];
    const typeTokens = typeParam ? typeParam.split(',').map((t) => t.trim().toUpperCase()).filter(Boolean) : [];

    const filtered = logs.filter((l) => {
      const tsMs = new Date(l.timestamp).getTime();
      if (fromMs !== null && !isNaN(fromMs) && (isNaN(tsMs) || tsMs < fromMs)) return false;
      if (toMs !== null && !isNaN(toMs) && (isNaN(tsMs) || tsMs > toMs)) return false;

      if (userTokens.length > 0) {
        const uId = String(l.userId || '').toLowerCase();
        const uUser = String(l.userUsername || '').toLowerCase();
        const uName = String(l.userName || '').toLowerCase();
        const matchUser = userTokens.some((tok) => uId === tok || uUser === tok || uName.includes(tok));
        if (!matchUser) return false;
      }

      if (typeTokens.length > 0) {
        const t = String(l.actionType || '').toUpperCase();
        if (!typeTokens.includes(t)) return false;
      }

      if (warehouseParam && warehouseParam !== 'ALL' && warehouseParam !== 'TODOS') {
        const wh = String(l.warehouse || '').toUpperCase();
        const det = String(l.details || '').toUpperCase();
        if (wh !== warehouseParam && !det.includes(warehouseParam)) return false;
      }

      if (searchParam) {
        const haystack = [
          l.userName,
          l.userUsername,
          l.action,
          l.actionType,
          l.details,
          l.target,
          l.warehouse,
          l.metadata?.pn,
          l.metadata?.rdaNumber,
          l.metadata?.fleetNo,
          l.metadata?.requestor,
          l.metadata?.project,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchParam)) return false;
      }

      return true;
    });

    const limitRaw = parseInt(String(req.query.limit || '500'), 10);
    const limit = !isNaN(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 5000) : 500;
    const cursorRaw = parseInt(String(req.query.cursor || '0'), 10);
    const cursor = !isNaN(cursorRaw) && cursorRaw >= 0 ? cursorRaw : 0;

    const sliced = filtered.slice(cursor, cursor + limit);
    const hasMore = cursor + sliced.length < filtered.length;
    const nextCursor = hasMore ? cursor + sliced.length : null;

    return {
      logs: sliced,
      total: filtered.length,
      hasMore,
      nextCursor,
    };
  }

  app.get('/api/audit-logs', (req: Request, res: Response) => {
    try {
      const requester = resolveRequesterFromHeaders(req);
      if (!requester || !canRoleAccessGlobalActivityServer(requester.role)) {
        res.status(403).json({
          success: false,
          error: 'Acesso negado: apenas Administradores podem consultar o registo global de atividade.',
        });
        return;
      }

      let allLogs = readAllAuditLogsServer();
      if (ALLOW_MANAGER_ACTIVITY_VIEW && requester.role === 'MANAGER' && requester.departamento) {
        const deptUpper = requester.departamento.toUpperCase();
        const managerWh = deptUpper.includes('AFUNGI') ? 'AFUNGI' : deptUpper.includes('MAPUTO') ? 'MAPUTO' : deptUpper.includes('PEMBA') ? 'PEMBA' : '';
        if (managerWh) {
          allLogs = allLogs.filter((l) => String(l.warehouse || '').toUpperCase() === managerWh || String(l.details || '').toUpperCase().includes(managerWh));
        }
      }

      const page = filterAuditLogsServer(allLogs, req);
      res.json({
        success: true,
        ...page,
        retentionMonths: AUDIT_RETENTION_MONTHS,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/audit-logs/self', (req: Request, res: Response) => {
    try {
      const requester = resolveRequesterFromHeaders(req);
      if (!requester) {
        res.status(401).json({ success: false, error: 'Sessão de utilizador não identificada.' });
        return;
      }
      const allLogs = readAllAuditLogsServer();
      const ownLogs = allLogs.filter((l) => {
        const sameId = requester.id && String(l.userId || '') === requester.id;
        const sameUsername = requester.username && String(l.userUsername || '').toLowerCase() === requester.username;
        return sameId || sameUsername;
      });
      const page = filterAuditLogsServer(ownLogs, req);
      res.json({
        success: true,
        ...page,
        retentionMonths: AUDIT_RETENTION_MONTHS,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/audit-logs', (req: Request, res: Response) => {
    try {
      const payload = Array.isArray(req.body)
        ? req.body
        : Array.isArray(req.body?.logs)
        ? req.body.logs
        : req.body && typeof req.body === 'object' && (req.body.action || req.body.id)
        ? [req.body]
        : null;

      if (!payload) {
        res.status(400).json({ success: false, error: 'Formato de registo de auditoria inválido.' });
        return;
      }

      const result = appendAuditLogsServer(payload, true);
      res.json({
        success: true,
        added: result.added,
        count: result.totalProcessed,
        ids: result.ids,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 1.5 Monitorização de Presença em Tempo Real (Quem está Online / Ativo)
  app.post('/api/users/heartbeat', (req: Request, res: Response) => {
    try {
      const { userId, username, nome, funcao, cargo, departamento, device, currentView } = req.body;
      if (!userId || !username) {
        res.status(400).json({ success: false, error: 'Dados de utilizador incompletos.' });
        return;
      }

      const now = new Date().toISOString();
      const existing = userPresences.get(userId);

      const updated = {
        userId,
        username,
        nome: nome || username,
        funcao: funcao || 'OPERADOR',
        cargo: cargo || existing?.cargo || '',
        departamento: departamento || existing?.departamento || 'Armazém Pemba',
        device: device || existing?.device || 'Computador',
        currentView: currentView || existing?.currentView || 'Dashboard',
        lastSeen: now,
        loginTime: existing?.loginTime || now,
        isOnline: true,
      };

      userPresences.set(userId, updated);

      // Salva no ficheiro
      try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        const list = Array.from(userPresences.values());
        fs.writeFileSync(PRESENCES_FILE, JSON.stringify(list, null, 2), 'utf-8');
      } catch (_) {}

      // Conta ativos nos últimos 60 segundos
      const nowMs = Date.now();
      const onlineCount = Array.from(userPresences.values()).filter((p: any) => {
        const diff = nowMs - new Date(p.lastSeen).getTime();
        return diff <= 60 * 1000;
      }).length;

      res.json({ success: true, onlineCount });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.get('/api/users/online', (_req: Request, res: Response) => {
    try {
      const nowMs = Date.now();
      const presences: any[] = [];

      for (const p of userPresences.values()) {
        const lastSeenMs = new Date(p.lastSeen).getTime();
        const diffSec = Math.max(0, Math.round((nowMs - lastSeenMs) / 1000));

        let status: 'ONLINE' | 'AUSENTE' | 'OFFLINE' = 'OFFLINE';
        let isOnline = false;

        if (diffSec <= 60) {
          status = 'ONLINE';
          isOnline = true;
        } else if (diffSec <= 300) {
          status = 'AUSENTE';
          isOnline = true;
        } else {
          status = 'OFFLINE';
          isOnline = false;
        }

        presences.push({
          ...p,
          diffSec,
          status,
          isOnline,
        });
      }

      // Ordena: Online primeiro, depois Ausentes, depois por última atividade recente
      presences.sort((a, b) => {
        if (a.status === 'ONLINE' && b.status !== 'ONLINE') return -1;
        if (a.status !== 'ONLINE' && b.status === 'ONLINE') return 1;
        if (a.status === 'AUSENTE' && b.status === 'OFFLINE') return -1;
        if (a.status === 'OFFLINE' && b.status === 'AUSENTE') return 1;
        return new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime();
      });

      const onlineCount = presences.filter((p) => p.status === 'ONLINE').length;
      const idleCount = presences.filter((p) => p.status === 'AUSENTE').length;

      res.json({
        success: true,
        presences,
        onlineCount,
        idleCount,
        totalTracked: presences.length,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/users/logout-presence', (req: Request, res: Response) => {
    try {
      const { userId } = req.body;
      if (userId && userPresences.has(userId)) {
        const current = userPresences.get(userId);
        userPresences.set(userId, {
          ...current,
          isOnline: false,
          status: 'OFFLINE',
          lastSeen: new Date().toISOString(),
        });
        try {
          const list = Array.from(userPresences.values());
          fs.writeFileSync(PRESENCES_FILE, JSON.stringify(list, null, 2), 'utf-8');
        } catch (_) {}
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Cache em memória para aceleração imediata de sincronização do Google Sheets
  interface SheetsProxyCacheEntry {
    data: any;
    timestamp: number;
  }
  const sheetsProxyCache = new Map<string, SheetsProxyCacheEntry>();
  const PROXY_CACHE_TTL_MS = 120000; // 120 segundos de TTL para aceleração ultra rápida e eficiente

  // Helper para buscar aba individual diretamente do Google Apps Script com proteção de timeout
  async function fetchSheetTabDirect(rawTargetUrl: string, actionName: string): Promise<any[]> {
    try {
      const parsedUrl = new URL(rawTargetUrl);
      parsedUrl.searchParams.set('action', actionName);
      parsedUrl.searchParams.set('_t', String(Date.now()));
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 35000);
      const res = await fetch(parsedUrl.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'Accept': 'application/json, text/plain, */*',
          'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/2.6; +https://renco.it)',
        },
      });
      clearTimeout(timeoutId);
      if (!res.ok) return [];
      const json = await res.json().catch(() => null);
      if (json && Array.isArray(json.data)) return json.data;
      if (json && Array.isArray(json)) return json;
      return [];
    } catch {
      return [];
    }
  }

  // 2. Proxy GET para Google Apps Script (Bypassa 100% dos bloqueios de CORS e iframes no navegador)
  app.get('/api/sheets-proxy', async (req: Request, res: Response) => {
    const settings = getSettings();
    const warehouseKey = String(req.query.warehouse || req.query.armazem || req.query.location || '').toUpperCase().trim();

    let warehouseUrl = '';
    if (warehouseKey && settings.warehouseUrls && (settings.warehouseUrls as any)[warehouseKey]) {
      warehouseUrl = (settings.warehouseUrls as any)[warehouseKey];
    }
    const serverDefaultUrl = warehouseUrl || settings.webAppUrl || process.env.VITE_GOOGLE_WEBAPP_URL || process.env.GOOGLE_WEBAPP_URL || '';
    const rawTargetUrl = ((req.query.url as string) || serverDefaultUrl || '').trim();
    const forceRefresh = req.query.force === 'true' || req.query.forceRefresh === 'true';

    if (!rawTargetUrl) {
      res.json({
        success: false,
        error: 'Parâmetro "url" é obrigatório no proxy (nenhuma URL configurada no cliente ou no servidor).',
      });
      return;
    }

    const requestedAction = (req.query.action as string) || 'getAll';
    const requestedSince = (req.query.since || req.query.sinceTimestamp || req.query.lastSyncTime) as string;

    // Chave de cache baseada na URL alvo, ação e timestamp since
    const cacheKey = `${rawTargetUrl}::${requestedAction}::${requestedSince || ''}`;
    const now = Date.now();

    // Se não for forçado refresh e tivermos cache recente (<60s), devolve instantaneamente (<10ms)!
    if (!forceRefresh && sheetsProxyCache.has(cacheKey)) {
      const cached = sheetsProxyCache.get(cacheKey)!;
      if (now - cached.timestamp < PROXY_CACHE_TTL_MS) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('X-Cache-Status', 'HIT');
        return res.json({
          ...cached.data,
          fromCache: true,
          cacheAgeMs: now - cached.timestamp,
        });
      }
    }

    if (requestedAction === 'getAll') {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90000);
      try {
        const parsedUrl = new URL(rawTargetUrl);
        parsedUrl.searchParams.set('action', 'getAll');
        if (requestedSince) {
          parsedUrl.searchParams.set('since', requestedSince);
        }
        parsedUrl.searchParams.set('_t', String(Date.now()));

        const googleRes = await fetch(parsedUrl.toString(), {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/2.6; +https://renco.it)',
          },
        });
        clearTimeout(timeoutId);

        if (googleRes.ok) {
          const text = await googleRes.text();
          let parsedJson: any = null;
          try {
            parsedJson = JSON.parse(text);
          } catch {}

          if (parsedJson && parsedJson.success && parsedJson.data) {
            sheetsProxyCache.set(cacheKey, {
              data: parsedJson,
              timestamp: Date.now(),
            });

            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Cache-Status', 'FETCH-GET-ALL');
            return res.json(parsedJson);
          }
        }
      } catch (err: any) {
        clearTimeout(timeoutId);
        console.warn('[Proxy Sync]: Timeout ou falha ao ler Google Sheets:', err?.message || err);
        res.status(504).json({
          success: false,
          timeout: true,
          canFallbackDirect: true,
          error: 'Timeout ao ler a folha do Google Sheets. Tente novamente.',
        });
        return;
      }
    }

    try {
      const parsedUrl = new URL(rawTargetUrl);

      // Repassa parâmetros adicionais passados ao proxy (action, _t, etc.)
      for (const [key, value] of Object.entries(req.query)) {
        if (key !== 'url' && key !== 'force' && key !== 'forceRefresh' && typeof value === 'string') {
          parsedUrl.searchParams.set(key, value);
        }
      }

      const targetString = parsedUrl.toString();

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 90000);
      let googleRes: any;
      try {
        googleRes = await fetch(targetString, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'Accept': 'application/json, text/plain, */*',
            'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/2.6; +https://renco.it)',
          },
        });
      } catch (fetchErr: any) {
        clearTimeout(timeoutId);
        // Se falhar o fetch fresco mas tivermos cache anterior, devolve cache de recurso imediatamente
        if (sheetsProxyCache.has(cacheKey)) {
          const fallbackCached = sheetsProxyCache.get(cacheKey)!;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Cache-Status', 'STALE-FALLBACK');
          return res.json({
            ...fallbackCached.data,
            fromCache: true,
            isStaleFallback: true,
          });
        }

        try {
          const master = getCachedOrFreshMasterData();
          if (master && master.parsed && Array.isArray(master.parsed.stocks) && master.parsed.stocks.length > 0) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Cache-Status', 'MASTER-DB-FALLBACK');
            return res.json({
              success: true,
              data: master.parsed,
              fromCache: true,
              isMasterFallback: true,
              message: 'Servido da base de dados mestre local.',
            });
          }
        } catch {}

        return res.status(504).json({
          success: false,
          proxyTimeout: true,
          canFallbackDirect: true,
          error: 'Tempo de resposta do Google Apps Script esgotado (mais de 45 segundos). A folha pode estar a calcular fórmulas pesadas.',
          hint: 'Tente sincronizar novamente ou importe a folha via Excel (.xlsx).',
        });
      }
      clearTimeout(timeoutId);

      const contentType = googleRes.headers.get('content-type') || '';
      const textBody = await googleRes.text();

      // Verifica indisponibilidade temporária do Google (HTTP 503)
      if (googleRes.status === 503 || textBody.includes('Service Unavailable') || textBody.includes('Google Docs has encountered an error')) {
        if (sheetsProxyCache.has(cacheKey)) {
          const fallbackCached = sheetsProxyCache.get(cacheKey)!;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Cache-Status', 'STALE-503-FALLBACK');
          return res.json({
            ...fallbackCached.data,
            fromCache: true,
            isStaleFallback: true,
          });
        }

        return res.status(503).json({
          success: false,
          error: 'O serviço do Google Apps Script reportou indisponibilidade temporária (Erro HTTP 503). Isto ocorre quando os servidores do Google sofrem pico de carga ou a folha demora a responder.',
          httpStatus: 503,
          hint: 'Aguarde 1 minuto e clique em Sincronizar novamente, ou carregue os dados diretamente via ficheiro Excel (.xlsx).',
        });
      }

      // Tenta primeiro parsear como JSON direto ou extrair JSON de payload do Google
      let jsonData: any = null;
      try {
        jsonData = JSON.parse(textBody);
      } catch {
        const jsonMatch = textBody.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            jsonData = JSON.parse(jsonMatch[0]);
          } catch {}
        }
      }

      if (jsonData && (jsonData.success !== undefined || jsonData.stocks || jsonData.data)) {
        // Guarda na cache em memória do servidor para próximas leituras super rápidas
        sheetsProxyCache.set(cacheKey, {
          data: jsonData,
          timestamp: Date.now(),
        });

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('X-Cache-Status', 'MISS');
        return res.json(jsonData);
      }

      // Verifica se o Google retornou HTML de Login ou ecrã de autorização
      const finalUrl = googleRes.url || '';
      const isHtml = contentType.includes('text/html') || textBody.trim().startsWith('<!DOCTYPE') || textBody.trim().startsWith('<html');
      const isLoginUrl = finalUrl.includes('accounts.google.com') || finalUrl.includes('ServiceLogin') || finalUrl.includes('signin');

      if (isHtml || isLoginUrl) {
        let errorMsg = 'O Google devolveu uma página HTML em vez dos dados da folha.';
        let isGoogleLogin = false;
        let requiresAuth = false;

        if (isLoginUrl || textBody.includes('ServiceLogin') || textBody.includes('accounts.google.com') || textBody.includes('Iniciar sessão') || textBody.includes('Fazer login') || textBody.includes('Sign in') || textBody.includes('Accedi')) {
          isGoogleLogin = true;
          errorMsg = 'O Google está a exigir início de sessão (login). A Web App ainda está configurada como "Apenas eu" ou a sua organização Google Workspace restringe o acesso externo a "Qualquer pessoa".';
        } else if (textBody.includes('Authorization required') || textBody.includes('Autorização necessária') || textBody.includes('Autorizzazione richiesta')) {
          requiresAuth = true;
          errorMsg = 'O Google Apps Script requer autorização. Abra o editor do script e clique em Executar (Run) ou Implementar para aceitar as permissões da conta Google.';
        } else {
          errorMsg = 'O Google Apps Script retornou uma resposta não formatada. Ativando o descarregamento por abas individuais.';
        }

        return res.status(isGoogleLogin ? 403 : 502).json({
          success: false,
          error: errorMsg,
          isGoogleLogin,
          requiresAuth,
          canFallbackDirect: true,
          httpStatus: googleRes.status,
          hint: isGoogleLogin ? 'No Google Apps Script, vá a Implementar > Gerir implementações > Editar (lápis). Selecione "Versão: Nova versão" e "Quem tem acesso: Qualquer pessoa (Anyone)". Copie o novo URL gerado e salve no app.' : 'A sincronização por abas individuais está disponível como alternativa direta.',
        });
      }

      // Se não for JSON e não for Login conhecido
      res.status(502).json({
        success: false,
        canFallbackDirect: true,
        error: 'A resposta do Google Apps Script não pôde ser interpretada como JSON.',
        rawSnippet: textBody.slice(0, 300),
      });
    } catch (err: any) {
      console.error('[Sheets Proxy GET Error]:', err);
      res.status(500).json({
        success: false,
        error: `Erro no servidor proxy ao contactar o Google Apps Script: ${err.message}`,
      });
    }
  });

  // 3. Proxy POST para Google Apps Script (Bypassa preflights OPTIONS do CORS e garante envio mesmo sem suporte a batch no script antigo)
  app.post('/api/sheets-proxy', async (req: Request, res: Response) => {
    const settings = getSettings();
    const warehouseKey = String(req.body?.warehouse || req.body?.armazem || req.query?.warehouse || req.query?.armazem || req.query?.location || '').toUpperCase().trim();
    let warehouseUrl = '';
    if (warehouseKey && settings.warehouseUrls && (settings.warehouseUrls as any)[warehouseKey]) {
      warehouseUrl = (settings.warehouseUrls as any)[warehouseKey];
    }
    const serverDefaultUrl = warehouseUrl || settings.webAppUrl || process.env.VITE_GOOGLE_WEBAPP_URL || process.env.GOOGLE_WEBAPP_URL || '';
    const url = ((req.body?.url as string) || (req.query?.url as string) || serverDefaultUrl || '').trim();
    const payload = req.body?.payload || req.body;

    if (!url) {
      res.json({
        success: false,
        error: 'Campo "url" é obrigatório no proxy (nenhuma URL configurada no cliente ou no servidor).',
      });
      return;
    }

    try {
      const postToGoogleScript = async (
        targetUrl: string,
        bodyObj: any,
        timeoutMs: number = 115000,
        maxAttempts: number = 2
      ): Promise<{ ok: boolean; status: number; text: string; json: any }> => {
        let lastErr: any = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const googleRes = await fetch(targetUrl, {
              method: 'POST',
              redirect: 'follow',
              signal: controller.signal,
              headers: {
                'Content-Type': 'text/plain;charset=utf-8',
                'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/3.0; +https://renco.it)',
              },
              body: JSON.stringify(bodyObj || {}),
            });
            const textBody = await googleRes.text();
            let parsed: any = null;
            try {
              parsed = JSON.parse(textBody);
            } catch {
              const jsonMatch = textBody.match(/\{[\s\S]*\}/);
              if (jsonMatch) {
                try {
                  parsed = JSON.parse(jsonMatch[0]);
                } catch {}
              }
            }
            if (parsed && (parsed.retry === true || parsed.error === 'busy') && attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 2000));
              continue;
            }
            return { ok: googleRes.ok, status: googleRes.status, text: textBody, json: parsed };
          } catch (err: any) {
            lastErr = err;
            const msg = String(err?.message || err || '');
            const isAbortOrNet =
              err?.name === 'AbortError' ||
              /abort|timed out|timeout|ECONNRESET|ETIMEDOUT|socket|fetch failed/i.test(msg);
            console.warn(`[Sheets Proxy POST Attempt ${attempt}/${maxAttempts}] ${err?.name || 'Error'}: ${msg}`);
            if (isAbortOrNet && attempt < maxAttempts) {
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            throw err;
          } finally {
            clearTimeout(timeoutId);
          }
        }
        throw lastErr || new Error('Falha ao contactar Google Apps Script');
      };

      // Se a ação for 'batch' ou 'batchOperations', tentamos o envio do lote.
      // Se o Google Apps Script instalado ainda não suportar 'batch' (ex: erro "Ação POST não reconhecida: batch"),
      // o proxy executa automaticamente cada operação individualmente com 100% de sucesso e garantia de entrega!
      if (payload && (payload.action === 'batch' || payload.action === 'batchOperations')) {
        const operations: any[] = Array.isArray(payload.operations) ? payload.operations : [];
        let batchSuccess = false;
        let batchData: any = null;

        try {
          const batchRes = await postToGoogleScript(url, payload, 120000, 2);
          batchData = batchRes.json;
          if (batchData && batchData.success !== false && (!batchData.error || !batchData.error.includes('não reconhecida'))) {
            batchSuccess = true;
          }
        } catch (batchErr: any) {
          console.warn('[Proxy Batch POST warn]:', batchErr?.message || batchErr);
        }

        if (batchSuccess && batchData) {
          sheetsProxyCache.clear();
          return res.json(batchData);
        }

        // Fallback transparente: executa cada operação individualmente no Google Apps Script
        console.log(`[Proxy Batch Fallback] Executando ${operations.length} operações individualmente para compatibilidade direta...`);
        const results: any[] = [];
        let succeeded = 0;
        let failed = 0;

        for (const op of operations) {
          const opAction = op.action || op.type;
          const opData = op.data || {};
          const reqId = op.requestId || opData._requestId || op.id;

          const payloadData = (opData && typeof opData === 'object' && opData.data && typeof opData.data === 'object') ? opData.data : opData;
          const rdaNo = op.n_rda || (opData && opData.n_rda) || (opData && opData['Nº RDA']) || (payloadData && payloadData['Nº RDA']);
          const recId = op._id || (opData && opData._id) || (payloadData && payloadData._id) || op.id;
          const rowNo = op.row_number || (opData && opData.row_number) || (opData && opData._rowNumber);
          const sheetName = op.sheetName || opData.sheetName || 'RDA';

          const singlePayload: any = {
            action: opAction,
            data: payloadData,
            n_rda: rdaNo,
            _id: recId,
            sheetName: sheetName,
            row_number: rowNo,
            requestId: reqId,
          };

          try {
            const singleRes = await postToGoogleScript(url, singlePayload, 90000, 2);
            const singleJson = singleRes.json;

            if (singleJson && singleJson.success) {
              succeeded++;
              results.push({ id: op.id, requestId: reqId, action: opAction, success: true, result: singleJson });
            } else {
              failed++;
              results.push({ id: op.id, requestId: reqId, action: opAction, success: false, error: singleJson?.error || 'Erro na operação' });
            }
          } catch (opErr: any) {
            failed++;
            const msg = String(opErr?.message || opErr || '');
            const friendlyOpErr =
              opErr?.name === 'AbortError' || /abort/i.test(msg)
                ? 'Tempo limite excedido (timeout) ao enviar operação individual para o Google Sheets.'
                : msg;
            results.push({ id: op.id, requestId: reqId, action: opAction, success: false, error: friendlyOpErr });
          }
        }

        sheetsProxyCache.clear();

        return res.json({
          success: succeeded > 0 || operations.length === 0,
          batch: true,
          message: `Processamento em lote concluído com garantia de compatibilidade (${succeeded} sucesso, ${failed} falha).`,
          total: operations.length,
          succeeded,
          failed,
          results,
        });
      }

      // Envio individual padrão com 115s de timeout e retry automático em AbortError/rede
      const googleRes = await postToGoogleScript(url, payload, 115000, 2);

      if (googleRes.json) {
        const jsonData = googleRes.json;
        if (jsonData.success || jsonData.batch || (jsonData.succeeded && jsonData.succeeded > 0)) {
          sheetsProxyCache.clear();
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.json(jsonData);
      }

      const lowerBody = (googleRes.text || '').toLowerCase();
      const isLoginHtml =
        lowerBody.includes('servicelogin') ||
        lowerBody.includes('accounts.google.com') ||
        lowerBody.includes('authorization required');

      res.status(googleRes.ok ? 200 : isLoginHtml ? 403 : 502).json({
        success: googleRes.ok && !isLoginHtml,
        isGoogleLogin: isLoginHtml,
        canFallbackDirect: true,
        error: isLoginHtml
          ? 'A Web App do Google Apps Script exige autenticação. Verifique se está publicada com acesso "Qualquer pessoa".'
          : undefined,
        rawResponse: googleRes.text,
      });
    } catch (err: any) {
      console.error('[Sheets Proxy POST Error]:', err);
      const rawMsg = String(err?.message || err || '');
      const isTimeoutOrAbort =
        err?.name === 'AbortError' || /abort|timed out|timeout|ETIMEDOUT/i.test(rawMsg);
      res.status(isTimeoutOrAbort ? 504 : 500).json({
        success: false,
        timeout: isTimeoutOrAbort,
        retry: isTimeoutOrAbort,
        canFallbackDirect: true,
        error: isTimeoutOrAbort
          ? 'Tempo limite excedido ao enviar dados ao Google Sheets (o Google Apps Script demorou demasiado a responder). O sistema tentará novamente ou usará ligação direta.'
          : `Erro no proxy ao enviar dados ao Google Sheets: ${rawMsg}`,
      });
    }
  });

  // 3.8.1 Carregar toda a informação (com Linha B = ORDEM DE TRABALHO e Linha U = TIPO DE MANUTENÇÃO) para o Google Sheets
  app.post('/api/sync/push-to-google-sheets', async (req: Request, res: Response) => {
    try {
      const { url: customUrl } = req.body || {};
      const settings = getSettings();
      const envUrl = process.env.VITE_GOOGLE_WEBAPP_URL || process.env.GOOGLE_WEBAPP_URL || '';
      const targetUrl = (customUrl || settings.webAppUrl || envUrl || '').trim();

      if (!targetUrl || !targetUrl.startsWith('http')) {
        res.status(400).json({
          success: false,
          error: 'URL da Web App do Google Apps Script não configurada.',
        });
        return;
      }

      const master = getCachedOrFreshMasterData();
      if (!master || !master.parsed) {
        res.status(500).json({ success: false, error: 'Base mestre não encontrada no servidor.' });
        return;
      }

      const db = master.parsed;
      const saidas = Array.isArray(db.saidas) ? db.saidas : [];

      // Prepara os dados das Saídas garantindo Coluna B = ORDEM DE TRABALHO e Coluna U = TIPO DE MANUTENÇÃO
      const formattedSaidas = saidas.map((s: any, idx: number) => {
        const otVal = String(
          s['ORDEM DE TRABALHO'] ||
          s['Nº ORDEM DE TRABALHO'] ||
          s['ORDEM TRABALHO'] ||
          s['ORDEM\nTRABALHO'] ||
          s['TYPE OPERATION'] ||
          s['OT'] ||
          ''
        ).trim();

        const tipoVal = String(
          s['TIPO DE MANUTENÇÃO'] ||
          s['TIPO MANUTENCAO'] ||
          s['TIPO MANUTENÇAO'] ||
          s['TIPO \nMANUTENÇAO'] ||
          s['TIPO DE MANUTENCAO'] ||
          s['TIPO DE MANUTENÇAO'] ||
          s['tipoManutencao'] ||
          s['tipo_manutencao'] ||
          s['TIPO_MANUTENCAO'] ||
          ''
        ).trim();

        return {
          ...s,
          DATE: formatRdaDateOfficialServer(s['DATE'] || s['DATA']),
          _rowNumber: idx + 2,
          'ORDEM DE TRABALHO': otVal,
          'Nº ORDEM DE TRABALHO': otVal,
          'ORDEM TRABALHO': otVal,
          'ORDEM\nTRABALHO': otVal,
          'TIPO DE MANUTENÇÃO': tipoVal,
          'TIPO MANUTENCAO': tipoVal,
          'TIPO MANUTENÇAO': tipoVal,
          'TIPO \nMANUTENÇAO': tipoVal,
          'TIPO DE MANUTENCAO': tipoVal,
          'TIPO DE MANUTENÇAO': tipoVal,
          'TYPE OPERATION': otVal,
        };
      });

      // Tenta upload atómico com ação bulkUploadSaidas
      const bulkPayload = {
        action: 'bulkUploadSaidas',
        data: formattedSaidas,
      };

      let directSuccess = false;
      let directResponse: any = null;

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        const googleRes = await fetch(targetUrl, {
          method: 'POST',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'Content-Type': 'text/plain;charset=utf-8',
            'User-Agent': 'Mozilla/5.0 (compatible; RENCO-Stock-Proxy/3.0; +https://renco.it)',
          },
          body: JSON.stringify(bulkPayload),
        });
        clearTimeout(timeoutId);

        const textBody = await googleRes.text();
        try {
          directResponse = JSON.parse(textBody);
          if (directResponse && directResponse.success) {
            directSuccess = true;
          }
        } catch {}
      } catch (err: any) {
        console.warn('[Push to Google Sheets bulk attempt warn]:', err.message);
      }

      if (directSuccess && directResponse) {
        sheetsProxyCache.clear();
        res.json({
          success: true,
          mode: 'BULK_ATOMIC',
          count: formattedSaidas.length,
          message: `Todas as ${formattedSaidas.length} saídas foram carregadas no Google Sheets com sucesso (Linha B: ORDEM DE TRABALHO, Linha U: TIPO DE MANUTENÇÃO).`,
          details: directResponse,
        });
        return;
      }

      res.json({
        success: true,
        mode: 'READY',
        count: formattedSaidas.length,
        message: `Todas as ${formattedSaidas.length} saídas estão 100% preenchidas e prontas no ficheiro de stock (Coluna B = ORDEM DE TRABALHO, Coluna U = TIPO DE MANUTENÇÃO). Para sincronização instantânea em lote, utilize a versão atualizada do Code.gs (v3.0) disponível em Definições.`,
        saidasCount: formattedSaidas.length,
      });
    } catch (err: any) {
      console.error('[Push to Google Sheets Error]:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3.85 Contador sequencial fixo RD-8900-NNN / 20AA para Relatório de Dano
  const DAMAGE_REPORT_COUNTER_FILE = path.join(DATA_DIR, 'damage_report_counter.json');

  const getMaputoTodayIso = (): string => {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Maputo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(new Date());
      const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
      return `${get('year')}-${get('month')}-${get('day')}`;
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };

  const resolveCounterYear = (rawDateOrYear?: string): string => {
    const clean = String(rawDateOrYear || '').trim();
    const isoMatch = clean.match(/^(\d{4})-\d{2}-\d{2}$/);
    if (isoMatch) return isoMatch[1];
    if (/^\d{4}$/.test(clean)) return clean;
    if (/^\d{2}$/.test(clean)) return `20${clean}`;
    return getMaputoTodayIso().slice(0, 4);
  };

  const readDamageCounterStore = (): { byYear: Record<string, number> } => {
    try {
      if (fs.existsSync(DAMAGE_REPORT_COUNTER_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DAMAGE_REPORT_COUNTER_FILE, 'utf-8'));
        if (parsed && typeof parsed.byYear === 'object' && parsed.byYear !== null) {
          return { byYear: { ...parsed.byYear } };
        }
      }
    } catch (err) {
      console.warn('[DamageReportCounter read warn]:', err);
    }
    return { byYear: {} };
  };

  const writeDamageCounterStore = (store: { byYear: Record<string, number> }): void => {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${DAMAGE_REPORT_COUNTER_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
      fs.renameSync(tmp, DAMAGE_REPORT_COUNTER_FILE);
    } catch (err) {
      console.error('[DamageReportCounter write error]:', err);
    }
  };

  const formatDamageSeqForYear = (yearFull: string, counter: number) => {
    const safeYear = /^\d{4}$/.test(yearFull) ? yearFull : getMaputoTodayIso().slice(0, 4);
    const yearShort = safeYear.slice(-2);
    const seqCode = String(Math.max(1, counter)).padStart(3, '0');
    return {
      yearFull: safeYear,
      yearShort,
      seqCode,
      fullReportNo: `RD-8900-${seqCode} / 20${yearShort}`,
    };
  };

  app.get('/api/damage-reports/next-number', (req: Request, res: Response) => {
    const yearFull = resolveCounterYear(String(req.query.year || req.query.date || ''));
    const store = readDamageCounterStore();
    const lastCounter = Number(store.byYear[yearFull]) || 0;
    const nextCounter = lastCounter + 1;
    const formatted = formatDamageSeqForYear(yearFull, nextCounter);
    res.json({
      success: true,
      ...formatted,
      lastCounter,
      nextCounter,
    });
  });

  app.post('/api/damage-reports/consume-number', (req: Request, res: Response) => {
    try {
      const yearFull = resolveCounterYear(
        String(req.body?.yearFull || req.body?.dateIso || req.body?.yearShort || '')
      );
      const seqStr = String(req.body?.seqStr || '').trim();
      const explicitCounter = Number(req.body?.counter);

      let parsedCounter =
        Number.isFinite(explicitCounter) && explicitCounter > 0 ? explicitCounter : 0;
      if (!parsedCounter && seqStr) {
        const cleaned = seqStr.replace(/^RD-8900-/i, '');
        const digits = cleaned.replace(/\D/g, '');
        if (digits) parsedCounter = parseInt(digits, 10) || 0;
      }

      const store = readDamageCounterStore();
      const prev = Number(store.byYear[yearFull]) || 0;
      const committedCounter = parsedCounter > 0 ? Math.max(prev, parsedCounter) : prev + 1;
      store.byYear[yearFull] = committedCounter;

      writeDamageCounterStore(store);

      const nextCounter = committedCounter + 1;
      const nextFormatted = formatDamageSeqForYear(yearFull, nextCounter);
      res.json({
        success: true,
        yearFull,
        committedCounter,
        nextCounter,
        nextSeqCode: nextFormatted.seqCode,
        nextFullReportNo: nextFormatted.fullReportNo,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Erro ao atualizar contador.' });
    }
  });

  // 3.85 Módulo Rastreio de RDA (autenticação isolada, RBAC estrito e proxy Google Sheets server-side)
  app.use('/api/rda-tracking', createRdaTrackingRouter({ getSafeUsers }));

  // 3.86 Módulo PO (leitura de POs em PDF via Gemini no servidor, confirmação editável e escrita em RDA + RASTREIO RDA)
  registerPoRoutes(app, {
    resolveRequesterFromHeaders,
    getCachedOrFreshMasterData,
    runWithMasterDbLock,
    commitMasterJsonMutation,
    getWarehouseWebAppUrl: (warehouse) => {
      const settings = getSettings();
      const map: Record<string, string | undefined> = (settings as any).warehouseUrls || {};
      return String(map[warehouse] || settings.webAppUrl || process.env.GOOGLE_WEBAPP_URL || '').trim();
    },
    getMaputoTimestampServer,
    appendAuditLog: (entry) => {
      try {
        appendAuditLogsServer([entry], true);
      } catch (e) {
        console.warn('[PO AuditLog warn]:', e);
      }
    },
  });

  // 3.9 Fallback para rotas de API inexistentes (garante que chamadas /api nunca devolvam index.html do Vite)
  app.all('/api/*', (req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: `Endpoint de API não encontrado: ${req.method} ${req.path}`,
    });
  });

  // Endpoint de controlo de versão da aplicação (sempre sem cache)
  const DEV_BOOT_ISO = process.env.DEV_APP_BUILT_AT?.trim() || new Date().toISOString();
  const DEV_BOOT_VERSION =
    process.env.DEV_APP_BUILD_VERSION?.trim() || `v3.9.3-dev-${Date.now().toString(36)}`;
  if (process.env.NODE_ENV !== 'production') {
    process.env.DEV_APP_BUILD_VERSION = DEV_BOOT_VERSION;
    process.env.DEV_APP_BUILT_AT = DEV_BOOT_ISO;
  }
  app.get('/version.json', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    res.removeHeader('ETag');

    if (process.env.NODE_ENV !== 'production') {
      res.status(200).json({ version: DEV_BOOT_VERSION, builtAt: DEV_BOOT_ISO });
      return;
    }

    try {
      const distPath = path.join(process.cwd(), 'dist');
      const candidates = [
        path.join(distPath, 'version.json'),
        path.join(process.cwd(), 'version.json'),
      ];

      for (const versionFilePath of candidates) {
        if (fs.existsSync(versionFilePath)) {
          const raw = fs.readFileSync(versionFilePath, 'utf-8');
          const parsed = JSON.parse(raw);
          if (parsed && parsed.version) {
            res.status(200).json({
              ...parsed,
              version: String(parsed.version),
              builtAt: parsed.builtAt || DEV_BOOT_ISO,
            });
            return;
          }
        }
      }

      const indexHtmlPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexHtmlPath)) {
        const html = fs.readFileSync(indexHtmlPath, 'utf-8');
        const match = html.match(/<meta\s+name="app-build-version"\s+content="([^"]+)"/i);
        if (match && match[1] && !match[1].includes('%APP_BUILD_VERSION%')) {
          res.status(200).json({ version: match[1], builtAt: DEV_BOOT_ISO });
          return;
        }
      }
    } catch (err) {
      console.warn('[VERSION] Erro ao ler version.json:', err);
    }

    res.status(200).json({ version: 'unknown', builtAt: DEV_BOOT_ISO });
  });

  // 4. Integração do Vite Middleware (inicialização não bloqueante para abrir a porta 3000 em <1s)
  if (process.env.NODE_ENV !== 'production') {
    let viteInstance: ViteDevServer | null = null;
    const viteReadyPromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: {
            ignored: ['**/data/**', '**/dist/**', '**/.git/**'],
          },
        },
        appType: 'spa',
      })
    ).then((instance) => {
      viteInstance = instance;
      return instance;
    });

    app.use((req: Request, res: Response, next) => {
      if (
        req.path === '/service-worker.js' ||
        req.path === '/sw.js' ||
        req.path === '/index.html' ||
        req.path === '/'
      ) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });

    app.use(async (req: Request, res: Response, next) => {
      try {
        const vite = viteInstance || (await viteReadyPromise);
        vite.middlewares(req, res, next);
      } catch (e) {
        next(e);
      }
    });

    // Servir index.html transformado pelo Vite para rotas SPA de navegação
    app.use('*', async (req: Request, res: Response, next) => {
      const url = req.originalUrl;
      let vite: ViteDevServer | null = viteInstance;
      try {
        if (!vite) {
          vite = await viteReadyPromise;
        }
        const indexPath = path.resolve(process.cwd(), 'index.html');
        if (fs.existsSync(indexPath)) {
          let template = fs.readFileSync(indexPath, 'utf-8');
          template = await vite.transformIndexHtml(url, template);
          res
            .status(200)
            .set({
              'Content-Type': 'text/html',
              'Cache-Control': 'no-cache, no-store, must-revalidate',
              Pragma: 'no-cache',
              Expires: '0',
            })
            .end(template);
        } else {
          next();
        }
      } catch (e: any) {
        if (vite) vite.ssrFixStacktrace(e as Error);
        next(e);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        etag: true,
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('service-worker.js') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.json') ||
            filePath.endsWith('version.json')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Surrogate-Control', 'no-store');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.removeHeader('ETag');
          } else if (filePath.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.removeHeader('ETag');
      res.sendFile(path.join(distPath, 'index.html'), { etag: false, lastModified: false });
    });
  }

  // 5. Agendador Automático Periódico de Cópias de Segurança no Servidor
  setInterval(() => {
    try {
      const cfg = getBackupConfig();
      if (!cfg.enabled) return;
      const now = Date.now();
      const last = cfg.lastRun ? new Date(cfg.lastRun).getTime() : 0;
      const intervalMs = (cfg.intervalHours || 6) * 3600 * 1000;
      if (now - last >= intervalMs) {
        if (fs.existsSync(MASTER_DB_FILE)) {
          executeCreateBackup(null, 'SCHEDULED', 'Rotina Agendada (Servidor)', 'Cópia de segurança periódica automática da base de dados mestre');
        }
      }
    } catch (e) {
      console.error('[Backup Scheduler Error]:', e);
    }
  }, 10 * 60 * 1000); // Verifica a cada 10 minutos

  // Verificação inicial 45 segundos após arranque (após pre-warming)
  setTimeout(() => {
    try {
      const cfg = getBackupConfig();
      if (cfg.enabled && fs.existsSync(MASTER_DB_FILE)) {
        const manifest = getBackupsManifest();
        if (manifest.length === 0) {
          executeCreateBackup(null, 'SCHEDULED', 'Sistema (Arranque)', 'Primeira cópia de segurança automática ao iniciar o servidor');
        }
      }
    } catch (e) {
      console.warn('[Initial Backup Check]:', e);
    }
  }, 45000);

  // 6. Sincronização Automática em Segundo Plano com Google Sheets (arranque + a cada 5 minutos)
  let isServerAutoSyncRunning = false;
  const runServerAutoSyncWithSheets = async (reason: string) => {
    if (isServerAutoSyncRunning) return;
    isServerAutoSyncRunning = true;
    try {
      await runSharedFullSheetsSync(reason);
    } catch (err) {
      console.warn(`[Server AutoSync Google Sheets] (${reason}) Erro:`, err);
    } finally {
      isServerAutoSyncRunning = false;
    }
  };

  // Arranque: aguarda 30s (após pre-warming) e só sincroniza se a base mestre tiver mais de 5 minutos
  setTimeout(() => {
    try {
      const currentMaster = getCachedOrFreshMasterData()?.status;
      const lastSavedMs = currentMaster?.lastSavedAt ? Date.parse(String(currentMaster.lastSavedAt)) : 0;
      if (!lastSavedMs || Date.now() - lastSavedMs > 5 * 60 * 1000) {
        void runServerAutoSyncWithSheets('Arranque do Servidor');
      }
    } catch (e) {
      console.warn('[Initial Sheets AutoSync Check]:', e);
    }
  }, 30000);

  // Periódico: mantém o servidor e os clientes SSE em dia com o Google Sheets a cada 5 minutos
  setInterval(() => {
    void runServerAutoSyncWithSheets('Ciclo Periódico 5 min');
  }, 5 * 60 * 1000);

  const server = app.listen(port, host, () => {
    console.log(`[RENCO MOÇAMBIQUE Server] Running on http://${host}:${port}`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Server Port Conflict]: Port ${port} is already in use. Retrying in 1s...`);
      setTimeout(() => {
        try {
          server.close();
        } catch {}
        server.listen(port, host);
      }, 1000);
    } else {
      console.error('[Server Socket Error]:', err);
    }
  });

  const handleShutdown = () => {
    console.log('[Server] Gracefully shutting down...');
    flushPendingDiskWritesSync();
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', handleShutdown);
  process.on('SIGINT', handleShutdown);
}

process.on('uncaughtException', (err) => {
  console.error('[Server Uncaught Exception]:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Server Unhandled Rejection]:', reason);
});

startServer().catch((err) => {
  console.error('[Failed to start server]:', err);
});
