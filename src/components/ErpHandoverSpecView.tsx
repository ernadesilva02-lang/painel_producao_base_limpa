import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Database,
  Download,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  Printer,
  QrCode,
  ShieldCheck,
  Sliders,
  Waypoints,
} from "lucide-react";
import {
  ARCHITECTURE_PROMPTS_GUIDE,
  CONFIG_PARAMS_MATRIX,
  FORPACK_FIVE_RULES,
  INTEGRATION_CONTRACTS,
  LESSONS_LEARNED,
  OP_LIFECYCLE_STEPS,
  SCREEN_MAP_ENTRIES,
  buildErpHandoverDdlSql,
  buildErpHandoverMarkdown,
  printErpHandoverPdf,
  triggerTextDownload,
} from "../services/erpHandoverSpecService";
import { TenantBranding } from "../types/saas";

type ChapterId =
  | "modelo-dados"
  | "regras-mrp"
  | "ciclo-op"
  | "rastreabilidade"
  | "mapa-telas"
  | "parametros"
  | "integracoes"
  | "regras-forpack"
  | "licoes"
  | "prompts";

const CHAPTERS: { id: ChapterId; num: string; label: string }[] = [
  { id: "modelo-dados", num: "01", label: "Modelo de Dados (DER & DDL)" },
  { id: "regras-mrp", num: "02", label: "Regras MRP, Reservas & Perdas" },
  { id: "ciclo-op", num: "03", label: "Ciclo de Vida da OP" },
  { id: "rastreabilidade", num: "04", label: "Rastreabilidade & Etiqueta" },
  { id: "mapa-telas", num: "05", label: "Mapa de Telas & Jornadas" },
  { id: "parametros", num: "06", label: "Parâmetros & Configurações" },
  { id: "integracoes", num: "07", label: "Integrações ERP" },
  { id: "regras-forpack", num: "08", label: "5 Regras FORPACK" },
  { id: "licoes", num: "09", label: "Lições Aprendidas" },
  { id: "prompts", num: "10", label: "Guia CLAUDE.md & Prompts" },
];

const INTEGRATION_SAMPLE_JSON = `{
  "evento": "op.released",
  "tenant_slug": "forpack",
  "op": {
    "id": "op-9847",
    "numero_op": "9847",
    "op_pai_id": null,
    "revisao_atual": "Rev. A",
    "status_producao": "PROGRAMADA",
    "status_emissao": "EMITIDA",
    "quantidade_planejada_kg": 1000.0,
    "alerta_recurso_critico": true,
    "rota_setores": ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA"]
  },
  "reservas_geradas": [
    {
      "insumo_codigo": "MP-PELBD-01",
      "geral_pct": 77.0,
      "qtd_reservada_kg": 770.0,
      "saldo_livre_apos_reserva_kg": 4193.2,
      "status": "ATIVA",
      "expiracao": "AO_ENCERRAR_OP"
    },
    {
      "insumo_codigo": "INS-9050",
      "geral_pct": 7.5,
      "qtd_reservada_kg": 75.0,
      "saldo_livre_apos_reserva_kg": 14925.0,
      "status": "ATIVA",
      "expiracao": "AO_ENCERRAR_OP"
    }
  ]
}`;

