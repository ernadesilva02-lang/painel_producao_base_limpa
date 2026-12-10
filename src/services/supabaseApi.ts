// versão 2026-11-13 (Claude)
// Base: supabaseApi.ts do repositório painel_producao_base_limpa (versão do AI Studio)
// + acesso único ao banco, erros visíveis, gravações seguras e leitura paginada.
// Todas as funções do arquivo anterior foram mantidas, com os mesmos nomes e parâmetros.

import {
  StorageRow,
  Order,
  Production,
  Machine,
  RegistryKind,
  Insumo,
  CustoSetorConfig,
  FichaTecnica,
  BobinaSemiAcabada,
  StatusBobina,
  MovimentacaoEstoque,
  PaleteRomaneio,
  ProdutoAcabadoLote,
  UserAccessProfile,
  ClosureSnapshot,
} from "../types/forpack";
import { SaasTenantRecord, TenantBranding } from "../types/saas";
import { getSandboxDatabase } from "./demoSandbox";
import {
  getActiveTenantBranding,
  getActiveTenantDbId,
  SAAS_TENANTS_STORAGE_KEY,
  TENANT_BRANDING_STORAGE_KEY,
} from "./tenantService";
import {
  deleteDeltaCachedRow,
  getActiveSupabaseKey,
  getActiveSupabaseUrl,
  isContingencyOfflineMode,
  isQuotaOrSuspendedError,
  isUsingBuiltinDefaultDatabase,
  readDeltaCachedRows,
  readRelationalSnapshot,
  upsertDeltaCachedRow,
  writeDeltaCachedRows,
  writeRelationalSnapshot,
} from "./dbConfigService";

// ============================================================================
// CONEXÃO DINÂMICA (ENV / PADRÃO / CONTINGÊNCIA RUNTIME)
// ============================================================================

export { getActiveSupabaseUrl, getActiveSupabaseKey };

/** true quando o app está falando com o banco padrão (produção) por falta das variáveis. */
export function isUsingDefaultDatabase(): boolean {
  return isUsingBuiltinDefaultDatabase();
}

export function getActiveStorageScope(): string {
  const url = getActiveSupabaseUrl();
  const tid = getActiveTenantDbId() || "default";
  return `${url}::${tid}`;
}

function getRestBase(): string {
  return `${getActiveSupabaseUrl()}/rest/v1/`;
}

const TIMEOUT_MS = 30000;

let accessTokenProvider: (() => string | null) | null = null;
let unauthorizedHandler: (() => Promise<boolean>) | null = null;

export function setAccessTokenProvider(fn: (() => string | null) | null): void {
  accessTokenProvider = fn;
}

export function setUnauthorizedHandler(fn: (() => Promise<boolean>) | null): void {
  unauthorizedHandler = fn;
}

// ============================================================================
// CACHE DE MEMÓRIA TTL (EVITA RECARGAS DUPLICADAS ENTRE ABAS E GAVETAS)
// ============================================================================

const MEMORY_TTL_MS = 45_000;
const memoryCache = new Map<string, { expiresAt: number; data: unknown }>();
const inflightRequests = new Map<string, Promise<unknown>>();

function getMemoryCached<T>(cacheKey: string): T | null {
  const hit = memoryCache.get(cacheKey);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    memoryCache.delete(cacheKey);
    return null;
  }
  return hit.data as T;
}

function setMemoryCached<T>(cacheKey: string, data: T, ttlMs = MEMORY_TTL_MS): T {
  memoryCache.set(cacheKey, { expiresAt: Date.now() + ttlMs, data });
  return data;
}

export function invalidateApiMemoryCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    return;
  }
  for (const k of Array.from(memoryCache.keys())) {
    if (k.includes(prefix)) memoryCache.delete(k);
  }
}

async function withInflightDedup<T>(dedupKey: string, factory: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(dedupKey);
  if (existing) return existing as Promise<T>;
  const promise = factory().finally(() => {
    inflightRequests.delete(dedupKey);
  });
  inflightRequests.set(dedupKey, promise);
  return promise;
}

// ============================================================================
// ERROS E AVISOS
// ============================================================================

export class ApiError extends Error {
  status: number;
  detalhe?: string;
  constructor(message: string, status = 0, detalhe?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detalhe = detalhe;
  }
}

export class ConflictError extends Error {
  constructor(message = "Este registro foi alterado por outra pessoa. Atualize a tela e tente de novo.") {
    super(message);
    this.name = "ConflictError";
  }
}

export interface ApiErrorInfo {
  contexto: string;
  mensagem: string;
  status?: number;
  quando: string;
}

const errorListeners = new Set<(info: ApiErrorInfo) => void>();

/** A tela se inscreve aqui para exibir um aviso quando uma leitura falhar. */
export function onApiError(cb: (info: ApiErrorInfo) => void): () => void {
  errorListeners.add(cb);
  return () => {
    errorListeners.delete(cb);
  };
}

function reportApiError(contexto: string, err: unknown): void {
  const mensagem = err instanceof Error ? err.message : String(err);
  const status = err instanceof ApiError ? err.status : undefined;
  console.error(`[supabaseApi] ${contexto}:`, err);
  const info: ApiErrorInfo = { contexto, mensagem, status, quando: new Date().toISOString() };
  errorListeners.forEach((cb) => {
    try {
      cb(info);
    } catch {
      /* um ouvinte com erro não pode derrubar os outros */
    }
  });
}

// Indica se os dados exibidos são os "padrão" do código (não vieram do banco).
const dataSourceFlags = { custosSetorPadrao: false, fichasTecnicasPadrao: false };

export function getDataSourceFlags(): { custosSetorPadrao: boolean; fichasTecnicasPadrao: boolean } {
  return { ...dataSourceFlags };
}

// ============================================================================
// CONFLITO DE EDIÇÃO
// ============================================================================
// "overwrite" = comportamento de antes (se alguém alterou antes, grava por cima,
//               mas avisa pelo campo `conflict` do retorno).
// "strict"    = não grava por cima: lança ConflictError. Só ligar depois que as
//               telas atualizarem o updatedAt após cada salvamento.

export type ConflictMode = "overwrite" | "strict";
let conflictMode: ConflictMode = "overwrite";

export function setConflictMode(mode: ConflictMode): void {
  conflictMode = mode;
}

export interface WriteResult {
  updatedAt: string;
  conflict: boolean;
}

// ============================================================================
// NÚCLEO: UMA ÚNICA FORMA DE FALAR COM O BANCO
// ============================================================================

interface RestOptions {
  method?: string;
  body?: unknown;
  prefer?: string;
  headers?: Record<string, string>;
}

export function getAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const activeKey = getActiveSupabaseKey();
  const token = accessTokenProvider?.() || activeKey;
  return { apikey: activeKey, Authorization: `Bearer ${token}`, ...extra };
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return getAuthHeaders(extra);
}

async function rest(path: string, opts: RestOptions = {}, retried = false): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(getRestBase() + path, {
      method: opts.method ?? "GET",
      headers: authHeaders({
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(opts.prefer ? { Prefer: opts.prefer } : {}),
        ...(opts.headers ?? {}),
      }),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
      signal: controller.signal,
    });

    if (res.status === 401 && !retried && unauthorizedHandler) {
      const refreshed = await unauthorizedHandler();
      if (refreshed) {
        return rest(path, opts, true);
      }
    }

    return res;
  } catch (err) {
    const aborted = err instanceof DOMException && err.name === "AbortError";
    throw new ApiError(
      aborted ? "O servidor demorou demais para responder." : "Sem conexão com o servidor.",
      0
    );
  } finally {
    clearTimeout(timer);
  }
}

async function failure(res: Response, message: string): Promise<ApiError> {
  let detalhe = "";
  try {
    detalhe = (await res.text()).slice(0, 300);
  } catch {
    /* sem detalhe */
  }
  if (isQuotaOrSuspendedError(res.status, detalhe)) {
    return new ApiError(
      "Cota de banda do Supabase atingida ou projeto suspenso. Use a opção Contingência & Banco para continuar operando.",
      res.status,
      detalhe
    );
  }
  return new ApiError(message, res.status, detalhe);
}

async function rows<T>(res: Response): Promise<T[]> {
  const data = await res.json();
  return Array.isArray(data) ? (data as T[]) : [];
}

/**
 * Lê todas as páginas de uma consulta (blocos de 1000). O Supabase corta respostas
 * grandes silenciosamente; sem isso, listas acima de 1000 itens ficam incompletas.
 * A consulta precisa ter uma ordenação estável.
 */
async function fetchAllPages<T>(path: string, failMessage: string): Promise<T[]> {
  const pageSize = 1000;
  const out: T[] = [];

  for (let page = 0; page < 200; page++) {
    const from = page * pageSize;
    const res = await rest(path, {
      headers: { Range: `${from}-${from + pageSize - 1}`, "Range-Unit": "items" },
    });

    if (res.status === 416) break; // passou do fim
    if (!res.ok) throw await failure(res, failMessage);

    const batch = await rows<T>(res);
    out.push(...batch);
    if (batch.length < pageSize) break;
  }

  return out;
}

// ============================================================================
// app_storage (tabela chave/valor: pedidos, produção, cadastros, paletes etc.)
// ============================================================================

const STORAGE = "app_storage";
const STORAGE_COLS = "key,value,updated_at";
const keyEq = (key: string) => `key=eq.${encodeURIComponent(key)}`;

export function tenantFilter(): string {
  const tid = getActiveTenantDbId();
  return tid ? `&tenant_id=eq.${encodeURIComponent(tid)}` : "";
}

function withTenantPayload<T extends Record<string, unknown>>(obj: T): T & { tenant_id?: string } {
  const tid = getActiveTenantDbId();
  return tid ? { ...obj, tenant_id: tid } : obj;
}

interface RawRow {
  key: string;
  value: string;
  updated_at?: string;
}

async function readStorageRow(key: string): Promise<RawRow | null> {
  const sb = getSandboxDatabase();
  if (sb) {
    const found = sb.storage.get(key);
    return found ? { key: found.key, value: found.value, updated_at: found.updated_at } : null;
  }
  const scope = getActiveStorageScope();
  if (isContingencyOfflineMode()) {
    const cached = await readDeltaCachedRows(scope);
    const match = cached.find((r) => r.key === key);
    return match ? { key: match.key, value: match.value, updated_at: match.updated_at } : null;
  }
  const res = await rest(`${STORAGE}?${keyEq(key)}${tenantFilter()}&select=${STORAGE_COLS}`);
  if (!res.ok) throw await failure(res, "Não foi possível ler o registro.");
  const found = await rows<RawRow>(res);
  if (found[0]) {
    void upsertDeltaCachedRow(scope, {
      key: found[0].key,
      value: found[0].value,
      updated_at: found[0].updated_at || "",
    });
  }
  return found[0] ?? null;
}

/** Lê e converte o JSON guardado numa chave. Retorna null se a chave não existe. */
export async function readStorageJson<T>(key: string): Promise<T | null> {
  const row = await readStorageRow(key);
  if (!row || !row.value) return null;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    throw new ApiError("O dado salvo está corrompido.", 0, key);
  }
}

export async function saveStorageJson(
  key: string,
  payload: unknown,
  failMessage = "Não foi possível salvar os dados no banco."
): Promise<WriteResult> {
  return writeStorage(key, payload, undefined, failMessage);
}

