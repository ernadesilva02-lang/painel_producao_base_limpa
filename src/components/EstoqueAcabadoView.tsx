import React, { useEffect, useMemo, useState } from "react";
import {
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  MapPin,
  PackageCheck,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import {
  MovimentacaoEstoque,
  Order,
  ProdutoAcabadoLote,
  StatusProdutoAcabado,
  StatusQualidadeAcabado,
} from "../types/forpack";
import {
  deleteProdutoAcabado,
  loadMovimentacoesEstoque,
  loadProdutosAcabados,
} from "../services/supabaseApi";
import {
  atualizarLoteAcabado,
  expedirProdutoAcabado,
  printExpedicaoRomaneio,
  printFinishedLotLabel,
  registrarEntradaManualAcabado,
} from "../services/finishedGoodsService";

interface EstoqueAcabadoViewProps {
  orders: Order[];
  clients: string[];
  products: string[];
  currentUserName: string;
  canManage: boolean;
  canDelete?: boolean;
  onNotify?: (msg: string, type?: "success" | "error") => void;
}

type ViewTab = "saldo" | "historico";
type StatusFilter = "ESTOQUE" | "DISPONIVEL" | "PARCIAL_RESERVADO" | "AGUARDANDO" | "EXPEDIDO" | "TODOS";

const STATUS_META: Record<
  StatusProdutoAcabado,
  { label: string; dot: string; box: string }
> = {
  DISPONIVEL: {
    label: "Disponível",
    dot: "bg-emerald-500",
    box: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  PARCIAL: {
    label: "Saldo Parcial",
    dot: "bg-blue-500",
    box: "bg-blue-50 text-blue-800 border-blue-200",
  },
  RESERVADO: {
    label: "Reservado",
    dot: "bg-indigo-500",
    box: "bg-indigo-50 text-indigo-800 border-indigo-200",
  },
  AGUARDANDO_LIBERACAO: {
    label: "Aguardando Laudo",
    dot: "bg-amber-500",
    box: "bg-amber-50 text-amber-800 border-amber-200",
  },
  EXPEDIDO: {
    label: "Expedido Total",
    dot: "bg-slate-400",
    box: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const QUALIDADE_META: Record<
  StatusQualidadeAcabado,
  { label: string; text: string }
> = {
  LIBERADO: { label: "CQ Liberado", text: "text-emerald-700" },
  LIBERADO_COM_RESSALVA: { label: "Com Ressalva", text: "text-amber-700" },
  PENDENTE: { label: "CQ Pendente", text: "text-amber-700" },
  REPROVADO: { label: "CQ Reprovado", text: "text-rose-700" },
};

const ORIGEM_LABEL: Record<string, string> = {
  PALETE_FINAL: "Palete Final",
  FECHAMENTO_OP: "Fechamento OP",
  MANUAL: "Entrada Manual",
};

function fmtKg(val?: number | null): string {
  return `${Number(val || 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  })} kg`;
}

function fmtDateBr(iso?: string | null): string {
  if (!iso) return "—";
  const clean = iso.slice(0, 10);
  const parts = clean.split("-");
  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
  return iso;
}

export function EstoqueAcabadoView({
  orders,
  clients,
  products,
  currentUserName,
  canManage,
  canDelete = false,
  onNotify,
}: EstoqueAcabadoViewProps) {
  const [lots, setLots] = useState<ProdutoAcabadoLote[]>([]);
  const [movements, setMovements] = useState<MovimentacaoEstoque[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [viewTab, setViewTab] = useState<ViewTab>("saldo");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ESTOQUE");
  const [clientFilter, setClientFilter] = useState<string>("TODOS");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  // Modal: Entrada Manual
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [mOrderId, setMOrderId] = useState("");
  const [mCliente, setMCliente] = useState("");
  const [mProduto, setMProduto] = useState("");
  const [mMaterial, setMMaterial] = useState("");
  const [mNumeroOp, setMNumeroOp] = useState("");
  const [mCodigoLote, setMCodigoLote] = useState("");
  const [mPesoKg, setMPesoKg] = useState("");
  const [mVolumes, setMVolumes] = useState("1");
  const [mUnidades, setMUnidades] = useState("");
  const [mLocalizacao, setMLocalizacao] = useState("EXPEDIÇÃO · GALPÃO");
  const [mQualidade, setMQualidade] = useState<StatusQualidadeAcabado>("LIBERADO");
  const [mLaudo, setMLaudo] = useState("");
  const [mObs, setMObs] = useState("");

  // Modal: Expedição (Saída NF-e)
  const [dispatchLot, setDispatchLot] = useState<ProdutoAcabadoLote | null>(null);
  const [dBaixaTotal, setDBaixaTotal] = useState(false);
  const [dPesoKg, setDPesoKg] = useState("");
  const [dVolumes, setDVolumes] = useState("");
  const [dUnidades, setDUnidades] = useState("");
  const [dCliente, setDCliente] = useState("");
  const [dNf, setDNf] = useState("");
  const [dTransp, setDTransp] = useState("");
  const [dObs, setDObs] = useState("");
  const [lastDispatched, setLastDispatched] = useState<{
    lot: ProdutoAcabadoLote;
    movement: MovimentacaoEstoque;
  } | null>(null);

  // Modal: Gerenciar Lote (Endereço, Reserva & Qualidade)
  const [manageLot, setManageLot] = useState<ProdutoAcabadoLote | null>(null);
  const [eLocalizacao, setELocalizacao] = useState("");
  const [eReservaCliente, setEReservaCliente] = useState("");
  const [eQualidade, setEQualidade] = useState<StatusQualidadeAcabado>("LIBERADO");
  const [eLaudo, setELaudo] = useState("");
  const [eObs, setEObs] = useState("");

  const notify = (text: string, tone: "success" | "error" = "success") => {
    setFeedback({ text, tone });
    if (onNotify) onNotify(text, tone);
  };

  async function refreshData() {
    setLoading(true);
    try {
      const [loadedLots, loadedMovs] = await Promise.all([
        loadProdutosAcabados(),
        loadMovimentacoesEstoque(200),
      ]);
      setLots(loadedLots);
      setMovements(loadedMovs);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao carregar estoque acabado.", "error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refreshData();
  }, []);

  // KPIs
  const kpis = useMemo(() => {
    const activeLots = lots.filter((l) => l.status !== "EXPEDIDO" && l.peso_disponivel_kg > 0.05);
    const availableKg = activeLots
      .filter((l) => l.status === "DISPONIVEL" || l.status === "PARCIAL")
      .reduce((s, l) => s + (Number(l.peso_disponivel_kg) || 0), 0);
    const totalActiveKg = activeLots.reduce((s, l) => s + (Number(l.peso_disponivel_kg) || 0), 0);
    const totalVols = activeLots.reduce((s, l) => s + (Number(l.volumes_disponiveis) || 0), 0);
    const heldOrReserved = activeLots.filter(
      (l) => l.status === "RESERVADO" || l.status === "AGUARDANDO_LIBERACAO"
    );
    const heldKg = heldOrReserved.reduce((s, l) => s + (Number(l.peso_disponivel_kg) || 0), 0);

    const currentMonth = new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" }).slice(0, 7);
    const dispatchesMonth = movements.filter(
      (m) =>
        m.tipo_movimento === "EXPEDICAO_NF" &&
        (m.created_at || "").slice(0, 7) === currentMonth
    );
    const dispatchedKgMonth = dispatchesMonth.reduce((s, m) => s + (Number(m.quantidade) || 0), 0);

    return {
      availableKg,
      totalActiveKg,
      activeCount: activeLots.length,
      totalVols,
      heldCount: heldOrReserved.length,
      heldKg,
      dispatchedKgMonth,
      dispatchesMonthCount: dispatchesMonth.length,
    };
  }, [lots, movements]);

  const distinctClients = useMemo(() => {
    const set = new Set<string>();
    lots.forEach((l) => {
      if (l.cliente) set.add(l.cliente);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [lots]);

  const filteredLots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lots.filter((lot) => {
      if (statusFilter === "ESTOQUE" && lot.status === "EXPEDIDO") return false;
      if (statusFilter === "DISPONIVEL" && lot.status !== "DISPONIVEL") return false;
      if (statusFilter === "PARCIAL_RESERVADO" && lot.status !== "PARCIAL" && lot.status !== "RESERVADO") return false;
      if (statusFilter === "AGUARDANDO" && lot.status !== "AGUARDANDO_LIBERACAO") return false;
      if (statusFilter === "EXPEDIDO" && lot.status !== "EXPEDIDO") return false;

      if (clientFilter !== "TODOS" && lot.cliente !== clientFilter) return false;

      if (q) {
        const hay = [
          lot.codigo_lote,
          lot.numero_op,
          lot.numero_pedido,
          lot.numero_palete,
          lot.cliente,
          lot.descricao_item,
          lot.numero_laudo,
          lot.localizacao,
          lot.reservado_para_cliente,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [lots, statusFilter, clientFilter, search]);

  const dispatchMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements
      .filter((m) => m.tipo_item === "ACABADO" || m.tipo_movimento === "EXPEDICAO_NF" || m.tipo_movimento === "ENTRADA_ACABADO")
      .filter((m) => {
        if (!q) return true;
        const hay = [
          m.numero_nf,
          m.documento_referencia,
          m.cliente_destino,
          m.item_nome,
          m.transportadora,
          m.responsavel,
          m.observacao,
          m.op_id,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
  }, [movements, search]);

  const lotsById = useMemo(() => {
    const map = new Map<string, ProdutoAcabadoLote>();
    lots.forEach((l) => map.set(l.id, l));
    return map;
  }, [lots]);

  // Handlers: Entrada Manual
  const openManualModal = () => {
    setMOrderId("");
    setMCliente("");
    setMProduto("");
    setMMaterial("");
    setMNumeroOp("");
    setMCodigoLote("");
    setMPesoKg("");
    setMVolumes("1");
    setMUnidades("");
    setMLocalizacao("EXPEDIÇÃO · GALPÃO");
    setMQualidade("LIBERADO");
    setMLaudo("");
    setMObs("");
    setManualModalOpen(true);
  };

  const handlePickOrderForManual = (orderId: string) => {
    setMOrderId(orderId);
    const found = orders.find((o) => o.id === orderId);
    if (found) {
      setMCliente(found.cliente || "");
      setMProduto(found.descricaoItem || "");
      setMMaterial(found.material || "");
      setMNumeroOp(found.numeroOp || found.numeroPedido || "");
      if (found.fechamento?.laudoTecnico?.numeroLaudo) {
        setMLaudo(found.fechamento.laudoTecnico.numeroLaudo);
      }
      if (found.fechamento?.laudoTecnico?.statusLiberacao) {
        setMQualidade(found.fechamento.laudoTecnico.statusLiberacao as StatusQualidadeAcabado);
      }
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || busy) return;
    setBusy(true);
    try {
      const linkedOrder = orders.find((o) => o.id === mOrderId) || null;
      const peso = parseFloat(mPesoKg.replace(",", "."));
      const vols = parseInt(mVolumes, 10) || 1;
      const units = mUnidades ? parseInt(mUnidades.replace(/\D/g, ""), 10) : undefined;

      const created = await registrarEntradaManualAcabado({
        codigoLote: mCodigoLote,
        order: linkedOrder,
        numeroOp: mNumeroOp,
        cliente: mCliente,
        descricaoItem: mProduto,
        material: mMaterial,
        pesoKg: peso,
        volumes: vols,
        unidades: units,
        localizacao: mLocalizacao,
        statusQualidade: mQualidade,
        numeroLaudo: mLaudo,
        observacoes: mObs,
        responsavel: currentUserName,
      });

      setManualModalOpen(false);
      await refreshData();
      notify(`Lote ${created.codigo_lote} (${peso.toFixed(1)} kg) lançado no Estoque Acabado.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao registrar entrada.", "error");
    } finally {
      setBusy(false);
    }
  };

  // Handlers: Expedição / Baixa NF-e
  const openDispatchModal = (lot: ProdutoAcabadoLote) => {
    setDispatchLot(lot);
    setDBaixaTotal(true);
    setDPesoKg(String(lot.peso_disponivel_kg));
    setDVolumes(String(lot.volumes_disponiveis));
    setDUnidades(lot.unidades_disponiveis != null ? String(lot.unidades_disponiveis) : "");
    setDCliente(lot.reservado_para_cliente || lot.cliente);
    setDNf("");
    setDTransp("");
    setDObs("");
  };

  const handleConfirmDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchLot || !canManage || busy) return;
    setBusy(true);
    try {
      const peso = dBaixaTotal
        ? dispatchLot.peso_disponivel_kg
        : parseFloat(dPesoKg.replace(",", ".")) || 0;
      const vols = dBaixaTotal
        ? dispatchLot.volumes_disponiveis
        : parseInt(dVolumes, 10) || 0;
      const units =
        dispatchLot.unidades_disponiveis != null
          ? dBaixaTotal
            ? dispatchLot.unidades_disponiveis
            : parseInt(dUnidades.replace(/\D/g, ""), 10) || 0
          : undefined;

      const res = await expedirProdutoAcabado({
        lote: dispatchLot,
        pesoKg: peso,
        volumes: vols,
        unidades: units,
        baixaTotal: dBaixaTotal,
        clienteDestino: dCliente,
        numeroNf: dNf,
        transportadora: dTransp,
        observacao: dObs,
        responsavel: currentUserName,
      });

      setDispatchLot(null);
      setLastDispatched({ lot: res.updatedLot, movement: res.movement });
      await refreshData();
      notify(
        `Expedição NF ${dNf.trim()} confirmada (${peso.toFixed(1)} kg · ${vols} vol).`,
        "success"
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao registrar expedição.", "error");
    } finally {
      setBusy(false);
    }
  };

  // Handlers: Gerenciar Lote
  const openManageModal = (lot: ProdutoAcabadoLote) => {
    setManageLot(lot);
    setELocalizacao(lot.localizacao || "");
    setEReservaCliente(lot.reservado_para_cliente || "");
    setEQualidade(lot.status_qualidade);
    setELaudo(lot.numero_laudo || "");
    setEObs(lot.observacoes || "");
  };

  const handleSaveManage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manageLot || !canManage || busy) return;
    setBusy(true);
    try {
      await atualizarLoteAcabado(
        manageLot,
        {
          localizacao: eLocalizacao,
          reservado_para_cliente: eReservaCliente,
          status_qualidade: eQualidade,
          numero_laudo: eLaudo,
          observacoes: eObs,
        },
        currentUserName
      );
      setManageLot(null);
      await refreshData();
      notify(`Lote ${manageLot.codigo_lote} atualizado.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao atualizar lote.", "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteLot = async (lot: ProdutoAcabadoLote) => {
    if (!canDelete || busy) return;
    setBusy(true);
    try {
      await deleteProdutoAcabado(lot.id);
      await refreshData();
      notify(`Lote ${lot.codigo_lote} removido do inventário.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : "Erro ao excluir lote.", "error");
    } finally {
      setBusy(false);
    }
  };

  const lotTimeline = useMemo(() => {
    if (!manageLot) return [];
    return movements.filter(
      (m) =>
        m.lote_acabado_id === manageLot.id ||
        m.item_id === manageLot.id ||
        m.documento_referencia === manageLot.codigo_lote
    );
  }, [manageLot, movements]);

  return (
    <div className="space-y-4">
      {/* KPI Header Strip (4 cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Peso Disponível</span>
            <PackageCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {fmtKg(kpis.availableKg)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Total em galpão: {fmtKg(kpis.totalActiveKg)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Volumes / Paletes</span>
            <Boxes className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.totalVols.toLocaleString("pt-BR")} vol
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.activeCount} lote(s) com saldo ativo
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Reservados / Retidos CQ</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {fmtKg(kpis.heldKg)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.heldCount} lote(s) aguardando liberação ou embarque
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wide">
            <span>Expedido no Mês</span>
            <Truck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {fmtKg(kpis.dispatchedKgMonth)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {kpis.dispatchesMonthCount} saída(s) faturada(s) em NF-e
          </div>
        </div>
      </div>

      {/* Banner de Feedback / Impressão Rápida pós-Expedição */}
      {(feedback || lastDispatched) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
            feedback?.tone === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {feedback?.text ||
                `Saída registrada · NF ${lastDispatched?.movement.numero_nf || "—"}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {lastDispatched && (
              <button
                type="button"
                onClick={() => printExpedicaoRomaneio(lastDispatched)}
                className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir Romaneio NF-e
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setLastDispatched(null);
              }}
              className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              aria-label="Fechar aviso"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Panel */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Top Toolbar */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="flex items-center gap-1.5 bg-slate-200/70 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setViewTab("saldo")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                viewTab === "saldo"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Saldo em Galpão ({lots.length})
            </button>
            <button
              type="button"
              onClick={() => setViewTab("historico")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                viewTab === "historico"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Histórico de Expedições & Entradas ({dispatchMovements.length})
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshData}
              disabled={loading}
              className="px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Atualizar
            </button>
            {canManage && (
              <button
                type="button"
                onClick={openManualModal}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nova Entrada Manual
              </button>
            )}
          </div>
        </div>

        {/* Filters Row */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          {viewTab === "saldo" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "ESTOQUE", label: "Em Estoque" },
                  { id: "DISPONIVEL", label: "Disponíveis" },
                  { id: "PARCIAL_RESERVADO", label: "Parciais / Reservados" },
                  { id: "AGUARDANDO", label: "Aguardando Laudo" },
                  { id: "EXPEDIDO", label: "Expedidos" },
                  { id: "TODOS", label: "Todos" },
                ] as { id: StatusFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition cursor-pointer ${
                    statusFilter === tab.id
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-medium text-slate-500">
              Registro auditável de entradas de paletes, fechamentos de OP e baixas por Nota Fiscal
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {viewTab === "saldo" && (
              <select
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                className="text-xs px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-medium"
                aria-label="Filtrar por cliente"
              >
                <option value="TODOS">Todos os clientes</option>
                {distinctClients.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  viewTab === "saldo"
                    ? "Buscar lote, OP, cliente, laudo ou rua..."
                    : "Buscar NF-e, cliente, lote ou transportadora..."
                }
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg w-64 focus:bg-white focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Body Content */}
        {loading ? (
          <div className="p-8 space-y-3">
            {[1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : viewTab === "saldo" ? (
          filteredLots.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <PackageCheck className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="text-sm font-semibold text-slate-800">
                Nenhum lote encontrado neste filtro
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Os paletes fechados no setor final (Corte / Rebobinadeira) e os fechamentos técnicos de OP entram automaticamente aqui, ou você pode lançar uma entrada manual.
              </p>
              {canManage && (
                <button
                  type="button"
                  onClick={openManualModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Lançar Entrada Manual
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2.5 px-4">Lote / Rastreabilidade</th>
                    <th className="py-2.5 px-4">Cliente & Produto Acabado</th>
                    <th className="py-2.5 px-4">Endereço & Laudo CQ</th>
                    <th className="py-2.5 px-4 text-right">Saldo Disponível</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLots.map((lot) => {
                    const st = STATUS_META[lot.status] || STATUS_META.DISPONIVEL;
                    const cq = QUALIDADE_META[lot.status_qualidade] || QUALIDADE_META.PENDENTE;
                    const canExpedir =
                      canManage &&
                      lot.status !== "EXPEDIDO" &&
                      lot.peso_disponivel_kg > 0.05 &&
                      lot.status_qualidade !== "REPROVADO";

                    return (
                      <tr key={lot.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 align-top">
                          <div className="font-mono font-bold text-slate-900 text-[13px]">
                            {lot.codigo_lote}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                            {lot.numero_op ? `OP #${lot.numero_op}` : "Sem OP"}
                            {lot.numero_palete ? ` · ${lot.numero_palete}` : ""}
                            {` · ${ORIGEM_LABEL[lot.origem] || lot.origem}`}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                            Entrada: {fmtDateBr(lot.data_entrada)}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top max-w-xs">
                          <div className="font-semibold text-slate-900 truncate" title={lot.cliente}>
                            {lot.cliente}
                          </div>
                          <div className="text-slate-600 mt-0.5 line-clamp-2" title={lot.descricao_item}>
                            {lot.descricao_item}
                          </div>
                          {(lot.material || lot.medidas) && (
                            <div className="text-[11px] text-slate-400 mt-0.5 font-mono">
                              {[lot.material, lot.medidas].filter(Boolean).join(" · ")}
                            </div>
                          )}
                          {lot.reservado_para_cliente && lot.status !== "EXPEDIDO" && (
                            <div className="text-[11px] font-semibold text-indigo-700 mt-1">
                              Reservado para: {lot.reservado_para_cliente}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top">
                          <div className="flex items-center gap-1 text-slate-800 font-medium">
                            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                            <span>{lot.localizacao || "Sem endereço"}</span>
                          </div>
                          <div className={`text-[11px] font-semibold mt-1 ${cq.text}`}>
                            {cq.label}
                            {lot.numero_laudo ? ` · ${lot.numero_laudo}` : ""}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top text-right tabular-nums">
                          <div className="font-mono font-bold text-slate-900 text-sm">
                            {fmtKg(lot.peso_disponivel_kg)}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {lot.volumes_disponiveis} vol
                            {lot.unidades_disponiveis != null
                              ? ` · ${Number(lot.unidades_disponiveis).toLocaleString("pt-BR")} un`
                              : ""}
                          </div>
                          {lot.peso_disponivel_kg < lot.peso_inicial_kg - 0.1 && (
                            <div className="text-[10px] text-slate-400 font-mono">
                              Inicial: {fmtKg(lot.peso_inicial_kg)}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-semibold ${st.box}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-xs ${st.dot}`} />
                            {st.label}
                          </span>
                        </td>

                        <td className="py-3 px-4 align-top text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {canExpedir && (
                              <button
                                type="button"
                                onClick={() => openDispatchModal(lot)}
                                className="px-2.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-md flex items-center gap-1 cursor-pointer"
                                title="Dar baixa parcial ou total com NF-e"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                Expedir
                              </button>
                            )}
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openManageModal(lot)}
                                className="px-2 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-md cursor-pointer"
                                title="Editar endereço, reserva ou qualidade"
                              >
                                Gerenciar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => printFinishedLotLabel(lot)}
                              className="p-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 rounded-md cursor-pointer"
                              title="Imprimir Etiqueta do Lote"
                              aria-label="Imprimir etiqueta do lote"
                            >
                              <Tag className="w-3.5 h-3.5" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDeleteLot(lot)}
                                className="p-1.5 bg-white hover:bg-rose-50 border border-slate-200 text-slate-500 hover:text-rose-700 rounded-md cursor-pointer"
                                title="Excluir lote"
                                aria-label="Excluir lote"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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
          )
        ) : dispatchMovements.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-800">
              Nenhuma movimentação de produto acabado registrada
            </div>
            <p className="text-xs text-slate-500">
              Entradas de paletes, fechamentos de OP e baixas por NF-e aparecerão aqui em ordem cronológica.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 px-4">Data / Tipo</th>
                  <th className="py-2.5 px-4">NF-e / Documento</th>
                  <th className="py-2.5 px-4">Cliente & Produto</th>
                  <th className="py-2.5 px-4 text-right">Movimento</th>
                  <th className="py-2.5 px-4">Transportadora / Resp.</th>
                  <th className="py-2.5 px-4 text-right">Comprovante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dispatchMovements.map((mov) => {
                  const linkedLot = mov.lote_acabado_id
                    ? lotsById.get(mov.lote_acabado_id)
                    : mov.item_id
                    ? lotsById.get(mov.item_id)
                    : undefined;
                  const isExit = mov.tipo_movimento === "EXPEDICAO_NF";

                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono text-slate-700 tabular-nums">
                          {mov.created_at
                            ? new Date(mov.created_at).toLocaleString("pt-BR", {
                                day: "2-digit",
                                month: "2-digit",
                                year: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            isExit
                              ? "text-rose-700"
                              : mov.tipo_movimento === "RESERVA_ACABADO"
                              ? "text-indigo-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {isExit
                            ? "Saída NF-e"
                            : mov.tipo_movimento === "RESERVA_ACABADO"
                            ? "Reserva"
                            : "Entrada Estoque"}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top font-mono font-bold text-slate-900">
                        {mov.numero_nf ? `NF ${mov.numero_nf}` : mov.documento_referencia || "—"}
                        {linkedLot && (
                          <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                            {linkedLot.codigo_lote}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top max-w-xs">
                        <div className="font-semibold text-slate-900">
                          {mov.cliente_destino || linkedLot?.cliente || "—"}
                        </div>
                        <div className="text-slate-600 mt-0.5 truncate">
                          {mov.item_nome || linkedLot?.descricao_item || mov.observacao || "—"}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right tabular-nums">
                        <div
                          className={`font-mono font-bold ${
                            isExit ? "text-rose-700" : "text-emerald-700"
                          }`}
                        >
                          {isExit ? "-" : "+"}
                          {fmtKg(mov.quantidade)}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {mov.volumes_movimentados != null ? `${mov.volumes_movimentados} vol` : ""}
                          {mov.unidades_movimentadas != null
                            ? ` · ${Number(mov.unidades_movimentadas).toLocaleString("pt-BR")} un`
                            : ""}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="text-slate-800 font-medium">
                          {mov.transportadora || "—"}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {mov.responsavel || "Sistema"}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right">
                        {isExit && (
                          <button
                            type="button"
                            onClick={() => printExpedicaoRomaneio({ lot: linkedLot, movement: mov })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold rounded-md cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Romaneio
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* MODAL 1: NOVA ENTRADA MANUAL */}
      {manualModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-bold">Nova Entrada Manual · Produto Acabado</h3>
              </div>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManual} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Vincular Ordem de Produção (opcional)
                </label>
                <select
                  value={mOrderId}
                  onChange={(e) => handlePickOrderForManual(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
                >
                  <option value="">Entrada avulsa (sem vínculo com OP)</option>
                  {orders.slice(0, 80).map((o) => (
                    <option key={o.id} value={o.id}>
                      OP #{o.numeroOp || o.numeroPedido || o.id} · {o.cliente} · {o.descricaoItem}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Cliente *</label>
                  <input
                    required
                    list="acabado-clientes-list"
                    value={mCliente}
                    onChange={(e) => setMCliente(e.target.value)}
                    placeholder="Nome do cliente"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                  <datalist id="acabado-clientes-list">
                    {clients.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nº da OP (opcional)</label>
                  <input
                    value={mNumeroOp}
                    onChange={(e) => setMNumeroOp(e.target.value)}
                    placeholder="Ex: 9850"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">Produto Acabado *</label>
                  <input
                    required
                    list="acabado-produtos-list"
                    value={mProduto}
                    onChange={(e) => setMProduto(e.target.value)}
                    placeholder="Descrição técnica do produto"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                  <datalist id="acabado-produtos-list">
                    {products.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Código Lote (opcional)</label>
                  <input
                    value={mCodigoLote}
                    onChange={(e) => setMCodigoLote(e.target.value)}
                    placeholder="Automático"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Peso Líquido (kg) *</label>
                  <input
                    required
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={mPesoKg}
                    onChange={(e) => setMPesoKg(e.target.value)}
                    placeholder="Ex: 450.0"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Volumes / Fardos *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    value={mVolumes}
                    onChange={(e) => setMVolumes(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unidades (opcional)</label>
                  <input
                    type="number"
                    min="0"
                    value={mUnidades}
                    onChange={(e) => setMUnidades(e.target.value)}
                    placeholder="Ex: 10000"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Endereço / Rua</label>
                  <input
                    value={mLocalizacao}
                    onChange={(e) => setMLocalizacao(e.target.value)}
                    placeholder="Ex: RUA A · POS 02"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status Qualidade</label>
                  <select
                    value={mQualidade}
                    onChange={(e) => setMQualidade(e.target.value as StatusQualidadeAcabado)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-medium"
                  >
                    <option value="LIBERADO">CQ Liberado</option>
                    <option value="LIBERADO_COM_RESSALVA">Liberado c/ Ressalva</option>
                    <option value="PENDENTE">Aguardando Laudo</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nº Laudo (opcional)</label>
                  <input
                    value={mLaudo}
                    onChange={(e) => setMLaudo(e.target.value)}
                    placeholder="Ex: LAUDO-2026-01"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Observações</label>
                <input
                  value={mObs}
                  onChange={(e) => setMObs(e.target.value)}
                  placeholder="Detalhes de embalagem, turno ou inspeção"
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busy ? "Salvando..." : "Confirmar Entrada"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: EXPEDIÇÃO / BAIXA PARCIAL OU TOTAL COM NF-e */}
      {dispatchLot && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold">
                  Expedição / Baixa NF-e · {dispatchLot.codigo_lote}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDispatchLot(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-slate-900">{dispatchLot.descricao_item}</div>
                <div className="text-slate-500 font-mono">
                  Saldo disponível: <strong className="text-slate-900">{fmtKg(dispatchLot.peso_disponivel_kg)}</strong> ·{" "}
                  <strong className="text-slate-900">{dispatchLot.volumes_disponiveis} vol</strong>
                  {dispatchLot.unidades_disponiveis != null &&
                    ` · ${dispatchLot.unidades_disponiveis.toLocaleString("pt-BR")} un`}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDBaixaTotal(true);
                    setDPesoKg(String(dispatchLot.peso_disponivel_kg));
                    setDVolumes(String(dispatchLot.volumes_disponiveis));
                    setDUnidades(
                      dispatchLot.unidades_disponiveis != null
                        ? String(dispatchLot.unidades_disponiveis)
                        : ""
                    );
                  }}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    dBaixaTotal
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  Baixa Total (Zerar Lote)
                </button>
                <button
                  type="button"
                  onClick={() => setDBaixaTotal(false)}
                  className={`py-2 px-3 rounded-lg border font-semibold cursor-pointer ${
                    !dBaixaTotal
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  Baixa Parcial
                </button>
              </div>

              {!dBaixaTotal && (
                <div className="grid grid-cols-3 gap-3 bg-blue-50/50 border border-blue-200 rounded-lg p-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Peso Saída (kg) *</label>
                    <input
                      required
                      type="number"
                      step="0.1"
                      min="0.1"
                      max={dispatchLot.peso_disponivel_kg}
                      value={dPesoKg}
                      onChange={(e) => setDPesoKg(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Volumes *</label>
                    <input
                      required
                      type="number"
                      min="0"
                      max={dispatchLot.volumes_disponiveis}
                      value={dVolumes}
                      onChange={(e) => setDVolumes(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md font-mono font-bold"
                    />
                  </div>
                  {dispatchLot.unidades_disponiveis != null && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Unidades</label>
                      <input
                        type="number"
                        min="0"
                        max={dispatchLot.unidades_disponiveis}
                        value={dUnidades}
                        onChange={(e) => setDUnidades(e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-md font-mono"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cliente Destinatário *
                  </label>
                  <input
                    required
                    list="dispatch-clientes-list"
                    value={dCliente}
                    onChange={(e) => setDCliente(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-medium"
                  />
                  <datalist id="dispatch-clientes-list">
                    {clients.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Número da NF-e *
                  </label>
                  <input
                    required
                    value={dNf}
                    onChange={(e) => setDNf(e.target.value)}
                    placeholder="Ex: 48215"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Transportadora / Motorista
                  </label>
                  <input
                    value={dTransp}
                    onChange={(e) => setDTransp(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Observação Embarque</label>
                  <input
                    value={dObs}
                    onChange={(e) => setDObs(e.target.value)}
                    placeholder="Placa, doca ou coleta"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDispatchLot(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  {busy ? "Registrando..." : "Confirmar Expedição"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: GERENCIAR LOTE (ENDEREÇO, RESERVA, QUALIDADE & HISTÓRICO) */}
      {manageLot && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-blue-400" />
                <h3 className="text-sm font-bold">Gerenciar Lote · {manageLot.codigo_lote}</h3>
              </div>
              <button
                type="button"
                onClick={() => setManageLot(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveManage} className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Endereço no Galpão
                  </label>
                  <input
                    value={eLocalizacao}
                    onChange={(e) => setELocalizacao(e.target.value)}
                    placeholder="Ex: RUA B · PRATELEIRA 03"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Reservar para Cliente (vazio = livre)
                  </label>
                  <input
                    list="manage-clientes-list"
                    value={eReservaCliente}
                    onChange={(e) => setEReservaCliente(e.target.value)}
                    placeholder="Sem reserva"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                  />
                  <datalist id="manage-clientes-list">
                    {clients.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Status de Qualidade (CQ)
                  </label>
                  <select
                    value={eQualidade}
                    onChange={(e) => setEQualidade(e.target.value as StatusQualidadeAcabado)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-medium"
                  >
                    <option value="LIBERADO">CQ Liberado</option>
                    <option value="LIBERADO_COM_RESSALVA">Liberado com Ressalva</option>
                    <option value="PENDENTE">Aguardando Laudo</option>
                    <option value="REPROVADO">Reprovado / Bloqueado</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Nº do Laudo Técnico</label>
                  <input
                    value={eLaudo}
                    onChange={(e) => setELaudo(e.target.value)}
                    placeholder="Ex: LAUDO-2026-001"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={eObs}
                  onChange={(e) => setEObs(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg"
                />
              </div>

              {lotTimeline.length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <div className="font-semibold text-slate-700 uppercase text-[11px]">
                    Movimentações do Lote ({lotTimeline.length})
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {lotTimeline.map((m) => (
                      <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/50">
                        <div>
                          <div className="font-semibold text-slate-800">
                            {m.tipo_movimento === "EXPEDICAO_NF"
                              ? `Expedição ${m.numero_nf ? `NF ${m.numero_nf}` : ""} · ${m.cliente_destino || ""}`
                              : m.tipo_movimento === "RESERVA_ACABADO"
                              ? "Reserva"
                              : "Entrada em Estoque"}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {m.responsavel || "Sistema"} · {fmtDateBr(m.created_at)}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-slate-900 tabular-nums">
                          {fmtKg(m.quantidade)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setManageLot(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busy ? "Salvando..." : "Salvar Alterações"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
