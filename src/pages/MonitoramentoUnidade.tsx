import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { mensagemErro } from "../lib/supabase";
import { alertas, carregarPainel, formatarValor, igqMensal, mesCurto, mesesAte, TIPOS_ALERTA, type Estado, type Painel, type Serie, type TipoSerie } from "../lib/monitoramento";
import GraficoLinha from "../components/Grafico";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";

const ESTADOS: Record<Estado, { r: string; icone: string }> = {
  ok: { r: "Cumprida", icone: "✓" },
  parcial: { r: "Parcial", icone: "!" },
  ruim: { r: "Não cumprida", icone: "✕" },
  imp: { r: "Impossibilitado de análise", icone: "✕" },
  susp: { r: "Análise suspensa", icone: "–" },
  neutro: { r: "Sem meta para comparar", icone: "" },
};
const GRUPOS: { tipo: TipoSerie[]; titulo: string }[] = [
  { tipo: ["taxa", "envio"], titulo: "Qualidade" },
  { tipo: ["producao"], titulo: "Produção valorada (% da meta mensal)" },
  { tipo: ["acompanhamento"], titulo: "Produção sem valoração" },
];
const GRAV = { alta: "erro", media: "alerta", info: "info" } as const;

export default function MonitoramentoUnidade() {
  const { contratoId } = useParams();
  const [periodo, setPeriodo] = useState(12);
  const [p, setP] = useState<Painel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [verTabela, setVerTabela] = useState(false);
  const [todos, setTodos] = useState(false);
  const meses = useMemo(() => mesesAte(new Date(), periodo), [periodo]);

  useEffect(() => {
    if (!contratoId) return;
    setP(null);
    carregarPainel(meses[0], contratoId).then(setP).catch((e) => setErro(mensagemErro(e)));
  }, [contratoId, meses]);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!p) return <Carregando />;
  const c = p.contratos.find((x) => x.id === contratoId);
  const series = p.series.filter((s) => s.contrato_id === contratoId);
  const igq = igqMensal(p, contratoId!);
  const al = alertas({ ...p, contratos: p.contratos.filter((x) => x.id === contratoId) }).filter((a) => a.contrato_id === contratoId || (a.indicador_id && series.some((s) => s.indicador_id === a.indicador_id) && a.contrato_id === null));
  // só os meses com algum dado, a partir do primeiro
  const primeiro = meses.findIndex((m) => series.some((s) => s.meses.some((x) => x.competencia === m)));
  const colunas = primeiro < 0 ? [] : meses.slice(primeiro);
  const escolhida = series.find((s) => s.chave === sel) ?? null;

  return (
    <>
      <p className="nota"><Link to="/monitoramento">← Monitoramento</Link></p>
      <Cabecalho titulo={c?.unidade?.nome ?? "Unidade"} sub={`Contrato ${c?.numero ?? ""} · ${c?.oss?.nome ?? ""} · só dado validado`}>
        <select aria-label="Período" value={periodo} onChange={(e) => setPeriodo(Number(e.target.value))}>
          <option value={12}>Últimos 12 meses</option>
          <option value={24}>Últimos 24 meses</option>
          <option value={36}>Últimos 36 meses</option>
        </select>
      </Cabecalho>

      {series.length === 0 && <Aviso tipo="info">Nenhum trimestre validado desta unidade no período.</Aviso>}

      {igq.length > 0 && (
        <section className="painel">
          <GraficoLinha
            titulo="Índice Global de Qualidade por mês"
            yMin={0}
            yMax={100}
            pontos={colunas.map((m) => {
              const g = igq.find((x) => x.competencia === m);
              return { x: m, y: g?.pontos ?? null, rotuloX: mesCurto(m), dica: g ? `IGQ ${g.pontos.toLocaleString("pt-BR")} · paga ${g.pago ?? "—"}% do valor global` : "sem dado validado" };
            })}
            referencias={(igq[igq.length - 1]?.tabela ?? []).filter((f) => f.de !== null && f.de > 0).map((f) => ({ y: f.de!, rotulo: `${f.de} → ${f.pontos}%` }))}
          />
        </section>
      )}

      {al.length > 0 && (
        <section className="painel">
          <h2>Alertas</h2>
          <ul className="lista-alertas">
            {al.slice(0, todos ? undefined : 8).map((a, i) => (
              <li key={i}>
                <div className="alerta-cab"><Selo tipo={GRAV[a.gravidade]}>{TIPOS_ALERTA[a.tipo].rotulo}</Selo></div>
                <strong>{a.serie ? <button className="botao-link" onClick={() => setSel(a.serie!)}>{a.titulo}</button> : a.titulo}</strong>
                <span className="nota">{a.detalhe}</span>
              </li>
            ))}
          </ul>
          {!todos && al.length > 8 && <button className="botao" onClick={() => setTodos(true)}>Mostrar todos ({al.length})</button>}
        </section>
      )}

      {series.length > 0 && (
        <section className="painel">
          <h2>Semáforo mês a mês</h2>
          <div className="legenda">
            {(["ok", "parcial", "ruim", "imp", "susp"] as Estado[]).map((e) => <span key={e}><i className={`sem sem-${e}`}>{ESTADOS[e].icone}</i>{ESTADOS[e].r}</span>)}
          </div>
          <p className="nota">Clique numa linha para ver a série. Na qualidade com pontos, “parcial” é pontuação abaixo da máxima.</p>
          <div className="tabela-rolagem">
            <table className="semaforo">
              <thead><tr><th>Indicador</th>{colunas.map((m) => <th key={m}>{mesCurto(m)}</th>)}</tr></thead>
              <tbody>
                {GRUPOS.map((g) => {
                  const ss = series.filter((s) => g.tipo.includes(s.tipo));
                  if (!ss.length) return null;
                  return [
                    <tr key={g.titulo} className="grupo"><td colSpan={colunas.length + 1}>{g.titulo}</td></tr>,
                    ...ss.map((s) => (
                      <tr key={s.chave} className={sel === s.chave ? "selecionada" : ""} onClick={() => setSel(s.chave)} tabIndex={0} onKeyDown={(e) => e.key === "Enter" && setSel(s.chave)}>
                        <th scope="row">{s.nome}{s.componente?.meta_texto && <small>{s.componente.meta_texto}</small>}</th>
                        {colunas.map((m) => {
                          const x = s.meses.find((y) => y.competencia === m);
                          if (!x) return <td key={m} className="sem sem-vazio" title="sem dado validado" />;
                          const pct = s.tipo === "producao" && x.valor !== null && x.meta_mensal ? `${Math.round((x.valor / x.meta_mensal) * 100)}%` : null;
                          return (
                            <td key={m} className={`sem sem-${x.estado}${s.quebras.includes(m) ? " quebra" : ""}`} title={`${mesCurto(m)}: ${formatarValor(s, x)}${x.pontos !== null && s.categoria === "igq" ? ` · ${x.pontos} pts` : ""} · ${ESTADOS[x.estado].r}${s.quebras.includes(m) ? " · nova versão da ficha" : ""}`}>
                              {pct ?? formatarValor(s, x)}
                            </td>
                          );
                        })}
                      </tr>
                    )),
                  ];
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {escolhida && <SerieDetalhe s={escolhida} colunas={colunas} verTabela={verTabela} setVerTabela={setVerTabela} />}
    </>
  );
}

function SerieDetalhe({ s, colunas, verTabela, setVerTabela }: { s: Serie; colunas: string[]; verTabela: boolean; setVerTabela: (v: boolean) => void }) {
  const c = s.componente;
  const refs = s.tipo === "producao"
    ? s.meses.length ? [{ y: s.meses[s.meses.length - 1].meta_mensal ?? 0, rotulo: "meta mensal" }] : []
    : c?.tipo_regra === "tudo_ou_nada" && c.valor !== null ? [{ y: c.valor, rotulo: `meta ${c.operador} ${c.valor.toLocaleString("pt-BR")}` }] : [];
  return (
    <section className="painel" id="serie">
      <div className="cab-form">
        <h2 style={{ marginRight: "auto" }}>{s.nome}</h2>
        <button className="botao" onClick={() => setVerTabela(!verTabela)}>{verTabela ? "Ver gráfico" : "Ver tabela"}</button>
      </div>
      <p className="nota">{s.unidade}{c?.meta_texto ? ` · meta: ${c.meta_texto}` : ""}{s.quebras.length ? ` · a ficha mudou em ${s.quebras.map(mesCurto).join(", ")}` : ""}</p>
      {s.tipo === "envio" || s.tipo === "acompanhamento" ? null : !verTabela ? (
        <GraficoLinha
          titulo={`${s.nome} por mês`}
          pontos={colunas.map((m) => {
            const x = s.meses.find((y) => y.competencia === m);
            const y = x && x.situacao === "apurado" ? x.valor : null;
            return {
              x: m, y, rotuloX: mesCurto(m),
              dica: x ? `${formatarValor(s, x)}${x.numerador !== null ? ` (${x.numerador.toLocaleString("pt-BR")} ÷ ${x.denominador?.toLocaleString("pt-BR")})` : ""}${x.pontos !== null && s.categoria === "igq" ? ` · ${x.pontos} pts` : ""}` : "sem dado validado",
            };
          })}
          referencias={refs}
          quebras={s.quebras}
        />
      ) : null}
      {(verTabela || s.tipo === "envio" || s.tipo === "acompanhamento") && (
        <div className="tabela-rolagem">
          <table className="dados">
            <thead><tr><th>Mês</th><th>Numerador</th><th>Denominador</th><th>Resultado</th>{s.categoria === "igq" && <th>Pontos</th>}<th>Situação</th></tr></thead>
            <tbody>
              {s.meses.map((x) => (
                <tr key={x.competencia}>
                  <td>{mesCurto(x.competencia)}{s.quebras.includes(x.competencia) && <Selo tipo="info">nova ficha</Selo>}</td>
                  <td className="num">{x.numerador?.toLocaleString("pt-BR") ?? "—"}</td>
                  <td className="num">{x.denominador?.toLocaleString("pt-BR") ?? "—"}</td>
                  <td className="num">{formatarValor(s, x)}</td>
                  {s.categoria === "igq" && <td className="num">{x.pontos ?? "—"}</td>}
                  <td>{ESTADOS[x.estado].r}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
