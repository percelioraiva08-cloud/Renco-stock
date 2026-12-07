/**
 * Motor de Geração e Biblioteca de Avatares Industriais & Corporativos
 * Estilo: Ilustração Vetorial Plana Circular (Flat Vector Avatar Art)
 * Baseado na referência estética do utilizador:
 * - Moldura circular com fundo azul pastel suave (#B8D3E6) e cenários temáticos
 * - Supervisores com prancheta de inspeção e fundo de escritório / armazém
 * - Mecânicos e técnicos com capacetes EPI (branco, azul, amarelo, laranja, verde)
 * - Óculos característicos (retangulares pretos, redondos, de segurança)
 * - Diversidade de cortes de cabelo, penteados, barbas e fardamentos
 */

export interface AvatarConfig {
  id?: string;
  name?: string;
  role?: string;
  category: 'mecanica' | 'portuario' | 'supervisor' | 'operario' | 'escritorio';
  gender?: 'male' | 'female' | 'neutral';
  skinTone: string;          // Hex color for skin
  hairStyle: string;         // 'short-neat' | 'buzz' | 'curly-afro' | 'slick' | 'wavy' | 'bun-top' | 'bob' | 'ponytail' | 'hijab' | 'turban' | 'bald'
  hairColor: string;         // Hex color for hair
  facialHair: string;        // 'none' | 'beard' | 'stubble' | 'mustache' | 'goatee'
  expression: string;        // 'confident' | 'smile' | 'focused' | 'serious'
  greaseSmudge?: boolean;    // Mancha de graxa de oficina no rosto
  helmet: string;            // 'none' | 'white' | 'yellow' | 'blue' | 'orange' | 'green' | 'cap-blue' | 'cap-yellow' | 'cap-red' | 'cap-black'
  eyewear: string;           // 'none' | 'glasses-black' | 'glasses-round' | 'safety-glasses' | 'sunglasses'
  earwear: string;           // 'none' | 'earmuffs'
  outfit: string;            // 'blazer-white-collar' | 'suit-tie' | 'crewneck-blue' | 'crewneck-red' | 'crewneck-yellow' | 'crewneck-dark' | 'supervisor-shirt' | 'supervisor-polo' | 'highvis-orange' | 'highvis-yellow' | 'mechanic-blue' | 'mechanic-gray' | 'hse-green'
  tool: string;              // 'none' | 'clipboard' | 'wrench' | 'radio' | 'scanner' | 'multimeter'
  background: string;        // 'pastel-blue' | 'office' | 'warehouse' | 'workshop' | 'port' | 'pastel-warm' | 'pastel-mint' | 'pastel-slate'
}

export const SKIN_TONES = [
  { id: '#F5D0B5', name: 'Claro 1', class: 'bg-[#F5D0B5]' },
  { id: '#E8B996', name: 'Claro 2', class: 'bg-[#E8B996]' },
  { id: '#D0956F', name: 'Moreno Claro', class: 'bg-[#D0956F]' },
  { id: '#B4764D', name: 'Moreno Médio', class: 'bg-[#B4764D]' },
  { id: '#8D532B', name: 'Castanho Escuro', class: 'bg-[#8D532B]' },
  { id: '#62381E', name: 'Escuro', class: 'bg-[#62381E]' },
  { id: '#3D2213', name: 'Muito Escuro', class: 'bg-[#3D2213]' },
];

export const HAIR_COLORS = [
  { id: '#1E1E1E', name: 'Preto', class: 'bg-neutral-900' },
  { id: '#3B2416', name: 'Castanho Escuro', class: 'bg-amber-950' },
  { id: '#7A4822', name: 'Castanho Médio', class: 'bg-amber-800' },
  { id: '#B87333', name: 'Ruivo / Cobre', class: 'bg-orange-700' },
  { id: '#E0A96D', name: 'Louro Dourado', class: 'bg-amber-300' },
  { id: '#9CA3AF', name: 'Grisalho', class: 'bg-gray-400' },
  { id: '#E5E7EB', name: 'Branco / Prata', class: 'bg-gray-200' },
];

export const HELMET_OPTIONS = [
  { id: 'none', name: 'Sem Capacete (Cabelo Livre / Estilo Foto)', icon: '🧑', color: '#94A3B8' },
  { id: 'white', name: 'Capacete Branco (Supervisor / Engenheiro)', icon: '⛑️', color: '#FFFFFF' },
  { id: 'yellow', name: 'Capacete Amarelo (Operador / Obra)', icon: '👷', color: '#FACC15' },
  { id: 'blue', name: 'Capacete Azul (Mecânico / Eletricista)', icon: '🔧', color: '#2563EB' },
  { id: 'orange', name: 'Capacete Laranja (Portuário / Rigger)', icon: '⚓', color: '#F97316' },
  { id: 'green', name: 'Capacete Verde (HSE / Segurança)', icon: '🛡️', color: '#16A34A' },
  { id: 'cap-yellow', name: 'Boné Amarelo Virado (Estilo Foto)', icon: '🧢', color: '#F59E0B' },
  { id: 'cap-blue', name: 'Boné de Oficina Azul Renco', icon: '🧢', color: '#1D4ED8' },
  { id: 'cap-red', name: 'Boné de Oficina Vermelho', icon: '🧢', color: '#DC2626' },
  { id: 'cap-black', name: 'Boné de Oficina Preto', icon: '🧢', color: '#18181B' },
];

export const EYEWEAR_OPTIONS = [
  { id: 'none', name: 'Sem Óculos', icon: '👀' },
  { id: 'glasses-black', name: 'Óculos Pretos Retangulares (Estilo Foto)', icon: '👓' },
  { id: 'glasses-round', name: 'Óculos Pretos Redondos (Estilo Foto)', icon: '🧐' },
  { id: 'safety-glasses', name: 'Óculos de Proteção Transparentes (EPI)', icon: '🥽' },
  { id: 'sunglasses', name: 'Óculos de Sol Polarizados Anti-UV', icon: '🕶️' },
];

export const HAIR_STYLE_OPTIONS = [
  { id: 'short-neat', name: 'Curto Clássico / Executivo (Foto)', icon: '💇‍♂️' },
  { id: 'buzz', name: 'Corte Raspado / Máquina', icon: '✂️' },
  { id: 'curly-afro', name: 'Afro Volumoso (Foto)', icon: '🦱' },
  { id: 'slick', name: 'Penteado com Risco ao Lado', icon: '✨' },
  { id: 'wavy', name: 'Ondulado com Volume', icon: '🌊' },
  { id: 'bob', name: 'Corte Bob Feminino (Foto)', icon: '💇‍♀️' },
  { id: 'ponytail', name: 'Rabo de Cavalo (Foto)', icon: '👱‍♀️' },
  { id: 'bun-top', name: 'Coque no Topo da Cabeça (Foto)', icon: '👑' },
  { id: 'hijab', name: 'Hijab / Véu Elegante (Foto)', icon: '🧕' },
  { id: 'turban', name: 'Turbante Clássico (Foto)', icon: '👳' },
  { id: 'bald', name: 'Careca / Sem Cabelo (Foto)', icon: '👨‍🦲' },
];

export const OUTFIT_OPTIONS = [
  { id: 'supervisor-shirt', name: 'Camisa Social com Colarinho e Crachá', desc: 'Gestão, Chefia de Armazém e Engenharia', color: '#FFFFFF' },
  { id: 'blazer-white-collar', name: 'Blazer Escuro com Camisa Branca (Estilo Foto)', desc: 'Reuniões executivas e supervisão geral', color: '#1E293B' },
  { id: 'suit-tie', name: 'Terno Formal com Gravata Azul (Estilo Foto)', desc: 'Diretoria e coordenação de projetos', color: '#2563EB' },
  { id: 'supervisor-polo', name: 'Polo Renco de Supervisor com Crachá', desc: 'Uniforme de chefia no armazém e cais', color: '#0F172A' },
  { id: 'crewneck-blue', name: 'Camisola Azul Petróleo (Estilo Foto)', desc: 'Casual profissional', color: '#0284C7' },
  { id: 'crewneck-red', name: 'Camisola / Top Coral Vermelho (Estilo Foto)', desc: 'Destaque e elegância minimalista', color: '#DC2626' },
  { id: 'crewneck-yellow', name: 'Camisola Amarelo Mostarda (Estilo Foto)', desc: 'Visual dinâmico e moderno', color: '#F59E0B' },
  { id: 'crewneck-dark', name: 'Camisola Preta / Carvão (Estilo Foto)', desc: 'Minimalismo clássico', color: '#1E293B' },
  { id: 'highvis-orange', name: 'Colete Portuário Laranja 3M com Refletores', desc: 'Cais, guindastes e operações marítimas', color: '#EA580C' },
  { id: 'highvis-yellow', name: 'Colete Amarelo Neon com Fitas Refletoras', desc: 'Pátio de máquinas e armazém de peças', color: '#CA8A04' },
  { id: 'mechanic-blue', name: 'Macacão Mecânico Azul Renco', desc: 'Oficina mecânica e manutenção de frotas', color: '#1E3A8A' },
  { id: 'mechanic-gray', name: 'Macacão Cinza & Laranja Oficina Pesada', desc: 'CAT, Komatsu e motores diesel pesados', color: '#374151' },
  { id: 'hse-green', name: 'Colete Verde HSE com Cruz de Segurança', desc: 'Inspetor de segurança e ambiente', color: '#15803D' },
];

