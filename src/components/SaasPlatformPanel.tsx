import React, { useMemo, useState } from "react";
import {
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Factory,
  FlaskConical,
  Layers,
  Palette,
  Play,
  Plus,
  Rocket,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { Machine, SECTORS, Sector, UserAccessProfile } from "../types/forpack";
import {
  SaasPlanId,
  SaasSubscriptionStatus,
  SaasTenantRecord,
  TenantBranding,
} from "../types/saas";
import {
  SAAS_PLANS,
  normalizeTenantBranding,
  toZplSafeBrand,
} from "../services/tenantService";
import {
  SANDBOX_PRESETS,
  getActiveSandboxPresetId,
  isSandboxMode,
} from "../services/demoSandbox";
import { generateMultiTenantSaasSql } from "../services/saasSqlGenerator";
import {
  getMultiTenantContext,
  provisionTenantInDb,
  updateTenantInDb,
} from "../services/tenantSessionService";

type SaasSubTab = "whitelabel" | "onboarding" | "tenants" | "arquitetura";

const ACCENT_PRESETS = [
  { label: "Laranja Industrial", color: "#ff6b00" },
  { label: "Azul Cobalto", color: "#1d68f2" },
  { label: "Esmeralda", color: "#059669" },
  { label: "Índigo", color: "#4f46e5" },
  { label: "Vermelho Aço", color: "#dc2626" },
  { label: "Grafite", color: "#334155" },
];

const STATUS_BADGES: Record<SaasSubscriptionStatus, { label: string; cls: string }> = {
  ATIVO: { label: "Ativo", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  TRIAL: { label: "Trial 14d", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  INADIMPLENTE: { label: "Inadimplente", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  SUSPENSO: { label: "Suspenso", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

function formatCurrencyBrl(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function SaasPlatformPanel({
  branding,
  tenants,
  machines,
  accessProfiles,
  fichasCount,
  saving,
  activeTenantId,
  multiTenantDbActive,
  onSaveBranding,
  onSaveTenants,
  onSwitchTenant,
  onRefreshTenants,
  onEnterSandbox,
  onExitSandbox,
  onNavigate,
  onSeedFlexiblePackage,
}: {
  branding: TenantBranding;
  tenants: SaasTenantRecord[];
  machines: Machine[];
  accessProfiles: UserAccessProfile[];
  fichasCount: number;
  saving: boolean;
  activeTenantId?: string | null;
  multiTenantDbActive?: boolean;
  onSaveBranding: (next: TenantBranding) => Promise<void>;
  onSaveTenants: (next: SaasTenantRecord[]) => Promise<void>;
  onSwitchTenant?: (tenantId: string) => void;
  onRefreshTenants?: () => Promise<void>;
  onEnterSandbox: (presetId: string) => void;
  onExitSandbox: () => void;
  onNavigate: (tab: string) => void;
  onSeedFlexiblePackage: () => Promise<void>;
}) {
  const [subTab, setSubTab] = useState<SaasSubTab>("whitelabel");
  const [draft, setDraft] = useState<TenantBranding>(branding);
  const [dirty, setDirty] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [panelFeedback, setPanelFeedback] = useState<{
    type: "success" | "error";
    text: string;
    tenantId?: string;
  } | null>(null);
  const [busyTenantAction, setBusyTenantAction] = useState(false);

  // Modal / Form para cadastrar nova empresa cliente no Console SaaS
  const [newTenantOpen, setNewTenantOpen] = useState(false);
  const [newFantasia, setNewFantasia] = useState("");
  const [newRazao, setNewRazao] = useState("");
  const [newCnpj, setNewCnpj] = useState("");
  const [newCidadeUf, setNewCidadeUf] = useState("");
  const [newEmailResp, setNewEmailResp] = useState("");
  const [newPlano, setNewPlano] = useState<SaasPlanId>("PROFISSIONAL");
  const [newStatus, setNewStatus] = useState<SaasSubscriptionStatus>("TRIAL");

  const inSandbox = isSandboxMode();
  const activePresetId = getActiveSandboxPresetId();

  React.useEffect(() => {
    if (!dirty) {
      setDraft(branding);
    }
  }, [branding, dirty]);

  const updateDraft = (patch: Partial<TenantBranding>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError("");
    if (file.size > 350 * 1024) {
      setLogoError("Envie uma imagem leve (PNG, JPG ou SVG de até 350 KB).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        updateDraft({ logoDataUrl: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBrandingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeTenantBranding(draft, branding);
    await onSaveBranding(normalized);
    setDraft(normalized);
    setDirty(false);
  };

  const handleToggleSector = (sector: Sector) => {
    const exists = draft.setoresAtivos.includes(sector);
    const next = exists
      ? draft.setoresAtivos.filter((s) => s !== sector)
      : [...draft.setoresAtivos, sector];
    if (next.length === 0) return;
    updateDraft({ setoresAtivos: next });
  };

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFantasia.trim() || saving || busyTenantAction) return;
    setPanelFeedback(null);
    setBusyTenantAction(true);

    try {
      const plan = SAAS_PLANS[newPlano];
      const cleanName = newFantasia.trim().toUpperCase();
      const slug = cleanName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      const sigla =
        cleanName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join("")
          .toUpperCase() || cleanName.slice(0, 2).toUpperCase();

      const id = `tenant-${slug}-${Date.now().toString(36).slice(-4)}`;
      const newBranding: TenantBranding = {
        tenantId: id,
        slug,
        nomeFantasia: cleanName,
        subtitulo: "GESTÃO INDUSTRIAL",
        sigla,
        marcaEtiqueta: cleanName,
        razaoSocial: newRazao.trim().toUpperCase() || `${cleanName} EMBALAGENS LTDA`,
        cnpj: newCnpj.trim(),
        endereco: newCidadeUf.trim(),
        cidadeUf: newCidadeUf.trim().toUpperCase(),
        corPrimaria: "#1d68f2",
        corSidebar: "#090f1d",
        setoresAtivos: [...SECTORS],
        onboardingConcluido: false,
      };

      const trialDate = new Date();
      trialDate.setDate(trialDate.getDate() + 14);

      const record: SaasTenantRecord = {
        id,
        slug,
        nomeFantasia: cleanName,
        razaoSocial: newBranding.razaoSocial,
        cnpj: newBranding.cnpj,
        cidadeUf: newBranding.cidadeUf,
        plano: newPlano,
        statusAssinatura: newStatus,
        valorMensal: newStatus === "ATIVO" ? plan.precoMensalSugerido : 0,
        maxMaquinas: plan.maxMaquinas,
        maquinasEmUso: 0,
        maxUsuarios: plan.maxUsuarios,
        usuariosAtivos: 1,
        emailResponsavel: newEmailResp.trim().toLowerCase() || `admin@${slug}.com.br`,
        criadoEm: new Date().toISOString().slice(0, 10),
        trialAte: newStatus === "TRIAL" ? trialDate.toISOString().slice(0, 10) : undefined,
        branding: newBranding,
      };

      const isDbMulti = (multiTenantDbActive ?? getMultiTenantContext().multiTenantDbActive) && !isSandboxMode();
      let createdDbId: string | undefined;

      if (isDbMulti) {
        const dbTenantId = await provisionTenantInDb(record);
        if (dbTenantId) {
          record.id = dbTenantId;
          record.branding.tenantId = dbTenantId;
          createdDbId = dbTenantId;
        }
        await onRefreshTenants?.();
      } else {
        await onSaveTenants([...tenants, record]);
      }

      setNewTenantOpen(false);
      setNewFantasia("");
      setNewRazao("");
      setNewCnpj("");
      setNewCidadeUf("");
      setNewEmailResp("");
      setPanelFeedback({
        type: "success",
        text: isDbMulti
          ? `Fábrica "${record.nomeFantasia}" criada e isolada no Supabase! Clique em "Abrir Fábrica" para entrar no ambiente zerado dela.`
          : `Fábrica "${record.nomeFantasia}" cadastrada no painel.`,
        tenantId: createdDbId,
      });
    } catch (err) {
      setPanelFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Erro ao provisionar nova fábrica no Supabase.",
      });
    } finally {
      setBusyTenantAction(false);
    }
  };

  const handleUpdateTenantStatus = async (
    tenantId: string,
    status: SaasSubscriptionStatus
  ) => {
    setPanelFeedback(null);
    const target = tenants.find((t) => t.id === tenantId);
    if (!target) return;
    const planDef = SAAS_PLANS[target.plano];
    const nextValor =
      status === "ATIVO" && target.plano !== "FUNDADOR"
        ? target.valorMensal || planDef.precoMensalSugerido
        : status === "SUSPENSO"
        ? 0
        : target.valorMensal;

    const isDbMulti = (multiTenantDbActive ?? getMultiTenantContext().multiTenantDbActive) && !isSandboxMode();
    if (isDbMulti) {
      setBusyTenantAction(true);
      try {
        await updateTenantInDb(tenantId, {
          statusAssinatura: status,
          valorMensal: nextValor,
        });
        await onRefreshTenants?.();
        setPanelFeedback({
          type: "success",
          text: `Status de ${target.nomeFantasia} atualizado para ${STATUS_BADGES[status].label}.`,
        });
      } catch (err) {
        setPanelFeedback({
          type: "error",
          text: err instanceof Error ? err.message : "Erro ao atualizar status no Supabase.",
        });
      } finally {
        setBusyTenantAction(false);
      }
      return;
    }

    const next = tenants.map((t) =>
      t.id !== tenantId ? t : { ...t, statusAssinatura: status, valorMensal: nextValor }
    );
    await onSaveTenants(next);
  };

  const handleChangeTenantPlan = async (tenantId: string, planId: SaasPlanId) => {
    setPanelFeedback(null);
    const target = tenants.find((t) => t.id === tenantId);
    if (!target) return;
    const planDef = SAAS_PLANS[planId];
    const nextValor =
      target.statusAssinatura === "ATIVO" ? planDef.precoMensalSugerido : target.valorMensal;

    const isDbMulti = (multiTenantDbActive ?? getMultiTenantContext().multiTenantDbActive) && !isSandboxMode();
    if (isDbMulti) {
      setBusyTenantAction(true);
      try {
        await updateTenantInDb(tenantId, {
          planoId: planId,
          maxMaquinas: planDef.maxMaquinas,
          maxUsuarios: planDef.maxUsuarios,
          valorMensal: nextValor,
        });
        await onRefreshTenants?.();
        setPanelFeedback({
          type: "success",
          text: `Plano de ${target.nomeFantasia} atualizado para ${planDef.nome}.`,
        });
      } catch (err) {
        setPanelFeedback({
          type: "error",
          text: err instanceof Error ? err.message : "Erro ao atualizar plano no Supabase.",
        });
      } finally {
        setBusyTenantAction(false);
      }
      return;
    }

    const next = tenants.map((t) =>
      t.id === tenantId
        ? {
            ...t,
            plano: planId,
            maxMaquinas: planDef.maxMaquinas,
            maxUsuarios: planDef.maxUsuarios,
            valorMensal: nextValor,
          }
        : t
    );
    await onSaveTenants(next);
  };

  const saasStats = useMemo(() => {
    const activeCount = tenants.filter((t) => t.statusAssinatura === "ATIVO").length;
    const trialCount = tenants.filter((t) => t.statusAssinatura === "TRIAL").length;
    const mrr = tenants
      .filter((t) => t.statusAssinatura === "ATIVO")
      .reduce((sum, t) => sum + (Number(t.valorMensal) || 0), 0);
    const totalMachines = tenants.reduce((sum, t) => sum + (Number(t.maquinasEmUso) || 0), 0);
    return { activeCount, trialCount, mrr, totalMachines };
  }, [tenants]);

  const onboardingSteps = useMemo(() => {
    const hasBrand = Boolean(branding.nomeFantasia && branding.razaoSocial);
    const hasMachines = machines.length >= 2;
    const hasUsers = accessProfiles.length >= 2;
    const hasFichas = fichasCount >= 2;
    const completed = [hasBrand, hasMachines, hasUsers, hasFichas].filter(Boolean).length;
    return { hasBrand, hasMachines, hasUsers, hasFichas, completed };
  }, [branding, machines.length, accessProfiles.length, fichasCount]);

  const sqlScript = useMemo(() => generateMultiTenantSaasSql(draft), [draft]);

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlScript);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      /* fallback silencioso */
    }
  };

  const handleDownloadSql = () => {
    const blob = new Blob([sqlScript], { type: "text/sql;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `saas_multitenant_${draft.slug || "planta"}.sql`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Navegação superior das seções SaaS */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab("whitelabel")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              subTab === "whitelabel"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Palette size={14} />
            <span>Identidade White-Label</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("onboarding")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              subTab === "onboarding"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Rocket size={14} />
            <span>Onboarding da Fábrica ({onboardingSteps.completed}/4)</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("tenants")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              subTab === "tenants"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Building2 size={14} />
            <span>Console SaaS & Demo ({tenants.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("arquitetura")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              subTab === "arquitetura"
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Database size={14} />
            <span>Planos & SQL Multi-Tenant</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {inSandbox ? (
            <button
              type="button"
              onClick={onExitSandbox}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold cursor-pointer hover:bg-amber-200 transition"
            >
              <FlaskConical size={13} />
              <span>Sair do Modo Demo</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onEnterSandbox(SANDBOX_PRESETS[0].id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 text-xs font-bold cursor-pointer hover:bg-blue-100 transition"
            >
              <Play size={13} />
              <span>Abrir Sandbox Demo (Vendas)</span>
            </button>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* ABA 1: WHITE-LABEL DA FÁBRICA ATUAL                               */}
      {/* ================================================================= */}
      {subTab === "whitelabel" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveBrandingSubmit}
            className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  PERSONALIZAÇÃO POR EMPRESA
                </p>
                <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                  Identidade Visual, Documentos & Etiquetas Zebra
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  As alterações refletem automaticamente no menu, tela de login, Romaneios PDF, Fichas Técnicas e etiquetas térmicas Zebra (HTML + ZPL).
                </p>
              </div>
              {dirty && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-amber-800 shrink-0">
                  Alterações não salvas
                </span>
              )}
            </div>

            {/* Logo Upload */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-4">
              <div
                className="w-16 h-16 rounded-xl flex items-center justify-center overflow-hidden border border-slate-200 shrink-0"
                style={{ backgroundColor: draft.corSidebar || "#090f1d" }}
              >
                {draft.logoDataUrl ? (
                  <img
                    src={draft.logoDataUrl}
                    alt={draft.nomeFantasia}
                    className="w-full h-full object-contain p-1.5"
                  />
                ) : (
                  <span
                    className="w-11 h-11 rounded-lg flex items-center justify-center text-white font-extrabold text-lg"
                    style={{ backgroundColor: draft.corPrimaria || "#ff6b00" }}
                  >
                    {draft.sigla || "FP"}
                  </span>
                )}
              </div>

              <div className="flex-1 min-w-[200px] space-y-1.5">
                <strong className="block text-sm font-bold text-slate-900">
                  Logotipo da Fábrica (PNG, JPG ou SVG)
                </strong>
                <p className="text-xs text-slate-500">
                  Exibido no cabeçalho dos Romaneios oficiais, Fichas de OP e menu lateral. Sem logo, exibe a sigla colorida.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-blue-500 text-slate-700 text-xs font-bold cursor-pointer transition">
                    <Upload size={13} />
                    <span>Enviar logotipo</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                  </label>
                  {draft.logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateDraft({ logoDataUrl: "" })}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold cursor-pointer hover:bg-rose-100 transition"
                    >
                      <Trash2 size={13} />
                      <span>Remover logo</span>
                    </button>
                  )}
                </div>
                {logoError && <p className="text-xs font-semibold text-rose-600">{logoError}</p>}
              </div>
            </div>

            {/* Campos Principais */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="field !mb-0">
                <span>Nome Fantasia (Painel & Relatórios) *</span>
                <input
                  type="text"
                  required
                  value={draft.nomeFantasia}
                  onChange={(e) => updateDraft({ nomeFantasia: e.target.value })}
                  placeholder="Ex: FLEXPACK"
                />
              </label>

              <label className="field !mb-0">
                <span>Subtítulo Operacional</span>
                <input
                  type="text"
                  value={draft.subtitulo}
                  onChange={(e) => updateDraft({ subtitulo: e.target.value })}
                  placeholder="Ex: GESTÃO INDUSTRIAL"
                />
              </label>

              <label className="field !mb-0">
                <span>Sigla / Monograma (2–3 letras)</span>
                <input
                  type="text"
                  maxLength={3}
                  value={draft.sigla}
                  onChange={(e) => updateDraft({ sigla: e.target.value.toUpperCase() })}
                  placeholder="Ex: FP"
                />
              </label>

              <label className="field !mb-0">
                <span>Nome Curto na Etiqueta Zebra (HTML & ZPL)</span>
                <input
                  type="text"
                  maxLength={22}
                  value={draft.marcaEtiqueta}
                  onChange={(e) => updateDraft({ marcaEtiqueta: e.target.value })}
                  placeholder="Ex: FLEXPACK"
                />
              </label>

              <label className="field !mb-0 sm:col-span-2">
                <span>Razão Social Oficial (Romaneios & Laudos)</span>
                <input
                  type="text"
                  value={draft.razaoSocial}
                  onChange={(e) => updateDraft({ razaoSocial: e.target.value })}
                  placeholder="Ex: FLEXPACK INDUSTRIA DE EMBALAGENS LTDA"
                />
              </label>

              <label className="field !mb-0">
                <span>CNPJ</span>
                <input
                  type="text"
                  value={draft.cnpj}
                  onChange={(e) => updateDraft({ cnpj: e.target.value })}
                  placeholder="00.000.000/0001-00"
                />
              </label>

              <label className="field !mb-0">
                <span>Cidade / UF (Rodapé de Impressões)</span>
                <input
                  type="text"
                  value={draft.cidadeUf}
                  onChange={(e) => updateDraft({ cidadeUf: e.target.value })}
                  placeholder="Ex: GUAIÚBA · CE"
                />
              </label>

              <label className="field !mb-0 sm:col-span-2">
                <span>Endereço Completo (Romaneio Oficial)</span>
                <input
                  type="text"
                  value={draft.endereco}
                  onChange={(e) => updateDraft({ endereco: e.target.value })}
                  placeholder="Rodovia / Rua, Nº - Bairro - Cidade - UF"
                />
              </label>
            </div>

            {/* Cor Primária */}
            <div className="space-y-2">
              <span className="block text-[11px] font-semibold text-slate-600">
                Cor de Destaque da Marca
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  value={draft.corPrimaria}
                  onChange={(e) => updateDraft({ corPrimaria: e.target.value })}
                  className="w-10 h-9 rounded-lg border border-slate-300 cursor-pointer bg-white p-0.5"
                />
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.color}
                    type="button"
                    onClick={() => updateDraft({ corPrimaria: preset.color })}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                      draft.corPrimaria.toLowerCase() === preset.color.toLowerCase()
                        ? "border-slate-900 bg-slate-100 text-slate-900"
                        : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: preset.color }}
                    />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Setores Ativos da Fábrica */}
            <div className="space-y-2 pt-1">
              <span className="block text-[11px] font-semibold text-slate-600">
                Setores Ativos nesta Planta
              </span>
              <div className="flex flex-wrap gap-2">
                {SECTORS.map((sec) => {
                  const active = draft.setoresAtivos.includes(sec);
                  return (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => handleToggleSector(sec)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition ${
                        active
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {active ? "✓ " : ""}
                      {sec}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
              {dirty && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft(branding);
                    setDirty(false);
                  }}
                  className="cancel-action"
                  disabled={saving}
                >
                  Descartar alterações
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="primary-action inline-flex items-center gap-2"
              >
                <Check size={15} />
                <span>{saving ? "Salvando..." : "Salvar Identidade White-Label"}</span>
              </button>
            </div>
          </form>

          {/* Coluna Direita: Previews ao vivo */}
          <div className="xl:col-span-5 space-y-4">
            {/* Preview 1: Menu Lateral */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                PREVIEW · MENU LATERAL
              </span>
              <div
                className="rounded-xl p-4 flex items-center gap-3 border border-slate-800"
                style={{ backgroundColor: draft.corSidebar || "#090f1d" }}
              >
                {draft.logoDataUrl ? (
                  <img
                    src={draft.logoDataUrl}
                    alt={draft.nomeFantasia}
                    className="w-10 h-10 rounded-lg object-contain bg-white/10 p-1"
                  />
                ) : (
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-extrabold text-base shrink-0"
                    style={{ backgroundColor: draft.corPrimaria }}
                  >
                    {draft.sigla || "FP"}
                  </div>
                )}
                <div>
                  <strong className="block text-sm font-extrabold tracking-wider text-white">
                    {draft.nomeFantasia || "MINHA FÁBRICA"}
                  </strong>
                  <small className="block text-[10px] font-bold tracking-widest text-slate-400">
                    {draft.subtitulo || "GESTÃO INDUSTRIAL"}
                  </small>
                </div>
              </div>
            </div>

            {/* Preview 2: Cabeçalho do Romaneio PDF */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                PREVIEW · ROMANEIO OFICIAL DE CARGA
              </span>
              <div className="border border-slate-300 rounded-lg p-3.5 bg-slate-50/70 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {draft.logoDataUrl ? (
                    <img
                      src={draft.logoDataUrl}
                      alt={draft.nomeFantasia}
                      className="w-9 h-9 rounded object-contain border border-slate-200 bg-white p-0.5"
                    />
                  ) : (
                    <div
                      className="w-9 h-9 rounded flex items-center justify-center text-white font-extrabold text-sm shrink-0"
                      style={{ backgroundColor: draft.corPrimaria }}
                    >
                      {draft.sigla || "FP"}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-black text-slate-900 leading-tight">
                      {draft.marcaEtiqueta || draft.nomeFantasia}
                    </div>
                    <div className="text-[10px] font-bold text-slate-500">
                      {draft.cidadeUf || "PLANTA FABRIL"}
                    </div>
                  </div>
                </div>
                <div className="text-right text-[10px] text-slate-600 leading-snug">
                  <div className="font-bold text-slate-800">{draft.razaoSocial}</div>
                  {draft.cnpj && <div>CNPJ: {draft.cnpj}</div>}
                </div>
              </div>
            </div>

            {/* Preview 3: Etiqueta Térmica Zebra */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  PREVIEW · ETIQUETA ZEBRA 43x24MM (HTML & ZPL)
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                  <Tag size={10} /> ZPL: {toZplSafeBrand(draft.marcaEtiqueta)}
                </span>
              </div>

              <div className="border-2 border-slate-800 rounded-md p-2.5 bg-white font-mono text-slate-900 max-w-[340px]">
                <div className="flex items-center justify-between border-b border-slate-900 pb-1 text-[11px] font-extrabold">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-slate-900 text-white text-[9px]">
                      {(draft.sigla || "F")[0]}
                    </span>
                    <span>{(draft.marcaEtiqueta || draft.nomeFantasia).toUpperCase()}</span>
                  </span>
                  <span>OP #9858 · BOB-01</span>
                </div>
                <div className="py-1.5 flex items-center justify-between gap-2 text-[10px]">
                  <div>
                    <div className="font-bold">CLIENTE EXEMPLO LTDA</div>
                    <div className="text-slate-600">FILME PEBD LISO 92X0,08</div>
                    <div className="mt-1 font-extrabold text-xs tabular-nums">
                      LIQ: 24,5 KG · BRUTO: 26,1 KG
                    </div>
                  </div>
                  <div className="w-11 h-11 border border-slate-400 rounded flex items-center justify-center text-[8px] font-bold text-slate-500 shrink-0">
                    QR WIP
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ABA 2: ONBOARDING DE NOVA FÁBRICA (4 ETAPAS)                      */}
      {/* ================================================================= */}
      {subTab === "onboarding" && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                IMPLANTAÇÃO RÁPIDA DE CLIENTE SAAS
              </p>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5">
                Checklist de Ativação da Fábrica ({onboardingSteps.completed}/4 concluídos)
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Sequência guiada para colocar uma nova fábrica de embalagens flexíveis em operação no mesmo dia.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onSeedFlexiblePackage()}
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition"
            >
              <Sparkles size={14} />
              <span>Aplicar Pacote Inicial de Embalagens Flexíveis</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">Etapa 1</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded border ${
                    onboardingSteps.hasBrand
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  {onboardingSteps.hasBrand ? <CheckCircle2 size={12} /> : null}
                  {onboardingSteps.hasBrand ? "Configurada" : "Pendente"}
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                1. Identidade White-Label, CNPJ & Etiqueta
              </h3>
              <p className="text-xs text-slate-600">
                Defina logotipo, razão social, CNPJ, cor da marca e sigla curta impressa nas etiquetas térmicas Zebra.
              </p>
              <button
                type="button"
                onClick={() => setSubTab("whitelabel")}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Abrir configuração White-Label →
              </button>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">Etapa 2</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded border ${
                    onboardingSteps.hasMachines
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  <Factory size={12} />
                  {machines.length} máquina(s)
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                2. Parque de Máquinas por Setor
              </h3>
              <p className="text-xs text-slate-600">
                Cadastre extrusoras, impressoras flexo, laminadoras, rebobinadeiras e corte/solda com seus códigos fabris.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("Cadastros")}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Cadastrar máquinas e operadores →
              </button>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">Etapa 3</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded border ${
                    onboardingSteps.hasUsers
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  <Users size={12} />
                  {accessProfiles.length} acesso(s)
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                3. Perfis de Acesso (PCP, Admin e Terminais de Setor)
              </h3>
              <p className="text-xs text-slate-600">
                Vincule os logins de cada setor para restringir terminais de balança apenas às máquinas do respectivo setor.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("Cadastros")}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Gerenciar acessos e setores →
              </button>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase text-slate-500">Etapa 4</span>
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded border ${
                    onboardingSteps.hasFichas
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-amber-50 text-amber-800 border-amber-200"
                  }`}
                >
                  <Layers size={12} />
                  {fichasCount} ficha(s) BOM
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                4. Custos por Setor, Matérias-Primas & Fichas Técnicas
              </h3>
              <p className="text-xs text-slate-600">
                Ajuste taxas de hora-máquina, perdas toleradas e estoque inicial de resinas PEBD, PELBD, BOPP e tintas.
              </p>
              <button
                type="button"
                onClick={() => onNavigate("Custos & Insumos")}
                className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Abrir Custos & Insumos →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ABA 3: CONSOLE MASTER SAAS & DEMO SANDBOX                         */}
      {/* ================================================================= */}
      {subTab === "tenants" && (
        <div className="space-y-5">
          {/* KPIs de Negócio SaaS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Fábricas Ativas / Trial
              </span>
              <strong className="block text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {saasStats.activeCount}{" "}
                <span className="text-sm font-semibold text-sky-600">
                  +{saasStats.trialCount} em trial
                </span>
              </strong>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                MRR Recorrente Contratado
              </span>
              <strong className="block text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">
                {formatCurrencyBrl(saasStats.mrr)}
              </strong>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Máquinas Licenciadas
              </span>
              <strong className="block text-2xl font-extrabold text-slate-900 mt-1 tabular-nums">
                {saasStats.totalMachines}
              </strong>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <span className="text-[11px] font-bold uppercase text-slate-500">
                Ambiente Comercial
              </span>
              <strong className="block text-sm font-extrabold text-slate-900 mt-1.5">
                {inSandbox ? "Sandbox Demo Isolado" : "Banco Real Conectado"}
              </strong>
              <span className="text-[11px] text-slate-500">
                {inSandbox
                  ? "Seguro para demonstração ao vivo"
                  : "Alterações gravam na operação atual"}
              </span>
            </div>
          </div>

          {/* Seletor Rápido de Ambiente Sandbox para Demonstrações */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-blue-600">
                  APRESENTAÇÕES COMERCIAIS SEGURAS
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  Modo Sandbox Demo (Dados Fictícios em Memória)
                </h3>
                <p className="text-xs text-slate-500">
                  Demonstre o sistema para clientes interessados trocando a identidade White-Label em 1 clique — sem expor OPs ou clientes reais da Forpack.
                </p>
              </div>
              {inSandbox && (
                <button
                  type="button"
                  onClick={onExitSandbox}
                  className="px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800"
                >
                  Voltar ao Banco Real
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              {SANDBOX_PRESETS.map((preset) => {
                const isSelected = inSandbox && activePresetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`p-3.5 rounded-xl border transition flex flex-col justify-between gap-3 ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/50"
                        : "border-slate-200 bg-slate-50/50"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex items-center justify-center w-7 h-7 rounded-md text-white font-extrabold text-xs"
                          style={{ backgroundColor: preset.branding.corPrimaria }}
                        >
                          {preset.branding.sigla}
                        </span>
                        {isSelected && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-600 text-white">
                            ATIVO AGORA
                          </span>
                        )}
                      </div>
                      <strong className="block text-sm font-bold text-slate-900 mt-2">
                        {preset.label}
                      </strong>
                      <p className="text-xs text-slate-600 mt-0.5">{preset.descricao}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEnterSandbox(preset.id)}
                      className="w-full py-2 px-3 rounded-lg border border-slate-300 bg-white hover:border-blue-500 text-slate-800 text-xs font-bold cursor-pointer transition"
                    >
                      {isSelected ? "Recarregar Demo" : "Simular esta Fábrica"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tabela de Empresas Clientes (Tenants) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Carteira de Fábricas / Assinaturas (Tenants)
                </h3>
                <p className="text-xs text-slate-500">
                  Gerencie empresas contratantes, planos por porte de máquinas e status de assinatura.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPanelFeedback(null);
                  setNewTenantOpen((prev) => !prev);
                }}
                className="primary-action inline-flex items-center gap-1.5"
              >
                <Plus size={15} />
                <span>Nova Fábrica Cliente</span>
              </button>
            </div>

            {panelFeedback && (
              <div
                className={`mx-5 mt-4 p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-3 ${
                  panelFeedback.type === "error"
                    ? "bg-rose-50 border-rose-200 text-rose-800"
                    : "bg-emerald-50 border-emerald-200 text-emerald-900"
                }`}
              >
                <span className="font-semibold">{panelFeedback.text}</span>
                {panelFeedback.tenantId && onSwitchTenant && !inSandbox && (
                  <button
                    type="button"
                    onClick={() => onSwitchTenant(panelFeedback.tenantId!)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs cursor-pointer transition"
                  >
                    Abrir Fábrica Agora →
                  </button>
                )}
              </div>
            )}

            {newTenantOpen && (
              <form
                onSubmit={handleCreateTenant}
                className="p-5 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                <label className="field !mb-0">
                  <span>Nome Fantasia *</span>
                  <input
                    type="text"
                    required
                    value={newFantasia}
                    onChange={(e) => setNewFantasia(e.target.value)}
                    placeholder="Ex: POLIFILME EMBALAGENS"
                  />
                </label>
                <label className="field !mb-0">
                  <span>Razão Social</span>
                  <input
                    type="text"
                    value={newRazao}
                    onChange={(e) => setNewRazao(e.target.value)}
                    placeholder="Ex: POLIFILME INDUSTRIA LTDA"
                  />
                </label>
                <label className="field !mb-0">
                  <span>CNPJ</span>
                  <input
                    type="text"
                    value={newCnpj}
                    onChange={(e) => setNewCnpj(e.target.value)}
                    placeholder="00.000.000/0001-00"
                  />
                </label>
                <label className="field !mb-0">
                  <span>Cidade / UF</span>
                  <input
                    type="text"
                    value={newCidadeUf}
                    onChange={(e) => setNewCidadeUf(e.target.value)}
                    placeholder="Ex: FORTALEZA · CE"
                  />
                </label>
                <label className="field !mb-0">
                  <span>E-mail Admin da Fábrica</span>
                  <input
                    type="email"
                    value={newEmailResp}
                    onChange={(e) => setNewEmailResp(e.target.value)}
                    placeholder="gestao@empresa.com.br"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="field !mb-0">
                    <span>Plano</span>
                    <select
                      value={newPlano}
                      onChange={(e) => setNewPlano(e.target.value as SaasPlanId)}
                    >
                      <option value="ESSENCIAL">Essencial (5 máq.)</option>
                      <option value="PROFISSIONAL">Profissional (15 máq.)</option>
                      <option value="INDUSTRIAL">Industrial (60 máq.)</option>
                    </select>
                  </label>
                  <label className="field !mb-0">
                    <span>Status Inicial</span>
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value as SaasSubscriptionStatus)}
                    >
                      <option value="TRIAL">Trial 14 dias</option>
                      <option value="ATIVO">Ativo Pago</option>
                    </select>
                  </label>
                </div>
                <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setNewTenantOpen(false)}
                    className="cancel-action"
                  >
                    Cancelar
                  </button>
                  <button type="submit" disabled={saving || busyTenantAction} className="primary-action">
                    {busyTenantAction ? "Provisionando..." : "Cadastrar Fábrica no SaaS"}
                  </button>
                </div>
              </form>
            )}

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Empresa / Tenant</th>
                    <th>Plano & Limites</th>
                    <th>Status</th>
                    <th>Mensalidade</th>
                    <th>Admin / Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {tenants.map((t) => {
                    const badge = STATUS_BADGES[t.statusAssinatura];
                    const isDbMulti = (multiTenantDbActive ?? getMultiTenantContext().multiTenantDbActive) && !inSandbox;
                    const isCurrentActive = Boolean(activeTenantId && t.id === activeTenantId);
                    return (
                      <tr key={t.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-8 h-8 rounded-lg text-white font-extrabold text-xs flex items-center justify-center shrink-0"
                              style={{ backgroundColor: t.branding?.corPrimaria || "#1d68f2" }}
                            >
                              {t.branding?.sigla || t.nomeFantasia.slice(0, 2)}
                            </span>
                            <div>
                              <strong className="text-slate-900">{t.nomeFantasia}</strong>
                              <span className="cell-sub">
                                {t.cidadeUf || "—"} {t.cnpj ? `· CNPJ ${t.cnpj}` : ""}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <select
                            value={t.plano}
                            disabled={saving || busyTenantAction}
                            onChange={(e) =>
                              void handleChangeTenantPlan(t.id, e.target.value as SaasPlanId)
                            }
                            className="bg-white border border-slate-300 rounded px-2 py-1 text-xs font-semibold text-slate-800"
                          >
                            {Object.values(SAAS_PLANS).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.nome} ({t.maquinasEmUso}/{p.maxMaquinas} máq.)
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            value={t.statusAssinatura}
                            disabled={saving || busyTenantAction}
                            onChange={(e) =>
                              void handleUpdateTenantStatus(
                                t.id,
                                e.target.value as SaasSubscriptionStatus
                              )
                            }
                            className={`text-xs font-bold px-2 py-1 rounded border cursor-pointer ${badge.cls}`}
                          >
                            <option value="ATIVO">Ativo</option>
                            <option value="TRIAL">Trial 14d</option>
                            <option value="INADIMPLENTE">Inadimplente</option>
                            <option value="SUSPENSO">Suspenso</option>
                          </select>
                        </td>
                        <td className="font-bold tabular-nums text-slate-900">
                          {t.plano === "FUNDADOR"
                            ? "Âncora #1"
                            : formatCurrencyBrl(t.valorMensal || 0)}
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500 font-mono">
                              {t.emailResponsavel}
                            </span>
                            {isDbMulti && onSwitchTenant ? (
                              isCurrentActive ? (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-700">
                                  <Check size={11} />
                                  <span>Ativa agora</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onSwitchTenant(t.id)}
                                  disabled={saving || busyTenantAction}
                                  title="Alternar o sistema para operar os dados desta fábrica"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-bold text-blue-700 cursor-pointer disabled:opacity-50"
                                >
                                  <ExternalLink size={11} />
                                  <span>Abrir Fábrica</span>
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={() => void onSaveBranding(t.branding)}
                                disabled={saving || inSandbox}
                                title="Carregar identidade White-Label desta empresa na sessão"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
                              >
                                <ExternalLink size={11} />
                                <span>Aplicar</span>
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
        </div>
      )}

      {/* ================================================================= */}
      {/* ABA 4: PLANOS COMERCIAIS & SCRIPT SQL MULTI-TENANT                */}
      {/* ================================================================= */}
      {subTab === "arquitetura" && (
        <div className="space-y-5">
          {/* Tabela de Planos Recomendados */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(["ESSENCIAL", "PROFISSIONAL", "INDUSTRIAL"] as SaasPlanId[]).map((pid) => {
              const plan = SAAS_PLANS[pid];
              const featured = pid === "PROFISSIONAL";
              return (
                <div
                  key={pid}
                  className={`rounded-xl p-5 border flex flex-col justify-between gap-4 ${
                    featured
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-900 border-slate-200"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[11px] font-extrabold uppercase tracking-wider ${
                          featured ? "text-amber-400" : "text-blue-600"
                        }`}
                      >
                        {featured ? "CARRO-CHEFE RECOMENDADO" : "PLANO SAAS"}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                          featured ? "bg-white/10 text-white" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        Até {plan.maxMaquinas} máquinas
                      </span>
                    </div>

                    <div>
                      <h3 className="text-lg font-extrabold">{plan.nome}</h3>
                      <p
                        className={`text-xs mt-0.5 ${
                          featured ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        {plan.subtitulo}
                      </p>
                    </div>

                    <div className="pt-1">
                      <div className="text-2xl font-extrabold tabular-nums">
                        {formatCurrencyBrl(plan.precoMensalSugerido)}
                        <span
                          className={`text-xs font-medium ${
                            featured ? "text-slate-400" : "text-slate-500"
                          }`}
                        >
                          /mês
                        </span>
                      </div>
                      <div
                        className={`text-[11px] mt-0.5 ${
                          featured ? "text-slate-300" : "text-slate-500"
                        }`}
                      >
                        + Implantação única de {formatCurrencyBrl(plan.taxaImplantacaoSugerida)}
                      </div>
                    </div>

                    <ul className="space-y-1.5 pt-2">
                      {plan.recursos.map((rec) => (
                        <li
                          key={rec}
                          className={`text-xs flex items-start gap-2 ${
                            featured ? "text-slate-200" : "text-slate-700"
                          }`}
                        >
                          <CheckCircle2
                            size={14}
                            className={`shrink-0 mt-0.5 ${
                              featured ? "text-emerald-400" : "text-emerald-600"
                            }`}
                          />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Gerador de SQL Multi-Tenant */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 uppercase tracking-wider">
                  <ShieldCheck size={14} />
                  <span>Script de Isolamento Real no Supabase (PostgreSQL + RLS)</span>
                </div>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  Migração Multi-Tenant Segura (Preserva 100% os dados da empresa âncora)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cria tabelas <code>tenants</code> e <code>tenant_members</code>, adiciona <code>tenant_id</code> em todas as tabelas, converte <code>app_storage</code> para chave composta, ativa RLS e cria a RPC atômica de baixa WIP.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate("Especificação ERP")}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold cursor-pointer transition whitespace-nowrap"
                >
                  <ExternalLink size={14} />
                  <span>Abrir Especificação ERP (DER + Regras + PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer transition"
                >
                  {copiedSql ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  <span>{copiedSql ? "SQL Copiado!" : "Copiar Script SQL"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSql}
                  className="primary-action inline-flex items-center gap-1.5"
                >
                  <Download size={14} />
                  <span>Baixar .SQL</span>
                </button>
              </div>
            </div>

            <pre className="bg-slate-950 text-slate-100 rounded-xl p-4 text-[11.5px] font-mono overflow-x-auto max-h-[380px] leading-relaxed">
              {sqlScript}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
