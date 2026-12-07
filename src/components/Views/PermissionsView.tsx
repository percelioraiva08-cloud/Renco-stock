import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, 
  UserCheck, 
  Lock, 
  Unlock, 
  Save, 
  RotateCcw, 
  CheckCircle2, 
  Sliders, 
  Check
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import { authService } from '../../services/authService';

export interface RolePermissionConfig {
  roleKey: string;
  roleName: string;
  description: string;
  badgeColor: string;
  permissions: {
    // 1. Dashboard & Geral
    view_dashboard: boolean;
    // 2. Inventário & Stock
    view_inventory: boolean;
    edit_inventory: boolean;
    // 3. Entradas
    manage_entradas: boolean;
    edit_entradas: boolean;
    delete_entradas: boolean;
    // 4. Saídas
    manage_saidas: boolean;
    edit_saidas: boolean;
    delete_saidas: boolean;
    // 5. RDAs (Requisições)
    view_rda: boolean;
    create_rda: boolean;
    edit_rda: boolean;
    delete_rda: boolean;
    approve_rda: boolean;
    // 6. Exportação & Documentos
    export_excel_pdf: boolean;
    // 7. Equipamentos & Frota
    manage_equipamentos: boolean;
    // 8. Requisitantes
    manage_requisitantes: boolean;
    // 9. Financeiro & Custos
    view_financials: boolean;
    edit_financials: boolean;
    // 10. Administração & Sistema
    manage_users: boolean;
    manage_permissions: boolean;
    manage_settings: boolean;
    import_master_database: boolean;
    purge_database: boolean;
    // 11. Auditoria & Sincronização
    view_audit_logs: boolean;
    sync_google_sheets: boolean;
    manage_offline_queue: boolean;
  };
}

const DEFAULT_PERMISSIONS: RolePermissionConfig[] = [
  {
    roleKey: 'ADMIN',
    roleName: 'Warehouse Manager Administrador (Super Admin)',
    description: 'Privilégios totais e irrestritos do sistema: importação, purga, gestão de permissões, ligações ao Google Sheets e contas.',
    badgeColor: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 border-purple-300',
    permissions: {
      view_dashboard: true,
      view_inventory: true,
      edit_inventory: true,
      manage_entradas: true,
      edit_entradas: true,
      delete_entradas: true,
      manage_saidas: true,
      edit_saidas: true,
      delete_saidas: true,
      view_rda: true,
      create_rda: true,
      edit_rda: true,
      delete_rda: true,
      approve_rda: true,
      export_excel_pdf: true,
      manage_equipamentos: true,
      manage_requisitantes: true,
      view_financials: true,
      edit_financials: true,
      manage_users: true,
      manage_permissions: true,
      manage_settings: true,
      import_master_database: true,
      purge_database: true,
      view_audit_logs: true,
      sync_google_sheets: true,
      manage_offline_queue: true,
    }
  },
  {
    roleKey: 'MANAGER',
    roleName: 'Warehouse Manager (Operacional)',
    description: 'Gestão executiva de stock, validação de entradas, saídas, RDAs e relatórios gerenciais, sem privilégios de purga/sistema.',
    badgeColor: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-300',
    permissions: {
      view_dashboard: true,
      view_inventory: true,
      edit_inventory: true,
      manage_entradas: true,
      edit_entradas: true,
      delete_entradas: false,
      manage_saidas: true,
      edit_saidas: true,
      delete_saidas: false,
      view_rda: true,
      create_rda: true,
      edit_rda: true,
      delete_rda: false,
      approve_rda: true,
      export_excel_pdf: true,
      manage_equipamentos: true,
      manage_requisitantes: true,
      view_financials: true,
      edit_financials: true,
      manage_users: false,
      manage_permissions: false,
      manage_settings: false,
      import_master_database: false,
      purge_database: false,
      view_audit_logs: true,
      sync_google_sheets: true,
      manage_offline_queue: true,
    }
  },
  {
    roleKey: 'SUPERVISOR',
    roleName: 'Supervisor',
    description: 'Supervisão de operações diárias, emissão de RDAs, validação de movimentos e acompanhamento de frotas.',
    badgeColor: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300 border-orange-300',
    permissions: {
      view_dashboard: true,
      view_inventory: true,
      edit_inventory: false,
      manage_entradas: true,
      edit_entradas: false,
      delete_entradas: false,
      manage_saidas: true,
      edit_saidas: false,
      delete_saidas: false,
      view_rda: true,
      create_rda: true,
      edit_rda: true,
      delete_rda: false,
      approve_rda: true,
      export_excel_pdf: true,
      manage_equipamentos: true,
      manage_requisitantes: true,
      view_financials: false,
      edit_financials: false,
      manage_users: false,
      manage_permissions: false,
      manage_settings: false,
      import_master_database: false,
      purge_database: false,
      view_audit_logs: true,
      sync_google_sheets: true,
      manage_offline_queue: false,
    }
  },
  {
    roleKey: 'STOREKEEPER',
    roleName: 'Storekeeper (Armazeiro)',
    description: 'Registo físico de entradas de mercadorias, registo de saídas de materiais no balcão e abatimento de stock.',
    badgeColor: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-300',
    permissions: {
      view_dashboard: true,
      view_inventory: true,
      edit_inventory: false,
      manage_entradas: true,
      edit_entradas: false,
      delete_entradas: false,
      manage_saidas: true,
      edit_saidas: false,
      delete_saidas: false,
      view_rda: false,
      create_rda: false,
      edit_rda: false,
      delete_rda: false,
      approve_rda: false,
      export_excel_pdf: true,
      manage_equipamentos: false,
      manage_requisitantes: false,
      view_financials: false,
      edit_financials: false,
      manage_users: false,
      manage_permissions: false,
      manage_settings: false,
      import_master_database: false,
      purge_database: false,
      view_audit_logs: false,
      sync_google_sheets: true,
      manage_offline_queue: false,
    }
  },
  {
    roleKey: 'VIEWER',
    roleName: 'Leitor (Visualizador)',
    description: 'Acesso estritamente de consulta ao inventário, saldos e histórico de movimentos, sem privilégios de escrita.',
    badgeColor: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border-slate-300',
    permissions: {
      view_dashboard: true,
      view_inventory: true,
      edit_inventory: false,
      manage_entradas: false,
      edit_entradas: false,
      delete_entradas: false,
      manage_saidas: false,
      edit_saidas: false,
      delete_saidas: false,
      view_rda: true,
      create_rda: false,
      edit_rda: false,
      delete_rda: false,
      approve_rda: false,
      export_excel_pdf: true,
      manage_equipamentos: false,
      manage_requisitantes: false,
      view_financials: false,
      edit_financials: false,
      manage_users: false,
      manage_permissions: false,
      manage_settings: false,
      import_master_database: false,
      purge_database: false,
      view_audit_logs: false,
      sync_google_sheets: false,
      manage_offline_queue: false,
    }
  }
];

