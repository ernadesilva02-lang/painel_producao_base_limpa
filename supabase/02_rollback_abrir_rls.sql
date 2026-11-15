-- ==============================================================================
-- ROLLBACK DE EMERGÊNCIA (REABRIR RLS CASO ALGUM TERMINAL FIQUE BLOQUEADO)
-- Execute este script no SQL Editor do Supabase para restaurar imediatamente
-- o acesso público anterior em todas as tabelas do painel.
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
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = tbl.tablename
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, tbl.tablename);
    END LOOP;

    -- Restaura acesso aberto (anon + authenticated)
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO public USING (true) WITH CHECK (true);',
      'forpack_public_open_rollback',
      tbl.tablename
    );
  END LOOP;
END $$;

COMMIT;

-- Conferência pós-rollback: roles deve aparecer como {public}
SELECT tablename, policyname, roles, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