function CopyButton({
  text,
  label = "Copiar",
  copiedLabel = "Copiado",
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
    >
      {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
      <span>{copied ? copiedLabel : label}</span>
    </button>
  );
}

function ErDiagramSvg({
  svgRef,
}: {
  svgRef: React.RefObject<SVGSVGElement | null>;
}) {
  return (
    <svg
      ref={svgRef}
      viewBox="0 0 980 430"
      className="w-full h-auto block"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Diagrama Entidade-Relacionamento do módulo industrial MES/PCP"
    >
      <rect width="980" height="430" fill="#ffffff" />
      <defs>
        <marker
          id="er-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
        </marker>
      </defs>

      {/* Linhas de relacionamento */}
      <g stroke="#64748b" strokeWidth="1.4" fill="none">
        {/* tenants -> tenant_members */}
        <path d="M 190 55 L 250 55" markerEnd="url(#er-arrow)" />
        {/* tenants -> insumos */}
        <path d="M 105 90 L 105 135" markerEnd="url(#er-arrow)" />
        {/* tenants -> maquinas */}
        <path d="M 190 75 L 230 75 L 230 165 L 250 165" markerEnd="url(#er-arrow)" />
        {/* insumos -> ficha_tecnica_camadas_itens */}
        <path d="M 190 190 L 250 265" markerEnd="url(#er-arrow)" />
        {/* fichas_tecnicas -> ficha_tecnica_camadas_itens */}
        <path d="M 480 165 L 430 165 L 430 265 L 410 265" markerEnd="url(#er-arrow)" />
        {/* fichas_tecnicas -> pedidos_op */}
        <path d="M 650 165 L 700 165" markerEnd="url(#er-arrow)" />
        {/* maquinas -> pedidos_op */}
        <path d="M 410 165 L 455 165 L 455 215 L 740 215 L 740 198" markerEnd="url(#er-arrow)" />
        {/* insumos -> estoque_reservas */}
        <path d="M 190 210 L 500 285" markerEnd="url(#er-arrow)" />
        {/* pedidos_op -> estoque_reservas */}
        <path d="M 730 198 L 620 260" markerEnd="url(#er-arrow)" />
        {/* pedidos_op -> self (OP mae -> filha) */}
        <path d="M 885 130 C 930 100, 930 185, 885 165" markerEnd="url(#er-arrow)" />
        {/* pedidos_op -> apontamentos_producao */}
        <path d="M 790 198 L 790 250" markerEnd="url(#er-arrow)" />
        {/* pedidos_op -> paletes_romaneio */}
        <path d="M 845 198 L 905 250" markerEnd="url(#er-arrow)" />
        {/* apontamentos -> estoque_semiacabados */}
        <path d="M 715 320 L 660 365" markerEnd="url(#er-arrow)" />
        {/* paletes -> estoque_acabados */}
        <path d="M 880 320 L 840 355" markerEnd="url(#er-arrow)" />
        {/* semiacabados & acabados -> estoque_movimentacoes */}
        <path d="M 520 390 L 420 390" markerEnd="url(#er-arrow)" />
        <path d="M 735 390 L 660 390" />
      </g>

      {/* Entidade 1: tenants */}
      <g transform="translate(20, 20)">
        <rect width="170" height="70" rx="6" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
        <rect width="170" height="22" rx="6" fill="#0f172a" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">tenants</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK id (UUID)</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">slug · plano · status</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">marca_etiqueta · cor</text>
      </g>

      {/* Entidade 2: tenant_members */}
      <g transform="translate(250, 20)">
        <rect width="170" height="70" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="170" height="22" rx="6" fill="#334155" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">tenant_members</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK id · FK tenant_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">email · role · setor</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">ADMIN|PCP|EXP|SETOR</text>
      </g>

      {/* Entidade 3: custos_setor_config */}
      <g transform="translate(480, 20)">
        <rect width="190" height="70" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="190" height="22" rx="6" fill="#334155" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">custos_setor_config</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK (tenant_id, setor)</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">custo_hora_maquina / homem</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">perda_padrao_tolerada_pct</text>
      </g>

      {/* Entidade 4: insumos */}
      <g transform="translate(20, 135)">
        <rect width="170" height="92" rx="6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.4" />
        <rect width="170" height="22" rx="6" fill="#1e293b" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">insumos (MP MRP)</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK id · FK tenant_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">estoque_atual · reservado</text>
        <text x="10" y="63" fontSize="9.5" fill="#475569" fontFamily="monospace">estoque_min · lead_time</text>
        <text x="10" y="76" fontSize="9.5" fill="#475569" fontFamily="monospace">lote_minimo_compra</text>
        <text x="10" y="87" fontSize="9" fill="#0369a1" fontFamily="monospace">SaldoLivre = atual - res.</text>
      </g>

      {/* Entidade 5: maquinas */}
      <g transform="translate(250, 128)">
        <rect width="160" height="72" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="160" height="22" rx="6" fill="#334155" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">maquinas</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK (tenant_id, id)</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">nome · setor · ativa</text>
        <text x="10" y="63" fontSize="9.5" fill="#475569" fontFamily="monospace">perfil_extrusora EF1..3</text>
      </g>

      {/* Entidade 6: fichas_tecnicas */}
      <g transform="translate(480, 120)">
        <rect width="170" height="80" rx="6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.4" />
        <rect width="170" height="22" rx="6" fill="#1e293b" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">fichas_tecnicas</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK id · FK tenant_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">categoria · setores_rota[]</text>
        <text x="10" y="63" fontSize="9.5" fill="#475569" fontFamily="monospace">peso_batida · perda_pct</text>
        <text x="10" y="75" fontSize="9.5" fill="#475569" fontFamily="monospace">parametros_cad (JSONB)</text>
      </g>

      {/* Entidade 7: pedidos_op */}
      <g transform="translate(700, 110)">
        <rect width="185" height="92" rx="6" fill="#f8fafc" stroke="#1d68f2" strokeWidth="1.8" />
        <rect width="185" height="22" rx="6" fill="#1d68f2" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">pedidos_op (OP)</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK (tenant_id, id)</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">FK op_pai_id · numero_op</text>
        <text x="10" y="63" fontSize="9.5" fill="#475569" fontFamily="monospace">status_producao · emissao</text>
        <text x="10" y="76" fontSize="9.5" fill="#475569" fontFamily="monospace">revisao_atual · alerta_crit</text>
        <text x="10" y="88" fontSize="9.5" fill="#475569" fontFamily="monospace">qtd_kg · maquina_id</text>
      </g>
      <text x="900" y="148" fontSize="8.5" fill="#1d68f2" fontFamily="monospace">Mãe→Filha</text>

      {/* Entidade 8: ficha_tecnica_camadas_itens */}
      <g transform="translate(245, 240)">
        <rect width="185" height="72" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="185" height="22" rx="6" fill="#334155" />
        <text x="10" y="15" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="monospace">ficha_camadas_itens</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">FK ficha_id · FK insumo_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">camada (A|B|C|UNICA)</text>
        <text x="10" y="63" fontSize="9.5" fill="#475569" fontFamily="monospace">pct_camada · pct_global</text>
      </g>

      {/* Entidade 9: estoque_reservas */}
      <g transform="translate(475, 248)">
        <rect width="175" height="70" rx="6" fill="#ffffff" stroke="#d97706" strokeWidth="1.5" />
        <rect width="175" height="22" rx="6" fill="#b45309" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">estoque_reservas</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">FK op_id · FK insumo_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">qtd_reservada · consumida</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">ATIVA|CONSUMIDA|CANCELADA</text>
      </g>

      {/* Entidade 10: apontamentos_producao */}
      <g transform="translate(690, 248)">
        <rect width="160" height="72" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="160" height="22" rx="6" fill="#334155" />
        <text x="10" y="15" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="monospace">apontamentos_producao</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">PK id · FK op_id · setor</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">qtd_kg · aparas (ref/ace/def)</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">horas · bobinas_wip[]</text>
      </g>

      {/* Entidade 11: paletes_romaneio */}
      <g transform="translate(865, 248)">
        <rect width="102" height="72" rx="6" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <rect width="102" height="22" rx="6" fill="#334155" />
        <text x="8" y="15" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="monospace">paletes</text>
        <text x="8" y="37" fontSize="9" fill="#0f172a" fontFamily="monospace">FK op_id</text>
        <text x="8" y="50" fontSize="9" fill="#475569" fontFamily="monospace">bruto/tara/liq</text>
        <text x="8" y="62" fontSize="9" fill="#475569" fontFamily="monospace">volumes · un</text>
      </g>

      {/* Entidade 12: estoque_movimentacoes */}
      <g transform="translate(230, 348)">
        <rect width="190" height="70" rx="6" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.4" />
        <rect width="190" height="22" rx="6" fill="#0f172a" />
        <text x="10" y="15" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="monospace">estoque_movimentacoes</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">tipo_mov · tipo_item</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">op_id · lote · nf · qtd</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">Kardex Auditável 100%</text>
      </g>

      {/* Entidade 13: estoque_semiacabados */}
      <g transform="translate(475, 348)">
        <rect width="195" height="70" rx="6" fill="#ffffff" stroke="#0284c7" strokeWidth="1.5" />
        <rect width="195" height="22" rx="6" fill="#0369a1" />
        <text x="10" y="15" fontSize="10" fontWeight="700" fill="#ffffff" fontFamily="monospace">estoque_semiacabados (WIP)</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">FK op_id · FK bobina_origem</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">numero_bobina · peso_liq</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">DISPONIVEL|CONSUMIDA</text>
      </g>

      {/* Entidade 14: estoque_acabados */}
      <g transform="translate(725, 348)">
        <rect width="242" height="70" rx="6" fill="#ffffff" stroke="#16a34a" strokeWidth="1.5" />
        <rect width="242" height="22" rx="6" fill="#15803d" />
        <text x="10" y="15" fontSize="10.5" fontWeight="700" fill="#ffffff" fontFamily="monospace">estoque_acabados + laudos</text>
        <text x="10" y="37" fontSize="9.5" fill="#0f172a" fontFamily="monospace">codigo_lote · FK op_id · palete_id</text>
        <text x="10" y="50" fontSize="9.5" fill="#475569" fontFamily="monospace">peso_disp · vols · laudo · local</text>
        <text x="10" y="62" fontSize="9.5" fill="#475569" fontFamily="monospace">DISPONIVEL|RESERVADO|EXPEDIDO</text>
      </g>
    </svg>
  );
}

export function ErpHandoverSpecView({ branding }: { branding: TenantBranding }) {
  const [activeChapter, setActiveChapter] = useState<ChapterId>("modelo-dados");
  const erSvgRef = useRef<SVGSVGElement | null>(null);

  // Simulador interativo de MRP & Explosão Coex
  const [simOpKg, setSimOpKg] = useState(1000);
  const [simPerdaSetorPct, setSimPerdaSetorPct] = useState(5);
  const [simPelbdFisico, setSimPelbdFisico] = useState(1200);
  const [simPelbdReservado, setSimPelbdReservado] = useState(550);
  const [simPelbdMinimo, setSimPelbdMinimo] = useState(400);
  const [simLoteMinimo, setSimLoteMinimo] = useState(25);

  const ddlSql = useMemo(() => buildErpHandoverDdlSql(branding.nomeFantasia), [branding.nomeFantasia]);
  const markdownDoc = useMemo(() => buildErpHandoverMarkdown(branding.nomeFantasia), [branding.nomeFantasia]);

  const mrpSim = useMemo(() => {
    const pelbdGeralPct = 77; // Camada A (14.75%) + Camada B (45%) + Camada C (17.25%)
    const necessidadeBaseKg = Math.round(((simOpKg * pelbdGeralPct) / 100) * 100) / 100;
    const necessidadeBrutaComPerdaKg =
      Math.round(necessidadeBaseKg * (1 + Math.max(0, simPerdaSetorPct) / 100) * 100) / 100;
    const saldoLivreKg = Math.max(0, Math.round((simPelbdFisico - simPelbdReservado) * 100) / 100);
    const deficitSemSeguranca = Math.max(0, Math.round((necessidadeBrutaComPerdaKg - saldoLivreKg) * 100) / 100);
    const necessidadeLiquidaCompra = Math.max(
      0,
      Math.round((necessidadeBrutaComPerdaKg + simPelbdMinimo - saldoLivreKg) * 100) / 100
    );
    const loteMin = Math.max(1, simLoteMinimo);
    const sugestaoCompraKg =
      necessidadeLiquidaCompra > 0 ? Math.ceil(necessidadeLiquidaCompra / loteMin) * loteMin : 0;

    return {
      pelbdGeralPct,
      necessidadeBaseKg,
      necessidadeBrutaComPerdaKg,
      saldoLivreKg,
      deficitSemSeguranca,
      necessidadeLiquidaCompra,
      sugestaoCompraKg,
      alertaCritico: saldoLivreKg < necessidadeBrutaComPerdaKg,
    };
  }, [simOpKg, simPerdaSetorPct, simPelbdFisico, simPelbdReservado, simPelbdMinimo, simLoteMinimo]);

  const handleDownloadSql = () => {
    const slug = (branding.slug || "erp").toLowerCase();
    triggerTextDownload(`handover_${slug}_modelo_erp_ddl.sql`, ddlSql, "application/sql;charset=utf-8");
  };

  const handleDownloadMarkdown = () => {
    const slug = (branding.slug || "erp").toLowerCase();
    triggerTextDownload(`especificacao_erp_${slug}.md`, markdownDoc, "text/markdown;charset=utf-8");
  };

  const handleExportPdf = () => {
    const svgMarkup = erSvgRef.current ? erSvgRef.current.outerHTML : "";
    printErpHandoverPdf(svgMarkup);
  };

  const scrollToChapter = (id: ChapterId) => {
    setActiveChapter(id);
    const el = document.getElementById(`erp-chapter-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho fixo do Workspace de Especificação */}
      <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs text-slate-500 flex items-center gap-2">
            <span>Administração</span>
            <span aria-hidden="true">·</span>
            <span>Handover Técnico ERP</span>
            <span aria-hidden="true">·</span>
            <span>{branding.nomeFantasia}</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-1">
            Especificação Técnica, Modelo de Dados & Regras de Negócio para ERP
          </h2>
          <p className="text-xs text-slate-600 mt-0.5 max-w-3xl">
            Pacote completo de engenharia extraído da operação real (DER, DDL SQL normalizado, cálculo MRP, ciclo da OP, rastreabilidade de lotes e resolução das 5 regras FORPACK).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleDownloadSql}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Database size={14} />
            <span>Baixar DDL .SQL</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Download size={14} />
            <span>Baixar Manual .MD</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Printer size={14} />
            <span>Exportar PDF Completo</span>
          </button>
        </div>
      </div>

      {/* Layout de Leitura: Índice lateral + Conteúdo Principal */}
      <div className="grid grid-cols-1 xl:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
        {/* Sumário lateral */}
        <aside className="bg-white border border-slate-200 rounded-xl p-3 xl:sticky xl:top-4 space-y-1">
          <div className="px-2.5 py-1.5 text-xs font-bold text-slate-500">
            Capítulos da Especificação
          </div>
          {CHAPTERS.map((chap) => {
            const isSelected = activeChapter === chap.id;
            return (
              <button
                key={chap.id}
                type="button"
                onClick={() => scrollToChapter(chap.id)}
                className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-slate-900 text-white font-semibold"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span className="font-mono tabular-nums text-[11px] opacity-75 shrink-0">
                  {chap.num}.
                </span>
                <span className="truncate">{chap.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Conteúdo técnico completo */}
        <div className="space-y-6 min-w-0">
          {/* 01. MODELO DE DADOS (DER + DDL SQL) */}
          <section
            id="erp-chapter-modelo-dados"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Database size={16} className="text-slate-700 shrink-0" />
                  <span>01. Modelo de Dados — Diagrama Entidade-Relacionamento e Script DDL</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Estrutura relacional completa com chaves primárias compostas multi-empresa, auto-relacionamento OP mãe/filha, reservas vinculadas à OP, genealogia WIP e estoque acabado.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <CopyButton text={ddlSql} label="Copiar DDL SQL" copiedLabel="SQL Copiado" />
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download size={13} />
                  <span>.SQL</span>
                </button>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg p-3 bg-white overflow-x-auto">
              <ErDiagramSvg svgRef={erSvgRef} />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-semibold text-slate-800">
                  Script DDL Completo (12 Tabelas + View de Saldo Livre MRP)
                </span>
                <span className="font-mono tabular-nums">PostgreSQL 15+ / ANSI SQL</span>
              </div>
              <pre className="bg-slate-950 text-slate-100 rounded-lg p-4 text-[11.5px] font-mono overflow-x-auto max-h-[380px] leading-relaxed">
                {ddlSql}
              </pre>
            </div>
          </section>

          {/* 02. REGRAS DE NEGÓCIO & MOTOR MRP */}
          <section
            id="erp-chapter-regras-mrp"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Layers size={16} className="text-slate-700 shrink-0" />
                <span>02. Regras de Negócio — Explosão MRP, Reservas, Baixas e Perdas</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Fórmulas exatas aplicadas na ficha técnica multicamada, apuração de necessidade líquida de compras e tratamento contábil/físico de aparas e sobras.
              </p>
            </div>

            {/* Fórmulas centrais em texto limpo */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                <div className="font-bold text-slate-900">1. Explosão Multicamada Coex</div>
                <p className="text-slate-600">
                  Cada camada soma 100% internamente. A participação no filme total é calculada por item e agrupada por insumo no <strong className="text-slate-900">Geral %</strong>:
                </p>
                <div className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded p-2 text-slate-800">
                  Global(%) = (Camada% × NaCamada%) / 100
                  <br />
                  Geral(%) = SUM(Global%) por insumo
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                <div className="font-bold text-slate-900">2. Saldo Livre & Reserva MRP</div>
                <p className="text-slate-600">
                  O estoque suficiente considera apenas o saldo não comprometido com outras OPs abertas. Reservas ficam ativas até encerrar a OP:
                </p>
                <div className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded p-2 text-slate-800">
                  SaldoLivre = Fisico - SUM(Reservas ATIVAS)
                  <br />
                  Compra = CEIL(ReqLiq / LoteMin) × LoteMin
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                <div className="font-bold text-slate-900">3. Perdas, Aparas & Sobras</div>
                <p className="text-slate-600">
                  Perdas são segregadas na fonte em 3 motivos e aparas recuperáveis abatem 45% do custo da resina no resultado da OP:
                </p>
                <div className="font-mono text-[11px] bg-slate-50 border border-slate-200 rounded p-2 text-slate-800">
                  Aparas = Refile + Acerto + Defeito
                  <br />
                  Rendimento = (ProdKg / EntradaWIP) × 100
                </div>
              </div>
            </div>

            {/* Simulador interativo de MRP */}
            <div className="border border-slate-200 rounded-lg p-4 bg-slate-50/70 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    Simulador de Explosão MRP (Exemplo Real: Resina PELBD com Geral = 77% em Filme Coex ABC)
                  </h4>
                  <p className="text-[11px] text-slate-600">
                    Ajuste os parâmetros para validar a lógica de Saldo Livre, Estoque de Segurança, Perda Tolerada e Lote Mínimo.
                  </p>
                </div>
                <span
                  className={`text-xs font-bold font-mono tabular-nums ${
                    mrpSim.alertaCritico ? "text-amber-700" : "text-emerald-700"
                  }`}
                >
                  {mrpSim.alertaCritico
                    ? "Alerta PCP: Saldo livre insuficiente (não bloqueia emissão)"
                    : "Saldo livre suficiente para OP"}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Qtd OP (kg)</span>
                  <input
                    type="number"
                    min={10}
                    step={50}
                    value={simOpKg}
                    onChange={(e) => setSimOpKg(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Perda Setor (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={simPerdaSetorPct}
                    onChange={(e) => setSimPerdaSetorPct(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Físico Atual (kg)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={simPelbdFisico}
                    onChange={(e) => setSimPelbdFisico(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Reservas Ativas (kg)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={simPelbdReservado}
                    onChange={(e) => setSimPelbdReservado(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Segurança Mín. (kg)</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={simPelbdMinimo}
                    onChange={(e) => setSimPelbdMinimo(Math.max(0, Number(e.target.value) || 0))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
                <label className="text-[11px] font-semibold text-slate-700 block">
                  <span>Lote Mínimo (kg)</span>
                  <input
                    type="number"
                    min={1}
                    step={25}
                    value={simLoteMinimo}
                    onChange={(e) => setSimLoteMinimo(Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                  <div className="text-[11px] text-slate-500">Necessidade Bruta (77% + perda)</div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {mrpSim.necessidadeBrutaComPerdaKg.toLocaleString("pt-BR")} kg
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                  <div className="text-[11px] text-slate-500">Saldo Livre (Físico − Reservas)</div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {mrpSim.saldoLivreKg.toLocaleString("pt-BR")} kg
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                  <div className="text-[11px] text-slate-500">Necessidade Líquida (c/ Segurança)</div>
                  <div className="text-sm font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {mrpSim.necessidadeLiquidaCompra.toLocaleString("pt-BR")} kg
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2.5">
                  <div className="text-[11px] text-slate-500">Sugestão Compra (Múltiplo Lote)</div>
                  <div className="text-sm font-bold text-blue-700 font-mono tabular-nums mt-0.5">
                    {mrpSim.sugestaoCompraKg.toLocaleString("pt-BR")} kg
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 03. CICLO DE VIDA DA OP */}
          <section
            id="erp-chapter-ciclo-op"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <GitBranch size={16} className="text-slate-700 shrink-0" />
                <span>03. Ciclo de Vida da Ordem de Produção (OP)</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Máquina de estados completa com papéis autorizados e efeitos imediatos em reservas de MP, pátio WIP e estoque acabado.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 overflow-x-auto">
              <pre className="font-mono text-[11px] text-slate-800 whitespace-pre leading-relaxed">
{`[RASCUNHO / AGUARDANDO] ──(Emitir + Programar: PCP/Admin)──▶ [EMITIDA / PROGRAMADA] (Reserva MP ATIVA; Alerta se faltar recurso)
                                                                     │
                                            (Apontar turno/palete: SETOR/PCP)
                                                                     ▼
[CANCELADA] ◀──(Cancelar: Admin; estorna reservas)── [EM PRODUÇÃO] (Gera WIP entre setores; Setor final gera Acabado)
                                                                     │
                                            (Fechamento Técnico + Laudo: PCP/Admin)
                                                                     ▼
                       [AGUARDANDO LAUDO] ──▶ [FINALIZADO] (Reserva → CONSUMIDA; Baixa MP física; Sobra → Acabado/WIP)
                                                   │
                                      (Reabrir OP: Admin/PCP) ──▶ [HISTÓRICO PRESERVADO]`}
              </pre>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                    <th className="py-2.5 px-3">Etapa / Status</th>
                    <th className="py-2.5 px-3">Quem Executa</th>
                    <th className="py-2.5 px-3">Efeito Matéria-Prima & Reservas</th>
                    <th className="py-2.5 px-3">Efeito WIP & Produto Acabado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {OP_LIFECYCLE_STEPS.map((step) => (
                    <tr key={step.codigo} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 align-top">
                        <div className="font-semibold text-slate-900">{step.status}</div>
                        <div className="font-mono text-[10.5px] text-slate-500 mt-0.5">{step.codigo}</div>
                      </td>
                      <td className="py-2.5 px-3 align-top font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {step.atorAutorizado}
                      </td>
                      <td className="py-2.5 px-3 align-top text-slate-700">{step.efeitoEstoqueMp}</td>
                      <td className="py-2.5 px-3 align-top text-slate-700">{step.efeitoWipAcabado}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 04. RASTREABILIDADE DE LOTES & ETIQUETA */}
          <section
            id="erp-chapter-rastreabilidade"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <QrCode size={16} className="text-slate-700 shrink-0" />
                <span>04. Rastreabilidade de Lotes — Divisão, Junção e Etiqueta Zebra</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Genealogia de ponta a ponta desde a resina extrusada até o palete expedido com NF-e, cobrindo desdobramentos 1:N e fusões N:1.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-5 items-start">
              <div className="space-y-3 text-xs text-slate-700">
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                  <div className="font-bold text-slate-900">Padrão de Numeração</div>
                  <p className="font-mono text-[11px] text-slate-800">
                    OP Mãe: 9847 · OP Filha/Reprocesso: 9847-F1 · Bobina WIP: BOB-9847-01 · Sobra WIP: BOB-SOBRA-9847-A1F · Palete: PAL-9847-01 · Lote Acabado: PA-9847-PAL-9847-01
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                  <div className="font-bold text-slate-900">Divisão (Bobina Mãe → N Filhas na Rebobinadeira / Corte)</div>
                  <p>
                    O operador seleciona uma ou mais bobinas mãe WIP disponíveis e marca <strong>Baixa Parcial</strong> (abate apenas o peso consumido) ou <strong>Baixa Total</strong> (marca como CONSUMIDA via trava <code className="font-mono">FOR UPDATE</code>). Os rolos/volumes filhos herdam <code className="font-mono">bobina_origem_id</code> e calculam rendimento real (%).
                  </p>
                </div>
                <div className="border border-slate-200 rounded-lg p-3.5 space-y-1">
                  <div className="font-bold text-slate-900">Junção (Laminação: Impresso + Capa + Adesivo + Catalisador)</div>
                  <p>
                    Na Laminação, o apontamento de turno registra simultaneamente as duas bobinas de entrada (<code className="font-mono">Bob. Impresso</code> e <code className="font-mono">Bob. Capa</code>) e o consumo químico de <code className="font-mono">Adesivo</code> e <code className="font-mono">Catalizador</code>, originando novo lote composto para cura e corte/rebobinagem.
                  </p>
                </div>
              </div>

              {/* Preview esquemático fiel da Etiqueta Zebra */}
              <div className="border border-slate-300 rounded-lg p-4 bg-slate-50 space-y-2">
                <div className="text-[11px] font-bold text-slate-600">
                  Layout da Etiqueta Térmica Zebra (100×30mm / 100×50mm)
                </div>
                <div className="bg-white border-2 border-slate-900 rounded p-3 font-mono text-[10.5px] text-slate-900 space-y-1.5">
                  <div className="flex items-center justify-between border-b border-slate-900 pb-1">
                    <strong className="text-xs">{branding.marcaEtiqueta || "FORPACK"}</strong>
                    <span>28/10/2026 · 1º TURNO</span>
                  </div>
                  <div className="grid grid-cols-[1fr_64px] gap-2 items-center">
                    <div className="space-y-0.5 leading-tight">
                      <div className="font-bold truncate">CLI: ALIMEMPRO PRODUTOS</div>
                      <div className="truncate">FILME LAM PET+PE 54X0,08</div>
                      <div>OP: <strong>9847</strong> · PAL: <strong>PAL-9847-01</strong></div>
                      <div>VOL: <strong>BOB-04</strong> · MAQ: CF1-HECE</div>
                      <div>ROTA: REBOB → EXPEDICAO</div>
                      <div className="pt-0.5 text-xs font-bold tabular-nums">
                        PESO B: 30,9 · T: 1,6 · L: 29,3 kg
                      </div>
                    </div>
                    <div className="border border-slate-900 h-16 w-16 flex flex-col items-center justify-center text-[8px] text-center bg-white">
                      <QrCode size={42} className="text-slate-900" />
                      <span>ISO 18004</span>
                    </div>
                  </div>
                </div>
                <div className="text-[10.5px] font-mono text-slate-600 break-all">
                  Payload QR: {(branding.slug || "FORPACK").toUpperCase()}-OP:9847|PAL:PAL-9847-01|VOL:BOB-04|LIQ:29.3
                </div>
              </div>
            </div>
          </section>

          {/* 05. MAPA DE TELAS & JORNADAS */}
          <section
            id="erp-chapter-mapa-telas"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Waypoints size={16} className="text-slate-700 shrink-0" />
                <span>05. Mapa de Telas e Jornadas por Perfil</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Inventário das telas do sistema e o fluxo diário de trabalho segregado por função.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-slate-900">Jornada PCP</div>
                <p className="text-slate-600">
                  Pedidos/OP (Ficha + Geral %) → Programação PCP (Fila Máquina) → Central de Prazos → Fechamento Técnico.
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-slate-900">Jornada Operador (Setor)</div>
                <p className="text-slate-600">
                  Lançamentos (Setor Travado) → Card da Máquina → Montar Palete & Consumir Bobina Mãe → Etiqueta Zebra.
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-slate-900">Jornada Expedição</div>
                <p className="text-slate-600">
                  Estoque Acabado → Conferir Laudo/Endereço → Reservar para Cliente → Baixa Parcial/Total com NF-e.
                </p>
              </div>
              <div className="border border-slate-200 rounded-lg p-3 space-y-1">
                <div className="font-bold text-slate-900">Jornada Comprador / Custos</div>
                <p className="text-slate-600">
                  Custos & Insumos → Alertas MRP (Saldo Livre &lt; Mínimo) → Entrada Compra NF → Lucratividade por OP.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                    <th className="py-2.5 px-3">Tela</th>
                    <th className="py-2.5 px-3">Módulo</th>
                    <th className="py-2.5 px-3">Perfis</th>
                    <th className="py-2.5 px-3">Objetivo & Controles Principais</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {SCREEN_MAP_ENTRIES.map((scr) => (
                    <tr key={scr.tela} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{scr.tela}</td>
                      <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{scr.modulo}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                        {scr.perfis}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        <div>{scr.objetivo}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {scr.elementosChave.join(" · ")}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 06. PARÂMETROS & CONFIGURAÇÕES */}
          <section
            id="erp-chapter-parametros"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Sliders size={16} className="text-slate-700 shrink-0" />
                <span>06. Parâmetros e Configurações por Nível</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Separação clara do que deve ser paramétrico por Empresa, Estabelecimento/Setor ou Produto/OP na implantação do ERP.
              </p>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                    <th className="py-2.5 px-3">Escopo</th>
                    <th className="py-2.5 px-3">Parâmetro Configurável</th>
                    <th className="py-2.5 px-3">Campos / Domínio</th>
                    <th className="py-2.5 px-3">Impacto na Operação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {CONFIG_PARAMS_MATRIX.map((p, i) => (
                    <tr key={i} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{p.nivel}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">{p.parametro}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600">{p.exemploValor}</td>
                      <td className="py-2.5 px-3 text-slate-700">{p.impacto}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 07. INTEGRAÇÕES ERP */}
          <section
            id="erp-chapter-integracoes"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileCode2 size={16} className="text-slate-700 shrink-0" />
                  <span>07. Contrato de Integrações Bidirecionais com o ERP</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  O que o módulo industrial lê do ERP de origem e o que grava de volta em compras, estoques, faturamento e custos.
                </p>
              </div>
              <CopyButton text={INTEGRATION_SAMPLE_JSON} label="Copiar JSON Exemplo" copiedLabel="JSON Copiado" />
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-700">
                    <th className="py-2.5 px-3">Direção</th>
                    <th className="py-2.5 px-3">Domínio</th>
                    <th className="py-2.5 px-3">Endpoint / Evento</th>
                    <th className="py-2.5 px-3">Campos Chave</th>
                    <th className="py-2.5 px-3">Momento de Disparo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {INTEGRATION_CONTRACTS.map((c, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{c.direcao}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">{c.dominio}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">{c.eventoOuEndpoint}</td>
                      <td className="py-2.5 px-3 font-mono text-[10.5px] text-slate-600">{c.camposChave}</td>
                      <td className="py-2.5 px-3 text-slate-700">{c.momentoDisparo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <pre className="bg-slate-950 text-slate-100 rounded-lg p-4 text-[11.5px] font-mono overflow-x-auto leading-relaxed">
              {INTEGRATION_SAMPLE_JSON}
            </pre>
          </section>

          {/* 08. AS 5 REGRAS FORPACK EM ABERTO */}
          <section
            id="erp-chapter-regras-forpack"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck size={16} className="text-emerald-700 shrink-0" />
                <span>08. Resolução das 5 Regras Críticas FORPACK</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Definições operacionais validadas para que o ERP espelhe exatamente o comportamento do chão de fábrica.
              </p>
            </div>

            <div className="space-y-3">
              {FORPACK_FIVE_RULES.map((rule, idx) => (
                <div key={rule.id} className="border border-slate-200 rounded-lg p-4 space-y-1.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="text-xs font-bold text-slate-900">
                      {idx + 1}. {rule.pergunta}
                    </h4>
                    <span className="text-xs font-bold text-emerald-700">{rule.decisaoOficial}</span>
                  </div>
                  <p className="text-xs text-slate-700">{rule.regraTecnica}</p>
                  <p className="text-[11px] text-slate-500">
                    <strong>Contingência / Exceção:</strong> {rule.tratamentoExcecao}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 09. LIÇÕES APRENDIDAS */}
          <section
            id="erp-chapter-licoes"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <FileText size={16} className="text-slate-700 shrink-0" />
                <span>09. Lições Aprendidas em Operação Real</span>
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Decisões refeitas durante os testes reais de chão de fábrica que poupam retrabalho direto no ERP destino.
              </p>
            </div>

            <div className="space-y-3">
              {LESSONS_LEARNED.map((item) => (
                <div key={item.titulo} className="border border-slate-200 rounded-lg p-4 space-y-1.5 text-xs">
                  <h4 className="font-bold text-slate-900">{item.titulo}</h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500">O que precisou mudar</div>
                      <p className="text-slate-700 mt-0.5">{item.problemaOriginal}</p>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500">Solução aplicada</div>
                      <p className="text-slate-700 mt-0.5">{item.solucaoImplementada}</p>
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold text-slate-500">O que fazer direto no ERP</div>
                      <p className="text-slate-800 font-medium mt-0.5">{item.recomendacaoErp}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 10. GUIA CLAUDE.MD & PROMPTS DE PROJETO */}
          <section
            id="erp-chapter-prompts"
            className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <FileCode2 size={16} className="text-slate-700 shrink-0" />
                  <span>10. Instruções de Arquitetura & Prompts (Equivalente ao CLAUDE.md)</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Consolidado das decisões técnicas, guardrails de segurança e prompt base utilizado para manter consistência entre engenharia, MRP e chão de fábrica.
                </p>
              </div>
              <CopyButton text={ARCHITECTURE_PROMPTS_GUIDE} label="Copiar Guia .MD" copiedLabel="Guia Copiado" />
            </div>

            <pre className="bg-slate-950 text-slate-100 rounded-lg p-4 text-[11.5px] font-mono overflow-x-auto max-h-[380px] leading-relaxed whitespace-pre-wrap">
              {ARCHITECTURE_PROMPTS_GUIDE}
            </pre>
          </section>
        </div>
      </div>
    </div>
  );
}
