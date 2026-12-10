import {
  getActiveSupabaseUrl,
  getActiveSupabaseKey,
  setAccessTokenProvider,
  setUnauthorizedHandler,
  invalidateApiMemoryCache,
} from "./supabaseApi";
import {
  exitContingencyOfflineMode,
  getContingencyOfflineSession,
  isContingencyOfflineMode,
  isQuotaOrSuspendedError,
} from "./dbConfigService";
import { getActiveTenantBranding } from "./tenantService";
import { clearTenantSession } from "./tenantSessionService";

export interface AuthUser {
  id: string;
  email: string;
  name?: string;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
  user: AuthUser;
}

const STORAGE_KEY = "forpack_auth_session";
const REFRESH_MARGIN_MS = 120_000; // renova 2 minutos antes de expirar

let currentSession: AuthSession | null = null;
let refreshTimer: number | null = null;
let refreshInFlight: Promise<boolean> | null = null;

const sessionListeners = new Set<(session: AuthSession | null) => void>();

export function onAuthSessionChange(cb: (session: AuthSession | null) => void): () => void {
  sessionListeners.add(cb);
  return () => {
    sessionListeners.delete(cb);
  };
}

function notifySessionListeners(session: AuthSession | null) {
  sessionListeners.forEach((cb) => {
    try {
      cb(session);
    } catch {
      /* ignora erro individual de ouvinte */
    }
  });
}

function clearRefreshTimer() {
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

function scheduleProactiveRefresh(session: AuthSession) {
  clearRefreshTimer();
  const delay = Math.max(30_000, session.expires_at - Date.now() - 5 * 60_000);
  refreshTimer = window.setTimeout(() => {
    void refreshCurrentSession();
  }, Math.min(delay, 45 * 60_000));
}

function applySession(session: AuthSession | null) {
  currentSession = session;
  if (session) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      /* localStorage indisponível */
    }
    setAccessTokenProvider(() => currentSession?.access_token ?? null);
    scheduleProactiveRefresh(session);
  } else {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignora */
    }
    setAccessTokenProvider(null);
    clearRefreshTimer();
    clearTenantSession();
  }
  notifySessionListeners(session);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseSupabaseTokenResponse(data: any): AuthSession {
  const userObj = data?.user || {};
  const metaName =
    userObj.user_metadata?.display_name ||
    userObj.user_metadata?.name ||
    userObj.user_metadata?.full_name ||
    userObj.user_metadata?.nome ||
    "";
  const email = String(userObj.email || "");
  const fallbackName = email ? email.split("@")[0].replace(/[._-]+/g, " ") : "Operador";
  const expiresInSec = Number(data?.expires_in) || 3600;

  return {
    access_token: String(data.access_token),
    refresh_token: String(data.refresh_token),
    expires_at: Date.now() + expiresInSec * 1000,
    user: {
      id: String(userObj.id || ""),
      email,
      name: String(metaName || fallbackName).trim(),
    },
  };
}

function translateAuthError(rawMsg: string, status: number): string {
  const m = (rawMsg || "").toLowerCase();
  if (isQuotaOrSuspendedError(status, rawMsg)) {
    return "Cota de banda do Supabase atingida ou projeto suspenso. Clique em 'Contingência & Backup' abaixo para usar um banco de backup ou operar offline.";
  }
  if (m.includes("invalid login credentials") || m.includes("invalid_grant")) {
    return "E-mail ou senha incorretos.";
  }
  if (m.includes("email not confirmed")) {
    return "Este e-mail ainda não foi confirmado no painel do Supabase.";
  }
  if (m.includes("too many requests") || status === 429) {
    return "Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.";
  }
  if (m.includes("user not found")) {
    return "Usuário não encontrado.";
  }
  if (status === 0) {
    return "Sem conexão com o servidor de autenticação.";
  }
  return rawMsg || "Não foi possível entrar no sistema.";
}

