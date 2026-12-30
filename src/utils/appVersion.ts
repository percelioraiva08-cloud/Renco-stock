export interface ServerVersionInfo {
  version: string;
  builtAt?: string;
}

export interface VersionCheckResult {
  runningVersion: string;
  serverVersion: string | null;
  hasUpdate: boolean;
  decision: 'atualizada' | 'atualizacao_disponivel' | 'offline_ou_erro' | 'versao_indisponivel' | 'loop_bloqueado';
  loopBlocked: boolean;
  shouldAutoRetryOnce: boolean;
  justUpdatedTo: string | null;
}

const RETRY_COUNT_KEY = 'renco_app_update_retry_count';
const RETRY_TARGET_KEY = 'renco_app_update_retry_target';
const PENDING_UPDATED_TOAST_KEY = 'renco_app_pending_updated_version';
const LAST_TOASTED_VERSION_KEY = 'renco_app_last_toasted_version';
const DIAG_VERSION_KEY = 'renco_app_build_version';

export const VERSION_CHECK_INTERVAL_MS = 10 * 60 * 1000; // 10 minutos

/**
 * Devolve a versão embutida na app em execução.
 */
export function getRunningAppVersion(): string {
  try {
    const winVer =
      typeof window !== 'undefined' && typeof window.__APP_BUILD_VERSION__ === 'string'
        ? window.__APP_BUILD_VERSION__
        : '';
    if (winVer && !winVer.includes('%APP_BUILD_VERSION%')) {
      return winVer.trim();
    }
    if (typeof APP_BUILD_VERSION !== 'undefined' && APP_BUILD_VERSION) {
      const defVer = String(APP_BUILD_VERSION).trim();
      if (defVer && !defVer.includes('%APP_BUILD_VERSION%')) {
        return defVer;
      }
    }
  } catch {}
  return '';
}

/**
 * Devolve a data/hora ISO em que o build atual foi gerado.
 */
export function getRunningAppBuiltAt(): string {
  try {
    const winBuiltAt =
      typeof window !== 'undefined' && typeof window.__APP_BUILT_AT__ === 'string'
        ? window.__APP_BUILT_AT__
        : '';
    if (winBuiltAt && !winBuiltAt.includes('%APP_BUILT_AT%')) {
      return winBuiltAt.trim();
    }
    if (typeof APP_BUILT_AT !== 'undefined' && APP_BUILT_AT) {
      const defBuiltAt = String(APP_BUILT_AT).trim();
      if (defBuiltAt && !defBuiltAt.includes('%APP_BUILT_AT%')) {
        return defBuiltAt;
      }
    }
  } catch {}
  return '';
}

/**
 * Limpa eventual parâmetro ?v=... deixado após recarregamento forçado para nova versão.
 */
export function cleanupVersionQueryParam(): void {
  try {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('v')) {
      url.searchParams.delete('v');
      const cleanUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', cleanUrl);
    }
  } catch {}
}

/**
 * Consulta /version.json com Cache-Control no-store e parâmetro anti-cache.
 * Devolve null silenciosamente se estiver offline ou se o pedido falhar.
 */
