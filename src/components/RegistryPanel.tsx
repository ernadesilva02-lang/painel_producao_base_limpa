import React, { useState, FormEvent, useRef, useEffect, useMemo } from "react";
import {
  RegistryKind,
  RegistryData,
  Machine,
  SECTORS,
  Sector,
  UserAccessProfile,
  UserRole,
} from "../types/forpack";
import {
  ROLE_LABELS,
  getSuggestedSectorAccounts,
  isDefaultAdminEmail,
  normalizeEmail,
} from "../services/accessControl";
import { getActiveTenantBranding } from "../services/tenantService";
import {
  Users,
  Building2,
  Package,
  Layers,
  Factory,
  Search,
  Plus,
  Pencil,
  Check,
  X,
  ShieldCheck,
  AlertCircle,
  UserCog,
  Trash2,
  Sparkles,
} from "lucide-react";

export type RegistryTab = RegistryKind | "acessos";

export const REGISTRY_LABELS: Record<RegistryKind, string> = {
  operadores: "Operadores",
  clientes: "Clientes",
  produtos: "Produtos",
  materiais: "Materiais",
  maquinas: "Máquinas",
};

export const SINGULAR_LABELS: Record<RegistryKind, string> = {
  operadores: "operador",
  clientes: "cliente",
  produtos: "produto",
  materiais: "material",
  maquinas: "máquina",
};

const KIND_ICONS: Record<RegistryKind, React.ComponentType<{ size?: number; className?: string }>> = {
  operadores: Users,
  clientes: Building2,
  produtos: Package,
  materiais: Layers,
  maquinas: Factory,
};

// Cores temáticas para cada setor industrial
const SECTOR_BADGE_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  EXTRUSÃO: { bg: "#fef3c7", text: "#92400e", border: "#fde68a" },
  IMPRESSÃO: { bg: "#f3e8ff", text: "#6b21a8", border: "#e9d5ff" },
  LAMINAÇÃO: { bg: "#e0f2fe", text: "#0369a1", border: "#bae6fd" },
  REBOBINADEIRA: { bg: "#dcfce7", text: "#166534", border: "#bbf7d0" },
  CORTE: { bg: "#ffe4e6", text: "#9f1239", border: "#fecdd3" },
};

function getSectorStyle(setor: string) {
  const norm = (setor || "").toUpperCase().trim();
  return SECTOR_BADGE_STYLES[norm] || { bg: "#f1f5f9", text: "#334155", border: "#cbd5e1" };
}