export const TOOL_OPTIONS = [
  { id: 'clipboard', name: 'Prancheta com Checklist de Inspeção (Supervisor)', desc: 'Conferente, inventário e controle de ordens de serviço', icon: '📋' },
  { id: 'wrench', name: 'Chave de Bocas / Chave Inglesa', desc: 'Mecânica e manutenção geral de máquinas', icon: '🔧' },
  { id: 'radio', name: 'Rádio Transmissor VHF (Talkie-Walkie)', desc: 'Comunicação direta cais/oficina', icon: '📻' },
  { id: 'scanner', name: 'Leitor / Terminal Portátil de Armazém', desc: 'Picking e inventário de peças', icon: '📱' },
  { id: 'multimeter', name: 'Multímetro Digital de Diagnóstico', desc: 'Eletricidade auto e baterias', icon: '⚡' },
  { id: 'none', name: 'Sem Ferramenta / Postura Retrato Neutro', desc: 'Foco na silhueta elegante', icon: '✨' },
];

export const BACKGROUND_OPTIONS = [
  { id: 'pastel-blue', name: 'Azul Pastel Clássico (Exato Estilo Foto)', desc: 'Círculo azul suave #B8D3E6 com recorte perfeito', preview: 'bg-[#B8D3E6]' },
  { id: 'office', name: 'Escritório de Gestão & Janela', desc: 'Ambiente executivo com janela e computador', preview: 'from-blue-100 to-indigo-100' },
  { id: 'warehouse', name: 'Armazém Central & Estantes', desc: 'Estantes de stock vertical e paletes', preview: 'from-amber-100 to-orange-100' },
  { id: 'workshop', name: 'Oficina Mecânica & Ferramentas', desc: 'Painel pegboard com ferramentas e bancada', preview: 'from-slate-200 to-blue-200' },
  { id: 'port', name: 'Terminal Portuário & Guindastes', desc: 'Cais marítimo, guindaste STS e contentores', preview: 'from-sky-200 to-cyan-100' },
  { id: 'pastel-warm', name: 'Pêssego Pastel Suave', desc: 'Tom acolhedor e minimalista', preview: 'bg-[#F9DEC9]' },
  { id: 'pastel-mint', name: 'Menta Pastel Suave', desc: 'Tom verde água refrescante', preview: 'bg-[#CDE8D8]' },
  { id: 'pastel-slate', name: 'Ardósia Neutro Suave', desc: 'Tom cinzento profissional contemporâneo', preview: 'bg-[#D1D5DB]' },
];

/**
 * 36+ Avatares Prontos (Presets) de Alta Resolução no Estilo Exato da Foto
 */