/**
 * Grava um valor numa chave de app_storage e atualiza o cache Delta local.
 */
async function writeStorage(
  key: string,
  payload: unknown,
  expectedUpdatedAt: string | undefined,
  failMessage: string
): Promise<WriteResult> {
  const now = new Date().toISOString();
  const sb = getSandboxDatabase();
  if (sb) {
    sb.storage.set(key, { key, value: JSON.stringify(payload), updated_at: now });
    return { updatedAt: now, conflict: false };
  }

  const scope = getActiveStorageScope();
  const serialized = JSON.stringify(payload);
  if (isContingencyOfflineMode()) {
    await upsertDeltaCachedRow(scope, { key, value: serialized, updated_at: now });
    if (key.startsWith("config:")) invalidateApiMemoryCache("fichas");
    return { updatedAt: now, conflict: false };
  }

  const body = { value: serialized, updated_at: now };

  async function patch(extraFilter = ""): Promise<RawRow[]> {
    const res = await rest(`${STORAGE}?${keyEq(key)}${tenantFilter()}${extraFilter}&select=${STORAGE_COLS}`, {
      method: "PATCH",
      body,
      prefer: "return=representation",
    });
    if (!res.ok) throw await failure(res, failMessage);
    return rows<RawRow>(res);
  }

  if (expectedUpdatedAt) {
    const guarded = await patch(`&updated_at=eq.${encodeURIComponent(expectedUpdatedAt)}`);
    if (guarded.length > 0) {
      const updatedAt = guarded[0].updated_at ?? now;
      void upsertDeltaCachedRow(scope, { key, value: serialized, updated_at: updatedAt });
      return { updatedAt, conflict: false };
    }
    if (conflictMode === "strict") {
      const current = await readStorageRow(key);
      if (current) throw new ConflictError();
    }
  }

  const direct = await patch();
  if (direct.length > 0) {
    const conflict = Boolean(expectedUpdatedAt);
    if (conflict) {
      console.warn(`[supabaseApi] "${key}" tinha sido alterado por outra pessoa; a versão atual foi gravada por cima.`);
    }
    const updatedAt = direct[0].updated_at ?? now;
    void upsertDeltaCachedRow(scope, { key, value: serialized, updated_at: updatedAt });
    return { updatedAt, conflict };
  }

  // A chave ainda não existe: cria.
  const activeTid = getActiveTenantDbId();
  const onConflictCols = activeTid ? "tenant_id,key" : "key";
  const res = await rest(`${STORAGE}?on_conflict=${onConflictCols}&select=${STORAGE_COLS}`, {
    method: "POST",
    body: withTenantPayload({ key, ...body }),
    prefer: "resolution=merge-duplicates,return=representation",
  });
  if (!res.ok) throw await failure(res, failMessage);
  const created = await rows<RawRow>(res);
  const updatedAt = created[0]?.updated_at ?? now;
  void upsertDeltaCachedRow(scope, { key, value: serialized, updated_at: updatedAt });
  return { updatedAt, conflict: false };
}

async function insertStorage(key: string, payload: unknown, failMessage: string): Promise<void> {
  const now = new Date().toISOString();
  const sb = getSandboxDatabase();
  if (sb) {
    sb.storage.set(key, { key, value: JSON.stringify(payload), updated_at: now });
    return;
  }
  const scope = getActiveStorageScope();
  const serialized = JSON.stringify(payload);
  if (isContingencyOfflineMode()) {
    await upsertDeltaCachedRow(scope, { key, value: serialized, updated_at: now });
    return;
  }
  const res = await rest(`${STORAGE}?select=${STORAGE_COLS}`, {
    method: "POST",
    body: withTenantPayload({ key, value: serialized, updated_at: now }),
    prefer: "return=representation",
  });
  if (!res.ok) throw await failure(res, failMessage);
  const created = await rows<RawRow>(res);
  void upsertDeltaCachedRow(scope, {
    key,
    value: serialized,
    updated_at: created[0]?.updated_at ?? now,
  });
}

async function deleteStorage(key: string, failMessage: string): Promise<void> {
  const sb = getSandboxDatabase();
  if (sb) {
    sb.storage.delete(key);
    return;
  }
  const scope = getActiveStorageScope();
  if (isContingencyOfflineMode()) {
    await deleteDeltaCachedRow(scope, key);
    return;
  }
  const res = await rest(`${STORAGE}?${keyEq(key)}${tenantFilter()}`, { method: "DELETE" });
  if (!res.ok) throw await failure(res, failMessage);
  void deleteDeltaCachedRow(scope, key);
}

// ============================================================================
// CARREGAMENTO COM SINCRONIZAÇÃO DELTA (REDUZ CONSUMO DE BANDA EM ~95%)
// ============================================================================

export interface LoadRowsOptions {
  /** Só chaves que começam com isto (ex.: "pedido:" ou "record:2026-10-"). */
  prefix?: string;
  /**
   * Traz tudo, exceto lançamentos de produção ("record:") anteriores a esta data
   * (formato AAAA-MM-DD). Serve para não baixar o histórico inteiro a cada abertura.
   */
  excludeRecordsBefore?: string;
  /** Ignora o cache local e baixa tudo novamente do servidor. */
  forceFull?: boolean;
}

