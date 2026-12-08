import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  Copy,
  FileCheck2,
  History,
  Layers,
  Lock,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import {
  FichaTecnica,
  Insumo,
  Machine,
  OpCorteExtrusaoTipo,
  OpExtrusaoCamadaConfig,
  OpExtrusaoCamadaId,
  OpExtrusoraPerfilId,
  OpFichaExtrusao,
  OpFichaLaminacao,
  OpFichaRebobinadeira,
  OpFichaSetores,
  OpFormulacaoItem,
  OpRevisaoSnapshot,
  OpTratamentoTipo,
  Order,
  PaleteRomaneio,
  Production,
  SECTORS,
  Sector,
  Totals,
} from "../types/forpack";
import { getOrderRouteSectorSummary, kg } from "../utils/formatters";
import { ResolvedPermissions } from "../services/accessControl";
import {
  CORTE_EXTRUSAO_LABELS,
  EXTRUSORA_PERFIS,
  TRATAMENTO_LABELS,
  applyExtrusoraPerfil,
  buildExtrusaoFromBom,
  calculateBatchWeightsKg,
  createInitialFichaSetores,
  detectExtrusoraPerfilFromMachine,
  findPreviousOrderWithSheet,
  getDefaultRotaByCategory,
  getEffectiveCamadasConfig,
  getFormulacaoSumPct,
  getLayerFormulacaoSumPct,
  getNextRevisionCode,
  recomputeFormulacaoWithLayers,
  validateExtrusaoForEmission,
} from "../services/opTechnicalSheetService";
import { printOpTechnicalSheets } from "../services/opPrintService";
import { PackagingTechnicalDrawing } from "./PackagingTechnicalDrawing";
import { ExtrusaoTechnicalDrawing } from "./ExtrusaoTechnicalDrawing";
import { RebobinadeiraTechnicalDrawing } from "./RebobinadeiraTechnicalDrawing";
import { ImpressaoTechnicalDrawing } from "./ImpressaoTechnicalDrawing";
import { LaminacaoTechnicalDrawing } from "./LaminacaoTechnicalDrawing";
import { calculateExtrusaoCoilLengthM } from "../services/extrusaoDrawingSvg";
import {
  calculateRebobinadeiraCoilMetrics,
  formatRebobinadeiraPesoMetragem,
  parseLegacyPesoOuMetragem,
} from "../services/rebobinadeiraDrawingSvg";
import { calculateLaminacaoLayerMetrics } from "../services/laminacaoDrawingSvg";

interface OpTechnicalSheetPanelProps {
  order: Order;
  allOrders: Order[];
  machines: Machine[];
  fichasBom: FichaTecnica[];
  insumos: Insumo[];
  records?: Production[];
  totals?: Map<string, Totals>;
  paletes?: PaleteRomaneio[];
  permissions: ResolvedPermissions;
  userDisplayName: string;
  focusSector?: Sector;
  saving: boolean;
  onSaveOrder: (updatedOrder: Order) => Promise<void>;
  onShowNotice?: (msg: string, isError?: boolean) => void;
}

