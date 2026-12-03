import { TenantBranding } from "../types/saas";

/**
 * Gera o script SQL idempotente completo para evoluir o Supabase atual
 * para SaaS Multi-Tenant com Row-Level Security (RLS), auto-migração dos usuários
 * atuais para tenant_members, chaves compostas por fábrica e RPCs atômicas de WIP,
 * preservando 100% do histórico existente da empresa âncora.
 */
export function generateMultiTenantSaasSql(anchorBranding: TenantBranding): string {
  const safeSlug = (anchorBranding.slug || "forpack").replace(/'/g, "''");
  const safeFantasia = (anchorBranding.nomeFantasia || "FORPACK").replace(/'/g, "''");
  const safeRazao = (anchorBranding.razaoSocial || safeFantasia).replace(/'/g, "''");
  const safeCnpj = (anchorBranding.cnpj || "").replace(/'/g, "''");
  const safeEndereco = (anchorBranding.endereco || "").replace(/'/g, "''");
  const safeCidade = (anchorBranding.cidadeUf || "").replace(/'/g, "''");
  const safeCor = (anchorBranding.corPrimaria || "#ff6b00").replace(/'/g, "''");
  const safeEtiqueta = (anchorBranding.marcaEtiqueta || safeFantasia).replace(/'/g, "''");

  return `-- ============================================================================
-- MIGRAÇÃO SAAS MULTI-TENANT + RLS ESTRITO + RPC ATÔMICA WIP (SUPABASE)
-- Compatível com a base em produção — preserva 100% dos dados e acessos atuais.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. TABELAS PRINCIPAIS DE SAAS MULTI-EMPRESA
CREATE TABLE IF NOT EXISTS public.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  nome_fantasia TEXT NOT NULL,
  razao_social TEXT,
  cnpj TEXT,
  endereco TEXT,
  cidade_uf TEXT,
  logo_url TEXT,
  cor_primaria TEXT NOT NULL DEFAULT '#1d68f2',
  marca_etiqueta TEXT NOT NULL DEFAULT 'PLANTA',
  plano_id TEXT NOT NULL DEFAULT 'PROFISSIONAL',
  status_assinatura TEXT NOT NULL DEFAULT 'ATIVO',
  max_maquinas INTEGER NOT NULL DEFAULT 15,
  max_usuarios INTEGER NOT NULL DEFAULT 30,
  trial_ate TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.tenant_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  nome TEXT,
  role TEXT NOT NULL CHECK (role IN ('ADMIN', 'PCP', 'EXPEDICAO', 'SETOR')),
  setor_permitido TEXT,
  ativo BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, email)
);

-- Atualiza constraint de role em instalações anteriores para incluir EXPEDICAO
DO $$
DECLARE
  v_chk_name TEXT;
BEGIN
  SELECT conname INTO v_chk_name
  FROM pg_constraint
  WHERE conrelid = 'public.tenant_members'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%role%'
  LIMIT 1;
  IF v_chk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.tenant_members DROP CONSTRAINT %I', v_chk_name);
  END IF;
  ALTER TABLE public.tenant_members
    ADD CONSTRAINT tenant_members_role_check CHECK (role IN ('ADMIN', 'PCP', 'EXPEDICAO', 'SETOR'));
END $$;

CREATE TABLE IF NOT EXISTS public.tenant_subscriptions (
  tenant_id UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  gateway_provider TEXT,
  gateway_customer_id TEXT,
  gateway_subscription_id TEXT,
  valor_mensal NUMERIC(12,2) NOT NULL DEFAULT 0,
  proximo_vencimento DATE,
  ultimo_pagamento_em TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigger para vincular user_id automaticamente pelo e-mail no Supabase Auth
CREATE OR REPLACE FUNCTION public.sync_tenant_member_user_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  NEW.email := lower(trim(NEW.email));
  IF NEW.user_id IS NULL AND NEW.email IS NOT NULL THEN
    SELECT id INTO NEW.user_id
    FROM auth.users
    WHERE lower(email) = NEW.email
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_tenant_member_user_id ON public.tenant_members;
CREATE TRIGGER trg_sync_tenant_member_user_id
  BEFORE INSERT OR UPDATE ON public.tenant_members
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_tenant_member_user_id();

-- 2. INSERIR CLIENTE ÂNCORA #1 + MIGRAR TODOS OS USUÁRIOS E ACESSOS ATUAIS
INSERT INTO public.tenants (
  slug, nome_fantasia, razao_social, cnpj, endereco, cidade_uf,
  cor_primaria, marca_etiqueta, plano_id, status_assinatura, max_maquinas, max_usuarios
)
VALUES (
  '${safeSlug}',
  '${safeFantasia}',
  '${safeRazao}',
  '${safeCnpj}',
  '${safeEndereco}',
  '${safeCidade}',
  '${safeCor}',
  '${safeEtiqueta}',
  'FUNDADOR',
  'ATIVO',
  99,
  99
)
ON CONFLICT (slug) DO NOTHING;

DO $$
DECLARE
  v_anchor_id UUID;
  v_access_json TEXT;
  v_item JSONB;
  v_email TEXT;
  v_role TEXT;
BEGIN
  SELECT id INTO v_anchor_id FROM public.tenants WHERE slug = '${safeSlug}' LIMIT 1;

  -- Garante que os administradores fundadores tenham acesso imediato antes de ativar RLS
  INSERT INTO public.tenant_members (tenant_id, email, nome, role, ativo)
  VALUES
    (v_anchor_id, 'ernadesilva02@gmail.com', 'Administrador Fundador', 'ADMIN', TRUE),
    (v_anchor_id, 'ernades_s@hotmail.com', 'Administrador Fundador', 'ADMIN', TRUE)
  ON CONFLICT (tenant_id, email) DO UPDATE
    SET role = 'ADMIN', ativo = TRUE, updated_at = NOW();

  -- Migra todos os usuários já cadastrados em config:acessos_usuarios (app_storage)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'app_storage') THEN
    SELECT value INTO v_access_json
    FROM public.app_storage
    WHERE key = 'config:acessos_usuarios'
    LIMIT 1;

    IF v_access_json IS NOT NULL AND v_access_json LIKE '[%' THEN
      FOR v_item IN SELECT * FROM jsonb_array_elements(v_access_json::jsonb)
      LOOP
        v_email := lower(trim(coalesce(v_item->>'email', '')));
        v_role := upper(trim(coalesce(v_item->>'role', 'SETOR')));
        IF v_role NOT IN ('ADMIN', 'PCP', 'EXPEDICAO', 'SETOR') THEN
          v_role := 'SETOR';
        END IF;

        IF v_email <> '' THEN
          INSERT INTO public.tenant_members (tenant_id, email, nome, role, setor_permitido, ativo)
          VALUES (
            v_anchor_id,
            v_email,
            NULLIF(trim(coalesce(v_item->>'name', '')), ''),
            v_role,
            NULLIF(trim(coalesce(v_item->>'setor', '')), ''),
            coalesce((v_item->>'ativo')::boolean, TRUE)
          )
          ON CONFLICT (tenant_id, email) DO NOTHING;
        END IF;
      END LOOP;
    END IF;
  END IF;

  -- Garante vínculo para usuários em auth.users que ainda não pertencem a nenhuma fábrica
  INSERT INTO public.tenant_members (tenant_id, user_id, email, nome, role, setor_permitido, ativo)
  SELECT
    v_anchor_id,
    u.id,
    lower(u.email),
    coalesce(u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)),
    CASE
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'pcp%' THEN 'PCP'
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'exped%' THEN 'EXPEDICAO'
      ELSE 'SETOR'
    END,
    CASE
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'extrus%' THEN 'EXTRUSÃO'
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'lamin%' THEN 'LAMINAÇÃO'
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'impres%' THEN 'IMPRESSÃO'
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'rebob%' THEN 'REBOBINADEIRA'
      WHEN lower(split_part(u.email, '@', 1)) LIKE 'corte%' THEN 'CORTE'
      ELSE NULL
    END,
    TRUE
  FROM auth.users u
  WHERE u.email IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.tenant_members existing_tm
      WHERE existing_tm.user_id = u.id
         OR lower(existing_tm.email) = lower(u.email)
    )
  ON CONFLICT (tenant_id, email) DO UPDATE
    SET user_id = COALESCE(public.tenant_members.user_id, EXCLUDED.user_id);

  -- Remove vínculos cruzados acidentais de contas locais (@empresa.local) em outras empresas
  DELETE FROM public.tenant_members tm
  USING public.tenants t
  WHERE tm.tenant_id = t.id
    AND lower(tm.email) NOT IN ('ernadesilva02@gmail.com', 'ernades_s@hotmail.com')
    AND tm.email LIKE '%@%.local'
    AND lower(split_part(tm.email, '@', 2)) <> lower(t.slug || '.local')
    AND EXISTS (
      SELECT 1 FROM public.tenants t_own
      WHERE lower(t_own.slug || '.local') = lower(split_part(tm.email, '@', 2))
    );

  -- Vincula user_id para membros existentes
  UPDATE public.tenant_members tm
  SET user_id = u.id
  FROM auth.users u
  WHERE tm.user_id IS NULL
    AND lower(tm.email) = lower(u.email);
END $$;

-- 3. FUNÇÕES DE ISOLAMENTO MULTI-TENANT VIA JWT AUTH
CREATE OR REPLACE FUNCTION public.current_tenant_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT tm.tenant_id
  FROM public.tenant_members tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.ativo = TRUE
    AND t.status_assinatura IN ('ATIVO', 'TRIAL')
    AND (
      tm.user_id = auth.uid()
      OR lower(tm.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    );
$$;

CREATE OR REPLACE FUNCTION public.default_current_tenant_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_tenant_ids() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_admin(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_members tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.ativo = TRUE
      AND tm.role = 'ADMIN'
      AND (
        tm.user_id = auth.uid()
        OR lower(tm.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      )
  );
$$;

-- 4. ADICIONAR tenant_id E CHAVES COMPOSTAS NAS TABELAS OPERACIONAIS EXISTENTES
DO $$
DECLARE
  v_anchor_id UUID;
  v_pk_name TEXT;
  v_has_fk BOOLEAN;
BEGIN
  SELECT id INTO v_anchor_id FROM public.tenants WHERE slug = '${safeSlug}' LIMIT 1;

  -- app_storage (PK composta: tenant_id, key)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'app_storage') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'app_storage' AND column_name = 'tenant_id') THEN
      ALTER TABLE public.app_storage ADD COLUMN tenant_id UUID REFERENCES public.tenants(id);
    END IF;
    UPDATE public.app_storage SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.app_storage ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.app_storage ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();

    ALTER TABLE public.app_storage DROP CONSTRAINT IF EXISTS app_storage_pkey;
    ALTER TABLE public.app_storage ADD PRIMARY KEY (tenant_id, key);
    CREATE INDEX IF NOT EXISTS idx_app_storage_tenant_key ON public.app_storage (tenant_id, key);
  END IF;

  -- maquinas (tenta PK composta tenant_id, id se não houver FK externa bloqueando)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'maquinas') THEN
    ALTER TABLE public.maquinas ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.maquinas SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.maquinas ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.maquinas ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();

    SELECT EXISTS (
      SELECT 1 FROM pg_constraint WHERE confrelid = 'public.maquinas'::regclass
    ) INTO v_has_fk;

    IF NOT v_has_fk THEN
      SELECT conname INTO v_pk_name
      FROM pg_constraint
      WHERE conrelid = 'public.maquinas'::regclass AND contype = 'p'
      LIMIT 1;
      IF v_pk_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.maquinas DROP CONSTRAINT %I', v_pk_name);
      END IF;
      ALTER TABLE public.maquinas ADD PRIMARY KEY (tenant_id, id);
    END IF;
    CREATE INDEX IF NOT EXISTS idx_maquinas_tenant ON public.maquinas (tenant_id, setor);
  END IF;

  -- insumos
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'insumos') THEN
    ALTER TABLE public.insumos ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.insumos SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.insumos ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.insumos ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
    CREATE INDEX IF NOT EXISTS idx_insumos_tenant ON public.insumos (tenant_id, categoria);
  END IF;

  -- custos_setor_config (PK composta: tenant_id, setor)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'custos_setor_config') THEN
    ALTER TABLE public.custos_setor_config ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.custos_setor_config SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.custos_setor_config ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.custos_setor_config ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();

    SELECT conname INTO v_pk_name
    FROM pg_constraint
    WHERE conrelid = 'public.custos_setor_config'::regclass AND contype = 'p'
    LIMIT 1;
    IF v_pk_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.custos_setor_config DROP CONSTRAINT %I', v_pk_name);
    END IF;
    ALTER TABLE public.custos_setor_config ADD PRIMARY KEY (tenant_id, setor);
  END IF;

  -- pedidos_op
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'pedidos_op') THEN
    ALTER TABLE public.pedidos_op ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.pedidos_op SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.pedidos_op ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.pedidos_op ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
    CREATE INDEX IF NOT EXISTS idx_pedidos_op_tenant ON public.pedidos_op (tenant_id, status_producao);
  END IF;

  -- apontamentos_producao
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'apontamentos_producao') THEN
    ALTER TABLE public.apontamentos_producao ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.apontamentos_producao SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.apontamentos_producao ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.apontamentos_producao ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
    CREATE INDEX IF NOT EXISTS idx_apontamentos_tenant_op ON public.apontamentos_producao (tenant_id, op_id);
  END IF;

  -- cadastros_apoio
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'cadastros_apoio') THEN
    ALTER TABLE public.cadastros_apoio ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.cadastros_apoio SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.cadastros_apoio ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.cadastros_apoio ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
  END IF;

  -- estoque_semiacabados (WIP)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'estoque_semiacabados') THEN
    ALTER TABLE public.estoque_semiacabados ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.estoque_semiacabados SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.estoque_semiacabados ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.estoque_semiacabados ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
    CREATE INDEX IF NOT EXISTS idx_wip_tenant_status ON public.estoque_semiacabados (tenant_id, status, op_id);
  END IF;

  -- estoque_movimentacoes (inclui colunas de expedição de produto acabado com NF-e)
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'estoque_movimentacoes') THEN
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES public.tenants(id);
    UPDATE public.estoque_movimentacoes SET tenant_id = v_anchor_id WHERE tenant_id IS NULL;
    ALTER TABLE public.estoque_movimentacoes ALTER COLUMN tenant_id SET NOT NULL;
    ALTER TABLE public.estoque_movimentacoes ALTER COLUMN tenant_id SET DEFAULT public.default_current_tenant_id();
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS item_nome TEXT;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS cliente_destino TEXT;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS numero_nf TEXT;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS transportadora TEXT;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS volumes_movimentados INTEGER;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS unidades_movimentadas INTEGER;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS responsavel TEXT;
    ALTER TABLE public.estoque_movimentacoes ADD COLUMN IF NOT EXISTS lote_acabado_id UUID;
    CREATE INDEX IF NOT EXISTS idx_mov_tenant_date ON public.estoque_movimentacoes (tenant_id, created_at DESC);
  END IF;
END $$;

-- 4B. TABELA MULTI-TENANT DE ESTOQUE DE PRODUTOS ACABADOS & EXPEDIÇÃO
CREATE TABLE IF NOT EXISTS public.estoque_acabados (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE DEFAULT public.default_current_tenant_id(),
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
  origem TEXT NOT NULL DEFAULT 'MANUAL',
  setor_origem TEXT,
  numero_laudo TEXT,
  status_qualidade TEXT NOT NULL DEFAULT 'PENDENTE',
  peso_inicial_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  peso_disponivel_kg NUMERIC(12,2) NOT NULL DEFAULT 0,
  volumes_iniciais INTEGER NOT NULL DEFAULT 1,
  volumes_disponiveis INTEGER NOT NULL DEFAULT 1,
  unidades_iniciais INTEGER,
  unidades_disponiveis INTEGER,
  localizacao TEXT,
  status TEXT NOT NULL DEFAULT 'DISPONIVEL',
  reservado_para_cliente TEXT,
  data_entrada DATE NOT NULL DEFAULT CURRENT_DATE,
  observacoes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acabados_tenant_status ON public.estoque_acabados (tenant_id, status, op_id);
CREATE INDEX IF NOT EXISTS idx_acabados_tenant_lote ON public.estoque_acabados (tenant_id, codigo_lote);

-- 5. ATIVAR ROW-LEVEL SECURITY (RLS) ESTRITO POR FÁBRICA
-- Remove políticas legadas permissivas (USING true) para impedir vazamento entre fábricas ou para anônimos
DO $$
DECLARE
  v_pol RECORD;
BEGIN
  FOR v_pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'app_storage', 'maquinas', 'insumos', 'custos_setor_config',
        'pedidos_op', 'apontamentos_producao', 'estoque_semiacabados',
        'estoque_movimentacoes', 'estoque_acabados', 'cadastros_apoio'
      )
      AND policyname NOT LIKE 'rls_%'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', v_pol.policyname, v_pol.schemaname, v_pol.tablename);
  END LOOP;
END $$;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_storage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquinas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.insumos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custos_setor_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos_op ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estoque_semiacabados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estoque_movimentacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.estoque_acabados ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_tenant_read ON public.tenants;
CREATE POLICY rls_tenant_read ON public.tenants
  FOR SELECT TO authenticated
  USING (
    id IN (
      SELECT tm.tenant_id
      FROM public.tenant_members tm
      WHERE tm.ativo = TRUE
        AND (
          tm.user_id = auth.uid()
          OR lower(tm.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        )
    )
  );

DROP POLICY IF EXISTS rls_tenant_admin_update ON public.tenants;
CREATE POLICY rls_tenant_admin_update ON public.tenants
  FOR UPDATE TO authenticated
  USING (public.is_tenant_admin(id))
  WITH CHECK (public.is_tenant_admin(id));

DROP POLICY IF EXISTS rls_members_read ON public.tenant_members;
CREATE POLICY rls_members_read ON public.tenant_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    OR public.is_tenant_admin(tenant_id)
  );

DROP POLICY IF EXISTS rls_members_admin_write ON public.tenant_members;
CREATE POLICY rls_members_admin_write ON public.tenant_members
  FOR ALL TO authenticated
  USING (public.is_tenant_admin(tenant_id))
  WITH CHECK (public.is_tenant_admin(tenant_id));

DROP POLICY IF EXISTS rls_subs_admin_read ON public.tenant_subscriptions;
CREATE POLICY rls_subs_admin_read ON public.tenant_subscriptions
  FOR SELECT TO authenticated
  USING (public.is_tenant_admin(tenant_id));

DROP POLICY IF EXISTS rls_app_storage_tenant ON public.app_storage;
CREATE POLICY rls_app_storage_tenant ON public.app_storage
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_maquinas_tenant ON public.maquinas;
CREATE POLICY rls_maquinas_tenant ON public.maquinas
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_insumos_tenant ON public.insumos;
CREATE POLICY rls_insumos_tenant ON public.insumos
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_custos_tenant ON public.custos_setor_config;
CREATE POLICY rls_custos_tenant ON public.custos_setor_config
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_pedidos_op_tenant ON public.pedidos_op;
CREATE POLICY rls_pedidos_op_tenant ON public.pedidos_op
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'apontamentos_producao') THEN
    ALTER TABLE public.apontamentos_producao ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS rls_apontamentos_tenant ON public.apontamentos_producao;
    CREATE POLICY rls_apontamentos_tenant ON public.apontamentos_producao
      FOR ALL TO authenticated
      USING (tenant_id IN (SELECT public.current_tenant_ids()))
      WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'cadastros_apoio') THEN
    ALTER TABLE public.cadastros_apoio ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS rls_cadastros_apoio_tenant ON public.cadastros_apoio;
    CREATE POLICY rls_cadastros_apoio_tenant ON public.cadastros_apoio
      FOR ALL TO authenticated
      USING (tenant_id IN (SELECT public.current_tenant_ids()))
      WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));
  END IF;
END $$;

DROP POLICY IF EXISTS rls_wip_tenant ON public.estoque_semiacabados;
CREATE POLICY rls_wip_tenant ON public.estoque_semiacabados
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_mov_tenant ON public.estoque_movimentacoes;
CREATE POLICY rls_mov_tenant ON public.estoque_movimentacoes
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

DROP POLICY IF EXISTS rls_acabados_tenant ON public.estoque_acabados;
CREATE POLICY rls_acabados_tenant ON public.estoque_acabados
  FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.current_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.current_tenant_ids()));

-- 6. RPC PARA PROVISIONAR NOVA FÁBRICA CLIENTE COM SEGURANÇA (FUNDADOR)
CREATE OR REPLACE FUNCTION public.provision_saas_tenant(
  p_slug TEXT,
  p_nome_fantasia TEXT,
  p_razao_social TEXT DEFAULT NULL,
  p_cnpj TEXT DEFAULT NULL,
  p_cidade_uf TEXT DEFAULT NULL,
  p_plano_id TEXT DEFAULT 'PROFISSIONAL',
  p_status_assinatura TEXT DEFAULT 'TRIAL',
  p_valor_mensal NUMERIC DEFAULT 1590,
  p_max_maquinas INTEGER DEFAULT 15,
  p_max_usuarios INTEGER DEFAULT 30,
  p_admin_email TEXT DEFAULT NULL,
  p_cor_primaria TEXT DEFAULT '#1d68f2'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_email TEXT;
  v_tenant_id UUID;
  v_clean_slug TEXT;
BEGIN
  v_caller_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  IF v_caller_email NOT IN ('ernadesilva02@gmail.com', 'ernades_s@hotmail.com') THEN
    RAISE EXCEPTION 'Apenas o administrador fundador da plataforma pode provisionar novas empresas.';
  END IF;

  v_clean_slug := regexp_replace(lower(trim(p_slug)), '[^a-z0-9-]+', '-', 'g');
  IF v_clean_slug = '' THEN
    v_clean_slug := 'planta-' || substr(gen_random_uuid()::text, 1, 6);
  END IF;

  INSERT INTO public.tenants (
    slug, nome_fantasia, razao_social, cnpj, cidade_uf,
    cor_primaria, marca_etiqueta, plano_id, status_assinatura,
    max_maquinas, max_usuarios,
    trial_ate
  )
  VALUES (
    v_clean_slug,
    trim(p_nome_fantasia),
    coalesce(NULLIF(trim(p_razao_social), ''), upper(trim(p_nome_fantasia))),
    NULLIF(trim(p_cnpj), ''),
    NULLIF(trim(p_cidade_uf), ''),
    coalesce(NULLIF(trim(p_cor_primaria), ''), '#1d68f2'),
    upper(trim(p_nome_fantasia)),
    coalesce(NULLIF(trim(p_plano_id), ''), 'PROFISSIONAL'),
    coalesce(NULLIF(trim(p_status_assinatura), ''), 'TRIAL'),
    coalesce(p_max_maquinas, 15),
    coalesce(p_max_usuarios, 30),
    CASE WHEN upper(coalesce(p_status_assinatura, 'TRIAL')) = 'TRIAL' THEN NOW() + INTERVAL '14 days' ELSE NULL END
  )
  ON CONFLICT (slug) DO UPDATE
    SET nome_fantasia = EXCLUDED.nome_fantasia,
        plano_id = EXCLUDED.plano_id,
        status_assinatura = EXCLUDED.status_assinatura,
        updated_at = NOW()
  RETURNING id INTO v_tenant_id;

  INSERT INTO public.tenant_subscriptions (tenant_id, valor_mensal, proximo_vencimento)
  VALUES (v_tenant_id, coalesce(p_valor_mensal, 0), (NOW() + INTERVAL '30 days')::date)
  ON CONFLICT (tenant_id) DO UPDATE
    SET valor_mensal = EXCLUDED.valor_mensal,
        updated_at = NOW();

  -- Vincula fundador + e-mail do administrador da fábrica cliente
  INSERT INTO public.tenant_members (tenant_id, email, nome, role, ativo)
  VALUES (v_tenant_id, v_caller_email, 'Fundador SaaS', 'ADMIN', TRUE)
  ON CONFLICT (tenant_id, email) DO NOTHING;

  IF p_admin_email IS NOT NULL AND trim(p_admin_email) <> '' THEN
    INSERT INTO public.tenant_members (tenant_id, email, nome, role, ativo)
    VALUES (v_tenant_id, lower(trim(p_admin_email)), 'Administrador da Fábrica', 'ADMIN', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE
      SET role = 'ADMIN', ativo = TRUE, updated_at = NOW();
  END IF;

  RETURN v_tenant_id;
END;
$$;

-- 7. RPC ATÔMICA PARA BAIXA DE BOBINA WIP (EVITA CONDIÇÃO DE CORRIDA ENTRE BALANÇAS)
CREATE OR REPLACE FUNCTION public.consumir_bobina_wip_atomico(
  p_bobina_id UUID,
  p_peso_consumido NUMERIC,
  p_baixa_total BOOLEAN,
  p_op_id TEXT DEFAULT NULL,
  p_setor TEXT DEFAULT NULL,
  p_maquina_nome TEXT DEFAULT NULL,
  p_operador TEXT DEFAULT NULL
)
RETURNS public.estoque_semiacabados
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bobina public.estoque_semiacabados;
  v_gasto NUMERIC;
  v_novo_saldo NUMERIC;
  v_finalizar BOOLEAN;
BEGIN
  SELECT * INTO v_bobina
  FROM public.estoque_semiacabados
  WHERE id = p_bobina_id
    AND tenant_id IN (SELECT public.current_tenant_ids())
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bobina WIP não encontrada ou sem permissão para esta fábrica.';
  END IF;

  v_gasto := LEAST(COALESCE(v_bobina.peso_liquido_kg, 0), GREATEST(0, COALESCE(p_peso_consumido, 0)));
  v_novo_saldo := GREATEST(0, COALESCE(v_bobina.peso_liquido_kg, 0) - v_gasto);
  v_finalizar := p_baixa_total OR v_novo_saldo <= 0.1;

  UPDATE public.estoque_semiacabados
  SET
    peso_liquido_kg = CASE WHEN v_finalizar THEN 0 ELSE ROUND(v_novo_saldo, 2) END,
    status = CASE WHEN v_finalizar THEN 'CONSUMIDA' ELSE 'DISPONIVEL' END,
    updated_at = NOW()
  WHERE id = p_bobina_id
  RETURNING * INTO v_bobina;

  INSERT INTO public.estoque_movimentacoes (
    tenant_id, tipo_movimento, tipo_item, op_id, setor,
    quantidade, documento_referencia, observacao
  ) VALUES (
    v_bobina.tenant_id,
    'CONSUMO_PRODUCAO',
    'SEMIACABADO',
    COALESCE(p_op_id, v_bobina.op_id),
    COALESCE(p_setor, v_bobina.setor_destino),
    v_gasto,
    v_bobina.numero_bobina,
    format('Consumo atômico (%.1f kg) na máquina %s (Op: %s)', v_gasto, COALESCE(p_maquina_nome, '-'), COALESCE(p_operador, '-'))
  );

  RETURN v_bobina;
END;
$$;
`;
}