function filterStorageRowsLocal(all: StorageRow[], options: LoadRowsOptions): StorageRow[] {
  return all
    .filter((r) => {
      if (options.prefix && !r.key.startsWith(options.prefix)) return false;
      if (options.excludeRecordsBefore && r.key.startsWith("record:")) {
        return r.key >= `record:${options.excludeRecordsBefore}`;
      }
      return true;
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}

function formatPostgrestKeyInList(keys: string[]): string {
  const quoted = keys.map((k) => `"${k.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",");
  return encodeURIComponent(`(${quoted})`);
}

/**
 * Carrega registros de app_storage utilizando Sincronização Delta:
 * 1) Quando já há cache local no IndexedDB, consulta apenas `key,updated_at` (leve);
 * 2) Baixa o conteúdo `value` SOMENTE das chaves novas ou alteradas;
 * 3) Remove chaves apagadas no servidor e devolve a base mesclada atualizada.
 */
export async function loadRows(options: LoadRowsOptions = {}): Promise<StorageRow[]> {
  const sb = getSandboxDatabase();
  if (sb) {
    return filterStorageRowsLocal(Array.from(sb.storage.values()), options);
  }

  const scope = getActiveStorageScope();
  if (isContingencyOfflineMode()) {
    const cached = await readDeltaCachedRows(scope);
    return filterStorageRowsLocal(cached, options);
  }

  let filters = tenantFilter();
  if (options.prefix) {
    filters += `&key=like.${encodeURIComponent(options.prefix)}*`;
  }
  if (options.excludeRecordsBefore) {
    filters += `&or=(key.not.like.record:*,key.gte.record:${options.excludeRecordsBefore})`;
  }

  // Consultas parciais por prefixo específico: busca no servidor e atualiza cache local
  if (options.prefix || options.forceFull) {
    const fetched = await fetchAllPages<StorageRow>(
      `${STORAGE}?select=${STORAGE_COLS}&order=key.asc${filters}`,
      "Não foi possível carregar os dados do painel do Supabase."
    );
    if (!options.prefix && !options.excludeRecordsBefore) {
      void writeDeltaCachedRows(scope, fetched);
    } else if (fetched.length > 0) {
      const existing = await readDeltaCachedRows(scope);
      const map = new Map(existing.map((r) => [r.key, r]));
      fetched.forEach((r) => map.set(r.key, r));
      void writeDeltaCachedRows(scope, Array.from(map.values()));
    }
    return fetched;
  }

  // Sincronização Delta: verifica primeiro o cache local IndexedDB
  const cached = await readDeltaCachedRows(scope);
  if (cached.length > 0) {
    try {
      const manifest = await fetchAllPages<{ key: string; updated_at?: string }>(
        `${STORAGE}?select=key,updated_at&order=key.asc${filters}`,
        "Não foi possível verificar atualizações do painel no Supabase."
      );

      const manifestMap = new Map(manifest.map((m) => [m.key, m.updated_at || ""]));
      const cachedMap = new Map(cached.map((c) => [c.key, c]));

      const isInQueryWindow = (key: string) =>
        !options.excludeRecordsBefore || !key.startsWith("record:") || key >= `record:${options.excludeRecordsBefore}`;

      const changedKeys: string[] = [];
      for (const [k, updatedAt] of manifestMap.entries()) {
        const hit = cachedMap.get(k);
        if (!hit || !hit.updated_at || (hit.updated_at || "") !== (updatedAt || "")) {
          changedKeys.push(k);
        }
      }

      // Remove apenas chaves da janela consultada que foram excluídas no servidor
      let prunedAny = false;
      const mergedMap = new Map<string, StorageRow>();
      for (const row of cached) {
        if (isInQueryWindow(row.key) && !manifestMap.has(row.key)) {
          prunedAny = true;
          continue;
        }
        mergedMap.set(row.key, row);
      }

      if (changedKeys.length === 0) {
        if (prunedAny) {
          void writeDeltaCachedRows(scope, Array.from(mergedMap.values()));
        }
        return filterStorageRowsLocal(Array.from(mergedMap.values()), options);
      }

      if (changedKeys.length <= 150) {
        try {
          const CHUNK_SIZE = 25;
          for (let i = 0; i < changedKeys.length; i += CHUNK_SIZE) {
            const chunk = changedKeys.slice(i, i + CHUNK_SIZE);
            const res = await rest(
              `${STORAGE}?select=${STORAGE_COLS}&key=in.${formatPostgrestKeyInList(chunk)}${tenantFilter()}`
            );
            if (!res.ok) {
              throw new Error(`Chunk fetch HTTP ${res.status}`);
            }
            const chunkRows = await rows<StorageRow>(res);
            for (const r of chunkRows) {
              mergedMap.set(r.key, r);
            }
          }
          const finalAll = Array.from(mergedMap.values());
          void writeDeltaCachedRows(scope, finalAll);
          return filterStorageRowsLocal(finalAll, options);
        } catch {
          // Se algum caractere especial de chave causar 400/414, cai para carga completa limpa
        }
      }
    } catch (deltaErr) {
      // Se falhou por cota ou rede, propaga normalmente para o handler de login/painel
      if (deltaErr instanceof ApiError) throw deltaErr;
    }
  }

  const fetched = await fetchAllPages<StorageRow>(
    `${STORAGE}?select=${STORAGE_COLS}&order=key.asc${filters}`,
    "Não foi possível carregar os dados do painel do Supabase."
  );
  if (cached.length > 0 && options.excludeRecordsBefore) {
    const olderRecords = cached.filter(
      (r) => r.key.startsWith("record:") && r.key < `record:${options.excludeRecordsBefore}`
    );
    const map = new Map<string, StorageRow>();
    olderRecords.forEach((r) => map.set(r.key, r));
    fetched.forEach((r) => map.set(r.key, r));
    void writeDeltaCachedRows(scope, Array.from(map.values()));
  } else {
    void writeDeltaCachedRows(scope, fetched);
  }
  return fetched;
}

/** Tudo, exceto lançamentos de produção com mais de `meses` meses (padrão 2 meses para economizar banda). */
export async function loadRowsRecentes(meses = 2): Promise<StorageRow[]> {
  const now = new Date();
  const corte = new Date(now.getFullYear(), now.getMonth() - meses, 1);
  const iso = `${corte.getFullYear()}-${String(corte.getMonth() + 1).padStart(2, "0")}-01`;
  return loadRows({ excludeRecordsBefore: iso });
}

/** Lançamentos de produção de um mês específico (formato "AAAA-MM"). */
export async function loadRecordsDoMes(mes: string): Promise<StorageRow[]> {
  return loadRows({ prefix: `record:${mes}-` });
}

// ============================================================================
// PEDIDOS, PRODUÇÃO E CADASTROS
// ============================================================================

export async function saveOrder(order: Order, updatedAt?: string): Promise<void> {
  await writeStorage(`pedido:${order.id}`, order, updatedAt, "Não foi possível salvar a programação.");
}

export async function createOrder(input: Omit<Order, "id">): Promise<Order> {
  const id = `PED-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const order: Order = {
    ...input,
    id,
    numeroOp: input.numeroOp?.trim() || "",
    numeroPedido: input.numeroPedido?.trim() || "",
    statusProducao: "AGUARDANDO PROGRAMAÇÃO",
    maquinaId: "",
    prioridade: 0,
  };

  const sb = getSandboxDatabase();
  if (sb) {
    sb.storage.set(`pedido:${id}`, {
      key: `pedido:${id}`,
      value: JSON.stringify(order),
      updated_at: new Date().toISOString(),
    });
    return order;
  }

  const now = new Date().toISOString();
  const scope = getActiveStorageScope();
  if (isContingencyOfflineMode()) {
    await upsertDeltaCachedRow(scope, {
      key: `pedido:${id}`,
      value: JSON.stringify(order),
      updated_at: now,
    });
    return order;
  }

  const res = await rest(`${STORAGE}?select=${STORAGE_COLS}`, {
    method: "POST",
    body: withTenantPayload({ key: `pedido:${id}`, value: JSON.stringify(order), updated_at: now }),
    prefer: "return=representation",
  });
  if (!res.ok) {
    throw await failure(
      res,
      res.status === 409
        ? "Já existe um pedido com este identificador. Tente novamente."
        : "Não foi possível cadastrar o pedido."
    );
  }
  void upsertDeltaCachedRow(scope, {
    key: `pedido:${id}`,
    value: JSON.stringify(order),
    updated_at: now,
  });
  return order;
}

export async function saveProduction(order: Order, machine: Machine, input: Production): Promise<string> {
  const id =
    input.id ||
    (typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const record = {
    id,
    idPedido: order.id,
    maquinaId: machine.id,
    dataPedido: order.data,
    dataProducao: input.dataProducao,
    turno: input.turno,
    operador: input.operador,
    qtdProduzido: input.qtdProduzido,
    aparas: input.aparas || "",
    picote: input.picote || "",
    cliente: order.cliente,
    descricaoItem: input.descricaoItem || order.descricaoItem,
    quantidadePedido: order.quantidade,
    material: order.material || "",
    ...(input.registradoPor ? { registradoPor: input.registradoPor } : {}),
  };

  await insertStorage(`record:${input.dataProducao}:${id}`, record, "Não foi possível registrar a produção.");
  return id;
}

export async function deleteProduction(record: Production): Promise<void> {
  const key = record._key || `record:${record.dataProducao}:${record.id}`;
  await deleteStorage(key, "Não foi possível excluir o apontamento de produção.");
}

export async function updateProduction(record: Production): Promise<void> {
  if (!record._key) throw new Error("Não foi possível identificar este apontamento.");
  const { _key, _updatedAt, ...stored } = record;
  await writeStorage(_key, stored, _updatedAt, "Não foi possível atualizar o apontamento.");
}

export async function saveRegistry(kind: RegistryKind, values: string[], updatedAt?: string): Promise<void> {
  await writeStorage(`config:${kind}`, values, updatedAt, "Não foi possível salvar o cadastro.");
}

export async function saveAccessProfiles(profiles: UserAccessProfile[], updatedAt?: string): Promise<void> {
  await writeStorage("config:acessos_usuarios", profiles, updatedAt, "Não foi possível salvar os perfis de acesso.");
}

// ============================================================================
// MÁQUINAS
// ============================================================================

/**
 * Salva ou atualiza uma máquina em config:maquinas (app_storage)
 * e sincroniza com a tabela relacional public.maquinas no Supabase.
 */
export async function saveMachine(
  previousId: string | null,
  machineData: { id?: string; name: string; setor: string },
  currentMachines: Machine[],
  updatedAt?: string
): Promise<Machine[]> {
  const cleanName = machineData.name.trim();
  const cleanSetor = (machineData.setor || "EXTRUSÃO").trim().toUpperCase();
  if (!cleanName) throw new Error("O nome da máquina é obrigatório.");

  let targetId = previousId;
  let updatedList: Machine[];

  if (previousId) {
    // Atualização de máquina existente (preserva o id histórico para OPs e relatórios)
    updatedList = currentMachines.map((m) =>
      m.id === previousId ? { ...m, name: cleanName, setor: cleanSetor } : m
    );
  } else {
    // Nova máquina
    const customId = machineData.id?.trim().toUpperCase();
    let candidateId = customId || cleanName.replace(/[^a-zA-Z0-9]/g, "").toUpperCase().slice(0, 10);
    if (!candidateId) candidateId = `MQ_${Date.now().toString(36).toUpperCase()}`;

    // Garante ID único
    let finalId = candidateId;
    let counter = 1;
    while (currentMachines.some((m) => m.id === finalId)) {
      finalId = `${candidateId}_${counter++}`;
    }
    targetId = finalId;

    const newMachine: Machine = { id: finalId, name: cleanName, setor: cleanSetor };
    updatedList = [...currentMachines, newMachine];
  }

  // Ordena alfabeticamente por setor e nome
  updatedList.sort((a, b) => a.setor.localeCompare(b.setor, "pt-BR") || a.name.localeCompare(b.name, "pt-BR"));

  await writeStorage("config:maquinas", updatedList, updatedAt, "Não foi possível salvar o cadastro da máquina.");

  void syncMachineRelationalTable(targetId, cleanName, cleanSetor);
  return updatedList;
}

async function syncMachineRelationalTable(id: string | null, name: string, setor: string): Promise<void> {
  if (!id || getSandboxDatabase()) return;
  try {
    const activeTid = getActiveTenantDbId();
    const path = activeTid ? "maquinas?on_conflict=tenant_id,id" : "maquinas";
    await rest(path, {
      method: "POST",
      prefer: "resolution=merge-duplicates",
      body: withTenantPayload({ id, nome: name, setor, ativa: true, updated_at: new Date().toISOString() }),
    });
  } catch {
    // Falha silenciosa: app_storage é a fonte de verdade operacional
  }
}

// ============================================================================
// GESTÃO DE INSUMOS (MATÉRIAS-PRIMAS E SUPRIMENTOS)
// ============================================================================

/**
 * Antes, se a tabela falhasse ou estivesse vazia, o sistema mostrava uma lista
 * de exemplo (com estoques inventados). Agora devolve lista vazia e avisa o erro.
 */
export async function loadInsumos(): Promise<Insumo[]> {
  const sb = getSandboxDatabase();
  if (sb) return [...sb.insumos];

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    return Array.isArray(snap.insumos) ? (snap.insumos as Insumo[]) : [];
  }

  const cacheKey = `${getActiveStorageScope()}::insumos`;
  const cached = getMemoryCached<Insumo[]>(cacheKey);
  if (cached) return cached;

  return withInflightDedup(cacheKey, async () => {
    try {
      const res = await rest(`insumos?select=*${tenantFilter()}&order=categoria.asc,nome.asc`);
      if (!res.ok) throw await failure(res, "Não foi possível carregar os insumos.");
      const list = await rows<Insumo>(res);
      writeRelationalSnapshot({ insumos: list });
      return setMemoryCached(cacheKey, list);
    } catch (err) {
      reportApiError("loadInsumos", err);
      const snap = readRelationalSnapshot();
      return Array.isArray(snap.insumos) ? (snap.insumos as Insumo[]) : [];
    }
  });
}

export async function saveInsumo(insumo: Partial<Insumo>): Promise<Insumo> {
  invalidateApiMemoryCache("::insumos");
  const sb = getSandboxDatabase();
  if (sb) {
    const now = new Date().toISOString();
    if (insumo.id) {
      const idx = sb.insumos.findIndex((i) => i.id === insumo.id);
      if (idx >= 0) {
        sb.insumos[idx] = { ...sb.insumos[idx], ...insumo, updated_at: now } as Insumo;
        return sb.insumos[idx];
      }
    }
    const created: Insumo = {
      id: `ins-${Date.now().toString(36)}`,
      codigo: insumo.codigo || "INS-00",
      nome: insumo.nome || "Novo Insumo",
      categoria: insumo.categoria || "RESINA",
      unidade_medida: insumo.unidade_medida || "KG",
      estoque_atual: Number(insumo.estoque_atual) || 0,
      estoque_minimo: Number(insumo.estoque_minimo) || 0,
      custo_unitario_medio: Number(insumo.custo_unitario_medio) || 0,
      ativo: insumo.ativo !== false,
      created_at: now,
      updated_at: now,
    };
    sb.insumos.push(created);
    return created;
  }

  if (isContingencyOfflineMode()) {
    const now = new Date().toISOString();
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.insumos) ? ([...snap.insumos] as Insumo[]) : [];
    if (insumo.id) {
      const idx = list.findIndex((i) => i.id === insumo.id);
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...insumo, updated_at: now } as Insumo;
        writeRelationalSnapshot({ insumos: list });
        return list[idx];
      }
    }
    const created: Insumo = {
      id: insumo.id || `ins-${Date.now().toString(36)}`,
      codigo: insumo.codigo || "INS-00",
      nome: insumo.nome || "Novo Insumo",
      categoria: insumo.categoria || "RESINA",
      unidade_medida: insumo.unidade_medida || "KG",
      estoque_atual: Number(insumo.estoque_atual) || 0,
      estoque_minimo: Number(insumo.estoque_minimo) || 0,
      custo_unitario_medio: Number(insumo.custo_unitario_medio) || 0,
      ativo: insumo.ativo !== false,
      created_at: now,
      updated_at: now,
    };
    list.push(created);
    writeRelationalSnapshot({ insumos: list });
    return created;
  }

  const isNew = !insumo.id;
  const path = isNew
    ? "insumos?select=*"
    : `insumos?id=eq.${encodeURIComponent(insumo.id!)}${tenantFilter()}&select=*`;

  const res = await rest(path, {
    method: isNew ? "POST" : "PATCH",
    body: isNew
      ? withTenantPayload({ ...insumo, updated_at: new Date().toISOString() })
      : { ...insumo, updated_at: new Date().toISOString() },
    prefer: "return=representation",
  });
  if (!res.ok) throw await failure(res, "Não foi possível salvar o insumo no banco de dados.");

  const result = await rows<Insumo>(res);
  if (!result[0]) throw new ApiError("O insumo não foi encontrado para atualização.", 404);
  return result[0];
}