export function RegistryPanel({
  kind,
  onKind,
  values,
  registries,
  machines = [],
  accessProfiles = [],
  canManageAccess = false,
  currentUserEmail = "",
  query,
  onQuery,
  saving,
  onSave,
  onSaveMachine,
  onSaveAccessProfiles,
}: {
  kind: RegistryTab;
  onKind: (kind: RegistryTab) => void;
  values: string[];
  registries?: RegistryData;
  machines?: Machine[];
  accessProfiles?: UserAccessProfile[];
  canManageAccess?: boolean;
  currentUserEmail?: string;
  query: string;
  onQuery: (value: string) => void;
  saving: boolean;
  onSave: (kind: RegistryKind, previousValue: string | null, nextValue: string) => Promise<void>;
  onSaveMachine?: (previousId: string | null, machine: { id?: string; name: string; setor: string }) => Promise<void>;
  onSaveAccessProfiles?: (profiles: UserAccessProfile[]) => Promise<void>;
}) {
  // Estado para cadastros genéricos (operadores, clientes, produtos, materiais)
  const [newValue, setNewValue] = useState("");
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  // Estado para cadastro de máquinas
  const [newMachineName, setNewMachineName] = useState("");
  const [newMachineSetor, setNewMachineSetor] = useState<string>("EXTRUSÃO");
  const [newMachineId, setNewMachineId] = useState("");
  const [selectedSectorFilter, setSelectedSectorFilter] = useState<string>("TODOS");

  const [editingMachineId, setEditingMachineId] = useState<string | null>(null);
  const [editMachineName, setEditMachineName] = useState("");
  const [editMachineSetor, setEditMachineSetor] = useState<string>("EXTRUSÃO");

  // Estado para gestão de acessos & setores
  const [newAccEmail, setNewAccEmail] = useState("");
  const [newAccName, setNewAccName] = useState("");
  const [newAccRole, setNewAccRole] = useState<UserRole>("SETOR");
  const [newAccSetor, setNewAccSetor] = useState<Sector>("EXTRUSÃO");

  const [editingAccEmail, setEditingAccEmail] = useState<string | null>(null);
  const [editAccName, setEditAccName] = useState("");
  const [editAccRole, setEditAccRole] = useState<UserRole>("SETOR");
  const [editAccSetor, setEditAccSetor] = useState<Sector>("EXTRUSÃO");
  const [editAccActive, setEditAccActive] = useState(true);

  const [localError, setLocalError] = useState("");
  const editInputRef = useRef<HTMLInputElement | null>(null);
  const editMachineInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingValue && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingValue]);

  useEffect(() => {
    if (editingMachineId && editMachineInputRef.current) {
      editMachineInputRef.current.focus();
      editMachineInputRef.current.select();
    }
  }, [editingMachineId]);

  // Filtros de busca para itens simples
  const filteredValues = values.filter(value =>
    value.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR"))
  );

  // Filtros de busca e setor para máquinas
  const filteredMachines = useMemo(() => {
    return machines.filter(m => {
      const q = query.trim().toLocaleLowerCase("pt-BR");
      const matchesQuery =
        !q ||
        m.name.toLocaleLowerCase("pt-BR").includes(q) ||
        m.setor.toLocaleLowerCase("pt-BR").includes(q) ||
        m.id.toLocaleLowerCase("pt-BR").includes(q);

      const matchesSector =
        selectedSectorFilter === "TODOS" ||
        m.setor.toUpperCase().trim() === selectedSectorFilter.toUpperCase().trim();

      return matchesQuery && matchesSector;
    });
  }, [machines, query, selectedSectorFilter]);

  const filteredAccessProfiles = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("pt-BR");
    return [...accessProfiles]
      .sort((a, b) => {
        const order: Record<string, number> = { ADMIN: 0, PCP: 1, EXPEDICAO: 2, SETOR: 3 };
        return (order[a.role] ?? 9) - (order[b.role] ?? 9) || a.email.localeCompare(b.email, "pt-BR");
      })
      .filter(p => {
        if (!q) return true;
        return (
          p.email.toLowerCase().includes(q) ||
          (p.name || "").toLocaleLowerCase("pt-BR").includes(q) ||
          (p.setor || "").toLocaleLowerCase("pt-BR").includes(q) ||
          ROLE_LABELS[p.role].toLocaleLowerCase("pt-BR").includes(q)
        );
      });
  }, [accessProfiles, query]);

  const activeTenantSlug = getActiveTenantBranding().slug;
  const suggestedSectorAccounts = useMemo(
    () => getSuggestedSectorAccounts(activeTenantSlug),
    [activeTenantSlug]
  );

  const missingSuggestedCount = useMemo(() => {
    const existing = new Set(accessProfiles.map(p => normalizeEmail(p.email)));
    return suggestedSectorAccounts.filter(s => !existing.has(normalizeEmail(s.email))).length;
  }, [accessProfiles, suggestedSectorAccounts]);

  const selectKind = (next: RegistryTab) => {
    onKind(next);
    onQuery("");
    setNewValue("");
    setEditingValue(null);
    setEditingMachineId(null);
    setEditingAccEmail(null);
    setLocalError("");
  };

  // Handler de adição de itens simples
  const handleAddSimple = async (event: FormEvent) => {
    event.preventDefault();
    const clean = newValue.trim();
    if (!clean || saving) return;

    if (values.some(v => v.toLocaleLowerCase("pt-BR") === clean.toLocaleLowerCase("pt-BR"))) {
      setLocalError(`O item "${clean}" já existe neste cadastro.`);
      return;
    }

    setLocalError("");
    if (kind === "maquinas" || kind === "acessos") return;
    await onSave(kind, null, clean);
    setNewValue("");
  };

  // Handler de edição de itens simples
  const handleStartEditSimple = (val: string) => {
    setEditingValue(val);
    setEditValue(val);
    setLocalError("");
  };

  const handleCancelEditSimple = () => {
    setEditingValue(null);
    setEditValue("");
    setLocalError("");
  };

  const handleSaveEditSimple = async (event?: FormEvent) => {
    if (event) event.preventDefault();
    const clean = editValue.trim();
    if (!editingValue || !clean || saving) return;

    if (clean === editingValue) {
      setEditingValue(null);
      return;
    }

    if (values.some(v => v !== editingValue && v.toLocaleLowerCase("pt-BR") === clean.toLocaleLowerCase("pt-BR"))) {
      setLocalError(`Já existe outro item com o nome "${clean}".`);
      return;
    }

    setLocalError("");
    if (kind === "maquinas" || kind === "acessos") return;
    await onSave(kind, editingValue, clean);
    setEditingValue(null);
  };

  // Handler de adição de máquinas
  const handleAddMachine = async (event: FormEvent) => {
    event.preventDefault();
    const nameClean = newMachineName.trim();
    const setorClean = (newMachineSetor || "EXTRUSÃO").trim().toUpperCase();
    const customIdClean = newMachineId.trim().toUpperCase();

    if (!nameClean || saving) return;

    // Valida duplicidade de nome
    if (machines.some(m => m.name.toLocaleLowerCase("pt-BR") === nameClean.toLocaleLowerCase("pt-BR"))) {
      setLocalError(`Já existe uma máquina cadastrada com o nome "${nameClean}".`);
      return;
    }

    // Valida duplicidade de ID se fornecido
    if (customIdClean && machines.some(m => m.id.toUpperCase() === customIdClean)) {
      setLocalError(`O código/ID "${customIdClean}" já está em uso por outra máquina.`);
      return;
    }

    setLocalError("");
    if (onSaveMachine) {
      await onSaveMachine(null, {
        id: customIdClean || undefined,
        name: nameClean,
        setor: setorClean,
      });
      setNewMachineName("");
      setNewMachineId("");
    }
  };

  // Handler de edição de máquinas
  const handleStartEditMachine = (machine: Machine) => {
    setEditingMachineId(machine.id);
    setEditMachineName(machine.name);
    setEditMachineSetor(machine.setor || "EXTRUSÃO");
    setLocalError("");
  };

  const handleCancelEditMachine = () => {
    setEditingMachineId(null);
    setEditMachineName("");
    setLocalError("");
  };

  const handleSaveEditMachine = async (event?: FormEvent) => {
    if (event) event.preventDefault();
    const cleanName = editMachineName.trim();
    const cleanSetor = (editMachineSetor || "EXTRUSÃO").trim().toUpperCase();

    if (!editingMachineId || !cleanName || saving) return;

    const current = machines.find(m => m.id === editingMachineId);
    if (current && current.name === cleanName && current.setor === cleanSetor) {
      setEditingMachineId(null);
      return;
    }

    if (
      machines.some(
        m => m.id !== editingMachineId && m.name.toLocaleLowerCase("pt-BR") === cleanName.toLocaleLowerCase("pt-BR")
      )
    ) {
      setLocalError(`Já existe outra máquina cadastrada com o nome "${cleanName}".`);
      return;
    }

    setLocalError("");
    if (onSaveMachine) {
      await onSaveMachine(editingMachineId, {
        name: cleanName,
        setor: cleanSetor,
      });
      setEditingMachineId(null);
    }
  };

  // Handlers de Acessos & Setores
  const handleAddAccess = async (event: FormEvent) => {
    event.preventDefault();
    if (!onSaveAccessProfiles || saving) return;
    const emailClean = normalizeEmail(newAccEmail);
    if (!emailClean || !emailClean.includes("@")) {
      setLocalError(`Informe um e-mail válido (ex.: extrusao@${getActiveTenantBranding().slug || "fabrica"}.local).`);
      return;
    }
    if (accessProfiles.some(p => normalizeEmail(p.email) === emailClean)) {
      setLocalError(`O e-mail "${emailClean}" já está cadastrado na lista de acessos.`);
      return;
    }

    const nextItem: UserAccessProfile = {
      email: emailClean,
      name: newAccName.trim() || undefined,
      role: isDefaultAdminEmail(emailClean) ? "ADMIN" : newAccRole,
      setor: newAccRole === "SETOR" ? newAccSetor : undefined,
      ativo: true,
      updatedAt: new Date().toISOString(),
    };

    setLocalError("");
    await onSaveAccessProfiles([...accessProfiles, nextItem]);
    setNewAccEmail("");
    setNewAccName("");
  };

  const handleSeedSuggestedAccounts = async () => {
    if (!onSaveAccessProfiles || saving) return;
    const existing = new Set(accessProfiles.map(p => normalizeEmail(p.email)));
    const now = new Date().toISOString();
    const additions: UserAccessProfile[] = suggestedSectorAccounts.filter(
      s => !existing.has(normalizeEmail(s.email))
    ).map(s => ({ ...s, updatedAt: now }));

    if (additions.length === 0) return;
    setLocalError("");
    await onSaveAccessProfiles([...accessProfiles, ...additions]);
  };

  const handleStartEditAccess = (profile: UserAccessProfile) => {
    setEditingAccEmail(profile.email);
    setEditAccName(profile.name || "");
    setEditAccRole(profile.role);
    setEditAccSetor(profile.setor || "EXTRUSÃO");
    setEditAccActive(profile.ativo !== false);
    setLocalError("");
  };

  const handleSaveEditAccess = async (event?: FormEvent) => {
    if (event) event.preventDefault();
    if (!onSaveAccessProfiles || !editingAccEmail || saving) return;
    const targetEmail = normalizeEmail(editingAccEmail);
    const isProtectedAdmin = isDefaultAdminEmail(targetEmail);

    const updated = accessProfiles.map(p =>
      normalizeEmail(p.email) === targetEmail
        ? {
            ...p,
            name: editAccName.trim() || undefined,
            role: isProtectedAdmin ? "ADMIN" : editAccRole,
            setor: editAccRole === "SETOR" && !isProtectedAdmin ? editAccSetor : undefined,
            ativo: isProtectedAdmin ? true : editAccActive,
            updatedAt: new Date().toISOString(),
          }
        : p
    );

    setLocalError("");
    await onSaveAccessProfiles(updated);
    setEditingAccEmail(null);
  };

  const handleDeleteAccess = async (email: string) => {
    if (!onSaveAccessProfiles || saving) return;
    const target = normalizeEmail(email);
    if (isDefaultAdminEmail(target) || target === normalizeEmail(currentUserEmail)) {
      setLocalError("Não é possível remover o administrador principal ou o usuário atualmente logado.");
      return;
    }
    const updated = accessProfiles.filter(p => normalizeEmail(p.email) !== target);
    setLocalError("");
    await onSaveAccessProfiles(updated);
  };

  const ActiveIcon = kind === "acessos" ? UserCog : KIND_ICONS[kind];
  const activeTitle = kind === "acessos" ? "Acessos & Setores" : REGISTRY_LABELS[kind];

  return (
    <section className="registry-layout">
      {/* Sidebar de tipos de cadastro */}
      <aside className="registry-nav">
        <div className="registry-nav-head">
          <p className="eyebrow">TIPOS DE CADASTRO</p>
          <span className="registry-nav-subtitle">Listas base do sistema</span>
        </div>

        <div className="registry-nav-list">
          {(Object.keys(REGISTRY_LABELS) as RegistryKind[]).map(item => {
            const IconComponent = KIND_ICONS[item];
            const count =
              item === "maquinas"
                ? machines.length
                : registries
                ? registries[item]?.length ?? 0
                : item === kind
                ? values.length
                : 0;
            const isActive = kind === item;

            return (
              <button
                key={item}
                type="button"
                className={`registry-nav-btn ${isActive ? "active" : ""}`}
                onClick={() => selectKind(item)}
              >
                <div className="registry-nav-btn-icon">
                  <IconComponent size={16} />
                </div>
                <div className="registry-nav-btn-text">
                  <strong>{REGISTRY_LABELS[item]}</strong>
                </div>
                <span className="registry-nav-btn-badge">{count}</span>
              </button>
            );
          })}

          {canManageAccess && (
            <button
              type="button"
              className={`registry-nav-btn ${kind === "acessos" ? "active" : ""}`}
              onClick={() => selectKind("acessos")}
            >
              <div className="registry-nav-btn-icon">
                <UserCog size={16} />
              </div>
              <div className="registry-nav-btn-text">
                <strong>Acessos & Setores</strong>
              </div>
              <span className="registry-nav-btn-badge">{accessProfiles.length}</span>
            </button>
          )}
        </div>

        <div className="registry-note">
          <div className="registry-note-title">
            <ShieldCheck size={16} className="text-emerald-600" />
            <strong>Alterações seguras</strong>
          </div>
          <p>
            {kind === "acessos"
              ? "Defina o perfil de cada e-mail aqui e crie a senha correspondente no painel Authentication do Supabase."
              : "A exclusão é bloqueada para proteger o histórico de ordens de produção, apontamentos e relatórios. Você pode editar os nomes e setores livremente."}
          </p>
        </div>
      </aside>

      {/* Painel Principal */}
      <div className="registry-main panel">
        {/* Cabeçalho */}
        <header className="registry-head">
          <div className="registry-head-info">
            <div className="registry-head-icon">
              <ActiveIcon size={20} />
            </div>
            <div>
              <p className="eyebrow">LISTA ATIVA</p>
              <h2>{activeTitle}</h2>
              <span className="registry-head-count">
                {kind === "acessos"
                  ? `${accessProfiles.length} perfil(is) configurado(s) · restrição por setor fabril`
                  : kind === "maquinas"
                  ? `${machines.length} máquina(s) disponível(is) nos formulários de apontamento e PCP`
                  : `${values.length} item(ns) disponível(is) nos formulários`}
              </span>
            </div>
          </div>

          <div className="registry-search">
            <Search size={15} className="registry-search-icon" />
            <input
              type="text"
              value={query}
              onChange={event => onQuery(event.target.value)}
              placeholder={
                kind === "acessos"
                  ? "Buscar por e-mail, perfil ou setor..."
                  : kind === "maquinas"
                  ? "Buscar por nome, setor ou código..."
                  : `Buscar em ${activeTitle.toLowerCase()}...`
              }
            />
            {query && (
              <button
                type="button"
                className="registry-search-clear"
                onClick={() => onQuery("")}
                title="Limpar busca"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </header>

        {/* GESTÃO DE ACESSOS & SETORES (APENAS ADMIN) */}
        {kind === "acessos" ? (
          <>
            <div className="px-5 py-3 bg-blue-50/70 border-b border-blue-100 flex items-center justify-between gap-3 flex-wrap text-xs text-slate-700">
              <span>
                <strong>Como funciona:</strong> crie o usuário e a senha em{" "}
                <strong>Supabase → Authentication → Users</strong> (com <em>Auto Confirm User</em>) e vincule o e-mail abaixo ao respectivo setor ou perfil.
              </span>
              {missingSuggestedCount > 0 && (
                <button
                  type="button"
                  onClick={handleSeedSuggestedAccounts}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-blue-200 hover:border-blue-400 text-blue-700 font-bold text-xs shadow-2xs transition cursor-pointer whitespace-nowrap"
                >
                  <Sparkles size={13} />
                  <span>Pré-cadastrar setores, PCP e Expedição</span>
                </button>
              )}
            </div>

            <div className="registry-add-wrap">
              <form className="registry-add" onSubmit={handleAddAccess}>
                <div className="flex-1 min-w-[210px] flex flex-col gap-1">
                  <label htmlFor="acc-new-email" className="registry-add-label">
                    E-mail de login (Supabase Auth) *
                  </label>
                  <input
                    id="acc-new-email"
                    type="email"
                    value={newAccEmail}
                    onChange={e => {
                      setNewAccEmail(e.target.value);
                      if (localError) setLocalError("");
                    }}
                    placeholder={`Ex: extrusao@${getActiveTenantBranding().slug || "fabrica"}.local`}
                    disabled={saving}
                    className="h-10 px-3.5 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>

                <div className="w-[180px] flex flex-col gap-1">
                  <label htmlFor="acc-new-name" className="registry-add-label">
                    Identificação
                  </label>
                  <input
                    id="acc-new-name"
                    type="text"
                    value={newAccName}
                    onChange={e => setNewAccName(e.target.value)}
                    placeholder="Ex: Setor Extrusão"
                    disabled={saving}
                    className="h-10 px-3 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>

                <div className="w-[175px] flex flex-col gap-1">
                  <label htmlFor="acc-new-role" className="registry-add-label">
                    Perfil *
                  </label>
                  <select
                    id="acc-new-role"
                    value={newAccRole}
                    onChange={e => setNewAccRole(e.target.value as UserRole)}
                    disabled={saving}
                    className="h-10 px-3 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 font-semibold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition cursor-pointer"
                  >
                    <option value="SETOR">Terminal de Setor</option>
                    <option value="EXPEDICAO">Expedição / Estoque</option>
                    <option value="PCP">PCP / Planejamento</option>
                    <option value="ADMIN">Administrador</option>
                  </select>
                </div>

                {newAccRole === "SETOR" && (
                  <div className="w-[165px] flex flex-col gap-1">
                    <label htmlFor="acc-new-setor" className="registry-add-label">
                      Setor permitido *
                    </label>
                    <select
                      id="acc-new-setor"
                      value={newAccSetor}
                      onChange={e => setNewAccSetor(e.target.value as Sector)}
                      disabled={saving}
                      className="h-10 px-3 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 font-semibold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition cursor-pointer"
                    >
                      {SECTORS.map(sec => (
                        <option key={sec} value={sec}>
                          {sec}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="submit"
                  className="primary-action registry-add-btn"
                  disabled={!newAccEmail.trim() || saving}
                >
                  <Plus size={15} strokeWidth={2.5} />
                  <span>{saving ? "Salvando..." : "Vincular acesso"}</span>
                </button>
              </form>

              {localError && (
                <div className="registry-error">
                  <AlertCircle size={14} />
                  <span>{localError}</span>
                </div>
              )}
            </div>

            <div className="registry-list">
              {filteredAccessProfiles.map(profile => {
                const isEditing = editingAccEmail === profile.email;
                const protectedAdmin = isDefaultAdminEmail(profile.email);
                const sectorStyle = profile.setor ? getSectorStyle(profile.setor) : null;

                return (
                  <div key={profile.email} className={`registry-row ${isEditing ? "editing" : ""}`}>
                    {isEditing ? (
                      <form className="w-full flex items-center gap-2.5 flex-wrap" onSubmit={handleSaveEditAccess}>
                        <span className="text-xs font-mono font-bold text-slate-700 bg-slate-100 px-2.5 py-1.5 rounded border border-slate-200">
                          {profile.email}
                        </span>
                        <input
                          type="text"
                          value={editAccName}
                          onChange={e => setEditAccName(e.target.value)}
                          placeholder="Identificação"
                          disabled={saving}
                          className="h-9 px-3 bg-white border border-blue-400 rounded-md text-[13px] text-slate-900 outline-none w-[170px]"
                        />
                        <select
                          value={protectedAdmin ? "ADMIN" : editAccRole}
                          onChange={e => setEditAccRole(e.target.value as UserRole)}
                          disabled={saving || protectedAdmin}
                          className="h-9 px-2 bg-white border border-blue-400 rounded-md text-[13px] font-bold text-slate-900 outline-none cursor-pointer"
                        >
                          <option value="SETOR">Terminal de Setor</option>
                          <option value="EXPEDICAO">Expedição / Estoque</option>
                          <option value="PCP">PCP / Planejamento</option>
                          <option value="ADMIN">Administrador</option>
                        </select>
                        {!protectedAdmin && editAccRole === "SETOR" && (
                          <select
                            value={editAccSetor}
                            onChange={e => setEditAccSetor(e.target.value as Sector)}
                            disabled={saving}
                            className="h-9 px-2 bg-white border border-blue-400 rounded-md text-[13px] font-bold text-slate-900 outline-none cursor-pointer"
                          >
                            {SECTORS.map(sec => (
                              <option key={sec} value={sec}>
                                {sec}
                              </option>
                            ))}
                          </select>
                        )}
                        {!protectedAdmin && (
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 px-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editAccActive}
                              onChange={e => setEditAccActive(e.target.checked)}
                            />
                            <span>Ativo</span>
                          </label>
                        )}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <button type="submit" className="save-inline" disabled={saving}>
                            <Check size={14} strokeWidth={2.5} />
                            <span>Salvar</span>
                          </button>
                          <button
                            type="button"
                            className="cancel-inline"
                            onClick={() => setEditingAccEmail(null)}
                            disabled={saving}
                          >
                            <X size={14} strokeWidth={2.5} />
                            <span>Cancelar</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="registry-item-info flex-wrap">
                          <strong className="registry-item-name text-[14px] text-slate-900 font-bold">
                            {profile.name || profile.email}
                          </strong>
                          <span className="text-xs font-mono text-slate-500">
                            {profile.email}
                          </span>
                          <span className="text-xs text-slate-400">·</span>
                          <span
                            className="text-xs font-bold px-2 py-0.5 rounded border"
                            style={
                              profile.role === "SETOR" && sectorStyle
                                ? {
                                    backgroundColor: sectorStyle.bg,
                                    color: sectorStyle.text,
                                    borderColor: sectorStyle.border,
                                  }
                                : profile.role === "ADMIN"
                                ? { backgroundColor: "#eff6ff", color: "#1d4ed8", borderColor: "#bfdbfe" }
                                : profile.role === "EXPEDICAO"
                                ? { backgroundColor: "#ecfdf5", color: "#047857", borderColor: "#a7f3d0" }
                                : { backgroundColor: "#f8fafc", color: "#334155", borderColor: "#cbd5e1" }
                            }
                          >
                            {profile.role === "SETOR" && profile.setor
                              ? `SETOR · ${profile.setor}`
                              : ROLE_LABELS[profile.role]}
                          </span>
                          {profile.ativo === false && (
                            <span className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded">
                              Bloqueado
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            className="edit-inline"
                            onClick={() => handleStartEditAccess(profile)}
                            title={`Editar acesso de ${profile.email}`}
                          >
                            <Pencil size={13} strokeWidth={2.2} />
                            <span>Editar</span>
                          </button>
                          {!protectedAdmin && normalizeEmail(profile.email) !== normalizeEmail(currentUserEmail) && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteAccess(profile.email)}
                              disabled={saving}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition cursor-pointer"
                              title="Remover vínculo"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}

              {!filteredAccessProfiles.length && (
                <div className="registry-empty">
                  <UserCog size={32} className="registry-empty-icon text-slate-400" />
                  <strong>Nenhum perfil de acesso vinculado ainda</strong>
                  <p>
                    Você pode clicar em <strong>Pré-cadastrar 5 setores + PCP</strong> acima ou adicionar cada e-mail manualmente. Administradores padrão ({`ernadesilva02@gmail.com`}) já possuem acesso garantido.
                  </p>
                </div>
              )}
            </div>

            <footer className="panel-foot">
              <span>{filteredAccessProfiles.length} acesso(s) exibido(s)</span>
              <span>Admins: acesso total · PCP: operação sem custos · Expedição: estoque acabado · Setor: terminal restrito</span>
            </footer>
          </>
        ) : kind === "maquinas" ? (
          <>
            {/* Filtros rápidos por setor */}
            <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-100 bg-slate-50/70 overflow-x-auto">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">Setor:</span>
              <button
                type="button"
                onClick={() => setSelectedSectorFilter("TODOS")}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                  selectedSectorFilter === "TODOS"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-white text-slate-600 hover:bg-slate-200 border border-slate-200"
                }`}
              >
                Todos ({machines.length})
              </button>
              {SECTORS.map(sec => {
                const count = machines.filter(m => m.setor.toUpperCase().trim() === sec).length;
                const isSelected = selectedSectorFilter === sec;
                const style = getSectorStyle(sec);
                return (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setSelectedSectorFilter(sec)}
                    className="px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 border"
                    style={{
                      backgroundColor: isSelected ? style.text : "#ffffff",
                      color: isSelected ? "#ffffff" : style.text,
                      borderColor: style.border,
                    }}
                  >
                    <span>{sec}</span>
                    <span
                      className="px-1.5 py-0.2 rounded-full text-[10px] font-bold"
                      style={{
                        backgroundColor: isSelected ? "rgba(255,255,255,0.25)" : style.bg,
                        color: isSelected ? "#ffffff" : style.text,
                      }}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Formulário de Adição de Máquina */}
            <div className="registry-add-wrap">
              <form className="registry-add" onSubmit={handleAddMachine}>
                <div className="flex-1 min-w-[200px] flex flex-col gap-1">
                  <label htmlFor="machine-new-name" className="registry-add-label">
                    Nome da Máquina *
                  </label>
                  <input
                    id="machine-new-name"
                    type="text"
                    value={newMachineName}
                    onChange={e => {
                      setNewMachineName(e.target.value);
                      if (localError) setLocalError("");
                    }}
                    placeholder="Ex: REBOBINADEIRA 3, EF3 - CARNEVALLI..."
                    disabled={saving}
                    className="h-10 px-3.5 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>

                <div className="w-[180px] flex flex-col gap-1">
                  <label htmlFor="machine-new-setor" className="registry-add-label">
                    Setor Fabril *
                  </label>
                  <select
                    id="machine-new-setor"
                    value={newMachineSetor}
                    onChange={e => setNewMachineSetor(e.target.value)}
                    disabled={saving}
                    className="h-10 px-3 bg-white border border-slate-300 rounded-lg text-[13.5px] text-slate-900 font-semibold outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition cursor-pointer"
                  >
                    {SECTORS.map(sec => (
                      <option key={sec} value={sec}>
                        {sec}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="w-[150px] flex flex-col gap-1">
                  <label htmlFor="machine-new-id" className="registry-add-label">
                    Código / ID <span className="text-slate-400 font-normal">(Opcional)</span>
                  </label>
                  <input
                    id="machine-new-id"
                    type="text"
                    value={newMachineId}
                    onChange={e => {
                      setNewMachineId(e.target.value.toUpperCase());
                      if (localError) setLocalError("");
                    }}
                    placeholder="Ex: REB3"
                    disabled={saving}
                    className="h-10 px-3 bg-white border border-slate-300 rounded-lg text-[13.5px] uppercase font-mono text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition"
                  />
                </div>

                <button
                  type="submit"
                  className="primary-action registry-add-btn"
                  disabled={!newMachineName.trim() || saving}
                >
                  <Plus size={15} strokeWidth={2.5} />
                  <span>{saving ? "Salvando..." : "Adicionar Máquina"}</span>
                </button>
              </form>

              {localError && (
                <div className="registry-error">
                  <AlertCircle size={14} />
                  <span>{localError}</span>
                </div>
              )}
            </div>

            {/* Lista de Máquinas */}
            <div className="registry-list">
              {filteredMachines.map(machine => {
                const isEditing = editingMachineId === machine.id;
                const style = getSectorStyle(machine.setor);

                return (
                  <div key={machine.id} className={`registry-row ${isEditing ? "editing" : ""}`}>
                    {isEditing ? (
                      <form className="w-full flex items-center gap-3 flex-wrap" onSubmit={handleSaveEditMachine}>
                        <div className="flex-1 min-w-[200px]">
                          <input
                            ref={editMachineInputRef}
                            type="text"
                            value={editMachineName}
                            onChange={e => setEditMachineName(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === "Escape") handleCancelEditMachine();
                            }}
                            disabled={saving}
                            placeholder="Nome da máquina"
                            className="w-full h-9 px-3 bg-white border border-blue-400 rounded-md text-[13.5px] font-semibold text-slate-900 outline-none"
                          />
                        </div>

                        <div className="w-[170px]">
                          <select
                            value={editMachineSetor}
                            onChange={e => setEditMachineSetor(e.target.value)}
                            disabled={saving}
                            className="w-full h-9 px-2 bg-white border border-blue-400 rounded-md text-[13px] font-bold text-slate-900 outline-none cursor-pointer"
                          >
                            {SECTORS.map(sec => (
                              <option key={sec} value={sec}>
                                {sec}
                              </option>
                            ))}
                          </select>
                        </div>

                        <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2 py-1 rounded border border-slate-200">
                          ID: {machine.id}
                        </span>

                        <div className="flex items-center gap-1.5 ml-auto">
                          <button
                            type="submit"
                            className="save-inline"
                            disabled={!editMachineName.trim() || saving}
                            title="Salvar alteração (Enter)"
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>Salvar</span>
                          </button>
                          <button
                            type="button"
                            className="cancel-inline"
                            onClick={handleCancelEditMachine}
                            disabled={saving}
                            title="Cancelar (Esc)"
                          >
                            <X size={14} strokeWidth={2.5} />
                            <span>Cancelar</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="registry-item-info">
                          {/* Tag de Setor */}
                          <span
                            className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wide border flex-shrink-0"
                            style={{
                              backgroundColor: style.bg,
                              color: style.text,
                              borderColor: style.border,
                            }}
                          >
                            {machine.setor || "SEM SETOR"}
                          </span>

                          {/* Nome da Máquina */}
                          <strong className="registry-item-name text-[14px] text-slate-900 font-bold">
                            {machine.name}
                          </strong>

                          {/* Badge de ID único */}
                          <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200" title="Identificador único utilizado nas OPs e apontamentos">
                            ID: {machine.id}
                          </span>
                        </div>

                        <button
                          type="button"
                          className="edit-inline ml-auto"
                          onClick={() => handleStartEditMachine(machine)}
                          title={`Editar ${machine.name}`}
                        >
                          <Pencil size={13} strokeWidth={2.2} />
                          <span>Editar</span>
                        </button>
                      </>
                    )}
                  </div>
                );
              })}

              {!filteredMachines.length && (
                <div className="registry-empty">
                  <Factory size={32} className="registry-empty-icon text-slate-400" />
                  <strong>Nenhuma máquina encontrada</strong>
                  {query || selectedSectorFilter !== "TODOS" ? (
                    <p>
                      Nenhum registro corresponde aos filtros selecionados.{" "}
                      <button
                        type="button"
                        onClick={() => {
                          onQuery("");
                          setSelectedSectorFilter("TODOS");
                        }}
                      >
                        Limpar filtros
                      </button>
                    </p>
                  ) : (
                    <p>Cadastre a primeira máquina utilizando o formulário acima.</p>
                  )}
                </div>
              )}
            </div>

            {/* Rodapé de Máquinas */}
            <footer className="panel-foot">
              <span>
                {filteredMachines.length} de {machines.length} máquina(s) exibida(s)
              </span>
              <span>Edição de nome e setor habilitadas · integradas com PCP e Apontamentos</span>
            </footer>
          </>
        ) : (
          /* CADASTRO PADRÃO (OPERADORES, CLIENTES, PRODUTOS, MATERIAIS) */
          <>
            {/* Formulário de adição padrão */}
            <div className="registry-add-wrap">
              <form className="registry-add" onSubmit={handleAddSimple}>
                <div className="registry-add-input-wrap">
                  <label htmlFor="registry-new-item" className="registry-add-label">
                    Adicionar novo {SINGULAR_LABELS[kind]}
                  </label>
                  <input
                    id="registry-new-item"
                    type="text"
                    value={newValue}
                    onChange={event => {
                      setNewValue(event.target.value);
                      if (localError) setLocalError("");
                    }}
                    placeholder={`Digite o nome do novo ${SINGULAR_LABELS[kind]}...`}
                    disabled={saving}
                  />
                </div>
                <button
                  type="submit"
                  className="primary-action registry-add-btn"
                  disabled={!newValue.trim() || saving}
                >
                  <Plus size={15} strokeWidth={2.5} />
                  <span>{saving ? "Salvando..." : "Adicionar"}</span>
                </button>
              </form>

              {localError && (
                <div className="registry-error">
                  <AlertCircle size={14} />
                  <span>{localError}</span>
                </div>
              )}
            </div>

            {/* Lista de Registros Simples */}
            <div className="registry-list">
              {filteredValues.map(value => {
                const isEditing = editingValue === value;
                const initials = value.trim().slice(0, 2).toUpperCase() || "FP";

                return (
                  <div key={value} className={`registry-row ${isEditing ? "editing" : ""}`}>
                    {isEditing ? (
                      <form className="registry-edit-form" onSubmit={handleSaveEditSimple}>
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editValue}
                          onChange={event => setEditValue(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === "Escape") handleCancelEditSimple();
                          }}
                          disabled={saving}
                          placeholder="Nome do item"
                        />
                        <div className="registry-edit-actions">
                          <button
                            type="submit"
                            className="save-inline"
                            disabled={!editValue.trim() || saving}
                            title="Salvar alteração (Enter)"
                          >
                            <Check size={14} strokeWidth={2.5} />
                            <span>Salvar</span>
                          </button>
                          <button
                            type="button"
                            className="cancel-inline"
                            onClick={handleCancelEditSimple}
                            disabled={saving}
                            title="Cancelar (Esc)"
                          >
                            <X size={14} strokeWidth={2.5} />
                            <span>Cancelar</span>
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="registry-item-info">
                          <span className="registry-avatar">{initials}</span>
                          <strong className="registry-item-name">{value}</strong>
                        </div>
                        <button
                          type="button"
                          className="edit-inline"
                          onClick={() => handleStartEditSimple(value)}
                          title={`Editar ${value}`}
                        >
                          <Pencil size={13} strokeWidth={2.2} />
                          <span>Editar</span>
                        </button>
                      </>
                    )}
                  </div>
                );
              })}

              {!filteredValues.length && (
                <div className="registry-empty">
                  <ActiveIcon size={32} className="registry-empty-icon" />
                  <strong>Nenhum item encontrado</strong>
                  {query ? (
                    <p>
                      Nenhum registro corresponde a busca por &ldquo;{query}&rdquo;.{" "}
                      <button type="button" onClick={() => onQuery("")}>Limpar filtro</button>
                    </p>
                  ) : (
                    <p>Cadastre o primeiro item utilizando o formulário acima.</p>
                  )}
                </div>
              )}
            </div>

            {/* Rodapé Padrão */}
            <footer className="panel-foot">
              <span>
                {filteredValues.length} de {values.length} item(ns) exibido(s)
              </span>
              <span>Inclusão e edição habilitadas · exclusão bloqueada</span>
            </footer>
          </>
        )}
      </div>
    </section>
  );
}
