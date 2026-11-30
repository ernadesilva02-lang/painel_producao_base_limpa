import {
  BaixaInsumoMultipla,
  FichaTecnica,
  Insumo,
  Machine,
  OpCorteExtrusaoTipo,
  OpExtrusaoCamadaConfig,
  OpExtrusaoCamadaId,
  OpExtrusoraPerfilId,
  OpFichaExtrusao,
  OpFichaSetores,
  OpFormulacaoItem,
  OpTratamentoTipo,
  Order,
  ProductCategory,
  Sector,
} from "../types/forpack";

export const TRATAMENTO_LABELS: Record<OpTratamentoTipo, string> = {
  SEM_TRATAMENTO: "Sem tratamento",
  INTERNO: "Tratamento interno",
  EXTERNO: "Tratamento externo",
};

export const CORTE_EXTRUSAO_LABELS: Record<OpCorteExtrusaoTipo, string> = {
  SLIT: "Slit",
  GILETE: "Gilete",
  NENHUM: "Sem corte / Tubular",
};

export interface ExtrusoraPerfilSpec {
  id: OpExtrusoraPerfilId;
  nome: string;
  rotuloCurto: string;
  camadas: OpExtrusaoCamadaConfig[];
}

export const EXTRUSORA_PERFIS: Record<OpExtrusoraPerfilId, ExtrusoraPerfilSpec> = {
  EF1: {
    id: "EF1",
    nome: "EF1 — HGR COEX (3 Camadas ABC)",
    rotuloCurto: "EF1 · COEX 3 Camadas (25% / 50% / 25%)",
    camadas: [
      { id: "A", nome: "Camada A", proporcaoPct: 25 },
      { id: "B", nome: "Camada B", proporcaoPct: 50 },
      { id: "C", nome: "Camada C", proporcaoPct: 25 },
    ],
  },
  EF2: {
    id: "EF2",
    nome: "EF2 — FERRETI 1000 (Monocamada)",
    rotuloCurto: "EF2 · Monocamada (100%)",
    camadas: [{ id: "UNICA", nome: "Camada Única", proporcaoPct: 100 }],
  },
  EF3: {
    id: "EF3",
    nome: "EF3 — HGR COEX (2 Camadas AB)",
    rotuloCurto: "EF3 · COEX 2 Camadas (50% / 50%)",
    camadas: [
      { id: "A", nome: "Camada A", proporcaoPct: 50 },
      { id: "B", nome: "Camada B", proporcaoPct: 50 },
    ],
  },
};

export function detectExtrusoraPerfilFromMachine(machine?: Machine | null): OpExtrusoraPerfilId {
  const name = (machine?.name || "").toUpperCase();
  if (name.includes("EF1") || name.includes("3 CAMADA")) return "EF1";
  if (name.includes("EF3") || name.includes("2 CAMADA")) return "EF3";
  return "EF2";
}

export function getEffectiveCamadasConfig(
  ext?: Pick<OpFichaExtrusao, "maquinaExtrusao" | "camadasConfig" | "formulacao"> | null
): OpExtrusaoCamadaConfig[] {
  if (ext?.camadasConfig && ext.camadasConfig.length > 0) {
    return ext.camadasConfig;
  }
  const perfil = ext?.maquinaExtrusao || "EF2";
  return EXTRUSORA_PERFIS[perfil].camadas.map(c => ({ ...c }));
}

export function recomputeFormulacaoWithLayers(
  formulacao: OpFormulacaoItem[],
  camadasConfig: OpExtrusaoCamadaConfig[]
): OpFormulacaoItem[] {
  const validLayerIds = new Set(camadasConfig.map(c => c.id));
  const fallbackLayer = camadasConfig[0] || { id: "UNICA" as OpExtrusaoCamadaId, nome: "Camada Única", proporcaoPct: 100 };

  return formulacao.map(item => {
    const layerId: OpExtrusaoCamadaId =
      item.camada && validLayerIds.has(item.camada) ? item.camada : fallbackLayer.id;
    const layerCfg = camadasConfig.find(c => c.id === layerId) || fallbackLayer;
    const pctNaCamada =
      item.percentualNaCamada !== undefined
        ? Number(item.percentualNaCamada) || 0
        : layerCfg.proporcaoPct > 0 && item.camada
        ? Math.round(((Number(item.percentual) || 0) / layerCfg.proporcaoPct) * 100 * 100) / 100
        : Number(item.percentual) || 0;
    const globalPct = Math.round(((layerCfg.proporcaoPct * pctNaCamada) / 100) * 1000) / 1000;

    return {
      ...item,
      camada: layerId,
      percentualNaCamada: Math.round(pctNaCamada * 100) / 100,
      percentual: globalPct,
    };
  });
}

