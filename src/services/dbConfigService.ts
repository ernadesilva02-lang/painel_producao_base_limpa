import { StorageRow } from "../types/forpack";

// ============================================================================
// CONFIGURAÇÃO DINÂMICA DE BANCO + MODO CONTINGÊNCIA OFFLINE
// Permite apontar emergencialmente para um Supabase de backup sem rebuild,
// além de operar em contingência local com dados em cache / backup JSON.
// ============================================================================

const DB_OVERRIDE_KEY = "forpack_db_connection_override";
const CONTINGENCY_MODE_KEY = "forpack_contingency_offline_mode";
const CONTINGENCY_STORAGE_PREFIX = "forpack_contingency_db:";

export const BUILTIN_DEFAULT_SUPABASE_URL = "https://gbgmvqbxozzcloynwdbo.supabase.co";
export const BUILTIN_DEFAULT_SUPABASE_KEY = "sb_publishable_5W3m26faz-Jhr8j42B5_Lg_t4EV6rSy";

export interface DbConnectionOverride {
  url: string;
  key: string;
  label?: string;
  updatedAt: string;
}

export interface ContingencyOfflineSession {
  active: boolean;
  email: string;
  name: string;
  activatedAt: string;
  sourceNote?: string;
}

function getEnvVars(): Record<string, string | undefined> {
  return ((import.meta as unknown) as { env?: Record<string, string | undefined> }).env ?? {};
}

