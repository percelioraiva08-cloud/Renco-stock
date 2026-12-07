/**
 * Serviço de Sincronização com Firebase Firestore - DESATIVADO
 * O aplicativo opera 100% no modo local/Express sem dependência do Firebase.
 */

import { SheetsDatabase, AppUser } from '../types';

export interface FirebaseConnectionStatus {
  connected: boolean;
  authenticated: boolean;
  userEmail?: string;
  projectId: string;
  databaseId: string;
  error?: string;
}

class FirebaseSyncService {
  public async testConnectionOnBoot(): Promise<FirebaseConnectionStatus> {
    return this.getConnectionStatus();
  }

  public async ensureAuthenticated(_appUser?: AppUser | null): Promise<any> {
    return null;
  }

  public getConnectionStatus(): FirebaseConnectionStatus {
    return {
      connected: false,
      authenticated: false,
      projectId: 'desativado',
      databaseId: 'desativado',
      error: 'Integração com Firebase desativada.',
    };
  }

  public async updateWarehouseSyncState(
    _warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
    _metrics: { stocksCount: number; entradasCount: number; saidasCount: number; rdaCount: number }
  ): Promise<boolean> {
    return true;
  }

  public async syncLocalDataToFirestore(
    warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
    _localDb: SheetsDatabase
  ): Promise<{ success: boolean; count: number; error?: string }> {
    return { success: true, count: 0 };
  }

  public subscribeToWarehouseChanges(
    _warehouseId: 'PEMBA' | 'AFUNGI' | 'MAPUTO',
    _onData: (data: any[]) => void
  ): () => void {
    return () => {};
  }
}

export const firebaseSyncService = new FirebaseSyncService();
