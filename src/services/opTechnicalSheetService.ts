import {
  BaixaInsumoMultipla,
  FichaTecnica,
  Insumo,
  OpCorteExtrusaoTipo,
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
  if (!ext.formulacao || ext.formulacao.length === 0) {
    errors.push("Adicione ao menos 1 insumo na formulação da Extrusão.");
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

/**
 * Extrai dimensões técnicas priorizando a Ficha de Extrusão estruturada da OP,
 * com fallback automático para a descrição do item (compatibilidade com OPs antigas).
 */
export function getEffectiveOrderDimensions(order?: Order | null): {
  larguraMm: number | null;
  espessuraMicras: number | null;
  medidaEtiqueta: string;
  fromSheet: boolean;
} {
  const ext = order?.fichaSetores?.extrusao;
  const sheetLarg = ext?.larguraBobinaFinalMm ? Number(ext.larguraBobinaFinalMm) : null;
  const sheetEsp = ext?.espessuraMicras ? Number(ext.espessuraMicras) : null;

  if (sheetLarg && sheetLarg > 0 && sheetEsp && sheetEsp > 0) {
    const larguraCm = Number((sheetLarg / 10).toFixed(1)).toString().replace(".", ",").replace(/,0$/, "");
    const espMm = Number((sheetEsp / 1000).toFixed(3)).toString().replace(".", ",");
    return {
      larguraMm: sheetLarg,
      espessuraMicras: sheetEsp,
      medidaEtiqueta: `${larguraCm}X${espMm}`,
      fromSheet: true,
    };
  }

  // Fallback para campos legados ou descrição textual
  const desc = (order?.descricaoItem || "").trim();
  const dimMatch = desc.match(/(\d+(?:[.,]\d+)?)\s*[xX*]\s*(\d+(?:[.,]\d+)?)/);
  if (dimMatch) {
    const rawL = parseFloat(dimMatch[1].replace(",", "."));
    const rawE = parseFloat(dimMatch[2].replace(",", "."));
    const larguraMm = !isNaN(rawL) && rawL > 0 ? (rawL < 200 ? Math.round(rawL * 10) : rawL) : null;
    const espessuraMicras = !isNaN(rawE) && rawE > 0 ? (rawE < 1 ? Math.round(rawE * 1000) : rawE) : null;
    return {
      larguraMm: sheetLarg || larguraMm,
      espessuraMicras: sheetEsp || espessuraMicras,
      medidaEtiqueta: `${dimMatch[1].replace(/\s+/g, "")}X${dimMatch[2].replace(/\s+/g, "")}`.toUpperCase(),
      fromSheet: Boolean(sheetLarg || sheetEsp),
    };
  }

  const matchMicras = desc.match(/(\d+)\s*(?:mic|µm)/i);
  return {
    larguraMm: sheetLarg || null,
    espessuraMicras: sheetEsp || (matchMicras ? Number(matchMicras[1]) : null),
    medidaEtiqueta: sheetLarg && sheetEsp
      ? `${Math.round(sheetLarg / 10)}X${(sheetEsp / 1000).toFixed(2).replace(".", ",")}`
      : "54X0,08",
    fromSheet: Boolean(sheetLarg || sheetEsp),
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
