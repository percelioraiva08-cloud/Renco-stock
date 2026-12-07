/**
 * Testes unitários automatizados para o motor puro de cruzamento
 * Relatório de Peças e Filtros por Equipamento (utils/equipmentPartsReport.ts)
 *
 * Executar com: npx tsx src/utils/equipmentPartsReport.test.ts
 */

import assert from 'node:assert/strict';
import {
  computeEquipmentPartsReport,
  DEFAULT_EQUIPMENT_PARTS_FILTERS,
  buildEquipmentLookupIndex,
  resolveSaidaToEquipment,
  resolveRdaToEquipment,
  EquipmentPartsFilters,
} from './equipmentPartsReport';
import {
  EquipamentoRecord,
  RDARecord,
  SaidaRecord,
  EntradaRecord,
  StockItem,
  SheetsDatabase,
} from '../types';

function makeEquipment(overrides: Partial<EquipamentoRecord>): EquipamentoRecord {
  return {
    ITEM: '1',
    'Type Discription': 'EXCAVATOR',
    'TYPE EQUIPMENT': 'EXCAVATOR',
    Brand: 'CAT',
    Model: '320D',
    'Serial-Nº': 'SN-DEFAULT',
    Year: '2021',
    'Fleet Nº': '',
    'Asset Nº': '',
    'Plate-Nº': '',
    PROJECT: 'PEMBA',
    'ACTUAL SITUATION': 'IN USE',
    COMPANY: 'RENCO',
    warehouse_id: 'PEMBA',
    ...overrides,
  };
}

function makeRda(overrides: Partial<RDARecord>): RDARecord {
  return {
    'Nº RDA': 'RDA-001',
    'RDA DATE': '2026-01-10',
    'REQUESTOR': 'JOAO',
    'PROJECT': 'PEMBA',
    'MACHINE BRAND & MODEL': '',
    'FLEET Nº': '',
    'ASSET Nº': '',
    'N.S PART NUMBER': '',
    'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO',
    'UN. M': 'UN',
    'QTD REQUESTED': 1,
    'QTD RECEIVED': 1,
    'QTD PENDING': 0,
    'STATUS': 'RECEIVED',
    'CATEGORIA': 'FILTERS',
    warehouse_id: 'PEMBA',
    ...overrides,
  };
}

function makeSaida(overrides: Partial<SaidaRecord>): SaidaRecord {
  return {
    'DATE': '2026-01-15',
    'TYPE OPERATION': 'SAIDA NORMAL',
    'REQUESTOR': 'JOAO',
    'PROJECT C.C': 'PEMBA',
    'BRAND': 'CAT',
    'N.S / PART NUMBER': '',
    'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO',
    'UN. M': 'UN',
    'QTD': 1,
    'MACHINE BRAND': '',
    'MODEL': '',
    'FLEET Nº': '',
    'ASSET Nº': '',
    'PLATE Nº': '',
    'CATEGORIA': 'FILTERS',
    'ORDEM DE TRABALHO': 'WO-100',
    'UNIT PRICE MZN': 0,
    'TOTAL PRICE MZN': 0,
    'UNIT PRICE EUR': 0,
    'TOTAL PRICE EUR': 0,
    warehouse_id: 'PEMBA',
    ...overrides,
  };
}

function makeEntrada(overrides: Partial<EntradaRecord>): EntradaRecord {
  return {
    'TYPE OPERATION': 'ENTRADA RDA',
    'DATE': '2026-01-12',
    'REQUESTOR': 'JOAO',
    'PROJECT': 'PEMBA',
    'BRAND': 'CAT',
    'N.S / PART NUMBER': '',
    'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO',
    'UN. M': 'UN',
    'QTD': 1,
    'CATEGORIA': 'FILTERS',
    'LOCATION': 'RACK-A1',
    'UNIT PRICE MZN': 0,
    'TOTAL PRICE MZN': 0,
    'UNIT PRICE EUR': 0,
    'TOTAL PRICE EUR': 0,
    'SUPPLIER': 'SUPPLIER-1',
    warehouse_id: 'PEMBA',
    ...overrides,
  };
}