export async function deleteInsumo(id: string): Promise<void> {
  invalidateApiMemoryCache("::insumos");
  const sb = getSandboxDatabase();
  if (sb) {
    sb.insumos = sb.insumos.filter((i) => i.id !== id);
    return;
  }
  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.insumos) ? (snap.insumos as Insumo[]) : [];
    writeRelationalSnapshot({ insumos: list.filter((i) => i.id !== id) });
    return;
  }
  const res = await rest(`insumos?id=eq.${encodeURIComponent(id)}${tenantFilter()}`, { method: "DELETE" });
  if (!res.ok) throw await failure(res, "Não foi possível excluir o insumo.");
}

// ============================================================================
// CUSTOS POR SETOR
// ============================================================================

export const DEFAULT_CUSTOS_SETORES: CustoSetorConfig[] = [
  { setor: "EXTRUSÃO", custo_hora_maquina: 120.0, custo_hora_homem: 35.0, perda_padrao_tolerada_pct: 3.5 },
  { setor: "IMPRESSÃO", custo_hora_maquina: 150.0, custo_hora_homem: 40.0, perda_padrao_tolerada_pct: 4.0 },
  { setor: "LAMINAÇÃO", custo_hora_maquina: 110.0, custo_hora_homem: 35.0, perda_padrao_tolerada_pct: 2.5 },
  { setor: "REBOBINADEIRA", custo_hora_maquina: 70.0, custo_hora_homem: 30.0, perda_padrao_tolerada_pct: 1.5 },
  { setor: "CORTE", custo_hora_maquina: 65.0, custo_hora_homem: 30.0, perda_padrao_tolerada_pct: 2.0 },
];

export async function loadCustosSetor(): Promise<CustoSetorConfig[]> {
  const sb = getSandboxDatabase();
  if (sb) {
    dataSourceFlags.custosSetorPadrao = false;
    return [...sb.custosSetor];
  }
  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const cached = Array.isArray(snap.custos_setor_config) ? (snap.custos_setor_config as CustoSetorConfig[]) : [];
    dataSourceFlags.custosSetorPadrao = cached.length === 0;
    return cached.length > 0 ? cached : DEFAULT_CUSTOS_SETORES;
  }

  const cacheKey = `${getActiveStorageScope()}::custos_setor`;
  const mem = getMemoryCached<CustoSetorConfig[]>(cacheKey);
  if (mem) return mem;

  return withInflightDedup(cacheKey, async () => {
    try {
      const res = await rest(`custos_setor_config?select=*${tenantFilter()}&order=setor.asc`);
      if (!res.ok) throw await failure(res, "Não foi possível carregar os custos por setor.");
      const data = await rows<CustoSetorConfig>(res);
      if (data.length === 0) {
        dataSourceFlags.custosSetorPadrao = true;
        return DEFAULT_CUSTOS_SETORES;
      }
      dataSourceFlags.custosSetorPadrao = false;
      writeRelationalSnapshot({ custos_setor_config: data });
      return setMemoryCached(cacheKey, data);
    } catch (err) {
      reportApiError("loadCustosSetor", err);
      dataSourceFlags.custosSetorPadrao = true;
      return DEFAULT_CUSTOS_SETORES;
    }
  });
}

export async function saveCustoSetor(item: CustoSetorConfig): Promise<void> {
  invalidateApiMemoryCache("::custos_setor");
  const sb = getSandboxDatabase();
  if (sb) {
    const idx = sb.custosSetor.findIndex((c) => c.setor === item.setor);
    const updated: CustoSetorConfig = {
      setor: item.setor,
      custo_hora_maquina: Number(item.custo_hora_maquina) || 0,
      custo_hora_homem: Number(item.custo_hora_homem) || 0,
      perda_padrao_tolerada_pct: Number(item.perda_padrao_tolerada_pct) || 0,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) sb.custosSetor[idx] = updated;
    else sb.custosSetor.push(updated);
    return;
  }
  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.custos_setor_config)
      ? ([...snap.custos_setor_config] as CustoSetorConfig[])
      : [...DEFAULT_CUSTOS_SETORES];
    const idx = list.findIndex((c) => c.setor === item.setor);
    const updated: CustoSetorConfig = {
      setor: item.setor,
      custo_hora_maquina: Number(item.custo_hora_maquina) || 0,
      custo_hora_homem: Number(item.custo_hora_homem) || 0,
      perda_padrao_tolerada_pct: Number(item.perda_padrao_tolerada_pct) || 0,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) list[idx] = updated;
    else list.push(updated);
    writeRelationalSnapshot({ custos_setor_config: list });
    return;
  }
  const activeTid = getActiveTenantDbId();
  const path = activeTid
    ? "custos_setor_config?on_conflict=tenant_id,setor&select=*"
    : "custos_setor_config?select=*";
  const res = await rest(path, {
    method: "POST",
    body: withTenantPayload({
      setor: item.setor,
      custo_hora_maquina: Number(item.custo_hora_maquina) || 0,
      custo_hora_homem: Number(item.custo_hora_homem) || 0,
      perda_padrao_tolerada_pct: Number(item.perda_padrao_tolerada_pct) || 0,
      updated_at: new Date().toISOString(),
    }),
    prefer: "resolution=merge-duplicates,return=representation",
  });
  if (!res.ok) throw await failure(res, "Não foi possível atualizar o custo do setor.");
}

// ============================================================================
// FICHAS TÉCNICAS E ESTRUTURA DE PRODUTOS
// ============================================================================

export const DEFAULT_FICHAS_TECNICAS: FichaTecnica[] = [
  {
    id: "ft-saco-liso",
    categoriaProduto: "SACO_LISO",
    nomePadrao: "Saco PEBD Liso Standard",
    setoresProcesso: ["EXTRUSÃO", "CORTE"],
    composicao: [
      { insumo_nome: "Resina PEBD", proporcao_percentual: 97, custo_estimado_kg: 7.85 },
      { insumo_nome: "Masterbatch Branco", proporcao_percentual: 3, custo_estimado_kg: 14.5 },
    ],
    perdaEstimadaPct: 3.0,
    velocidadeMediaKgHora: 45,
    observacoes: "Processo direto de extrusão tubular seguido de corte mecânico/eletrônico.",
  },
  {
    id: "ft-saco-impresso",
    categoriaProduto: "SACO_IMPRESSO",
    nomePadrao: "Saco PEBD Impresso Flexo",
    setoresProcesso: ["EXTRUSÃO", "IMPRESSÃO", "CORTE"],
    composicao: [
      { insumo_nome: "Resina PEBD", proporcao_percentual: 95, custo_estimado_kg: 7.85 },
      { insumo_nome: "Masterbatch Branco", proporcao_percentual: 3, custo_estimado_kg: 14.5 },
      { insumo_nome: "Tintas & Solventes", proporcao_percentual: 2, custo_estimado_kg: 24.0 },
    ],
    perdaEstimadaPct: 5.5,
    velocidadeMediaKgHora: 38,
    observacoes: "Requer passagem por impressora flexográfica central/tambor e secagem controlada.",
  },
  {
    id: "ft-saco-laminado",
    categoriaProduto: "SACO_LAMINADO",
    nomePadrao: "Saco Laminado Barreira",
    setoresProcesso: ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "CORTE"],
    composicao: [
      { insumo_nome: "Filme Extrusado PE", proporcao_percentual: 52, custo_estimado_kg: 7.95 },
      { insumo_nome: "Filme BOPP/Poliéster", proporcao_percentual: 42, custo_estimado_kg: 16.5 },
      { insumo_nome: "Adesivo Laminação", proporcao_percentual: 4, custo_estimado_kg: 22.0 },
      { insumo_nome: "Tintas Flexo", proporcao_percentual: 2, custo_estimado_kg: 28.5 },
    ],
    perdaEstimadaPct: 7.5,
    velocidadeMediaKgHora: 32,
    observacoes: "Estrutura duplex com cura de adesivo e controle rígido de tensão no corte.",
  },
  {
    id: "ft-filme-liso",
    categoriaProduto: "FILME_LISO",
    nomePadrao: "Bobina Técnica Filme Liso",
    setoresProcesso: ["EXTRUSÃO", "REBOBINADEIRA"],
    composicao: [
      { insumo_nome: "Resina PEBD / PELBD", proporcao_percentual: 98, custo_estimado_kg: 8.0 },
      { insumo_nome: "Aditivos Deslizantes", proporcao_percentual: 2, custo_estimado_kg: 18.0 },
    ],
    perdaEstimadaPct: 2.2,
    velocidadeMediaKgHora: 60,
    observacoes: "Alta produtividade com enrolamento e refilamento em rebobinadeira de precisão.",
  },
  {
    id: "ft-filme-impresso",
    categoriaProduto: "FILME_IMPRESSO",
    nomePadrao: "Bobina Filme Impresso para Envasadora Automática",
    setoresProcesso: ["EXTRUSÃO", "IMPRESSÃO", "REBOBINADEIRA"],
    composicao: [
      { insumo_nome: "Resina PEBD", proporcao_percentual: 97, custo_estimado_kg: 7.85 },
      { insumo_nome: "Tintas Flexo", proporcao_percentual: 3, custo_estimado_kg: 28.5 },
    ],
    perdaEstimadaPct: 4.2,
    velocidadeMediaKgHora: 50,
    observacoes: "Bobinas com fotocélula rigorosamente alinhada e coeficiente de atrito controlado.",
  },
];

const FICHAS_KEY = "config:fichas_tecnicas";

export async function loadFichasTecnicas(): Promise<FichaTecnica[]> {
  const cacheKey = `${getActiveStorageScope()}::fichas_tecnicas`;
  const mem = getMemoryCached<FichaTecnica[]>(cacheKey);
  if (mem) return mem;

  return withInflightDedup(cacheKey, async () => {
    try {
      const saved = await readStorageJson<FichaTecnica[]>(FICHAS_KEY);
      if (saved && saved.length > 0) {
        dataSourceFlags.fichasTecnicasPadrao = false;
        return setMemoryCached(cacheKey, saved);
      }
      dataSourceFlags.fichasTecnicasPadrao = true;
      return DEFAULT_FICHAS_TECNICAS;
    } catch (err) {
      reportApiError("loadFichasTecnicas", err);
      dataSourceFlags.fichasTecnicasPadrao = true;
      return DEFAULT_FICHAS_TECNICAS;
    }
  });
}

export async function saveFichasTecnicas(fichas: FichaTecnica[]): Promise<void> {
  invalidateApiMemoryCache("::fichas_tecnicas");
  await writeStorage(FICHAS_KEY, fichas, undefined, "Não foi possível salvar as fichas técnicas.");
  dataSourceFlags.fichasTecnicasPadrao = false;
}

// ============================================================================
// OPs (tabela pedidos_op + pedidos de app_storage)
// ============================================================================

