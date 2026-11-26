import QRCode from "qrcode";
import { Machine, Order, PaleteRomaneio, Production, Sector, Totals } from "../types/forpack";
import { categoryLabel, date, getOrderRouteSectorSummary, kg, number } from "../utils/formatters";
import {
  CORTE_EXTRUSAO_LABELS,
  EXTRUSORA_PERFIS,
  TRATAMENTO_LABELS,
  calculateBatchWeightsKg,
  getDefaultRotaByCategory,
  getEffectiveCamadasConfig,
} from "./opTechnicalSheetService";
import { buildPackagingTechnicalSvg } from "./packagingDrawingSvg";
import { buildExtrusaoTechnicalSvg } from "../services/extrusaoDrawingSvg";
import {
  buildRebobinadeiraTechnicalSvg,
  calculateRebobinadeiraCoilMetrics,
  formatRebobinadeiraPesoMetragem,
} from "./rebobinadeiraDrawingSvg";

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(val: number | undefined | null, suffix = ""): string {
  if (val === undefined || val === null || Number.isNaN(Number(val)) || Number(val) <= 0) return "—";
  return `${Number(val).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${suffix ? ` ${suffix}` : ""}`;
}

function buildSectorBodyHtml(order: Order, sector: Sector, hideFormulationPct: boolean, pageIdx = 0): string {
  const fichas = order.fichaSetores;
  if (sector === "EXTRUSÃO") {
    const ext = fichas?.extrusao;
    const batchWeight = ext?.pesoBatidaKg && ext.pesoBatidaKg > 0 ? ext.pesoBatidaKg : 100;
    const rows = calculateBatchWeightsKg(ext?.formulacao || [], batchWeight);

    const specGrid = `
      <div class="spec-grid">
        <div class="spec-cell">
          <small>LARGURA DO BALÃO</small>
          <strong>${fmtNum(ext?.larguraBalaoMm, "mm")}</strong>
        </div>
        <div class="spec-cell">
          <small>ESPESSURA</small>
          <strong>${fmtNum(ext?.espessuraMicras, "µm")}</strong>
        </div>
        <div class="spec-cell">
          <small>BOBINA FINAL (LARGURA)</small>
          <strong>${fmtNum(ext?.larguraBobinaFinalMm, "mm")}</strong>
        </div>
        <div class="spec-cell">
          <small>PESO / COMPR. BOBINA</small>
          <strong>${
            ext?.pesoBobinaKg
              ? fmtNum(ext.pesoBobinaKg, "kg")
              : ext?.comprimentoBobinaM
              ? fmtNum(ext.comprimentoBobinaM, "m")
              : "—"
          }${ext?.pesoBobinaKg && ext?.comprimentoBobinaM ? ` · ${fmtNum(ext.comprimentoBobinaM, "m")}` : ""}</strong>
        </div>
        <div class="spec-cell">
          <small>DIÂMETRO DO TUBETE</small>
          <strong>${fmtNum(ext?.diametroTubeteMm, "mm")}</strong>
        </div>
        <div class="spec-cell">
          <small>TRATAMENTO CORONA</small>
          <strong>${ext?.tratamento ? TRATAMENTO_LABELS[ext.tratamento] : "—"}${
            ext?.tratamentoDinas ? ` (${ext.tratamentoDinas} dinas)` : ""
          }</strong>
        </div>
        <div class="spec-cell">
          <small>CORTE NA EXTRUSÃO</small>
          <strong>${ext?.corteExtrusao ? CORTE_EXTRUSAO_LABELS[ext.corteExtrusao] : "—"}</strong>
        </div>
        <div class="spec-cell">
          <small>VELOCIDADE PLANEJADA</small>
          <strong>${fmtNum(ext?.velocidadePlanejadaKgH, "kg/h")}</strong>
        </div>
      </div>
    `;

    const camadas = getEffectiveCamadasConfig(ext);
    const isCoex = camadas.length > 1;
    const perfilNome = ext?.maquinaExtrusao ? EXTRUSORA_PERFIS[ext.maquinaExtrusao].nome : "Extrusão";
    const colCount = hideFormulationPct ? 3 : isCoex ? 5 : 4;

    const formulaRowsHtml = rows.length
      ? isCoex
        ? camadas
            .map(layer => {
              const layerRows = rows.filter(
                r => (r.camada || camadas[0]?.id || "UNICA") === layer.id
              );
              const layerKg = Math.round(((batchWeight * layer.proporcaoPct) / 100) * 100) / 100;
              const layerHeadInfo = hideFormulationPct
                ? `Peso da camada: ${layerKg.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg`
                : `${layer.proporcaoPct}% do filme · ${layerKg.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 })} kg na batida`;

              const subHeader = `
                <tr class="layer-subhead">
                  <td colspan="${colCount}">
                    <strong>${escapeHtml(layer.nome.toUpperCase())}</strong>
                    <span> · ${escapeHtml(layerHeadInfo)}</span>
                  </td>
                </tr>`;

              if (layerRows.length === 0) {
                return `${subHeader}<tr><td colspan="${colCount}" class="empty-cell">Sem insumos nesta camada.</td></tr>`;
              }

              return (
                subHeader +
                layerRows
                  .map((item, idx) => {
                    const pctCamada =
                      item.percentualNaCamada !== undefined
                        ? item.percentualNaCamada
                        : layer.proporcaoPct > 0
                        ? (Number(item.percentual) / layer.proporcaoPct) * 100
                        : item.percentual;
                    return `
                  <tr>
                    <td class="num">${idx + 1}</td>
                    <td><strong>${escapeHtml(item.insumoNome)}</strong>${
                      item.insumoCodigo ? `<span class="code-tag">${escapeHtml(item.insumoCodigo)}</span>` : ""
                    }</td>
                    ${
                      hideFormulationPct
                        ? ""
                        : `<td class="num">${Number(pctCamada).toLocaleString("pt-BR", {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          })}%</td>
                          <td class="num">${Number(item.percentual).toLocaleString("pt-BR", {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 2,
                          })}%</td>`
                    }
                    <td class="num strong-cell">${item.kgPorBatida.toLocaleString("pt-BR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 3,
                    })} kg</td>
                  </tr>`;
                  })
                  .join("")
              );
            })
            .join("")
        : rows
            .map(
              (item, idx) => `
          <tr>
            <td class="num">${idx + 1}</td>
            <td><strong>${escapeHtml(item.insumoNome)}</strong>${
              item.insumoCodigo ? `<span class="code-tag">${escapeHtml(item.insumoCodigo)}</span>` : ""
            }</td>
            ${
              hideFormulationPct
                ? ""
                : `<td class="num">${Number(item.percentual).toLocaleString("pt-BR", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 2,
                  })}%</td>`
            }
            <td class="num strong-cell">${item.kgPorBatida.toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 3,
            })} kg</td>
          </tr>`
            )
            .join("")
      : `<tr><td colspan="${colCount}" class="empty-cell">Formulação não preenchida nesta OP.</td></tr>`;

    return `
      <section class="block">
        <div class="block-head">
          <h3>PARÂMETROS TÉCNICOS DE EXTRUSÃO</h3>
          <span>Setup de Máquina</span>
        </div>
        ${specGrid}
      </section>

      <section class="block">
        <div class="block-head">
          <h3>OBSERVAÇÕES PARA O OPERADOR</h3>
        </div>
        <div class="obs-box">${escapeHtml(ext?.observacoes || order.observacao || "Sem observações adicionais para a extrusão.")}</div>
      </section>

      <section class="block drawing-block">
        <div class="block-head">
          <h3>DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA BOBINA (EXTRUSÃO)</h3>
          <span>Planta CAD · Preto e Branco</span>
        </div>
        <div class="drawing-canvas">
          ${buildExtrusaoTechnicalSvg(
            {
              descricaoItem: order.descricaoItem,
              material: order.material,
              observacaoPedido: order.observacao,
              extrusao: order.fichaSetores?.extrusao,
            },
            `ext-print-${pageIdx}`
          )}
        </div>
      </section>

      <section class="block">
        <div class="block-head">
          <h3>RECEITA / FORMULAÇÃO DA MISTURA${isCoex ? ` · ${escapeHtml(perfilNome)}` : ""}</h3>
          <span>Base da Batida: <strong>${batchWeight.toLocaleString("pt-BR")} kg</strong></span>
        </div>
        <table class="data-table">
          <thead>
            <tr>
              <th style="width:32px" class="num">#</th>
              <th>Matéria-Prima / Insumo</th>
              ${
                hideFormulationPct
                  ? ""
                  : isCoex
                  ? `<th style="width:86px" class="num">Na Camada (%)</th><th style="width:76px" class="num">Global (%)</th>`
                  : `<th style="width:95px" class="num">Proporção (%)</th>`
              }
              <th style="width:120px" class="num">Qtd p/ Batida</th>
            </tr>
          </thead>
          <tbody>
            ${formulaRowsHtml}
          </tbody>
        </table>
      </section>
    `;
  }

  if (sector === "IMPRESSÃO") {
    const imp = fichas?.impressao;
    return `
      <section class="block">
        <div class="block-head">
          <h3>PARÂMETROS TÉCNICOS DE IMPRESSÃO</h3>
          <span>Flexografia</span>
        </div>
        <div class="spec-grid">
          <div class="spec-cell"><small>NÚMERO DE CORES</small><strong>${fmtNum(imp?.numCores, "cores")}</strong></div>
          <div class="spec-cell"><small>CLICHÊ / REFERÊNCIA</small><strong>${escapeHtml(imp?.codigoCliche || "—")}</strong></div>
          <div class="spec-cell"><small>PASSO (CILINDRO)</small><strong>${fmtNum(imp?.passoMm, "mm")}</strong></div>
          <div class="spec-cell"><small>LARGURA DE IMPRESSÃO</small><strong>${fmtNum(imp?.larguraImpressaoMm, "mm")}</strong></div>
          <div class="spec-cell"><small>SENTIDO BOBINAMENTO</small><strong>${escapeHtml(imp?.sentidoBobinamento || "—")}</strong></div>
          <div class="spec-cell"><small>TRATAMENTO</small><strong>${imp?.tratamento ? TRATAMENTO_LABELS[imp.tratamento] : "—"}</strong></div>
          <div class="spec-cell span-2"><small>CORES / TINTAS UTILIZADAS</small><strong>${escapeHtml(imp?.coresTintas || "—")}</strong></div>
        </div>
      </section>
      <section class="block">
        <div class="block-head"><h3>OBSERVAÇÕES DE IMPRESSÃO</h3></div>
        <div class="obs-box">${escapeHtml(imp?.observacoes || order.observacao || "Conferir registro de fotocélula, adesão e tonalidade.")}</div>
      </section>
    `;
  }

  if (sector === "LAMINAÇÃO") {
    const lam = fichas?.laminacao;
    return `
      <section class="block">
        <div class="block-head">
          <h3>PARÂMETROS TÉCNICOS DE LAMINAÇÃO</h3>
          <span>Estrutura e Cura</span>
        </div>
        <div class="spec-grid">
          <div class="spec-cell span-2"><small>ESTRUTURA (FILMES QUE COMPÕEM)</small><strong>${escapeHtml(lam?.estruturaFilmes || order.material || "—")}</strong></div>
          <div class="spec-cell"><small>ADESIVO</small><strong>${escapeHtml(lam?.adesivo || "—")}</strong></div>
          <div class="spec-cell"><small>GRAMATURA DO ADESIVO</small><strong>${fmtNum(lam?.gramaturaAdesivoGm2, "g/m²")}</strong></div>
          <div class="spec-cell"><small>TEMPO DE CURA</small><strong>${fmtNum(lam?.tempoCuraHoras, "horas")}</strong></div>
          <div class="spec-cell"><small>VELOCIDADE PLANEJADA</small><strong>${fmtNum(lam?.velocidadePlanejadaKgH, "kg/h")}</strong></div>
        </div>
      </section>
      <section class="block">
        <div class="block-head"><h3>OBSERVAÇÕES DE LAMINAÇÃO</h3></div>
        <div class="obs-box">${escapeHtml(lam?.observacoes || order.observacao || "Verificar alinhamento de bordas e teste de delaminação.")}</div>
      </section>
    `;
  }

  if (sector === "REBOBINADEIRA") {
    const reb = fichas?.rebobinadeira;
    const rebMetrics = calculateRebobinadeiraCoilMetrics({
      descricaoItem: order.descricaoItem,
      material: order.material,
      observacaoPedido: order.observacao,
      categoriaProduto: order.categoriaProduto,
      rebobinadeira: reb,
      extrusao: fichas?.extrusao,
      impressao: fichas?.impressao,
    });
    const pesoMetLabel =
      formatRebobinadeiraPesoMetragem(reb) ||
      (rebMetrics.pesoKg !== null && rebMetrics.comprimentoM !== null
        ? `${rebMetrics.pesoKg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg · ${rebMetrics.comprimentoM.toLocaleString("pt-BR", { maximumFractionDigits: 0 })} m`
        : "—");
    const diamExtMm = reb?.diametroExternoMaxMm || rebMetrics.diametroExternoMaxMm;
    return `
      <section class="block">
        <div class="block-head">
          <h3>PARÂMETROS TÉCNICOS DE REBOBINADEIRA</h3>
          <span>Acabamento de Bobinas</span>
        </div>
        <div class="spec-grid">
          <div class="spec-cell"><small>LARGURA FINAL</small><strong>${fmtNum(reb?.larguraFinalMm || fichas?.extrusao?.larguraBobinaFinalMm, "mm")}</strong></div>
          <div class="spec-cell"><small>PESO / METRAGEM P/ BOBINA</small><strong>${escapeHtml(pesoMetLabel)}</strong></div>
          <div class="spec-cell"><small>DIÂMETRO EXTERNO MÁX.</small><strong>${fmtNum(diamExtMm, "mm")}</strong></div>
          <div class="spec-cell"><small>TUBETE</small><strong>${fmtNum(reb?.diametroTubeteMm || fichas?.extrusao?.diametroTubeteMm, "mm")}</strong></div>
          <div class="spec-cell span-2"><small>REGRAS DE EMENDA</small><strong>${escapeHtml(reb?.regrasEmenda || "—")}</strong></div>
        </div>
      </section>
      <section class="block">
        <div class="block-head"><h3>OBSERVAÇÕES DE REBOBINADEIRA</h3></div>
        <div class="obs-box">${escapeHtml(reb?.observacoes || order.observacao || "Registrar peso bruto, tara e código de cada bobina no romaneio.")}</div>
      </section>
    `;
  }

  const corte = fichas?.corte;
  return `
    <section class="block">
      <div class="block-head">
        <h3>PARÂMETROS TÉCNICOS DE CORTE E SOLDA</h3>
        <span>Acabamento Final</span>
      </div>
      <div class="spec-grid">
        <div class="spec-cell"><small>MEDIDAS DO SACO</small><strong>${escapeHtml(corte?.medidasSaco || "—")}</strong></div>
        <div class="spec-cell"><small>TIPO DE SOLDA</small><strong>${escapeHtml(corte?.tipoSolda || "—")}</strong></div>
        <div class="spec-cell"><small>PICOTE OU FURO</small><strong>${escapeHtml(corte?.picoteOuFuro || "—")}</strong></div>
        <div class="spec-cell"><small>QTD POR PACOTE / FARDO</small><strong>${fmtNum(corte?.qtdPorPacote, "un")}</strong></div>
        <div class="spec-cell span-2"><small>EMBALAGEM</small><strong>${escapeHtml(corte?.embalagem || "—")}</strong></div>
      </div>
    </section>
    <section class="block">
      <div class="block-head"><h3>OBSERVAÇÕES DE CORTE E SOLDA</h3></div>
      <div class="obs-box">${escapeHtml(corte?.observacoes || order.observacao || "Validar resistência da solda e contagem por pacote.")}</div>
    </section>
  `;
}