export function applyExtrusoraPerfil(
  ext: OpFichaExtrusao,
  nextPerfil: OpExtrusoraPerfilId
): OpFichaExtrusao {
  const nextCamadas = EXTRUSORA_PERFIS[nextPerfil].camadas.map(c => ({ ...c }));
  const validIds = new Set(nextCamadas.map(c => c.id));
  const rawFormula = ext.formulacao || [];

  const mapped: OpFormulacaoItem[] = rawFormula.map(item => {
    let targetLayer: OpExtrusaoCamadaId = nextCamadas[0].id;
    if (nextPerfil === "EF2") {
      targetLayer = "UNICA";
    } else if (item.camada && validIds.has(item.camada)) {
      targetLayer = item.camada;
    } else if (item.camada === "C" && nextPerfil === "EF3") {
      targetLayer = "A";
    } else if (item.camada === "UNICA" || !item.camada) {
      targetLayer = "A";
    }
    const pctNaCamada =
      item.percentualNaCamada !== undefined ? Number(item.percentualNaCamada) || 0 : Number(item.percentual) || 0;
    return {
      ...item,
      camada: targetLayer,
      percentualNaCamada: pctNaCamada,
    };
  });

  // Se vier de monocamada (UNICA -> COEX), replica na(s) outra(s) camada(s) vazia(s) se desejar? Não: mantém limpo ou preserva na Camada A para o PCP completar B/C sem inventar resina.
  return {
    ...ext,
    maquinaExtrusao: nextPerfil,
    camadasConfig: nextCamadas,
    formulacao: recomputeFormulacaoWithLayers(mapped, nextCamadas),
  };
}

export function getDefaultRotaByCategory(cat?: ProductCategory): Sector[] {
  switch (cat) {
    case "SACO_LISO":
      return ["EXTRUSÃO", "CORTE"];
    case "SACO_IMPRESSO":
      return ["EXTRUSÃO", "IMPRESSÃO", "CORTE"];
    case "SACO_LAMINADO":
      return ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "CORTE"];
    case "FILME_LISO":
      return ["EXTRUSÃO", "REBOBINADEIRA"];
    case "FILME_IMPRESSO":
      return ["EXTRUSÃO", "IMPRESSÃO", "REBOBINADEIRA"];
    case "FILME_LAMINADO":
      return ["EXTRUSÃO", "IMPRESSÃO", "LAMINAÇÃO", "REBOBINADEIRA"];
    default:
      return ["EXTRUSÃO", "CORTE"];
  }
}

export function matchInsumoForFormulaItem(
  item: { insumoId?: string; insumo_id?: string; insumoCodigo?: string; insumo_codigo?: string; insumoNome?: string; insumo_nome?: string },
  insumos: Insumo[]
): Insumo | undefined {
  if (!insumos || insumos.length === 0) return undefined;
  const targetId = item.insumoId || item.insumo_id;
  if (targetId) {
    const byId = insumos.find(i => i.id === targetId);
    if (byId) return byId;
  }
  const targetCode = (item.insumoCodigo || item.insumo_codigo || "").trim().toUpperCase();
  if (targetCode) {
    const byCode = insumos.find(i => (i.codigo || "").trim().toUpperCase() === targetCode);
    if (byCode) return byCode;
  }
  const targetName = (item.insumoNome || item.insumo_nome || "").trim().toUpperCase();
  if (!targetName) return undefined;

  const exact = insumos.find(i => i.nome.trim().toUpperCase() === targetName);
  if (exact) return exact;

  // Busca por palavras-chave principais (ex: PEBD, PEAD, PELBD, PP, MASTER)
  const tokens = targetName.split(/[\s/+,-]+/).filter(t => t.length >= 2);
  if (tokens.length === 0) return undefined;
  return insumos.find(i => {
    const hay = `${i.codigo} ${i.nome}`.toUpperCase();
    return tokens.every(t => hay.includes(t));
  }) || insumos.find(i => {
    const hay = `${i.codigo} ${i.nome}`.toUpperCase();
    return tokens.some(t => t.length >= 3 && hay.includes(t));
  });
}

