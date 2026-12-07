import React, { useState } from 'react';
import {
  Database,
  Copy,
  Check,
  X,
  FileSpreadsheet,
  Download,
  Sparkles,
  Terminal,
  HelpCircle,
  Server,
  Layers,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface DatabasePromptModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DatabasePromptModal: React.FC<DatabasePromptModalProps> = ({ isOpen, onClose }) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [copiedType, setCopiedType] = useState<'prompt' | 'json' | 'excel' | null>(null);

  if (!isOpen) return null;

  const FULL_DATABASE_PROMPT = `=== PROMPT OFICIAL PARA CRIAÇÃO E ESTRUTURAÇÃO DE BASE DE DADOS INDUSTRIAL ===
SISTEMA: RENCO Moçambique — Gestão Multi-Armazém (Pemba, Afungi & Maputo)
OBJETIVO: Gerar uma base de dados completa em JSON ou tabela Excel compatível com o app RENCO Stock Management v3.0.

Por favor, gere uma base de dados estruturada (em JSON ou ficheiro Excel com múltiplas abas) com as seguintes 6 tabelas/folhas obrigatórias e os seus respetivos campos oficiais:

---

### TABELA 1: STOCKS (Inventário Permanente de Materiais)
Abas no Excel: "STOCKS"
Campos Obrigatórios:
- _rowNumber: Número da linha (2, 3, 4...)
- N.S / PART NUMBER: Código do fabricante ou número de peça (ex: "CAT-1R0716", "2294290", "ISO-68")
- DESCRIPTION / SHORT TEXT: Descrição técnica clara do item (ex: "FILTRO DE ÓLEO DO MOTOR")
- BRAND: Marca do componente (ex: "CATERPILLAR", "SCANIA", "IVECO", "EXITO")
- CATEGORIA: Uma das 10 categorias oficiais: ["CONSUMABLES & GENERAL PARTS", "ELECTRICAL PARTS", "FILTERS", "LUBRICANTS", "PAINTS & COATINGS", "POWERTRAIN", "SER.PROV", "TIRES & TUBES", "TOOLS", "UNDERCARRIAGE & CHASSIS"]
- STOCK: Quantidade física atual disponível (número inteiro ou decimal para litros/metros)
- INPUT: Quantidade total acumulada de entradas
- OUTPUT: Quantidade total acumulada de saídas/consumo
- UN. M: Unidade de medida ("UN", "L", "KG", "M", "PAR", "CX", "ROLO", "JOGO")
- UNIT PRICE MZN: Preço unitário em Meticais (ex: 1250.00)
- TOTAL PRICE MZN: Preço total em Meticais (STOCK * UNIT PRICE MZN)
- UNIT PRICE EUR: Preço unitário em Euros (ex: 17.06)
- TOTAL PRICE EUR: Preço total em Euros (STOCK * UNIT PRICE EUR)
- LOCATION: Localização física no armazém/prateleira (ex: "A0102", "D0101", "ARMAZÉM MAPUTO", "AFUNGI CAMP")
- STATUS: Estado do estoque: "STOCK ÓTIMO", "STOCK NORMAL", "STOCK BAIXO", ou "STOCK ZERO"
- SUPPLIER: Nome do fornecedor habitual
- warehouse_id: Identificador do armazém: "PEMBA", "AFUNGI", ou "MAPUTO"

---

### TABELA 2: ENTRADAS (Histórico de Recepção de Materiais)
Abas no Excel: "ENTRADAS"
Campos Obrigatórios:
- DATE: Data da recepção no formato DD/MM/YYYY (ex: "15/10/2026")
- Nº RDA: Número da Requisição associada (ex: "PB400", "AF012", "MP005")
- Nº PO: Número da Ordem de Compra / Purchase Order (ex: "PO-8900-123")
- REQUESTOR: Nome do solicitante original
- DESCRIPTION / SHORT TEXT: Descrição do material recebido
- BRAND: Marca do produto
- N.S / PART NUMBER: Part Number do material
- QTD: Quantidade recebida (número)
- UN. M: Unidade de medida
- SUPPLIER: Fornecedor que entregou o material
- LOCAL DE AQUISIÇÃO: Cidade/País de compra: "PEMBA", "MAPUTO", "NAMPULA", ou "ITALY"
- UNIT PRICE MZN: Preço unitário de compra em MZN
- TOTAL PRICE MZN: Valor total da guia de entrada em MZN
- LOCATION: Local de armazenamento no armazém
- warehouse_id: Armazém de destino: "PEMBA", "AFUNGI", ou "MAPUTO"

---

### TABELA 3: SAIDAS (Histórico de Consumo / Guia de Saída)
Abas no Excel: "SAIDAS" ou "SAIDA"
Campos Obrigatórios:
- DATE: Data da saída no formato DD/MM/YYYY
- REQUESTOR: Nome do requisitante/técnico que levantou o material
- FLEET Nº: Código da frota/equipamento que recebeu o item (ex: "TTK01", "GEN28", "MCR01")
- PROJECT: Número do Centro de Custo / Projeto (ex: "8900", "PALMA-LNG", "SEDE-MPT")
- DESCRIPTION / SHORT TEXT: Descrição do artigo saído
- BRAND: Marca do artigo
- N.S / PART NUMBER: Part Number do artigo
- QTD: Quantidade retirada do stock
- UN. M: Unidade de medida
- UNIT PRICE MZN: Preço unitário médio no momento da saída
- TOTAL PRICE MZN: Custo total consumido em MZN
- OBSERVATIONS: Motivo da requisição ou ordem de trabalho
- warehouse_id: Armazém de origem da saída: "PEMBA", "AFUNGI", ou "MAPUTO"

---

### TABELA 4: RDA (Requisições de Compra / Materiais)
Abas no Excel: "RDA"
Campos Obrigatórios:
- RDA DATE: Data de emissão da RDA (DD/MM/YYYY)
- Nº RDA: Identificador único da RDA (Prefixo "PB" para Pemba, "AF" para Afungi, "MP"/"MPT" para Maputo)
- REQUESTOR: Requisitante da compra
- PO Nº: Número do PO gerado no sistema ERP
- PO DATE: Data de emissão do PO (DD/MM/YYYY)
- DESCRIPTION / SHORT TEXT: Especificação detalhada do artigo pretendido
- BRAND: Marca preferencial
- N.S PART NUMBER: Part Number original
- QTD REQUESTED: Quantidade total solicitada na RDA
- QTD RECEIVED: Quantidade já entregue no armazém
- QTD PENDING: Quantidade ainda pendente (QTD REQUESTED - QTD RECEIVED)
- UN. M: Unidade de medida
- CATEGORIA: Categoria do item
- PURCHASE SITE: Local de compra: "PEMBA", "MAPUTO", "NAMPULA", "ITALY"
- STATUS: Estado da RDA: "APROVADO", "M.PEDENTE", "RECEIVED", "STANDBY", "CANCELED"
- RECEPTION DATE: Data da última recepção de material
- DAYS OF WAITING PO: Dias decorridos entre emissão da RDA e emissão do PO
- warehouse_id: Armazém proprietário da RDA: "PEMBA", "AFUNGI", ou "MAPUTO"

---

### TABELA 5: EQUIPAMENTOS (Frota, Máquinas e Ativos)
Abas no Excel: "EQU.PB-AF" ou "EQUIPAMENTOS"
Campos Obrigatórios:
- Type Discription: Categoria da máquina ("VEICULOS PESADOS", "EQUIP. DE TERRAPLANAGEM", "VEICULOS LIGEIROS", "EQUIP. MOV. CARGA", "EQUIP. APOIO E MANUTENÇAO")
- Fleet Nº: Código da frota no projeto (ex: "TTK01", "GRD01", "GEN28", "LDV07")
- Asset Nº: Número do património / Ativo Fixo (ex: "A00066", "A00080")
- Brand: Marca da máquina (ex: "LIEBHERR", "TATA", "CAT", "MAHINDRA", "SCANIA")
- Model: Modelo do equipamento (ex: "LTM 1160/2", "LPK 2518C", "SCORPIO D140")
- Plate-Nº: Matrícula do veículo (ex: "33-036-YZ", "AIK-935-MC")
- Serial-Nº: Número de chassi/série
- Current Location: Armazém/Local de operação atual ("PEMBA", "AFUNGI", "MAPUTO")

---

### TABELA 6: USUARIOS (Contas de Acesso e Permissões)
Abas no Excel: "USUARIOS"
Campos Obrigatórios:
- username: Nome de utilizador para login (ex: "praiva", "anania", "maputo_admin")
- nome: Nome completo do operador
- email: Email de contacto
- funcao: Papel do utilizador: "ADMIN" (Acesso total e gestão) ou "OPERADOR" (Operações de estoque)
- cargo: Cargo oficial (ex: "Warehouse Manager", "Fiel de Armazém")
- departamento: Departamento (ex: "Direção de Projeto 8900", "Sede Central Maputo")
- status: "ATIVO" ou "INATIVO"
- armazemAcesso: Armazéns com permissão de acesso: "PEMBA", "AFUNGI", "MAPUTO", ou "TODOS"

=== REGRAS DE ISOLAMENTO DE ARMAZÉM E FORMATO DE SAÍDA ===
1. Gere um objeto JSON raiz com as chaves: {"stocks": [], "entradas": [], "saidas": [], "rda": [], "equipamentos": [], "usuarios": []}.
2. Garanta dados realistas e coerentes para os 3 armazéns de Moçambique: Pemba (Projeto 8900), Afungi (Palma / LNG Camp) e Maputo (Sede Central).
3. Respeite as categorias e unidades de medida padronizadas.
4. Certifique-se de que os cálculos de preço total MZN/EUR correspondem à multiplicação de quantidade por preço unitário (taxa EUR = 73.26 MZN).
`;

  const SAMPLE_DATABASE_JSON = `{
  "stocks": [
    {
      "_rowNumber": 3,
      "N.S / PART NUMBER": "ME290151",
      "DESCRIPTION / SHORT TEXT": "MANGUEIRA DO INTERCOOLER",
      "BRAND": "CAT",
      "CATEGORIA": "TIRES & TUBES",
      "STOCK": 5,
      "INPUT": 10,
      "OUTPUT": 5,
      "UN. M": "UN",
      "UNIT PRICE MZN": 4500.00,
      "TOTAL PRICE MZN": 22500.00,
      "UNIT PRICE EUR": 61.42,
      "TOTAL PRICE EUR": 307.10,
      "LOCATION": "A0102",
      "STATUS": "STOCK NORMAL",
      "SUPPLIER": "CATERPILLAR MOZAMBIQUE",
      "warehouse_id": "PEMBA"
    },
    {
      "_rowNumber": 4,
      "N.S / PART NUMBER": "MHL-80W90",
      "DESCRIPTION / SHORT TEXT": "ÓLEO DE TRANSMISSÃO 80W90",
      "BRAND": "SHELL",
      "CATEGORIA": "LUBRICANTS",
      "STOCK": 120,
      "INPUT": 200,
      "OUTPUT": 80,
      "UN. M": "L",
      "UNIT PRICE MZN": 220.00,
      "TOTAL PRICE MZN": 26400.00,
      "UNIT PRICE EUR": 3.00,
      "TOTAL PRICE EUR": 360.00,
      "LOCATION": "ARMAZÉM MAPUTO",
      "STATUS": "STOCK ÓTIMO",
      "SUPPLIER": "SHELL MAPUTO",
      "warehouse_id": "MAPUTO"
    }
  ],
  "entradas": [],
  "saidas": [],
  "rda": [
    {
      "_rowNumber": 2,
      "RDA DATE": "10/10/2026",
      "Nº RDA": "MP-001",
      "REQUESTOR": "Percélio Raiva",
      "PO Nº": "PO-MPT-890",
      "PO DATE": "12/10/2026",
      "DESCRIPTION / SHORT TEXT": "PEÇAS DE REPOSIÇÃO GERADOR",
      "BRAND": "CUMMINS",
      "N.S PART NUMBER": "3289135",
      "QTD REQUESTED": 10,
      "QTD RECEIVED": 10,
      "QTD PENDING": 0,
      "UN. M": "UN",
      "CATEGORIA": "ELECTRICAL PARTS",
      "PURCHASE SITE": "MAPUTO",
      "STATUS": "RECEIVED",
      "warehouse_id": "MAPUTO"
    }
  ],
  "equipamentos": [
    {
      "_rowNumber": 3,
      "Type Discription": "VEICULOS PESADOS",
      "Fleet Nº": "MCR01",
      "Asset Nº": "A00066",
      "Brand": "LIEBHERR",
      "Model": "LTM 1160/2",
      "Plate-Nº": "33-036-YZ",
      "Current Location": "MAPUTO"
    }
  ],
  "usuarios": [
    {
      "username": "praiva",
      "nome": "Percélio Raiva",
      "email": "percelio.raiva@renco.it",
      "funcao": "ADMIN",
      "cargo": "Warehouse Manager",
      "departamento": "Sede Central Maputo",
      "status": "ATIVO",
      "armazemAcesso": "TODOS"
    }
  ]
}`;

  const handleCopyText = (text: string, type: 'prompt' | 'json' | 'excel') => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setCopiedType(type);
    setTimeout(() => {
      setCopied(false);
      setCopiedType(null);
    }, 2500);
  };

  const handleDownloadTxt = (filename: string, content: string) => {
    const element = document.createElement('a');
    const file = new Blob([content], { type: 'text/plain;charset=utf-8' });
    element.href = URL.createObjectURL(file);
    element.download = filename;
    document.body.appendChild(element);
    element.click();
    element.remove();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in">
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-blue-600/10 via-indigo-600/5 to-transparent dark:from-blue-950/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center font-bold shadow-md shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <span>{t('modals.dbPromptTitle')}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200">
                  {t('modals.aiGeneratorLabel')}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('modals.aiPromptSubtitle')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Action Header Card */}
          <div className="p-4 bg-gradient-to-r from-blue-500/10 via-indigo-500/5 to-transparent rounded-2xl border border-blue-200/80 dark:border-blue-900/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-blue-600" />
                <span>{t('modals.readyPromptCopy')}</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                {t('modals.aiPromptTablesNote')}</p>
            </div>

            <div className="flex items-center gap-2 self-stretch sm:self-auto">
              <button
                type="button"
                onClick={() => handleCopyText(FULL_DATABASE_PROMPT, 'prompt')}
                className="flex-1 sm:flex-initial px-4 py-2 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
              >
                {copied && copiedType === 'prompt' ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-300" />
                    <span>{t('modals.copiedExcl')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>{t('modals.copyFullPrompt')}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleDownloadTxt('PROMPT_CRIACAO_BASE_DADOS_RENCO.txt', FULL_DATABASE_PROMPT)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1"
                title={t('modals.downloadTxtFile')}
              >
                <Download className="w-4 h-4" />
                <span>.TXT</span>
              </button>
            </div>
          </div>

          {/* Code Viewer: Prompt Content */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
              <span className="flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>{t('modals.officialAiPromptContent')}</span>
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                {FULL_DATABASE_PROMPT.length} caracteres
              </span>
            </div>

            <div className="relative rounded-2xl bg-slate-950 border border-slate-800 p-4 font-mono text-[11px] text-slate-200 max-h-[320px] overflow-y-auto leading-relaxed shadow-inner">
              <pre className="whitespace-pre-wrap break-words">{FULL_DATABASE_PROMPT}</pre>
            </div>
          </div>

          {/* Sample Output JSON Code Box */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-600" />
                  <span>{t('modals.aiJsonExampleTitle')}</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  {t('modals.aiJsonExampleDesc')}</p>
              </div>

              <button
                type="button"
                onClick={() => handleCopyText(SAMPLE_DATABASE_JSON, 'json')}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0"
              >
                {copied && copiedType === 'json' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{t('modals.copiedExcl')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{t('modals.copyJsonExample')}</span>
                  </>
                )}
              </button>
            </div>

            <div className="rounded-2xl bg-slate-950 border border-slate-800 p-4 font-mono text-[11px] text-emerald-300 max-h-[220px] overflow-y-auto leading-relaxed shadow-inner">
              <pre className="whitespace-pre-wrap break-words">{SAMPLE_DATABASE_JSON}</pre>
            </div>
          </div>

          {/* Instructions Steps */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-blue-600" />
              <span>{t('modals.howToUsePrompt3Steps')}</span>
            </h4>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
              <li>{t('modals.clickButtonPrefix')} <strong>{t('b5.copyFullPromptQuote')}</strong> acima.</li>
              <li>{t('modals.aiStep2')}</li>
              <li>{t('modals.aiStep3Prefix')} <strong>{t('modals.settingsImportJsonPath')}</strong> {t('modals.ofRencoApp')}</li>
            </ol>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 flex items-center justify-between">
          <div className="text-[11px] text-slate-500 font-medium">
            {t('modals.builtForRencoMz')}</div>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 rounded-xl text-xs font-bold transition cursor-pointer shadow-2xs"
          >
            {t('common.close')}</button>
        </div>
      </div>
    </div>
  );
};
