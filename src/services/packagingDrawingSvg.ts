export interface PackagingDrawingInput {
  descricaoItem?: string | null;
  medidasSaco?: string | null;
  tipoSolda?: string | null;
  picoteOuFuro?: string | null;
  observacoes?: string | null;
  espessuraFallbackMicras?: number | null;
}

export type PicoteFuroMode = "NONE" | "FENDA_VAZADA" | "PICOTE" | "FURO" | "PICOTE_E_FURO";

export interface ParsedPackagingSpec {
  larguraCm: number | null;
  comprimentoCm: number | null;
  larguraLabel: string;
  comprimentoLabel: string;
  espessuraLabel: string;
  espessuraSubLabel: string;
  medidasRaw: string;
  hasSoldaFundo: boolean;
  hasSoldaLateral: boolean;
  soldaLabel: string;
  hasSanfona: boolean;
  sanfonaTipo: "LATERAL" | "FUNDO";
  sanfonaCm: number | null;
  sanfonaLabel: string;
  hasValvula: boolean;
  valvulaMedidaLabel: string | null;
  valvulaLabel: string;
  hasFendaVazada: boolean;
  picoteFuroMode: PicoteFuroMode;
  picoteFuroLabel: string;
  holeCount: number;
  hasDimensions: boolean;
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

function parseLocaleFloat(raw: string): number | null {
  const normalized = raw.replace(/\s+/g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatPtBrNumber(value: number, maxFractionDigits = 2): string {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: maxFractionDigits });
}

function extractDimensionsTriplet(source: string): {
  larguraCm: number | null;
  comprimentoCm: number | null;
  espessuraVal: number | null;
} {
  if (!source) return { larguraCm: null, comprimentoCm: null, espessuraVal: null };
  // Suporta formatos como: 68X95X0,06 | 40 x 60 cm | 50x80x0.08 | 68 X 95
  const tripletMatch = source.match(
    /(\d+(?:[.,]\d+)?)\s*(?:CM|MM)?\s*[X×*]\s*(\d+(?:[.,]\d+)?)\s*(?:CM|MM)?(?:\s*[X×*]\s*(\d+(?:[.,]\d+)?))?/i
  );
  if (!tripletMatch) {
    return { larguraCm: null, comprimentoCm: null, espessuraVal: null };
  }
  return {
    larguraCm: parseLocaleFloat(tripletMatch[1]),
    comprimentoCm: parseLocaleFloat(tripletMatch[2]),
    espessuraVal: tripletMatch[3] ? parseLocaleFloat(tripletMatch[3]) : null,
  };
}

export function parsePackagingDrawingSpec(input: PackagingDrawingInput): ParsedPackagingSpec {
  const descRaw = String(input.descricaoItem ?? "").trim();
  const medidasRawInput = String(input.medidasSaco ?? "").trim();
  const soldaRaw = String(input.tipoSolda ?? "").trim();
  const picoteRaw = String(input.picoteOuFuro ?? "").trim();
  const obsRaw = String(input.observacoes ?? "").trim();

  const descNorm = normalizeText(descRaw);
  const soldaNorm = normalizeText(soldaRaw);
  const picoteNorm = normalizeText(picoteRaw);
  const obsNorm = normalizeText(obsRaw);
  const combinedDescObs = `${descNorm} ${obsNorm}`.trim();
  const combinedAll = `${combinedDescObs} ${picoteNorm}`.trim();

  // 1. Medidas principais (prioriza Medidas do Saco; completa o que faltar via Descrição)
  const fromMedidas = extractDimensionsTriplet(medidasRawInput);
  const fromDesc = extractDimensionsTriplet(descRaw);

  const larguraCm = fromMedidas.larguraCm ?? fromDesc.larguraCm;
  const comprimentoCm = fromMedidas.comprimentoCm ?? fromDesc.comprimentoCm;
  const espessuraRawNum = fromMedidas.espessuraVal ?? fromDesc.espessuraVal;

  const larguraLabel = larguraCm !== null ? `${formatPtBrNumber(larguraCm, 2)} cm` : "LARG. N/I";
  const comprimentoLabel = comprimentoCm !== null ? `${formatPtBrNumber(comprimentoCm, 2)} cm` : "COMPR. N/I";

  let espessuraLabel = "Não informada";
  let espessuraSubLabel = "Conferir OP";
  if (espessuraRawNum !== null) {
    if (espessuraRawNum < 1) {
      const micras = Math.round(espessuraRawNum * 1000);
      espessuraLabel = `${formatPtBrNumber(espessuraRawNum, 3)} mm`;
      espessuraSubLabel = `${micras} µm`;
    } else {
      const mm = espessuraRawNum / 1000;
      espessuraLabel = `${formatPtBrNumber(espessuraRawNum, 1)} µm`;
      espessuraSubLabel = `${formatPtBrNumber(mm, 3)} mm`;
    }
  } else if (input.espessuraFallbackMicras && input.espessuraFallbackMicras > 0) {
    const micras = Number(input.espessuraFallbackMicras);
    espessuraLabel = `${formatPtBrNumber(micras / 1000, 3)} mm`;
    espessuraSubLabel = `${formatPtBrNumber(micras, 1)} µm`;
  }

  // 2. Tipo de Solda
  const hasSoldaFundo = soldaNorm.includes("FUNDO");
  const hasSoldaLateral = soldaNorm.includes("LATERAL");
  let soldaLabel = "NÃO INFORMADA";
  if (hasSoldaFundo && hasSoldaLateral) {
    soldaLabel = "SOLDA FUNDO + LATERAL";
  } else if (hasSoldaFundo) {
    soldaLabel = "SOLDA FUNDO";
  } else if (hasSoldaLateral) {
    soldaLabel = "SOLDA LATERAL";
  } else if (soldaRaw) {
    soldaLabel = soldaRaw.toUpperCase();
  }

  // 3. Sanfona (SAF) — por padrão na embalagem flexível é Lateral (linhas verticais); só vai para o fundo se explícito ("SANFONA FUNDO/BASE")
  const safDimMatch = combinedDescObs.match(
    /\b(?:SAF|SANFONA)\b(?:\s+(?:LATERAL|LATERAIS|DE|DO|NO|FUNDO|BASE|INFERIOR))*\s*[:=-]?\s*(\d+(?:[.,]\d+)?)\s*(CM|MM)?\b/
  );
  const hasSanfona = Boolean(safDimMatch) || /\b(?:SAF|SANFONA)\b/.test(combinedDescObs);
  const sanfonaIsFundo = /\b(?:SAF|SANFONA)\s*(?:DE\s+|DO\s+|NO\s+)?(?:FUNDO|BASE|INFERIOR)\b/.test(
    combinedDescObs
  );
  const sanfonaTipo: "LATERAL" | "FUNDO" = sanfonaIsFundo ? "FUNDO" : "LATERAL";
  const sanfonaCm = safDimMatch ? parseLocaleFloat(safDimMatch[1]) : null;
  const sanfonaUnit = safDimMatch?.[2] || "CM";
  const sanfonaMedidaStr = sanfonaCm !== null ? `${formatPtBrNumber(sanfonaCm, 2)} ${sanfonaUnit}` : null;
  const sanfonaLabel = hasSanfona
    ? sanfonaMedidaStr
      ? `SANFONA ${sanfonaTipo}: ${sanfonaMedidaStr}`
      : `SANFONA ${sanfonaTipo} (SAF)`
    : "SEM SANFONA";

  // 4. Modelo Valvulado
  const hasValvula = /\b(?:VALVULADO|VALVULADA|VALVULA)\b/.test(combinedDescObs);
  const valvulaDimMatch = combinedDescObs.match(
    /\bVALVUL(?:A|ADO|ADA)\s*(?:DE\s*)?[:=-]?\s*(\d+(?:[.,]\d+)?)\s*(CM|MM)?\b/
  );
  const valvulaMedidaLabel = valvulaDimMatch
    ? `${formatPtBrNumber(parseLocaleFloat(valvulaDimMatch[1]) || 0, 2)} ${valvulaDimMatch[2] || "CM"}`
    : null;
  const valvulaLabel = hasValvula
    ? valvulaMedidaLabel
      ? `VÁLVULA (${valvulaMedidaLabel})`
      : "VÁLVULA"
    : "";

  // 5. Fenda Vazada / Saco para Gelo OU Picote / Furo padrão
  const hasFendaVazada = /\b(?:GELO|FENDA|VAZAD[OA])\b/.test(combinedAll);

  let picoteFuroMode: PicoteFuroMode = "NONE";
  let picoteFuroLabel = "CORPO LIMPO";
  let holeCount = 1;

  if (hasFendaVazada) {
    picoteFuroMode = "FENDA_VAZADA";
    picoteFuroLabel = "FENDA VAZADA";
  } else {
    const isExplicitNegative =
      !picoteNorm ||
      /^(?:NAO|N|SEM|NENHUM|NENHUMA|N\/A|NA|-|—|LIMPO)$/.test(picoteNorm) ||
      (/\b(?:NAO|SEM)\b/.test(picoteNorm) && !/\bSIM\b/.test(picoteNorm));

    if (!isExplicitNegative) {
      const mentionsPicote = picoteNorm.includes("PICOTE") && !/SEM\s+PICOTE/.test(picoteNorm);
      const mentionsFuro = picoteNorm.includes("FURO") && !/SEM\s+FURO/.test(picoteNorm);
      const countMatch = picoteNorm.match(/(\d+)\s*FURO/);
      if (countMatch) {
        holeCount = Math.max(1, Math.min(4, Number.parseInt(countMatch[1], 10) || 1));
      } else if (picoteNorm.includes("FUROS")) {
        holeCount = 2;
      }

      if (mentionsPicote && mentionsFuro) {
        picoteFuroMode = "PICOTE_E_FURO";
        picoteFuroLabel = "PICOTE + FURO";
      } else if (mentionsPicote) {
        picoteFuroMode = "PICOTE";
        picoteFuroLabel = "PICOTE";
      } else if (mentionsFuro) {
        picoteFuroMode = "FURO";
        picoteFuroLabel = holeCount > 1 ? `${holeCount} FUROS` : "FURO";
      } else if (picoteNorm.includes("SIM")) {
        picoteFuroMode = "PICOTE_E_FURO";
        picoteFuroLabel = "PICOTE / FURO";
      } else {
        picoteFuroMode = "PICOTE_E_FURO";
        picoteFuroLabel = picoteRaw.toUpperCase();
      }
    }
  }

  return {
    larguraCm,
    comprimentoCm,
    larguraLabel,
    comprimentoLabel,
    espessuraLabel,
    espessuraSubLabel,
    medidasRaw: medidasRawInput || (larguraCm && comprimentoCm ? `${formatPtBrNumber(larguraCm)}x${formatPtBrNumber(comprimentoCm)}` : "—"),
    hasSoldaFundo,
    hasSoldaLateral,
    soldaLabel,
    hasSanfona,
    sanfonaTipo,
    sanfonaCm,
    sanfonaLabel,
    hasValvula,
    valvulaMedidaLabel,
    valvulaLabel,
    hasFendaVazada,
    picoteFuroMode,
    picoteFuroLabel,
    holeCount,
    hasDimensions: larguraCm !== null && comprimentoCm !== null,
  };
}

export function buildPackagingTechnicalSvg(
  input: PackagingDrawingInput,
  uid = "cad"
): string {
  const spec = parsePackagingDrawingSpec(input);
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, "");

