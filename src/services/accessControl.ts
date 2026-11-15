import { Sector, SECTORS, UserAccessProfile, UserRole } from "../types/forpack";

export const ACCESS_STORAGE_KEY = "config:acessos_usuarios";

export const DEFAULT_ADMIN_EMAILS = [
  "ernadesilva02@gmail.com",
  "ernades_s@hotmail.com",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Administrador",
  PCP: "PCP / Planejamento",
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
  "Relatórios",
  "Custos & Insumos",
  "Cadastros",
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
  "Relatórios",
  "Cadastros",
];

export const SETOR_NAV_ITEMS = [
  "Lançamentos",
  "Produção",
  "Relatório diário",
];

export const SUGGESTED_SECTOR_ACCOUNTS: Omit<UserAccessProfile, "updatedAt">[] = [
  { email: "pcp@forpack.local", name: "Planejamento PCP", role: "PCP", ativo: true },
  { email: "extrusao@forpack.local", name: "Setor Extrusão", role: "SETOR", setor: "EXTRUSÃO", ativo: true },
  { email: "laminacao@forpack.local", name: "Setor Laminação", role: "SETOR", setor: "LAMINAÇÃO", ativo: true },
  { email: "impressao@forpack.local", name: "Setor Impressão", role: "SETOR", setor: "IMPRESSÃO", ativo: true },
  { email: "rebobinadeira@forpack.local", name: "Setor Rebobinadeira", role: "SETOR", setor: "REBOBINADEIRA", ativo: true },
  { email: "corte@forpack.local", name: "Setor Corte", role: "SETOR", setor: "CORTE", ativo: true },
];

export interface ResolvedPermissions {
  email: string;
  role: UserRole;
  setor?: Sector;
  roleLabel: string;
  allowedNavItems: string[];
  defaultNavItem: string;
  canManageAccess: boolean;
  canViewCosts: boolean;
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
      canDeleteProduction: false,
      canEditProduction: true,
      canManageOrders: true,
      canProgramPcp: true,
      canManageRegistries: true,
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
  rowsLoaded: boolean
): ResolvedPermissions {
  const email = normalizeEmail(rawEmail);

  // Admins padrão sempre preservam acesso total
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
