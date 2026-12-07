import React, { useState, useMemo, useEffect } from "react";
import {
  UserCheck,
  Search,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Briefcase,
  Building,
  Phone,
  FileSpreadsheet,
  X,
  Sparkles,
  MapPin,
  Layers,
} from "lucide-react";
import {
  RequisitanteArea,
  RequisitanteRecord,
  SaidaRecord,
  EntradaRecord,
  RDARecord,
  UserRole,
  WarehouseContext,
} from "../../types";
import {
  formatRequisitanteWithCargo,
  searchRequisitantes,
  parseRequisitante,
  getRequisitanteArea,
  getRequisitanteAreaLabel,
  normalizeRequisitanteArea,
  REQUISITANTE_AREA_OPTIONS,
} from "../../utils/requisitanteUtils";
import * as XLSX from "xlsx";
import { useLanguage, getActiveTranslation } from '../../i18n/LanguageContext';

interface RequisitantesViewProps {
  requisitantes: RequisitanteRecord[];
  saidas: SaidaRecord[];
  entradas: EntradaRecord[];
  rdas: RDARecord[];
  userRole: UserRole;
  activeWarehouseContext?: WarehouseContext;
  onSync?: () => void;
  isSyncing?: boolean;
  onAddRequisitante: (req: Partial<RequisitanteRecord>) => { success: boolean; record?: RequisitanteRecord; error?: string };
  onUpdateRequisitante: (id: string, req: Partial<RequisitanteRecord>) => { success: boolean; record?: RequisitanteRecord; error?: string };
  onDeleteRequisitante: (id: string) => { success: boolean; error?: string };
  onSyncFromHistory: () => { success: boolean; count: number };
}

const COMMON_CARGOS = [
  "Warehouse Manager",
  "Storekeeper",
  "Mecânico Chefe",
  "Mecânico de Frotas",
  "Operador de Escavadora",
  "Operador de Pá Carregadora",
  "Operador de Empilhador",
  "Motorista de Camião Basculante",
  "Eletricista Auto & Geradores",
  "Encarregado de Obra",
  "Supervisor de Manutenção",
  "Técnico Hidráulico",
  "Soldador Industrial",
  "Técnico de Segurança (HSE)",
  "Engenheiro Civil",
  "Topógrafo",
];

const COMMON_DEPARTAMENTOS = [
  "Armazém & Logística",
  "Manutenção Pesada",
  "Oficina Mecânica",
  "Operações de Obra",
  "Eletromecânica",
  "Construção Civil",
  "Transportes & Frotas",
  "Sistemas Hidráulicos",
  "Serralharia & Caldeiraria",
  "Direção de Obra",
  "Engenharia / Aquisições",
];

const AREA_SECTION_ORDER: RequisitanteArea[] = ["PEMBA", "AFUNGI", "MAPUTO", "ALL"];

const getAreaStyle = (area: RequisitanteArea) => {
  if (area === "AFUNGI") {
    return {
      badge: "bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
      headerBg: "bg-purple-50/70 dark:bg-purple-950/30 border-purple-200 dark:border-purple-900/60",
      dot: "text-purple-600 dark:text-purple-400",
      title: getActiveTranslation('b4b.afungiFull'),
    };
  }
  if (area === "MAPUTO") {
    return {
      badge: "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
      headerBg: "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60",
      dot: "text-emerald-600 dark:text-emerald-400",
      title: getActiveTranslation('b4b.maputoFull'),
    };
  }
  if (area === "ALL") {
    return {
      badge: "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800",
      headerBg: "bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60",
      dot: "text-amber-600 dark:text-amber-400",
      title: getActiveTranslation('b4b.allAreasGlobal'),
    };
  }
  return {
    badge: "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800",
    headerBg: "bg-blue-50/70 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60",
    dot: "text-blue-600 dark:text-blue-400",
    title: getActiveTranslation('b4b.pembaProject8900'),
  };
};

