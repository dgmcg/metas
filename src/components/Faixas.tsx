import { useEffect, useState } from "react";
import { lerNumero, novaFaixa, numeroBr, textoFaixa, type Faixa } from "../lib/fichas";

/** Campo numérico que aceita vírgula (1,66) e devolve número ou null. */
export function Numero({ id, valor, onChange, rotulo, desabilitado }: {
  id: string;
  valor: number | null;
  onChange: (n: number | null) => void;
  rotulo: string;
  desabilitado?: boolean;
}) {
  const [txt, setTxt] = useState(valor === null ? "" : numeroBr(valor));
  useEffect(() => {
    const atual = lerNumero(txt);
    if (atual !== valor) setTxt(valor === null ? "" : numeroBr(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
  return (
    <input
      id={id}
      aria-label={rotulo}
      inputMode="decimal"
      className="mono num"
      value={txt}
      disabled={desabilitado}
      onChange={(e) => {
        setTxt(e.target.value);
        onChange(lerNumero(e.target.value));
      }}
    />
  );
}

/**
 * Tabela de faixas editável. "valorRotulo" diz o que a faixa entrega
 * (pontos da ficha, % a pagar do IGQ, % do valor global da produção).
 */
export function EditorFaixas({
  prefixo, faixas, onChange, valorRotulo = "Pontos", dica, desabilitado,
}: {
  prefixo: string;
  faixas: Faixa[];
  onChange: (f: Faixa[]) => void;
  valorRotulo?: string;
  dica?: string;
  desabilitado?: boolean;
}) {
  const set = (j: number, m: Partial<Faixa>) => onChange(faixas.map((f, k) => (k === j ? { ...f, ...m } : f)));
  return (
    <div className="tabela-rolagem">
      <table className="dados faixas">
        <thead>
          <tr><th>De</th><th>Inclui o início?</th><th>Até</th><th>Inclui o fim?</th><th>{valorRotulo}</th><th>Leitura</th>{!desabilitado && <th aria-label="Ações" />}</tr>
        </thead>
        <tbody>
          {faixas.map((f, j) => (
            <tr key={j}>
              <td><Numero id={`${prefixo}-f${j}-de`} rotulo={`Faixa ${j + 1}: início (vazio = sem limite)`} valor={f.de} desabilitado={desabilitado} onChange={(n) => set(j, { de: n })} /></td>
              <td><input type="checkbox" aria-label={`Faixa ${j + 1}: inclui o início`} checked={f.inclui_de} disabled={desabilitado || f.de === null} onChange={(e) => set(j, { inclui_de: e.target.checked })} /></td>
              <td><Numero id={`${prefixo}-f${j}-ate`} rotulo={`Faixa ${j + 1}: fim (vazio = sem limite)`} valor={f.ate} desabilitado={desabilitado} onChange={(n) => set(j, { ate: n })} /></td>
              <td><input type="checkbox" aria-label={`Faixa ${j + 1}: inclui o fim`} checked={f.inclui_ate} disabled={desabilitado || f.ate === null} onChange={(e) => set(j, { inclui_ate: e.target.checked })} /></td>
              <td><Numero id={`${prefixo}-f${j}-pts`} rotulo={`Faixa ${j + 1}: ${valorRotulo.toLowerCase()}`} valor={f.pontos} desabilitado={desabilitado} onChange={(n) => set(j, { pontos: n })} /></td>
              <td className="mono">{textoFaixa(f)}</td>
              {!desabilitado && (
                <td><button type="button" className="botao-link" onClick={() => onChange(faixas.filter((_, k) => k !== j))}>Remover</button></td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!desabilitado && (
        <div className="linha-botoes">
          <button type="button" className="botao" onClick={() => onChange([...faixas, novaFaixa()])}>Incluir faixa</button>
          <span className="nota">{dica ?? "Deixe \"De\" ou \"Até\" vazio para \"sem limite\". Ex.: \"≤ 1,66\" = De vazio, Até 1,66 incluído."}</span>
        </div>
      )}
    </div>
  );
}
