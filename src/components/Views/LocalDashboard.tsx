import React, { useMemo, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { SheetsDatabase, UserRole } from '../../types';
import { ActionCards } from '../ActionCards';
import { StockCategorization } from '../StockCategorization';
import { WeeklyFlowChart } from '../WeeklyFlowChart';
import { RecentMovements } from '../RecentMovements';

interface LocalDashboardProps {
  warehouseName: 'PEMBA' | 'AFUNGI' | 'MAPUTO';
  database: SheetsDatabase;
  userRole: UserRole;
  userName: string;
  onOpenEntrada: () => void;
  onOpenSaida: () => void;
  onOpenCreateRDA: () => void;
  onOpenRDA: () => void;
  onNavigateTab: (tab: any) => void;
  onOpenTransferModal: (partNumber?: string, origin?: 'PEMBA' | 'AFUNGI' | 'MAPUTO') => void;
  onSync?: () => void;
  isSyncing?: boolean;
  onFilterStatus?: (status: string) => void;
  onFilterCategory?: (category: string) => void;
}

export const LocalDashboard: React.FC<LocalDashboardProps> = React.memo(({
  warehouseName,
  database,
  userRole,
  onOpenEntrada,
  onOpenSaida,
  onOpenCreateRDA,
  onOpenRDA,
  onNavigateTab,
  onSync,
  onFilterStatus,
  onFilterCategory,
}) => {
  const prefersReducedMotion = useReducedMotion();
  // 'inventory' é o nome correto da aba (antes estava 'stocks', que não existe)
  const handleNavigateInventory = useCallback(() => onNavigateTab('inventory'), [onNavigateTab]);
  const handleNavigateEntradas = useCallback(() => onNavigateTab('entradas'), [onNavigateTab]);
  const handleNavigateSaidas = useCallback(() => onNavigateTab('saidas'), [onNavigateTab]);

  const localStocks = useMemo(() => (Array.isArray(database?.stocks) ? database.stocks : []), [database?.stocks]);
  const localEntradas = useMemo(() => (Array.isArray(database?.entradas) ? database.entradas : []), [database?.entradas]);
  const localSaidas = useMemo(() => (Array.isArray(database?.saidas) ? database.saidas : []), [database?.saidas]);

  // Contagem de RDAs pendentes (apenas contagem para o selo do botão, não é valor)
  const pendingRDACount = useMemo(() => {
    const set = new Set<string>();
    (database?.rda || []).forEach((r, idx) => {
      const st = String(r['STATUS'] || '').toUpperCase();
      if (!['RECEBIDAS', 'RECEBIDA', 'CANCELADA'].includes(st)) {
        const rdaNo = String(
          r['Nº RDA'] || (r as any)['RDA Nº'] || (r as any)['RDA'] || (r as any)['RDA NR'] || (r as any)['NR RDA'] || ''
        ).trim().toUpperCase();
        set.add(rdaNo || `ITEM_${idx}`);
      }
    });
    return set.size;
  }, [database?.rda]);

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={warehouseName}
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, filter: 'blur(6px)' }}
        transition={prefersReducedMotion ? { duration: 0.15 } : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-4"
      >
        <ActionCards
          onOpenCreateRDA={onOpenCreateRDA}
          onOpenEntrada={onOpenEntrada}
          onOpenSaida={onOpenSaida}
          onOpenRDA={onOpenRDA}
          pendingRDA={pendingRDACount}
          userRole={userRole}
        />

        <StockCategorization
          stocks={localStocks}
          onViewAll={() => {
            // Só limpa os filtros e abre o inventário (antes navegava para 'stocks' que não existe)
            if (onFilterCategory) onFilterCategory('TODAS');
            if (onFilterStatus) onFilterStatus('TODOS');
            handleNavigateInventory();
          }}
          onFilterStatus={onFilterStatus || handleNavigateInventory}
          onFilterCategory={onFilterCategory || handleNavigateInventory}
        />

        <WeeklyFlowChart entradas={localEntradas} saidas={localSaidas} />

        <RecentMovements
          entradas={localEntradas}
          saidas={localSaidas}
          onOpenEntrada={onOpenEntrada}
          onOpenSaida={onOpenSaida}
          onViewAllEntradas={handleNavigateEntradas}
          onViewAllSaidas={handleNavigateSaidas}
          onSync={onSync}
          hasSheetsConfig={true}
          userRole={userRole}
        />
      </motion.div>
    </AnimatePresence>
  );
});
