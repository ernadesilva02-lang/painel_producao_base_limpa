import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  X,
  Printer,
  Package,
  Layers,
  CheckCircle2,
  Trash2,
  Scale,
  Plus,
  ArrowRight,
  Eye,
  AlertTriangle,
  RotateCcw,
  Tag,
  Search,
  Maximize2,
  Minimize2,
  ChevronDown,
  Check,
  Flame,
  Scissors,
  BarChart2,
  Activity,
  Filter,
  FileDown,
  Barcode,
  QrCode,
} from "lucide-react";
import {
  Order,
  Machine,
  PaleteRomaneio,
  ItemPaleteRomaneio,
  StatusPalete,
  Production,
  Totals,
  SECTORS,
  Sector,
  BobinaSemiAcabada,
  ItemBobinaMaeConsumida,
  DetalhePerdasAparas,
} from "../types/forpack";
import {
  isOrderInProduction,
  getOrderSectorBreakdown,
  number,
  group,
  findOrderForPalete,
  isMachineMatch,
  getFullSectorDestinoName,
} from "../utils/formatters";
import {
  saveBobinaWIP,
  deleteBobinaWIP,
  loadBobinasWIP,
  consumirBobinaWip,
} from "../services/supabaseApi";
import {
  EtiquetaZebraModal,
  printEtiquetasZebra,
  emitirEtiquetasZebra,
  inferEtiquetaZebraData,
  EtiquetaBobinaItem,
} from "./EtiquetaBobinaZebra";
import { getActiveTenantBranding, getTenantStorageKey } from "../services/tenantService";
import { getEffectiveOrderDimensions } from "../services/opTechnicalSheetService";
import { isFinalSectorPalete, registrarEntradaPaleteAcabado } from "../services/finishedGoodsService";

// Metadados visuais por setor fabril
const SECTOR_CONFIG: Record<
  Sector,
  {
    label: string;
    short: string;
    icon: React.ComponentType<{ className?: string }>;
    bg: string;
    border: string;
    text: string;
    badge: string;
    iconColor: string;
  }
> = {
  EXTRUSÃO: {
    label: "Extrusão",
    short: "EXT",
    icon: Flame,
    bg: "bg-amber-50",
    border: "border-amber-200",
    text: "text-amber-800",
    badge: "bg-amber-100 text-amber-800 border-amber-300",
    iconColor: "text-amber-600",
  },
  IMPRESSÃO: {
    label: "Impressão",
    short: "IMP",
    icon: Printer,
    bg: "bg-purple-50",
    border: "border-purple-200",
    text: "text-purple-800",
    badge: "bg-purple-100 text-purple-800 border-purple-300",
    iconColor: "text-purple-600",
  },
  LAMINAÇÃO: {
    label: "Laminação",
    short: "LAM",
    icon: Layers,
    bg: "bg-sky-50",
    border: "border-sky-200",
    text: "text-sky-800",
    badge: "bg-sky-100 text-sky-800 border-sky-300",
    iconColor: "text-sky-600",
  },
  REBOBINADEIRA: {
    label: "Rebobinadeira",
    short: "REB",
    icon: RotateCcw,
    bg: "bg-emerald-50",
    border: "border-emerald-200",
    text: "text-emerald-800",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-300",
    iconColor: "text-emerald-600",
  },
  CORTE: {
    label: "Corte / Solda",
    short: "CORTE",
    icon: Scissors,
    bg: "bg-rose-50",
    border: "border-rose-200",
    text: "text-rose-800",
    badge: "bg-rose-100 text-rose-800 border-rose-300",
    iconColor: "text-rose-600",
  },
};

interface PaleteRomaneioModalProps {
  isOpen: boolean;
  onClose: () => void;
  machine: Machine | null;
  activeOrder: Order | null;
  orders: Order[];
  operators: string[];
  initialPalete?: PaleteRomaneio | null;
  onSavePalete: (palete: PaleteRomaneio, silent?: boolean) => Promise<void>;
  onClosePaleteAndRegister: (
    palete: PaleteRomaneio,
    order: Order,
    machine: Machine
  ) => Promise<void>;
  onDeletePalete?: (paleteId: string) => Promise<void>;
  records?: Production[];
  machines?: Machine[];
  totals?: Map<string, Totals>;
}

// Extrai medidas/tamanho inicial priorizando a largura da bobina final na ficha de Extrusão (fallback para descrição da OP)
export function extractMedidasFromOrder(order?: Order | null): string {
  if (!order) return "";
  const extLarg = order.fichaSetores?.extrusao?.larguraBobinaFinalMm;
  if (extLarg && Number(extLarg) > 0) {
    const dims = getEffectiveOrderDimensions(order, "EXTRUSÃO");
    if (dims.medidaEtiqueta) return dims.medidaEtiqueta;
  }
  const desc = order.descricaoItem || "";
  const match = desc.match(/(\d+(?:[.,]\d+)?\s*[xX*]\s*\d+(?:[.,]\d+)?)/);
  if (match) {
    return match[1].replace(/\s+/g, "").toUpperCase();
  }
  return "";
}

