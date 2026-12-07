import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import {
  TrackingManagerRecord,
  TrackingSessionRecord,
  checkLoginLockout,
  clearFailedLogins,
  createManager,
  createSession,
  deleteManager,
  findManagerByIdentifier,
  initRdaTrackingTables,
  insertAuditLog,
  listAuditLogs,
  listManagers,
  normalizeIdentifier,
  recordFailedLogin,
  revokeSessionToken,
  setTrackingConfigValue,
  touchManagerLastLogin,
  updateManager,
  validateSessionToken,
  verifyPassword,
} from './rdaTrackingDb.ts';
import {
  fetchAllTrackingRows,
  filterRowsByPermissions,
  formatSheetDateDisplay,
  getTrackingConnectionInfo,
  groupRowsByRda,
  invalidateTrackingSheetCache,
  testTrackingConnection,
  writeTrackingUpdateToSheet,
} from './rdaTrackingSheets.ts';

export interface TrackingAuthContext {
  token: string;
  session: TrackingSessionRecord;
  manager?: TrackingManagerRecord;
}

interface AuthenticatedRequest extends Request {
  trackingAuth?: TrackingAuthContext;
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function extractBearerToken(req: Request): string {
  const header = String(req.headers.authorization || '').trim();
  if (header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isValidAppsScriptUrl(urlStr: string): boolean {
  if (!urlStr) return true; // empty resets to default
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      parsed.pathname.startsWith('/macros/s/') &&
      parsed.pathname.endsWith('/exec')
    );
  } catch {
    return false;
  }
}

export function createRdaTrackingRouter(deps: {
  getSafeUsers: () => any[];
}): express.Router {
  initRdaTrackingTables();
  const router = express.Router();

  // Authentication middleware (server-side session + instant revocation)
  const requireTrackingAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const check = validateSessionToken(token);
    if (!check.valid || !check.session) {
      const code =
        check.reason === 'INACTIVE_ACCOUNT'
          ? 'ACCOUNT_DEACTIVATED'
          : check.reason === 'REVOKED'
            ? 'SESSION_REVOKED'
            : check.reason === 'EXPIRED'
              ? 'SESSION_EXPIRED'
              : 'UNAUTHORIZED';
      const msg =
        code === 'ACCOUNT_DEACTIVATED'
          ? 'O seu acesso foi desativado pelo Administrador.'
          : code === 'SESSION_REVOKED'
            ? 'A sua sessão foi encerrada. Inicie sessão novamente.'
            : code === 'SESSION_EXPIRED'
              ? 'A sua sessão expirou por inatividade. Inicie sessão novamente.'
              : 'Autenticação obrigatória para aceder ao Rastreio de RDA.';
      res.status(401).json({ success: false, code, error: msg });
      return;
    }

    req.trackingAuth = {
      token,
      session: check.session,
      manager: check.manager,
    };
    next();
  };

