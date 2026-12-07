import { EquipamentoRecord, SaidaRecord, StockItem } from '../types';
import {
  buildEquipamentoSearchIndex,
  buildStockSearchIndex,
  findLastSaidaForEquipment,
  normalizeSearchCode,
  searchEquipamentosSmart,
  searchStocksSmart,
  splitHighlightSegments,
} from './smartSearch';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`FALHA NO TESTE: ${message}`);
  }
}

function makeStock(partial: Partial<StockItem> & { pn: string; desc: string; wh?: string; stock?: number; loc?: string }): StockItem {
  return {
    _rowNumber: partial._rowNumber ?? 1,
    'N.S / PART NUMBER': partial.pn,
    'DESCRIPTION / SHORT TEXT': partial.desc,
    CATEGORIA: partial.CATEGORIA || 'FILTERS',
    'UN. M': partial['UN. M'] || 'UN',
    STOCK: partial.stock ?? 5,
    INPUT: partial.INPUT ?? 5,
    OUTPUT: partial.OUTPUT ?? 0,
    STATUS: partial.STATUS || 'STOCK NORMAL',
    LOCATION: partial.loc || (partial.wh === 'AFUNGI' ? 'ARMAZÉM AFUNGI' : 'ARMAZÉM PEMBA'),
    warehouse_id: (partial.wh as any) || 'PEMBA',
    BRAND: partial.BRAND || 'CAT',
    'UNIT PRICE MZN': partial['UNIT PRICE MZN'] ?? 1400,
    'TOTAL PRICE MZN': partial['TOTAL PRICE MZN'] ?? 7000,
    'TOTAL PRICE EUR': partial['TOTAL PRICE EUR'] ?? 100,
    'UNIT PRICE EUR': partial['UNIT PRICE EUR'] ?? 20,
    ...partial,
  };
}

function makeSaida(partial: Partial<SaidaRecord>): SaidaRecord {
  return {
    _rowNumber: partial._rowNumber ?? 1,
    DATE: partial.DATE || '01/01/2026',
    'TYPE OPERATION': partial['TYPE OPERATION'] || 'SAIDA',
    REQUESTOR: partial.REQUESTOR || 'TÉCNICO',
    'PROJECT C.C': partial['PROJECT C.C'] || '8900',
    'FLEET Nº': partial['FLEET Nº'] || '',
    'ASSET Nº': partial['ASSET Nº'] || '',
    'PLATE Nº': partial['PLATE Nº'] || '',
    'ORDEM DE TRABALHO': partial['ORDEM DE TRABALHO'] || '',
    'DESCRIPTION / SHORT TEXT': partial['DESCRIPTION / SHORT TEXT'] || '',
    'N.S / PART NUMBER': partial['N.S / PART NUMBER'] || '',
    BRAND: partial.BRAND || '',
    'UN. M': partial['UN. M'] || 'UN',
    QTD: partial.QTD ?? 1,
    'UNIT PRICE MZN': partial['UNIT PRICE MZN'] ?? 0,
    'TOTAL PRICE MZN': partial['TOTAL PRICE MZN'] ?? 0,
    'UNIT PRICE EUR': partial['UNIT PRICE EUR'] ?? 0,
    'TOTAL PRICE EUR': partial['TOTAL PRICE EUR'] ?? 0,
    OBSERVATIONS: partial.OBSERVATIONS || '',
    ...partial,
  };
}

function makeEquip(partial: Partial<EquipamentoRecord>): EquipamentoRecord {
  return {
    _rowNumber: partial._rowNumber ?? 1,
    'Type Discription': partial['Type Discription'] || 'ESCAVADORA',
    'Fleet Nº': partial['Fleet Nº'] || '',
    'Asset Nº': partial['Asset Nº'] || '',
    Brand: partial.Brand || 'CATERPILLAR',
    Model: partial.Model || '320D',
    'Plate-Nº': partial['Plate-Nº'] || '',
    'Serial-Nº': partial['Serial-Nº'] || '',
    Condition: partial.Condition || 'IN USE',
    'Current Location': partial['Current Location'] || 'PEMBA',
    PROJECT: partial.PROJECT || 'PEMBA',
    LOCATION: partial.LOCATION || '8900 - MANUTENZ',
    'ACTUAL SITUATION': partial['ACTUAL SITUATION'] || 'IN USE',
    ...partial,
  };
}

