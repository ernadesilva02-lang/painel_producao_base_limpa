import { OpFichaExtrusao, OpFichaImpressao, OpTratamentoTipo, ProductCategory } from "../types/forpack";

export interface ImpressaoDrawingInput {
  descricaoItem?: string | null;
  material?: string | null;
  observacaoPedido?: string | null;
  categoriaProduto?: ProductCategory;
  impressao?: OpFichaImpressao | null;
  extrusao?: OpFichaExtrusao | null;
}

export interface ParsedImpressaoSpec {
  numCores: number | null;
  codigoCliche: string;
  passoMm: number | null;
  larguraImpressaoMm: number | null;
  larguraFilmeMm: number | null;
  sentidoBobinamento: string;
  tratamento: OpTratamentoTipo;
  coresTintas: string;
  tintasLista: string[];
  velocidadePlanejadaKgH: number | null;
  diametroTubeteMm: number | null;
  hasFotocelula: boolean;
  coresLabel: string;
  passoLabel: string;
  larguraLabel: string;
  larguraFilmeLabel: string;
  tratamentoLabel: string;
  tratamentoShortLabel: string;
  sentidoShortLabel: string;
  clicheLabel: string;
  tintasResumo: string;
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

export function parseImpressaoDrawingSpec(input: ImpressaoDrawingInput): ParsedImpressaoSpec {
  const imp = input.impressao;
  const ext = input.extrusao;

  const descNorm = normalizeText(input.descricaoItem);
  const obsNorm = normalizeText(imp?.observacoes || input.observacaoPedido);
  const combined = `${descNorm} ${obsNorm}`.trim();

  // Fallback largura e passo a partir da descrição se não informados na ficha
  let fallbackWidthMm: number | null = null;
  const dimMatch = descNorm.match(/(\d+(?:[.,]\d+)?)\s*[X*]\s*(\d+(?:[.,]\d+)?)/);
  if (dimMatch) {
    const rawL = parseFloat(dimMatch[1].replace(",", "."));
    if (!Number.isNaN(rawL) && rawL > 0) {
      fallbackWidthMm = rawL < 200 ? Math.round(rawL * 10) : Math.round(rawL);
    }
  }

  let fallbackPassoMm: number | null = null;
  const passoMatch = combined.match(/\bPASSO\s*[:=-]?\s*(\d+(?:[.,]\d+)?)\s*(MM|CM)?\b/);
  if (passoMatch) {
    const val = parseFloat(passoMatch[1].replace(",", "."));
    if (!Number.isNaN(val) && val > 0) {
      fallbackPassoMm = passoMatch[2] === "CM" ? Math.round(val * 10) : Math.round(val);
    }
  }

  const larguraFilmeMm =
    parsePositive(ext?.larguraBobinaFinalMm) ||
    parsePositive(imp?.larguraImpressaoMm) ||
    fallbackWidthMm;

  const larguraImpressaoMm =
    parsePositive(imp?.larguraImpressaoMm) ||
    parsePositive(ext?.larguraBobinaFinalMm) ||
    fallbackWidthMm;

  const passoMm = parsePositive(imp?.passoMm) || fallbackPassoMm;

  const coresTintas = (imp?.coresTintas || "").trim();
  const tintasLista = coresTintas
    ? coresTintas
        .split(/[,;/+|]+/)
        .map(s => s.trim())
        .filter(Boolean)
    : [];

  const numCores =
    parsePositive(imp?.numCores) ||
    (tintasLista.length > 0 ? tintasLista.length : null);

  const codigoCliche = (imp?.codigoCliche || "").trim();
  const sentidoBobinamento =
    (imp?.sentidoBobinamento || "").trim() || "Desbobina p/ fora";

  const tratamento: OpTratamentoTipo =
    imp?.tratamento || ext?.tratamento || "SEM_TRATAMENTO";

  const velocidadePlanejadaKgH = parsePositive(imp?.velocidadePlanejadaKgH);
  const diametroTubeteMm = parsePositive(ext?.diametroTubeteMm) || 76;

  // Fotocélula é padrão em filmes impressos / embalagens impressas (a menos que explicitamente sem fotocélula)
  const hasFotocelula = !/\bSEM\s+FOTOCELULA\b/.test(combined);

  const coresLabel =
    numCores !== null
      ? `${fmtNum(numCores, 0)} ${numCores === 1 ? "COR" : "CORES"}`
      : "CORES N/I";
  const passoLabel = passoMm !== null ? `${fmtNum(passoMm, 0)} mm` : "N/I";
  const larguraLabel =
    larguraImpressaoMm !== null ? `${fmtNum(larguraImpressaoMm, 0)} mm` : "N/I";
  const larguraFilmeLabel =
    larguraFilmeMm !== null ? `${fmtNum(larguraFilmeMm, 0)} mm` : "N/I";

  let tratamentoLabel = "Sem tratamento";
  let tratamentoShortLabel = "S/ TRAT.";
  if (tratamento === "EXTERNO") {
    tratamentoLabel = "Tratamento externo";
    tratamentoShortLabel = "CORONA EXT.";
  } else if (tratamento === "INTERNO") {
    tratamentoLabel = "Tratamento interno";
    tratamentoShortLabel = "CORONA INT.";
  }

  const sentidoShortLabel =
    sentidoBobinamento.length > 18
      ? `${sentidoBobinamento.slice(0, 16)}…`
      : sentidoBobinamento;

  const clicheLabel = codigoCliche || "Não informado";
  const tintasResumo = coresTintas
    ? coresTintas.length > 26
      ? `${coresTintas.slice(0, 24)}…`
      : coresTintas
    : "Não informadas";

  return {
    numCores,
    codigoCliche,
    passoMm,
    larguraImpressaoMm,
    larguraFilmeMm,
    sentidoBobinamento,
    tratamento,
    coresTintas,
    tintasLista,
    velocidadePlanejadaKgH,
    diametroTubeteMm,
    hasFotocelula,
    coresLabel,
    passoLabel,
    larguraLabel,
    larguraFilmeLabel,
    tratamentoLabel,
    tratamentoShortLabel,
    sentidoShortLabel,
    clicheLabel,
    tintasResumo,
  };
}

export function buildImpressaoTechnicalSvg(
  input: ImpressaoDrawingInput,
  uid = "imp-cad"
): string {
  const spec = parseImpressaoDrawingSpec(input);
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");
  const hatchId = `imp-hatch-${safeUid}`;
  const gridId = `imp-grid-${safeUid}`;
  const arrowStartId = `imp-arrow-s-${safeUid}`;
  const arrowEndId = `imp-arrow-e-${safeUid}`;

  const VW = 680;
  const VH = 172;

  // Sub-vista 1: Plano da Bobina / Repetição do Clichê & Fotocélula (x: 4 .. 296)
  const webCx = 156;
  const webW = 148;
  const webX = Math.round(webCx - webW / 2); // 82
  const webTop = 28;
  const webH = 114;
  const webBot = webTop + webH;

  // Área útil da impressão dentro da largura do filme
  const hasNarrowPrint =
    spec.larguraFilmeMm &&
    spec.larguraImpressaoMm &&
    spec.larguraImpressaoMm < spec.larguraFilmeMm - 6;
  const printInset = hasNarrowPrint ? 10 : 4;
  const printW = webW - printInset * 2;
  const printX = webX + printInset;

  // 2 repetições visuais do passo dentro do plano da bobina
  const repeatCount = 2;
  const repeatH = webH / repeatCount;

  // Sub-vista 2: Perfil da Bobina / Sentido de Bobinamento (x: 300 .. 426)
  const profCx = 364;
  const profCy = 70;
  const outerR = 36;
  const coreOuterR = spec.diametroTubeteMm && spec.diametroTubeteMm >= 140 ? 17 : 12.5;
  const coreInnerR = Math.max(5.5, coreOuterR - 4);

  const parts: string[] = [];

  // Moldura + Grade CAD sutil (x: 4 .. 428)
  parts.push(`
    <rect x="4" y="4" width="424" height="${VH - 8}" rx="3" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.9" />
    <rect x="6" y="6" width="420" height="${VH - 12}" fill="url(#${gridId})" />
    <line x1="298" y1="12" x2="298" y2="${VH - 12}" stroke="#e2e8f0" stroke-width="0.9" stroke-dasharray="4 3" />
  `);

  // Cota superior da Largura do Filme / Impressão
  const topDimText = hasNarrowPrint
    ? `FILME: ${spec.larguraFilmeLabel} · IMP.: ${spec.larguraLabel}`
    : `LARGURA IMP.: ${spec.larguraLabel}`;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${webX}" y1="12" x2="${webX}" y2="${webTop - 2}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${webX + webW}" y1="12" x2="${webX + webW}" y2="${webTop - 2}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${webX + 2}" y1="16" x2="${webX + webW - 2}" y2="16" stroke="#334155" stroke-width="0.85" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
      <rect x="${webCx - 58}" y="9.5" width="116" height="11" rx="2" fill="#ffffff" />
      <text x="${webCx}" y="17.5" text-anchor="middle" font-size="7.2" font-weight="800" fill="#0f172a">${escapeXml(
        topDimText
      )}</text>
    </g>
  `);

  // Cota vertical à esquerda mostrando 1 PASSO (repetição do cilindro)
  const passoDimX = webX - 18;
  const r0Top = webTop;
  const r0Bot = webTop + repeatH;
  const r0MidY = (r0Top + r0Bot) / 2;

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${passoDimX - 4}" y1="${r0Top}" x2="${webX - 2}" y2="${r0Top}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${passoDimX - 4}" y1="${r0Bot}" x2="${webX - 2}" y2="${r0Bot}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 1.5" />
      <line x1="${passoDimX}" y1="${r0Top + 2}" x2="${passoDimX}" y2="${r0Bot - 2}" stroke="#334155" stroke-width="0.85" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
      <rect x="8" y="${r0MidY - 12}" width="52" height="22" rx="2" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6" />
      <text x="34" y="${r0MidY - 2}" text-anchor="middle" font-size="6.4" font-weight="700" fill="#475569">PASSO</text>
      <text x="34" y="${r0MidY + 6.5}" text-anchor="middle" font-size="7.6" font-weight="800" fill="#0f172a">${escapeXml(
        spec.passoLabel
      )}</text>
    </g>
  `);

