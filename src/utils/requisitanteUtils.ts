import { RequisitanteArea, RequisitanteRecord, SheetsDatabase, WarehouseContext } from "../types";
import { determineRecordWarehouse, WarehouseId } from "./warehouseUtils";

export const REQUISITANTE_AREA_OPTIONS: Array<{ value: RequisitanteArea; label: string; shortLabel: string }> = [
  { value: "PEMBA", label: "Pemba (PB · Projeto 8900)", shortLabel: "Pemba (PB)" },
  { value: "AFUNGI", label: "Afungi (AF · Palma / LNG)", shortLabel: "Afungi (AF)" },
  { value: "MAPUTO", label: "Maputo (MP · Sede / Central)", shortLabel: "Maputo (MP)" },
  { value: "ALL", label: "Todas as Áreas (Global)", shortLabel: "Todas as Áreas" },
];

/**
 * Tenta extrair uma área explícita a partir de texto (ex: "PB - Pemba", "AFUNGI", "MP001").
 * Devolve null quando não há menção explícita.
 */
export function parseExplicitRequisitanteArea(raw?: unknown): RequisitanteArea | null {
  if (raw === undefined || raw === null) return null;
  const upper = String(raw)
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  if (!upper) return null;
  if (upper === "ALL" || upper === "TODAS" || upper === "TODOS" || upper === "GLOBAL" || upper === "TODAS AS AREAS") {
    return "ALL";
  }
  if (upper === "AFUNGI" || upper === "AF" || upper.startsWith("AF -") || upper.startsWith("AF-") || upper.includes("AFUNGI") || upper.includes("PALMA") || upper.includes("LNG")) {
    return "AFUNGI";
  }
  if (upper === "MAPUTO" || upper === "MP" || upper === "MPT" || upper.startsWith("MP -") || upper.startsWith("MP-") || upper.includes("MAPUTO") || upper.includes("SEDE")) {
    return "MAPUTO";
  }
  if (upper === "PEMBA" || upper === "PB" || upper.startsWith("PB -") || upper.startsWith("PB-") || upper.includes("PEMBA") || upper.includes("8900")) {
    return "PEMBA";
  }
  return null;
}

export function normalizeRequisitanteArea(
  raw?: unknown,
  fallback: RequisitanteArea = "PEMBA"
): RequisitanteArea {
  return parseExplicitRequisitanteArea(raw) ?? fallback;
}

export function getRequisitanteArea(
  req?: Partial<RequisitanteRecord> | null,
  fallback: RequisitanteArea = "PEMBA"
): RequisitanteArea {
  if (!req) return fallback;
  return parseExplicitRequisitanteArea(req.area ?? req.warehouse_id) ?? fallback;
}

export function getRequisitanteAreaLabel(area?: unknown): string {
  const norm = normalizeRequisitanteArea(area, "PEMBA");
  if (norm === "AFUNGI") return "Afungi (AF)";
  if (norm === "MAPUTO") return "Maputo (MP)";
  if (norm === "ALL") return "Todas as Áreas";
  return "Pemba (PB)";
}

/**
 * Filtra requisitantes exclusivamente para a área solicitada ("PEMBA" | "AFUNGI" | "MAPUTO"),
 * garantindo que pessoas registadas numa área não saem noutras áreas.
 * Quando targetArea é "ALL" ou vazio, devolve toda a lista.
 */
export function filterRequisitantesByArea(
  list: RequisitanteRecord[],
  targetArea?: WarehouseContext | RequisitanteArea | string,
  options?: { onlyActive?: boolean; includeGlobalAll?: boolean }
): RequisitanteRecord[] {
  const safeList = Array.isArray(list) ? list : [];
  const onlyActive = options?.onlyActive ?? false;
  const includeGlobalAll = options?.includeGlobalAll ?? true;

  const targetNorm = parseExplicitRequisitanteArea(targetArea);

  const filtered = safeList.filter((item) => {
    if (!item || !item.nome) return false;
    if (onlyActive && item.status === "INATIVO") return false;
    if (!targetNorm || targetNorm === "ALL") return true;

    const itemArea = getRequisitanteArea(item, "PEMBA");
    if (itemArea === targetNorm) return true;
    if (includeGlobalAll && itemArea === "ALL") return true;
    return false;
  });

  // Garante sem duplicação por nome dentro do contexto filtrado
  const seen = new Set<string>();
  const deduped: RequisitanteRecord[] = [];
  for (const r of filtered) {
    const k = normalizeKey(r.nome);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    deduped.push(r);
  }

  return deduped;
}

/**
 * Catálogo Padrão de Requisitantes e Funções Oficiais do Projeto RENCO Pemba (8900)
 * Associados estritamente à área PEMBA para não aparecerem noutras áreas.
 */
