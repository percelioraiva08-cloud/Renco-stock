import { GoogleGenAI } from '@google/genai';
import type {
  PoDocumentDivergence,
  PoExtractedHeader,
  PoExtractedItem,
} from '../src/types/po.ts';
import {
  extractRdaRefsFromText,
  normalizeDateDDMMYYYY,
  normalizePoCurrency,
  parseLocalizedNumber,
} from './poUtils.ts';

let sharedAiClient: GoogleGenAI | null = null;
let sharedAiKeySignature = '';

function getGeminiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Chave GEMINI_API_KEY não configurada no servidor. Verifique a configuração em Definições > Secrets.'
    );
  }
  if (!sharedAiClient || sharedAiKeySignature !== apiKey) {
    sharedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    sharedAiKeySignature = apiKey;
  }
  return sharedAiClient;
}

const PO_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    documentsDetected: {
      type: 'object',
      properties: {
        hasPo: { type: 'boolean', description: 'True if a Purchase Order (PO / Ordem de Compra) is present.' },
        hasQuotation: { type: 'boolean', description: 'True if a supplier quotation / proforma / orçamento / cotação is present.' },
        hasRdaForm: { type: 'boolean', description: 'True if an RDA / Purchase Requisition form is present.' },
        pageCount: { type: 'integer', description: 'Estimated number of pages in the PDF.' },
      },
      required: ['hasPo', 'hasQuotation', 'hasRdaForm'],
    },
    header: {
      type: 'object',
      properties: {
        poNo: { type: 'string', description: 'Purchase Order number (Nº PO).' },
        poDate: { type: 'string', description: 'PO issue date formatted as DD/MM/YYYY.' },
        supplier: { type: 'string', description: 'Supplier legal/trade name (Fornecedor).' },
        nuit: { type: 'string', description: 'Supplier tax ID (NUIT / VAT / P.IVA).' },
        buyer: { type: 'string', description: 'Buyer / Purchaser name (Comprador).' },
        currency: { type: 'string', description: 'Exact currency written on the PO: MZN or EUR (never convert).' },
        project: { type: 'string', description: 'Project / JOB / Commessa code.' },
        rdaNo: { type: 'string', description: 'Primary RDA number if stated on header (e.g. PB0504).' },
        assetNo: { type: 'string', description: 'Asset number if stated on header.' },
        equipment: { type: 'string', description: 'Equipment / Machine brand & model if stated on header.' },
        deliveryDate: { type: 'string', description: 'Expected delivery date formatted as DD/MM/YYYY.' },
        subtotalExclVat: { type: 'string', description: 'Exact numeric string of Subtotal / Total EXCLUDING VAT (sem IVA) as printed.' },
        vatAmount: { type: 'string', description: 'Exact numeric string of VAT / IVA amount as printed, or empty if none.' },
        vatRate: { type: 'string', description: 'VAT rate percentage (e.g. 16 or 17) if shown, else empty.' },
        totalInclVat: { type: 'string', description: 'Exact numeric string of Total INCLUDING VAT (com IVA) as printed, or empty if none.' },
      },
      required: ['poNo', 'poDate', 'supplier', 'currency'],
    },
    items: {
      type: 'array',
      description: 'Line items from the Purchase Order (PO). Extract every PO item row.',
      items: {
        type: 'object',
        properties: {
          lineIndex: { type: 'integer', description: '1-based line number on the PO.' },
          description: { type: 'string', description: 'Full item description as shown on PO.' },
          partNumber: { type: 'string', description: 'Part number / item code / P/N (do not put RDA code here).' },
          rdaRef: { type: 'string', description: 'RDA reference found in this item description or section (e.g. RDA_PB0504 or PB0504).' },
          project: { type: 'string', description: 'Project / JOB code for this item if specified.' },
          assetNo: { type: 'string', description: 'Asset number for this item if specified.' },
          equipment: { type: 'string', description: 'Equipment / machine model for this item if specified.' },
          quantity: { type: 'string', description: 'Exact quantity numeric string.' },
          unit: { type: 'string', description: 'Unit of measure (e.g. UN, PC, PCS, LT, KG, SET, M).' },
          unitPriceExclVat: { type: 'string', description: 'Unit price EXCLUDING VAT (sem IVA) as exact numeric string.' },
          totalExclVat: { type: 'string', description: 'Line total EXCLUDING VAT (sem IVA) as exact numeric string.' },
          deliveryDate: { type: 'string', description: 'Item delivery date as DD/MM/YYYY if shown.' },
        },
        required: ['lineIndex', 'description'],
      },
    },
    divergences: {
      type: 'array',
      description: 'Any discrepancies detected between the PO pages, the Quotation/Cotação pages, and the RDA form pages inside this PDF (prices, quantities, part numbers, supplier, currency, project, asset, delivery date).',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', description: 'HIGH, MEDIUM, or INFO.' },
          lineIndex: { type: 'integer', description: '1-based PO item index if line-specific, or 0 for header-level.' },
          field: { type: 'string', description: 'Field name with discrepancy (e.g. Preço Unitário, Quantidade, Part Number, Total sem IVA, Fornecedor, Data de Entrega).' },
          poValue: { type: 'string', description: 'Value shown in the PO.' },
          quotationValue: { type: 'string', description: 'Value shown in the Quotation (Cotação), if present.' },
          rdaFormValue: { type: 'string', description: 'Value shown in the RDA form, if present.' },
          message: { type: 'string', description: 'Clear concise explanation in Portuguese.' },
        },
        required: ['severity', 'field', 'poValue', 'message'],
      },
    },
  },
  required: ['documentsDetected', 'header', 'items', 'divergences'],
};

