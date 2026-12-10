import { useEffect, useMemo, useRef, useState } from "react";
import {
  StorageRow,
  Machine,
  Order,
  Production,
  Totals,
  RegistryKind,
  RegistryData,
  ProductCategory,
  PRODUCT_CATEGORIES,
  StatusEvent,
  PaleteRomaneio,
  UserAccessProfile,
  Insumo,
  FichaTecnica,
  Sector,
} from "./types/forpack";
import {
  json,
  number,
  kg,
  date,
  inferredCategory,
  categoryLabel,
  orderBalance,
  getOrderSectorTotal,
  group,
} from "./utils/formatters";
import {
  loadRowsRecentes,
  loadRecordsDoMes,
  saveOrder,
  createOrder,
  saveProduction,
  updateProduction,
  saveRegistry,
  saveMachine,
  savePalete,
  deletePalete,
  deleteProduction,
  saveAccessProfiles,
  loadInsumos,
  loadFichasTecnicas,
  DEFAULT_FICHAS_TECNICAS,
  DEFAULT_CUSTOS_SETORES,
  saveCustoSetor,
  saveFichasTecnicas,
  saveTenantBranding,
  saveSaasTenantsRegistry,
  invalidateApiMemoryCache,
  getActiveStorageScope,
} from "./services/supabaseApi";
import {
  exitContingencyOfflineMode,
  exportCurrentContingencyBundle,
  getDbConnectionOverride,
  isContingencyOfflineMode,
} from "./services/dbConfigService";
import {
  ACCESS_STORAGE_KEY,
  isDefaultAdminEmail,
  resolveUserPermissions,
} from "./services/accessControl";
import {
  LayoutDashboard,
  Clock,
  ArrowUpRight,
  Calendar,
  BarChart3,
  FileText,
  Zap,
  Disc,
  ClipboardList,
  Settings,
  Plus,
  RotateCw,
  Search,
  Menu as MenuIcon,
  Database,
  Coins,
  LogOut,
  ShieldAlert,
  Building2,
  FlaskConical,
  PackageCheck,
  FileCode2,
  CloudOff,
  Download,
  Server,
} from "lucide-react";
import {
  AuthSession,
  restoreSession,
  signOut,
  onAuthSessionChange,
  getDisplayInitials,
  createDemoSession,
} from "./services/authService";
import { LoginScreen } from "./components/LoginScreen";

import { DatabaseMigrationModal } from "./components/DatabaseMigrationModal";
import { ContingencyDbModal } from "./components/ContingencyDbModal";
import { TechnicalClosureModal } from "./components/TechnicalClosureModal";
import { CostAndSuppliesView } from "./components/CostAndSuppliesView";
import { EstoqueAcabadoView } from "./components/EstoqueAcabadoView";
import { SaasPlatformPanel } from "./components/SaasPlatformPanel";
import { ErpHandoverSpecView } from "./components/ErpHandoverSpecView";
import { MultiTenantContext, SaasTenantRecord, TenantBranding } from "./types/saas";
import {
  applyTenantBranding,
  createInitialSaasTenants,
  DEFAULT_TENANT_BRANDING,
  formatTenantHeaderIdentity,
  getActiveTenantBranding,
  onTenantBrandingChange,
  resetBrandingToPlatformLogin,
  SAAS_TENANTS_STORAGE_KEY,
  TENANT_BRANDING_STORAGE_KEY,
} from "./services/tenantService";
import {
  getMultiTenantContext,
  loadPlatformTenantsFromDb,
  onMultiTenantContextChange,
  resolveTenantSession,
  switchActiveTenant,
  syncTenantBrandingToDb,
  syncTenantMembersFromProfiles,
} from "./services/tenantSessionService";
import {
  enterSandboxMode,
  exitSandboxMode,
  getActiveSandboxPresetId,
  isSandboxMode,
  SANDBOX_PRESETS,
  switchSandboxPreset,
} from "./services/demoSandbox";
import { PcpCategorySummary, PcpQueueTable } from "./components/PcpQueueTable";
import { RegistryPanel, RegistryTab } from "./components/RegistryPanel";
import { DailyLaunches, Metric } from "./components/DailyLaunches";
import { DailySectorReport } from "./components/DailySectorReport";
import { MonthlyProductionReport } from "./components/MonthlyProductionReport";
import { DeadlineCenter } from "./components/DeadlineCenter";
import { MonthlyDashboard } from "./components/MonthlyDashboard";
import { ProductionReport } from "./components/ProductionReport";
import { OrderRow } from "./components/OrderRow";
import { OpTechnicalSheetPanel } from "./components/OpTechnicalSheetPanel";
import {
  EditProductionForm,
  ProgrammingForm,
  ProductionForm,
  OrderManagement,
  EditOrderForm,
  NewOrderForm,
} from "./components/Drawers";

