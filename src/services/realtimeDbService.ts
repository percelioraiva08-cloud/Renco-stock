/**
 * Serviço de Conexão com Firebase Realtime Database - DESATIVADO
 * O aplicativo agora opera 100% no modo local e servidor Express nativo sem Firebase.
 */

import { SheetsDatabase } from '../types';

export class RealtimeDbService {
  public getSavedUrl(): string {
    return '';
  }

  public saveUrl(_url: string): string {
    return '';
  }

  public isAutoSyncEnabled(): boolean {
    return false;
  }

  public setAutoSync(_enabled: boolean): void {}

  public async testConnection(): Promise<{ ok: boolean; message: string }> {
    return {
      ok: false,
      message: 'Integração com Firebase Realtime Database desativada.',
    };
  }

  public async syncWarehouseData(
    warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
    _dbData: SheetsDatabase
  ): Promise<{ success: boolean; count: number; message: string }> {
    return {
      success: true,
      count: 0,
      message: `Armazém ${warehouseId} a operar em modo nativo local (sem Firebase).`,
    };
  }

  public async fetchWarehouseData(_warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO'): Promise<{ success: boolean; data?: any; message?: string }> {
    return { success: false, message: 'Firebase desativado.' };
  }
}

export const realtimeDbService = new RealtimeDbService();
