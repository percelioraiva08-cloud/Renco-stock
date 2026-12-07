/**
 * Utilitário de Validação e Sincronização Dedicada por Armazém (Pemba, Afungi, Maputo)
 * Garante que o webAppUrl de cada armazém (especialmente o Armazém Maputo) seja validado,
 * injetado corretamente nas definições administrativas e persistido.
 */

import { WarehouseWebAppUrls, getSavedWarehouseWebAppUrls, saveWarehouseWebAppUrls } from '../services/sheetsService';

export interface WarehouseValidationResult {
  warehouse: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  url: string;
  isValid: boolean;
  message: string;
}

/**
 * Valida se um URL do Google Apps Script segue o formato correto do Google Apps Script Web App (/exec)
 */
export function validateAppsScriptUrl(url: string): { isValid: boolean; message: string } {
  if (!url || !url.trim()) {
    return { isValid: false, message: 'URL do Apps Script não fornecido.' };
  }
  const trimmed = url.trim();
  if (!trimmed.includes('script.google.com/macros/s/') || !trimmed.endsWith('/exec')) {
    return {
      isValid: false,
      message: 'Formato inválido. O URL deve terminar em /exec e conter script.google.com/macros/s/',
    };
  }
  return { isValid: true, message: 'Formato de URL válido para sincronização.' };
}

/**
 * Valida a configuração completa dos armazéns (Pemba, Afungi, Maputo), com foco especial no Armazém Maputo
 */
export function validateAllWarehouseUrls(): {
  results: WarehouseValidationResult[];
  allValid: boolean;
  maputoConfigured: boolean;
} {
  const urls = getSavedWarehouseWebAppUrls();
  const warehouses: ('PEMBA' | 'AFUNGI' | 'MAPUTO')[] = ['PEMBA', 'AFUNGI', 'MAPUTO'];

  const results: WarehouseValidationResult[] = warehouses.map((wh) => {
    const url = urls[wh] || '';
    const validation = validateAppsScriptUrl(url);
    return {
      warehouse: wh,
      url,
      isValid: validation.isValid,
      message: validation.message,
    };
  });

  const maputoItem = results.find((r) => r.warehouse === 'MAPUTO');
  const maputoConfigured = Boolean(maputoItem && maputoItem.isValid);
  const allValid = results.every((r) => r.isValid);

  return {
    results,
    allValid,
    maputoConfigured,
  };
}

/**
 * Injeta ou atualiza com segurança o URL do Google Apps Script dedicado ao Armazém Maputo
 */
export function injectMaputoWarehouseUrl(url: string): boolean {
  const validation = validateAppsScriptUrl(url);
  if (!validation.isValid) return false;

  const current = getSavedWarehouseWebAppUrls();
  const updated: WarehouseWebAppUrls = {
    ...current,
    MAPUTO: url.trim(),
  };
  saveWarehouseWebAppUrls(updated);
  return true;
}

/**
 * Valida e extrai o ID específico da folha Google Sheets (ou URL completa) para o Armazém Maputo
 */
export function validateSpreadsheetId(input: string): { isValid: boolean; spreadsheetId: string; message: string } {
  if (!input || !input.trim()) {
    return { isValid: false, spreadsheetId: '', message: 'ID da folha ou URL do Google Sheets não fornecido.' };
  }
  const trimmed = input.trim();
  let spreadsheetId = trimmed;

  if (trimmed.includes('docs.google.com/spreadsheets/d/')) {
    const match = trimmed.match(/\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      spreadsheetId = match[1];
    } else {
      return { isValid: false, spreadsheetId: '', message: 'URL do Google Sheets inválido (não foi possível extrair o ID).' };
    }
  }

  if (spreadsheetId.length < 20 || !/^[a-zA-Z0-9-_]+$/.test(spreadsheetId)) {
    return {
      isValid: false,
      spreadsheetId,
      message: 'ID da folha Google Sheets inválido. Deve conter pelo menos 20 caracteres alfanuméricos.',
    };
  }

  return {
    isValid: true,
    spreadsheetId,
    message: 'ID da folha Google Sheets do Armazém Maputo válido e isolado.',
  };
}
