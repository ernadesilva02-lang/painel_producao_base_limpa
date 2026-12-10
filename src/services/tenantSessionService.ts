import { SECTORS, Sector, UserAccessProfile } from "../types/forpack";
import {
  MultiTenantContext,
  SaasPlanId,
  SaasSubscriptionStatus,
  SaasTenantRecord,
  TenantBranding,
  TenantMemberRole,
  TenantMembership,
} from "../types/saas";
import { getActiveSupabaseUrl, getAuthHeaders } from "./supabaseApi";
import { isContingencyOfflineMode } from "./dbConfigService";
import { isDefaultAdminEmail } from "./accessControl";
import {
  applyTenantBranding,
  DEFAULT_TENANT_BRANDING,
  getActiveTenantBranding,
  resetBrandingToPlatformLogin,
  setActiveTenantDbId,
} from "./tenantService";
import { isSandboxMode } from "./demoSandbox";

const SELECTED_TENANT_PREF_PREFIX = "saas_selected_tenant_for_";

interface RawTenantRow {
  id: string;
  slug?: string;
  nome_fantasia?: string;
  razao_social?: string | null;
  cnpj?: string | null;
  endereco?: string | null;
  cidade_uf?: string | null;
  logo_url?: string | null;
  cor_primaria?: string | null;
  marca_etiqueta?: string | null;
  plano_id?: string | null;
  status_assinatura?: string | null;
  max_maquinas?: number | null;
  max_usuarios?: number | null;
}

interface RawMemberRow {
  id: string;
  tenant_id: string;
  user_id?: string | null;
  email: string;
  nome?: string | null;
  role: string;
  setor_permitido?: string | null;
  ativo: boolean;
}

const EMPTY_CONTEXT: MultiTenantContext = {
  multiTenantDbActive: false,
  activeTenantId: null,
  memberships: [],
  activeMembership: null,
  subscriptionBlocked: false,
  resolvedForEmail: null,
};

let currentContext: MultiTenantContext = { ...EMPTY_CONTEXT };
const contextListeners = new Set<(ctx: MultiTenantContext) => void>();

function notifyContextListeners() {
  contextListeners.forEach((cb) => {
    try {
      cb(currentContext);
    } catch {
      /* ignora erro individual */
    }
  });
}

export function getMultiTenantContext(): MultiTenantContext {
  return currentContext;
}

export function onMultiTenantContextChange(
  cb: (ctx: MultiTenantContext) => void
): () => void {
  contextListeners.add(cb);
  return () => {
    contextListeners.delete(cb);
  };
}

function normalizeRole(raw?: string | null): TenantMemberRole {
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "ADMIN") return "ADMIN";
  if (upper === "PCP") return "PCP";
  if (upper === "EXPEDICAO") return "EXPEDICAO";
  return "SETOR";
}

function normalizePlan(raw?: string | null): SaasPlanId {
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "ESSENCIAL" || upper === "PROFISSIONAL" || upper === "INDUSTRIAL" || upper === "FUNDADOR") {
    return upper;
  }
  return "PROFISSIONAL";
}

function normalizeStatus(raw?: string | null): SaasSubscriptionStatus {
  const upper = (raw || "").trim().toUpperCase();
  if (upper === "ATIVO" || upper === "TRIAL" || upper === "INADIMPLENTE" || upper === "SUSPENSO") {
    return upper;
  }
  return "ATIVO";
}

function normalizeSector(raw?: string | null): Sector | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  return SECTORS.find((s) => s === upper);
}

function getSavedTenantPreference(email: string): string | null {
  try {
    return localStorage.getItem(`${SELECTED_TENANT_PREF_PREFIX}${email.toLowerCase().trim()}`);
  } catch {
    return null;
  }
}

function saveTenantPreference(email: string | null, tenantId: string): void {
  if (!email) return;
  try {
    localStorage.setItem(`${SELECTED_TENANT_PREF_PREFIX}${email.toLowerCase().trim()}`, tenantId);
  } catch {
    /* ignore */
  }
}

function applyMembershipBranding(membership: TenantMembership) {
  const current = getActiveTenantBranding();
  const isSameTenant = current.tenantId === membership.tenantId || current.slug === membership.slug;
  applyTenantBranding(
    {
      ...(isSameTenant ? current : {}),
      tenantId: membership.tenantId,
      slug: membership.slug,
      nomeFantasia: membership.nomeFantasia,
      razaoSocial: membership.razaoSocial || membership.nomeFantasia.toUpperCase(),
      cnpj: membership.cnpj || "",
      endereco: membership.endereco || "",
      cidadeUf: membership.cidadeUf || "",
      corPrimaria: membership.corPrimaria || "#1d68f2",
      marcaEtiqueta: membership.marcaEtiqueta || membership.nomeFantasia,
      logoDataUrl: membership.logoUrl || (isSameTenant ? current.logoDataUrl : "") || "",
      setoresAtivos: isSameTenant && current.setoresAtivos?.length ? current.setoresAtivos : [...SECTORS],
    },
    { persistLocal: true }
  );
}