function makeStock(overrides: Partial<StockItem>): StockItem {
  return {
    'LOCATION': 'RACK-A1',
    'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO',
    'BRAND': 'CAT',
    'N.S / PART NUMBER': '',
    'INPUT': 1,
    'OUTPUT': 0,
    'STOCK': 1,
    'UN. M': 'UN',
    'STATUS': 'STOCK NORMAL',
    'CATEGORIA': 'FILTERS',
    'UNIT PRICE MZN': 0,
    'TOTAL PRICE MZN': 0,
    'UNIT PRICE EUR': 0,
    'TOTAL PRICE EUR': 100,
    warehouse_id: 'PEMBA',
    ...overrides,
  };
}

function makeDb(partial: Partial<SheetsDatabase>): SheetsDatabase {
  return {
    stocks: [],
    entradas: [],
    saidas: [],
    rda: [],
    equipamentos: [],
    usuarios: [],
    lastSyncTime: null,
    ...partial,
  };
}

const filtersAll: EquipmentPartsFilters = {
  ...DEFAULT_EQUIPMENT_PARTS_FILTERS,
  category: 'ALL',
};

let passed = 0;
let failed = 0;

function runTest(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(err);
    failed += 1;
  }
}

console.log('=== Testes do Relatorio de Pecas e Filtros por Equipamento ===\n');

// (a) RDA de 2 filtros p/ equipamento A, 1 saiu p/ A e 1 p/ B -> aparece em Por Equipamento e em Desvios
runTest('(a) RDA de 2 filtros p/ equip A, 1 saiu p/ A e 1 p/ B -> Por Equipamento e Desvios', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EQ-A', 'Asset Nº': 'AST-A', 'Serial-Nº': 'SER-A' }),
      makeEquipment({ ITEM: '2', 'Fleet Nº': 'EQ-B', 'Asset Nº': 'AST-B', 'Serial-Nº': 'SER-B' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'FLT-100', 'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO MOTOR', STOCK: 5, 'TOTAL PRICE EUR': 250 }),
    ],
    entradas: [
      makeEntrada({ 'N.S / PART NUMBER': 'FLT-100', 'Nº RDA': 'RDA-001', QTD: 2 }),
    ],
    rda: [
      makeRda({
        'Nº RDA': 'RDA-001',
        'RDA DATE': '2026-02-01',
        'FLEET Nº': 'EQ-A',
        'N.S PART NUMBER': 'FLT-100',
        'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO MOTOR',
        'QTD REQUESTED': 2,
        'QTD RECEIVED': 2,
        'QTD PENDING': 0,
      }),
    ],
    saidas: [
      makeSaida({
        DATE: '2026-02-05',
        'FLEET Nº': 'EQ-A',
        'N.S / PART NUMBER': 'FLT-100',
        'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO MOTOR',
        QTD: 1,
      }),
      makeSaida({
        DATE: '2026-02-06',
        'FLEET Nº': 'EQ-B',
        'N.S / PART NUMBER': 'FLT-100',
        'DESCRIPTION / SHORT TEXT': 'FILTRO DE OLEO MOTOR',
        QTD: 1,
      }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');

  const rowA = result.byEquipment.find((r) => r.fleetNo === 'EQ-A');
  assert.ok(rowA, 'Equipamento A deve aparecer em byEquipment');
  assert.equal(rowA.qtyRequested, 2);
  assert.equal(rowA.qtyReceived, 2);
  assert.equal(rowA.qtyExitedSameEquip, 1);
  assert.equal(rowA.qtyExitedOtherEquip, 1);

  const sameDetail = rowA.saidas.find((s) => s.relation === 'SAME_EQUIPMENT');
  const otherDetail = rowA.saidas.find((s) => s.relation === 'OTHER_EQUIPMENT');
  assert.ok(sameDetail, 'Deve existir detalhe de saída para o mesmo equipamento');
  assert.ok(otherDetail, 'Deve existir detalhe de saída desviada para outro equipamento');
  assert.equal(otherDetail.qty, 1);

  assert.equal(result.deviations.length, 1, 'Deve existir exatamente 1 desvio RDA → Saída');
  assert.equal(result.deviations[0].rdaNo, 'RDA-001');
  assert.equal(result.deviations[0].partNumber, 'FLT-100');
  assert.equal(result.deviations[0].qty, 1);
  assert.ok(result.deviations[0].requestedEquipmentLabel.includes('EQ-A'));
  assert.ok(result.deviations[0].destinationEquipmentLabel.includes('EQ-B'));
});

