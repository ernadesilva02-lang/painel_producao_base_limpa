import {
  LaudoTecnico,
  MovimentacaoEstoque,
  Order,
  PaleteRomaneio,
  ProdutoAcabadoLote,
  StatusProdutoAcabado,
  StatusQualidadeAcabado,
} from "../types/forpack";
import {
  loadProdutosAcabados,
  saveMovimentacaoEstoque,
  saveProdutoAcabado,
} from "./supabaseApi";
import { getActiveTenantBranding, formatTenantHeaderIdentity } from "./tenantService";
import { generateQrCodeSvg } from "../components/EtiquetaBobinaZebra";

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "").replace(/[&<>"']/g, (c) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return map[c] || c;
  });
}

export function normalizeOpKey(val?: string | null): string {
  return String(val || "")
    .replace(/^(OP|PED)\s*#?/i, "")
    .trim()
    .toUpperCase();
}

export function doesLotMatchOrder(lot: ProdutoAcabadoLote, order: Order): boolean {
  if (lot.op_id && lot.op_id === order.id) return true;
  const orderOp = normalizeOpKey(order.numeroOp);
  const lotOp = normalizeOpKey(lot.numero_op || lot.op_id);
  if (orderOp && lotOp && orderOp === lotOp) return true;
  const orderPed = normalizeOpKey(order.numeroPedido);
  const lotPed = normalizeOpKey(lot.numero_pedido);
  if (orderPed && lotPed && orderPed === lotPed) return true;
  return false;
}

/**
 * Determina se um palete fechado corresponde ao estágio final da OP (Produto Acabado)
 * e deve dar entrada automática no Estoque de Produtos Acabados.
 */
export function isFinalSectorPalete(palete: PaleteRomaneio, order?: Order | null): boolean {
  const sector = String(palete.setor || "").toUpperCase().trim();
  const dest = String(palete.setorDestino || "").toUpperCase().trim();

  if (
    dest.includes("EXPED") ||
    dest.includes("ACAB") ||
    dest.includes("CLIENTE") ||
    dest.includes("ESTOQ")
  ) {
    return true;
  }

  if (sector.includes("CORTE") || sector.includes("SOLDA")) {
    return true;
  }

  // Extrusão quase sempre é intermediária, a menos que marcada explicitamente para expedição (tratado acima)
  if (sector.includes("EXTRUS")) {
    return false;
  }

  // Se houver rota definida na ficha técnica da OP, verifica se este setor é o último da rota
  const rota = order?.fichaSetores?.setoresRota;
  if (rota && rota.length > 0) {
    const lastSector = String(rota[rota.length - 1] || "").toUpperCase();
    if (lastSector && sector.includes(lastSector.slice(0, 5))) {
      return true;
    }
    if (rota.some((r) => r.toUpperCase().includes("CORTE")) && !sector.includes("CORTE")) {
      return false;
    }
  }

  // Rebobinadeira sem destino intermediário explícito (ex: bobinas prontas para o cliente)
  if (sector.includes("REBOBIN") && !dest) {
    const cat = String(order?.categoriaProduto || "").toUpperCase();
    if (!cat.startsWith("SACO")) {
      return true;
    }
  }

  return false;
}

export function computeLotStatus(params: {
  pesoInicial: number;
  pesoDisponivel: number;
  volumesDisponiveis: number;
  statusQualidade: StatusQualidadeAcabado;
  reservadoParaCliente?: string | null;
}): StatusProdutoAcabado {
  const pesoDisp = Math.max(0, Number(params.pesoDisponivel) || 0);
  const volDisp = Math.max(0, Math.round(Number(params.volumesDisponiveis) || 0));

  if (pesoDisp <= 0.05 && volDisp <= 0) {
    return "EXPEDIDO";
  }

  if (params.statusQualidade === "REPROVADO" || params.statusQualidade === "PENDENTE") {
    return "AGUARDANDO_LIBERACAO";
  }

  if (params.reservadoParaCliente && params.reservadoParaCliente.trim()) {
    return "RESERVADO";
  }

  if (pesoDisp < Math.max(0, Number(params.pesoInicial) || 0) - 0.1) {
    return "PARCIAL";
  }

  return "DISPONIVEL";
}

export async function registrarEntradaPaleteAcabado(
  palete: PaleteRomaneio,
  order?: Order | null,
  opts?: {
    localizacao?: string;
    statusQualidade?: StatusQualidadeAcabado;
    numeroLaudo?: string;
    responsavel?: string;
  }
): Promise<ProdutoAcabadoLote | null> {
  const pesoLiq = round2(palete.pesoLiquidoTotal || palete.pesoBrutoTotal || 0);
  if (pesoLiq <= 0) return null;

  const existing = await loadProdutosAcabados();
  const opLabel = order?.numeroOp || palete.numeroOp || order?.numeroPedido || palete.numeroPedido || "OP";
  const codigoLote = `PA-${opLabel}-${palete.numeroPalete}`.toUpperCase().replace(/\s+/g, "-");

  const already = existing.find(
    (l) => l.palete_id === palete.id || l.codigo_lote.toUpperCase() === codigoLote
  );
  if (already) {
    return already;
  }

  const laudo = order?.fechamento?.laudoTecnico;
  const statusQualidade: StatusQualidadeAcabado =
    opts?.statusQualidade ||
    (laudo?.statusLiberacao as StatusQualidadeAcabado | undefined) ||
    "LIBERADO";
  const numeroLaudo = opts?.numeroLaudo || laudo?.numeroLaudo || null;
  const totalVols = Math.max(1, Number(palete.totalVolumes) || palete.itens?.length || 1);
  const totalUnidades =
    palete.totalUnidades && Number(palete.totalUnidades) > 0
      ? Math.round(Number(palete.totalUnidades))
      : null;

  const status = computeLotStatus({
    pesoInicial: pesoLiq,
    pesoDisponivel: pesoLiq,
    volumesDisponiveis: totalVols,
    statusQualidade,
  });

  const saved = await saveProdutoAcabado({
    codigo_lote: codigoLote,
    op_id: order?.id || palete.opId || null,
    numero_op: order?.numeroOp || palete.numeroOp || null,
    numero_pedido: order?.numeroPedido || palete.numeroPedido || null,
    palete_id: palete.id,
    numero_palete: palete.numeroPalete,
    cliente: order?.cliente || palete.cliente || "CLIENTE NÃO INFORMADO",
    descricao_item: order?.descricaoItem || palete.descricaoItem || "PRODUTO ACABADO",
    material: order?.material || null,
    categoria_produto: order?.categoriaProduto || null,
    medidas: palete.medidas || null,
    origem: "PALETE_FINAL",
    setor_origem: String(palete.setor || "CORTE"),
    numero_laudo: numeroLaudo,
    status_qualidade: statusQualidade,
    peso_inicial_kg: pesoLiq,
    peso_disponivel_kg: pesoLiq,
    volumes_iniciais: totalVols,
    volumes_disponiveis: totalVols,
    unidades_iniciais: totalUnidades,
    unidades_disponiveis: totalUnidades,
    localizacao: opts?.localizacao || "EXPEDIÇÃO · RECEBIMENTO",
    status,
    data_entrada: palete.data || new Date().toISOString().slice(0, 10),
    observacoes: palete.observacoes || `Entrada automática via fechamento de palete ${palete.numeroPalete}`,
  });

  try {
    await saveMovimentacaoEstoque({
      tipo_movimento: "ENTRADA_ACABADO",
      tipo_item: "ACABADO",
      item_id: saved.id,
      item_nome: saved.descricao_item,
      lote_acabado_id: saved.id,
      op_id: saved.op_id,
      setor: saved.setor_origem || "CORTE",
      quantidade: pesoLiq,
      unidade: "KG",
      documento_referencia: saved.codigo_lote,
      cliente_destino: saved.cliente,
      volumes_movimentados: totalVols,
      unidades_movimentadas: totalUnidades,
      responsavel: opts?.responsavel || palete.operador || "Operador",
      observacao: `Entrada automática do palete ${palete.numeroPalete} (${totalVols} vol / ${pesoLiq.toFixed(1)} kg).`,
    });
  } catch (err) {
    console.warn("Aviso ao registrar movimento ENTRADA_ACABADO do palete:", err);
  }

  return saved;
}

export async function conciliarOpFechamentoAcabado(params: {
  order: Order;
  pesoFinal: number;
  laudoTecnico: LaudoTecnico;
  responsavel: string;
  registrarSaldoComplementar?: boolean;
}): Promise<{ stampedCount: number; createdComplement: ProdutoAcabadoLote | null }> {
  const { order, pesoFinal, laudoTecnico, responsavel, registrarSaldoComplementar = true } = params;
  const allLots = await loadProdutosAcabados();
  const opLots = allLots.filter((l) => doesLotMatchOrder(l, order));

  const qualidadeFromLaudo: StatusQualidadeAcabado =
    (laudoTecnico.statusLiberacao as StatusQualidadeAcabado) || "LIBERADO";

  let stampedCount = 0;
  let existingInitialKg = 0;

  for (const lot of opLots) {
    existingInitialKg += Number(lot.peso_inicial_kg) || 0;
    const nextStatus =
      lot.status === "EXPEDIDO"
        ? "EXPEDIDO"
        : computeLotStatus({
            pesoInicial: lot.peso_inicial_kg,
            pesoDisponivel: lot.peso_disponivel_kg,
            volumesDisponiveis: lot.volumes_disponiveis,
            statusQualidade: qualidadeFromLaudo,
            reservadoParaCliente: lot.reservado_para_cliente,
          });

    await saveProdutoAcabado({
      ...lot,
      numero_laudo: laudoTecnico.numeroLaudo,
      status_qualidade: qualidadeFromLaudo,
      status: nextStatus,
    });
    stampedCount++;
  }

  let createdComplement: ProdutoAcabadoLote | null = null;
  const uncoveredKg = round2((Number(pesoFinal) || 0) - existingInitialKg);

  if (registrarSaldoComplementar && uncoveredKg > 1) {
    const opLabel = order.numeroOp || order.numeroPedido || order.id;
    const existingFech = opLots.find((l) => l.origem === "FECHAMENTO_OP");
    if (!existingFech) {
      const code = `PA-${opLabel}-FECH`.toUpperCase().replace(/\s+/g, "-");
      const nextStatus = computeLotStatus({
        pesoInicial: uncoveredKg,
        pesoDisponivel: uncoveredKg,
        volumesDisponiveis: 1,
        statusQualidade: qualidadeFromLaudo,
      });

      createdComplement = await saveProdutoAcabado({
        codigo_lote: code,
        op_id: order.id,
        numero_op: order.numeroOp || null,
        numero_pedido: order.numeroPedido || null,
        cliente: order.cliente,
        descricao_item: order.descricaoItem,
        material: order.material || null,
        categoria_produto: order.categoriaProduto || null,
        medidas:
          laudoTecnico.larguraConferidaMm && laudoTecnico.espessuraConferidaMicras
            ? `${laudoTecnico.larguraConferidaMm}MM·${laudoTecnico.espessuraConferidaMicras}µM`
            : null,
        origem: "FECHAMENTO_OP",
        setor_origem: "FECHAMENTO OP",
        numero_laudo: laudoTecnico.numeroLaudo,
        status_qualidade: qualidadeFromLaudo,
        peso_inicial_kg: uncoveredKg,
        peso_disponivel_kg: uncoveredKg,
        volumes_iniciais: 1,
        volumes_disponiveis: 1,
        localizacao: "EXPEDIÇÃO · AGUARDANDO ENDEREÇO",
        status: nextStatus,
        data_entrada: new Date().toISOString().slice(0, 10),
        observacoes:
          existingInitialKg > 0
            ? `Saldo complementar apurado no fechamento técnico da OP #${opLabel} (${existingInitialKg.toFixed(1)} kg já em paletes).`
            : `Saldo integral apurado no fechamento técnico da OP #${opLabel}.`,
      });

      try {
        await saveMovimentacaoEstoque({
          tipo_movimento: "ENTRADA_ACABADO",
          tipo_item: "ACABADO",
          item_id: createdComplement.id,
          item_nome: createdComplement.descricao_item,
          lote_acabado_id: createdComplement.id,
          op_id: order.id,
          setor: "FECHAMENTO OP",
          quantidade: uncoveredKg,
          unidade: "KG",
          documento_referencia: laudoTecnico.numeroLaudo || code,
          cliente_destino: order.cliente,
          volumes_movimentados: 1,
          responsavel: responsavel || "PCP",
          observacao: `Entrada automática no fechamento técnico da OP #${opLabel} (Laudo ${laudoTecnico.numeroLaudo}).`,
        });
      } catch (err) {
        console.warn("Aviso ao registrar movimentação ENTRADA_ACABADO do fechamento:", err);
      }
    }
  }

  return { stampedCount, createdComplement };
}

export interface EntradaManualAcabadoInput {
  codigoLote?: string;
  order?: Order | null;
  numeroOp?: string;
  numeroPedido?: string;
  cliente: string;
  descricaoItem: string;
  material?: string;
  medidas?: string;
  pesoKg: number;
  volumes: number;
  unidades?: number;
  localizacao?: string;
  statusQualidade: StatusQualidadeAcabado;
  numeroLaudo?: string;
  observacoes?: string;
  responsavel: string;
}

export async function registrarEntradaManualAcabado(
  input: EntradaManualAcabadoInput
): Promise<ProdutoAcabadoLote> {
  const peso = round2(input.pesoKg);
  if (peso <= 0) throw new Error("Informe um peso válido maior que 0 kg.");
  if (!input.cliente.trim()) throw new Error("Informe o cliente proprietário/destinatário.");
  if (!input.descricaoItem.trim()) throw new Error("Informe a descrição do produto acabado.");

  const vols = Math.max(1, Math.round(Number(input.volumes) || 1));
  const units =
    input.unidades && Number(input.unidades) > 0 ? Math.round(Number(input.unidades)) : null;

  const opRef = input.order?.numeroOp || input.numeroOp?.trim() || "MAN";
  const code =
    input.codigoLote?.trim() ||
    `PA-${opRef}-${Date.now().toString(36).slice(-4)}`.toUpperCase().replace(/\s+/g, "-");

  const status = computeLotStatus({
    pesoInicial: peso,
    pesoDisponivel: peso,
    volumesDisponiveis: vols,
    statusQualidade: input.statusQualidade,
  });

  const saved = await saveProdutoAcabado({
    codigo_lote: code,
    op_id: input.order?.id || null,
    numero_op: input.order?.numeroOp || input.numeroOp?.trim() || null,
    numero_pedido: input.order?.numeroPedido || input.numeroPedido?.trim() || null,
    cliente: input.cliente.trim(),
    descricao_item: input.descricaoItem.trim(),
    material: input.material?.trim() || input.order?.material || null,
    categoria_produto: input.order?.categoriaProduto || null,
    medidas: input.medidas?.trim() || null,
    origem: "MANUAL",
    setor_origem: "EXPEDIÇÃO (MANUAL)",
    numero_laudo: input.numeroLaudo?.trim() || input.order?.fechamento?.laudoTecnico?.numeroLaudo || null,
    status_qualidade: input.statusQualidade,
    peso_inicial_kg: peso,
    peso_disponivel_kg: peso,
    volumes_iniciais: vols,
    volumes_disponiveis: vols,
    unidades_iniciais: units,
    unidades_disponiveis: units,
    localizacao: input.localizacao?.trim() || "EXPEDIÇÃO · GALPÃO",
    status,
    data_entrada: new Date().toISOString().slice(0, 10),
    observacoes: input.observacoes?.trim() || "Entrada avulsa/manual registrada no estoque acabado.",
  });

  await saveMovimentacaoEstoque({
    tipo_movimento: "ENTRADA_ACABADO",
    tipo_item: "ACABADO",
    item_id: saved.id,
    item_nome: saved.descricao_item,
    lote_acabado_id: saved.id,
    op_id: saved.op_id,
    setor: "EXPEDICAO",
    quantidade: peso,
    unidade: "KG",
    documento_referencia: saved.codigo_lote,
    cliente_destino: saved.cliente,
    volumes_movimentados: vols,
    unidades_movimentadas: units,
    responsavel: input.responsavel,
    observacao: `Entrada manual de produto acabado (${vols} vol / ${peso.toFixed(1)} kg).`,
  });

  return saved;
}

export interface ExpedicaoAcabadoInput {
  lote: ProdutoAcabadoLote;
  pesoKg: number;
  volumes: number;
  unidades?: number;
  baixaTotal?: boolean;
  clienteDestino: string;
  numeroNf: string;
  transportadora?: string;
  observacao?: string;
  responsavel: string;
}

export async function expedirProdutoAcabado(
  params: ExpedicaoAcabadoInput
): Promise<{ updatedLot: ProdutoAcabadoLote; movement: MovimentacaoEstoque }> {
  const { lote, clienteDestino, numeroNf, transportadora, observacao, responsavel } = params;

  if (lote.status_qualidade === "REPROVADO") {
    throw new Error("Este lote está REPROVADO pelo Controle de Qualidade e não pode ser expedido.");
  }
  if (!clienteDestino.trim()) {
    throw new Error("Informe o cliente destinatário da expedição.");
  }
  if (!numeroNf.trim()) {
    throw new Error("Informe o número da Nota Fiscal (NF-e).");
  }

  const pesoAtual = round2(lote.peso_disponivel_kg);
  const volsAtual = Math.max(0, Math.round(lote.volumes_disponiveis || 0));
  const unitsAtual =
    lote.unidades_disponiveis != null ? Math.max(0, Math.round(lote.unidades_disponiveis)) : null;

  const pesoSaida = params.baixaTotal ? pesoAtual : round2(params.pesoKg);
  const volsSaida = params.baixaTotal
    ? volsAtual
    : Math.max(0, Math.round(Number(params.volumes) || 0));
  const unitsSaida =
    unitsAtual != null
      ? params.baixaTotal
        ? unitsAtual
        : Math.max(0, Math.round(Number(params.unidades) || 0))
      : null;

  if (pesoSaida <= 0) {
    throw new Error("O peso a expedir deve ser maior que 0 kg.");
  }
  if (pesoSaida > pesoAtual + 0.05) {
    throw new Error(
      `Peso solicitado (${pesoSaida.toFixed(1)} kg) supera o saldo disponível (${pesoAtual.toFixed(1)} kg).`
    );
  }
  if (volsSaida > volsAtual) {
    throw new Error(
      `Volumes solicitados (${volsSaida}) superam os disponíveis (${volsAtual}).`
    );
  }

  const remPeso = params.baixaTotal ? 0 : Math.max(0, round2(pesoAtual - pesoSaida));
  const remVols = params.baixaTotal ? 0 : Math.max(0, volsAtual - volsSaida);
  const remUnits =
    unitsAtual != null
      ? params.baixaTotal
        ? 0
        : Math.max(0, unitsAtual - (unitsSaida || 0))
      : null;

  const isZero = params.baixaTotal || (remPeso <= 0.1 && remVols <= 0);
  const finalPeso = isZero ? 0 : remPeso;
  const finalVols = isZero ? 0 : remVols;
  const finalUnits = unitsAtual != null ? (isZero ? 0 : remUnits) : null;

  const nextStatus = computeLotStatus({
    pesoInicial: lote.peso_inicial_kg,
    pesoDisponivel: finalPeso,
    volumesDisponiveis: finalVols,
    statusQualidade: lote.status_qualidade,
    reservadoParaCliente: isZero ? null : lote.reservado_para_cliente,
  });

  const updatedLot = await saveProdutoAcabado({
    ...lote,
    peso_disponivel_kg: finalPeso,
    volumes_disponiveis: finalVols,
    unidades_disponiveis: finalUnits,
    reservado_para_cliente: isZero ? null : lote.reservado_para_cliente,
    status: nextStatus,
  });

  const cleanNf = numeroNf.trim();
  const cleanCli = clienteDestino.trim();
  const cleanTransp = transportadora?.trim() || null;

  const movement = await saveMovimentacaoEstoque({
    tipo_movimento: "EXPEDICAO_NF",
    tipo_item: "ACABADO",
    item_id: lote.id,
    item_nome: lote.descricao_item,
    lote_acabado_id: lote.id,
    op_id: lote.op_id,
    setor: "EXPEDICAO",
    quantidade: pesoSaida,
    unidade: "KG",
    documento_referencia: `NF ${cleanNf}`,
    cliente_destino: cleanCli,
    numero_nf: cleanNf,
    transportadora: cleanTransp,
    volumes_movimentados: volsSaida,
    unidades_movimentadas: unitsSaida,
    responsavel: responsavel.trim() || "Expedição",
    observacao: [
      `Expedição ${isZero ? "TOTAL" : "PARCIAL"} · Lote ${lote.codigo_lote}`,
      `NF-e ${cleanNf}`,
      `Cliente: ${cleanCli}`,
      cleanTransp ? `Transp: ${cleanTransp}` : null,
      `${volsSaida} vol (${pesoSaida.toFixed(1)} kg)`,
      observacao?.trim() || null,
    ]
      .filter(Boolean)
      .join(" · "),
  });

  return { updatedLot, movement };
}

export async function atualizarLoteAcabado(
  lote: ProdutoAcabadoLote,
  patch: {
    localizacao?: string | null;
    reservado_para_cliente?: string | null;
    status_qualidade?: StatusQualidadeAcabado;
    numero_laudo?: string | null;
    observacoes?: string | null;
  },
  responsavel: string
): Promise<ProdutoAcabadoLote> {
  const nextQual = patch.status_qualidade ?? lote.status_qualidade;
  const nextReserva =
    patch.reservado_para_cliente !== undefined
      ? patch.reservado_para_cliente?.trim() || null
      : lote.reservado_para_cliente;

  const nextStatus = computeLotStatus({
    pesoInicial: lote.peso_inicial_kg,
    pesoDisponivel: lote.peso_disponivel_kg,
    volumesDisponiveis: lote.volumes_disponiveis,
    statusQualidade: nextQual,
    reservadoParaCliente: nextReserva,
  });

  const saved = await saveProdutoAcabado({
    ...lote,
    localizacao: patch.localizacao !== undefined ? patch.localizacao?.trim() || null : lote.localizacao,
    reservado_para_cliente: nextReserva,
    status_qualidade: nextQual,
    numero_laudo: patch.numero_laudo !== undefined ? patch.numero_laudo?.trim() || null : lote.numero_laudo,
    observacoes: patch.observacoes !== undefined ? patch.observacoes?.trim() || null : lote.observacoes,
    status: nextStatus,
  });

  const reservaMudou = (lote.reservado_para_cliente || "") !== (nextReserva || "");
  if (reservaMudou) {
    try {
      await saveMovimentacaoEstoque({
        tipo_movimento: "RESERVA_ACABADO",
        tipo_item: "ACABADO",
        item_id: saved.id,
        item_nome: saved.descricao_item,
        lote_acabado_id: saved.id,
        op_id: saved.op_id,
        setor: "EXPEDICAO",
        quantidade: saved.peso_disponivel_kg,
        unidade: "KG",
        documento_referencia: saved.codigo_lote,
        cliente_destino: nextReserva || saved.cliente,
        volumes_movimentados: saved.volumes_disponiveis,
        responsavel,
        observacao: nextReserva
          ? `Lote ${saved.codigo_lote} reservado para ${nextReserva}.`
          : `Reserva removida do lote ${saved.codigo_lote}.`,
      });
    } catch {
      /* ignore log failure */
    }
  }

  return saved;
}

export function printExpedicaoRomaneio(params: {
  lot?: ProdutoAcabadoLote | null;
  movement: MovimentacaoEstoque;
}): boolean {
  const { lot, movement } = params;
  const brand = getActiveTenantBranding();
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0";
  document.body.appendChild(frame);

  const printWin = frame.contentWindow;
  const printDoc = frame.contentDocument;
  if (!printWin || !printDoc) {
    frame.remove();
    return false;
  }

  const nf = movement.numero_nf || movement.documento_referencia || "—";
  const cliente = movement.cliente_destino || lot?.cliente || "—";
  const code = lot?.codigo_lote || movement.documento_referencia || "LOTE";
  const qrSvg = generateQrCodeSvg(code, 76);

  printDoc.open();
  printDoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Romaneio de Expedição · ${escapeHtml(nf)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .head h1 { margin: 0; font-size: 17px; font-weight: 800; }
    .head p { margin: 3px 0 0; font-size: 10px; color: #475569; }
    .nf-box { text-align: right; }
    .nf-box strong { display: block; font-size: 15px; font-family: monospace; color: #0f172a; }
    .nf-box span { font-size: 9px; color: #475569; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 9px 11px; background: #f8fafc; }
    .card h3 { margin: 0 0 6px; font-size: 9px; text-transform: uppercase; letter-spacing: 0.5px; color: #475569; border-bottom: 1px solid #e2e8f0; padding-bottom: 3px; }
    .row { display: flex; justify-content: space-between; margin-bottom: 3px; gap: 8px; }
    .row span { color: #64748b; font-size: 10px; }
    .row strong { color: #0f172a; font-size: 10px; text-align: right; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 16px; }
    th { background: #0f172a; color: #fff; text-align: left; padding: 7px 8px; font-size: 9px; text-transform: uppercase; }
    td { border: 1px solid #cbd5e1; padding: 8px; font-size: 10px; }
    .num { text-align: right; font-family: monospace; font-weight: 700; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr 90px; gap: 18px; align-items: end; margin-top: 28px; }
    .sig { border-top: 1px solid #64748b; padding-top: 5px; text-align: center; font-size: 9px; color: #475569; }
    .sig strong { display: block; color: #0f172a; font-size: 10px; }
    footer { margin-top: 18px; border-top: 1px solid #e2e8f0; padding-top: 6px; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>${escapeHtml(brand.razaoSocial || brand.nomeFantasia)}</h1>
      <p>${escapeHtml(formatTenantHeaderIdentity(brand))}${brand.cnpj ? ` · CNPJ ${escapeHtml(brand.cnpj)}` : ""}</p>
      <p>${escapeHtml(brand.endereco || "")}</p>
    </div>
    <div class="nf-box">
      <strong>ROMANEIO DE EXPEDIÇÃO</strong>
      <span>NF-e: ${escapeHtml(nf)}</span><br/>
      <span>Emitido em ${new Date(movement.created_at || Date.now()).toLocaleString("pt-BR")}</span>
    </div>
  </div>

  <div class="grid">
    <div class="card">
      <h3>Destinatário & Transporte</h3>
      <div class="row"><span>Cliente</span><strong>${escapeHtml(cliente)}</strong></div>
      <div class="row"><span>Nota Fiscal (NF-e)</span><strong>${escapeHtml(nf)}</strong></div>
      <div class="row"><span>Transportadora</span><strong>${escapeHtml(movement.transportadora || "Frota própria / Retira")}</strong></div>
      <div class="row"><span>Responsável Saída</span><strong>${escapeHtml(movement.responsavel || "Expedição")}</strong></div>
    </div>
    <div class="card">
      <h3>Rastreabilidade Industrial</h3>
      <div class="row"><span>Código Lote</span><strong>${escapeHtml(code)}</strong></div>
      <div class="row"><span>OP / Pedido</span><strong>${escapeHtml(lot?.numero_op ? `OP #${lot.numero_op}` : movement.op_id || "—")}</strong></div>
      <div class="row"><span>Laudo Técnico</span><strong>${escapeHtml(lot?.numero_laudo || "—")}</strong></div>
      <div class="row"><span>Qualidade</span><strong>${escapeHtml(lot?.status_qualidade || "LIBERADO")}</strong></div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Lote / Palete</th>
        <th>Descrição do Produto Acabado</th>
        <th>Material</th>
        <th style="text-align:right">Volumes</th>
        <th style="text-align:right">Unidades</th>
        <th style="text-align:right">Peso Expedido</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="font-family:monospace;font-weight:700">${escapeHtml(code)}</td>
        <td>${escapeHtml(lot?.descricao_item || movement.item_nome || "Produto Acabado")}</td>
        <td>${escapeHtml(lot?.material || "—")}</td>
        <td class="num">${movement.volumes_movimentados ?? "—"}</td>
        <td class="num">${movement.unidades_movimentadas != null ? Number(movement.unidades_movimentadas).toLocaleString("pt-BR") : "—"}</td>
        <td class="num">${Number(movement.quantidade || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg</td>
      </tr>
    </tbody>
  </table>

  ${movement.observacao ? `<div class="card"><h3>Observações</h3><div>${escapeHtml(movement.observacao)}</div></div>` : ""}

  <div class="signatures">
    <div class="sig"><strong>${escapeHtml(movement.responsavel || "Expedição")}</strong>Conferente / Expedição</div>
    <div class="sig"><strong>Motorista / Recebedor</strong>Assinatura e RG</div>
    <div style="text-align:center">${qrSvg}</div>
  </div>

  <footer>
    <span>${escapeHtml(brand.nomeFantasia)} · Controle de Expedição & Rastreabilidade</span>
    <span>Documento auxiliar de embarque</span>
  </footer>
</body>
</html>`);
  printDoc.close();

  window.setTimeout(() => {
    printWin.focus();
    printWin.print();
    window.setTimeout(() => frame.remove(), 1000);
  }, 250);

  return true;
}

export function printFinishedLotLabel(lot: ProdutoAcabadoLote): boolean {
  const brand = getActiveTenantBranding();
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;opacity:0";
  document.body.appendChild(frame);

  const printWin = frame.contentWindow;
  const printDoc = frame.contentDocument;
  if (!printWin || !printDoc) {
    frame.remove();
    return false;
  }

  const qrSvg = generateQrCodeSvg(lot.codigo_lote, 82);

  printDoc.open();
  printDoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Etiqueta Lote ${escapeHtml(lot.codigo_lote)}</title>
  <style>
    @page { size: 100mm 60mm; margin: 3mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: Arial, sans-serif; color: #000; margin: 0; }
    .tag { border: 1.5px solid #000; padding: 6px 8px; border-radius: 4px; }
    .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #000; padding-bottom: 4px; margin-bottom: 5px; }
    .brand { font-size: 12px; font-weight: 900; letter-spacing: 0.3px; }
    .code { font-family: monospace; font-size: 11px; font-weight: 800; }
    .body { display: grid; grid-template-columns: 1fr 86px; gap: 6px; align-items: center; }
    .line { font-size: 9px; margin-bottom: 3px; }
    .line strong { font-size: 10px; }
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; border-top: 1px solid #000; padding-top: 4px; margin-top: 4px; text-align: center; }
    .metrics div span { display: block; font-size: 7px; text-transform: uppercase; color: #333; }
    .metrics div strong { font-family: monospace; font-size: 11px; }
  </style>
</head>
<body>
  <div class="tag">
    <div class="top">
      <div class="brand">${escapeHtml(brand.marcaEtiqueta || brand.nomeFantasia)} · PRODUTO ACABADO</div>
      <div class="code">${escapeHtml(lot.codigo_lote)}</div>
    </div>
    <div class="body">
      <div>
        <div class="line"><span>CLIENTE:</span> <strong>${escapeHtml(lot.cliente)}</strong></div>
        <div class="line"><span>PRODUTO:</span> <strong>${escapeHtml(lot.descricao_item)}</strong></div>
        <div class="line"><span>OP:</span> <strong>#${escapeHtml(lot.numero_op || lot.op_id || "—")}</strong> · <span>LAUDO:</span> <strong>${escapeHtml(lot.numero_laudo || "—")}</strong></div>
        <div class="line"><span>ENDEREÇO:</span> <strong>${escapeHtml(lot.localizacao || "EXPEDIÇÃO")}</strong> · <span>ENTRADA:</span> <strong>${escapeHtml(lot.data_entrada)}</strong></div>
      </div>
      <div>${qrSvg}</div>
    </div>
    <div class="metrics">
      <div><span>Saldo Líquido</span><strong>${Number(lot.peso_disponivel_kg).toFixed(1)} kg</strong></div>
      <div><span>Volumes</span><strong>${lot.volumes_disponiveis}</strong></div>
      <div><span>Qualidade</span><strong>${escapeHtml(lot.status_qualidade)}</strong></div>
    </div>
  </div>
</body>
</html>`);
  printDoc.close();

  window.setTimeout(() => {
    printWin.focus();
    printWin.print();
    window.setTimeout(() => frame.remove(), 1000);
  }, 250);

  return true;
}