function isMissingRelationResponse(status: number, bodyText: string): boolean {
  if (status === 404) return true;
  const lower = bodyText.toLowerCase();
  return (
    lower.includes("pgrst205") ||
    lower.includes("42p01") ||
    lower.includes("could not find the table") ||
    lower.includes("does not exist")
  );
}

/**
 * Resolve as fábricas (tenants) e papéis vinculados ao usuário autenticado no Supabase.
 * Se o banco ainda estiver no modo legado (antes da execução do SQL Multi-Tenant),
 * retorna multiTenantDbActive=false de forma transparente sem afetar a operação atual.
 */
export async function resolveTenantSession(
  email: string,
  userId?: string
): Promise<MultiTenantContext> {
  const cleanEmail = (email || "").trim().toLowerCase();
  if (!cleanEmail || isSandboxMode() || isContingencyOfflineMode()) {
    setActiveTenantDbId(null);
    currentContext = { ...EMPTY_CONTEXT, resolvedForEmail: cleanEmail || null };
    notifyContextListeners();
    return currentContext;
  }

  try {
    const baseUrl = getActiveSupabaseUrl();
    const headers = getAuthHeaders();
    const [membersRes, tenantsRes] = await Promise.all([
      fetch(
        `${baseUrl}/rest/v1/tenant_members?select=id,tenant_id,user_id,email,nome,role,setor_permitido,ativo&ativo=eq.true`,
        { headers, cache: "no-store" }
      ),
      fetch(
        `${baseUrl}/rest/v1/tenants?select=id,slug,nome_fantasia,razao_social,cnpj,endereco,cidade_uf,logo_url,cor_primaria,marca_etiqueta,plano_id,status_assinatura,max_maquinas,max_usuarios`,
        { headers, cache: "no-store" }
      ),
    ]);

    if (!membersRes.ok || !tenantsRes.ok) {
      const errText = !membersRes.ok ? await membersRes.text() : await tenantsRes.text();
      const status = !membersRes.ok ? membersRes.status : tenantsRes.status;
      if (isMissingRelationResponse(status, errText)) {
        // Banco ainda em operação single-tenant (SQL Multi-Tenant ainda não executado)
        setActiveTenantDbId(null);
        currentContext = { ...EMPTY_CONTEXT, resolvedForEmail: cleanEmail };
        notifyContextListeners();
        return currentContext;
      }
      throw new Error(errText || `HTTP ${status}`);
    }

    const rawMembers = (await membersRes.json()) as RawMemberRow[];
    const rawTenants = (await tenantsRes.json()) as RawTenantRow[];
    const tenantMap = new Map(rawTenants.map((t) => [t.id, t]));

    const myMembers = (Array.isArray(rawMembers) ? rawMembers : []).filter((m) => {
      if (!m || m.ativo === false) return false;
      const emailMatch = (m.email || "").trim().toLowerCase() === cleanEmail;
      const idMatch = Boolean(userId && m.user_id && m.user_id === userId);
      return emailMatch || idMatch;
    });

    const memberships: TenantMembership[] = [];
    for (const m of myMembers) {
      const t = tenantMap.get(m.tenant_id);
      if (!t) continue;
      const nome = (t.nome_fantasia || t.slug || "PLANTA").trim();
      memberships.push({
        memberId: m.id,
        tenantId: t.id,
        slug: (t.slug || "planta").trim().toLowerCase(),
        nomeFantasia: nome,
        razaoSocial: (t.razao_social || nome.toUpperCase()).trim(),
        cnpj: (t.cnpj || "").trim(),
        endereco: (t.endereco || "").trim(),
        cidadeUf: (t.cidade_uf || "").trim(),
        logoUrl: t.logo_url || undefined,
        corPrimaria: t.cor_primaria || "#1d68f2",
        marcaEtiqueta: (t.marca_etiqueta || nome).trim(),
        planoId: normalizePlan(t.plano_id),
        statusAssinatura: normalizeStatus(t.status_assinatura),
        maxMaquinas: Number(t.max_maquinas) || 15,
        maxUsuarios: Number(t.max_usuarios) || 30,
        role: normalizeRole(m.role),
        setorPermitido: normalizeSector(m.setor_permitido),
        ativo: m.ativo !== false,
      });
    }

    const isFounder = isDefaultAdminEmail(cleanEmail);
    const domainPart = cleanEmail.includes("@") ? cleanEmail.split("@")[1] : "";
    const domainMatched =
      !isFounder && domainPart
        ? memberships.find(
            (m) =>
              domainPart === `${m.slug}.local` ||
              domainPart.startsWith(`${m.slug}.`)
          )
        : undefined;

    const savedId = getSavedTenantPreference(cleanEmail);
    const chosen =
      domainMatched ||
      (savedId ? memberships.find((m) => m.tenantId === savedId) : undefined) ||
      memberships.find((m) => m.statusAssinatura === "ATIVO" || m.statusAssinatura === "TRIAL") ||
      memberships[0] ||
      null;

    // Usuários operacionais de uma empresa (não fundadores) ficam restritos exclusivamente à própria fábrica
    const exposedMemberships = isFounder ? memberships : chosen ? [chosen] : [];

    const subscriptionBlocked = Boolean(
      chosen && chosen.statusAssinatura !== "ATIVO" && chosen.statusAssinatura !== "TRIAL"
    );

    if (chosen && !subscriptionBlocked) {
      setActiveTenantDbId(chosen.tenantId);
      applyMembershipBranding(chosen);
      saveTenantPreference(cleanEmail, chosen.tenantId);
    } else {
      setActiveTenantDbId(null);
      if (chosen) {
        applyMembershipBranding(chosen);
      }
    }

    currentContext = {
      multiTenantDbActive: true,
      activeTenantId: chosen?.tenantId ?? null,
      memberships: exposedMemberships,
      activeMembership: chosen,
      subscriptionBlocked,
      subscriptionStatus: chosen?.statusAssinatura,
      resolvedForEmail: cleanEmail,
    };
    notifyContextListeners();
    return currentContext;
  } catch (err) {
    console.warn("[tenantSessionService] Aviso ao resolver vínculo multi-tenant:", err);
    setActiveTenantDbId(null);
    currentContext = { ...EMPTY_CONTEXT, resolvedForEmail: cleanEmail };
    notifyContextListeners();
    return currentContext;
  }
}

