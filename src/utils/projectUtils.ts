/**
 * Mapeamento Oficial de Projetos e Commesse MOZ - RENCO Pemba (Projeto 8900)
 */

export interface RencoProject {
  code: string;
  name: string;
}

export const RENCO_PROJECTS: RencoProject[] = [
  { code: "7716", name: "GENERALE MOZAMBICO" },
  { code: "7748", name: "TERRENO MURREBUE" },
  { code: "7775", name: "MOZAMBICO BASE INDUSTRIALE" },
  { code: "7781", name: "GESTIONE MECUFI BEACH RESORT" },
  { code: "7835", name: "MANUTENZIONE STRAORDINARIA MECUFI" },
  { code: "7854", name: "VILLA PEMBA" },
  { code: "7865", name: "GEST. PALAZZINA GINGONE" },
  { code: "7959", name: "GEST. ITALSEC" },
  { code: "7933", name: "GEST.PALAZZINA HINOS" },
  { code: "7966", name: "MAINT PEMBA HANGAR" },
  { code: "7984", name: "MAINT STRAOR. ALTO GINGONE" },
  { code: "7985", name: "TERRENO RENCO IREM PALMA" },
  { code: "8058", name: "FIT OUT WORK ALTO GINGONE" },
  { code: "8074", name: "INVESTIMENTO NIASSA ECOLODGE" },
  { code: "8075", name: "COSTRUZ. CAMPO 1500" },
  { code: "8081", name: "COSTRUZ. PBT FASE 1" },
  { code: "8092", name: "BASE RENCOTEK PALMA" },
  { code: "8095", name: "MANUTENZ. STRAORD. HINOS" },
  { code: "8125", name: "ENI ROVUMA CIVIL WORKS& EQUIPM." },
  { code: "8129", name: "CAMPO CCSJV OFF SHORE" },
  { code: "8130", name: "CAMPO CCSJV ON SHORE" },
  { code: "8143", name: "PRODUZ. CALCESTRUZZO PALMA" },
  { code: "8145", name: "GEST. BASE RENCOTEK PALMA" },
  { code: "8180", name: "IMPLEMENTAZ. JDE" },
  { code: "8156", name: "SVILUPPO HOTEL MAPUTO" },
  { code: "8157", name: "SVILUPPO POLO AGROALIM. PEMBA" },
  { code: "8158", name: "SVILUPPO ZERUM FARM FOTOVOLT." },
  { code: "8162", name: "GENERALE MOZESTATE" },
  { code: "8175", name: "TEMPORARY BUILDING CCS OFF SHORE" },
  { code: "8179", name: "TEMPORARY BUILDING CCS ON SHORE" },
  { code: "8173", name: "GESTIONE CAMPO 1500 PALMA" },
  { code: "8200", name: "GESTIONE PEMBA BULK TERMINAL" },
  { code: "8201", name: "GENERALE CD PROPERTIES" },
  { code: "8205", name: "MANUTENZ. STRAORD. PBT" },
  { code: "8213", name: "GESTIONE IMP. CALCESTRUZZO" },
  { code: "8223", name: "PALAZZINA ALTO GINGONE" },
  { code: "8224", name: "MANUTENZ. STRAORD. PALAZZ 2" },
  { code: "8256", name: "GEST. PALAZZINA 2 ALTO GINGONE" },
  { code: "8362", name: "PBT 2a FASE COSTRUZIONE" },
  { code: "8340", name: "EPC ZENUM FARM" },
  { code: "8840", name: "MAPUTO DRAINAGE" },
  { code: "8880", name: "TEMPORARY UTILITIES CCSJV" },
  { code: "8900", name: "MANUTENZ. MEZZI CABO DELGADO" },
];

/**
 * Normaliza uma string de código/nome para busca
 */
function cleanQuery(q: any): string {
  if (q === null || q === undefined) return "";
  return String(q)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

/**
 * Obtém a descrição oficial da Commesse Moz dado o código do projeto
 */
export function getCommesseDescriptionForProject(codeOrQuery: any): string {
  const p = findProject(codeOrQuery);
  return p ? p.name : "";
}

/**
 * Busca projeto por código exato, código limpo ou nome
 */
export function findProject(query: any): RencoProject | null {
  if (query === null || query === undefined) return null;
  const raw = String(query).trim();
  if (!raw || raw === "-" || raw === "N/A" || raw === "Sem Commesse") return null;
  const clean = cleanQuery(raw);
  if (!clean) return null;

  // 1. Match direto por código exato (ex: "8900", "7716")
  const byCode = RENCO_PROJECTS.find((p) => p.code === raw || cleanQuery(p.code) === clean);
  if (byCode) return byCode;

  // 2. Se a query for no formato "8900 - MANUTENZ..." ou "8900 MANUTENZ..."
  const codePrefixMatch = raw.match(/^(\d{4})\b/);
  if (codePrefixMatch) {
    const code = codePrefixMatch[1];
    const match = RENCO_PROJECTS.find((p) => p.code === code);
    if (match) return match;
  }

  // 3. Match por nome exato ou contenção
  const byName = RENCO_PROJECTS.find((p) => cleanQuery(p.name) === clean);
  if (byName) return byName;

  const byNameIncludes = RENCO_PROJECTS.find((p) => {
    const pClean = cleanQuery(p.name);
    return pClean.includes(clean) || clean.includes(pClean);
  });
  if (byNameIncludes) return byNameIncludes;

  return null;
}