  // Dimensões do canvas CAD (viewBox 680 x 176 => encaixa perfeitamente entre 170px e 210px no A4)
  const VW = 680;
  const VH = 176;

  // Proporção visual do saco na zona esquerda/central (x: 4 .. 428)
  const maxDrawW = 176;
  const maxDrawH = 104;
  const l = spec.larguraCm ?? 50;
  const c = spec.comprimentoCm ?? 75;
  const scale = Math.min(maxDrawW / l, maxDrawH / c);
  const bagW = Math.round(Math.max(76, Math.min(maxDrawW, l * scale)));
  const bagH = Math.round(Math.max(70, Math.min(maxDrawH, c * scale)));

  const drawCenterX = 224;
  const bagX = Math.round(drawCenterX - bagW / 2);
  const bagY = Math.round(35 + (106 - bagH) / 2);
  const bagRight = bagX + bagW;
  const bagBottom = bagY + bagH;

  const hatchId = `cad-hatch-${safeUid}`;
  const gridId = `cad-grid-${safeUid}`;
  const arrowStartId = `cad-arrow-start-${safeUid}`;
  const arrowEndId = `cad-arrow-end-${safeUid}`;

  const parts: string[] = [];

  // Grade CAD sutil na zona do desenho
  parts.push(
    `<rect x="4" y="4" width="424" height="${VH - 8}" rx="3" fill="url(#${gridId})" stroke="#cbd5e1" stroke-width="0.9" />`
  );