const PERMISSION_LABELS: Record<string, { labelKey: string; categoryKey: string }> = {
  view_dashboard: { labelKey: 'perm.item.view_dashboard', categoryKey: 'perm.cat.dashboard' },
  view_inventory: { labelKey: 'perm.item.view_inventory', categoryKey: 'perm.cat.inventory' },
  edit_inventory: { labelKey: 'perm.item.edit_inventory', categoryKey: 'perm.cat.inventory' },
  manage_entradas: { labelKey: 'perm.item.manage_entradas', categoryKey: 'perm.cat.entradas' },
  edit_entradas: { labelKey: 'perm.item.edit_entradas', categoryKey: 'perm.cat.entradas' },
  delete_entradas: { labelKey: 'perm.item.delete_entradas', categoryKey: 'perm.cat.entradas' },
  manage_saidas: { labelKey: 'perm.item.manage_saidas', categoryKey: 'perm.cat.saidas' },
  edit_saidas: { labelKey: 'perm.item.edit_saidas', categoryKey: 'perm.cat.saidas' },
  delete_saidas: { labelKey: 'perm.item.delete_saidas', categoryKey: 'perm.cat.saidas' },
  view_rda: { labelKey: 'perm.item.view_rda', categoryKey: 'perm.cat.rda' },
  create_rda: { labelKey: 'perm.item.create_rda', categoryKey: 'perm.cat.rda' },
  edit_rda: { labelKey: 'perm.item.edit_rda', categoryKey: 'perm.cat.rda' },
  delete_rda: { labelKey: 'perm.item.delete_rda', categoryKey: 'perm.cat.rda' },
  approve_rda: { labelKey: 'perm.item.approve_rda', categoryKey: 'perm.cat.rda' },
  export_excel_pdf: { labelKey: 'perm.item.export_excel_pdf', categoryKey: 'perm.cat.docs' },
  manage_equipamentos: { labelKey: 'perm.item.manage_equipamentos', categoryKey: 'perm.cat.fleet' },
  manage_requisitantes: { labelKey: 'perm.item.manage_requisitantes', categoryKey: 'perm.cat.ops' },
  view_financials: { labelKey: 'perm.item.view_financials', categoryKey: 'perm.cat.financial' },
  edit_financials: { labelKey: 'perm.item.edit_financials', categoryKey: 'perm.cat.financial' },
  manage_users: { labelKey: 'perm.item.manage_users', categoryKey: 'perm.cat.admin' },
  manage_permissions: { labelKey: 'perm.item.manage_permissions', categoryKey: 'perm.cat.admin' },
  manage_settings: { labelKey: 'perm.item.manage_settings', categoryKey: 'perm.cat.admin' },
  import_master_database: { labelKey: 'perm.item.import_master_database', categoryKey: 'perm.cat.sysdata' },
  purge_database: { labelKey: 'perm.item.purge_database', categoryKey: 'perm.cat.sysdata' },
  view_audit_logs: { labelKey: 'perm.item.view_audit_logs', categoryKey: 'perm.cat.security' },
  sync_google_sheets: { labelKey: 'perm.item.sync_google_sheets', categoryKey: 'perm.cat.sync' },
  manage_offline_queue: { labelKey: 'perm.item.manage_offline_queue', categoryKey: 'perm.cat.sync' },
};