export const DEFAULT_RENCO_REQUISITANTES: RequisitanteRecord[] = [
  {
    id: "req-001",
    nome: "Percélio Raiva",
    cargo: "Warehouse Manager",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Armazém & Logística",
    contacto: "+258 84 000 0001",
    status: "ATIVO",
    observacoes: "Gestor Geral do Armazém Pemba",
  },
  {
    id: "req-002",
    nome: "Carlos Macuácua",
    cargo: "Mecânico Chefe",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Manutenção Pesada",
    contacto: "+258 84 000 0002",
    status: "ATIVO",
    observacoes: "Responsável por Frotas Pesadas & Diagnósticos",
  },
  {
    id: "req-003",
    nome: "António Matola",
    cargo: "Operador de Escavadora",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Operações de Obra",
    contacto: "+258 84 000 0003",
    status: "ATIVO",
    observacoes: "Operador CAT 320D / Escavações",
  },
  {
    id: "req-004",
    nome: "Carlos Muianga",
    cargo: "Eletricista Auto & Geradores",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Eletromecânica",
    contacto: "+258 84 000 0004",
    status: "ATIVO",
    observacoes: "Especialista em Sistemas Elétricos e Geradores",
  },
  {
    id: "req-005",
    nome: "Francisco Sitoe",
    cargo: "Encarregado de Obra",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Construção Civil",
    contacto: "+258 84 000 0005",
    status: "ATIVO",
    observacoes: "Supervisão de Frente de Trabalho e Produção",
  },
  {
    id: "req-006",
    nome: "Alberto Mondlane",
    cargo: "Técnico de Frotas",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Oficina Mecânica",
    contacto: "+258 84 000 0006",
    status: "ATIVO",
    observacoes: "Revisões Periódicas e Lubrificação",
  },
  {
    id: "req-007",
    nome: "Fernando Cossa",
    cargo: "Motorista de Camião Basculante",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Transportes & Logística",
    contacto: "+258 84 000 0007",
    status: "ATIVO",
    observacoes: "Transporte de Agregados e Materiais Pesados",
  },
  {
    id: "req-008",
    nome: "Mário Tembe",
    cargo: "Soldador Industrial",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Serralharia & Caldeiraria",
    contacto: "+258 84 000 0008",
    status: "ATIVO",
    observacoes: "Soldadura Estrutural e Reparação de Baldes",
  },
  {
    id: "req-009",
    nome: "José Langa",
    cargo: "Storekeeper",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Armazém & Logística",
    contacto: "+258 84 000 0009",
    status: "ATIVO",
    observacoes: "Fiel de Armazém / Movimentação de Materiais",
  },
  {
    id: "req-010",
    nome: "Daniel Cuambe",
    cargo: "Supervisor de Manutenção",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Manutenção Geral",
    contacto: "+258 84 000 0010",
    status: "ATIVO",
    observacoes: "Planeamento de Preventivas e Corretivas",
  },
  {
    id: "req-011",
    nome: "Paulo Chissano",
    cargo: "Técnico Hidráulico",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Sistemas Hidráulicos",
    contacto: "+258 84 000 0011",
    status: "ATIVO",
    observacoes: "Bombas, Cilindros e Mangueiras Hidráulicas",
  },
  {
    id: "req-012",
    nome: "Arnaldo Guambe",
    cargo: "Operador de Empilhador",
    area: "PEMBA",
    warehouse_id: "PEMBA",
    departamento: "Logística de Pátio",
    contacto: "+258 84 000 0012",
    status: "ATIVO",
    observacoes: "Carga, Descarga e Organização de Prateleiras",
  },
];

/**
 * Formata o Requisitante com o Nome e o Cargo entre parênteses: "Nome (Cargo)"
 * Exemplo: Percélio Raiva (Warehouse Manager)
 */
export function formatRequisitanteWithCargo(nome: string, cargo?: string): string {
  const cleanNome = (nome || "").trim();
  const cleanCargo = (cargo || "").trim();

  if (!cleanNome) return "";

  const match = cleanNome.match(/^(.*?)\s*\((.*?)\)$/);
  if (match) {
    const existingName = match[1].trim();
    const existingCargo = match[2].trim();
    const finalCargo = cleanCargo || existingCargo;
    return finalCargo ? `${existingName} (${finalCargo})` : existingName;
  }

  if (cleanCargo) {
    return `${cleanNome} (${cleanCargo})`;
  }

  return cleanNome;
}

/**
 * Extrai o Nome e o Cargo a partir de uma string formatada como "Nome (Cargo)" ou "Nome - Cargo"
 */