export function switchActiveTenant(tenantId: string): TenantMembership | null {
  if (!currentContext.multiTenantDbActive) return null;
  if (!isDefaultAdminEmail(currentContext.resolvedForEmail)) return null;
  const target = currentContext.memberships.find((m) => m.tenantId === tenantId);
  if (!target) return null;

  const blocked =
    target.statusAssinatura !== "ATIVO" && target.statusAssinatura !== "TRIAL";

  saveTenantPreference(currentContext.resolvedForEmail, target.tenantId);
  setActiveTenantDbId(blocked ? null : target.tenantId);
  applyMembershipBranding(target);

  currentContext = {
    ...currentContext,
    activeTenantId: target.tenantId,
    activeMembership: target,
    subscriptionBlocked: blocked,
    subscriptionStatus: target.statusAssinatura,
  };
  notifyContextListeners();
  return target;
}

export function clearTenantSession(): void {
  setActiveTenantDbId(null);
  resetBrandingToPlatformLogin();
  currentContext = { ...EMPTY_CONTEXT };
  notifyContextListeners();
}

export async function syncTenantBrandingToDb(branding: TenantBranding): Promise<void> {
  if (!currentContext.multiTenantDbActive || !currentContext.activeTenantId || isSandboxMode() || isContingencyOfflineMode()) {
    return;
  }
  const tenantId = currentContext.activeTenantId;
  try {
    const res = await fetch(
      `${getActiveSupabaseUrl()}/rest/v1/tenants?id=eq.${encodeURIComponent(tenantId)}`,
      {
        method: "PATCH",
        headers: getAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          nome_fantasia: branding.nomeFantasia,
          razao_social: branding.razaoSocial,
          cnpj: branding.cnpj,
          endereco: branding.endereco,
          cidade_uf: branding.cidadeUf,
          cor_primaria: branding.corPrimaria,
          marca_etiqueta: branding.marcaEtiqueta,
          logo_url: branding.logoDataUrl || null,
          updated_at: new Date().toISOString(),
        }),
      }
    );
    if (res.ok && currentContext.activeMembership) {
      const updatedMembership: TenantMembership = {
        ...currentContext.activeMembership,
        nomeFantasia: branding.nomeFantasia,
        razaoSocial: branding.razaoSocial,
        cnpj: branding.cnpj,
        endereco: branding.endereco,
        cidadeUf: branding.cidadeUf,
        corPrimaria: branding.corPrimaria,
        marcaEtiqueta: branding.marcaEtiqueta,
        logoUrl: branding.logoDataUrl,
      };
      currentContext = {
        ...currentContext,
        activeMembership: updatedMembership,
        memberships: currentContext.memberships.map((m) =>
          m.tenantId === tenantId ? updatedMembership : m
        ),
      };
      notifyContextListeners();
    }
  } catch (err) {
    console.warn("[tenantSessionService] Falha ao sincronizar marca em public.tenants:", err);
  }
}