  // Linha de cota horizontal (LARGURA) acima do saco
  const dimTopY = bagY - 15;
  parts.push(`
    <g stroke="#334155" stroke-width="0.9">
      <line x1="${bagX}" y1="${bagY - 3}" x2="${bagX}" y2="${dimTopY - 4}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${bagRight}" y1="${bagY - 3}" x2="${bagRight}" y2="${dimTopY - 4}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${bagX + 2}" y1="${dimTopY}" x2="${bagRight - 2}" y2="${dimTopY}" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
    </g>
    <rect x="${drawCenterX - 31}" y="${dimTopY - 7}" width="62" height="13" rx="2" fill="#ffffff" />
    <text x="${drawCenterX}" y="${dimTopY + 3}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      spec.larguraLabel
    )}</text>
  `);

  // Linha de cota vertical (COMPRIMENTO) à esquerda do saco
  const dimLeftX = bagX - 24;
  const bagMidY = Math.round((bagY + bagBottom) / 2);
  parts.push(`
    <g stroke="#334155" stroke-width="0.9">
      <line x1="${bagX - 3}" y1="${bagY}" x2="${dimLeftX - 5}" y2="${bagY}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${bagX - 3}" y1="${bagBottom}" x2="${dimLeftX - 5}" y2="${bagBottom}" stroke-dasharray="2 1.5" stroke="#64748b" />
      <line x1="${dimLeftX}" y1="${bagY + 2}" x2="${dimLeftX}" y2="${bagBottom - 2}" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
    </g>
    <rect x="${dimLeftX - 27}" y="${bagMidY - 8}" width="54" height="15" rx="2" fill="#ffffff" stroke="#e2e8f0" stroke-width="0.6" />
    <text x="${dimLeftX}" y="${bagMidY + 3}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
      spec.comprimentoLabel
    )}</text>
  `);

