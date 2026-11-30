import { SECTORS } from "../types/forpack";
import {
  SaasPlanDefinition,
  SaasPlanId,
  SaasTenantRecord,
  TenantBranding,
} from "../types/saas";

export const TENANT_BRANDING_STORAGE_KEY = "config:tenant_branding";
export const SAAS_TENANTS_STORAGE_KEY = "config:saas_tenants_registry";
const LOCAL_ACTIVE_TENANT_KEY = "saas_active_tenant_branding_v1";

export const SAAS_PLANS: Record<SaasPlanId, SaasPlanDefinition> = {
  ESSENCIAL: {
    id: "ESSENCIAL",
    nome: "Essencial Fábrica",
    subtitulo: "Extrusoras e Corte/Solda iniciais",
    precoMensalSugerido: 790,
    taxaImplantacaoSugerida: 1500,
    maxMaquinas: 5,
    maxUsuarios: 10,
    recursos: [
      "Pedidos / OP e Programação PCP",
      "Pesagem na Balança e Romaneio PDF",
      "Etiquetas Térmicas Zebra (HTML + ZPL)",
      "White-Label (Logo, CNPJ e Etiquetas)",
    ],
  },
  PROFISSIONAL: {
    id: "PROFISSIONAL",
    nome: "Profissional MES",
    subtitulo: "Fábricas completas multi-setor",
    precoMensalSugerido: 1590,
    taxaImplantacaoSugerida: 2500,
    maxMaquinas: 15,
    maxUsuarios: 30,
    recursos: [
      "Tudo do Essencial Fábrica",
      "Fichas Técnicas CAD automáticas por setor",
      "Laminação (m²/kg) e Balanço de Massa",
      "Estoque WIP Semiacabado + Custos & Insumos",
    ],
  },
  INDUSTRIAL: {
    id: "INDUSTRIAL",
    nome: "Industrial Scale",
    subtitulo: "Plantas maiores e multi-unidades",
    precoMensalSugerido: 3200,
    taxaImplantacaoSugerida: 3500,
    maxMaquinas: 60,
    maxUsuarios: 120,
    recursos: [
      "Tudo do Profissional MES",
      "Múltiplos turnos e auditoria avançada",
      "Exportação gerencial e suporte prioritário",
      "Configuração dedicada por planta",
    ],
  },
  FUNDADOR: {
    id: "FUNDADOR",
    nome: "Parceiro Fundador (Âncora)",
    subtitulo: "Condição especial de validação fabril",
    precoMensalSugerido: 0,
    taxaImplantacaoSugerida: 0,
    maxMaquinas: 99,
    maxUsuarios: 99,
    recursos: [
      "Acesso irrestrito completo",
      "Cliente Âncora em produção real",
      "Atualizações contínuas da plataforma",
    ],
  },
};

export const SAAS_PLATFORM_BRANDING: TenantBranding = {
  tenantId: "platform-saas",
  slug: "plataforma",
  nomeFantasia: "FLEXMES",
  subtitulo: "GESTÃO INDUSTRIAL · EMBALAGENS",
  sigla: "FM",
  marcaEtiqueta: "FLEXMES",
  razaoSocial: "FLEXMES PLATAFORMA INDUSTRIAL SAAS",
  cnpj: "",
  endereco: "",
  cidadeUf: "",
  telefone: "",
  emailContato: "",
  logoDataUrl: "",
  corPrimaria: "#1685ff",
  corSidebar: "#090f1d",
  setoresAtivos: [...SECTORS],
  onboardingConcluido: true,
};

export const DEFAULT_TENANT_BRANDING: TenantBranding = {
  tenantId: "forpack-matriz",
  slug: "forpack",
  nomeFantasia: "FORPACK",
  subtitulo: "GESTÃO INDUSTRIAL",
  sigla: "FP",
  marcaEtiqueta: "FORPACK",
  razaoSocial: "FORPACK INDUSTRIA DE EMBALAGENS LTDA",
  cnpj: "34.522.879/0001-53",
  endereco: "RODM ESTADUAL CE 060 KM 26 Nº S/N - GUAIÚBA - CE",
  cidadeUf: "GUAIÚBA · CE",
  telefone: "",
  emailContato: "",
  logoDataUrl: "",
  corPrimaria: "#ff6b00",
  corSidebar: "#090f1d",
  setoresAtivos: [...SECTORS],
  onboardingConcluido: true,
};