export async function syncTenantMembersFromProfiles(
  profiles: UserAccessProfile[]
): Promise<void> {
  if (!currentContext.multiTenantDbActive || !currentContext.activeTenantId || isSandboxMode() || isContingencyOfflineMode()) {
    return;
  }
  const tenantId = currentContext.activeTenantId;
  const payload = profiles
    .filter((p) => p.email && p.email.trim())
    .map((p) => ({
      tenant_id: tenantId,
      email: p.email.trim().toLowerCase(),
      nome: (p.name || "").trim() || null,
      role: p.role,
      setor_permitido: p.role === "SETOR" && p.setor ? p.setor : null,
      ativo: p.ativo !== false,
      updated_at: new Date().toISOString(),
    }));

  if (payload.length === 0) return;

  try {
    await fetch(
      `${getActiveSupabaseUrl()}/rest/v1/tenant_members?on_conflict=tenant_id,email`,
      {
        method: "POST",
        headers: getAuthHeaders({
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        }),
        body: JSON.stringify(payload),
      }
    );
  } catch (err) {
    console.warn("[tenantSessionService] Falha ao sincronizar tenant_members:", err);
  }
}

export async function provisionTenantInDb(
  tenant: SaasTenantRecord
): Promise<string | null> {
  if (!currentContext.multiTenantDbActive || isSandboxMode() || isContingencyOfflineMode()) {
    return null;
  }
  const res = await fetch(`${getActiveSupabaseUrl()}/rest/v1/rpc/provision_saas_tenant`, {
    method: "POST",
    headers: getAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      p_slug: tenant.slug,
      p_nome_fantasia: tenant.nomeFantasia,
      p_razao_social: tenant.razaoSocial,
      p_cnpj: tenant.cnpj,
      p_cidade_uf: tenant.cidadeUf,
      p_plano_id: tenant.plano,
      p_status_assinatura: tenant.statusAssinatura,
      p_valor_mensal: tenant.valorMensal,
      p_max_maquinas: tenant.maxMaquinas,
      p_max_usuarios: tenant.maxUsuarios,
      p_admin_email: tenant.emailResponsavel || null,
      p_cor_primaria: tenant.branding?.corPrimaria || "#1d68f2",
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || "Não foi possível provisionar a empresa no banco Multi-Tenant.");
  }
  const createdId = (await res.json()) as string;
  if (currentContext.resolvedForEmail) {
    await resolveTenantSession(currentContext.resolvedForEmail);
  }
  return createdId;
}

