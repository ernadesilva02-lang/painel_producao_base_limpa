import { Sector } from "./forpack";

export type SaasPlanId = "ESSENCIAL" | "PROFISSIONAL" | "INDUSTRIAL" | "FUNDADOR";

export type SaasSubscriptionStatus = "ATIVO" | "TRIAL" | "INADIMPLENTE" | "SUSPENSO";

export interface SaasPlanDefinition {
  id: SaasPlanId;
  nome: string;
  subtitulo: string;
  precoMensalSugerido: number;
  taxaImplantacaoSugerida: number;
  maxMaquinas: number;
  maxUsuarios: number;
  recursos: string[];
}

export interface TenantBranding {
  tenantId: string;
  slug: string;
  nomeFantasia: string;
  subtitulo: string;
  sigla: string;
  marcaEtiqueta: string;
  razaoSocial: string;
  cnpj: string;
  endereco: string;
  cidadeUf: string;
  telefone?: string;
  emailContato?: string;
  logoDataUrl?: string;
  corPrimaria: string;
  corSidebar: string;
  setoresAtivos: Sector[];
  onboardingConcluido?: boolean;
  updatedAt?: string;
}

export interface SaasTenantRecord {
  id: string;
  slug: string;
  nomeFantasia: string;
  razaoSocial: string;
  cnpj: string;
  cidadeUf: string;
  plano: SaasPlanId;
  statusAssinatura: SaasSubscriptionStatus;
  valorMensal: number;
  maxMaquinas: number;
  maquinasEmUso: number;
  maxUsuarios: number;
  usuariosAtivos: number;
  emailResponsavel: string;
  ultimoAcesso?: string;
  criadoEm: string;
  trialAte?: string;
  branding: TenantBranding;
}

export interface SandboxPreset {
  id: string;
  label: string;
  descricao: string;
  branding: TenantBranding;
}

export type TenantMemberRole = "ADMIN" | "PCP" | "EXPEDICAO" | "SETOR";

export interface TenantMembership {
  memberId: string;
  tenantId: string;
  slug: string;
  nomeFantasia: string;
  razaoSocial: string;
  cnpj: string;
  endereco: string;
  cidadeUf: string;
  logoUrl?: string;
  corPrimaria: string;
  marcaEtiqueta: string;
  planoId: SaasPlanId;
  statusAssinatura: SaasSubscriptionStatus;
  maxMaquinas: number;
  maxUsuarios: number;
  role: TenantMemberRole;
  setorPermitido?: Sector;
  ativo: boolean;
}

export interface MultiTenantContext {
  multiTenantDbActive: boolean;
  activeTenantId: string | null;
  memberships: TenantMembership[];
  activeMembership: TenantMembership | null;
  subscriptionBlocked: boolean;
  subscriptionStatus?: SaasSubscriptionStatus;
  resolvedForEmail: string | null;
}