  // Corpo principal do saco
  parts.push(
    `<rect x="${bagX}" y="${bagY}" width="${bagW}" height="${bagH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" />`
  );

  // Linha central sutil de eixo (estética CAD)
  parts.push(
    `<line x1="${drawCenterX}" y1="${bagY + 18}" x2="${drawCenterX}" y2="${bagBottom - 18}" stroke="#e2e8f0" stroke-width="0.7" stroke-dasharray="6 3 1.5 3" />`
  );

  // Solda Lateral (faixas hachuradas esquerda e direita + etiqueta com leader)
  if (spec.hasSoldaLateral) {
    const weldW = 6;
    parts.push(`
      <rect x="${bagX}" y="${bagY}" width="${weldW}" height="${bagH}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1" />
      <rect x="${bagRight - weldW}" y="${bagY}" width="${weldW}" height="${bagH}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1" />
      <polyline points="${bagRight - 2},${bagMidY} ${bagRight + 12},${bagMidY} ${bagRight + 19},${bagMidY}" fill="none" stroke="#0f172a" stroke-width="0.9" />
      <circle cx="${bagRight - 2}" cy="${bagMidY}" r="1.8" fill="#0f172a" />
      <text x="${bagRight + 22}" y="${bagMidY + 3}" font-size="8.2" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">SOLDA LATERAL</text>
    `);
  }

  // Solda Fundo (faixa hachurada reforçada na base + etiqueta com leader)
  const fundoWeldH = spec.hasSoldaFundo ? 8 : 0;
  if (spec.hasSoldaFundo) {
    const weldY = bagBottom - fundoWeldH;
    const calloutY = bagBottom - 4;
    parts.push(`
      <rect x="${bagX}" y="${weldY}" width="${bagW}" height="${fundoWeldH}" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="1.1" />
      <line x1="${bagX}" y1="${weldY}" x2="${bagRight}" y2="${weldY}" stroke="#0f172a" stroke-width="1.4" />
      <polyline points="${bagRight - 3},${calloutY} ${bagRight + 12},${calloutY} ${bagRight + 19},${calloutY}" fill="none" stroke="#0f172a" stroke-width="0.9" />
      <circle cx="${bagRight - 3}" cy="${calloutY}" r="1.8" fill="#0f172a" />
      <text x="${bagRight + 22}" y="${calloutY + 3}" font-size="8.2" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">SOLDA FUNDO</text>
    `);
  }