export async function loadPlatformTenantsFromDb(): Promise<SaasTenantRecord[]> {
  if (!currentContext.multiTenantDbActive || isSandboxMode() || isContingencyOfflineMode()) {
    return [];
  }
  try {
    const baseUrl = getActiveSupabaseUrl();
    const headers = getAuthHeaders();
    const [tenantsRes, subsRes, membersRes] = await Promise.all([
      fetch(
        `${baseUrl}/rest/v1/tenants?select=id,slug,nome_fantasia,razao_social,cnpj,endereco,cidade_uf,logo_url,cor_primaria,marca_etiqueta,plano_id,status_assinatura,max_maquinas,max_usuarios,trial_ate,created_at&order=created_at.asc`,
        { headers, cache: "no-store" }
      ),
      fetch(
        `${baseUrl}/rest/v1/tenant_subscriptions?select=tenant_id,valor_mensal`,
        { headers, cache: "no-store" }
      ),
      fetch(
        `${baseUrl}/rest/v1/tenant_members?select=tenant_id,email,role,ativo&ativo=eq.true`,
        { headers, cache: "no-store" }
      ),
    ]);

    if (!tenantsRes.ok) return [];
    const rawTenants = (await tenantsRes.json()) as Array<
      RawTenantRow & { trial_ate?: string | null; created_at?: string | null }
    >;
    const rawSubs = subsRes.ok
      ? ((await subsRes.json()) as Array<{ tenant_id: string; valor_mensal?: number | string | null }>)
      : [];
    const rawMembers = membersRes.ok
      ? ((await membersRes.json()) as Array<{ tenant_id: string; email?: string; role?: string }>)
      : [];

    const subMap = new Map(rawSubs.map((s) => [s.tenant_id, Number(s.valor_mensal) || 0]));

    return (Array.isArray(rawTenants) ? rawTenants : []).map((t) => {
      const nome = (t.nome_fantasia || t.slug || "PLANTA").trim();
      const slug = (t.slug || "planta").trim().toLowerCase();
      const sigla =
        nome
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((w) => w[0])
          .join("")
          .toUpperCase() || nome.slice(0, 2).toUpperCase();

      const membersForTenant = rawMembers.filter((m) => m.tenant_id === t.id);
      const adminMember =
        membersForTenant.find(
          (m) =>
            m.role === "ADMIN" &&
            m.email &&
            !["ernadesilva02@gmail.com", "ernades_s@hotmail.com"].includes(m.email.toLowerCase())
        ) || membersForTenant.find((m) => m.role === "ADMIN");

      const branding: TenantBranding = {
        tenantId: t.id,
        slug,
        nomeFantasia: nome,
        subtitulo: "GESTÃO INDUSTRIAL",
        sigla,
        marcaEtiqueta: (t.marca_etiqueta || nome).trim(),
        razaoSocial: (t.razao_social || nome.toUpperCase()).trim(),
        cnpj: (t.cnpj || "").trim(),
        endereco: (t.endereco || "").trim(),
        cidadeUf: (t.cidade_uf || "").trim(),
        logoDataUrl: t.logo_url || "",
        corPrimaria: t.cor_primaria || "#1d68f2",
        corSidebar: "#090f1d",
        setoresAtivos: [...SECTORS],
        onboardingConcluido: true,
      };

      return {
        id: t.id,
        slug,
        nomeFantasia: nome,
        razaoSocial: branding.razaoSocial,
        cnpj: branding.cnpj,
        cidadeUf: branding.cidadeUf,
        plano: normalizePlan(t.plano_id),
        statusAssinatura: normalizeStatus(t.status_assinatura),
        valorMensal: subMap.get(t.id) ?? 0,
        maxMaquinas: Number(t.max_maquinas) || 15,
        maquinasEmUso: 0,
        maxUsuarios: Number(t.max_usuarios) || 30,
        usuariosAtivos: Math.max(1, membersForTenant.length),
        emailResponsavel: adminMember?.email || "admin@" + slug + ".com.br",
        criadoEm: t.created_at ? t.created_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
        trialAte: t.trial_ate ? t.trial_ate.slice(0, 10) : undefined,
        branding,
      };
    });
  } catch (err) {
    console.warn("[tenantSessionService] Falha ao listar empresas no Supabase:", err);
    return [];
  }
}

export async function updateTenantInDb(
  tenantId: string,
  patch: {
    statusAssinatura?: SaasSubscriptionStatus;
    planoId?: SaasPlanId;
    maxMaquinas?: number;
    maxUsuarios?: number;
    valorMensal?: number;
  }
): Promise<void> {
  if (!currentContext.multiTenantDbActive || isSandboxMode()) {
    return;
  }
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.statusAssinatura !== undefined) body.status_assinatura = patch.statusAssinatura;
  if (patch.planoId !== undefined) body.plano_id = patch.planoId;
  if (patch.maxMaquinas !== undefined) body.max_maquinas = patch.maxMaquinas;
  if (patch.maxUsuarios !== undefined) body.max_usuarios = patch.maxUsuarios;

  const baseUrl = getActiveSupabaseUrl();
  const res = await fetch(
    `${baseUrl}/rest/v1/tenants?id=eq.${encodeURIComponent(tenantId)}`,
    {
      method: "PATCH",
      headers: getAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
    }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || "Não foi possível atualizar a assinatura no Supabase.");
  }

  if (patch.valorMensal !== undefined) {
    await fetch(
      `${baseUrl}/rest/v1/tenant_subscriptions?on_conflict=tenant_id`,
      {
        method: "POST",
        headers: getAuthHeaders({
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        }),
        body: JSON.stringify({
          tenant_id: tenantId,
          valor_mensal: patch.valorMensal,
          updated_at: new Date().toISOString(),
        }),
      }
    ).catch(() => {});
  }

  if (currentContext.resolvedForEmail) {
    await resolveTenantSession(currentContext.resolvedForEmail);
  }
}

export function resetTenantBrandingToAnchorDefault(): void {
  applyTenantBranding(DEFAULT_TENANT_BRANDING);
}