export function runSmartSearchTests(): { passed: number; total: number } {
  let passed = 0;

  // Normalização
  assert(normalizeSearchCode('A-12 / 3') === 'A123', 'A-12 / 3 deve normalizar para A123');
  assert(normalizeSearchCode('a123') === 'A123', 'a123 deve normalizar para A123');
  assert(normalizeSearchCode('N° 0123') === '0123', 'N° 0123 deve manter zero à esquerda');
  assert(normalizeSearchCode('0123') !== normalizeSearchCode('123'), '0123 e 123 têm de ser diferentes');
  passed++;

  // (a) "1234", "01234", "12345" -> pesquisar "1234" escolhe "1234" primeiro e auto-seleciona "1234"
  {
    const stocks: StockItem[] = [
      makeStock({ _rowNumber: 2, pn: '12345', desc: 'PARAFUSO 12345' }),
      makeStock({ _rowNumber: 3, pn: '01234', desc: 'ANILHA 01234' }),
      makeStock({ _rowNumber: 4, pn: '1234', desc: 'FILTRO EXATO 1234' }),
    ];
    const res = searchStocksSmart(stocks, '1234', { activeWarehouse: 'PEMBA' });
    assert(res.exactMatches.length === 1, '(a) Deve haver exatamente 1 correspondência exata para 1234');
    assert(res.autoSelectItem?.['N.S / PART NUMBER'] === '1234', '(a) Deve preencher com 1234 e nunca 01234 ou 12345');
    assert(res.displayResults[0].item['N.S / PART NUMBER'] === '1234', '(a) 1234 deve ficar em 1º lugar');
    assert(res.tier2StartsWith.some((r) => r.item['N.S / PART NUMBER'] === '12345'), '(a) 12345 deve estar em COMECA_POR');
    assert(res.tier3Contains.some((r) => r.item['N.S / PART NUMBER'] === '01234'), '(a) 01234 deve estar em CONTEM');
    passed++;
  }

  // (b) "A-12 / 3" encontrado ao pesquisar "a123"
  {
    const stocks: StockItem[] = [makeStock({ pn: 'A-12 / 3', desc: 'JUNTA ESPECIAL' })];
    const res = searchStocksSmart(stocks, 'a123');
    assert(res.exactMatches.length === 1, '(b) a123 deve encontrar A-12 / 3 como exato');
    assert(res.autoSelectItem?.['N.S / PART NUMBER'] === 'A-12 / 3', '(b) autoSelectItem deve ser A-12 / 3');
    const segs = splitHighlightSegments('A-12 / 3', 'a123');
    assert(segs.some((s) => s.match), '(b) splitHighlightSegments deve destacar A-12 / 3 para query a123');
    passed++;
  }

  // (c) Zeros à esquerda: se existe "0123", pesquisar "123" NÃO é exato, mas aparece em parecido/contém
  {
    const stocksA: StockItem[] = [makeStock({ pn: '0123', desc: 'VEDANTE 0123' })];
    const resA = searchStocksSmart(stocksA, '123');
    assert(resA.exactMatches.length === 0, '(c1) 123 não deve ser exato para 0123');
    assert(resA.autoSelectItem === null, '(c1) autoSelectItem deve ser null quando só existe 0123');
    assert(resA.showNoExactWarning === true, '(c1) Deve mostrar aviso de sem correspondência exata');
    assert(
      resA.displayResults.some((r) => r.item['N.S / PART NUMBER'] === '0123'),
      '(c1) 0123 deve aparecer nas sugestões parecidas'
    );

    // Inverso: se só existe "123", pesquisar "0123" sugere "123" no nível 4 PARECIDO
    const stocksB: StockItem[] = [makeStock({ pn: '123', desc: 'VEDANTE 123' })];
    const resB = searchStocksSmart(stocksB, '0123');
    assert(resB.exactMatches.length === 0, '(c2) 0123 não deve ser exato para 123');
    assert(resB.tier4Similar.some((r) => r.item['N.S / PART NUMBER'] === '123'), '(c2) 123 deve aparecer no nível PARECIDO');
    passed++;
  }

  // (d) 2000+ artigos: o artigo nº 1850 é encontrado em 1º e instantaneamente
  {
    const manyStocks: StockItem[] = [];
    for (let i = 1; i <= 2200; i++) {
      manyStocks.push(
        makeStock({
          _rowNumber: i,
          pn: `PN-${String(i).padStart(5, '0')}`,
          desc: `MATERIAL INDUSTRIAL ${i}`,
          stock: i % 10,
        })
      );
    }
    const idx = buildStockSearchIndex(manyStocks, { activeWarehouse: 'PEMBA' });
    const t0 = Date.now();
    const res = searchStocksSmart(idx, 'PN-01850');
    const elapsed = Date.now() - t0;
    assert(res.exactMatches.length === 1, '(d) Deve localizar exatamente o artigo 1850 entre 2200 artigos');
    assert(res.displayResults[0].item['N.S / PART NUMBER'] === 'PN-01850', '(d) Artigo 1850 tem de aparecer em 1º');
    assert(res.autoSelectItem?.['N.S / PART NUMBER'] === 'PN-01850', '(d) Artigo 1850 tem de ser selecionado');
    assert(elapsed < 100, `(d) Pesquisa indexada deve ser instantânea (<100ms, levou ${elapsed}ms)`);
    passed++;
  }

  // (e) Leitor de código de barras / colagem com espaços e Enter (\r\n)
  {
    const stocks: StockItem[] = [
      makeStock({ pn: '1R-0716', desc: 'FILTRO DE ÓLEO CAT' }),
      makeStock({ pn: '1R-0716-KIT', desc: 'KIT FILTROS' }),
    ];
    const res = searchStocksSmart(stocks, '  1R-0716 \r\n ');
    assert(res.exactMatches.length === 1, '(e) Scanner com espaços e Enter deve encontrar 1R-0716 exato');
    assert(res.autoSelectItem?.['N.S / PART NUMBER'] === '1R-0716', '(e) Scanner deve auto-selecionar 1R-0716');
    passed++;
  }

  // (f) Fleet "RENTAL" repetido nunca escolhe sozinho e lista todas as ocorrências exatas
  {
    const equips: EquipamentoRecord[] = [
      makeEquip({ equipmentKey: 'COMP:AST1', 'Fleet Nº': 'RENTAL', 'Asset Nº': 'AST-001', 'Plate-Nº': 'AAA-01-MC', PROJECT: 'PEMBA' }),
      makeEquip({ equipmentKey: 'COMP:AST2', 'Fleet Nº': 'RENTAL', 'Asset Nº': 'AST-002', 'Plate-Nº': 'BBB-02-MC', PROJECT: 'AFUNGI' }),
      makeEquip({ equipmentKey: 'COMP:AST3', 'Fleet Nº': 'RENTAL', 'Asset Nº': 'AST-003', 'Plate-Nº': 'CCC-03-MC', PROJECT: 'PEMBA' }),
      makeEquip({ equipmentKey: 'COM1', 'Fleet Nº': 'COM1', 'Asset Nº': 'AST-COM1' }),
    ];
    const res = searchEquipamentosSmart(equips, 'RENTAL', { activeWarehouse: 'PEMBA' });
    assert(res.exactMatches.length === 3, '(f) Deve listar todas as 3 máquinas RENTAL');
    assert(res.hasMultipleExact === true, '(f) hasMultipleExact deve ser true');
    assert(res.autoSelectItem === null, '(f) RENTAL repetido NUNCA pode escolher automaticamente');
    assert(res.displayResults.length === 3, '(f) Quando há múltiplos exatos, mostra só os exatos para desambiguação');
    assert(res.displayResults[0].item.PROJECT === 'PEMBA', '(f) Armazém atual (PEMBA) deve vir primeiro');
    passed++;
  }

  // (g) Mesmo PN em Pemba e Afungi: mostra ambos em EXATO, não auto-preenche, e indica outro armazém
  {
    const pembaItem = makeStock({ _rowNumber: 10, pn: '9Y-4403', desc: 'FILTRO AR', wh: 'PEMBA', loc: 'ARMAZÉM PEMBA - A1', stock: 3 });
    const afungiItem = makeStock({ _rowNumber: 20, pn: '9Y-4403', desc: 'FILTRO AR', wh: 'AFUNGI', loc: 'ARMAZÉM AFUNGI - B2', stock: 12 });
    const multiIndex = buildStockSearchIndex([pembaItem, afungiItem], {
      activeWarehouse: 'PEMBA',
      crossStocks: [pembaItem, afungiItem],
    });
    const res = searchStocksSmart(multiIndex, '9Y-4403', { activeWarehouse: 'PEMBA' });
    assert(res.exactMatches.length === 2, '(g) Deve devolver Pemba e Afungi como exatos');
    assert(res.hasMultipleExact === true, '(g) hasMultipleExact deve ser true');
    assert(res.autoSelectItem === null, '(g) Não pode auto-preencher quando há vários exatos');
    assert(res.displayResults[0].warehouse === 'PEMBA', '(g) Armazém atual (Pemba) deve aparecer em 1º');
    assert(res.displayResults[1].warehouse === 'AFUNGI', '(g) Afungi deve aparecer em 2º');
    assert(
      res.displayResults[0].otherWarehouses.some((o) => o.warehouse === 'AFUNGI' && o.qty === 12),
      '(g) Deve indicar que também existe no Afungi: 12 un'
    );
    passed++;
  }

  // (h) Texto inexistente não preenche campos automaticamente e erro de 1 carácter entra em PARECIDO
  {
    const stocks: StockItem[] = [
      makeStock({ pn: '1R-0716', desc: 'FILTRO ÓLEO' }),
      makeStock({ pn: '320-4500', desc: 'BOMBA ÁGUA' }),
    ];
    const notFound = searchStocksSmart(stocks, 'ZZ-9999');
    assert(notFound.exactMatches.length === 0, '(h1) ZZ-9999 não tem exato');
    assert(notFound.autoSelectItem === null, '(h1) autoSelectItem deve ser null');
    assert(notFound.showNoExactWarning === true, '(h1) Deve mostrar aviso de sem correspondência exata');

    const typo = searchStocksSmart(stocks, '1R-0718');
    assert(typo.exactMatches.length === 0, '(h2) 1R-0718 não é exato para 1R-0716');
    assert(typo.autoSelectItem === null, '(h2) Erro de 1 dígito não auto-preenche');
    assert(typo.tier4Similar.some((r) => r.item['N.S / PART NUMBER'] === '1R-0716'), '(h2) 1R-0716 deve aparecer em PARECIDO (distância 1)');

    const transposed = searchStocksSmart(stocks, '1R-7016');
    assert(transposed.tier4Similar.some((r) => r.item['N.S / PART NUMBER'] === '1R-0716'), '(h3) Transposição 7016/0716 deve aparecer em PARECIDO');
    passed++;
  }

  // (i) "Última saída do equipamento" para COM1 nunca mistura COM10 ou COM11, e Lookup não confunde COM1 com COM10
  {
    const equips: EquipamentoRecord[] = [
      makeEquip({ _rowNumber: 1, equipmentKey: 'COM10', 'Fleet Nº': 'COM10', 'Asset Nº': 'AST-COM10' }),
      makeEquip({ _rowNumber: 2, equipmentKey: 'COM11', 'Fleet Nº': 'COM11', 'Asset Nº': 'AST-COM11' }),
      makeEquip({ _rowNumber: 3, equipmentKey: 'COM1', 'Fleet Nº': 'COM1', 'Asset Nº': 'AST-COM1' }),
    ];
    const eqIdx = buildEquipamentoSearchIndex(equips);
    const searchCom1 = searchEquipamentosSmart(eqIdx, 'COM1');
    assert(searchCom1.exactMatches.length === 1, '(i1) COM1 deve ter exatamente 1 match exato');
    assert(searchCom1.autoSelectItem?.['Fleet Nº'] === 'COM1', '(i1) COM1 tem de selecionar COM1 e não COM10');

    // Se COM1 NÃO existir, procurar COM1 NÃO pode auto-selecionar COM10!
    const onlyCom10 = searchEquipamentosSmart([equips[0], equips[1]], 'COM1');
    assert(onlyCom10.exactMatches.length === 0, '(i2) Sem COM1, exactMatches deve ser 0');
    assert(onlyCom10.autoSelectItem === null, '(i2) Sem COM1, autoSelectItem deve ser null (nunca COM10!)');
    assert(onlyCom10.tier2StartsWith.length === 2, '(i2) COM10 e COM11 devem aparecer em COMECA_POR');

    // Última saída: COM1 tem saída em 10/01/2026; COM10 tem saída mais recente em 20/02/2026
    const saidas: SaidaRecord[] = [
      makeSaida({
        _rowNumber: 10,
        DATE: '20/02/2026',
        'FLEET Nº': 'COM10',
        'ASSET Nº': 'AST-COM10',
        'DESCRIPTION / SHORT TEXT': 'FILTRO COM10 RECENTE',
        'N.S / PART NUMBER': 'PN-10',
        QTD: 2,
      }),
      makeSaida({
        _rowNumber: 11,
        DATE: '15/02/2026',
        'FLEET Nº': 'COM11',
        'ASSET Nº': 'AST-COM11',
        'DESCRIPTION / SHORT TEXT': 'OLEO COM11',
        'N.S / PART NUMBER': 'PN-11',
        QTD: 4,
      }),
      makeSaida({
        _rowNumber: 12,
        DATE: '10/01/2026',
        'FLEET Nº': 'COM1',
        'ASSET Nº': 'AST-COM1',
        'DESCRIPTION / SHORT TEXT': 'CORREIA COM1',
        'N.S / PART NUMBER': 'PN-01',
        QTD: 1,
      }),
    ];
    const lastCom1 = findLastSaidaForEquipment(saidas, equips[2]);
    assert(lastCom1.matchCount === 1, '(i3) COM1 deve ter exatamente 1 saída associada (nunca COM10/COM11)');
    assert(lastCom1.lastSaida?.['FLEET Nº'] === 'COM1', '(i3) A última saída de COM1 tem de pertencer a COM1');
    assert(lastCom1.lastSaida?.['DESCRIPTION / SHORT TEXT'] === 'CORREIA COM1', '(i3) Descrição deve ser CORREIA COM1');

    // Se pesquisar por referência parcial { fleetNo: 'COM1' } sem COM1 nas saídas de COM10:
    const lastCom1Missing = findLastSaidaForEquipment(saidas.slice(0, 2), { fleetNo: 'COM1' });
    assert(lastCom1Missing.lastSaida === null, '(i4) COM1 sem saídas não pode apanhar saídas de COM10/COM11');
    passed++;
  }

  return { passed, total: 9 };
}

// Execução direta via CLI (`npx tsx src/utils/smartSearch.test.ts`)
const isCli =
  typeof process !== 'undefined' &&
  Array.isArray((process as any).argv) &&
  String((process as any).argv[1] || '').includes('smartSearch.test');

if (isCli) {
  const res = runSmartSearchTests();
  console.log(`✅ smartSearch.test.ts: ${res.passed}/${res.total} grupos de testes passaram com sucesso!`);
}
