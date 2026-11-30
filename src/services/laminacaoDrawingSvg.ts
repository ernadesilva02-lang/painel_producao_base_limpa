import {
  OpFichaExtrusao,
  OpFichaImpressao,
  OpFichaLaminacao,
  ProductCategory,
} from "../types/forpack";

export interface LaminacaoDrawingInput {
  descricaoItem?: string | null;
  material?: string | null;
  observacaoPedido?: string | null;
  categoriaProduto?: ProductCategory;
  quantidadePedidoKg?: number | string | null;
  laminacao?: OpFichaLaminacao | null;
  extrusao?: OpFichaExtrusao | null;
  impressao?: OpFichaImpressao | null;
}

export interface LaminacaoLayerMetric {
  ordem: number;
  nomeOriginal: string;
  tipoFilme: string;
  espessuraMicras: number | null;
  densidadeGCm3: number;
  gramaturaGm2: number | null;
  participacaoPct: number | null;
  kgPor1000m: number | null;
  kgPorBobina: number | null;
  kgNaOp: number | null;
}

export interface LaminacaoMetricsResult {
  camadas: LaminacaoLayerMetric[];
  adesivoLabel: string;
  gramaturaAdesivoGm2: number;
  gramaturaFilmesGm2: number;
  gramaturaTotalGm2: number;
  larguraBobinaMm: number | null;
  gramasPorMetroLinear: number | null;
  kgPor1000mTotal: number | null;
  kgPor1000mAdesivo: number | null;
  metrosPorKg: number | null;
  rendimentoM2PorKg: number | null;
  pesoBobinaKg: number | null;
  comprimentoBobinaM: number | null;
  pesoTotalOpKg: number | null;
  metrosTotaisOp: number | null;
  kgAdesivoBobina: number | null;
  kgAdesivoNaOp: number | null;
  participacaoAdesivoPct: number | null;
}

export interface ParsedLaminacaoSpec {
  estruturaFilmes: string;
  camadasFilmes: string[];
  adesivo: string;
  gramaturaAdesivoGm2: number | null;
  gramaturaFilmesGm2: number;
  gramaturaTotalGm2: number;
  tempoCuraHoras: number | null;
  velocidadePlanejadaKgH: number | null;
  larguraBobinaMm: number | null;
  espessuraBaseMicras: number | null;
  diametroTubeteMm: number;
  tipoEstruturaLabel: string;
  estruturaResumo: string;
  adesivoResumo: string;
  gramaturaLabel: string;
  gramaturaTotalLabel: string;
  curaLabel: string;
  larguraLabel: string;
  metrics: LaminacaoMetricsResult;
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

function fmtNum(val: number, maxFractionDigits = 2, minFractionDigits = 0): string {
  return val.toLocaleString("pt-BR", {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  });
}

function parsePositive(val?: number | string | null): number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === "string") {
    const clean = val.trim().replace(/\.(?=\d{3}(?:,|$))/g, "").replace(",", ".");
    const num = Number.parseFloat(clean);
    return Number.isFinite(num) && num > 0 ? num : null;
  }
  return Number.isFinite(Number(val)) && Number(val) > 0 ? Number(val) : null;
}