// Verifica se uma bobina WIP pertence à OP/Pedido selecionado de forma robusta e precisa
export function isBobinaMatchOrder(
  b: BobinaSemiAcabada,
  order?: Order | null,
  numeroPalete?: string | null
): boolean {
  if (!b || !order) return false;

  const clean = (val?: string | null) =>
    String(val || "")
      .replace(/^(OP|PED)\s*#?/i, "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .trim()
      .toLowerCase();

  const bOp = clean(b.op_id);
  const bNum = String(b.numero_bobina || "").toUpperCase();

  // 1. Identificadores diretos da ordem (id, numeroOp, numeroPedido)
  const oId = clean(order.id);
  const oOp = clean(order.numeroOp);
  const oPed = clean(order.numeroPedido);

  // Match exato ou substring direto por ID da OP / Pedido
  if (bOp && ((oId && bOp === oId) || (oOp && bOp === oOp) || (oPed && bOp === oPed))) return true;
  if (oId && bOp && (bOp.includes(oId) || oId.includes(bOp))) return true;
  if (oOp && bOp && (bOp.includes(oOp) || oOp.includes(bOp))) return true;
  if (oPed && bOp && (bOp.includes(oPed) || oPed.includes(bOp))) return true;

  // 2. Extrair números da OP com 3 ou mais dígitos (ex: "9820", "9420", "9819", "9296")
  // Evita falsos positivos com sequenciais de 2 dígitos como '14' ou '01'
  const extractOpNumbers = (str?: string | null): string[] => {
    if (!str) return [];
    const matches = String(str).match(/\d{3,}/g);
    return matches || [];
  };

  const opNumbers = [
    ...extractOpNumbers(order.numeroOp),
    ...extractOpNumbers(order.numeroPedido),
  ];

  for (const num of opNumbers) {
    if (bNum.includes(num)) return true;
    if (bOp.includes(num)) return true;
  }

  // 3. Match por código da OP no prefixo da bobina (ex: PAL-9820- ou PAL-OP-51-)
  if (order.numeroOp && order.numeroOp.trim().length >= 2) {
    const rawOp = order.numeroOp.trim().toUpperCase();
    if (bNum.includes(`PAL-${rawOp}-`) || bNum.includes(`-${rawOp}-`)) return true;
  }
  if (order.numeroPedido && order.numeroPedido.trim().length >= 2) {
    const rawPed = order.numeroPedido.trim().toUpperCase();
    if (bNum.includes(`PAL-${rawPed}-`) || bNum.includes(`-${rawPed}-`)) return true;
  }

  return false;
}

// Verifica se o setor de destino da bobina é compatível com o setor da máquina selecionada
export function doesBobinaMatchSector(
  bobinaDestino?: string | null,
  machineSector?: string | null
): boolean {
  const s = String(machineSector || "").toUpperCase().trim();
  const d = String(bobinaDestino || "").toUpperCase().trim();
  if (!s) return true;
  if (s.includes("REBOBIN")) {
    return d.includes("REBOBIN") || d.includes("REBOB");
  }
  if (s.includes("IMPRESS")) {
    return d.includes("IMPRESS");
  }
  if (s.includes("LAMIN")) {
    return d.includes("LAMIN");
  }
  if (s.includes("CORTE") || s.includes("SOLDA")) {
    return d.includes("CORTE") || d.includes("SOLDA");
  }
  return d === s;
}

export function PaleteRomaneioModal({
  isOpen,
  onClose,
  machine,
  activeOrder,
  orders,
  operators,
  initialPalete,
  onSavePalete,
  onClosePaleteAndRegister,
  onDeletePalete,
  records = [],
  machines = [],
  totals,
}: PaleteRomaneioModalProps) {
  // Pallet identification state
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(() => {
    if (initialPalete) {
      return findOrderForPalete(orders, initialPalete);
    }
    return activeOrder || null;
  });
  // Helper para resolver a máquina com precisão para nunca ficar indefinida
  const resolveMachine = (
    propMach?: Machine | null,
    palete?: PaleteRomaneio | null,
    order?: Order | null,
    allMachines?: Machine[]
  ): Machine => {
    if (propMach && propMach.id) return propMach;

    const list = allMachines && allMachines.length > 0 ? allMachines : [];

    if (palete) {
      const match = list.find((m) =>
        isMachineMatch(palete.maquinaId || palete.maquinaNome, m)
      );
      if (match) return match;
    }

    if (order?.maquinaId) {
      const match = list.find((m) => isMachineMatch(order.maquinaId, m));
      if (match) return match;
    }

    const rebMach = list.find(
      (m) => (m.setor || "").toUpperCase().includes("REBOBIN")
    );
    if (rebMach) return rebMach;

    if (list.length > 0) return list[0];

    const fallbackName = palete?.maquinaNome || palete?.maquinaId || "REBOBINADEIRA";
    return {
      id: palete?.maquinaId || "REBOBINADEIRA",
      name: fallbackName,
      setor: "REBOBINADEIRA",
    };
  };

  const [selectedMachine, setSelectedMachine] = useState<Machine>(() =>
    resolveMachine(machine, initialPalete, activeOrder, machines)
  );

  const currentSectorUpper = (selectedMachine?.setor || initialPalete?.setor || machine?.setor || "").toUpperCase();
  const isExtrusao = Boolean(currentSectorUpper.includes("EXTRUS"));
  const isImpressao = Boolean(currentSectorUpper.includes("IMPRESS"));
  const isLaminacao = Boolean(currentSectorUpper.includes("LAMIN"));
  const isLoteSetor = isExtrusao || isImpressao || isLaminacao;
  const isCorteSolda = Boolean(currentSectorUpper.includes("CORTE") || currentSectorUpper.includes("SOLDA"));
  const [showAllMachineSectors, setShowAllMachineSectors] = useState(false);

  const normalizeMachineSectorKey = (s?: string): string => {
    const up = String(s || "").toUpperCase();
    if (up.includes("EXTRUS")) return "EXTRUSÃO";
    if (up.includes("IMPRESS")) return "IMPRESSÃO";
    if (up.includes("LAMIN")) return "LAMINAÇÃO";
    if (up.includes("REBOBIN")) return "REBOBINADEIRA";
    if (up.includes("CORTE") || up.includes("SOLDA")) return "CORTE";
    return up.trim() || "OUTROS";
  };

  const activeMachineSectorKey = normalizeMachineSectorKey(selectedMachine?.setor || machine?.setor);
  const sectorLabelMap: Record<string, string> = {
    EXTRUSÃO: "Extrusão",
    IMPRESSÃO: "Impressão",
    LAMINAÇÃO: "Laminação",
    REBOBINADEIRA: "Rebobinadeira",
    CORTE: "Corte / Solda",
  };
  const activeMachineSectorLabel = sectorLabelMap[activeMachineSectorKey] || activeMachineSectorKey;

  const sectorFilteredMachines = useMemo(() => {
    const list = machines.filter(
      (m) => normalizeMachineSectorKey(m.setor) === activeMachineSectorKey
    );
    if (selectedMachine?.id && !list.some((m) => m.id === selectedMachine.id)) {
      return [selectedMachine, ...list];
    }
    return list;
  }, [machines, activeMachineSectorKey, selectedMachine]);

  const machinesGroupedBySector = useMemo(() => {
    const orderKeys = ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA", "CORTE"];
    const sortedKeys = [
      activeMachineSectorKey,
      ...orderKeys.filter((k) => k !== activeMachineSectorKey),
    ];
    const groups = new Map<string, Machine[]>();
    for (const m of machines) {
      const k = normalizeMachineSectorKey(m.setor);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(m);
    }
    const result: Array<{ sectorKey: string; label: string; items: Machine[] }> = [];
    for (const k of sortedKeys) {
      const items = groups.get(k);
      if (items && items.length > 0) {
        result.push({
          sectorKey: k,
          label: sectorLabelMap[k] || k,
          items,
        });
        groups.delete(k);
      }
    }
    for (const [k, items] of groups.entries()) {
      if (items.length > 0) {
        result.push({ sectorKey: k, label: sectorLabelMap[k] || k, items });
      }
    }
    return result;
  }, [machines, activeMachineSectorKey]);

  const [setorDestino, setSetorDestino] = useState<string>(() => {
    if (initialPalete?.setorDestino) return getFullSectorDestinoName(initialPalete.setorDestino);
    const s = (selectedMachine?.setor || machine?.setor || "").toUpperCase();
    if (s.includes("EXTRUS")) return "IMPRESSÃO";
    return "";
  });

  const [numeroPalete, setNumeroPalete] = useState("");
  const [dataPalete, setDataPalete] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" })
  );
  const [turno, setTurno] = useState("1º Turno (06h - 14h)");
  const [operador, setOperador] = useState(operators[0] || "");
  const [auxiliar, setAuxiliar] = useState("");
  // Tamanho/Medidas da bobina digitado pelo operador na Extrusão (enviado para o campo 'medidas' das etiquetas Zebra)
  const [medidasBobina, setMedidasBobina] = useState<string>(() => {
    if (initialPalete?.medidas) return initialPalete.medidas;
    return extractMedidasFromOrder(activeOrder);
  });
  const [taraPadrao, setTaraPadrao] = useState(() => (isCorteSolda ? 0 : 1.6)); // Em corte/solda não há tubete
  const [status, setStatus] = useState<StatusPalete>("ABERTO");
  const [observacoes, setObservacoes] = useState("");

  // Items list
  const [itens, setItens] = useState<ItemPaleteRomaneio[]>([]);

  // Derived calculations
  const totalVolumes = itens.length;
  const pesoBrutoTotal = useMemo(
    () => itens.reduce((sum, item) => sum + (Number(item.pesoBruto) || 0), 0),
    [itens]
  );
  const taraTotal = useMemo(
    () => itens.reduce((sum, item) => sum + (Number(item.tara) || 0), 0),
    [itens]
  );
  const pesoLiquidoTotal = useMemo(
    () => itens.reduce((sum, item) => sum + (Number(item.pesoLiquido) || 0), 0),
    [itens]
  );
  const totalUnidades = useMemo(
    () => itens.reduce((sum, item) => sum + (Number(item.quantidadeUnidades) || 0), 0),
    [itens]
  );

  // Fast weighing & units input station
  const [inputBruto, setInputBruto] = useState("");
  const [inputUnidades, setInputUnidades] = useState(""); // Quantidade em unidades (Corte/Solda)
  const inputUnidadesRef = useRef<HTMLInputElement>(null);
  const [inputTaraCustom, setInputTaraCustom] = useState("");
  const [useCustomTara, setUseCustomTara] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successToast, setSuccessToast] = useState("");
  const [viewMode, setViewMode] = useState<"lista" | "romaneio-grid">("romaneio-grid");

  // Zebra thermal label state
  const [zebraModalOpen, setZebraModalOpen] = useState(false);
  const [selectedBobinaForLabel, setSelectedBobinaForLabel] = useState<EtiquetaBobinaItem | null>(null);
  const [autoPrintZebra, setAutoPrintZebra] = useState<boolean>(() => {
    try {
      return localStorage.getItem(getTenantStorageKey("forpack_auto_print_zebra")) === "true";
    } catch {
      return false;
    }
  });

  const toggleAutoPrintZebra = (val: boolean) => {
    setAutoPrintZebra(val);
    try {
      localStorage.setItem(getTenantStorageKey("forpack_auto_print_zebra"), String(val));
    } catch {}
  };

  const inputBrutoRef = useRef<HTMLInputElement>(null);

  // Identificador único estável do palete (para persistência e auto-salvamento imediato)
  const [paleteId, setPaleteId] = useState<string>(
    () => initialPalete?.id || `palete-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const initializedKeyRef = useRef<string | null>(null);
  const [autoSaving, setAutoSaving] = useState(false);
  const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);
  const isSavingRef = useRef(false);
  const pendingSaveRef = useRef<PaleteRomaneio | null>(null);

  // Full screen mode state (defaults to true as requested for operational ease)
  const [isFullScreen, setIsFullScreen] = useState(true);

  // Searchable Pedido / OP state & refs
  const [opSearchQuery, setOpSearchQuery] = useState("");
  const [isOpSearchOpen, setIsOpSearchOpen] = useState(false);
  const opSearchRef = useRef<HTMLDivElement>(null);
  const opSearchInputRef = useRef<HTMLInputElement>(null);

  // Close OP search dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (opSearchRef.current && !opSearchRef.current.contains(event.target as Node)) {
        setIsOpSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Filtro estrito: pesquisa instantânea traz apenas pedidos/OPs em status EM PRODUÇÃO
  const [onlyEmProducao, setOnlyEmProducao] = useState(true);

  // Filter orders in real time based on user input (search OP, Pedido, Cliente, Produto, Material)
  // Restrito aos pedidos em status EM PRODUÇÃO por padrão conforme solicitado
  const filteredOrders = useMemo(() => {
    if (!orders || orders.length === 0) return [];

    let list = orders;
    if (onlyEmProducao) {
      const inProd = list.filter(isOrderInProduction);
      if (inProd.length > 0) {
        list = inProd;
      } else {
        // Fallback suave para não deixar a tela vazia caso nenhuma OP na base tenha essa flag
        list = list.filter((o) => group(o.statusProducao) !== "Finalizado");
      }
    }

    if (!opSearchQuery.trim()) return list;

    const normalize = (val: string) =>
      val
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();

    const query = normalize(opSearchQuery);

    return list.filter((o) => {
      const op = normalize(o.numeroOp || "");
      const ped = normalize(o.numeroPedido || "");
      const cli = normalize(o.cliente || "");
      const desc = normalize(o.descricaoItem || "");
      const mat = normalize(o.material || "");
      const id = normalize(o.id || "");
      return (
        op.includes(query) ||
        ped.includes(query) ||
        cli.includes(query) ||
        desc.includes(query) ||
        mat.includes(query) ||
        id.includes(query)
      );
    });
  }, [orders, opSearchQuery, onlyEmProducao]);

  // Resumo de produção nos setores para a OP atualmente selecionada
  const selectedOrderBreakdown = useMemo(() => {
    if (!selectedOrder) return null;
    return getOrderSectorBreakdown(selectedOrder, records, machines, totals);
  }, [selectedOrder, records, machines, totals]);

  // Bobinas Mãe / Semiacabadas (WIP) disponíveis da OP para uso na Rebobinadeira/Acabamento
  const [wipBobinas, setWipBobinas] = useState<BobinaSemiAcabada[]>([]);
  const [selectedMotherBobinaIds, setSelectedMotherBobinaIds] = useState<string[]>([]);
  const [wipBaixaTotalMap, setWipBaixaTotalMap] = useState<Record<string, boolean>>({});
  const [wipScanQuery, setWipScanQuery] = useState("");
  const [wipLoading, setWipLoading] = useState(false);
  const [wipScope, setWipScope] = useState<"op" | "setor" | "todos">("op");

  // Lançamento Detalhado de Perdas e Aparas (Rebobinadeira, Corte, etc.)
  const [perdaRefileKg, setPerdaRefileKg] = useState<string>("");
  const [perdaAcertoKg, setPerdaAcertoKg] = useState<string>("");
  const [perdaDefeitoKg, setPerdaDefeitoKg] = useState<string>("");

  const loadMotherBobinas = async () => {
    if (!isOpen || isExtrusao) return;
    setWipLoading(true);
    try {
      const list = await loadBobinasWIP({ status: "DISPONIVEL" });
      setWipBobinas(list);
    } catch (e) {
      console.warn("Aviso ao carregar bobinas mãe WIP:", e);
    } finally {
      setWipLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && !isExtrusao) {
      loadMotherBobinas();
    }
  }, [isOpen, isExtrusao]);

  // Bobinas WIP filtradas por escopo e busca
  const { opBobinas, setorBobinas, allActiveBobinas, availableMotherBobinas } = useMemo(() => {
    const activeList = wipBobinas.filter(
      (b) => (b.status === "DISPONIVEL" || b.status === "EM_USO") && Number(b.peso_liquido_kg) > 0
    );
    const currentSector = (selectedMachine?.setor || machine?.setor || "").toUpperCase().trim();

    // 1. Bobinas vinculadas à OP ativa E com destino para o setor atual da máquina
    const opSectorList = activeList.filter(
      (b) => isBobinaMatchOrder(b, selectedOrder, numeroPalete) && doesBobinaMatchSector(b.setor_destino, currentSector)
    );

    // 2. Bobinas com destino para o setor atual da máquina (de qualquer OP)
    const setorList = activeList.filter((b) => doesBobinaMatchSector(b.setor_destino, currentSector));

    let base: BobinaSemiAcabada[];
    if (wipScope === "op") {
      base = opSectorList;
    } else if (wipScope === "setor") {
      base = setorList;
    } else {
      base = activeList;
    }

    if (wipScanQuery.trim()) {
      const q = wipScanQuery.trim().toUpperCase();
      const filtered = base.filter(
        (b) =>
          b.numero_bobina.toUpperCase().includes(q) ||
          (b.op_id && b.op_id.toUpperCase().includes(q)) ||
          (b.operador && b.operador.toUpperCase().includes(q))
      );
      if (filtered.length === 0) {
        const anyMatch = activeList.filter(
          (b) =>
            b.numero_bobina.toUpperCase().includes(q) ||
            (b.op_id && b.op_id.toUpperCase().includes(q))
        );
        return {
          opBobinas: opSectorList,
          setorBobinas: setorList,
          allActiveBobinas: activeList,
          availableMotherBobinas: anyMatch,
        };
      }
      return {
        opBobinas: opSectorList,
        setorBobinas: setorList,
        allActiveBobinas: activeList,
        availableMotherBobinas: filtered,
      };
    }

    return {
      opBobinas: opSectorList,
      setorBobinas: setorList,
      allActiveBobinas: activeList,
      availableMotherBobinas: base,
    };
  }, [wipBobinas, selectedOrder, numeroPalete, selectedMachine, machine, wipScope, wipScanQuery]);

  // Lista de bobinas mãe ativas selecionadas para este lote
  const selectedMotherBobinas = useMemo(() => {
    if (selectedMotherBobinaIds.length === 0) return [];
    return wipBobinas.filter((b) => selectedMotherBobinaIds.includes(b.id));
  }, [selectedMotherBobinaIds, wipBobinas]);

  // Total de peso de entrada proveniente das bobinas da Extrusão selecionadas
  const totalEntradaMaeKg = useMemo(() => {
    return selectedMotherBobinas.reduce((sum, b) => sum + (Number(b.peso_liquido_kg) || 0), 0);
  }, [selectedMotherBobinas]);

  // Perdas calculadas
  const parsedRefileKg = parseFloat(perdaRefileKg.replace(",", ".")) || 0;
  const parsedAcertoKg = parseFloat(perdaAcertoKg.replace(",", ".")) || 0;
  const parsedDefeitoKg = parseFloat(perdaDefeitoKg.replace(",", ".")) || 0;
  const totalPerdasKg = Math.round((parsedRefileKg + parsedAcertoKg + parsedDefeitoKg) * 100) / 100;

  // Balanço de massa e rendimento
  const totalConsumidoKg = Math.round((pesoLiquidoTotal + totalPerdasKg) * 100) / 100;
  const saldoRestanteGeralKg = Math.max(0, Math.round((totalEntradaMaeKg - totalConsumidoKg) * 100) / 100);
  const rendimentoPercentual = totalEntradaMaeKg > 0 ? Math.round(((pesoLiquidoTotal / totalEntradaMaeKg) * 100) * 10) / 10 : 0;

  // Toggle de seleção de bobina mãe individual
  const handleToggleMotherBobina = (bobinaId: string) => {
    setSelectedMotherBobinaIds((prev) => {
      const exists = prev.includes(bobinaId);
      if (exists) {
        setWipBaixaTotalMap((m) => {
          const c = { ...m };
          delete c[bobinaId];
          return c;
        });
        return prev.filter((id) => id !== bobinaId);
      } else {
        setWipBaixaTotalMap((m) => ({ ...m, [bobinaId]: true }));
        return [...prev, bobinaId];
      }
    });
  };

  // Selecionar ou desmarcar todas as bobinas desta OP
  const handleToggleSelectAllOpBobinas = () => {
    if (opBobinas.length === 0) return;
    const allIds = opBobinas.map((b) => b.id);
    const areAllSelected = allIds.every((id) => selectedMotherBobinaIds.includes(id));
    if (areAllSelected) {
      setSelectedMotherBobinaIds((prev) => prev.filter((id) => !allIds.includes(id)));
      setWipBaixaTotalMap((m) => {
        const c = { ...m };
        allIds.forEach((id) => delete c[id]);
        return c;
      });
    } else {
      setSelectedMotherBobinaIds((prev) => Array.from(new Set([...prev, ...allIds])));
      setWipBaixaTotalMap((m) => {
        const c = { ...m };
        allIds.forEach((id) => { c[id] = true; });
        return c;
      });
      setSuccessToast(`Todas as ${allIds.length} bobinas da OP foram selecionadas!`);
      setTimeout(() => setSuccessToast(""), 3500);
    }
  };

  // Função para identificar bobina via bipagem de QR Code ou busca
  const handleScanMotherBobina = (query: string) => {
    const q = query.trim().toUpperCase();
    if (!q) return;

    let match = availableMotherBobinas.find(b =>
      b.numero_bobina.toUpperCase() === q ||
      q.includes(b.numero_bobina.toUpperCase()) ||
      b.numero_bobina.toUpperCase().includes(q)
    );

    if (!match) {
      match = allActiveBobinas.find(b =>
        b.numero_bobina.toUpperCase() === q ||
        q.includes(b.numero_bobina.toUpperCase()) ||
        b.numero_bobina.toUpperCase().includes(q)
      );
    }

    if (match) {
      if (!selectedMotherBobinaIds.includes(match.id)) {
        setSelectedMotherBobinaIds((prev) => [...prev, match!.id]);
        setWipBaixaTotalMap((m) => ({ ...m, [match!.id]: true }));
      }
      setWipScanQuery("");
      setSuccessToast(`Bobina mãe ${match.numero_bobina} (${match.peso_liquido_kg} kg) bipada e vinculada!`);
      setTimeout(() => setSuccessToast(""), 3500);
    } else {
      setErrorMsg(`Bobina "${query}" não encontrada ou sem saldo disponível no pátio.`);
      setTimeout(() => setErrorMsg(""), 3500);
    }
  };

  const handleSelectOrder = (order: Order) => {
    setSelectedOrder(order);
    setSelectedMotherBobinaIds([]);
    setWipBaixaTotalMap({});
    setPerdaRefileKg("");
    setPerdaAcertoKg("");
    setPerdaDefeitoKg("");
    setWipScanQuery("");
    setIsOpSearchOpen(false);
    setOpSearchQuery("");
    if (!medidasBobina || medidasBobina === extractMedidasFromOrder(selectedOrder)) {
      setMedidasBobina(extractMedidasFromOrder(order));
    }
    if (!initialPalete) {
      const opNum = order.numeroOp || order.numeroPedido || "OP";
      const randomSeq = Math.floor(1 + Math.random() * 99)
        .toString()
        .padStart(2, "0");
      setNumeroPalete(`PAL-${opNum}-${randomSeq}`);
    }
  };

  // Initialize or reset form when modal opens or initialPalete changes
  useEffect(() => {
    if (!isOpen) {
      initializedKeyRef.current = null;
      return;
    }

    const currentKey = initialPalete ? initialPalete.id : "new_pallet";
    // Evita resetar o formulário se o componente pai disparar re-render/refresh enquanto o modal está aberto
    if (initializedKeyRef.current === currentKey) {
      return;
    }
    initializedKeyRef.current = currentKey;
    setShowAllMachineSectors(false);

    if (initialPalete) {
      setPaleteId(initialPalete.id);
      setNumeroPalete(initialPalete.numeroPalete);
      setDataPalete(initialPalete.data);
      setTurno(initialPalete.turno || "1º Turno (06h - 14h)");
      setOperador(initialPalete.operador || operators[0] || "");
      // Localiza com precisão a OP vinculada a este palete (ou reconstrói a partir dos dados do próprio palete)
      const foundOrder = findOrderForPalete(orders, initialPalete);
      setSelectedOrder(foundOrder);

      if (initialPalete.medidas) {
        setMedidasBobina(initialPalete.medidas);
      } else {
        setMedidasBobina(extractMedidasFromOrder(foundOrder));
      }
      // Sincroniza a máquina vinculada ao palete
      const machResolved = resolveMachine(machine, initialPalete, foundOrder, machines);
      setSelectedMachine(machResolved);
      const isCorte = Boolean((machResolved.setor || "").toUpperCase().includes("CORTE") || (machResolved.setor || "").toUpperCase().includes("SOLDA"));
      setTaraPadrao(initialPalete.taraPadraoTubete !== undefined ? initialPalete.taraPadraoTubete : (isCorte ? 0 : 1.6));
      setStatus(initialPalete.status || "ABERTO");
      setObservacoes(initialPalete.observacoes || "");

      // Recupera itens do palete ou de rascunho local mais recente se houver
      let loadedItens = initialPalete.itens || [];
      try {
        const localDraft = localStorage.getItem(getTenantStorageKey(`forpack_draft_palete_${initialPalete.id}`));
        if (localDraft) {
          const parsed = JSON.parse(localDraft) as PaleteRomaneio;
          if (Array.isArray(parsed.itens) && parsed.itens.length > loadedItens.length) {
            loadedItens = parsed.itens;
          }
        }
      } catch {}
      setItens(loadedItens);

      // Restaura bobinas mãe vinculadas e perdas/aparas
      if (initialPalete.bobinasMaeConsumidasDetalhe && initialPalete.bobinasMaeConsumidasDetalhe.length > 0) {
        setSelectedMotherBobinaIds(initialPalete.bobinasMaeConsumidasDetalhe.map((b) => b.id));
        const bMap: Record<string, boolean> = {};
        initialPalete.bobinasMaeConsumidasDetalhe.forEach((b) => {
          bMap[b.id] = b.baixaTotal;
        });
        setWipBaixaTotalMap(bMap);
      } else if (initialPalete.bobinasMaeConsumidas && initialPalete.bobinasMaeConsumidas.length > 0) {
        setSelectedMotherBobinaIds(initialPalete.bobinasMaeConsumidas);
        const bMap: Record<string, boolean> = {};
        initialPalete.bobinasMaeConsumidas.forEach((id) => { bMap[id] = true; });
        setWipBaixaTotalMap(bMap);
      } else if (initialPalete.bobinaMaeOrigem) {
        const found = allActiveBobinas.find(b => b.numero_bobina === initialPalete.bobinaMaeOrigem);
        if (found) {
          setSelectedMotherBobinaIds([found.id]);
          setWipBaixaTotalMap({ [found.id]: true });
        }
      } else {
        setSelectedMotherBobinaIds([]);
        setWipBaixaTotalMap({});
      }

      if (initialPalete.perdasAparas) {
        setPerdaRefileKg(initialPalete.perdasAparas.refileKg > 0 ? String(initialPalete.perdasAparas.refileKg) : "");
        setPerdaAcertoKg(initialPalete.perdasAparas.acertoKg > 0 ? String(initialPalete.perdasAparas.acertoKg) : "");
        setPerdaDefeitoKg(initialPalete.perdasAparas.defeitoKg > 0 ? String(initialPalete.perdasAparas.defeitoKg) : "");
      } else {
        setPerdaRefileKg("");
        setPerdaAcertoKg("");
        setPerdaDefeitoKg("");
      }

      if (initialPalete.setorDestino) {
        setSetorDestino(getFullSectorDestinoName(initialPalete.setorDestino));
      } else if ((machResolved.setor || "").toUpperCase().includes("EXTRUS")) {
        setSetorDestino("IMPRESSÃO");
      } else {
        setSetorDestino("");
      }
    } else {
      // Novo palete: gera id estável e dados iniciais
      const newId = `palete-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setPaleteId(newId);

      const opNum = activeOrder?.numeroOp || activeOrder?.numeroPedido || "OP";
      const randomSeq = Math.floor(1 + Math.random() * 99)
        .toString()
        .padStart(2, "0");
      setNumeroPalete(`PAL-${opNum}-${randomSeq}`);
      setDataPalete(
        new Date().toLocaleDateString("en-CA", {
          timeZone: "America/Fortaleza",
        })
      );
      setTurno("1º Turno (06h - 14h)");
      setOperador(operators[0] || "");
      setAuxiliar("");
      setMedidasBobina(extractMedidasFromOrder(activeOrder));
      const machResolved = resolveMachine(machine, null, activeOrder, machines);
      setSelectedMachine(machResolved);
      const isCorte = Boolean((machResolved.setor || "").toUpperCase().includes("CORTE") || (machResolved.setor || "").toUpperCase().includes("SOLDA"));
      setTaraPadrao(isCorte ? 0 : 1.6);
      setStatus("ABERTO");
      setObservacoes("");
      setItens([]);
      setSelectedOrder(activeOrder || null);
      setSelectedMotherBobinaIds([]);
      setWipBaixaTotalMap({});
      setPerdaRefileKg("");
      setPerdaAcertoKg("");
      setPerdaDefeitoKg("");
      if ((machResolved.setor || "").toUpperCase().includes("EXTRUS")) {
        setSetorDestino("IMPRESSÃO");
      } else {
        setSetorDestino("");
      }
    }

    setInputBruto("");
    setInputUnidades("");
    setErrorMsg("");
    setSuccessToast("");

    // Auto focus the weight input for immediate weighing
    setTimeout(() => {
      inputBrutoRef.current?.focus();
    }, 150);
  }, [isOpen, initialPalete?.id]);


  // Current prospective item calculation for fast input display
  const currentProspectiveBruto = parseFloat(inputBruto.replace(",", ".")) || 0;
  const currentProspectiveTara = useCustomTara
    ? parseFloat(inputTaraCustom.replace(",", ".")) || 0
    : taraPadrao;
  const currentProspectiveLiquido = Math.max(
    0,
    currentProspectiveBruto - currentProspectiveTara
  );

  // Compile current pallet object (suporta itens customizados para auto-salvamento imediato)
  const buildPaleteObject = (
    customItensOrStatus?: ItemPaleteRomaneio[] | StatusPalete,
    forcedStatus?: StatusPalete
  ): PaleteRomaneio => {
    let itemsToUse = itens;
    let statusToUse: StatusPalete = forcedStatus || status;

    if (Array.isArray(customItensOrStatus)) {
      itemsToUse = customItensOrStatus;
    } else if (typeof customItensOrStatus === "string") {
      statusToUse = customItensOrStatus;
    }

    const calcBruto = itemsToUse.reduce((sum, item) => sum + (Number(item.pesoBruto) || 0), 0);
    const calcTara = itemsToUse.reduce((sum, item) => sum + (Number(item.tara) || 0), 0);
    const calcLiquido = itemsToUse.reduce((sum, item) => sum + (Number(item.pesoLiquido) || 0), 0);
    const calcUnidades = itemsToUse.reduce((sum, item) => sum + (Number(item.quantidadeUnidades) || 0), 0);

    const id = paleteId || initialPalete?.id || `palete-${Date.now()}`;
    const op = selectedOrder;

    const bobinasDetalhe: ItemBobinaMaeConsumida[] = selectedMotherBobinas.map((b) => ({
      id: b.id,
      numeroBobina: b.numero_bobina,
      numero_bobina: b.numero_bobina,
      pesoEntradaKg: Number(b.peso_liquido_kg) || 0,
      pesoOriginalKg: Number(b.peso_liquido_kg) || 0,
      pesoConsumidoKg: Number(b.peso_liquido_kg) || 0,
      setorOrigem: b.setor_origem,
      baixaTotal: Boolean(wipBaixaTotalMap[b.id]),
    }));

    const perdasAparasObj: DetalhePerdasAparas | undefined =
      totalPerdasKg > 0 || parsedRefileKg > 0 || parsedAcertoKg > 0 || parsedDefeitoKg > 0
        ? {
            refileKg: parsedRefileKg,
            acertoKg: parsedAcertoKg,
            defeitoKg: parsedDefeitoKg,
            totalKg: totalPerdasKg,
            totalPerdasKg: totalPerdasKg,
          }
        : undefined;

    return {
      id,
      numeroPalete: numeroPalete.trim() || initialPalete?.numeroPalete || `PAL-${Date.now().toString().slice(-4)}`,
      opId: op?.id || initialPalete?.opId || "",
      numeroOp: op?.numeroOp || initialPalete?.numeroOp || "",
      numeroPedido: op?.numeroPedido || initialPalete?.numeroPedido || "",
      cliente: op?.cliente || initialPalete?.cliente || `CLIENTE ${getActiveTenantBranding().nomeFantasia.toUpperCase()}`,
      descricaoItem: op?.descricaoItem || initialPalete?.descricaoItem || (isExtrusao ? "BOBINA SEMI-ACABADA" : "PRODUTO ACABADO"),
      maquinaId: selectedMachine.id,
      maquinaNome: selectedMachine.name,
      setor: selectedMachine.setor || (isExtrusao ? "EXTRUSÃO" : isCorteSolda ? "CORTE" : "REBOBINADEIRA"),
      setorDestino: isExtrusao ? (setorDestino || "IMPRESSÃO") : (initialPalete?.setorDestino || undefined),
      medidas: isExtrusao ? (medidasBobina.trim() || undefined) : undefined,
      data: dataPalete,
      turno,
      operador: operador.trim() || initialPalete?.operador || "Operador",
      auxiliar: isExtrusao ? undefined : (auxiliar.trim() || initialPalete?.auxiliar || undefined),
      taraPadraoTubete: taraPadrao,
      itens: itemsToUse,
      totalVolumes: itemsToUse.length,
      pesoBrutoTotal: Math.round(calcBruto * 100) / 100,
      taraTotal: Math.round(calcTara * 100) / 100,
      pesoLiquidoTotal: Math.round(calcLiquido * 100) / 100,
      totalUnidades: isCorteSolda ? calcUnidades : undefined,
      status: statusToUse,
      bobinaMaeOrigem: selectedMotherBobinas.map((b) => b.numero_bobina).join(", ") || initialPalete?.bobinaMaeOrigem,
      bobinasMaeConsumidas: selectedMotherBobinaIds.length > 0 ? selectedMotherBobinaIds : initialPalete?.bobinasMaeConsumidas,
      bobinasMaeConsumidasDetalhe: bobinasDetalhe.length > 0 ? bobinasDetalhe : initialPalete?.bobinasMaeConsumidasDetalhe,
      perdasAparas: perdasAparasObj,
      totalEntradaBobinasMaeKg: totalEntradaMaeKg > 0 ? totalEntradaMaeKg : initialPalete?.totalEntradaBobinasMaeKg,
      rendimentoPercentual: rendimentoPercentual !== null ? rendimentoPercentual : initialPalete?.rendimentoPercentual,
      observacoes: observacoes.trim() || undefined,
      idApontamentoProducao: initialPalete?.idApontamentoProducao,
      created_at: initialPalete?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
      fechado_em:
        statusToUse === "FECHADO"
          ? initialPalete?.fechado_em || new Date().toISOString()
          : undefined,
    };
  };

  // Auto-salva imediatamente no Supabase e no localStorage a cada bobina manipulada
  const persistPalete = async (paleteToSave: PaleteRomaneio, feedbackMsg?: string) => {
    // 1. Grava instantaneamente no localStorage para segurança máxima contra fechamento acidental
    try {
      localStorage.setItem(getTenantStorageKey(`forpack_draft_palete_${paleteToSave.id}`), JSON.stringify(paleteToSave));
    } catch {}

    // 2. Fila sequencial caso o operador pese várias bobinas muito rapidamente
    if (isSavingRef.current) {
      pendingSaveRef.current = paleteToSave;
      return;
    }

    isSavingRef.current = true;
    setAutoSaving(true);

    try {
      await onSavePalete(paleteToSave, true);
      const timeStr = new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
      setLastAutoSavedAt(timeStr);
      if (feedbackMsg) {
        setSuccessToast(feedbackMsg);
        setTimeout(() => setSuccessToast(""), 3500);
      }
    } catch (err) {
      console.warn("Falha no auto-salvamento em nuvem do palete:", err);
      // O rascunho já está preservado localmente
      if (feedbackMsg) {
        setSuccessToast(`${feedbackMsg} (salvo localmente)`);
        setTimeout(() => setSuccessToast(""), 3500);
      }
    } finally {
      isSavingRef.current = false;
      setAutoSaving(false);

      if (pendingSaveRef.current) {
        const next = pendingSaveRef.current;
        pendingSaveRef.current = null;
        persistPalete(next);
      }
    }
  };

  // Fechamento seguro: se houver bobinas apontadas e o palete estiver em montagem, garante persistência
  const handleSafeClose = async () => {
    if (itens.length > 0 && status === "ABERTO") {
      const palete = buildPaleteObject(itens, "ABERTO");
      try {
        await onSavePalete(palete, true);
      } catch (err) {
        console.warn("Auto-save on close error:", err);
      }
    }
    onClose();
  };

  // Add item from fast weighing input com auto-salvamento imediato e registro de saldo WIP para Extrusão
  const handleAddBobina = async () => {
    const bruto = parseFloat(inputBruto.replace(",", "."));
    if (isNaN(bruto) || bruto <= 0) {
      setErrorMsg(isCorteSolda ? "Informe o peso do volume/embalagem (kg)." : "Informe um peso bruto válido para a bobina (kg).");
      inputBrutoRef.current?.focus();
      return;
    }

    let parsedUnidades: number | undefined = undefined;
    if (isCorteSolda) {
      const u = parseInt(inputUnidades.replace(/\D/g, ""), 10);
      if (isNaN(u) || u <= 0) {
        setErrorMsg("Informe a quantidade em unidades deste volume/embalagem.");
        inputUnidadesRef.current?.focus();
        return;
      }
      parsedUnidades = u;
    }

    const tara = isCorteSolda
      ? 0
      : (useCustomTara
          ? parseFloat(inputTaraCustom.replace(",", ".")) || 0
          : taraPadrao);

    const liquido = isCorteSolda ? Math.round(bruto * 100) / 100 : Math.round((bruto - tara) * 100) / 100;
    if (liquido <= 0) {
      setErrorMsg("O peso bruto deve ser superior à tara do tubete.");
      return;
    }

    const nextPos = itens.length + 1;
    const nowTime = new Date().toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });

    const codBobina = isCorteSolda
      ? `VOL-${nextPos.toString().padStart(2, "0")}`
      : `BOB-${nextPos.toString().padStart(2, "0")}`;

    // Se for Extrusão, cria o saldo intermediário em estoque_semiacabados (WIP)
    let createdWipId: string | undefined = undefined;
    if (isExtrusao) {
      try {
        const opId = selectedOrder?.id || selectedOrder?.numeroOp || selectedOrder?.numeroPedido || initialPalete?.numeroOp || "OP-EXT";
        const palId = numeroPalete.trim() || paleteId;
        const codBobinaCompleto = `${palId}-${codBobina}`;

        const dims = getEffectiveOrderDimensions(selectedOrder);
        let parsedLarg: number | null = dims.larguraMm ?? ((selectedOrder as any)?.largura ? Number((selectedOrder as any).largura) : null);
        let parsedEsp: number | null = dims.espessuraMicras ?? ((selectedOrder as any)?.espessura ? Number((selectedOrder as any).espessura) : null);
        if (medidasBobina) {
          const parts = medidasBobina.split(/[xX*]/);
          if (parts.length >= 2) {
            const l = parseFloat(parts[0].replace(",", "."));
            const e = parseFloat(parts[1].replace(",", "."));
            if (!isNaN(l) && l > 0) parsedLarg = l;
            if (!isNaN(e) && e > 0) parsedEsp = e < 1 ? Math.round(e * 1000) : e;
          }
        }

        const wipRecord = await saveBobinaWIP(
          {
            op_id: opId,
            numero_bobina: codBobinaCompleto,
            setor_origem: "EXTRUSÃO",
            setor_destino: setorDestino || "IMPRESSÃO",
            peso_liquido_kg: liquido,
            largura_mm: parsedLarg,
            espessura_micras: parsedEsp,
            status: "DISPONIVEL",
            data_fabricacao: dataPalete,
            operador: operador.trim() || "Operador Extrusão",
          },
          {
            cliente: selectedOrder?.cliente,
            descricaoItem: selectedOrder?.descricaoItem,
            material: selectedOrder?.material,
            quantidade: selectedOrder?.quantidade,
          }
        );
        if (wipRecord && wipRecord.id) {
          createdWipId = wipRecord.id;
        }
      } catch (wipErr) {
        console.error("Erro ao salvar bobina WIP no estoque semi-acabado:", wipErr);
      }
    }

    const newItem: ItemPaleteRomaneio = {
      posicao: nextPos,
      pesoBruto: Math.round(bruto * 100) / 100,
      tara: Math.round(tara * 100) / 100,
      pesoLiquido: liquido,
      codigoBobina: codBobina,
      quantidadeUnidades: parsedUnidades,
      horario: nowTime,
      wipId: createdWipId,
    };

    const updatedItens = [...itens, newItem];
    setItens(updatedItens);
    setInputBruto("");
    if (isCorteSolda) setInputUnidades("");
    if (useCustomTara) setInputTaraCustom("");
    setErrorMsg("");

    // Auto-salva imediatamente o palete com a nova bobina adicionada
    const paleteToSave = buildPaleteObject(updatedItens, "ABERTO");
    persistPalete(
      paleteToSave,
      isCorteSolda
        ? `Volume #${nextPos} adicionado: ${liquido.toFixed(1)} kg • ${parsedUnidades?.toLocaleString("pt-BR")} un (Salvo automaticamente)`
        : (isExtrusao
            ? `Bobina Extrusão #${nextPos} adicionada: ${liquido.toFixed(1)} kg líq. • Saldo WIP (${setorDestino || 'IMPRESSÃO'}) gerado!`
            : `Bobina #${nextPos} adicionada: ${liquido.toFixed(1)} kg líquido (Salvo automaticamente)`)
    );

    // Impressão ou geração automática de arquivo na Zebra se a opção estiver ligada pelo operador
    if (autoPrintZebra) {
      try {
        const itemToPrint: EtiquetaBobinaItem = {
          posicao: newItem.posicao,
          codigoBobina: newItem.codigoBobina,
          pesoBruto: newItem.pesoBruto,
          tara: newItem.tara,
          pesoLiquido: newItem.pesoLiquido,
          quantidadeUnidades: newItem.quantidadeUnidades,
          horario: newItem.horario,
        };
        const cfg = inferEtiquetaZebraData(selectedOrder, paleteToSave);
        emitirEtiquetasZebra([itemToPrint], cfg);
      } catch (err) {
        console.error("Erro na emissão automática da etiqueta Zebra:", err);
      }
    }

    // Keep focus for rapid continuous weighing
    setTimeout(() => {
      inputBrutoRef.current?.focus();
    }, 50);
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (isCorteSolda) {
        inputUnidadesRef.current?.focus();
        inputUnidadesRef.current?.select();
      } else {
        handleAddBobina();
      }
    }
  };

  const handleKeyDownUnidades = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddBobina();
    }
  };

  const handleUpdateItemUnits = (posicao: number, novoUnidadesStr: string) => {
    const parsed = parseInt(novoUnidadesStr.replace(/\D/g, ""), 10);
    if (isNaN(parsed) || parsed < 0) return;

    const updatedItens = itens.map((item) => {
      if (item.posicao !== posicao) return item;
      return {
        ...item,
        quantidadeUnidades: parsed,
      };
    });

    setItens(updatedItens);
    const paleteToSave = buildPaleteObject(updatedItens, "ABERTO");
    persistPalete(paleteToSave);
  };

  const handleRemoveItem = (posicao: number) => {
    const itemToRemove = itens.find((i) => i.posicao === posicao);
    if (itemToRemove?.wipId) {
      deleteBobinaWIP(itemToRemove.wipId).catch((err) =>
        console.warn("Aviso ao remover bobina WIP do estoque:", err)
      );
    }

    const updatedItens = itens
      .filter((i) => i.posicao !== posicao)
      .map((item, idx) => ({
        ...item,
        posicao: idx + 1,
        codigoBobina: `BOB-${(idx + 1).toString().padStart(2, "0")}`,
      }));

    setItens(updatedItens);
    const paleteToSave = buildPaleteObject(updatedItens, "ABERTO");
    persistPalete(paleteToSave, `Bobina #${posicao} removida (Auto-salvo)`);
  };

  const handleUpdateItemWeight = (posicao: number, novoBrutoStr: string) => {
    const novoBruto = parseFloat(novoBrutoStr.replace(",", "."));
    if (isNaN(novoBruto) || novoBruto <= 0) return;

    const updatedItens = itens.map((item) => {
      if (item.posicao !== posicao) return item;
      const liquido = Math.round((novoBruto - item.tara) * 100) / 100;
      return {
        ...item,
        pesoBruto: Math.round(novoBruto * 100) / 100,
        pesoLiquido: liquido,
      };
    });

    setItens(updatedItens);
    const paleteToSave = buildPaleteObject(updatedItens, "ABERTO");
    persistPalete(paleteToSave, `Bobina #${posicao} recalculada (Auto-salvo)`);
  };

  // Save draft manual
  const handleSaveDraft = async () => {
    if (itens.length === 0) {
      setErrorMsg("Adicione ao menos uma bobina pesada para salvar o palete.");
      return;
    }
    setSaving(true);
    setErrorMsg("");
    try {
      const palete = buildPaleteObject(itens, "ABERTO");
      await onSavePalete(palete, false);
      try {
        localStorage.setItem(getTenantStorageKey(`forpack_draft_palete_${palete.id}`), JSON.stringify(palete));
      } catch {}
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Erro ao salvar palete em montagem."
      );
    } finally {
      setSaving(false);
    }
  };

  const isClosingRef = useRef(false);

  // Close pallet, register production and open print window
  const handleCloseAndPrint = async () => {
    // Trava atômica contra cliques rápidos simultâneos
    if (isClosingRef.current || saving) return;

    if (itens.length === 0) {
      setErrorMsg("Adicione ao menos uma bobina para fechar o palete.");
      return;
    }
    if (!selectedOrder) {
      setErrorMsg("Selecione a Ordem de Produção (OP) vinculada a este palete.");
      return;
    }

    // Se o palete já está com status FECHADO, o operador deseja apenas reimprimir o romaneio!
    // NÃO deve disparar onClosePaleteAndRegister novamente para evitar duplicidade de lançamento no sistema!
    if (status === "FECHADO" || initialPalete?.status === "FECHADO") {
      const paleteFechado = buildPaleteObject(itens, "FECHADO");
      printOfficialRomaneio(paleteFechado);
      onClose();
      return;
    }

    const machToUse = selectedMachine || resolveMachine(machine, initialPalete, selectedOrder, machines);

    isClosingRef.current = true;
    setSaving(true);
    setErrorMsg("");
    try {
      const paleteFechado = buildPaleteObject(itens, "FECHADO");
      await onClosePaleteAndRegister(paleteFechado, selectedOrder, machToUse);

      // Consome o saldo das bobinas mãe semiacabadas utilizadas se houver
      if (selectedMotherBobinas.length > 0) {
        for (const motherBobina of selectedMotherBobinas) {
          const pesoOriginal = Number(motherBobina.peso_liquido_kg) || 0;
          const isBaixaTotal = Boolean(wipBaixaTotalMap[motherBobina.id]) || (selectedMotherBobinas.length === 1 && (saldoRestanteGeralKg <= 0.1));
          const pesoAConsumir = isBaixaTotal ? pesoOriginal : Math.min(pesoOriginal, pesoLiquidoTotal);

          try {
            await consumirBobinaWip({
              bobinaId: motherBobina.id,
              pesoConsumidoKg: pesoAConsumir > 0 ? pesoAConsumir : pesoOriginal,
              baixaTotal: isBaixaTotal,
              opId: selectedOrder.numeroOp || selectedOrder.id,
              setor: machToUse.setor,
              maquinaNome: machToUse.name,
              operador: operador.trim() || "Operador",
            });
          } catch (consErr) {
            console.warn(`Aviso ao consumir bobina mãe ${motherBobina.numero_bobina}:`, consErr);
          }
        }
      }

      if (isExtrusao) {
        const unsyncedItems = paleteFechado.itens.filter((it) => !it.wipId);
        if (unsyncedItems.length > 0) {
          const opId = selectedOrder.id || selectedOrder.numeroOp || selectedOrder.numeroPedido || "OP-EXT";
          const palIdStr = paleteFechado.numeroPalete || paleteFechado.id;
          const dims = getEffectiveOrderDimensions(selectedOrder);
          let parsedLarg: number | null = dims.larguraMm ?? null;
          let parsedEsp: number | null = dims.espessuraMicras ?? null;
          if (paleteFechado.medidas) {
            const parts = paleteFechado.medidas.split(/[xX*]/);
            if (parts.length >= 2) {
              const l = parseFloat(parts[0].replace(",", "."));
              const e = parseFloat(parts[1].replace(",", "."));
              if (!isNaN(l) && l > 0) parsedLarg = l;
              if (!isNaN(e) && e > 0) parsedEsp = e < 1 ? Math.round(e * 1000) : e;
            }
          }
          for (const item of unsyncedItems) {
            try {
              const codBobina = item.codigoBobina || `BOB-${item.posicao.toString().padStart(2, "0")}`;
              await saveBobinaWIP(
                {
                  op_id: opId,
                  numero_bobina: `${palIdStr}-${codBobina}`,
                  setor_origem: "EXTRUSÃO",
                  setor_destino: paleteFechado.setorDestino || "IMPRESSÃO",
                  peso_liquido_kg: item.pesoLiquido || item.pesoBruto,
                  largura_mm: parsedLarg,
                  espessura_micras: parsedEsp,
                  status: "DISPONIVEL",
                  data_fabricacao: paleteFechado.data,
                  operador: paleteFechado.operador || "Operador Extrusão",
                },
                {
                  cliente: paleteFechado.cliente,
                  descricaoItem: paleteFechado.descricaoItem,
                }
              );
            } catch (syncErr) {
              console.warn("Aviso ao sincronizar bobina individual ao fechar lote:", syncErr);
            }
          }
        }
      }

      if (isFinalSectorPalete(paleteFechado, selectedOrder)) {
        try {
          await registrarEntradaPaleteAcabado(paleteFechado, selectedOrder, {
            responsavel: operador.trim() || "Operador",
          });
        } catch (acErr) {
          console.warn("Aviso ao registrar palete no Estoque de Produtos Acabados:", acErr);
        }
      }

      // Limpa rascunho temporário do localStorage pois o palete foi oficialmente fechado
      try {
        localStorage.removeItem(getTenantStorageKey(`forpack_draft_palete_${paleteFechado.id}`));
      } catch {}

      // Dispara a impressão do Romaneio Oficial Forpack
      printOfficialRomaneio(paleteFechado);

      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erro ao fechar palete e registrar produção."
      );
    } finally {
      setSaving(false);
      isClosingRef.current = false;
    }
  };

  // Direct print action
  const handleDirectPrintOnly = () => {
    const palete = buildPaleteObject();
    printOfficialRomaneio(palete);
  };

  if (!isOpen) return null;

  return (
    <div
      className={`modal-backdrop fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex ${
        isFullScreen ? "p-0" : "p-3 sm:p-5 items-center justify-center"
      }`}
    >
      <div
        className={`bg-white shadow-2xl flex flex-col overflow-hidden transition-all duration-150 ${
          isFullScreen
            ? "w-full h-full rounded-none"
            : "w-full max-w-7xl h-[95vh] rounded-2xl border border-slate-300"
        }`}
      >
        {/* CABEÇALHO DO MODAL (Estilo Padrão Forpack Pedidos/OP) */}
        <div className="bg-slate-900 text-white px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
              isLoteSetor
                ? "bg-amber-600/30 border-amber-500/40 text-amber-400"
                : "bg-blue-600/30 border-blue-500/40 text-blue-400"
            }`}>
              {isExtrusao ? <Flame className="w-5 h-5 text-amber-400" /> : <Layers className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`text-[11px] font-bold uppercase tracking-wider ${
                  isLoteSetor ? "text-amber-400" : "text-blue-400"
                }`}>
                  {selectedMachine.name} • {isExtrusao
                    ? "EXTRUSÃO (BOBINAS SEMI-ACABADAS WIP)"
                    : isLaminacao
                    ? "LAMINAÇÃO (BOBINAS SEMI-ACABADAS)"
                    : isImpressao
                    ? "IMPRESSÃO (BOBINAS SEMI-ACABADAS)"
                    : isCorteSolda
                    ? "CORTE / SOLDA (PRODUTO ACABADO)"
                    : "PRODUTO ACABADO"}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    status === "FECHADO"
                      ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {status === "FECHADO" ? (isLoteSetor ? "LOTE FECHADO" : "PALETE FECHADO") : "EM MONTAGEM"}
                </span>
                {selectedOrder && (
                  <span className="text-[10px] font-mono bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700 font-semibold">
                    OP #{selectedOrder.numeroOp || selectedOrder.numeroPedido || selectedOrder.id}
                  </span>
                )}

                {/* INDICADOR DE AUTO-SALVAMENTO EM TEMPO REAL */}
                {autoSaving ? (
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 flex items-center gap-1.5 animate-pulse">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-400" />
                    Auto-salvando...
                  </span>
                ) : lastAutoSavedAt ? (
                  <span
                    className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1 shadow-2xs"
                    title={`Último auto-salvamento: ${lastAutoSavedAt}`}
                  >
                    <Check className="w-3 h-3 text-emerald-400 stroke-[2.5]" />
                    Auto-salvo às {lastAutoSavedAt}
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg font-bold text-white tracking-tight">
                {isExtrusao
                  ? "Lote / Romaneio de Extrusão & Apontamento de Bobinas"
                  : isLaminacao
                  ? "Lote / Romaneio de Laminação & Apontamento de Bobinas"
                  : isImpressao
                  ? "Lote / Romaneio de Impressão & Apontamento de Bobinas"
                  : "Romaneio de Palete & Fechamento de Produção"}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setSelectedBobinaForLabel(null);
                setZebraModalOpen(true);
              }}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
              title="Configurar e emitir etiquetas térmicas Zebra das bobinas deste palete"
            >
              <Tag className="w-4 h-4 text-blue-200" />
              <span>Etiquetas Zebra</span>
            </button>

            <button
              type="button"
              onClick={handleDirectPrintOnly}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title="Visualizar e imprimir romaneio atual"
            >
              <Printer className="w-4 h-4 text-slate-300" />
              <span>Imprimir Romaneio</span>
            </button>

            {/* BOTÃO TELA CHEIA / RESTAURAR TAMANHO */}
            <button
              type="button"
              onClick={() => setIsFullScreen(!isFullScreen)}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              title={isFullScreen ? "Restaurar tamanho de janela" : "Expandir em tela cheia"}
            >
              {isFullScreen ? (
                <>
                  <Minimize2 className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">Restaurar</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4 text-blue-400" />
                  <span className="hidden sm:inline">Tela Cheia</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSafeClose}
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition cursor-pointer"
              title="Fechar painel (garante que bobinas lançadas continuam salvas)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* FEEDBACK MENSAGENS */}
        {errorMsg && (
          <div className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-semibold text-rose-700 flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successToast && (
          <div className="mx-6 mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-semibold text-emerald-700 flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successToast}</span>
          </div>
        )}

        {/* CORPO ROLÁVEL (LAYOUT RESPONSIVO EM 2 COLUNAS PARA OPERAÇÃO ÁGIL) */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* COLUNA ESQUERDA (OPERACIONAL & PESAGEM): lg:col-span-5 */}
            <div className="lg:col-span-5 space-y-5">
              {/* SELETOR DE PEDIDO / OP COM BUSCA EM TEMPO REAL */}
              <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-4 shadow-xs" ref={opSearchRef}>
                <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] font-black bg-blue-600 text-white px-2 py-0.5 rounded tracking-wider uppercase">
                      ORDEM DE PRODUÇÃO / PEDIDO
                    </span>
                    {/* Filtro instantâneo Apenas EM PRODUÇÃO */}
                    <button
                      type="button"
                      onClick={() => setOnlyEmProducao(!onlyEmProducao)}
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-all flex items-center gap-1 cursor-pointer ${
                        onlyEmProducao
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                          : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                      }`}
                      title="Alternar filtro para trazer apenas pedidos/OPs com status EM PRODUÇÃO"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${onlyEmProducao ? "bg-white animate-pulse" : "bg-slate-400"}`}></span>
                      <span>{onlyEmProducao ? "Status: EM PRODUÇÃO" : "Todas as OPs"}</span>
                    </button>
                  </div>
                  {selectedOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpSearchOpen(true);
                        setTimeout(() => opSearchInputRef.current?.focus(), 50);
                      }}
                      className="text-xs font-semibold text-blue-700 hover:text-blue-900 flex items-center gap-1 cursor-pointer bg-white/90 hover:bg-white px-2 py-1 rounded border border-blue-200 transition"
                      title="Pesquisar e trocar Pedido / OP"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>Buscar / Trocar OP</span>
                    </button>
                  )}
                </div>

                {/* SE JÁ SELECIONADO E BUSCA NÃO ESTÁ ATIVA: MOSTRA CARD DE RESUMO COMPLETO COM SETORES */}
                {selectedOrder && !isOpSearchOpen ? (
                  <div className="bg-white rounded-lg p-3.5 border border-blue-200/90 shadow-2xs space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base font-black text-slate-900">
                            OP #{selectedOrder.numeroOp || selectedOrder.numeroPedido || selectedOrder.id}
                          </span>
                          {selectedOrder.numeroPedido && selectedOrder.numeroPedido !== selectedOrder.numeroOp && (
                            <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                              Ped: #{selectedOrder.numeroPedido}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100/90 border border-emerald-300 px-2 py-0.5 rounded flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                            {selectedOrder.statusProducao || "EM PRODUÇÃO"}
                          </span>
                        </div>
                        <p className="text-xs font-bold text-slate-800 mt-1">
                          Cliente: <span className="font-semibold text-blue-900">{selectedOrder.cliente || "Sem cliente definido"}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsOpSearchOpen(true);
                          setTimeout(() => opSearchInputRef.current?.focus(), 50);
                        }}
                        className="shrink-0 p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-md transition"
                        title="Pesquisar outra OP"
                      >
                        <Search className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 border-t border-slate-100">
                      <span><strong>Item:</strong> {selectedOrder.descricaoItem || "—"}</span>
                      {selectedOrder.material && <span><strong>Material:</strong> {selectedOrder.material}</span>}
                      {selectedOrder.quantidade && <span><strong>Planejado:</strong> {selectedOrder.quantidade} kg</span>}
                    </div>

                    {/* RESUMO DE QUANTIDADE PRODUZIDA POR SETOR */}
                    {selectedOrderBreakdown && (
                      <div className="pt-2 border-t border-blue-100/90 space-y-2">
                        <div className="flex items-center justify-between flex-wrap gap-1">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                            <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
                            <span>Resumo Produzido nos Setores</span>
                          </div>
                          <div className="text-[11px] text-slate-600 font-mono">
                            Total Apontado: <strong className="text-slate-900 font-bold">{selectedOrderBreakdown.totalProduced.toFixed(1)} kg</strong>
                            {selectedOrderBreakdown.plannedKg > 0 && (
                              <span className="text-blue-700 font-bold ml-1">
                                ({Math.round((selectedOrderBreakdown.totalProduced / selectedOrderBreakdown.plannedKg) * 100)}%)
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Grid dos 5 setores da fábrica */}
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                          {selectedOrderBreakdown.breakdown.map((s) => {
                            const conf = SECTOR_CONFIG[s.sector as Sector];
                            const Icon = conf?.icon || Layers;
                            const isComplete =
                              selectedOrderBreakdown.plannedKg > 0 &&
                              s.producedKg >= selectedOrderBreakdown.plannedKg;
                            return (
                              <div
                                key={s.sector}
                                className={`p-2 rounded-lg border text-center transition-all ${
                                  s.producedKg > 0
                                    ? `${conf?.bg || "bg-blue-50"} ${conf?.border || "border-blue-200"}`
                                    : "bg-slate-50 border-slate-200 opacity-60"
                                }`}
                              >
                                <div className="flex items-center justify-center gap-1 text-[11px] font-bold mb-0.5">
                                  <Icon className={`w-3.5 h-3.5 ${conf?.iconColor || "text-slate-600"}`} />
                                  <span className={conf?.text || "text-slate-800"}>{conf?.label || s.sector}</span>
                                </div>
                                <div className="font-mono font-black text-xs sm:text-sm text-slate-900">
                                  {s.producedKg > 0 ? `${s.producedKg.toFixed(1)} kg` : "0,0 kg"}
                                </div>
                                <div className="text-[10px] text-slate-500 font-semibold mt-0.5">
                                  {selectedOrderBreakdown.plannedKg > 0 ? (
                                    s.producedKg > 0 ? (
                                      <span className={isComplete ? "text-emerald-700 font-bold" : "text-slate-600"}>
                                        {Math.round((s.producedKg / selectedOrderBreakdown.plannedKg) * 100)}%
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">0%</span>
                                    )
                                  ) : (
                                    <span>—</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* CAMPO DE BUSCA (QUANDO NÃO SELECIONADO OU QUANDO CLICADO EM TROCAR) */}
                {(!selectedOrder || isOpSearchOpen) && (
                  <div className="relative mt-1.5">
                    <div className="relative">
                      <Search className="w-4 h-4 text-blue-600 absolute left-3 top-3 pointer-events-none" />
                      <input
                        ref={opSearchInputRef}
                        type="text"
                        value={opSearchQuery}
                        onChange={(e) => {
                          setOpSearchQuery(e.target.value);
                          setIsOpSearchOpen(true);
                        }}
                        onFocus={() => setIsOpSearchOpen(true)}
                        placeholder="Digite o nº da OP, Pedido, Cliente ou Descrição do Produto..."
                        className="w-full bg-white border-2 border-blue-500 rounded-lg pl-9 pr-8 py-2.5 text-xs font-semibold text-slate-900 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-400 placeholder:text-slate-400 placeholder:font-normal"
                        autoFocus
                      />
                      {opSearchQuery ? (
                        <button
                          type="button"
                          onClick={() => setOpSearchQuery("")}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                          title="Limpar busca"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
                      )}
                    </div>

                    {/* DROPDOWN DE RESULTADOS DA BUSCA INSTANTÂNEA */}
                    {isOpSearchOpen && (
                      <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-2xl max-h-80 overflow-y-auto z-40 divide-y divide-slate-100 animate-in fade-in-50 duration-150">
                        <div className="p-2.5 bg-slate-50 text-[11px] font-bold text-slate-600 flex items-center justify-between sticky top-0 border-b border-slate-200 z-10">
                          <div className="flex items-center gap-1.5">
                            <span>
                              {filteredOrders.length} {filteredOrders.length === 1 ? "OP encontrada" : "OPs encontradas"}
                              {onlyEmProducao && " (em produção)"}
                              {opSearchQuery && ` para "${opSearchQuery}"`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setOnlyEmProducao(!onlyEmProducao)}
                              className="text-[10px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                            >
                              {onlyEmProducao ? "Ver todas as OPs" : "Apenas Em Produção"}
                            </button>
                            {selectedOrder && (
                              <button
                                type="button"
                                onClick={() => setIsOpSearchOpen(false)}
                                className="text-slate-500 hover:text-slate-800 text-[10px] font-semibold cursor-pointer ml-1"
                              >
                                Fechar
                              </button>
                            )}
                          </div>
                        </div>

                        {filteredOrders.length === 0 ? (
                          <div className="p-4 text-center text-xs text-slate-500 space-y-1.5">
                            <p>Nenhuma OP em status "EM PRODUÇÃO" encontrada com o termo "{opSearchQuery}".</p>
                            {onlyEmProducao && (
                              <button
                                type="button"
                                onClick={() => setOnlyEmProducao(false)}
                                className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline cursor-pointer"
                              >
                                Buscar em todas as ordens da fábrica
                              </button>
                            )}
                          </div>
                        ) : (
                          filteredOrders.map((order) => {
                            const isSelected = selectedOrder?.id === order.id;
                            const opNum = order.numeroOp || order.numeroPedido || order.id;
                            const bdown = getOrderSectorBreakdown(order, records, machines, totals);
                            return (
                              <button
                                key={order.id}
                                type="button"
                                onClick={() => handleSelectOrder(order)}
                                className={`w-full text-left p-3 hover:bg-blue-50/80 transition flex items-start justify-between gap-3 cursor-pointer ${
                                  isSelected ? "bg-blue-50 border-l-4 border-blue-600" : ""
                                }`}
                              >
                                <div className="space-y-1.5 min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-mono font-bold text-xs text-blue-900 bg-blue-100/70 px-1.5 py-0.5 rounded">
                                      OP #{opNum}
                                    </span>
                                    {order.numeroPedido && order.numeroPedido !== order.numeroOp && (
                                      <span className="text-[11px] font-semibold text-slate-600">
                                        Ped: #{order.numeroPedido}
                                      </span>
                                    )}
                                    <span className="font-bold text-xs text-slate-900 truncate">
                                      {order.cliente || `Cliente ${getActiveTenantBranding().nomeFantasia}`}
                                    </span>
                                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-1.5 py-0.2 rounded ml-auto">
                                      {order.statusProducao || "EM PRODUÇÃO"}
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 truncate">
                                    {order.descricaoItem || "—"} {order.material ? `• ${order.material}` : ""}
                                  </p>

                                  {/* Resumo de quantidade produzida nos setores para cada item do dropdown */}
                                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                    <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wide">
                                      Setores:
                                    </span>
                                    {bdown.breakdown.map((s) => {
                                      const conf = SECTOR_CONFIG[s.sector as Sector];
                                      return (
                                        <span
                                          key={s.sector}
                                          className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded border ${
                                            s.producedKg > 0
                                              ? `${conf?.badge || "bg-blue-100 text-blue-800 border-blue-300"}`
                                              : "bg-slate-100 text-slate-400 border-slate-200"
                                          }`}
                                          title={`${conf?.label || s.sector}: ${s.producedKg.toFixed(1)} kg`}
                                        >
                                          {conf?.short || s.sector}: {s.producedKg > 0 ? `${s.producedKg.toFixed(0)}kg` : "0kg"}
                                        </span>
                                      );
                                    })}
                                    {order.quantidade && (
                                      <span className="text-[10px] text-slate-500 font-mono ml-auto">
                                        Planejado: <strong className="text-slate-800">{order.quantidade} kg</strong>
                                      </span>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-4 h-4 text-blue-600 shrink-0 mt-1" />
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* DADOS CADASTRAIS DO PALETE */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1">
                    Nº do Palete
                  </label>
                  <input
                    type="text"
                    value={numeroPalete}
                    onChange={(e) => setNumeroPalete(e.target.value)}
                    placeholder="Ex: PAL-9684-01"
                    className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500 uppercase"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1">
                    Data Produção
                  </label>
                  <input
                    type="date"
                    value={dataPalete}
                    onChange={(e) => setDataPalete(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1">
                    Turno
                  </label>
                  <select
                    value={turno}
                    onChange={(e) => setTurno(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="1º Turno (06h - 14h)">1º Turno (06h - 14h)</option>
                    <option value="2º Turno (14h - 22h)">2º Turno (14h - 22h)</option>
                    <option value="3º Turno (22h - 06h)">3º Turno (22h - 06h)</option>
                    <option value="Turno Normal">Turno Normal</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1">
                    Tara Tubete (kg)
                  </label>
                  {isCorteSolda ? (
                    <div className="relative">
                      <input
                        type="text"
                        disabled
                        value="0,0 (Sem tubete)"
                        className="w-full bg-slate-100 border border-slate-200 rounded-md px-2.5 py-1.5 text-xs font-bold text-slate-500 cursor-not-allowed"
                        title="No setor de Corte e Solda não há tubete de papelão (Tara = 0)"
                      />
                      <span className="absolute right-2.5 top-1.5 text-[10px] font-bold text-slate-400">
                        kg
                      </span>
                    </div>
                  ) : (
                    <div className="relative">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={taraPadrao}
                        onChange={(e) => setTaraPadrao(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-blue-500"
                        title="Peso do tubete/carretel que será subtraído de cada bobina"
                      />
                      <span className="absolute right-2.5 top-1.5 text-[10px] font-bold text-slate-400">
                        kg
                      </span>
                    </div>
                  )}
                </div>

                {/* MÁQUINA (FILTRADA E ORGANIZADA POR SETOR) */}
                <div className="col-span-2 sm:col-span-2">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block">
                      Máquina ({activeMachineSectorLabel})
                    </label>
                    {machines.length > sectorFilteredMachines.length && (
                      <button
                        type="button"
                        onClick={() => setShowAllMachineSectors((prev) => !prev)}
                        className="text-[10px] font-bold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                        title={
                          showAllMachineSectors
                            ? `Filtrar apenas máquinas de ${activeMachineSectorLabel}`
                            : "Exibir máquinas de todos os setores organizadas por setor"
                        }
                      >
                        {showAllMachineSectors
                          ? `Só ${activeMachineSectorLabel} (${sectorFilteredMachines.length})`
                          : `Todos os setores (${machines.length})`}
                      </button>
                    )}
                  </div>
                  <select
                    value={selectedMachine.id}
                    onChange={(e) => {
                      const found = machines.find((m) => m.id === e.target.value) || {
                        id: e.target.value,
                        name: e.target.value,
                        setor: isExtrusao ? "EXTRUSÃO" : "REBOBINADEIRA",
                      };
                      setSelectedMachine(found);
                      const sec = (found.setor || found.name || "").toUpperCase();
                      if (sec.includes("CORTE") || sec.includes("SOLDA")) {
                        setTaraPadrao(0);
                      }
                    }}
                    className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    {showAllMachineSectors ? (
                      machinesGroupedBySector.map((group) => (
                        <optgroup key={group.sectorKey} label={`Setor: ${group.label}`}>
                          {group.items.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({group.label})
                            </option>
                          ))}
                        </optgroup>
                      ))
                    ) : (
                      sectorFilteredMachines.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({activeMachineSectorLabel})
                        </option>
                      ))
                    )}
                    {!machines.some((m) => m.id === selectedMachine.id) && (
                      <option value={selectedMachine.id}>
                        {selectedMachine.name} ({selectedMachine.setor})
                      </option>
                    )}
                  </select>
                </div>

                <div className="col-span-1 sm:col-span-1">
                  <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block mb-1">
                    Operador Responsável
                  </label>
                  <select
                    value={operador}
                    onChange={(e) => setOperador(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                  >
                    {operators.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-1 sm:col-span-1">
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <label className="text-[11px] font-bold text-slate-700 uppercase tracking-wide block">
                      {isExtrusao ? "Tamanho da Bobina (Medidas)" : "Auxiliar de Produção"}
                    </label>
                    {isExtrusao &&
                      selectedOrder?.fichaSetores?.extrusao?.larguraBobinaFinalMm &&
                      Number(selectedOrder.fichaSetores.extrusao.larguraBobinaFinalMm) > 0 && (() => {
                        const fichaMedida = getEffectiveOrderDimensions(selectedOrder, "EXTRUSÃO").medidaEtiqueta;
                        if (!fichaMedida || medidasBobina.trim().toUpperCase() === fichaMedida.toUpperCase()) {
                          return null;
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => setMedidasBobina(fichaMedida)}
                            className="text-[10px] font-bold text-amber-700 hover:text-amber-900 underline cursor-pointer"
                            title="Carregar medida pela Largura Bobina Final da ficha técnica de Extrusão"
                          >
                            Ficha: {fichaMedida}
                          </button>
                        );
                      })()}
                  </div>
                  {isExtrusao ? (
                    <input
                      type="text"
                      value={medidasBobina}
                      onChange={(e) => setMedidasBobina(e.target.value)}
                      placeholder="Ex: 40X0,070"
                      className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:ring-2 focus:ring-amber-500 uppercase placeholder:normal-case placeholder:font-normal"
                      title="Tamanho da bobina que será enviado para o campo Medidas na etiqueta Zebra (ex: 40X0,070)"
                    />
                  ) : (
                    <input
                      type="text"
                      value={auxiliar}
                      onChange={(e) => setAuxiliar(e.target.value)}
                      placeholder="Ex: Nome do auxiliar no palete"
                      className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                    />
                  )}
                </div>

                {/* SELETOR DE DESTINO DA BOBINA EXTRUSADA (SEMI-ACABADA) */}
                {isExtrusao && (
                  <div className="col-span-2 sm:col-span-4 bg-amber-50/90 border border-amber-300 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <span className="text-[11px] font-black text-amber-950 uppercase tracking-wide flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-amber-600" />
                        Próximo Setor / Destino da Bobina Semi-Acabada
                      </span>
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Check className="w-3 h-3 text-emerald-600 stroke-[3]" />
                        Gera Saldo WIP no Estoque
                      </span>
                    </div>
                    <p className="text-[10px] text-amber-800 font-medium">
                      Selecione o setor de destino para onde a bobina extrusada será enviada (impresso na etiqueta 100x30 mm e QR Code):
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                      {[
                        { id: "IMPRESSÃO", label: "Impressão", color: "bg-purple-50 text-purple-800 border-purple-200", activeColor: "bg-purple-600 text-white border-purple-700 shadow-xs" },
                        { id: "LAMINAÇÃO", label: "Laminação", color: "bg-sky-50 text-sky-800 border-sky-200", activeColor: "bg-sky-600 text-white border-sky-700 shadow-xs" },
                        { id: "REBOBINADEIRA", label: "Rebobinadeira", color: "bg-emerald-50 text-emerald-800 border-emerald-200", activeColor: "bg-emerald-600 text-white border-emerald-700 shadow-xs" },
                        { id: "CORTE / SOLDA", label: "Corte / Solda", color: "bg-rose-50 text-rose-800 border-rose-200", activeColor: "bg-rose-600 text-white border-rose-700 shadow-xs" },
                      ].map((dest) => {
                        const isSelected = getFullSectorDestinoName(setorDestino || "IMPRESSÃO") === dest.id;
                        return (
                          <button
                            key={dest.id}
                            type="button"
                            onClick={() => setSetorDestino(getFullSectorDestinoName(dest.id))}
                            className={`px-2.5 py-1.5 rounded-md text-xs font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              isSelected
                                ? `${dest.activeColor} scale-[1.02]`
                                : `${dest.color} hover:bg-slate-100`
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            <span>{dest.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* ESTAÇÃO DE PESAGEM RÁPIDA (CHÃO DE FÁBRICA / BALANÇA) */}
              <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white p-5 rounded-2xl shadow-lg border border-blue-700/50">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Scale className="w-5 h-5 text-amber-400" />
                    <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                      Estação de Pesagem Rápida · {isCorteSolda ? "Volume / Fardo" : "Bobina"} #{itens.length + 1}
                    </h3>
                  </div>
                  <span className="text-[11px] text-blue-200">
                    {isCorteSolda
                      ? "Dica: Digite o peso bruto, a quantidade (UND) e aperte ENTER para lançar"
                      : <>Dica: Digite o peso bruto e aperte <strong>ENTER</strong> para lançar e auto-salvar</>}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                  {/* INPUT PESO BRUTO */}
                  <div className={isCorteSolda ? "sm:col-span-5" : "sm:col-span-5"}>
                    <label className="text-xs font-bold text-blue-200 uppercase tracking-wider block mb-1.5">
                      {isCorteSolda ? "Peso na Balança (kg)" : "Peso Bruto na Balança (kg)"}
                    </label>
                    <div className="relative">
                      <input
                        ref={inputBrutoRef}
                        type="text"
                        inputMode="decimal"
                        value={inputBruto}
                        onChange={(e) => setInputBruto(e.target.value)}
                        onKeyDown={handleKeyDownInput}
                        placeholder="Ex: 49.3"
                        className="w-full h-13 bg-white text-slate-950 font-black text-2xl px-4 rounded-xl shadow-inner border-2 border-transparent focus:border-amber-400 focus:ring-0 outline-none"
                      />
                      <span className="absolute right-4 top-3.5 text-sm font-bold text-slate-400">
                        KG
                      </span>
                    </div>
                  </div>

                  {/* SE FOR CORTE E SOLDA: INPUT QUANTIDADE (UND) */}
                  {isCorteSolda ? (
                    <div className="sm:col-span-4">
                      <label className="text-xs font-bold text-amber-300 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                        <span>Quantidade (UND)</span>
                        <span className="text-[10px] text-blue-200 font-normal">Sacos / Pacotes</span>
                      </label>
                      <div className="relative">
                        <input
                          ref={inputUnidadesRef}
                          type="text"
                          inputMode="numeric"
                          value={inputUnidades}
                          onChange={(e) => setInputUnidades(e.target.value)}
                          onKeyDown={handleKeyDownUnidades}
                          placeholder="Ex: 1000"
                          className="w-full h-13 bg-white text-slate-950 font-black text-2xl px-4 rounded-xl shadow-inner border-2 border-transparent focus:border-amber-400 focus:ring-0 outline-none"
                        />
                        <span className="absolute right-4 top-3.5 text-xs font-black text-amber-600 bg-amber-100 px-2 py-0.5 rounded">
                          UND
                        </span>
                      </div>
                    </div>
                  ) : (
                    /* PREVISÃO DE LÍQUIDO (EXTRUSÃO / REBOBINADEIRA) */
                    <div className="sm:col-span-4 bg-white/10 backdrop-blur-md rounded-xl p-3 border border-white/15 h-13 flex flex-col justify-center">
                      <div className="flex items-center justify-between text-[11px] text-blue-200">
                        <span>Tara Tubete: <strong>{currentProspectiveTara.toFixed(1)} kg</strong></span>
                        <button
                          type="button"
                          onClick={() => setUseCustomTara(!useCustomTara)}
                          className="text-[10px] text-amber-300 hover:underline cursor-pointer"
                        >
                          {useCustomTara ? "Usar padrão" : "Ajustar tara"}
                        </button>
                      </div>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="text-[10px] font-semibold text-slate-300 uppercase">Líquido:</span>
                        <span className="text-lg font-black text-emerald-400">
                          {currentProspectiveLiquido > 0
                            ? `${currentProspectiveLiquido.toFixed(1)} kg`
                            : "— kg"}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* BOTÃO ADICIONAR */}
                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={handleAddBobina}
                      className="w-full h-13 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-bold rounded-xl flex items-center justify-center gap-2 shadow-md transition cursor-pointer text-sm"
                    >
                      <Plus className="w-5 h-5 stroke-[2.5]" />
                      <span>{isCorteSolda ? "+ Pesar e Lançar" : "+ Pesar Bobina"}</span>
                    </button>
                  </div>
                </div>

                {/* TARA CUSTOMIZADA SE ATIVA (APENAS EXTRUSÃO / REBOBINADEIRA) */}
                {!isCorteSolda && useCustomTara && (
                  <div className="mt-3 pt-3 border-t border-white/10 flex items-center gap-3">
                    <span className="text-xs text-amber-300 font-semibold">
                      Tara avulsa para esta bobina:
                    </span>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="kg"
                      value={inputTaraCustom}
                      onChange={(e) => setInputTaraCustom(e.target.value)}
                      className="w-24 bg-white text-slate-900 px-2 py-1 rounded text-xs font-bold"
                    />
                  </div>
                )}

                {/* BARRA DE INTEGRAÇÃO COM IMPRESSORA ZEBRA */}
                <div className="mt-3.5 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoPrintZebra}
                        onChange={(e) => toggleAutoPrintZebra(e.target.checked)}
                        className="rounded text-amber-400 focus:ring-amber-400 w-4 h-4 cursor-pointer accent-amber-400"
                      />
                      <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                        <Printer className="w-3.5 h-3.5 text-amber-300" />
                        Auto-emitir etiqueta Zebra ao pesar (Enter)
                      </span>
                    </label>
                    {autoPrintZebra && (
                      <span className="text-[10px] bg-amber-400/20 text-amber-200 border border-amber-300/30 px-2 py-0.5 rounded font-bold flex items-center gap-1">
                        <FileDown className="w-3 h-3 text-amber-300" />
                        Gera Arquivo para Windows
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBobinaForLabel(null);
                      setZebraModalOpen(true);
                    }}
                    className="bg-white/15 hover:bg-white/25 text-white px-3 py-1 rounded-lg border border-white/20 flex items-center gap-1.5 font-semibold transition cursor-pointer"
                    title="Configurar etiqueta térmica, rolo Zebra e gerar arquivos ou imprimir em lote"
                  >
                    <Tag className="w-3.5 h-3.5 text-amber-300" />
                    <span>Emitir / Gerar Arquivo Zebra ({itens.length})</span>
                  </button>
                </div>
              </div>

              {/* APONTAMENTO DE PERDAS & APARAS NA EXTRUSÃO */}
              {isExtrusao && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-2.5">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Scissors className="w-4 h-4 text-slate-700" />
                      <span className="text-xs font-black uppercase text-slate-800">
                        Apontamento de Perdas &amp; Aparas (kg)
                      </span>
                    </div>
                    {totalPerdasKg > 0 && (
                      <span className="text-xs font-mono font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                        Total Perdas: {totalPerdasKg.toFixed(1)} kg
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                        Aparas de Refile
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={perdaRefileKg}
                          onChange={(e) => setPerdaRefileKg(e.target.value)}
                          placeholder="0.0"
                          className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                        Acerto / Setup
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={perdaAcertoKg}
                          onChange={(e) => setPerdaAcertoKg(e.target.value)}
                          placeholder="0.0"
                          className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                        Defeitos / Sucata
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={perdaDefeitoKg}
                          onChange={(e) => setPerdaDefeitoKg(e.target.value)}
                          placeholder="0.0"
                          className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* SEÇÃO DE BOBINAS MÃE / ENTRADA SEMIACABADAS (WIP) & BALANÇO DE MASSA */}
              {!isExtrusao && (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-4">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
                        <Layers className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5 flex-wrap">
                          <span>Consumo Bobinas Mãe & Balanço de Massa</span>
                          <span className="text-[10px] font-bold bg-indigo-100 text-indigo-700 px-1.5 py-0.2 rounded font-mono">
                            {selectedMotherBobinas.length} de {availableMotherBobinas.length} sel.
                          </span>
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          Selecione ou bipe as bobinas de extrusão consumidas para abater o saldo e calcular o rendimento real.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={loadMotherBobinas}
                      disabled={wipLoading}
                      className="text-[11px] text-indigo-600 hover:text-indigo-800 font-medium flex items-center gap-1 cursor-pointer"
                      title="Recarregar saldo de bobinas do pátio"
                    >
                      <RotateCcw className={`w-3 h-3 ${wipLoading ? "animate-spin" : ""}`} />
                      <span>Atualizar Saldo</span>
                    </button>
                  </div>

                  {/* PAINEL DE BALANÇO DE MASSA COMPARATIVO (Extrusão vs Produção Rebobinadeira vs Perdas) */}
                  <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-xl p-3.5 space-y-3 shadow-md border border-slate-800">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <BarChart2 className="w-4 h-4 text-amber-400" />
                        <span className="text-xs font-black tracking-wide uppercase text-slate-100">
                          Balanço de Massa & Rendimento
                        </span>
                      </div>
                      {rendimentoPercentual !== null && (
                        <div className="flex items-center gap-1.5 bg-white/10 px-2 py-0.5 rounded-full border border-white/15">
                          <span className="text-[10px] text-slate-300 font-medium">Rendimento:</span>
                          <strong className={`text-xs font-mono font-black ${
                            rendimentoPercentual >= 95 ? "text-emerald-400" : rendimentoPercentual >= 85 ? "text-amber-300" : "text-rose-400"
                          }`}>
                            {rendimentoPercentual.toFixed(1)}%
                          </strong>
                        </div>
                      )}
                    </div>

                    {/* Grade de 4 Métricas */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                      <div className="bg-white/10 rounded-lg p-2 border border-white/10">
                        <span className="text-[10px] text-amber-300 uppercase block font-semibold">
                          1. Entrada Extrusão
                        </span>
                        <strong className="text-sm font-black font-mono text-white block mt-0.5">
                          {totalEntradaMaeKg.toFixed(1)} <span className="text-[10px] font-normal text-slate-300">kg</span>
                        </strong>
                        <span className="text-[10px] text-slate-300 block font-mono">
                          {selectedMotherBobinas.length} bobina(s)
                        </span>
                      </div>

                      <div className="bg-white/10 rounded-lg p-2 border border-white/10">
                        <span className="text-[10px] text-emerald-300 uppercase block font-semibold">
                          2. Produzido Palete
                        </span>
                        <strong className="text-sm font-black font-mono text-emerald-400 block mt-0.5">
                          {pesoLiquidoTotal.toFixed(1)} <span className="text-[10px] font-normal text-slate-300">kg</span>
                        </strong>
                        <span className="text-[10px] text-slate-300 block font-mono">
                          {itens.length} bobina(s)
                        </span>
                      </div>

                      <div className="bg-white/10 rounded-lg p-2 border border-white/10">
                        <span className="text-[10px] text-rose-300 uppercase block font-semibold">
                          3. Perdas & Aparas
                        </span>
                        <strong className="text-sm font-black font-mono text-rose-400 block mt-0.5">
                          {totalPerdasKg.toFixed(1)} <span className="text-[10px] font-normal text-slate-300">kg</span>
                        </strong>
                        <span className="text-[10px] text-slate-300 block font-mono">
                          Refile + Setup
                        </span>
                      </div>

                      <div className={`rounded-lg p-2 border ${
                        saldoRestanteGeralKg < -0.1
                          ? "bg-rose-950/70 border-rose-500/60"
                          : saldoRestanteGeralKg > 0.1
                          ? "bg-amber-950/50 border-amber-500/40"
                          : "bg-emerald-950/60 border-emerald-500/40"
                      }`}>
                        <span className="text-[10px] uppercase block font-semibold text-slate-300">
                          4. Saldo Residual
                        </span>
                        <strong className={`text-sm font-black font-mono block mt-0.5 ${
                          saldoRestanteGeralKg < -0.1
                            ? "text-rose-400"
                            : saldoRestanteGeralKg > 0.1
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}>
                          {saldoRestanteGeralKg.toFixed(1)} <span className="text-[10px] font-normal text-slate-300">kg</span>
                        </strong>
                        <span className="text-[10px] text-slate-300 block">
                          {saldoRestanteGeralKg > 0.1
                            ? "Retorna ao pátio"
                            : saldoRestanteGeralKg < -0.1
                            ? "Excesso s/ entrada"
                            : "Consumo 100%"}
                        </span>
                      </div>
                    </div>

                    {/* Barra visual de aproveitamento */}
                    {totalEntradaMaeKg > 0 && (
                      <div className="space-y-1">
                        <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden flex">
                          <div
                            className="bg-emerald-500 h-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, (pesoLiquidoTotal / totalEntradaMaeKg) * 100))}%`,
                            }}
                            title={`Produzido: ${pesoLiquidoTotal.toFixed(1)} kg`}
                          />
                          <div
                            className="bg-rose-500 h-full transition-all duration-300"
                            style={{
                              width: `${Math.min(100, Math.max(0, (totalPerdasKg / totalEntradaMaeKg) * 100))}%`,
                            }}
                            title={`Perdas: ${totalPerdasKg.toFixed(1)} kg`}
                          />
                        </div>
                        <div className="flex justify-between text-[10px] text-slate-400 font-mono">
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                            Acabado: {pesoLiquidoTotal.toFixed(1)} kg
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                            Aparas: {totalPerdasKg.toFixed(1)} kg
                          </span>
                          <span className="flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-slate-600 inline-block" />
                            Residual: {Math.max(0, saldoRestanteGeralKg).toFixed(1)} kg
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* LANÇAMENTO DETALHADO DE PERDAS & APARAS */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Scissors className="w-4 h-4 text-slate-700" />
                        <span className="text-xs font-black uppercase text-slate-800">
                          Apontamento de Perdas & Aparas (kg)
                        </span>
                      </div>
                      {totalPerdasKg > 0 && (
                        <span className="text-xs font-mono font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                          Total Perdas: {totalPerdasKg.toFixed(1)} kg
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                          Aparas de Refile
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={perdaRefileKg}
                            onChange={(e) => setPerdaRefileKg(e.target.value)}
                            placeholder="0.0"
                            className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                          Acerto / Setup
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={perdaAcertoKg}
                            onChange={(e) => setPerdaAcertoKg(e.target.value)}
                            placeholder="0.0"
                            className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                        </div>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 uppercase block mb-1">
                          Defeitos / Sucata
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={perdaDefeitoKg}
                            onChange={(e) => setPerdaDefeitoKg(e.target.value)}
                            placeholder="0.0"
                            className="w-full text-center py-1.5 px-2 text-xs font-mono font-bold bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <span className="absolute right-2 top-2 text-[10px] text-slate-400 font-mono">kg</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* BARRA DE BUSCA / BIPAGEM DE QR CODE */}
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Barcode className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
                      <input
                        type="text"
                        value={wipScanQuery}
                        onChange={(e) => setWipScanQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleScanMotherBobina(wipScanQuery);
                          }
                        }}
                        placeholder="Bipar QR Code da etiqueta ou digitar código (ex: PAL-01-BOB-01)..."
                        className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 rounded-xl font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleScanMotherBobina(wipScanQuery)}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 active:scale-95 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shrink-0 transition shadow-sm cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Bipar / Adicionar</span>
                    </button>
                  </div>

                  {/* BOBINAS MÃE SELECIONADAS EM USO */}
                  {selectedMotherBobinas.length > 0 && (
                    <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600" />
                          Bobinas Mãe Vinculadas ao Lote ({selectedMotherBobinas.length}):
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMotherBobinaIds([]);
                            setWipBaixaTotalMap({});
                          }}
                          className="text-[11px] text-red-600 hover:text-red-800 font-bold underline cursor-pointer"
                        >
                          Limpar Todas
                        </button>
                      </div>

                      <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                        {selectedMotherBobinas.map((b) => {
                          const isBaixaTotal = Boolean(wipBaixaTotalMap[b.id]);
                          return (
                            <div
                              key={b.id}
                              className="bg-white p-2 rounded-lg border border-indigo-100 flex items-center justify-between text-xs font-mono"
                            >
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-800">{b.numero_bobina}</span>
                                <span className="text-[10px] bg-indigo-100 text-indigo-700 px-1.5 py-0.2 rounded font-sans font-semibold">
                                  {Number(b.peso_liquido_kg).toFixed(1)} kg
                                </span>
                              </div>

                              <div className="flex items-center gap-3">
                                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-sans text-slate-700 select-none">
                                  <input
                                    type="checkbox"
                                    checked={isBaixaTotal}
                                    onChange={(e) =>
                                      setWipBaixaTotalMap((m) => ({
                                        ...m,
                                        [b.id]: e.target.checked,
                                      }))
                                    }
                                    className="w-3.5 h-3.5 text-indigo-600 accent-indigo-600 rounded cursor-pointer"
                                  />
                                  <span>Baixa Total</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => handleToggleMotherBobina(b.id)}
                                  className="text-slate-400 hover:text-red-600 font-bold p-0.5 cursor-pointer"
                                  title="Remover bobina"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* LISTA DE BOBINAS DISPONÍVEIS COM ABAS DE ESCOPO E MULTI-SELEÇÃO */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-2 pt-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-slate-700 font-bold block">
                          Lista de Bobinas Disponíveis ({availableMotherBobinas.length}):
                        </span>
                        {opBobinas.length > 0 && (
                          <button
                            type="button"
                            onClick={handleToggleSelectAllOpBobinas}
                            className="text-[11px] text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded font-bold transition cursor-pointer"
                          >
                            {opBobinas.every((b) => selectedMotherBobinaIds.includes(b.id))
                              ? "Desmarcar Todas da OP"
                              : `Selecionar Todas da OP (${opBobinas.length})`}
                          </button>
                        )}
                      </div>

                      {/* ABAS DE ESCOPO / FILTRO RÁPIDO */}
                      <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setWipScope("op")}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                            wipScope === "op"
                              ? "bg-indigo-600 text-white shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                          title={`Bobinas fabricadas para a OP #${selectedOrder?.numeroOp || selectedOrder?.numeroPedido || ""} com destino para ${selectedMachine?.setor || "este setor"}`}
                        >
                          <span>Desta OP</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                            wipScope === "op" ? "bg-white/25 text-white" : "bg-white text-slate-700"
                          }`}>
                            {opBobinas.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setWipScope("setor")}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                            wipScope === "setor"
                              ? "bg-indigo-600 text-white shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                          title={`Todas as bobinas no pátio com destino para ${selectedMachine?.setor || "Rebobinadeira"}`}
                        >
                          <span>P/ {selectedMachine?.setor || "Rebobinadeira"}</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                            wipScope === "setor" ? "bg-white/25 text-white" : "bg-white text-slate-700"
                          }`}>
                            {setorBobinas.length}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setWipScope("todos")}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                            wipScope === "todos"
                              ? "bg-indigo-600 text-white shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                          title="Todas as bobinas com saldo livre no pátio da fábrica"
                        >
                          <span>Todo o Pátio</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                            wipScope === "todos" ? "bg-white/25 text-white" : "bg-white text-slate-700"
                          }`}>
                            {allActiveBobinas.length}
                          </span>
                        </button>
                      </div>
                    </div>

                    {availableMotherBobinas.length === 0 ? (
                      <div className="p-4 bg-slate-50 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-500">
                        <Package className="w-6 h-6 text-slate-300 mx-auto mb-1.5" />
                        <p className="font-semibold text-slate-700">
                          {wipScope === "op"
                            ? `Nenhuma bobina da OP #${selectedOrder?.numeroOp || selectedOrder?.numeroPedido || "selecionada"} com destino para ${selectedMachine?.setor || "este setor"} encontrada no pátio`
                            : "Nenhuma bobina encontrada no filtro selecionado"}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Alterne para as abas <strong>"P/ {selectedMachine?.setor || "Rebobinadeira"}"</strong> ou <strong>"Todo o Pátio"</strong> ou bipe o código da bobina no campo acima.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                        {availableMotherBobinas.map((b) => {
                          const isSelected = selectedMotherBobinaIds.includes(b.id);
                          return (
                            <div
                              key={b.id}
                              onClick={() => handleToggleMotherBobina(b.id)}
                              className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                                isSelected
                                  ? "bg-indigo-50 border-indigo-500 ring-2 ring-indigo-300 shadow-xs"
                                  : "bg-white border-slate-200 hover:border-indigo-300 hover:bg-slate-50/70"
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => {}}
                                  className="w-4 h-4 text-indigo-600 accent-indigo-600 rounded cursor-pointer pointer-events-none"
                                />
                                <div>
                                  <div className="font-mono font-bold text-xs text-slate-900 flex items-center gap-1.5 flex-wrap">
                                    <span>{b.numero_bobina}</span>
                                    {isSelected && (
                                      <span className="text-[9px] bg-indigo-600 text-white px-1.5 py-0.2 rounded font-sans uppercase font-bold">
                                        CONSUMINDO
                                      </span>
                                    )}
                                    {b.setor_destino && (
                                      <span className="text-[9px] bg-slate-100 text-slate-700 border border-slate-200 px-1 py-0.2 rounded font-sans">
                                        Destino: {b.setor_destino}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 font-sans flex-wrap">
                                    <span>Origem: <strong>{b.setor_origem}</strong></span>
                                    {b.op_id && (
                                      <>
                                        <span>·</span>
                                        <span>OP: <strong className="font-mono text-slate-700">{b.op_id.replace(/^PED-/i, "")}</strong></span>
                                      </>
                                    )}
                                    {b.largura_mm && (
                                      <>
                                        <span>·</span>
                                        <span>{b.largura_mm}mm {b.espessura_micras ? `x ${b.espessura_micras}µm` : ""}</span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="text-right shrink-0 pl-2">
                                <div className="text-sm font-black text-slate-800 font-mono">
                                  {Number(b.peso_liquido_kg).toFixed(1)} <span className="text-[10px] font-normal text-slate-500 font-sans">kg</span>
                                </div>
                                <span className={`text-[10px] font-bold ${isSelected ? "text-indigo-700" : "text-slate-400"}`}>
                                  {isSelected ? "Selecionada" : "Clique p/ marcar"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* COLUNA DIREITA (TOTAIS, GRADE DE BOBINAS & OBSERVAÇÕES): lg:col-span-7 */}
            <div className="lg:col-span-7 space-y-5">
              {/* FAIXA DE TOTAIS EM TEMPO REAL (Métricas da Folha) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                    {isCorteSolda ? "Total de Volumes" : "Total de Bobinas"}
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <strong className="text-2xl font-black text-slate-900">
                      {totalVolumes}
                    </strong>
                    <span className="text-xs text-slate-400 font-medium">/ 80 max</span>
                  </div>
                </div>

                <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                    {isCorteSolda ? "Peso na Balança" : "Peso Bruto Total"}
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <strong className="text-2xl font-black text-slate-800">
                      {pesoBrutoTotal.toLocaleString("pt-BR", {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}
                    </strong>
                    <span className="text-xs text-slate-500 font-semibold">kg</span>
                  </div>
                </div>

                {isCorteSolda ? (
                  <div className="bg-blue-50 border border-blue-200 p-3.5 rounded-xl shadow-2xs">
                    <span className="text-[10px] font-bold text-blue-800 uppercase tracking-wider block mb-1">
                      Total de Unidades
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <strong className="text-2xl font-black text-blue-900">
                        {totalUnidades.toLocaleString("pt-BR")}
                      </strong>
                      <span className="text-xs text-blue-600 font-bold">un</span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block mb-1">
                      Tara Total (Tubetes)
                    </span>
                    <div className="flex items-baseline gap-1.5">
                      <strong className="text-2xl font-black text-slate-700">
                        {taraTotal.toLocaleString("pt-BR", {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                      </strong>
                      <span className="text-xs text-slate-500 font-semibold">kg</span>
                    </div>
                  </div>
                )}

                <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-xl shadow-2xs">
                  <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider block mb-1">
                    Peso Líquido Acabado
                  </span>
                  <div className="flex items-baseline gap-1.5">
                    <strong className="text-2xl font-black text-emerald-700">
                      {pesoLiquidoTotal.toLocaleString("pt-BR", {
                        minimumFractionDigits: 1,
                        maximumFractionDigits: 1,
                      })}
                    </strong>
                    <span className="text-xs text-emerald-600 font-bold">kg</span>
                  </div>
                </div>
              </div>

              {/* TABELA DE BOBINAS / FORMATO IDÊNTICO À FOLHA DE ANOTAÇÕES */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                {/* CABEÇALHO DA TABELA E ALTERNÂNCIA DE MODO */}
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-800 uppercase">
                      {isCorteSolda ? "Volumes Apontados no Palete" : "Bobinas Apontadas no Palete"} ({itens.length})
                    </span>
                    {itens.length > 0 && (
                      <span className="text-[11px] text-slate-500 font-medium">
                        · Média: {(pesoLiquidoTotal / itens.length).toFixed(1)} kg/{isCorteSolda ? "vol" : "bobina"}
                        {isCorteSolda && totalUnidades > 0 && ` · Total: ${totalUnidades.toLocaleString("pt-BR")} un`}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setViewMode("romaneio-grid")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded ${
                        viewMode === "romaneio-grid"
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                      }`}
                    >
                      Grade Romaneio (1 a 80)
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("lista")}
                      className={`px-2.5 py-1 text-xs font-semibold rounded ${
                        viewMode === "lista"
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
                      }`}
                    >
                      Lista Detalhada
                    </button>
                    {itens.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm("Deseja realmente limpar todas as bobinas deste palete?")) {
                            setItens([]);
                          }
                        }}
                        className="p-1 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded"
                        title="Limpar bobinas"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {itens.length === 0 ? (
                  <div className="py-12 text-center text-slate-400 space-y-2">
                    <Scale className="w-8 h-8 mx-auto text-slate-300 stroke-[1.5]" />
                    <p className="text-xs font-semibold text-slate-600">
                      {isCorteSolda ? "Nenhum volume pesado neste palete ainda" : "Nenhuma bobina pesada neste palete ainda"}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {isCorteSolda
                        ? "Pese o primeiro volume na balança, informe o peso e as unidades no campo acima"
                        : "Pese a primeira bobina na balança e digite o peso bruto no campo acima"}
                    </p>
                  </div>
                ) : viewMode === "romaneio-grid" ? (
                  /* GRADE DUPLA 1-40 E 41-80 (IDÊNTICA À FOLHA FORPACK) */
                  <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[460px] xl:max-h-[540px] overflow-y-auto">
                    {/* COLUNA ESQUERDA: 1 A 40 */}
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-bold text-[10px] uppercase border-b border-slate-200">
                          <tr>
                            <th className="py-1.5 px-2.5 w-16 text-center">{isCorteSolda ? "VOLUME" : "QUANTIDADE"}</th>
                            {isCorteSolda ? (
                              <>
                                <th className="py-1.5 px-2.5 text-right">PESO LÍQUIDO</th>
                                <th className="py-1.5 px-2.5 text-right">UNIDADE</th>
                              </>
                            ) : (
                              <>
                                <th className="py-1.5 px-2.5 text-right">PESO BRUTO</th>
                                <th className="py-1.5 px-2.5 text-right">PESO LÍQUIDO</th>
                              </>
                            )}
                            <th className="py-1.5 px-1.5 w-14 text-center">AÇÃO</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                          {Array.from({ length: 40 }).map((_, idx) => {
                            const pos = idx + 1;
                            const item = itens.find((i) => i.posicao === pos);
                            return (
                              <tr
                                key={pos}
                                className={item ? "bg-white hover:bg-blue-50/50" : "bg-slate-50/40 text-slate-300"}
                              >
                                <td className="py-1 px-2.5 text-center font-bold text-slate-500">
                                  {pos}
                                </td>
                                {isCorteSolda ? (
                                  <>
                                    <td className="py-1 px-2.5 text-right font-bold text-slate-800">
                                      {item ? item.pesoLiquido.toFixed(1) : "—"}
                                    </td>
                                    <td className="py-1 px-2.5 text-right font-bold text-blue-700">
                                      {item && item.quantidadeUnidades != null
                                        ? item.quantidadeUnidades.toLocaleString("pt-BR")
                                        : "—"}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-1 px-2.5 text-right font-semibold text-slate-800">
                                      {item ? item.pesoBruto.toFixed(1) : "—"}
                                    </td>
                                    <td className="py-1 px-2.5 text-right font-bold text-blue-700">
                                      {item ? item.pesoLiquido.toFixed(1) : "—"}
                                    </td>
                                  </>
                                )}
                                <td className="py-1 px-1 text-center">
                                  {item && (
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedBobinaForLabel({
                                            posicao: item.posicao,
                                            pesoBruto: item.pesoBruto,
                                            tara: item.tara,
                                            pesoLiquido: item.pesoLiquido,
                                            codigoBobina: item.codigoBobina,
                                            horario: item.horario,
                                            quantidadeUnidades: item.quantidadeUnidades,
                                          });
                                          setZebraModalOpen(true);
                                        }}
                                        className="text-slate-400 hover:text-blue-600 transition"
                                        title={`Imprimir etiqueta Zebra do volume #${pos}`}
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveItem(item.posicao)}
                                        className="text-slate-400 hover:text-rose-600 transition"
                                        title="Remover volume"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* COLUNA DIREITA: 41 A 80 */}
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-100 text-slate-700 font-bold text-[10px] uppercase border-b border-slate-200">
                          <tr>
                            <th className="py-1.5 px-2.5 w-16 text-center">{isCorteSolda ? "VOLUME" : "QUANTIDADE"}</th>
                            {isCorteSolda ? (
                              <>
                                <th className="py-1.5 px-2.5 text-right">PESO LÍQUIDO</th>
                                <th className="py-1.5 px-2.5 text-right">UNIDADE</th>
                              </>
                            ) : (
                              <>
                                <th className="py-1.5 px-2.5 text-right">PESO BRUTO</th>
                                <th className="py-1.5 px-2.5 text-right">PESO LÍQUIDO</th>
                              </>
                            )}
                            <th className="py-1.5 px-1.5 w-14 text-center">AÇÃO</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                          {Array.from({ length: 40 }).map((_, idx) => {
                            const pos = idx + 41;
                            const item = itens.find((i) => i.posicao === pos);
                            return (
                              <tr
                                key={pos}
                                className={item ? "bg-white hover:bg-blue-50/50" : "bg-slate-50/40 text-slate-300"}
                              >
                                <td className="py-1 px-2.5 text-center font-bold text-slate-500">
                                  {pos}
                                </td>
                                {isCorteSolda ? (
                                  <>
                                    <td className="py-1 px-2.5 text-right font-bold text-slate-800">
                                      {item ? item.pesoLiquido.toFixed(1) : "—"}
                                    </td>
                                    <td className="py-1 px-2.5 text-right font-bold text-blue-700">
                                      {item && item.quantidadeUnidades != null
                                        ? item.quantidadeUnidades.toLocaleString("pt-BR")
                                        : "—"}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-1 px-2.5 text-right font-semibold text-slate-800">
                                      {item ? item.pesoBruto.toFixed(1) : "—"}
                                    </td>
                                    <td className="py-1 px-2.5 text-right font-bold text-blue-700">
                                      {item ? item.pesoLiquido.toFixed(1) : "—"}
                                    </td>
                                  </>
                                )}
                                <td className="py-1 px-1 text-center">
                                  {item && (
                                    <div className="flex items-center justify-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedBobinaForLabel({
                                            posicao: item.posicao,
                                            pesoBruto: item.pesoBruto,
                                            tara: item.tara,
                                            pesoLiquido: item.pesoLiquido,
                                            codigoBobina: item.codigoBobina,
                                            horario: item.horario,
                                            quantidadeUnidades: item.quantidadeUnidades,
                                          });
                                          setZebraModalOpen(true);
                                        }}
                                        className="text-slate-400 hover:text-blue-600 transition"
                                        title={`Imprimir etiqueta Zebra do volume #${pos}`}
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveItem(item.posicao)}
                                        className="text-slate-400 hover:text-rose-600 transition"
                                        title="Remover volume"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  /* LISTA DETALHADA SEQUENCIAL */
                  <div className="max-h-[460px] xl:max-h-[540px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-700 font-bold text-[10px] uppercase border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="py-2 px-3"># VOL</th>
                          <th className="py-2 px-3">CÓDIGO</th>
                          <th className="py-2 px-3">HORÁRIO</th>
                          {isCorteSolda ? (
                            <>
                              <th className="py-2 px-3 text-right">PESO (KG)</th>
                              <th className="py-2 px-3 text-right">UNIDADES (QTD)</th>
                            </>
                          ) : (
                            <>
                              <th className="py-2 px-3 text-right">PESO BRUTO (KG)</th>
                              <th className="py-2 px-3 text-right">TARA (KG)</th>
                              <th className="py-2 px-3 text-right">PESO LÍQUIDO (KG)</th>
                            </>
                          )}
                          <th className="py-2 px-3 text-center">AÇÃO</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono">
                        {itens.map((item) => (
                          <tr key={item.posicao} className="hover:bg-slate-50 transition">
                            <td className="py-2 px-3 font-bold text-slate-800">
                              #{item.posicao}
                            </td>
                            <td className="py-2 px-3 text-slate-600 font-sans">
                              {item.codigoBobina || `BOB-${item.posicao}`}
                            </td>
                            <td className="py-2 px-3 text-slate-500 font-sans">
                              {item.horario || "—"}
                            </td>
                            {isCorteSolda ? (
                              <>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={item.pesoLiquido}
                                    onChange={(e) =>
                                      handleUpdateItemWeight(item.posicao, e.target.value)
                                    }
                                    className="w-20 text-right bg-white border border-slate-200 rounded px-1.5 py-0.5 font-bold text-slate-900"
                                  />
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    step="1"
                                    value={item.quantidadeUnidades ?? ""}
                                    onChange={(e) =>
                                      handleUpdateItemUnits(item.posicao, e.target.value)
                                    }
                                    placeholder="0"
                                    className="w-24 text-right bg-white border border-blue-200 rounded px-1.5 py-0.5 font-bold text-blue-700"
                                  />
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    step="0.1"
                                    value={item.pesoBruto}
                                    onChange={(e) =>
                                      handleUpdateItemWeight(item.posicao, e.target.value)
                                    }
                                    className="w-20 text-right bg-white border border-slate-200 rounded px-1.5 py-0.5 font-bold text-slate-900"
                                  />
                                </td>
                                <td className="py-2 px-3 text-right text-slate-500">
                                  {item.tara.toFixed(1)}
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-emerald-600">
                                  {item.pesoLiquido.toFixed(1)}
                                </td>
                              </>
                            )}
                            <td className="py-2 px-3 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedBobinaForLabel({
                                      posicao: item.posicao,
                                      pesoBruto: item.pesoBruto,
                                      tara: item.tara,
                                      pesoLiquido: item.pesoLiquido,
                                      codigoBobina: item.codigoBobina,
                                      horario: item.horario,
                                      quantidadeUnidades: item.quantidadeUnidades,
                                    });
                                    setZebraModalOpen(true);
                                  }}
                                  className="p-1 text-slate-400 hover:text-blue-600 rounded transition"
                                  title={`Imprimir etiqueta Zebra do volume #${item.posicao}`}
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.posicao)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded transition"
                                  title="Remover volume"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* RODAPÉ DE TOTAIS DA FOLHA */}
                <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
                  <span className="font-bold text-slate-600">
                    {isCorteSolda ? "TOTAL DE VOLUMES:" : "TOTAL DE BOBINAS:"} <strong className="text-slate-900">{itens.length}</strong>
                  </span>
                  <div className="flex items-center gap-6">
                    {isCorteSolda ? (
                      <>
                        <span>
                          TOTAL UNIDADES:{" "}
                          <strong className="text-blue-700">{totalUnidades.toLocaleString("pt-BR")} UN</strong>
                        </span>
                        <span className="text-sm bg-emerald-100 text-emerald-800 px-3 py-1 rounded-md font-bold">
                          PESO LÍQUIDO: {pesoLiquidoTotal.toFixed(1)} kg
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          PESO BRUTO:{" "}
                          <strong className="text-slate-900">{pesoBrutoTotal.toFixed(1)} kg</strong>
                        </span>
                        <span>
                          TARA TOTAL:{" "}
                          <strong className="text-slate-600">{taraTotal.toFixed(1)} kg</strong>
                        </span>
                        <span className="text-sm bg-emerald-100 text-emerald-800 px-3 py-1 rounded-md font-bold">
                          PESO LÍQUIDO: {pesoLiquidoTotal.toFixed(1)} kg
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* OBSERVAÇÕES */}
              <div>
                <label className="text-xs font-bold text-slate-700 uppercase tracking-wide block mb-1">
                  Observações do Palete / Romaneio
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Ex: Palete com cantoneiras de papelão, filme estirável reforçado, lote especial..."
                  className="w-full bg-white border border-slate-300 rounded-md px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          </div>
        </div>

        {/* RODAPÉ FIXO DE AÇÕES COM BOTÕES GRANDES E DE FÁCIL ACESSO OPERACIONAL */}
        <div className="bg-slate-50 px-6 py-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0 shadow-lg">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            {(initialPalete || itens.length > 0) && onDeletePalete && (
              <button
                type="button"
                onClick={async () => {
                  if (confirm("Tem certeza que deseja excluir este palete e todas as suas bobinas?")) {
                    setSaving(true);
                    try {
                      const targetId = initialPalete?.id || paleteId;
                      if (targetId) {
                        await onDeletePalete(targetId);
                        try {
                          localStorage.removeItem(getTenantStorageKey(`forpack_draft_palete_${targetId}`));
                        } catch {}
                      }
                      onClose();
                    } catch (e) {
                      setErrorMsg("Erro ao excluir palete.");
                    } finally {
                      setSaving(false);
                    }
                  }
                }}
                disabled={saving}
                className="px-4 py-3 text-xs font-semibold text-rose-600 hover:bg-rose-50 rounded-xl border border-rose-200 transition cursor-pointer"
              >
                {isLoteSetor ? "Excluir Lote" : "Excluir Palete"}
              </button>
            )}
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving}
              className="px-5 py-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
            >
              {isLoteSetor ? "Salvar Lote em Aberto" : "Salvar em Montagem"}
            </button>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={handleSafeClose}
              className="px-5 py-3 text-xs font-semibold text-slate-600 hover:text-slate-800 transition cursor-pointer"
            >
              Cancelar
            </button>

            {status === "FECHADO" || initialPalete?.status === "FECHADO" ? (
              <button
                type="button"
                onClick={() => {
                  const paleteAtual = buildPaleteObject(itens, "FECHADO");
                  printOfficialRomaneio(paleteAtual);
                  onClose();
                }}
                disabled={saving}
                className="px-7 py-3.5 bg-slate-800 hover:bg-slate-700 active:scale-98 text-white rounded-xl text-sm font-black shadow-lg hover:shadow-slate-700/25 transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
                title="Palete já fechado. Reimprime o Romaneio Oficial sem criar novos lançamentos de produção."
              >
                <Printer className="w-5 h-5 text-amber-400" />
                <span>Reimprimir Romaneio (Sem duplicar)</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCloseAndPrint}
                disabled={saving || isClosingRef.current || itens.length === 0}
                className={`px-7 py-3.5 active:scale-98 text-white rounded-xl text-sm font-black shadow-lg transition flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50 ${
                  isLoteSetor
                    ? "bg-amber-600 hover:bg-amber-500 hover:shadow-amber-500/25"
                    : "bg-blue-600 hover:bg-blue-500 hover:shadow-blue-500/25"
                }`}
              >
                <Printer className="w-5 h-5" />
                <span>
                  {isExtrusao
                    ? "Fechar Lote de Extrusão & Imprimir Romaneio"
                    : isLaminacao
                    ? "Fechar Lote de Laminação & Imprimir Romaneio"
                    : isImpressao
                    ? "Fechar Lote de Impressão & Imprimir Romaneio"
                    : "Fechar Palete & Imprimir Romaneio"}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* MODAL DE ETIQUETA ZEBRA (BOBINAS INDIVIDUAIS OU EM LOTE) */}
        {zebraModalOpen && (
          <EtiquetaZebraModal
            isOpen={zebraModalOpen}
            onClose={() => {
              setZebraModalOpen(false);
              setSelectedBobinaForLabel(null);
            }}
            order={selectedOrder}
            palete={buildPaleteObject()}
            singleBobina={selectedBobinaForLabel}
            allBobinas={itens.map((it) => ({
              posicao: it.posicao,
              codigoBobina: it.codigoBobina,
              pesoBruto: it.pesoBruto,
              tara: it.tara,
              pesoLiquido: it.pesoLiquido,
              horario: it.horario,
              quantidadeUnidades: it.quantidadeUnidades,
            }))}
          />
        )}
      </div>
    </div>
  );
}

/**
 * Função utilitária global para imprimir o Romaneio Oficial de Palete Forpack
 * Renderiza em um iframe isolado para não poluir o DOM e chama window.print().
 */
export function printOfficialRomaneio(palete: PaleteRomaneio) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  document.body.appendChild(frame);
  const printWindow = frame.contentWindow;
  const printDoc = frame.contentDocument;
  if (!printWindow || !printDoc) {
    frame.remove();
    window.print();
    return;
  }

  const isCorteSolda =
    (palete.setor || "").toUpperCase().includes("CORTE") ||
    (palete.setor || "").toUpperCase().includes("SOLDA");

  // Prepara as linhas de 1 a 40 e 41 a 80
  const col1Rows: { pos: number; val1: string; val2: string }[] = [];
  for (let i = 1; i <= 40; i++) {
    const item = palete.itens.find((it) => it.posicao === i);
    if (isCorteSolda) {
      col1Rows.push({
        pos: i,
        val1: item ? item.pesoLiquido.toFixed(1).replace(".", ",") : "",
        val2: item && item.quantidadeUnidades != null ? item.quantidadeUnidades.toLocaleString("pt-BR") : "",
      });
    } else {
      col1Rows.push({
        pos: i,
        val1: item ? item.pesoBruto.toFixed(1).replace(".", ",") : "",
        val2: item ? item.pesoLiquido.toFixed(1).replace(".", ",") : "",
      });
    }
  }

  const col2Rows: { pos: number; val1: string; val2: string }[] = [];
  for (let i = 41; i <= 80; i++) {
    const item = palete.itens.find((it) => it.posicao === i);
    if (isCorteSolda) {
      col2Rows.push({
        pos: i,
        val1: item ? item.pesoLiquido.toFixed(1).replace(".", ",") : "",
        val2: item && item.quantidadeUnidades != null ? item.quantidadeUnidades.toLocaleString("pt-BR") : "",
      });
    } else {
      col2Rows.push({
        pos: i,
        val1: item ? item.pesoBruto.toFixed(1).replace(".", ",") : "",
        val2: item ? item.pesoLiquido.toFixed(1).replace(".", ",") : "",
      });
    }
  }

  printDoc.open();
  printDoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Romaneio Palete ${palete.numeroPalete}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 8mm 10mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    }
    body {
      margin: 0;
      padding: 0;
      color: #000;
      background: #fff;
      font-size: 11px;
    }
    .sheet {
      width: 100%;
      border: 2px solid #000;
      padding: 6px;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #000;
      padding-bottom: 6px;
      margin-bottom: 6px;
    }
    .logo-area {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .logo-badge {
      background: #000;
      color: #fff;
      font-size: 16px;
      font-weight: 900;
      padding: 4px 8px;
      border-radius: 4px;
    }
    .logo-text {
      font-size: 18px;
      font-weight: 900;
      letter-spacing: -0.5px;
    }
    .company-info {
      text-align: right;
      font-size: 9.5px;
      line-height: 1.3;
    }
    .company-name {
      font-weight: 900;
      font-size: 11px;
    }
    .title-bar {
      background: #000;
      color: #fff;
      text-align: center;
      font-size: 13px;
      font-weight: 900;
      letter-spacing: 1px;
      padding: 4px;
      margin-bottom: 6px;
      text-transform: uppercase;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr;
      gap: 4px;
      border: 1.5px solid #000;
      padding: 6px;
      margin-bottom: 6px;
      background: #fdfdfd;
    }
    .info-item {
      font-size: 9.5px;
      line-height: 1.4;
    }
    .info-item strong {
      font-size: 10.5px;
    }
    .tables-container {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 6px;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.5px;
    }
    th, td {
      border: 1px solid #444;
      padding: 2.2px 4px;
    }
    th {
      background: #e6e6e6;
      font-weight: 900;
      text-align: center;
      font-size: 9px;
      letter-spacing: 0.3px;
    }
    td.col-qty {
      width: 24%;
      text-align: center;
      font-weight: 800;
      background: #f7f7f7;
    }
    td.col-val {
      width: 38%;
      text-align: right;
      font-family: monospace, Courier;
      font-size: 10px;
    }
    .totals-box {
      border: 2px solid #000;
      background: #f3f3f3;
      padding: 6px 10px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 8px;
    }
    .tot-item {
      font-size: 11px;
      font-weight: 800;
    }
    .tot-item-big {
      font-size: 15px;
      font-weight: 900;
      background: #000;
      color: #fff;
      padding: 4px 10px;
      border-radius: 4px;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
      margin-top: 10px;
      padding-top: 6px;
    }
    .sig-line {
      border-top: 1px solid #000;
      text-align: center;
      font-size: 8.5px;
      padding-top: 3px;
      font-weight: bold;
    }
    .barcode-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1px dashed #888;
      padding-top: 4px;
      margin-top: 6px;
      font-size: 8px;
      color: #555;
    }
    .barcode-display {
      font-family: monospace;
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 2px;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div class="logo-area">
        ${
          getActiveTenantBranding().logoDataUrl
            ? `<img src="${getActiveTenantBranding().logoDataUrl}" alt="${getActiveTenantBranding().nomeFantasia}" style="width:34px;height:34px;object-fit:contain;border-radius:4px;" />`
            : `<div class="logo-badge">${getActiveTenantBranding().sigla || "FP"}</div>`
        }
        <div>
          <div class="logo-text">${getActiveTenantBranding().marcaEtiqueta || getActiveTenantBranding().nomeFantasia}</div>
          <div style="font-size: 7.5px; font-weight: bold; color: #555;">${getActiveTenantBranding().subtitulo || "INDÚSTRIA DE EMBALAGENS"}</div>
        </div>
      </div>
      <div class="company-info">
        <div class="company-name">${getActiveTenantBranding().razaoSocial || getActiveTenantBranding().nomeFantasia}</div>
        ${getActiveTenantBranding().endereco ? `<div>${getActiveTenantBranding().endereco}</div>` : ""}
        ${getActiveTenantBranding().cnpj ? `<div>CNPJ: ${getActiveTenantBranding().cnpj}</div>` : ""}
      </div>
    </div>

    <div class="title-bar">
      ${
        (palete.setor || "").toUpperCase().includes("EXTRUS")
          ? "ROMANEIO DE BOBINAS SEMI-ACABADAS · EXTRUSÃO"
          : (palete.setor || "").toUpperCase().includes("LAMIN")
          ? "ROMANEIO DE BOBINAS SEMI-ACABADAS · LAMINAÇÃO"
          : (palete.setor || "").toUpperCase().includes("IMPRESS")
          ? "ROMANEIO DE BOBINAS SEMI-ACABADAS · IMPRESSÃO"
          : isCorteSolda
          ? "ROMANEIO DE PALETE · CORTE E SOLDA (PRODUTO ACABADO)"
          : "ROMANEIO DE PALETE · PRODUTO ACABADO"
      }
    </div>

    <div class="info-grid">
      <div class="info-item">
        <div>${((palete.setor || '').toUpperCase().includes('EXTRUS') || (palete.setor || '').toUpperCase().includes('LAMIN') || (palete.setor || '').toUpperCase().includes('IMPRESS')) ? 'LOTE / PALETE:' : 'PALETE:'} <strong>${palete.numeroPalete}</strong></div>
        <div>CLIENTE: <strong>${palete.cliente}</strong></div>
        <div>PRODUTO: <strong>${palete.descricaoItem}</strong></div>
      </div>
      <div class="info-item">
        <div>OP: <strong>#${palete.numeroOp || palete.opId}</strong></div>
        <div>MÁQUINA: <strong>${palete.maquinaNome || palete.maquinaId}</strong></div>
        <div>SETOR: <strong>${palete.setor}</strong></div>
        ${palete.setorDestino ? `<div>DESTINO: <strong>${getFullSectorDestinoName(palete.setorDestino)}</strong></div>` : ""}
      </div>
      <div class="info-item">
        <div>DATA: <strong>${palete.data ? new Date(palete.data + "T12:00:00").toLocaleDateString("pt-BR") : new Date().toLocaleDateString("pt-BR")}</strong></div>
        <div>TURNO: <strong>${palete.turno || "1º Turno"}</strong></div>
        <div>OPERADOR: <strong>${palete.operador || "—"}</strong></div>
        ${palete.medidas ? `<div>MEDIDAS: <strong>${palete.medidas}</strong></div>` : (palete.auxiliar ? `<div>AUXILIAR: <strong>${palete.auxiliar}</strong></div>` : "")}
      </div>
    </div>

    <div class="tables-container">
      <!-- BLOCO 1: 1 A 40 -->
      <table>
        <thead>
          <tr>
            <th class="col-qty">${isCorteSolda ? "VOLUME" : "QUANTIDADE"}</th>
            <th class="col-val">${isCorteSolda ? "PESO LIQUIDO" : "PESO BRUTO"}</th>
            <th class="col-val">${isCorteSolda ? "UNIDADE" : "PESO LIQUIDO"}</th>
          </tr>
        </thead>
        <tbody>
          ${col1Rows
            .map(
              (r) => `<tr>
            <td class="col-qty">${r.pos}</td>
            <td class="col-val">${r.val1}</td>
            <td class="col-val">${r.val2}</td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>

      <!-- BLOCO 2: 41 A 80 -->
      <table>
        <thead>
          <tr>
            <th class="col-qty">${isCorteSolda ? "VOLUME" : "QUANTIDADE"}</th>
            <th class="col-val">${isCorteSolda ? "PESO LIQUIDO" : "PESO BRUTO"}</th>
            <th class="col-val">${isCorteSolda ? "UNIDADE" : "PESO LIQUIDO"}</th>
          </tr>
        </thead>
        <tbody>
          ${col2Rows
            .map(
              (r) => `<tr>
            <td class="col-qty">${r.pos}</td>
            <td class="col-val">${r.val1}</td>
            <td class="col-val">${r.val2}</td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>

    <!-- TOTAIS DO PALETE (IDÊNTICO AO RODAPÉ DA FOLHA) -->
    <div class="totals-box">
      <div class="tot-item">
        VOLUMES: <strong>${palete.totalVolumes} ${isCorteSolda ? "volumes" : "bobinas"}</strong>
      </div>
      ${
        isCorteSolda
          ? `<div class="tot-item">TOTAL UNIDADES: <strong>${(palete.totalUnidades || 0).toLocaleString("pt-BR")} UN</strong></div>`
          : `<div class="tot-item">PESO BRUTO: <strong>${palete.pesoBrutoTotal.toFixed(1).replace(".", ",")} KG</strong></div>
             <div class="tot-item">TARA TOTAL (${palete.taraPadraoTubete.toFixed(1).replace(".", ",")} kg/tub): <strong>${palete.taraTotal.toFixed(1).replace(".", ",")} KG</strong></div>`
      }
      <div class="tot-item-big">
        PESO LÍQUIDO: ${palete.pesoLiquidoTotal.toFixed(1).replace(".", ",")} KG
      </div>
    </div>

    <!-- ASSINATURAS E EXPEDIÇÃO -->
    <div class="signatures">
      <div>
        <div style="height: 18px;"></div>
        <div class="sig-line">OPERADOR / AUXILIAR</div>
      </div>
      <div>
        <div style="height: 18px;"></div>
        <div class="sig-line">CONFERÊNCIA EXPEDIÇÃO / ESTOQUE</div>
      </div>
      <div>
        <div style="height: 18px;"></div>
        <div class="sig-line">SUPERVISÃO / PCP</div>
      </div>
    </div>

    <div class="barcode-row">
      <span class="barcode-display">*${palete.numeroPalete}*</span>
      <span>${getActiveTenantBranding().nomeFantasia} ${getActiveTenantBranding().subtitulo} · EMISSÃO: ${new Date().toLocaleString("pt-BR")}</span>
      <span>STATUS: ${palete.status}</span>
    </div>
  </div>
</body>
</html>`);
  printDoc.close();

  setTimeout(() => {
    printWindow.focus();
    printWindow.print();
    setTimeout(() => {
      frame.remove();
    }, 2000);
  }, 400);
}