// (b) Equipamento sem nenhuma RDA -> aparece em Equipamentos sem RDA (e sem RDA nem saídas)
runTest('(b) Equipamento sem nenhuma RDA aparece em equipmentsWithoutRda', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EQ-COM-RDA', 'ACTUAL SITUATION': 'IN USE' }),
      makeEquipment({ ITEM: '2', 'Fleet Nº': 'EQ-SEM-RDA-COM-SAIDA', 'ACTUAL SITUATION': 'IN USE' }),
      makeEquipment({ ITEM: '3', 'Fleet Nº': 'EQ-SEM-NADA', 'ACTUAL SITUATION': 'NO USE' }),
    ],
    rda: [
      makeRda({ 'Nº RDA': 'RDA-010', 'FLEET Nº': 'EQ-COM-RDA', 'N.S PART NUMBER': 'FLT-200', 'QTD REQUESTED': 1 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'EQ-SEM-RDA-COM-SAIDA', 'N.S / PART NUMBER': 'FLT-200', QTD: 1 }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');

  assert.equal(result.summary.equipmentsWithRda, 1);
  assert.equal(result.summary.equipmentsWithoutRda, 2);
  assert.equal(result.summary.equipmentsWithoutRdaOrSaida, 1);

  const eqNoMove = result.equipmentsWithoutRda.find((e) => e.fleetNo === 'EQ-SEM-NADA');
  const eqWithSaida = result.equipmentsWithoutRda.find((e) => e.fleetNo === 'EQ-SEM-RDA-COM-SAIDA');
  assert.ok(eqNoMove && eqNoMove.noMovementAtAll === true);
  assert.ok(eqWithSaida && eqWithSaida.noMovementAtAll === false && eqWithSaida.hasSaidas === true);
});