export function resolveFilmDensityGCm3(layerText: string): { tipo: string; densidade: number } {
  const norm = normalizeText(layerText);
  if (/\b(?:ALU|ALUMINIO|AL)\b/.test(norm)) {
    return { tipo: "ALU", densidade: 2.7 };
  }
  if (/\b(?:CELOFANE|CELLOPHANE)\b/.test(norm)) {
    return { tipo: "CELOFANE", densidade: 1.45 };
  }
  if (/\b(?:BOPET|PET|POLIESTER)\b/.test(norm)) {
    return { tipo: "PET", densidade: 1.4 };
  }
  if (/\b(?:PVC)\b/.test(norm)) {
    return { tipo: "PVC", densidade: 1.38 };
  }
  if (/\b(?:EVOH)\b/.test(norm)) {
    return { tipo: "EVOH", densidade: 1.19 };
  }
  if (/\b(?:BOPA|NYLON|POLIAMIDA|PA)\b/.test(norm)) {
    return { tipo: "NYLON/PA", densidade: 1.14 };
  }
  if (/\bBOPP\b/.test(norm) && /\bPEROL/.test(norm)) {
    return { tipo: "BOPP PEROL.", densidade: 0.7 };
  }
  if (/\b(?:BOPP|CPP|OPP)\b/.test(norm)) {
    return { tipo: norm.includes("CPP") ? "CPP" : "BOPP", densidade: 0.91 };
  }
  if (/\b(?:PP|POLIPROPILENO)\b/.test(norm)) {
    return { tipo: "PP", densidade: 0.91 };
  }
  if (/\b(?:PEAD|HDPE|ALTA)\b/.test(norm)) {
    return { tipo: "PEAD", densidade: 0.95 };
  }
  if (/\b(?:PEBDL|LLDPE|LINEAR)\b/.test(norm)) {
    return { tipo: "PEBDL", densidade: 0.92 };
  }
  if (/\b(?:PEBD|LDPE|PE|POLIETILENO)\b/.test(norm)) {
    return { tipo: norm.includes("PEBD") ? "PEBD" : "PE", densidade: 0.92 };
  }
  return { tipo: norm.split(/\s+/)[0] || "FILME", densidade: 0.92 };
}