export function buildExtrusaoFromBom(bom: FichaTecnica, insumos: Insumo[]): OpFichaExtrusao {
  const formulacao: OpFormulacaoItem[] = (bom.composicao || []).map(item => {
    const matched = matchInsumoForFormulaItem(item, insumos);
    return {
      insumoId: matched?.id || item.insumo_id,
      insumoCodigo: matched?.codigo || item.insumo_codigo,
      insumoNome: matched?.nome || item.insumo_nome,
      percentual: Number(item.proporcao_percentual) || 0,
    };
  });

  return {
    pesoBatidaKg: 100,
    formulacao,
    velocidadePlanejadaKgH: bom.velocidadeMediaKgHora || undefined,
    tratamento: bom.setoresProcesso.includes("IMPRESSÃO") ? "EXTERNO" : "SEM_TRATAMENTO",
    corteExtrusao: "SLIT",
    observacoes: bom.observacoes || "",
  };
}

export function createInitialFichaSetores(
  order: Order,
  fichasBom: FichaTecnica[],
  insumos: Insumo[]
): OpFichaSetores {
  const cat = order.categoriaProduto;
  const matchingBom = fichasBom.find(f => f.categoriaProduto === cat);
  const setoresRota: Sector[] = matchingBom?.setoresProcesso?.length
    ? [...matchingBom.setoresProcesso]
    : getDefaultRotaByCategory(cat);

  const dims = getEffectiveOrderDimensions(order);

  const extrusaoBase = matchingBom
    ? buildExtrusaoFromBom(matchingBom, insumos)
    : {
        pesoBatidaKg: 100,
        formulacao: [],
        tratamento: (setoresRota.includes("IMPRESSÃO") ? "EXTERNO" : "SEM_TRATAMENTO") as OpTratamentoTipo,
        corteExtrusao: "SLIT" as OpCorteExtrusaoTipo,
      };

  return {
    setoresRota,
    extrusao: {
      ...extrusaoBase,
      larguraBobinaFinalMm: dims.fromSheet ? dims.larguraMm ?? undefined : dims.larguraMm ?? undefined,
      espessuraMicras: dims.fromSheet ? dims.espessuraMicras ?? undefined : dims.espessuraMicras ?? undefined,
    },
  };
}

export function findPreviousOrderWithSheet(order: Order, allOrders: Order[]): Order | undefined {
  const targetClient = (order.cliente || "").trim().toUpperCase();
  const targetItem = (order.descricaoItem || "").trim().toUpperCase();
  if (!targetClient && !targetItem) return undefined;

  const candidates = allOrders
    .filter(o => o.id !== order.id && Boolean(o.fichaSetores?.extrusao))
    .filter(o => {
      const cli = (o.cliente || "").trim().toUpperCase();
      const item = (o.descricaoItem || "").trim().toUpperCase();
      if (targetClient && targetItem) {
        return cli === targetClient && item === targetItem;
      }
      return targetItem ? item === targetItem : cli === targetClient;
    })
    .sort((a, b) => (b.emitidaEm || b.data || "").localeCompare(a.emitidaEm || a.data || ""));

  if (candidates.length > 0) return candidates[0];

  // Fallback por item mesmo que de outro cliente se o item for idêntico
  if (targetItem) {
    return allOrders
      .filter(o => o.id !== order.id && Boolean(o.fichaSetores?.extrusao))
      .find(o => (o.descricaoItem || "").trim().toUpperCase() === targetItem);
  }
  return undefined;
}

export function calculateBatchWeightsKg(
  formulacao: OpFormulacaoItem[] = [],
  pesoBatidaKg = 100
): Array<OpFormulacaoItem & { kgPorBatida: number }> {
  const batida = Number(pesoBatidaKg) > 0 ? Number(pesoBatidaKg) : 100;
  return formulacao.map(item => ({
    ...item,
    kgPorBatida: Math.round(((batida * (Number(item.percentual) || 0)) / 100) * 1000) / 1000,
  }));
}

export function getFormulacaoSumPct(formulacao: OpFormulacaoItem[] = []): number {
  const sum = formulacao.reduce((acc, item) => acc + (Number(item.percentual) || 0), 0);
  return Math.round(sum * 100) / 100;
}