  // Corpo da bobina / faixa do filme
  parts.push(`
    <rect x="${webX}" y="${webTop}" width="${webW}" height="${webH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.45" />
    <line x1="${webCx}" y1="${webTop}" x2="${webCx}" y2="${webBot}" stroke="#e2e8f0" stroke-width="0.75" stroke-dasharray="5 3 1.5 3" />
  `);

  // Desenha os 2 passos (repetições de clichê) + fotocélula + direção do filme
  for (let i = 0; i < repeatCount; i++) {
    const ry = webTop + i * repeatH;
    const midY = ry + repeatH / 2;

    if (i > 0) {
      parts.push(
        `<line x1="${webX}" y1="${ry}" x2="${webX + webW}" y2="${ry}" stroke="#0f172a" stroke-width="1" stroke-dasharray="4 2" />`
      );
    }

    // Quadro da arte / clichê dentro do passo
    const artPadY = 7;
    const artX = printX + 6;
    const artW = printW - 18;
    const artY = ry + artPadY;
    const artH = repeatH - artPadY * 2;

    parts.push(`
      <rect x="${artX}" y="${artY}" width="${artW}" height="${artH}" rx="2" fill="url(#${hatchId})" stroke="#334155" stroke-width="1" />
      <rect x="${artX + 10}" y="${midY - 8.5}" width="${artW - 20}" height="17" rx="2" fill="#ffffff" stroke="#cbd5e1" stroke-width="0.7" />
      <text x="${artX + artW / 2}" y="${midY - 0.5}" text-anchor="middle" font-size="7.2" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        spec.codigoCliche ? `CLICHÊ ${spec.codigoCliche.slice(0, 16)}` : `CLICHÊ · ${spec.coresLabel}`
      )}</text>
      <text x="${artX + artW / 2}" y="${midY + 7}" text-anchor="middle" font-size="6.1" font-weight="700" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        `PASSO ${i + 1} · ${spec.passoLabel}`
      )}</text>
    `);

    // Marca de Fotocélula na borda direita de cada passo
    if (spec.hasFotocelula) {
      const markW = 6;
      const markH = 10;
      const markX = webX + webW - markW - 3;
      const markY = ry + 6;
      parts.push(
        `<rect x="${markX}" y="${markY}" width="${markW}" height="${markH}" fill="#0f172a" />`
      );
      if (i === 0) {
        parts.push(`
          <line x1="${markX + markW}" y1="${markY + markH / 2}" x2="${webX + webW + 12}" y2="${markY + markH / 2}" stroke="#0f172a" stroke-width="0.85" />
          <circle cx="${markX + markW}" cy="${markY + markH / 2}" r="1.4" fill="#0f172a" />
          <text x="${webX + webW + 15}" y="${markY + markH / 2 + 2.5}" font-size="6.6" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">FOTOCÉLULA</text>
        `);
      }
    }
  }