export function calculateLaminacaoLayerMetrics(input: LaminacaoDrawingInput): LaminacaoMetricsResult {
  const lam = input.laminacao;
  const ext = input.extrusao;
  const imp = input.impressao;

  const descNorm = normalizeText(input.descricaoItem);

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
      fallbackEspMicras = rawE < 1 ? Math.round(rawE * 1000) : rawE;
    }
  }

  const larguraBobinaMm =
    parsePositive(lam?.larguraBobinaMm) ||
    parsePositive(ext?.larguraBobinaFinalMm) ||
    parsePositive(imp?.larguraImpressaoMm) ||
    fallbackWidthMm;

  const espessuraExtrusaoMicras = parsePositive(ext?.espessuraMicras) || fallbackEspMicras;

  const rawEstrutura =
    (lam?.estruturaFilmes || "").trim() ||
    (input.material || "").trim() ||
    (descNorm.includes("PET+PE") || descNorm.includes("PET/PE")
      ? "PET + PEBD"
      : descNorm.includes("BOPP")
      ? "BOPP + PEBD"
      : "FILME A + FILME B");

  const segments = rawEstrutura
    .split(/[+/|]+/)
    .map(s => s.trim())
    .filter(Boolean);

  const parsedSegments = (segments.length > 0 ? segments : ["FILME A", "FILME B"])
    .slice(0, 4)
    .map((seg, idx, arr) => {
      const { tipo, densidade } = resolveFilmDensityGCm3(seg);
      const micMatch = seg.match(/(\d+(?:[.,]\d+)?)\s*(?:µM|MICRAS?|MIC|UM)?\b/i);
      let espessura = micMatch ? parsePositive(micMatch[1]) : null;
      if (espessura === null && idx === arr.length - 1 && (tipo === "PE" || tipo === "PEBD" || tipo === "PEAD" || tipo === "PEBDL")) {
        espessura = espessuraExtrusaoMicras;
      }
      const gramatura =
        espessura !== null ? Math.round(espessura * densidade * 100) / 100 : null;
      return {
        ordem: idx + 1,
        nomeOriginal: seg,
        tipoFilme: tipo,
        espessuraMicras: espessura,
        densidadeGCm3: densidade,
        gramaturaGm2: gramatura,
      };
    });

  const gramaturaFilmesGm2 = Math.round(
    parsedSegments.reduce((acc, item) => acc + (item.gramaturaGm2 || 0), 0) * 100
  ) / 100;

  // Detecta gramatura do adesivo (suporta campo gramaturaAdesivoGm2 normal OU adesivo digitado como número ex.: "2,0")
  const rawAdesivoText = (lam?.adesivo || "").trim();
  const numericAdesivoText = /^[\d.,]+$/.test(rawAdesivoText)
    ? parsePositive(rawAdesivoText)
    : null;
  const gramField = parsePositive(lam?.gramaturaAdesivoGm2);

  let gramaturaAdesivoGm2 = 0;
  if (gramField !== null && gramField <= 15) {
    gramaturaAdesivoGm2 = gramField;
  } else if (numericAdesivoText !== null && numericAdesivoText <= 15) {
    gramaturaAdesivoGm2 = numericAdesivoText;
  } else if (gramField !== null && gramaturaFilmesGm2 > 0 && gramField > gramaturaFilmesGm2) {
    // Legado onde o usuário informou gramatura total no campo gramaturaAdesivoGm2
    gramaturaAdesivoGm2 = Math.round(Math.max(0, gramField - gramaturaFilmesGm2) * 100) / 100;
  } else if (gramField !== null) {
    gramaturaAdesivoGm2 = gramField;
  }

  const adesivoLabel =
    rawAdesivoText && numericAdesivoText === null
      ? rawAdesivoText
      : gramaturaAdesivoGm2 > 0
      ? `Adesivo (${fmtNum(gramaturaAdesivoGm2, 2)} g/m²)`
      : "Adesivo PU";

  const gramaturaTotalGm2 =
    gramaturaFilmesGm2 > 0
      ? Math.round((gramaturaFilmesGm2 + gramaturaAdesivoGm2) * 100) / 100
      : gramField || gramaturaAdesivoGm2;

  const larguraM = larguraBobinaMm && larguraBobinaMm > 0 ? larguraBobinaMm / 1000 : null;
  const gramasPorMetroLinear =
    gramaturaTotalGm2 > 0 && larguraM !== null
      ? Math.round(gramaturaTotalGm2 * larguraM * 1000) / 1000
      : null;

  const kgPor1000mTotal = gramasPorMetroLinear !== null
    ? Math.round(gramasPorMetroLinear * 100) / 100
    : null;

  const kgPor1000mAdesivo =
    gramaturaAdesivoGm2 > 0 && larguraM !== null
      ? Math.round(gramaturaAdesivoGm2 * larguraM * 100) / 100
      : null;

  const metrosPorKg =
    gramasPorMetroLinear !== null && gramasPorMetroLinear > 0
      ? Math.round((1000 / gramasPorMetroLinear) * 100) / 100
      : null;

  const rendimentoM2PorKg =
    gramaturaTotalGm2 > 0
      ? Math.round((1000 / gramaturaTotalGm2) * 100) / 100
      : null;

  let pesoBobinaKg = parsePositive(lam?.pesoBobinaKg);
  let comprimentoBobinaM = parsePositive(lam?.comprimentoBobinaM);

  if (gramasPorMetroLinear !== null && gramasPorMetroLinear > 0) {
    if (pesoBobinaKg !== null && comprimentoBobinaM === null) {
      comprimentoBobinaM = Math.round((pesoBobinaKg * 1000) / gramasPorMetroLinear);
    } else if (comprimentoBobinaM !== null && pesoBobinaKg === null) {
      pesoBobinaKg = Math.round(((comprimentoBobinaM * gramasPorMetroLinear) / 1000) * 100) / 100;
    }
  }

  const pesoTotalOpKg = parsePositive(input.quantidadePedidoKg);
  const metrosTotaisOp =
    pesoTotalOpKg !== null && gramasPorMetroLinear !== null && gramasPorMetroLinear > 0
      ? Math.round((pesoTotalOpKg * 1000) / gramasPorMetroLinear)
      : null;

  const camadas: LaminacaoLayerMetric[] = parsedSegments.map(seg => {
    const share =
      seg.gramaturaGm2 !== null && gramaturaTotalGm2 > 0
        ? seg.gramaturaGm2 / gramaturaTotalGm2
        : null;
    return {
      ...seg,
      participacaoPct: share !== null ? Math.round(share * 1000) / 10 : null,
      kgPor1000m:
        seg.gramaturaGm2 !== null && larguraM !== null
          ? Math.round(seg.gramaturaGm2 * larguraM * 100) / 100
          : null,
      kgPorBobina:
        share !== null && pesoBobinaKg !== null
          ? Math.round(pesoBobinaKg * share * 100) / 100
          : null,
      kgNaOp:
        share !== null && pesoTotalOpKg !== null
          ? Math.round(pesoTotalOpKg * share * 100) / 100
          : null,
    };
  });

  const shareAdesivo =
    gramaturaAdesivoGm2 > 0 && gramaturaTotalGm2 > 0
      ? gramaturaAdesivoGm2 / gramaturaTotalGm2
      : null;

  return {
    camadas,
    adesivoLabel,
    gramaturaAdesivoGm2,
    gramaturaFilmesGm2,
    gramaturaTotalGm2,
    larguraBobinaMm,
    gramasPorMetroLinear,
    kgPor1000mTotal,
    kgPor1000mAdesivo,
    metrosPorKg,
    rendimentoM2PorKg,
    pesoBobinaKg,
    comprimentoBobinaM,
    pesoTotalOpKg,
    metrosTotaisOp,
    kgAdesivoBobina:
      shareAdesivo !== null && pesoBobinaKg !== null
        ? Math.round(pesoBobinaKg * shareAdesivo * 100) / 100
        : null,
    kgAdesivoNaOp:
      shareAdesivo !== null && pesoTotalOpKg !== null
        ? Math.round(pesoTotalOpKg * shareAdesivo * 100) / 100
        : null,
    participacaoAdesivoPct: shareAdesivo !== null ? Math.round(shareAdesivo * 1000) / 10 : null,
  };
}

