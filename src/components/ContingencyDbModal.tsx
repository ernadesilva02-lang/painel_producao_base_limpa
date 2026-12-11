import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  buildSqlRestoreChunksFromBackup,
  buildSqlRestoreFromBackup,
  clearDeltaCache,
  enterContingencyOfflineMode,
  exitContingencyOfflineMode,
  exportCurrentContingencyBundle,
  filterBackupBundleByTenant,
  getActiveSupabaseKey,
  getActiveSupabaseUrl,
  getDbConnectionOverride,
  importBackupBundleForContingency,
  isContingencyOfflineMode,
  isMultiTenantBackupBundle,
  isQuotaOrSuspendedError,
  parseBackupBundleJson,
  pushBackupBundleDirectToSupabase,
  readDeltaCachedRows,
  readRelationalSnapshot,
  setDbConnectionOverride,
  SQL_EMERGENCY_EXPORT_QUERY,
  SQL_GRANT_AUTHENTICATED_FIX,
  SQL_MULTI_TENANT_EXPORT_QUERY,
  SQL_MULTI_TENANT_RESET_AND_DDL,
  SQL_NEW_SUPABASE_BOOTSTRAP_DDL,
  SqlRestoreChunk,
} from "../services/dbConfigService";
import {
  AuthSession,
  createContingencySession,
} from "../services/authService";
import {
  getActiveStorageScope,
  invalidateApiMemoryCache,
} from "../services/supabaseApi";

type ContingencyTab = "troca_banco" | "backup_sql" | "offline_local";

