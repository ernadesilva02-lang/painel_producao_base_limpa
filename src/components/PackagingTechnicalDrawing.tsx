import React, { useId, useMemo } from "react";
import {
  PackagingDrawingInput,
  buildPackagingTechnicalSvg,
  parsePackagingDrawingSpec,
} from "../services/packagingDrawingSvg";

interface PackagingTechnicalDrawingProps extends PackagingDrawingInput {
  className?: string;
}

export function PackagingTechnicalDrawing({
  descricaoItem,
  medidasSaco,
  tipoSolda,
  picoteOuFuro,
  observacoes,
  espessuraFallbackMicras,
  className = "",
}: PackagingTechnicalDrawingProps) {
  const reactUid = useId();
  const input: PackagingDrawingInput = useMemo(
    () => ({
      descricaoItem,
      medidasSaco,
      tipoSolda,
      picoteOuFuro,
      observacoes,
      espessuraFallbackMicras,
    }),
    [descricaoItem, medidasSaco, tipoSolda, picoteOuFuro, observacoes, espessuraFallbackMicras]
  );

  const spec = useMemo(() => parsePackagingDrawingSpec(input), [input]);
  const svgMarkup = useMemo(
    () => buildPackagingTechnicalSvg(input, `ui-${reactUid}`),
    [input, reactUid]
  );

  return (
    <section
      className={`border border-slate-300 rounded-lg overflow-hidden bg-white ${className}`}
      aria-label="Desenho Técnico e Especificação Visual da Embalagem"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
        <h5 className="text-[10.5px] font-extrabold tracking-wide text-slate-900 uppercase">
          DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA EMBALAGEM
        </h5>
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap tabular-nums">
          {spec.hasDimensions ? `${spec.larguraLabel} × ${spec.comprimentoLabel}` : "Planta CAD"}
          {" · "}
          {spec.soldaLabel}
        </span>
      </div>
      <div
        className="w-full h-[184px] min-h-[170px] max-h-[205px] px-2.5 py-1.5 flex items-center justify-center bg-white"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  );
}
