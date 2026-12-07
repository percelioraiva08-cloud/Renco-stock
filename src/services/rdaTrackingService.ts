import {
  TrackingAuditLog,
  TrackingConnectionTestResult,
  TrackingManager,
  TrackingProfile,
  TrackingRdasResponse,
  TrackingScopeOptions,
  TrackingSheetConfigInfo,
} from '../types/rdaTracking';

// Tokens stay strictly in JS memory (never written to localStorage or sessionStorage)
let trackingBearerToken: string | null = null;
let trackingProfile: TrackingProfile | null = null;
let trackingExpiresAt: number = 0;

type SessionChangeListener = (profile: TrackingProfile | null, reason?: string) => void;
const listeners = new Set<SessionChangeListener>();

function notifyListeners(reason?: string): void {
  listeners.forEach((fn) => {
    try {
      fn(trackingProfile, reason);
    } catch {}
  });
}

export function subscribeTrackingSession(listener: SessionChangeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTrackingSessionProfile(): TrackingProfile | null {
  if (!trackingBearerToken || !trackingProfile) return null;
  if (trackingExpiresAt && Date.now() > trackingExpiresAt) {
    clearTrackingSession('Sessão expirada.');
    return null;
  }
  return trackingProfile;
}

export function hasTrackingToken(): boolean {
  return Boolean(trackingBearerToken && trackingProfile);
}

export function clearTrackingSession(reason?: string): void {
  trackingBearerToken = null;
  trackingProfile = null;
  trackingExpiresAt = 0;
  notifyListeners(reason);
}

async function apiFetch<T = any>(
  endpoint: string,
  options: RequestInit = {},
  requireAuth = true
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (requireAuth && trackingBearerToken) {
    headers.Authorization = `Bearer ${trackingBearerToken}`;
  }

  let res: Response;
  try {
    res = await fetch(`/api/rda-tracking${endpoint}`, {
      ...options,
      headers,
    });
  } catch {
    throw new Error('Sem ligação à internet ou servidor indisponível. Verifique a rede e tente novamente.');
  }

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Resposta inválida do servidor (HTTP ${res.status}).`);
  }

  if (res.status === 401 && requireAuth) {
    const code = data?.code || 'UNAUTHORIZED';
    const message = data?.error || 'Sessão encerrada ou expirada.';
    clearTrackingSession(message);
    const err: any = new Error(message);
    err.code = code;
    err.status = 401;
    throw err;
  }

  if (!res.ok || data?.success === false) {
    const err: any = new Error(data?.error || `Erro ao processar pedido (HTTP ${res.status}).`);
    err.code = data?.code;
    err.status = res.status;
    err.retryAfterSeconds = data?.retryAfterSeconds;
    throw err;
  }

  return data as T;
}

export const rdaTrackingService = {
  // Responsável de Rastreio login
  async loginResponsavel(identifier: string, password: string): Promise<TrackingProfile> {
    const data = await apiFetch<{
      success: boolean;
      token: string;
      expiresAt: number;
      profile: TrackingProfile;
    }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      },
      false
    );

    trackingBearerToken = data.token;
    trackingProfile = data.profile;
    trackingExpiresAt = data.expiresAt;
    notifyListeners();
    return data.profile;
  },

  // Admin login to mint server-verified Bearer token
  async loginAdmin(username: string, password: string): Promise<TrackingProfile> {
    const data = await apiFetch<{
      success: boolean;
      token: string;
      expiresAt: number;
      profile: TrackingProfile;
    }>(
      '/auth/admin-login',
      {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      },
      false
    );

    trackingBearerToken = data.token;
    trackingProfile = data.profile;
    trackingExpiresAt = data.expiresAt;
    notifyListeners();
    return data.profile;
  },

  async logout(): Promise<void> {
    try {
      if (trackingBearerToken) {
        await apiFetch('/auth/logout', { method: 'POST' }, true);
      }
    } catch {
      // ignore network error on logout
    } finally {
      clearTrackingSession();
    }
  },

  async checkSession(): Promise<TrackingProfile | null> {
    if (!trackingBearerToken) return null;
    try {
      const data = await apiFetch<{
        success: boolean;
        expiresAt: number;
        profile: TrackingProfile;
      }>('/me', { method: 'GET' }, true);
      trackingProfile = data.profile;
      trackingExpiresAt = data.expiresAt;
      return data.profile;
    } catch {
      return null;
    }
  },

  async fetchRdas(forceRefresh = false): Promise<TrackingRdasResponse> {
    const query = forceRefresh ? '?refresh=1' : '';
    const response = await apiFetch<TrackingRdasResponse>(`/rdas${query}`, { method: 'GET' }, true);

    try {
      const rdaGroups = response.rdas || [];
      const allRows = rdaGroups.flatMap((g) => g.items || []);
      const columnsToInspect: Array<{ col: string; label: string; key: string }> = [
        { col: 'A', label: 'RDA DATE', key: 'rdaDate' },
        { col: 'B', label: 'Nº RDA', key: 'rdaNo' },
        { col: 'C', label: 'REQUESTOR', key: 'requestor' },
        { col: 'D', label: 'PO Nº', key: 'poNo' },
        { col: 'E', label: 'PO DATE', key: 'poDate' },
        { col: 'F', label: 'PROJECT', key: 'project' },
        { col: 'G', label: 'DAYS OF WAITING PO', key: 'daysWaitingPo' },
        { col: 'H', label: 'ASSET Nº', key: 'assetNo' },
        { col: 'I', label: 'SUPPLIER APROV', key: 'supplierAprov' },
        { col: 'J', label: 'PREV ENTREGA', key: 'prevEntrega' },
        { col: 'K', label: 'ENTRADA W.H MAPUTO', key: 'entradaMaputo' },
        { col: 'L', label: 'ENTRADA W.H ITALY', key: 'entradaItaly' },
        { col: 'M', label: 'ENTRADA W.H PEMBA', key: 'entradaPemba' },
        { col: 'N', label: 'PREV VENCIDA', key: 'prevVencida' },
        { col: 'O', label: 'STATUS', key: 'status' },
      ];

      const columnStats: Record<string, { filled: number; empty: number; emptyPct: number; completelyEmpty: boolean }> = {};
      const completelyEmptyColumns: string[] = [];

      for (const c of columnsToInspect) {
        let filled = 0;
        let empty = 0;
        for (const row of allRows as any[]) {
          const val = row?.[c.key];
          const isNumericMetric = (c.key === 'daysWaitingPo' || c.key === 'prevVencida') && typeof val === 'number';
          if (!isNumericMetric && (val === undefined || val === null || String(val).trim() === '' || String(val).trim() === '-')) {
            empty++;
          } else {
            filled++;
          }
        }
        const total = allRows.length;
        const completelyEmpty = total > 0 && filled === 0;
        const tag = `${c.col}: ${c.label}`;
        columnStats[tag] = {
          filled,
          empty,
          emptyPct: total > 0 ? Math.round((empty / total) * 100) : 100,
          completelyEmpty,
        };
        if (completelyEmpty) completelyEmptyColumns.push(tag);
      }

      console.log('[RDA Sync | RASTREIO RDA | Client] Payload recebido da aba RASTREIO RDA:', {
        forceRefresh,
        source: response.source,
        sheetName: response.sheetName,
        fetchedAt: response.fetchedAt,
        warning: response.warning || null,
        totalRdas: response.totalRdas ?? rdaGroups.length,
        totalLines: response.totalLines ?? allRows.length,
        availableStatuses: response.availableStatuses,
        emptyColumnsDetection: {
          completelyEmptyColumns,
          columnStats,
        },
        sampleRowsFirst3: allRows.slice(0, 3),
        rawPayloadKeys: Object.keys(response || {}),
      });
    } catch {}

    return response;
  },

  async updateRdaTracking(payload: {
    rdaNo: string;
    poNo?: string;
    rowNumber?: number | null;
    applyToAllItems: boolean;
    status?: string;
    entradaMaputo?: string;
    entradaItaly?: string;
    entradaPemba?: string;
  }): Promise<{
    success: boolean;
    message: string;
    updatedRowsCount: number;
    sheetSynced: boolean;
    syncNote: string;
  }> {
    return apiFetch('/rdas/update', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Admin endpoints
  async listManagers(): Promise<TrackingManager[]> {
    const res = await apiFetch<{ success: boolean; managers: TrackingManager[] }>('/admin/managers');
    return res.managers || [];
  },

  async createManager(input: {
    name: string;
    email?: string;
    phone?: string;
    password: string;
    active?: boolean;
    canUpdate?: boolean;
    accessMode?: 'ALL' | 'CUSTOM';
    allowedRdas?: string[];
    allowedProjects?: string[];
    allowedRequestors?: string[];
  }): Promise<TrackingManager> {
    const res = await apiFetch<{ success: boolean; manager: TrackingManager }>('/admin/managers', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.manager;
  },

  async updateManager(
    id: string,
    patch: {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
      active?: boolean;
      canUpdate?: boolean;
      accessMode?: 'ALL' | 'CUSTOM';
      allowedRdas?: string[];
      allowedProjects?: string[];
      allowedRequestors?: string[];
    }
  ): Promise<TrackingManager> {
    const res = await apiFetch<{ success: boolean; manager: TrackingManager }>(
      `/admin/managers/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
    return res.manager;
  },

  async deleteManager(id: string): Promise<void> {
    await apiFetch(`/admin/managers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  async listAuditLogs(limit = 250, rdaNo?: string): Promise<TrackingAuditLog[]> {
    const params = new URLSearchParams({ limit: String(limit) });
    if (rdaNo && rdaNo.trim()) params.set('rdaNo', rdaNo.trim());
    const res = await apiFetch<{ success: boolean; logs: TrackingAuditLog[] }>(
      `/admin/logs?${params.toString()}`
    );
    return res.logs || [];
  },

  async getScopeOptions(forceRefresh = false): Promise<TrackingScopeOptions> {
    const q = forceRefresh ? '?refresh=1' : '';
    return apiFetch<TrackingScopeOptions>(`/admin/options${q}`);
  },

  async getSheetConfig(): Promise<TrackingSheetConfigInfo> {
    const res = await apiFetch<{ success: boolean; config: TrackingSheetConfigInfo }>('/admin/sheet-config');
    return res.config;
  },

  async saveSheetConfig(input: { sheetName?: string; webappUrl?: string }): Promise<TrackingSheetConfigInfo> {
    const res = await apiFetch<{ success: boolean; config: TrackingSheetConfigInfo }>('/admin/sheet-config', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.config;
  },

  async testSheetConnection(): Promise<TrackingConnectionTestResult> {
    const res = await apiFetch<{ success: boolean; result: TrackingConnectionTestResult }>('/admin/test-connection');
    try {
      console.log('[RDA Sync | RASTREIO RDA | Client] Resultado do teste de ligação:', res.result);
    } catch {}
    return res.result;
  },
};