export const PermissionsView: React.FC = () => {
  const { t } = useLanguage();
  const [rolesConfig, setRolesConfig] = useState<RolePermissionConfig[]>(DEFAULT_PERMISSIONS);
  const [savedSnapshot, setSavedSnapshot] = useState<RolePermissionConfig[]>(DEFAULT_PERMISSIONS);
  const [selectedRoleKey, setSelectedRoleKey] = useState<string>('ADMIN');
  const [successMsg, setSuccessMsg] = useState('');
  const [hasChanges, setHasChanges] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('renco_custom_roles_permissions_v3');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRolesConfig(parsed);
          setSavedSnapshot(parsed);
        }
      }
    } catch (e) {
      console.error('Erro ao ler permissões personalizadas:', e);
    }
  }, []);

  const handleTogglePermission = (roleKey: string, permKey: keyof RolePermissionConfig['permissions']) => {
    setRolesConfig((prev) =>
      prev.map((r) => {
        if (r.roleKey !== roleKey) return r;
        return {
          ...r,
          permissions: {
            ...r.permissions,
            [permKey]: !r.permissions[permKey],
          },
        };
      })
    );
    setHasChanges(true);
  };

  const handleSave = () => {
    try {
      const changes: Array<{ field: string; before: any; after: any }> = [];
      rolesConfig.forEach((role) => {
        const prevRole = savedSnapshot.find((r) => r.roleKey === role.roleKey);
        Object.entries(role.permissions).forEach(([k, val]) => {
          const prevVal = prevRole ? (prevRole.permissions as any)[k] : undefined;
          if (prevVal !== val) {
            changes.push({
              field: `${role.roleKey}.${k}`,
              before: prevVal ? 'Permitido' : 'Impedido',
              after: val ? 'Permitido' : 'Impedido',
            });
          }
        });
      });

      localStorage.setItem('renco_custom_roles_permissions_v3', JSON.stringify(rolesConfig));
      setSavedSnapshot(rolesConfig);
      authService.logActivity({
        action: 'Alteração de Permissões RBAC',
        actionType: 'PERMISSIONS',
        details: `Matriz de permissões guardada (${changes.length} alterações aplicadas)`,
        target: selectedRoleKey,
        warehouse: 'GLOBAL',
        changes,
      });

      setSuccessMsg(t('b4a.permissionsSaved27'));
      setHasChanges(false);
      setTimeout(() => setSuccessMsg(''), 3500);
    } catch (e: any) {
      alert(t('perm.saveError', { msg: e.message }));
    }
  };

  const handleReset = () => {
    if (window.confirm(t('perm.confirmReset'))) {
      setRolesConfig(DEFAULT_PERMISSIONS);
      setSavedSnapshot(DEFAULT_PERMISSIONS);
      localStorage.removeItem('renco_custom_roles_permissions_v3');
      authService.logActivity({
        action: 'Reposição de Permissões RBAC',
        actionType: 'PERMISSIONS',
        details: t('b4a.permMatrixRestored'),
        target: 'GLOBAL',
        warehouse: 'GLOBAL',
      });
      setSuccessMsg(t('b4a.permsRestoredDefault'));
      setHasChanges(false);
      setTimeout(() => setSuccessMsg(''), 3500);
    }
  };

  const currentRole = rolesConfig.find((r) => r.roleKey === selectedRoleKey) || rolesConfig[0];

  return (
    <div className="w-full max-w-none space-y-4 sm:space-y-5 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 sm:p-6 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-orange-600/10 text-orange-600 dark:text-orange-400 flex items-center justify-center font-bold shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base sm:text-xl font-black text-slate-900 dark:text-white uppercase tracking-wider">
              {t('b4a.granularPermMatrix27')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('b4a.rbacFullDesc')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="flex-1 sm:flex-none justify-center flex items-center gap-1.5 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{t('b4a.restoreDefault')}</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={!hasChanges}
            className={`flex-1 sm:flex-none justify-center flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold shadow-sm transition cursor-pointer ${
              hasChanges
                ? 'bg-orange-600 hover:bg-orange-700 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Save className="w-4 h-4" />
            <span>{t('rdaTracking.saveChanges')}</span>
          </button>
        </div>
      </div>

      {successMsg && (
        <div className="flex items-center gap-3 p-4 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-emerald-800 dark:text-emerald-300 text-xs font-bold shadow-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Role Navigation Tabs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3">
        {rolesConfig.map((role) => {
          const isSelected = role.roleKey === selectedRoleKey;
          return (
            <button
              key={role.roleKey}
              type="button"
              onClick={() => setSelectedRoleKey(role.roleKey)}
              className={`p-3.5 sm:p-4 rounded-2xl border text-left transition cursor-pointer flex flex-col justify-between ${
                isSelected
                  ? 'bg-orange-600 text-white border-orange-600 shadow-md ring-2 ring-orange-600/30'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-lg border ${isSelected ? 'bg-white/20 text-white border-white/30' : role.badgeColor}`}>
                  {role.roleKey}
                </span>
                <UserCheck className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
              </div>
              <h3 className={`text-xs font-bold uppercase tracking-wide line-clamp-1 ${isSelected ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                {t(`perm.role.${role.roleKey}.name`)}
              </h3>
            </button>
          );
        })}
      </div>

      {/* Selected Role Detail & Permissions Table */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 sm:p-6 lg:p-8 space-y-5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-1">
              <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-lg border ${currentRole.badgeColor}`}>
                {currentRole.roleKey}
              </span>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white uppercase tracking-wide">
                {t(`perm.role.${currentRole.roleKey}.name`)}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t(`perm.role.${currentRole.roleKey}.desc`)}
            </p>
          </div>

          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 px-4 py-2 rounded-2xl border border-slate-200 dark:border-slate-700 shrink-0 self-start sm:self-auto">
            <Sliders className="w-4 h-4 text-orange-600" />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {Object.values(currentRole.permissions).filter(Boolean).length} / {Object.keys(currentRole.permissions).length} {t('b4a.activePermissions')}</span>
          </div>
        </div>

        {/* Permissions Checklist Grid (27 levels) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-4">
          {Object.entries(currentRole.permissions).map(([permKey, isAllowed]) => {
            const info = PERMISSION_LABELS[permKey];
            const permCategory = info ? t(info.categoryKey) : t('perm.cat.other');
            const permLabel = info ? t(info.labelKey) : permKey;
            return (
              <div
                key={permKey}
                onClick={() => handleTogglePermission(currentRole.roleKey, permKey as any)}
                className={`p-4 rounded-2xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                  isAllowed
                    ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/80 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 opacity-70'
                }`}
              >
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400 bg-orange-100 dark:bg-orange-950/50 px-2 py-0.5 rounded-md">
                    {permCategory}
                  </span>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                    {permLabel}
                  </h4>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  <div className={`w-6 h-6 rounded-xl flex items-center justify-center transition ${
                    isAllowed ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-200 dark:bg-slate-700 text-slate-400'
                  }`}>
                    {isAllowed ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <Lock className="w-3.5 h-3.5" />}
                  </div>
                  <span className={`text-[10px] font-bold uppercase ${isAllowed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {isAllowed ? t('b4a.allowed') : t('b4a.denied')}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