export async function ensureOpInPedidosOp(
  opId: string,
  orderContext?: {
    cliente?: string;
    descricaoItem?: string;
    material?: string;
    quantidade?: string | number;
  }
): Promise<boolean> {
  if (!opId || opId === "OP-EXT") return false;
  if (getSandboxDatabase() || isContingencyOfflineMode()) return true;
  try {
    const checkRes = await rest(`pedidos_op?id=eq.${encodeURIComponent(opId)}${tenantFilter()}&select=id`);
    if (checkRes.ok) {
      const existing = await rows<{ id: string }>(checkRes);
      if (existing.length > 0) return true;
    }

    const tenantBrand = getActiveTenantBranding().nomeFantasia || "Fábrica";
    const insertRes = await rest("pedidos_op?select=id", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=representation",
      body: withTenantPayload({
        id: opId,
        numero_op: opId.replace(/^PED-/i, ""),
        cliente: orderContext?.cliente || `Cliente ${tenantBrand}`,
        descricao_item: orderContext?.descricaoItem || "Bobina Semi-Acabada",
        material: orderContext?.material || "PEBD",
        quantidade_planejada_kg: Number(orderContext?.quantidade) || 0,
        status_producao: "EM PRODUÇÃO",
      }),
    });
    return insertRes.ok;
  } catch (err) {
    console.warn("Aviso ao sincronizar OP para pedidos_op:", err);
    return false;
  }
}

export async function syncOrderClosureRelational(
  orderId: string,
  snapshot: ClosureSnapshot,
  dataConclusao: string
): Promise<void> {
  if (!orderId || getSandboxDatabase() || isContingencyOfflineMode()) return;
  try {
    await rest(`pedidos_op?id=eq.${encodeURIComponent(orderId)}${tenantFilter()}`, {
      method: "PATCH",
      body: {
        status_producao: "FINALIZADO",
        data_conclusao: dataConclusao,
        fechamento: snapshot,
      },
    });
  } catch (err) {
    console.warn("Aviso ao sincronizar pedidos_op:", err);
  }
}

export interface OpAtiva {
  id: string;
  cliente: string;
  descricao_item: string;
  quantidade_planejada_kg: number;
  material: string;
  status_producao?: string;
}

/**
 * OPs de pedidos_op somadas às OPs de app_storage (pedido:*).
 * Antes, a parte de app_storage era cortada em 500 pedidos sem aviso: acima disso,
 * OPs sumiam da lista. Agora lê todas as páginas.
 */
export async function loadActiveOps(limit = 300): Promise<OpAtiva[]> {
  const map = new Map<string, OpAtiva>();

  if (!getSandboxDatabase()) {
    try {
      const res = await rest(
        `pedidos_op?select=id,cliente,descricao_item,quantidade_planejada_kg,material,status_producao${tenantFilter()}&order=id.desc&limit=${limit}`
      );
      if (!res.ok) throw await failure(res, "Não foi possível carregar as OPs (pedidos_op).");

      const list = await rows<{
        id?: string;
        cliente?: string;
        descricao_item?: string;
        quantidade_planejada_kg?: number | string;
        material?: string;
        status_producao?: string;
      }>(res);

      list.forEach((op) => {
        if (op && op.id) {
          map.set(op.id, {
            id: op.id,
            cliente: op.cliente || "",
            descricao_item: op.descricao_item || "",
            quantidade_planejada_kg: Number(op.quantidade_planejada_kg) || 0,
            material: op.material || "",
            status_producao: op.status_producao || "EM PRODUÇÃO",
          });
        }
      });
    } catch (e) {
      reportApiError("loadActiveOps/pedidos_op", e);
    }
  }

  // OPs persistidas em app_storage
  try {
    const pedidoRows = await loadRows({ prefix: "pedido:" });
    for (const row of pedidoRows) {
      try {
        const ord = JSON.parse(row.value) as Order;
        const opId = ord.id || row.key.replace(/^pedido:/, "");
        if (opId && !map.has(opId)) {
          map.set(opId, {
            id: opId,
            cliente: ord.cliente || "Cliente",
            descricao_item: ord.descricaoItem || "Produto",
            quantidade_planejada_kg: Number(ord.quantidade) || 0,
            material: ord.material || "",
            status_producao: ord.statusProducao || "EM PRODUÇÃO",
          });
        }
      } catch {
        /* registro com JSON inválido: ignora */
      }
    }
  } catch (storageErr) {
    reportApiError("loadActiveOps/app_storage", storageErr);
  }

  return Array.from(map.values());
}

// ============================================================================
// BOBINAS SEMIACABADAS (WIP)
// ============================================================================

export async function loadBobinasWIP(filters?: {
  op_id?: string;
  status?: string;
  setor?: string;
}): Promise<BobinaSemiAcabada[]> {
  const applyLocalFilter = (list: BobinaSemiAcabada[]) =>
    list.filter((b) => {
      if (filters?.op_id && b.op_id !== filters.op_id) return false;
      if (filters?.status && filters.status !== "TODOS" && b.status !== filters.status) return false;
      if (filters?.setor && filters.setor !== "TODOS" && b.setor_origem !== filters.setor) return false;
      return true;
    });

  const sb = getSandboxDatabase();
  if (sb) {
    return applyLocalFilter(sb.wipBobinas);
  }

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_semiacabados) ? (snap.estoque_semiacabados as BobinaSemiAcabada[]) : [];
    return applyLocalFilter(list);
  }

  const isUnfiltered =
    !filters?.op_id && (!filters?.status || filters.status === "TODOS") && (!filters?.setor || filters.setor === "TODOS");
  const cacheKey = `${getActiveStorageScope()}::wip::${filters?.op_id || ""}:${filters?.status || ""}:${filters?.setor || ""}`;
  const mem = getMemoryCached<BobinaSemiAcabada[]>(cacheKey);
  if (mem) return mem;

  return withInflightDedup(cacheKey, async () => {
    try {
      let path = `estoque_semiacabados?select=*${tenantFilter()}&order=created_at.desc,id.asc`;
      if (filters?.op_id) path += `&op_id=eq.${encodeURIComponent(filters.op_id)}`;
      if (filters?.status && filters.status !== "TODOS") path += `&status=eq.${encodeURIComponent(filters.status)}`;
      if (filters?.setor && filters.setor !== "TODOS") path += `&setor_origem=eq.${encodeURIComponent(filters.setor)}`;

      const data = await fetchAllPages<BobinaSemiAcabada>(path, "Não foi possível carregar as bobinas em processo.");
      if (isUnfiltered) {
        writeRelationalSnapshot({ estoque_semiacabados: data });
      }
      return setMemoryCached(cacheKey, data, 30_000);
    } catch (err) {
      reportApiError("loadBobinasWIP", err);
      const snap = readRelationalSnapshot();
      const list = Array.isArray(snap.estoque_semiacabados) ? (snap.estoque_semiacabados as BobinaSemiAcabada[]) : [];
      return applyLocalFilter(list);
    }
  });
}

let syncPaletesPromise: Promise<number> | null = null;
let lastSyncPaletesAt = 0;

