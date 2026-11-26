import { OpFichaExtrusao, OpFichaImpressao, OpFichaRebobinadeira, ProductCategory } from "../types/forpack";
import { resolveExtrusaoDensityGCm3 } from "./extrusaoDrawingSvg";

export interface RebobinadeiraDrawingInput {
  descricaoItem?: string | null;
  material?: string | null;
  observacaoPedido?: string | null;
  categoriaProduto?: ProductCategory;
  rebobinadeira?: OpFichaRebobinadeira | null;
  extrusao?: OpFichaExtrusao | null;
  impressao?: OpFichaImpressao | null;
}

export interface RebobinadeiraCoilCalcResult {
  pesoKg: number | null;
  comprimentoM: number | null;
  diametroExternoMaxMm: number | null;
  larguraFinalMm: number | null;
  espessuraMicras: number | null;
  tubeteMm: number;
  densidadeGCm3: number;
  paredes: 1 | 2;
}

export interface ParsedRebobinadeiraSpec {
  larguraFinalMm: number | null;
  larguraMaeMm: number | null;
  espessuraMicras: number | null;
  diametroExternoMaxMm: number | null;
  diametroTubeteMm: number | null;
  pesoOuMetragem: string;
  regrasEmenda: string;
  sentidoBobinamento: string;
  numPistas: number;
  hasRefilo: boolean;
  larguraLabel: string;
  espessuraLabel: string;
  espessuraSubLabel: string;
  tubeteLabel: string;
  diametroMaxLabel: string;
  pistasLabel: string;
  emendaResumo: string;
}

function normalizeText(value?: string | null): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}

function escapeXml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(val: number, maxFractionDigits = 2): string {
  return val.toLocaleString("pt-BR", { maximumFractionDigits: maxFractionDigits });
}

function parsePositive(val?: number | null): number | null {
  if (val === undefined || val === null || Number.isNaN(Number(val)) || Number(val) <= 0) {
    return null;
  }
  return Number(val);
}

