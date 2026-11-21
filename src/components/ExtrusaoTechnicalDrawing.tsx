import React, { useId, useMemo } from "react";
import {
  ExtrusaoDrawingInput,
  buildExtrusaoTechnicalSvg,
  parseExtrusaoDrawingSpec,
} from "../services/extrusaoDrawingSvg";

interface ExtrusaoTechnicalDrawingProps extends ExtrusaoDrawingInput {
  className?: string;
}

export function ExtrusaoTechnicalDrawing({
  descricaoItem,
  material,
  observacaoPedido,
  extrusao,
  className = "",
}: ExtrusaoTechnicalDrawingProps) {
  const reactUid = useId();
  const input: ExtrusaoDrawingInput = useMemo(
    () => ({
      descricaoItem,
      material,
      observacaoPedido,
      extrusao,
    }),
    [descricaoItem, material, observacaoPedido, extrusao]
  );

  const spec = useMemo(() => parseExtrusaoDrawingSpec(input), [input]);
  const svgMarkup = useMemo(
    () => buildExtrusaoTechnicalSvg(input, `ext-ui-${reactUid}`),
    [input, reactUid]
  );

  return (
    <section
      className={`border border-slate-300 rounded-lg overflow-hidden bg-white ${className}`}
      aria-label="Desenho Técnico e Especificação Visual da Bobina (Extrusão)"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
        <h5 className="text-[10.5px] font-extrabold tracking-wide text-slate-900 uppercase">
          DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA BOBINA (EXTRUSÃO)
        </h5>
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap tabular-nums">
          {spec.distribuicaoLabel}
          {" · "}
          {spec.bobinaFinalLabel}
          {" · "}
          {spec.espessuraLabel}
          {" · "}
          {spec.corteLabel}
        </span>
      </div>
      <div
        className="w-full h-[182px] min-h-[170px] max-h-[205px] px-2.5 py-1.5 flex items-center justify-center bg-white"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  );
}