  // Sanfona (SAF): lateral (padrão, linhas tracejadas verticais nas 2 laterais) ou fundo (se explícito)
  if (spec.hasSanfona) {
    if (spec.sanfonaTipo === "FUNDO") {
      const gussetPx = spec.sanfonaCm && spec.comprimentoCm
        ? Math.max(12, Math.min(24, Math.round((spec.sanfonaCm / spec.comprimentoCm) * bagH * 1.4)))
        : 16;
      const foldTopY = bagBottom - fundoWeldH - gussetPx;
      const insetX = Math.max(10, Math.round(bagW * 0.16));

      parts.push(`
        <g stroke="#334155" stroke-width="1.05" stroke-dasharray="3.5 2.5" fill="none">
          <line x1="${bagX + 2}" y1="${foldTopY}" x2="${bagRight - 2}" y2="${foldTopY}" />
          <line x1="${bagX}" y1="${bagBottom - fundoWeldH}" x2="${bagX + insetX}" y2="${foldTopY}" />
          <line x1="${bagRight}" y1="${bagBottom - fundoWeldH}" x2="${bagRight - insetX}" y2="${foldTopY}" />
        </g>
        <text x="${drawCenterX}" y="${foldTopY + Math.round(gussetPx / 2) + 3}" text-anchor="middle" font-size="7" font-weight="700" fill="#475569" letter-spacing="0.06em" font-family="Arial, Helvetica, sans-serif">DOBRA SANFONA</text>
        <g>
          <line x1="${bagX}" y1="${bagBottom + 3}" x2="${bagX}" y2="${bagBottom + 14}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${bagRight}" y1="${bagBottom + 3}" x2="${bagRight}" y2="${bagBottom + 14}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${bagX + 2}" y1="${bagBottom + 10}" x2="${bagRight - 2}" y2="${bagBottom + 10}" stroke="#334155" stroke-width="0.85" marker-start="url(#${arrowStartId})" marker-end="url(#${arrowEndId})" />
          <rect x="${drawCenterX - 52}" y="${bagBottom + 3}" width="104" height="13" rx="2" fill="#ffffff" />
          <text x="${drawCenterX}" y="${bagBottom + 12.5}" text-anchor="middle" font-size="8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
            spec.sanfonaLabel
          )}</text>
        </g>
      `);
    } else {
      // Sanfona Lateral: duas linhas tracejadas verticais acompanhando as bordas esquerda e direita
      const rawGussetW = spec.sanfonaCm && spec.larguraCm
        ? Math.round((spec.sanfonaCm / spec.larguraCm) * bagW * 0.72)
        : Math.round(bagW * 0.16);
      const maxAllowableW = Math.max(10, Math.floor((bagW - 22) / 2));
      const gussetW = Math.max(10, Math.min(20, maxAllowableW, rawGussetW));
      const leftFoldX = bagX + gussetW;
      const rightFoldX = bagRight - gussetW;
      const foldBottomY = bagBottom - fundoWeldH;
      const dimY = bagBottom + 7;

      parts.push(`
        <g stroke="#1e293b" stroke-width="1.15" stroke-dasharray="4 2.5" fill="none">
          <line x1="${leftFoldX}" y1="${bagY}" x2="${leftFoldX}" y2="${foldBottomY}" />
          <line x1="${rightFoldX}" y1="${bagY}" x2="${rightFoldX}" y2="${foldBottomY}" />
        </g>
        <g>
          <line x1="${bagX}" y1="${bagBottom + 2}" x2="${bagX}" y2="${dimY + 3}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${leftFoldX}" y1="${bagBottom + 2}" x2="${leftFoldX}" y2="${dimY + 3}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${bagX - 10}" y1="${dimY}" x2="${bagX - 1}" y2="${dimY}" stroke="#0f172a" stroke-width="0.85" marker-end="url(#${arrowEndId})" />
          <line x1="${leftFoldX + 10}" y1="${dimY}" x2="${leftFoldX + 1}" y2="${dimY}" stroke="#0f172a" stroke-width="0.85" marker-end="url(#${arrowEndId})" />

          <line x1="${rightFoldX}" y1="${bagBottom + 2}" x2="${rightFoldX}" y2="${dimY + 3}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${bagRight}" y1="${bagBottom + 2}" x2="${bagRight}" y2="${dimY + 3}" stroke="#64748b" stroke-width="0.8" />
          <line x1="${rightFoldX - 10}" y1="${dimY}" x2="${rightFoldX - 1}" y2="${dimY}" stroke="#0f172a" stroke-width="0.85" marker-end="url(#${arrowEndId})" />
          <line x1="${bagRight + 10}" y1="${dimY}" x2="${bagRight + 1}" y2="${dimY}" stroke="#0f172a" stroke-width="0.85" marker-end="url(#${arrowEndId})" />

          <text x="${drawCenterX}" y="${bagBottom + 20}" text-anchor="middle" font-size="8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
            spec.sanfonaLabel
          )}</text>
        </g>
      `);
    }
  }