export function getLayerFormulacaoSumPct(
  formulacao: OpFormulacaoItem[] = [],
  camadaId: OpExtrusaoCamadaId,
  camadasConfig: OpExtrusaoCamadaConfig[]
): number {
  const layerCfg = camadasConfig.find(c => c.id === camadaId);
  const items = formulacao.filter(item => (item.camada || camadasConfig[0]?.id || "UNICA") === camadaId);
  const sum = items.reduce((acc, item) => {
    if (item.percentualNaCamada !== undefined) {
      return acc + (Number(item.percentualNaCamada) || 0);
    }
    if (layerCfg && layerCfg.proporcaoPct > 0 && item.camada) {
      return acc + ((Number(item.percentual) || 0) / layerCfg.proporcaoPct) * 100;
    }
    return acc + (Number(item.percentual) || 0);
  }, 0);
  return Math.round(sum * 100) / 100;
}

export function validateExtrusaoForEmission(order: Order): {
  valid: boolean;
  errors: string[];
  sumPct: number;
} {
  const errors: string[] = [];
  const ext = order.fichaSetores?.extrusao;
  const sumPct = getFormulacaoSumPct(ext?.formulacao || []);

  if (!order.numeroOp || !order.numeroOp.trim()) {
    errors.push("Informe o número da OP antes de emitir.");
  }
  if (!ext) {
    errors.push("Preencha a ficha técnica de Extrusão.");
    return { valid: false, errors, sumPct: 0 };
  }

  const hasLayers = Boolean(ext.camadasConfig && ext.camadasConfig.length > 1) ||
    ext.maquinaExtrusao === "EF1" ||
    ext.maquinaExtrusao === "EF3";

  if (!ext.formulacao || ext.formulacao.length === 0) {
    errors.push("Adicione ao menos 1 insumo na formulação da Extrusão.");
  } else if (hasLayers) {
    const camadas = getEffectiveCamadasConfig(ext);
    const totalCamadasPct = Math.round(camadas.reduce((acc, c) => acc + (Number(c.proporcaoPct) || 0), 0) * 100) / 100;
    if (Math.abs(totalCamadasPct - 100) > 0.05) {
      errors.push(`As proporções das camadas somam ${totalCamadasPct.toFixed(1)}% (precisam fechar em 100,0%).`);
    }
    for (const c of camadas) {
      if ((Number(c.proporcaoPct) || 0) <= 0) continue;
      const layerItems = (ext.formulacao || []).filter(
        item => (item.camada || camadas[0]?.id || "UNICA") === c.id
      );
      if (layerItems.length === 0) {
        errors.push(`Adicione ao menos 1 resina na ${c.nome}.`);
      } else {
        const layerSum = getLayerFormulacaoSumPct(ext.formulacao || [], c.id, camadas);
        if (Math.abs(layerSum - 100) > 0.1) {
          errors.push(`A ${c.nome} soma ${layerSum.toFixed(1)}% (precisa fechar em 100,0%).`);
        }
      }
    }
  } else if (Math.abs(sumPct - 100) > 0.05) {
    errors.push(`A formulação soma ${sumPct.toFixed(1)}% (precisa fechar em 100,0%).`);
  }

  if (!ext.espessuraMicras || Number(ext.espessuraMicras) <= 0) {
    errors.push("Informe a espessura em micras (µm).");
  }
  if (!ext.larguraBobinaFinalMm || Number(ext.larguraBobinaFinalMm) <= 0) {
    errors.push("Informe a largura da bobina final (mm).");
  }
  if (
    (!ext.pesoBobinaKg || Number(ext.pesoBobinaKg) <= 0) &&
    (!ext.comprimentoBobinaM || Number(ext.comprimentoBobinaM) <= 0)
  ) {
    errors.push("Informe o peso (kg) ou comprimento (m) da bobina final.");
  }
  if (!ext.tratamento) {
    errors.push("Selecione o tipo de tratamento (interno, externo ou sem).");
  }
  if (!ext.corteExtrusao) {
    errors.push("Selecione o corte na extrusão (Slit, Gilete ou Sem corte).");
  }

  return {
    valid: errors.length === 0,
    errors,
    sumPct,
  };
}

export function getNextRevisionCode(current?: string): string {
  if (!current || !current.trim()) return "Rev. A";
  const match = current.trim().match(/Rev\.\s*([A-Z])/i);
  if (!match) return "Rev. A";
  const code = match[1].toUpperCase().charCodeAt(0);
  if (code >= 90) return "Rev. Z+";
  return `Rev. ${String.fromCharCode(code + 1)}`;
}