export async function printOpTechnicalSheets(options: {
  order: Order;
  machines: Machine[];
  mode: "ALL" | Sector;
  hideFormulationPct: boolean;
  records?: Production[];
  totals?: Map<string, Totals>;
  paletes?: PaleteRomaneio[];
}): Promise<void> {
  const { order, machines, mode, hideFormulationPct, records = [], totals, paletes = [] } = options;
  const route = order.fichaSetores?.setoresRota?.length
    ? order.fichaSetores.setoresRota
    : getDefaultRotaByCategory(order.categoriaProduto);

  const sectorsToPrint: Sector[] = mode === "ALL" ? route : [mode];
  const opLabel = order.numeroOp || order.numeroPedido || order.id;
  const revLabel = order.revisaoAtual || (order.statusEmissao === "EMITIDA" ? "Rev. A" : "Rascunho");
  const machine = machines.find(m => m.id === order.maquinaId);
  const nowStr = new Date().toLocaleString("pt-BR", { timeZone: "America/Fortaleza" });

  // Gera QR Code por setor em paralelo via qrcode já instalado
  const qrBySector = new Map<Sector, string>();
  await Promise.all(
    sectorsToPrint.map(async sec => {
      const payload = `FORPACK-OP:${opLabel}|ID:${order.id}|SETOR:${sec}|REV:${revLabel}`;
      try {
        const dataUrl = await QRCode.toDataURL(payload, {
          width: 140,
          margin: 1,
          errorCorrectionLevel: "M",
        });
        qrBySector.set(sec, dataUrl);
      } catch {
        qrBySector.set(sec, "");
      }
    })
  );

  const pagesHtml = sectorsToPrint
    .map((sec, idx) => {
      const qrDataUrl = qrBySector.get(sec) || "";
      const sectorBody = buildSectorBodyHtml(order, sec, hideFormulationPct, idx);

      const sectorClass =
        sec === "EXTRUSÃO"
          ? "sector-extrusao"
          : sec === "CORTE"
          ? "sector-corte"
          : sec === "REBOBINADEIRA"
          ? "sector-rebobinadeira"
          : "";
      const sectorPostObsDrawingHtml =
        sec === "CORTE"
          ? `
        <section class="block drawing-block">
          <div class="block-head">
            <h3>DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA EMBALAGEM</h3>
            <span>Planta CAD · Preto e Branco</span>
          </div>
          <div class="drawing-canvas">
            ${buildPackagingTechnicalSvg(
              {
                descricaoItem: order.descricaoItem,
                medidasSaco: order.fichaSetores?.corte?.medidasSaco,
                tipoSolda: order.fichaSetores?.corte?.tipoSolda,
                picoteOuFuro: order.fichaSetores?.corte?.picoteOuFuro,
                observacoes: order.fichaSetores?.corte?.observacoes || order.observacao,
                espessuraFallbackMicras: order.fichaSetores?.extrusao?.espessuraMicras,
              },
              `print-${idx}`
            )}
          </div>
        </section>`
          : sec === "REBOBINADEIRA"
          ? `
        <section class="block drawing-block">
          <div class="block-head">
            <h3>DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA BOBINA (REBOBINADEIRA)</h3>
            <span>Planta CAD · Preto e Branco</span>
          </div>
          <div class="drawing-canvas">
            ${buildRebobinadeiraTechnicalSvg(
              {
                descricaoItem: order.descricaoItem,
                material: order.material,
                observacaoPedido: order.observacao,
                categoriaProduto: order.categoriaProduto,
                rebobinadeira: order.fichaSetores?.rebobinadeira,
                extrusao: order.fichaSetores?.extrusao,
                impressao: order.fichaSetores?.impressao,
              },
              `reb-print-${idx}`
            )}
          </div>
        </section>`
          : "";

      const routeSummary =
        sec === "CORTE" || sec === "REBOBINADEIRA"
          ? getOrderRouteSectorSummary(order, route, records, machines, totals, paletes)
          : null;

      const sectorResumoSetoresHtml =
        (sec === "CORTE" || sec === "REBOBINADEIRA") && routeSummary
          ? `
        <section class="block sector-summary-block">
          <div class="block-head">
            <h3>RESUMO PRODUZIDO NOS SETORES</h3>
            <span>Rota da OP · Pedido: <strong>${escapeHtml(
              routeSummary.plannedKg > 0 ? kg(routeSummary.plannedKg) : "—"
            )}</strong></span>
          </div>
          <div class="sector-summary-grid" style="grid-template-columns: repeat(${Math.max(1, Math.min(5, routeSummary.items.length))}, 1fr)">
            ${routeSummary.items
              .map(
                item => `
              <div class="sector-sum-cell ${item.producedKg > 0 ? "has-prod" : ""}">
                <small>${escapeHtml(item.label.toUpperCase())}</small>
                <strong>${item.producedKg > 0 ? escapeHtml(kg(item.producedKg)) : "0,0 kg"}</strong>
                <div class="sector-sum-meta">
                  <span>${routeSummary.plannedKg > 0 ? `${item.pct}%` : "—"}</span>
                  <span>·</span>
                  <span>${escapeHtml(item.countLabel)}: <b>${item.bobinasCount}</b></span>
                </div>
              </div>`
              )
              .join("")}
          </div>
        </section>`
          : "";

      const conferenceRowCount = sec === "CORTE" || sec === "REBOBINADEIRA" ? 9 : sec === "EXTRUSÃO" ? 4 : 3;
      const conferenceRowsHtml = Array.from({ length: conferenceRowCount })
        .map(() => `<tr><td>&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>`)
        .join("");

      return `
      <article class="op-page ${sectorClass} ${idx < sectorsToPrint.length - 1 ? "break-after" : ""}">
        <header class="op-header">
          <div class="brand-col">
            <div class="brand-badge">FP</div>
            <div>
              <strong>FORPACK · GUAIÚBA</strong>
              <span>ORDEM DE PRODUÇÃO INDUSTRIAL — FICHA DE SETOR</span>
            </div>
          </div>
          <div class="op-meta-right">
            <div class="op-num-box">
              <small>OP Nº</small>
              <strong>${escapeHtml(opLabel)}</strong>
            </div>
            <div class="rev-box">
              <small>SETOR</small>
              <strong>${escapeHtml(sec)}</strong>
            </div>
            <div class="rev-box">
              <small>REVISÃO</small>
              <strong>${escapeHtml(revLabel)}</strong>
            </div>
            ${
              qrDataUrl
                ? `<div class="qr-box"><img src="${qrDataUrl}" alt="QR Code OP ${escapeHtml(opLabel)}" /></div>`
                : ""
            }
          </div>
        </header>

        <section class="order-summary-grid">
          <div class="sum-cell span-2">
            <small>CLIENTE</small>
            <strong>${escapeHtml(order.cliente)}</strong>
          </div>
          <div class="sum-cell">
            <small>Nº DO PEDIDO</small>
            <strong>${escapeHtml(order.numeroPedido || "—")}</strong>
          </div>
          <div class="sum-cell">
            <small>DATA DO PEDIDO</small>
            <strong>${escapeHtml(date(order.data))}</strong>
          </div>
          <div class="sum-cell span-2">
            <small>PRODUTO / DESCRIÇÃO DO ITEM</small>
            <strong>${escapeHtml(order.descricaoItem)}</strong>
          </div>
          <div class="sum-cell">
            <small>QUANTIDADE PEDIDA</small>
            <strong>${escapeHtml(kg(number(order.quantidade)))}</strong>
          </div>
          <div class="sum-cell">
            <small>CATEGORIA / MATERIAL</small>
            <strong>${escapeHtml(categoryLabel(order))}${order.material ? ` · ${escapeHtml(order.material)}` : ""}</strong>
          </div>
        </section>

        <div class="route-strip">
          <small>ROTA DA OP:</small>
          <div class="route-items">
            ${route
              .map(
                s =>
                  `<span class="route-step ${s === sec ? "active" : ""}">${escapeHtml(s)}</span>`
              )
              .join('<span class="route-arrow">→</span>')}
          </div>
          ${
            machine
              ? `<span class="machine-ref">Máquina atual: <strong>${escapeHtml(machine.name)}</strong></span>`
              : ""
          }
        </div>

        ${sectorBody}
        ${sectorPostObsDrawingHtml}
        ${sectorResumoSetoresHtml}

        <section class="block conference-block">
          <div class="block-head">
            <h3>REGISTRO E CONFERÊNCIA DE TURNO (${escapeHtml(sec)})</h3>
          </div>
          <table class="data-table sign-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Turno</th>
                <th>Máquina</th>
                <th>Operador</th>
                <th>Qtd Produzida (kg)</th>
                <th>Aparas (kg)</th>
                <th>Visto / Conferência</th>
              </tr>
            </thead>
            <tbody>
              ${conferenceRowsHtml}
            </tbody>
          </table>
        </section>

        <footer class="op-footer">
          <span>Painel Forpack Guaiúba · Emitido em ${escapeHtml(nowStr)}${
        order.emitidaPor ? ` por ${escapeHtml(order.emitidaPor)}` : ""
      }</span>
          <span>Folha ${idx + 1} de ${sectorsToPrint.length} · ${escapeHtml(sec)}</span>
        </footer>
      </article>
      `;
    })
    .join("");

  const frame = document.createElement("iframe");
  frame.title = `Ficha Técnica OP ${opLabel}`;
  Object.assign(frame.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "1px",
    height: "1px",
    border: "0",
    opacity: "0",
  });
  document.body.appendChild(frame);

  const printWindow = frame.contentWindow;
  const printDoc = frame.contentDocument;
  if (!printWindow || !printDoc) {
    frame.remove();
    throw new Error("O navegador bloqueou a preparação da impressão.");
  }

  printDoc.open();
  printDoc.write(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>OP ${escapeHtml(opLabel)} — Ficha Técnica</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; color: #0f172a; font-family: Arial, Helvetica, sans-serif; font-size: 11px; }
    .op-page { display: flex; flex-direction: column; gap: 10px; min-height: 274mm; }
    .break-after { page-break-after: always; break-after: page; }
    .op-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 8px; border-bottom: 2px solid #0f172a; }
    .brand-col { display: flex; align-items: center; gap: 10px; }
    .brand-badge { width: 34px; height: 34px; border-radius: 6px; background: #0f172a; color: #fff; font-weight: 800; font-size: 14px; display: flex; align-items: center; justify-content: center; }
    .brand-col strong { display: block; font-size: 14px; letter-spacing: 0.02em; }
    .brand-col span { display: block; font-size: 9px; color: #475569; font-weight: 700; letter-spacing: 0.06em; margin-top: 2px; }
    .op-meta-right { display: flex; align-items: center; gap: 8px; }
    .op-num-box, .rev-box { border: 1px solid #94a3b8; border-radius: 4px; padding: 4px 9px; text-align: center; background: #f8fafc; }
    .op-num-box small, .rev-box small { display: block; font-size: 7.5px; color: #475569; font-weight: 700; letter-spacing: 0.06em; }
    .op-num-box strong { display: block; font-size: 14px; color: #1d4ed8; }
    .rev-box strong { display: block; font-size: 11px; color: #0f172a; }
    .qr-box { width: 54px; height: 54px; border: 1px solid #cbd5e1; border-radius: 4px; padding: 2px; background: #fff; display: flex; align-items: center; justify-content: center; }
    .qr-box img { width: 100%; height: 100%; object-fit: contain; }
    .order-summary-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #94a3b8; border-radius: 4px; overflow: hidden; }
    .sum-cell { padding: 6px 8px; border-right: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; }
    .sum-cell.span-2 { grid-column: span 2; }
    .sum-cell small { display: block; font-size: 7.5px; color: #64748b; font-weight: 700; letter-spacing: 0.05em; }
    .sum-cell strong { display: block; font-size: 11px; margin-top: 2px; color: #0f172a; }
    .route-strip { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 5px 8px; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px; font-size: 9.5px; }
    .route-strip small { font-weight: 700; color: #475569; }
    .route-items { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
    .route-step { padding: 2px 7px; border: 1px solid #cbd5e1; border-radius: 3px; background: #fff; font-weight: 700; color: #475569; }
    .route-step.active { background: #0f172a; color: #fff; border-color: #0f172a; }
    .route-arrow { color: #64748b; font-weight: 700; }
    .machine-ref { color: #334155; }
    .block { border: 1px solid #94a3b8; border-radius: 4px; overflow: hidden; }
    .block-head { display: flex; align-items: center; justify-content: space-between; padding: 5px 9px; background: #e2e8f0; border-bottom: 1px solid #94a3b8; }
    .block-head h3 { margin: 0; font-size: 10px; font-weight: 800; letter-spacing: 0.04em; color: #0f172a; }
    .block-head span { font-size: 9.5px; color: #334155; }
    .spec-grid { display: grid; grid-template-columns: repeat(4, 1fr); }
    .spec-cell { padding: 7px 9px; border-right: 1px solid #cbd5e1; border-bottom: 1px solid #cbd5e1; }
    .spec-cell.span-2 { grid-column: span 2; }
    .spec-cell small { display: block; font-size: 7.5px; font-weight: 700; color: #64748b; letter-spacing: 0.04em; }
    .spec-cell strong { display: block; font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .data-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
    .data-table th, .data-table td { padding: 6px 8px; border-bottom: 1px solid #cbd5e1; border-right: 1px solid #e2e8f0; text-align: left; }
    .data-table th:last-child, .data-table td:last-child { border-right: 0; }
    .data-table th { background: #f8fafc; font-size: 9px; font-weight: 800; color: #334155; text-transform: uppercase; }
    .data-table .num { text-align: right; font-variant-numeric: tabular-nums; }
    .data-table .strong-cell { font-weight: 800; color: #0f172a; }
    .code-tag { display: inline-block; margin-left: 6px; font-size: 8.5px; color: #475569; font-family: monospace; }
    .empty-cell { text-align: center; color: #64748b; padding: 12px; font-style: italic; }
    .obs-box { padding: 9px; min-height: 44px; font-size: 10.5px; line-height: 1.45; white-space: pre-wrap; color: #1e293b; }
    .sign-table td { height: 22px; }
    .drawing-block { break-inside: avoid; page-break-inside: avoid; }
    .drawing-canvas { height: 178px; min-height: 170px; max-height: 190px; padding: 4px 8px; background: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
    .drawing-canvas svg { width: 100%; height: 100%; display: block; }
    .op-page.sector-extrusao { gap: 7px; }
    .op-page.sector-extrusao .drawing-canvas { height: 172px; min-height: 170px; max-height: 185px; }
    .op-page.sector-extrusao .spec-cell { padding: 5px 8px; }
    .op-page.sector-extrusao .data-table th, .op-page.sector-extrusao .data-table td { padding: 3.5px 7px; }
    .op-page.sector-extrusao .layer-subhead td { background: #f1f5f9; font-size: 9px; color: #0f172a; padding: 3px 7px; }
    .op-page.sector-extrusao .layer-subhead span { color: #475569; font-weight: 600; }
    .op-page.sector-extrusao .obs-box { padding: 7px 9px; min-height: 36px; }
    .op-page.sector-extrusao .conference-block { break-inside: avoid; page-break-inside: avoid; }
    .op-page.sector-extrusao .sign-table td { height: 19px; }
    .op-page.sector-corte, .op-page.sector-rebobinadeira { gap: 7px; }
    .op-page.sector-corte .drawing-canvas, .op-page.sector-rebobinadeira .drawing-canvas { height: 174px; min-height: 170px; max-height: 185px; }
    .sector-summary-block { break-inside: avoid; page-break-inside: avoid; }
    .sector-summary-grid { display: grid; }
    .sector-sum-cell { padding: 5px 8px; border-right: 1px solid #cbd5e1; text-align: center; background: #fff; color: #64748b; }
    .sector-sum-cell:last-child { border-right: 0; }
    .sector-sum-cell.has-prod { background: #f8fafc; color: #0f172a; }
    .sector-sum-cell small { display: block; font-size: 7.5px; font-weight: 800; letter-spacing: 0.04em; color: #475569; }
    .sector-sum-cell strong { display: block; font-size: 12px; font-weight: 800; margin-top: 2px; font-variant-numeric: tabular-nums; color: #0f172a; }
    .sector-sum-cell:not(.has-prod) strong { color: #64748b; font-weight: 700; }
    .sector-sum-meta { margin-top: 2px; font-size: 8.5px; display: flex; align-items: center; justify-content: center; gap: 4px; font-variant-numeric: tabular-nums; }
    .sector-sum-meta b { color: #0f172a; }
    .op-page.sector-corte .conference-block, .op-page.sector-rebobinadeira .conference-block { break-inside: avoid; page-break-inside: avoid; }
    .op-page.sector-corte .sign-table th, .op-page.sector-rebobinadeira .sign-table th { padding: 4.5px 8px; }
    .op-page.sector-corte .sign-table td, .op-page.sector-rebobinadeira .sign-table td { height: 21px; padding: 2.5px 8px; }
    .op-footer { margin-top: auto; padding-top: 6px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 8.5px; color: #64748b; }
  </style>
</head>
<body>${pagesHtml}</body>
</html>`);
  printDoc.close();

  window.setTimeout(() => {
    printWindow.focus();
    printWindow.print();
    window.setTimeout(() => frame.remove(), 1200);
  }, 300);
}