  // Topo: Fenda Vazada (Gelo) OU Picote / Furo Padrão
  if (spec.hasFendaVazada) {
    const topBandH = 20;
    const handleW = Math.min(38, Math.max(24, Math.round(bagW * 0.36)));
    const handleH = 8;
    const handleX = Math.round(drawCenterX - handleW / 2);
    const handleY = bagY + 6;
    const weldLineY = bagY + topBandH;
    const labelY = handleY + 4;

    parts.push(`
      <rect x="${bagX}" y="${bagY}" width="${bagW}" height="3.5" fill="url(#${hatchId})" stroke="#0f172a" stroke-width="0.8" />
      <line x1="${bagX}" y1="${weldLineY}" x2="${bagRight}" y2="${weldLineY}" stroke="#0f172a" stroke-width="1" stroke-dasharray="4 2" />
      <rect x="${handleX}" y="${handleY}" width="${handleW}" height="${handleH}" rx="4" ry="4" fill="#f8fafc" stroke="#0f172a" stroke-width="1.35" />
      <polyline points="${handleX + handleW},${labelY} ${bagRight + 19},${labelY}" fill="none" stroke="#0f172a" stroke-width="0.9" />
      <circle cx="${handleX + handleW}" cy="${labelY}" r="1.7" fill="#0f172a" />
      <text x="${bagRight + 22}" y="${labelY + 3}" font-size="8.2" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">FENDA VAZADA</text>
    `);
  } else if (spec.picoteFuroMode !== "NONE") {
    const showPicote = spec.picoteFuroMode === "PICOTE" || spec.picoteFuroMode === "PICOTE_E_FURO";
    const showFuro = spec.picoteFuroMode === "FURO" || spec.picoteFuroMode === "PICOTE_E_FURO";
    const topRefY = showFuro ? bagY + 9 : bagY + 13;

    if (showPicote) {
      const picY = bagY + 14;
      parts.push(`
        <line x1="${bagX + 2}" y1="${picY}" x2="${bagRight - 2}" y2="${picY}" stroke="#0f172a" stroke-width="1.15" stroke-dasharray="1.8 2.8" />
      `);
    }

    if (showFuro) {
      const count = spec.holeCount;
      const spacing = Math.min(22, Math.max(12, Math.round(bagW / (count + 1))));
      const startX = drawCenterX - ((count - 1) * spacing) / 2;
      for (let i = 0; i < count; i++) {
        const hx = Math.round(startX + i * spacing);
        const hy = bagY + 7.5;
        parts.push(
          `<circle cx="${hx}" cy="${hy}" r="3.2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.25" />`
        );
      }
    }

    parts.push(`
      <polyline points="${bagRight - 4},${topRefY} ${bagRight + 19},${topRefY}" fill="none" stroke="#0f172a" stroke-width="0.9" />
      <circle cx="${bagRight - 4}" cy="${topRefY}" r="1.7" fill="#0f172a" />
      <text x="${bagRight + 22}" y="${topRefY + 3}" font-size="8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
        spec.picoteFuroLabel
      )}</text>
    `);
  }