function formatEtiquetaMedidas(larguraMm: number, espessuraMicras: number): string {
  const larguraCm = Number((larguraMm / 10).toFixed(1))
    .toString()
    .replace(".", ",")
    .replace(/,0$/, "");
  const espMm = Number((espessuraMicras / 1000).toFixed(3))
    .toString()
    .replace(".", ",");
  return `${larguraCm}X${espMm}`;
}

/**
 * Extrai dimensões técnicas priorizando a ficha do setor correspondente
 * (Rebobinadeira usa `rebobinadeira.larguraFinalMm`; Extrusão usa `extrusao.larguraBobinaFinalMm`),
 * com fallback automático para a descrição do item.
 */
export function getEffectiveOrderDimensions(
  order?: Order | null,
  targetSector?: string | null
): {
  larguraMm: number | null;
  espessuraMicras: number | null;
  medidaEtiqueta: string;
  fromSheet: boolean;
} {
  const ext = order?.fichaSetores?.extrusao;
  const reb = order?.fichaSetores?.rebobinadeira;
  const corte = order?.fichaSetores?.corte;

  const sectorUpper = String(targetSector || "").toUpperCase();
  const isRebobinadeira = sectorUpper.includes("REBOBIN") || /\bRB\d*\b/.test(sectorUpper);
  const isCorte = sectorUpper.includes("CORTE") || sectorUpper.includes("SOLDA");

  const extLarg = ext?.larguraBobinaFinalMm && Number(ext.larguraBobinaFinalMm) > 0
    ? Number(ext.larguraBobinaFinalMm)
    : null;
  const rebLarg = reb?.larguraFinalMm && Number(reb.larguraFinalMm) > 0
    ? Number(reb.larguraFinalMm)
    : null;
  const sheetEsp = ext?.espessuraMicras && Number(ext.espessuraMicras) > 0
    ? Number(ext.espessuraMicras)
    : null;

  const desc = (order?.descricaoItem || "").trim();
  const dimMatch = desc.match(/(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)/);
  const descRawL = dimMatch ? parseFloat(dimMatch[1].replace(",", ".")) : NaN;
  const descRawE = dimMatch ? parseFloat(dimMatch[2].replace(",", ".")) : NaN;
  const descLarguraMm = !isNaN(descRawL) && descRawL > 0
    ? (descRawL < 200 ? Math.round(descRawL * 10) : descRawL)
    : null;
  const descEspMicras = !isNaN(descRawE) && descRawE > 0
    ? (descRawE < 1 ? Math.round(descRawE * 1000) : descRawE)
    : null;
  const descMedida = dimMatch
    ? `${dimMatch[1].replace(/\s+/g, "")}X${dimMatch[2].replace(/\s+/g, "")}`.toUpperCase()
    : null;
  const matchMicras = desc.match(/(\d+)\s*(?:mic|µm)/i);
  const fallbackEspMicras = descEspMicras || (matchMicras ? Number(matchMicras[1]) : null);

  if (isRebobinadeira) {
    const effectiveEsp = sheetEsp || fallbackEspMicras;
    if (rebLarg && effectiveEsp) {
      return {
        larguraMm: rebLarg,
        espessuraMicras: effectiveEsp,
        medidaEtiqueta: formatEtiquetaMedidas(rebLarg, effectiveEsp),
        fromSheet: true,
      };
    }
    if (descLarguraMm && effectiveEsp) {
      return {
        larguraMm: rebLarg || descLarguraMm,
        espessuraMicras: effectiveEsp,
        medidaEtiqueta: formatEtiquetaMedidas(rebLarg || descLarguraMm, effectiveEsp),
        fromSheet: Boolean(rebLarg),
      };
    }
    if (descMedida) {
      return {
        larguraMm: rebLarg || descLarguraMm,
        espessuraMicras: effectiveEsp,
        medidaEtiqueta: descMedida,
        fromSheet: Boolean(rebLarg || sheetEsp),
      };
    }
    if (extLarg && effectiveEsp) {
      return {
        larguraMm: rebLarg || extLarg,
        espessuraMicras: effectiveEsp,
        medidaEtiqueta: formatEtiquetaMedidas(rebLarg || extLarg, effectiveEsp),
        fromSheet: Boolean(rebLarg || sheetEsp),
      };
    }
    return {
      larguraMm: rebLarg || extLarg || null,
      espessuraMicras: effectiveEsp,
      medidaEtiqueta: "54X0,08",
      fromSheet: Boolean(rebLarg || sheetEsp),
    };
  }

  if (isCorte && corte?.medidasSaco) {
    const corteMatch = corte.medidasSaco.trim().match(/(\d+(?:[.,]\d+)?\s*[xX*]\s*\d+(?:[.,]\d+)?(?:\s*[xX*]\s*\d+(?:[.,]\d+)?)?)/);
    if (corteMatch) {
      return {
        larguraMm: descLarguraMm || extLarg,
        espessuraMicras: sheetEsp || fallbackEspMicras,
        medidaEtiqueta: corteMatch[1].replace(/\s+/g, "").toUpperCase(),
        fromSheet: true,
      };
    }
  }

  const sheetLarg = extLarg;
  const effectiveNonRebEsp = sheetEsp || fallbackEspMicras;

  if (sheetLarg && sheetLarg > 0) {
    if (effectiveNonRebEsp && effectiveNonRebEsp > 0) {
      return {
        larguraMm: sheetLarg,
        espessuraMicras: effectiveNonRebEsp,
        medidaEtiqueta: formatEtiquetaMedidas(sheetLarg, effectiveNonRebEsp),
        fromSheet: true,
      };
    }
    const larguraCm = Number((sheetLarg / 10).toFixed(1))
      .toString()
      .replace(".", ",")
      .replace(/,0$/, "");
    return {
      larguraMm: sheetLarg,
      espessuraMicras: null,
      medidaEtiqueta: larguraCm,
      fromSheet: true,
    };
  }

  if (dimMatch && descMedida) {
    return {
      larguraMm: descLarguraMm,
      espessuraMicras: sheetEsp || descEspMicras,
      medidaEtiqueta: descMedida,
      fromSheet: Boolean(sheetEsp),
    };
  }

  return {
    larguraMm: null,
    espessuraMicras: effectiveNonRebEsp || null,
    medidaEtiqueta: "54X0,08",
    fromSheet: Boolean(sheetEsp),
  };
}