// (c) PN aplicado a 3 equipamentos -> aparece em Multi-equipamento e classe E
runTest('(c) PN aplicado a 3 equipamentos -> multiEquipmentParts, heatmap e classe E', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'TRK-01' }),
      makeEquipment({ ITEM: '2', 'Fleet Nº': 'TRK-02' }),
      makeEquipment({ ITEM: '3', 'Fleet Nº': 'TRK-03' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'FLT-MULTI', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO', STOCK: 10, 'TOTAL PRICE EUR': 400 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'TRK-01', 'N.S / PART NUMBER': 'FLT-MULTI', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO', QTD: 2, DATE: '2026-01-10' }),
      makeSaida({ 'FLEET Nº': 'TRK-01', 'N.S / PART NUMBER': 'FLT-MULTI', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO', QTD: 1, DATE: '2026-01-14' }),
      makeSaida({ 'FLEET Nº': 'TRK-02', 'N.S / PART NUMBER': 'FLT-MULTI', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO', QTD: 1, DATE: '2026-01-11' }),
      makeSaida({ 'FLEET Nº': 'TRK-03', 'N.S / PART NUMBER': 'FLT-MULTI', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO', QTD: 3, DATE: '2026-01-12' }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');

  assert.equal(result.multiEquipmentParts.length, 1);
  assert.equal(result.multiEquipmentParts[0].partNumber, 'FLT-MULTI');
  assert.equal(result.multiEquipmentParts[0].equipmentCount, 3);
  assert.equal(result.multiEquipmentParts[0].totalAppliedQty, 7);

  const partRow = result.byPart.find((p) => p.partNumber === 'FLT-MULTI');
  assert.ok(partRow);
  assert.ok(partRow.classes.includes('E'), 'Deve incluir classe E');

  assert.equal(result.heatmapMatrix.parts.length, 1);
  assert.equal(result.heatmapMatrix.equipments.length, 3);
  assert.equal(result.heatmapMatrix.maxApplications, 2, 'TRK-01 teve 2 aplicações distintas');
  assert.equal(result.heatmapMatrix.parts[0].totalApplications, 4, 'Total de 4 aplicações nas 3 máquinas');
});

// (d) PN de inventário nunca aplicado -> classe C; aplicado -> classe D e aparece em Do stock para o equipamento
runTest('(d) PN de inventário nunca aplicado (C) vs aplicado (D + stockToEquipment)', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'GEN-01' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'FLT-INV-NAO', 'DESCRIPTION / SHORT TEXT': 'FILTRO DIESEL INVENTARIO', STOCK: 4, 'TOTAL PRICE EUR': 120 }),
      makeStock({ 'N.S / PART NUMBER': 'FLT-INV-SIM', 'DESCRIPTION / SHORT TEXT': 'FILTRO OLEO INVENTARIO', STOCK: 2, 'TOTAL PRICE EUR': 80 }),
    ],
    entradas: [
      makeEntrada({ 'TYPE OPERATION': 'INVENTÁRIO INICIAL', 'N.S / PART NUMBER': 'FLT-INV-NAO', 'DESCRIPTION / SHORT TEXT': 'FILTRO DIESEL INVENTARIO', QTD: 4 }),
      makeEntrada({ 'TYPE OPERATION': 'INVENTÁRIO', 'N.S / PART NUMBER': 'FLT-INV-SIM', 'DESCRIPTION / SHORT TEXT': 'FILTRO OLEO INVENTARIO', QTD: 5 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'GEN-01', 'N.S / PART NUMBER': 'FLT-INV-SIM', 'DESCRIPTION / SHORT TEXT': 'FILTRO OLEO INVENTARIO', QTD: 3 }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');

  const invNao = result.byPart.find((p) => p.partNumber === 'FLT-INV-NAO');
  const invSim = result.byPart.find((p) => p.partNumber === 'FLT-INV-SIM');

  assert.ok(invNao);
  assert.ok(invNao.classes.includes('C'), 'Inventário nunca aplicado deve estar na classe C');
  assert.ok(!invNao.classes.includes('D'), 'Não deve estar na classe D');
  assert.ok(invNao.classes.includes('F'), 'Em stock >0 sem RDA nem aplicação também entra na classe F');

  assert.ok(invSim);
  assert.ok(invSim.classes.includes('D'), 'Inventário aplicado deve estar na classe D');
  assert.ok(!invSim.classes.includes('C'), 'Não deve estar na classe C');

  assert.equal(result.stockToEquipment.length, 1);
  assert.equal(result.stockToEquipment[0].partNumber, 'FLT-INV-SIM');
  assert.equal(result.stockToEquipment[0].qty, 3);
  assert.equal(result.stockToEquipment[0].originLabel, 'INVENTÁRIO');
});

// (e) PN requisitado por RDA p/ equipamento mas nunca aplicado -> classe B
runTest('(e) PN requisitado por RDA p/ equipamento mas nunca aplicado -> classe B', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'CRN-01' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'FLT-RDA-ONLY', 'DESCRIPTION / SHORT TEXT': 'FILTRO HIDRAULICO', STOCK: 2, 'TOTAL PRICE EUR': 300 }),
    ],
    entradas: [
      makeEntrada({ 'Nº RDA': 'RDA-050', 'N.S / PART NUMBER': 'FLT-RDA-ONLY', 'DESCRIPTION / SHORT TEXT': 'FILTRO HIDRAULICO', QTD: 2 }),
    ],
    rda: [
      makeRda({
        'Nº RDA': 'RDA-050',
        'FLEET Nº': 'CRN-01',
        'N.S PART NUMBER': 'FLT-RDA-ONLY',
        'DESCRIPTION / SHORT TEXT': 'FILTRO HIDRAULICO',
        'QTD REQUESTED': 2,
        'QTD RECEIVED': 2,
      }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');
  const part = result.byPart.find((p) => p.partNumber === 'FLT-RDA-ONLY');
  assert.ok(part);
  assert.ok(part.classes.includes('B'), 'Deve pertencer à classe B');
  assert.ok(!part.classes.includes('A'), 'Não deve pertencer à classe A');
});

// (f) Stock zero com histórico de aplicação -> aparece em Por Peça e na classe G
runTest('(f) Stock zero com histórico de aplicação -> aparece em byPart e classe G', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'LDR-01' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'FLT-ZERO', 'DESCRIPTION / SHORT TEXT': 'FILTRO COMBUSTIVEL', STOCK: 0, 'TOTAL PRICE EUR': 999 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'LDR-01', 'N.S / PART NUMBER': 'FLT-ZERO', 'DESCRIPTION / SHORT TEXT': 'FILTRO COMBUSTIVEL', QTD: 2 }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');
  const part = result.byPart.find((p) => p.partNumber === 'FLT-ZERO');
  assert.ok(part, 'Peça com stock zero e histórico deve aparecer em byPart');
  assert.equal(part.stockQty, 0);
  assert.equal(part.stockEur, 0, 'Stock zero não deve somar valor EUR em stock');
  assert.ok(part.classes.includes('G'), 'Deve estar na classe G');
});