export async function saveBobinaWIP(
  bobina: Partial<BobinaSemiAcabada>,
  orderContext?: {
    cliente?: string;
    descricaoItem?: string;
    material?: string;
    quantidade?: string | number;
  }
): Promise<BobinaSemiAcabada> {
  invalidateApiMemoryCache("::wip");
  const sb = getSandboxDatabase();
  if (sb) {
    const now = new Date().toISOString();
    const matchIdx = sb.wipBobinas.findIndex(
      (b) =>
        (bobina.id && b.id === bobina.id) ||
        (bobina.numero_bobina && b.numero_bobina.trim().toUpperCase() === bobina.numero_bobina.trim().toUpperCase())
    );
    if (matchIdx >= 0) {
      sb.wipBobinas[matchIdx] = { ...sb.wipBobinas[matchIdx], ...bobina, updated_at: now } as BobinaSemiAcabada;
      return sb.wipBobinas[matchIdx];
    }
    const created: BobinaSemiAcabada = {
      id: `wip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      op_id: bobina.op_id || "",
      numero_bobina: bobina.numero_bobina || `BOB-${Date.now().toString().slice(-4)}`,
      setor_origem: bobina.setor_origem || "EXTRUSÃO",
      setor_destino: bobina.setor_destino || "IMPRESSÃO",
      peso_liquido_kg: Number(bobina.peso_liquido_kg) || 0,
      largura_mm: bobina.largura_mm ?? null,
      espessura_micras: bobina.espessura_micras ?? null,
      status: bobina.status || "DISPONIVEL",
      data_fabricacao: bobina.data_fabricacao || now.slice(0, 10),
      operador: bobina.operador || null,
      created_at: now,
      updated_at: now,
    };
    sb.wipBobinas.unshift(created);
    return created;
  }

  if (isContingencyOfflineMode()) {
    const now = new Date().toISOString();
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_semiacabados)
      ? ([...snap.estoque_semiacabados] as BobinaSemiAcabada[])
      : [];
    const matchIdx = list.findIndex(
      (b) =>
        (bobina.id && b.id === bobina.id) ||
        (bobina.numero_bobina && b.numero_bobina.trim().toUpperCase() === bobina.numero_bobina.trim().toUpperCase())
    );
    if (matchIdx >= 0) {
      list[matchIdx] = { ...list[matchIdx], ...bobina, updated_at: now } as BobinaSemiAcabada;
      writeRelationalSnapshot({ estoque_semiacabados: list });
      return list[matchIdx];
    }
    const created: BobinaSemiAcabada = {
      id: bobina.id || `wip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      op_id: bobina.op_id || "",
      numero_bobina: bobina.numero_bobina || `BOB-${Date.now().toString().slice(-4)}`,
      setor_origem: bobina.setor_origem || "EXTRUSÃO",
      setor_destino: bobina.setor_destino || "IMPRESSÃO",
      peso_liquido_kg: Number(bobina.peso_liquido_kg) || 0,
      largura_mm: bobina.largura_mm ?? null,
      espessura_micras: bobina.espessura_micras ?? null,
      status: bobina.status || "DISPONIVEL",
      data_fabricacao: bobina.data_fabricacao || now.slice(0, 10),
      operador: bobina.operador || null,
      created_at: now,
      updated_at: now,
    };
    list.unshift(created);
    writeRelationalSnapshot({ estoque_semiacabados: list });
    return created;
  }

  let existingId = bobina.id;

  // Sem ID mas com numero_bobina: verifica se já existe, para nunca duplicar
  if (!existingId && bobina.numero_bobina) {
    try {
      const checkRes = await rest(
        `estoque_semiacabados?numero_bobina=eq.${encodeURIComponent(bobina.numero_bobina.trim())}${tenantFilter()}&select=id,status&limit=1`
      );
      if (checkRes.ok) {
        const found = await rows<{ id: string }>(checkRes);
        if (found.length > 0) existingId = found[0].id;
      }
    } catch (e) {
      console.warn("Erro ao verificar duplicidade de bobina WIP:", e);
    }
  }

  const isNew = !existingId;
  const path = isNew
    ? "estoque_semiacabados?select=*"
    : `estoque_semiacabados?id=eq.${encodeURIComponent(existingId!)}${tenantFilter()}&select=*`;
  const method = isNew ? "POST" : "PATCH";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawBody: any = { ...bobina, updated_at: new Date().toISOString() };
  delete rawBody.id; // evita conflito de chave primária no payload
  const body = isNew ? withTenantPayload(rawBody) : rawBody;

  // Bobina nova ligada a uma OP: garante que a OP exista em pedidos_op
  if (isNew && body.op_id) {
    const exists = await ensureOpInPedidosOp(body.op_id, orderContext);
    if (!exists) body.op_id = null;
  }

  const send = () => rest(path, { method, body, prefer: "return=representation" });

  let res = await send();

  // Se a chave estrangeira (23503) reclamar da OP, grava sem op_id
  if (!res.ok && body.op_id) {
    const errText = await res.text();
    if (errText.includes("23503") || errText.includes("foreign key")) {
      console.warn("Foreign key atingida em saveBobinaWIP; gravando com op_id = null");
      body.op_id = null;
      res = await send();
    } else {
      throw new ApiError(`Não foi possível salvar a bobina WIP: ${errText}`, res.status);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new ApiError(`Não foi possível salvar a bobina WIP: ${errText}`, res.status);
  }

  const result = await rows<BobinaSemiAcabada>(res);
  if (!result[0]) throw new ApiError("A bobina não foi confirmada pelo banco.", 500);
  return result[0];
}

/**
 * Sincroniza as bobinas pesadas nos paletes/romaneios de Extrusão com a tabela
 * estoque_semiacabados (WIP). Usa cache Delta local quando disponível e cooldown de 2 minutos.
 */
export async function syncPaletesExtrusaoToWip(force = false): Promise<number> {
  if (syncPaletesPromise) {
    return syncPaletesPromise;
  }
  if (!force && Date.now() - lastSyncPaletesAt < 120_000) {
    return 0;
  }

  syncPaletesPromise = (async () => {
    try {
      const scope = getActiveStorageScope();
      const cached = await readDeltaCachedRows(scope);
      const rowsPaletes =
        cached.length > 0 && !force
          ? cached.filter((r) => r.key.startsWith("palete:"))
          : await loadRows({ prefix: "palete:" });

      const existingWip = await loadBobinasWIP();
      const existingBobinaNumbers = new Set(
        existingWip.map((b) => (b.numero_bobina || "").trim().toUpperCase())
      );

      let syncedCount = 0;

      for (const row of rowsPaletes) {
        try {
          const palete = JSON.parse(row.value) as PaleteRomaneio;
          const isExtrusaoPal = (palete.setor || "").toUpperCase().includes("EXTRUS");
          if (!isExtrusaoPal || !Array.isArray(palete.itens) || palete.itens.length === 0) {
            continue;
          }

          const palId = palete.numeroPalete || palete.id;
          const opId = palete.opId || palete.numeroOp || palete.numeroPedido || "";

          let parsedLarg: number | null = null;
          let parsedEsp: number | null = null;
          if (palete.medidas) {
            const parts = palete.medidas.split(/[xX*]/);
            if (parts.length >= 2) {
              const l = parseFloat(parts[0].replace(",", "."));
              const e = parseFloat(parts[1].replace(",", "."));
              if (!isNaN(l) && l > 0) parsedLarg = l;
              if (!isNaN(e) && e > 0) parsedEsp = e < 1 ? Math.round(e * 1000) : e;
            }
          }

          for (const item of palete.itens) {
            const codBobina = item.codigoBobina || `BOB-${item.posicao.toString().padStart(2, "0")}`;
            const numBobinaFull = `${palId}-${codBobina}`.trim().toUpperCase();

            if (!existingBobinaNumbers.has(numBobinaFull)) {
              await saveBobinaWIP(
                {
                  op_id: opId || undefined,
                  numero_bobina: `${palId}-${codBobina}`,
                  setor_origem: "EXTRUSÃO",
                  setor_destino: palete.setorDestino || "IMPRESSÃO",
                  peso_liquido_kg: item.pesoLiquido || item.pesoBruto,
                  largura_mm: parsedLarg,
                  espessura_micras: parsedEsp,
                  status: "DISPONIVEL",
                  data_fabricacao: palete.data || new Date().toISOString().slice(0, 10),
                  operador: palete.operador || "Operador Extrusão",
                },
                {
                  cliente: palete.cliente,
                  descricaoItem: palete.descricaoItem,
                }
              );
              existingBobinaNumbers.add(numBobinaFull);
              syncedCount++;
            }
          }
        } catch (itemErr) {
          console.warn("Aviso ao sincronizar bobina de palete para WIP:", itemErr);
        }
      }

      lastSyncPaletesAt = Date.now();
      return syncedCount;
    } catch (err) {
      console.error("Erro em syncPaletesExtrusaoToWip:", err);
      return 0;
    } finally {
      syncPaletesPromise = null;
    }
  })();

  return syncPaletesPromise;
}

export async function updateStatusBobinaWIP(
  id: string,
  status: StatusBobina,
  setor_destino?: string | null
): Promise<void> {
  invalidateApiMemoryCache("::wip");
  const sb = getSandboxDatabase();
  if (sb) {
    const idx = sb.wipBobinas.findIndex((b) => b.id === id);
    if (idx >= 0) {
      sb.wipBobinas[idx] = {
        ...sb.wipBobinas[idx],
        status,
        ...(setor_destino !== undefined ? { setor_destino } : {}),
        updated_at: new Date().toISOString(),
      };
    }
    return;
  }
  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_semiacabados)
      ? ([...snap.estoque_semiacabados] as BobinaSemiAcabada[])
      : [];
    const idx = list.findIndex((b) => b.id === id);
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        status,
        ...(setor_destino !== undefined ? { setor_destino } : {}),
        updated_at: new Date().toISOString(),
      };
      writeRelationalSnapshot({ estoque_semiacabados: list });
    }
    return;
  }
  const body: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
  if (setor_destino !== undefined) body.setor_destino = setor_destino;

  const res = await rest(`estoque_semiacabados?id=eq.${encodeURIComponent(id)}${tenantFilter()}`, {
    method: "PATCH",
    body,
  });
  if (!res.ok) throw await failure(res, "Não foi possível atualizar o status da bobina.");
}

export interface ConsumoBobinaWipParams {
  bobinaId: string;
  pesoConsumidoKg: number;
  baixaTotal: boolean;
  opId?: string;
  setor?: string;
  maquinaNome?: string;
  operador?: string;
}

/**
 * Registra o consumo de uma bobina semiacabada (WIP) no apontamento de produção.
 * Usa a RPC atômica `consumir_bobina_wip_atomico` quando disponível (pós-SQL Multi-Tenant)
 * e mantém fallback seguro para o modo anterior antes da migração SQL.
 */
export async function consumirBobinaWip(
  params: ConsumoBobinaWipParams
): Promise<BobinaSemiAcabada | null> {
  invalidateApiMemoryCache("::wip");
  invalidateApiMemoryCache("::movimentacoes");
  const sb = getSandboxDatabase();
  if (sb) {
    const idx = sb.wipBobinas.findIndex((b) => b.id === params.bobinaId);
    if (idx < 0) throw new Error("Bobina não encontrada no estoque.");
    const bobina = sb.wipBobinas[idx];
    const pesoAtual = Number(bobina.peso_liquido_kg) || 0;
    const pesoGasto = Math.min(pesoAtual, Math.max(0, params.pesoConsumidoKg));
    const novoSaldo = Math.max(0, pesoAtual - pesoGasto);
    const deveFinalizar = params.baixaTotal || novoSaldo <= 0.1;
    const updated: BobinaSemiAcabada = {
      ...bobina,
      peso_liquido_kg: deveFinalizar ? 0 : Number(novoSaldo.toFixed(2)),
      status: deveFinalizar ? "CONSUMIDA" : "DISPONIVEL",
      updated_at: new Date().toISOString(),
    };
    sb.wipBobinas[idx] = updated;
    await saveMovimentacaoEstoque({
      tipo_movimento: "CONSUMO_PRODUCAO",
      tipo_item: "SEMIACABADO",
      op_id: params.opId || bobina.op_id,
      setor: params.setor || bobina.setor_destino,
      quantidade: pesoGasto,
      documento_referencia: bobina.numero_bobina,
      observacao: `Consumo Demo (${pesoGasto.toFixed(1)} kg) da bobina ${bobina.numero_bobina}`,
    });
    return updated;
  }

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_semiacabados)
      ? ([...snap.estoque_semiacabados] as BobinaSemiAcabada[])
      : [];
    const idx = list.findIndex((b) => b.id === params.bobinaId);
    if (idx < 0) throw new Error("Bobina não encontrada no estoque local.");
    const bobina = list[idx];
    const pesoAtual = Number(bobina.peso_liquido_kg) || 0;
    const pesoGasto = Math.min(pesoAtual, Math.max(0, params.pesoConsumidoKg));
    const novoSaldo = Math.max(0, pesoAtual - pesoGasto);
    const deveFinalizar = params.baixaTotal || novoSaldo <= 0.1;
    const updated: BobinaSemiAcabada = {
      ...bobina,
      peso_liquido_kg: deveFinalizar ? 0 : Number(novoSaldo.toFixed(2)),
      status: deveFinalizar ? "CONSUMIDA" : "DISPONIVEL",
      updated_at: new Date().toISOString(),
    };
    list[idx] = updated;
    writeRelationalSnapshot({ estoque_semiacabados: list });
    await saveMovimentacaoEstoque({
      tipo_movimento: "CONSUMO_PRODUCAO",
      tipo_item: "SEMIACABADO",
      op_id: params.opId || bobina.op_id,
      setor: params.setor || bobina.setor_destino,
      quantidade: pesoGasto,
      documento_referencia: bobina.numero_bobina,
      observacao: `Consumo Contingência (${pesoGasto.toFixed(1)} kg) da bobina ${bobina.numero_bobina}`,
    });
    return updated;
  }

  try {
    // Tenta primeiro a RPC atômica (elimina condição de corrida entre balanças)
    try {
      const rpcRes = await rest("rpc/consumir_bobina_wip_atomico", {
        method: "POST",
        body: {
          p_bobina_id: params.bobinaId,
          p_peso_consumido: params.pesoConsumidoKg,
          p_baixa_total: params.baixaTotal,
          p_op_id: params.opId || null,
          p_setor: params.setor || null,
          p_maquina_nome: params.maquinaNome || null,
          p_operador: params.operador || null,
        },
      });
      if (rpcRes.ok) {
        return (await rpcRes.json()) as BobinaSemiAcabada;
      }
      if (rpcRes.status !== 404) {
        const errText = await rpcRes.text();
        if (!errText.includes("PGRST202") && !errText.includes("42883")) {
          throw new Error(`Erro ao baixar bobina WIP: ${errText}`);
        }
      }
    } catch (rpcErr) {
      if (rpcErr instanceof Error && rpcErr.message.startsWith("Erro ao baixar bobina WIP:")) {
        throw rpcErr;
      }
    }

    const getRes = await rest(
      `estoque_semiacabados?id=eq.${encodeURIComponent(params.bobinaId)}${tenantFilter()}&select=*`
    );
    if (!getRes.ok) {
      throw new Error("Bobina não encontrada no estoque semiacabado.");
    }
    const found = await rows<BobinaSemiAcabada>(getRes);
    if (found.length === 0) {
      throw new Error("Bobina não encontrada no estoque.");
    }
    const bobina = found[0];
    const pesoAtual = Number(bobina.peso_liquido_kg) || 0;
    const pesoGasto = Math.min(pesoAtual, Math.max(0, params.pesoConsumidoKg));
    const novoSaldo = Math.max(0, pesoAtual - pesoGasto);
    const deveFinalizar = params.baixaTotal || novoSaldo <= 0.1;

    const updateBody = {
      peso_liquido_kg: deveFinalizar ? 0 : Number(novoSaldo.toFixed(2)),
      status: deveFinalizar ? "CONSUMIDA" : "DISPONIVEL",
      updated_at: new Date().toISOString(),
    };

    const patchRes = await rest(
      `estoque_semiacabados?id=eq.${encodeURIComponent(params.bobinaId)}${tenantFilter()}&select=*`,
      { method: "PATCH", body: updateBody, prefer: "return=representation" }
    );

    if (!patchRes.ok) {
      const errTxt = await patchRes.text();
      throw new Error(`Erro ao atualizar saldo da bobina: ${errTxt}`);
    }

    const updatedRows = await rows<BobinaSemiAcabada>(patchRes);

    // Movimentação de consumo no livro de estoque
    try {
      await saveMovimentacaoEstoque({
        tipo_movimento: "CONSUMO_PRODUCAO",
        tipo_item: "SEMIACABADO",
        op_id: params.opId || bobina.op_id,
        setor: params.setor || bobina.setor_destino,
        quantidade: pesoGasto,
        documento_referencia: bobina.numero_bobina,
        observacao: deveFinalizar
          ? `Consumo integral (${pesoGasto.toFixed(1)} kg) da bobina ${bobina.numero_bobina} na máquina ${params.maquinaNome || ""} (Op: ${params.operador || ""})`
          : `Consumo parcial (${pesoGasto.toFixed(1)} kg) da bobina ${bobina.numero_bobina}. Saldo residual de ${novoSaldo.toFixed(1)} kg no pátio.`,
      });
    } catch (movErr) {
      console.warn("Aviso ao registrar movimentação de consumo:", movErr);
    }

    return updatedRows[0] || null;
  } catch (err) {
    console.error("Erro em consumirBobinaWip:", err);
    throw err;
  }
}