const NAV_ITEMS = [
  { name: "Visão geral", icon: LayoutDashboard },
  { name: "Central de prazos", icon: Clock },
  { name: "Lançamentos", icon: ArrowUpRight },
  { name: "Relatório diário", icon: Calendar },
  { name: "Painel mensal", icon: BarChart3 },
  { name: "Pedidos / OP", icon: FileText },
  { name: "Programação PCP", icon: Zap },
  { name: "Produção", icon: Disc },
  { name: "Estoque Acabado", icon: PackageCheck },
  { name: "Relatórios", icon: ClipboardList },
  { name: "Custos & Insumos", icon: Coins },
  { name: "Cadastros", icon: Settings },
  { name: "SaaS & White-Label", icon: Building2 },
  { name: "Especificação ERP", icon: FileCode2 },
];

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [branding, setBranding] = useState<TenantBranding>(() => getActiveTenantBranding());
  const [tenantCtx, setTenantCtx] = useState<MultiTenantContext>(() => getMultiTenantContext());
  const [dbSaasTenants, setDbSaasTenants] = useState<SaasTenantRecord[]>([]);
  const [active, setActive] = useState("Visão geral");
  const [rows, setRows] = useState<StorageRow[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todos ativos");
  const [selected, setSelected] = useState<Order | null>(null);
  const [drawerTab, setDrawerTab] = useState<"resumo" | "ficha">("resumo");
  const [drawerFocusSector, setDrawerFocusSector] = useState<Sector | undefined>(undefined);
  const [insumosList, setInsumosList] = useState<Insumo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [menu, setMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [machineFilter, setMachineFilter] = useState("Todas");
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [migrationOpen, setMigrationOpen] = useState(false);
  const [contingencyModalOpen, setContingencyModalOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [technicalClosureOrder, setTechnicalClosureOrder] = useState<Order | null>(null);
  const [pcpView, setPcpView] = useState<"Aguardando" | "Programadas">("Programadas");
  const [pcpMachine, setPcpMachine] = useState("Todas");
  const [pcpCategory, setPcpCategory] = useState<"Todas" | ProductCategory>("Todas");
  const [pcpSort, setPcpSort] = useState<"Data" | "Manual">("Data");
  const [selectedRecord, setSelectedRecord] = useState<Production | null>(null);
  const [reportMachine, setReportMachine] = useState("Todas");
  const [reportOperator, setReportOperator] = useState("Todos");
  const [reportStart, setReportStart] = useState("");
  const [reportEnd, setReportEnd] = useState("");
  const [dashboardMonth, setDashboardMonth] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" }).slice(0, 7)
  );
  const [registryKind, setRegistryKind] = useState<RegistryTab>("operadores");
  const [launchDate, setLaunchDate] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" })
  );
  const [launchMachine, setLaunchMachine] = useState("Todas");
  const [dailyReportDate, setDailyReportDate] = useState(() => {
    const today = new Date();
    today.setDate(today.getDate() - 1);
    return today.toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
  });
  const [monthlyStart, setMonthlyStart] = useState(() => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" });
    return `${today.slice(0, 7)}-01`;
  });
  const [monthlyEnd, setMonthlyEnd] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Fortaleza" })
  );
  const [monthlyMachine, setMonthlyMachine] = useState("Todas");
  const [monthlyOperator, setMonthlyOperator] = useState("Todos");
  const [monthlyOrder, setMonthlyOrder] = useState("Todas");

  const loadedMonthsRef = useRef<Set<string>>(new Set());
  const appliedInitialTabForRef = useRef<string | null>(null);
  const lastSheetDepsSyncRef = useRef<number>(0);

  function getRecentCutoffMonth(): string {
    const now = new Date();
    const corte = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    return `${corte.getFullYear()}-${String(corte.getMonth() + 1).padStart(2, "0")}`;
  }

  function upsertLocalRow(key: string, valueObj: unknown, updatedAt = "") {
    const serialized = JSON.stringify(valueObj);
    setRows(prev => {
      const idx = prev.findIndex(r => r.key === key);
      const nextRow: StorageRow = { key, value: serialized, updated_at: updatedAt };
      if (idx >= 0) {
        const copy = prev.slice();
        copy[idx] = nextRow;
        return copy;
      }
      return [...prev, nextRow];
    });
  }

  function removeLocalRow(key: string) {
    setRows(prev => prev.filter(r => r.key !== key));
  }

  async function refreshPlatformTenants() {
    if (isSandboxMode()) return;
    const list = await loadPlatformTenantsFromDb();
    setDbSaasTenants(list);
  }

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      let multiActive = false;
      if (session?.user?.email && !isSandboxMode()) {
        const resolved = await resolveTenantSession(session.user.email, session.user.id);
        multiActive = resolved.multiTenantDbActive;
        if (resolved.multiTenantDbActive && (resolved.subscriptionBlocked || !resolved.activeMembership)) {
          loadedMonthsRef.current = new Set();
          setRows([]);
          setInsumosList([]);
          setHasLoadedOnce(true);
          return;
        }
      }
      const [dataRows, loadedInsumos, dbTenants] = await Promise.all([
        loadRowsRecentes(2),
        loadInsumos().catch(() => [] as Insumo[]),
        multiActive ? loadPlatformTenantsFromDb() : Promise.resolve([] as SaasTenantRecord[]),
      ]);
      loadedMonthsRef.current = new Set();
      setRows(dataRows);
      setDbSaasTenants(dbTenants);
      const brandRow = dataRows.find(r => r.key === TENANT_BRANDING_STORAGE_KEY);
      if (brandRow) {
        const parsedBrand = json<Partial<TenantBranding> | null>(brandRow.value, null);
        if (parsedBrand) {
          applyTenantBranding(parsedBrand, { persistLocal: !isSandboxMode() });
        }
      } else if (!multiActive && !isSandboxMode() && getActiveTenantBranding().slug === "plataforma") {
        applyTenantBranding(DEFAULT_TENANT_BRANDING, { persistLocal: false });
      }
      setInsumosList(loadedInsumos);
      setHasLoadedOnce(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar dados do Supabase.");
    } finally {
      setLoading(false);
    }
  }

  async function ensureMonthsLoaded(months: string[]) {
    if (!session) return;
    const cutoff = getRecentCutoffMonth();
    const toFetch = months.filter(m => /^\d{4}-\d{2}$/.test(m) && m < cutoff && !loadedMonthsRef.current.has(m));
    if (toFetch.length === 0) return;

    toFetch.forEach(m => loadedMonthsRef.current.add(m));
    try {
      const batches = await Promise.all(toFetch.map(m => loadRecordsDoMes(m)));
      const incoming = batches.flat();
      if (incoming.length === 0) return;
      setRows(prev => {
        const map = new Map(prev.map(r => [r.key, r]));
        incoming.forEach(r => map.set(r.key, r));
        return Array.from(map.values());
      });
    } catch (e) {
      toFetch.forEach(m => loadedMonthsRef.current.delete(m));
      console.warn("Aviso ao carregar histórico mensal:", e);
    }
  }

  useEffect(() => {
    let activeMount = true;
    const unsubscribe = onAuthSessionChange(nextSession => {
      if (!activeMount) return;
      setSession(nextSession);
      if (!nextSession) {
        loadedMonthsRef.current = new Set();
        appliedInitialTabForRef.current = null;
        setHasLoadedOnce(false);
        setRows([]);
        setSelected(null);
        setSelectedRecord(null);
        setEditing(false);
        setNewOrderOpen(false);
        setTechnicalClosureOrder(null);
        setError("");
        setNotice("");
      }
    });

    const unsubBrand = onTenantBrandingChange(nextBrand => {
      if (activeMount) setBranding(nextBrand);
    });
    const unsubTenantCtx = onMultiTenantContextChange(nextCtx => {
      if (activeMount) setTenantCtx(nextCtx);
    });

    restoreSession()
      .then(restored => {
        if (!activeMount) return;
        setSession(restored);
      })
      .finally(() => {
        if (activeMount) setAuthLoading(false);
      });

    return () => {
      activeMount = false;
      unsubscribe();
      unsubBrand();
      unsubTenantCtx();
    };
  }, []);

  const isAuthenticated = Boolean(session);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      void refresh();
    }
  }, [authLoading, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (active === "Visão geral" && dashboardMonth) {
      void ensureMonthsLoaded([dashboardMonth]);
    } else if (active === "Relatório diário" && dailyReportDate) {
      void ensureMonthsLoaded([dailyReportDate.slice(0, 7)]);
    } else if (active === "Painel mensal" || active === "Relatórios") {
      const start = (active === "Painel mensal" ? monthlyStart : reportStart).slice(0, 7);
      const end = (active === "Painel mensal" ? monthlyEnd : reportEnd).slice(0, 7) || new Date().toISOString().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(start) && /^\d{4}-\d{2}$/.test(end) && start <= end) {
        const list: string[] = [];
        let [y, m] = start.split("-").map(Number);
        const [ey, em] = end.split("-").map(Number);
        while ((y < ey || (y === ey && m <= em)) && list.length < 24) {
          list.push(`${y}-${String(m).padStart(2, "0")}`);
          m++;
          if (m > 12) {
            m = 1;
            y++;
          }
        }
        void ensureMonthsLoaded(list);
      }
    }
  }, [isAuthenticated, active, dashboardMonth, dailyReportDate, monthlyStart, monthlyEnd, reportStart, reportEnd]);

  const data = useMemo(() => {
    const orders = rows.filter(r => r.key.startsWith("pedido:")).map(r => json<Order>(r.value, {} as Order));
    const records = rows
      .filter(r => r.key.startsWith("record:"))
      .map(r => ({ ...json<Production>(r.value, {}), _key: r.key, _updatedAt: r.updated_at }));
    const paletes = rows
      .filter(r => r.key.startsWith("palete:"))
      .map(r => ({ ...json<PaleteRomaneio>(r.value, {} as PaleteRomaneio), _key: r.key, _updatedAt: r.updated_at }));
    const machineRow = rows.find(r => r.key === "config:maquinas");
    const machines = machineRow ? json<Machine[]>(machineRow.value, []) : [];
    const accessRow = rows.find(r => r.key === ACCESS_STORAGE_KEY);
    const accessProfiles = accessRow ? json<UserAccessProfile[]>(accessRow.value, []) : [];
    const config = (key: string) => {
      const row = rows.find(item => item.key === key);
      return row ? json<string[]>(row.value, []) : [];
    };
    const operatorsConfig = config("config:operadores");
    const clientsConfig = config("config:clientes");
    const productsConfig = config("config:produtos");
    const materialsConfig = config("config:materiais");

    // Unifica cadastros com pedidos e apontamentos para garantir que todos os clientes,
    // produtos e materiais existentes estejam sempre visíveis e disponíveis para busca
    const dedupeAndSort = (base: string[], extra: (string | undefined | null)[]) => {
      const map = new Map<string, string>();
      base.forEach(item => {
        const trimmed = (item || "").trim();
        if (trimmed) map.set(trimmed.toLocaleLowerCase("pt-BR"), trimmed);
      });
      extra.forEach(item => {
        const trimmed = (item || "").trim();
        if (trimmed && !map.has(trimmed.toLocaleLowerCase("pt-BR"))) {
          map.set(trimmed.toLocaleLowerCase("pt-BR"), trimmed);
        }
      });
      return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "pt-BR"));
    };

    const clients = dedupeAndSort(clientsConfig, orders.map(o => o.cliente));
    const products = dedupeAndSort(productsConfig, orders.map(o => o.descricaoItem));
    const materials = dedupeAndSort(materialsConfig, orders.map(o => o.material));
    const operators = dedupeAndSort(operatorsConfig, records.map(r => r.operador));

    const registries: RegistryData = {
      operadores: operators,
      clientes: clients,
      produtos: products,
      materiais: materials,
      maquinas: machines.map(m => m.name),
    };
    const machineSector = new Map(machines.map(m => [m.id, m.setor.toUpperCase()]));
    const orderIdentifierMap = new Map<string, string>();
    orders.forEach(o => {
      if (o.id) orderIdentifierMap.set(String(o.id), o.id);
      if (o.numeroPedido) orderIdentifierMap.set(String(o.numeroPedido), o.id);
      if (o.numeroOp) orderIdentifierMap.set(String(o.numeroOp), o.id);
    });

    const totals = new Map<string, Totals>();
    records.forEach(record => {
      const rawId = String(record.idPedido || "");
      const canonicalId = orderIdentifierMap.get(rawId) || rawId;
      const sector = machineSector.get(String(record.maquinaId || "")) || "";
      if (!canonicalId || !sector) return;
      const current = totals.get(canonicalId) || {};
      current[sector] = (current[sector] || 0) + number(record.qtdProduzido);
      totals.set(canonicalId, current);
    });
    return { orders, records, totals, machines, operators, clients, products, materials, registries, paletes, accessProfiles };
  }, [rows]);

  const fichasBom = useMemo(() => {
    const row = rows.find(r => r.key === "config:fichas_tecnicas");
    if (!row) return DEFAULT_FICHAS_TECNICAS;
    const parsed = json<FichaTecnica[]>(row.value, []);
    return parsed.length > 0 ? parsed : DEFAULT_FICHAS_TECNICAS;
  }, [rows]);

  const saasTenants = useMemo(() => {
    if (tenantCtx.multiTenantDbActive && !isSandboxMode() && dbSaasTenants.length > 0) {
      return dbSaasTenants.map(t =>
        t.id === tenantCtx.activeTenantId
          ? {
              ...t,
              maquinasEmUso: data.machines.length,
              usuariosAtivos: Math.max(t.usuariosAtivos, data.accessProfiles.length),
            }
          : t
      );
    }
    const row = rows.find(r => r.key === SAAS_TENANTS_STORAGE_KEY);
    if (row) {
      const parsed = json<SaasTenantRecord[]>(row.value, []);
      if (parsed.length > 0) return parsed;
    }
    return createInitialSaasTenants(branding, data.machines.length, data.accessProfiles.length);
  }, [tenantCtx.multiTenantDbActive, tenantCtx.activeTenantId, dbSaasTenants, rows, branding, data.machines.length, data.accessProfiles.length]);

  const permissions = useMemo(
    () => resolveUserPermissions(session?.user?.email, data.accessProfiles, hasLoadedOnce, tenantCtx),
    [session?.user?.email, data.accessProfiles, hasLoadedOnce, tenantCtx]
  );

  function handleSwitchActiveTenant(tenantId: string) {
    const switched = switchActiveTenant(tenantId);
    if (!switched) return;
    loadedMonthsRef.current = new Set();
    setRows([]);
    setInsumosList([]);
    setHasLoadedOnce(false);
    setSelected(null);
    setSelectedRecord(null);
    setTechnicalClosureOrder(null);
    setEditing(false);
    setNewOrderOpen(false);
    setLaunchMachine("Todas");
    void refresh();
    setNotice(`Empresa ativa alterada para ${switched.nomeFantasia}.`);
  }

  function handleEnterSandbox(presetId: string = SANDBOX_PRESETS[0].id) {
    const preset = enterSandboxMode(presetId);
    setBranding(preset.branding);
    createDemoSession();
    setSelected(null);
    setSelectedRecord(null);
    setNotice(`Modo Demonstração Comercial ativado (${preset.label}) com dados fictícios isolados.`);
  }

  function handleSwitchSandboxPreset(presetId: string) {
    const preset = switchSandboxPreset(presetId);
    setBranding(preset.branding);
    setSelected(null);
    void refresh();
    setNotice(`Identidade da demonstração alternada para ${preset.branding.nomeFantasia}.`);
  }

  function handleExitSandbox() {
    exitSandboxMode();
    resetBrandingToPlatformLogin();
    setSelected(null);
    void signOut();
  }

  async function handleSaveBranding(next: TenantBranding) {
    const source = rows.find(r => r.key === TENANT_BRANDING_STORAGE_KEY);
    setSaving(true);
    setNotice("");
    try {
      await saveTenantBranding(next, source?.updated_at || undefined);
      await syncTenantBrandingToDb(next);
      upsertLocalRow(TENANT_BRANDING_STORAGE_KEY, next, new Date().toISOString());
      applyTenantBranding(next, { persistLocal: !isSandboxMode() });
      setNotice("Identidade White-Label atualizada com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao salvar identidade White-Label.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTenants(next: SaasTenantRecord[]) {
    const source = rows.find(r => r.key === SAAS_TENANTS_STORAGE_KEY);
    setSaving(true);
    setNotice("");
    try {
      await saveSaasTenantsRegistry(next, source?.updated_at || undefined);
      upsertLocalRow(SAAS_TENANTS_STORAGE_KEY, next, new Date().toISOString());
      setNotice("Cadastro de empresas SaaS atualizado com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao salvar empresas SaaS.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSeedFlexiblePackage() {
    setSaving(true);
    setNotice("");
    try {
      await Promise.all(DEFAULT_CUSTOS_SETORES.map(c => saveCustoSetor(c)));
      await saveFichasTecnicas(DEFAULT_FICHAS_TECNICAS);
      upsertLocalRow("config:fichas_tecnicas", DEFAULT_FICHAS_TECNICAS, new Date().toISOString());
      setNotice("Pacote inicial de embalagens flexíveis (custos por setor e fichas técnicas) implantado com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao implantar pacote inicial.");
    } finally {
      setSaving(false);
    }
  }

  function syncSheetDependencies(force = false) {
    const now = Date.now();
    if (!force && now - lastSheetDepsSyncRef.current < 5 * 60_000) {
      return;
    }
    lastSheetDepsSyncRef.current = now;
    void loadInsumos().then(list => {
      if (list.length > 0) setInsumosList(list);
    });
    void loadFichasTecnicas().then(list => {
      if (list.length > 0) upsertLocalRow("config:fichas_tecnicas", list);
    });
  }

  async function handleExportOfflineSnapshot() {
    const bundle = await exportCurrentContingencyBundle(getActiveStorageScope());
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `backup_contingencia_forpack_${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setNotice(`Backup JSON baixado (${bundle.app_storage?.length || 0} registros preservados).`);
  }

  function openOrderDrawer(order: Order, tab: "resumo" | "ficha" = "resumo", focusSector?: Sector) {
    setEditing(false);
    setSelected(order);
    const resolvedTab = permissions.role === "SETOR" && !focusSector && active !== "Produção" && active !== "Lançamentos"
      ? "ficha"
      : tab;
    setDrawerTab(resolvedTab);
    setDrawerFocusSector(focusSector || permissions.lockedSector || undefined);
    if (resolvedTab === "ficha" || insumosList.length === 0) {
      syncSheetDependencies(insumosList.length === 0);
    }
  }

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter(item => permissions.allowedNavItems.includes(item.name)),
    [permissions.allowedNavItems]
  );

  const scopedMachines = useMemo(() => {
    if (!permissions.lockedSector) return data.machines;
    const target = permissions.lockedSector.toUpperCase().trim();
    return data.machines.filter(m => m.setor.toUpperCase().trim() === target);
  }, [data.machines, permissions.lockedSector]);

  useEffect(() => {
    const email = session?.user?.email;
    if (!email || !hasLoadedOnce) return;
    if (appliedInitialTabForRef.current !== email) {
      appliedInitialTabForRef.current = email;
      setActive(permissions.defaultNavItem);
    } else if (permissions.allowedNavItems.length > 0 && !permissions.allowedNavItems.includes(active)) {
      setActive(permissions.defaultNavItem);
    }
  }, [session?.user?.email, hasLoadedOnce, permissions.defaultNavItem, permissions.allowedNavItems, active]);

  useEffect(() => {
    if (registryKind === "acessos" && !permissions.canManageAccess) {
      setRegistryKind("operadores");
    }
  }, [registryKind, permissions.canManageAccess]);

  useEffect(() => {
    if (data.records.length > 0) {
      const datesWithRecords = [...new Set(data.records.map(r => r.dataProducao).filter(Boolean))].sort().reverse();
      if (datesWithRecords.length > 0) {
        const hasDailyData = data.records.some(r => r.dataProducao === dailyReportDate);
        if (!hasDailyData) {
          setDailyReportDate(datesWithRecords[0]);
        }
      }
    }
  }, [data.records]);

  const activeOrders = useMemo(
    () => data.orders.filter(o => group(o.statusProducao) !== "Finalizado").sort((a, b) => (a.data || "").localeCompare(b.data || "")),
    [data.orders]
  );
  const finishedOrders = useMemo(
    () =>
      data.orders
        .filter(o => group(o.statusProducao) === "Finalizado")
        .sort((a, b) => (b.dataConclusao || b.data || "").localeCompare(a.dataConclusao || a.data || "")),
    [data.orders]
  );

  const visible = useMemo(() => {
    const term = query.toLocaleLowerCase("pt-BR").trim();
    const base = active === "Pedidos / OP" && filter === "Finalizados" ? finishedOrders : activeOrders;
    return base.filter(order => {
      const g = group(order.statusProducao);
      return (
        (active !== "Programação PCP" ||
          (pcpView === "Aguardando"
            ? g === "Aguardando" && (pcpCategory === "Todas" || inferredCategory(order) === pcpCategory)
            : g !== "Aguardando" &&
              g !== "Finalizado" &&
              (pcpMachine === "Todas" || order.maquinaId === pcpMachine) &&
              (pcpCategory === "Todas" || inferredCategory(order) === pcpCategory))) &&
        (active !== "Produção" ||
          (g === "Em produção" &&
            order.maquinaId &&
            (!permissions.lockedSector || scopedMachines.some(m => m.id === order.maquinaId)) &&
            (machineFilter === "Todas" || order.maquinaId === machineFilter))) &&
        (filter === "Todos ativos" || filter === "Finalizados" || g === filter) &&
        (!term ||
          `${order.id} ${order.numeroPedido || ""} ${order.numeroOp || ""} ${order.cliente} ${order.descricaoItem}`
            .toLocaleLowerCase("pt-BR")
            .includes(term))
      );
    });
  }, [activeOrders, finishedOrders, active, filter, query, machineFilter, pcpView, pcpMachine, pcpCategory, permissions.lockedSector, scopedMachines]);

  const pcpQueue = useMemo(() => {
    return visible.slice().sort((a, b) => {
      const machine = String(a.maquinaId || "").localeCompare(String(b.maquinaId || ""));
      if (pcpMachine === "Todas" && machine) return machine;
      if (pcpSort === "Data") {
        const orderDate = (a.data || "9999-12-31").localeCompare(b.data || "9999-12-31");
        return (
          orderDate ||
          (a.ordemFila ?? Number.MAX_SAFE_INTEGER) - (b.ordemFila ?? Number.MAX_SAFE_INTEGER) ||
          String(a.numeroPedido || a.id).localeCompare(String(b.numeroPedido || b.id), "pt-BR", { numeric: true })
        );
      }
      const position = (a.ordemFila ?? Number.MAX_SAFE_INTEGER) - (b.ordemFila ?? Number.MAX_SAFE_INTEGER);
      return position || (b.prioridade || 0) - (a.prioridade || 0) || (a.data || "").localeCompare(b.data || "");
    });
  }, [visible, pcpMachine, pcpSort]);

  const pcpCategorySummary = useMemo(() => {
    const grouped = new Map<ProductCategory, { category: ProductCategory; label: string; orders: number; totalKg: number }>();
    pcpQueue.forEach(order => {
      const category = inferredCategory(order);
      const current = grouped.get(category) || { category, label: categoryLabel(order), orders: 0, totalKg: 0 };
      current.orders += 1;
      current.totalKg += number(order.quantidade);
      grouped.set(category, current);
    });
    return PRODUCT_CATEGORIES.map(item => grouped.get(item.value)).filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [pcpQueue]);

  const metrics = useMemo(
    () => ({
      active: activeOrders.length,
      producing: activeOrders.filter(o => group(o.statusProducao) === "Em produção").length,
      programmed: activeOrders.filter(o => !["Aguardando", "Finalizado"].includes(group(o.statusProducao))).length,
      waiting: activeOrders.filter(o => group(o.statusProducao) === "Aguardando").length,
      pointed: activeOrders.filter(o => Object.values(data.totals.get(o.id) || {}).some(v => Number(v) > 0)).length,
    }),
    [activeOrders, data.totals]
  );

  const reportRecords = useMemo(() => {
    const term = query.toLocaleLowerCase("pt-BR").trim();
    return data.records
      .filter(record => {
        const order = data.orders.find(item => item.id === record.idPedido || item.numeroOp === record.idPedido);
        const searchable = `${record.idPedido || ""} ${order?.numeroOp || ""} ${record.cliente || order?.cliente || ""} ${
          record.descricaoItem || order?.descricaoItem || ""
        } ${record.operador || ""}`.toLocaleLowerCase("pt-BR");
        return (
          (reportMachine === "Todas" || record.maquinaId === reportMachine) &&
          (reportOperator === "Todos" || record.operador === reportOperator) &&
          (!reportStart || (record.dataProducao || "") >= reportStart) &&
          (!reportEnd || (record.dataProducao || "") <= reportEnd) &&
          (!term || searchable.includes(term))
        );
      })
      .sort((a, b) => `${b.dataProducao || ""}${b.id || ""}`.localeCompare(`${a.dataProducao || ""}${a.id || ""}`));
  }, [data.records, data.orders, query, reportMachine, reportOperator, reportStart, reportEnd]);

  const monthlyRecords = useMemo(
    () => data.records.filter(record => (record.dataProducao || "").slice(0, 7) === dashboardMonth),
    [data.records, dashboardMonth]
  );

  const launchRecords = useMemo(
    () =>
      data.records
        .filter(record => record.dataProducao === launchDate && (launchMachine === "Todas" || record.maquinaId === launchMachine))
        .sort((a, b) => `${b._updatedAt || ""}${b.id || ""}`.localeCompare(`${a._updatedAt || ""}${a.id || ""}`)),
    [data.records, launchDate, launchMachine]
  );

  const dailyReportRecords = useMemo(
    () => data.records.filter(record => record.dataProducao === dailyReportDate),
    [data.records, dailyReportDate]
  );

  const monthlyReportRecords = useMemo(
    () =>
      data.records
        .filter(
          record =>
            (!monthlyStart || (record.dataProducao || "") >= monthlyStart) &&
            (!monthlyEnd || (record.dataProducao || "") <= monthlyEnd) &&
            (monthlyMachine === "Todas" || record.maquinaId === monthlyMachine) &&
            (monthlyOperator === "Todos" || record.operador === monthlyOperator) &&
            (monthlyOrder === "Todas" || record.idPedido === monthlyOrder)
        )
        .sort((a, b) => `${b.dataProducao || ""}${b.id || ""}`.localeCompare(`${a.dataProducao || ""}${a.id || ""}`)),
    [data.records, monthlyStart, monthlyEnd, monthlyMachine, monthlyOperator, monthlyOrder]
  );

  function navigate(item: string) {
    if (!permissions.allowedNavItems.includes(item)) return;
    setActive(item);
    setFilter("Todos ativos");
    setMachineFilter("Todas");
    setPcpMachine("Todas");
    setPcpCategory("Todas");
    setPcpView("Programadas");
    setSelected(null);
    setEditing(false);
    setMenu(false);
  }

  async function programOrder(order: Order, machineId: string, priority: boolean) {
    const machine = data.machines.find(m => m.id === machineId);
    if (!machine) {
      setNotice("Selecione uma máquina de destino válida.");
      return;
    }
    const source = rows.find(row => row.key === `pedido:${order.id}` || (order.numeroOp && row.key === `pedido:${order.numeroOp}`));
    const currentQueue = activeOrders.filter(item => item.maquinaId === machine.id && item.id !== order.id && group(item.statusProducao) !== "Finalizado");
    const lastPosition = currentQueue.reduce((max, item) => Math.max(max, item.ordemFila || 0), 0);
    const updated: Order = {
      ...order,
      maquinaId: machine.id,
      prioridade: priority ? 1 : 0,
      ordemFila: priority ? 1 : (order.maquinaId === machine.id && order.ordemFila ? order.ordemFila : lastPosition + 1),
      statusProducao: `FILA DA ${machine.setor.toUpperCase()}`,
    };
    setSaving(true);
    setNotice("");
    try {
      await saveOrder(updated, source?.updated_at || undefined);
      upsertLocalRow(`pedido:${updated.id}`, updated);
      setSelected(null);
      setNotice(`OP ${order.numeroOp || order.numeroPedido || order.id} reprogramada com sucesso na máquina ${machine.name} (${machine.setor}).`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao salvar a programação.");
    } finally {
      setSaving(false);
    }
  }

  async function returnOrderToWaiting(order: Order) {
    const source = rows.find(row => row.key === `pedido:${order.id}` || (order.numeroOp && row.key === `pedido:${order.numeroOp}`));
    const updated: Order = {
      ...order,
      maquinaId: "",
      prioridade: 0,
      ordemFila: undefined,
      statusProducao: "AGUARDANDO PROGRAMAÇÃO",
    };
    setSaving(true);
    setNotice("");
    try {
      await saveOrder(updated, source?.updated_at || undefined);
      upsertLocalRow(`pedido:${updated.id}`, updated);
      setSelected(null);
      setNotice(`OP ${order.numeroOp || order.numeroPedido || order.id} retornou para Aguardando Programação.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível retornar o pedido para Aguardando Programação.");
    } finally {
      setSaving(false);
    }
  }

  async function movePcpOrder(order: Order, direction: -1 | 1) {
    if (pcpMachine === "Todas") return setNotice("Selecione uma máquina para alterar a sequência da fila.");
    if (pcpSort !== "Manual") return setNotice("Para usar as setas, altere a ordenação para Sequência manual.");
    const queue = pcpQueue.filter(item => item.maquinaId === pcpMachine);
    const index = queue.findIndex(item => item.id === order.id);
    const other = queue[index + direction];
    if (index < 0 || !other) return;
    const sourceA = rows.find(row => row.key === `pedido:${order.id}`);
    const sourceB = rows.find(row => row.key === `pedido:${other.id}`);
    if (!sourceA || !sourceB) return;
    const positionA = order.ordemFila ?? index + 1;
    const positionB = other.ordemFila ?? index + direction + 1;
    setSaving(true);
    setNotice("");
    try {
      const updatedA = { ...order, ordemFila: positionB };
      const updatedB = { ...other, ordemFila: positionA };
      await saveOrder(updatedA, sourceA.updated_at || undefined);
      await saveOrder(updatedB, sourceB.updated_at || undefined);
      upsertLocalRow(`pedido:${updatedA.id}`, updatedA);
      upsertLocalRow(`pedido:${updatedB.id}`, updatedB);
      setNotice("Sequência da fila atualizada.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Não foi possível alterar a sequência.");
    } finally {
      setSaving(false);
    }
  }

  function printPcpQueue() {
    const machine = data.machines.find(item => item.id === pcpMachine);
    if (!machine) return setNotice("Selecione uma máquina para imprimir a fila.");
    const queue = pcpQueue.filter(item => item.maquinaId === machine.id);
    if (!queue.length) return setNotice("Não há pedidos na fila da máquina selecionada.");
    const machineSectorMap = new Map(data.machines.map(m => [m.id, m.setor.toUpperCase()]));
    const targetSector = machine.setor.toUpperCase();

    // ✅ OPÇÃO B: Na impressão, soma todos os apontamentos do pedido feitos no SETOR da máquina
    const produced = (order: Order) =>
      data.records
        .filter(record => {
          const recSector = machineSectorMap.get(String(record.maquinaId || ""));
          const mesmoPedido =
            record.idPedido === order.id ||
            record.idPedido === order.numeroOp ||
            record.idPedido === order.numeroPedido;
          return mesmoPedido && recSector === targetSector;
        })
        .reduce((sum, record) => sum + number(record.qtdProduzido), 0);

    const safe = (value: unknown) =>
      String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character] || character));
    const categoryTotals = PRODUCT_CATEGORIES.map(category => {
      const categoryOrders = queue.filter(order => inferredCategory(order) === category.value);
      return { ...category, orders: categoryOrders.length, totalKg: categoryOrders.reduce((sum, order) => sum + number(order.quantidade), 0) };
    }).filter(category => category.orders > 0);
    const totalKg = categoryTotals.reduce((sum, category) => sum + category.totalKg, 0);
    const categoryCards = categoryTotals
      .map(
        category =>
          `<div class="category-card"><span>${safe(category.label)}</span><strong>${safe(
            category.totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
          )} kg</strong><small>${category.orders} pedido(s)</small></div>`
      )
      .join("");
    const body = queue
      .map(
        (order, index) =>
          `<tr><td>${index + 1}º</td><td>${safe(date(order.data))}</td><td>${safe(order.numeroOp || "SEM OP")}</td><td>${safe(order.cliente)}</td><td>${safe(
            order.descricaoItem
          )}</td><td>${safe(number(order.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 2 }))}</td><td>${safe(
            produced(order).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          )}</td><td>${safe(order.statusProducao)}</td></tr>`
      )
      .join("");

    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    document.body.appendChild(frame);
    const printWindow = frame.contentWindow;
    const printDocument = frame.contentDocument;
    if (!printWindow || !printDocument) {
      frame.remove();
      return setNotice("O navegador bloqueou a preparação da impressão.");
    }
    printDocument.open();
    printDocument.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Fila PCP - ${safe(
      machine.name
    )}</title><style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,sans-serif;color:#111827;margin:0}header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #123b75;padding-bottom:8px;margin-bottom:8px}h1{font-size:19px;color:#123b75;margin:0 0 2px}.machine{font-size:12px;font-weight:700}.meta{text-align:right;font-size:9px;line-height:1.5}.category-summary{break-inside:avoid;margin-bottom:8px;padding:7px;border:1px solid #b8c3d1;border-radius:5px;background:#f7f9fc}.category-heading{display:flex;align-items:flex-end;justify-content:space-between;margin-bottom:6px}.category-heading span{font-size:8px;font-weight:800;text-transform:uppercase;color:#41536b}.category-heading strong{font-size:10px;color:#123b75}.category-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}.category-card{padding:5px 6px;border:1px solid #d4dce6;border-left:3px solid #3478f6;border-radius:4px;background:#fff}.category-card span,.category-card strong,.category-card small{display:block}.category-card span{font-size:6px;font-weight:800;text-transform:uppercase;color:#667085}.category-card strong{margin-top:2px;font-size:8px;color:#1f3552}.category-card small{margin-top:1px;font-size:6px;color:#7d8796}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.5px}thead{display:table-header-group}th{background:#123b75;color:#fff;text-transform:uppercase;font-size:6.5px}th,td{border:1px solid #596273;padding:4px;text-align:left;vertical-align:middle}th:nth-child(1){width:5%}th:nth-child(2){width:8%}th:nth-child(3){width:7%}th:nth-child(4){width:16%}th:nth-child(5){width:35%}th:nth-child(6){width:7%}th:nth-child(7){width:9%}th:nth-child(8){width:13%}th:nth-child(7){background:#16794f}td:nth-child(7){background:#e8f7ef;color:#116b47;font-weight:700}td:nth-child(1),td:nth-child(2),td:nth-child(3),td:nth-child(6),td:nth-child(7){text-align:center}tr{break-inside:avoid}footer{display:flex;justify-content:space-between;margin-top:8px;color:#667085;font-size:7px}</style></head><body><header><div><h1>PROGRAMAÇÃO DE PRODUÇÃO</h1><div class="machine">${safe(
      machine.name
    )} · ${safe(machine.setor)}</div></div><div class="meta">Emitido em ${new Date().toLocaleString("pt-BR", {
      timeZone: "America/Fortaleza",
    })}<br>${queue.length} pedido(s) na fila</div></header><section class="category-summary"><div class="category-heading"><span>Resumo por categoria</span><strong>Total geral: ${safe(
      totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
    )} kg · ${queue.length} pedido(s)</strong></div><div class="category-grid">${categoryCards}</div></section><table><thead><tr><th>Ordem</th><th>Data pedido</th><th>OP</th><th>Cliente</th><th>Descrição</th><th>Qtd.</th><th>Qtd. produzida</th><th>Status</th></tr></thead><tbody>${body}</tbody></table><footer><span>${safe(formatTenantHeaderIdentity(branding))} · PAINEL DE PRODUÇÃO</span><span>Sequência oficial da máquina no momento da emissão</span></footer></body></html>`);
    printDocument.close();
    window.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
      window.setTimeout(() => frame.remove(), 1000);
    }, 250);
  }

  function printWaitingQueue() {
    const queue = pcpQueue;
    if (!queue.length) return setNotice("Não há pedidos aguardando nos filtros selecionados.");
    const safe = (value: unknown) =>
      String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character] || character));
    const categoryTotals = PRODUCT_CATEGORIES.map(category => {
      const orders = queue.filter(order => inferredCategory(order) === category.value);
      return { ...category, orders: orders.length, totalKg: orders.reduce((sum, order) => sum + number(order.quantidade), 0) };
    }).filter(category => category.orders);
    const totalKg = categoryTotals.reduce((sum, category) => sum + category.totalKg, 0);
    const cards = categoryTotals
      .map(
        category =>
          `<div><span>${safe(category.label)}</span><strong>${safe(
            category.totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
          )} kg</strong><small>${category.orders} pedido(s)</small></div>`
      )
      .join("");
    const body = queue
      .map(
        order =>
          `<tr><td>${safe(date(order.data))}</td><td>${safe(order.numeroPedido || order.id)}</td><td>${safe(order.numeroOp || "SEM OP")}</td><td>${safe(
            order.cliente
          )}</td><td>${safe(order.descricaoItem)}</td><td>${safe(categoryLabel(order))}</td><td>${safe(
            number(order.quantidade).toLocaleString("pt-BR", { maximumFractionDigits: 2 })
          )} kg</td><td>${safe(order.statusProducao || "Aguardando programação")}</td></tr>`
      )
      .join("");

    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    document.body.appendChild(frame);
    const printWindow = frame.contentWindow;
    const printDocument = frame.contentDocument;
    if (!printWindow || !printDocument) {
      frame.remove();
      return setNotice("O navegador bloqueou a preparação da impressão.");
    }
    printDocument.open();
    printDocument.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Fila aguardando PCP</title><style>@page{size:A4 landscape;margin:10mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,sans-serif;color:#111827;margin:0}header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #123b75;padding-bottom:8px;margin-bottom:8px}h1{font-size:19px;color:#123b75;margin:0 0 2px}.meta{text-align:right;font-size:9px;line-height:1.5}.summary{padding:7px;border:1px solid #b8c3d1;border-radius:5px;background:#f7f9fc;margin-bottom:8px}.summary>p{display:flex;justify-content:space-between;margin:0 0 6px;font-size:8px;font-weight:800;text-transform:uppercase}.grid{display:grid;grid-template-columns:repeat(7,1fr);gap:5px}.grid div{padding:5px 6px;border:1px solid #d4dce6;border-left:3px solid #3478f6;border-radius:4px;background:#fff}.grid span,.grid strong,.grid small{display:block}.grid span{font-size:6px;font-weight:800;text-transform:uppercase;color:#667085}.grid strong{font-size:8px;margin-top:2px}.grid small{font-size:6px;color:#7d8796;margin-top:1px}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:7.5px}thead{display:table-header-group}th{background:#123b75;color:#fff;text-transform:uppercase;font-size:6.5px}th,td{border:1px solid #596273;padding:4px;text-align:left}th:nth-child(1){width:8%}th:nth-child(2){width:12%}th:nth-child(3){width:8%}th:nth-child(4){width:17%}th:nth-child(5){width:28%}th:nth-child(6){width:10%}th:nth-child(7){width:8%}th:nth-child(8){width:9%}tr{break-inside:avoid}footer{display:flex;justify-content:space-between;margin-top:8px;color:#667085;font-size:7px}</style></head><body><header><div><h1>FILA AGUARDANDO PROGRAMAÇÃO</h1><small>Programação PCP · pedidos pendentes</small></div><div class="meta">Emitido em ${new Date().toLocaleString(
      "pt-BR",
      { timeZone: "America/Fortaleza" }
    )}<br>${queue.length} pedido(s) no filtro</div></header><section class="summary"><p><span>Resumo por categoria</span><strong>Total geral: ${safe(
      totalKg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })
    )} kg · ${queue.length} pedido(s)</strong></p><div class="grid">${cards}</div></section><table><thead><tr><th>Data pedido</th><th>Pedido</th><th>OP</th><th>Cliente</th><th>Descrição</th><th>Categoria</th><th>Qtd.</th><th>Status</th></tr></thead><tbody>${body}</tbody></table><footer><span>${safe(formatTenantHeaderIdentity(branding))} · PAINEL DE PRODUÇÃO</span><span>Fila conforme filtros no momento da emissão</span></footer></body></html>`);
    printDocument.close();
    window.setTimeout(() => {
      printWindow.focus();
      printWindow.print();
      window.setTimeout(() => frame.remove(), 1000);
    }, 250);
  }

  async function registerProduction(order: Order, input: Production): Promise<string | undefined> {
    const machine = data.machines.find(item => item.id === (input.maquinaId || order.maquinaId));
    if (!machine) return;
    setSaving(true);
    setNotice("");
    try {
      const payload: Production = {
        ...input,
        registradoPor: session?.user?.email || session?.user?.name || undefined,
      };
      const recId = await saveProduction(order, machine, payload);
      const localRecord = {
        id: recId,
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
        ...(payload.registradoPor ? { registradoPor: payload.registradoPor } : {}),
      };
      upsertLocalRow(`record:${input.dataProducao}:${recId}`, localRecord, new Date().toISOString());
      setSelected(null);
      setNotice(`Produção do pedido ${order.id} registrada com sucesso.`);
      return recId;
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao registrar a produção.");
      throw e;
    } finally {
      setSaving(false);
    }
  }

  async function syncOrderRegistries(cliente?: string, produto?: string, material?: string) {
    try {
      const tasks: Promise<void>[] = [];
      const cleanCliente = cliente?.trim();
      if (cleanCliente && !data.clients.some(c => c.toLocaleLowerCase("pt-BR") === cleanCliente.toLocaleLowerCase("pt-BR"))) {
        const nextClients = [...data.clients, cleanCliente].sort((a, b) => a.localeCompare(b, "pt-BR"));
        const source = rows.find(r => r.key === "config:clientes");
        tasks.push(
          saveRegistry("clientes", nextClients, source?.updated_at || undefined).then(() =>
            upsertLocalRow("config:clientes", nextClients)
          )
        );
      }
      const cleanProd = produto?.trim();
      if (cleanProd && !data.products.some(p => p.toLocaleLowerCase("pt-BR") === cleanProd.toLocaleLowerCase("pt-BR"))) {
        const nextProds = [...data.products, cleanProd].sort((a, b) => a.localeCompare(b, "pt-BR"));
        const source = rows.find(r => r.key === "config:produtos");
        tasks.push(
          saveRegistry("produtos", nextProds, source?.updated_at || undefined).then(() =>
            upsertLocalRow("config:produtos", nextProds)
          )
        );
      }
      const cleanMat = material?.trim();
      if (cleanMat && !data.materials.some(m => m.toLocaleLowerCase("pt-BR") === cleanMat.toLocaleLowerCase("pt-BR"))) {
        const nextMats = [...data.materials, cleanMat].sort((a, b) => a.localeCompare(b, "pt-BR"));
        const source = rows.find(r => r.key === "config:materiais");
        tasks.push(
          saveRegistry("materiais", nextMats, source?.updated_at || undefined).then(() =>
            upsertLocalRow("config:materiais", nextMats)
          )
        );
      }
      if (tasks.length > 0) {
        await Promise.all(tasks);
      }
    } catch (err) {
      console.warn("Falha ao sincronizar cadastros:", err);
    }
  }

  async function registerOrder(input: Omit<Order, "id">) {
    setSaving(true);
    setNotice("");
    try {
      const created = await createOrder(input);
      upsertLocalRow(`pedido:${created.id}`, created);
      await syncOrderRegistries(input.cliente, input.descricaoItem, input.material);
      setNewOrderOpen(false);
      setNotice(`Pedido ${created.numeroPedido || created.id} cadastrado com sucesso.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao cadastrar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  async function updateOrder(order: Order) {
    const source = rows.find(row => row.key === `pedido:${order.id}`);
    if (!source) return;
    setSaving(true);
    setNotice("");
    try {
      await saveOrder(order, source.updated_at || undefined);
      upsertLocalRow(`pedido:${order.id}`, order);
      await syncOrderRegistries(order.cliente, order.descricaoItem, order.material);
      setSelected(order);
      setEditing(false);
      setNotice(`Pedido ${order.numeroPedido || order.id} atualizado com sucesso.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao atualizar o pedido.");
    } finally {
      setSaving(false);
    }
  }

  async function saveOrderTechnicalSheet(updatedOrder: Order) {
    const source = rows.find(row => row.key === `pedido:${updatedOrder.id}`);
    setSaving(true);
    setNotice("");
    try {
      await saveOrder(updatedOrder, source?.updated_at || undefined);
      upsertLocalRow(`pedido:${updatedOrder.id}`, updatedOrder);
      setSelected(updatedOrder);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro ao salvar ficha técnica da OP.";
      setNotice(msg);
      throw e;
    } finally {
      setSaving(false);
    }
  }

  async function changeOrderState(order: Order, action: "finish" | "reopen", closure?: { responsavel: string; observacao?: string }) {
    const source = rows.find(row => row.key === `pedido:${order.id}`);
    if (!source) return;
    const now = new Date().toISOString();
    const balance = orderBalance(order, data.records, data.machines);
    const responsible = closure?.responsavel.trim() || session?.user?.name || session?.user?.email || "Operador";
    const event: StatusEvent = {
      acao: action === "finish" ? "FECHAMENTO" : "REABERTURA",
      data: now,
      responsavel: responsible,
      observacao: closure?.observacao?.trim() || undefined,
    };
    const updated: Order =
      action === "finish"
        ? {
            ...order,
            statusProducao: "FINALIZADO",
            dataConclusao: now,
            fechamento: {
              responsavel: responsible,
              observacao: closure?.observacao?.trim() || undefined,
              data: now,
              pesoInicial: balance.initial,
              pesoFinal: balance.final,
              perdaReal: balance.realLoss,
              perdaDeclarada: balance.declaredLoss,
              divergencia: balance.divergence,
              aproveitamento: balance.yieldRate,
            },
            historicoStatus: [...(order.historicoStatus || []), event],
          }
        : {
            ...order,
            statusProducao: "AGUARDANDO PROGRAMAÇÃO",
            dataConclusao: "",
            maquinaId: "",
            prioridade: 0,
            historicoStatus: [...(order.historicoStatus || []), event],
          };
    setSaving(true);
    setNotice("");
    try {
      await saveOrder(updated, source.updated_at || undefined);
      upsertLocalRow(`pedido:${updated.id}`, updated);
      setSelected(null);
      setEditing(false);
      setNotice(
        action === "finish"
          ? `OP ${order.numeroOp || order.numeroPedido || order.id} concluída e enviada ao histórico.`
          : `OP ${order.numeroOp || order.numeroPedido || order.id} reaberta e enviada para Programação PCP.`
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao alterar o status da OP.");
    } finally {
      setSaving(false);
    }
  }

  async function editProduction(record: Production) {
    setSaving(true);
    setNotice("");
    try {
      await updateProduction(record);
      if (record._key) {
        const { _key, _updatedAt, ...stored } = record;
        upsertLocalRow(_key, stored, new Date().toISOString());
      }
      setSelectedRecord(null);
      setNotice("Produção atualizada com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao atualizar o apontamento.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProductionRecord(record: Production) {
    const order = data.orders.find(o => o.id === record.idPedido || o.numeroOp === record.idPedido);
    const opLabel = order?.numeroOp ? `OP ${order.numeroOp}` : record.idPedido;
    if (!window.confirm(`Tem certeza que deseja excluir este apontamento de ${record.qtdProduzido} kg da ${opLabel}? Esta ação removerá o lançamento duplicado e recalculará os totais da produção.`)) {
      return;
    }
    setSaving(true);
    setNotice("");
    try {
      await deleteProduction(record);
      removeLocalRow(record._key || `record:${record.dataProducao}:${record.id}`);
      setSelectedRecord(null);
      setNotice(`Apontamento de ${record.qtdProduzido} kg da ${opLabel} excluído com sucesso.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao excluir o apontamento.");
    } finally {
      setSaving(false);
    }
  }

  async function updateRegistry(kind: RegistryKind, previousValue: string | null, nextValue: string) {
    const source = rows.find(row => row.key === `config:${kind}`);
    const current = data.registries[kind] || (source ? json<string[]>(source.value, []) : []);
    const clean = nextValue.trim();
    if (!clean) return;
    if (current.some(item => item.toLocaleLowerCase("pt-BR") === clean.toLocaleLowerCase("pt-BR") && item !== previousValue)) {
      setNotice("Este item já existe no cadastro.");
      return;
    }
    const updated = previousValue === null ? [...current, clean] : current.map(item => (item === previousValue ? clean : item));
    updated.sort((a, b) => a.localeCompare(b, "pt-BR"));
    setSaving(true);
    setNotice("");
    try {
      await saveRegistry(kind, updated, source?.updated_at || undefined);
      upsertLocalRow(`config:${kind}`, updated);
      setNotice(previousValue === null ? "Cadastro adicionado com sucesso." : "Cadastro atualizado com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao atualizar o cadastro.");
    } finally {
      setSaving(false);
    }
  }

  async function updateMachine(
    previousId: string | null,
    machineData: { id?: string; name: string; setor: string }
  ) {
    const machineSource = rows.find(r => r.key === "config:maquinas");
    setSaving(true);
    setNotice("");
    try {
      const updatedMachines = await saveMachine(previousId, machineData, data.machines, machineSource?.updated_at || undefined);
      upsertLocalRow("config:maquinas", updatedMachines);
      setNotice(
        previousId === null
          ? `Máquina "${machineData.name}" cadastrada com sucesso.`
          : `Máquina "${machineData.name}" atualizada com sucesso.`
      );
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao salvar máquina.");
    } finally {
      setSaving(false);
    }
  }

  async function updateAccessProfiles(profiles: UserAccessProfile[]) {
    if (!permissions.canManageAccess) {
      setNotice("Apenas administradores podem gerenciar perfis de acesso.");
      return;
    }
    const source = rows.find(r => r.key === ACCESS_STORAGE_KEY);
    setSaving(true);
    setNotice("");
    try {
      await saveAccessProfiles(profiles, source?.updated_at || undefined);
      await syncTenantMembersFromProfiles(profiles);
      upsertLocalRow(ACCESS_STORAGE_KEY, profiles, new Date().toISOString());
      setNotice("Acessos & Setores atualizados com sucesso.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Erro ao salvar acessos.");
    } finally {
      setSaving(false);
    }
  }

  if (authLoading) {
    return (
      <main className="h-screen w-screen bg-[radial-gradient(circle_at_82%_48%,#0746b8_0%,#032774_42%,#00164d_100%)] flex flex-col items-center justify-center p-4 text-slate-200">
        <div className="flex items-center gap-4 mb-3">
          {branding.logoDataUrl ? (
            <img
              src={branding.logoDataUrl}
              alt={branding.nomeFantasia}
              className="w-12 h-12 rounded-2xl object-contain bg-white p-1.5 shadow-[0_12px_30px_rgba(0,95,255,0.45)]"
            />
          ) : (
            <span className="w-12 h-12 rounded-2xl bg-[linear-gradient(145deg,#1685ff_0%,#0047e0_100%)] text-white font-extrabold text-xl flex items-center justify-center shadow-[0_12px_30px_rgba(0,95,255,0.45)]">
              {branding.sigla}
            </span>
          )}
          <span aria-hidden="true" className="w-[1.5px] h-10 bg-white/75 rounded-full" />
          <div>
            <strong className="block text-2xl font-extrabold text-white tracking-[0.02em] leading-none">
              {branding.nomeFantasia}
            </strong>
            <small className="block text-[11px] font-bold tracking-[0.22em] text-[#4ea3ff] mt-1">
              {branding.subtitulo}
            </small>
          </div>
        </div>
        <p className="text-xs font-medium text-blue-100/80">Verificando sessão...</p>
      </main>
    );
  }

  if (!session) {
    return <LoginScreen onLoginSuccess={setSession} onEnterSandbox={() => handleEnterSandbox()} />;
  }

  if (hasLoadedOnce && permissions.blocked) {
    const activeOtherMemberships = tenantCtx.memberships.filter(
      m => m.tenantId !== tenantCtx.activeTenantId && (m.statusAssinatura === "ATIVO" || m.statusAssinatura === "TRIAL")
    );
    return (
      <main className="h-screen w-screen bg-[#06142f] bg-[radial-gradient(ellipse_at_15%_45%,#0753a8_0%,transparent_42%),radial-gradient(ellipse_at_90%_10%,#0649a9_0%,transparent_38%),linear-gradient(120deg,#07162e,#03102a_60%,#071d49)] flex items-center justify-center p-5">
        <section className="w-full max-w-[520px] bg-white rounded-2xl shadow-2xl border-t-4 border-t-amber-500 p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">
            {tenantCtx.subscriptionBlocked
              ? `Assinatura ${tenantCtx.subscriptionStatus === "SUSPENSO" ? "suspensa" : "pendente"}`
              : permissions.unregistered
              ? "Acesso aguardando vinculação"
              : "Acesso desativado"}
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            {tenantCtx.subscriptionBlocked ? (
              <>
                A planta <strong>{tenantCtx.activeMembership?.nomeFantasia || branding.nomeFantasia}</strong> está com a assinatura{" "}
                <strong>{tenantCtx.subscriptionStatus}</strong>. Regularize o plano para liberar os apontamentos.
              </>
            ) : permissions.unregistered ? (
              <>
                O usuário <strong>{session.user.email}</strong> está autenticado, mas ainda não foi vinculado a nenhuma fábrica ou setor em{" "}
                <strong>Cadastros → Acessos &amp; Setores</strong>. Peça ao supervisor para liberar o acesso.
              </>
            ) : (
              <>
                O acesso para <strong>{session.user.email}</strong> está temporariamente desativado pela administração.
              </>
            )}
          </p>
          {isDefaultAdminEmail(session.user.email) && activeOtherMemberships.length > 0 && (
            <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
              {activeOtherMemberships.map(m => (
                <button
                  key={m.tenantId}
                  type="button"
                  onClick={() => handleSwitchActiveTenant(m.tenantId)}
                  className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs cursor-pointer transition"
                >
                  Acessar {m.nomeFantasia}
                </button>
              ))}
            </div>
          )}
          <div className="pt-2 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void refresh()}
              className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-sm cursor-pointer transition"
            >
              Verificar novamente
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer inline-flex items-center gap-2 transition"
            >
              <LogOut size={15} />
              <span>Sair</span>
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <div className="brand">
          {branding.logoDataUrl ? (
            <img
              src={branding.logoDataUrl}
              alt={branding.nomeFantasia}
              className="brand-mark object-contain bg-white p-0.5"
            />
          ) : (
            <span className="brand-mark" style={{ background: branding.corPrimaria }}>
              {branding.sigla}
            </span>
          )}
          <div>
            <strong>{branding.nomeFantasia}</strong>
            <small>{branding.subtitulo}</small>
          </div>
        </div>
        <nav>
          {visibleNavItems.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.name}
                className={active === item.name ? "nav-item active" : "nav-item"}
                onClick={() => navigate(item.name)}
              >
                <span className="nav-icon">
                  <Icon size={16} strokeWidth={2} />
                </span>
                {item.name}
                {item.name === "Programação PCP" && <b className="nav-badge">{metrics.waiting}</b>}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-foot">
          <span
            className="online-dot"
            style={
              isSandboxMode() || isContingencyOfflineMode()
                ? { background: "#f59e0b" }
                : getDbConnectionOverride()
                ? { background: "#10b981" }
                : undefined
            }
          />{" "}
          {isSandboxMode()
            ? "Modo Demo Sandbox"
            : isContingencyOfflineMode()
            ? "Contingência Local (Offline)"
            : getDbConnectionOverride()
            ? "Banco Contingencial"
            : "Dados reais conectados"}
          <small>{rows.length ? `${rows.length} registros sincronizados` : "Sincronizando..."}</small>
        </div>
      </aside>
      {menu && <button className="overlay" aria-label="Fechar menu" onClick={() => setMenu(false)} />}

      <section className="content">
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMenu(true)}>
            <MenuIcon size={20} />
          </button>
          <div className="breadcrumb">
            Operação <span>/</span> {active}
          </div>
          <div className="sync">
            {!isSandboxMode() &&
              isDefaultAdminEmail(session.user.email) &&
              tenantCtx.multiTenantDbActive &&
              tenantCtx.memberships.length > 1 && (
                <select
                  aria-label="Selecionar fábrica ativa"
                  value={tenantCtx.activeTenantId || ""}
                  onChange={e => handleSwitchActiveTenant(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 font-bold text-xs cursor-pointer"
                >
                  {tenantCtx.memberships.map(m => (
                    <option key={m.tenantId} value={m.tenantId}>
                      {m.nomeFantasia} ({m.role})
                    </option>
                  ))}
                </select>
              )}
            <button
              className="secondary"
              onClick={() => {
                invalidateApiMemoryCache();
                void refresh();
              }}
              disabled={loading}
            >
              <RotateCw size={13} className={loading ? "spin" : ""} style={{ marginRight: 6 }} />
              {loading ? "Sincronizando" : "Atualizar dados"}
            </button>
            {!isSandboxMode() && (permissions.canManageAccess || isContingencyOfflineMode() || Boolean(getDbConnectionOverride())) && (
              <button
                type="button"
                className="secondary inline-flex items-center gap-1.5"
                onClick={() => setContingencyModalOpen(true)}
                title="Configurar banco de backup, exportar SQL ou operar em contingência"
              >
                <Database size={13} />
                <span>Banco / Backup</span>
              </button>
            )}
            <span className="avatar">{getDisplayInitials(session.user)}</span>
            <div>
              <strong>{session.user.name || session.user.email}</strong>
              <small>{permissions.roleLabel} · {session.user.email}</small>
            </div>
            <button
              type="button"
              onClick={() => {
                if (isSandboxMode()) {
                  handleExitSandbox();
                } else {
                  void signOut();
                }
              }}
              className="secondary inline-flex items-center gap-1.5"
              title="Encerrar sessão neste terminal"
            >
              <LogOut size={14} />
              <span>{isSandboxMode() ? "Sair da Demo" : "Sair"}</span>
            </button>
          </div>
        </header>

        {isSandboxMode() && (
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-950 font-semibold">
              <FlaskConical size={15} className="text-amber-600 shrink-0" />
              <span>
                <strong>MODO DEMONSTRAÇÃO COMERCIAL (SANDBOX ISOLADO):</strong> Nenhuma alteração aqui afeta o banco de produção.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-amber-800 font-bold">Fábrica modelo:</span>
              <select
                value={getActiveSandboxPresetId()}
                onChange={e => handleSwitchSandboxPreset(e.target.value)}
                className="px-2.5 py-1 rounded-lg border border-amber-300 bg-white text-slate-900 font-bold text-xs cursor-pointer"
              >
                {SANDBOX_PRESETS.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleExitSandbox}
                className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer transition"
              >
                Voltar ao Login Real
              </button>
            </div>
          </div>
        )}

        {!isSandboxMode() && isContingencyOfflineMode() && (
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-950 font-semibold">
              <CloudOff size={15} className="text-amber-700 shrink-0" />
              <span>
                <strong>MODO CONTINGÊNCIA LOCAL (OFFLINE):</strong> Apontamentos salvos neste terminal. Exporte o snapshot JSON ao fim do turno.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleExportOfflineSnapshot()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs cursor-pointer transition"
              >
                <Download size={13} />
                <span>Exportar Snapshot JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setContingencyModalOpen(true)}
                className="px-3 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 font-bold text-xs cursor-pointer transition"
              >
                Migrar / Trocar Banco
              </button>
              <button
                type="button"
                onClick={() => {
                  exitContingencyOfflineMode();
                  invalidateApiMemoryCache();
                  void refresh();
                }}
                className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs cursor-pointer transition"
              >
                Reconectar ao Servidor
              </button>
            </div>
          </div>
        )}

        {!isSandboxMode() && !isContingencyOfflineMode() && getDbConnectionOverride() && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-950 font-semibold">
              <Server size={14} className="text-emerald-700 shrink-0" />
              <span>
                <strong>BANCO CONTINGENCIAL ATIVO:</strong> {getDbConnectionOverride()?.label || getDbConnectionOverride()?.url}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setContingencyModalOpen(true)}
              className="px-3 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 font-bold text-xs cursor-pointer transition"
            >
              Gerenciar Conexão / SQL
            </button>
          </div>
        )}

        <div className="workspace" key={tenantCtx.activeTenantId || branding.tenantId}>
          {notice && (
            <div className={`notice ${/^(Pedido|Produção|OP|Ficha|Formulação|Sequência|Cadastro|Máquina|Acessos|Nova revisão|Identidade|Pacote|Modo Demonstração|Empresa|Fábrica|Backup|Banco|Conexão|Contingência|Sincronização)/.test(notice) ? "success" : "failure"}`}>
              <span>{notice}</span>
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}
          <div className="page-heading">
            <div>
              <p className="eyebrow">
                {isSandboxMode()
                  ? `SANDBOX DEMO · ${branding.nomeFantasia}`
                  : isContingencyOfflineMode()
                  ? `CONTINGÊNCIA OFFLINE · ${branding.nomeFantasia}`
                  : getDbConnectionOverride()
                  ? `BANCO CONTINGENCIAL · ${branding.nomeFantasia}`
                  : `DADOS REAIS · ${branding.nomeFantasia}`}
              </p>
              <h1>
                {active === "Visão geral"
                  ? "Painel mensal de produção"
                  : active === "Central de prazos"
                  ? "Central de prazos e atrasos"
                  : active === "Lançamentos"
                  ? "Lançamentos do dia"
                  : active === "Relatório diário"
                  ? "Relatório diário por setor"
                  : active === "Painel mensal"
                  ? "Relatório mensal de produção"
                  : active === "Programação PCP"
                  ? "Programação e reprogramação PCP"
                  : active === "Produção"
                  ? "Filas de produção"
                  : active === "Estoque Acabado"
                  ? "Estoque de produtos acabados & expedição"
                  : active === "Relatórios"
                  ? "Histórico de produção"
                  : active === "Custos & Insumos"
                  ? "Custos por setor & matérias-primas"
                  : active === "Cadastros"
                  ? "Cadastros operacionais"
                  : active === "SaaS & White-Label"
                  ? "Plataforma SaaS & White-Label"
                  : active === "Especificação ERP"
                  ? "Especificação Técnica & Handover ERP"
                  : "Pedidos e ordens de produção"}
              </h1>
              <p>
                {active === "Visão geral"
                  ? "Indicadores consolidados para acompanhar volume, perdas e desempenho por setor."
                  : active === "Central de prazos"
                  ? "Priorize pedidos atrasados, próximos do vencimento e sem movimentação recente."
                  : active === "Lançamentos"
                  ? "Acompanhe os apontamentos do turno e acesse rapidamente a OP para registrar nova produção."
                  : active === "Relatório diário"
                  ? "Compare a produção de cada máquina nos turnos da manhã, tarde e noite."
                  : active === "Painel mensal"
                  ? "Consulte produção e perdas por período, setor, máquina, operador e OP."
                  : active === "Programação PCP"
                  ? "Programe pedidos pendentes ou transfira uma OP já programada para outra máquina ou setor."
                  : active === "Produção"
                  ? "Selecione uma OP programada para registrar um novo apontamento."
                  : active === "Estoque Acabado"
                  ? "Controle de saldo em galpão por lote, endereçamento, reserva por cliente e baixas parciais ou totais com NF-e."
                  : active === "Relatórios"
                  ? "Consulte e corrija apontamentos reais com filtros operacionais."
                  : active === "Custos & Insumos"
                  ? "Gestão de matérias-primas, estoque de resinas/tintas, taxas de hora-máquina e fichas técnicas."
                  : active === "Cadastros"
                  ? "Mantenha as listas usadas nos formulários de pedidos e apontamentos."
                  : active === "SaaS & White-Label"
                  ? "Personalize a marca da fábrica, implante novos clientes de embalagens flexíveis, demonstre no Sandbox e exporte o SQL Multi-Tenant."
                  : active === "Especificação ERP"
                  ? "Documentação completa de arquitetura, DER, script DDL SQL, regras MRP, ciclo da OP, rastreabilidade, integrações e pacote para implantação em ERP."
                  : "Acompanhe o avanço real de cada pedido, do mais antigo ao mais novo."}
              </p>
            </div>
            {active === "Pedidos / OP" && permissions.canManageOrders && (
              <button
                className="new-order-button"
                onClick={() => {
                  setNotice("");
                  setNewOrderOpen(true);
                }}
              >
                <Plus size={15} strokeWidth={2.5} /> Novo pedido
              </button>
            )}
          </div>

          {active === "Visão geral" ? (
            <MonthlyDashboard records={monthlyRecords} machines={data.machines} month={dashboardMonth} onMonth={setDashboardMonth} />
          ) : active === "Central de prazos" ? (
            <DeadlineCenter orders={activeOrders} records={data.records} machines={data.machines} onOpen={order => openOrderDrawer(order, "resumo")} />
          ) : active === "Lançamentos" ? (
            <DailyLaunches
              records={launchRecords}
              allRecords={data.records}
              orders={data.orders}
              machines={data.machines}
              operators={data.operators}
              paletes={data.paletes || []}
              totals={data.totals}
              lockedSector={permissions.lockedSector}
              onSavePalete={async (palete) => {
                const existing = rows.find(r => r.key === `palete:${palete.id}`);
                await savePalete(palete, existing?.updated_at || undefined);
                upsertLocalRow(`palete:${palete.id}`, palete);
              }}
              onDeletePalete={async (paleteId) => {
                await deletePalete(paleteId);
                removeLocalRow(`palete:${paleteId}`);
              }}
              selectedDate={launchDate}
              selectedMachine={launchMachine}
              onDate={setLaunchDate}
              onMachine={setLaunchMachine}
              onOpen={(order, focusSector) => openOrderDrawer(order, focusSector ? "ficha" : "resumo", focusSector)}
              onEditRecord={setSelectedRecord}
              onRefresh={refresh}
              onRegisterProduction={registerProduction}
            />
          ) : active === "Relatório diário" ? (
            <DailySectorReport
              records={dailyReportRecords}
              machines={scopedMachines}
              selectedDate={dailyReportDate}
              onDate={setDailyReportDate}
            />
          ) : active === "Painel mensal" ? (
            <MonthlyProductionReport
              records={monthlyReportRecords}
              allRecords={data.records}
              orders={data.orders}
              machines={data.machines}
              operators={data.operators}
              start={monthlyStart}
              end={monthlyEnd}
              machine={monthlyMachine}
              operator={monthlyOperator}
              orderId={monthlyOrder}
              onEdit={setSelectedRecord}
              onStart={setMonthlyStart}
              onEnd={setMonthlyEnd}
              onMachine={setMonthlyMachine}
              onOperator={setMonthlyOperator}
              onOrder={setMonthlyOrder}
            />
          ) : (
            !["Relatórios", "Cadastros", "Central de prazos", "Custos & Insumos", "SaaS & White-Label", "Especificação ERP", "Estoque Acabado"].includes(active) && (
              <section className="metrics">
                <Metric label="Pedidos ativos" value={metrics.active} detail="Exclui OPs finalizadas" tone="blue" />
                <Metric label="Em produção" value={metrics.producing} detail="Alguma etapa em andamento" tone="green" />
                <Metric label="Aguardando PCP" value={metrics.waiting} detail="Programar por ordem de data" tone="orange" />
                <Metric label="Com apontamento" value={metrics.pointed} detail="Produção registrada por setor" tone="red" />
              </section>
            )
          )}

          {active === "Estoque Acabado" && permissions.canManageFinishedStock ? (
            <EstoqueAcabadoView
              orders={data.orders}
              clients={data.clients}
              products={data.products}
              currentUserName={session.user.name || session.user.email}
              canManage={permissions.canManageFinishedStock}
              canDelete={permissions.role === "ADMIN"}
              onNotify={(msg) => setNotice(msg)}
            />
          ) : active === "Custos & Insumos" && permissions.canViewCosts ? (
            <CostAndSuppliesView
              orders={data.orders}
              records={data.records}
              machines={data.machines}
            />
          ) : active === "SaaS & White-Label" && permissions.canManageAccess ? (
            <SaasPlatformPanel
              branding={branding}
              tenants={saasTenants}
              machines={data.machines}
              accessProfiles={data.accessProfiles}
              fichasCount={fichasBom.length}
              saving={saving}
              activeTenantId={tenantCtx.activeTenantId}
              multiTenantDbActive={tenantCtx.multiTenantDbActive}
              onSaveBranding={handleSaveBranding}
              onSaveTenants={handleSaveTenants}
              onSwitchTenant={handleSwitchActiveTenant}
              onRefreshTenants={refreshPlatformTenants}
              onEnterSandbox={handleEnterSandbox}
              onExitSandbox={handleExitSandbox}
              onNavigate={navigate}
              onSeedFlexiblePackage={handleSeedFlexiblePackage}
            />
          ) : active === "Especificação ERP" && permissions.canManageAccess ? (
            <ErpHandoverSpecView branding={branding} />
          ) : active === "Cadastros" && permissions.canManageRegistries ? (
            <RegistryPanel
              kind={registryKind}
              onKind={setRegistryKind}
              values={registryKind !== "acessos" ? data.registries[registryKind] || [] : []}
              registries={data.registries}
              machines={data.machines}
              accessProfiles={data.accessProfiles}
              canManageAccess={permissions.canManageAccess}
              currentUserEmail={session.user.email}
              query={query}
              onQuery={setQuery}
              saving={saving}
              onSave={updateRegistry}
              onSaveMachine={updateMachine}
              onSaveAccessProfiles={updateAccessProfiles}
            />
          ) : (
            !["Visão geral", "Central de prazos", "Lançamentos", "Relatório diário", "Painel mensal", "Custos & Insumos", "SaaS & White-Label", "Especificação ERP", "Estoque Acabado"].includes(active) && (
              <section className="panel">
                <div className="panel-head">
                  {active === "Pedidos / OP" && (
                    <div className="tabs">
                      {["Todos ativos", "Aguardando", "Programado", "Em produção", "Finalizados"].map(item => (
                        <button
                          key={item}
                          className={filter === item ? "tab active" : "tab"}
                          onClick={() => {
                            setFilter(item);
                            setSelected(null);
                          }}
                        >
                          {item}
                          {item === "Finalizados" ? ` (${finishedOrders.length})` : ""}
                        </button>
                      ))}
                    </div>
                  )}

                  {active === "Programação PCP" && (
                    <>
                      <div className="tabs">
                        <button
                          className={pcpView === "Aguardando" ? "tab active" : "tab"}
                          onClick={() => {
                            setPcpView("Aguardando");
                            setPcpMachine("Todas");
                            setPcpCategory("Todas");
                            setSelected(null);
                          }}
                        >
                          Aguardando ({metrics.waiting})
                        </button>
                        <button
                          className={pcpView === "Programadas" ? "tab active" : "tab"}
                          onClick={() => {
                            setPcpView("Programadas");
                            setSelected(null);
                          }}
                        >
                          OPs programadas ({metrics.programmed})
                        </button>
                      </div>

                      {pcpView === "Aguardando" ? (
                        <div className="pcp-tools pcp-waiting-tools">
                          <label>
                            <span>Categoria</span>
                            <select value={pcpCategory} onChange={event => setPcpCategory(event.target.value as "Todas" | ProductCategory)}>
                              <option value="Todas">Todas as categorias</option>
                              {PRODUCT_CATEGORIES.map(item => (
                                <option key={item.value} value={item.value}>
                                  {item.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button className="pcp-print" onClick={printWaitingQueue} disabled={!pcpQueue.length}>
                            ▣ Imprimir fila
                          </button>
                          <b>{pcpQueue.length} pedido(s) no filtro</b>
                        </div>
                      ) : (
                        <div className="pcp-tools">
                          <label>
                            <span>Máquina</span>
                            <select
                              value={pcpMachine}
                              onChange={event => {
                                setPcpMachine(event.target.value);
                                setSelected(null);
                              }}
                            >
                              <option value="Todas">Todas as máquinas</option>
                              {data.machines.map(machine => (
                                <option key={machine.id} value={machine.id}>
                                  {machine.name} · {machine.setor}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Categoria</span>
                            <select value={pcpCategory} onChange={event => setPcpCategory(event.target.value as "Todas" | ProductCategory)}>
                              <option value="Todas">Todas as categorias</option>
                              {PRODUCT_CATEGORIES.map(item => (
                                <option key={item.value} value={item.value}>
                                  {item.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Ordenar fila</span>
                            <select value={pcpSort} onChange={event => setPcpSort(event.target.value as "Data" | "Manual")}>
                              <option value="Data">Pedido mais antigo primeiro</option>
                              <option value="Manual">Sequência manual</option>
                            </select>
                          </label>
                          <button className="pcp-print" onClick={printPcpQueue} disabled={pcpMachine === "Todas"}>
                            ▣ Imprimir fila
                          </button>
                          <b>{pcpQueue.length} pedido(s) no filtro</b>
                        </div>
                      )}
                    </>
                  )}

                  {active === "Produção" && (
                    <label className="machine-filter">
                      <span>Máquina</span>
                      <select value={machineFilter} onChange={event => setMachineFilter(event.target.value)}>
                        <option value="Todas">
                          {permissions.lockedSector ? `Todas (${permissions.lockedSector})` : "Todas as máquinas"}
                        </option>
                        {scopedMachines.map(machine => (
                          <option key={machine.id} value={machine.id}>
                            {machine.name} · {machine.setor}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {active === "Relatórios" && (
                    <div className="report-filters">
                      <label>
                        <span>De</span>
                        <input type="date" value={reportStart} onChange={event => setReportStart(event.target.value)} />
                      </label>
                      <label>
                        <span>Até</span>
                        <input type="date" value={reportEnd} onChange={event => setReportEnd(event.target.value)} />
                      </label>
                      <label>
                        <span>Máquina</span>
                        <select value={reportMachine} onChange={event => setReportMachine(event.target.value)}>
                          <option value="Todas">Todas</option>
                          {data.machines.map(machine => (
                            <option key={machine.id} value={machine.id}>
                              {machine.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Operador</span>
                        <select value={reportOperator} onChange={event => setReportOperator(event.target.value)}>
                          <option value="Todos">Todos</option>
                          {data.operators.map(operator => (
                            <option key={operator}>{operator}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}

                  <label className="search">
                    <Search size={14} />
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar pedido, OP, cliente ou produto" />
                  </label>
                </div>

                {error ? (
                  <div className="state error">
                    <strong>Falha na sincronização</strong>
                    <span>{error}</span>
                    <button className="secondary" onClick={refresh}>
                      Tentar novamente
                    </button>
                  </div>
                ) : loading ? (
                  <div className="state">
                    <span className="spinner" />
                    <strong>Carregando dados reais do Supabase...</strong>
                  </div>
                ) : active === "Relatórios" ? (
                  <ProductionReport
                    records={reportRecords}
                    orders={data.orders}
                    machines={data.machines}
                    onEdit={setSelectedRecord}
                    onDelete={permissions.canDeleteProduction ? deleteProductionRecord : undefined}
                  />
                ) : active === "Programação PCP" && pcpView === "Programadas" ? (
                  <>
                    <PcpCategorySummary items={pcpCategorySummary} />
                    <PcpQueueTable
                      orders={pcpQueue}
                      machines={data.machines}
                      records={data.records}
                      selectedMachine={pcpMachine}
                      sortMode={pcpSort}
                      saving={saving}
                      onMove={movePcpOrder}
                      onOpen={order => openOrderDrawer(order, "resumo")}
                    />
                  </>
                ) : (
                  <>
                    {active === "Programação PCP" && pcpView === "Aguardando" && <PcpCategorySummary items={pcpCategorySummary} />}
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Pedido / OP</th>
                            <th>Cliente e produto</th>
                            <th>Qtd. pedido</th>
                            <th>Status atual</th>
                            <th>Produzido por setor</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map(order => (
                            <OrderRow key={order.id} order={order} totals={data.totals.get(order.id) || {}} onOpen={() => openOrderDrawer(order, "resumo")} />
                          ))}
                        </tbody>
                      </table>
                      {!visible.length && <div className="empty">Nenhum pedido encontrado nesta visualização.</div>}
                    </div>
                  </>
                )}

                {!loading && !error && (
                  <footer className="panel-foot">
                    <span>
                      {active === "Relatórios"
                        ? `${reportRecords.length} apontamento(s) · ${kg(
                            reportRecords.reduce((sum, item) => sum + number(item.qtdProduzido), 0)
                          )} produzidos`
                        : `Mostrando ${visible.length} pedido(s) ${
                            filter === "Finalizados" ? "concluído(s), mais recentes primeiro" : "em ordem crescente de data"
                          }`}
                    </span>
                    <span>
                      {active === "Relatórios"
                        ? "Edição protegida contra alterações simultâneas"
                        : active === "Programação PCP"
                        ? pcpView === "Programadas"
                          ? "Selecione uma OP para reprogramar"
                          : "Programação habilitada com confirmação"
                        : active === "Produção"
                        ? "Apontamento real habilitado"
                        : filter === "Finalizados"
                        ? "Histórico com opção de reabrir"
                        : "Edição e conclusão de OP habilitadas"}
                    </span>
                  </footer>
                )}
              </section>
            )
          )}
        </div>
      </section>

      {selected && (
        <div className="modal-backdrop" onMouseDown={() => !saving && setSelected(null)}>
          <article
            className={`drawer order-drawer ${drawerTab === "ficha" ? "wide" : ""}`}
            onMouseDown={e => e.stopPropagation()}
          >
            <button
              className="close"
              onClick={() => {
                setSelected(null);
                setEditing(false);
              }}
            >
              ×
            </button>
            <p className="eyebrow">
              PEDIDO {selected.numeroPedido || selected.id}
              {selected.statusEmissao === "EMITIDA" ? ` · EMITIDA REV. ${selected.revisaoAtual || "A"}` : ""}
            </p>
            <h2>{selected.numeroOp ? `OP ${selected.numeroOp}` : "OP não emitida"}</h2>
            <div className="drawer-client">
              <strong>{selected.cliente}</strong>
              <span>{selected.descricaoItem}</span>
            </div>
            <div className="drawer-grid">
              <div>
                <small>Data do pedido</small>
                <strong>{date(selected.data)}</strong>
              </div>
              <div>
                <small>Quantidade</small>
                <strong>{kg(number(selected.quantidade))}</strong>
              </div>
              <div>
                <small>Status</small>
                <strong>{selected.statusProducao || "Sem status"}</strong>
              </div>
              <div>
                <small>Categoria</small>
                <strong>{categoryLabel(selected)}</strong>
              </div>
            </div>

            {!editing && (
              <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-100 border border-slate-200">
                {(permissions.role !== "SETOR" || active === "Produção" || active === "Lançamentos") && (
                  <button
                    type="button"
                    onClick={() => setDrawerTab("resumo")}
                    className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                      drawerTab === "resumo"
                        ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {permissions.role === "SETOR" ? "Apontamento de Produção" : "Resumo & Operação"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("ficha");
                    syncSheetDependencies();
                  }}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                    drawerTab === "ficha"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {permissions.role === "SETOR" ? "Ficha Técnica do Setor & Impressão" : "Ficha Técnica por Setor & Impressão"}
                </button>
              </div>
            )}

            {drawerTab === "ficha" && !editing ? (
              <OpTechnicalSheetPanel
                order={selected}
                allOrders={data.orders}
                machines={data.machines}
                fichasBom={fichasBom}
                insumos={insumosList}
                records={data.records}
                totals={data.totals}
                paletes={data.paletes}
                permissions={permissions}
                userDisplayName={session.user.name || session.user.email}
                focusSector={drawerFocusSector}
                saving={saving}
                onSaveOrder={saveOrderTechnicalSheet}
                onShowNotice={(msg, isErr) => {
                  if (isErr) {
                    setNotice(msg);
                  } else {
                    setNotice(msg);
                  }
                }}
              />
            ) : (
              <>
                {active === "Programação PCP" && selected.maquinaId && (
                  <div className="current-programming">
                    <span>Programação atual</span>
                    <strong>{data.machines.find(machine => machine.id === selected.maquinaId)?.name || selected.maquinaId}</strong>
                    <small>{data.machines.find(machine => machine.id === selected.maquinaId)?.setor || "Setor não identificado"}</small>
                  </div>
                )}

                <section className="drawer-sectors">
                  <h3>Quantidade produzida por setor</h3>
                  <div className="sector-list">
                    {["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA", "CORTE"].map(sector => {
                      const value = getOrderSectorTotal(selected, sector, data.totals, data.records, data.machines);
                      return (
                        <div key={sector}>
                          <span>{sector}</span>
                          <strong className={value ? "has-value" : ""}>{value ? kg(value) : "—"}</strong>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {editing && permissions.canManageOrders ? (
                  <EditOrderForm
                    order={selected}
                    clients={data.clients}
                    products={data.products}
                    materials={data.materials}
                    saving={saving}
                    onSave={updateOrder}
                    onCancel={() => setEditing(false)}
                  />
                ) : active === "Programação PCP" && permissions.canProgramPcp ? (
                  <ProgrammingForm
                    order={selected}
                    machines={data.machines}
                    saving={saving}
                    onSave={programOrder}
                    onReturnToWaiting={returnOrderToWaiting}
                  />
                ) : active === "Produção" || active === "Lançamentos" ? (
                  <ProductionForm
                    order={selected}
                    machine={data.machines.find(machine => machine.id === selected.maquinaId)}
                    records={data.records.filter(record => record.idPedido === selected.id && record.maquinaId === selected.maquinaId)}
                    operators={data.operators}
                    saving={saving}
                    onSave={registerProduction}
                    onEditRecord={permissions.canEditProduction ? setSelectedRecord : undefined}
                  />
                ) : permissions.canManageOrders ? (
                  <OrderManagement
                    order={selected}
                    records={data.records}
                    machines={data.machines}
                    saving={saving}
                    onEdit={() => setEditing(true)}
                    onFinish={closure => changeOrderState(selected, "finish", closure)}
                    onReopen={closure => changeOrderState(selected, "reopen", closure)}
                    onOpenTechnicalClosure={order => setTechnicalClosureOrder(order)}
                  />
                ) : null}
              </>
            )}
          </article>
        </div>
      )}

      {newOrderOpen && (
        <div className="modal-backdrop" onMouseDown={() => !saving && setNewOrderOpen(false)}>
          <article className="drawer order-drawer" onMouseDown={e => e.stopPropagation()}>
            <button className="close" aria-label="Fechar cadastro" onClick={() => setNewOrderOpen(false)}>
              ×
            </button>
            <p className="eyebrow">CADASTRO</p>
            <h2>Novo pedido</h2>
            <p className="drawer-client">Cadastre o pedido agora. O número da OP pode ser informado depois, na etapa de emissão.</p>
            <NewOrderForm
              clients={data.clients}
              products={data.products}
              materials={data.materials}
              saving={saving}
              onSave={registerOrder}
              onCancel={() => setNewOrderOpen(false)}
            />
          </article>
        </div>
      )}

      {selectedRecord && (
        <div className="modal-backdrop" onMouseDown={() => !saving && setSelectedRecord(null)}>
          <article className="drawer" onMouseDown={event => event.stopPropagation()}>
            <button className="close" onClick={() => setSelectedRecord(null)}>
              ×
            </button>
            <p className="eyebrow">CORREÇÃO CONTROLADA</p>
            <h2>Editar apontamento</h2>
            <p className="drawer-client">Corrija os dados informados ou exclua este apontamento em caso de duplicidade.</p>
            <EditProductionForm
              record={selectedRecord}
              operators={data.operators}
              machines={data.machines}
              saving={saving}
              onSave={editProduction}
              onDelete={permissions.canDeleteProduction ? deleteProductionRecord : undefined}
              onCancel={() => setSelectedRecord(null)}
            />
          </article>
        </div>
      )}

      <DatabaseMigrationModal
        isOpen={migrationOpen}
        onClose={() => setMigrationOpen(false)}
      />

      <ContingencyDbModal
        isOpen={contingencyModalOpen}
        onClose={() => setContingencyModalOpen(false)}
        onContingencyEnter={setSession}
        onConnectionChanged={() => {
          invalidateApiMemoryCache();
          void refresh();
        }}
        currentUserEmail={session.user.email}
      />

      {technicalClosureOrder && (
        <TechnicalClosureModal
          order={technicalClosureOrder}
          records={data.records}
          machines={data.machines}
          updatedAtSource={rows.find(row => row.key === `pedido:${technicalClosureOrder.id}`)?.updated_at}
          onClose={() => setTechnicalClosureOrder(null)}
          onCompleted={updatedOrder => {
            upsertLocalRow(`pedido:${updatedOrder.id}`, updatedOrder);
            setSelected(updatedOrder);
            setTechnicalClosureOrder(updatedOrder);
          }}
          onShowNotification={(msg, type) => {
            if (type === "success") {
              setNotice(msg);
            } else {
              setError(msg);
            }
          }}
        />
      )}
    </main>
  );
}
