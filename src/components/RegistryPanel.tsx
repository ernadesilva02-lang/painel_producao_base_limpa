import React, { useState, FormEvent, useRef, useEffect, useMemo } from "react";
import { RegistryKind, RegistryData, Machine, SECTORS, Sector } from "../types/forpack";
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
  Cpu,
} from "lucide-react";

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
  query,
  onQuery,
  saving,
  onSave,
  onSaveMachine,
}: {
  kind: RegistryKind;
  onKind: (kind: RegistryKind) => void;
  values: string[];
  registries?: RegistryData;
  machines?: Machine[];
  query: string;
  onQuery: (value: string) => void;
  saving: boolean;
  onSave: (kind: RegistryKind, previousValue: string | null, nextValue: string) => Promise<void>;
  onSaveMachine?: (previousId: string | null, machine: { id?: string; name: string; setor: string }) => Promise<void>;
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

  const selectKind = (next: RegistryKind) => {
    onKind(next);
    onQuery("");
    setNewValue("");
    setEditingValue(null);
    setEditingMachineId(null);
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

  const ActiveIcon = KIND_ICONS[kind];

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
        </div>

        <div className="registry-note">
          <div className="registry-note-title">
            <ShieldCheck size={16} className="text-emerald-600" />
            <strong>Alterações seguras</strong>
          </div>
          <p>
            A exclusão é bloqueada para proteger o histórico de ordens de produção, apontamentos e relatórios. Você pode editar os nomes e setores livremente.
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
              <h2>{REGISTRY_LABELS[kind]}</h2>
              <span className="registry-head-count">
                {kind === "maquinas"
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
                kind === "maquinas"
                  ? "Buscar por nome, setor ou código..."
                  : `Buscar em ${REGISTRY_LABELS[kind].toLowerCase()}...`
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

        {/* CADASTRO DE MÁQUINAS */}
        {kind === "maquinas" ? (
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