  // Callouts laterais de Sentido da Impressão e Tratamento Corona
  const arrowZoneX = webX + webW + 15;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <line x1="${arrowZoneX + 12}" y1="${webTop + 34}" x2="${arrowZoneX + 12}" y2="${webTop + 62}" stroke="#0f172a" stroke-width="1.2" marker-end="url(#${arrowEndId})" />
      <text x="${arrowZoneX}" y="${webTop + 74}" font-size="6.4" font-weight="800" fill="#334155">SENTIDO</text>
      <text x="${arrowZoneX}" y="${webTop + 82}" font-size="6.4" font-weight="700" fill="#475569">IMPRESSÃO</text>

      <line x1="${webX + webW}" y1="${webBot - 14}" x2="${arrowZoneX - 2}" y2="${webBot - 14}" stroke="#475569" stroke-width="0.8" stroke-dasharray="2.5 1.5" />
      <text x="${arrowZoneX}" y="${webBot - 11.5}" font-size="6.6" font-weight="800" fill="#0f172a">${escapeXml(
        spec.tratamentoShortLabel
      )}</text>
    </g>
  `);

  // Rodapé do plano de impressão (Qtd cores / clichê)
  const footerLeft = `${spec.coresLabel} · ${spec.tratamentoShortLabel}${
    spec.codigoCliche ? ` · REF: ${spec.codigoCliche.slice(0, 14)}` : ""
  }`;
  parts.push(`
    <text x="${webCx}" y="158" text-anchor="middle" font-size="7" font-weight="800" fill="#475569" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      footerLeft
    )}</text>
  `);

  // Sub-vista 2: Perfil Lateral / Sentido de Bobinamento & Tubete (x: 300 .. 426)
  const exitY = profCy - outerR;
  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <text x="${profCx}" y="17" text-anchor="middle" font-size="7.1" font-weight="800" letter-spacing="0.05em" fill="#334155">PERFIL / BOBINAMENTO</text>

      <!-- Bobina e camadas concêntricas -->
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

      <!-- Faixa de filme saindo da bobina + seta de sentido -->
      <line x1="${profCx}" y1="${exitY}" x2="${profCx + outerR + 12}" y2="${exitY}" stroke="#0f172a" stroke-width="1.4" marker-end="url(#${arrowEndId})" />
      <path d="M ${profCx - 16} ${profCy - outerR - 5} A ${outerR + 5} ${outerR + 5} 0 0 1 ${profCx + 15} ${profCy - outerR - 3}" fill="none" stroke="#334155" stroke-width="1.05" marker-end="url(#${arrowEndId})" />

      <text x="${profCx}" y="125" text-anchor="middle" font-size="7.4" font-weight="800" fill="#0f172a">${escapeXml(
        `SENTIDO: ${spec.sentidoShortLabel.toUpperCase()}`
      )}</text>
      <text x="${profCx}" y="139" text-anchor="middle" font-size="7.3" font-weight="700" fill="#334155">${escapeXml(
        `TUBETE Ø ${fmtNum(spec.diametroTubeteMm || 76, 0)} mm`
      )}</text>
      <text x="${profCx}" y="153" text-anchor="middle" font-size="6.9" font-weight="700" fill="#475569">${escapeXml(
        spec.velocidadePlanejadaKgH ? `META: ${fmtNum(spec.velocidadePlanejadaKgH, 0)} kg/h` : "FLEXOGRAFIA"
      )}</text>
    </g>
  `);

  // Selo Técnico e Carimbo CAD à direita (x: 438 .. 676)
  const cardX = 438;
  const cardW = 238;
  const clicheTrim = spec.clicheLabel.length > 26 ? `${spec.clicheLabel.slice(0, 24)}…` : spec.clicheLabel;
  const sentidoTrat = `${spec.tratamentoShortLabel} · ${spec.sentidoShortLabel}`;
  const sentidoTratTrim = sentidoTrat.length > 26 ? `${sentidoTrat.slice(0, 24)}…` : sentidoTrat;

  parts.push(`
    <g font-family="Arial, Helvetica, sans-serif">
      <!-- Selo de Cores & Passo -->
      <rect x="${cardX}" y="4" width="${cardW}" height="46" rx="3" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" />
      <rect x="${cardX}" y="4" width="${cardW}" height="15" rx="2" fill="#0f172a" />
      <text x="${cardX + 8}" y="14.5" font-size="8" font-weight="800" letter-spacing="0.06em" fill="#ffffff">SELO TÉCNICO · IMPRESSÃO FLEXO</text>
      <text x="${cardX + 8}" y="39" font-size="14" font-weight="800" fill="#0f172a">${escapeXml(
        spec.coresLabel
      )}</text>
      <text x="${cardX + cardW - 8}" y="38.5" text-anchor="end" font-size="10" font-weight="700" fill="#475569">${escapeXml(
        `PASSO ${spec.passoLabel}`
      )}</text>

      <!-- Quadro de Especificação CAD da Impressão -->
      <rect x="${cardX}" y="56" width="${cardW}" height="112" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />
      <line x1="${cardX}" y1="74" x2="${cardX + cardW}" y2="74" stroke="#cbd5e1" stroke-width="0.9" />
      <text x="${cardX + 8}" y="68" font-size="7.6" font-weight="800" letter-spacing="0.04em" fill="#334155">CAD IMPRESSÃO · CLICHÊ &amp; TINTAS</text>

      <text x="${cardX + 8}" y="89" font-size="7.4" font-weight="700" fill="#64748b">CLICHÊ / REF.:</text>
      <text x="${cardX + cardW - 8}" y="89" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        clicheTrim
      )}</text>
      <line x1="${cardX + 8}" y1="95" x2="${cardX + cardW - 8}" y2="95" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="108" font-size="7.4" font-weight="700" fill="#64748b">LARGURA / PASSO:</text>
      <text x="${cardX + cardW - 8}" y="108" text-anchor="end" font-size="8.1" font-weight="800" fill="#0f172a">${escapeXml(
        `${spec.larguraLabel} · ${spec.passoLabel}`
      )}</text>
      <line x1="${cardX + 8}" y1="114" x2="${cardX + cardW - 8}" y2="114" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="127" font-size="7.4" font-weight="700" fill="#64748b">TRAT. / SENTIDO:</text>
      <text x="${cardX + cardW - 8}" y="127" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a">${escapeXml(
        sentidoTratTrim
      )}</text>
      <line x1="${cardX + 8}" y1="133" x2="${cardX + cardW - 8}" y2="133" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="146" font-size="7.4" font-weight="700" fill="#64748b">TINTAS:</text>
      <text x="${cardX + cardW - 8}" y="146" text-anchor="end" font-size="7.9" font-weight="800" fill="#0f172a">${escapeXml(
        spec.tintasResumo
      )}</text>
      <line x1="${cardX + 8}" y1="152" x2="${cardX + cardW - 8}" y2="152" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="163" font-size="6.8" font-weight="600" fill="#64748b">DESENHO ESQUEMÁTICO PROPORCIONAL · COTAS EM MM</text>
    </g>
  `);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Desenho técnico CAD do plano de impressão flexográfica">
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