export const RequisitantesView: React.FC<RequisitantesViewProps> = ({
  requisitantes = [],
  saidas = [],
  entradas = [],
  rdas = [],
  userRole,
  activeWarehouseContext = "ALL",
  onAddRequisitante,
  onUpdateRequisitante,
  onDeleteRequisitante,
  onSyncFromHistory,
}) => {
  const { t } = useLanguage();
  const isAdminOrSupervisor = userRole === "ADMIN" || userRole === "SUPERVISOR";

  const [searchTerm, setSearchTerm] = useState("");
  const [filterStatus, setFilterStatus] = useState<"ALL" | "ATIVO" | "INATIVO">("ALL");
  const [filterArea, setFilterArea] = useState<"ALL" | RequisitanteArea>(() =>
    activeWarehouseContext && activeWarehouseContext !== "ALL"
      ? normalizeRequisitanteArea(activeWarehouseContext)
      : "ALL"
  );
  const [filterDep, setFilterDep] = useState<string>("ALL");
  const [groupBy, setGroupBy] = useState<"AREA" | "DEPARTAMENTO">("AREA");

  // Sincroniza o filtro inicial quando o utilizador troca de armazém no seletor global
  useEffect(() => {
    if (activeWarehouseContext && activeWarehouseContext !== "ALL") {
      setFilterArea(normalizeRequisitanteArea(activeWarehouseContext));
    }
  }, [activeWarehouseContext]);

  // Modal de Criação / Edição
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [cargo, setCargo] = useState("");
  const [area, setArea] = useState<RequisitanteArea>("PEMBA");
  const [departamento, setDepartamento] = useState("Armazém & Logística");
  const [contacto, setContacto] = useState("");
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"ATIVO" | "INATIVO">("ATIVO");
  const [observacoes, setObservacoes] = useState("");
  const [formFeedback, setFormFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [actionSuccessToast, setActionSuccessToast] = useState<string | null>(null);

  // Mapeamento de contagem de utilizações históricas por requisitante
  const usageStats = useMemo(() => {
    const stats: Record<string, { saidasCount: number; entradasCount: number; rdaCount: number }> = {};

    const clean = (s: string) => {
      const p = parseRequisitante(s || "");
      return (p.nome || s || "").toUpperCase().trim();
    };

    saidas.forEach((item) => {
      const k = clean(item.REQUESTOR);
      if (k) {
        stats[k] = stats[k] || { saidasCount: 0, entradasCount: 0, rdaCount: 0 };
        stats[k].saidasCount += 1;
      }
    });

    entradas.forEach((item) => {
      const k = clean(item.REQUESTOR);
      if (k) {
        stats[k] = stats[k] || { saidasCount: 0, entradasCount: 0, rdaCount: 0 };
        stats[k].entradasCount += 1;
      }
    });

    rdas.forEach((item) => {
      const k = clean(item.REQUESTOR);
      if (k) {
        stats[k] = stats[k] || { saidasCount: 0, entradasCount: 0, rdaCount: 0 };
        stats[k].rdaCount += 1;
      }
    });

    return stats;
  }, [saidas, entradas, rdas]);

  // Contagens por área
  const areaCounts = useMemo(() => {
    const counts: Record<"TOTAL" | RequisitanteArea, number> = {
      TOTAL: requisitantes.length,
      PEMBA: 0,
      AFUNGI: 0,
      MAPUTO: 0,
      ALL: 0,
    };
    requisitantes.forEach((r) => {
      const a = getRequisitanteArea(r, "PEMBA");
      counts[a] = (counts[a] || 0) + 1;
    });
    return counts;
  }, [requisitantes]);

  // Departamentos distintos presentes (respeitando área selecionada quando filtrada)
  const distinctDeps = useMemo(() => {
    const deps = new Set<string>();
    requisitantes.forEach((r) => {
      if (filterArea !== "ALL" && getRequisitanteArea(r, "PEMBA") !== filterArea) return;
      if (r.departamento) deps.add(r.departamento);
    });
    return Array.from(deps).sort();
  }, [requisitantes, filterArea]);

  // Lista filtrada
  const filteredList = useMemo(() => {
    let list = searchRequisitantes(requisitantes, searchTerm);
    if (filterArea !== "ALL") {
      list = list.filter((r) => getRequisitanteArea(r, "PEMBA") === filterArea);
    }
    if (filterStatus !== "ALL") {
      list = list.filter((r) => r.status === filterStatus);
    }
    if (filterDep !== "ALL") {
      list = list.filter((r) => r.departamento === filterDep);
    }
    return list;
  }, [requisitantes, searchTerm, filterArea, filterStatus, filterDep]);

  // Secções agrupadas (sem misturar requisitantes de áreas diferentes)
  const groupedSections = useMemo(() => {
    if (groupBy === "DEPARTAMENTO") {
      const byDep = new Map<string, RequisitanteRecord[]>();
      filteredList.forEach((r) => {
        const key = (r.departamento || "Sem Departamento").trim();
        const arr = byDep.get(key);
        if (arr) arr.push(r);
        else byDep.set(key, [r]);
      });
      return Array.from(byDep.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([depName, items]) => ({
          key: `dep-${depName}`,
          title: depName,
          areaKey: null as RequisitanteArea | null,
          items,
        }));
    }

    const byArea = new Map<RequisitanteArea, RequisitanteRecord[]>();
    filteredList.forEach((r) => {
      const a = getRequisitanteArea(r, "PEMBA");
      const arr = byArea.get(a);
      if (arr) arr.push(r);
      else byArea.set(a, [r]);
    });

    return AREA_SECTION_ORDER.filter((areaKey) => byArea.has(areaKey)).map((areaKey) => ({
      key: `area-${areaKey}`,
      title: getAreaStyle(areaKey).title,
      areaKey,
      items: byArea.get(areaKey)!,
    }));
  }, [filteredList, groupBy]);

  const handleOpenCreate = (presetArea?: RequisitanteArea) => {
    setEditingId(null);
    setNome("");
    setCargo("");
    const defaultArea =
      presetArea ||
      (filterArea !== "ALL"
        ? filterArea
        : activeWarehouseContext && activeWarehouseContext !== "ALL"
        ? normalizeRequisitanteArea(activeWarehouseContext)
        : "PEMBA");
    setArea(defaultArea);
    setDepartamento("Armazém & Logística");
    setContacto("");
    setEmail("");
    setStatus("ATIVO");
    setObservacoes("");
    setFormFeedback(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (req: RequisitanteRecord) => {
    setEditingId(req.id);
    setNome(req.nome);
    setCargo(req.cargo || "");
    setArea(getRequisitanteArea(req, "PEMBA"));
    setDepartamento(req.departamento || "Armazém & Logística");
    setContacto(req.contacto || "");
    setEmail(req.email || "");
    setStatus(req.status || "ATIVO");
    setObservacoes(req.observacoes || "");
    setFormFeedback(null);
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nome.trim()) {
      setFormFeedback({ type: "error", message: t('b4b.reqNameRequired') });
      return;
    }
    if (!cargo.trim()) {
      setFormFeedback({ type: "error", message: t('b4b.reqRoleRequired') });
      return;
    }

    const cleanArea = normalizeRequisitanteArea(area, "PEMBA");

    if (editingId) {
      const res = onUpdateRequisitante(editingId, {
        nome: nome.trim(),
        cargo: cargo.trim(),
        area: cleanArea,
        warehouse_id: cleanArea,
        departamento: departamento.trim(),
        contacto: contacto.trim(),
        email: email.trim(),
        status,
        observacoes: observacoes.trim(),
      });
      if (res.success) {
        setIsModalOpen(false);
        setActionSuccessToast(
          `Requisitante "${formatRequisitanteWithCargo(nome, cargo)}" atualizado (${getRequisitanteAreaLabel(cleanArea)})!`
        );
        setTimeout(() => setActionSuccessToast(null), 5000);
      } else {
        setFormFeedback({ type: "error", message: res.error || t('b4b.errUpdateReq') });
      }
    } else {
      const res = onAddRequisitante({
        nome: nome.trim(),
        cargo: cargo.trim(),
        area: cleanArea,
        warehouse_id: cleanArea,
        departamento: departamento.trim(),
        contacto: contacto.trim(),
        email: email.trim(),
        status,
        observacoes: observacoes.trim(),
      });
      if (res.success) {
        setIsModalOpen(false);
        setActionSuccessToast(
          `Requisitante "${formatRequisitanteWithCargo(nome, cargo)}" registado exclusivamente em ${getRequisitanteAreaLabel(cleanArea)}!`
        );
        setTimeout(() => setActionSuccessToast(null), 5000);
      } else {
        setFormFeedback({ type: "error", message: res.error || t('b4b.errCreateReq') });
      }
    }
  };

  const handleDelete = (id: string, name: string) => {
    if (window.confirm(`Tem a certeza que deseja eliminar o requisitante "${name}"?`)) {
      const res = onDeleteRequisitante(id);
      if (res.success) {
        setActionSuccessToast(`Requisitante eliminado com sucesso.`);
        setTimeout(() => setActionSuccessToast(null), 4000);
      }
    }
  };

  const handleSyncHistory = () => {
    const res = onSyncFromHistory();
    if (res.success) {
      setActionSuccessToast(`Sincronizados ${res.count} requisitantes separados por área do histórico!`);
      setTimeout(() => setActionSuccessToast(null), 5000);
    }
  };

  const handleExportExcel = () => {
    const rows = filteredList.map((r, i) => {
      const k = (r.nome || "").toUpperCase().trim();
      const u = usageStats[k] || { saidasCount: 0, entradasCount: 0, rdaCount: 0 };
      const rArea = getRequisitanteArea(r, "PEMBA");
      return {
        "Nº": i + 1,
        "ÁREA REGISTO": getRequisitanteAreaLabel(rArea),
        "NOME COMPLETO": r.nome,
        "CARGO / FUNÇÃO": r.cargo,
        "FORMATO OFICIAL": formatRequisitanteWithCargo(r.nome, r.cargo),
        "DEPARTAMENTO / SETOR": r.departamento || "N/A",
        "CONTACTO": r.contacto || "N/A",
        "STATUS": r.status,
        "SAÍDAS SOLICITADAS": u.saidasCount,
        "ENTRADAS REGISTADAS": u.entradasCount,
        "RDAS CRIADAS": u.rdaCount,
        "OBSERVAÇÕES": r.observacoes || "",
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "REQUISITANTES");
    XLSX.writeFile(wb, `RENCO_REQUISITANTES_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const renderRows = (items: RequisitanteRecord[]) =>
    items.map((req) => {
      const formatted = formatRequisitanteWithCargo(req.nome, req.cargo);
      const key = (req.nome || "").toUpperCase().trim();
      const u = usageStats[key] || { saidasCount: 0, entradasCount: 0, rdaCount: 0 };
      const totalOps = u.saidasCount + u.entradasCount + u.rdaCount;
      const reqArea = getRequisitanteArea(req, "PEMBA");
      const areaStyle = getAreaStyle(reqArea);

      return (
        <tr
          key={req.id}
          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
        >
          {/* Nome e Cargo */}
          <td className="py-3 px-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center font-bold text-xs shrink-0">
                {req.nome.charAt(0).toUpperCase()}
              </div>
              <div>
                <span className="font-bold text-slate-900 dark:text-white block">
                  {req.nome}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-700 dark:text-orange-300">
                  <Briefcase className="w-3 h-3 shrink-0" />
                  <span>{req.cargo || t('movements.requestor')}</span>
                </span>
              </div>
            </div>
          </td>

          {/* Área de Registo */}
          <td className="py-3 px-4 whitespace-nowrap">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${areaStyle.badge}`}
            >
              <MapPin className="w-3 h-3 shrink-0" />
              <span>{getRequisitanteAreaLabel(reqArea)}</span>
            </span>
          </td>

          {/* Formato Automático */}
          <td className="py-3 px-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
              <span>{formatted}</span>
            </div>
          </td>

          {/* Departamento / Setor */}
          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Building className="w-3 h-3 text-slate-400 shrink-0" />
              <span>{req.departamento || t('shell.operations')}</span>
            </span>
          </td>

          {/* Contacto */}
          <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
            {req.contacto ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums">
                <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                <span>{req.contacto}</span>
              </span>
            ) : (
              <span className="text-slate-400 text-[11px]">N/A</span>
            )}
          </td>

          {/* Requisições */}
          <td className="py-3 px-4 text-center tabular-nums">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold ${
                totalOps > 0
                  ? "bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-500"
              }`}
              title={`${u.saidasCount} Saídas, ${u.entradasCount} Entradas, ${u.rdaCount} RDAs`}
            >
              {totalOps} op.
            </span>
          </td>

          {/* Status */}
          <td className="py-3 px-4 text-center">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                req.status === "ATIVO"
                  ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60"
                  : "bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60"
              }`}
            >
              <span>{req.status}</span>
            </span>
          </td>

          {/* Ações */}
          {isAdminOrSupervisor && (
            <td className="py-3 px-4 text-right whitespace-nowrap">
              <div className="flex items-center justify-end gap-1">
                <button
                  onClick={() => handleOpenEdit(req)}
                  title={t('b4b.editRequestor')}
                  className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(req.id, req.nome)}
                  title={t('b4b.deleteRequestor')}
                  className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </td>
          )}
        </tr>
      );
    });

  return (
    <div className="space-y-4">
      {/* Toast de Sucesso */}
      {actionSuccessToast && (
        <div className="p-3 bg-emerald-600 text-white rounded-xl shadow-lg flex items-center justify-between text-xs font-bold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionSuccessToast}</span>
          </div>
          <button onClick={() => setActionSuccessToast(null)} className="opacity-80 hover:opacity-100 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header Principal */}
      <div className="bg-white dark:bg-[#101b30] p-4 sm:p-6 rounded-2xl border border-slate-200 dark:border-[#233758] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                  {t('b4b.reqMgmtByArea')}</h2>
                <span className="text-xs font-mono font-bold text-orange-700 dark:text-orange-300 tabular-nums">
                  · {requisitantes.length} registados
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('b4b.reqAreaIsolationNote')}</p>
            </div>
          </div>

          {/* Ações do Header */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleSyncHistory}
              title={t('b4b.reextractReqTooltip')}
              className="px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span className="hidden sm:inline">{t('b4b.syncFromHistory')}</span>
              <span className="sm:hidden">{t('topbar.sync')}</span>
            </button>

            <button
              onClick={handleExportExcel}
              className="px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 hover:bg-emerald-100 rounded-xl transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>

            {isAdminOrSupervisor && (
              <button
                onClick={() => handleOpenCreate()}
                className="px-4 py-2 text-xs font-bold text-white bg-orange-500 hover:bg-orange-600 rounded-xl transition flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{t('b4b.newRequestor')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Separadores por Área (Pemba / Afungi / Maputo / Todas) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setFilterArea("ALL");
                setFilterDep("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                filterArea === "ALL"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {t('b4b.allAreasOpen')}{areaCounts.TOTAL})
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterArea("PEMBA");
                setFilterDep("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                filterArea === "PEMBA"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300"
              }`}
            >
              {t('b4b.pembaShortDot')} {areaCounts.PEMBA}
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterArea("AFUNGI");
                setFilterDep("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                filterArea === "AFUNGI"
                  ? "bg-purple-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-purple-700 dark:hover:text-purple-300"
              }`}
            >
              {t('b4b.afungiShortDot')} {areaCounts.AFUNGI}
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterArea("MAPUTO");
                setFilterDep("ALL");
              }}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                filterArea === "MAPUTO"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300"
              }`}
            >
              {t('b4b.maputoShortDot')} {areaCounts.MAPUTO}
            </button>
            {areaCounts.ALL > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFilterArea("ALL");
                  setFilterDep("ALL");
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0 tabular-nums"
              >
                {t('b4b.globalPluralColon')} {areaCounts.ALL}
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-slate-500 font-semibold">{t('b4b.splitByColon')}</span>
            <button
              type="button"
              onClick={() => setGroupBy("AREA")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer whitespace-nowrap ${
                groupBy === "AREA"
                  ? "bg-orange-600 text-white border-orange-600"
                  : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
              }`}
            >
              {t('b4b.regArea')}</button>
            <button
              type="button"
              onClick={() => setGroupBy("DEPARTAMENTO")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer whitespace-nowrap ${
                groupBy === "DEPARTAMENTO"
                  ? "bg-orange-600 text-white border-orange-600"
                  : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
              }`}
            >
              {t('b4b.deptSector')}</button>
          </div>
        </div>

        {/* Barra de Pesquisa e Filtros */}
        <div className="flex flex-col sm:flex-row items-center gap-2.5">
          <div className="relative flex-1 w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('b4b.searchReqPh')}
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white"
            />
            {searchTerm && (
              <button
                onClick={() => setSearchTerm("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as any)}
              className="text-xs p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-300 flex-1 sm:flex-none"
            >
              <option value="ALL">{t('ops.statusAllOpt')}</option>
              <option value="ATIVO">{t('b4a.activePlural')}</option>
              <option value="INATIVO">{t('b4a.inactivePlural')}</option>
            </select>

            <select
              value={filterDep}
              onChange={(e) => setFilterDep(e.target.value)}
              className="text-xs p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-slate-700 dark:text-slate-300 flex-1 sm:flex-none max-w-[200px] truncate"
            >
              <option value="ALL">{t('b4b.deptsAll')}</option>
              {distinctDeps.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Secções Separadas por Área / Departamento */}
      {groupedSections.length === 0 ? (
        <div className="bg-white dark:bg-[#101b30] rounded-2xl border border-slate-200 dark:border-[#233758] py-12 text-center text-slate-400">
          <UserCheck className="w-8 h-8 mx-auto mb-2 opacity-40 text-slate-400" />
          <p className="font-bold text-sm text-slate-600 dark:text-slate-300">
            {t('b4b.noReqInArea')}</p>
          <p className="text-xs mt-1">
            {t('b4b.adjustFiltersOrNewReq')}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedSections.map((section) => {
            const areaTheme = section.areaKey ? getAreaStyle(section.areaKey) : null;
            return (
              <div
                key={section.key}
                className="bg-white dark:bg-[#101b30] rounded-2xl border border-slate-200 dark:border-[#233758] overflow-hidden"
              >
                <div
                  className={`px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 ${
                    areaTheme ? areaTheme.headerBg : "bg-slate-50 dark:bg-slate-900/60"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <MapPin className={`w-4 h-4 shrink-0 ${areaTheme ? areaTheme.dot : "text-orange-500"}`} />
                    <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                      {section.title}
                    </h3>
                    <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      · {section.items.length} {section.items.length === 1 ? "requisitante" : "requisitantes"}
                    </span>
                  </div>

                  {isAdminOrSupervisor && section.areaKey && (
                    <button
                      type="button"
                      onClick={() => handleOpenCreate(section.areaKey!)}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3 text-orange-500" />
                      <span>{t('b4b.registerIn')} {getRequisitanteAreaLabel(section.areaKey)}</span>
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        <th className="py-2.5 px-4">{t('b4b.reqAndRole')}</th>
                        <th className="py-2.5 px-4">{t('b4b.area')}</th>
                        <th className="py-2.5 px-4">{t('b4b.docFormat')}</th>
                        <th className="py-2.5 px-4">{t('b4b.deptSector')}</th>
                        <th className="py-2.5 px-4">{t('b4b.contact')}</th>
                        <th className="py-2.5 px-4 text-center">{t('shell.operations')}</th>
                        <th className="py-2.5 px-4 text-center">{t('rda.status')}</th>
                        {isAdminOrSupervisor && <th className="py-2.5 px-4 text-right">{t('table.actions')}</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {renderRows(section.items)}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Criação / Edição de Requisitante */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
            {/* Header Modal */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-orange-500 to-amber-600 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <UserCheck className="w-5 h-5" />
                <div>
                  <h3 className="text-sm sm:text-base font-bold">
                    {editingId ? t('b4b.editRequestor') : t('modals.registerNewRequestor')}
                  </h3>
                  <p className="text-[11px] text-orange-100">
                    {t('b4b.areaExclusiveHint')}</p>
                </div>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-white/80 hover:text-white rounded-lg hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Formulário */}
            <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
              {formFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                    formFeedback.type === "error"
                      ? "bg-rose-50 text-rose-700 border border-rose-200"
                      : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  }`}
                >
                  {formFeedback.type === "error" ? (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  <span>{formFeedback.message}</span>
                </div>
              )}

              {/* Área de Registo (Isolamento por Armazém / Frente de Obra) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('b4b.regAreaWhReqCaps')}</label>
                <select
                  value={area}
                  onChange={(e) => setArea(normalizeRequisitanteArea(e.target.value, "PEMBA"))}
                  className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-bold"
                >
                  {REQUISITANTE_AREA_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {t('b4b.reqAreaOnlyHint')}</p>
              </div>

              {/* Nome Completo */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('modals.fullNameUpperReq')}</label>
                <input
                  type="text"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder={t('b4b.exReqNames')}
                  required
                  className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                />
              </div>

              {/* Cargo / Função Oficial */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('modals.officialRoleUpperReq')}</label>
                <input
                  type="text"
                  list="cargos-suggestions"
                  value={cargo}
                  onChange={(e) => setCargo(e.target.value)}
                  placeholder={t('b4b.exReqRoles')}
                  required
                  className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                />
                <datalist id="cargos-suggestions">
                  {COMMON_CARGOS.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>

                <div className="flex flex-wrap gap-1 mt-1.5">
                  {["Warehouse Manager", "Mecânico Chefe", "Operador de Escavadora", "Eletricista Auto", "Storekeeper"].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setCargo(s)}
                      className="px-2 py-0.5 text-[10px] rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-orange-100 dark:hover:bg-orange-950/60 hover:text-orange-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                    >
                      + {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Preview do Formato */}
              <div className="p-3 rounded-xl bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-bold text-orange-700 dark:text-orange-300 uppercase tracking-wider block">
                    {t('b4b.officialFormatPreview')}</span>
                  <p className="text-xs font-black text-slate-900 dark:text-white mt-0.5 font-mono">
                    {nome || cargo ? formatRequisitanteWithCargo(nome || "Nome", cargo || "Cargo") : t('modals.nameRolePlaceholder')}
                  </p>
                </div>
                <span className="text-[11px] font-bold text-orange-700 dark:text-orange-300 shrink-0">
                  {getRequisitanteAreaLabel(area)}
                </span>
              </div>

              {/* Departamento & Contacto */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('modals.deptSectorUpper')}</label>
                  <input
                    type="text"
                    list="deps-suggestions"
                    value={departamento}
                    onChange={(e) => setDepartamento(e.target.value)}
                    placeholder={t('b4b.exDept')}
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white"
                  />
                  <datalist id="deps-suggestions">
                    {COMMON_DEPARTAMENTOS.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('b4b.contactPhoneCaps')}</label>
                  <input
                    type="text"
                    value={contacto}
                    onChange={(e) => setContacto(e.target.value)}
                    placeholder={t('b4b.exPhone')}
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Status */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('b4b.opStatusCaps')}</label>
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="ATIVO"
                      checked={status === "ATIVO"}
                      onChange={() => setStatus("ATIVO")}
                      className="text-orange-500 focus:ring-orange-500"
                    />
                    <span>{t('b4b.activeAreaSuggestions')}</span>
                  </label>

                  <label className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="radio"
                      name="status"
                      value="INATIVO"
                      checked={status === "INATIVO"}
                      onChange={() => setStatus("INATIVO")}
                      className="text-orange-500 focus:ring-orange-500"
                    />
                    <span>{t('dynamic.status.inactive')}</span>
                  </label>
                </div>
              </div>

              {/* Observações */}
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('b4b.additionalNotesCaps')}</label>
                <textarea
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder={t('b4b.internalReqNotesPh')}
                  rows={2}
                  className="w-full text-xs p-2 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white"
                />
              </div>

              {/* Botões do Formulário */}
              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
                >
                  {t('common.cancel')}</button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-orange-500 hover:bg-orange-600 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{editingId ? t('rdaTracking.saveChanges') : t('b4b.registerRequestor')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
