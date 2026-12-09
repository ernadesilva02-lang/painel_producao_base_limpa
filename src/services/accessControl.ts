import { Sector, SECTORS, UserAccessProfile, UserRole } from "../types/forpack";
import { MultiTenantContext } from "../types/saas";
import { isSandboxMode } from "./demoSandbox";
import { getActiveTenantBranding } from "./tenantService";

export const ACCESS_STORAGE_KEY = "config:acessos_usuarios";

export const DEFAULT_ADMIN_EMAILS = [
  "ernadesilva02@gmail.com",
  "ernades_s@hotmail.com",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrador",
  PCP: "PCP / Planejamento",
  EXPEDICAO: "Expedição / Estoque",
  SETOR: "Terminal de Setor",
};

export const ADMIN_NAV_ITEMS = [
  "Visão geral",
  "Central de prazos",
  "Lançamentos",
  "Relatório diário",
  "Painel mensal",
  "Pedidos / OP",
  "Programação PCP",
  "Produção",
  "Estoque Acabado",
  "Relatórios",
  "Custos & Insumos",
  "Cadastros",
  "SaaS & White-Label",
  "Especificação ERP",
];

export const PCP_NAV_ITEMS = [
  "Visão geral",
  "Central de prazos",
  "Lançamentos",
  "Relatório diário",
  "Painel mensal",
  "Pedidos / OP",
  "Programação PCP",
  "Produção",
  "Estoque Acabado",
  "Relatórios",
  "Cadastros",
];

export const EXPEDICAO_NAV_ITEMS = [
  "Estoque Acabado",
  "Pedidos / OP",
  "Relatórios",
];

export const SETOR_NAV_ITEMS = [
  "Lançamentos",
  "Produção",
  "Relatório diário",
];

export function getSuggestedSectorAccounts(
  slug?: string
): Omit<UserAccessProfile, "updatedAt">[] {
  const cleanSlug = (slug || getActiveTenantBranding().slug || "fabrica")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
  return [
    { email: `pcp@${cleanSlug}.local`, name: "Planejamento PCP", role: "PCP", ativo: true },
    { email: `expedicao@${cleanSlug}.local`, name: "Expedição / Produto Acabado", role: "EXPEDICAO", ativo: true },
    { email: `extrusao@${cleanSlug}.local`, name: "Setor Extrusão", role: "SETOR", setor: "EXTRUSÃO", ativo: true },
    { email: `laminacao@${cleanSlug}.local`, name: "Setor Laminação", role: "SETOR", setor: "LAMINAÇÃO", ativo: true },
    { email: `impressao@${cleanSlug}.local`, name: "Setor Impressão", role: "SETOR", setor: "IMPRESSÃO", ativo: true },
    { email: `rebobinadeira@${cleanSlug}.local`, name: "Setor Rebobinadeira", role: "SETOR", setor: "REBOBINADEIRA", ativo: true },
    { email: `corte@${cleanSlug}.local`, name: "Setor Corte", role: "SETOR", setor: "CORTE", ativo: true },
  ];
}

export const SUGGESTED_SECTOR_ACCOUNTS = getSuggestedSectorAccounts("forpack");

export interface ResolvedPermissions {
  email: string;
  role: UserRole;
  setor?: Sector;
  roleLabel: string;
  allowedNavItems: string[];
  defaultNavItem: string;
  canManageAccess: boolean;
  canViewCosts: boolean;
  canManageFinishedStock: boolean;
  canDeleteProduction: boolean;
  canEditProduction: boolean;
  canManageOrders: boolean;
  canProgramPcp: boolean;
  canManageRegistries: boolean;
  lockedSector?: Sector;
  blocked: boolean;
  unregistered: boolean;
}

export function normalizeEmail(email?: string | null): string {
  return (email || "").trim().toLowerCase();
}

export function isDefaultAdminEmail(email?: string | null): boolean {
  return DEFAULT_ADMIN_EMAILS.includes(normalizeEmail(email));
}

function inferRoleFromEmailPrefix(email: string): { role: UserRole; setor?: Sector } | null {
  const local = email.split("@")[0] || "";
  if (!local) return null;
  if (local.startsWith("pcp")) return { role: "PCP" };
  if (local.startsWith("exped")) return { role: "EXPEDICAO" };
  if (local.startsWith("extrus")) return { role: "SETOR", setor: "EXTRUSÃO" };
  if (local.startsWith("lamin")) return { role: "SETOR", setor: "LAMINAÇÃO" };
  if (local.startsWith("impres")) return { role: "SETOR", setor: "IMPRESSÃO" };
  if (local.startsWith("rebob")) return { role: "SETOR", setor: "REBOBINADEIRA" };
  if (local.startsWith("corte")) return { role: "SETOR", setor: "CORTE" };
  return null;
}

function normalizeSector(raw?: string): Sector | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  return SECTORS.find(s => s === upper);
}

