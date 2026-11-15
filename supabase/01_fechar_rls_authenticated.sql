-- ==============================================================================
-- PASSO 1 (FECHAMENTO DE SEGURANÇA - RLS PARA USUÁRIOS AUTENTICADOS)
-- ATENÇÃO: Rode este script SOMENTE APÓS:
--   1. Publicar a versão do painel com a tela de Login na Vercel;
--   2. Criar os usuários da fábrica em Supabase -> Authentication -> Users;
--   3. Confirmar que o login funciona normalmente no sistema.
--
-- Este script remove políticas abertas (anon/public) de todas as tabelas do
-- schema public e libera acesso exclusivamente para usuários logados
-- (role "authenticated").
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  tbl RECORD;
  pol RECORD;
BEGIN
  FOR tbl IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'app_storage',
        'apontamentos_producao',
        'cadastros_apoio',
        'custos_setor_config',
        'estoque_movimentacoes',
        'estoque_semiacabados',
        'insumos',
        'maquinas',
        'pedidos_op'
      )
  LOOP
    -- Garante que RLS está ativado na tabela
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);

    -- Remove políticas antigas (abertas ou duplicadas)
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl.tablename);
    END LOOP;

    -- Cria política permitindo leitura, inclusão, edição e exclusão APENAS para usuários logados
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
      'forpack_authenticated_only',
      tbl.tablename
    );
  END LOOP;
END $$;

COMMIT;

-- Conferência pós-execução: todas devem aparecer com roles = {authenticated}
SELECT tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