export async function deleteBobinaWIP(id: string): Promise<void> {
  invalidateApiMemoryCache("::wip");
  const sb = getSandboxDatabase();
  if (sb) {
    sb.wipBobinas = sb.wipBobinas.filter((b) => b.id !== id);
    return;
  }
  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_semiacabados) ? (snap.estoque_semiacabados as BobinaSemiAcabada[]) : [];
    writeRelationalSnapshot({ estoque_semiacabados: list.filter((b) => b.id !== id) });
    return;
  }
  const res = await rest(`estoque_semiacabados?id=eq.${encodeURIComponent(id)}${tenantFilter()}`, { method: "DELETE" });
  if (!res.ok) throw await failure(res, "Não foi possível excluir a bobina WIP.");
}

// ============================================================================
// MOVIMENTAÇÕES DE ESTOQUE (RASTREABILIDADE AUDITÁVEL)
// ============================================================================

export async function loadMovimentacoesEstoque(limit: number = 150): Promise<MovimentacaoEstoque[]> {
  const sb = getSandboxDatabase();
  if (sb) return sb.movimentacoes.slice(0, limit);

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_movimentacoes) ? (snap.estoque_movimentacoes as MovimentacaoEstoque[]) : [];
    return list.slice(0, limit);
  }

  const cacheKey = `${getActiveStorageScope()}::movimentacoes::${limit}`;
  const mem = getMemoryCached<MovimentacaoEstoque[]>(cacheKey);
  if (mem) return mem;

  return withInflightDedup(cacheKey, async () => {
    let relRows: MovimentacaoEstoque[] = [];
    try {
      const res = await rest(`estoque_movimentacoes?select=*${tenantFilter()}&order=created_at.desc&limit=${limit}`);
      if (res.ok) {
        relRows = await rows<MovimentacaoEstoque>(res);
      } else if (res.status !== 404) {
        throw await failure(res, "Não foi possível carregar as movimentações de estoque.");
      }
    } catch (err) {
      reportApiError("loadMovimentacoesEstoque", err);
    }

    let fallbackRows: MovimentacaoEstoque[] = [];
    try {
      const scope = getActiveStorageScope();
      const cached = await readDeltaCachedRows(scope);
      const storageRows =
        cached.length > 0
          ? cached.filter((r) => r.key.startsWith("mov_acabado:"))
          : await loadRows({ prefix: "mov_acabado:" });
      fallbackRows = storageRows
        .map((r) => {
          try {
            return JSON.parse(r.value) as MovimentacaoEstoque;
          } catch {
            return null;
          }
        })
        .filter((x): x is MovimentacaoEstoque => Boolean(x));
    } catch {
      /* ignore */
    }

    const byId = new Map<string, MovimentacaoEstoque>();
    for (const r of relRows) byId.set(r.id, r);
    for (const f of fallbackRows) {
      const existing = byId.get(f.id);
      if (existing) {
        byId.set(f.id, { ...f, ...existing });
      } else {
        byId.set(f.id, f);
      }
    }

    const merged = Array.from(byId.values())
      .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
      .slice(0, limit);
    if (merged.length > 0) {
      writeRelationalSnapshot({ estoque_movimentacoes: merged });
    }
    return setMemoryCached(cacheKey, merged, 30_000);
  });
}

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function isMissingSchemaObjectError(status: number, detailText: string): boolean {
  if (status === 404) return true;
  return (
    detailText.includes("PGRST205") ||
    detailText.includes("PGRST204") ||
    detailText.includes("42P01") ||
    detailText.includes("42703") ||
    detailText.includes("does not exist") ||
    detailText.includes("Could not find")
  );
}