let activeBranding: TenantBranding = { ...SAAS_PLATFORM_BRANDING };
const brandingListeners = new Set<(b: TenantBranding) => void>();

export function getLoginScreenBranding(): TenantBranding {
  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams(window.location.search);
      const requestedSlug = (params.get("empresa") || params.get("tenant") || "")
        .trim()
        .toLowerCase();
      if (requestedSlug) {
        const raw = localStorage.getItem(LOCAL_ACTIVE_TENANT_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<TenantBranding>;
          if ((parsed.slug || "").trim().toLowerCase() === requestedSlug) {
            return normalizeTenantBranding(parsed, SAAS_PLATFORM_BRANDING);
          }
        }
      }
    } catch {
      /* fallback neutro */
    }
  }
  return { ...SAAS_PLATFORM_BRANDING };
}

export function resetBrandingToPlatformLogin(): void {
  activeBranding = { ...SAAS_PLATFORM_BRANDING };
  try {
    localStorage.removeItem(LOCAL_ACTIVE_TENANT_KEY);
  } catch {
    /* localStorage indisponível */
  }
  if (typeof document !== "undefined") {
    document.title = `${SAAS_PLATFORM_BRANDING.nomeFantasia} · Gestão Industrial SaaS`;
    const root = document.documentElement;
    root.style.setProperty("--brand-accent", SAAS_PLATFORM_BRANDING.corPrimaria);
    root.style.setProperty("--bg-sidebar", SAAS_PLATFORM_BRANDING.corSidebar);
  }
  brandingListeners.forEach((cb) => {
    try {
      cb(activeBranding);
    } catch {
      /* ignora erro individual */
    }
  });
}

export function normalizeTenantBranding(
  input?: Partial<TenantBranding> | null,
  fallback: TenantBranding = DEFAULT_TENANT_BRANDING
): TenantBranding {
  const nome = (input?.nomeFantasia ?? fallback.nomeFantasia).trim() || fallback.nomeFantasia;
  const derivedSigla =
    nome
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || nome.slice(0, 2).toUpperCase();

  return {
    tenantId: (input?.tenantId ?? fallback.tenantId).trim() || fallback.tenantId,
    slug: (input?.slug ?? fallback.slug).trim().toLowerCase() || fallback.slug,
    nomeFantasia: nome,
    subtitulo: (input?.subtitulo ?? fallback.subtitulo).trim() || "GESTÃO INDUSTRIAL",
    sigla: (input?.sigla ?? derivedSigla).trim().toUpperCase().slice(0, 3) || "FP",
    marcaEtiqueta: (input?.marcaEtiqueta ?? nome).trim() || nome,
    razaoSocial: (input?.razaoSocial ?? fallback.razaoSocial).trim() || nome.toUpperCase(),
    cnpj: (input?.cnpj ?? fallback.cnpj).trim(),
    endereco: (input?.endereco ?? fallback.endereco).trim(),
    cidadeUf: (input?.cidadeUf ?? fallback.cidadeUf).trim(),
    telefone: (input?.telefone ?? fallback.telefone ?? "").trim(),
    emailContato: (input?.emailContato ?? fallback.emailContato ?? "").trim(),
    logoDataUrl: input?.logoDataUrl ?? fallback.logoDataUrl ?? "",
    corPrimaria: /^#[0-9a-fA-F]{6}$/.test(input?.corPrimaria || "")
      ? input!.corPrimaria!
      : fallback.corPrimaria,
    corSidebar: /^#[0-9a-fA-F]{6}$/.test(input?.corSidebar || "")
      ? input!.corSidebar!
      : fallback.corSidebar,
    setoresAtivos:
      Array.isArray(input?.setoresAtivos) && input!.setoresAtivos.length > 0
        ? input!.setoresAtivos
        : [...SECTORS],
    onboardingConcluido:
      input?.onboardingConcluido !== undefined
        ? Boolean(input.onboardingConcluido)
        : fallback.onboardingConcluido ?? true,
    updatedAt: input?.updatedAt,
  };
}

