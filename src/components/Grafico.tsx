// Gráfico de linha simples (SVG), com linha de meta, quebra de série e dica ao passar o mouse.
import { useLayoutEffect, useRef, useState } from "react";

export interface PontoGrafico {
  x: string;
  y: number | null;
  rotuloX: string;
  dica: string;
}

export interface Referencia {
  y: number;
  rotulo: string;
}

const A = 230;
const M = { e: 46, d: 92, t: 14, b: 30 };

function escala(min: number, max: number) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const passo = Math.pow(10, Math.floor(Math.log10((max - min) / 4)));
  const opcoes = [1, 2, 2.5, 5, 10].map((k) => k * passo);
  const p = opcoes.find((o) => (max - min) / o <= 5) ?? opcoes[opcoes.length - 1];
  const lo = Math.floor(min / p) * p;
  const hi = Math.ceil(max / p) * p;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + p / 2; v += p) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi, ticks };
}

export default function GraficoLinha({
  titulo,
  pontos,
  referencias = [],
  quebras = [],
  yMin,
  yMax,
  formatar = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }),
}: {
  titulo: string;
  pontos: PontoGrafico[];
  referencias?: Referencia[];
  quebras?: string[];
  yMin?: number;
  yMax?: number;
  formatar?: (v: number) => string;
}) {
  const [foco, setFoco] = useState<number | null>(null);
  const caixa = useRef<HTMLElement>(null);
  const [L, setL] = useState(640);
  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const medir = () => setL(Math.max(300, Math.round(el.getBoundingClientRect().width)));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const ys = [...pontos.map((p) => p.y).filter((v): v is number => v !== null), ...referencias.map((r) => r.y)];
  if (!pontos.length || !ys.length) return <figure className="grafico" ref={caixa}><p className="nota">Sem dado validado para o gráfico.</p></figure>;
  const { lo, hi, ticks } = escala(yMin ?? Math.min(...ys), yMax ?? Math.max(...ys));
  const W = L - M.e - M.d;
  const H = A - M.t - M.b;
  const x = (i: number) => M.e + (pontos.length === 1 ? W / 2 : (i * W) / (pontos.length - 1));
  const y = (v: number) => M.t + H - ((v - lo) / (hi - lo)) * H;
  const passoX = Math.max(1, Math.ceil(pontos.length / Math.max(3, Math.floor(W / 70))));

  // segmentos contínuos (um mês sem dado quebra a linha)
  const segs: string[] = [];
  let atual = "";
  pontos.forEach((p, i) => {
    if (p.y === null) {
      if (atual) segs.push(atual);
      atual = "";
    } else atual += `${atual ? "L" : "M"}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`;
  });
  if (atual) segs.push(atual);

  function mover(e: React.MouseEvent<SVGRectElement>) {
    const r = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * L;
    let melhor = 0;
    pontos.forEach((_, i) => {
      if (Math.abs(x(i) - px) < Math.abs(x(melhor) - px)) melhor = i;
    });
    setFoco(melhor);
  }

  const f = foco !== null ? pontos[foco] : null;
  return (
    <figure className="grafico" ref={caixa}>
      <figcaption>{titulo}</figcaption>
      <svg width={L} height={A} viewBox={`0 0 ${L} ${A}`} role="img" aria-label={titulo}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.e} x2={L - M.d} y1={y(t)} y2={y(t)} className="g-grade" />
            <text x={M.e - 6} y={y(t) + 4} className="g-eixo" textAnchor="end">{formatar(t)}</text>
          </g>
        ))}
        {pontos.map((p, i) => (i % passoX === 0 || i === pontos.length - 1 ? (
          <text key={p.x} x={x(i)} y={A - 8} className="g-eixo" textAnchor="middle">{p.rotuloX}</text>
        ) : null))}
        {referencias.map((r) => (
          <g key={r.rotulo}>
            <line x1={M.e} x2={L - M.d} y1={y(r.y)} y2={y(r.y)} className="g-meta" />
            <text x={L - M.d + 6} y={y(r.y) + 4} className="g-rotulo">{r.rotulo}</text>
          </g>
        ))}
        {quebras.map((q) => {
          const i = pontos.findIndex((p) => p.x === q);
          if (i < 0) return null;
          const xx = (x(i) + x(Math.max(0, i - 1))) / 2;
          return (
            <g key={q}>
              <line x1={xx} x2={xx} y1={M.t} y2={M.t + H} className="g-quebra" />
              <text x={xx + 4} y={M.t + 10} className="g-rotulo">nova ficha</text>
            </g>
          );
        })}
        {segs.map((d, i) => <path key={i} d={d} className="g-linha" />)}
        {pontos.map((p, i) => (p.y === null ? null : <circle key={p.x} cx={x(i)} cy={y(p.y)} r={foco === i ? 5 : 4} className="g-ponto" />))}
        {f && foco !== null && <line x1={x(foco)} x2={x(foco)} y1={M.t} y2={M.t + H} className="g-mira" />}
        <rect x={M.e - 10} y={M.t} width={W + 20} height={H} fill="transparent" onMouseMove={mover} onMouseLeave={() => setFoco(null)} />
      </svg>
      {f && foco !== null && (
        <div className="g-dica" style={{ left: `${(x(foco) / L) * 100}%` }}>
          <strong>{f.rotuloX}</strong>
          <span>{f.dica}</span>
        </div>
      )}
    </figure>
  );
}