function parsePtBrNumber(raw?: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  // Trata padrão brasileiro de milhar (ex.: 1.000 ou 12.500) sem vírgula decimal
  const normalized = /^\d{1,3}(\.\d{3})+$/.test(cleaned)
    ? cleaned.replace(/\./g, "")
    : cleaned.replace(/\.(?=\d{3}(?:,|$))/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function parseLegacyPesoOuMetragem(text?: string | null): {
  pesoKg: number | null;
  comprimentoM: number | null;
} {
  const norm = normalizeText(text);
  if (!norm) return { pesoKg: null, comprimentoM: null };
  const kgMatch = norm.match(/(\d+(?:[.,]\d+)*)\s*KG\b/);
  const mMatch = norm.match(/(\d+(?:[.,]\d+)*)\s*M(?:ETROS?)?\b/);
  return {
    pesoKg: kgMatch ? parsePtBrNumber(kgMatch[1]) : null,
    comprimentoM: mMatch ? parsePtBrNumber(mMatch[1]) : null,
  };
}

export function formatRebobinadeiraPesoMetragem(reb?: OpFichaRebobinadeira | null): string {
  if (!reb) return "";
  const peso = parsePositive(reb.pesoBobinaKg);
  const comp = parsePositive(reb.comprimentoBobinaM);
  if (peso !== null && comp !== null) {
    return `${fmtNum(peso, 1)} kg · ${fmtNum(comp, 0)} m`;
  }
  if (peso !== null) return `${fmtNum(peso, 1)} kg`;
  if (comp !== null) return `${fmtNum(comp, 0)} m`;
  return (reb.pesoOuMetragemBobina || "").trim();
}

function extractFallbackDimensions(input: RebobinadeiraDrawingInput): {
  larguraFinalMm: number | null;
  espessuraMicras: number | null;
} {
  const reb = input.rebobinadeira;
  const ext = input.extrusao;
  const descNorm = normalizeText(input.descricaoItem);
  const obsNorm = normalizeText(reb?.observacoes || input.observacaoPedido);
  const combined = `${descNorm} ${obsNorm}`.trim();

  let fallbackWidthMm: number | null = null;
  let fallbackEspMicras: number | null = null;
  const dimMatch = descNorm.match(/(\d+(?:[.,]\d+)?)\s*[X*]\s*(\d+(?:[.,]\d+)?)/);
  if (dimMatch) {
    const rawL = parseFloat(dimMatch[1].replace(",", "."));
    const rawE = parseFloat(dimMatch[2].replace(",", "."));
    if (!Number.isNaN(rawL) && rawL > 0) {
      fallbackWidthMm = rawL < 200 ? Math.round(rawL * 10) : Math.round(rawL);
    }
    if (!Number.isNaN(rawE) && rawE > 0) {
      fallbackEspMicras = rawE < 1 ? Math.round(rawE * 1000) : Math.round(rawE);
    }
  }
  const micMatch = combined.match(/(\d+(?:[.,]\d+)?)\s*(?:MIC|µM|UM)\b/);
  if (!fallbackEspMicras && micMatch) {
    const m = parseFloat(micMatch[1].replace(",", "."));
    if (!Number.isNaN(m) && m > 0) fallbackEspMicras = m;
  }

  return {
    larguraFinalMm:
      parsePositive(reb?.larguraFinalMm) ||
      parsePositive(ext?.larguraBobinaFinalMm) ||
      fallbackWidthMm,
    espessuraMicras: parsePositive(ext?.espessuraMicras) || fallbackEspMicras,
  };
}

/**
 * Calcula metragem (m), peso (kg) e diâmetro externo máximo (mm) para bobina da Rebobinadeira.
 * Fórmulas:
 * - kg/m = (larguraMm / 1000) * (espessuraMicras / 1000) * densidadeGCm3 * paredes
 * - D_ext = sqrt(D_tubete^2 + (4 * area_mm2) / pi), onde area_mm2 = L_mm * esp_mm * paredes
 */
export function calculateRebobinadeiraCoilMetrics(
  input: RebobinadeiraDrawingInput
): RebobinadeiraCoilCalcResult {
  const reb = input.rebobinadeira;
  const ext = input.extrusao;
  const { larguraFinalMm, espessuraMicras } = extractFallbackDimensions(input);
  const tubeteMm = parsePositive(reb?.diametroTubeteMm) || parsePositive(ext?.diametroTubeteMm) || 76;
  const densidadeGCm3 = resolveExtrusaoDensityGCm3(
    ext?.formulacao,
    input.material,
    input.descricaoItem
  );

  const combinedText = normalizeText(
    `${input.descricaoItem || ""} ${reb?.observacoes || ""} ${input.observacaoPedido || ""}`
  );
  const explicitTubular = /\b(?:TUBULAR|ENFESTO|2\s*PAREDES|PAREDE\s+DUPLA)\b/.test(combinedText);
  const explicitFolha = /\b(?:FOLHA|SIMPLES|ABERT[OA]|1\s*PAREDE|SLIT|GILETE|REFILE?)\b/.test(combinedText);
  const paredes: 1 | 2 =
    !explicitFolha &&
    (explicitTubular || (ext?.corteExtrusao === "NENHUM" && Boolean(input.categoriaProduto?.startsWith("SACO"))))
      ? 2
      : 1;

  const legacy = parseLegacyPesoOuMetragem(reb?.pesoOuMetragemBobina);
  const pesoInput = parsePositive(reb?.pesoBobinaKg) ?? legacy.pesoKg;
  const compInput = parsePositive(reb?.comprimentoBobinaM) ?? legacy.comprimentoM;

  const kgPorMetro =
    larguraFinalMm && espessuraMicras
      ? (larguraFinalMm / 1000) * (espessuraMicras / 1000) * densidadeGCm3 * paredes
      : 0;

  let pesoKg: number | null = pesoInput;
  let comprimentoM: number | null = compInput;

  if (pesoInput !== null && kgPorMetro > 0) {
    pesoKg = Math.round(pesoInput * 100) / 100;
    comprimentoM = Math.max(1, Math.round(pesoInput / kgPorMetro));
  } else if (compInput !== null && kgPorMetro > 0) {
    comprimentoM = Math.max(1, Math.round(compInput));
    pesoKg = Math.round(compInput * kgPorMetro * 10) / 10;
  }

  let diametroExternoMaxMm: number | null = null;
  if (espessuraMicras && (comprimentoM !== null || (pesoKg !== null && larguraFinalMm))) {
    const areaMm2 =
      pesoKg !== null && larguraFinalMm
        ? (pesoKg * 1_000_000) / (larguraFinalMm * densidadeGCm3)
        : (comprimentoM as number) * 1000 * (espessuraMicras / 1000) * paredes;
    if (Number.isFinite(areaMm2) && areaMm2 > 0) {
      diametroExternoMaxMm = Math.round(
        Math.sqrt(tubeteMm * tubeteMm + (4 * areaMm2) / Math.PI)
      );
    }
  }

  return {
    pesoKg,
    comprimentoM,
    diametroExternoMaxMm,
    larguraFinalMm,
    espessuraMicras,
    tubeteMm,
    densidadeGCm3,
    paredes,
  };
}

export function parseRebobinadeiraDrawingSpec(input: RebobinadeiraDrawingInput): ParsedRebobinadeiraSpec {
  const reb = input.rebobinadeira;
  const ext = input.extrusao;
  const imp = input.impressao;

  const descNorm = normalizeText(input.descricaoItem);
  const obsNorm = normalizeText(reb?.observacoes || input.observacaoPedido);
  const combined = `${descNorm} ${obsNorm}`.trim();

  const metrics = calculateRebobinadeiraCoilMetrics(input);
  const larguraFinalMm = metrics.larguraFinalMm;
  const espessuraMicras = metrics.espessuraMicras;
  const diametroExternoMaxMm =
    parsePositive(reb?.diametroExternoMaxMm) || metrics.diametroExternoMaxMm;
  const diametroTubeteMm =
    parsePositive(reb?.diametroTubeteMm) || parsePositive(ext?.diametroTubeteMm);

  const rawMae = parsePositive(ext?.larguraBalaoMm) || parsePositive(ext?.larguraBobinaFinalMm);
  const larguraMaeMm = rawMae && larguraFinalMm && rawMae > larguraFinalMm ? rawMae : rawMae || larguraFinalMm;

  // Quantidade de pistas / bobinas simultâneas no rebobinamento
  let numPistas = 1;
  const pistaMatch = combined.match(/\b(\d{1,2})\s*(?:PISTAS?|BOBINAS?|ROLOS?|SAIDAS?)\b/);
  if (pistaMatch) {
    const parsed = Number.parseInt(pistaMatch[1], 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8) {
      numPistas = parsed;
    }
  } else if (larguraMaeMm && larguraFinalMm && larguraMaeMm / larguraFinalMm >= 1.85) {
    numPistas = Math.min(6, Math.max(1, Math.round(larguraMaeMm / larguraFinalMm)));
  }

  const hasRefilo =
    /REFIL|REFILE|APARA|SLIT|CORTAR/.test(combined) ||
    Boolean(larguraMaeMm && larguraFinalMm && larguraMaeMm > larguraFinalMm * numPistas + 4);

  const formattedPesoMet = formatRebobinadeiraPesoMetragem(reb);
  const pesoOuMetragem =
    formattedPesoMet ||
    (metrics.pesoKg !== null && metrics.comprimentoM !== null
      ? `${fmtNum(metrics.pesoKg, 1)} kg · ${fmtNum(metrics.comprimentoM, 0)} m`
      : "Não informado");
  const regrasEmenda = (reb?.regrasEmenda || "").trim() || "Sem regra especificada";
  const sentidoBobinamento =
    (imp?.sentidoBobinamento || "").trim() ||
    (/SENTIDO\s*[:=-]?\s*([A-Z0-9\s]+)/.exec(obsNorm)?.[1]?.trim().slice(0, 22) || "Padrão");

  const larguraLabel = larguraFinalMm !== null ? `${fmtNum(larguraFinalMm, 0)} mm` : "N/I";
  const espessuraLabel = espessuraMicras !== null ? `${fmtNum(espessuraMicras, 1)} µm` : "Esp. N/I";
  const espessuraSubLabel =
    espessuraMicras !== null ? `${fmtNum(espessuraMicras / 1000, 3)} mm` : "Micragem";
  const tubeteLabel = diametroTubeteMm !== null ? `Ø ${fmtNum(diametroTubeteMm, 0)} mm` : "Ø N/I";
  const diametroMaxLabel =
    diametroExternoMaxMm !== null ? `Ø ${fmtNum(diametroExternoMaxMm, 0)} mm` : "Ø Máx. N/I";
  const pistasLabel =
    numPistas > 1
      ? `${numPistas} pistas (${larguraLabel})`
      : `1 pista (${larguraLabel})`;
  const emendaResumo =
    regrasEmenda.length > 26 ? `${regrasEmenda.slice(0, 24)}…` : regrasEmenda;

  return {
    larguraFinalMm,
    larguraMaeMm,
    espessuraMicras,
    diametroExternoMaxMm,
    diametroTubeteMm,
    pesoOuMetragem,
    regrasEmenda,
    sentidoBobinamento,
    numPistas,
    hasRefilo,
    larguraLabel,
    espessuraLabel,
    espessuraSubLabel,
    tubeteLabel,
    diametroMaxLabel,
    pistasLabel,
    emendaResumo,
  };
}

export function buildRebobinadeiraTechnicalSvg(
  input: RebobinadeiraDrawingInput,
  uid = "reb-cad"
): string {
  const spec = parseRebobinadeiraDrawingSpec(input);
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");
  const hatchId = `reb-hatch-${safeUid}`;
  const gridId = `reb-grid-${safeUid}`;
  const arrowStartId = `reb-arrow-s-${safeUid}`;
  const arrowEndId = `reb-arrow-e-${safeUid}`;

  const VW = 680;
  const VH = 172;

  // Sub-vista 1: Fluxo Desbobinador (Bobina Mãe) -> Corte/Refile -> Eixo Rebobinador (x: 12 .. 288)
  const cx = 148;
  const maeW = spec.numPistas > 1 ? 156 : 124;
  const maeX = Math.round(cx - maeW / 2);
  const maeTop = 26;
  const maeH = 30;

  const rebTop = 88;
  const rebH = 34;
  const rebW = spec.hasRefilo ? maeW - 14 : maeW;
  const rebX = Math.round(cx - rebW / 2);

  // Sub-vista 2: Perfil / Ø Externo Máx. e Tubete (x: 300 .. 426)
  const profCx = 364;
  const profCy = 70;
  const outerR = 39;
  const coreOuterR = spec.diametroTubeteMm && spec.diametroTubeteMm >= 140 ? 18 : 13;
  const coreInnerR = Math.max(6, coreOuterR - 4.5);

  const parts: string[] = [];

  // Grade CAD sutil
  parts.push(`
    <rect x="2" y="2" width="426" height="${VH - 4}" rx="4" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.9" />
    <rect x="4" y="4" width="422" height="${VH - 8}" fill="url(#${gridId})" />
    <line x1="296" y1="12" x2="296" y2="${VH - 12}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="3 3" />
  `);

  // Título da Vista Esquerda + Cota da Bobina Mãe
  const maeDimText =
    spec.larguraMaeMm && spec.larguraFinalMm && spec.larguraMaeMm !== spec.larguraFinalMm
      ? `BOBINA MÃE: ${fmtNum(spec.larguraMaeMm, 0)} mm`
      : `DESBOBINADOR · ${spec.larguraLabel}`;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${maeX}" y1="14" x2="${maeX}" y2="${maeTop - 2}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${maeX + maeW}" y1="14" x2="${maeX + maeW}" y2="${maeTop - 2}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${maeX + 2}" y1="16" x2="${maeX + maeW - 2}" y2="16" stroke="#334155" stroke-width="0.85" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
      <rect x="${cx - 56}" y="9.5" width="112" height="11" rx="2" fill="#ffffff" />
      <text x="${cx}" y="17.5" text-anchor="middle" font-size="7.2" font-weight="800" fill="#0f172a">${escapeXml(
        maeDimText
      )}</text>

      <!-- Eixo e Bobina Mãe -->
      <line x1="${maeX - 16}" y1="${maeTop + maeH / 2}" x2="${maeX + maeW + 16}" y2="${maeTop + maeH / 2}" stroke="#0f172a" stroke-width="1.6" />
      <rect x="${maeX - 18}" y="${maeTop + maeH / 2 - 4}" width="4" height="8" fill="#0f172a" />
      <rect x="${maeX + maeW + 14}" y="${maeTop + maeH / 2 - 4}" width="4" height="8" fill="#0f172a" />
      <rect x="${maeX}" y="${maeTop}" width="${maeW}" height="${maeH}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.3" />
      <line x1="${maeX}" y1="${maeTop + 6}" x2="${maeX + maeW}" y2="${maeTop + 6}" stroke="#cbd5e1" stroke-width="0.7" />
      <line x1="${maeX}" y1="${maeTop + maeH - 6}" x2="${maeX + maeW}" y2="${maeTop + maeH - 6}" stroke="#cbd5e1" stroke-width="0.7" />
      <text x="20" y="${maeTop + maeH / 2 + 2.5}" font-size="6.8" font-weight="800" fill="#475569">ENTRADA</text>
    </g>
  `);

  // Zona de passagem + Facas / Refilo + Setas de fluxo do filme
  const passTop = maeTop + maeH;
  const passBot = rebTop;
  const passMidY = Math.round((passTop + passBot) / 2);

  parts.push(`
    <line x1="${rebX}" y1="${passTop}" x2="${rebX}" y2="${passBot}" stroke="#334155" stroke-width="0.9" stroke-dasharray="3 2" />
    <line x1="${rebX + rebW}" y1="${passTop}" x2="${rebX + rebW}" y2="${passBot}" stroke="#334155" stroke-width="0.9" stroke-dasharray="3 2" />
    <line x1="${cx}" y1="${passTop + 3}" x2="${cx}" y2="${passBot - 4}" stroke="#0f172a" stroke-width="1" marker-end="url(#${arrowEndId})" />
  `);

  if (spec.hasRefilo) {
    parts.push(`
      <polygon points="${rebX - 6},${passMidY - 3} ${rebX},${passMidY} ${rebX - 6},${passMidY + 3}" fill="#0f172a" />
      <polygon points="${rebX + rebW + 6},${passMidY - 3} ${rebX + rebW},${passMidY} ${rebX + rebW + 6},${passMidY + 3}" fill="#0f172a" />
      <text x="${rebX + rebW + 10}" y="${passMidY + 2.5}" font-size="6.6" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">REFILE</text>
    `);
  }

  // Eixo Rebobinador e Pistas Finais
  const pistaW = rebW / spec.numPistas;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${rebX - 16}" y1="${rebTop + rebH / 2}" x2="${rebX + rebW + 16}" y2="${rebTop + rebH / 2}" stroke="#0f172a" stroke-width="1.8" />
      <rect x="${rebX - 18}" y="${rebTop + rebH / 2 - 4.5}" width="4" height="9" fill="#0f172a" />
      <rect x="${rebX + rebW + 14}" y="${rebTop + rebH / 2 - 4.5}" width="4" height="9" fill="#0f172a" />
      <rect x="${rebX}" y="${rebTop}" width="${rebW}" height="${rebH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5" />
      <text x="20" y="${rebTop + rebH / 2 + 2.5}" font-size="6.8" font-weight="800" fill="#0f172a">SAÍDA</text>
    </g>
  `);

  for (let i = 0; i < spec.numPistas; i++) {
    const px = rebX + i * pistaW;
    if (i > 0) {
      parts.push(`
        <line x1="${px}" y1="${passTop}" x2="${px}" y2="${rebTop}" stroke="#0f172a" stroke-width="0.95" stroke-dasharray="3 2" />
        <line x1="${px}" y1="${rebTop}" x2="${px}" y2="${rebTop + rebH}" stroke="#0f172a" stroke-width="1.2" stroke-dasharray="3 2" />
        <polygon points="${px - 2.5},${passMidY - 5} ${px + 2.5},${passMidY - 5} ${px},${passMidY + 2}" fill="#0f172a" />
      `);
    }
    const labelText =
      spec.numPistas > 1
        ? `${i + 1} · ${spec.larguraFinalMm ? fmtNum(spec.larguraFinalMm, 0) : "BOB"}`
        : `${spec.larguraLabel}`;
    parts.push(`
      <text x="${px + pistaW / 2}" y="${rebTop + rebH / 2 + 3}" text-anchor="middle" font-size="${
        spec.numPistas >= 4 ? "6.6" : "7.6"
      }" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(labelText)}</text>
    `);
  }

  // Cota da Largura Final abaixo do eixo rebobinador
  const dimY = rebTop + rebH + 14;
  parts.push(`
    <g stroke="#334155" stroke-width="0.85" font-family="Arial, Helvetica, sans-serif">
      <line x1="${rebX}" y1="${rebTop + rebH + 2}" x2="${rebX}" y2="${dimY + 3}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${rebX + pistaW}" y1="${rebTop + rebH + 2}" x2="${rebX + pistaW}" y2="${dimY + 3}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${rebX + 2}" y1="${dimY}" x2="${rebX + pistaW - 2}" y2="${dimY}" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
      <rect x="${rebX + pistaW / 2 - 42}" y="${dimY - 6}" width="84" height="12" rx="2" fill="#ffffff" stroke="none" />
      <text x="${rebX + pistaW / 2}" y="${dimY + 2.8}" text-anchor="middle" font-size="7.6" font-weight="800" fill="#0f172a" stroke="none">${escapeXml(
        `FINAL: ${spec.larguraLabel}`
      )}</text>
    </g>
    <text x="${cx}" y="160" text-anchor="middle" font-size="7" font-weight="800" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      `EMENDA: ${spec.emendaResumo.toUpperCase()}`
    )}</text>
  `);

  // Sub-vista 2: Perfil Lateral (Ø Externo Máximo + Tubete + Sentido de Bobinamento)
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <text x="${profCx}" y="17" text-anchor="middle" font-size="7.2" font-weight="800" letter-spacing="0.05em" fill="#334155">PERFIL / Ø MÁX. &amp; TUBETE</text>

      <!-- Círculo Ø Externo Máx. -->
      <circle cx="${profCx}" cy="${profCy}" r="${outerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1.45" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 6}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 12}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 18}" fill="none" stroke="#e2e8f0" stroke-width="0.7" />

      <!-- Tubete hachurado -->
      <circle cx="${profCx}" cy="${profCy}" r="${coreOuterR}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1.2" />
      <circle cx="${profCx}" cy="${profCy}" r="${coreInnerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1" />

      <!-- Eixos de simetria -->
      <line x1="${profCx - outerR - 6}" y1="${profCy}" x2="${profCx + outerR + 6}" y2="${profCy}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />
      <line x1="${profCx}" y1="${profCy - outerR - 6}" x2="${profCx}" y2="${profCy + outerR + 6}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />

      <!-- Seta de sentido de bobinamento no topo da bobina -->
      <path d="M ${profCx - 16} ${profCy - outerR - 5} A ${outerR + 5} ${outerR + 5} 0 0 1 ${profCx + 18} ${profCy - outerR - 2}" fill="none" stroke="#0f172a" stroke-width="1.15" marker-end="url(#${arrowEndId})" />

      <text x="${profCx}" y="126" text-anchor="middle" font-size="7.8" font-weight="800" fill="#0f172a">${escapeXml(
        `Ø EXT. MÁX: ${spec.diametroMaxLabel}`
      )}</text>
      <text x="${profCx}" y="140" text-anchor="middle" font-size="7.6" font-weight="700" fill="#334155">${escapeXml(
        `TUBETE: ${spec.tubeteLabel}`
      )}</text>
      <text x="${profCx}" y="154" text-anchor="middle" font-size="6.9" font-weight="700" fill="#475569">${escapeXml(
        `SENTIDO: ${spec.sentidoBobinamento.toUpperCase().slice(0, 18)}`
      )}</text>
    </g>
  `);

  // Selo Técnico e Carimbo CAD à direita (x: 438 .. 676)
  const cardX = 438;
  const cardW = 238;
  const metaTrim = spec.pesoOuMetragem.length > 26 ? `${spec.pesoOuMetragem.slice(0, 24)}…` : spec.pesoOuMetragem;
  const sentTrim = spec.sentidoBobinamento.length > 24 ? `${spec.sentidoBobinamento.slice(0, 22)}…` : spec.sentidoBobinamento;

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <!-- Selo de Largura Final & Espessura -->
      <rect x="${cardX}" y="4" width="${cardW}" height="46" rx="3" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" />
      <rect x="${cardX}" y="4" width="${cardW}" height="15" rx="2" fill="#0f172a" />
      <text x="${cardX + 8}" y="14.5" font-size="8" font-weight="800" letter-spacing="0.06em" fill="#ffffff">SELO TÉCNICO · BOBINA FINAL</text>
      <text x="${cardX + 8}" y="39" font-size="14" font-weight="800" fill="#0f172a">${escapeXml(
        spec.larguraLabel
      )}</text>
      <text x="${cardX + cardW - 8}" y="38.5" text-anchor="end" font-size="10" font-weight="700" fill="#475569">${escapeXml(
        spec.espessuraLabel
      )}</text>

      <!-- Quadro de Especificação CAD da Rebobinadeira -->
      <rect x="${cardX}" y="56" width="${cardW}" height="112" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />
      <line x1="${cardX}" y1="74" x2="${cardX + cardW}" y2="74" stroke="#cbd5e1" stroke-width="0.9" />
      <text x="${cardX + 8}" y="68" font-size="7.6" font-weight="800" letter-spacing="0.04em" fill="#334155">CAD REBOBINADEIRA · ACABAMENTO</text>

      <text x="${cardX + 8}" y="89" font-size="7.4" font-weight="700" fill="#64748b">LARGURA / PISTAS:</text>
      <text x="${cardX + cardW - 8}" y="89" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        spec.pistasLabel
      )}</text>
      <line x1="${cardX + 8}" y1="95" x2="${cardX + cardW - 8}" y2="95" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="108" font-size="7.4" font-weight="700" fill="#64748b">PESO / METRAGEM:</text>
      <text x="${cardX + cardW - 8}" y="108" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        metaTrim
      )}</text>
      <line x1="${cardX + 8}" y1="114" x2="${cardX + cardW - 8}" y2="114" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="127" font-size="7.4" font-weight="700" fill="#64748b">Ø EXT. MÁX. / TUBETE:</text>
      <text x="${cardX + cardW - 8}" y="127" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        `${spec.diametroMaxLabel} · ${spec.tubeteLabel}`
      )}</text>
      <line x1="${cardX + 8}" y1="133" x2="${cardX + cardW - 8}" y2="133" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="146" font-size="7.4" font-weight="700" fill="#64748b">SENTIDO / EMENDA:</text>
      <text x="${cardX + cardW - 8}" y="146" text-anchor="end" font-size="7.9" font-weight="800" fill="#0f172a">${escapeXml(
        sentTrim
      )}</text>
      <line x1="${cardX + 8}" y1="152" x2="${cardX + cardW - 8}" y2="152" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="163" font-size="6.8" font-weight="600" fill="#64748b">DESENHO ESQUEMÁTICO PROPORCIONAL · COTAS EM MM</text>
    </g>
  `);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Desenho técnico CAD da bobina na rebobinadeira">
      <defs>
        <pattern id="${hatchId}" width="5" height="5" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill="#f1f5f9" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="#0f172a" stroke-width="1.35" />
        </pattern>
        <pattern id="${gridId}" width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#f1f5f9" stroke-width="0.8" />
        </pattern>
        <marker id="${arrowEndId}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#0f172a" />
        </marker>
        <marker id="${arrowStartId}" viewBox="0 0 10 10" refX="1.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 10 1.5 L 1 5 L 10 8.5 z" fill="#0f172a" />
        </marker>
      </defs>
      ${parts.join("")}
    </svg>
  `.trim();
}