const SYSTEM_INSTRUCTION = `És um especialista rigoroso em leitura OCR e extração de dados de Ordens de Compra (PO / Purchase Orders), Cotações e Formulários de RDA da RENCO Moçambique / RENCO S.p.A. (Itália).

REGRAS OBRIGATÓRIAS:
1. O PDF pode ser digitalizado (imagem) e ter várias páginas contendo a PO, uma Cotação (proforma/orçamento) e/ou um Formulário de RDA.
2. Os campos principais e os itens devem ser extraídos prioritariamente da **PO (Purchase Order)**. Usa as páginas da Cotação e do Formulário de RDA para confirmar referências (ex.: Nº RDA, Asset Nº, Equipamento, Part Number) e para **reportar TODAS as divergências** no array "divergences".
3. MOEDA: extrai exactamente a moeda escrita na PO ("MZN" para Moçambique/Meticais ou "EUR" para Itália/Euros). NUNCA convertas moedas.
4. IVA E PREÇOS:
   - Nos itens, extrai SEMPRE o preço unitário SEM IVA ("unitPriceExclVat") e o total da linha SEM IVA ("totalExclVat").
   - Se a PO apresentar apenas valores com IVA na linha, calcula ou identifica o valor líquido sem IVA e assinala nas divergências.
   - No cabeçalho, extrai separadamente: "subtotalExclVat" (Total sem IVA), "vatAmount" (IVA), "vatRate" (% IVA) e "totalInclVat" (Total com IVA).
   - Preserva os dígitos exactos dos números (ex.: "59.411,93" ou "59,411.93") sem inventar nem arredondar.
5. Nº RDA NOS ITENS:
   - Presta muita atenção à descrição de cada item da PO: frequentemente contém referências como "RDA_PB0504", "RDA PB 504", "PB0504", "RDA_AF0123", "RDA_MP0045".
   - Coloca a referência exacta em "rdaRef" de cada item. Uma PO pode conter itens de várias RDAs diferentes.
6. DATAS: formata todas as datas em DD/MM/AAAA.
7. Se um campo não existir no documento, devolve string vazia "". NUNCA inventes dados.`;

export interface GeminiPoExtractionResult {
  header: PoExtractedHeader;
  items: PoExtractedItem[];
  documentDivergences: PoDocumentDivergence[];
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function extractPoFromPdfWithGemini(params: {
  pdfBuffer: Buffer;
  fileName: string;
}): Promise<GeminiPoExtractionResult> {
  const ai = getGeminiClient();
  const base64Pdf = params.pdfBuffer.toString('base64');

  const prompt = `Analisa todas as páginas deste PDF ("${params.fileName}").
Identifica se contém PO, Cotação e/ou Formulário de RDA.
Extrai todos os dados do cabeçalho da PO, todos os itens da PO (com referência de RDA presente na descrição, part number, quantidade, unidade, preço unitário SEM IVA, total SEM IVA e data de entrega), os totais (sem IVA, IVA, com IVA) e todas as divergências encontradas entre a PO, a Cotação e o Formulário da RDA.
Responde apenas em JSON válido conforme o schema.`;

  let lastError: any = null;
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          {
            type: 'document',
            mime_type: 'application/pdf',
            data: base64Pdf,
          },
          {
            type: 'text',
            text: prompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PO_EXTRACTION_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        throw new Error('O Gemini não devolveu conteúdo JSON para este PDF.');
      }

      const parsed = JSON.parse(rawText);
      return sanitizeExtractionResult(parsed);
    } catch (err: any) {
      lastError = err;
      const status = Number(err?.status || err?.code || 0);
      const msg = String(err?.message || '');

      // Do not retry auth / bad key / invalid argument errors
      if (
        status === 401 ||
        msg.includes('UNAUTHENTICATED') ||
        msg.includes('ACCOUNT_STATE_INVALID')
      ) {
        throw new Error(
          'A chave GEMINI_API_KEY configurada em Settings > Secrets está inativa ou associada a uma conta de serviço desativada (HTTP 401). Selecione ou substitua por uma chave API válida em Settings > Secrets.'
        );
      }

      if (
        status === 400 ||
        status === 403 ||
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED')
      ) {
        throw new Error(
          `Erro de autenticação/permissão na API Gemini (HTTP ${status || '403/400'}). Verifique a chave GEMINI_API_KEY em Settings > Secrets.`
        );
      }

      if (attempt < maxAttempts && (status === 429 || status >= 500 || status === 0)) {
        await sleep(800 * Math.pow(2, attempt - 1));
        continue;
      }
      break;
    }
  }

  const errMsg = String(lastError?.message || 'Erro desconhecido ao processar PDF no Gemini.');
  if (Number(lastError?.status) === 429 || errMsg.includes('RESOURCE_EXHAUSTED')) {
    throw new Error(
      'Limite de pedidos da API Gemini atingido (429). Aguarde alguns instantes ou verifique a cota em Definições > Secrets.'
    );
  }
  throw new Error(`Falha ao ler PDF da PO com Gemini: ${errMsg}`);
}