// (g) Dois equipamentos RENTAL diferentes -> nunca se misturam
runTest('(g) Dois equipamentos RENTAL diferentes nunca se misturam', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '10', 'Fleet Nº': 'RENTAL', 'Asset Nº': 'RENT-001', 'Serial-Nº': 'SN-R1', 'Plate-Nº': 'AA-01-AA' }),
      makeEquipment({ ITEM: '11', 'Fleet Nº': 'RENTAL', 'Asset Nº': 'RENT-002', 'Serial-Nº': 'SN-R2', 'Plate-Nº': 'AA-02-AA' }),
    ],
    rda: [
      // RDA com Fleet RENTAL mas Asset RENT-001 -> deve associar apenas ao 1º RENTAL
      makeRda({ 'Nº RDA': 'RDA-R1', 'FLEET Nº': 'RENTAL', 'ASSET Nº': 'RENT-001', 'N.S PART NUMBER': 'FLT-R', 'QTD REQUESTED': 2, 'QTD RECEIVED': 2 }),
      // RDA só com Fleet RENTAL sem Asset -> NÃO pode associar a nenhum dos 2 (vai para Data Quality)
      makeRda({ 'Nº RDA': 'RDA-R-AMBIG', 'FLEET Nº': 'RENTAL', 'ASSET Nº': '', 'N.S PART NUMBER': 'FLT-R', 'QTD REQUESTED': 1, 'QTD RECEIVED': 1 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'RENTAL', 'ASSET Nº': 'RENT-002', 'N.S / PART NUMBER': 'FLT-R', QTD: 1, DATE: '2026-01-20' }),
    ],
  });

  const idx = buildEquipmentLookupIndex(db.equipamentos);
  assert.equal(idx.list.length, 2);
  assert.notEqual(idx.list[0].equipmentKey, idx.list[1].equipmentKey, 'Chaves dos dois RENTAL têm de ser diferentes');
  assert.notEqual(idx.list[0].equipmentKey, 'RENTAL', 'Chave nunca pode ser RENTAL sozinho');

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');

  const r1 = result.byEquipment.find((e) => e.assetNo === 'RENT-001');
  const r2 = result.byEquipment.find((e) => e.assetNo === 'RENT-002');
  assert.ok(r1, 'RENT-001 deve ter a sua própria linha');
  assert.ok(r2, 'RENT-002 deve ter a sua própria linha');
  assert.equal(r1.rdaCount, 1);
  assert.equal(r1.qtyExitedSameEquip, 0);
  assert.equal(r2.rdaCount, 0);
  assert.equal(r2.qtyExitedSameEquip, 1);

  assert.ok(
    result.dataQuality.counts.rdasWithRentalFleet >= 1,
    'RDA ambígua com Fleet RENTAL deve aparecer em Qualidade dos Dados'
  );
});

// (h) RDA sem Fleet nem Asset -> vai para Qualidade dos dados
runTest('(h) RDA sem Fleet nem Asset vai para dataQuality (RDA_NO_FLEET_ASSET)', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EXC-01', Brand: 'CAT', Model: '320D' }),
    ],
    rda: [
      makeRda({
        'Nº RDA': 'RDA-NO-EQ',
        'FLEET Nº': '',
        'ASSET Nº': '',
        'MACHINE BRAND & MODEL': 'GENERIC MACHINE',
        'N.S PART NUMBER': 'FLT-999',
        'QTD REQUESTED': 1,
      }),
    ],
  });

  const result = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');
  assert.equal(result.dataQuality.counts.rdasWithoutFleetOrAsset, 1);
  const issue = result.dataQuality.issues.find((i) => i.category === 'RDA_NO_FLEET_ASSET');
  assert.ok(issue);
  assert.equal(issue.reference, 'RDA-NO-EQ');
});