export function parseLaminacaoDrawingSpec(input: LaminacaoDrawingInput): ParsedLaminacaoSpec {
  const lam = input.laminacao;
  const ext = input.extrusao;
  const metrics = calculateLaminacaoLayerMetrics(input);

  const rawEstrutura =
    (lam?.estruturaFilmes || "").trim() ||
    (input.material || "").trim() ||
    metrics.camadas.map(c => c.nomeOriginal).join(" + ");

  const camadasFilmes = metrics.camadas.map(c =>
    c.espessuraMicras !== null && c.gramaturaGm2 !== null
      ? `${c.tipoFilme} ${fmtNum(c.espessuraMicras, 0)}µm · ${fmtNum(c.gramaturaGm2, 2, 2)} g/m²`
      : c.nomeOriginal
  );

  const adesivo = metrics.adesivoLabel;
  const tempoCuraHoras = parsePositive(lam?.tempoCuraHoras);
  const velocidadePlanejadaKgH = parsePositive(lam?.velocidadePlanejadaKgH);
  const diametroTubeteMm = parsePositive(ext?.diametroTubeteMm) || 76;
  const espessuraBaseMicras = parsePositive(ext?.espessuraMicras) || null;

  const tipoEstruturaLabel =
    metrics.camadas.length >= 3 ? "LAMINAÇÃO TRIPLEX" : "LAMINAÇÃO DUPLEX";

  const estruturaResumo =
    rawEstrutura.length > 26 ? `${rawEstrutura.slice(0, 24)}…` : rawEstrutura;
  const adesivoResumo =
    adesivo.length > 18 ? `${adesivo.slice(0, 16)}…` : adesivo;
  const gramaturaLabel =
    metrics.gramaturaAdesivoGm2 > 0
      ? `${fmtNum(metrics.gramaturaAdesivoGm2, 2)} g/m²`
      : "N/I";
  const gramaturaTotalLabel =
    metrics.gramaturaTotalGm2 > 0
      ? `${fmtNum(metrics.gramaturaTotalGm2, 2, 2)} g/m²`
      : "N/I";
  const curaLabel =
    tempoCuraHoras !== null ? `${fmtNum(tempoCuraHoras, 0)} h` : "N/I";
  const larguraLabel =
    metrics.larguraBobinaMm !== null ? `${fmtNum(metrics.larguraBobinaMm, 0)} mm` : "N/I";

  return {
    estruturaFilmes: rawEstrutura,
    camadasFilmes,
    adesivo,
    gramaturaAdesivoGm2: metrics.gramaturaAdesivoGm2,
    gramaturaFilmesGm2: metrics.gramaturaFilmesGm2,
    gramaturaTotalGm2: metrics.gramaturaTotalGm2,
    tempoCuraHoras,
    velocidadePlanejadaKgH,
    larguraBobinaMm: metrics.larguraBobinaMm,
    espessuraBaseMicras,
    diametroTubeteMm,
    tipoEstruturaLabel,
    estruturaResumo,
    adesivoResumo,
    gramaturaLabel,
    gramaturaTotalLabel,
    curaLabel,
    larguraLabel,
    metrics,
  };
}