  const requireAdminAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    requireTrackingAuth(req, res, () => {
      if (req.trackingAuth?.session.role !== 'ADMIN') {
        res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Acesso restrito ao Administrador.',
        });
        return;
      }
      next();
    });
  };

  // =========================================================================
  // 1. AUTHENTICATION ENDPOINTS
  // =========================================================================

  // Responsável de Rastreio Login (email ou telefone + palavra-passe/PIN)
  router.post('/auth/login', (req: Request, res: Response) => {
    try {
      const identifier = String(req.body?.identifier || '').trim();
      const password = String(req.body?.password || '').trim();

      if (!identifier || !password) {
        res.status(400).json({
          success: false,
          error: 'Introduza o email ou telefone e a palavra-passe / PIN.',
        });
        return;
      }

      const normId = normalizeIdentifier(identifier);
      const clientIp = getClientIp(req);
      const attemptKeys = [`id:${normId}`, `ip:${clientIp}`];

      const lockCheck = checkLoginLockout(attemptKeys);
      if (lockCheck.locked) {
        const mins = Math.max(1, Math.ceil(lockCheck.retryAfterSeconds / 60));
        res.status(429).json({
          success: false,
          code: 'LOCKED_OUT',
          retryAfterSeconds: lockCheck.retryAfterSeconds,
          error: `Demasiadas tentativas falhadas. Acesso bloqueado temporariamente por ${mins} minuto(s).`,
        });
        return;
      }

      const manager = findManagerByIdentifier(identifier);
      if (!manager) {
        const fail = recordFailedLogin(attemptKeys);
        res.status(fail.locked ? 429 : 401).json({
          success: false,
          code: fail.locked ? 'LOCKED_OUT' : 'INVALID_CREDENTIALS',
          remainingAttempts: fail.remainingAttempts,
          error: fail.locked
            ? 'Demasiadas tentativas falhadas. Acesso bloqueado por 15 minutos.'
            : 'Credenciais inválidas. Verifique o email/telefone e a palavra-passe/PIN.',
        });
        return;
      }

      if (!manager.active) {
        res.status(403).json({
          success: false,
          code: 'ACCOUNT_DEACTIVATED',
          error: 'O seu acesso ao Rastreio de RDA está desativado. Contacte o Administrador.',
        });
        return;
      }

      const passOk = verifyPassword(password, manager.passwordHash);
      if (!passOk) {
        const fail = recordFailedLogin(attemptKeys);
        res.status(fail.locked ? 429 : 401).json({
          success: false,
          code: fail.locked ? 'LOCKED_OUT' : 'INVALID_CREDENTIALS',
          remainingAttempts: fail.remainingAttempts,
          error: fail.locked
            ? 'Demasiadas tentativas falhadas. Acesso bloqueado por 15 minutos.'
            : `Palavra-passe ou PIN incorreto. Tentativas restantes: ${fail.remainingAttempts}.`,
        });
        return;
      }

      clearFailedLogins(attemptKeys);
      touchManagerLastLogin(manager.id);

      const { token, expiresAt } = createSession({
        role: 'RESPONSAVEL_RASTREIO',
        actorId: manager.id,
        actorName: manager.name,
        actorContact: manager.email || manager.phone,
      });

      res.json({
        success: true,
        token,
        expiresAt,
        profile: {
          id: manager.id,
          name: manager.name,
          email: manager.email,
          phone: manager.phone,
          role: 'RESPONSAVEL_RASTREIO',
          canUpdate: manager.canUpdate,
          accessMode: manager.accessMode,
        },
      });
    } catch (err: any) {
      console.error('[POST /api/rda-tracking/auth/login] Erro:', err);
      res.status(500).json({ success: false, error: 'Erro interno ao processar autenticação.' });
    }
  });

  // Admin Login (mints real server-verified Admin session token for /api/rda-tracking/*)
  router.post('/auth/admin-login', (req: Request, res: Response) => {
    try {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '').trim();

      if (!username || !password) {
        res.status(400).json({ success: false, error: 'Utilizador e palavra-passe de Administrador obrigatórios.' });
        return;
      }

      const clientIp = getClientIp(req);
      const attemptKeys = [`admin:${username}`, `admin-ip:${clientIp}`];
      const lockCheck = checkLoginLockout(attemptKeys);
      if (lockCheck.locked) {
        const mins = Math.max(1, Math.ceil(lockCheck.retryAfterSeconds / 60));
        res.status(429).json({
          success: false,
          code: 'LOCKED_OUT',
          error: `Demasiadas tentativas falhadas. Tente novamente em ${mins} minuto(s).`,
        });
        return;
      }

      const users = deps.getSafeUsers();
      const found = users.find(
        (u: any) =>
          u &&
          String(u.funcao || '').toUpperCase() === 'ADMIN' &&
          String(u.status || 'ATIVO').toUpperCase() !== 'INATIVO' &&
          (String(u.username || '').trim().toLowerCase() === username ||
            String(u.email || '').trim().toLowerCase() === username)
      );

      if (!found || !found.password || !timingSafeTextEqual(String(found.password), password)) {
        const fail = recordFailedLogin(attemptKeys);
        res.status(fail.locked ? 429 : 401).json({
          success: false,
          error: fail.locked
            ? 'Demasiadas tentativas falhadas. Bloqueado por 15 minutos.'
            : 'Credenciais de Administrador incorretas.',
        });
        return;
      }

      clearFailedLogins(attemptKeys);

      const { token, expiresAt } = createSession({
        role: 'ADMIN',
        actorId: String(found.id || found.username),
        actorName: String(found.nome || found.username),
        actorContact: String(found.email || found.username),
      });

      res.json({
        success: true,
        token,
        expiresAt,
        profile: {
          id: String(found.id || found.username),
          name: String(found.nome || found.username),
          email: String(found.email || ''),
          phone: '',
          role: 'ADMIN',
          canUpdate: true,
          accessMode: 'ALL',
        },
      });
    } catch (err: any) {
      console.error('[POST /api/rda-tracking/auth/admin-login] Erro:', err);
      res.status(500).json({ success: false, error: 'Erro interno na autenticação de Administrador.' });
    }
  });

  // Logout (revokes current token immediately)
  router.post('/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) revokeSessionToken(token);
    res.json({ success: true });
  });

  // Session heartbeat & profile check (immediately catches deactivation!)
  router.get('/me', requireTrackingAuth, (req: AuthenticatedRequest, res: Response) => {
    const { session, manager } = req.trackingAuth!;
    res.json({
      success: true,
      expiresAt: session.expiresAt,
      profile: {
        id: session.actorId,
        name: session.actorName,
        email: manager?.email || (session.role === 'ADMIN' ? session.actorContact : ''),
        phone: manager?.phone || '',
        role: session.role,
        canUpdate: session.role === 'ADMIN' ? true : Boolean(manager?.canUpdate),
        accessMode: session.role === 'ADMIN' ? 'ALL' : manager?.accessMode || 'CUSTOM',
      },
    });
  });

  // =========================================================================
  // 2. RDA TRACKING DATA (STRICT SERVER-SIDE FILTERING)
  // =========================================================================

  router.get('/rdas', requireTrackingAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { session, manager } = req.trackingAuth!;
      const forceRefresh = String(req.query.refresh || '') === '1' || String(req.query.refresh || '') === 'true';

      const sheetResult = await fetchAllTrackingRows(forceRefresh);

      // CRITICAL SECURITY BOUNDARY: Filter rows strictly on the server BEFORE grouping or sending
      const authorizedRows = filterRowsByPermissions(sheetResult.rows, session.role, manager);
      const groups = groupRowsByRda(authorizedRows);

      // Compute status counters & filter facets strictly from authorized groups ONLY
      const statusCounts: Record<string, number> = {};
      let overdueCount = 0;
      let highWaitingPoCount = 0;
      const projectsSet = new Set<string>();
      const suppliersSet = new Set<string>();
      const requestorsSet = new Set<string>();

      for (const g of groups) {
        const stKey = g.status || 'SEM STATUS';
        statusCounts[stKey] = (statusCounts[stKey] || 0) + 1;
        if (g.isOverdue) overdueCount++;
        if (g.isHighWaitingPo) highWaitingPoCount++;
        if (g.project) projectsSet.add(g.project);
        if (g.supplierAprov) suppliersSet.add(g.supplierAprov);
        if (g.requestor) requestorsSet.add(g.requestor);
      }

      res.json({
        success: true,
        fetchedAt: sheetResult.fetchedAt,
        source: sheetResult.source,
        sheetName: sheetResult.sheetName,
        warning: session.role === 'ADMIN' ? sheetResult.warning : undefined,
        canUpdate: session.role === 'ADMIN' ? true : Boolean(manager?.canUpdate),
        totalRdas: groups.length,
        totalLines: authorizedRows.length,
        overdueCount,
        highWaitingPoCount,
        statusCounts,
        availableStatuses: sheetResult.availableStatuses,
        facets: {
          projects: Array.from(projectsSet).sort(),
          suppliers: Array.from(suppliersSet).sort(),
          requestors: Array.from(requestorsSet).sort(),
        },
        rdas: groups,
      });
    } catch (err: any) {
      console.error('[GET /api/rda-tracking/rdas] Erro:', err);
      res.status(503).json({
        success: false,
        error: 'Não foi possível ler os dados da folha Google Sheets. Verifique a ligação à internet e tente novamente.',
      });
    }
  });

  // =========================================================================
  // 3. UPDATE STATUS & WAREHOUSE ENTRY DATES (K, L, M, O ONLY)
  // =========================================================================

  router.post('/rdas/update', requireTrackingAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const { session, manager } = req.trackingAuth!;
      const canUpdate = session.role === 'ADMIN' ? true : Boolean(manager?.canUpdate);

      if (!canUpdate) {
        res.status(403).json({
          success: false,
          code: 'READ_ONLY',
          error: 'O seu perfil tem permissão apenas de leitura. Não pode alterar estados nem datas.',
        });
        return;
      }

      const rdaNo = String(req.body?.rdaNo || '').trim();
      const poNo = String(req.body?.poNo || '').trim();
      const rowNumber = req.body?.rowNumber !== undefined && req.body?.rowNumber !== null ? Number(req.body.rowNumber) : null;
      const applyToAllItems = Boolean(req.body?.applyToAllItems);

      if (!rdaNo) {
        res.status(400).json({ success: false, error: 'Nº RDA obrigatório.' });
        return;
      }

      // Strictly whitelist ONLY the 4 permitted editable columns (O, K, L, M)
      // Calculated columns (DAYS OF WAITING PO, PREV VENCIDA) and all other columns are NEVER accepted!
      const rawStatus = req.body?.status;
      const rawMaputo = req.body?.entradaMaputo;
      const rawItaly = req.body?.entradaItaly;
      const rawPemba = req.body?.entradaPemba;

      const sheetResult = await fetchAllTrackingRows(false);
      const authorizedRows = filterRowsByPermissions(sheetResult.rows, session.role, manager);

      // Verify the requested RDA is authorized for this user!
      const cleanRdaUpper = rdaNo.toUpperCase();
      const matchingRdaRows = authorizedRows.filter((r) => r.rdaNo.trim().toUpperCase() === cleanRdaUpper);
      if (matchingRdaRows.length === 0) {
        res.status(403).json({
          success: false,
          code: 'RDA_NOT_AUTHORIZED',
          error: 'Não tem permissão para aceder ou atualizar esta RDA.',
        });
        return;
      }

      // Validate STATUS against allowed list from sheet + core options
      let nextStatus: string | undefined;
      if (rawStatus !== undefined) {
        const cleaned = String(rawStatus).trim().toUpperCase();
        if (cleaned !== '' && !sheetResult.availableStatuses.includes(cleaned)) {
          res.status(400).json({
            success: false,
            error: `Estado inválido: "${cleaned}". Selecione um estado válido da lista.`,
          });
          return;
        }
        nextStatus = cleaned;
      }

      const nextMaputo = rawMaputo !== undefined ? formatSheetDateDisplay(rawMaputo) : undefined;
      const nextItaly = rawItaly !== undefined ? formatSheetDateDisplay(rawItaly) : undefined;
      const nextPemba = rawPemba !== undefined ? formatSheetDateDisplay(rawPemba) : undefined;

      if (
        nextStatus === undefined &&
        nextMaputo === undefined &&
        nextItaly === undefined &&
        nextPemba === undefined
      ) {
        res.status(400).json({ success: false, error: 'Nenhuma alteração fornecida para guardar.' });
        return;
      }

      // Determine target rows: all rows of this RDA, or specific row identified by Nº RDA + PO Nº (+ rowNumber)
      let targetRows = matchingRdaRows;
      if (!applyToAllItems) {
        let single =
          rowNumber && Number.isFinite(rowNumber)
            ? matchingRdaRows.find((r) => r.rowNumber === rowNumber)
            : undefined;
        if (!single && poNo) {
          single = matchingRdaRows.find((r) => r.poNo.trim().toUpperCase() === poNo.toUpperCase());
        }
        if (!single) {
          single = matchingRdaRows[0];
        }
        targetRows = [single];
      }

      const writeRes = await writeTrackingUpdateToSheet({
        targetRows,
        updates: {
          status: nextStatus,
          entradaMaputo: nextMaputo,
          entradaItaly: nextItaly,
          entradaPemba: nextPemba,
        },
        applyToAllItems,
        actorName: session.actorName,
      });

      if (!writeRes.success) {
        res.status(502).json({
          success: false,
          error: writeRes.error || 'Erro ao gravar na folha Google Sheets.',
        });
        return;
      }

      // Record granular audit log per changed field
      const refRow = targetRows[0];
      const fieldPairs: Array<{ label: string; oldVal: string; newVal?: string }> = [
        { label: 'STATUS', oldVal: refRow.status || '', newVal: nextStatus },
        { label: 'ENTRADA W.H MAPUTO', oldVal: refRow.entradaMaputo || '', newVal: nextMaputo },
        { label: 'ENTRADA W.H ITALY', oldVal: refRow.entradaItaly || '', newVal: nextItaly },
        { label: 'ENTRADA W.H PEMBA', oldVal: refRow.entradaPemba || '', newVal: nextPemba },
      ];

      for (const fp of fieldPairs) {
        if (fp.newVal !== undefined && fp.newVal !== fp.oldVal) {
          insertAuditLog({
            actorId: session.actorId,
            actorName: session.actorName,
            actorRole: session.role,
            rdaNo: refRow.rdaNo,
            poNo: applyToAllItems ? (Array.from(new Set(targetRows.map((t) => t.poNo).filter(Boolean))).join(', ') || '') : refRow.poNo,
            rowNumber: applyToAllItems ? null : refRow.rowNumber,
            scope: applyToAllItems && matchingRdaRows.length > 1 ? 'ALL_RDA_ITEMS' : 'ITEM',
            fieldName: fp.label,
            oldValue: fp.oldVal,
            newValue: fp.newVal,
            sheetSynced: writeRes.sheetSynced,
            syncNote: writeRes.syncNote,
          });
        }
      }

      res.json({
        success: true,
        message: 'Estado atualizado com sucesso',
        updatedRowsCount: targetRows.length,
        sheetSynced: writeRes.sheetSynced,
        syncNote: writeRes.syncNote,
      });
    } catch (err: any) {
      console.error('[POST /api/rda-tracking/rdas/update] Erro:', err);
      res.status(500).json({
        success: false,
        error: 'Erro inesperado ao guardar alterações. Verifique a ligação e tente novamente.',
      });
    }
  });

  // =========================================================================
  // 4. ADMIN MANAGEMENT ROUTES (STRICTLY ADMIN ONLY)
  // =========================================================================

  router.get('/admin/managers', requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    try {
      const managers = listManagers();
      res.json({ success: true, managers });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.post('/admin/managers', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const phone = String(req.body?.phone || '').trim();
      const password = String(req.body?.password || '').trim();
      const active = req.body?.active !== false;
      const canUpdate = Boolean(req.body?.canUpdate);
      const accessMode = req.body?.accessMode === 'CUSTOM' ? 'CUSTOM' : 'ALL';
      const allowedRdas = Array.isArray(req.body?.allowedRdas) ? req.body.allowedRdas.map(String) : [];
      const allowedProjects = Array.isArray(req.body?.allowedProjects) ? req.body.allowedProjects.map(String) : [];
      const allowedRequestors = Array.isArray(req.body?.allowedRequestors) ? req.body.allowedRequestors.map(String) : [];

      if (!name) {
        res.status(400).json({ success: false, error: 'O nome do responsável é obrigatório.' });
        return;
      }
      if (!email && !phone) {
        res.status(400).json({ success: false, error: 'Indique pelo menos um email ou número de telefone.' });
        return;
      }
      if (!password || password.length < 4) {
        res.status(400).json({ success: false, error: 'A palavra-passe ou PIN deve ter pelo menos 4 caracteres.' });
        return;
      }

      if (email && findManagerByIdentifier(email)) {
        res.status(409).json({ success: false, error: 'Já existe um responsável registado com este email.' });
        return;
      }
      if (phone && findManagerByIdentifier(phone)) {
        res.status(409).json({ success: false, error: 'Já existe um responsável registado com este telefone.' });
        return;
      }

      const manager = createManager({
        name,
        email,
        phone,
        password,
        active,
        canUpdate,
        accessMode,
        allowedRdas,
        allowedProjects,
        allowedRequestors,
      });

      res.status(201).json({ success: true, manager });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.patch('/admin/managers/:id', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ success: false, error: 'ID inválido.' });
        return;
      }

      const email = req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : undefined;
      const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : undefined;
      const password = req.body?.password !== undefined ? String(req.body.password).trim() : undefined;

      if (password !== undefined && password.length > 0 && password.length < 4) {
        res.status(400).json({ success: false, error: 'A nova palavra-passe / PIN deve ter pelo menos 4 caracteres.' });
        return;
      }

      if (email) {
        const dup = findManagerByIdentifier(email);
        if (dup && dup.id !== id) {
          res.status(409).json({ success: false, error: 'Este email já pertence a outro responsável.' });
          return;
        }
      }
      if (phone) {
        const dup = findManagerByIdentifier(phone);
        if (dup && dup.id !== id) {
          res.status(409).json({ success: false, error: 'Este telefone já pertence a outro responsável.' });
          return;
        }
      }

      const updated = updateManager(id, {
        name: req.body?.name !== undefined ? String(req.body.name) : undefined,
        email,
        phone,
        password: password || undefined,
        active: req.body?.active !== undefined ? Boolean(req.body.active) : undefined,
        canUpdate: req.body?.canUpdate !== undefined ? Boolean(req.body.canUpdate) : undefined,
        accessMode: req.body?.accessMode !== undefined ? (req.body.accessMode === 'CUSTOM' ? 'CUSTOM' : 'ALL') : undefined,
        allowedRdas: Array.isArray(req.body?.allowedRdas) ? req.body.allowedRdas.map(String) : undefined,
        allowedProjects: Array.isArray(req.body?.allowedProjects) ? req.body.allowedProjects.map(String) : undefined,
        allowedRequestors: Array.isArray(req.body?.allowedRequestors) ? req.body.allowedRequestors.map(String) : undefined,
      });

      if (!updated) {
        res.status(404).json({ success: false, error: 'Responsável não encontrado.' });
        return;
      }

      res.json({ success: true, manager: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.delete('/admin/managers/:id', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const id = String(req.params.id || '').trim();
      const deleted = deleteManager(id);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Responsável não encontrado.' });
        return;
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Audit Log History
  router.get('/admin/logs', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const limit = Number(req.query.limit || 250);
      const rdaNo = typeof req.query.rdaNo === 'string' ? req.query.rdaNo : undefined;
      const logs = listAuditLogs(limit, rdaNo);
      res.json({ success: true, logs });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Available scope options (Nº RDA, PROJECT, REQUESTOR) for Admin assignment UI
  router.get('/admin/options', requireAdminAuth, async (req: AuthenticatedRequest, res: Response) => {
    try {
      const force = String(req.query.refresh || '') === '1';
      const data = await fetchAllTrackingRows(force);
      const rdasSet = new Set<string>();
      const projectsSet = new Set<string>();
      const requestorsSet = new Set<string>();

      for (const r of data.rows) {
        if (r.rdaNo) rdasSet.add(r.rdaNo.trim());
        if (r.project) projectsSet.add(r.project.trim());
        if (r.requestor) requestorsSet.add(r.requestor.trim());
      }

      res.json({
        success: true,
        source: data.source,
        sheetName: data.sheetName,
        rdas: Array.from(rdasSet).sort(),
        projects: Array.from(projectsSet).sort(),
        requestors: Array.from(requestorsSet).sort(),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Sheet Connection Config (Admin only, never returns credentials)
  router.get('/admin/sheet-config', requireAdminAuth, (_req: AuthenticatedRequest, res: Response) => {
    res.json({ success: true, config: getTrackingConnectionInfo() });
  });

  router.post('/admin/sheet-config', requireAdminAuth, (req: AuthenticatedRequest, res: Response) => {
    try {
      const sheetName = req.body?.sheetName !== undefined ? String(req.body.sheetName).trim() : undefined;
      const webappUrl = req.body?.webappUrl !== undefined ? String(req.body.webappUrl).trim() : undefined;

      if (webappUrl !== undefined && !isValidAppsScriptUrl(webappUrl)) {
        res.status(400).json({
          success: false,
          error: 'URL inválido. Deve ser uma Web App oficial do Google Apps Script (https://script.google.com/macros/s/.../exec).',
        });
        return;
      }

      if (sheetName !== undefined && sheetName.length > 0 && sheetName.length <= 80) {
        setTrackingConfigValue('sheet_name', sheetName);
      }
      if (webappUrl !== undefined) {
        setTrackingConfigValue('webapp_url', webappUrl);
      }

      invalidateTrackingSheetCache();
      res.json({ success: true, config: getTrackingConnectionInfo() });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/admin/test-connection', requireAdminAuth, async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const result = await testTrackingConnection();
      res.json({ success: true, result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Erro ao testar ligação.' });
    }
  });

  return router;
}
