import { useEffect, useMemo, useRef } from 'react';
import { AppUser, ArmazemAccess, WarehouseContext } from '../types';

interface UseWarehouseGuardProps {
  currentUser: AppUser | null;
  activeWarehouseContext: WarehouseContext;
  setActiveWarehouseContext: (ctx: WarehouseContext) => void;
}

export interface WarehouseGuardResult {
  isAuthorized: boolean;
  effectiveWarehouseContext: WarehouseContext;
  allowedContexts: WarehouseContext[];
  userWarehouseAccess: ArmazemAccess;
  accessDeniedReason?: string;
  hasGlobalAccess: boolean;
}

/**
 * Hook de Segurança RBAC para Controlo de Acesso e Isolamento de Armazéns.
 * Valida se o activeWarehouseContext selecionado é compatível com o armazemAcesso
 * e permissão do utilizador, bloqueando contextos não autorizados, exibindo uma
 * notificação (pop-up) de acesso negado e forçando o alinhamento para o armazém autorizado.
 */
export function useWarehouseGuard({
  currentUser,
  activeWarehouseContext,
  setActiveWarehouseContext,
}: UseWarehouseGuardProps): WarehouseGuardResult {
  const userAccess: ArmazemAccess = currentUser?.armazemAcesso || 'PEMBA';
  const isAdmin = currentUser?.funcao === 'ADMIN';
  const isManager = currentUser?.funcao === 'MANAGER';

  const hasGlobalAccess =
    isAdmin ||
    isManager ||
    userAccess === 'AMBOS' ||
    userAccess === 'TODOS';

  const allowedContexts: WarehouseContext[] = useMemo(() => {
    if (hasGlobalAccess) {
      return ['PEMBA', 'AFUNGI', 'MAPUTO', 'ALL'];
    }
    if (userAccess === 'AFUNGI') return ['AFUNGI'];
    if (userAccess === 'MAPUTO') return ['MAPUTO'];
    return ['PEMBA'];
  }, [hasGlobalAccess, userAccess]);

  const defaultContext: WarehouseContext = useMemo(() => {
    if (hasGlobalAccess) return activeWarehouseContext || 'ALL';
    if (userAccess === 'AFUNGI') return 'AFUNGI';
    if (userAccess === 'MAPUTO') return 'MAPUTO';
    return 'PEMBA';
  }, [hasGlobalAccess, userAccess, activeWarehouseContext]);

  const isAuthorized = useMemo(() => {
    if (!currentUser) return false;
    if (hasGlobalAccess) return true;
    return allowedContexts.includes(activeWarehouseContext);
  }, [currentUser, hasGlobalAccess, allowedContexts, activeWarehouseContext]);

  const accessDeniedReason = useMemo(() => {
    if (isAuthorized) return undefined;
    return `O seu perfil tem autorização restrita ao armazém ${userAccess}. Não possui permissão para aceder aos dados do contexto ${activeWarehouseContext}.`;
  }, [isAuthorized, userAccess, activeWarehouseContext]);

  const lastAlertedContext = useRef<WarehouseContext | null>(null);

  // Efeito de segurança: se o utilizador tentar aceder a um armazém não autorizado,
  // emite um pop-up de aviso e reajusta para o seu armazém permitido.
  useEffect(() => {
    if (!currentUser) return;
    if (!hasGlobalAccess && !allowedContexts.includes(activeWarehouseContext)) {
      if (lastAlertedContext.current !== activeWarehouseContext) {
        lastAlertedContext.current = activeWarehouseContext;
        alert(
          `⚠️ Acesso Negado\n\nNão tem autorização para aceder a este armazém (${activeWarehouseContext}).\nO seu perfil está restrito ao armazém autorizado: [ ${userAccess} ].`
        );
      }
      setActiveWarehouseContext(defaultContext);
    } else {
      if (allowedContexts.includes(activeWarehouseContext)) {
        lastAlertedContext.current = null;
      }
    }
  }, [currentUser, hasGlobalAccess, allowedContexts, activeWarehouseContext, defaultContext, setActiveWarehouseContext, userAccess]);

  return {
    isAuthorized,
    effectiveWarehouseContext: isAuthorized ? activeWarehouseContext : defaultContext,
    allowedContexts,
    userWarehouseAccess: userAccess,
    accessDeniedReason,
    hasGlobalAccess,
  };
}