export function getOrderFormulationCostPerKg(
  order: { fichaSetores?: OpFichaSetores } | null | undefined,
  insumos: Insumo[]
): { valor: number; fromFormula: boolean; estimado: boolean } | null {
  const formula = order?.fichaSetores?.extrusao?.formulacao;
  if (!formula || formula.length === 0) return null;

  let totalPct = 0;
  let weightedCost = 0;
  let anyMissingPrice = false;

  for (const item of formula) {
    const pct = Number(item.percentual) || 0;
    if (pct <= 0) continue;
    const matched = matchInsumoForFormulaItem(item, insumos);
    const unitCost = matched && Number(matched.custo_unitario_medio) > 0
      ? Number(matched.custo_unitario_medio)
      : 8.45;
    if (!matched || Number(matched.custo_unitario_medio) <= 0) {
      anyMissingPrice = true;
    }
    weightedCost += unitCost * (pct / 100);
    totalPct += pct;
  }

  if (totalPct <= 0) return null;
  if (Math.abs(totalPct - 100) > 0.1) {
    weightedCost = (weightedCost / totalPct) * 100;
  }

  return {
    valor: Math.round(weightedCost * 10000) / 10000,
    fromFormula: true,
    estimado: anyMissingPrice,
  };
}

export function buildMultiResinDeductions(
  order: Order,
  pesoTotalKg: number,
  insumos: Insumo[]
): BaixaInsumoMultipla[] {
  const formula = order.fichaSetores?.extrusao?.formulacao;
  if (!formula || formula.length === 0 || pesoTotalKg <= 0) return [];

  const result: BaixaInsumoMultipla[] = [];
  for (const item of formula) {
    const pct = Number(item.percentual) || 0;
    if (pct <= 0) continue;
    const matched = matchInsumoForFormulaItem(item, insumos);
    if (!matched) continue;

    const qtdKg = Math.round(((pesoTotalKg * pct) / 100) * 100) / 100;
    if (qtdKg <= 0) continue;

    // Agrupa se o mesmo insumo aparecer mais de uma vez
    const existing = result.find(r => r.insumoId === matched.id);
    if (existing) {
      existing.percentual = Math.round((existing.percentual + pct) * 100) / 100;
      existing.quantidadeKg = Math.round((existing.quantidadeKg + qtdKg) * 100) / 100;
    } else {
      result.push({
        insumoId: matched.id,
        insumoCodigo: matched.codigo,
        insumoNome: matched.nome,
        percentual: pct,
        quantidadeKg: qtdKg,
      });
    }
  }
  return result;
}
