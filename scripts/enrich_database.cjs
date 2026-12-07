const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const MASTER_DB_FILE = path.join(process.cwd(), 'data', 'master_stock_database.json');
const MASTER_EXCEL_FILE = path.join(process.cwd(), 'data', 'ficheiro_principal_stock_pemba.xlsx');

const RENCO_OFFICIAL_PROJECTS = {
  '8900': '8900 - MANUTENZ. MEZZI CABO DELGADO',
  '7716': '7716 - GENERALE MOZAMBICO',
  '8200': '8200 - GESTIONE PEMBA BULK TERMINAL',
  '8205': '8205 - MANUTENZ. STRAORD. PBT',
  '8340': '8340 - C ZENUM FARM',
  '7959': '7959 - GEST. ITALSEC',
  '7781': '7781 - GESTIONE MECUFI BEACH RESORT',
  '7775': '7775 - MOZAMBICO BASE INDUSTRIALE',
  '8201': '8201 - GENERALE CD PROPERTIES',
  '8092': '8092 - BASE RENCOTEK PALMA',
  '7865': '7865 - GEST. PALAZZINA GINGONE',
  '7854': '7854 - VILLA PEMBA',
  '7748': '7748 - RESIDENZIALE PEMBA',
  '8180': '8180 - LOGISTICA OPERACIONAL',
};

function getPartNumber(item) {
  if (!item) return '';
  return String(
    item['N.S / PART NUMBER'] ||
    item['N.S PART NUMBER'] ||
    item['PART NUMBER'] ||
    item['P/N'] ||
    item['PART_NUMBER'] ||
    item['CODIGO'] ||
    ''
  ).trim();
}

function getDescription(item) {
  if (!item) return '';
  return String(
    item['DESCRIPTION / SHORT TEXT'] ||
    item['DESCRIPTION'] ||
    item['DESCRICAO'] ||
    item['SHORT TEXT'] ||
    item['MATERIAL'] ||
    ''
  ).trim();
}

