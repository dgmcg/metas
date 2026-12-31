import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { mensagemErro } from "../lib/supabase";
import { alertas, carregarPainel, mesesAte, ranking, TIPOS_ALERTA, type Painel, type TipoAlerta } from "../lib/monitoramento";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";

const PERIODOS = [
  { v: 12, r: "Últimos 12 meses" },
  { v: 24, r: "Últimos 24 meses" },
  { v: 36, r: "Últimos 36 meses" },
];

const GRAV = { alta: { r: "Atenção", s: "erro" }, media: { r: "Verificar", s: "alerta" }, info: { r: "Para avaliar", s: "info" } } as const;

export default function Monitoramento() {
  const [periodo, setPeriodo] = useState(12);
  const [tipo, setTipo] = useState("");
  const [filtroAlerta, setFiltroAlerta] = useState<TipoAlerta | "">("");
  const [todos, setTodos] = useState(false);
  const [p, setP] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const desde = useMemo(() => mesesAte(new Date(), periodo)[0], [periodo]);

  useEffect(() => {
    setP(null);
    setErro(null);
    carregarPainel(desde).then(setP).catch((e) => setErro(mensagemErro(e)));
  }, [desde]);

  const filtrado = useMemo(() => {
    if (!p || !tipo) return p;
    const ids = new Set(p.contratos.filter((c) => c.unidade?.tipo_servico_id === tipo).map((c) => c.id));
    return {
      ...p,
      contratos: p.contratos.filter((c) => ids.has(c.id)),
      pontos: p.pontos.filter((x) => ids.has(x.contrato_id)),
      series: p.series.filter((s) => ids.has(s.contrato_id)),
    };
  }, [p, tipo]);
  const rk = useMemo(() => (filtrado ? ranking(filtrado) : []), [filtrado]);
  const al = useMemo(() => (filtrado ? alertas(filtrado) : []), [filtrado]);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!p || !filtrado) return <Carregando />;

  const comDado = new Set(filtrado.series.map((s) => s.contrato_id));
  const ultimo = filtrado.pontos.reduce((m, x) => (x.competencia > m ? x.competencia : m), "");
  const visiveis = al.filter((a) => !filtroAlerta || a.tipo === filtroAlerta);

  return (
    <>
      <Cabecalho
        titulo="Monitoramento"
        sub="Painel com dado validado pela CTAI: ranking por tipo de serviço, alertas por regras objetivas e sinais de rede. Cada alerta mostra a regra e o número que o gerou."
      />
      <section className="painel">
        <div className="cab-form">
          <select aria-label="Período" value={periodo} onChange={(e) => setPeriodo(Number(e.target.value))}>
            {PERIODOS.map((x) => <option key={x.v} value={x.v}>{x.r}</option>)}
          </select>
          <select aria-label="Tipo de serviço" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos os tipos de serviço</option>
            {p.tipos.map((t) => <option key={t.id} value={t.id}>{t.nome}</option>)}
          </select>
        </div>
        <div className="resumo-mon">
          <div className="cartao-igq"><span className="lista-sub">Unidades com dado validado</span><strong className="igq-numero">{comDado.size}</strong><span>de {filtrado.contratos.length} contrato(s)</span></div>
          <div className="cartao-igq"><span className="lista-sub">Competência mais recente</span><strong className="igq-numero">{ultimo ? `${ultimo.slice(5, 7)}/${ultimo.slice(0, 4)}` : "—"}</strong><span>validada</span></div>
          <div className="cartao-igq"><span className="lista-sub">Alertas de atenção</span><strong className="igq-numero">{al.filter((a) => a.gravidade === "alta").length}</strong><span>{al.length} sinal(is) no total</span></div>
        </div>
        {comDado.size === 0 && (
          <Aviso tipo="info" titulo="Ainda não há dado validado no período">
            O painel se alimenta só de trimestres validados na <Link to="/fiscalizacao">Fiscalização CTAI</Link> (lançados ou importados de pareceres em PDF).
          </Aviso>
        )}
      </section>

      {rk.length > 0 && (
        <section className="painel">
          <h2>Ranking</h2>
          <p className="nota">IGQ médio do último trimestre completo e validado de cada unidade, comparado só entre serviços do mesmo tipo. A faixa mostra o % do valor global que esse IGQ paga.</p>
          {rk.map((g) => (
            <div key={g.grupo} className="grupo-ranking">
              <h3>{g.grupo}</h3>
              <table className="dados">
                <thead><tr><th>#</th><th>Unidade</th><th>Trimestre</th><th>{g.posicoes[0].regime === "igq" ? "IGQ médio" : "% cumprido"}</th><th aria-hidden="true"></th>{g.posicoes[0].regime === "igq" && <th>Meses</th>}</tr></thead>
                <tbody>
                  {g.posicoes.map((x, i) => (
                    <tr key={x.contrato.id}>
                      <td>{i + 1}º</td>
                      <td><Link to={`/monitoramento/${x.contrato.id}`}>{x.contrato.unidade?.sigla || x.contrato.unidade?.nome}</Link><div className="lista-sub">{x.contrato.oss?.nome}</div></td>
                      <td>{x.trimestre}º/{x.ano}</td>
                      <td className="num">{x.nota.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}{x.regime === "por_indicador" ? "%" : ""}</td>
                      <td style={{ width: "30%" }}><div className="barra-fundo"><div className="barra" style={{ width: `${Math.min(100, x.nota)}%` }} /></div></td>
                      {x.regime === "igq" && <td className="lista-sub">{x.meses.map((m) => m.toLocaleString("pt-BR")).join(" · ")}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      )}

      <section className="painel">
        <h2>Alertas e sinais</h2>
        <div className="cab-form">
          <select aria-label="Tipo de alerta" value={filtroAlerta} onChange={(e) => setFiltroAlerta(e.target.value as TipoAlerta | "")}>
            <option value="">Todos os tipos ({al.length})</option>
            {(Object.keys(TIPOS_ALERTA) as TipoAlerta[]).map((t) => {
              const n = al.filter((a) => a.tipo === t).length;
              return n ? <option key={t} value={t}>{TIPOS_ALERTA[t].rotulo} ({n})</option> : null;
            })}
          </select>
          {filtroAlerta && <span className="nota">Regra: {TIPOS_ALERTA[filtroAlerta].regra}</span>}
        </div>
        {visiveis.length === 0 ? <p className="nota">Nenhum alerta no período.</p> : (
          <ul className="lista-alertas">
            {visiveis.slice(0, todos ? undefined : 12).map((a, i) => (
              <li key={i}>
                <div className="alerta-cab">
                  <Selo tipo={GRAV[a.gravidade].s}>{GRAV[a.gravidade].r}</Selo>
                  <span className="lista-sub">{TIPOS_ALERTA[a.tipo].rotulo}</span>
                </div>
                <strong>{a.contrato_id ? <Link to={`/monitoramento/${a.contrato_id}`}>{a.titulo}</Link> : a.titulo}</strong>
                <span className="nota">{a.detalhe}</span>
              </li>
            ))}
          </ul>
        )}
        {!todos && visiveis.length > 12 && <button className="botao" onClick={() => setTodos(true)}>Mostrar todos ({visiveis.length})</button>}
        <details className="regras">
          <summary>Como os alertas são gerados</summary>
          <ul>{(Object.keys(TIPOS_ALERTA) as TipoAlerta[]).map((t) => <li key={t}><strong>{TIPOS_ALERTA[t].rotulo}:</strong> {TIPOS_ALERTA[t].regra}</li>)}</ul>
        </details>
      </section>

      {filtrado.contratos.some((c) => comDado.has(c.id)) && (
        <section className="painel">
          <h2>Unidades</h2>
          <div className="lista-unidades">
            {filtrado.contratos.filter((c) => comDado.has(c.id)).map((c) => (
              <Link key={c.id} to={`/monitoramento/${c.id}`} className="cartao-unidade">
                <strong>{c.unidade?.sigla || c.unidade?.nome}</strong>
                <span className="lista-sub">{c.unidade?.nome} · {c.oss?.nome}</span>
                <span className="lista-sub">{al.filter((a) => a.contrato_id === c.id).length} alerta(s)</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
