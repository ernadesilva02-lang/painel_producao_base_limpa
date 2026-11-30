import React, { useId, useMemo } from "react";
import {
  LaminacaoDrawingInput,
  buildLaminacaoTechnicalSvg,
  parseLaminacaoDrawingSpec,
} from "../services/laminacaoDrawingSvg";

interface LaminacaoTechnicalDrawingProps extends LaminacaoDrawingInput {
  className?: string;
}

export function LaminacaoTechnicalDrawing({
  descricaoItem,
  material,
  observacaoPedido,
  categoriaProduto,
  quantidadePedidoKg,
  laminacao,
  extrusao,
  impressao,
  className = "",
}: LaminacaoTechnicalDrawingProps) {
  const reactUid = useId();
  const input: LaminacaoDrawingInput = useMemo(
    () => ({
      descricaoItem,
      material,
      observacaoPedido,
      categoriaProduto,
      quantidadePedidoKg,
      laminacao,
      extrusao,
      impressao,
    }),
    [descricaoItem, material, observacaoPedido, categoriaProduto, quantidadePedidoKg, laminacao, extrusao, impressao]
  );

  const spec = useMemo(() => parseLaminacaoDrawingSpec(input), [input]);
  const svgMarkup = useMemo(
    () => buildLaminacaoTechnicalSvg(input, `lam-ui-${reactUid}`),
    [input, reactUid]
  );

  return (
    <section
      className={`border border-slate-300 rounded-lg overflow-hidden bg-white ${className}`}
      aria-label="Desenho Técnico e Especificação Visual de Laminação"
    >
      <div className="flex items-center justify-between gap-3 px-3 py-1.5 bg-slate-200 border-b border-slate-300">
        <h5 className="text-[10.5px] font-extrabold tracking-wide text-slate-900 uppercase">
          DESENHO TÉCNICO / ESPECIFICAÇÃO VISUAL DE LAMINAÇÃO
        </h5>
        <span className="text-[10px] font-semibold text-slate-700 whitespace-nowrap tabular-nums">
          {spec.estruturaResumo}
          {" · "}
          {spec.gramaturaTotalLabel}
          {spec.metrics.metrosPorKg !== null
            ? ` · ${spec.metrics.metrosPorKg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} m/kg`
            : ""}
          {" · "}
          Cura {spec.curaLabel}
        </span>
      </div>
      <div
        className="w-full h-[182px] min-h-[170px] max-h-[205px] px-2.5 py-1.5 flex items-center justify-center bg-white"
        dangerouslySetInnerHTML={{ __html: svgMarkup }}
      />
    </section>
  );
}