export function getDbConnectionOverride(): DbConnectionOverride | null {
  try {
    const raw = localStorage.getItem(DB_OVERRIDE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DbConnectionOverride;
    if (!parsed?.url || !parsed?.key) return null;
    return {
      url: parsed.url.trim().replace(/\/+$/, ""),
      key: parsed.key.trim(),
      label: parsed.label?.trim(),
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function setDbConnectionOverride(override: { url: string; key: string; label?: string } | null): void {
  try {
    if (!override || !override.url.trim() || !override.key.trim()) {
      localStorage.removeItem(DB_OVERRIDE_KEY);
    } else {
      const payload: DbConnectionOverride = {
        url: override.url.trim().replace(/\/+$/, ""),
        key: override.key.trim(),
        label: override.label?.trim() || "Banco Contingencial",
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(DB_OVERRIDE_KEY, JSON.stringify(payload));
    }
  } catch {
    /* ignore */
  }
}

export function getActiveSupabaseUrl(): string {
  const override = getDbConnectionOverride();
  if (override?.url) return override.url;
  const env = getEnvVars();
  return (env.VITE_SUPABASE_URL || BUILTIN_DEFAULT_SUPABASE_URL).replace(/\/+$/, "");
}

export function getActiveSupabaseKey(): string {
  const override = getDbConnectionOverride();
  if (override?.key) return override.key;
  const env = getEnvVars();
  return env.VITE_SUPABASE_KEY || BUILTIN_DEFAULT_SUPABASE_KEY;
}

export function isUsingBuiltinDefaultDatabase(): boolean {
  if (getDbConnectionOverride()) return false;
  const env = getEnvVars();
  return !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_KEY;
}

export function getContingencyOfflineSession(): ContingencyOfflineSession | null {
  try {
    const raw = localStorage.getItem(CONTINGENCY_MODE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ContingencyOfflineSession;
    return parsed?.active ? parsed : null;
  } catch {
    return null;
  }
}

export function isContingencyOfflineMode(): boolean {
  return Boolean(getContingencyOfflineSession()?.active);
}

export function enterContingencyOfflineMode(params: {
  email: string;
  name?: string;
  sourceNote?: string;
}): ContingencyOfflineSession {
  const session: ContingencyOfflineSession = {
    active: true,
    email: params.email.trim().toLowerCase() || "ernadesilva02@gmail.com",
    name: params.name?.trim() || "Operação em Contingência Local",
    activatedAt: new Date().toISOString(),
    sourceNote: params.sourceNote,
  };
  try {
    localStorage.setItem(CONTINGENCY_MODE_KEY, JSON.stringify(session));
  } catch {
    /* ignore */
  }
  return session;
}

export function exitContingencyOfflineMode(): void {
  try {
    localStorage.removeItem(CONTINGENCY_MODE_KEY);
  } catch {
    /* ignore */
  }
}

export function isQuotaOrSuspendedError(status?: number, rawText?: string): boolean {
  const txt = (rawText || "").toLowerCase();
  if (status === 402 || status === 503) return true;
  if (
    txt.includes("quota") ||
    txt.includes("egress") ||
    txt.includes("exceeded") ||
    txt.includes("suspended") ||
    txt.includes("bandwidth") ||
    txt.includes("billing") ||
    txt.includes("project is paused")
  ) {
    return true;
  }
  return false;
}

// ============================================================================
// CACHE DELTA INDEXEDDB PARA app_storage (REDUZ EGRESS EM ~95%)
// ============================================================================

const IDB_NAME = "forpack_delta_cache_v1";
const IDB_STORE = "kv_rows";

interface CachedTenantPayload {
  tenantScope: string;
  rows: StorageRow[];
  savedAt: string;
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "tenantScope" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function readDeltaCachedRows(tenantScope: string): Promise<StorageRow[]> {
  const db = await openIdb();
  if (db) {
    try {
      const result = await new Promise<CachedTenantPayload | undefined>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readonly");
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(tenantScope);
        req.onsuccess = () => resolve(req.result as CachedTenantPayload | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (result && Array.isArray(result.rows)) {
        return result.rows;
      }
    } catch {
      /* fallback */
    }
  }

  try {
    const raw = localStorage.getItem(`${CONTINGENCY_STORAGE_PREFIX}${tenantScope}`);
    if (raw) {
      const parsed = JSON.parse(raw) as StorageRow[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    /* ignore */
  }
  return [];
}

export async function writeDeltaCachedRows(tenantScope: string, rows: StorageRow[]): Promise<void> {
  const db = await openIdb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        store.put({
          tenantScope,
          rows,
          savedAt: new Date().toISOString(),
        } satisfies CachedTenantPayload);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      /* fallback */
    }
  }

  try {
    localStorage.setItem(`${CONTINGENCY_STORAGE_PREFIX}${tenantScope}`, JSON.stringify(rows));
  } catch {
    /* quota localStorage cheia: ignora silenciosamente */
  }
}

export async function upsertDeltaCachedRow(tenantScope: string, row: StorageRow): Promise<void> {
  const existing = await readDeltaCachedRows(tenantScope);
  const idx = existing.findIndex((r) => r.key === row.key);
  const next = existing.slice();
  if (idx >= 0) next[idx] = row;
  else next.push(row);
  await writeDeltaCachedRows(tenantScope, next);
}

export async function deleteDeltaCachedRow(tenantScope: string, key: string): Promise<void> {
  const existing = await readDeltaCachedRows(tenantScope);
  if (existing.length === 0) return;
  const next = existing.filter((r) => r.key !== key);
  if (next.length !== existing.length) {
    await writeDeltaCachedRows(tenantScope, next);
  }
}

export async function clearDeltaCache(tenantScope?: string): Promise<void> {
  const db = await openIdb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        if (tenantScope) store.delete(tenantScope);
        else store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      /* ignore */
    }
  }
  try {
    if (tenantScope) {
      localStorage.removeItem(`${CONTINGENCY_STORAGE_PREFIX}${tenantScope}`);
    } else {
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith(CONTINGENCY_STORAGE_PREFIX)) localStorage.removeItem(k);
      });
    }
  } catch {
    /* ignore */
  }
}

// ============================================================================
// CACHE DE TABELAS RELACIONAIS PARA MODO CONTINGÊNCIA OFFLINE
// ============================================================================

const RELATIONAL_SNAPSHOT_KEY = "forpack_contingency_relational_v1";

export interface ContingencyRelationalBundle {
  insumos?: unknown[];
  maquinas?: unknown[];
  custos_setor_config?: unknown[];
  pedidos_op?: unknown[];
  apontamentos_producao?: unknown[];
  estoque_semiacabados?: unknown[];
  estoque_acabados?: unknown[];
  estoque_movimentacoes?: unknown[];
  app_storage?: StorageRow[];
  exportedAt?: string;
}

export function readRelationalSnapshot(): ContingencyRelationalBundle {
  try {
    const raw = localStorage.getItem(RELATIONAL_SNAPSHOT_KEY);
    if (!raw) return {};
    return (JSON.parse(raw) as ContingencyRelationalBundle) || {};
  } catch {
    return {};
  }
}

export function writeRelationalSnapshot(patch: Partial<ContingencyRelationalBundle>): void {
  try {
    const current = readRelationalSnapshot();
    const merged: ContingencyRelationalBundle = {
      ...current,
      ...patch,
      exportedAt: new Date().toISOString(),
    };
    localStorage.setItem(RELATIONAL_SNAPSHOT_KEY, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
}

export function parseBackupBundleJson(rawJsonText: string): ContingencyRelationalBundle {
  const trimmed = rawJsonText.trim();
  if (!trimmed) throw new Error("Cole ou envie o JSON exportado do SQL Editor.");
  const raw = JSON.parse(trimmed) as unknown;

  let candidate: unknown = raw;
  if (Array.isArray(raw) && raw.length > 0 && typeof raw[0] === "object" && raw[0] !== null) {
    const first = raw[0] as Record<string, unknown>;
    if (first.backup_completo_json && typeof first.backup_completo_json === "object") {
      candidate = first.backup_completo_json;
    }
  } else if (typeof raw === "object" && raw !== null && "backup_completo_json" in raw) {
    const wrapped = (raw as Record<string, unknown>).backup_completo_json;
    if (wrapped && typeof wrapped === "object") {
      candidate = wrapped;
    }
  }

  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new Error("Formato de JSON inválido. Use o retorno completo da query de backup.");
  }
  return candidate as ContingencyRelationalBundle;
}

export async function importBackupBundleForContingency(
  rawJsonText: string,
  tenantScope = "default"
): Promise<{ storageCount: number; insumosCount: number; wipCount: number; acabadosCount: number }> {
  const parsed = parseBackupBundleJson(rawJsonText);
  const storageRows = Array.isArray(parsed.app_storage) ? parsed.app_storage : [];
  if (storageRows.length > 0) {
    await writeDeltaCachedRows(tenantScope, storageRows);
  }
  writeRelationalSnapshot({
    insumos: Array.isArray(parsed.insumos) ? parsed.insumos : [],
    maquinas: Array.isArray(parsed.maquinas) ? parsed.maquinas : [],
    custos_setor_config: Array.isArray(parsed.custos_setor_config) ? parsed.custos_setor_config : [],
    pedidos_op: Array.isArray(parsed.pedidos_op) ? parsed.pedidos_op : [],
    apontamentos_producao: Array.isArray(parsed.apontamentos_producao) ? parsed.apontamentos_producao : [],
    estoque_semiacabados: Array.isArray(parsed.estoque_semiacabados) ? parsed.estoque_semiacabados : [],
    estoque_acabados: Array.isArray(parsed.estoque_acabados) ? parsed.estoque_acabados : [],
    estoque_movimentacoes: Array.isArray(parsed.estoque_movimentacoes) ? parsed.estoque_movimentacoes : [],
  });
  return {
    storageCount: storageRows.length,
    insumosCount: Array.isArray(parsed.insumos) ? parsed.insumos.length : 0,
    wipCount: Array.isArray(parsed.estoque_semiacabados) ? parsed.estoque_semiacabados.length : 0,
    acabadosCount: Array.isArray(parsed.estoque_acabados) ? parsed.estoque_acabados.length : 0,
  };
}

export async function exportCurrentContingencyBundle(tenantScope = "default"): Promise<ContingencyRelationalBundle> {
  const storageRows = await readDeltaCachedRows(tenantScope);
  const rel = readRelationalSnapshot();
  return {
    ...rel,
    app_storage: storageRows,
    exportedAt: new Date().toISOString(),
  };
}

export const SQL_EMERGENCY_EXPORT_QUERY = `-- ============================================================================
-- SCRIPT DE BACKUP EMERGENCIAL (EXECUTAR NO SQL EDITOR DO SUPABASE ATUAL)
-- Como o Painel de Controle continua acessível mesmo com cota de saída atingida,
-- rode este SQL no SQL Editor e copie/baixe o JSON retornado.
-- ============================================================================
SELECT json_build_object(
  'exportedAt', NOW(),
  'app_storage', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.app_storage t), '[]'::json),
  'insumos', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.insumos t), '[]'::json),
  'maquinas', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.maquinas t), '[]'::json),
  'custos_setor_config', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.custos_setor_config t), '[]'::json),
  'estoque_semiacabados', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.estoque_semiacabados t), '[]'::json),
  'estoque_acabados', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.estoque_acabados t), '[]'::json),
  'estoque_movimentacoes', COALESCE((SELECT json_agg(row_to_json(t)) FROM public.estoque_movimentacoes t), '[]'::json)
) AS backup_completo_json;`;

export const SQL_NEW_SUPABASE_BOOTSTRAP_DDL = `-- ============================================================================
-- 1. CRIAÇÃO DE ESTRUTURA EM NOVO PROJETO SUPABASE (CONTINGÊNCIA / MIGRAÇÃO)
-- Rode este script primeiro no SQL Editor do NOVO projeto Supabase gratuito.
-- Depois, crie seu usuário em Authentication -> Users para fazer login.
-- ============================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.app_storage (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.maquinas (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  setor TEXT NOT NULL,
  ativa BOOLEAN DEFAULT true,
  custo_hora_padrao NUMERIC(10,2) DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pedidos_op (
  id TEXT PRIMARY KEY,
  numero_op TEXT,
  numero_pedido TEXT,
  data_emissao DATE,
  cliente TEXT NOT NULL,
  descricao_item TEXT NOT NULL,
  quantidade_planejada_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  categoria_produto TEXT,
  status_producao TEXT DEFAULT 'AGUARDANDO PROGRAMAÇÃO',
  material TEXT,
  observacao TEXT,
  maquina_id TEXT,
  prioridade INTEGER DEFAULT 0,
  ordem_fila INTEGER,
  data_conclusao TIMESTAMPTZ,
  tipo_prazo TEXT,
  data_chegada_cliche DATE,
  fechamento JSONB,
  historico_status JSONB,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.apontamentos_producao (
  id TEXT PRIMARY KEY,
  op_id TEXT,
  maquina_id TEXT,
  setor TEXT,
  data_producao DATE NOT NULL,
  turno TEXT,
  operador TEXT,
  qtd_produzida_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  aparas_kg NUMERIC(12,2) DEFAULT 0,
  picote_kg NUMERIC(12,2) DEFAULT 0,
  horas_trabalhadas NUMERIC(6,2) DEFAULT 0,
  material TEXT,
  descricao_item TEXT,
  cliente TEXT,
  legacy_key TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.insumos (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  codigo TEXT UNIQUE,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL,
  unidade_medida TEXT DEFAULT 'KG',
  estoque_atual NUMERIC(12,2) NOT NULL DEFAULT 0,
  estoque_minimo NUMERIC(12,2) DEFAULT 0,
  custo_unitario_medio NUMERIC(12,4) NOT NULL DEFAULT 0,
  ativo BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.estoque_semiacabados (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  op_id TEXT,
  numero_bobina TEXT,
  setor_origem TEXT NOT NULL,
  setor_destino TEXT,
  peso_liquido_kg NUMERIC(12,2) NOT NULL,
  largura_mm NUMERIC(8,2),
  espessura_micras NUMERIC(8,2),
  status TEXT DEFAULT 'DISPONIVEL',
  data_fabricacao DATE DEFAULT CURRENT_DATE,
  operador TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.estoque_acabados (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  codigo_lote TEXT NOT NULL,
  op_id TEXT,
  numero_op TEXT,
  numero_pedido TEXT,
  palete_id TEXT,
  numero_palete TEXT,
  cliente TEXT NOT NULL,
  descricao_item TEXT NOT NULL,
  material TEXT,
  categoria_produto TEXT,
  medidas TEXT,
  origem TEXT DEFAULT 'MANUAL',
  setor_origem TEXT,
  numero_laudo TEXT,
  status_qualidade TEXT DEFAULT 'PENDENTE',
  peso_inicial_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  peso_disponivel_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  volumes_iniciais INTEGER NOT NULL DEFAULT 0,
  volumes_disponiveis INTEGER NOT NULL DEFAULT 0,
  unidades_iniciais INTEGER,
  unidades_disponiveis INTEGER,
  localizacao TEXT,
  status TEXT DEFAULT 'DISPONIVEL',
  reservado_para_cliente TEXT,
  data_entrada DATE DEFAULT CURRENT_DATE,
  observacoes TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.estoque_movimentacoes (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  tipo_movimento TEXT NOT NULL,
  tipo_item TEXT NOT NULL,
  item_id TEXT,
  item_name TEXT,
  item_nome TEXT,
  op_id TEXT,
  setor TEXT,
  quantidade NUMERIC(12,2) NOT NULL,
  unidade TEXT DEFAULT 'KG',
  custo_unitario NUMERIC(12,4) DEFAULT 0,
  documento_referencia TEXT,
  observacao TEXT,
  cliente_destino TEXT,
  numero_nf TEXT,
  transportadora TEXT,
  volumes_movimentados INTEGER,
  unidades_movimentadas INTEGER,
  responsavel TEXT,
  lote_acabado_id TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.custos_setor_config (
  setor TEXT PRIMARY KEY,
  custo_hora_maquina NUMERIC(10,2) NOT NULL DEFAULT 0,
  custo_hora_homem NUMERIC(10,2) NOT NULL DEFAULT 0,
  perda_padrao_tolerada_pct NUMERIC(5,2) DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cadastros_apoio (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  tipo TEXT NOT NULL,
  nome TEXT NOT NULL,
  ativo BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (tipo, nome)
);

-- Ajustes de compatibilidade caso o DDL anterior já tenha sido rodado
ALTER TABLE IF EXISTS public.estoque_semiacabados DROP CONSTRAINT IF EXISTS estoque_semiacabados_op_id_fkey;
ALTER TABLE IF EXISTS public.apontamentos_producao DROP CONSTRAINT IF EXISTS apontamentos_producao_op_id_fkey;
ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_name TEXT;
ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_nome TEXT;

-- Libera privilégios de tabela e schema para usuários autenticados (evita erro 42501)
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Ativa RLS exigindo usuário autenticado em todas as tabelas
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'app_storage',
    'maquinas',
    'pedidos_op',
    'apontamentos_producao',
    'insumos',
    'estoque_semiacabados',
    'estoque_acabados',
    'estoque_movimentacoes',
    'custos_setor_config',
    'cadastros_apoio'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS forpack_authenticated_only ON public.%I;', tbl);
    EXECUTE format(
      'CREATE POLICY forpack_authenticated_only ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
      tbl
    );
  END LOOP;
END $$;

COMMIT;`;

export const SQL_GRANT_AUTHENTICATED_FIX = `BEGIN;
GRANT USAGE ON SCHEMA public TO authenticated, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
ALTER TABLE IF EXISTS public.estoque_semiacabados DROP CONSTRAINT IF EXISTS estoque_semiacabados_op_id_fkey;
ALTER TABLE IF EXISTS public.apontamentos_producao DROP CONSTRAINT IF EXISTS apontamentos_producao_op_id_fkey;
ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_name TEXT;
ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_nome TEXT;
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'app_storage','maquinas','pedidos_op','apontamentos_producao',
    'insumos','estoque_semiacabados','estoque_acabados',
    'estoque_movimentacoes','custos_setor_config','cadastros_apoio'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl) THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      EXECUTE format('DROP POLICY IF EXISTS forpack_authenticated_only ON public.%I;', tbl);
      EXECUTE format('CREATE POLICY forpack_authenticated_only ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);', tbl);
    END IF;
  END LOOP;
END $$;
COMMIT;`;

function toSqlValue(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "object") {
    const serialized = JSON.stringify(v);
    return `'${serialized.replace(/'/g, "''")}'`;
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

function appendRelationalInserts(lines: string[], table: string, rowsData?: unknown[]): void {
  if (!Array.isArray(rowsData) || rowsData.length === 0) return;
  lines.push(`-- Restaurando ${table} (${rowsData.length} registro(s))`);
  for (const rawRow of rowsData) {
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) continue;
    const entries = Object.entries(rawRow as Record<string, unknown>).filter(([col]) => col !== "tenant_id");
    if (entries.length === 0) continue;
    const cols = entries.map(([c]) => `"${c.replace(/"/g, "")}"`).join(", ");
    const vals = entries.map(([, v]) => toSqlValue(v)).join(", ");
    lines.push(`INSERT INTO public.${table} (${cols}) VALUES (${vals}) ON CONFLICT DO NOTHING;`);
  }
}

function collectRestoreStatements(bundle: ContingencyRelationalBundle): string[] {
  const statements: string[] = [
    "ALTER TABLE IF EXISTS public.estoque_semiacabados DROP CONSTRAINT IF EXISTS estoque_semiacabados_op_id_fkey;",
    "ALTER TABLE IF EXISTS public.apontamentos_producao DROP CONSTRAINT IF EXISTS apontamentos_producao_op_id_fkey;",
    "ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_name TEXT;",
    "ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_nome TEXT;",
  ];

  if (Array.isArray(bundle.app_storage) && bundle.app_storage.length > 0) {
    for (const r of bundle.app_storage) {
      statements.push(
        `INSERT INTO public.app_storage (key, value, updated_at) VALUES (${toSqlValue(r.key)}, ${toSqlValue(
          r.value
        )}, ${toSqlValue(r.updated_at || new Date().toISOString())}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`
      );
    }
  }

  const relationalOrder: Array<{ table: string; data?: unknown[] }> = [
    { table: "maquinas", data: bundle.maquinas },
    { table: "custos_setor_config", data: bundle.custos_setor_config },
    { table: "insumos", data: bundle.insumos },
    { table: "pedidos_op", data: bundle.pedidos_op },
    { table: "apontamentos_producao", data: bundle.apontamentos_producao },
    { table: "estoque_semiacabados", data: bundle.estoque_semiacabados },
    { table: "estoque_acabados", data: bundle.estoque_acabados },
    { table: "estoque_movimentacoes", data: bundle.estoque_movimentacoes },
  ];

  for (const { table, data } of relationalOrder) {
    if (!Array.isArray(data)) continue;
    for (const rawRow of data) {
      if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) continue;
      const entries = Object.entries(rawRow as Record<string, unknown>).filter(([col]) => col !== "tenant_id");
      if (entries.length === 0) continue;
      const cols = entries.map(([c]) => `"${c.replace(/"/g, "")}"`).join(", ");
      const vals = entries.map(([, v]) => toSqlValue(v)).join(", ");
      statements.push(`INSERT INTO public.${table} (${cols}) VALUES (${vals}) ON CONFLICT DO NOTHING;`);
    }
  }

  return statements;
}

export interface SqlRestoreChunk {
  index: number;
  label: string;
  sql: string;
  statementsCount: number;
  sizeKb: number;
}

export function buildSqlRestoreChunksFromBackup(
  bundle: ContingencyRelationalBundle,
  maxChunkChars = 60_000
): SqlRestoreChunk[] {
  const allStatements = collectRestoreStatements(bundle);
  const chunks: SqlRestoreChunk[] = [];

  let currentBatch: string[] = [];
  let currentSize = 0;

  const flush = () => {
    if (currentBatch.length === 0) return;
    const partNum = chunks.length + 1;
    const sql = `-- Parte ${partNum} (Restauração fracionada para o SQL Editor)\nBEGIN;\n${currentBatch.join("\n")}\nCOMMIT;`;
    chunks.push({
      index: partNum,
      label: `Parte ${partNum}`,
      sql,
      statementsCount: currentBatch.length,
      sizeKb: Math.max(1, Math.round(sql.length / 1024)),
    });
    currentBatch = [];
    currentSize = 0;
  };

  for (const stmt of allStatements) {
    if (currentBatch.length > 0 && currentSize + stmt.length + 1 > maxChunkChars) {
      flush();
    }
    currentBatch.push(stmt);
    currentSize += stmt.length + 1;
  }
  flush();

  return chunks;
}

export function buildSqlRestoreFromBackup(bundle: ContingencyRelationalBundle): string {
  const lines: string[] = [
    "-- ============================================================================",
    "-- 2. RESTAURAÇÃO DE DADOS PARA NOVO BANCO SUPABASE CONTINGENCIAL",
    "-- Execute APÓS rodar o script DDL de criação de tabelas no novo projeto.",
    "-- ============================================================================",
    "BEGIN;",
    "ALTER TABLE IF EXISTS public.estoque_semiacabados DROP CONSTRAINT IF EXISTS estoque_semiacabados_op_id_fkey;",
    "ALTER TABLE IF EXISTS public.apontamentos_producao DROP CONSTRAINT IF EXISTS apontamentos_producao_op_id_fkey;",
    "ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_name TEXT;",
    "ALTER TABLE IF EXISTS public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_nome TEXT;",
  ];

  if (Array.isArray(bundle.app_storage) && bundle.app_storage.length > 0) {
    lines.push(`-- Restaurando app_storage (${bundle.app_storage.length} registro(s))`);
    for (const r of bundle.app_storage) {
      lines.push(
        `INSERT INTO public.app_storage (key, value, updated_at) VALUES (${toSqlValue(r.key)}, ${toSqlValue(
          r.value
        )}, ${toSqlValue(r.updated_at || new Date().toISOString())}) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at;`
      );
    }
  }

  appendRelationalInserts(lines, "maquinas", bundle.maquinas);
  appendRelationalInserts(lines, "custos_setor_config", bundle.custos_setor_config);
  appendRelationalInserts(lines, "insumos", bundle.insumos);
  appendRelationalInserts(lines, "pedidos_op", bundle.pedidos_op);
  appendRelationalInserts(lines, "apontamentos_producao", bundle.apontamentos_producao);
  appendRelationalInserts(lines, "estoque_semiacabados", bundle.estoque_semiacabados);
  appendRelationalInserts(lines, "estoque_acabados", bundle.estoque_acabados);
  appendRelationalInserts(lines, "estoque_movimentacoes", bundle.estoque_movimentacoes);

  lines.push("COMMIT;");
  return lines.join("\n");
}

function sanitizeRelationalRow(
  rawRow: unknown,
  options?: { mapItemNameToNome?: boolean }
): Record<string, unknown> | null {
  if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) return null;
  const out: Record<string, unknown> = {};
  for (const [col, val] of Object.entries(rawRow as Record<string, unknown>)) {
    if (col === "tenant_id") continue;
    if (options?.mapItemNameToNome && col === "item_name") {
      if (out.item_nome === undefined) out.item_nome = val;
      continue;
    }
    out[col] = val;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export async function pushBackupBundleDirectToSupabase(params: {
  url: string;
  anonKey: string;
  email: string;
  password: string;
  bundle: ContingencyRelationalBundle;
  onProgress?: (msg: string) => void;
}): Promise<{ restoredTables: string[]; totalRows: number }> {
  const cleanUrl = params.url.trim().replace(/\/+$/, "");
  const cleanKey = params.anonKey.trim();
  const cleanEmail = params.email.trim();
  if (!cleanUrl || !cleanKey) {
    throw new Error("Informe a URL e a Publishable/Anon Key do novo Supabase.");
  }
  if (!cleanEmail || !params.password) {
    throw new Error("Informe o e-mail e a senha do usuário criado em Authentication -> Users no novo Supabase.");
  }

  params.onProgress?.("Autenticando no novo Supabase...");
  const authRes = await fetch(`${cleanUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: cleanKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: cleanEmail, password: params.password }),
  });

  if (!authRes.ok) {
    const errText = await authRes.text().catch(() => "");
    if (/invalid login credentials/i.test(errText)) {
      throw new Error(
        "E-mail ou senha não aceitos no novo Supabase. Verifique se o usuário foi criado em Authentication -> Users com 'Auto Confirm User' marcado."
      );
    }
    throw new Error(`Falha ao autenticar no novo Supabase (HTTP ${authRes.status}): ${errText.slice(0, 140)}`);
  }

  const authData = (await authRes.json()) as { access_token?: string };
  const token = authData.access_token;
  if (!token) {
    throw new Error("O novo Supabase não retornou token de sessão.");
  }

  const headers = {
    apikey: cleanKey,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  let totalRows = 0;
  const restoredTables: string[] = [];

  const sendBatches = async (
    table: string,
    conflictCol: string,
    merge: boolean,
    rawList: unknown[] | undefined
  ) => {
    if (!Array.isArray(rawList) || rawList.length === 0) return;

    const dedupMap = new Map<string, Record<string, unknown>>();
    const cleanedRows: Record<string, unknown>[] = [];
    for (const item of rawList) {
      const cleaned =
        table === "app_storage"
          ? {
              key: (item as StorageRow).key,
              value: (item as StorageRow).value,
              updated_at: (item as StorageRow).updated_at || new Date().toISOString(),
            }
          : sanitizeRelationalRow(item);
      if (!cleaned) continue;
      if (table === "app_storage") {
        dedupMap.set(String(cleaned.key), cleaned);
      } else {
        cleanedRows.push(cleaned);
      }
    }

    const finalRows = table === "app_storage" ? Array.from(dedupMap.values()) : cleanedRows;
    if (finalRows.length === 0) return;

    const BATCH_SIZE = 50;
    let mapItemNameFallback = false;

    for (let i = 0; i < finalRows.length; i += BATCH_SIZE) {
      let chunk = finalRows.slice(i, i + BATCH_SIZE);
      if (mapItemNameFallback && table === "estoque_movimentacoes") {
        chunk = chunk.map((r) => sanitizeRelationalRow(r, { mapItemNameToNome: true }) || r);
      }
      const loteAtual = Math.floor(i / BATCH_SIZE) + 1;
      const totalLotes = Math.ceil(finalRows.length / BATCH_SIZE);
      params.onProgress?.(`Enviando ${table}: lote ${loteAtual} de ${totalLotes} (${finalRows.length} registros)...`);

      const endpoint = `${cleanUrl}/rest/v1/${table}?on_conflict=${encodeURIComponent(conflictCol)}`;
      const prefer = merge ? "resolution=merge-duplicates,return=minimal" : "resolution=ignore-duplicates,return=minimal";

      let res = await fetch(endpoint, {
        method: "POST",
        headers: { ...headers, Prefer: prefer },
        body: JSON.stringify(chunk),
      });

      if (!res.ok) {
        const errTxt = await res.text().catch(() => "");
        if (table === "estoque_movimentacoes" && /item_name/i.test(errTxt) && !mapItemNameFallback) {
          mapItemNameFallback = true;
          chunk = chunk.map((r) => sanitizeRelationalRow(r, { mapItemNameToNome: true }) || r);
          res = await fetch(endpoint, {
            method: "POST",
            headers: { ...headers, Prefer: prefer },
            body: JSON.stringify(chunk),
          });
        } else if (table === "estoque_semiacabados" && /pedidos_op|foreign key/i.test(errTxt)) {
          const opIds = Array.from(
            new Set(chunk.map((r) => String(r.op_id || "").trim()).filter(Boolean))
          );
          if (opIds.length > 0) {
            await fetch(`${cleanUrl}/rest/v1/pedidos_op?on_conflict=id`, {
              method: "POST",
              headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=minimal" },
              body: JSON.stringify(
                opIds.map((id) => ({
                  id,
                  cliente: "MIGRADO CONTINGENCIA",
                  descricao_item: `OP ${id}`,
                }))
              ),
            });
            res = await fetch(endpoint, {
              method: "POST",
              headers: { ...headers, Prefer: prefer },
              body: JSON.stringify(chunk),
            });
          }
        }

        if (!res.ok) {
          const retryErr = await res.text().catch(() => errTxt);
          throw new Error(`Erro ao enviar tabela ${table} (HTTP ${res.status}): ${retryErr.slice(0, 180)}`);
        }
      }
    }

    totalRows += finalRows.length;
    restoredTables.push(`${table} (${finalRows.length})`);
  };

  await sendBatches("app_storage", "key", true, params.bundle.app_storage);
  await sendBatches("maquinas", "id", false, params.bundle.maquinas);
  await sendBatches("custos_setor_config", "setor", true, params.bundle.custos_setor_config);
  await sendBatches("insumos", "id", false, params.bundle.insumos);
  await sendBatches("pedidos_op", "id", false, params.bundle.pedidos_op);
  await sendBatches("apontamentos_producao", "id", false, params.bundle.apontamentos_producao);
  await sendBatches("estoque_semiacabados", "id", false, params.bundle.estoque_semiacabados);
  await sendBatches("estoque_acabados", "id", false, params.bundle.estoque_acabados);
  await sendBatches("estoque_movimentacoes", "id", false, params.bundle.estoque_movimentacoes);

  return { restoredTables, totalRows };
}


