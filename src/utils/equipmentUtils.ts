import { EquipamentoRecord, SheetsDatabase } from '../types';

/**
 * Catálogo Base de Frotas & Equipamentos do Projeto 8900 (Renco Pemba)
 * Fornece referências padrão para máquinas pesadas, viaturas de apoio, geradores e empilhadores.
 */
export const DEFAULT_RENCO_EQUIPAMENTOS: EquipamentoRecord[] = [
  {
    _rowNumber: 2,
    'Type Discription': 'ESCAVADORA HIDRÁULICA',
    'Fleet Nº': 'FLT-001',
    'Asset Nº': 'AST-1001',
    'Brand': 'CATERPILLAR',
    'Model': '320D',
    'Plate-Nº': 'AAA-101-MC',
    'Serial-Nº': 'CAT0320D89001',
    'NºMotor': 'ENG-CAT-320',
    'Year': 2021,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Estaleiro 8900',
  },
  {
    _rowNumber: 3,
    'Type Discription': 'BULLDOZER / TRATOR DE ESTEIRAS',
    'Fleet Nº': 'FLT-002',
    'Asset Nº': 'AST-1002',
    'Brand': 'CATERPILLAR',
    'Model': 'D6R',
    'Plate-Nº': 'AAA-102-MC',
    'Serial-Nº': 'CAT0D6R89002',
    'NºMotor': 'ENG-CAT-D6R',
    'Year': 2020,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Estaleiro 8900',
  },
  {
    _rowNumber: 4,
    'Type Discription': 'RETROESCAVADORA',
    'Fleet Nº': 'FLT-003',
    'Asset Nº': 'AST-1003',
    'Brand': 'JCB',
    'Model': '3CX',
    'Plate-Nº': 'AAA-103-MC',
    'Serial-Nº': 'JCB3CX89003',
    'NºMotor': 'ENG-JCB-3CX',
    'Year': 2022,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Estaleiro 8900',
  },
  {
    _rowNumber: 5,
    'Type Discription': 'PÁ CARREGADORA',
    'Fleet Nº': 'FLT-004',
    'Asset Nº': 'AST-1004',
    'Brand': 'CATERPILLAR',
    'Model': '950H',
    'Plate-Nº': 'AAA-104-MC',
    'Serial-Nº': 'CAT0950H89004',
    'NºMotor': 'ENG-CAT-950',
    'Year': 2021,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Estaleiro 8900',
  },
  {
    _rowNumber: 6,
    'Type Discription': 'CAMIÃO BASCULANTE / DUMPER',
    'Fleet Nº': 'FLT-005',
    'Asset Nº': 'AST-1005',
    'Brand': 'MAN',
    'Model': 'TGS 33.400',
    'Plate-Nº': 'AAA-105-MC',
    'Serial-Nº': 'MANTGS89005',
    'NºMotor': 'ENG-MAN-400',
    'Year': 2021,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Obra 8900',
  },
  {
    _rowNumber: 7,
    'Type Discription': 'CAMIÃO CISTERNA / ÁGUA',
    'Fleet Nº': 'FLT-006',
    'Asset Nº': 'AST-1006',
    'Brand': 'IVECO',
    'Model': 'TRAKKER 380',
    'Plate-Nº': 'AAA-106-MC',
    'Serial-Nº': 'IVECOTRK89006',
    'NºMotor': 'ENG-IVC-380',
    'Year': 2020,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Yard / Obra 8900',
  },
  {
    _rowNumber: 8,
    'Type Discription': 'EMPILHADOR DIESEL',
    'Fleet Nº': 'FLT-007',
    'Asset Nº': 'AST-1007',
    'Brand': 'TOYOTA',
    'Model': '8FD30',
    'Plate-Nº': 'AAA-107-MC',
    'Serial-Nº': 'TOY8FD89007',
    'NºMotor': 'ENG-TOY-8FD',
    'Year': 2022,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Armazém Pemba',
  },
  {
    _rowNumber: 9,
    'Type Discription': 'VIATURA DE APOIO / PICKUP',
    'Fleet Nº': 'FLT-008',
    'Asset Nº': 'AST-1008',
    'Brand': 'TOYOTA',
    'Model': 'HILUX 4X4 2.8 GD-6',
    'Plate-Nº': 'ABC-108-MC',
    'Serial-Nº': 'TOYHILUX89008',
    'NºMotor': 'ENG-1GD-FTV',
    'Year': 2023,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Pemba Base / Armazém',
  },
  {
    _rowNumber: 10,
    'Type Discription': 'GERADOR DIESEL PRINCIPAL',
    'Fleet Nº': 'FLT-009',
    'Asset Nº': 'AST-1009',
    'Brand': 'CUMMINS',
    'Model': 'C250 D5',
    'Plate-Nº': 'EST-GEN-01',
    'Serial-Nº': 'CUMC25089009',
    'NºMotor': 'ENG-QSL9-G5',
    'Year': 2021,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Central Geradores Pemba',
  },
  {
    _rowNumber: 11,
    'Type Discription': 'AUTO-BETONEIRA',
    'Fleet Nº': 'FLT-010',
    'Asset Nº': 'AST-1010',
    'Brand': 'MERCEDES-BENZ',
    'Model': 'ACTROS 3332',
    'Plate-Nº': 'AAA-110-MC',
    'Serial-Nº': 'MBZACT89010',
    'NºMotor': 'ENG-OM501LA',
    'Year': 2020,
    'Condition': 'OPERACIONAL',
    'Current Location': 'Central Betão 8900',
  },
];

