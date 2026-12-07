import React, { useState, useMemo, useEffect } from "react";
import {
  X,
  ArrowUpRight,
  Save,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Search,
  Plus,
  Trash2,
  Copy,
  Truck,
  Package,
  AlertTriangle,
  Boxes,
  Info,
  RotateCcw,
  Sparkles,
  PlusCircle,
  Layers,
  UserCheck,
} from "lucide-react";
import { SaidaRecord, StockItem, EquipamentoRecord, RequisitanteRecord, StockCategory, UserRole } from "../types";
import { useLanguage } from "../i18n/LanguageContext";
import { extractEquipamentosFromDatabase } from "../utils/equipmentUtils";
import { getEquipmentSituationWarning, resolveCommesseForMasterLocation } from "../utils/equipmentImport";
import {
  extractRequisitantesFromDatabase,
  filterRequisitantesByArea,
  formatRequisitanteWithCargo,
  normalizeRequisitanteArea,
  REQUISITANTE_AREA_OPTIONS,
} from "../utils/requisitanteUtils";
import { findProject, RENCO_PROJECTS } from "../utils/projectUtils";
import { formatToDDMMYYYY } from "../utils/dateUtils";
import { sheetsService } from "../services/sheetsService";
import { determineRecordWarehouse } from "../utils/warehouseUtils";
import { parseCrossReferences } from "../utils/crossReferenceUtils";
import { parseNumericQty } from "../utils/stockUtils";
import {
  buildEquipamentoSearchIndex,
  buildStockSearchIndex,
  findLastSaidaForEquipment,
  normalizeSearchCode,
} from "../utils/smartSearch";
import {
  EquipmentSmartPicker,
  ExactEquipmentCard,
  ExactStockCard,
  StockSmartPicker,
} from "./SmartPicker";

export interface SaidaItemDraft {
  id: string;
  partNumber: string;
  description: string;
  brand: string;
  unM: string;
  qtd: number | "";
  categoria: StockCategory | string;
  unitPriceMzn: number | "";
  unitPriceEur: number | "";
  selectedStockCurrentQty: number | null;
  matchedStockItem: StockItem | null;
  observations: string;
}

interface ModalSaidaProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    saidaOrSaidas: Partial<SaidaRecord> | Partial<SaidaRecord>[]
  ) => Promise<{
    success: boolean;
    error?: string;
    rowNumbers?: number[];
    rowNumber?: number;
    count?: number;
  }>;
  existingStocks: StockItem[];
  allStocks?: StockItem[];
  existingEquipamentos: EquipamentoRecord[];
  existingRequisitantes?: RequisitanteRecord[];
  existingSaidas?: SaidaRecord[];
  requestorDefault: string;
  totalSaidasCount?: number;
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
  userRole?: UserRole | string;
}