// (i) COM1 e COM10 -> nunca se confundem
runTest('(i) COM1 e COM10 nunca se confundem (igualdade exata normalizada)', () => {
  const equipamentos = [
    makeEquipment({ ITEM: '1', 'Fleet Nº': 'COM1', 'Asset Nº': 'A-COM1', 'Serial-Nº': 'S1' }),
    makeEquipment({ ITEM: '2', 'Fleet Nº': 'COM10', 'Asset Nº': 'A-COM10', 'Serial-Nº': 'S10' }),
  ];

  const idx = buildEquipmentLookupIndex(equipamentos);

  const s1 = resolveSaidaToEquipment(makeSaida({ 'FLEET Nº': 'com-1' }), idx);
  const s10 = resolveSaidaToEquipment(makeSaida({ 'FLEET Nº': 'COM 10' }), idx);
  const s100 = resolveSaidaToEquipment(makeSaida({ 'FLEET Nº': 'COM100' }), idx);

  assert.equal(s1.equipment?.fleetNo, 'COM1');
  assert.equal(s10.equipment?.fleetNo, 'COM10');
  assert.equal(s100.equipment, null, 'COM100 não pode nunca dar match parcial em COM1 nem COM10');

  const r1 = resolveRdaToEquipment(makeRda({ 'FLEET Nº': 'COM-1' }), idx, true);
  const r10 = resolveRdaToEquipment(makeRda({ 'FLEET Nº': 'COM10' }), idx, true);
  assert.equal(r1.equipment?.fleetNo, 'COM1');
  assert.equal(r10.equipment?.fleetNo, 'COM10');
});

// Teste extra: exclusão de saídas TRANSFERÊNCIA/AJUSTE/INVENTÁRIO, CANCELED RDA e regra estrita de EUR
runTest('(extra) Exclui TRANSFERÊNCIA/AJUSTE/INVENTÁRIO, exclui CANCELED por defeito, e usa apenas TOTAL PRICE EUR > 0', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EXC-99' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'PN-EUR', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR', STOCK: 10, 'TOTAL PRICE EUR': 500, 'UNIT PRICE EUR': 9999 }),
      makeStock({ 'N.S / PART NUMBER': 'PN-NO-EUR', 'DESCRIPTION / SHORT TEXT': 'FILTRO CABINE', STOCK: 3, 'TOTAL PRICE EUR': 0, 'UNIT PRICE EUR': 50 }),
    ],
    rda: [
      makeRda({ 'Nº RDA': 'RDA-CAN', 'FLEET Nº': 'EXC-99', 'N.S PART NUMBER': 'PN-EUR', 'QTD REQUESTED': 5, STATUS: 'CANCELED' }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'EXC-99', 'N.S / PART NUMBER': 'PN-EUR', QTD: 4, 'TYPE OPERATION': 'TRANSFERÊNCIA' }),
      makeSaida({ 'FLEET Nº': 'EXC-99', 'N.S / PART NUMBER': 'PN-EUR', QTD: 2, 'TYPE OPERATION': 'AJUSTE DE STOCK' }),
      makeSaida({ 'FLEET Nº': 'EXC-99', 'N.S / PART NUMBER': 'PN-EUR', QTD: 1, 'TYPE OPERATION': 'SAIDA NORMAL' }),
    ],
  });

  const resDefault = computeEquipmentPartsReport(db, filtersAll, 'ALL');
  assert.equal(resDefault.summary.totalQtyRequested, 0, 'RDA CANCELED deve ser excluída por defeito');
  assert.equal(resDefault.summary.totalQtyExited, 1, 'TRANSFERÊNCIA e AJUSTE devem ser excluídos do consumo');
  assert.equal(resDefault.summary.totalStockEur, 500, 'Deve usar apenas TOTAL PRICE EUR > 0 (nunca qty * UNIT PRICE EUR)');
  assert.equal(resDefault.summary.stockLinesWithoutEur, 1, 'Linha sem TOTAL PRICE EUR deve ser contada');

  const resWithCanceled = computeEquipmentPartsReport(
    db,
    { ...filtersAll, includeCanceledRda: true },
    'ALL'
  );
  assert.equal(resWithCanceled.summary.totalQtyRequested, 5, 'Com includeCanceledRda=true deve incluir RDA CANCELED');
});

