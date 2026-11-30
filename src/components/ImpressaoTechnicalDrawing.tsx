import React, { useId, useMemo } from "react";
import {
  ImpressaoDrawingInput,
  buildImpressaoTechnicalSvg,
  parseImpressaoDrawingSpec,
} from "../services/impressaoDrawingSvg";

interface ImpressaoTechnicalDrawingProps extends ImpressaoDrawingInput {
  className?: string;
}

export function ImpressaoTechnicalDrawing({
  descricaoItem,
  material,
  observacaoPedido,
  categoriaProduto,
  impressao,
  extrusao,
  className = "",
}: ImpressaoTechnicalDrawingProps) {
  const reactUid = useId();
  const input: ImpressaoDrawingInput = useMemo(
    () => ({
      descricaoItem,
      material,
      observacaoPedido,
      categoriaProduto,
      impressao,
      extrusao,
    }),
    [descricaoItem, material, observacaoPedido, categoriaProduto, impressao, extrusao]
  );

  const spec = useMemo(() => parseImpressaoDrawingSpec(input), [input]);
  const svgMarkup = useMemo(
    () => buildImpressaoTechnicalSvg(input, `imp-ui-${reactUid}`),
    [input, reactUid]
  );

  return (
    <section
      className={`border border-slate-300 rounded-lg overflow-hidden bg-white ${className}`}
      aria-label="Desenho Técnico e Especificação Visual de Impressão"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
        <h5 className="text-[10.5px] font-extrabold tracking-wide text-slate-900 uppercase">
          DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DE IMPRESSÃO (FLEXOGRAFIA)
        </h5>
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap tabular-nums">
          {spec.coresLabel}
          {" · "}
          Passo {spec.passoLabel}
          {" · "}
          Larg. {spec.larguraLabel}
        </span>
      </div>
      <div
        className="w-full h-[182px] min-h-[170px] max-h-[205px] px-2.5 py-1.5 flex items-center justify-center bg-white"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  );
}