export function getActiveTenantBranding(): TenantBranding {
  return activeBranding;
}

export function onTenantBrandingChange(cb: (branding: TenantBranding) => void): () => void {
  brandingListeners.add(cb);
  return () => {
    brandingListeners.delete(cb);
  };
}

export function applyTenantBranding(
  next: Partial<TenantBranding> | TenantBranding,
  options: { persistLocal?: boolean } = { persistLocal: true }
): TenantBranding {
  const normalized = normalizeTenantBranding(next, DEFAULT_TENANT_BRANDING);
  activeBranding = normalized;

  if (options.persistLocal !== false) {
    try {
      localStorage.setItem(LOCAL_ACTIVE_TENANT_KEY, JSON.stringify(normalized));
    } catch {
      /* localStorage indisponível */
    }
  }

  if (typeof document !== "undefined") {
    document.title = `${normalized.nomeFantasia} · ${normalized.subtitulo}`;
    const root = document.documentElement;
    root.style.setProperty("--brand-accent", normalized.corPrimaria);
    root.style.setProperty("--bg-sidebar", normalized.corSidebar);
  }

  brandingListeners.forEach((cb) => {
    try {
      cb(normalized);
    } catch {
      /* ignora erro individual */
    }
  });

  return normalized;
}

let activeTenantDbId: string | null = null;

export function getActiveTenantDbId(): string | null {
  return activeTenantDbId;
}

export function setActiveTenantDbId(tenantId: string | null): void {
  activeTenantDbId = tenantId && tenantId.trim() ? tenantId.trim() : null;
}

/**
 * Namespaceia chaves de localStorage por tenantId para evitar colisão entre fábricas
 * ou durante demonstrações em modo Sandbox.
 */
export function getTenantStorageKey(baseKey: string, tenantId?: string): string {
  const tid = (tenantId || activeBranding.tenantId || "default")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  if (tid === "forpack-matriz" || (!tenantId && activeBranding.slug === "forpack")) {
    // Mantém compatibilidade com cache já salvo na operação atual da Forpack
    return baseKey;
  }
  return `${tid}::${baseKey}`;
}

export function toZplSafeBrand(text?: string): string {
  const source = (text || activeBranding.marcaEtiqueta || activeBranding.nomeFantasia || "PLANTA").trim();
  return source
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .slice(0, 22);
}

export function formatTenantHeaderIdentity(branding: TenantBranding = activeBranding): string {
  const parts = [branding.nomeFantasia, branding.cidadeUf].filter((p) => p && p.trim().length > 0);
  return parts.join(" · ");
}

export function createInitialSaasTenants(
  currentBranding: TenantBranding,
  machineCount: number,
  userCount: number
): SaasTenantRecord[] {
  return [
    {
      id: currentBranding.tenantId || "forpack-matriz",
      slug: currentBranding.slug || "forpack",
      nomeFantasia: currentBranding.nomeFantasia,
      razaoSocial: currentBranding.razaoSocial,
      cnpj: currentBranding.cnpj,
      cidadeUf: currentBranding.cidadeUf,
      plano: "FUNDADOR",
      statusAssinatura: "ATIVO",
      valorMensal: 0,
      maxMaquinas: 99,
      maquinasEmUso: machineCount,
      maxUsuarios: 99,
      usuariosAtivos: Math.max(1, userCount),
      emailResponsavel: "ernadesilva02@gmail.com",
      ultimoAcesso: new Date().toISOString(),
      criadoEm: "2026-08-01",
      branding: currentBranding,
    },
  ];
}