export const ModalSaida: React.FC<ModalSaidaProps> = ({
  isOpen,
  onClose,
  onSubmit,
  existingStocks = [],
  allStocks = [],
  existingEquipamentos = [],
  existingRequisitantes = [],
  existingSaidas = [],
  requestorDefault,
  totalSaidasCount = 0,
  activeWarehouseContext = 'PEMBA',
  userRole,
}) => {
  const { t } = useLanguage();
  const todayStr = new Date().toISOString().slice(0, 10);

  // Lista unificada e enriquecida de equipamentos
  const [localEquipamentos, setLocalEquipamentos] = useState<EquipamentoRecord[]>([]);

  // Carrega lista oficial do Master File (ou catálogo legacy se ainda não foi importado Master File)
  const unifiedEquipamentos = useMemo(() => {
    if (localEquipamentos.length > 0) return localEquipamentos;
    if (existingEquipamentos && existingEquipamentos.length > 0) {
      return existingEquipamentos;
    }
    const db = sheetsService.getDatabase();
    if (db.equipamentos && db.equipamentos.length > 0) {
      return db.equipamentos;
    }
    if (sheetsService.hasImportedEquipamentosMaster()) {
      return [];
    }
    return extractEquipamentosFromDatabase(db);
  }, [existingEquipamentos, localEquipamentos]);

  const [equipSelectQuery, setEquipSelectQuery] = useState("");

  // Índice rápido e exato para Equipamentos (sem truncar e sem confundir COM1 com COM10)
  const equipIndex = useMemo(
    () =>
      buildEquipamentoSearchIndex(unifiedEquipamentos, {
        activeWarehouse: activeWarehouseContext,
      }),
    [unifiedEquipamentos, activeWarehouseContext]
  );

  // Índice rápido e exato para Stocks (sem limite de 15/150, com cruzamento de armazéns)
  const stockIndex = useMemo(() => {
    const crossPool =
      allStocks && allStocks.length > 0
        ? allStocks
        : sheetsService.getDatabase().stocks;
    return buildStockSearchIndex(existingStocks, {
      activeWarehouse: activeWarehouseContext,
      crossStocks: crossPool,
    });
  }, [existingStocks, allStocks, activeWarehouseContext]);

  // Mapa exato de Entradas por Part Number normalizado para enriquecer preços/marca sem fallbacks parciais
  const entradasByPn = useMemo(() => {
    const map = new Map<string, any>();
    const entradas = sheetsService.getDatabase().entradas || [];
    entradas.forEach((en) => {
      const pnNorm = normalizeSearchCode(en["N.S / PART NUMBER"] || en["PART NUMBER"]);
      if (pnNorm && !map.has(pnNorm)) {
        map.set(pnNorm, en);
      }
    });
    return map;
  }, [isOpen]);

  // Lista de Requisitantes com Nome e Cargo oficial, filtrada estritamente pela Área ativa
  const [localRequisitantes, setLocalRequisitantes] = useState<RequisitanteRecord[]>([]);
  const unifiedRequisitantes = useMemo(() => {
    const base =
      existingRequisitantes && existingRequisitantes.length > 0
        ? existingRequisitantes
        : extractRequisitantesFromDatabase(sheetsService.getDatabase());
    const merged = [...base];
    for (const lr of localRequisitantes) {
      if (!merged.some((m) => m.id === lr.id)) {
        merged.push(lr);
      }
    }
    return filterRequisitantesByArea(merged, activeWarehouseContext, { onlyActive: true });
  }, [existingRequisitantes, localRequisitantes, activeWarehouseContext]);

  // --- Dados Gerais da Requisição e Destino (Equipamento / Frota / Obra) ---
  const [date, setDate] = useState(todayStr);
  const [ordemTrabalho, setOrdemTrabalho] = useState("");
  // Requisitante inicia sempre vazio conforme solicitado
  const [requestor, setRequestor] = useState("");
  // Linha de escolha de Tipo de Manutenção exclusivamente a partir do que existe na Folha Saída (Coluna U)
  const [tipoManutencao, setTipoManutencao] = useState<string>("M.PREVENTIVA");

  // Lista estrita de Ordens de Trabalho e Tipos de Manutenção presentes na folha de Saídas
  const existingSaidasList = useMemo(() => {
    const db = sheetsService.getDatabase();
    return Array.isArray(db.saidas) ? db.saidas : [];
  }, [isOpen]);

  const existingWorkOrders = useMemo(() => {
    const set = new Set<string>();
    existingSaidasList.forEach((s) => {
      const ot = String(s['ORDEM DE TRABALHO'] || (s as any)['Nº ORDEM DE TRABALHO'] || '').trim();
      if (ot && ot !== '-' && ot !== 'N/A' && !ot.toLowerCase().includes('sem resultado') && ot.toLowerCase() !== 'saída' && ot.toLowerCase() !== 'saida') {
        set.add(ot);
      }
    });
    return Array.from(set).sort();
  }, [existingSaidasList]);

  const existingMaintenanceTypes = useMemo(() => {
    const set = new Set<string>(['M.PREVENTIVA', 'M.CORRETIVA', 'M.OPERAÇAO']);
    existingSaidasList.forEach((s) => {
      const raw = String(s['TIPO DE MANUTENÇÃO'] || s['TIPO MANUTENCAO'] || (s as any)['TIPO DE MANUTENCAO'] || '').trim();
      if (raw && raw !== '-' && raw !== 'N/A' && !raw.toLowerCase().includes('sem resultado')) {
        const low = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (low.includes('prev')) set.add('M.PREVENTIVA');
        else if (low.includes('corr')) set.add('M.CORRETIVA');
        else if (low.includes('oper') || low.includes('ma ') || low.includes('mau')) set.add('M.OPERAÇAO');
        else set.add(raw);
      }
    });
    return Array.from(set);
  }, [existingSaidasList]);
  const [fleetNo, setFleetNo] = useState("");
  const [assetNo, setAssetNo] = useState("");
  const [plateNo, setPlateNo] = useState("");
  const [machineBrand, setMachineBrand] = useState("");
  const [model, setModel] = useState("");
  const [typeDiscription, setTypeDiscription] = useState("");
  const [projectCC, setProjectCC] = useState("8900");
  const [commesseMoz, setCommesseMoz] = useState("MANUTENZ. MEZZI CABO DELGADO");
  const [generalObservations, setGeneralObservations] = useState("");

  // Atualização automática cruzada entre PROJECT C.C e COMMESSE MOZ
  const handleProjectCCChange = (val: string) => {
    setProjectCC(val);
    const matched = findProject(val);
    if (matched) {
      setCommesseMoz(matched.name);
    }
  };

  const handleCommesseMozChange = (val: string) => {
    setCommesseMoz(val);
    const matched = findProject(val);
    if (matched) {
      setProjectCC(matched.code);
    }
  };

  // Modal / Accordion para cadastrar novo equipamento
  const [isAddingNewEquip, setIsAddingNewEquip] = useState(false);
  const [newEquipSuccessMsg, setNewEquipSuccessMsg] = useState("");

  // Modal rápido para registar novo Requisitante
  const [isQuickReqOpen, setIsQuickReqOpen] = useState(false);
  const [quickReqNome, setQuickReqNome] = useState("");
  const [quickReqCargo, setQuickReqCargo] = useState("");
  const [quickReqArea, setQuickReqArea] = useState<string>(() =>
    activeWarehouseContext && activeWarehouseContext !== "ALL" ? activeWarehouseContext : "PEMBA"
  );
  const [quickReqDepartamento, setQuickReqDepartamento] = useState("");
  const [quickReqSuccessMsg, setQuickReqSuccessMsg] = useState("");

  useEffect(() => {
    if (activeWarehouseContext && activeWarehouseContext !== "ALL") {
      setQuickReqArea(activeWarehouseContext);
    }
  }, [activeWarehouseContext]);

  const handleSaveQuickRequisitante = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickReqNome.trim()) return;
    const cleanNome = quickReqNome.trim();
    const cleanCargo = quickReqCargo.trim() || "Requisitante";
    const resolvedArea = normalizeRequisitanteArea(
      quickReqArea,
      activeWarehouseContext && activeWarehouseContext !== "ALL" ? activeWarehouseContext : "PEMBA"
    );
    const res = sheetsService.addRequisitanteRecord({
      nome: cleanNome,
      cargo: cleanCargo,
      area: resolvedArea,
      warehouse_id: resolvedArea,
      departamento: quickReqDepartamento.trim() || "Operações",
      status: "ATIVO",
    });
    if (res.success && res.record) {
      const formatted = formatRequisitanteWithCargo(res.record.nome, res.record.cargo);
      setRequestor(formatted);
      setLocalRequisitantes((prev) => [...prev, res.record!]);
      setQuickReqSuccessMsg(`Requisitante "${formatted}" registado na área ${resolvedArea}!`);
      setTimeout(() => {
        setIsQuickReqOpen(false);
        setQuickReqSuccessMsg("");
        setQuickReqNome("");
        setQuickReqCargo("");
        setQuickReqDepartamento("");
      }, 1200);
    }
  };

  // Equipamento localizado em EQU.PB-AF ou histórico
  const [matchedEquipamento, setMatchedEquipamento] = useState<EquipamentoRecord | null>(null);

  // Cria um item de material vazio
  const createEmptyItem = (): SaidaItemDraft => ({
    id: "item-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
    partNumber: "",
    description: "",
    brand: "",
    unM: "UN",
    qtd: 1,
    categoria: "",
    unitPriceMzn: "",
    unitPriceEur: "",
    selectedStockCurrentQty: null,
    matchedStockItem: null,
    observations: "",
  });

  // Lista de materiais a retirar para o mesmo equipamento (Multi-Item)
  const [items, setItems] = useState<SaidaItemDraft[]>([createEmptyItem()]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [crossReferenceToast, setCrossReferenceToast] = useState<{ message: string; refs: string[] } | null>(null);
  const [allowOverStock, setAllowOverStock] = useState(false);
  const [activeStockRowId, setActiveStockRowId] = useState<string | null>(null);

  // Aplica os dados do equipamento encontrado nos estados do formulário (incluindo PROJECT C.C = LOCATION do Master File)
  const applyEquipamentoData = (
    eq: EquipamentoRecord | null,
    keepField?: "fleet" | "asset" | "plate"
  ) => {
    if (eq) {
      setMatchedEquipamento(eq);
      if (keepField !== "fleet") setFleetNo(eq["Fleet Nº"] || "");
      if (keepField !== "asset") setAssetNo(eq["Asset Nº"] || "");
      if (keepField !== "plate") setPlateNo(eq["Plate-Nº"] || "");
      setMachineBrand(eq["Brand"] || "");
      setModel(eq["Model"] || "");
      setTypeDiscription(eq["TYPE EQUIPMENT"] || eq["Type Discription"] || "");
      const eqLocation = String(eq["LOCATION"] || "").trim();
      if (eqLocation) {
        setProjectCC(eqLocation);
        setCommesseMoz(resolveCommesseForMasterLocation(eqLocation, eq["PROJECT"]));
      }
    } else {
      setMatchedEquipamento(null);
    }
  };

  // Limpa os dados do equipamento
  const handleClearEquipment = () => {
    setMatchedEquipamento(null);
    setEquipSelectQuery("");
    setFleetNo("");
    setAssetNo("");
    setPlateNo("");
    setMachineBrand("");
    setModel("");
    setTypeDiscription("");
  };

  // Salvar novo equipamento diretamente no catálogo permanente
  const handleQuickSaveNewEquipment = () => {
    if (!fleetNo && !assetNo && !plateNo) {
      setErrorMessage(t('modals.errEquipMinField'));
      return;
    }

    const newRecord: EquipamentoRecord = {
      _rowNumber: unifiedEquipamentos.length + 2,
      "Type Discription": typeDiscription || (machineBrand ? `Equipamento ${machineBrand}` : "Frota / Equipamento"),
      "Fleet Nº": fleetNo || assetNo || plateNo,
      "Asset Nº": assetNo,
      Brand: machineBrand,
      Model: model,
      "Plate-Nº": plateNo,
      Condition: "OPERACIONAL",
      "Current Location": "Pemba / Projeto 8900",
    };

    const res = sheetsService.addEquipamentoRecord(newRecord);
    if (res.success) {
      const updatedList = extractEquipamentosFromDatabase(sheetsService.getDatabase());
      setLocalEquipamentos(updatedList);
      setMatchedEquipamento(newRecord);
      setIsAddingNewEquip(false);
      setNewEquipSuccessMsg(`Equipamento ${newRecord["Fleet Nº"]} guardado na Frota com sucesso!`);
      setTimeout(() => setNewEquipSuccessMsg(""), 4000);
    } else {
      setErrorMessage(res.error || t('modals.errSaveEquip'));
    }
  };

  // Preenche linha de material com base num StockItem exato selecionado ou encontrado pelo smartSearch
  const applyExactStockToRow = (
    itemId: string,
    stockItem: StockItem,
    mode: "pick_pn" | "pick_desc" | "auto_pn" | "auto_desc"
  ) => {
    setActiveStockRowId(itemId);
    const pnCanon = String(stockItem["N.S / PART NUMBER"] || "").trim();
    const descCanon = String(stockItem["DESCRIPTION / SHORT TEXT"] || "").trim();
    const pnNorm = normalizeSearchCode(pnCanon);
    const entradaInfo = pnNorm ? entradasByPn.get(pnNorm) : undefined;

    const rawCross =
      stockItem["CROSS REFERENCE"] ||
      (stockItem as any)["CROSS REF"] ||
      entradaInfo?.["CROSS REFERENCE"] ||
      "";
    const crossRefs = parseCrossReferences(rawCross);
    if (crossRefs.length > 0) {
      setCrossReferenceToast({
        message: `Atenção: Este item possui referências cruzadas disponíveis para ${pnCanon || descCanon}!`,
        refs: crossRefs,
      });
      setTimeout(() => setCrossReferenceToast(null), 6000);
    } else {
      setCrossReferenceToast(null);
    }

    const resolvedMzn =
      Number(stockItem["UNIT PRICE MZN"]) || Number(entradaInfo?.["UNIT PRICE MZN"]) || 0;
    const resolvedEur =
      Number(stockItem["UNIT PRICE EUR"]) || Number(entradaInfo?.["UNIT PRICE EUR"]) || 0;

    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          partNumber: mode === "auto_pn" ? item.partNumber : pnCanon || item.partNumber,
          description: mode === "auto_desc" ? item.description : descCanon || item.description,
          brand: String(stockItem["BRAND"] || entradaInfo?.["BRAND"] || item.brand || ""),
          unM: String(stockItem["UN. M"] || entradaInfo?.["UN. M"] || item.unM || "UN"),
          categoria: String(stockItem["CATEGORIA"] || entradaInfo?.["CATEGORIA"] || item.categoria || ""),
          unitPriceMzn: resolvedMzn > 0 ? resolvedMzn : item.unitPriceMzn,
          unitPriceEur: resolvedEur > 0 ? resolvedEur : item.unitPriceEur,
          selectedStockCurrentQty: parseNumericQty(stockItem["STOCK"]),
          matchedStockItem: stockItem,
        };
      })
    );
  };

  const clearMatchedStockForRow = (itemId: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === itemId
          ? { ...it, matchedStockItem: null, selectedStockCurrentQty: null }
          : it
      )
    );
  };

  // Atualização de qualquer campo do item
  const updateItemField = <K extends keyof SaidaItemDraft>(
    itemId: string,
    field: K,
    value: SaidaItemDraft[K]
  ) => {
    setItems((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, [field]: value } : item))
    );
  };

  // Adicionar nova linha de item para o mesmo equipamento
  const handleAddItem = () => {
    setItems((prev) => [...prev, createEmptyItem()]);
  };

  // Duplicar linha de item
  const handleDuplicateItem = (itemToDup: SaidaItemDraft) => {
    const newItem: SaidaItemDraft = {
      ...itemToDup,
      id: "item-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
    };
    setItems((prev) => [...prev, newItem]);
  };

  // Remover linha de item
  const handleRemoveItem = (itemId: string) => {
    if (items.length <= 1) return;
    setItems((prev) => prev.filter((it) => it.id !== itemId));
  };

  // Totais acumulados
  const totalItemsCount = items.length;
  const totalQtySum = items.reduce((acc, it) => acc + (Number(it.qtd) || 0), 0);
  const totalMznSum = items.reduce(
    (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.unitPriceMzn) || 0),
    0
  );
  const totalEurSum = items.reduce(
    (acc, it) => acc + (Number(it.qtd) || 0) * (Number(it.unitPriceEur) || 0),
    0
  );

  // Submissão do Formulário
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validação do Requisitante (campo obrigatório)
    if (!requestor.trim()) {
      setErrorMessage(
        t('modals.errSelectRequestor')
      );
      return;
    }

    // Validação da Ordem de Trabalho (campo obrigatório)
    if (!ordemTrabalho.trim()) {
      setErrorMessage(
        t(
          "modal.workOrderRequired"
        )
      );
      return;
    }

    // Validação do Tipo de Operação / Manutenção (campo obrigatório)
    if (!tipoManutencao.trim()) {
      setErrorMessage(
        t('modals.errSelectMaintType')
      );
      return;
    }

    // Validação de cada item da lista
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!String(it.description || '').trim() && !String(it.partNumber || '').trim()) {
        setErrorMessage(
          `Item #${i + 1}: Por favor informe a Descrição ou o Part Number do material.`
        );
        return;
      }
      if (!it.qtd || Number(it.qtd) <= 0) {
        setErrorMessage(
          `Item #${i + 1} (${it.description || it.partNumber}): A quantidade deve ser superior a zero.`
        );
        return;
      }
    }

    // Verificação de itens com quantidade superior ao saldo em stock
    const overStockItems = items.filter(
      (it) => it.selectedStockCurrentQty !== null && Number(it.qtd) > it.selectedStockCurrentQty
    );

    if (overStockItems.length > 0 && !allowOverStock) {
      const itemNames = overStockItems
        .map(
          (it) =>
            `${it.description || it.partNumber} (Pedido: ${it.qtd}, Saldo: ${it.selectedStockCurrentQty})`
        )
        .join("; ");
      setErrorMessage(
        `Atenção: Materiais com quantidade superior ao saldo em stock: [${itemNames}]. Ative a opção "Autorizar saída com saldo insuficiente" abaixo para prosseguir.`
      );
      return;
    }

    setErrorMessage("");
    setIsSubmitting(true);

    try {
      // Se digitou novo equipamento e ainda não está cadastrado (e não há Master File importado), guarda no catálogo legacy
      if (!matchedEquipamento && (fleetNo || assetNo || plateNo) && !sheetsService.hasImportedEquipamentosMaster()) {
        sheetsService.addEquipamentoRecord({
          "Fleet Nº": fleetNo || assetNo || plateNo,
          "Asset Nº": assetNo,
          "Plate-Nº": plateNo,
          Brand: machineBrand,
          Model: model,
          "Type Discription": typeDiscription || "Equipamento / Máquina",
        });
      }

      // Cria a lista de registos de saída associados ao mesmo equipamento
      const recordsToSubmit: Partial<SaidaRecord>[] = items.map((it) => {
        const qtyNum = Number(it.qtd) || 0;
        const pMzn = Number(it.unitPriceMzn) || 0;
        const pEur = Number(it.unitPriceEur) || 0;
        const combinedObs = [
          generalObservations.trim(),
          String(it.observations || '').trim(),
        ]
          .filter(Boolean)
          .join(" | ");

        const targetWh = (activeWarehouseContext !== 'ALL' ? activeWarehouseContext : null) || (it.matchedStockItem ? determineRecordWarehouse(it.matchedStockItem) : 'PEMBA');
        return {
          warehouse_id: targetWh,
          DATE: formatToDDMMYYYY(date),
          "TYPE OPERATION": ordemTrabalho.trim(),
          "ORDEM DE TRABALHO": ordemTrabalho.trim(),
          "Nº ORDEM DE TRABALHO": ordemTrabalho.trim(),
          "ORDEM TRABALHO": ordemTrabalho.trim(),
          "ORDEM\nTRABALHO": ordemTrabalho.trim(),
          "OT": ordemTrabalho.trim(),
          "TIPO MANUTENCAO": tipoManutencao.trim(),
          "TIPO MANUTENÇAO": tipoManutencao.trim(),
          "TIPO \nMANUTENÇAO": tipoManutencao.trim(),
          "TIPO\nMANUTENÇAO": tipoManutencao.trim(),
          "TIPO\n MANUTENÇÃO": tipoManutencao.trim(),
          "TIPO DE MANUTENÇÃO": tipoManutencao.trim(),
          "TIPO DE MANUTENCAO": tipoManutencao.trim(),
          "TIPO DE MANUTENÇAO": tipoManutencao.trim(),
          "tipoManutencao": tipoManutencao.trim(),
          "tipo_manutencao": tipoManutencao.trim(),
          "TIPO_MANUTENCAO": tipoManutencao.trim(),
          REQUESTOR: requestor.trim(),
          "ASSET Nº": assetNo.trim(),
          "FLEET Nº": fleetNo.trim(),
          "PROJECT C.C": projectCC.trim(),
          "DESCRIPTION / SHORT TEXT": String(it.description || '').trim(),
          BRAND: String(it.brand || '').trim(),
          "N.S / PART NUMBER": String(it.partNumber || '').trim(),
          QTD: qtyNum,
          "UN. M": String(it.unM || '').trim() || "UN",
          "MACHINE BRAND": machineBrand.trim(),
          MODEL: model.trim(),
          "PLATE Nº": plateNo.trim(),
          CATEGORIA: it.categoria,
          LOCATION:
            it.matchedStockItem?.LOCATION ||
            (targetWh === 'AFUNGI'
              ? 'ARMAZÉM AFUNGI'
              : targetWh === 'MAPUTO'
              ? 'ARMAZÉM MAPUTO'
              : 'ARMAZÉM PEMBA'),
          "COMMESSE MOZ": commesseMoz.trim() || findProject(projectCC.trim())?.name || (projectCC.trim() === "8900" ? "MANUTENZ. MEZZI CABO DELGADO" : ""),
          "UNIT PRICE MZN": pMzn,
          "TOTAL PRICE MZN": qtyNum * pMzn,
          "UNIT PRICE EUR": pEur,
          "TOTAL PRICE EUR": qtyNum * pEur,
          OBSERVATIONS: combinedObs,
        };
      });

      console.log("🚀 [ModalSaida] Payload de Saída a enviar para a API/Sheets:", recordsToSubmit);
      const res = await onSubmit(recordsToSubmit);
      console.log("📥 [ModalSaida] Resposta recebida da submissão:", res);
      setIsSubmitting(false);

      if (res.success) {
        onClose();
      } else {
        setErrorMessage(
          res.error || t("modal.errorSaveSaida")
        );
      }
    } catch (err: any) {
      setIsSubmitting(false);
      setErrorMessage(err?.message || t('modals.errUnexpectedExit'));
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-3 bg-black/75 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-7xl bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-2 sm:my-4 flex flex-col max-h-[94vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 bg-gradient-to-r from-orange-600 via-amber-600 to-slate-900 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center shadow-xs">
              <ArrowUpRight className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-bold text-white leading-tight">
                  {t("modal.saidaTitle")}
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10.5px] font-bold">
                  {items.length === 1
                    ? "1 Material"
                    : `${items.length} Materiais em Linha`}
                </span>
              </div>
              <p className="text-[11px] text-orange-100 flex items-center gap-1.5 flex-wrap mt-0.5">
                <span>
                  {t('b5.saidaSheetOnlyNote')}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-orange-100 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Content */}
        <form onSubmit={handleSubmit} className="p-3.5 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {errorMessage && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              <span>{errorMessage}</span>
            </div>
          )}

          {crossReferenceToast && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/60 flex items-start gap-3 animate-in fade-in shadow-md">
              <span className="text-amber-600 dark:text-amber-400 text-lg shrink-0">⚠️</span>
              <div className="space-y-1 text-xs flex-1">
                <span className="font-bold text-amber-900 dark:text-amber-200 block">
                  {crossReferenceToast.message}
                </span>
                <p className="text-amber-800 dark:text-amber-300">
                  {t('modals.availableCrossRefsColon')} <strong className="font-mono">{crossReferenceToast.refs.join(', ')}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCrossReferenceToast(null)}
                className="text-amber-700 hover:text-amber-900 font-bold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
          )}

          {newEquipSuccessMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
              <span>{newEquipSuccessMsg}</span>
            </div>
          )}

          <datalist id="saida-categorias-list">
            {["CONSUMABLES & GENERAL PARTS", "FILTERS", "LUBRICANTS & OILS", "SPARE PARTS", "SAFETY & PPE", "TYRES & TUBES", "TOOLS & HARDWARE"].map((c, i) => (
              <option key={i} value={c} />
            ))}
          </datalist>

          {/* =========================================================================
              BLOCO 1: DESTINO: EQUIPAMENTO / FROTA & METADADOS DA REQUISIÇÃO (COMPACTO)
              ========================================================================= */}
          <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-xl p-3 sm:p-3.5 space-y-2.5">
            <div className="flex items-center justify-between pb-1.5 border-b border-slate-200/80 dark:border-slate-700/60">
              <div className="flex items-center gap-2">
                <Truck className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wide">
                  {t('b5.sec1EquipDestRda')}</h4>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[9.5px] text-orange-700 dark:text-orange-300 font-bold bg-orange-100 dark:bg-orange-950/60 px-2 py-0.5 rounded-full border border-orange-200 dark:border-orange-800">
                  {unifiedEquipamentos.length} {t('shell.equipment')}</span>
                {matchedEquipamento && (
                  <button
                    type="button"
                    onClick={handleClearEquipment}
                    className="text-[9.5px] text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1 cursor-pointer transition"
                    title={t('modals.clearEquipSelection')}
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>{t('common.clear')}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Pesquisa Unificada de Equipamento (Fleet, Asset, Matrícula, Nº Série) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between mb-0.5">
                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-400">
                  {t('modals.smartEquipSearchUpper')}</label>
                {!sheetsService.hasImportedEquipamentosMaster() && (
                  <button
                    type="button"
                    onClick={() => setIsAddingNewEquip(!isAddingNewEquip)}
                    className="text-[9.5px] font-bold text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <PlusCircle className="w-3 h-3" />
                    <span>{isAddingNewEquip ? t('modals.closeReg') : "+ Cadastrar Novo Equipamento"}</span>
                  </button>
                )}
              </div>
              <EquipmentSmartPicker
                value={equipSelectQuery}
                onChange={(val) => setEquipSelectQuery(val)}
                onSelectEquipment={(eq) => {
                  setEquipSelectQuery(eq["Fleet Nº"] !== "RENTAL" ? eq["Fleet Nº"] || eq["Asset Nº"] || "" : eq["Asset Nº"] || eq["Fleet Nº"] || "");
                  applyEquipamentoData(eq);
                }}
                onAutoExactEquipment={(eq) => applyEquipamentoData(eq)}
                onClearExactEquipment={() => {
                  if (!fleetNo && !assetNo && !plateNo) setMatchedEquipamento(null);
                }}
                equipIndex={equipIndex}
                primaryField="ANY"
                showSearchIcon
                placeholder={t('modals.smartEquipSearchPlaceholder')}
                inputClassName="w-full pl-8 pr-7 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
              />
            </div>

            {/* Linha 1: FLEET Nº, ASSET Nº e PLATE Nº com SmartPicker e Busca Exata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center justify-between">
                  <span>FLEET Nº</span>
                  <span className="text-[9px] text-orange-600 dark:text-orange-400 font-normal">
                    {t('modals.exactSearch')}</span>
                </label>
                <EquipmentSmartPicker
                  value={fleetNo}
                  onChange={(val) => {
                    setFleetNo(val);
                    if (!val.trim()) setMatchedEquipamento(null);
                  }}
                  onSelectEquipment={(eq) => {
                    setFleetNo(eq["Fleet Nº"] || "");
                    applyEquipamentoData(eq, "fleet");
                  }}
                  onAutoExactEquipment={(eq) => applyEquipamentoData(eq, "fleet")}
                  onClearExactEquipment={() => setMatchedEquipamento(null)}
                  equipIndex={equipIndex}
                  primaryField="FLEET"
                  placeholder="Ex: FLT-001, CAT-02, COM1"
                  inputClassName="w-full text-[11px] px-2.5 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-semibold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center justify-between">
                  <span>{t('ops.assetNoUpper')}</span>
                  <span className="text-[9px] text-orange-600 dark:text-orange-400 font-normal">
                    {t('modals.exactSearch')}</span>
                </label>
                <EquipmentSmartPicker
                  value={assetNo}
                  onChange={(val) => {
                    setAssetNo(val);
                    if (!val.trim()) setMatchedEquipamento(null);
                  }}
                  onSelectEquipment={(eq) => {
                    setAssetNo(eq["Asset Nº"] || "");
                    applyEquipamentoData(eq, "asset");
                  }}
                  onAutoExactEquipment={(eq) => applyEquipamentoData(eq, "asset")}
                  onClearExactEquipment={() => setMatchedEquipamento(null)}
                  equipIndex={equipIndex}
                  primaryField="ASSET"
                  placeholder="Ex: AST-1001, AST-1040"
                  inputClassName="w-full text-[11px] px-2.5 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center justify-between">
                  <span>{t('modals.plateNoUpper')}</span>
                  <span className="text-[9px] text-orange-600 dark:text-orange-400 font-normal">
                    {t('modals.exactSearch')}</span>
                </label>
                <EquipmentSmartPicker
                  value={plateNo}
                  onChange={(val) => {
                    setPlateNo(val);
                    if (!val.trim()) setMatchedEquipamento(null);
                  }}
                  onSelectEquipment={(eq) => {
                    setPlateNo(eq["Plate-Nº"] || "");
                    applyEquipamentoData(eq, "plate");
                  }}
                  onAutoExactEquipment={(eq) => applyEquipamentoData(eq, "plate")}
                  onClearExactEquipment={() => setMatchedEquipamento(null)}
                  equipIndex={equipIndex}
                  primaryField="PLATE"
                  placeholder="Ex: AAA-101-MC, ABC-123-MC"
                  inputClassName="w-full text-[11px] px-2.5 pr-7 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                />
              </div>
            </div>

            {/* Cartão de Confirmação Exata do Equipamento & Última Saída (sem misturar COM1 com COM10) */}
            {matchedEquipamento ? (
              <ExactEquipmentCard
                equipamento={matchedEquipamento}
                saidas={existingSaidas}
              />
            ) : (fleetNo.trim() || assetNo.trim() || plateNo.trim()) ? (
              (() => {
                const manualLastExit = findLastSaidaForEquipment(existingSaidas, {
                  fleetNo,
                  assetNo,
                  plateNo,
                });
                return (
                  <div className="space-y-1.5">
                    <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-[10.5px] text-amber-800 dark:text-amber-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>
                          {t('modals.noUniqueExactManual')}{' '}
                          <strong>{fleetNo || assetNo || plateNo}</strong>.
                        </span>
                      </div>
                      {!sheetsService.hasImportedEquipamentosMaster() && (
                        <button
                          type="button"
                          onClick={handleQuickSaveNewEquipment}
                          className="px-2.5 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[10px] font-bold shadow-2xs transition cursor-pointer shrink-0"
                        >
                          {t('b5.saveToCatalog')}</button>
                      )}
                    </div>
                    <div className="flex items-center justify-end">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                        <span className="text-orange-600 font-bold">{t('modals.lastExitColon')}</span>
                        <span className="font-mono font-semibold">{manualLastExit.summaryText}</span>
                      </span>
                    </div>
                  </div>
                );
              })()
            ) : null}

            {/* Linha 2: Marca, Modelo e Requisitante */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                  {t('modal.machineBrand')}</label>
                <input
                  type="text"
                  value={machineBrand}
                  onChange={(e) => setMachineBrand(e.target.value)}
                  placeholder="Ex: CATERPILLAR, KOMATSU, TOYOTA"
                  className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                  {t('modal.model')}</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Ex: 320D, D6R, HILUX"
                  className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                    <span>{t('modal.requestor')}</span>
                    <span className="text-red-500 font-extrabold text-[10px]">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickReqArea(
                        activeWarehouseContext && activeWarehouseContext !== "ALL"
                          ? activeWarehouseContext
                          : "PEMBA"
                      );
                      setIsQuickReqOpen(true);
                    }}
                    className="text-[9.5px] font-bold text-orange-600 dark:text-orange-400 hover:underline flex items-center gap-0.5 transition cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                    <span>+ Novo</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    list="saida-requisitantes-datalist"
                    value={requestor}
                    onChange={(e) => {
                      const val = e.target.value;
                      const found = unifiedRequisitantes.find(
                        (r) =>
                          r.nome.toLowerCase() === val.toLowerCase() ||
                          formatRequisitanteWithCargo(r.nome, r.cargo).toLowerCase() === val.toLowerCase()
                      );
                      if (found && !val.includes("(")) {
                        setRequestor(formatRequisitanteWithCargo(found.nome, found.cargo));
                      } else {
                        setRequestor(val);
                      }
                    }}
                    onBlur={() => {
                      if (requestor && !requestor.includes("(")) {
                        const found = unifiedRequisitantes.find(
                          (r) => r.nome.toLowerCase() === requestor.toLowerCase()
                        );
                        if (found) {
                          setRequestor(formatRequisitanteWithCargo(found.nome, found.cargo));
                        }
                      }
                    }}
                    placeholder={t('modals.selectOrTypeRequestor')}
                    className={`w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border ${
                      !requestor.trim()
                        ? "border-amber-400 dark:border-amber-600 focus:ring-amber-500"
                        : "border-slate-300 dark:border-slate-700 focus:ring-orange-500"
                    } rounded-lg outline-none focus:ring-1 text-slate-900 dark:text-white font-medium`}
                  />
                  {!requestor.trim() && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold text-amber-600 dark:text-amber-400 uppercase pointer-events-none">
                      {t('modals.required')}</span>
                  )}
                </div>
                <datalist id="saida-requisitantes-datalist">
                  {unifiedRequisitantes.map((r) => {
                    const formatted = formatRequisitanteWithCargo(r.nome, r.cargo);
                    return <option key={r.id || formatted} value={formatted} />;
                  })}
                </datalist>
              </div>
            </div>

            {/* Linha 3: Data, Projeto CC, Commesse e Ordem de Trabalho */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                  {t('modals.exitDateUpper')}</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                  PROJECT C.C
                </label>
                <input
                  type="text"
                  list="saida-project-cc-list"
                  value={projectCC}
                  onChange={(e) => handleProjectCCChange(e.target.value)}
                  placeholder="Ex: 8900, 7716, 8200"
                  className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-mono font-bold"
                />
                <datalist id="saida-project-cc-list">
                  {RENCO_PROJECTS.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.code} - {p.name}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                  COMMESSE MOZ
                </label>
                <input
                  type="text"
                  list="saida-commesse-moz-list"
                  value={commesseMoz}
                  onChange={(e) => handleCommesseMozChange(e.target.value)}
                  placeholder="Ex: MANUTENZ. MEZZI CABO DELGADO"
                  className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                />
                <datalist id="saida-commesse-moz-list">
                  {RENCO_PROJECTS.map((p) => (
                    <option key={p.code + "-" + p.name} value={p.name}>
                      {p.code} - {p.name}
                    </option>
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5 flex items-center justify-between">
                  <span>{t("modal.workOrder")}</span>
                  <span className="text-red-500 font-extrabold text-[10px]">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    list="saida-work-orders-list"
                    required
                    value={ordemTrabalho}
                    onChange={(e) => setOrdemTrabalho(e.target.value)}
                    placeholder={existingWorkOrders.length > 0 ? t('modals.selectOrTypeWo') : "Ex: OT-2026-001..."}
                    className={`w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border ${
                      !ordemTrabalho.trim()
                        ? "border-amber-400 dark:border-amber-600 focus:ring-amber-500"
                        : "border-slate-300 dark:border-slate-700 focus:ring-orange-500"
                    } rounded-lg outline-none focus:ring-1 text-slate-900 dark:text-white font-mono font-bold tracking-wide`}
                  />
                  <datalist id="saida-work-orders-list">
                    {existingWorkOrders.map((ot) => (
                      <option key={ot} value={ot} />
                    ))}
                  </datalist>
                  {!ordemTrabalho.trim() && (
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold text-amber-600 dark:text-amber-400 uppercase pointer-events-none">
                      {t('modals.required')}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Linha Dinâmica de Escolha Obrigatória de Tipo de Manutenção (exclusivamente o que existe na Folha Saída) */}
            <div className={`py-1 px-2.5 rounded-lg border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 ${
              !tipoManutencao.trim()
                ? "bg-amber-50/60 dark:bg-amber-950/20 border-amber-300 dark:border-amber-700/60"
                : "bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/60"
            }`}>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200 uppercase tracking-tight flex items-center gap-0.5">
                  <span>{t('modals.maintTypeColon')}</span>
                  <span className="text-red-500 font-extrabold text-[10px]">*</span>
                </span>
                {!tipoManutencao.trim() ? (
                  <span className="text-[8.5px] font-bold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.2 rounded uppercase">
                    {t('modals.required')}</span>
                ) : (
                  <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-0.5">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    <span>{tipoManutencao}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap flex-1 sm:justify-end">
                {existingMaintenanceTypes.map((tipo) => {
                  const isSelected = tipoManutencao === tipo;
                  const isPrev = tipo.toLowerCase().includes('prev');
                  const isCorr = tipo.toLowerCase().includes('corr');
                  const isOp = tipo.toLowerCase().includes('oper') || tipo.toLowerCase().includes('má') || tipo.toLowerCase().includes('ma ');
                  return (
                    <button
                      key={tipo}
                      type="button"
                      onClick={() => setTipoManutencao(tipo)}
                      className={`py-1 px-2.5 rounded-md text-[10px] font-bold border transition cursor-pointer select-none flex items-center justify-center gap-1.5 ${
                        isSelected
                          ? isPrev
                            ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs font-extrabold"
                            : isCorr
                            ? "bg-amber-600 text-white border-amber-600 shadow-2xs font-extrabold"
                            : "bg-rose-600 text-white border-rose-600 shadow-2xs font-extrabold"
                          : "bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-orange-400 hover:bg-orange-50/40"
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isSelected
                          ? "bg-white"
                          : isPrev
                          ? "bg-emerald-500"
                          : isCorr
                          ? "bg-amber-500"
                          : isOp
                          ? "bg-rose-500"
                          : "bg-blue-500"
                      }`} />
                      <span>{tipo}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Banner de Confirmação Automática do Projeto e Commesse MOZ */}
            {findProject(projectCC || commesseMoz) && (
              <div className="p-2 bg-blue-50/90 dark:bg-blue-950/40 rounded-lg border border-blue-200 dark:border-blue-900/60 flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] text-blue-950 dark:text-blue-200">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs">🏢</span>
                  <div>
                    <span className="font-bold">{t('modals.recognizedCommesseColon')}</span>{" "}
                    <strong className="font-mono bg-blue-200/70 dark:bg-blue-900/80 px-1 py-0.5 rounded text-blue-900 dark:text-blue-200 text-[10px]">
                      {findProject(projectCC || commesseMoz)?.code}
                    </strong>{" "}
                    — <span>{findProject(projectCC || commesseMoz)?.name}</span>
                  </div>
                </div>
                <span className="text-[9px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950/80 border border-emerald-300 dark:border-emerald-800 px-1.5 py-0.5 rounded-full uppercase">
                  {t('modals.autoFilledCheck')}</span>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-0.5">
                {t('modals.generalReqNotesUpper')}</label>
              <input
                type="text"
                value={generalObservations}
                onChange={(e) => setGeneralObservations(e.target.value)}
                placeholder={t('b5.phPrevMaint500h')}
                className="w-full text-[11px] px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-1 focus:ring-orange-500 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {/* =========================================================================
              BLOCO 2: LISTA DE MATERIAIS A RETIRAR (LAYOUT TABULAR EM LINHA ÚNICA)
              ========================================================================= */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between flex-wrap gap-2 pb-0.5">
              <div className="flex items-center gap-1.5">
                <div className="w-5 h-5 rounded-md bg-orange-500/15 text-orange-600 dark:text-orange-400 flex items-center justify-center font-bold">
                  <Boxes className="w-3 h-3" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wide flex items-center gap-1.5">
                    <span>2. Materiais a Retirar ({items.length})</span>
                    <span className="text-[9.5px] font-normal text-slate-500 dark:text-slate-400 lowercase">
                      {t('modals.allInfoSingleLine')}</span>
                  </h4>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAddItem}
                  className="flex items-center gap-1 px-2.5 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded-md text-[10.5px] font-bold shadow-2xs transition cursor-pointer"
                  title={t('modals.addMaterialLineTooltip')}
                >
                  <Plus className="w-3 h-3" />
                  <span>{t('ops.addRow')}</span>
                </button>
              </div>
            </div>

            {/* Tabela Tabular em Linha Única com Letras Reduzidas */}
            <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-2xs bg-white dark:bg-slate-900">
              <div className="overflow-x-auto max-h-[46vh]">
                <table className="w-full text-left border-collapse text-[10.5px] min-w-[1440px]">
                  <thead>
                    <tr className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700 sticky top-0 z-10 text-[9px] font-bold uppercase tracking-wider">
                      <th className="p-1.5 text-center w-7">#</th>
                      <th className="p-1.5 min-w-[240px]">{t('saidas.materialDescription')}</th>
                      <th className="p-1.5 min-w-[135px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                        Part Number (P/N)
                      </th>
                      <th className="p-1.5 min-w-[110px] bg-slate-200/70 dark:bg-slate-750 text-slate-900 dark:text-white">
                        {t('ops.brandParen')}</th>
                      <th className="p-1.5 min-w-[120px]">{t('table.category')}</th>
                      <th className="p-1.5 text-center w-20">{t('modals.stockBalance')}</th>
                      <th className="p-1.5 text-center w-24 bg-orange-50/80 dark:bg-orange-950/30 text-orange-900 dark:text-orange-200">
                        {t('modals.qtyToExit')}</th>
                      <th className="p-1.5 text-right min-w-[95px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                        {t('table.unitPriceMzn')}</th>
                      <th className="p-1.5 text-right min-w-[100px] bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200">
                        {t('table.totalPriceMzn')}</th>
                      <th className="p-1.5 text-right min-w-[85px] bg-blue-50/50 dark:bg-blue-950/20 text-blue-900 dark:text-blue-200">
                        {t('ops.unitPriceEurShort')}</th>
                      <th className="p-1.5 text-right min-w-[90px] bg-blue-50/50 dark:bg-blue-950/20 text-blue-900 dark:text-blue-200">
                        {t('table.totalPriceEur')}</th>
                      <th className="p-1.5 min-w-[140px]">{t('modals.notesObs')}</th>
                      <th className="p-1.5 text-center w-14">{t('table.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {items.map((item, idx) => {
                      const lineTotalMzn = (Number(item.qtd) || 0) * (Number(item.unitPriceMzn) || 0);
                      const lineTotalEur = (Number(item.qtd) || 0) * (Number(item.unitPriceEur) || 0);
                      const isOverStock =
                        item.selectedStockCurrentQty !== null &&
                        Number(item.qtd) > item.selectedStockCurrentQty;

                      return (
                        <tr
                          key={item.id}
                          className={`transition ${
                            isOverStock
                              ? 'bg-rose-50/40 dark:bg-rose-950/20 hover:bg-rose-50/60'
                              : 'hover:bg-orange-50/25 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          {/* 1. Indicador */}
                          <td className="p-1 text-center">
                            <span className="w-4 h-4 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 font-black flex items-center justify-center text-[9px] mx-auto">
                              {idx + 1}
                            </span>
                          </td>

                          {/* 2. Descrição do Material */}
                          <td className="p-1">
                            <StockSmartPicker
                              value={item.description}
                              onChange={(val) => {
                                setActiveStockRowId(item.id);
                                updateItemField(item.id, 'description', val);
                              }}
                              onSelectStock={(stk) => applyExactStockToRow(item.id, stk, 'pick_desc')}
                              onAutoExactStock={(stk) => applyExactStockToRow(item.id, stk, 'auto_desc')}
                              onClearExactStock={() => clearMatchedStockForRow(item.id)}
                              stockIndex={stockIndex}
                              displayMode="DESCRIPTION"
                              placeholder={t('modals.materialDescDots')}
                              inputClassName="w-full font-semibold text-slate-900 dark:text-white bg-transparent border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-orange-500 focus:bg-white dark:focus:bg-slate-800 rounded px-1.5 pr-6 py-0.5 outline-none text-[10.5px]"
                            />
                          </td>

                          {/* 3. Part Number (P/N) */}
                          <td className="p-1 bg-slate-50/70 dark:bg-slate-800/40">
                            <StockSmartPicker
                              value={item.partNumber}
                              onChange={(val) => {
                                setActiveStockRowId(item.id);
                                updateItemField(item.id, 'partNumber', val);
                              }}
                              onSelectStock={(stk) => applyExactStockToRow(item.id, stk, 'pick_pn')}
                              onAutoExactStock={(stk) => applyExactStockToRow(item.id, stk, 'auto_pn')}
                              onClearExactStock={() => clearMatchedStockForRow(item.id)}
                              stockIndex={stockIndex}
                              displayMode="PN"
                              matchDescriptionExact={false}
                              placeholder={t('b4a.partNumber')}
                              inputClassName="w-full font-mono font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 pr-6 py-0.5 outline-none text-[10px] focus:border-orange-500"
                            />
                          </td>

                          {/* 4. Marca (Brand) */}
                          <td className="p-1 bg-slate-50/70 dark:bg-slate-800/40">
                            <input
                              type="text"
                              value={item.brand}
                              onChange={(e) => updateItemField(item.id, 'brand', e.target.value)}
                              placeholder={t('modals.brandExampleCat')}
                              className="w-full font-semibold text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[10px] focus:border-orange-500"
                            />
                          </td>

                          {/* 5. Categoria */}
                          <td className="p-1">
                            <input
                              type="text"
                              list="saida-categorias-list"
                              value={item.categoria}
                              onChange={(e) => updateItemField(item.id, 'categoria', e.target.value)}
                              placeholder={t('modals.categoryDots')}
                              className="w-full text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1.5 py-0.5 outline-none text-[9.5px] focus:border-orange-500 font-medium"
                            />
                          </td>

                          {/* 6. Saldo Stock */}
                          <td className="p-1 text-center font-mono">
                            {item.matchedStockItem ? (
                              <span
                                className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                  Number(item.matchedStockItem.STOCK) > 0
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300'
                                }`}
                                title={`Localização: ${item.matchedStockItem.LOCATION || 'Armazém'}`}
                              >
                                {item.matchedStockItem.STOCK} {item.unM || item.matchedStockItem['UN. M'] || 'UN'}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[9.5px]">
                                {item.selectedStockCurrentQty !== null ? `${item.selectedStockCurrentQty} ${item.unM || 'UN'}` : '--'}
                              </span>
                            )}
                          </td>

                          {/* 7. Qtd a Sair (com Stepper) */}
                          <td className="p-1 text-center bg-orange-50/40 dark:bg-orange-950/20">
                            <div className="flex items-center justify-center gap-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateItemField(item.id, 'qtd', Math.max(1, (Number(item.qtd) || 1) - 1))
                                }
                                className="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                value={item.qtd}
                                onChange={(e) =>
                                  updateItemField(
                                    item.id,
                                    'qtd',
                                    e.target.value ? Number(e.target.value) : ''
                                  )
                                }
                                className="w-10 text-center font-mono font-black text-orange-700 dark:text-orange-300 bg-white dark:bg-slate-900 border border-orange-400 dark:border-orange-600 rounded py-0.5 outline-none text-[10px]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateItemField(item.id, 'qtd', (Number(item.qtd) || 0) + 1)
                                }
                                className="w-3.5 h-3.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold flex items-center justify-center text-[9px] hover:bg-slate-300 cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </td>

                          {/* 8. Preço Unitário MZN */}
                          <td className="p-1 bg-amber-50/40 dark:bg-amber-950/15">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={item.unitPriceMzn !== '' ? item.unitPriceMzn : ''}
                              onChange={(e) => {
                                const val = e.target.value ? Number(e.target.value) : '';
                                updateItemField(item.id, 'unitPriceMzn', val);
                                if (typeof val === 'number' && val > 0) {
                                  updateItemField(item.id, 'unitPriceEur', Number((val / 73.26).toFixed(2)));
                                } else {
                                  updateItemField(item.id, 'unitPriceEur', '');
                                }
                              }}
                              placeholder="0.00"
                              className="w-full text-right font-mono font-bold text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded px-1 py-0.5 outline-none text-[10px] focus:border-amber-500"
                            />
                          </td>

                          {/* 9. Total MZN */}
                          <td className="p-1 text-right font-mono font-bold text-amber-900 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/25 text-[10px]">
                            {lineTotalMzn > 0
                              ? lineTotalMzn.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })
                              : '--'}
                          </td>

                          {/* 10. Preço Unitário EUR */}
                          <td className="p-1 bg-blue-50/30 dark:bg-blue-950/10">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={item.unitPriceEur !== '' ? item.unitPriceEur : ''}
                              onChange={(e) => {
                                const val = e.target.value ? Number(e.target.value) : '';
                                updateItemField(item.id, 'unitPriceEur', val);
                                if (typeof val === 'number' && val > 0) {
                                  updateItemField(item.id, 'unitPriceMzn', Number((val * 73.26).toFixed(2)));
                                } else {
                                  updateItemField(item.id, 'unitPriceMzn', '');
                                }
                              }}
                              placeholder="0.00"
                              className="w-full text-right font-mono font-semibold text-blue-950 dark:text-blue-200 bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 rounded px-1 py-0.5 outline-none text-[9.5px] focus:border-blue-500"
                            />
                          </td>

                          {/* 11. Total EUR */}
                          <td className="p-1 text-right font-mono text-blue-900 dark:text-blue-300 bg-blue-50/40 dark:bg-blue-950/20 text-[9.5px]">
                            {lineTotalEur > 0
                              ? `${lineTotalEur.toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })} €`
                              : '--'}
                          </td>

                          {/* 12. Observações */}
                          <td className="p-1">
                            <input
                              type="text"
                              value={item.observations}
                              onChange={(e) => updateItemField(item.id, 'observations', e.target.value)}
                              placeholder="Ex: Troca preventiva..."
                              className="w-full text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 outline-none text-[9.5px] focus:border-orange-500"
                            />
                          </td>

                          {/* 13. Ações */}
                          <td className="p-1 text-center">
                            <div className="flex items-center justify-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => handleDuplicateItem(item)}
                                className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition cursor-pointer"
                                title={t('ops.duplicateRow')}
                              >
                                <Copy className="w-2.5 h-2.5" />
                              </button>
                              {items.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="p-0.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition cursor-pointer"
                                  title={t('ops.removeRow')}
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Cartão de Confirmação Exata do Artigo Ativo (Mostra armazém, marca, local e outros armazéns; EUR só p/ ADMIN/MANAGER) */}
            {(() => {
              const activeRow =
                items.find((it) => it.id === activeStockRowId && it.matchedStockItem) ||
                items.find((it) => it.matchedStockItem);
              if (!activeRow?.matchedStockItem) return null;
              return (
                <ExactStockCard
                  item={activeRow.matchedStockItem}
                  stockIndex={stockIndex}
                  userRole={userRole}
                />
              );
            })()}

            {/* Aviso e autorização em caso de saldo insuficiente */}
            {items.some((it) => it.selectedStockCurrentQty !== null && Number(it.qtd) > it.selectedStockCurrentQty) && (
              <div className="p-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl text-xs space-y-1 animate-in fade-in">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-bold text-[11px]">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{t('modals.insufficientStockWarning')}</span>
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-amber-900 dark:text-amber-100 font-bold text-[11px]">
                  <input
                    type="checkbox"
                    checked={allowOverStock}
                    onChange={(e) => setAllowOverStock(e.target.checked)}
                    className="w-3.5 h-3.5 text-orange-600 rounded border-amber-400 focus:ring-orange-500 cursor-pointer"
                  />
                  <span>{t('modals.authorizeNegativeExit')}</span>
                </label>
              </div>
            )}
          </div>

          {/* Modal Actions Footer */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 flex-wrap">
              <span className="font-bold text-slate-900 dark:text-white">
                📦 {totalItemsCount} {totalItemsCount === 1 ? "linha" : "linhas"} ({totalQtySum} {t('modals.pcsClose')}</span>
              <span>•</span>
              <span className="text-amber-800 dark:text-amber-300 font-bold">
                Total MZN: {totalMznSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MT
              </span>
              <span>•</span>
              <span className="text-blue-700 dark:text-blue-300 font-bold text-[11px]">
                ≈ {totalEurSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
              </span>
            </div>

            <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 dark:text-slate-300 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer"
              >
                {t("common.cancel")}
              </button>

              <button
                id="submit-modal-saida-btn"
                type="submit"
                disabled={isSubmitting}
                className="flex items-center justify-center gap-2 px-5 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-md shadow-orange-600/25 transition disabled:opacity-60 cursor-pointer w-full sm:w-auto"
              >
                {isSubmitting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('modals.recordingPrefix')} {totalItemsCount} {t('modals.exitsOptDots')}</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {totalItemsCount === 1
                        ? t('modals.saveMaterialExit')
                        : `Gravar Saída (${totalItemsCount} Itens)`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Modal Rápido de Registar Novo Requisitante */}
        {isQuickReqOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white dark:bg-[#101b30] border border-slate-200 dark:border-[#233758] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
              <div className="p-4 bg-orange-600 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5" />
                  <h4 className="text-sm font-bold">{t('modals.registerNewRequestor')}</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setIsQuickReqOpen(false)}
                  className="p-1 text-white/80 hover:text-white rounded-lg hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveQuickRequisitante} className="p-4 sm:p-5 space-y-3">
                {quickReqSuccessMsg && (
                  <div className="p-2.5 bg-emerald-50 text-emerald-800 rounded-xl text-xs font-bold border border-emerald-200 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>{quickReqSuccessMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('modals.fullNameUpperReq')}</label>
                  <input
                    type="text"
                    value={quickReqNome}
                    onChange={(e) => setQuickReqNome(e.target.value)}
                    placeholder="Ex: Percélio Raiva, Carlos Macuácua"
                    required
                    autoFocus
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('modals.officialRoleUpperReq')}</label>
                  <input
                    type="text"
                    value={quickReqCargo}
                    onChange={(e) => setQuickReqCargo(e.target.value)}
                    placeholder={t('b4b.exReqRoles')}
                    required
                    className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                  />
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {["Mecânico Chefe", "Operador de Escavadora", "Eletricista Auto", "Storekeeper", "Encarregado"].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setQuickReqCargo(s)}
                        className="px-2 py-0.5 text-[10px] rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-orange-100 dark:hover:bg-orange-950/60 hover:text-orange-700 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                      >
                        + {s}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {t('modals.regAreaUpperReq')}</label>
                    <select
                      value={quickReqArea}
                      onChange={(e) => setQuickReqArea(e.target.value)}
                      className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-semibold"
                    >
                      {REQUISITANTE_AREA_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {t('modals.deptSectorUpper')}</label>
                    <input
                      type="text"
                      value={quickReqDepartamento}
                      onChange={(e) => setQuickReqDepartamento(e.target.value)}
                      placeholder={t('b5.phHeavyMaint')}
                      className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 text-slate-900 dark:text-white font-medium"
                    />
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-orange-50/80 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 text-[11px]">
                  <span className="font-bold text-orange-700 dark:text-orange-300 block">{t('modals.autoGenFormatColon')}</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {quickReqNome || quickReqCargo ? formatRequisitanteWithCargo(quickReqNome || "Nome", quickReqCargo || "Cargo") : t('modals.nameRolePlaceholder')}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsQuickReqOpen(false)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition"
                  >
                    {t('common.cancel')}</button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl shadow-xs transition flex items-center gap-1.5"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{t('modals.saveAndSelect')}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