export async function signInWithPassword(email: string, password: string): Promise<AuthSession> {
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error("Informe e-mail e senha para entrar.");
  }

  exitContingencyOfflineMode();
  invalidateApiMemoryCache();

  let res: Response;
  try {
    res = await fetch(`${getActiveSupabaseUrl()}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: getActiveSupabaseKey(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email: cleanEmail, password }),
      cache: "no-store",
    });
  } catch {
    throw new Error("Sem conexão com o servidor. Verifique a internet ou use o Modo Contingência.");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || !data?.access_token) {
    const raw = data?.error_description || data?.msg || data?.message || "";
    throw new Error(translateAuthError(String(raw), res.status));
  }

  const session = parseSupabaseTokenResponse(data);
  applySession(session);
  return session;
}

export async function refreshCurrentSession(): Promise<boolean> {
  if (isContingencyOfflineMode()) return true;
  if (!currentSession?.refresh_token) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${getActiveSupabaseUrl()}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: {
          apikey: getActiveSupabaseKey(),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: currentSession!.refresh_token }),
        cache: "no-store",
      });

      if (!res.ok) {
        if (res.status === 400 || res.status === 401 || res.status === 403) {
          applySession(null);
        }
        return false;
      }

      const data = await res.json();
      if (!data?.access_token) {
        applySession(null);
        return false;
      }

      const nextSession = parseSupabaseTokenResponse(data);
      applySession(nextSession);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function restoreSession(): Promise<AuthSession | null> {
  const contingency = getContingencyOfflineSession();
  if (contingency?.active) {
    return createContingencySession();
  }

  setUnauthorizedHandler(async () => {
    const ok = await refreshCurrentSession();
    if (!ok) {
      applySession(null);
    }
    return ok;
  });

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      applySession(null);
      return null;
    }
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.access_token || !parsed?.refresh_token) {
      applySession(null);
      return null;
    }

    currentSession = parsed;
    setAccessTokenProvider(() => currentSession?.access_token ?? null);

    // Se já expirou ou falta menos de 2 min, renova antes de liberar a tela
    if (Date.now() >= parsed.expires_at - REFRESH_MARGIN_MS) {
      const ok = await refreshCurrentSession();
      return ok ? currentSession : null;
    }

    scheduleProactiveRefresh(parsed);
    notifySessionListeners(parsed);
    return parsed;
  } catch {
    applySession(null);
    return null;
  }
}

export async function signOut(): Promise<void> {
  const token = currentSession?.access_token;
  exitContingencyOfflineMode();
  invalidateApiMemoryCache();
  applySession(null);

  if (token && token !== "sandbox-demo-token" && token !== "contingency-offline-token") {
    try {
      await fetch(`${getActiveSupabaseUrl()}/auth/v1/logout`, {
        method: "POST",
        headers: {
          apikey: getActiveSupabaseKey(),
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      /* logout local já foi concluído */
    }
  }
}

export function createDemoSession(): AuthSession {
  const session: AuthSession = {
    access_token: "sandbox-demo-token",
    refresh_token: "sandbox-demo-refresh",
    expires_at: Date.now() + 24 * 60 * 60 * 1000,
    user: {
      id: "demo-founder-user",
      email: "demo@saas-embalagens.com",
      name: "Diretor Demo (Sandbox)",
    },
  };
  currentSession = session;
  setAccessTokenProvider(null);
  clearRefreshTimer();
  notifySessionListeners(session);
  return session;
}

export function createContingencySession(): AuthSession {
  const offline = getContingencyOfflineSession();
  const session: AuthSession = {
    access_token: "contingency-offline-token",
    refresh_token: "contingency-offline-refresh",
    expires_at: Date.now() + 24 * 60 * 60 * 1000,
    user: {
      id: "contingency-local-user",
      email: offline?.email || "ernadesilva02@gmail.com",
      name: offline?.name || "Operação em Contingência Local",
    },
  };
  currentSession = session;
  setAccessTokenProvider(null);
  clearRefreshTimer();
  notifySessionListeners(session);
  return session;
}

export function getDisplayInitials(user?: AuthUser | null): string {
  const fallbackSigla = getActiveTenantBranding().sigla || "PL";
  const source = (user?.name || user?.email || fallbackSigla).trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}
