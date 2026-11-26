import React, { useId, useMemo } from "react";
import {
  RebobinadeiraDrawingInput,
  buildRebobinadeiraTechnicalSvg,
  parseRebobinadeiraDrawingSpec,
} from "../services/rebobinadeiraDrawingSvg";

interface RebobinadeiraTechnicalDrawingProps extends RebobinadeiraDrawingInput {
  className?: string;
}

export function RebobinadeiraTechnicalDrawing({
  descricaoItem,
  material,
  observacaoPedido,
  categoriaProduto,
  rebobinadeira,
  extrusao,
  impressao,
  className = "",
}: RebobinadeiraTechnicalDrawingProps) {
  const reactUid = useId();
  const input: RebobinadeiraDrawingInput = useMemo(
    () => ({
      descricaoItem,
      material,
      observacaoPedido,
      categoriaProduto,
      rebobinadeira,
      extrusao,
      impressao,
    }),
    [descricaoItem, material, observacaoPedido, categoriaProduto, rebobinadeira, extrusao, impressao]
  );

  const spec = useMemo(() => parseRebobinadeiraDrawingSpec(input), [input]);
  const svgMarkup = useMemo(
    () => buildRebobinadeiraTechnicalSvg(input, `reb-ui-${reactUid}`),
    [input, reactUid]
  );

  return (
    <section
      className={`border border-slate-300 rounded-lg overflow-hidden bg-white ${className}`}
      aria-label="Desenho Técnico e Especificação Visual da Bobina (Rebobinadeira)"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
        <h5 className="text-[10.5px] font-extrabold tracking-wide text-slate-900 uppercase">
          DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DA BOBINA (REBOBINADEIRA)
        </h5>
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap tabular-nums">
          {spec.pistasLabel}
          {" · "}
          {spec.diametroMaxLabel}
          {" · "}
          {spec.tubeteLabel}
        </span>
      </div>
      <div
        className="w-full h-[182px] min-h-[170px] max-h-[205px] px-2.5 py-1.5 flex items-center justify-center bg-white"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  );
}