export function parseRequisitante(str: any): { nome: string; cargo: string } {
  if (str === null || str === undefined) return { nome: "", cargo: "" };
  const raw = String(str).trim();
  if (!raw) return { nome: "", cargo: "" };

  const parenMatch = raw.match(/^(.*?)\s*\((.*?)\)$/);
  if (parenMatch) {
    return {
      nome: parenMatch[1].trim(),
      cargo: parenMatch[2].trim(),
    };
  }

  const dashMatch = raw.match(/^(.*?)\s*[-/|:]\s*(.*?)$/);
  if (dashMatch && dashMatch[2].trim().length > 0) {
    return {
      nome: dashMatch[1].trim(),
      cargo: dashMatch[2].trim(),
    };
  }

  return {
    nome: raw,
    cargo: "",
  };
}

/**
 * Normaliza e gera chave única de comparação
 */
function normalizeKey(str: any): string {
  if (str === null || str === undefined) return "";
  return String(str)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

/**
 * Extrai e consolida todos os requisitantes existentes na base de dados
 * separando estritamente por ÁREA (PEMBA, AFUNGI, MAPUTO) conforme o registo
 * de origem (Saídas, Entradas, RDA ou registo manual).
 */
export function extractRequisitantesFromDatabase(
  db: Partial<SheetsDatabase>
): RequisitanteRecord[] {
  // Mapa por área+nome: garante que cada requisitante fica associado apenas às áreas onde foi registado
  const map = new Map<string, RequisitanteRecord>();
  const globalNames = new Set<string>();

  // Pré-mapeamento histórico de em qual(is) armazém(ns)/área(s) cada nome apareceu
  const historyAreasByName = new Map<string, Set<WarehouseId>>();
  const registerHistoryArea = (rawName: any, rec: any) => {
    const parsed = parseRequisitante(rawName);
    const key = normalizeKey(parsed.nome);
    if (!key || parsed.nome.length < 2) return;
    const wh = determineRecordWarehouse(rec, "PEMBA");
    let set = historyAreasByName.get(key);
    if (!set) {
      set = new Set<WarehouseId>();
      historyAreasByName.set(key, set);
    }
    set.add(wh);
  };

  if (Array.isArray(db?.saidas)) {
    db.saidas.forEach((s) => s?.REQUESTOR && registerHistoryArea(s.REQUESTOR, s));
  }
  if (Array.isArray(db?.entradas)) {
    db.entradas.forEach((e) => e?.REQUESTOR && registerHistoryArea(e.REQUESTOR, e));
  }
  if (Array.isArray(db?.rda)) {
    db.rda.forEach((r) => r?.REQUESTOR && registerHistoryArea(r.REQUESTOR, r));
  }

  const explicitIds = new Set<string>();
  const manualLockedNames = new Set<string>();
  if (Array.isArray(db?.requisitantes)) {
    db.requisitantes.forEach((req) => {
      if (!req) return;
      if (req.id) explicitIds.add(req.id);
      if (req.areaManual && req.nome) {
        const parsed = parseRequisitante(req.nome);
        const nk = normalizeKey(parsed.nome || req.nome);
        if (nk) manualLockedNames.add(nk);
      }
    });
  }

  // 1. Catálogo Padrão Renco (Pemba 8900) — apenas se o ID/nome não foi editado manualmente para outra área
  DEFAULT_RENCO_REQUISITANTES.forEach((def) => {
    const nameKey = normalizeKey(def.nome);
    if (explicitIds.has(def.id) || (nameKey && manualLockedNames.has(nameKey))) {
      return;
    }
    const area: RequisitanteArea = getRequisitanteArea(def, "PEMBA");
    if (nameKey) {
      map.set(`${area}::${nameKey}`, { ...def, area, warehouse_id: area });
    }
  });

  // 2. Registos explícitos em db.requisitantes
  if (Array.isArray(db?.requisitantes)) {
    db.requisitantes.forEach((req) => {
      if (!req || !req.nome) return;
      const parsed = parseRequisitante(req.nome);
      const cleanNome = parsed.nome || req.nome;
      const cleanCargo = req.cargo || parsed.cargo || "Requisitante";
      const nameKey = normalizeKey(cleanNome);
      if (!nameKey) return;

      const explicitArea = parseExplicitRequisitanteArea(req.area ?? req.warehouse_id);
      let resolvedArea: RequisitanteArea;

      if (explicitArea) {
        resolvedArea = explicitArea;
      } else {
        // Registo legado sem área explícita: infere pela única área do histórico (ou PEMBA)
        const histSet = historyAreasByName.get(nameKey);
        if (histSet && histSet.size === 1) {
          resolvedArea = Array.from(histSet)[0];
        } else {
          resolvedArea = "PEMBA";
        }
      }

      if (resolvedArea === "ALL") {
        globalNames.add(nameKey);
      }

      const compoundKey = `${resolvedArea}::${nameKey}`;
      const existing = map.get(compoundKey);
      map.set(compoundKey, {
        id: req.id || existing?.id || `req-${resolvedArea.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nome: cleanNome,
        cargo: cleanCargo,
        area: resolvedArea,
        warehouse_id: resolvedArea,
        areaManual: req.areaManual ?? existing?.areaManual,
        departamento: req.departamento || existing?.departamento || "Operações",
        contacto: req.contacto || existing?.contacto || "",
        email: req.email || existing?.email || "",
        status: req.status || "ATIVO",
        observacoes: req.observacoes || existing?.observacoes || "",
        createdAt: req.createdAt || existing?.createdAt,
      });
    });
  }

  const upsertFromHistory = (
    raw: unknown,
    rec: any,
    defaultCargo: string,
    defaultDept: string,
    defaultObs: string
  ) => {
    if (!raw || typeof raw !== "string") return;
    const parsed = parseRequisitante(raw);
    if (!parsed.nome || parsed.nome.length < 2) return;
    const nameKey = normalizeKey(parsed.nome);
    if (!nameKey || globalNames.has(nameKey) || manualLockedNames.has(nameKey)) return;

    const area: WarehouseId = determineRecordWarehouse(rec, "PEMBA");
    const compoundKey = `${area}::${nameKey}`;
    if (!map.has(compoundKey)) {
      map.set(compoundKey, {
        id: `req-hist-${area.toLowerCase()}-${nameKey.slice(0, 8)}-${Math.random().toString(36).slice(2, 5)}`,
        nome: parsed.nome,
        cargo: parsed.cargo || defaultCargo,
        area,
        warehouse_id: area,
        departamento: defaultDept,
        status: "ATIVO",
        observacoes: defaultObs,
      });
    }
  };

  // 3. Extrai do histórico de Saídas (tagged com a área exata da saída)
  if (Array.isArray(db?.saidas)) {
    db.saidas.forEach((s) =>
      upsertFromHistory(
        s?.REQUESTOR,
        s,
        "Requisitante / Obra",
        "Operações de Campo",
        `Importado automaticamente de Saídas (${determineRecordWarehouse(s, "PEMBA")})`
      )
    );
  }

  // 4. Extrai do histórico de Entradas (tagged com a área exata da entrada)
  if (Array.isArray(db?.entradas)) {
    db.entradas.forEach((e) =>
      upsertFromHistory(
        e?.REQUESTOR,
        e,
        "Requisitante / Entradas",
        "Logística",
        `Importado automaticamente de Entradas (${determineRecordWarehouse(e, "PEMBA")})`
      )
    );
  }

  // 5. Extrai de RDA (tagged com a área exata da RDA)
  if (Array.isArray(db?.rda)) {
    db.rda.forEach((r) =>
      upsertFromHistory(
        r?.REQUESTOR,
        r,
        "Solicitante RDA",
        "Engenharia / Aquisições",
        `Importado automaticamente de RDA (${determineRecordWarehouse(r, "PEMBA")})`
      )
    );
  }

  return Array.from(map.values()).sort((a, b) => {
    const areaCmp = getRequisitanteArea(a).localeCompare(getRequisitanteArea(b));
    if (areaCmp !== 0) return areaCmp;
    return a.nome.localeCompare(b.nome);
  });
}

/**
 * Pesquisa inteligente de requisitantes
 */
export function searchRequisitantes(
  list: RequisitanteRecord[],
  searchTerm: string
): RequisitanteRecord[] {
  if (!searchTerm) return list;
  const strTerm = String(searchTerm).trim();
  if (!strTerm) return list;
  const term = strTerm.toLowerCase();

  return list.filter((item) => {
    const formatted = formatRequisitanteWithCargo(item.nome, item.cargo).toLowerCase();
    const nome = (item.nome || "").toLowerCase();
    const cargo = (item.cargo || "").toLowerCase();
    const dep = (item.departamento || "").toLowerCase();
    const area = getRequisitanteAreaLabel(getRequisitanteArea(item)).toLowerCase();
    const contacto = (item.contacto || "").toLowerCase();

    return (
      formatted.includes(term) ||
      nome.includes(term) ||
      cargo.includes(term) ||
      dep.includes(term) ||
      area.includes(term) ||
      contacto.includes(term)
    );
  });
}

/**
 * Remove qualquer cargo ou informação entre parênteses, deixando apenas o nome limpo do requisitante.
 * Ex: "Percélio Raiva (Warehouse Manager)" -> "Percélio Raiva"
 */
export function cleanRequestorName(name: any): string {
  if (name === null || name === undefined) return "";
  const raw = String(name);
  if (!raw.trim()) return "";
  let cleaned = raw.replace(/\s*\(.*?\)/g, "");
  cleaned = cleaned.replace(/\s*\(.*$/g, "");
  cleaned = cleaned.replace(/[()]/g, "");
  return cleaned.trim();
}
