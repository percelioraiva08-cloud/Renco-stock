import type {
  PoConfirmRequest,
  PoConfirmResponse,
  PoExportExcelRequest,
  PoExtractResponse,
  PoRdaCandidateSnapshot,
  PoUploadHistoryItem,
} from '../types/po';
import { authService } from './authService';

function buildAuthHeaders(includeJsonContentType = true): Record<string, string> {
  const sess = authService.getCurrentSession();
  const headers: Record<string, string> = {};
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (sess) {
    if (sess.id) headers['x-user-id'] = sess.id;
    if (sess.username) headers['x-username'] = sess.username;
    if (sess.funcao) headers['x-user-role'] = sess.funcao;
  }
  return headers;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: any = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`Resposta inválida do servidor (HTTP ${res.status}).`);
  }
  if (!res.ok) {
    const msg = parsed?.error || parsed?.message || `Erro HTTP ${res.status}`;
    throw new Error(msg);
  }
  return parsed as T;
}

export const poService = {
  async extractPoPdf(file: File): Promise<PoExtractResponse> {
    if (file.size > 31 * 1024 * 1024) {
      throw new Error('O ficheiro PDF excede o limite de 31 MB permitido pelo servidor.');
    }
    const headers = buildAuthHeaders(false);
    headers['Content-Type'] = 'application/pdf';
    headers['x-file-name'] = encodeURIComponent(file.name || 'po.pdf');

    const sendRequest = () =>
      fetch('/api/po/extract', {
        method: 'POST',
        headers,
        body: file,
      });

    let res: Response;
    try {
      res = await sendRequest();
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await sendRequest();
      }
    } catch {
      await new Promise((r) => setTimeout(r, 1500));
      res = await sendRequest();
    }

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(
        `Servidor indisponível ou em atualização ao ler o PDF (HTTP ${res.status}). Aguarde alguns segundos e tente novamente.`
      );
    }

    return parseJsonResponse<PoExtractResponse>(res);
  },

  async searchRdaCandidates(params: {
    q?: string;
    rdaNo?: string;
    warehouse?: string;
    limit?: number;
  }): Promise<PoRdaCandidateSnapshot[]> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.rdaNo) qs.set('rdaNo', params.rdaNo);
    if (params.warehouse) qs.set('warehouse', params.warehouse);
    if (params.limit) qs.set('limit', String(params.limit));
    const res = await fetch(`/api/po/rda-candidates?${qs.toString()}`, {
      method: 'GET',
      headers: buildAuthHeaders(false),
    });
    const data = await parseJsonResponse<{ success: boolean; candidates: PoRdaCandidateSnapshot[] }>(res);
    return Array.isArray(data.candidates) ? data.candidates : [];
  },

  async confirmPoUpload(payload: PoConfirmRequest): Promise<PoConfirmResponse> {
    const res = await fetch('/api/po/confirm', {
      method: 'POST',
      headers: buildAuthHeaders(true),
      body: JSON.stringify(payload),
    });
    return parseJsonResponse<PoConfirmResponse>(res);
  },

  async listUploads(params?: { q?: string; rdaNo?: string; limit?: number }): Promise<PoUploadHistoryItem[]> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.rdaNo) qs.set('rdaNo', params.rdaNo);
    if (params?.limit) qs.set('limit', String(params.limit));
    const res = await fetch(`/api/po/uploads?${qs.toString()}`, {
      method: 'GET',
      headers: buildAuthHeaders(false),
    });
    const data = await parseJsonResponse<{ success: boolean; uploads: PoUploadHistoryItem[] }>(res);
    return Array.isArray(data.uploads) ? data.uploads : [];
  },

  async fetchPdfBlobUrl(uploadId: string): Promise<{ blobUrl: string; fileName: string }> {
    const res = await fetch(`/api/po/uploads/${encodeURIComponent(uploadId)}/pdf`, {
      method: 'GET',
      headers: buildAuthHeaders(false),
    });
    if (!res.ok) {
      let msg = `Erro HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j?.error) msg = j.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const fileName = match?.[1] || `PO_${uploadId}.pdf`;
    return { blobUrl: URL.createObjectURL(blob), fileName };
  },

  async exportPoExcel(payload: PoExportExcelRequest): Promise<{ blobUrl: string; fileName: string }> {
    const res = await fetch('/api/po/export-excel', {
      method: 'POST',
      headers: buildAuthHeaders(true),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      let msg = `Erro HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j?.error) msg = j.error;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const disp = res.headers.get('Content-Disposition') || '';
    const match = disp.match(/filename="([^"]+)"/i);
    const fileName = match?.[1] || 'PO_Extraida.xlsx';
    return { blobUrl: URL.createObjectURL(blob), fileName };
  },
};