export function OpTechnicalSheetPanel({
  order,
  allOrders,
  machines,
  fichasBom,
  insumos,
  records = [],
  totals,
  paletes = [],
  permissions,
  userDisplayName,
  focusSector,
  saving,
  onSaveOrder,
  onShowNotice,
}: OpTechnicalSheetPanelProps) {
  const isSectorOnly = permissions.role === "SETOR";
  const hidePct = isSectorOnly;
  const canEdit = !isSectorOnly;

  const [draftFicha, setDraftFicha] = useState<OpFichaSetores>(() =>
    order.fichaSetores
      ? JSON.parse(JSON.stringify(order.fichaSetores))
      : createInitialFichaSetores(order, fichasBom, insumos)
  );
  const [numeroOpDraft, setNumeroOpDraft] = useState(order.numeroOp || "");
  const [creatingRevision, setCreatingRevision] = useState(false);
  const [revisionReason, setRevisionReason] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [printingMode, setPrintingMode] = useState<"ALL" | Sector | null>(null);
  const [manualLengthOverride, setManualLengthOverride] = useState(false);
  const [manualRebLengthOverride, setManualRebLengthOverride] = useState(false);
  const [manualRebDiamOverride, setManualRebDiamOverride] = useState(false);

  const initialTab: Sector = useMemo(() => {
    const rota = draftFicha.setoresRota?.length ? draftFicha.setoresRota : getDefaultRotaByCategory(order.categoriaProduto);
    if (focusSector && rota.includes(focusSector)) return focusSector;
    if (focusSector) return focusSector;
    return rota[0] || "EXTRUSÃO";
  }, [focusSector, order.id]);

  const [activeSectorTab, setActiveSectorTab] = useState<Sector>(initialTab);

  // Sincroniza quando troca de OP ou setor focado
  useEffect(() => {
    const nextFicha = order.fichaSetores
      ? JSON.parse(JSON.stringify(order.fichaSetores))
      : createInitialFichaSetores(order, fichasBom, insumos);
    setDraftFicha(nextFicha);
    setNumeroOpDraft(order.numeroOp || "");
    setCreatingRevision(false);
    setRevisionReason("");
    setManualLengthOverride(false);
    setManualRebLengthOverride(false);
    setManualRebDiamOverride(false);

    const rota = nextFicha.setoresRota?.length ? nextFicha.setoresRota : getDefaultRotaByCategory(order.categoriaProduto);
    if (focusSector) {
      setActiveSectorTab(focusSector);
    } else if (!rota.includes(activeSectorTab)) {
      setActiveSectorTab(rota[0] || "EXTRUSÃO");
    }
  }, [order.id, order.fichaSetores, focusSector]);

  const isEmitted = order.statusEmissao === "EMITIDA";
  const isLocked = isSectorOnly || (isEmitted && !creatingRevision);
  const previousOrderMatch = useMemo(() => findPreviousOrderWithSheet(order, allOrders), [order, allOrders]);

  const assignedMachine = useMemo(
    () => machines.find(m => m.id === order.maquinaId) || null,
    [machines, order.maquinaId]
  );

  const extrusao: OpFichaExtrusao = draftFicha.extrusao || {
    pesoBatidaKg: 100,
    formulacao: [],
    tratamento: "SEM_TRATAMENTO",
    corteExtrusao: "SLIT",
  };

  const activeExtrusoraPerfil: OpExtrusoraPerfilId =
    extrusao.maquinaExtrusao ||
    ((extrusao.formulacao || []).length === 0
      ? detectExtrusoraPerfilFromMachine(assignedMachine)
      : "EF2");
  const camadasConfig: OpExtrusaoCamadaConfig[] = useMemo(
    () =>
      extrusao.camadasConfig && extrusao.camadasConfig.length > 0
        ? extrusao.camadasConfig
        : EXTRUSORA_PERFIS[activeExtrusoraPerfil].camadas.map(c => ({ ...c })),
    [extrusao.camadasConfig, activeExtrusoraPerfil]
  );
  const isCoex = camadasConfig.length > 1;
  const totalCamadasPct = useMemo(
    () => Math.round(camadasConfig.reduce((acc, c) => acc + (Number(c.proporcaoPct) || 0), 0) * 100) / 100,
    [camadasConfig]
  );

  const formulaSum = useMemo(() => getFormulacaoSumPct(extrusao.formulacao || []), [extrusao.formulacao]);
  const batchWeights = useMemo(
    () => calculateBatchWeightsKg(extrusao.formulacao || [], extrusao.pesoBatidaKg || 100),
    [extrusao.formulacao, extrusao.pesoBatidaKg]
  );
  const totalGlobalByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of batchWeights) {
      const key = (item.insumoId || item.insumoCodigo || item.insumoNome || "").trim().toUpperCase();
      if (!key) continue;
      const prev = map.get(key) || 0;
      map.set(key, Math.round((prev + (Number(item.percentual) || 0)) * 10000) / 10000);
    }
    return map;
  }, [batchWeights]);
  const formatGeralPct = (val: number): string => {
    const clean = Math.round(val * 100) / 100;
    const minDigits = clean > 0 && clean < 1 ? 2 : clean % 1 === 0 ? 0 : 1;
    return clean.toLocaleString("pt-BR", {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: 2,
    });
  };

  const draftOrderForValidation: Order = useMemo(
    () => ({
      ...order,
      numeroOp: numeroOpDraft.trim() || order.numeroOp,
      fichaSetores: draftFicha,
    }),
    [order, numeroOpDraft, draftFicha]
  );

  const emissionValidation = useMemo(
    () => validateExtrusaoForEmission(draftOrderForValidation),
    [draftOrderForValidation]
  );

  const extrusaoLengthCalc = useMemo(
    () =>
      calculateExtrusaoCoilLengthM({
        extrusao,
        descricaoItem: order.descricaoItem,
        material: order.material,
        observacaoPedido: order.observacao,
        categoriaProduto: order.categoriaProduto,
      }),
    [extrusao, order.descricaoItem, order.material, order.observacao, order.categoriaProduto]
  );

  const updateExtrusao = (patch: Partial<OpFichaExtrusao>) => {
    const isDirectLengthEdit = "comprimentoBobinaM" in patch;
    const isWeightEdit = "pesoBobinaKg" in patch;
    const affectsLength =
      isWeightEdit ||
      "larguraBobinaFinalMm" in patch ||
      "larguraBalaoMm" in patch ||
      "espessuraMicras" in patch ||
      "corteExtrusao" in patch ||
      "observacoes" in patch ||
      "formulacao" in patch;

    if (isDirectLengthEdit) {
      setManualLengthOverride(Boolean(patch.comprimentoBobinaM && patch.comprimentoBobinaM > 0));
    } else if (isWeightEdit) {
      setManualLengthOverride(false);
    }

    setDraftFicha(prev => {
      const currentExt: OpFichaExtrusao = prev.extrusao || {
        pesoBatidaKg: 100,
        formulacao: [],
        tratamento: "SEM_TRATAMENTO",
        corteExtrusao: "SLIT",
      };
      const merged: OpFichaExtrusao = {
        ...currentExt,
        ...patch,
      };

      if (!isDirectLengthEdit && affectsLength) {
        if (isWeightEdit && (!merged.pesoBobinaKg || merged.pesoBobinaKg <= 0)) {
          merged.comprimentoBobinaM = undefined;
        } else if (isWeightEdit || !manualLengthOverride || !merged.comprimentoBobinaM) {
          const calc = calculateExtrusaoCoilLengthM({
            extrusao: merged,
            descricaoItem: order.descricaoItem,
            material: order.material,
            observacaoPedido: order.observacao,
            categoriaProduto: order.categoriaProduto,
          });
          if (calc.comprimentoM !== null) {
            merged.comprimentoBobinaM = calc.comprimentoM;
          }
        }
      }

      return {
        ...prev,
        extrusao: merged,
      };
    });
  };

  const rebLegacyParsed = useMemo(
    () => parseLegacyPesoOuMetragem(draftFicha.rebobinadeira?.pesoOuMetragemBobina),
    [draftFicha.rebobinadeira?.pesoOuMetragemBobina]
  );

  const rebDisplayPesoKg =
    draftFicha.rebobinadeira?.pesoBobinaKg ?? rebLegacyParsed.pesoKg ?? undefined;
  const rebDisplayComprimentoM =
    draftFicha.rebobinadeira?.comprimentoBobinaM ?? rebLegacyParsed.comprimentoM ?? undefined;

  const rebobinadeiraCoilCalc = useMemo(
    () =>
      calculateRebobinadeiraCoilMetrics({
        rebobinadeira: draftFicha.rebobinadeira,
        extrusao,
        descricaoItem: order.descricaoItem,
        material: order.material,
        observacaoPedido: order.observacao,
        categoriaProduto: order.categoriaProduto,
      }),
    [
      draftFicha.rebobinadeira,
      extrusao,
      order.descricaoItem,
      order.material,
      order.observacao,
      order.categoriaProduto,
    ]
  );

  const laminacaoMetrics = useMemo(
    () =>
      calculateLaminacaoLayerMetrics({
        laminacao: draftFicha.laminacao,
        extrusao,
        impressao: draftFicha.impressao,
        descricaoItem: order.descricaoItem,
        material: order.material,
        observacaoPedido: order.observacao,
        categoriaProduto: order.categoriaProduto,
        quantidadePedidoKg: order.quantidade,
      }),
    [
      draftFicha.laminacao,
      extrusao,
      draftFicha.impressao,
      order.descricaoItem,
      order.material,
      order.observacao,
      order.categoriaProduto,
      order.quantidade,
    ]
  );

  const updateLaminacao = (patch: Partial<OpFichaLaminacao>) => {
    const isWeightEdit = "pesoBobinaKg" in patch;
    const isLengthEdit = "comprimentoBobinaM" in patch;

    setDraftFicha(prev => {
      const currentLam: OpFichaLaminacao = prev.laminacao || {};
      const currentExt: OpFichaExtrusao | undefined = prev.extrusao || extrusao;
      const currentImp = prev.impressao;

      const merged: OpFichaLaminacao = {
        ...currentLam,
        ...patch,
      };

      const calc = calculateLaminacaoLayerMetrics({
        laminacao: {
          ...merged,
          ...(isWeightEdit ? { comprimentoBobinaM: undefined } : {}),
          ...(isLengthEdit ? { pesoBobinaKg: undefined } : {}),
        },
        extrusao: currentExt,
        impressao: currentImp,
        descricaoItem: order.descricaoItem,
        material: order.material,
        observacaoPedido: order.observacao,
        categoriaProduto: order.categoriaProduto,
        quantidadePedidoKg: order.quantidade,
      });

      if (calc.gramaturaTotalGm2 > 0) {
        merged.gramaturaTotalGm2 = calc.gramaturaTotalGm2;
      } else {
        merged.gramaturaTotalGm2 = undefined;
      }

      if (isWeightEdit) {
        if (!merged.pesoBobinaKg || merged.pesoBobinaKg <= 0) {
          merged.comprimentoBobinaM = undefined;
        } else if (calc.comprimentoBobinaM !== null) {
          merged.comprimentoBobinaM = calc.comprimentoBobinaM;
        }
      } else if (isLengthEdit) {
        if (!merged.comprimentoBobinaM || merged.comprimentoBobinaM <= 0) {
          merged.pesoBobinaKg = undefined;
        } else if (calc.pesoBobinaKg !== null) {
          merged.pesoBobinaKg = calc.pesoBobinaKg;
        }
      } else if (merged.pesoBobinaKg && merged.pesoBobinaKg > 0 && calc.gramasPorMetroLinear) {
        merged.comprimentoBobinaM = Math.round(
          (merged.pesoBobinaKg * 1000) / calc.gramasPorMetroLinear
        );
      }

      return {
        ...prev,
        laminacao: merged,
      };
    });
  };

  const updateRebobinadeira = (patch: Partial<OpFichaRebobinadeira>) => {
    const isWeightEdit = "pesoBobinaKg" in patch;
    const isDirectLengthEdit = "comprimentoBobinaM" in patch;
    const isDirectDiamEdit = "diametroExternoMaxMm" in patch;
    const affectsGeometry =
      isWeightEdit ||
      isDirectLengthEdit ||
      "larguraFinalMm" in patch ||
      "diametroTubeteMm" in patch ||
      "observacoes" in patch;

    if (isDirectDiamEdit) {
      setManualRebDiamOverride(Boolean(patch.diametroExternoMaxMm && patch.diametroExternoMaxMm > 0));
    } else if (isWeightEdit || isDirectLengthEdit) {
      setManualRebDiamOverride(false);
    }

    if (isDirectLengthEdit) {
      setManualRebLengthOverride(Boolean(patch.comprimentoBobinaM && patch.comprimentoBobinaM > 0));
    } else if (isWeightEdit) {
      setManualRebLengthOverride(false);
    }

    setDraftFicha(prev => {
      const currentReb: OpFichaRebobinadeira = prev.rebobinadeira || {};
      const currentExt: OpFichaExtrusao | undefined = prev.extrusao || extrusao;
      const legacy = parseLegacyPesoOuMetragem(currentReb.pesoOuMetragemBobina);

      const merged: OpFichaRebobinadeira = {
        ...currentReb,
        ...patch,
      };

      if (!isWeightEdit && merged.pesoBobinaKg === undefined && legacy.pesoKg !== null && !isDirectLengthEdit) {
        merged.pesoBobinaKg = legacy.pesoKg;
      }

      if (isWeightEdit) {
        if (!merged.pesoBobinaKg || merged.pesoBobinaKg <= 0) {
          merged.comprimentoBobinaM = undefined;
          if (!manualRebDiamOverride) {
            merged.diametroExternoMaxMm = undefined;
          }
        } else {
          const calc = calculateRebobinadeiraCoilMetrics({
            rebobinadeira: { ...merged, comprimentoBobinaM: undefined },
            extrusao: currentExt,
            descricaoItem: order.descricaoItem,
            material: order.material,
            observacaoPedido: order.observacao,
            categoriaProduto: order.categoriaProduto,
          });
          if (calc.comprimentoM !== null) {
            merged.comprimentoBobinaM = calc.comprimentoM;
          }
          if (calc.diametroExternoMaxMm !== null) {
            merged.diametroExternoMaxMm = calc.diametroExternoMaxMm;
          }
        }
      } else if (isDirectLengthEdit) {
        if (!merged.comprimentoBobinaM || merged.comprimentoBobinaM <= 0) {
          if (!manualRebDiamOverride) {
            merged.diametroExternoMaxMm = undefined;
          }
        } else {
          const shouldBackfillWeight = !merged.pesoBobinaKg || merged.pesoBobinaKg <= 0;
          const calc = calculateRebobinadeiraCoilMetrics({
            rebobinadeira: { ...merged, pesoBobinaKg: undefined },
            extrusao: currentExt,
            descricaoItem: order.descricaoItem,
            material: order.material,
            observacaoPedido: order.observacao,
            categoriaProduto: order.categoriaProduto,
          });
          if (shouldBackfillWeight && calc.pesoKg !== null) {
            merged.pesoBobinaKg = calc.pesoKg;
          }
          if (calc.diametroExternoMaxMm !== null) {
            merged.diametroExternoMaxMm = calc.diametroExternoMaxMm;
          }
        }
      } else if (!isDirectDiamEdit && affectsGeometry) {
        if (merged.pesoBobinaKg && merged.pesoBobinaKg > 0 && !manualRebLengthOverride) {
          const calc = calculateRebobinadeiraCoilMetrics({
            rebobinadeira: { ...merged, comprimentoBobinaM: undefined },
            extrusao: currentExt,
            descricaoItem: order.descricaoItem,
            material: order.material,
            observacaoPedido: order.observacao,
            categoriaProduto: order.categoriaProduto,
          });
          if (calc.comprimentoM !== null) {
            merged.comprimentoBobinaM = calc.comprimentoM;
          }
          if (!manualRebDiamOverride && calc.diametroExternoMaxMm !== null) {
            merged.diametroExternoMaxMm = calc.diametroExternoMaxMm;
          }
        } else if (merged.comprimentoBobinaM && merged.comprimentoBobinaM > 0) {
          const calc = calculateRebobinadeiraCoilMetrics({
            rebobinadeira: { ...merged, pesoBobinaKg: undefined },
            extrusao: currentExt,
            descricaoItem: order.descricaoItem,
            material: order.material,
            observacaoPedido: order.observacao,
            categoriaProduto: order.categoriaProduto,
          });
          if (!merged.pesoBobinaKg && calc.pesoKg !== null) {
            merged.pesoBobinaKg = calc.pesoKg;
          }
          if (!manualRebDiamOverride && calc.diametroExternoMaxMm !== null) {
            merged.diametroExternoMaxMm = calc.diametroExternoMaxMm;
          }
        }
      }

      if (
        (merged.pesoBobinaKg && merged.pesoBobinaKg > 0) ||
        (merged.comprimentoBobinaM && merged.comprimentoBobinaM > 0)
      ) {
        merged.pesoOuMetragemBobina = formatRebobinadeiraPesoMetragem(merged);
      } else if (isWeightEdit || isDirectLengthEdit) {
        merged.pesoOuMetragemBobina = undefined;
      }

      return {
        ...prev,
        rebobinadeira: merged,
      };
    });
  };

  const toggleSectorInRoute = (sector: Sector) => {
    if (isLocked) return;
    setDraftFicha(prev => {
      const current = prev.setoresRota || [];
      const exists = current.includes(sector);
      const next = exists
        ? current.filter(s => s !== sector)
        : SECTORS.filter(s => current.includes(s) || s === sector);
      return {
        ...prev,
        setoresRota: next.length > 0 ? next : [sector],
      };
    });
  };

  const handleImportBom = () => {
    if (isLocked) return;
    const bom =
      fichasBom.find(f => f.categoriaProduto === order.categoriaProduto) ||
      fichasBom[0];
    if (!bom) {
      onShowNotice?.("Nenhuma ficha técnica padrão (BOM) encontrada.", true);
      return;
    }
    const nextExt = buildExtrusaoFromBom(bom, insumos);
    const targetPerfil = extrusao.maquinaExtrusao || activeExtrusoraPerfil;
    const targetCamadas =
      extrusao.camadasConfig && extrusao.camadasConfig.length > 0
        ? extrusao.camadasConfig
        : EXTRUSORA_PERFIS[targetPerfil].camadas.map(c => ({ ...c }));
    const layeredFormula = recomputeFormulacaoWithLayers(nextExt.formulacao, targetCamadas);
    setDraftFicha(prev => ({
      ...prev,
      setoresRota: bom.setoresProcesso?.length ? [...bom.setoresProcesso] : prev.setoresRota,
      extrusao: {
        ...(prev.extrusao || {}),
        ...nextExt,
        maquinaExtrusao: targetPerfil,
        camadasConfig: targetCamadas,
        formulacao: layeredFormula,
        larguraBalaoMm: prev.extrusao?.larguraBalaoMm,
        espessuraMicras: prev.extrusao?.espessuraMicras,
        larguraBobinaFinalMm: prev.extrusao?.larguraBobinaFinalMm,
        pesoBobinaKg: prev.extrusao?.pesoBobinaKg,
        comprimentoBobinaM: prev.extrusao?.comprimentoBobinaM,
        diametroTubeteMm: prev.extrusao?.diametroTubeteMm,
      },
    }));
    onShowNotice?.(`Formulação padrão "${bom.nomePadrao}" aplicada à OP.`);
  };

  const handleCopyPreviousOrder = () => {
    if (isLocked || !previousOrderMatch?.fichaSetores) return;
    setDraftFicha(JSON.parse(JSON.stringify(previousOrderMatch.fichaSetores)));
    onShowNotice?.(
      `Ficha copiada da OP ${previousOrderMatch.numeroOp || previousOrderMatch.numeroPedido || previousOrderMatch.id}.`
    );
  };

  const handleSelectExtrusoraPerfil = (perfil: OpExtrusoraPerfilId) => {
    if (isLocked) return;
    const nextExt = applyExtrusoraPerfil(
      { ...extrusao, camadasConfig },
      perfil
    );
    updateExtrusao(nextExt);
  };

  const handleChangeLayerRatioPct = (camadaId: OpExtrusaoCamadaId, rawVal: string) => {
    if (isLocked) return;
    const num = parseFloat(rawVal.replace(",", "."));
    const nextCamadas = camadasConfig.map(c =>
      c.id === camadaId ? { ...c, proporcaoPct: isNaN(num) ? 0 : Math.max(0, Math.min(100, num)) } : c
    );
    const nextFormula = recomputeFormulacaoWithLayers(extrusao.formulacao || [], nextCamadas);
    updateExtrusao({
      maquinaExtrusao: activeExtrusoraPerfil,
      camadasConfig: nextCamadas,
      formulacao: nextFormula,
    });
  };

  const handleAddFormulaRow = (camadaId: OpExtrusaoCamadaId = camadasConfig[0]?.id || "UNICA") => {
    if (isLocked) return;
    const defaultInsumo = insumos.find(i => i.categoria === "RESINA") || insumos[0];
    const layerSum = getLayerFormulacaoSumPct(extrusao.formulacao || [], camadaId, camadasConfig);
    const remaining = Math.max(0, Math.round((100 - layerSum) * 100) / 100);
    const nextRow: OpFormulacaoItem = {
      insumoId: defaultInsumo?.id,
      insumoCodigo: defaultInsumo?.codigo,
      insumoNome: defaultInsumo?.nome || "Resina PEBD",
      camada: camadaId,
      percentualNaCamada: remaining,
      percentual: remaining,
    };
    const nextFormula = recomputeFormulacaoWithLayers([...(extrusao.formulacao || []), nextRow], camadasConfig);
    updateExtrusao({
      maquinaExtrusao: activeExtrusoraPerfil,
      camadasConfig,
      formulacao: nextFormula,
    });
  };

  const handleChangeFormulaInsumo = (idx: number, insumoId: string) => {
    const selected = insumos.find(i => i.id === insumoId);
    if (!selected) return;
    const next = [...(extrusao.formulacao || [])];
    next[idx] = {
      ...next[idx],
      insumoId: selected.id,
      insumoCodigo: selected.codigo,
      insumoNome: selected.nome,
    };
    updateExtrusao({ formulacao: next });
  };

  const handleChangeFormulaPct = (idx: number, val: string) => {
    const num = parseFloat(val.replace(",", "."));
    const pctNaCamada = isNaN(num) ? 0 : Math.max(0, num);
    const next = [...(extrusao.formulacao || [])];
    const targetLayer = next[idx]?.camada || camadasConfig[0]?.id || "UNICA";
    next[idx] = {
      ...next[idx],
      camada: targetLayer,
      percentualNaCamada: pctNaCamada,
      percentual: pctNaCamada,
    };
    updateExtrusao({
      maquinaExtrusao: activeExtrusoraPerfil,
      camadasConfig,
      formulacao: recomputeFormulacaoWithLayers(next, camadasConfig),
    });
  };

  const handleRemoveFormulaRow = (idx: number) => {
    if (isLocked) return;
    const next = (extrusao.formulacao || []).filter((_, i) => i !== idx);
    updateExtrusao({
      maquinaExtrusao: activeExtrusoraPerfil,
      camadasConfig,
      formulacao: recomputeFormulacaoWithLayers(next, camadasConfig),
    });
  };

  const handleSaveDraft = async () => {
    if (!canEdit || saving) return;
    const now = new Date().toISOString();
    let historicoRevisoes = [...(order.historicoRevisoes || [])];
    let revisaoAtual = order.revisaoAtual;
    let emitidaEm = order.emitidaEm;
    let emitidaPor = order.emitidaPor;

    if (isEmitted && creatingRevision && order.fichaSetores) {
      const prevRev: OpRevisaoSnapshot = {
        revisao: order.revisaoAtual || "Rev. A",
        data: order.emitidaEm || now,
        autor: order.emitidaPor || userDisplayName,
        motivo: revisionReason.trim() || "Revisão técnica solicitada pelo PCP",
        fichaSetores: order.fichaSetores,
      };
      historicoRevisoes = [prevRev, ...historicoRevisoes];
      revisaoAtual = getNextRevisionCode(order.revisaoAtual);
      emitidaEm = now;
      emitidaPor = userDisplayName;
    }

    const updated: Order = {
      ...order,
      numeroOp: numeroOpDraft.trim() || order.numeroOp,
      fichaSetores: draftFicha,
      statusEmissao: order.statusEmissao || "RASCUNHO",
      revisaoAtual,
      emitidaEm,
      emitidaPor,
      historicoRevisoes,
    };

    await onSaveOrder(updated);
    setCreatingRevision(false);
  };

  const handleEmitOp = async () => {
    if (!canEdit || saving) return;
    if (!emissionValidation.valid) {
      onShowNotice?.(emissionValidation.errors[0], true);
      return;
    }

    const now = new Date().toISOString();
    let historicoRevisoes = [...(order.historicoRevisoes || [])];
    let nextRev = order.revisaoAtual || "Rev. A";

    if (isEmitted && creatingRevision && order.fichaSetores) {
      historicoRevisoes = [
        {
          revisao: order.revisaoAtual || "Rev. A",
          data: order.emitidaEm || now,
          autor: order.emitidaPor || userDisplayName,
          motivo: revisionReason.trim() || "Revisão técnica da OP",
          fichaSetores: order.fichaSetores,
        },
        ...historicoRevisoes,
      ];
      nextRev = getNextRevisionCode(order.revisaoAtual);
    }

    const updated: Order = {
      ...order,
      numeroOp: numeroOpDraft.trim() || order.numeroOp,
      statusEmissao: "EMITIDA",
      revisaoAtual: nextRev,
      emitidaEm: now,
      emitidaPor: userDisplayName,
      fichaSetores: draftFicha,
      historicoRevisoes,
    };

    await onSaveOrder(updated);
    setCreatingRevision(false);
  };

  const handlePrint = async (mode: "ALL" | Sector) => {
    setPrintingMode(mode);
    try {
      await printOpTechnicalSheets({
        order: draftOrderForValidation,
        machines,
        mode,
        hideFormulationPct: hidePct,
        records,
        totals,
        paletes,
      });
    } catch (err) {
      onShowNotice?.(err instanceof Error ? err.message : "Erro ao gerar impressão da OP.", true);
    } finally {
      setPrintingMode(null);
    }
  };

  const routeSectors = draftFicha.setoresRota?.length
    ? draftFicha.setoresRota
    : getDefaultRotaByCategory(order.categoriaProduto);

  const corteRouteSummary = useMemo(
    () => getOrderRouteSectorSummary(order, routeSectors, records, machines, totals, paletes),
    [order, routeSectors, records, machines, totals, paletes]
  );

  // Setores visíveis nas abas: operador de setor vê a rota ou foco do seu setor
  const visibleSectorTabs: Sector[] = isSectorOnly && focusSector
    ? [focusSector]
    : Array.from(new Set([...routeSectors, ...(focusSector ? [focusSector] : [])]));

  return (
    <div className="space-y-4 text-xs">
      {/* Cabeçalho de Status & Ações Rápidas */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span>Ficha Técnica da OP</span>
              <span>·</span>
              <span className={isEmitted ? "text-emerald-700" : "text-amber-700"}>
                {isEmitted ? `Emitida (${order.revisaoAtual || "Rev. A"})` : "Rascunho"}
              </span>
            </div>
            <p className="text-slate-600 text-[11px]">
              {isSectorOnly
                ? "Visualização operacional · Pesagem por batida liberada (percentuais ocultos)."
                : isLocked
                ? "OP emitida e congelada para produção. Para alterar, crie uma nova revisão."
                : "Defina parâmetros por setor, valide a formulação em 100% e emita a OP para impressão."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isSectorOnly && (
              <button
                type="button"
                onClick={() => handlePrint("ALL")}
                disabled={printingMode !== null}
                className="h-9 px-3 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer size={14} />
                <span>{printingMode === "ALL" ? "Preparando..." : "Imprimir Tudo (A4)"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handlePrint(activeSectorTab)}
              disabled={printingMode !== null}
              className="h-9 px-3 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 font-semibold rounded-lg transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Printer size={14} />
              <span>
                {printingMode === activeSectorTab ? "Preparando..." : `Imprimir Só ${activeSectorTab}`}
              </span>
            </button>
          </div>
        </div>

        {/* Barra de ferramentas PCP / ADMIN */}
        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              {!isLocked && (
                <>
                  <button
                    type="button"
                    onClick={handleImportBom}
                    className="h-8 px-2.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Layers size={13} />
                    <span>Importar da BOM Padrão</span>
                  </button>
                  {previousOrderMatch && (
                    <button
                      type="button"
                      onClick={handleCopyPreviousOrder}
                      className="h-8 px-2.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Copy size={13} />
                      <span>
                        Repetir da OP {previousOrderMatch.numeroOp || previousOrderMatch.numeroPedido || previousOrderMatch.id}
                      </span>
                    </button>
                  )}
                </>
              )}

              {isEmitted && !creatingRevision && (
                <button
                  type="button"
                  onClick={() => setCreatingRevision(true)}
                  className="h-8 px-3 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw size={13} />
                  <span>Criar Nova Revisão ({getNextRevisionCode(order.revisaoAtual)})</span>
                </button>
              )}
            </div>

            {order.historicoRevisoes && order.historicoRevisoes.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory(h => !h)}
                className="h-8 px-2.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <History size={13} />
                <span>Revisões ({order.historicoRevisoes.length})</span>
              </button>
            )}
          </div>
        )}

        {creatingRevision && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 space-y-1.5">
            <label className="block text-[11px] font-bold text-amber-900">
              Motivo da nova revisão ({getNextRevisionCode(order.revisaoAtual)})
            </label>
            <input
              type="text"
              value={revisionReason}
              onChange={e => setRevisionReason(e.target.value)}
              placeholder="Ex.: Ajuste de espessura ou troca de masterbatch"
              className="w-full px-2.5 py-1.5 bg-white border border-amber-300 rounded-md text-xs text-slate-900"
            />
          </div>
        )}

        {showHistory && order.historicoRevisoes && order.historicoRevisoes.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-1.5">
            <div className="text-[11px] font-bold text-slate-700">Histórico de Revisões Arquivadas</div>
            {order.historicoRevisoes.map((rev, i) => (
              <div
                key={`${rev.revisao}-${i}`}
                className="flex items-center justify-between text-[11px] text-slate-600 py-1 border-t border-slate-100"
              >
                <div>
                  <strong className="text-slate-900">{rev.revisao}</strong> · {rev.autor}
                  {rev.motivo ? ` — ${rev.motivo}` : ""}
                </div>
                <span className="font-mono tabular-nums text-slate-500">
                  {new Date(rev.data).toLocaleDateString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Número da OP + Rota de Setores (somente PCP/ADMIN) */}
      {canEdit && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Número da OP (obrigatório p/ emitir)
              </label>
              <input
                type="text"
                disabled={isLocked}
                value={numeroOpDraft}
                onChange={e => setNumeroOpDraft(e.target.value)}
                placeholder="Ex.: 9712"
                className="w-full h-9 px-3 bg-white disabled:bg-slate-100 border border-slate-300 rounded-lg font-mono font-bold text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Rota de Setores da OP (define as folhas impressas)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SECTORS.map(sec => {
                  const active = routeSectors.includes(sec);
                  return (
                    <button
                      key={sec}
                      type="button"
                      disabled={isLocked}
                      onClick={() => toggleSectorInRoute(sec)}
                      className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold border transition whitespace-nowrap ${
                        active
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                      } ${isLocked ? "opacity-75 cursor-not-allowed" : "cursor-pointer"}`}
                    >
                      {sec}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Abas dos Setores */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
        {visibleSectorTabs.map(sec => (
          <button
            key={sec}
            type="button"
            onClick={() => setActiveSectorTab(sec)}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
              activeSectorTab === sec
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {sec}
          </button>
        ))}
      </div>

      {/* CONTEÚDO: EXTRUSÃO */}
      {activeSectorTab === "EXTRUSÃO" && (
        <div className="space-y-4">
          {/* Bloco 1: Formulação & Pesagem por Batida */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                  {hidePct ? "Receita de Mistura (Pesagem por Batida)" : "Formulação de Matéria-Prima (Extrusão)"}
                </h4>
                <p className="text-[11px] text-slate-500">
                  {hidePct
                    ? "Informe o peso da batida para conferir os quilos exatos de cada matéria-prima."
                    : "Selecione os insumos reais cadastrados. A soma deve fechar em 100,0%."}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                  Peso da Batida (kg):
                </label>
                <input
                  type="number"
                  min={1}
                  step={5}
                  disabled={isSectorOnly ? false : isLocked}
                  value={extrusao.pesoBatidaKg ?? 100}
                  onChange={e => updateExtrusao({ pesoBatidaKg: Math.max(1, parseFloat(e.target.value) || 100) })}
                  className="w-20 h-8 px-2 bg-slate-50 border border-slate-300 rounded-md text-right font-mono font-bold text-slate-900 tabular-nums"
                />
              </div>
            </div>

            {/* Seletor de Extrusora / Camadas (EF1 Coex 3C, EF2 Mono, EF3 Coex 2C) */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="block text-[11px] font-bold text-slate-800">
                    Extrusora e Estrutura de Camadas
                  </span>
                  <span className="text-[10.5px] text-slate-500">
                    {EXTRUSORA_PERFIS[activeExtrusoraPerfil].nome}
                  </span>
                </div>

                {!hidePct && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(["EF1", "EF2", "EF3"] as OpExtrusoraPerfilId[]).map(pid => {
                      const active = activeExtrusoraPerfil === pid;
                      return (
                        <button
                          key={pid}
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleSelectExtrusoraPerfil(pid)}
                          className={`h-8 px-2.5 rounded-md text-[11px] font-semibold border transition whitespace-nowrap ${
                            active
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-100"
                          } ${isLocked ? "opacity-75 cursor-not-allowed" : "cursor-pointer"}`}
                        >
                          {EXTRUSORA_PERFIS[pid].rotuloCurto}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Proporção das camadas para Coex (oculto para SETOR) */}
              {!hidePct && isCoex && (
                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-200">
                  {camadasConfig.map(c => (
                    <div key={c.id} className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-700">{c.nome}:</span>
                      {isLocked ? (
                        <strong className="font-mono tabular-nums text-slate-900">{c.proporcaoPct}%</strong>
                      ) : (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="1"
                            value={c.proporcaoPct}
                            onChange={e => handleChangeLayerRatioPct(c.id, e.target.value)}
                            className="w-16 h-7 px-2 bg-white border border-slate-300 rounded-md text-right font-mono font-bold text-slate-900 tabular-nums"
                          />
                          <span className="text-[11px] text-slate-500">%</span>
                        </div>
                      )}
                      <span className="text-[10.5px] text-slate-500 font-mono tabular-nums">
                        ({(((extrusao.pesoBatidaKg || 100) * c.proporcaoPct) / 100).toLocaleString("pt-BR", {
                          maximumFractionDigits: 1,
                        })}{" "}
                        kg)
                      </span>
                    </div>
                  ))}
                  <span
                    className={`ml-auto text-[11px] font-semibold tabular-nums ${
                      Math.abs(totalCamadasPct - 100) <= 0.05 ? "text-emerald-700" : "text-red-700"
                    }`}
                  >
                    Camadas: {totalCamadasPct.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>

            {/* Resumo global da mistura (apenas para PCP / ADMIN) */}
            {!hidePct && (
              <div
                className={`flex items-center justify-between px-3 py-2 rounded-lg border text-[11px] font-semibold ${
                  emissionValidation.errors.every(
                    err => !err.includes("soma") && !err.includes("Adicione ao menos 1") && !err.includes("proporções")
                  ) && Math.abs(formulaSum - 100) <= 0.05
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                    : "bg-red-50 border-red-200 text-red-800"
                }`}
              >
                <div className="flex items-center gap-1.5">
                  {Math.abs(formulaSum - 100) <= 0.05 ? (
                    <CheckCircle2 size={14} />
                  ) : (
                    <AlertTriangle size={14} />
                  )}
                  <span>
                    Soma Global da Receita:{" "}
                    <strong className="font-mono tabular-nums">{formulaSum.toFixed(1)}%</strong>
                    {Math.abs(formulaSum - 100) > 0.05 &&
                      ` (diferença de ${(100 - formulaSum).toFixed(1)}%)`}
                  </span>
                </div>
                {!isLocked && !isCoex && (
                  <button
                    type="button"
                    onClick={() => handleAddFormulaRow(camadasConfig[0]?.id || "UNICA")}
                    className="h-7 px-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-md font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Adicionar Insumo</span>
                  </button>
                )}
              </div>
            )}

            {/* Tabelas por Camada */}
            <div className="space-y-3">
              {camadasConfig.map(layer => {
                const layerRows = batchWeights
                  .map((row, idx) => ({ row, idx }))
                  .filter(({ row }) => (row.camada || camadasConfig[0]?.id || "UNICA") === layer.id);
                const layerSum = getLayerFormulacaoSumPct(extrusao.formulacao || [], layer.id, camadasConfig);
                const layerBatchKg = Math.round((((extrusao.pesoBatidaKg || 100) * layer.proporcaoPct) / 100) * 100) / 100;
                const layerValid = layerRows.length > 0 && Math.abs(layerSum - 100) <= 0.1;

                return (
                  <div key={layer.id} className="overflow-x-auto border border-slate-200 rounded-lg">
                    {isCoex && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-100 border-b border-slate-200">
                        <div className="flex items-center gap-2 text-[11px]">
                          <strong className="text-slate-900 uppercase tracking-wide">{layer.nome}</strong>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono tabular-nums text-slate-700 font-semibold">
                            Peso da camada: {layerBatchKg.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg
                          </span>
                          {!hidePct && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className={`font-mono font-bold tabular-nums ${layerValid ? "text-emerald-700" : "text-red-700"}`}>
                                Soma camada: {layerSum.toFixed(1)}%
                              </span>
                            </>
                          )}
                        </div>

                        {!hidePct && !isLocked && (
                          <button
                            type="button"
                            onClick={() => handleAddFormulaRow(layer.id)}
                            className="h-7 px-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                          >
                            <Plus size={12} />
                            <span>Adicionar em {layer.nome}</span>
                          </button>
                        )}
                      </div>
                    )}

                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                          <th className="py-2 px-3">Insumo / Matéria-Prima</th>
                          {!hidePct && (
                            <th className="py-2 px-3 text-right w-28">
                              {isCoex ? "Na Camada (%)" : "Proporção (%)"}
                            </th>
                          )}
                          {!hidePct && isCoex && <th className="py-2 px-3 text-right w-24">Global (%)</th>}
                          <th className={`py-2 px-3 text-right ${hidePct ? "w-32" : "w-28 uppercase"}`}>
                            {hidePct ? "Qtd p/ Batida" : "Geral %"}
                          </th>
                          {!hidePct && !isLocked && <th className="py-2 px-2 w-10" />}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {layerRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={hidePct ? 2 : isCoex ? (isLocked ? 4 : 5) : isLocked ? 3 : 4}
                              className="py-4 px-3 text-center text-slate-500"
                            >
                              {hidePct
                                ? "Nenhum insumo cadastrado nesta camada."
                                : `Nenhum insumo na ${layer.nome}. Clique em adicionar para compor 100%.`}
                            </td>
                          </tr>
                        ) : (
                          layerRows.map(({ row, idx }) => {
                            const pctNaCamada =
                              row.percentualNaCamada !== undefined
                                ? row.percentualNaCamada
                                : layer.proporcaoPct > 0 && row.camada
                                ? Math.round(((Number(row.percentual) || 0) / layer.proporcaoPct) * 100 * 100) / 100
                                : row.percentual;
                            const materialKey = (row.insumoId || row.insumoCodigo || row.insumoNome || "")
                              .trim()
                              .toUpperCase();
                            const geralPct = materialKey
                              ? totalGlobalByMaterial.get(materialKey) ?? (Number(row.percentual) || 0)
                              : Number(row.percentual) || 0;

                            return (
                              <tr key={idx} className="hover:bg-slate-50/60">
                                <td className="py-2 px-3 font-medium text-slate-900">
                                  {hidePct || isLocked ? (
                                    <div>
                                      <span>{row.insumoNome}</span>
                                      {row.insumoCodigo && (
                                        <span className="ml-2 font-mono text-[11px] text-slate-500">
                                          {row.insumoCodigo}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <select
                                      value={row.insumoId || ""}
                                      onChange={e => handleChangeFormulaInsumo(idx, e.target.value)}
                                      className="w-full h-8 px-2 bg-white border border-slate-300 rounded-md text-xs text-slate-900"
                                    >
                                      <option value="">{row.insumoNome || "Selecione o insumo"}</option>
                                      {insumos.map(ins => (
                                        <option key={ins.id} value={ins.id}>
                                          {ins.codigo ? `${ins.codigo} — ` : ""}
                                          {ins.nome} (Saldo: {Number(ins.estoque_atual || 0).toLocaleString("pt-BR")} {ins.unidade_medida})
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </td>

                                {!hidePct && (
                                  <td className="py-2 px-3 text-right font-mono tabular-nums">
                                    {isLocked ? (
                                      <span className="font-semibold">{Number(pctNaCamada).toFixed(1)}%</span>
                                    ) : (
                                      <input
                                        type="number"
                                        min={0}
                                        max={100}
                                        step="0.1"
                                        value={pctNaCamada}
                                        onChange={e => handleChangeFormulaPct(idx, e.target.value)}
                                        className="w-20 h-8 px-2 bg-white border border-slate-300 rounded-md text-right font-mono font-semibold text-slate-900"
                                      />
                                    )}
                                  </td>
                                )}

                                {!hidePct && isCoex && (
                                  <td className="py-2 px-3 text-right font-mono text-slate-500 tabular-nums">
                                    {Number(row.percentual).toFixed(2)}%
                                  </td>
                                )}

                                <td className="py-2 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                                  {hidePct ? (
                                    <>
                                      {row.kgPorBatida.toLocaleString("pt-BR", {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 3,
                                      })}{" "}
                                      kg
                                    </>
                                  ) : (
                                    <>{formatGeralPct(geralPct)} %</>
                                  )}
                                </td>

                                {!hidePct && !isLocked && (
                                  <td className="py-2 px-2 text-right">
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveFormulaRow(idx)}
                                      className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                                      title="Remover linha"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bloco 2: Parâmetros Dimensionais e Máquina (Extrusão) */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-100 pb-2">
              Especificações Técnicas de Extrusão
            </h4>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Largura do Balão (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={isLocked}
                  value={extrusao.larguraBalaoMm ?? ""}
                  onChange={e => updateExtrusao({ larguraBalaoMm: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 540"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Espessura (µm) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={isLocked}
                  value={extrusao.espessuraMicras ?? ""}
                  onChange={e => updateExtrusao({ espessuraMicras: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 80"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Largura Bobina Final (mm) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={isLocked}
                  value={extrusao.larguraBobinaFinalMm ?? ""}
                  onChange={e => updateExtrusao({ larguraBobinaFinalMm: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 540"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Peso da Bobina Final (kg) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={isLocked}
                  value={extrusao.pesoBobinaKg ?? ""}
                  onChange={e => updateExtrusao({ pesoBobinaKg: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 45"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-[11px] font-semibold text-slate-700">
                    Comprimento da Bobina (m)
                  </label>
                  {!isLocked &&
                    extrusaoLengthCalc.comprimentoM !== null &&
                    extrusao.comprimentoBobinaM !== extrusaoLengthCalc.comprimentoM && (
                      <button
                        type="button"
                        onClick={() => {
                          setManualLengthOverride(false);
                          updateExtrusao({
                            pesoBobinaKg: extrusao.pesoBobinaKg,
                          });
                        }}
                        className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Aplicar {extrusaoLengthCalc.comprimentoM.toLocaleString("pt-BR")} m
                      </button>
                    )}
                </div>
                <input
                  type="number"
                  min={0}
                  step="10"
                  disabled={isLocked}
                  value={extrusao.comprimentoBobinaM ?? ""}
                  onChange={e => updateExtrusao({ comprimentoBobinaM: parseFloat(e.target.value) || undefined })}
                  placeholder="Calculado pelo peso"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
                <p className="mt-1 text-[10px] text-slate-500 tabular-nums">
                  {extrusaoLengthCalc.comprimentoM !== null
                    ? `Auto: ${extrusaoLengthCalc.densidadeGCm3.toFixed(2).replace(".", ",")} g/cm³ · ${
                        extrusaoLengthCalc.paredes === 2 ? "tubular (2 paredes)" : "folha simples"
                      }`
                    : "Preencha largura final, espessura e peso p/ calcular metros."}
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Diâmetro do Tubete (mm)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={isLocked}
                  value={extrusao.diametroTubeteMm ?? ""}
                  onChange={e => updateExtrusao({ diametroTubeteMm: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 76 (3 pol.)"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Tratamento Corona *
                </label>
                <select
                  disabled={isLocked}
                  value={extrusao.tratamento || "SEM_TRATAMENTO"}
                  onChange={e => updateExtrusao({ tratamento: e.target.value as OpTratamentoTipo })}
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
                >
                  {(Object.keys(TRATAMENTO_LABELS) as OpTratamentoTipo[]).map(k => (
                    <option key={k} value={k}>
                      {TRATAMENTO_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Corte na Extrusão *
                </label>
                <select
                  disabled={isLocked}
                  value={extrusao.corteExtrusao || "SLIT"}
                  onChange={e => updateExtrusao({ corteExtrusao: e.target.value as OpCorteExtrusaoTipo })}
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
                >
                  {(Object.keys(CORTE_EXTRUSAO_LABELS) as OpCorteExtrusaoTipo[]).map(k => (
                    <option key={k} value={k}>
                      {CORTE_EXTRUSAO_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Velocidade Planejada (kg/h)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  disabled={isLocked}
                  value={extrusao.velocidadePlanejadaKgH ?? ""}
                  onChange={e => updateExtrusao({ velocidadePlanejadaKgH: parseFloat(e.target.value) || undefined })}
                  placeholder="Ex.: 65"
                  className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Observações para o Operador (Extrusão)
              </label>
              <textarea
                rows={2}
                disabled={isLocked}
                value={extrusao.observacoes ?? ""}
                onChange={e => updateExtrusao({ observacoes: e.target.value })}
                placeholder="Ex.: Usar corona lado externo, controlar largura no corte slit, bobinas de 45 kg."
                className="w-full px-3 py-2 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900"
              />
            </div>

            <div className="pt-2 border-t border-slate-100">
              <ExtrusaoTechnicalDrawing
                descricaoItem={order.descricaoItem}
                material={order.material}
                observacaoPedido={order.observacao}
                extrusao={extrusao}
              />
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO: IMPRESSÃO */}
      {activeSectorTab === "IMPRESSÃO" && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-100 pb-2">
            Ficha Técnica de Impressão
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Número de Cores</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.impressao?.numCores ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), numCores: parseInt(e.target.value) || undefined },
                  }))
                }
                placeholder="Ex.: 4"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Clichê</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.impressao?.codigoCliche ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), codigoCliche: e.target.value },
                  }))
                }
                placeholder="Código / posição"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Passo (mm)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.impressao?.passoMm ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), passoMm: parseFloat(e.target.value) || undefined },
                  }))
                }
                placeholder="Ex.: 420"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Largura Impressão (mm)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.impressao?.larguraImpressaoMm ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), larguraImpressaoMm: parseFloat(e.target.value) || undefined },
                  }))
                }
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Sentido Bobinamento</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.impressao?.sentidoBobinamento ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), sentidoBobinamento: e.target.value },
                  }))
                }
                placeholder="Ex.: Desbobina p/ fora"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Velocidade (kg/h)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.impressao?.velocidadePlanejadaKgH ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), velocidadePlanejadaKgH: parseFloat(e.target.value) || undefined },
                  }))
                }
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tratamento Corona</label>
              <select
                disabled={isLocked}
                value={draftFicha.impressao?.tratamento ?? extrusao.tratamento ?? "SEM_TRATAMENTO"}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), tratamento: e.target.value as OpTratamentoTipo },
                  }))
                }
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg text-slate-900"
              >
                {(Object.keys(TRATAMENTO_LABELS) as OpTratamentoTipo[]).map(k => (
                  <option key={k} value={k}>
                    {TRATAMENTO_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Cores / Tintas</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.impressao?.coresTintas ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    impressao: { ...(p.impressao || {}), coresTintas: e.target.value },
                  }))
                }
                placeholder="Ex.: Branco, Cyan, Magenta, Preto"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Observações (Impressão)</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={draftFicha.impressao?.observacoes ?? ""}
              onChange={e =>
                setDraftFicha(p => ({
                  ...p,
                  impressao: { ...(p.impressao || {}), observacoes: e.target.value },
                }))
              }
              className="w-full px-3 py-2 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="pt-2 border-t border-slate-100">
            <ImpressaoTechnicalDrawing
              descricaoItem={order.descricaoItem}
              material={order.material}
              observacaoPedido={order.observacao}
              categoriaProduto={order.categoriaProduto}
              impressao={draftFicha.impressao}
              extrusao={draftFicha.extrusao}
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Resumo Produzido nos Setores (Rota da OP)</span>
              </div>
              {corteRouteSummary.plannedKg > 0 && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Pedido: <strong className="text-slate-800">{kg(corteRouteSummary.plannedKg)}</strong>
                </span>
              )}
            </div>
            <div
              className="grid gap-2"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(5, corteRouteSummary.items.length))}, minmax(0, 1fr))`,
              }}
            >
              {corteRouteSummary.items.map(item => (
                <div
                  key={item.sector}
                  className={`p-2 rounded-lg border text-center ${
                    item.producedKg > 0
                      ? "bg-amber-50/70 border-amber-200 text-slate-900"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <div className="text-[11px] font-bold truncate">{item.label}</div>
                  <div className="font-mono font-bold text-xs text-slate-900 mt-0.5 tabular-nums">
                    {item.producedKg > 0 ? kg(item.producedKg) : "0,0 kg"}
                  </div>
                  <div className="text-[10px] font-semibold mt-0.5 tabular-nums">
                    <span className={item.pct >= 100 ? "text-emerald-700 font-bold" : ""}>
                      {corteRouteSummary.plannedKg > 0 ? `${item.pct}%` : "—"}
                    </span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span>
                      {item.countLabel}: <strong className="text-slate-800">{item.bobinasCount}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO: LAMINAÇÃO */}
      {activeSectorTab === "LAMINAÇÃO" && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide">
              Ficha Técnica de Laminação
            </h4>
            {laminacaoMetrics.gramaturaTotalGm2 > 0 && (
              <span className="text-[11px] font-semibold text-slate-600 font-mono">
                Gramatura Total:{" "}
                <strong className="text-slate-900">
                  {laminacaoMetrics.gramaturaTotalGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} g/m²
                </strong>
                {laminacaoMetrics.metrosPorKg !== null && (
                  <>
                    {" · "}
                    <strong className="text-blue-700">
                      {laminacaoMetrics.metrosPorKg.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} m/kg
                    </strong>
                  </>
                )}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Estrutura (Filmes)</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.laminacao?.estruturaFilmes ?? ""}
                onChange={e => updateLaminacao({ estruturaFilmes: e.target.value })}
                placeholder="Ex.: PET 12 + PE 78 ou BOPP 20 + PE 60"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Largura Bobina (mm)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.laminacao?.larguraBobinaMm ?? ""}
                onChange={e => updateLaminacao({ larguraBobinaMm: parseFloat(e.target.value) || undefined })}
                placeholder={
                  extrusao.larguraBobinaFinalMm
                    ? `Auto: ${extrusao.larguraBobinaFinalMm} mm`
                    : "Ex.: 380"
                }
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Adesivo (Tipo)</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.laminacao?.adesivo ?? ""}
                onChange={e => updateLaminacao({ adesivo: e.target.value })}
                placeholder="Ex.: PU Bicomponente"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Gramatura Adesivo (g/m²)</label>
              <input
                type="number"
                step="0.1"
                disabled={isLocked}
                value={
                  draftFicha.laminacao?.gramaturaAdesivoGm2 !== undefined &&
                  laminacaoMetrics.gramaturaFilmesGm2 > 0 &&
                  draftFicha.laminacao.gramaturaAdesivoGm2 > laminacaoMetrics.gramaturaFilmesGm2
                    ? laminacaoMetrics.gramaturaAdesivoGm2
                    : (draftFicha.laminacao?.gramaturaAdesivoGm2 ?? "")
                }
                onChange={e => updateLaminacao({ gramaturaAdesivoGm2: parseFloat(e.target.value) || undefined })}
                placeholder="Ex.: 2,0"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Gramatura Total (g/m²)</label>
              <div className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between font-mono text-xs">
                <strong className="text-slate-900">
                  {laminacaoMetrics.gramaturaTotalGm2 > 0
                    ? `${laminacaoMetrics.gramaturaTotalGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} g/m²`
                    : "—"}
                </strong>
                {laminacaoMetrics.gramaturaFilmesGm2 > 0 && (
                  <span className="text-[10px] text-slate-500">
                    ({laminacaoMetrics.gramaturaFilmesGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} + {laminacaoMetrics.gramaturaAdesivoGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                  </span>
                )}
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Peso Bobina (kg)</label>
              <input
                type="number"
                step="0.1"
                disabled={isLocked}
                value={draftFicha.laminacao?.pesoBobinaKg ?? ""}
                onChange={e => updateLaminacao({ pesoBobinaKg: parseFloat(e.target.value) || undefined })}
                placeholder="Ex.: 150"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Metragem Bobina (m)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.laminacao?.comprimentoBobinaM ?? ""}
                onChange={e => updateLaminacao({ comprimentoBobinaM: parseFloat(e.target.value) || undefined })}
                placeholder="Auto pelo peso"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tempo de Cura (h)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.laminacao?.tempoCuraHoras ?? ""}
                onChange={e => updateLaminacao({ tempoCuraHoras: parseFloat(e.target.value) || undefined })}
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Velocidade (kg/h)</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.laminacao?.velocidadePlanejadaKgH ?? ""}
                onChange={e => updateLaminacao({ velocidadePlanejadaKgH: parseFloat(e.target.value) || undefined })}
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="col-span-2 flex items-end">
              <div className="w-full min-h-9 px-3 py-1.5 bg-blue-50/70 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-700">
                  Rendimento:{" "}
                  <strong className="font-mono text-slate-900">
                    {laminacaoMetrics.rendimentoM2PorKg !== null
                      ? `${laminacaoMetrics.rendimentoM2PorKg.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²/kg`
                      : "—"}
                  </strong>
                </span>
                <span className="text-slate-700">
                  1.000 m:{" "}
                  <strong className="font-mono text-slate-900">
                    {laminacaoMetrics.kgPor1000mTotal !== null
                      ? `${laminacaoMetrics.kgPor1000mTotal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                      : "Informe largura"}
                  </strong>
                </span>
                {laminacaoMetrics.metrosTotaisOp !== null && (
                  <span className="text-blue-900">
                    OP Total:{" "}
                    <strong className="font-mono">
                      {laminacaoMetrics.metrosTotaisOp.toLocaleString("pt-BR")} m
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Relação Automática Metros x Kg por Tipo de Filme (Camadas) */}
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                Relação Automática Metros &amp; Kg por Tipo de Filme (Camadas)
              </span>
              <span className="text-[11px] text-slate-600 font-mono">
                {laminacaoMetrics.larguraBobinaMm
                  ? `Largura: ${laminacaoMetrics.larguraBobinaMm} mm`
                  : "Largura pendente"}
                {laminacaoMetrics.pesoTotalOpKg
                  ? ` · OP: ${laminacaoMetrics.pesoTotalOpKg.toLocaleString("pt-BR")} kg`
                  : ""}
                {laminacaoMetrics.metrosTotaisOp !== null
                  ? ` (${laminacaoMetrics.metrosTotaisOp.toLocaleString("pt-BR")} m)`
                  : ""}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-slate-50/70 border-b border-slate-200 text-left text-[10px] font-bold uppercase text-slate-500">
                    <th className="py-1.5 px-2.5">Camada / Filme</th>
                    <th className="py-1.5 px-2.5 text-right">Espessura · Dens.</th>
                    <th className="py-1.5 px-2.5 text-right">Gramatura (g/m²)</th>
                    <th className="py-1.5 px-2.5 text-right">Part. (%)</th>
                    <th className="py-1.5 px-2.5 text-right">Kg / 1.000 m</th>
                    {laminacaoMetrics.pesoBobinaKg !== null && (
                      <th className="py-1.5 px-2.5 text-right">Kg / Bobina</th>
                    )}
                    <th className="py-1.5 px-2.5 text-right">Metros &amp; Kg na OP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {laminacaoMetrics.camadas.map(camada => (
                    <tr key={camada.ordem} className="hover:bg-slate-50/60">
                      <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                        {camada.ordem}ª Camada · {camada.tipoFilme}
                        {camada.espessuraMicras !== null ? ` ${camada.espessuraMicras} µm` : ""}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-600">
                        {camada.espessuraMicras !== null
                          ? `${camada.espessuraMicras} µm · ${camada.densidadeGCm3.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : `${camada.densidadeGCm3.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} g/cm³`}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900">
                        {camada.gramaturaGm2 !== null
                          ? camada.gramaturaGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : "—"}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-700">
                        {camada.participacaoPct !== null ? `${camada.participacaoPct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—"}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                        {camada.kgPor1000m !== null
                          ? `${camada.kgPor1000m.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                          : "—"}
                      </td>
                      {laminacaoMetrics.pesoBobinaKg !== null && (
                        <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                          {camada.kgPorBobina !== null
                            ? `${camada.kgPorBobina.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                            : "—"}
                        </td>
                      )}
                      <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                        {camada.kgNaOp !== null && laminacaoMetrics.metrosTotaisOp !== null
                          ? `${laminacaoMetrics.metrosTotaisOp.toLocaleString("pt-BR")} m · ${camada.kgNaOp.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                  {laminacaoMetrics.gramaturaAdesivoGm2 > 0 && (
                    <tr className="bg-amber-50/40">
                      <td className="py-1.5 px-2.5 font-semibold text-slate-800">
                        Adesivo ({laminacaoMetrics.adesivoLabel})
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-500">Aplicação</td>
                      <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900">
                        {laminacaoMetrics.gramaturaAdesivoGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-700">
                        {laminacaoMetrics.participacaoAdesivoPct !== null
                          ? `${laminacaoMetrics.participacaoAdesivoPct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
                          : "—"}
                      </td>
                      <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                        {laminacaoMetrics.kgPor1000mAdesivo !== null
                          ? `${laminacaoMetrics.kgPor1000mAdesivo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                          : "—"}
                      </td>
                      {laminacaoMetrics.pesoBobinaKg !== null && (
                        <td className="py-1.5 px-2.5 text-right font-mono text-slate-800">
                          {laminacaoMetrics.kgAdesivoBobina !== null
                            ? `${laminacaoMetrics.kgAdesivoBobina.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                            : "—"}
                        </td>
                      )}
                      <td className="py-1.5 px-2.5 text-right font-mono font-semibold text-slate-900">
                        {laminacaoMetrics.kgAdesivoNaOp !== null && laminacaoMetrics.metrosTotaisOp !== null
                          ? `${laminacaoMetrics.metrosTotaisOp.toLocaleString("pt-BR")} m · ${laminacaoMetrics.kgAdesivoNaOp.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`
                          : "—"}
                      </td>
                    </tr>
                  )}
                  <tr className="bg-slate-100/80 font-bold text-slate-900">
                    <td className="py-1.5 px-2.5">Total Estrutura Laminada</td>
                    <td className="py-1.5 px-2.5 text-right font-mono text-[11px] text-slate-600">
                      s/ adesivo: {laminacaoMetrics.gramaturaFilmesGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono">
                      {laminacaoMetrics.gramaturaTotalGm2.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </td>
                    <td className="py-1.5 px-2.5 text-right font-mono">100,0%</td>
                    <td className="py-1.5 px-2.5 text-right font-mono">
                      {laminacaoMetrics.kgPor1000mTotal !== null
                        ? `${laminacaoMetrics.kgPor1000mTotal.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`
                        : "—"}
                    </td>
                    {laminacaoMetrics.pesoBobinaKg !== null && (
                      <td className="py-1.5 px-2.5 text-right font-mono">
                        {laminacaoMetrics.pesoBobinaKg.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg
                      </td>
                    )}
                    <td className="py-1.5 px-2.5 text-right font-mono text-blue-800">
                      {laminacaoMetrics.metrosTotaisOp !== null && laminacaoMetrics.pesoTotalOpKg !== null
                        ? `${laminacaoMetrics.metrosTotaisOp.toLocaleString("pt-BR")} m · ${laminacaoMetrics.pesoTotalOpKg.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`
                        : "—"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Observações (Laminação)</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={draftFicha.laminacao?.observacoes ?? ""}
              onChange={e => updateLaminacao({ observacoes: e.target.value })}
              className="w-full px-3 py-2 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="pt-2 border-t border-slate-100">
            <LaminacaoTechnicalDrawing
              descricaoItem={order.descricaoItem}
              material={order.material}
              observacaoPedido={order.observacao}
              categoriaProduto={order.categoriaProduto}
              quantidadePedidoKg={order.quantidade}
              laminacao={draftFicha.laminacao}
              extrusao={draftFicha.extrusao}
              impressao={draftFicha.impressao}
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Resumo Produzido nos Setores (Rota da OP)</span>
              </div>
              {corteRouteSummary.plannedKg > 0 && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Pedido: <strong className="text-slate-800">{kg(corteRouteSummary.plannedKg)}</strong>
                </span>
              )}
            </div>
            <div
              className="grid gap-2"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(5, corteRouteSummary.items.length))}, minmax(0, 1fr))`,
              }}
            >
              {corteRouteSummary.items.map(item => (
                <div
                  key={item.sector}
                  className={`p-2 rounded-lg border text-center ${
                    item.producedKg > 0
                      ? "bg-amber-50/70 border-amber-200 text-slate-900"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <div className="text-[11px] font-bold truncate">{item.label}</div>
                  <div className="font-mono font-bold text-xs text-slate-900 mt-0.5 tabular-nums">
                    {item.producedKg > 0 ? kg(item.producedKg) : "0,0 kg"}
                  </div>
                  <div className="text-[10px] font-semibold mt-0.5 tabular-nums">
                    <span className={item.pct >= 100 ? "text-emerald-700 font-bold" : ""}>
                      {corteRouteSummary.plannedKg > 0 ? `${item.pct}%` : "—"}
                    </span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span>
                      {item.countLabel}: <strong className="text-slate-800">{item.bobinasCount}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO: REBOBINADEIRA */}
      {activeSectorTab === "REBOBINADEIRA" && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-100 pb-2">
            Ficha Técnica de Rebobinadeira
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Largura Final (mm)</label>
              <input
                type="number"
                min={0}
                step="1"
                disabled={isLocked}
                value={draftFicha.rebobinadeira?.larguraFinalMm ?? ""}
                onChange={e => updateRebobinadeira({ larguraFinalMm: parseFloat(e.target.value) || undefined })}
                placeholder={extrusao.larguraBobinaFinalMm ? `Ex.: ${extrusao.larguraBobinaFinalMm}` : "Ex.: 300"}
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Peso da Bobina (kg)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                disabled={isLocked}
                value={rebDisplayPesoKg ?? ""}
                onChange={e => updateRebobinadeira({ pesoBobinaKg: parseFloat(e.target.value) || undefined })}
                placeholder="Ex.: 45"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-semibold text-slate-700">Metragem da Bobina (m)</label>
                {!isLocked &&
                  rebobinadeiraCoilCalc.comprimentoM !== null &&
                  rebDisplayComprimentoM !== rebobinadeiraCoilCalc.comprimentoM && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualRebLengthOverride(false);
                        updateRebobinadeira({ pesoBobinaKg: rebDisplayPesoKg });
                      }}
                      className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Aplicar {rebobinadeiraCoilCalc.comprimentoM.toLocaleString("pt-BR")} m
                    </button>
                  )}
              </div>
              <input
                type="number"
                min={0}
                step="10"
                disabled={isLocked}
                value={rebDisplayComprimentoM ?? ""}
                onChange={e => updateRebobinadeira({ comprimentoBobinaM: parseFloat(e.target.value) || undefined })}
                placeholder="Calculado pelo peso"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
              />
              <p className="mt-1 text-[10px] text-slate-500 tabular-nums">
                {rebobinadeiraCoilCalc.comprimentoM !== null && rebobinadeiraCoilCalc.espessuraMicras
                  ? `Auto: ${rebobinadeiraCoilCalc.densidadeGCm3.toFixed(2).replace(".", ",")} g/cm³ · ${rebobinadeiraCoilCalc.espessuraMicras} µm`
                  : "Informe largura, espessura (Extrusão/item) e peso."}
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-[11px] font-semibold text-slate-700">Diâmetro Externo Máx. (mm)</label>
                {!isLocked &&
                  rebobinadeiraCoilCalc.diametroExternoMaxMm !== null &&
                  draftFicha.rebobinadeira?.diametroExternoMaxMm !== rebobinadeiraCoilCalc.diametroExternoMaxMm && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualRebDiamOverride(false);
                        updateRebobinadeira({
                          diametroExternoMaxMm: rebobinadeiraCoilCalc.diametroExternoMaxMm ?? undefined,
                        });
                      }}
                      className="text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Aplicar {rebobinadeiraCoilCalc.diametroExternoMaxMm} mm
                    </button>
                  )}
              </div>
              <input
                type="number"
                min={0}
                step="1"
                disabled={isLocked}
                value={draftFicha.rebobinadeira?.diametroExternoMaxMm ?? ""}
                onChange={e => updateRebobinadeira({ diametroExternoMaxMm: parseFloat(e.target.value) || undefined })}
                placeholder={
                  rebobinadeiraCoilCalc.diametroExternoMaxMm
                    ? `Auto: ${rebobinadeiraCoilCalc.diametroExternoMaxMm}`
                    : "Calculado pelo peso"
                }
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
              />
              <p className="mt-1 text-[10px] text-slate-500 tabular-nums">
                {rebobinadeiraCoilCalc.diametroExternoMaxMm !== null
                  ? `Auto (tubete Ø ${rebobinadeiraCoilCalc.tubeteMm} mm)`
                  : "Calculado automaticamente pelo peso/metragem."}
              </p>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tubete (mm)</label>
              <input
                type="number"
                min={0}
                step="1"
                disabled={isLocked}
                value={draftFicha.rebobinadeira?.diametroTubeteMm ?? ""}
                onChange={e => updateRebobinadeira({ diametroTubeteMm: parseFloat(e.target.value) || undefined })}
                placeholder={extrusao.diametroTubeteMm ? `Ex.: ${extrusao.diametroTubeteMm}` : "Ex.: 76"}
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono tabular-nums text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Regras de Emenda</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.rebobinadeira?.regrasEmenda ?? ""}
                onChange={e => updateRebobinadeira({ regrasEmenda: e.target.value })}
                placeholder="Ex.: Máximo 1 emenda"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Observações (Rebobinadeira)</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={draftFicha.rebobinadeira?.observacoes ?? ""}
              onChange={e => updateRebobinadeira({ observacoes: e.target.value })}
              className="w-full px-3 py-2 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="pt-2 border-t border-slate-100">
            <RebobinadeiraTechnicalDrawing
              descricaoItem={order.descricaoItem}
              material={order.material}
              observacaoPedido={order.observacao}
              categoriaProduto={order.categoriaProduto}
              rebobinadeira={draftFicha.rebobinadeira}
              extrusao={draftFicha.extrusao}
              impressao={draftFicha.impressao}
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Resumo Produzido nos Setores (Rota da OP)</span>
              </div>
              {corteRouteSummary.plannedKg > 0 && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Pedido: <strong className="text-slate-800">{kg(corteRouteSummary.plannedKg)}</strong>
                </span>
              )}
            </div>
            <div
              className="grid gap-2"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(5, corteRouteSummary.items.length))}, minmax(0, 1fr))`,
              }}
            >
              {corteRouteSummary.items.map(item => (
                <div
                  key={item.sector}
                  className={`p-2 rounded-lg border text-center ${
                    item.producedKg > 0
                      ? "bg-amber-50/70 border-amber-200 text-slate-900"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <div className="text-[11px] font-bold truncate">{item.label}</div>
                  <div className="font-mono font-bold text-xs text-slate-900 mt-0.5 tabular-nums">
                    {item.producedKg > 0 ? kg(item.producedKg) : "0,0 kg"}
                  </div>
                  <div className="text-[10px] font-semibold mt-0.5 tabular-nums">
                    <span className={item.pct >= 100 ? "text-emerald-700 font-bold" : ""}>
                      {corteRouteSummary.plannedKg > 0 ? `${item.pct}%` : "—"}
                    </span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span>
                      {item.countLabel}: <strong className="text-slate-800">{item.bobinasCount}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CONTEÚDO: CORTE */}
      {activeSectorTab === "CORTE" && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wide border-b border-slate-100 pb-2">
            Ficha Técnica de Corte e Solda
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Medidas do Saco</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.corte?.medidasSaco ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    corte: { ...(p.corte || {}), medidasSaco: e.target.value },
                  }))
                }
                placeholder="Ex.: 40 x 60 cm"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Tipo de Solda</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.corte?.tipoSolda ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    corte: { ...(p.corte || {}), tipoSolda: e.target.value },
                  }))
                }
                placeholder="Ex.: Fundo / Lateral"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Picote ou Furo</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.corte?.picoteOuFuro ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    corte: { ...(p.corte || {}), picoteOuFuro: e.target.value },
                  }))
                }
                placeholder="Ex.: Sem furo / 2 furos 6mm"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Qtd por Pacote</label>
              <input
                type="number"
                disabled={isLocked}
                value={draftFicha.corte?.qtdPorPacote ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    corte: { ...(p.corte || {}), qtdPorPacote: parseInt(e.target.value) || undefined },
                  }))
                }
                placeholder="Ex.: 100"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">Embalagem</label>
              <input
                type="text"
                disabled={isLocked}
                value={draftFicha.corte?.embalagem ?? ""}
                onChange={e =>
                  setDraftFicha(p => ({
                    ...p,
                    corte: { ...(p.corte || {}), embalagem: e.target.value },
                  }))
                }
                placeholder="Ex.: Fardo transparente de 10 pacotes"
                className="w-full h-9 px-2.5 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">Observações (Corte e Solda)</label>
            <textarea
              rows={2}
              disabled={isLocked}
              value={draftFicha.corte?.observacoes ?? ""}
              onChange={e =>
                setDraftFicha(p => ({
                  ...p,
                  corte: { ...(p.corte || {}), observacoes: e.target.value },
                }))
              }
              className="w-full px-3 py-2 bg-white disabled:bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="pt-2 border-t border-slate-100">
            <PackagingTechnicalDrawing
              descricaoItem={order.descricaoItem}
              medidasSaco={draftFicha.corte?.medidasSaco}
              tipoSolda={draftFicha.corte?.tipoSolda}
              picoteOuFuro={draftFicha.corte?.picoteOuFuro}
              observacoes={draftFicha.corte?.observacoes || order.observacao}
              espessuraFallbackMicras={draftFicha.extrusao?.espessuraMicras}
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 uppercase tracking-wide">
                <BarChart2 className="w-3.5 h-3.5 text-blue-600" />
                <span>Resumo Produzido nos Setores (Rota da OP)</span>
              </div>
              {corteRouteSummary.plannedKg > 0 && (
                <span className="text-[11px] text-slate-500 font-mono">
                  Pedido: <strong className="text-slate-800">{kg(corteRouteSummary.plannedKg)}</strong>
                </span>
              )}
            </div>
            <div
              className="grid gap-2"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, Math.min(5, corteRouteSummary.items.length))}, minmax(0, 1fr))`,
              }}
            >
              {corteRouteSummary.items.map(item => (
                <div
                  key={item.sector}
                  className={`p-2 rounded-lg border text-center ${
                    item.producedKg > 0
                      ? "bg-amber-50/70 border-amber-200 text-slate-900"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <div className="text-[11px] font-bold truncate">{item.label}</div>
                  <div className="font-mono font-bold text-xs text-slate-900 mt-0.5 tabular-nums">
                    {item.producedKg > 0 ? kg(item.producedKg) : "0,0 kg"}
                  </div>
                  <div className="text-[10px] font-semibold mt-0.5 tabular-nums">
                    <span className={item.pct >= 100 ? "text-emerald-700 font-bold" : ""}>
                      {corteRouteSummary.plannedKg > 0 ? `${item.pct}%` : "—"}
                    </span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span>
                      {item.countLabel}: <strong className="text-slate-800">{item.bobinasCount}</strong>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Checklist de emissão e ações de gravação (apenas PCP / ADMIN) */}
      {canEdit && !isLocked && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
          {!emissionValidation.valid && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 space-y-1">
              <div className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                <AlertTriangle size={13} />
                <span>Pendências obrigatórias para Emitir a OP:</span>
              </div>
              <ul className="list-disc pl-4 text-[11px] text-amber-800 space-y-0.5">
                {emissionValidation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {creatingRevision ? (
              <button
                type="button"
                onClick={() => setCreatingRevision(false)}
                disabled={saving}
                className="h-9 px-3 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg font-semibold cursor-pointer"
              >
                Cancelar Revisão
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">
                Salve como rascunho a qualquer momento ou emita quando todos os dados estiverem conferidos.
              </span>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveDraft}
                className="h-9 px-4 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Save size={14} />
                <span>{saving ? "Salvando..." : creatingRevision ? "Salvar Nova Revisão" : "Salvar Rascunho"}</span>
              </button>

              <button
                type="button"
                disabled={saving || !emissionValidation.valid}
                onClick={handleEmitOp}
                className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileCheck2 size={14} />
                <span>
                  {creatingRevision
                    ? `Emitir ${getNextRevisionCode(order.revisaoAtual)}`
                    : isEmitted
                    ? "Reemitir OP"
                    : "Emitir OP"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {canEdit && isLocked && (
        <div className="flex items-center gap-2 text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          <Lock size={13} />
          <span>
            OP emitida em{" "}
            {order.emitidaEm
              ? new Date(order.emitidaEm).toLocaleString("pt-BR", { timeZone: "America/Fortaleza" })
              : "data não registrada"}
            {order.emitidaPor ? ` por ${order.emitidaPor}` : ""}. Use “Criar Nova Revisão” para alterar.
          </span>
        </div>
      )}
    </div>
  );
}