function sanitizeExtractionResult(raw: any): GeminiPoExtractionResult {
  const docs = raw?.documentsDetected || {};
  const h = raw?.header || {};

  const currency = normalizePoCurrency(h.currency);
  const headerDelivery = normalizeDateDDMMYYYY(h.deliveryDate);
  const headerPoDate = normalizeDateDDMMYYYY(h.poDate);

  const rawItems = Array.isArray(raw?.items) ? raw.items : [];
  const items: PoExtractedItem[] = rawItems.map((it: any, idx: number) => {
    const desc = String(it?.description || '').trim();
    const rawRdaRef = String(it?.rdaRef || '').trim();
    const detectedRefs = extractRdaRefsFromText(rawRdaRef || desc);
    const rdaRef = rawRdaRef || detectedRefs[0]?.raw || '';

    const quantity = parseLocalizedNumber(it?.quantity);
    let unitPriceExclVat = parseLocalizedNumber(it?.unitPriceExclVat);
    let totalExclVat = parseLocalizedNumber(it?.totalExclVat);

    // Compute missing total or unit price when one is present and qty > 0
    if (totalExclVat === null && unitPriceExclVat !== null && quantity !== null && quantity > 0) {
      totalExclVat = Math.round(unitPriceExclVat * quantity * 100) / 100;
    } else if (unitPriceExclVat === null && totalExclVat !== null && quantity !== null && quantity > 0) {
      unitPriceExclVat = Math.round((totalExclVat / quantity) * 10000) / 10000;
    }

    return {
      lineIndex: Number(it?.lineIndex) > 0 ? Number(it.lineIndex) : idx + 1,
      description: desc,
      partNumber: String(it?.partNumber || '').trim(),
      rdaRef,
      project: String(it?.project || '').trim(),
      assetNo: String(it?.assetNo || '').trim(),
      equipment: String(it?.equipment || '').trim(),
      quantity,
      unit: String(it?.unit || '').trim().toUpperCase(),
      unitPriceExclVat,
      totalExclVat,
      deliveryDate: normalizeDateDDMMYYYY(it?.deliveryDate) || headerDelivery,
    };
  });

  const subtotalExclVat = parseLocalizedNumber(h.subtotalExclVat);
  const vatAmount = parseLocalizedNumber(h.vatAmount);
  const vatRate = parseLocalizedNumber(h.vatRate);
  const totalInclVat = parseLocalizedNumber(h.totalInclVat);

  const header: PoExtractedHeader = {
    poNo: String(h.poNo || '').trim(),
    poDate: headerPoDate,
    supplier: String(h.supplier || '').trim(),
    nuit: String(h.nuit || '').trim(),
    buyer: String(h.buyer || '').trim(),
    currency,
    project: String(h.project || '').trim(),
    rdaNo: String(h.rdaNo || '').trim(),
    assetNo: String(h.assetNo || '').trim(),
    equipment: String(h.equipment || '').trim(),
    deliveryDate: headerDelivery,
    subtotalExclVat,
    vatAmount,
    vatRate,
    totalInclVat,
    documentsDetected: {
      hasPo: Boolean(docs.hasPo ?? true),
      hasQuotation: Boolean(docs.hasQuotation),
      hasRdaForm: Boolean(docs.hasRdaForm),
      pageCount: Number.isFinite(Number(docs.pageCount)) ? Number(docs.pageCount) : null,
    },
  };

  const rawDivs = Array.isArray(raw?.divergences) ? raw.divergences : [];
  const documentDivergences: PoDocumentDivergence[] = rawDivs
    .filter((d: any) => d && typeof d === 'object' && String(d.message || '').trim())
    .map((d: any) => {
      const sev = String(d.severity || 'MEDIUM').toUpperCase();
      return {
        severity: sev === 'HIGH' || sev === 'INFO' ? sev : 'MEDIUM',
        source: 'PDF_DOCS' as const,
        lineIndex: Number(d.lineIndex) > 0 ? Number(d.lineIndex) : undefined,
        field: String(d.field || 'Geral').trim(),
        poValue: String(d.poValue || '').trim(),
        quotationValue: String(d.quotationValue || '').trim() || undefined,
        rdaFormValue: String(d.rdaFormValue || '').trim() || undefined,
        message: String(d.message || '').trim(),
      };
    });

  return {
    header,
    items,
    documentDivergences,
  };
}
