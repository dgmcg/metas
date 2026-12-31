import Texto from "./Texto";
import { POLARIDADES, TIPOS_REGRA, linhasRegra, pontosTexto, somaPontos, type Componente, type Versao } from "../lib/fichas";

/** Ficha técnica em modo leitura, no mesmo formato do anexo (rótulo | conteúdo). */
export default function FichaVisao({
  v,
  comps,
  tiposServico,
}: {
  v: Versao;
  comps: Componente[];
  tiposServico: { id: string; nome: string }[];
}) {
  const tipos = v.tipos_servico.map((id) => tiposServico.find((t) => t.id === id)?.nome).filter(Boolean).join(", ");
  const linhas: [string, string | null, boolean?][] = [
    ["Nome", v.nome],
    ["Objetivo", v.objetivo],
    ["Conceituação", v.conceituacao],
    ["Importância", v.importancia],
    ["Método de cálculo", v.metodo_calculo],
    ["Numerador", v.numerador],
    ["Denominador", v.denominador],
    ["Unidade de medida", v.unidade_medida],
    ["Polaridade", v.polaridade ? POLARIDADES[v.polaridade] : null],
    ["Periodicidade", v.periodicidade],
    ["Fonte dos dados", v.fonte_dados],
    ["Fonte de verificação", v.fonte_verificacao],
    ["Observações", v.observacoes],
    ["Referência da meta", v.referencia_meta],
    ["Referências", v.referencias],
    ["Tipos de serviço", tipos || null],
  ];
  return (
    <div className="ficha">
      <table className="ficha-tabela">
        <tbody>
          {linhas.map(([r, val]) => (
            <tr key={r}>
              <th scope="row">{r}</th>
              <td><Texto valor={val} /></td>
            </tr>
          ))}
          <tr>
            <th scope="row">Meta e pontuação</th>
            <td>
              {comps.length === 0 ? (
                <span className="nota">Sem meta cadastrada.</span>
              ) : (
                <div className="metas">
                  {comps.map((c, i) => (
                    <div key={c.id ?? i} className="meta-bloco">
                      <div className="meta-cab">
                        <strong>{c.rotulo || (comps.length > 1 ? `Meta ${i + 1}` : "Meta")}</strong>
                        <span className="nota">{TIPOS_REGRA[c.tipo_regra].rotulo} · até {pontosTexto(c.pontos_max)}</span>
                      </div>
                      <p>{c.meta_texto || "—"}</p>
                      <ul className="regra">
                        {linhasRegra(c, v.unidade_medida).map((l) => <li key={l}>{l}</li>)}
                      </ul>
                    </div>
                  ))}
                  {comps.length > 1 && <p className="nota">Total do indicador: {pontosTexto(somaPontos(comps))}</p>}
                </div>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