// (j) Todos os equipamentos (c/ RDA, só c/ aplicação, e sem nada requisitado nem aplicado) + Stock Atual dos materiais
runTest('(j) Por Equipamento inclui todos os equipamentos (com RDA, só aplicado e sem movimento) com Stock Atual', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EQ-RDA', 'Asset Nº': 'A-1' }),
      makeEquipment({ ITEM: '2', 'Fleet Nº': 'EQ-APPLIED', 'Asset Nº': 'A-2' }),
      makeEquipment({ ITEM: '3', 'Fleet Nº': 'EQ-IDLE', 'Asset Nº': 'A-3' }),
    ],
    stocks: [
      makeStock({ 'N.S / PART NUMBER': 'PN-F1', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR', STOCK: 12, LOCATION: 'RACK-B2' }),
      makeStock({ 'N.S / PART NUMBER': 'PN-F2', 'DESCRIPTION / SHORT TEXT': 'FILTRO OLEO', STOCK: 4, LOCATION: 'RACK-C1' }),
    ],
    rda: [
      makeRda({ 'Nº RDA': 'RDA-77', 'FLEET Nº': 'EQ-RDA', 'N.S PART NUMBER': 'PN-F1', 'DESCRIPTION / SHORT TEXT': 'FILTRO AR', 'QTD REQUESTED': 3, 'QTD RECEIVED': 3 }),
    ],
    saidas: [
      makeSaida({ 'FLEET Nº': 'EQ-APPLIED', 'N.S / PART NUMBER': 'PN-F2', 'DESCRIPTION / SHORT TEXT': 'FILTRO OLEO', QTD: 2 }),
    ],
  });

  const res = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');
  assert.equal(res.byEquipment.length, 3, 'Todos os 3 equipamentos devem aparecer em byEquipment');

  const eqRda = res.byEquipment.find((e) => e.fleetNo === 'EQ-RDA');
  const eqApplied = res.byEquipment.find((e) => e.fleetNo === 'EQ-APPLIED');
  const eqIdle = res.byEquipment.find((e) => e.fleetNo === 'EQ-IDLE');

  assert.ok(eqRda && eqRda.hasMovement === true);
  assert.equal(eqRda.materials.length, 1);
  assert.equal(eqRda.materials[0].partNumber, 'PN-F1');
  assert.equal(eqRda.materials[0].currentStockQty, 12, 'Deve mostrar stock atual exato (12)');
  assert.equal(eqRda.totalMaterialsCurrentStockQty, 12);

  assert.ok(eqApplied && eqApplied.hasMovement === true);
  assert.equal(eqApplied.materials.length, 1);
  assert.equal(eqApplied.materials[0].partNumber, 'PN-F2');
  assert.equal(eqApplied.materials[0].hasApplied, true);
  assert.equal(eqApplied.materials[0].hasRda, false);
  assert.equal(eqApplied.materials[0].currentStockQty, 4, 'Deve mostrar stock atual exato (4)');

  assert.ok(eqIdle && eqIdle.hasMovement === false, 'Equipamento sem RDA nem saída deve aparecer com hasMovement=false');
  assert.equal(eqIdle.materials.length, 0);
  assert.equal(eqIdle.totalMaterialsCurrentStockQty, 0);
});