/**
 * Limpa strings e descarta placeholders nulos como "-", "N/A", "NONE", "0"
 */
function cleanVal(str: any): string {
  if (str === null || str === undefined) return '';
  const s = String(str).trim();
  const lower = s.toLowerCase();
  if (lower === '' || lower === '-' || lower === '--' || lower === 'n/a' || lower === 'null' || lower === 'undefined' || lower === 'none' || lower === '0') {
    return '';
  }
  return s;
}

/**
 * Extrai, unifica e enriquece a lista de equipamentos a partir de TODA a base de dados:
 * 1. Aba EQU.PB-AF (se presente)
 * 2. Registos de Saídas (SAIDA)
 * 3. Registos de Entradas (ENTRADAS)
 * 4. Registos de Requisições (RDA)
 * 5. Registos de Stock (STOCKS)
 * 6. Catálogo padrão se nada estiver cadastrado
 */
export function extractEquipamentosFromDatabase(db: Partial<SheetsDatabase> | null | undefined): EquipamentoRecord[] {
  if (!db) return DEFAULT_RENCO_EQUIPAMENTOS;

  const map = new Map<string, EquipamentoRecord>();

  // 1. Processa a lista explícita de equipamentos da aba EQU.PB-AF
  if (Array.isArray(db.equipamentos) && db.equipamentos.length > 0) {
    db.equipamentos.forEach((eq, idx) => {
      const fleet = cleanVal(eq['Fleet Nº']);
      const asset = cleanVal(eq['Asset Nº']);
      const plate = cleanVal(eq['Plate-Nº']);
      const brand = cleanVal(eq['Brand']);
      const model = cleanVal(eq['Model']);
      const typeDisc = cleanVal(eq['Type Discription']);

      const primaryKey = fleet.toUpperCase() || asset.toUpperCase() || plate.toUpperCase() || `EQUIP_${idx + 1}`;
      if (!primaryKey) return;

      map.set(primaryKey, {
        _rowNumber: eq._rowNumber || idx + 2,
        'Type Discription': typeDisc || 'Equipamento / Máquina',
        'Nº RDA': cleanVal(eq['Nº RDA']),
        'Fleet Nº': fleet || primaryKey,
        'Asset Nº': asset,
        'Brand': brand,
        'Model': model,
        'Plate-Nº': plate,
        'Serial-Nº': cleanVal(eq['Serial-Nº']),
        'NºMotor': cleanVal(eq['NºMotor']),
        'Year': eq['Year'] || '',
        'Condition': cleanVal(eq['Condition']) || 'OPERACIONAL',
        'Current Location': cleanVal(eq['Current Location']) || 'Pemba / Projeto 8900',
      });
    });
  }

  // 2. Extrai e enriquece a partir do histórico de SAÍDAS
  if (Array.isArray(db.saidas)) {
    db.saidas.forEach((s, idx) => {
      const fleet = cleanVal(s['FLEET Nº']);
      const asset = cleanVal(s['ASSET Nº']);
      const plate = cleanVal(s['PLATE Nº']);
      const brand = cleanVal(s['MACHINE BRAND'] || s['BRAND']);
      const model = cleanVal(s['MODEL']);

      if (!fleet && !asset && !plate) return;

      const key = (fleet || asset || plate).toUpperCase();
      const existing = map.get(key);

      if (existing) {
        if (!existing['Asset Nº'] && asset) existing['Asset Nº'] = asset;
        if (!existing['Plate-Nº'] && plate) existing['Plate-Nº'] = plate;
        if (!existing['Brand'] && brand) existing['Brand'] = brand;
        if (!existing['Model'] && model) existing['Model'] = model;
      } else {
        map.set(key, {
          _rowNumber: map.size + 2,
          'Type Discription': brand ? `Máquina / Viatura ${brand}` : 'Frota / Equipamento',
          'Fleet Nº': fleet || key,
          'Asset Nº': asset,
          'Plate-Nº': plate,
          'Brand': brand,
          'Model': model,
          'Condition': 'OPERACIONAL',
          'Current Location': 'Pemba / Projeto 8900',
        });
      }
    });
  }

  // 3. Extrai e enriquece a partir do histórico de ENTRADAS
  if (Array.isArray(db.entradas)) {
    db.entradas.forEach((e) => {
      const fleet = cleanVal(e['FLEET Nº']);
      const asset = cleanVal(e['ASSET Nº']);
      const brand = cleanVal(e['BRAND']);
      const machineBrandModel = cleanVal(e['MACHINE BRAND & MODEL']);
      const typeOfEquipment = cleanVal(e['TYPE OF EQUIPMENT']);

      if (!fleet && !asset && !machineBrandModel) return;

      const key = (fleet || asset || machineBrandModel).toUpperCase();
      const existing = map.get(key);

      if (existing) {
        if (!existing['Asset Nº'] && asset) existing['Asset Nº'] = asset;
        if (!existing['Brand'] && brand) existing['Brand'] = brand;
        if (!existing['Type Discription'] && typeOfEquipment) existing['Type Discription'] = typeOfEquipment;
      } else if (fleet || asset) {
        map.set(key, {
          _rowNumber: map.size + 2,
          'Type Discription': typeOfEquipment || 'Equipamento / Máquina',
          'Fleet Nº': fleet || key,
          'Asset Nº': asset,
          'Brand': brand || machineBrandModel,
          'Model': machineBrandModel && brand ? machineBrandModel.replace(brand, '').trim() : '',
          'Condition': 'OPERACIONAL',
          'Current Location': 'Pemba / Projeto 8900',
        });
      }
    });
  }

  // 4. Extrai e enriquece a partir do histórico de RDA
  if (Array.isArray(db.rda)) {
    db.rda.forEach((r) => {
      const fleet = cleanVal(r['FLEET Nº']);
      const asset = cleanVal(r['ASSET Nº']);
      const brand = cleanVal(r['BRAND']);
      const machineBrandModel = cleanVal(r['MACHINE BRAND & MODEL']);
      const typeOfEquipment = cleanVal(r['TYPE OF EQUIPMENT']);

      if (!fleet && !asset) return;

      const key = (fleet || asset).toUpperCase();
      const existing = map.get(key);

      if (existing) {
        if (!existing['Asset Nº'] && asset) existing['Asset Nº'] = asset;
        if (!existing['Brand'] && brand) existing['Brand'] = brand;
        if (!existing['Type Discription'] && typeOfEquipment) existing['Type Discription'] = typeOfEquipment;
      } else {
        map.set(key, {
          _rowNumber: map.size + 2,
          'Type Discription': typeOfEquipment || 'Equipamento / Frota RDA',
          'Fleet Nº': fleet || key,
          'Asset Nº': asset,
          'Brand': brand || machineBrandModel,
          'Model': machineBrandModel && brand ? machineBrandModel.replace(brand, '').trim() : '',
          'Condition': 'OPERACIONAL',
          'Current Location': 'Pemba / Projeto 8900',
        });
      }
    });
  }

  // 5. Se mesmo assim nada foi encontrado, retorna a frota padrão do armazém Pemba
  if (map.size === 0) {
    return DEFAULT_RENCO_EQUIPAMENTOS;
  }

  return Array.from(map.values());
}