export function buildLaminacaoTechnicalSvg(
  input: LaminacaoDrawingInput,
  uid = "lam-cad"
): string {
  const spec = parseLaminacaoDrawingSpec(input);
  const { metrics } = spec;
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");
  const hatchId = `lam-hatch-${safeUid}`;
  const gridId = `lam-grid-${safeUid}`;
  const arrowEndId = `lam-arrow-e-${safeUid}`;
  const arrowStartId = `lam-arrow-s-${safeUid}`;

  const VW = 680;
  const VH = 172;

  const parts: string[] = [];

  // Moldura + Grade CAD sutil (x: 4 .. 428)
  parts.push(`
    <rect x="4" y="4" width="424" height="${VH - 8}" rx="3" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.9" />
    <rect x="6" y="6" width="420" height="${VH - 12}" fill="url(#${gridId})" />
    <line x1="298" y1="12" x2="298" y2="${VH - 12}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="4 3" />
  `);

  // Sub-vista 1 (x: 10 .. 294): Cota de Largura + Fluxo de Acoplamento + Corte das Camadas
  const stackX = 34;
  const stackW = 234;
  const stackCx = stackX + stackW / 2;

  // Cota superior da Largura da Bobina
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${stackX}" y1="12" x2="${stackX}" y2="28" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${stackX + stackW}" y1="12" x2="${stackX + stackW}" y2="28" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${stackX + 2}" y1="16" x2="${stackX + stackW - 2}" y2="16" stroke="#334155" stroke-width="0.85" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
      <rect x="${stackCx - 58}" y="9.5" width="116" height="11" rx="2" fill="#ffffff" />
      <text x="${stackCx}" y="17.5" text-anchor="middle" font-size="7.2" font-weight="800" fill="#0f172a">${escapeXml(
        `LARGURA BOBINA: ${spec.larguraLabel}`
      )}</text>
    </g>
  `);

  const formatLayerLabel = (val: string) =>
    val.toUpperCase().replace(/ΜM/g, "µm").replace(/Μ/g, "µ").slice(0, 28);
  const layer0 = formatLayerLabel(spec.camadasFilmes[0] || "FILME A");
  const layer1 = formatLayerLabel(spec.camadasFilmes[1] || "FILME B");
  const layer2 = spec.camadasFilmes[2] ? formatLayerLabel(spec.camadasFilmes[2]) : null;

  const boxX = stackX + 18;
  const boxW = stackW - 36;
  const adesivoLabel = `ADESIVO: ${spec.gramaturaLabel}`;

  if (!layer2) {
    parts.push(`
      <g font-family="Arial, Helvetica, sans-serif">
        <rect x="${boxX}" y="31" width="${boxW}" height="24" rx="2" fill="#ffffff" stroke="#0f172a" stroke-width="1.35" />
        <text x="${stackCx}" y="42" text-anchor="middle" font-size="6.1" font-weight="700" fill="#64748b">1º SUBSTRATO (EXTERNO / IMPRESSO)</text>
        <text x="${stackCx}" y="51" text-anchor="middle" font-size="7.7" font-weight="800" fill="#0f172a">${escapeXml(layer0)}</text>

        <rect x="${boxX + 6}" y="60" width="${boxW - 12}" height="18" rx="1.5" fill="url(#${hatchId})" stroke="#334155" stroke-width="1" stroke-dasharray="3 1.5" />
        <rect x="${stackCx - 66}" y="63" width="132" height="12" rx="1.5" fill="#ffffff" />
        <text x="${stackCx}" y="71.5" text-anchor="middle" font-size="6.9" font-weight="800" fill="#0f172a">${escapeXml(adesivoLabel)}</text>

        <rect x="${boxX}" y="83" width="${boxW}" height="24" rx="2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.35" />
        <text x="${stackCx}" y="94" text-anchor="middle" font-size="6.1" font-weight="700" fill="#64748b">2º SUBSTRATO (SELAGEM / BARREIRA)</text>
        <text x="${stackCx}" y="103" text-anchor="middle" font-size="7.7" font-weight="800" fill="#0f172a">${escapeXml(layer1)}</text>

        <line x1="${boxX - 10}" y1="43" x2="${boxX - 10}" y2="95" stroke="#334155" stroke-width="1" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
        <text x="${boxX - 14}" y="71" text-anchor="middle" font-size="6.2" font-weight="800" fill="#475569" transform="rotate(-90 ${boxX - 14} 71)">ACOPLAGEM</text>
      </g>
    `);
  } else {
    parts.push(`
      <g font-family="Arial, Helvetica, sans-serif">
        <rect x="${boxX}" y="29" width="${boxW}" height="17" rx="2" fill="#ffffff" stroke="#0f172a" stroke-width="1.25" />
        <text x="${stackCx}" y="40.5" text-anchor="middle" font-size="7.1" font-weight="800" fill="#0f172a">${escapeXml(`1 · ${layer0}`)}</text>

        <rect x="${boxX + 8}" y="48.5" width="${boxW - 16}" height="10" fill="url(#${hatchId})" stroke="#475569" stroke-width="0.8" stroke-dasharray="2.5 1.5" />
        <text x="${stackCx}" y="55.5" text-anchor="middle" font-size="6" font-weight="800" fill="#0f172a">${escapeXml(adesivoLabel)}</text>

        <rect x="${boxX}" y="61" width="${boxW}" height="17" rx="2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.25" />
        <text x="${stackCx}" y="72.5" text-anchor="middle" font-size="7.1" font-weight="800" fill="#0f172a">${escapeXml(`2 · ${layer1}`)}</text>

        <rect x="${boxX + 8}" y="80.5" width="${boxW - 16}" height="10" fill="url(#${hatchId})" stroke="#475569" stroke-width="0.8" stroke-dasharray="2.5 1.5" />

        <rect x="${boxX}" y="93" width="${boxW}" height="17" rx="2" fill="#ffffff" stroke="#0f172a" stroke-width="1.25" />
        <text x="${stackCx}" y="104.5" text-anchor="middle" font-size="7.1" font-weight="800" fill="#0f172a">${escapeXml(`3 · ${layer2}`)}</text>
      </g>
    `);
  }

  // Diagrama inferior de Nipe / Calandra e Sentido de Laminação
  const flowY = 128;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${stackX + 10}" y1="${flowY - 7}" x2="${stackCx - 20}" y2="${flowY}" stroke="#334155" stroke-width="1.15" />
      <line x1="${stackX + 10}" y1="${flowY + 7}" x2="${stackCx - 20}" y2="${flowY}" stroke="#334155" stroke-width="1.15" />
      <circle cx="${stackCx - 10}" cy="${flowY - 6}" r="5.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.15" />
      <circle cx="${stackCx - 10}" cy="${flowY + 6}" r="5.5" fill="#ffffff" stroke="#0f172a" stroke-width="1.15" />
      <line x1="${stackCx - 4}" y1="${flowY}" x2="${stackX + stackW - 18}" y2="${flowY}" stroke="#0f172a" stroke-width="1.5" marker-end="url(#${arrowEndId})" />
      <text x="${stackX + 10}" y="${flowY - 10}" font-size="5.9" font-weight="700" fill="#475569">DESBOB. 1 &amp; 2</text>
      <text x="${stackCx + 32}" y="${flowY - 5}" font-size="6.4" font-weight="800" fill="#0f172a">CALANDRA / LAMINAÇÃO</text>
      <text x="${stackCx + 32}" y="${flowY + 9}" font-size="6" font-weight="700" fill="#475569">${escapeXml(
        `CURA ESTUFA: ${spec.curaLabel}`
      )}</text>
    </g>
  `);

  const footerText =
    metrics.kgPor1000mTotal !== null
      ? `${spec.tipoEstruturaLabel} · ${fmtNum(metrics.kgPor1000mTotal, 2)} kg / 1.000 m · ${fmtNum(metrics.metrosPorKg || 0, 1)} m/kg`
      : `${spec.tipoEstruturaLabel} · TOTAL ${spec.gramaturaTotalLabel} · CURA ${spec.curaLabel}`;
  parts.push(`
    <text x="${stackCx}" y="158" text-anchor="middle" font-size="7" font-weight="800" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      footerText
    )}</text>
  `);

  // Sub-vista 2 (x: 300 .. 426): Perfil Lateral da Bobina Laminada & Tubete
  const profCx = 364;
  const profCy = 70;
  const outerR = 36;
  const coreOuterR = spec.diametroTubeteMm >= 140 ? 17 : 12.5;
  const coreInnerR = Math.max(5.5, coreOuterR - 4);
  const exitY = profCy - outerR;

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <text x="${profCx}" y="17" text-anchor="middle" font-size="7.1" font-weight="800" letter-spacing="0.05em" fill="#334155">PERFIL / BOBINAMENTO</text>

      <circle cx="${profCx}" cy="${profCy}" r="${outerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1.45" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 6}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 12}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 18}" fill="none" stroke="#e2e8f0" stroke-width="0.7" />

      <circle cx="${profCx}" cy="${profCy}" r="${coreOuterR}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1.2" />
      <circle cx="${profCx}" cy="${profCy}" r="${coreInnerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1" />

      <line x1="${profCx - outerR - 6}" y1="${profCy}" x2="${profCx + outerR + 6}" y2="${profCy}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />
      <line x1="${profCx}" y1="${profCy - outerR - 6}" x2="${profCx}" y2="${profCy + outerR + 6}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />

      <line x1="${profCx}" y1="${exitY}" x2="${profCx + outerR + 12}" y2="${exitY}" stroke="#0f172a" stroke-width="1.4" marker-end="url(#${arrowEndId})" />
      <path d="M ${profCx - 16} ${profCy - outerR - 5} A ${outerR + 5} ${outerR + 5} 0 0 1 ${profCx + 15} ${profCy - outerR - 3}" fill="none" stroke="#334155" stroke-width="1.05" marker-end="url(#${arrowEndId})" />

      <text x="${profCx}" y="125" text-anchor="middle" font-size="7.4" font-weight="800" fill="#0f172a">${escapeXml(
        `CURA: ${spec.curaLabel}`
      )}</text>
      <text x="${profCx}" y="139" text-anchor="middle" font-size="7.3" font-weight="700" fill="#334155">${escapeXml(
        `TUBETE Ø ${fmtNum(spec.diametroTubeteMm, 0)} mm`
      )}</text>
      <text x="${profCx}" y="153" text-anchor="middle" font-size="6.9" font-weight="700" fill="#475569">${escapeXml(
        metrics.pesoBobinaKg && metrics.comprimentoBobinaM
          ? `${fmtNum(metrics.pesoBobinaKg, 1)} kg · ${fmtNum(metrics.comprimentoBobinaM, 0)} m`
          : spec.velocidadePlanejadaKgH
          ? `META: ${fmtNum(spec.velocidadePlanejadaKgH, 0)} kg/h`
          : "SOLVENTLESS / PU"
      )}</text>
    </g>
  `);

  // Selo Técnico e Carimbo CAD à direita (x: 438 .. 676)
  const cardX = 438;
  const cardW = 238;
  const largTubete = `${spec.larguraLabel} · Ø ${fmtNum(spec.diametroTubeteMm, 0)} mm`;
  const rendResumo =
    metrics.kgPor1000mTotal !== null && metrics.metrosPorKg !== null
      ? `${fmtNum(metrics.kgPor1000mTotal, 2)} kg/1km · ${fmtNum(metrics.metrosPorKg, 1)} m/kg`
      : `${spec.curaLabel}${spec.velocidadePlanejadaKgH ? ` · ${fmtNum(spec.velocidadePlanejadaKgH, 0)} kg/h` : ""}`;
  const headerGramTotal =
    spec.gramaturaTotalGm2 > 0 ? `${fmtNum(spec.gramaturaTotalGm2, 2, 2)} g/m²` : (spec.camadasFilmes.length >= 3 ? "TRIPLEX" : "DUPLEX");

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <rect x="${cardX}" y="4" width="${cardW}" height="46" rx="3" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" />
      <rect x="${cardX}" y="4" width="${cardW}" height="15" rx="2" fill="#0f172a" />
      <text x="${cardX + 8}" y="14.5" font-size="8" font-weight="800" letter-spacing="0.06em" fill="#ffffff">SELO TÉCNICO · LAMINAÇÃO</text>
      <text x="${cardX + 8}" y="39" font-size="13.5" font-weight="800" fill="#0f172a">${escapeXml(
        headerGramTotal
      )}</text>
      <text x="${cardX + cardW - 8}" y="38.5" text-anchor="end" font-size="9.5" font-weight="700" fill="#475569">${escapeXml(
        `CURA ${spec.curaLabel}`
      )}</text>

      <rect x="${cardX}" y="56" width="${cardW}" height="112" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />
      <line x1="${cardX}" y1="74" x2="${cardX + cardW}" y2="74" stroke="#cbd5e1" stroke-width="0.9" />
      <text x="${cardX + 8}" y="68" font-size="7.6" font-weight="800" letter-spacing="0.04em" fill="#334155">CAD LAMINAÇÃO · ESTRUTURA &amp; RENDIMENTO</text>

      <text x="${cardX + 8}" y="89" font-size="7.4" font-weight="700" fill="#64748b">ESTRUTURA:</text>
      <text x="${cardX + cardW - 8}" y="89" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        spec.estruturaResumo
      )}</text>
      <line x1="${cardX + 8}" y1="95" x2="${cardX + cardW - 8}" y2="95" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="108" font-size="7.4" font-weight="700" fill="#64748b">FILMES + ADESIVO:</text>
      <text x="${cardX + cardW - 8}" y="108" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        `${fmtNum(spec.gramaturaFilmesGm2, 2, 2)} + ${fmtNum(spec.gramaturaAdesivoGm2 || 0, 2, 2)} g/m²`
      )}</text>
      <line x1="${cardX + 8}" y1="114" x2="${cardX + cardW - 8}" y2="114" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="127" font-size="7.4" font-weight="700" fill="#64748b">LARG. / TUBETE:</text>
      <text x="${cardX + cardW - 8}" y="127" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        largTubete
      )}</text>
      <line x1="${cardX + 8}" y1="133" x2="${cardX + cardW - 8}" y2="133" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="146" font-size="7.4" font-weight="700" fill="#64748b">RELAÇÃO M / KG:</text>
      <text x="${cardX + cardW - 8}" y="146" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        rendResumo
      )}</text>
      <line x1="${cardX + 8}" y1="152" x2="${cardX + cardW - 8}" y2="152" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="163" font-size="6.8" font-weight="600" fill="#64748b">DESENHO ESQUEMÁTICO PROPORCIONAL · COTAS EM MM</text>
    </g>
  `);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Desenho técnico CAD da estrutura e acoplamento de laminação">
      <defs>
        <pattern id="${hatchId}" width="5" height="5" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
          <rect width="5" height="5" fill="#f8fafc" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="#cbd5e1" stroke-width="1.2" />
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