function buildPermissions(
  email: string,
  role: UserRole,
  setor: Sector | undefined,
  opts: { blocked?: boolean; unregistered?: boolean } = {}
): ResolvedPermissions {
  const blocked = Boolean(opts.blocked);
  const unregistered = Boolean(opts.unregistered);

  if (blocked) {
    return {
      email,
      role,
      setor,
      roleLabel: "Acesso bloqueado",
      allowedNavItems: [],
      defaultNavItem: "Lançamentos",
      canManageAccess: false,
      canViewCosts: false,
      canManageFinishedStock: false,
      canDeleteProduction: false,
      canEditProduction: false,
      canManageOrders: false,
      canProgramPcp: false,
      canManageRegistries: false,
      lockedSector: setor,
      blocked: true,
      unregistered,
    };
  }

  if (role === "ADMIN") {
    return {
      email,
      role: "ADMIN",
      roleLabel: "Administrador",
      allowedNavItems: ADMIN_NAV_ITEMS,
      defaultNavItem: "Visão geral",
      canManageAccess: true,
      canViewCosts: true,
      canManageFinishedStock: true,
      canDeleteProduction: true,
      canEditProduction: true,
      canManageOrders: true,
      canProgramPcp: true,
      canManageRegistries: true,
      blocked: false,
      unregistered: false,
    };
  }

  if (role === "PCP") {
    return {
      email,
      role: "PCP",
      roleLabel: "PCP / Planejamento",
      allowedNavItems: PCP_NAV_ITEMS,
      defaultNavItem: "Visão geral",
      canManageAccess: false,
      canViewCosts: false,
      canManageFinishedStock: true,
      canDeleteProduction: false,
      canEditProduction: true,
      canManageOrders: true,
      canProgramPcp: true,
      canManageRegistries: true,
      blocked: false,
      unregistered: false,
    };
  }

  if (role === "EXPEDICAO") {
    return {
      email,
      role: "EXPEDICAO",
      roleLabel: "Expedição / Estoque",
      allowedNavItems: EXPEDICAO_NAV_ITEMS,
      defaultNavItem: "Estoque Acabado",
      canManageAccess: false,
      canViewCosts: false,
      canManageFinishedStock: true,
      canDeleteProduction: false,
      canEditProduction: false,
      canManageOrders: false,
      canProgramPcp: false,
      canManageRegistries: false,
      blocked: false,
      unregistered: false,
    };
  }

  const validSector = normalizeSector(setor);
  return {
    email,
    role: "SETOR",
    setor: validSector,
    roleLabel: validSector ? `Setor ${validSector}` : "Terminal de Setor",
    allowedNavItems: SETOR_NAV_ITEMS,
    defaultNavItem: "Lançamentos",
    canManageAccess: false,
    canViewCosts: false,
    canManageFinishedStock: false,
    canDeleteProduction: false,
    canEditProduction: true,
    canManageOrders: false,
    canProgramPcp: false,
    canManageRegistries: false,
    lockedSector: validSector,
    blocked: false,
    unregistered: false,
  };
}

export function resolveUserPermissions(
  rawEmail: string | undefined,
  profiles: UserAccessProfile[],
  rowsLoaded: boolean,
  tenantCtx?: MultiTenantContext
): ResolvedPermissions {
  const email = normalizeEmail(rawEmail);

  // Sessão Sandbox Demo sempre preserva acesso total isolado em memória
  if (isSandboxMode() && email === "demo@saas-embalagens.com") {
    return buildPermissions(email, "ADMIN", undefined);
  }

  // Modo Multi-Tenant no Supabase ativo: valida assinatura e vínculo real em tenant_members
  if (tenantCtx?.multiTenantDbActive) {
    if (tenantCtx.subscriptionBlocked) {
      return buildPermissions(email, "SETOR", undefined, { blocked: true });
    }

    const membership = tenantCtx.activeMembership;
    if (!membership) {
      return buildPermissions(email, "SETOR", undefined, {
        blocked: true,
        unregistered: true,
      });
    }

    if (isDefaultAdminEmail(email) || membership.role === "ADMIN") {
      return buildPermissions(email, "ADMIN", undefined);
    }

    const matchedInTenant = profiles.find(p => normalizeEmail(p.email) === email);
    if (matchedInTenant && matchedInTenant.ativo === false) {
      return buildPermissions(email, matchedInTenant.role, matchedInTenant.setor, { blocked: true });
    }

    return buildPermissions(
      email,
      matchedInTenant?.role || membership.role,
      matchedInTenant?.setor || membership.setorPermitido
    );
  }

  // Modo legado (antes da execução do SQL Multi-Tenant)
  if (isDefaultAdminEmail(email)) {
    return buildPermissions(email, "ADMIN", undefined);
  }

  const matched = profiles.find(p => normalizeEmail(p.email) === email);
  if (matched) {
    if (matched.ativo === false) {
      return buildPermissions(email, matched.role, matched.setor, { blocked: true });
    }
    return buildPermissions(email, matched.role, matched.setor);
  }

  const inferred = inferRoleFromEmailPrefix(email);
  if (inferred) {
    return buildPermissions(email, inferred.role, inferred.setor);
  }

  // Enquanto os dados iniciais ainda estão carregando, não bloqueia prematuramente
  if (!rowsLoaded) {
    return buildPermissions(email, "SETOR", undefined);
  }

  // E-mail autenticado sem perfil configurado nem prefixo de setor
  return buildPermissions(email, "SETOR", undefined, {
    blocked: true,
    unregistered: true,
  });
}