/**
 * Procura equipamentos por termo de busca (Fleet, Asset, Matrícula, Marca, Modelo, Tipo)
 */
export function searchEquipamentos(
  equipamentos: EquipamentoRecord[],
  query: string
): EquipamentoRecord[] {
  const cleanQ = (query || '').trim().toLowerCase();
  if (!cleanQ) return equipamentos;

  const cleanNoPunct = cleanQ.replace(/[\s\-_/.]/g, '');

  return equipamentos.filter((eq) => {
    const fleet = String(eq['Fleet Nº'] || '').toLowerCase();
    const asset = String(eq['Asset Nº'] || '').toLowerCase();
    const plate = String(eq['Plate-Nº'] || '').toLowerCase();
    const brand = String(eq['Brand'] || '').toLowerCase();
    const model = String(eq['Model'] || '').toLowerCase();
    const typeDisc = String(eq['Type Discription'] || '').toLowerCase();
    const serial = String(eq['Serial-Nº'] || '').toLowerCase();

    // Match direto
    if (
      fleet.includes(cleanQ) ||
      asset.includes(cleanQ) ||
      plate.includes(cleanQ) ||
      brand.includes(cleanQ) ||
      model.includes(cleanQ) ||
      typeDisc.includes(cleanQ) ||
      serial.includes(cleanQ)
    ) {
      return true;
    }

    // Match sem pontuação
    const fleetClean = fleet.replace(/[\s\-_/.]/g, '');
    const assetClean = asset.replace(/[\s\-_/.]/g, '');
    const plateClean = plate.replace(/[\s\-_/.]/g, '');

    if (
      (fleetClean && fleetClean.includes(cleanNoPunct)) ||
      (assetClean && assetClean.includes(cleanNoPunct)) ||
      (plateClean && plateClean.includes(cleanNoPunct))
    ) {
      return true;
    }

    return false;
  });
}