export const INDUSTRIAL_AVATAR_PRESETS: AvatarConfig[] = [
  // ==========================================
  // 1. SUPERVISORES & ESCRITÓRIO (COM PRANCHETA & CAPACETE BRANCO)
  // ==========================================
  {
    id: 'sup-01',
    name: 'Supervisor Chefe com Prancheta',
    role: 'Warehouse Manager • Gestão de Stock',
    category: 'supervisor',
    skinTone: '#B4764D',
    hairStyle: 'short-neat',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'confident',
    helmet: 'white',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'supervisor-shirt',
    tool: 'clipboard',
    background: 'office',
  },
  {
    id: 'sup-02',
    name: 'Supervisora de Armazém com Prancheta',
    role: 'Controle de Inventário & Picking',
    category: 'supervisor',
    skinTone: '#E8B996',
    hairStyle: 'bun-top',
    hairColor: '#3B2416',
    facialHair: 'none',
    expression: 'smile',
    helmet: 'white',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'supervisor-shirt',
    tool: 'clipboard',
    background: 'warehouse',
  },
  {
    id: 'sup-03',
    name: 'Engenheiro de Manutenção no Escritório',
    role: 'Planeamento de Frotas & O.S.',
    category: 'supervisor',
    skinTone: '#F5D0B5',
    hairStyle: 'slick',
    hairColor: '#7A4822',
    facialHair: 'stubble',
    expression: 'focused',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'suit-tie',
    tool: 'clipboard',
    background: 'office',
  },
  {
    id: 'sup-04',
    name: 'Inspetora Chefe HSE com Prancheta',
    role: 'Segurança no Trabalho & Ambiente',
    category: 'supervisor',
    skinTone: '#8D532B',
    hairStyle: 'ponytail',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'confident',
    helmet: 'green',
    eyewear: 'safety-glasses',
    earwear: 'none',
    outfit: 'hse-green',
    tool: 'clipboard',
    background: 'warehouse',
  },
  {
    id: 'sup-05',
    name: 'Coordenador de Turno de Armazém',
    role: 'Armazém Central • Projeto 8900',
    category: 'supervisor',
    skinTone: '#62381E',
    hairStyle: 'buzz',
    hairColor: '#1E1E1E',
    facialHair: 'goatee',
    expression: 'confident',
    helmet: 'white',
    eyewear: 'glasses-round',
    earwear: 'none',
    outfit: 'supervisor-polo',
    tool: 'clipboard',
    background: 'warehouse',
  },
  {
    id: 'sup-06',
    name: 'Gestora de Logística & Compras',
    role: 'Contratos & Ordens de Compra (PO)',
    category: 'supervisor',
    skinTone: '#D0956F',
    hairStyle: 'bob',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'smile',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'blazer-white-collar',
    tool: 'clipboard',
    background: 'office',
  },

  // ==========================================
  // 2. MECÂNICA DE OFICINA (CAPACETE AZUL, BONÉ & FERRAMENTAS)
  // ==========================================
  {
    id: 'mec-01',
    name: 'Mecânico Chefe Diesel com Chave',
    role: 'Oficina Pesada • CAT & Komatsu',
    category: 'mecanica',
    skinTone: '#B4764D',
    hairStyle: 'short-neat',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'confident',
    greaseSmudge: true,
    helmet: 'blue',
    eyewear: 'safety-glasses',
    earwear: 'none',
    outfit: 'mechanic-blue',
    tool: 'wrench',
    background: 'workshop',
  },
  {
    id: 'mec-02',
    name: 'Técnico de Diagnóstico com Prancheta OS',
    role: 'Inspeção de Motores & Transmissões',
    category: 'mecanica',
    skinTone: '#8D532B',
    hairStyle: 'buzz',
    hairColor: '#1E1E1E',
    facialHair: 'stubble',
    expression: 'focused',
    greaseSmudge: true,
    helmet: 'cap-blue',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'mechanic-gray',
    tool: 'clipboard',
    background: 'workshop',
  },
  {
    id: 'mec-03',
    name: 'Eletricista Auto com Multímetro',
    role: 'Sistemas 24V, Alternadores & ECU',
    category: 'mecanica',
    skinTone: '#F5D0B5',
    hairStyle: 'slick',
    hairColor: '#3B2416',
    facialHair: 'mustache',
    expression: 'confident',
    greaseSmudge: false,
    helmet: 'blue',
    eyewear: 'safety-glasses',
    earwear: 'none',
    outfit: 'mechanic-blue',
    tool: 'multimeter',
    background: 'workshop',
  },
  {
    id: 'mec-04',
    name: 'Mecânica Especialista em Hidráulica',
    role: 'Bombas de Alta Pressão & Cilindros',
    category: 'mecanica',
    skinTone: '#E8B996',
    hairStyle: 'ponytail',
    hairColor: '#B87333',
    facialHair: 'none',
    expression: 'confident',
    greaseSmudge: true,
    helmet: 'cap-red',
    eyewear: 'safety-glasses',
    earwear: 'none',
    outfit: 'mechanic-blue',
    tool: 'wrench',
    background: 'workshop',
  },
  {
    id: 'mec-05',
    name: 'Encarregado de Oficina com Prancheta',
    role: 'Gestão de Reparações & Peças',
    category: 'mecanica',
    skinTone: '#62381E',
    hairStyle: 'bald',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'serious',
    greaseSmudge: false,
    helmet: 'blue',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'mechanic-gray',
    tool: 'clipboard',
    background: 'workshop',
  },

  // ==========================================
  // 3. OPERAÇÕES PORTUÁRIAS (CAPACETE LARANJA, CAIS & RÁDIO)
  // ==========================================
  {
    id: 'port-01',
    name: 'Supervisor de Cais Portuário com Prancheta',
    role: 'Movimentação de Cargas & Contentores',
    category: 'portuario',
    skinTone: '#8D532B',
    hairStyle: 'short-neat',
    hairColor: '#1E1E1E',
    facialHair: 'stubble',
    expression: 'confident',
    helmet: 'orange',
    eyewear: 'sunglasses',
    earwear: 'none',
    outfit: 'highvis-orange',
    tool: 'clipboard',
    background: 'port',
  },
  {
    id: 'port-02',
    name: 'Rigger & Sinalizador Portuário com Rádio',
    role: 'Comunicação VHF com Gruas e Navios',
    category: 'portuario',
    skinTone: '#3D2213',
    hairStyle: 'buzz',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'focused',
    helmet: 'orange',
    eyewear: 'sunglasses',
    earwear: 'none',
    outfit: 'highvis-orange',
    tool: 'radio',
    background: 'port',
  },
  {
    id: 'port-03',
    name: 'Conferente Marítima com Prancheta',
    role: 'Inspeção de Contentores no Cais',
    category: 'portuario',
    skinTone: '#D0956F',
    hairStyle: 'bun-top',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'confident',
    helmet: 'orange',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'highvis-orange',
    tool: 'clipboard',
    background: 'port',
  },
  {
    id: 'port-04',
    name: 'Operador de Guindaste Portuário (STS)',
    role: 'Cabine de Elevação e Descarga de Navios',
    category: 'portuario',
    skinTone: '#F5D0B5',
    hairStyle: 'short-neat',
    hairColor: '#7A4822',
    facialHair: 'stubble',
    expression: 'focused',
    helmet: 'orange',
    eyewear: 'sunglasses',
    earwear: 'none',
    outfit: 'highvis-orange',
    tool: 'radio',
    background: 'port',
  },

  // ==========================================
  // 4. OPERÁRIOS & MAQUINARIA (CAPACETE AMARELO & ARMAZÉM)
  // ==========================================
  {
    id: 'op-01',
    name: 'Operador de Empilhador com Scanner',
    role: 'Armazém Central • Picking de Peças',
    category: 'operario',
    skinTone: '#B4764D',
    hairStyle: 'buzz',
    hairColor: '#1E1E1E',
    facialHair: 'goatee',
    expression: 'smile',
    helmet: 'yellow',
    eyewear: 'none',
    earwear: 'none',
    outfit: 'highvis-yellow',
    tool: 'scanner',
    background: 'warehouse',
  },
  {
    id: 'op-02',
    name: 'Operador de Pá Carregadora',
    role: 'Pátio de Equipamentos Pesados',
    category: 'operario',
    skinTone: '#62381E',
    hairStyle: 'short-neat',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'confident',
    helmet: 'yellow',
    eyewear: 'safety-glasses',
    earwear: 'none',
    outfit: 'highvis-yellow',
    tool: 'none',
    background: 'warehouse',
  },
  {
    id: 'op-03',
    name: 'Conferente de Recepção de Stock com Prancheta',
    role: 'Registo de Entradas e Verificação de PO',
    category: 'operario',
    skinTone: '#E8B996',
    hairStyle: 'short-neat',
    hairColor: '#3B2416',
    facialHair: 'none',
    expression: 'confident',
    helmet: 'yellow',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'highvis-yellow',
    tool: 'clipboard',
    background: 'warehouse',
  },

  // ==========================================
  // 5. ESTILO CLÁSSICO DA FOTO DE REFERÊNCIA (PROFISSIONAIS COM ÓCULOS & FUNDO PASTEL)
  // ==========================================
  {
    id: 'ref-01',
    name: 'Supervisor com Barba & Óculos (Referência)',
    role: 'Fundo Pastel Clássico • Gestão',
    category: 'supervisor',
    skinTone: '#F5D0B5',
    hairStyle: 'short-neat',
    hairColor: '#E0A96D',
    facialHair: 'beard',
    expression: 'confident',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'suit-tie',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-02',
    name: 'Profissional com Boné Amarelo (Referência)',
    role: 'Estilo Linha 4 da Foto • Logística',
    category: 'operario',
    skinTone: '#62381E',
    hairStyle: 'buzz',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'confident',
    helmet: 'cap-yellow',
    eyewear: 'none',
    earwear: 'none',
    outfit: 'crewneck-dark',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-03',
    name: 'Supervisora com Óculos e Coque (Referência)',
    role: 'Administração de Armazém',
    category: 'supervisor',
    skinTone: '#8D532B',
    hairStyle: 'bun-top',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'smile',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'blazer-white-collar',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-04',
    name: 'Engenheiro com Turbante (Referência)',
    role: 'Manutenção de Infraestrutura',
    category: 'supervisor',
    skinTone: '#B4764D',
    hairStyle: 'turban',
    hairColor: '#1E1E1E',
    facialHair: 'beard',
    expression: 'confident',
    helmet: 'none',
    eyewear: 'none',
    earwear: 'none',
    outfit: 'crewneck-yellow',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-05',
    name: 'Técnica com Hijab e Óculos (Referência)',
    role: 'Controle de Qualidade',
    category: 'supervisor',
    skinTone: '#D0956F',
    hairStyle: 'hijab',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'focused',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'supervisor-shirt',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-06',
    name: 'Profissional com Óculos Redondos & Barba',
    role: 'Referência Linha 2 • Análise de Stock',
    category: 'supervisor',
    skinTone: '#E8B996',
    hairStyle: 'bald',
    hairColor: '#B87333',
    facialHair: 'beard',
    expression: 'confident',
    helmet: 'none',
    eyewear: 'glasses-round',
    earwear: 'none',
    outfit: 'crewneck-blue',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-07',
    name: 'Supervisora com Corte Bob (Referência)',
    role: 'Coordenação de Entradas e Faturação',
    category: 'supervisor',
    skinTone: '#B4764D',
    hairStyle: 'bob',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'confident',
    helmet: 'none',
    eyewear: 'none',
    earwear: 'none',
    outfit: 'crewneck-red',
    tool: 'none',
    background: 'pastel-blue',
  },
  {
    id: 'ref-08',
    name: 'Supervisor com Camisa Branca & Óculos',
    role: 'Referência Linha 3 • Chefe de Turno',
    category: 'supervisor',
    skinTone: '#F5D0B5',
    hairStyle: 'short-neat',
    hairColor: '#1E1E1E',
    facialHair: 'none',
    expression: 'smile',
    helmet: 'none',
    eyewear: 'glasses-black',
    earwear: 'none',
    outfit: 'supervisor-shirt',
    tool: 'none',
    background: 'pastel-blue',
  },
];

/**
 * Gera o código SVG completo e otimizado com base na configuração do avatar.
 * Adota a estética vetorial plana, circular e limpa mostrada na imagem de referência do utilizador.
 */
