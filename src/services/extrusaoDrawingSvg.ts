import { OpCorteExtrusaoTipo, OpFichaExtrusao, OpFormulacaoItem, OpTratamentoTipo, ProductCategory } from "../types/forpack";

export const EXTRUSORA_MAX_BOBINADEIRA_MM = 1600; // Limite físico de 1,60 m por eixo bobinador

export interface ExtrusaoLengthCalcInput {
  extrusao?: OpFichaExtrusao | null;
  descricaoItem?: string | null;
  material?: string | null;
  observacaoPedido?: string | null;
  categoriaProduto?: ProductCategory;
}

export interface ExtrusaoLengthCalcResult {
  comprimentoM: number | null;
  densidadeGCm3: number;
  paredes: 1 | 2;
}

export interface ExtrusaoDrawingInput {
  descricaoItem?: string | null;
  material?: string | null;
  observacaoPedido?: string | null;
  extrusao?: OpFichaExtrusao | null;
}

export interface ParsedExtrusaoSpec {
  larguraBalaoMm: number | null;
  larguraBobinaFinalMm: number | null;
  espessuraMicras: number | null;
  diametroTubeteMm: number | null;
  pesoBobinaKg: number | null;
  comprimentoBobinaM: number | null;
  velocidadePlanejadaKgH: number | null;
  tratamento: OpTratamentoTipo;
  tratamentoDinas: number | null;
  corteExtrusao: OpCorteExtrusaoTipo;
  numBobinas: number;
  topShaftCoils: number;
  bottomShaftCoils: number;
  exceedsShaftLimit: boolean;
  espessuraLabel: string;
  espessuraSubLabel: string;
  balaoLabel: string;
  bobinaFinalLabel: string;
  tubeteLabel: string;
  bobinaTargetLabel: string;
  coronaLabel: string;
  corteLabel: string;
  distribuicaoLabel: string;
  hasSanfona: boolean;
  sanfonaLabel: string;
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

export function parseExtrusaoDrawingSpec(input: ExtrusaoDrawingInput): ParsedExtrusaoSpec {
  const ext = input.extrusao;
  const descNorm = normalizeText(input.descricaoItem);
  const obsNorm = normalizeText(ext?.observacoes || input.observacaoPedido);
  const combinedText = `${descNorm} ${obsNorm}`.trim();

  const larguraBalaoMm = parsePositive(ext?.larguraBalaoMm);
  const larguraBobinaFinalMm = parsePositive(ext?.larguraBobinaFinalMm);
  const espessuraMicras = parsePositive(ext?.espessuraMicras);
  const diametroTubeteMm = parsePositive(ext?.diametroTubeteMm);
  const pesoBobinaKg = parsePositive(ext?.pesoBobinaKg);
  const comprimentoBobinaM = parsePositive(ext?.comprimentoBobinaM);
  const velocidadePlanejadaKgH = parsePositive(ext?.velocidadePlanejadaKgH);

  const tratamento: OpTratamentoTipo = ext?.tratamento || "SEM_TRATAMENTO";
  const tratamentoDinas = parsePositive(ext?.tratamentoDinas);
  const corteExtrusao: OpCorteExtrusaoTipo = ext?.corteExtrusao || "SLIT";

  // Quantidade de bobinas finais simultâneas nas 2 bobinadeiras (até 1,60 m cada)
  let numBobinas = 1;
  const explicitBobMatch = combinedText.match(/\b(\d{1,2})\s*(?:BOBINA|BOBINAS|ROLOS?)\b/);
  const cutsTwoSides = /\b(?:2|DOIS)\s*LADOS\b|\bABERT[OA]\b|\bCENTRO\s*E\s*2\s*LADOS\b/.test(combinedText);
  const cutsCenter = /\bCENTRO\b|\bMEIO\b/.test(combinedText);

  if (explicitBobMatch) {
    const parsedCount = Number.parseInt(explicitBobMatch[1], 10);
    if (Number.isFinite(parsedCount) && parsedCount >= 1 && parsedCount <= 16) {
      numBobinas = parsedCount;
    }
  } else if (corteExtrusao !== "NENHUM" && larguraBalaoMm && larguraBobinaFinalMm) {
    const ratio = larguraBalaoMm / larguraBobinaFinalMm;
    if (cutsTwoSides) {
      const perFace = Math.max(1, Math.round(ratio));
      numBobinas = Math.min(16, perFace * 2);
    } else if (ratio >= 1.8) {
      const perFace = Math.max(1, Math.round(ratio));
      numBobinas = Math.min(16, corteExtrusao === "GILETE" || cutsCenter ? perFace * 2 : perFace);
    }
  }

  const topShaftCoils = numBobinas === 1 ? 1 : Math.ceil(numBobinas / 2);
  const bottomShaftCoils = numBobinas === 1 ? 0 : Math.floor(numBobinas / 2);

  const coilWidthMm = larguraBobinaFinalMm ?? (larguraBalaoMm ? larguraBalaoMm / Math.max(1, topShaftCoils) : 0);
  const maxCoilsOnShaft = Math.max(topShaftCoils, bottomShaftCoils);
  const exceedsShaftLimit = coilWidthMm > 0 && maxCoilsOnShaft * coilWidthMm > EXTRUSORA_MAX_BOBINADEIRA_MM;

  const espessuraLabel = espessuraMicras !== null ? `${fmtNum(espessuraMicras, 1)} µm` : "Não informada";
  const espessuraSubLabel =
    espessuraMicras !== null ? `${fmtNum(espessuraMicras / 1000, 3)} mm` : "Conferir OP";

  const balaoLabel = larguraBalaoMm !== null ? `${fmtNum(larguraBalaoMm, 0)} mm` : "N/I";
  const bobinaFinalLabel =
    larguraBobinaFinalMm !== null ? `${fmtNum(larguraBobinaFinalMm, 0)} mm` : "LARG. N/I";
  const tubeteLabel = diametroTubeteMm !== null ? `Ø ${fmtNum(diametroTubeteMm, 0)} mm` : "Ø N/I";

  const targetParts: string[] = [];
  if (pesoBobinaKg !== null) targetParts.push(`${fmtNum(pesoBobinaKg, 1)} kg`);
  if (comprimentoBobinaM !== null) targetParts.push(`${fmtNum(comprimentoBobinaM, 0)} m`);
  const bobinaTargetLabel = targetParts.length ? targetParts.join(" · ") : "Peso/Metr. N/I";

  let coronaLabel = "SEM TRATAMENTO";
  if (tratamento === "EXTERNO") {
    coronaLabel = tratamentoDinas !== null ? `EXTERNO (${fmtNum(tratamentoDinas, 0)} dyn)` : "CORONA EXTERNO";
  } else if (tratamento === "INTERNO") {
    coronaLabel = tratamentoDinas !== null ? `INTERNO (${fmtNum(tratamentoDinas, 0)} dyn)` : "CORONA INTERNO";
  }

  let corteLabel = "TUBULAR (S/ CORTE)";
  if (corteExtrusao === "SLIT") corteLabel = "CORTE SLIT";
  else if (corteExtrusao === "GILETE") corteLabel = "CORTE GILETE";

  const distribuicaoLabel =
    numBobinas > 1
      ? `${numBobinas} bob. (${topShaftCoils} Sup + ${bottomShaftCoils} Inf)`
      : "1 bobina · Eixo Sup";

  // Detecta se haverá sanfonamento já na torre de extrusão
  const safMatch = combinedText.match(
    /\b(?:SAF|SANFONA|SANFONADO)\b(?:\s+(?:LATERAL|LATERAIS|DE|DO|NO))*\s*[:=-]?\s*(\d+(?:[.,]\d+)?)\s*(CM|MM)?\b/
  );
  const hasSanfona = Boolean(safMatch) || /\b(?:SAF|SANFONA|SANFONADO)\b/.test(combinedText);
  const sanfonaNum = safMatch?.[1] ? Number.parseFloat(safMatch[1].replace(",", ".")) : null;
  const sanfonaUnit = safMatch?.[2] || "CM";
  const sanfonaLabel = hasSanfona
    ? sanfonaNum && Number.isFinite(sanfonaNum)
      ? `SAF ${fmtNum(sanfonaNum, 1)} ${sanfonaUnit}`
      : "SANFONADO"
    : "";

  return {
    larguraBalaoMm,
    larguraBobinaFinalMm,
    espessuraMicras,
    diametroTubeteMm,
    pesoBobinaKg,
    comprimentoBobinaM,
    velocidadePlanejadaKgH,
    tratamento,
    tratamentoDinas,
    corteExtrusao,
    numBobinas,
    topShaftCoils,
    bottomShaftCoils,
    exceedsShaftLimit,
    espessuraLabel,
    espessuraSubLabel,
    balaoLabel,
    bobinaFinalLabel,
    tubeteLabel,
    bobinaTargetLabel,
    coronaLabel,
    corteLabel,
    distribuicaoLabel,
    hasSanfona,
    sanfonaLabel,
  };
}

function detectResinDensityGCm3(text?: string | null): number {
  const norm = normalizeText(text);
  if (!norm) return 0.92;
  if (/\b(?:PEAD|HDPE|ALTA\s+DENSIDADE)\b/.test(norm)) return 0.95;
  if (/\b(?:BOPP|PP|POLIPROPILENO)\b/.test(norm)) return 0.905;
  if (/\b(?:PET|POLIESTER)\b/.test(norm)) return 1.38;
  if (/\b(?:BOPA|NYLON|POLIAMIDA)\b/.test(norm)) return 1.14;
  return 0.92; // Padrão PEBD / PELBD
}

export function resolveExtrusaoDensityGCm3(
  formulacao?: OpFormulacaoItem[] | null,
  material?: string | null,
  descricaoItem?: string | null
): number {
  const items = (formulacao || []).filter(item => Number(item.percentual) > 0 && item.insumoNome);
  if (items.length > 0) {
    let totalPct = 0;
    let weightedSum = 0;
    for (const item of items) {
      const pct = Number(item.percentual) || 0;
      const d = detectResinDensityGCm3(`${item.insumoNome} ${item.insumoCodigo || ""}`);
      totalPct += pct;
      weightedSum += pct * d;
    }
    if (totalPct > 0) {
      return Math.round((weightedSum / totalPct) * 1000) / 1000;
    }
  }
  return detectResinDensityGCm3(`${material || ""} ${descricaoItem || ""}`);
}

/**
 * Calcula o comprimento (m) de cada bobina final com base no peso informado (kg),
 * largura da bobina final (mm), espessura (µm), densidade da resina e nº de paredes (1 = folha simples, 2 = tubular).
 */
export function calculateExtrusaoCoilLengthM(
  input: ExtrusaoLengthCalcInput
): ExtrusaoLengthCalcResult {
  const ext = input.extrusao;
  const spec = parseExtrusaoDrawingSpec({
    descricaoItem: input.descricaoItem,
    material: input.material,
    observacaoPedido: input.observacaoPedido,
    extrusao: ext,
  });

  const densidadeGCm3 = resolveExtrusaoDensityGCm3(
    ext?.formulacao,
    input.material,
    input.descricaoItem
  );

  const combinedText = normalizeText(
    `${input.descricaoItem || ""} ${ext?.observacoes || input.observacaoPedido || ""}`
  );
  const explicitTubular = /\b(?:TUBULAR|ENFESTO|2\s*PAREDES|PAREDE\s+DUPLA)\b/.test(combinedText);
  const explicitFolha = /\b(?:FOLHA|SIMPLES|ABERT[OA]|1\s*PAREDE)\b/.test(combinedText);

  let paredes: 1 | 2 = 1;
  if (spec.corteExtrusao === "NENHUM" || (explicitTubular && !explicitFolha)) {
    paredes = 2;
  } else if (
    spec.corteExtrusao === "GILETE" ||
    spec.numBobinas >= 2 ||
    explicitFolha ||
    input.categoriaProduto?.startsWith("FILME")
  ) {
    paredes = 1;
  } else if (
    spec.corteExtrusao === "SLIT" &&
    spec.larguraBalaoMm &&
    spec.larguraBobinaFinalMm &&
    spec.larguraBobinaFinalMm < spec.larguraBalaoMm * 0.9
  ) {
    paredes = 1;
  } else if (input.categoriaProduto?.startsWith("SACO")) {
    paredes = 2;
  }

  const pesoKg = spec.pesoBobinaKg;
  const largMm = spec.larguraBobinaFinalMm;
  const espMicras = spec.espessuraMicras;

  if (!pesoKg || !largMm || !espMicras) {
    return { comprimentoM: null, densidadeGCm3, paredes };
  }

  // Peso linear (kg/m) = (largura_m) * (espessura_mm) * densidade(g/cm³) * paredes
  const kgPorMetro = (largMm / 1000) * (espMicras / 1000) * densidadeGCm3 * paredes;
  if (!Number.isFinite(kgPorMetro) || kgPorMetro <= 0) {
    return { comprimentoM: null, densidadeGCm3, paredes };
  }

  return {
    comprimentoM: Math.max(1, Math.round(pesoKg / kgPorMetro)),
    densidadeGCm3,
    paredes,
  };
}

export function buildExtrusaoTechnicalSvg(input: ExtrusaoDrawingInput, uid = "ext-cad"): string {
  const spec = parseExtrusaoDrawingSpec(input);
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");

  const VW = 680;
  const VH = 172;

  const hatchId = `ext-hatch-${safeUid}`;
  const gridId = `ext-grid-${safeUid}`;
  const arrowStartId = `ext-arrow-start-${safeUid}`;
  const arrowEndId = `ext-arrow-end-${safeUid}`;

  // Zona esquerda (x: 4 .. 308): 2 Bobinadeiras horizontais (limite 1.600 mm / 1,60 m) + Balão alinhado abaixo
  const shaftW = 180; // representa 1.600 mm (1,60 m)
  const shaftCx = 134;
  const shaftX = Math.round(shaftCx - shaftW / 2); // 44
  const shaftRight = shaftX + shaftW; // 224
  const pxPerMm = shaftW / EXTRUSORA_MAX_BOBINADEIRA_MM; // 0.1125 px/mm

  const coilFinalMm = spec.larguraBobinaFinalMm ?? spec.larguraBalaoMm ?? 450;
  const singleCoilRawW = coilFinalMm * pxPerMm;

  // Sub-vista Perfil / Tubete (x: 314 .. 426)
  const profCx = 370;
  const profCy = 76;
  const outerR = 32;
  const coreOuterR = spec.diametroTubeteMm && spec.diametroTubeteMm >= 120 ? 15 : 11;
  const coreInnerR = coreOuterR - 3.5;

  const parts: string[] = [];

  // Moldura e grade CAD (x: 4 .. 428)
  parts.push(
    `<rect x="4" y="4" width="424" height="${VH - 8}" rx="3" fill="url(#${gridId})" stroke="#cbd5e1" stroke-width="0.9" />`
  );
  parts.push(
    `<line x1="312" y1="12" x2="312" y2="${VH - 12}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="4 3" />`
  );

  // Cota superior do limite das bobinadeiras (1,60 m / 1.600 mm)
  parts.push(`
    <g stroke="#475569" stroke-width="0.85">
      <line x1="${shaftX}" y1="12" x2="${shaftX}" y2="23" stroke-dasharray="2 1.5" />
      <line x1="${shaftRight}" y1="12" x2="${shaftRight}" y2="23" stroke-dasharray="2 1.5" />
      <line x1="${shaftX + 2}" y1="16" x2="${shaftRight - 2}" y2="16" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
    </g>
    <rect x="${shaftCx - 54}" y="9.5" width="108" height="12" rx="2" fill="#ffffff" />
    <text x="${shaftCx}" y="18.2" text-anchor="middle" font-size="7.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">EIXOS: 1,60 m (1.600 mm)</text>
  `);

  // Helper para desenhar uma bobinadeira horizontal com suas bobinas divididas por linhas tracejadas
  const drawWinderShaft = (
    labelLeft: string,
    shaftCenterY: number,
    coilsCount: number,
    startIndex: number
  ) => {
    const out: string[] = [];
    // Mancais laterais e linha horizontal do eixo (limite 1,60 m)
    out.push(`
      <text x="10" y="${shaftCenterY + 3}" font-size="7" font-weight="800" fill="#334155" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        labelLeft
      )}</text>
      <line x1="${shaftX}" y1="${shaftCenterY - 6}" x2="${shaftX}" y2="${shaftCenterY + 6}" stroke="#0f172a" stroke-width="1.6" />
      <line x1="${shaftRight}" y1="${shaftCenterY - 6}" x2="${shaftRight}" y2="${shaftCenterY + 6}" stroke="#0f172a" stroke-width="1.6" />
      <line x1="${shaftX}" y1="${shaftCenterY}" x2="${shaftRight}" y2="${shaftCenterY}" stroke="#0f172a" stroke-width="1.8" />
    `);

    if (coilsCount <= 0) {
      out.push(`
        <rect x="${shaftCx - 38}" y="${shaftCenterY - 6}" width="76" height="12" rx="2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="0.8" />
        <text x="${shaftCx}" y="${shaftCenterY + 2.5}" text-anchor="middle" font-size="6.8" font-weight="700" fill="#64748b" font-family="Arial, Helvetica, sans-serif">EIXO LIVRE</text>
      `);
      return out.join("");
    }

    const totalRawW = coilsCount * singleCoilRawW;
    const clampedTotalW = Math.min(shaftW - 8, Math.max(32, totalRawW));
    const singleW = clampedTotalW / coilsCount;
    const groupLeft = Math.round(shaftCx - clampedTotalW / 2);
    const coilTop = shaftCenterY - 10;
    const coilH = 20;

    // Retângulo das bobinas no eixo + linhas tracejadas verticais definindo cada bobina fina
    for (let i = 0; i < coilsCount; i++) {
      const cx0 = groupLeft + i * singleW;
      const coilNum = startIndex + i;
      const midX = cx0 + singleW / 2;

      out.push(`
        <rect x="${cx0.toFixed(1)}" y="${coilTop}" width="${singleW.toFixed(1)}" height="${coilH}" fill="#ffffff" stroke="#334155" stroke-width="1" />
        <line x1="${cx0.toFixed(1)}" y1="${coilTop + 3.5}" x2="${(cx0 + singleW).toFixed(1)}" y2="${coilTop + 3.5}" stroke="#e2e8f0" stroke-width="0.8" />
        <line x1="${cx0.toFixed(1)}" y1="${coilTop + coilH - 3.5}" x2="${(cx0 + singleW).toFixed(1)}" y2="${coilTop + coilH - 3.5}" stroke="#e2e8f0" stroke-width="0.8" />
        <text x="${midX.toFixed(1)}" y="${shaftCenterY + 3}" text-anchor="middle" font-size="8.2" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${coilNum} · ${escapeXml(
          spec.larguraBobinaFinalMm ? `${fmtNum(spec.larguraBobinaFinalMm, 0)}` : "—"
        )}</text>
      `);
    }

    // Linhas tracejadas verticais nas bordas e divisões entre bobinas
    for (let i = 0; i <= coilsCount; i++) {
      const lx = groupLeft + i * singleW;
      out.push(
        `<line x1="${lx.toFixed(1)}" y1="${coilTop - 3}" x2="${lx.toFixed(1)}" y2="${coilTop + coilH + 3}" stroke="#0f172a" stroke-width="1.15" stroke-dasharray="3 2" />`
      );
    }

    return out.join("");
  };

  // Bobinadeira 1 (Superior) e Bobinadeira 2 (Inferior)
  parts.push(drawWinderShaft("BOB. 1", 39, spec.topShaftCoils, 1));
  parts.push(drawWinderShaft("BOB. 2", 72, spec.bottomShaftCoils, spec.topShaftCoils + 1));

  // Etiquetas laterais do resumo por eixo (x: 230 .. 308)
  parts.push(`
    <text x="232" y="37" font-size="6.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">SUP. (${spec.topShaftCoils}×)</text>
    <text x="232" y="45" font-size="6.6" font-weight="600" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      spec.bobinaFinalLabel
    )}</text>
    <text x="232" y="70" font-size="6.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${
      spec.bottomShaftCoils > 0 ? `INF. (${spec.bottomShaftCoils}×)` : "INF. (0×)"
    }</text>
    <text x="232" y="78" font-size="6.6" font-weight="600" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      spec.bottomShaftCoils > 0 ? spec.bobinaFinalLabel : "Reserva"
    )}</text>
  `);

  // Seção do Balão / Faixa do Filme subindo para as bobinadeiras (y: 92 .. 138)
  const balaoMm = spec.larguraBalaoMm ?? coilFinalMm * Math.max(1, spec.topShaftCoils);
  const balaoW = Math.round(Math.min(shaftW - 8, Math.max(48, balaoMm * pxPerMm)));
  const balaoX = Math.round(shaftCx - balaoW / 2);
  const balaoRight = balaoX + balaoW;
  const webTop = 92;
  const webBottom = 136;

  parts.push(`
    <rect x="${balaoX}" y="${webTop}" width="${balaoW}" height="${webBottom - webTop}" fill="#f8fafc" stroke="#0f172a" stroke-width="1.35" />
  `);

  // Linhas verticais tracejadas de corte (alinhadas às divisões das bobinas no balão)
  if (spec.corteExtrusao === "SLIT" || spec.corteExtrusao === "GILETE") {
    const cutsCount = Math.max(1, spec.topShaftCoils);
    for (let i = 1; i < cutsCount; i++) {
      const cutX = balaoX + (balaoW / cutsCount) * i;
      parts.push(
        `<line x1="${cutX.toFixed(1)}" y1="${webTop}" x2="${cutX.toFixed(1)}" y2="${webBottom}" stroke="#0f172a" stroke-width="1.1" stroke-dasharray="3.5 2" />`
      );
    }
    // Marcadores de faca / gilete nos lados (refilo / abertura lateral)
    const sideCutY = webBottom - 10;
    parts.push(`
      <polygon points="${balaoX - 5},${sideCutY - 3} ${balaoX + 2},${sideCutY} ${balaoX - 5},${sideCutY + 3}" fill="#0f172a" />
      <polygon points="${balaoRight + 5},${sideCutY - 3} ${balaoRight - 2},${sideCutY} ${balaoRight + 5},${sideCutY + 3}" fill="#0f172a" />
      <line x1="${balaoRight + 5}" y1="${sideCutY}" x2="230" y2="${sideCutY}" stroke="#0f172a" stroke-width="0.85" />
      <text x="232" y="${sideCutY + 2.5}" font-size="6.9" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        spec.corteLabel
      )}</text>
    `);
  } else {
    parts.push(`
      <line x1="${balaoRight}" y1="${webBottom - 10}" x2="230" y2="${webBottom - 10}" stroke="#334155" stroke-width="0.85" />
      <text x="232" y="${webBottom - 7.5}" font-size="6.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">TUBULAR</text>
    `);
  }

  // Sanfona na torre (se detectado SAF / SANFONA)
  if (spec.hasSanfona) {
    const foldInset = Math.max(8, Math.min(14, Math.round(balaoW * 0.12)));
    parts.push(`
      <g stroke="#334155" stroke-width="1" stroke-dasharray="3 2" fill="none">
        <line x1="${balaoX + foldInset}" y1="${webTop}" x2="${balaoX + foldInset}" y2="${webBottom}" />
        <line x1="${balaoRight - foldInset}" y1="${webTop}" x2="${balaoRight - foldInset}" y2="${webBottom}" />
      </g>
    `);
  }

  // Eletrodo Corona dentro da faixa do balão + chamada à direita
  const coronaY = webTop + 15;
  if (spec.tratamento === "EXTERNO" || spec.tratamento === "INTERNO") {
    const isExt = spec.tratamento === "EXTERNO";
    const barW = Math.max(30, Math.min(72, Math.round(balaoW * 0.52)));
    const barX = Math.round(shaftCx - barW / 2);
    const toothCount = 6;
    const step = barW / (toothCount + 1);
    const teeth: string[] = [];
    for (let i = 1; i <= toothCount; i++) {
      const tx = Math.round(barX + i * step);
      teeth.push(
        isExt
          ? `<polygon points="${tx - 2},${coronaY - 2.5} ${tx + 2},${coronaY - 2.5} ${tx},${coronaY + 2}" fill="#0f172a" />`
          : `<polygon points="${tx - 2},${coronaY + 2.5} ${tx + 2},${coronaY + 2.5} ${tx},${coronaY - 2}" fill="none" stroke="#334155" stroke-width="0.9" />`
      );
    }

    parts.push(`
      <rect x="${barX}" y="${isExt ? coronaY - 5.5 : coronaY + 2.5}" width="${barW}" height="2.8" fill="${
        isExt ? "#0f172a" : "#ffffff"
      }" stroke="#0f172a" stroke-width="0.8" />
      ${teeth.join("")}
      <line x1="${barX + barW}" y1="${coronaY}" x2="230" y2="${coronaY}" stroke="#0f172a" stroke-width="0.85" ${
        isExt ? "" : 'stroke-dasharray="3 2"'
      } />
      <circle cx="${barX + barW}" cy="${coronaY}" r="1.5" fill="#0f172a" />
      <text x="232" y="${coronaY + 2.5}" font-size="6.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        spec.coronaLabel
      )}</text>
    `);
  } else {
    parts.push(`
      <line x1="${balaoRight}" y1="${coronaY}" x2="230" y2="${coronaY}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="2 2" />
      <text x="232" y="${coronaY + 2.5}" font-size="6.8" font-weight="700" fill="#475569" font-family="Arial, Helvetica, sans-serif">SEM CORONA</text>
    `);
  }

  // Cota do Balão abaixo do filme
  const balaoDimY = webBottom + 11;
  parts.push(`
    <g stroke="#334155" stroke-width="0.85">
      <line x1="${balaoX}" y1="${webBottom + 2}" x2="${balaoX}" y2="${balaoDimY + 3}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${balaoRight}" y1="${webBottom + 2}" x2="${balaoRight}" y2="${balaoDimY + 3}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${balaoX + 2}" y1="${balaoDimY}" x2="${balaoRight - 2}" y2="${balaoDimY}" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
    </g>
    <rect x="${shaftCx - 38}" y="${balaoDimY - 6}" width="76" height="12" rx="2" fill="#ffffff" />
    <text x="${shaftCx}" y="${balaoDimY + 2.8}" text-anchor="middle" font-size="7.8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      `BALÃO: ${spec.balaoLabel}`
    )}</text>
  `);

  const footerNote = spec.exceedsShaftLimit
    ? "⚠ SOMA DAS BOBINAS EXCEDE LIMITE DE 1,60 m"
    : spec.hasSanfona
    ? `${spec.distribuicaoLabel.toUpperCase()} · ${spec.sanfonaLabel}`
    : `${spec.distribuicaoLabel.toUpperCase()} · MEDIDAS EM MM`;

  parts.push(
    `<text x="${shaftCx}" y="162" text-anchor="middle" font-size="7.2" font-weight="800" fill="${
      spec.exceedsShaftLimit ? "#0f172a" : "#475569"
    }" font-family="Arial, Helvetica, sans-serif">${escapeXml(footerNote)}</text>`
  );

  // Sub-vista 2: Corte Transversal da Bobina & Tubete (x: 312 .. 424)
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <text x="${profCx}" y="20" text-anchor="middle" font-size="7.4" font-weight="800" letter-spacing="0.05em" fill="#334155">PERFIL / TUBETE</text>
      <circle cx="${profCx}" cy="${profCy}" r="${outerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1.45" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 6}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 12}" fill="none" stroke="#cbd5e1" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${outerR - 18}" fill="none" stroke="#e2e8f0" stroke-width="0.7" />
      <circle cx="${profCx}" cy="${profCy}" r="${coreOuterR}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1.2" />
      <circle cx="${profCx}" cy="${profCy}" r="${coreInnerR}" fill="#ffffff" stroke="#0f172a" stroke-width="1" />
      <line x1="${profCx - outerR - 6}" y1="${profCy}" x2="${profCx + outerR + 6}" y2="${profCy}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />
      <line x1="${profCx}" y1="${profCy - outerR - 6}" x2="${profCx}" y2="${profCy + outerR + 6}" stroke="#94a3b8" stroke-width="0.65" stroke-dasharray="4 2 1 2" />

      <text x="${profCx}" y="127" text-anchor="middle" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        `TUBETE ${spec.tubeteLabel}`
      )}</text>
      <text x="${profCx}" y="141" text-anchor="middle" font-size="7.6" font-weight="700" fill="#334155">${escapeXml(
        spec.bobinaTargetLabel
      )}</text>
      <text x="${profCx}" y="155" text-anchor="middle" font-size="7" font-weight="600" fill="#64748b">${escapeXml(
        spec.velocidadePlanejadaKgH ? `META: ${fmtNum(spec.velocidadePlanejadaKgH, 0)} kg/h` : "CORTE TRANSVERSAL"
      )}</text>
    </g>
  `);

  // Selo Técnico e Carimbo CAD à direita (x: 438 .. 676)
  const cardX = 438;
  const cardW = 238;
  const corteResumo = spec.hasSanfona ? `${spec.corteLabel} · ${spec.sanfonaLabel}` : `${spec.coronaLabel.split(" ")[0]} · ${spec.corteLabel}`;
  const corteResumoTrimmed = corteResumo.length > 26 ? `${corteResumo.slice(0, 24)}…` : corteResumo;

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <!-- Selo de Espessura em destaque -->
      <rect x="${cardX}" y="4" width="${cardW}" height="46" rx="3" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" />
      <rect x="${cardX}" y="4" width="${cardW}" height="15" rx="2" fill="#0f172a" />
      <text x="${cardX + 8}" y="14.5" font-size="8" font-weight="800" letter-spacing="0.06em" fill="#ffffff">SELO TÉCNICO · ESPESSURA</text>
      <text x="${cardX + 8}" y="39" font-size="14" font-weight="800" fill="#0f172a">${escapeXml(
        spec.espessuraLabel
      )}</text>
      <text x="${cardX + cardW - 8}" y="38.5" text-anchor="end" font-size="10" font-weight="700" fill="#475569">${escapeXml(
        spec.espessuraSubLabel
      )}</text>

      <!-- Quadro de Parâmetros Geométricos da Extrusão -->
      <rect x="${cardX}" y="56" width="${cardW}" height="112" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />
      <line x1="${cardX}" y1="74" x2="${cardX + cardW}" y2="74" stroke="#cbd5e1" stroke-width="0.9" />
      <text x="${cardX + 8}" y="68" font-size="7.6" font-weight="800" letter-spacing="0.04em" fill="#334155">${escapeXml(
        input.extrusao?.maquinaExtrusao === "EF1"
          ? "CAD EXTRUSÃO · EF1 COEX 3 CAM. ABC"
          : input.extrusao?.maquinaExtrusao === "EF3"
          ? "CAD EXTRUSÃO · EF3 COEX 2 CAM. AB"
          : input.extrusao?.maquinaExtrusao === "EF2"
          ? "CAD EXTRUSÃO · EF2 MONOCAMADA"
          : "ESPECIFICAÇÃO CAD · 2 BOBINADEIRAS"
      )}</text>

      <text x="${cardX + 8}" y="89" font-size="7.4" font-weight="700" fill="#64748b">BALÃO / BOB. FINAL:</text>
      <text x="${cardX + cardW - 8}" y="89" text-anchor="end" font-size="8.2" font-weight="800" fill="#0f172a">${escapeXml(
        `${spec.balaoLabel} / ${spec.bobinaFinalLabel}`
      )}</text>
      <line x1="${cardX + 8}" y1="95" x2="${cardX + cardW - 8}" y2="95" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="108" font-size="7.4" font-weight="700" fill="#64748b">DISTRIBUIÇÃO:</text>
      <text x="${cardX + cardW - 8}" y="108" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        spec.distribuicaoLabel
      )}</text>
      <line x1="${cardX + 8}" y1="114" x2="${cardX + cardW - 8}" y2="114" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="127" font-size="7.4" font-weight="700" fill="#64748b">BOBINA / TUBETE:</text>
      <text x="${cardX + cardW - 8}" y="127" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        `${spec.bobinaTargetLabel} · ${spec.tubeteLabel}`
      )}</text>
      <line x1="${cardX + 8}" y1="133" x2="${cardX + cardW - 8}" y2="133" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="146" font-size="7.4" font-weight="700" fill="#64748b">TRAT. / CORTE:</text>
      <text x="${cardX + cardW - 8}" y="146" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        corteResumoTrimmed
      )}</text>
      <line x1="${cardX + 8}" y1="152" x2="${cardX + cardW - 8}" y2="152" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="163" font-size="6.8" font-weight="600" fill="#64748b">LIMITE POR EIXO: 1,60 m (1.600 mm) · COTAS EM MM</text>
    </g>
  `);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Desenho técnico CAD das duas bobinadeiras da extrusão">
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