export async function fetchServerVersion(signal?: AbortSignal): Promise<ServerVersionInfo | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return null;
  }

  try {
    const res = await fetch(`/version.json?_ts=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data.version !== 'string' || !data.version.trim()) {
      return null;
    }
    return {
      version: data.version.trim(),
      builtAt: typeof data.builtAt === 'string' ? data.builtAt : undefined,
    };
  } catch {
    return null;
  }
}

function getRetryState(): { count: number; target: string } {
  try {
    const count = Number(sessionStorage.getItem(RETRY_COUNT_KEY) || '0');
    const target = sessionStorage.getItem(RETRY_TARGET_KEY) || '';
    return { count: Number.isFinite(count) ? count : 0, target };
  } catch {
    return { count: 0, target: '' };
  }
}

export function clearAppUpdateRetryState(): void {
  try {
    sessionStorage.removeItem(RETRY_COUNT_KEY);
    sessionStorage.removeItem(RETRY_TARGET_KEY);
    sessionStorage.removeItem('renco_html_force_reload_count');
    sessionStorage.removeItem('renco_html_force_reload_target');
  } catch {}
}

function clearRetryState(): void {
  clearAppUpdateRetryState();
}

/**
 * Verifica se existe uma nova versão real no servidor comparando
 * apenas runningVersion vs serverVersion (nunca localStorage).
 */
export async function checkAppVersion(signal?: AbortSignal): Promise<VersionCheckResult> {
  const runningVersion = getRunningAppVersion();

  // Guardar apenas para diagnóstico (nunca usado para disparar aviso de atualização)
  if (runningVersion) {
    try {
      localStorage.setItem(DIAG_VERSION_KEY, runningVersion);
    } catch {}
  }

  const serverInfo = await fetchServerVersion(signal);
  if (!serverInfo || serverInfo.version === 'unknown') {
    const decision = !serverInfo ? 'offline_ou_erro' : 'versao_indisponivel';
    console.log(
      `[VERSION] em execução=${runningVersion || 'desconhecida'}, servidor=${serverInfo?.version ?? 'indisponível'}, decisão=${decision}`
    );
    return {
      runningVersion,
      serverVersion: serverInfo?.version ?? null,
      hasUpdate: false,
      decision,
      loopBlocked: false,
      shouldAutoRetryOnce: false,
      justUpdatedTo: null,
    };
  }

  const serverVersion = serverInfo.version;

  if (!runningVersion) {
    console.log(
      `[VERSION] em execução=desconhecida, servidor=${serverVersion}, decisão=versao_indisponivel`
    );
    return {
      runningVersion: '',
      serverVersion,
      hasUpdate: false,
      decision: 'versao_indisponivel',
      loopBlocked: false,
      shouldAutoRetryOnce: false,
      justUpdatedTo: null,
    };
  }

  if (runningVersion === serverVersion) {
    clearRetryState();
    let justUpdatedTo: string | null = null;
    try {
      const pending = sessionStorage.getItem(PENDING_UPDATED_TOAST_KEY);
      const lastToasted = localStorage.getItem(LAST_TOASTED_VERSION_KEY);
      if (pending && pending === runningVersion && lastToasted !== runningVersion) {
        justUpdatedTo = runningVersion;
        localStorage.setItem(LAST_TOASTED_VERSION_KEY, runningVersion);
      }
      if (pending) {
        sessionStorage.removeItem(PENDING_UPDATED_TOAST_KEY);
      }
    } catch {}

    console.log(
      `[VERSION] em execução=${runningVersion}, servidor=${serverVersion}, decisão=atualizada`
    );
    return {
      runningVersion,
      serverVersion,
      hasUpdate: false,
      decision: 'atualizada',
      loopBlocked: false,
      shouldAutoRetryOnce: false,
      justUpdatedTo,
    };
  }

  // Versão do servidor é diferente da versão em execução: verificar contador de tentativas em sessionStorage
  const retry = getRetryState();
  if (retry.target && retry.target !== serverVersion) {
    clearRetryState();
  }

  const currentCount = retry.target === serverVersion ? retry.count : 0;
  if (currentCount >= 2) {
    console.log(
      `[VERSION] em execução=${runningVersion}, servidor=${serverVersion}, decisão=loop_bloqueado (tentativas=${currentCount})`
    );
    return {
      runningVersion,
      serverVersion,
      hasUpdate: false,
      decision: 'loop_bloqueado',
      loopBlocked: true,
      shouldAutoRetryOnce: false,
      justUpdatedTo: null,
    };
  }

  const shouldAutoRetryOnce = currentCount === 1;
  console.log(
    `[VERSION] em execução=${runningVersion}, servidor=${serverVersion}, decisão=atualizacao_disponivel (tentativas=${currentCount})`
  );
  return {
    runningVersion,
    serverVersion,
    hasUpdate: true,
    decision: 'atualizacao_disponivel',
    loopBlocked: false,
    shouldAutoRetryOnce,
    justUpdatedTo: null,
  };
}

function postMessageWithTimeout(
  worker: ServiceWorker,
  message: { type: string },
  timeoutMs = 700
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    try {
      const channel = new MessageChannel();
      const timer = setTimeout(finish, timeoutMs);
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        finish();
      };
      worker.postMessage(message, [channel.port2]);
    } catch {
      try {
        worker.postMessage(message);
      } catch {}
      finish();
    }
  });
}

function withHardTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), timeoutMs)),
  ]);
}

/**
 * Atualiza a app para a nova versão de forma determinística:
 * 1) pede SKIP_WAITING ao SW em espera
 * 2) apaga todas as caches do Cache Storage (e envia CLEAR_CACHES ao SW)
 * 3) chama registration.update()
 * 4) recarrega com location.replace(pathname + '?v=' + novaVersao)
 */
export async function applyAppUpdateAndReload(
  targetVersion: string,
  reason: string,
  options?: { unregisterSw?: boolean; isManual?: boolean }
): Promise<void> {
  if (typeof window === 'undefined') return;

  const cleanTarget = (targetVersion || '').trim() || String(Date.now());
  console.log(`[SESSION] motivo: ${reason} (destino=${cleanTarget})`);

  try {
    if (options?.isManual) {
      clearAppUpdateRetryState();
    } else {
      const retry = getRetryState();
      const nextCount = retry.target === cleanTarget ? retry.count + 1 : 1;
      sessionStorage.setItem(RETRY_TARGET_KEY, cleanTarget);
      sessionStorage.setItem(RETRY_COUNT_KEY, String(nextCount));
    }
    sessionStorage.setItem(PENDING_UPDATED_TOAST_KEY, cleanTarget);
  } catch {}

  try {
    (window as any).__rencoAllowSwReload = true;
    (window as any).__rencoSwReloadStarted = true;
    (window as any).__rencoBypassBeforeUnload = true;
  } catch {}

  const cleanupTask = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const regs = await withHardTimeout(navigator.serviceWorker.getRegistrations(), 700, []);
        const mainReg =
          (window as any).__RENCO_SW_REG__ ||
          (await withHardTimeout(navigator.serviceWorker.getRegistration('/'), 700, undefined));

        const allRegs = mainReg && !regs.includes(mainReg) ? [...regs, mainReg] : regs;

        for (const reg of allRegs) {
          if (!reg) continue;
          if (reg.waiting) {
            await postMessageWithTimeout(reg.waiting, { type: 'SKIP_WAITING' }, 450);
            await postMessageWithTimeout(reg.waiting, { type: 'CLEAR_CACHES' }, 450);
          }
          if (reg.active) {
            await postMessageWithTimeout(reg.active, { type: 'CLEAR_CACHES' }, 450);
          }
          if (options?.unregisterSw) {
            await withHardTimeout(reg.unregister().catch(() => false), 600, false);
          } else {
            await withHardTimeout(reg.update().catch(() => undefined), 700, undefined);
          }
        }
      }
    } catch (err) {
      console.warn('[VERSION] Aviso durante atualização do SW:', err);
    }

    // Apagar todas as caches no Cache Storage diretamente do contexto da página
    try {
      if ('caches' in window) {
        const names = await withHardTimeout(caches.keys(), 600, []);
        await withHardTimeout(Promise.all(names.map((name) => caches.delete(name).catch(() => false))), 700, []);
      }
    } catch (err) {
      console.warn('[VERSION] Erro ao limpar Cache Storage:', err);
    }
  };

  // Limite máximo absoluto de 1.8s antes de recarregar para nunca travar a interface
  await withHardTimeout(cleanupTask(), 1800, undefined);

  const nextUrl = `${window.location.pathname}?v=${encodeURIComponent(cleanTarget)}`;
  window.location.replace(nextUrl);
}