export async function saveMovimentacaoEstoque(mov: Partial<MovimentacaoEstoque>): Promise<MovimentacaoEstoque> {
  invalidateApiMemoryCache("::movimentacoes");
  const sb = getSandboxDatabase();
  if (sb) {
    const created: MovimentacaoEstoque = {
      id: `mov-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      tipo_movimento: mov.tipo_movimento || "CONSUMO_PRODUCAO",
      tipo_item: mov.tipo_item || "INSUMO",
      item_id: mov.item_id || null,
      item_nome: mov.item_nome || null,
      op_id: mov.op_id || null,
      setor: mov.setor || null,
      quantidade: Number(mov.quantidade) || 0,
      unidade: mov.unidade || "KG",
      custo_unitario: Number(mov.custo_unitario) || 0,
      documento_referencia: mov.documento_referencia || null,
      observacao: mov.observacao || null,
      cliente_destino: mov.cliente_destino || null,
      numero_nf: mov.numero_nf || null,
      transportadora: mov.transportadora || null,
      volumes_movimentados: mov.volumes_movimentados ?? null,
      unidades_movimentadas: mov.unidades_movimentadas ?? null,
      responsavel: mov.responsavel || null,
      lote_acabado_id: mov.lote_acabado_id || null,
      created_at: new Date().toISOString(),
    };
    sb.movimentacoes.unshift(created);
    return created;
  }

  if (isContingencyOfflineMode()) {
    const created: MovimentacaoEstoque = {
      id: generateUuidV4(),
      tipo_movimento: mov.tipo_movimento || "CONSUMO_PRODUCAO",
      tipo_item: mov.tipo_item || "INSUMO",
      item_id: mov.item_id || null,
      item_nome: mov.item_nome || null,
      op_id: mov.op_id || null,
      setor: mov.setor || null,
      quantidade: Number(mov.quantidade) || 0,
      unidade: mov.unidade || "KG",
      custo_unitario: Number(mov.custo_unitario) || 0,
      documento_referencia: mov.documento_referencia || null,
      observacao: mov.observacao || null,
      cliente_destino: mov.cliente_destino || null,
      numero_nf: mov.numero_nf || null,
      transportadora: mov.transportadora || null,
      volumes_movimentados: mov.volumes_movimentados ?? null,
      unidades_movimentadas: mov.unidades_movimentadas ?? null,
      responsavel: mov.responsavel || null,
      lote_acabado_id: mov.lote_acabado_id || null,
      created_at: new Date().toISOString(),
    };
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_movimentacoes)
      ? ([...snap.estoque_movimentacoes] as MovimentacaoEstoque[])
      : [];
    list.unshift(created);
    writeRelationalSnapshot({ estoque_movimentacoes: list });
    return created;
  }

  const corePayload = withTenantPayload({
    tipo_movimento: mov.tipo_movimento,
    tipo_item: mov.tipo_item || "INSUMO",
    item_id: mov.item_id || null,
    op_id: mov.op_id || null,
    setor: mov.setor || null,
    quantidade: Number(mov.quantidade) || 0,
    custo_unitario: Number(mov.custo_unitario) || 0,
    documento_referencia: mov.documento_referencia || null,
    observacao: mov.observacao || null,
  });

  const hasExtended = Boolean(
    mov.cliente_destino ||
      mov.numero_nf ||
      mov.transportadora ||
      mov.volumes_movimentados !== undefined ||
      mov.unidades_movimentadas !== undefined ||
      mov.responsavel ||
      mov.lote_acabado_id ||
      mov.item_nome
  );

  const extendedPayload = hasExtended
    ? {
        ...corePayload,
        ...(mov.item_nome ? { item_nome: mov.item_nome } : {}),
        ...(mov.cliente_destino ? { cliente_destino: mov.cliente_destino } : {}),
        ...(mov.numero_nf ? { numero_nf: mov.numero_nf } : {}),
        ...(mov.transportadora ? { transportadora: mov.transportadora } : {}),
        ...(mov.volumes_movimentados !== undefined ? { volumes_movimentados: mov.volumes_movimentados } : {}),
        ...(mov.unidades_movimentadas !== undefined ? { unidades_movimentadas: mov.unidades_movimentadas } : {}),
        ...(mov.responsavel ? { responsavel: mov.responsavel } : {}),
        ...(mov.lote_acabado_id ? { lote_acabado_id: mov.lote_acabado_id } : {}),
      }
    : corePayload;

  let res = await rest("estoque_movimentacoes?select=*", {
    method: "POST",
    body: extendedPayload,
    prefer: "return=representation",
  });

  if (!res.ok) {
    const errText = await res.clone().text().catch(() => "");
    // Fallback 1: tabela existe mas ainda sem as colunas novas de expedição -> grava colunas core + espelho rico em app_storage se for acabado
    if (res.status === 400 && hasExtended && isMissingSchemaObjectError(res.status, errText)) {
      res = await rest("estoque_movimentacoes?select=*", {
        method: "POST",
        body: corePayload,
        prefer: "return=representation",
      });
      if (res.ok) {
        const result = await rows<MovimentacaoEstoque>(res);
        const saved = result[0];
        if (saved && mov.tipo_item === "ACABADO") {
          const enriched: MovimentacaoEstoque = {
            ...saved,
            item_nome: mov.item_nome || null,
            cliente_destino: mov.cliente_destino || null,
            numero_nf: mov.numero_nf || null,
            transportadora: mov.transportadora || null,
            volumes_movimentados: mov.volumes_movimentados ?? null,
            unidades_movimentadas: mov.unidades_movimentadas ?? null,
            responsavel: mov.responsavel || null,
            lote_acabado_id: mov.lote_acabado_id || null,
          };
          void writeStorage(`mov_acabado:${saved.id}`, enriched, undefined, "Falha ao gravar metadados de expedição.").catch(() => {});
          return enriched;
        }
        if (saved) return saved;
      }
    }

    // Fallback 2: tabela estoque_movimentacoes ainda não criada (404)
    if (isMissingSchemaObjectError(res.status, errText)) {
      const localId = generateUuidV4();
      const fallbackRecord: MovimentacaoEstoque = {
        id: localId,
        tipo_movimento: mov.tipo_movimento || "ENTRADA_ACABADO",
        tipo_item: mov.tipo_item || "ACABADO",
        item_id: mov.item_id || null,
        item_nome: mov.item_nome || null,
        op_id: mov.op_id || null,
        setor: mov.setor || null,
        quantidade: Number(mov.quantidade) || 0,
        unidade: mov.unidade || "KG",
        custo_unitario: Number(mov.custo_unitario) || 0,
        documento_referencia: mov.documento_referencia || null,
        observacao: mov.observacao || null,
        cliente_destino: mov.cliente_destino || null,
        numero_nf: mov.numero_nf || null,
        transportadora: mov.transportadora || null,
        volumes_movimentados: mov.volumes_movimentados ?? null,
        unidades_movimentadas: mov.unidades_movimentadas ?? null,
        responsavel: mov.responsavel || null,
        lote_acabado_id: mov.lote_acabado_id || null,
        created_at: new Date().toISOString(),
      };
      await writeStorage(`mov_acabado:${localId}`, fallbackRecord, undefined, "Erro ao salvar movimentação de estoque.");
      return fallbackRecord;
    }

    throw await failure(res, "Erro ao salvar movimentação de estoque.");
  }

  const result = await rows<MovimentacaoEstoque>(res);
  if (!result[0]) throw new ApiError("A movimentação não foi confirmada pelo banco.", 500);
  return result[0];
}

// ============================================================================
// ESTOQUE DE PRODUTOS ACABADOS & EXPEDIÇÃO
// ============================================================================

export async function loadProdutosAcabados(filters?: {
  status?: string;
  op_id?: string;
  cliente?: string;
}): Promise<ProdutoAcabadoLote[]> {
  const applyFilters = (list: ProdutoAcabadoLote[]): ProdutoAcabadoLote[] =>
    list
      .filter((item) => {
        if (filters?.status && item.status !== filters.status) return false;
        if (filters?.op_id && item.op_id !== filters.op_id && item.numero_op !== filters.op_id) return false;
        if (filters?.cliente && !item.cliente.toUpperCase().includes(filters.cliente.toUpperCase())) return false;
        return true;
      })
      .sort((a, b) => (b.created_at || b.data_entrada || "").localeCompare(a.created_at || a.data_entrada || ""));

  const sb = getSandboxDatabase();
  if (sb) {
    return applyFilters(sb.acabados);
  }

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const rel = Array.isArray(snap.estoque_acabados) ? (snap.estoque_acabados as ProdutoAcabadoLote[]) : [];
    const scope = getActiveStorageScope();
    const cached = await readDeltaCachedRows(scope);
    const storageList = cached
      .filter((r) => r.key.startsWith("acabado:"))
      .map((r) => {
        try {
          return JSON.parse(r.value) as ProdutoAcabadoLote;
        } catch {
          return null;
        }
      })
      .filter((x): x is ProdutoAcabadoLote => Boolean(x));
    return applyFilters(rel.length > 0 ? rel : storageList);
  }

  const cacheKey = `${getActiveStorageScope()}::acabados_all`;
  const mem = getMemoryCached<ProdutoAcabadoLote[]>(cacheKey);
  if (mem) return applyFilters(mem);

  return withInflightDedup(cacheKey, async () => {
    try {
      const res = await rest(`estoque_acabados?select=*${tenantFilter()}&order=created_at.desc`);
      if (res.ok) {
        const relational = await rows<ProdutoAcabadoLote>(res);
        writeRelationalSnapshot({ estoque_acabados: relational });
        setMemoryCached(cacheKey, relational, 30_000);
        return applyFilters(relational);
      }
      const errText = await res.clone().text().catch(() => "");
      if (!isMissingSchemaObjectError(res.status, errText)) {
        throw await failure(res, "Não foi possível carregar o estoque de produtos acabados.");
      }
    } catch (err) {
      if (err instanceof ApiError && err.status !== 404 && !isMissingSchemaObjectError(err.status, err.detalhe || "")) {
        reportApiError("loadProdutosAcabados", err);
      }
    }

    // Fallback transparente em app_storage (prefixo acabado:) antes da execução do SQL atualizado
    try {
      const scope = getActiveStorageScope();
      const cached = await readDeltaCachedRows(scope);
      const storageRows =
        cached.length > 0
          ? cached.filter((r) => r.key.startsWith("acabado:"))
          : await loadRows({ prefix: "acabado:" });
      const parsed = storageRows
        .map((r) => {
          try {
            return JSON.parse(r.value) as ProdutoAcabadoLote;
          } catch {
            return null;
          }
        })
        .filter((x): x is ProdutoAcabadoLote => Boolean(x));
      writeRelationalSnapshot({ estoque_acabados: parsed });
      setMemoryCached(cacheKey, parsed, 30_000);
      return applyFilters(parsed);
    } catch (err) {
      reportApiError("loadProdutosAcabados:fallback", err);
      return [];
    }
  });
}

export async function saveProdutoAcabado(
  lote: Partial<ProdutoAcabadoLote> & { id?: string }
): Promise<ProdutoAcabadoLote> {
  invalidateApiMemoryCache("::acabados_all");
  const now = new Date().toISOString();
  const id = lote.id || generateUuidV4();
  const payloadObj: ProdutoAcabadoLote = {
    id,
    codigo_lote: lote.codigo_lote || `PA-${id.slice(0, 6).toUpperCase()}`,
    op_id: lote.op_id ?? null,
    numero_op: lote.numero_op ?? null,
    numero_pedido: lote.numero_pedido ?? null,
    palete_id: lote.palete_id ?? null,
    numero_palete: lote.numero_palete ?? null,
    cliente: (lote.cliente || "CLIENTE NÃO INFORMADO").trim(),
    descricao_item: (lote.descricao_item || "PRODUTO ACABADO").trim(),
    material: lote.material ?? null,
    categoria_produto: lote.categoria_produto ?? null,
    medidas: lote.medidas ?? null,
    origem: lote.origem || "MANUAL",
    setor_origem: lote.setor_origem ?? null,
    numero_laudo: lote.numero_laudo ?? null,
    status_qualidade: lote.status_qualidade || "PENDENTE",
    peso_inicial_kg: Math.max(0, Number(lote.peso_inicial_kg) || 0),
    peso_disponivel_kg: Math.max(0, Number(lote.peso_disponivel_kg) || 0),
    volumes_iniciais: Math.max(0, Math.round(Number(lote.volumes_iniciais) || 0)),
    volumes_disponiveis: Math.max(0, Math.round(Number(lote.volumes_disponiveis) || 0)),
    unidades_iniciais: lote.unidades_iniciais != null ? Math.max(0, Math.round(Number(lote.unidades_iniciais))) : null,
    unidades_disponiveis:
      lote.unidades_disponiveis != null ? Math.max(0, Math.round(Number(lote.unidades_disponiveis))) : null,
    localizacao: lote.localizacao ?? null,
    status: lote.status || "DISPONIVEL",
    reservado_para_cliente: lote.reservado_para_cliente ?? null,
    data_entrada: lote.data_entrada || now.slice(0, 10),
    observacoes: lote.observacoes ?? null,
    created_at: lote.created_at || now,
    updated_at: now,
  };

  const sb = getSandboxDatabase();
  if (sb) {
    const idx = sb.acabados.findIndex((a) => a.id === id);
    if (idx >= 0) {
      sb.acabados[idx] = payloadObj;
    } else {
      sb.acabados.unshift(payloadObj);
    }
    return payloadObj;
  }

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_acabados)
      ? ([...snap.estoque_acabados] as ProdutoAcabadoLote[])
      : [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx >= 0) list[idx] = payloadObj;
    else list.unshift(payloadObj);
    writeRelationalSnapshot({ estoque_acabados: list });
    return payloadObj;
  }

  try {
    const res = await rest("estoque_acabados?on_conflict=id&select=*", {
      method: "POST",
      body: withTenantPayload(payloadObj as unknown as Record<string, unknown>),
      prefer: "resolution=merge-duplicates,return=representation",
    });

    if (res.ok) {
      const saved = await rows<ProdutoAcabadoLote>(res);
      if (saved[0]) return saved[0];
    } else {
      const errText = await res.clone().text().catch(() => "");
      if (!isMissingSchemaObjectError(res.status, errText)) {
        throw await failure(res, "Não foi possível salvar o lote de produto acabado.");
      }
    }
  } catch (err) {
    if (err instanceof ApiError && !isMissingSchemaObjectError(err.status, err.detalhe || "")) {
      throw err;
    }
  }

  await writeStorage(`acabado:${id}`, payloadObj, undefined, "Não foi possível salvar o lote de produto acabado.");
  return payloadObj;
}

export async function deleteProdutoAcabado(id: string): Promise<void> {
  invalidateApiMemoryCache("::acabados_all");
  const sb = getSandboxDatabase();
  if (sb) {
    sb.acabados = sb.acabados.filter((a) => a.id !== id);
    return;
  }

  if (isContingencyOfflineMode()) {
    const snap = readRelationalSnapshot();
    const list = Array.isArray(snap.estoque_acabados) ? (snap.estoque_acabados as ProdutoAcabadoLote[]) : [];
    writeRelationalSnapshot({ estoque_acabados: list.filter((a) => a.id !== id) });
    return;
  }

  try {
    const res = await rest(`estoque_acabados?id=eq.${encodeURIComponent(id)}${tenantFilter()}`, {
      method: "DELETE",
    });
    if (res.ok) return;
    const errText = await res.clone().text().catch(() => "");
    if (!isMissingSchemaObjectError(res.status, errText)) {
      throw await failure(res, "Não foi possível excluir o lote de produto acabado.");
    }
  } catch (err) {
    if (err instanceof ApiError && !isMissingSchemaObjectError(err.status, err.detalhe || "")) {
      throw err;
    }
  }

  await deleteStorage(`acabado:${id}`, "Não foi possível excluir o lote de produto acabado.");
}

// ============================================================================
// PALETES & ROMANEIO DE PRODUTO ACABADO
// ============================================================================

export async function savePalete(palete: PaleteRomaneio, updatedAt?: string): Promise<void> {
  const payload = { ...palete, updated_at: new Date().toISOString() };
  await writeStorage(`palete:${palete.id}`, payload, updatedAt, "Não foi possível salvar o palete no banco de dados.");
}

export async function deletePalete(paleteId: string): Promise<void> {
  await deleteStorage(`palete:${paleteId}`, "Não foi possível excluir o palete.");
}

// ============================================================================
// SAAS WHITE-LABEL & MULTI-TENANT CONFIGS
// ============================================================================

export async function saveTenantBranding(
  branding: TenantBranding,
  updatedAt?: string
): Promise<WriteResult> {
  return writeStorage(
    TENANT_BRANDING_STORAGE_KEY,
    { ...branding, updatedAt: new Date().toISOString() },
    updatedAt,
    "Não foi possível salvar a identidade White-Label da empresa."
  );
}

export async function saveSaasTenantsRegistry(
  tenants: SaasTenantRecord[],
  updatedAt?: string
): Promise<WriteResult> {
  return writeStorage(
    SAAS_TENANTS_STORAGE_KEY,
    tenants,
    updatedAt,
    "Não foi possível salvar o registro de empresas SaaS."
  );
}