  // Modelo Valvulado (manga / aba no canto superior esquerdo para nunca colidir com labels da direita)
  if (spec.hasValvula) {
    const sleeveW = Math.min(44, Math.max(24, Math.round(bagW * 0.38)));
    const sleeveH = 18;
    const flapLeft = bagX - 6;
    const flapTop = bagY + 2;

    parts.push(`
      <g>
        <rect x="${flapLeft}" y="${flapTop}" width="6" height="${sleeveH}" fill="#e2e8f0" stroke="#0f172a" stroke-width="1.2" />
        <rect x="${bagX}" y="${flapTop}" width="${sleeveW}" height="${sleeveH}" fill="none" stroke="#334155" stroke-width="1.1" stroke-dasharray="3 2" />
        <line x1="${bagX}" y1="${flapTop + 4}" x2="${bagX + sleeveW - 4}" y2="${flapTop + 4}" stroke="#64748b" stroke-width="0.7" stroke-dasharray="2 2" />
        <line x1="${flapLeft - 14}" y1="${flapTop + sleeveH / 2}" x2="${flapLeft + 3}" y2="${flapTop + sleeveH / 2}" stroke="#0f172a" stroke-width="1.25" marker-end="url(#${arrowEndId})" />
        <text x="${flapLeft - 17}" y="${flapTop + sleeveH / 2 - 2}" text-anchor="end" font-size="8" font-weight="800" fill="#0f172a" font-family="Arial, Helvetica, sans-serif">${escapeXml(
          spec.valvulaMedidaLabel ? `VÁLVULA: ${spec.valvulaMedidaLabel}` : "VÁLVULA"
        )}</text>
        <text x="${flapLeft - 17}" y="${flapTop + sleeveH / 2 + 7}" text-anchor="end" font-size="6.8" font-weight="600" fill="#475569" font-family="Arial, Helvetica, sans-serif">BOCA ENCHIMENTO</text>
      </g>
    `);
  }

  // Selo Técnico e Carimbo CAD à direita (x: 438 .. 676)
  const cardX = 438;
  const cardW = 238;
  const finishTokens = [
    spec.hasValvula ? spec.valvulaLabel : null,
    spec.picoteFuroMode !== "NONE" ? spec.picoteFuroLabel : null,
  ].filter(Boolean) as string[];
  const finishRawText = finishTokens.length ? finishTokens.join(" · ") : "CORPO LIMPO";
  const finishSummary = finishRawText.length > 26 ? `${finishRawText.slice(0, 24)}…` : finishRawText;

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

      <!-- Quadro de Parâmetros Geométricos -->
      <rect x="${cardX}" y="56" width="${cardW}" height="116" rx="3" fill="#f8fafc" stroke="#94a3b8" stroke-width="1" />
      <line x1="${cardX}" y1="74" x2="${cardX + cardW}" y2="74" stroke="#cbd5e1" stroke-width="0.9" />
      <text x="${cardX + 8}" y="68" font-size="7.8" font-weight="800" letter-spacing="0.05em" fill="#334155">ESPECIFICAÇÃO CAD DO SACO</text>

      <text x="${cardX + 8}" y="89" font-size="7.5" font-weight="700" fill="#64748b">DIMENSÕES (L × C):</text>
      <text x="${cardX + cardW - 8}" y="89" text-anchor="end" font-size="8.5" font-weight="800" fill="#0f172a">${escapeXml(
        spec.hasDimensions ? `${spec.larguraLabel} × ${spec.comprimentoLabel}` : spec.medidasRaw
      )}</text>
      <line x1="${cardX + 8}" y1="95" x2="${cardX + cardW - 8}" y2="95" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="108" font-size="7.5" font-weight="700" fill="#64748b">TIPO DE SOLDA:</text>
      <text x="${cardX + cardW - 8}" y="108" text-anchor="end" font-size="8.5" font-weight="800" fill="#0f172a">${escapeXml(
        spec.soldaLabel
      )}</text>
      <line x1="${cardX + 8}" y1="114" x2="${cardX + cardW - 8}" y2="114" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="127" font-size="7.5" font-weight="700" fill="#64748b">SANFONA:</text>
      <text x="${cardX + cardW - 8}" y="127" text-anchor="end" font-size="8.3" font-weight="800" fill="#0f172a">${escapeXml(
        spec.hasSanfona ? spec.sanfonaLabel.replace(/^SANFONA\s+/, "") : "SEM SANFONA"
      )}</text>
      <line x1="${cardX + 8}" y1="133" x2="${cardX + cardW - 8}" y2="133" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="146" font-size="7.5" font-weight="700" fill="#64748b">ACABAMENTO / CORTE:</text>
      <text x="${cardX + cardW - 8}" y="146" text-anchor="end" font-size="8.3" font-weight="800" fill="#0f172a">${escapeXml(
        finishSummary
      )}</text>
      <line x1="${cardX + 8}" y1="152" x2="${cardX + cardW - 8}" y2="152" stroke="#e2e8f0" stroke-width="0.7" />

      <text x="${cardX + 8}" y="164" font-size="7" font-weight="600" fill="#64748b">DESENHO ESQUEMÁTICO PROPORCIONAL · COTAS EM CM</text>
    </g>
  `);

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Desenho técnico CAD da embalagem">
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