// (k) Filtrar equipamento: sabe se tem material em stock (direto/compatível), RDA não recebida (pendente), e alerta noutras categorias
runTest('(k) Equipamento filtrado mostra material em stock direto/compatível, RDA não recebida e alerta de outras categorias', () => {
  const db = makeDb({
    equipamentos: [
      makeEquipment({ ITEM: '1', 'Fleet Nº': 'EQ-STOCK', 'Asset Nº': 'AS-1', Brand: 'VOLVO', Model: 'EC210' }),
      makeEquipment({ ITEM: '2', 'Fleet Nº': 'EQ-PEND', 'Asset Nº': 'AS-2', Brand: 'CAT', Model: '320D' }),
    ],
    stocks: [
      // Stock direto por Fleet Nº (sem RDA nem saída)
      makeStock({
        'N.S / PART NUMBER': 'FLT-DIR-1',
        'DESCRIPTION / SHORT TEXT': 'FILTRO COMBUSTIVEL',
        'FLEET Nº': 'EQ-STOCK',
        CATEGORIA: 'FILTERS',
        STOCK: 5,
        LOCATION: 'A1',
      }),
      // Stock compatível por Marca & Modelo (sem Fleet Nº)
      makeStock({
        'N.S / PART NUMBER': 'FLT-COMP-1',
        'DESCRIPTION / SHORT TEXT': 'FILTRO HIDRAULICO',
        'FLEET Nº': '',
        'MACHINE BRAND & MODEL': 'VOLVO EC210',
        CATEGORIA: 'FILTERS',
        STOCK: 3,
        LOCATION: 'A2',
      }),
      // Stock noutra categoria (fora de FILTERS) para EQ-PEND
      makeStock({
        'N.S / PART NUMBER': 'BELT-99',
        'DESCRIPTION / SHORT TEXT': 'CORREIA ALTERNADOR',
        'FLEET Nº': 'EQ-PEND',
        CATEGORIA: 'POWERTRAIN',
        STOCK: 2,
        LOCATION: 'B4',
      }),
    ],
    rda: [
      // RDA ainda não recebida (M.PEDENTE) em FILTERS
      makeRda({
        'Nº RDA': 'PB-500',
        'FLEET Nº': 'EQ-PEND',
        'N.S PART NUMBER': 'FLT-PEND-1',
        'DESCRIPTION / SHORT TEXT': 'FILTRO AR PRIMARIO',
        CATEGORIA: 'FILTERS',
        'QTD REQUESTED': 4,
        'QTD RECEIVED': 1,
        'QTD PENDING': 0, // Mesmo com QTD PENDING vazio/0 na folha, deve calcular 4 - 1 = 3!
        STATUS: 'M.PEDENTE',
        'PO Nº': 'PO-900',
      }),
      // RDA não recebida noutra categoria (POWERTRAIN)
      makeRda({
        'Nº RDA': 'PB-501',
        'FLEET Nº': 'EQ-PEND',
        'N.S PART NUMBER': 'PUMP-77',
        'DESCRIPTION / SHORT TEXT': 'BOMBA HIDRAULICA',
        CATEGORIA: 'POWERTRAIN',
        'QTD REQUESTED': 1,
        'QTD RECEIVED': 0,
        STATUS: 'STANDBY',
      }),
    ],
  });

  const res = computeEquipmentPartsReport(db, DEFAULT_EQUIPMENT_PARTS_FILTERS, 'ALL');
  const eqStock = res.byEquipment.find((e) => e.fleetNo === 'EQ-STOCK');
  const eqPend = res.byEquipment.find((e) => e.fleetNo === 'EQ-PEND');

  assert.ok(eqStock, 'EQ-STOCK deve existir');
  assert.equal(eqStock.hasMaterialInStock, true, 'EQ-STOCK deve indicar material em stock direto');
  assert.equal(eqStock.directStockPartsCount, 1);
  assert.equal(eqStock.materials[0].hasDirectStock, true);
  assert.equal(eqStock.materials[0].currentStockQty, 5);
  assert.equal(eqStock.compatibleStockItems.length, 1, 'Deve encontrar stock compatível por VOLVO EC210');
  assert.equal(eqStock.compatibleStockItems[0].partNumber, 'FLT-COMP-1');
  assert.equal(eqStock.hasPendingRda, false);

  assert.ok(eqPend, 'EQ-PEND deve existir');
  assert.equal(eqPend.hasPendingRda, true, 'EQ-PEND deve sinalizar RDA ainda não recebida');
  assert.equal(eqPend.pendingRdaCount, 1);
  assert.equal(eqPend.qtyPending, 3, 'Deve calcular 3 por receber (4 - 1)');
  assert.equal(eqPend.rdas[0].isPending, true);
  assert.equal(eqPend.rdas[0].poNo, 'PO-900');
  assert.equal(eqPend.otherCategoriesStockCount, 1, 'Deve avisar que existe 1 peça em stock noutra categoria');
  assert.equal(eqPend.otherCategoriesPendingRdaCount, 1, 'Deve avisar que existe 1 RDA pendente noutra categoria');
});

console.log(`\nResultado: ${passed} passaram, ${failed} falharam.`);
if (failed > 0) {
  process.exit(1);
}
