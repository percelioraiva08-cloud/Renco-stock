/// <reference lib="webworker" />

import {
  computeEquipmentPartsReport,
  EquipmentPartsFilters,
  EquipmentPartsReportResult,
} from '../utils/equipmentPartsReport';
import { SheetsDatabase, WarehouseContext } from '../types';

export interface EquipmentPartsWorkerRequest {
  id: number;
  database: Partial<SheetsDatabase>;
  filters: EquipmentPartsFilters;
  activeWarehouseContext: WarehouseContext | string;
}

export interface EquipmentPartsWorkerResponse {
  id: number;
  result?: EquipmentPartsReportResult;
  error?: string;
}

self.onmessage = (event: MessageEvent<EquipmentPartsWorkerRequest>) => {
  const { id, database, filters, activeWarehouseContext } = event.data;
  try {
    const result = computeEquipmentPartsReport(database, filters, activeWarehouseContext);
    const response: EquipmentPartsWorkerResponse = { id, result };
    self.postMessage(response);
  } catch (err: any) {
    const response: EquipmentPartsWorkerResponse = {
      id,
      error: err?.message || 'Erro ao calcular relatório de peças por equipamento',
    };
    self.postMessage(response);
  }
};