export function generateIndustrialAvatarSvg(config: AvatarConfig): string {
  const {
    skinTone = '#B4764D',
    hairStyle = 'short-neat',
    hairColor = '#1E1E1E',
    facialHair = 'none',
    expression = 'confident',
    greaseSmudge = false,
    helmet = 'none',
    eyewear = 'none',
    earwear = 'none',
    outfit = 'blazer-white-collar',
    tool = 'none',
    background = 'pastel-blue',
  } = config;

  // 1. Definições de Gradientes e Padrões de Fundo (Backgrounds)
  let bgDefs = '';
  let bgElements = '';

  if (background === 'office') {
    // Fundo de Escritório com Janela e Computador Minimalista
    bgDefs = `
      <linearGradient id="officeSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#E0F2FE" />
        <stop offset="100%" stop-color="#BAE6FD" />
      </linearGradient>
      <linearGradient id="officeWall" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#F1F5F9" />
        <stop offset="100%" stop-color="#E2E8F0" />
      </linearGradient>
    `;
    bgElements = `
      <!-- Parede do Escritório -->
      <circle cx="100" cy="100" r="94" fill="url(#officeWall)" />
      
      <!-- Janela Panorâmica com vista externa -->
      <rect x="22" y="24" width="70" height="90" rx="6" fill="url(#officeSky)" opacity="0.9" />
      <line x1="57" y1="24" x2="57" y2="114" stroke="#94A3B8" stroke-width="2.5" />
      <line x1="22" y1="69" x2="92" y2="69" stroke="#94A3B8" stroke-width="2" />
      <!-- Persianas sutis -->
      <line x1="24" y1="36" x2="90" y2="36" stroke="#FFFFFF" stroke-width="1.5" opacity="0.6" />
      <line x1="24" y1="48" x2="90" y2="48" stroke="#FFFFFF" stroke-width="1.5" opacity="0.6" />
      <line x1="24" y1="60" x2="90" y2="60" stroke="#FFFFFF" stroke-width="1.5" opacity="0.6" />

      <!-- Estante com Pastas de Arquivo (lado direito) -->
      <rect x="135" y="30" width="45" height="75" rx="3" fill="#CBD5E1" />
      <line x1="135" y1="65" x2="180" y2="65" stroke="#94A3B8" stroke-width="2" />
      <!-- Dossiers de Stock -->
      <rect x="140" y="38" width="7" height="24" rx="1" fill="#0284C7" />
      <rect x="149" y="40" width="7" height="22" rx="1" fill="#DC2626" />
      <rect x="158" y="36" width="8" height="26" rx="1" fill="#F59E0B" />
      <rect x="140" y="73" width="7" height="24" rx="1" fill="#16A34A" />
      <rect x="149" y="71" width="8" height="26" rx="1" fill="#0F172A" />

      <!-- Monitor de Computador no fundo -->
      <rect x="110" y="105" width="30" height="20" rx="2" fill="#334155" />
      <rect x="112" y="107" width="26" height="15" rx="1" fill="#38BDF8" opacity="0.85" />
      <line x1="125" y1="125" x2="125" y2="132" stroke="#475569" stroke-width="3" />
      <line x1="118" y1="132" x2="132" y2="132" stroke="#475569" stroke-width="2" />
    `;
  } else if (background === 'warehouse') {
    // Fundo de Armazém com Estantes de Paletes Industriais
    bgDefs = `
      <linearGradient id="whGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#E2E8F0" />
        <stop offset="100%" stop-color="#CBD5E1" />
      </linearGradient>
    `;
    bgElements = `
      <circle cx="100" cy="100" r="94" fill="url(#whGrad)" />
      <!-- Montantes das Estantes Industriais de Armazém -->
      <line x1="28" y1="15" x2="28" y2="185" stroke="#F97316" stroke-width="4.5" />
      <line x1="58" y1="20" x2="58" y2="180" stroke="#F97316" stroke-width="4.5" />
      <line x1="145" y1="20" x2="145" y2="180" stroke="#0284C7" stroke-width="4.5" />
      <line x1="172" y1="15" x2="172" y2="185" stroke="#0284C7" stroke-width="4.5" />

      <!-- Vigas Horizontais das Prateleiras -->
      <line x1="28" y1="52" x2="58" y2="52" stroke="#EA580C" stroke-width="3" />
      <line x1="28" y1="92" x2="58" y2="92" stroke="#EA580C" stroke-width="3" />
      <line x1="145" y1="62" x2="172" y2="62" stroke="#0369A1" stroke-width="3" />
      <line x1="145" y1="102" x2="172" y2="102" stroke="#0369A1" stroke-width="3" />

      <!-- Caixas de Stock e Paletes -->
      <rect x="32" y="36" width="22" height="15" rx="1.5" fill="#D97706" />
      <rect x="33" y="74" width="21" height="17" rx="1.5" fill="#B45309" />
      <rect x="148" y="44" width="20" height="17" rx="1.5" fill="#CA8A04" />
      <rect x="149" y="86" width="19" height="15" rx="1.5" fill="#D97706" />
      <!-- Fita adesiva nas caixas -->
      <line x1="32" y1="43" x2="54" y2="43" stroke="#FEF3C7" stroke-width="1.5" />
      <line x1="148" y1="52" x2="168" y2="52" stroke="#FEF3C7" stroke-width="1.5" />
    `;
  } else if (background === 'workshop') {
    // Fundo de Oficina Mecânica com Painel Pegboard de Ferramentas
    bgDefs = `
      <linearGradient id="wsGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#E2E8F0" />
        <stop offset="100%" stop-color="#94A3B8" />
      </linearGradient>
    `;
    bgElements = `
      <circle cx="100" cy="100" r="94" fill="url(#wsGrad)" />
      <!-- Painel Pegboard Perfurado -->
      <rect x="25" y="25" width="150" height="95" rx="5" fill="#64748B" opacity="0.35" />
      <!-- Silhuetas de Chaves Inglesas Penduradas -->
      <path d="M 38,40 L 38,75" stroke="#334155" stroke-width="3" stroke-linecap="round" />
      <circle cx="38" cy="38" r="4" fill="none" stroke="#334155" stroke-width="2.5" />
      <path d="M 50,45 L 50,75" stroke="#334155" stroke-width="2.5" stroke-linecap="round" />
      <circle cx="50" cy="43" r="3.5" fill="none" stroke="#334155" stroke-width="2" />
      <!-- Roda Dentada / Engrenagem de Motor no fundo -->
      <circle cx="155" cy="55" r="18" fill="none" stroke="#475569" stroke-width="4" stroke-dasharray="6 4" opacity="0.4" />
      <circle cx="155" cy="55" r="7" fill="#475569" opacity="0.4" />
    `;
  } else if (background === 'port') {
    // Fundo de Terminal Portuário com Guindaste STS e Contentores
    bgDefs = `
      <linearGradient id="portSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#BAE6FD" />
        <stop offset="100%" stop-color="#7DD3FC" />
      </linearGradient>
    `;
    bgElements = `
      <circle cx="100" cy="100" r="94" fill="url(#portSky)" />
      <!-- Guindaste de Pórtico Portuário (STS Crane) -->
      <path d="M 125,25 L 180,25 L 175,45 L 138,45 Z" fill="#0284C7" opacity="0.4" />
      <line x1="155" y1="45" x2="155" y2="140" stroke="#0284C7" stroke-width="3.5" opacity="0.45" />
      <line x1="135" y1="140" x2="175" y2="140" stroke="#0284C7" stroke-width="3" opacity="0.45" />
      <!-- Cabos de elevação -->
      <line x1="165" y1="45" x2="165" y2="75" stroke="#475569" stroke-width="1.2" opacity="0.5" />
      <!-- Contentores Marítimos empilhados -->
      <rect x="20" y="95" width="40" height="18" rx="2" fill="#EA580C" opacity="0.6" />
      <rect x="25" y="75" width="35" height="18" rx="2" fill="#0284C7" opacity="0.6" />
    `;
  } else if (background === 'pastel-warm') {
    bgElements = `<circle cx="100" cy="100" r="94" fill="#F9DEC9" />`;
  } else if (background === 'pastel-mint') {
    bgElements = `<circle cx="100" cy="100" r="94" fill="#CDE8D8" />`;
  } else if (background === 'pastel-slate') {
    bgElements = `<circle cx="100" cy="100" r="94" fill="#D1D5DB" />`;
  } else {
    // PADRÃO: O exato azul pastel da imagem de referência do utilizador!
    bgElements = `<circle cx="100" cy="100" r="94" fill="#B8D3E6" />`;
  }

  // 2. Vestuário / Roupa (Conforme os trajes elegantes da imagem de referência e trajes industriais)
  let outfitSvg = '';
  if (outfit === 'blazer-white-collar') {
    // Blazer elegante com colarinho branco em V (como nas linhas 1, 2 e 5 da imagem)
    outfitSvg = `
      <!-- Blazer Escuro -->
      <path d="M 38,155 Q 60,132 100,132 Q 140,132 162,155 L 175,200 L 25,200 Z" fill="#1E293B" />
      <!-- Camisa Branca Interna / Decote V -->
      <polygon points="100,132 82,155 100,188 118,155" fill="#FFFFFF" />
      <!-- Lapelas do Blazer -->
      <polygon points="80,132 82,165 98,185 82,152" fill="#0F172A" />
      <polygon points="120,132 118,165 102,185 118,152" fill="#0F172A" />
    `;
  } else if (outfit === 'suit-tie') {
    // Terno Executivo com Gravata Azul (como na linha 1, coluna 6 da imagem de referência)
    outfitSvg = `
      <!-- Casaco do Terno -->
      <path d="M 38,155 Q 60,132 100,132 Q 140,132 162,155 L 175,200 L 25,200 Z" fill="#2563EB" />
      <!-- Camisa Branca -->
      <polygon points="100,132 86,150 100,185 114,150" fill="#FFFFFF" />
      <!-- Colarinho da Camisa -->
      <polygon points="86,132 100,144 94,147 84,138" fill="#F8FAFC" />
      <polygon points="114,132 100,144 106,147 116,138" fill="#F8FAFC" />
      <!-- Gravata Azul Escura -->
      <polygon points="97,144 103,144 105,182 100,192 95,182" fill="#0F172A" />
      <!-- Nó da Gravata -->
      <polygon points="97,144 103,144 102,150 98,150" fill="#1E293B" />
    `;
  } else if (outfit === 'crewneck-red') {
    // Camisola / Top Vermelho Coral (como na linha 1, coluna 7 e linha 4, coluna 2 da imagem)
    outfitSvg = `
      <path d="M 40,155 Q 60,133 100,133 Q 140,133 160,155 L 175,200 L 25,200 Z" fill="#DC2626" />
      <!-- Gola Redonda -->
      <path d="M 85,133 Q 100,145 115,133" stroke="#B91C1C" stroke-width="3.5" fill="none" />
    `;
  } else if (outfit === 'crewneck-yellow') {
    // Camisola Amarelo Mostarda (como na linha 1, coluna 4 e linha 4, coluna 3 da imagem)
    outfitSvg = `
      <path d="M 40,155 Q 60,133 100,133 Q 140,133 160,155 L 175,200 L 25,200 Z" fill="#F59E0B" />
      <path d="M 85,133 Q 100,145 115,133" stroke="#D97706" stroke-width="3.5" fill="none" />
    `;
  } else if (outfit === 'crewneck-dark') {
    // Camisola Escura / Azul Noite (como na linha 4, coluna 1 da imagem)
    outfitSvg = `
      <path d="M 40,155 Q 60,133 100,133 Q 140,133 160,155 L 175,200 L 25,200 Z" fill="#1E293B" />
      <path d="M 85,133 Q 100,145 115,133" stroke="#0F172A" stroke-width="3.5" fill="none" />
    `;
  } else if (outfit === 'supervisor-shirt') {
    // Camisa Social Branca com Colarinho e Crachá de Gestão
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#F8FAFC" />
      <!-- Colarinho da Camisa -->
      <path d="M 82,132 L 95,148 L 100,136 L 105,148 L 118,132 Z" fill="#E2E8F0" />
      <line x1="100" y1="136" x2="100" y2="200" stroke="#CBD5E1" stroke-width="2" />
      <!-- Crachá de Supervisor / Identificação -->
      <rect x="66" y="155" width="22" height="14" rx="2" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1" />
      <rect x="68" y="157" width="18" height="4" rx="1" fill="#0284C7" />
      <line x1="68" y1="164" x2="82" y2="164" stroke="#64748B" stroke-width="1.2" />
      <line x1="77" y1="150" x2="77" y2="155" stroke="#475569" stroke-width="1.5" />
    `;
  } else if (outfit === 'supervisor-polo') {
    // Polo Renco de Supervisor com Crachá
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#0F172A" />
      <path d="M 82,132 L 95,148 L 100,138 L 105,148 L 118,132 Z" fill="#1E293B" />
      <line x1="100" y1="138" x2="100" y2="170" stroke="#334155" stroke-width="2" />
      <circle cx="100" cy="155" r="1.5" fill="#94A3B8" />
      <!-- Logo RENCO -->
      <rect x="65" y="154" width="22" height="11" rx="2" fill="#2563EB" />
      <text x="68" y="162" font-size="5" font-family="sans-serif" font-weight="bold" fill="#FFFFFF">RENCO</text>
    `;
  } else if (outfit === 'highvis-orange') {
    // Colete Portuário Laranja 3M com Faixas Refletoras
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#EA580C" />
      <!-- Faixas Refletoras Prateadas -->
      <path d="M 68,134 L 68,200" stroke="#F1F5F9" stroke-width="7" />
      <path d="M 132,134 L 132,200" stroke="#F1F5F9" stroke-width="7" />
      <path d="M 35,176 L 165,176" stroke="#F1F5F9" stroke-width="7" />
      <!-- Decote Interno -->
      <polygon points="100,132 88,146 100,158 112,146" fill="#1E293B" />
      <!-- Rádio clip / crachá -->
      <rect x="74" y="148" width="12" height="16" rx="2" fill="#18181B" />
      <rect x="76" y="150" width="8" height="5" fill="#38BDF8" />
    `;
  } else if (outfit === 'highvis-yellow') {
    // Colete Amarelo Neon com Refletores
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#EAB308" />
      <path d="M 68,134 L 68,200" stroke="#F1F5F9" stroke-width="7" />
      <path d="M 132,134 L 132,200" stroke="#F1F5F9" stroke-width="7" />
      <path d="M 35,176 L 165,176" stroke="#F1F5F9" stroke-width="7" />
      <polygon points="100,132 88,146 100,158 112,146" fill="#1E3A8A" />
      <!-- Crachá de identificação -->
      <rect x="110" y="150" width="18" height="12" rx="2" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1" />
      <line x1="113" y1="154" x2="125" y2="154" stroke="#0284C7" stroke-width="1.5" />
    `;
  } else if (outfit === 'mechanic-blue') {
    // Macacão Mecânico Azul Renco
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#1E3A8A" />
      <path d="M 42,160 Q 100,148 158,160" stroke="#E2E8F0" stroke-width="4.5" fill="none" />
      <line x1="100" y1="135" x2="100" y2="200" stroke="#172554" stroke-width="2.5" />
      <rect x="64" y="165" width="22" height="11" rx="2" fill="#DC2626" />
      <text x="67" y="173" font-size="5" font-family="sans-serif" font-weight="bold" fill="#FFFFFF">RENCO</text>
    `;
  } else if (outfit === 'mechanic-gray') {
    // Macacão Cinza & Laranja Oficina Pesada
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#374151" />
      <!-- Ombreiras Laranjas -->
      <path d="M 45,150 Q 100,134 155,150 L 158,160 Q 100,144 42,160 Z" fill="#F97316" />
      <line x1="100" y1="136" x2="100" y2="200" stroke="#1F2937" stroke-width="2.5" />
    `;
  } else if (outfit === 'hse-green') {
    // Colete Verde HSE
    outfitSvg = `
      <path d="M 40,155 Q 60,132 100,132 Q 140,132 160,155 L 175,200 L 25,200 Z" fill="#16A34A" />
      <path d="M 68,134 L 68,200" stroke="#FFFFFF" stroke-width="7" />
      <path d="M 132,134 L 132,200" stroke="#FFFFFF" stroke-width="7" />
      <!-- Emblema Cruz de Segurança -->
      <circle cx="100" cy="162" r="8" fill="#FFFFFF" />
      <path d="M 97,162 L 103,162 M 100,159 L 100,165" stroke="#16A34A" stroke-width="2" stroke-linecap="round" />
    `;
  } else {
    // PADRÃO: Camisola Azul Petróleo (Linha 1, Coluna 8 da foto)
    outfitSvg = `
      <path d="M 40,155 Q 60,133 100,133 Q 140,133 160,155 L 175,200 L 25,200 Z" fill="#0284C7" />
      <path d="M 85,133 Q 100,145 115,133" stroke="#0369A1" stroke-width="3.5" fill="none" />
    `;
  }

  // 3. Pescoço (Neck) - Silhueta elegante conectada à cabeça
  const neckSvg = `
    <rect x="87" y="112" width="26" height="28" rx="4" fill="${skinTone}" />
    <!-- Sombra suave sob o queixo -->
    <path d="M 87,118 Q 100,126 113,118 L 113,123 Q 100,131 87,123 Z" fill="#000000" opacity="0.16" />
  `;

  // 4. Cabeça & Orelhas (Head Base) - Proporção limpa vetorial
  const headSvg = `
    <!-- Orelhas -->
    <circle cx="69" cy="85" r="8.5" fill="${skinTone}" />
    <circle cx="131" cy="85" r="8.5" fill="${skinTone}" />
    <circle cx="69" cy="85" r="4.5" fill="#000000" opacity="0.12" />
    <circle cx="131" cy="85" r="4.5" fill="#000000" opacity="0.12" />

    <!-- Formato do Rosto -->
    <path d="M 72,70 Q 72,42 100,42 Q 128,42 128,70 Q 128,105 100,118 Q 72,105 72,70 Z" fill="${skinTone}" />
  `;

  // 5. Olhos & Expressões (Clean Minimalist Vector)
  let eyesSvg = '';
  if (expression === 'smile') {
    eyesSvg = `
      <!-- Olhos Suaves -->
      <circle cx="86" cy="78" r="3.2" fill="#1E293B" />
      <circle cx="114" cy="78" r="3.2" fill="#1E293B" />
      <!-- Sobrancelhas Amigáveis -->
      <path d="M 79,71 Q 86,68 93,71" stroke="${hairColor}" stroke-width="2.5" stroke-linecap="round" fill="none" />
      <path d="M 107,71 Q 114,68 121,71" stroke="${hairColor}" stroke-width="2.5" stroke-linecap="round" fill="none" />
      <!-- Nariz Minimalista -->
      <path d="M 98,82 Q 100,89 104,89" stroke="#000000" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.3" />
      <!-- Sorriso Acolhedor -->
      <path d="M 92,99 Q 100,107 108,99" stroke="#1E293B" stroke-width="2.2" stroke-linecap="round" fill="none" />
    `;
  } else if (expression === 'focused') {
    eyesSvg = `
      <circle cx="86" cy="78" r="3.2" fill="#0F172A" />
      <circle cx="114" cy="78" r="3.2" fill="#0F172A" />
      <path d="M 79,70 L 93,73" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none" />
      <path d="M 107,73 L 121,70" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none" />
      <path d="M 98,82 Q 100,88 103,88" stroke="#000000" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.3" />
      <line x1="93" y1="100" x2="107" y2="100" stroke="#1E293B" stroke-width="2.2" stroke-linecap="round" />
    `;
  } else if (expression === 'serious') {
    eyesSvg = `
      <circle cx="86" cy="78" r="3" fill="#0F172A" />
      <circle cx="114" cy="78" r="3" fill="#0F172A" />
      <path d="M 79,70 L 93,72" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none" />
      <path d="M 107,72 L 121,70" stroke="${hairColor}" stroke-width="2.8" stroke-linecap="round" fill="none" />
      <path d="M 98,82 Q 100,89 103,89" stroke="#000000" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.3" />
      <line x1="93" y1="100" x2="107" y2="100" stroke="#1E293B" stroke-width="2.2" stroke-linecap="round" />
    `;
  } else {
    // PADRÃO: Confiante / Profissional Neutro (como na imagem de referência)
    eyesSvg = `
      <circle cx="86" cy="78" r="3.2" fill="#1E293B" />
      <circle cx="114" cy="78" r="3.2" fill="#1E293B" />
      <path d="M 79,71 Q 86,68 93,71" stroke="${hairColor}" stroke-width="2.5" stroke-linecap="round" fill="none" />
      <path d="M 107,71 Q 114,68 121,71" stroke="${hairColor}" stroke-width="2.5" stroke-linecap="round" fill="none" />
      <path d="M 98,82 Q 100,89 104,89" stroke="#000000" stroke-width="1.8" stroke-linecap="round" fill="none" opacity="0.3" />
      <path d="M 93,99 Q 100,104 107,99" stroke="#1E293B" stroke-width="2.2" stroke-linecap="round" fill="none" />
    `;
  }

  // 6. Barba & Bigode (Facial Hair) - Estilos elegantes da imagem
  let facialHairSvg = '';
  if (facialHair === 'beard') {
    facialHairSvg = `
      <!-- Barba Cheia Aparada (como na Linha 1, Coluna 6 e Linha 2, Coluna 1 da foto) -->
      <path d="M 72,83 Q 73,115 100,121 Q 127,115 128,83 L 124,83 Q 122,109 100,114 Q 78,109 76,83 Z" fill="${hairColor}" />
      <!-- Bigode integrado -->
      <path d="M 87,93 Q 100,90 113,93 Q 100,97 87,93 Z" fill="${hairColor}" />
    `;
  } else if (facialHair === 'mustache') {
    facialHairSvg = `
      <path d="M 86,93 Q 100,90 114,93 Q 100,98 86,93 Z" fill="${hairColor}" />
    `;
  } else if (facialHair === 'goatee') {
    facialHairSvg = `
      <path d="M 88,93 Q 100,90 112,93 Q 100,97 88,93 Z" fill="${hairColor}" />
      <path d="M 93,105 Q 100,120 107,105 Q 100,112 93,105 Z" fill="${hairColor}" />
    `;
  } else if (facialHair === 'stubble') {
    facialHairSvg = `
      <path d="M 76,86 Q 78,113 100,117 Q 122,113 124,86 Q 120,107 100,111 Q 80,107 76,86 Z" fill="#000000" opacity="0.18" />
    `;
  }

  // 7. Manchas de Graxa (Oficina Mecânica)
  let greaseSvg = '';
  if (greaseSmudge) {
    greaseSvg = `
      <ellipse cx="78" cy="92" rx="5" ry="3" fill="#18181B" opacity="0.4" transform="rotate(-15 78 92)" />
      <ellipse cx="118" cy="95" rx="6" ry="2.5" fill="#18181B" opacity="0.38" transform="rotate(20 118 95)" />
      <circle cx="102" cy="72" r="1.8" fill="#18181B" opacity="0.3" />
    `;
  }

  // 8. Óculos Característicos (Glasses - Diretamente da foto de referência!)
  let eyewearSvg = '';
  if (eyewear === 'glasses-black') {
    // Óculos Pretos Retangulares Modernos (o estilo mais proeminente na imagem do usuário!)
    eyewearSvg = `
      <g>
        <!-- Armação Esquerda -->
        <rect x="74" y="71" width="22" height="15" rx="3.5" fill="none" stroke="#18181B" stroke-width="2.5" />
        <!-- Armação Direita -->
        <rect x="104" y="71" width="22" height="15" rx="3.5" fill="none" stroke="#18181B" stroke-width="2.5" />
        <!-- Ponte Central -->
        <line x1="96" y1="76" x2="104" y2="76" stroke="#18181B" stroke-width="2.5" />
        <!-- Hastes Laterais -->
        <line x1="68" y1="76" x2="74" y2="76" stroke="#18181B" stroke-width="2" />
        <line x1="126" y1="76" x2="132" y2="76" stroke="#18181B" stroke-width="2" />
        <!-- Brilho no Vidro -->
        <line x1="77" y1="74" x2="84" y2="81" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5" />
        <line x1="107" y1="74" x2="114" y2="81" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5" />
      </g>
    `;
  } else if (eyewear === 'glasses-round') {
    // Óculos Redondos Pretos (como na Linha 2, Coluna 1 da foto de referência)
    eyewearSvg = `
      <g>
        <circle cx="85" cy="78" r="9" fill="none" stroke="#18181B" stroke-width="2.4" />
        <circle cx="115" cy="78" r="9" fill="none" stroke="#18181B" stroke-width="2.4" />
        <path d="M 94,77 Q 100,74 106,77" stroke="#18181B" stroke-width="2.4" fill="none" />
        <line x1="68" y1="77" x2="76" y2="77" stroke="#18181B" stroke-width="2" />
        <line x1="124" y1="77" x2="132" y2="77" stroke="#18181B" stroke-width="2" />
      </g>
    `;
  } else if (eyewear === 'safety-glasses') {
    // Óculos de Proteção Transparentes EPI
    eyewearSvg = `
      <g>
        <rect x="73" y="70" width="24" height="16" rx="4" fill="#38BDF8" fill-opacity="0.25" stroke="#0284C7" stroke-width="2" />
        <rect x="103" y="70" width="24" height="16" rx="4" fill="#38BDF8" fill-opacity="0.25" stroke="#0284C7" stroke-width="2" />
        <line x1="97" y1="76" x2="103" y2="76" stroke="#0284C7" stroke-width="2.5" />
        <line x1="68" y1="76" x2="73" y2="76" stroke="#0284C7" stroke-width="1.8" />
        <line x1="127" y1="76" x2="132" y2="76" stroke="#0284C7" stroke-width="1.8" />
      </g>
    `;
  } else if (eyewear === 'sunglasses') {
    // Óculos de Sol Polarizados Anti-UV
    eyewearSvg = `
      <g>
        <path d="M 74,71 L 96,71 L 93,86 L 76,86 Z" fill="#09090B" stroke="#18181B" stroke-width="1.5" />
        <path d="M 104,71 L 126,71 L 124,86 L 107,86 Z" fill="#09090B" stroke="#18181B" stroke-width="1.5" />
        <line x1="96" y1="74" x2="104" y2="74" stroke="#18181B" stroke-width="2.5" />
        <!-- Reflexo azul celeste -->
        <line x1="77" y1="74" x2="85" y2="82" stroke="#38BDF8" stroke-width="1.5" opacity="0.6" />
        <line x1="107" y1="74" x2="115" y2="82" stroke="#38BDF8" stroke-width="1.5" opacity="0.6" />
      </g>
    `;
  }

  // 9. Cabelos (Hair Styles) - Silhuetas planas extraídas da folha de referência
  let hairSvg = '';
  if (hairStyle === 'buzz') {
    // Corte Máquina Curto
    hairSvg = `<path d="M 71,65 Q 100,36 129,65 Q 100,50 71,65 Z" fill="${hairColor}" />`;
  } else if (hairStyle === 'curly-afro') {
    // Afro Volumoso (Linhas 1 e 2 da imagem)
    hairSvg = `
      <circle cx="100" cy="56" r="36" fill="${hairColor}" />
      <circle cx="70" cy="65" r="16" fill="${hairColor}" />
      <circle cx="130" cy="65" r="16" fill="${hairColor}" />
    `;
  } else if (hairStyle === 'slick') {
    // Risco ao Lado Executivo
    hairSvg = `<path d="M 69,66 Q 100,32 131,66 Q 100,45 69,66 Z" fill="${hairColor}" />`;
  } else if (hairStyle === 'wavy') {
    // Ondulado com Volume
    hairSvg = `
      <path d="M 68,66 Q 80,36 100,36 Q 120,36 132,66 Q 125,50 100,48 Q 75,50 68,66 Z" fill="${hairColor}" />
      <circle cx="85" cy="42" r="10" fill="${hairColor}" />
      <circle cx="112" cy="42" r="11" fill="${hairColor}" />
    `;
  } else if (hairStyle === 'bob') {
    // Corte Bob Feminino Curvado (Linha 1, Coluna 1 da foto)
    hairSvg = `
      <path d="M 62,65 Q 60,30 100,28 Q 140,30 138,65 L 142,95 L 128,95 L 126,65 Q 100,44 74,65 L 72,95 L 58,95 Z" fill="${hairColor}" />
    `;
  } else if (hairStyle === 'ponytail') {
    // Rabo de Cavalo Lateral (Linha 1, Coluna 3 da foto)
    hairSvg = `
      <path d="M 68,66 Q 100,32 132,66 Q 100,46 68,66 Z" fill="${hairColor}" />
      <!-- Rabo de cavalo caindo para o ombro -->
      <path d="M 128,55 Q 146,65 142,105 Q 134,105 132,70 Z" fill="${hairColor}" />
    `;
  } else if (hairStyle === 'bun-top') {
    // Coque no Topo (Linha 4, Coluna 8 e Linha 5, Coluna 8 da foto)
    hairSvg = `
      <path d="M 69,66 Q 100,34 131,66 Q 100,48 69,66 Z" fill="${hairColor}" />
      <!-- Coque Elegante -->
      <circle cx="100" cy="28" r="14" fill="${hairColor}" />
    `;
  } else if (hairStyle === 'hijab') {
    // Hijab / Véu Elegante (Linha 1, Coluna 5 da foto)
    hairSvg = `
      <path d="M 60,65 Q 56,22 100,20 Q 144,22 140,65 L 144,142 Q 100,154 56,142 Z" fill="${hairColor}" />
      <!-- Abertura do Rosto Oval -->
      <ellipse cx="100" cy="80" rx="27" ry="34" fill="${skinTone}" />
    `;
  } else if (hairStyle === 'turban') {
    // Turbante Tradicional (Linha 1, Coluna 4 da foto)
    hairSvg = `
      <ellipse cx="100" cy="40" rx="33" ry="20" fill="#1E293B" />
      <ellipse cx="100" cy="48" rx="30" ry="14" fill="#334155" />
    `;
  } else if (hairStyle === 'bald') {
    hairSvg = ''; // Careca limpo
  } else {
    // PADRÃO: Curto Clássico / Executivo (Linha 1 da foto)
    hairSvg = `<path d="M 70,66 Q 100,34 130,66 Q 100,48 70,66 Z" fill="${hairColor}" />`;
  }

  // 10. Capacetes & EPI (Quando o utilizador escolhe Capacete)
  let helmetSvg = '';
  if (helmet === 'white') {
    // Capacete Branco de Supervisor / Engenheiro
    helmetSvg = `
      <!-- Capacete Branco de Supervisor -->
      <path d="M 64,62 Q 62,28 100,26 Q 138,28 136,62 Z" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.5" />
      <path d="M 97,26 L 97,60 L 103,60 L 103,26 Z" fill="#E2E8F0" />
      <path d="M 58,62 Q 100,56 142,62 L 146,67 Q 100,60 54,67 Z" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1" />
      <!-- Logo RENCO / Emblema -->
      <rect x="94" y="44" width="12" height="9" rx="1.5" fill="#2563EB" />
      <circle cx="100" cy="48.5" r="2.5" fill="#FFFFFF" />
    `;
  } else if (helmet === 'yellow') {
    // Capacete Amarelo de Operador / Obra
    helmetSvg = `
      <path d="M 64,62 Q 62,28 100,26 Q 138,28 136,62 Z" fill="#FACC15" stroke="#CA8A04" stroke-width="1.5" />
      <path d="M 97,26 L 97,60 L 103,60 L 103,26 Z" fill="#EAB308" />
      <path d="M 58,62 Q 100,56 142,62 L 146,67 Q 100,60 54,67 Z" fill="#FDE047" stroke="#CA8A04" stroke-width="1" />
      <rect x="75" y="48" width="14" height="4" rx="1" fill="#FFFFFF" opacity="0.85" />
      <rect x="111" y="48" width="14" height="4" rx="1" fill="#FFFFFF" opacity="0.85" />
    `;
  } else if (helmet === 'blue') {
    // Capacete Azul de Mecânico / Manutenção
    helmetSvg = `
      <path d="M 64,62 Q 62,28 100,26 Q 138,28 136,62 Z" fill="#2563EB" stroke="#1D4ED8" stroke-width="1.5" />
      <path d="M 97,26 L 97,60 L 103,60 L 103,26 Z" fill="#1E40AF" />
      <path d="M 58,62 Q 100,56 142,62 L 146,67 Q 100,60 54,67 Z" fill="#3B82F6" stroke="#1D4ED8" stroke-width="1" />
      <circle cx="100" cy="47" r="5.5" fill="#FFFFFF" />
      <path d="M 98,45 L 102,49 M 102,45 L 98,49" stroke="#2563EB" stroke-width="1.5" stroke-linecap="round" />
    `;
  } else if (helmet === 'orange') {
    // Capacete Laranja Portuário / Rigger
    helmetSvg = `
      <path d="M 64,62 Q 62,28 100,26 Q 138,28 136,62 Z" fill="#F97316" stroke="#C2410C" stroke-width="1.5" />
      <path d="M 97,26 L 97,60 L 103,60 L 103,26 Z" fill="#EA580C" />
      <path d="M 58,62 Q 100,56 142,62 L 146,67 Q 100,60 54,67 Z" fill="#FB923C" stroke="#C2410C" stroke-width="1" />
      <rect x="92" y="43" width="16" height="8" rx="1.5" fill="#FFFFFF" />
      <text x="94" y="49" font-size="5" font-family="sans-serif" font-weight="bold" fill="#F97316">PORT</text>
    `;
  } else if (helmet === 'green') {
    // Capacete Verde HSE
    helmetSvg = `
      <path d="M 64,62 Q 62,28 100,26 Q 138,28 136,62 Z" fill="#16A34A" stroke="#15803D" stroke-width="1.5" />
      <path d="M 97,26 L 97,60 L 103,60 L 103,26 Z" fill="#15803D" />
      <path d="M 58,62 Q 100,56 142,62 L 146,67 Q 100,60 54,67 Z" fill="#22C55E" stroke="#15803D" stroke-width="1" />
      <circle cx="100" cy="46" r="6.5" fill="#FFFFFF" />
      <path d="M 97,46 L 103,46 M 100,43 L 100,49" stroke="#16A34A" stroke-width="2" stroke-linecap="round" />
    `;
  } else if (helmet === 'cap-yellow') {
    // Boné Amarelo Virado para Trás (como na Linha 4, Coluna 1 da foto de referência!)
    helmetSvg = `
      <path d="M 66,62 Q 68,34 100,32 Q 132,34 134,62 Z" fill="#F59E0B" />
      <!-- Aba do Boné Virada para Trás -->
      <path d="M 85,62 Q 100,72 115,62" fill="#D97706" />
      <circle cx="100" cy="32" r="2.5" fill="#B45309" />
    `;
  } else if (helmet === 'cap-blue') {
    // Boné Azul Renco
    helmetSvg = `
      <path d="M 66,62 Q 68,34 100,32 Q 132,34 134,62 Z" fill="#1D4ED8" />
      <path d="M 62,62 Q 100,58 142,60 L 152,65 Q 100,64 58,65 Z" fill="#1E3A8A" />
      <circle cx="100" cy="32" r="2.5" fill="#172554" />
      <rect x="88" y="44" width="24" height="10" rx="2" fill="#FFFFFF" />
      <text x="91" y="51.5" font-size="6" font-family="sans-serif" font-weight="black" fill="#1D4ED8">RENCO</text>
    `;
  } else if (helmet === 'cap-red') {
    helmetSvg = `
      <path d="M 66,62 Q 68,34 100,32 Q 132,34 134,62 Z" fill="#DC2626" />
      <path d="M 62,62 Q 100,58 142,60 L 152,65 Q 100,64 58,65 Z" fill="#991B1B" />
      <circle cx="100" cy="32" r="2.5" fill="#7F1D1D" />
    `;
  } else if (helmet === 'cap-black') {
    helmetSvg = `
      <path d="M 66,62 Q 68,34 100,32 Q 132,34 134,62 Z" fill="#18181B" />
      <path d="M 62,62 Q 100,58 142,60 L 152,65 Q 100,64 58,65 Z" fill="#09090B" />
      <circle cx="100" cy="32" r="2.5" fill="#27272A" />
    `;
  }

  // 11. PRANCHETA & FERRAMENTAS (A Prancheta de Supervisor pedida pelo utilizador!)
  let toolSvg = '';
  if (tool === 'clipboard') {
    // PRANCHETA DE SUPERVISOR / CHECKLIST DE ARMAZÉM
    toolSvg = `
      <!-- Prancheta Segura no Primeiro Plano do Retrato -->
      <g transform="translate(118, 126) rotate(-8)">
        <!-- Prancha de Madeira / Base Rígida -->
        <rect x="0" y="0" width="46" height="62" rx="4" fill="#78350F" stroke="#451A03" stroke-width="1.8" />
        <!-- Folha de Papel A4 / Checklist -->
        <rect x="4" y="8" width="38" height="50" rx="2" fill="#F8FAFC" />
        <!-- Presilha Cromada Metálica Superior -->
        <rect x="14" y="-3" width="18" height="9" rx="2" fill="#94A3B8" stroke="#475569" stroke-width="1.2" />
        <circle cx="23" cy="1" r="1.5" fill="#334155" />
        
        <!-- Cabeçalho do Relatório de Stock -->
        <line x1="8" y1="15" x2="36" y2="15" stroke="#0284C7" stroke-width="2.5" />
        
        <!-- Linhas de Checklist com Vistos Verdes -->
        <line x1="16" y1="23" x2="36" y2="23" stroke="#64748B" stroke-width="1.8" />
        <path d="M 8,23 L 11,26 L 14,21" stroke="#16A34A" stroke-width="1.8" stroke-linecap="round" fill="none" />
        
        <line x1="16" y1="31" x2="36" y2="31" stroke="#64748B" stroke-width="1.8" />
        <path d="M 8,31 L 11,34 L 14,29" stroke="#16A34A" stroke-width="1.8" stroke-linecap="round" fill="none" />
        
        <line x1="16" y1="39" x2="36" y2="39" stroke="#64748B" stroke-width="1.8" />
        <path d="M 8,39 L 11,42 L 14,37" stroke="#16A34A" stroke-width="1.8" stroke-linecap="round" fill="none" />

        <line x1="8" y1="47" x2="28" y2="47" stroke="#94A3B8" stroke-width="1.5" />

        <!-- Caneta de Supervisor Fixada na Prancheta -->
        <rect x="38" y="16" width="3" height="32" rx="1.5" fill="#2563EB" />
        <polygon points="38,48 41,48 39.5,52" fill="#18181B" />
      </g>
    `;
  } else if (tool === 'wrench') {
    // Chave de Mecânico Segura
    toolSvg = `
      <g transform="translate(132, 116) rotate(-22)">
        <path d="M 12,0 L 48,0 L 48,6 L 12,6 Z" fill="#CBD5E1" stroke="#475569" stroke-width="1" />
        <path d="M 12,3 A 9,9 0 0 1 0,3 A 9,9 0 0 1 12,3 Z" fill="#E2E8F0" stroke="#475569" stroke-width="1" />
        <circle cx="6" cy="3" r="4.5" fill="#334155" />
        <circle cx="52" cy="3" r="7" fill="#E2E8F0" stroke="#475569" stroke-width="1" />
        <circle cx="52" cy="3" r="3.5" fill="#334155" />
      </g>
    `;
  } else if (tool === 'radio') {
    // Rádio VHF Talkie-Walkie Portuário
    toolSvg = `
      <g transform="translate(140, 128) rotate(-12)">
        <rect x="0" y="10" width="18" height="34" rx="3" fill="#18181B" stroke="#3F3F46" stroke-width="1" />
        <line x1="5" y1="10" x2="5" y2="-4" stroke="#18181B" stroke-width="3" stroke-linecap="round" />
        <rect x="11" y="6" width="4" height="4" rx="1" fill="#71717A" />
        <rect x="3" y="14" width="12" height="8" rx="1" fill="#38BDF8" />
        <text x="4" y="20" font-size="4" font-family="monospace" font-weight="bold" fill="#082F49">CH-16</text>
        <line x1="4" y1="26" x2="14" y2="26" stroke="#71717A" stroke-width="1" />
        <line x1="4" y1="29" x2="14" y2="29" stroke="#71717A" stroke-width="1" />
      </g>
    `;
  } else if (tool === 'scanner') {
    // Terminal / Scanner Portátil de Armazém
    toolSvg = `
      <g transform="translate(132, 124) rotate(-14)">
        <rect x="0" y="0" width="30" height="46" rx="4" fill="#334155" stroke="#0EA5E9" stroke-width="1.8" />
        <rect x="4" y="4" width="22" height="28" rx="2" fill="#0F172A" />
        <rect x="6" y="7" width="18" height="6" fill="#38BDF8" />
        <text x="7" y="11.5" font-size="3.5" font-family="monospace" font-weight="bold" fill="#0F172A">STOCK OK</text>
        <line x1="6" y1="18" x2="22" y2="18" stroke="#22C55E" stroke-width="1.5" />
        <line x1="6" y1="22" x2="18" y2="22" stroke="#94A3B8" stroke-width="1.5" />
        <rect x="9" y="-3" width="12" height="3" fill="#EF4444" />
      </g>
    `;
  } else if (tool === 'multimeter') {
    toolSvg = `
      <g transform="translate(132, 125) rotate(-10)">
        <rect x="0" y="0" width="28" height="44" rx="4" fill="#EA580C" stroke="#9A3412" stroke-width="1.5" />
        <rect x="4" y="4" width="20" height="14" rx="2" fill="#0284C7" />
        <text x="6" y="14" font-size="6" font-family="monospace" font-weight="bold" fill="#FFFFFF">24.2V</text>
        <circle cx="14" cy="27" r="6" fill="#18181B" stroke="#71717A" stroke-width="1" />
      </g>
    `;
  }

  // 12. Montagem do SVG Completo com Recorte Circular (ClipPath Perfeito)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="100%" height="100%">
    <defs>
      <!-- Recorte Circular Estrito Idêntico à Imagem de Referência -->
      <clipPath id="avatarCircleClip">
        <circle cx="100" cy="100" r="94" />
      </clipPath>
      ${bgDefs}
    </defs>

    <!-- Grupo com Recorte Circular -->
    <g clip-path="url(#avatarCircleClip)">
      <!-- Fundo -->
      ${bgElements}

      <!-- Corpo & Fardamento / Roupas -->
      ${outfitSvg}

      <!-- Pescoço -->
      ${neckSvg}

      <!-- Rosto & Orelhas -->
      ${headSvg}

      <!-- Cabelo Base -->
      ${hairSvg}

      <!-- Barba / Bigode -->
      ${facialHairSvg}

      <!-- Olhos & Expressão -->
      ${eyesSvg}

      <!-- Graxa / Marcas de Oficina Mecânica -->
      ${greaseSvg}

      <!-- Óculos (Estilo Foto de Referência / EPI / Sol) -->
      ${eyewearSvg}

      <!-- Capacete EPI / Boné -->
      ${helmetSvg}

      <!-- Prancheta de Supervisor / Ferramentas em Primeiro Plano -->
      ${toolSvg}
    </g>

    <!-- Borda Circular Suave Externa -->
    <circle cx="100" cy="100" r="94" fill="none" stroke="#FFFFFF" stroke-width="3" opacity="0.6" />
  </svg>`;
}

/**
 * Converte o código SVG gerado em um DataURL utilizável diretamente como src em <img />
 */
export function svgToDataUrl(svgString: string): string {
  const cleaned = svgString.replace(/\n/g, '').replace(/\s+/g, ' ');
  return `data:image/svg+xml;utf8,${encodeURIComponent(cleaned)}`;
}

/**
 * Cria um avatar industrial aleatório com base nas novas categorias e itens
 */
export function generateRandomIndustrialAvatar(): AvatarConfig {
  const randomCategory = (['mecanica', 'portuario', 'supervisor', 'operario'] as const)[Math.floor(Math.random() * 4)];
  const randomSkin = SKIN_TONES[Math.floor(Math.random() * SKIN_TONES.length)].id;
  const randomHairCol = HAIR_COLORS[Math.floor(Math.random() * HAIR_COLORS.length)].id;
  const randomHairSt = HAIR_STYLE_OPTIONS[Math.floor(Math.random() * HAIR_STYLE_OPTIONS.length)].id;
  const randomFacial = ['none', 'beard', 'stubble', 'mustache', 'goatee'][Math.floor(Math.random() * 5)];
  const randomExp = ['confident', 'smile', 'focused', 'serious'][Math.floor(Math.random() * 4)];

  let helmet = 'none';
  let outfit = 'blazer-white-collar';
  let tool = 'none';
  let bg = 'pastel-blue';

  if (randomCategory === 'supervisor') {
    helmet = Math.random() > 0.4 ? 'white' : 'none';
    outfit = ['supervisor-shirt', 'blazer-white-collar', 'suit-tie', 'supervisor-polo'][Math.floor(Math.random() * 4)];
    tool = Math.random() > 0.3 ? 'clipboard' : 'none';
    bg = ['office', 'warehouse', 'pastel-blue'][Math.floor(Math.random() * 3)];
  } else if (randomCategory === 'mecanica') {
    helmet = ['blue', 'cap-blue', 'cap-black', 'none'][Math.floor(Math.random() * 4)];
    outfit = ['mechanic-blue', 'mechanic-gray'][Math.floor(Math.random() * 2)];
    tool = ['wrench', 'clipboard', 'multimeter', 'none'][Math.floor(Math.random() * 4)];
    bg = ['workshop', 'pastel-blue'][Math.floor(Math.random() * 2)];
  } else if (randomCategory === 'portuario') {
    helmet = ['orange', 'yellow', 'none'][Math.floor(Math.random() * 3)];
    outfit = ['highvis-orange', 'highvis-yellow'][Math.floor(Math.random() * 2)];
    tool = ['radio', 'clipboard', 'none'][Math.floor(Math.random() * 3)];
    bg = ['port', 'pastel-blue'][Math.floor(Math.random() * 2)];
  } else {
    helmet = ['yellow', 'cap-yellow', 'none'][Math.floor(Math.random() * 3)];
    outfit = ['highvis-yellow', 'crewneck-yellow', 'crewneck-blue'][Math.floor(Math.random() * 3)];
    tool = ['scanner', 'clipboard', 'none'][Math.floor(Math.random() * 3)];
    bg = ['warehouse', 'pastel-blue'][Math.floor(Math.random() * 2)];
  }

  const eyewear = Math.random() > 0.3 ? ['glasses-black', 'glasses-round', 'safety-glasses', 'sunglasses'][Math.floor(Math.random() * 4)] : 'none';
  const grease = randomCategory === 'mecanica' && Math.random() > 0.5;

  return {
    category: randomCategory,
    skinTone: randomSkin,
    hairColor: randomHairCol,
    hairStyle: randomHairSt,
    facialHair: randomFacial,
    expression: randomExp,
    greaseSmudge: grease,
    helmet,
    eyewear,
    earwear: 'none',
    outfit,
    tool,
    background: bg,
  };
}