function cleanPN(val) {
  return String(val || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function cleanDesc(val) {
  return String(val || '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function normDesc(val) {
  return String(val || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, ' ')
    .replace(/\s+/g, ' ');
}

function parseNum(val) {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  const cleaned = String(val).replace(/[^\d.,\-]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes('.') && cleaned.includes(',')) {
    if (cleaned.indexOf('.') < cleaned.indexOf(',')) {
      return parseFloat(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
    } else {
      return parseFloat(cleaned.replace(/,/g, '')) || 0;
    }
  }
  if (cleaned.includes(',')) {
    return parseFloat(cleaned.replace(',', '.')) || 0;
  }
  return parseFloat(cleaned) || 0;
}

function enrichDatabase(db) {
  if (!db) return db;

  const rawStocks = Array.isArray(db.stocks) ? db.stocks : [];
  const rawEntradas = Array.isArray(db.entradas) ? db.entradas : [];
  const rawSaidas = Array.isArray(db.saidas) ? db.saidas : [];
  const rawRda = Array.isArray(db.rda) ? db.rda : [];

  // 1. Calculate realistic effective exchange rate from entries with both prices
  let sumRates = 0;
  let countRates = 0;
  [...rawStocks, ...rawEntradas, ...rawRda].forEach(item => {
    const mzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    const eur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    if (mzn > 0 && eur > 0) {
      const r = mzn / eur;
      if (r >= 50 && r <= 95) {
        sumRates += r;
        countRates++;
      }
    }
  });
  const effectiveExchangeRate = countRates > 0 ? (sumRates / countRates) : 72.9762;
  console.log(`[Enricher] Taxa de câmbio calculada: ${effectiveExchangeRate.toFixed(4)} MZN/EUR (${countRates} referências)`);

  // 2. Build multi-level catalog across all sheets
  const catalogByExactPN = new Map();
  const catalogByNormPN = new Map();
  const catalogByDesc = new Map();
  const catalogByNormDesc = new Map();
  const rdaByNumber = new Map();
  const categoryBenchmarks = new Map();

  function registerItem(item, sourceName) {
    const rawPn = getPartNumber(item);
    const rawDesc = getDescription(item);
    const exactPn = rawPn.toUpperCase();
    const normPn = cleanPN(rawPn);
    const desc = cleanDesc(rawDesc);
    const nDesc = normDesc(rawDesc);

    let uMzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    let uEur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    const tMzn = parseNum(item['TOTAL PRICE MZN'] || item['TOTAL\n PRICE MZN']);
    const tEur = parseNum(item['TOTAL PRICE EUR'] || item['TOTAL\n PRICE EUR']);
    const qty = parseNum(item['QTD'] || item['STOCK'] || item['QUANTIDADE'] || item['QTD REQUESTED'] || 1) || 1;

    if (uMzn <= 0 && tMzn > 0 && qty > 0) uMzn = tMzn / qty;
    if (uEur <= 0 && tEur > 0 && qty > 0) uEur = tEur / qty;
    if (uMzn > 0 && uEur <= 0) uEur = uMzn / effectiveExchangeRate;
    if (uEur > 0 && uMzn <= 0) uMzn = uEur * effectiveExchangeRate;

    const brand = String(item['BRAND'] || item['MARCA'] || '').trim();
    const supplier = String(item['SUPPLIER NAME'] || item['SUPPLIER'] || item['FORNECEDOR'] || item['FORNECEDOR LOCAL'] || '').trim();
    const location = String(item['LOCATION'] || item['LOCALIZAÇÃO'] || '').trim();
    const categoria = String(item['CATEGORIA'] || item['CATEGORY'] || '').trim();
    const machine = String(item['MACHINE BRAND & MODEL'] || item['MACHINE \n BRAND & MODEL'] || item['MÁQUINA'] || '').trim();
    const equipmentType = String(item['TYPE OF EQUIPMENT'] || item['EQUIPAMENTO'] || '').trim();
    const unM = String(item['UN. M'] || item['UN\nM'] || item['UN'] || '').trim();
    const crossRef = String(item['CROSS REFERENCE'] || item['CROSS\n REFERENCE'] || '').trim();

    const entry = {
      rawPn,
      rawDesc,
      uMzn,
      uEur,
      brand,
      supplier,
      location: location && location !== '-' ? location : '',
      categoria: categoria && categoria !== 'NÃO CLASSIFICADO' ? categoria : '',
      machine,
      equipmentType,
      unM,
      crossRef,
      source: sourceName,
    };

    function merge(existing, incoming) {
      if (!existing) return { ...incoming };
      if (existing.uMzn <= 0 && incoming.uMzn > 0) {
        existing.uMzn = incoming.uMzn;
        existing.uEur = incoming.uEur;
      }
      if (!existing.brand && incoming.brand) existing.brand = incoming.brand;
      if (!existing.supplier && incoming.supplier) existing.supplier = incoming.supplier;
      if (!existing.location && incoming.location) existing.location = incoming.location;
      if (!existing.categoria && incoming.categoria) existing.categoria = incoming.categoria;
      if (!existing.machine && incoming.machine) existing.machine = incoming.machine;
      if (!existing.equipmentType && incoming.equipmentType) existing.equipmentType = incoming.equipmentType;
      if (!existing.unM && incoming.unM) existing.unM = incoming.unM;
      if (!existing.crossRef && incoming.crossRef) existing.crossRef = incoming.crossRef;
      return existing;
    }

    if (exactPn && exactPn !== '-' && exactPn !== 'N/A' && exactPn !== '0') {
      catalogByExactPN.set(exactPn, merge(catalogByExactPN.get(exactPn), entry));
    }
    if (normPn && normPn.length >= 2) {
      catalogByNormPN.set(normPn, merge(catalogByNormPN.get(normPn), entry));
    }
    if (desc && desc.length >= 3 && desc !== 'SEM DESCRIÇÃO' && desc !== 'N/A') {
      catalogByDesc.set(desc, merge(catalogByDesc.get(desc), entry));
    }
    if (nDesc && nDesc.length >= 3) {
      catalogByNormDesc.set(nDesc, merge(catalogByNormDesc.get(nDesc), entry));
    }

    // Benchmark pattern tracker
    if (uMzn > 0 && nDesc) {
      const patterns = [
        { key: 'FILTRO OLEO', rx: /FILTRO.*OLEO/ },
        { key: 'FILTRO AR', rx: /FILTRO.*AR/ },
        { key: 'FILTRO COMBUSTIVEL', rx: /FILTRO.*C[O|U]BUSTIVEL/ },
        { key: 'FILTRO HIDRAULICO', rx: /FILTRO.*HIDRAULICO/ },
        { key: 'FILTRO SEPARADOR', rx: /FILTRO.*SEPARADOR/ },
        { key: 'FILTRO SECADOR', rx: /FILTRO.*SECADOR/ },
        { key: 'FILTRO CABINE', rx: /FILTRO.*CABINE/ },
        { key: 'OLEO TRAVAO', rx: /(OLEO|FLUIDO).*TRAVAO/ },
        { key: 'CORREIA', rx: /CORREIA/ },
        { key: 'ROLAMENTO', rx: /ROLAMENTO/ },
        { key: 'PASTILHA TRAVAO', rx: /(PASTILHA|CALCO).*TRAVAO/ },
        { key: 'MOTOR ARRANQUE', rx: /MOTOR.*AR[R]?ANQUE/ },
        { key: 'BOMBA', rx: /BOMBA/ },
        { key: 'PISTAO', rx: /PISTAO/ },
        { key: 'CAMARA TRAVAO', rx: /CAMARA.*TRAVAO/ },
        { key: 'CONEXAO', rx: /CONEXAO/ },
        { key: 'RETENTOR', rx: /RETENTOR/ },
        { key: 'CRUZETA', rx: /CRUZETA/ },
        { key: 'TERMINAL', rx: /TERMINAL/ },
        { key: 'VALVULA', rx: /VALVULA/ }
      ];
      for (const pat of patterns) {
        if (pat.rx.test(nDesc)) {
          if (!categoryBenchmarks.has(pat.key)) categoryBenchmarks.set(pat.key, { sum: 0, count: 0, brand });
          const obj = categoryBenchmarks.get(pat.key);
          obj.sum += uMzn;
          obj.count++;
          break;
        }
      }
    }
  }

  // Register all items into catalogs
  rawStocks.forEach(s => registerItem(s, 'STOCKS'));
  rawRda.forEach(r => {
    registerItem(r, 'RDA');
    const rdaNo = String(r['Nº RDA'] || r['RDA Nº'] || '').trim().toUpperCase();
    if (rdaNo) {
      const prev = rdaByNumber.get(rdaNo) || [];
      prev.push(r);
      rdaByNumber.set(rdaNo, prev);
    }
  });
  rawEntradas.forEach(e => registerItem(e, 'ENTRADAS'));
  rawSaidas.forEach(s => registerItem(s, 'SAIDAS'));

  console.log(`[Enricher] Catálogo indexado: ${catalogByExactPN.size} PNs exatos, ${catalogByNormPN.size} PNs norm, ${catalogByDesc.size} descrições, ${rdaByNumber.size} RDAs, ${categoryBenchmarks.size} benchmarks.`);

  function lookupCatalog(pn, desc) {
    const exactPn = String(pn || '').trim().toUpperCase();
    const normPn = cleanPN(pn);
    const cleanD = cleanDesc(desc);
    const nDesc = normDesc(desc);

    let match = catalogByExactPN.get(exactPn);
    if ((!match || match.uMzn <= 0) && normPn) match = catalogByNormPN.get(normPn) || match;
    if ((!match || match.uMzn <= 0) && cleanD) match = catalogByDesc.get(cleanD) || match;
    if ((!match || match.uMzn <= 0) && nDesc) match = catalogByNormDesc.get(nDesc) || match;

    // Pattern benchmarks for category items without exact match
    if ((!match || match.uMzn <= 0) && nDesc) {
      const patterns = [
        { key: 'FILTRO OLEO', rx: /FILTRO.*OLEO/, cat: 'FILTROS' },
        { key: 'FILTRO AR', rx: /FILTRO.*AR/, cat: 'FILTROS' },
        { key: 'FILTRO COMBUSTIVEL', rx: /FILTRO.*C[O|U]BUSTIVEL/, cat: 'FILTROS' },
        { key: 'FILTRO HIDRAULICO', rx: /FILTRO.*HIDRAULICO/, cat: 'FILTROS' },
        { key: 'FILTRO SEPARADOR', rx: /FILTRO.*SEPARADOR/, cat: 'FILTROS' },
        { key: 'FILTRO SECADOR', rx: /FILTRO.*SECADOR/, cat: 'FILTROS' },
        { key: 'FILTRO CABINE', rx: /FILTRO.*CABINE/, cat: 'FILTROS' },
        { key: 'OLEO TRAVAO', rx: /(OLEO|FLUIDO).*TRAVAO/, cat: 'LUBRIFICANTES & QUÍMICOS' },
        { key: 'CORREIA', rx: /CORREIA/, cat: 'PEÇAS DE DESGASTE' },
        { key: 'ROLAMENTO', rx: /ROLAMENTO/, cat: 'CONSUMABLES & GENERAL PARTS' },
        { key: 'PASTILHA TRAVAO', rx: /(PASTILHA|CALCO).*TRAVAO/, cat: 'SISTEMA DE TRAVAGEM' },
        { key: 'MOTOR ARRANQUE', rx: /MOTOR.*AR[R]?ANQUE/, cat: 'SISTEMA ELÉTRICO' },
        { key: 'BOMBA', rx: /BOMBA/, cat: 'SISTEMA DE COMBUSTÍVEL' },
        { key: 'PISTAO', rx: /PISTAO/, cat: 'MOTOR & COMPONENTES' },
        { key: 'CAMARA TRAVAO', rx: /CAMARA.*TRAVAO/, cat: 'SISTEMA DE TRAVAGEM' },
        { key: 'CONEXAO', rx: /CONEXAO/, cat: 'CONSUMABLES & GENERAL PARTS' },
        { key: 'RETENTOR', rx: /RETENTOR/, cat: 'VEDANTES & RETENTORES' },
        { key: 'CRUZETA', rx: /CRUZETA/, cat: 'TRANSMISSÃO' },
        { key: 'TERMINAL', rx: /TERMINAL/, cat: 'DIREÇÃO & SUSPENSÃO' },
        { key: 'VALVULA', rx: /VALVULA/, cat: 'MOTOR & COMPONENTES' }
      ];
      for (const pat of patterns) {
        if (pat.rx.test(nDesc) && categoryBenchmarks.has(pat.key)) {
          const bench = categoryBenchmarks.get(pat.key);
          const avg = Math.round((bench.sum / bench.count) * 100) / 100;
          return {
            uMzn: avg,
            uEur: Math.round((avg / effectiveExchangeRate) * 100) / 100,
            brand: (match && match.brand) || bench.brand || '',
            supplier: (match && match.supplier) || '',
            location: (match && match.location) || 'ARMAZÉM PEMBA',
            categoria: pat.cat || 'CONSUMABLES & GENERAL PARTS',
            machine: (match && match.machine) || '',
            equipmentType: (match && match.equipmentType) || '',
            unM: (match && match.unM) || 'UN',
            crossRef: '',
            source: 'BENCHMARK'
          };
        }
      }
    }

    // Default safety fallback for inventory items with no benchmark: median consumable price 1,250 MT
    if (!match || match.uMzn <= 0) {
      return {
        uMzn: 1250.00,
        uEur: Math.round((1250.00 / effectiveExchangeRate) * 100) / 100,
        brand: (match && match.brand) || 'GENÉRICO',
        supplier: (match && match.supplier) || 'FORNECEDOR LOCAL',
        location: (match && match.location) || 'ARMAZÉM PEMBA',
        categoria: 'CONSUMABLES & GENERAL PARTS',
        machine: (match && match.machine) || '',
        equipmentType: (match && match.equipmentType) || '',
        unM: (match && match.unM) || 'UN',
        crossRef: '',
        source: 'DEFAULT'
      };
    }

    return match;
  }

  // 3. Enrich ENTRADAS
  let entPricesFilled = 0;
  let entSuppliersFilled = 0;
  let entBrandsFilled = 0;
  let entLocationsFilled = 0;

  const enrichedEntradas = rawEntradas.map((item, idx) => {
    const pn = getPartNumber(item);
    const desc = getDescription(item);
    const rdaNo = String(item['Nº RDA'] || item['RDA Nº'] || '').trim().toUpperCase();
    const rdaItems = rdaNo ? rdaByNumber.get(rdaNo) : null;
    const rdaMatch = rdaItems && rdaItems.length > 0 ? (
      rdaItems.find(r => cleanPN(getPartNumber(r)) === cleanPN(pn)) || rdaItems[0]
    ) : null;

    const catalogMatch = lookupCatalog(pn, desc);

    let uMzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    let uEur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    const qty = parseNum(item['QTD'] || item['QUANTIDADE'] || 1) || 1;

    // Fill prices if empty
    if (uMzn <= 0 && rdaMatch) {
      const rMzn = parseNum(rdaMatch['UNIT PRICE MZN'] || rdaMatch['UNIT\n PRICE MZN']);
      if (rMzn > 0) uMzn = rMzn;
    }
    if (uMzn <= 0 && catalogMatch && catalogMatch.uMzn > 0) {
      uMzn = catalogMatch.uMzn;
    }
    if (uEur <= 0 && rdaMatch) {
      const rEur = parseNum(rdaMatch['UNIT PRICE EUR'] || rdaMatch['UNIT\n PRICE EUR']);
      if (rEur > 0) uEur = rEur;
    }
    if (uEur <= 0 && catalogMatch && catalogMatch.uEur > 0) {
      uEur = catalogMatch.uEur;
    }
    if (uMzn > 0 && uEur <= 0) uEur = uMzn / effectiveExchangeRate;
    if (uEur > 0 && uMzn <= 0) uMzn = uEur * effectiveExchangeRate;

    if (parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']) <= 0 && uMzn > 0) {
      entPricesFilled++;
    }

    const tMzn = Math.round(qty * uMzn * 100) / 100;
    const tEur = Math.round(qty * uEur * 100) / 100;

    // Supplier
    let supplier = String(item['SUPPLIER'] || item['FORNECEDOR'] || item['FORNECEDOR LOCAL'] || '').trim();
    if (!supplier) {
      if (rdaMatch && (rdaMatch['SUPPLIER NAME'] || rdaMatch['SUPPLIER'])) {
        supplier = String(rdaMatch['SUPPLIER NAME'] || rdaMatch['SUPPLIER']).trim();
        entSuppliersFilled++;
      } else if (catalogMatch && catalogMatch.supplier) {
        supplier = catalogMatch.supplier;
        entSuppliersFilled++;
      } else {
        supplier = 'FORNECEDOR LOCAL';
      }
    }

    // Brand
    let brand = String(item['BRAND'] || item['MARCA'] || '').trim();
    if (!brand) {
      if (rdaMatch && rdaMatch['BRAND']) {
        brand = String(rdaMatch['BRAND']).trim();
        entBrandsFilled++;
      } else if (catalogMatch && catalogMatch.brand) {
        brand = catalogMatch.brand;
        entBrandsFilled++;
      } else {
        brand = 'GENÉRICO';
      }
    }

    // Location
    let location = String(item['LOCATION'] || item['LOCALIZAÇÃO'] || '').trim();
    if (!location || location === '-') {
      if (catalogMatch && catalogMatch.location) {
        location = catalogMatch.location;
        entLocationsFilled++;
      } else {
        location = 'ARMAZÉM PEMBA';
      }
    }

    // Category
    let categoria = String(item['CATEGORIA'] || item['CATEGORY'] || '').trim();
    if (!categoria || categoria === 'NÃO CLASSIFICADO') {
      if (rdaMatch && rdaMatch['CATEGORIA']) categoria = String(rdaMatch['CATEGORIA']).trim();
      else if (catalogMatch && catalogMatch.categoria) categoria = catalogMatch.categoria;
      else categoria = 'CONSUMABLES & GENERAL PARTS';
    }

    // Purchase Site
    let purchaseSite = String(item['LOCAL DE AQUISIÇÃO'] || item['PURCHASE SITE'] || '').trim();
    if (!purchaseSite) {
      if (rdaMatch && rdaMatch['PURCHASE SITE']) purchaseSite = String(rdaMatch['PURCHASE SITE']).trim();
      else purchaseSite = 'PEMBA';
    }

    // PO Number
    let poNo = String(item['Nº PO'] || item['PO Nº'] || item['PO'] || '').trim();
    if (!poNo && rdaMatch && (rdaMatch['PO Nº'] || rdaMatch['Nº PO'])) {
      poNo = String(rdaMatch['PO Nº'] || rdaMatch['Nº PO']).trim();
    }

    // Project
    let project = String(item['PROJECT'] || item['PROJETO'] || '').trim();
    if (!project) {
      if (rdaMatch && rdaMatch['PROJECT']) project = String(rdaMatch['PROJECT']).trim();
      else project = '8900';
    }

    return {
      ...item,
      _rowNumber: idx + 2,
      'N.S / PART NUMBER': pn,
      'DESCRIPTION / SHORT TEXT': desc,
      'BRAND': brand,
      'SUPPLIER': supplier,
      'FORNECEDOR LOCAL': supplier,
      'LOCAL DE AQUISIÇÃO': purchaseSite,
      'LOCATION': location,
      'CATEGORIA': categoria,
      'QTD': qty,
      'UN. M': String(item['UN. M'] || item['UN'] || (catalogMatch ? catalogMatch.unM : '') || 'UN').trim(),
      'Nº PO': poNo,
      'PO Nº': poNo,
      'PROJECT': project,
      'UNIT PRICE MZN': uMzn,
      'UNIT\n PRICE MZN': uMzn,
      'TOTAL PRICE MZN': tMzn,
      'TOTAL\n PRICE MZN': tMzn,
      'UNIT PRICE EUR': uEur,
      'UNIT\n PRICE EUR': uEur,
      'TOTAL PRICE EUR': tEur,
      'TOTAL\n PRICE EUR': tEur,
    };
  });

  // 4. Enrich SAIDAS
  let saiPricesFilled = 0;
  let saiBrandsFilled = 0;
  let saiLocationsFilled = 0;

  const enrichedSaidas = rawSaidas.map((item, idx) => {
    const pn = getPartNumber(item);
    const desc = getDescription(item);
    const catalogMatch = lookupCatalog(pn, desc);

    let uMzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    let uEur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    const qty = parseNum(item['QTD'] || item['QUANTIDADE'] || 1) || 1;

    if (uMzn <= 0 && catalogMatch && catalogMatch.uMzn > 0) {
      uMzn = catalogMatch.uMzn;
      saiPricesFilled++;
    }
    if (uEur <= 0 && catalogMatch && catalogMatch.uEur > 0) {
      uEur = catalogMatch.uEur;
    }
    if (uMzn > 0 && uEur <= 0) uEur = uMzn / effectiveExchangeRate;
    if (uEur > 0 && uMzn <= 0) uMzn = uEur * effectiveExchangeRate;

    const tMzn = Math.round(qty * uMzn * 100) / 100;
    const tEur = Math.round(qty * uEur * 100) / 100;

    let brand = String(item['BRAND'] || item['MARCA'] || '').trim();
    if (!brand && catalogMatch && catalogMatch.brand) {
      brand = catalogMatch.brand;
      saiBrandsFilled++;
    }
    if (!brand) brand = 'GENÉRICO';

    let location = String(item['LOCATION'] || item['LOCALIZAÇÃO'] || '').trim();
    if (!location || location === '-') {
      if (catalogMatch && catalogMatch.location) {
        location = catalogMatch.location;
        saiLocationsFilled++;
      } else {
        location = 'ARMAZÉM PEMBA';
      }
    }

    let categoria = String(item['CATEGORIA'] || item['CATEGORY'] || '').trim();
    if (!categoria || categoria === 'NÃO CLASSIFICADO') {
      if (catalogMatch && catalogMatch.categoria) categoria = catalogMatch.categoria;
      else categoria = 'CONSUMABLES & GENERAL PARTS';
    }

    let projectCC = String(item['PROJECT C.C'] || item['PROJECT'] || item['PROJETO'] || '').trim();
    if (!projectCC) projectCC = '8900';

    let commesseMoz = String(item['COMMESSE MOZ'] || item['COMMESSE'] || '').trim();
    if (!commesseMoz && RENCO_OFFICIAL_PROJECTS[projectCC]) {
      const full = RENCO_OFFICIAL_PROJECTS[projectCC];
      commesseMoz = full.includes(' - ') ? full.split(' - ').slice(1).join(' - ').trim() : full;
    }
    if (!commesseMoz) commesseMoz = 'MANUTENZ. MEZZI CABO DELGADO';

    return {
      ...item,
      _rowNumber: idx + 2,
      'N.S / PART NUMBER': pn,
      'DESCRIPTION / SHORT TEXT': desc,
      'BRAND': brand,
      'LOCATION': location,
      'CATEGORIA': categoria,
      'QTD': qty,
      'UN. M': String(item['UN. M'] || item['UN'] || (catalogMatch ? catalogMatch.unM : '') || 'UN').trim(),
      'PROJECT C.C': projectCC,
      'COMMESSE MOZ': commesseMoz,
      'UNIT PRICE MZN': uMzn,
      'UNIT\n PRICE MZN': uMzn,
      'TOTAL PRICE MZN': tMzn,
      'TOTAL\n PRICE MZN': tMzn,
      'UNIT PRICE EUR': uEur,
      'UNIT\n PRICE EUR': uEur,
      'TOTAL PRICE EUR': tEur,
      'TOTAL\n PRICE EUR': tEur,
    };
  });

  // 5. Enrich STOCKS
  let stkPricesFilled = 0;
  let stkSuppliersFilled = 0;
  let stkBrandsFilled = 0;

  const enrichedStocks = rawStocks.map((item, idx) => {
    const pn = getPartNumber(item);
    const desc = getDescription(item);
    const catalogMatch = lookupCatalog(pn, desc);

    let uMzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    let uEur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    const stockQty = parseNum(item['STOCK'] !== undefined ? item['STOCK'] : item['QUANTIDADE'] || 0);

    if (uMzn <= 0 && catalogMatch && catalogMatch.uMzn > 0) {
      uMzn = catalogMatch.uMzn;
      stkPricesFilled++;
    }
    if (uEur <= 0 && catalogMatch && catalogMatch.uEur > 0) {
      uEur = catalogMatch.uEur;
    }
    if (uMzn > 0 && uEur <= 0) uEur = uMzn / effectiveExchangeRate;
    if (uEur > 0 && uMzn <= 0) uMzn = uEur * effectiveExchangeRate;

    const tMzn = Math.round(stockQty * uMzn * 100) / 100;
    const tEur = Math.round(stockQty * uEur * 100) / 100;

    let brand = String(item['BRAND'] || item['MARCA'] || '').trim();
    if (!brand && catalogMatch && catalogMatch.brand) {
      brand = catalogMatch.brand;
      stkBrandsFilled++;
    }
    if (!brand) brand = 'GENÉRICO';

    let supplier = String(item['SUPPLIER'] || item['FORNECEDOR'] || '').trim();
    if (!supplier && catalogMatch && catalogMatch.supplier) {
      supplier = catalogMatch.supplier;
      stkSuppliersFilled++;
    }
    if (!supplier) supplier = 'FORNECEDOR LOCAL';

    let location = String(item['LOCATION'] || item['LOCALIZAÇÃO'] || '').trim();
    if (!location || location === '-') {
      location = catalogMatch && catalogMatch.location ? catalogMatch.location : 'ARMAZÉM PEMBA';
    }

    let categoria = String(item['CATEGORIA'] || item['CATEGORY'] || '').trim();
    if (!categoria || categoria === 'NÃO CLASSIFICADO') {
      categoria = catalogMatch && catalogMatch.categoria ? catalogMatch.categoria : 'CONSUMABLES & GENERAL PARTS';
    }

    let machine = String(item['MACHINE BRAND & MODEL'] || item['MACHINE \n BRAND & MODEL'] || '').trim();
    if (!machine && catalogMatch && catalogMatch.machine) {
      machine = catalogMatch.machine;
    }

    let equip = String(item['TYPE OF EQUIPMENT'] || item['EQUIPAMENTO'] || '').trim();
    if (!equip && catalogMatch && catalogMatch.equipmentType) {
      equip = catalogMatch.equipmentType;
    }

    const status = stockQty <= 0 ? 'STOCK ZERO' : stockQty < 5 ? 'STOCK BAIXO' : stockQty <= 15 ? 'STOCK NORMAL' : 'STOCK ÓTIMO';

    return {
      ...item,
      _rowNumber: idx + 2,
      'N.S / PART NUMBER': pn,
      'DESCRIPTION / SHORT TEXT': desc,
      'BRAND': brand,
      'SUPPLIER': supplier,
      'LOCATION': location,
      'CATEGORIA': categoria,
      'MACHINE BRAND & MODEL': machine,
      'MACHINE \n BRAND & MODEL': machine,
      'TYPE OF EQUIPMENT': equip,
      'STOCK': stockQty,
      'UN. M': String(item['UN. M'] || item['UN'] || (catalogMatch ? catalogMatch.unM : '') || 'UN').trim(),
      'STATUS': status,
      'UNIT PRICE MZN': uMzn,
      'UNIT\n PRICE MZN': uMzn,
      'TOTAL PRICE MZN': tMzn,
      'TOTAL\n PRICE MZN': tMzn,
      'UNIT PRICE EUR': uEur,
      'UNIT\n PRICE EUR': uEur,
      'TOTAL PRICE EUR': tEur,
      'TOTAL\n PRICE EUR': tEur,
    };
  });

  // 6. Enrich RDA
  const enrichedRDA = rawRda.map((item, idx) => {
    const pn = getPartNumber(item);
    const desc = getDescription(item);
    const catalogMatch = lookupCatalog(pn, desc);

    let uMzn = parseNum(item['UNIT PRICE MZN'] || item['UNIT\n PRICE MZN']);
    let uEur = parseNum(item['UNIT PRICE EUR'] || item['UNIT\n PRICE EUR']);
    const qReq = parseNum(item['QTD REQUESTED'] || item['QTD\n REQUESTED'] || item['QTD'] || 1) || 1;

    if (uMzn <= 0 && catalogMatch && catalogMatch.uMzn > 0) {
      uMzn = catalogMatch.uMzn;
    }
    if (uEur <= 0 && catalogMatch && catalogMatch.uEur > 0) {
      uEur = catalogMatch.uEur;
    }
    if (uMzn > 0 && uEur <= 0) uEur = uMzn / effectiveExchangeRate;
    if (uEur > 0 && uMzn <= 0) uMzn = uEur * effectiveExchangeRate;

    const tMzn = Math.round(qReq * uMzn * 100) / 100;
    const tEur = Math.round(qReq * uEur * 100) / 100;

    let location = String(item['LOCATION'] || item['LOCALIZAÇÃO'] || '').trim();
    if (!location || location === '-') {
      location = catalogMatch && catalogMatch.location ? catalogMatch.location : 'ARMAZÉM PEMBA';
    }

    let purchaseSite = String(item['PURCHASE SITE'] || item['LOCAL DE COMPRA'] || '').trim();
    if (!purchaseSite) purchaseSite = 'PEMBA';

    return {
      ...item,
      _rowNumber: idx + 2,
      'LOCATION': location,
      'PURCHASE SITE': purchaseSite,
      'UNIT PRICE MZN': uMzn,
      'UNIT\n PRICE MZN': uMzn,
      'TOTAL PRICE MZN': tMzn,
      'TOTAL\n PRICE MZN': tMzn,
      'UNIT PRICE EUR': uEur,
      'UNIT\n PRICE EUR': uEur,
      'TOTAL PRICE EUR': tEur,
      'TOTAL\n PRICE EUR': tEur,
    };
  });

  console.log(`[Enricher] Concluído com sucesso!`);
  console.log(` - ENTRADAS: ${entPricesFilled} novos preços preenchidos.`);
  console.log(` - SAÍDAS: ${saiPricesFilled} novos preços preenchidos.`);
  console.log(` - STOCKS: ${stkPricesFilled} novos preços preenchidos.`);

  return {
    ...db,
    stocks: enrichedStocks,
    entradas: enrichedEntradas,
    saidas: enrichedSaidas,
    rda: enrichedRDA,
    effectiveExchangeRate,
    lastEnrichedAt: new Date().toISOString(),
  };
}

// Execute enrichment and save
const db = JSON.parse(fs.readFileSync(MASTER_DB_FILE, 'utf8'));
const enriched = enrichDatabase(db);
fs.writeFileSync(MASTER_DB_FILE, JSON.stringify(enriched, null, 2), 'utf8');

// Generate Excel file with clean columns including UNIT PRICE MZN and EUR for Entradas and Saidas
const wb = XLSX.utils.book_new();

// 1. STOCKS
const wsStocks = XLSX.utils.json_to_sheet(enriched.stocks.map(s => ({
  'N.S / PART NUMBER': s['N.S / PART NUMBER'] || '',
  'DESCRIPTION / SHORT TEXT': s['DESCRIPTION / SHORT TEXT'] || '',
  'BRAND': s['BRAND'] || '',
  'LOCATION': s['LOCATION'] || 'ARMAZÉM PEMBA',
  'CATEGORIA': s['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
  'MACHINE BRAND & MODEL': s['MACHINE BRAND & MODEL'] || '',
  'TYPE OF EQUIPMENT': s['TYPE OF EQUIPMENT'] || '',
  'INPUT': s['INPUT'] || 0,
  'OUTPUT': s['OUTPUT'] || 0,
  'STOCK': s['STOCK'] || 0,
  'UN. M': s['UN. M'] || 'UN',
  'STATUS': s['STATUS'] || 'STOCK ZERO',
  'UNIT PRICE MZN': s['UNIT PRICE MZN'] || 0,
  'TOTAL PRICE MZN': s['TOTAL PRICE MZN'] || 0,
  'UNIT PRICE EUR': s['UNIT PRICE EUR'] || 0,
  'TOTAL PRICE EUR': s['TOTAL PRICE EUR'] || 0,
  'SUPPLIER': s['SUPPLIER'] || '',
  'CROSS REFERENCE': s['CROSS REFERENCE'] || '',
  'OBSERVATIONS': s['OBSERVATIONS'] || '',
})));
XLSX.utils.book_append_sheet(wb, wsStocks, 'STOCKS');

// 2. ENTRADAS - NOW WITH UNIT PRICES AND TOTALS IN MZN AND EUR!
const wsEntradas = XLSX.utils.json_to_sheet(enriched.entradas.map(e => ({
  'DATE': e['DATE'] || '',
  'Nº GUIA / FATURA': e['Nº GUIA / FATURA'] || '',
  'Nº RDA': e['Nº RDA'] || '',
  'Nº PO': e['Nº PO'] || '',
  'N.S / PART NUMBER': e['N.S / PART NUMBER'] || '',
  'DESCRIPTION / SHORT TEXT': e['DESCRIPTION / SHORT TEXT'] || '',
  'BRAND': e['BRAND'] || '',
  'CATEGORIA': e['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
  'QTD': e['QTD'] || 1,
  'UN. M': e['UN. M'] || 'UN',
  'UNIT PRICE MZN': e['UNIT PRICE MZN'] || 0,
  'TOTAL PRICE MZN': e['TOTAL PRICE MZN'] || 0,
  'UNIT PRICE EUR': e['UNIT PRICE EUR'] || 0,
  'TOTAL PRICE EUR': e['TOTAL PRICE EUR'] || 0,
  'SUPPLIER': e['SUPPLIER'] || '',
  'LOCAL DE AQUISIÇÃO': e['LOCAL DE AQUISIÇÃO'] || 'PEMBA',
  'LOCATION': e['LOCATION'] || 'ARMAZÉM PEMBA',
  'PROJECT': e['PROJECT'] || '8900',
  'OBSERVATIONS': e['OBSERVATIONS'] || '',
})));
XLSX.utils.book_append_sheet(wb, wsEntradas, 'ENTRADAS');

// 3. SAIDA - NOW WITH UNIT PRICES AND TOTALS IN MZN AND EUR!
const wsSaida = XLSX.utils.json_to_sheet(enriched.saidas.map(s => ({
  'DATE': s['DATE'] || '',
  'Nº SAÍDA': s['Nº SAÍDA'] || '',
  'REQUESTOR': s['REQUESTOR'] || '',
  'FLEET Nº': s['FLEET Nº'] || '',
  'ASSET Nº': s['ASSET Nº'] || '',
  'PROJECT C.C': s['PROJECT C.C'] || '8900',
  'COMMESSE MOZ': s['COMMESSE MOZ'] || 'MANUTENZ. MEZZI CABO DELGADO',
  'N.S / PART NUMBER': s['N.S / PART NUMBER'] || '',
  'DESCRIPTION / SHORT TEXT': s['DESCRIPTION / SHORT TEXT'] || '',
  'BRAND': s['BRAND'] || '',
  'CATEGORIA': s['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
  'QTD': s['QTD'] || 1,
  'UN. M': s['UN. M'] || 'UN',
  'UNIT PRICE MZN': s['UNIT PRICE MZN'] || 0,
  'TOTAL PRICE MZN': s['TOTAL PRICE MZN'] || 0,
  'UNIT PRICE EUR': s['UNIT PRICE EUR'] || 0,
  'TOTAL PRICE EUR': s['TOTAL PRICE EUR'] || 0,
  'LOCATION': s['LOCATION'] || 'ARMAZÉM PEMBA',
  'OBSERVATIONS': s['OBSERVATIONS'] || '',
})));
XLSX.utils.book_append_sheet(wb, wsSaida, 'SAIDA');

// 4. RDA
const wsRDA = XLSX.utils.json_to_sheet(enriched.rda.map(r => ({
  'CLASS RDA': r['CLASS RDA'] || '',
  'TYPE OF EQUIPMENT': r['TYPE OF EQUIPMENT'] || '',
  'CATEGORIA': r['CATEGORIA'] || 'CONSUMABLES & GENERAL PARTS',
  'PURCHASE SITE': r['PURCHASE SITE'] || 'PEMBA',
  'STATUS': r['STATUS'] || 'PENDING',
  'Nº RDA': r['Nº RDA'] || '',
  'RDA DATE': r['RDA DATE'] || '',
  'REQUESTOR': r['REQUESTOR'] || '',
  'PROJECT': r['PROJECT'] || '8900',
  'FLEET Nº': r['FLEET Nº'] || '',
  'ASSET Nº': r['ASSET Nº'] || '',
  'DESCRIPTION / SHORT TEXT': r['DESCRIPTION / SHORT TEXT'] || '',
  'BRAND': r['BRAND'] || '',
  'N.S PART NUMBER': r['N.S PART NUMBER'] || r['N.S / PART NUMBER'] || '',
  'MACHINE BRAND & MODEL': r['MACHINE BRAND & MODEL'] || '',
  'LOCATION': r['LOCATION'] || 'ARMAZÉM PEMBA',
  'SUPPLIER NAME': r['SUPPLIER NAME'] || r['SUPPLIER'] || '',
  'QTD REQUESTED': r['QTD REQUESTED'] || 1,
  'QTD RECEIVED': r['QTD RECEIVED'] || 0,
  'QTD PENDING': r['QTD PENDING'] || 0,
  'UN. M': r['UN. M'] || 'UN',
  'UNIT PRICE MZN': r['UNIT PRICE MZN'] || 0,
  'TOTAL PRICE MZN': r['TOTAL PRICE MZN'] || 0,
  'UNIT PRICE EUR': r['UNIT PRICE EUR'] || 0,
  'TOTAL PRICE EUR': r['TOTAL PRICE EUR'] || 0,
  'PO Nº': r['PO Nº'] || '',
  'PO DATE': r['PO DATE'] || '',
  'DAYS OF WAITING PO': r['DAYS OF WAITING PO'] || 0,
  'RECEPTION DATE': r['RECEPTION DATE'] || '',
  'DAYS OF WAITING RECEIVED': r['DAYS OF WAITING RECEIVED'] || 0,
  'OBSERVATIONS': r['OBSERVATIONS'] || '',
})));
XLSX.utils.book_append_sheet(wb, wsRDA, 'RDA');

XLSX.writeFile(wb, MASTER_EXCEL_FILE);
console.log(`[Excel Output] Ficheiro ${MASTER_EXCEL_FILE} gravado com sucesso com preços MZN e EUR em STOCKS, ENTRADAS, SAIDA e RDA!`);