export function ContingencyDbModal({
  isOpen,
  onClose,
  onContingencyEnter,
  onConnectionChanged,
  currentUserEmail,
}: {
  isOpen: boolean;
  onClose: () => void;
  onContingencyEnter?: (session: AuthSession) => void;
  onConnectionChanged?: () => void;
  currentUserEmail?: string;
}) {
  const [tab, setTab] = useState<ContingencyTab>("troca_banco");
  const [backupUrl, setBackupUrl] = useState("");
  const [backupKey, setBackupKey] = useState("");
  const [backupLabel, setBackupLabel] = useState("Supabase Backup Contingencial");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [multiTenantMode, setMultiTenantMode] = useState(true);
  const [jsonInput, setJsonInput] = useState("");
  const [selectedTenantFilter, setSelectedTenantFilter] = useState("");
  const [sqlFeedback, setSqlFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [sqlChunks, setSqlChunks] = useState<SqlRestoreChunk[]>([]);
  const [copiedChunks, setCopiedChunks] = useState<Record<number, boolean>>({});
  const [directEmail, setDirectEmail] = useState(currentUserEmail || "ernadesilva02@gmail.com");
  const [directPassword, setDirectPassword] = useState("");
  const [directPushing, setDirectPushing] = useState(false);
  const [directProgress, setDirectProgress] = useState("");

  const [offlineEmail, setOfflineEmail] = useState(currentUserEmail || "ernadesilva02@gmail.com");
  const [cacheStats, setCacheStats] = useState<{
    storageCount: number;
    insumosCount: number;
    wipCount: number;
    acabadosCount: number;
    savedAt?: string;
  }>({ storageCount: 0, insumosCount: 0, wipCount: 0, acabadosCount: 0 });

  const activeOverride = getDbConnectionOverride();
  const offlineActive = isContingencyOfflineMode();

  const parsedBundleInfo = useMemo(() => {
    if (!jsonInput.trim()) return null;
    try {
      const bundle = parseBackupBundleJson(jsonInput);
      const rawTenants = Array.isArray(bundle.tenants) ? bundle.tenants : [];
      const tenantsList = rawTenants
        .map((t) => {
          const obj = t as Record<string, unknown>;
          const id = String(obj?.id ?? "").trim();
          const label = String(obj?.nome_fantasia || obj?.razao_social || obj?.slug || id).trim();
          return id ? { id, label } : null;
        })
        .filter((item): item is { id: string; label: string } => Boolean(item));
      return {
        isMultiTenant: isMultiTenantBackupBundle(bundle),
        tenantsCount: tenantsList.length,
        tenantsList,
        membersCount: Array.isArray(bundle.tenant_members) ? bundle.tenant_members.length : 0,
        storageCount: Array.isArray(bundle.app_storage) ? bundle.app_storage.length : 0,
      };
    } catch {
      return null;
    }
  }, [jsonInput]);

  const activeExportSql = multiTenantMode
    ? SQL_MULTI_TENANT_EXPORT_QUERY
    : SQL_EMERGENCY_EXPORT_QUERY;
  const activeDdlSql = multiTenantMode
    ? SQL_MULTI_TENANT_RESET_AND_DDL
    : SQL_NEW_SUPABASE_BOOTSTRAP_DDL;

  const refreshStats = async () => {
    const scope = getActiveStorageScope();
    const rows = await readDeltaCachedRows(scope);
    const snap = readRelationalSnapshot();
    setCacheStats({
      storageCount: rows.length,
      insumosCount: Array.isArray(snap.insumos) ? snap.insumos.length : 0,
      wipCount: Array.isArray(snap.estoque_semiacabados) ? snap.estoque_semiacabados.length : 0,
      acabadosCount: Array.isArray(snap.estoque_acabados) ? snap.estoque_acabados.length : 0,
      savedAt: snap.exportedAt,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    const ov = getDbConnectionOverride();
    setBackupUrl(ov?.url || "");
    setBackupKey(ov?.key || "");
    setBackupLabel(ov?.label || "Supabase Backup Contingencial");
    if (currentUserEmail) {
      setOfflineEmail(currentUserEmail);
      setDirectEmail(currentUserEmail);
    }
    setTestResult(null);
    setSqlFeedback(null);
    setDirectProgress("");
    void refreshStats();
  }, [isOpen, currentUserEmail]);

  if (!isOpen) return null;

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2200);
  };

  const downloadTextFile = (filename: string, content: string, mime = "text/plain;charset=utf-8") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleTestBackupConnection = async () => {
    const cleanUrl = backupUrl.trim().replace(/\/+$/, "");
    const cleanKey = backupKey.trim();
    if (!cleanUrl || !cleanKey) {
      setTestResult({ ok: false, text: "Informe a URL e a Publishable/Anon Key do projeto de backup." });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const authRes = await fetch(`${cleanUrl}/auth/v1/settings`, {
        headers: { apikey: cleanKey },
        cache: "no-store",
      });
      if (!authRes.ok) {
        const txt = await authRes.text().catch(() => "");
        if (isQuotaOrSuspendedError(authRes.status, txt)) {
          setTestResult({
            ok: false,
            text: "Este projeto também está com cota excedida ou suspenso.",
          });
          return;
        }
        setTestResult({
          ok: false,
          text: `Servidor respondeu HTTP ${authRes.status}. Verifique URL e Publishable Key.`,
        });
        return;
      }

      const restRes = await fetch(`${cleanUrl}/rest/v1/app_storage?select=key&limit=1`, {
        headers: { apikey: cleanKey, Authorization: `Bearer ${cleanKey}` },
        cache: "no-store",
      });

      if (restRes.status === 404) {
        setTestResult({
          ok: true,
          text: "Projeto acessível! Atenção: a tabela 'app_storage' ainda não foi criada — execute o Script DDL (aba 2) antes de usar.",
        });
      } else {
        setTestResult({
          ok: true,
          text: "Conexão validada com sucesso! Banco de backup pronto para receber acessos.",
        });
      }
    } catch {
      setTestResult({
        ok: false,
        text: "Não foi possível conectar nesta URL. Verifique o endereço https://...supabase.co.",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveBackupConnection = async () => {
    const cleanUrl = backupUrl.trim().replace(/\/+$/, "");
    const cleanKey = backupKey.trim();
    if (!cleanUrl || !cleanKey) {
      setTestResult({ ok: false, text: "Preencha a URL e a Publishable/Anon Key antes de salvar." });
      return;
    }
    exitContingencyOfflineMode();
    await clearDeltaCache();
    setDbConnectionOverride({ url: cleanUrl, key: cleanKey, label: backupLabel });
    invalidateApiMemoryCache();
    await refreshStats();
    setTestResult({
      ok: true,
      text: "Banco contingencial ativado e cache local limpo! Faça login com o usuário criado no novo Supabase.",
    });
    onConnectionChanged?.();
  };

  const handleResetDefaultConnection = async () => {
    exitContingencyOfflineMode();
    await clearDeltaCache();
    setDbConnectionOverride(null);
    invalidateApiMemoryCache();
    await refreshStats();
    setBackupUrl("");
    setBackupKey("");
    setTestResult({
      ok: true,
      text: "Conexão restaurada para o banco padrão principal e cache local limpo.",
    });
    onConnectionChanged?.();
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setJsonInput(reader.result);
        setSqlFeedback({ ok: true, text: `Arquivo "${file.name}" carregado. Escolha gerar SQL ou importar para o cache local.` });
      }
    };
    reader.readAsText(file);
  };

  const getPreparedBackupBundle = () => {
    const raw = parseBackupBundleJson(jsonInput);
    return selectedTenantFilter ? filterBackupBundleByTenant(raw, selectedTenantFilter) : raw;
  };

  const handleGenerateRestoreChunks = () => {
    setSqlFeedback(null);
    try {
      const bundle = getPreparedBackupBundle();
      const isMt = isMultiTenantBackupBundle(bundle);
      const chunks = buildSqlRestoreChunksFromBackup(bundle, 55_000);
      setSqlChunks(chunks);
      setCopiedChunks({});
      const selectedTenantName = parsedBundleInfo?.tenantsList.find((t) => t.id === selectedTenantFilter)?.label;
      setSqlFeedback({
        ok: true,
        text: isMt
          ? `Backup Multi-Empresa preservado${selectedTenantName ? ` (somente ${selectedTenantName})` : ""}! Dividido em ${chunks.length} parte(s) pequena(s) (até ~55 KB cada). Copie e execute na ordem no SQL Editor do novo banco.`
          : `Dividido em ${chunks.length} parte(s) pequena(s) (até ~55 KB cada) para não dar erro de tamanho no SQL Editor! Copie e execute na ordem abaixo.`,
      });
    } catch (err) {
      setSqlFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Não foi possível interpretar o JSON informado.",
      });
    }
  };

  const handleGenerateRestoreSql = () => {
    setSqlFeedback(null);
    try {
      const bundle = getPreparedBackupBundle();
      const sql = buildSqlRestoreFromBackup(bundle);
      const stamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(`restauracao_forpack_${stamp}.sql`, sql);
      setSqlFeedback({
        ok: true,
        text: `Arquivo .SQL completo baixado (${bundle.app_storage?.length || 0} registros). Se o SQL Editor informar que o arquivo é grande demais, use o botão "Dividir em Partes Pequenas (para SQL Editor)".`,
      });
    } catch (err) {
      setSqlFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Não foi possível interpretar o JSON informado.",
      });
    }
  };

  const handleDirectPushToNewSupabase = async () => {
    setSqlFeedback(null);
    setDirectProgress("");
    setDirectPushing(true);
    try {
      const bundle = parseBackupBundleJson(jsonInput);
      const result = await pushBackupBundleDirectToSupabase({
        url: backupUrl,
        anonKey: backupKey,
        email: directEmail,
        password: directPassword,
        bundle,
        onProgress: (msg) => setDirectProgress(msg),
      });
      exitContingencyOfflineMode();
      setDbConnectionOverride({
        url: backupUrl.trim().replace(/\/+$/, ""),
        key: backupKey.trim(),
        label: backupLabel || "Supabase Contingência",
      });
      invalidateApiMemoryCache();
      onConnectionChanged?.();
      setDirectProgress("");
      setSqlFeedback({
        ok: true,
        text: `Restauração automática concluída! ${result.totalRows} registros enviados (${result.restoredTables.join(", ")}). Este terminal já foi conectado ao novo banco — feche este painel e entre com seu e-mail e senha.`,
      });
    } catch (err) {
      setDirectProgress("");
      setSqlFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "Falha no envio direto para o novo banco.",
      });
    } finally {
      setDirectPushing(false);
    }
  };

  const handleImportToLocalCache = async () => {
    setSqlFeedback(null);
    try {
      await clearDeltaCache();
      const prepared = getPreparedBackupBundle();
      const stats = await importBackupBundleForContingency(
        JSON.stringify(prepared),
        getActiveStorageScope()
      );
      invalidateApiMemoryCache();
      await refreshStats();
      setSqlFeedback({
        ok: true,
        text: `Cache limpo e atualizado: ${stats.storageCount} registro(s) principais, ${stats.insumosCount} insumo(s), ${stats.wipCount} bobina(s) WIP e ${stats.acabadosCount} lote(s) acabado(s).`,
      });
    } catch (err) {
      setSqlFeedback({
        ok: false,
        text: err instanceof Error ? err.message : "JSON inválido para importação local.",
      });
    }
  };

  const handleClearLocalCache = async () => {
    setSqlFeedback(null);
    await clearDeltaCache();
    invalidateApiMemoryCache();
    await refreshStats();
    setSqlFeedback({
      ok: true,
      text: "Cache local deste navegador limpo! Na próxima carga, o sistema buscará os dados corretos direto do servidor.",
    });
  };

  const handleActivateOfflineMode = () => {
    enterContingencyOfflineMode({
      email: offlineEmail,
      name: "Operação em Contingência Local",
      sourceNote: `${cacheStats.storageCount} registros em cache`,
    });
    const session = createContingencySession();
    onContingencyEnter?.(session);
    onClose();
  };

  const handleExportCurrentLocalBackup = async () => {
    const bundle = await exportCurrentContingencyBundle(getActiveStorageScope());
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    downloadTextFile(
      `backup_contingencia_forpack_${stamp}.json`,
      JSON.stringify(bundle, null, 2),
      "application/json;charset=utf-8"
    );
    setSqlFeedback({
      ok: true,
      text: `Backup JSON baixado (${bundle.app_storage?.length || 0} registros preservados).`,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
      onMouseDown={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
              <Database size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900">
                  Contingência &amp; Migração Emergencial de Banco
                </h2>
                {offlineActive ? (
                  <span className="px-2.5 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-900 rounded border border-amber-300">
                    MODO OFFLINE ATIVO
                  </span>
                ) : activeOverride ? (
                  <span className="px-2.5 py-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-900 rounded border border-emerald-300">
                    BANCO CONTINGENCIAL ATIVO
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 text-[11px] font-bold bg-slate-200 text-slate-700 rounded">
                    BANCO PRINCIPAL
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                Host atual: <span className="font-mono font-semibold">{getActiveSupabaseUrl()}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Alerta explicativo de economia + continuidade */}
        <div className="px-6 py-3 bg-emerald-50 border-b border-emerald-200 text-emerald-950 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-emerald-700 shrink-0" />
            <span>
              <strong>Redução de Banda Ativa (~95%):</strong> este terminal já grava cache local incremental e busca apenas alterações.
            </span>
          </div>
          <span className="text-[11px] font-semibold text-emerald-800">
            Em cache local agora: {cacheStats.storageCount} registros
          </span>
        </div>

        {/* Abas */}
        <div className="flex flex-wrap gap-1.5 px-6 py-3 bg-slate-100 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setTab("troca_banco")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              tab === "troca_banco"
                ? "bg-blue-600 text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Server size={14} />
            <span>1. Conectar Novo Banco (Failover)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("backup_sql")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              tab === "backup_sql"
                ? "bg-blue-600 text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Download size={14} />
            <span>2. Extrair &amp; Migrar Dados (SQL Editor)</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("offline_local")}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
              tab === "offline_local"
                ? "bg-amber-600 text-white shadow-xs"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <CloudOff size={14} />
            <span>3. Operar Offline Hoje (Contingência Local)</span>
          </button>
        </div>

        {/* Conteúdo */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm text-slate-700">
          {tab === "troca_banco" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
                <strong className="flex items-center gap-1.5 text-sm">
                  <AlertTriangle size={15} className="text-amber-600" />
                  Como migrar em 5 minutos para um Supabase de Contingência
                </strong>
                <p>
                  1. Crie um novo projeto gratuito em outra organização/conta no Supabase &rarr;
                  2. Rode o Script DDL e a Restauração (aba 2 deste painel) &rarr;
                  3. Crie os usuários em <strong>Authentication &rarr; Users</strong> &rarr;
                  4. Cole a URL e a <strong>Publishable / Anon Key</strong> do novo projeto abaixo.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase">
                    URL do Novo Projeto Supabase
                  </label>
                  <input
                    type="url"
                    value={backupUrl}
                    onChange={(e) => setBackupUrl(e.target.value)}
                    placeholder="https://xxxxxxxxxxxx.supabase.co"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono focus:border-blue-600 outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 uppercase">
                    Identificação (Opcional)
                  </label>
                  <input
                    type="text"
                    value={backupLabel}
                    onChange={(e) => setBackupLabel(e.target.value)}
                    placeholder="Ex: Supabase Contingência"
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-blue-600 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase">
                  Chave Pública (anon key / sb_publishable_...)
                </label>
                <input
                  type="text"
                  value={backupKey}
                  onChange={(e) => setBackupKey(e.target.value)}
                  placeholder="Cole aqui a anon public key ou publishable key do novo projeto"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-xs font-mono focus:border-blue-600 outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  Nunca cole a chave <code>service_role</code> aqui — use somente a chave pública do navegador.
                </p>
              </div>

              {testResult && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                    testResult.ok
                      ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
                  )}
                  <span>{testResult.text}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleTestBackupConnection()}
                  disabled={testing}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw size={14} className={testing ? "animate-spin" : ""} />
                  <span>{testing ? "Testando..." : "Testar Conexão"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveBackupConnection()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Check size={14} />
                  <span>Conectar Este Terminal ao Novo Banco</span>
                </button>
                {activeOverride && (
                  <button
                    type="button"
                    onClick={() => void handleResetDefaultConnection()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
                  >
                    <RotateCcw size={14} />
                    <span>Voltar para o Banco Padrão</span>
                  </button>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Chave em uso agora: <code className="text-slate-700">{getActiveSupabaseKey().slice(0, 18)}...</code>
                </span>
                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold"
                >
                  <span>Abrir Painel Supabase</span>
                  <ExternalLink size={12} />
                </a>
              </div>
            </div>
          )}

          {tab === "backup_sql" && (
            <div className="space-y-5">
              {/* Seletor de Modo: Multi-Empresa vs Empresa Única */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <strong className="text-xs font-extrabold text-slate-900 block">
                    Formato do Banco de Origem / Destino
                  </strong>
                  <p className="text-[11px] text-slate-600">
                    Se você tinha mais de uma fábrica cadastrada (SaaS), mantenha{" "}
                    <strong>Multi-Empresa</strong> para não misturar os dados entre empresas.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMultiTenantMode(true)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      multiTenantMode
                        ? "bg-blue-600 text-white shadow-xs"
                        : "bg-white text-slate-700 border border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    Multi-Empresa (SaaS — separar fábricas)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMultiTenantMode(false)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      !multiTenantMode
                        ? "bg-slate-900 text-white shadow-xs"
                        : "bg-white text-slate-700 border border-slate-300 hover:bg-slate-100"
                    }`}
                  >
                    Empresa Única (Simples)
                  </button>
                </div>
              </div>

              {/* Passo A */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-slate-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Passo A · Extrair Dados do Banco Antigo (SQL Editor)
                    </h3>
                    <p className="text-xs text-slate-600">
                      Mesmo com a cota de saída atingida, o SQL Editor no painel do Supabase antigo continua ativo. Cole esta query, clique <strong>Run</strong> e copie/baixe o JSON.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText("export_sql", activeExportSql)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    {copiedId === "export_sql" ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedId === "export_sql" ? "Copiado!" : "Copiar Query de Backup"}</span>
                  </button>
                </div>
                <pre className="bg-slate-950 text-slate-200 rounded-lg p-3 text-[11px] font-mono overflow-x-auto max-h-40">
                  {activeExportSql}
                </pre>
              </div>

              {/* Passo B */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-slate-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Passo B · {multiTenantMode ? "Resetar & Criar Estrutura Multi-Empresa no Novo Banco (DDL)" : "Criar Tabelas no Novo Supabase (DDL)"}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Execute este script no SQL Editor do <strong>novo projeto</strong> antes de importar as partes do Passo C.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText("ddl_sql", activeDdlSql)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-bold cursor-pointer"
                    >
                      {copiedId === "ddl_sql" ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === "ddl_sql" ? "Copiado!" : "Copiar DDL"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          multiTenantMode
                            ? "01_reset_multi_empresa_forpack.sql"
                            : "01_criar_tabelas_forpack.sql",
                          activeDdlSql
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                    >
                      <Download size={13} />
                      <span>Baixar .SQL</span>
                    </button>
                    {!multiTenantMode && (
                      <button
                        type="button"
                        onClick={() => copyText("grant_fix", SQL_GRANT_AUTHENTICATED_FIX)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold cursor-pointer"
                      >
                        {copiedId === "grant_fix" ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedId === "grant_fix" ? "Copiado!" : "Copiar Permissões (GRANT)"}</span>
                      </button>
                    )}
                  </div>
                </div>
                {multiTenantMode && (
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950">
                    <strong>Atenção:</strong> Este script limpa as tabelas misturadas no banco NOVO e recria o isolamento por empresa (<code>tenants</code>, <code>tenant_members</code>, chaves compostas com <code>tenant_id</code> e RLS). Se você fez algum lançamento novo hoje no banco contingencial que não está no banco antigo, exporte um backup antes de executar.
                  </div>
                )}
              </div>

              {/* Passo C */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Passo C · Converter JSON em Restauração SQL ou Carregar Localmente
                    </h3>
                    <p className="text-xs text-slate-600">
                      Cole abaixo o JSON retornado pelo Passo A (ou envie o arquivo <code>.json</code>).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer">
                    <Upload size={13} />
                    <span>Carregar arquivo .JSON</span>
                    <input type="file" accept=".json,application/json,text/plain" onChange={handleJsonFileUpload} className="hidden" />
                  </label>
                </div>

                <textarea
                  rows={4}
                  value={jsonInput}
                  onChange={(e) => {
                    setJsonInput(e.target.value);
                    setSelectedTenantFilter("");
                    if (sqlChunks.length > 0) setSqlChunks([]);
                  }}
                  placeholder='Cole aqui o JSON exportado pelo SQL Editor (ex.: {"exportedAt": ..., "tenants": [...], "app_storage": [...]})'
                  className="w-full p-3 rounded-lg border border-slate-300 font-mono text-xs focus:border-blue-600 outline-none"
                />

                {parsedBundleInfo && (
                  <div
                    className={`p-3 rounded-lg border text-xs space-y-2 ${
                      parsedBundleInfo.isMultiTenant
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-amber-50 border-amber-200 text-amber-950"
                    }`}
                  >
                    <div className="font-semibold">
                      {parsedBundleInfo.isMultiTenant
                        ? `Backup Multi-Empresa detectado: ${parsedBundleInfo.tenantsCount} empresa(s), ${parsedBundleInfo.membersCount} vínculo(s) de usuário e ${parsedBundleInfo.storageCount} registro(s) principais. O isolamento por tenant_id será preservado.`
                        : `Backup de Empresa Única detectado (${parsedBundleInfo.storageCount} registro(s) principais, sem colunas de tenant_id). Se você usa múltiplas empresas, gere o JSON novamente com a query Multi-Empresa do Passo A.`}
                    </div>
                    {parsedBundleInfo.tenantsList.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-emerald-200">
                        <label className="font-bold text-[11px] uppercase text-emerald-950">
                          Restaurar qual empresa?
                        </label>
                        <select
                          value={selectedTenantFilter}
                          onChange={(e) => {
                            setSelectedTenantFilter(e.target.value);
                            if (sqlChunks.length > 0) setSqlChunks([]);
                          }}
                          className="h-8 px-2.5 rounded-lg border border-emerald-300 bg-white text-slate-900 text-xs font-semibold outline-none focus:border-blue-600"
                        >
                          <option value="">Todas as empresas separadas ({parsedBundleInfo.tenantsCount})</option>
                          {parsedBundleInfo.tenantsList.map((t) => (
                            <option key={t.id} value={t.id}>
                              Somente: {t.label} (descartar empresa de teste)
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {multiTenantMode || parsedBundleInfo?.isMultiTenant ? (
                  <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-950 space-y-1">
                    <strong className="block font-extrabold">
                      Restauração Multi-Empresa (SaaS): use &ldquo;Dividir em Partes Pequenas (para SQL Editor)&rdquo; abaixo
                    </strong>
                    <p className="text-[11px] text-blue-900">
                      Como cada empresa possui seu próprio <code>tenant_id</code> e políticas de segurança (RLS), a restauração completa das empresas e membros deve ser executada no SQL Editor em partes numeradas. Depois, os usuários antigos entram normalmente com seus e-mails (criados em <strong>Authentication &rarr; Users</strong> no novo projeto).
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-3">
                    <div>
                      <strong className="text-xs font-extrabold text-blue-950 block">
                        Opção Mais Rápida (Sem limite de tamanho do SQL Editor): Enviar Direto pelo Sistema
                      </strong>
                      <p className="text-[11px] text-blue-900 mt-0.5">
                        Crie seu usuário no novo Supabase em <strong>Authentication &rarr; Users</strong> (com <em>Auto Confirm User</em> marcado), informe os dados do novo banco abaixo e o sistema envia tudo em lotes pequenos automaticamente.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <input
                        type="url"
                        value={backupUrl}
                        onChange={(e) => setBackupUrl(e.target.value)}
                        placeholder="URL do novo Supabase (https://....supabase.co)"
                        className="h-9 px-3 rounded-lg border border-blue-200 bg-white text-xs font-mono outline-none focus:border-blue-600"
                      />
                      <input
                        type="text"
                        value={backupKey}
                        onChange={(e) => setBackupKey(e.target.value)}
                        placeholder="Publishable / Anon Key do novo Supabase"
                        className="h-9 px-3 rounded-lg border border-blue-200 bg-white text-xs font-mono outline-none focus:border-blue-600"
                      />
                      <input
                        type="email"
                        value={directEmail}
                        onChange={(e) => setDirectEmail(e.target.value)}
                        placeholder="E-mail criado no novo Supabase"
                        className="h-9 px-3 rounded-lg border border-blue-200 bg-white text-xs outline-none focus:border-blue-600"
                      />
                      <input
                        type="password"
                        value={directPassword}
                        onChange={(e) => setDirectPassword(e.target.value)}
                        placeholder="Senha desse usuário no novo Supabase"
                        className="h-9 px-3 rounded-lg border border-blue-200 bg-white text-xs outline-none focus:border-blue-600"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={directPushing}
                        onClick={() => void handleDirectPushToNewSupabase()}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                      >
                        <Server size={14} />
                        <span>{directPushing ? "Enviando dados..." : "Enviar Dados Diretamente para o Novo Banco"}</span>
                      </button>
                      {directProgress && (
                        <span className="text-xs font-semibold text-blue-900">{directProgress}</span>
                      )}
                    </div>
                  </div>
                )}

                {sqlFeedback && (
                  <div
                    className={`p-3 rounded-lg border text-xs font-semibold space-y-2.5 ${
                      sqlFeedback.ok
                        ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                        : "bg-rose-50 border-rose-200 text-rose-800"
                    }`}
                  >
                    <div>{sqlFeedback.text}</div>
                    {!sqlFeedback.ok && /42501|permission denied|grant/i.test(sqlFeedback.text) && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-2 font-normal">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-xs">
                            Como corrigir em 10 segundos: rode este SQL no SQL Editor do NOVO Supabase e tente enviar novamente:
                          </strong>
                          <button
                            type="button"
                            onClick={() => copyText("grant_fix_err", SQL_GRANT_AUTHENTICATED_FIX)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                          >
                            {copiedId === "grant_fix_err" ? <Check size={12} /> : <Copy size={12} />}
                            <span>{copiedId === "grant_fix_err" ? "Copiado!" : "Copiar SQL de Permissões"}</span>
                          </button>
                        </div>
                        <pre className="bg-slate-950 text-slate-200 rounded-md p-2.5 text-[11px] font-mono overflow-x-auto max-h-32">
                          {SQL_GRANT_AUTHENTICATED_FIX}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleGenerateRestoreChunks}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                  >
                    <Copy size={14} />
                    <span>Dividir em Partes Pequenas (para SQL Editor)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerateRestoreSql}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <Download size={14} />
                    <span>Baixar .SQL Completo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleImportToLocalCache()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
                  >
                    <HardDrive size={14} />
                    <span>Carregar no Cache Local (Operar Offline)</span>
                  </button>
                </div>

                {sqlChunks.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-xs font-extrabold text-slate-900">
                        Partes SQL prontas para colar no SQL Editor ({sqlChunks.length} parte(s))
                      </strong>
                      <span className="text-[11px] text-slate-500">
                        Cole uma parte de cada vez no SQL Editor e clique em Run
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {sqlChunks.map((chunk) => {
                        const done = Boolean(copiedChunks[chunk.index]);
                        return (
                          <div
                            key={chunk.index}
                            className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs ${
                              done
                                ? "bg-emerald-50 border-emerald-300 text-emerald-950"
                                : "bg-white border-slate-200 text-slate-800"
                            }`}
                          >
                            <div>
                              <strong className="block font-bold">
                                {chunk.label} de {sqlChunks.length}
                              </strong>
                              <span className="text-[11px] text-slate-500">
                                {chunk.statementsCount} comandos · ~{chunk.sizeKb} KB
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  copyText(`chunk_${chunk.index}`, chunk.sql);
                                  setCopiedChunks((prev) => ({ ...prev, [chunk.index]: true }));
                                }}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md font-bold text-[11px] cursor-pointer ${
                                  done
                                    ? "bg-emerald-600 text-white"
                                    : "bg-slate-900 hover:bg-slate-800 text-white"
                                }`}
                              >
                                {copiedId === `chunk_${chunk.index}` ? (
                                  <>
                                    <Check size={12} /> Copiado!
                                  </>
                                ) : done ? (
                                  <>
                                    <Check size={12} /> Copiada
                                  </>
                                ) : (
                                  <>
                                    <Copy size={12} /> Copiar
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "offline_local" && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1.5">
                <strong className="flex items-center gap-1.5 text-sm">
                  <HardDrive size={16} className="text-amber-700" />
                  Modo Contingência Local (Fábrica não para!)
                </strong>
                <p>
                  Todas as OPs, apontamentos, cadastros e estoque já salvos neste terminal (ou importados via JSON na aba 2) ficam acessíveis localmente. Ao final do turno, clique em <strong>Exportar Snapshot JSON</strong> para guardar o que foi produzido e importar no banco assim que normalizar.
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold text-slate-500 uppercase block">Registros Painel</span>
                  <strong className="text-xl font-extrabold text-slate-900">{cacheStats.storageCount}</strong>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold text-slate-500 uppercase block">Insumos</span>
                  <strong className="text-xl font-extrabold text-slate-900">{cacheStats.insumosCount}</strong>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold text-slate-500 uppercase block">Bobinas WIP</span>
                  <strong className="text-xl font-extrabold text-slate-900">{cacheStats.wipCount}</strong>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold text-slate-500 uppercase block">Prod. Acabados</span>
                  <strong className="text-xl font-extrabold text-slate-900">{cacheStats.acabadosCount}</strong>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase">
                  E-mail do Operador / Supervisor para Sessão Contingencial
                </label>
                <input
                  type="email"
                  value={offlineEmail}
                  onChange={(e) => setOfflineEmail(e.target.value)}
                  placeholder="ernadesilva02@gmail.com"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:border-amber-600 outline-none"
                />
                <p className="text-[11px] text-slate-500">
                  As permissões cadastradas para este e-mail são preservadas automaticamente a partir do cache local.
                </p>
              </div>

              {sqlFeedback && (
                <div className="p-3 rounded-lg border bg-emerald-50 border-emerald-200 text-emerald-900 text-xs font-semibold">
                  {sqlFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {onContingencyEnter && (
                  <button
                    type="button"
                    onClick={handleActivateOfflineMode}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shadow-xs"
                  >
                    <CloudOff size={15} />
                    <span>Ativar Contingência Local e Entrar Agora</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleExportCurrentLocalBackup()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
                >
                  <Download size={14} />
                  <span>Exportar Snapshot JSON Atual</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearLocalCache()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>Limpar Cache Local</span>
                </button>
                {offlineActive && (
                  <button
                    type="button"
                    onClick={() => {
                      exitContingencyOfflineMode();
                      invalidateApiMemoryCache();
                      onConnectionChanged?.();
                      onClose();
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold cursor-pointer"
                  >
                    <Server size={14} />
                    <span>Desativar Modo Offline e Reconectar</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-t border-slate-200 bg-slate-50 text-xs text-slate-500">
          <span>
            Dica: nunca compartilhe sua chave <code>service_role</code>; as configurações de contingência valem por navegador/terminal.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold rounded-lg transition cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
