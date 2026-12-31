import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { carregarContratos, dataBr, type ContratoResumo } from "../lib/contratos";
import { nomesUsuarios } from "../lib/catalogo";
import { STATUS_TRIMESTRE, nomeMes, rotuloTrimestre } from "../lib/apuracao";
import { carregarTrimestre, type DadosTrimestre } from "../lib/fiscalizacao";
import { apontamentos, dadosDoParecer, formatar, igqDoTrimestre, mesesDe, mudancas, producaoDaLinha, sugerirConsideracoes } from "../lib/trimestre";
import { montarParecer, type TextosParecer } from "../lib/parecer";
import { baixar } from "../lib/anexo";
import { dataHora } from "../lib/util";
import Lancamento from "../components/Lancamento";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

type Aba = "lancamento" | "conferencia" | "parecer" | "historico";

const CAMPOS_TEXTO: { k: keyof TextosParecer; rotulo: string; ajuda: string; linhas: number }[] = [
  { k: "identificacao", rotulo: "3. Identificação (complemento)", ajuda: "CNPJ, qualificação, prorrogação, endereço, perfil assistencial, repasse mensal. Passa para o próximo trimestre.", linhas: 5 },
  { k: "analise_producao", rotulo: "5.1 Observações da produção valorada", ajuda: "Vai logo abaixo do Quadro de produção.", linhas: 3 },
  { k: "analise_acompanhamento", rotulo: "5.2 Observações da produção sem valoração", ajuda: "", linhas: 2 },
  { k: "analise_qualidade", rotulo: "5.3 Observações dos indicadores de qualidade", ajuda: "", linhas: 3 },
  { k: "financeiro", rotulo: "7. Informações financeiras", ajuda: "Repasses, prestação de contas. Valores em R$ entram aqui, escritos pela CTAI.", linhas: 4 },
  { k: "cma", rotulo: "8. Considerações sobre o parecer da CMA", ajuda: "", linhas: 3 },
  { k: "consideracoes", rotulo: "9. Considerações finais", ajuda: "Um item por linha, começando com “- ”. Use “Sugerir” para partir dos resultados.", linhas: 6 },
  { k: "membros", rotulo: "Membros da CTAI (assinaturas)", ajuda: "Um por linha: Nome – Matrícula. Passa para o próximo trimestre.", linhas: 4 },
];

export default function Trimestre() {
  const { id } = useParams();
  const { perfil } = useSessao();
  const editor = pode(perfil?.acessos ?? {}, "fiscalizacao", "edicao");
  const [d, setD] = useState<DadosTrimestre | null>(null);
  const [contrato, setContrato] = useState<ContratoResumo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("lancamento");
  const [rodada, setRodada] = useState(0);
  const [pendencias, setPendencias] = useState<string[] | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const aviso = (useLocation().state as { msg?: string } | null)?.msg;

  const recarregar = useCallback(async () => {
    if (!id) return;
    try {
      const x = await carregarTrimestre(id);
      setD(x);
      setRodada((r) => r + 1);
      const p = await supabase.rpc("pendencias_trimestre", { p_trimestre: id });
      setPendencias(p.error ? null : ((p.data ?? []) as string[]));
      setNomes(await nomesUsuarios([x.t.validado_por]));
      if (!contrato) {
        const cs = await carregarContratos();
        setContrato(cs.find((c) => c.id === x.t.contrato_id) ?? null);
      }
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [id, contrato]);

  useEffect(() => {
    void recarregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (erro && !d) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!d) return <Carregando />;

  const s = STATUS_TRIMESTRE[d.t.status];
  const travado = d.t.status === "validado";
  const podeEditar = editor && !travado;
  const nomeUnidade = contrato?.unidade?.nome ?? "Unidade";

  return (
    <>
      <p className="nota"><Link to="/fiscalizacao">← Fiscalização CTAI</Link></p>
      <Cabecalho titulo={`${nomeUnidade} · ${rotuloTrimestre(d.t.ano, d.t.trimestre)}`} sub={`Contrato ${contrato?.numero ?? ""} · ${contrato?.oss?.nome ?? ""}`}>
        <Selo tipo={s.selo}>{s.rotulo}</Selo>
      </Cabecalho>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      {travado && (
        <Aviso tipo="ok" titulo={`Validado · Parecer Técnico CTAI n.º ${d.t.numero_parecer ?? "—"}`}>
          Em {d.t.validado_em ? dataHora(d.t.validado_em) : "—"} por {nomes[d.t.validado_por ?? ""] ?? "—"}.
          {d.t.versao > 1 && ` Esta é a ${d.t.versao - 1}ª retificação.`} Os lançamentos estão travados.
        </Aviso>
      )}
      {d.t.status === "em_retificacao" && (
        <Aviso tipo="alerta" titulo="Em retificação">
          Motivo: {d.t.justificativa_retificacao}. Corrija o que for preciso e valide de novo: o parecer sai com o quadro “Onde se lê / Leia-se”.
        </Aviso>
      )}
      {aviso && <Aviso tipo="ok">{aviso}</Aviso>}
      {(d.importados?.length ?? 0) > 0 && (
        <Aviso tipo="info" titulo="Lançamentos importados de parecer em PDF">
          {d.importados!.map((p, i) => (
            <span key={p.id}>
              {i > 0 && "; "}
              {p.link_sei ? <a href={p.link_sei} target="_blank" rel="noreferrer">{p.arquivo_nome}</a> : p.arquivo_nome}
              {p.numero_parecer && ` (Parecer ${p.numero_parecer})`} em {dataHora(p.importado_em)}
            </span>
          ))}
          . Para validar, use o número do parecer original.
        </Aviso>
      )}
      {d.linhas.length === 0 && (
        <Aviso tipo="alerta" titulo="Nada a lançar">
          Nenhum quadro de indicadores contratual valia nestes meses. Formalize o quadro no <Link to={`/acervo/${d.t.contrato_id}`}>Acervo</Link>.
        </Aviso>
      )}

      <Entregas d={d} podeEditar={podeEditar} aoSalvar={recarregar} />

      <nav className="abas" aria-label="Etapas do trimestre">
        {(
          [
            ["lancamento", "1. Lançamento"],
            ["conferencia", `2. Conferência${pendencias?.length ? ` (${pendencias.length})` : ""}`],
            ["parecer", "3. Parecer e validação"],
            ["historico", "Histórico"],
          ] as [Aba, string][]
        ).map(([k, r]) => (
          <button key={k} className={aba === k ? "ativa" : ""} onClick={() => setAba(k)}>{r}</button>
        ))}
      </nav>

      {aba === "lancamento" && <Lancamento d={d} podeEditar={podeEditar} aoSalvar={recarregar} />}
      {aba === "conferencia" && <Conferencia d={d} pendencias={pendencias} />}
      {aba === "parecer" && (
        <Parecer key={rodada} d={d} contrato={contrato} editor={editor} pendencias={pendencias ?? []} aoMudar={recarregar} />
      )}
      {aba === "historico" && <Historico d={d} />}
    </>
  );
}

function Entregas({ d, podeEditar, aoSalvar }: { d: DadosTrimestre; podeEditar: boolean; aoSalvar: () => Promise<void> }) {
  const [erro, setErro] = useState<string | null>(null);
  async function gravar(competencia: string, data: string) {
    setErro(null);
    const r = data
      ? await supabase.from("entregas").upsert({ contrato_id: d.t.contrato_id, competencia, data_entrega: data }, { onConflict: "contrato_id,competencia" })
      : await supabase.from("entregas").delete().eq("contrato_id", d.t.contrato_id).eq("competencia", competencia);
    if (r.error) setErro(mensagemErro(r.error));
    await aoSalvar();
  }
  return (
    <section className="painel">
      <h2>Entrega dos relatórios mensais</h2>
      <div className="grade-entregas">
        {mesesDe(d).map((m) => {
          const e = d.entregas[m];
          const prazo = d.prazos[m];
          const atraso = e?.data_entrega && prazo ? Math.round((Date.parse(e.data_entrega) - Date.parse(prazo)) / 86400000) : null;
          return (
            <div key={m} className="entrega">
              <strong>{nomeMes(m, true)}</strong>
              <span className="lista-sub">Prazo: {prazo ? dataBr(prazo) : "—"}</span>
              <input
                type="date" aria-label={`Entrega do relatório de ${nomeMes(m)}`} defaultValue={e?.data_entrega ?? ""} disabled={!podeEditar}
                onBlur={(ev) => { if ((ev.target.value || null) !== (e?.data_entrega ?? null)) void gravar(m, ev.target.value); }}
              />
              {atraso === null ? <Selo tipo="neutro">sem registro</Selo> : atraso > 0 ? <Selo tipo="alerta">{atraso} dia(s) de atraso</Selo> : <Selo tipo="ok">no prazo</Selo>}
            </div>
          );
        })}
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
    </section>
  );
}

function Conferencia({ d, pendencias }: { d: DadosTrimestre; pendencias: string[] | null }) {
  const igq = igqDoTrimestre(d);
  const prod = d.linhas.filter((l) => l.tipo === "producao");
  const ap = apontamentos(d);
  return (
    <div className="pilha">
      <Aviso tipo="info">A conferência usa o que já foi salvo. Salve os lançamentos antes de conferir.</Aviso>
      <section className="painel">
        <h2>Pendências para validar</h2>
        {pendencias === null ? <Carregando /> : pendencias.length === 0 ? <Aviso tipo="ok">Tudo lançado.</Aviso> : (
          <ul className="lista-pendencias">{pendencias.map((p, i) => <li key={i}>{p}</li>)}</ul>
        )}
      </section>

      {prod.length > 0 && (
        <section className="painel">
          <h2>Produção valorada no trimestre</h2>
          <div className="tabela-rolagem">
            <table className="dados">
              <thead><tr><th>Linha</th><th>Meta</th><th>Produção</th><th>% alcançado</th><th>Repasse</th><th>Situação</th><th>Excedente</th></tr></thead>
              <tbody>
                {prod.map((l) => {
                  const p = producaoDaLinha(d, l);
                  return (
                    <tr key={l.chave}>
                      <td>{l.nome}{l.item.urgencia_emergencia && <div className="lista-sub">urgência e emergência</div>}</td>
                      <td>{formatar(p.metaTrimestre, 0)}{p.meses < 3 && <div className="lista-sub">{p.meses} mês(es) na conta</div>}</td>
                      <td>{formatar(p.total, 0)}</td>
                      <td>{p.percentual === null ? "—" : `${formatar(p.percentual)}%`}</td>
                      <td>{p.pago === null ? "—" : `${formatar(p.pago)}% de ${formatar(p.maximo)}%`}</td>
                      <td>
                        {p.percentual === null ? "—" : p.cumprida ? <Selo tipo="ok">Meta cumprida</Selo> : <Selo tipo="alerta">Meta não cumprida</Selo>}
                        {p.compensavel && p.percentual !== null && <div className="lista-sub">compensável (art. 15-A)</div>}
                      </td>
                      <td>{p.excedente ? formatar(p.excedente, 0) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {igq.length > 0 && (
        <section className="painel">
          <h2>Índice Global de Qualidade</h2>
          <div className="grade-igq">
            {igq.map((g) => (
              <div key={g.mes} className="cartao-igq">
                <span className="lista-sub">{nomeMes(g.mes, true)}</span>
                <strong className="igq-numero">{formatar(g.pontos)}</strong>
                <span>{g.pago === null ? `faltam ${g.esperados - g.lancados} lançamento(s)` : `${formatar(g.pago)}% do valor global (máx. ${formatar(g.maximo)}%)`}</span>
              </div>
            ))}
          </div>
          <div className="tabela-rolagem">
            <table className="dados">
              <thead><tr><th>Indicador</th>{mesesDe(d).map((m) => <th key={m}>{nomeMes(m, true)}</th>)}</tr></thead>
              <tbody>
                {d.linhas.filter((l) => l.categoria === "igq").map((l) => (
                  <tr key={l.chave}>
                    <td>{l.nome}<div className="lista-sub">até {formatar(l.componente?.pontos_max)} pts</div></td>
                    {mesesDe(d).map((m) => {
                      const r = d.resultados.find((x) => l.porMes[m] && x.quadro_item_id === l.porMes[m]!.quadro_item_id && x.componente_id === (l.porMes[m]!.componente?.id ?? null) && x.competencia === m);
                      return <td key={m}>{r ? `${formatar(r.pontos ?? 0)} pts` : "—"}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="painel">
        <h2>Apontamentos de desconto</h2>
        {ap.length ? <ul className="lista-pendencias">{ap.map((a, i) => <li key={i}>{a}</li>)}</ul> : <p>Nenhum apontamento com os lançamentos atuais.</p>}
        <p className="nota">Os valores em R$ e a compensação entre trimestres entram na fase de Descontos.</p>
      </section>
    </div>
  );
}

function Parecer({ d, contrato, editor, pendencias, aoMudar }: {
  d: DadosTrimestre; contrato: ContratoResumo | null; editor: boolean; pendencias: string[]; aoMudar: () => Promise<void>;
}) {
  const travado = d.t.status === "validado";
  const [textos, setTextos] = useState<TextosParecer & { numero_previsto?: string }>(d.t.textos);
  const [sujo, setSujo] = useState(false);
  const [msg, setMsg] = useState<{ tipo: "ok" | "erro"; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [justificativa, setJustificativa] = useState("");
  const numero = travado ? d.t.numero_parecer ?? "" : textos.numero_previsto ?? d.t.numero_parecer ?? "";

  const html = useMemo(() => {
    const dados = dadosDoParecer(
      { ...d, t: { ...d.t, textos } },
      { unidade: contrato?.unidade?.nome ?? "", oss: contrato?.oss?.nome ?? "", contrato: contrato?.numero ?? "" },
      numero,
      d.t.status === "em_retificacao" || d.t.versao > 1,
    );
    return montarParecer(dados);
  }, [d, textos, contrato, numero]);

  const mudar = (k: string, v: string) => {
    setTextos((t) => ({ ...t, [k]: v }));
    setSujo(true);
    setMsg(null);
  };

  async function salvarTextos() {
    setOcupado(true);
    const r = await supabase.from("trimestres").update({ textos }).eq("id", d.t.id);
    setOcupado(false);
    if (r.error) return setMsg({ tipo: "erro", texto: mensagemErro(r.error) });
    setSujo(false);
    setMsg({ tipo: "ok", texto: "Textos do parecer salvos." });
  }

  async function validar() {
    if (!numero.trim()) return setMsg({ tipo: "erro", texto: "Informe o número do parecer." });
    if (!window.confirm(`Validar o ${rotuloTrimestre(d.t.ano, d.t.trimestre)} com o Parecer n.º ${numero}? Depois disso, correções só por retificação.`)) return;
    setOcupado(true);
    if (sujo) {
      const r0 = await supabase.from("trimestres").update({ textos }).eq("id", d.t.id);
      if (r0.error) {
        setOcupado(false);
        return setMsg({ tipo: "erro", texto: mensagemErro(r0.error) });
      }
    }
    const r = await supabase.rpc("validar_trimestre", { p_trimestre: d.t.id, p_numero_parecer: numero });
    setOcupado(false);
    if (r.error) return setMsg({ tipo: "erro", texto: mensagemErro(r.error) });
    await aoMudar();
  }

  async function retificar() {
    if (!justificativa.trim()) return setMsg({ tipo: "erro", texto: "Explique o motivo da retificação." });
    setOcupado(true);
    const r = await supabase.rpc("abrir_retificacao", { p_trimestre: d.t.id, p_justificativa: justificativa });
    setOcupado(false);
    if (r.error) return setMsg({ tipo: "erro", texto: mensagemErro(r.error) });
    await aoMudar();
  }

  const nomeArquivo = `Parecer_CTAI_${(contrato?.unidade?.sigla || contrato?.unidade?.nome || "unidade").replace(/\W+/g, "_")}_${d.t.trimestre}T${d.t.ano}`;

  function imprimir() {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(html);
    w.document.close();
    w.focus();
    w.print();
  }

  return (
    <div className="parecer-layout">
      <section className="painel">
        <h2>Textos da CTAI</h2>
        <Campo rotulo="Número do parecer técnico" id="num-parecer" ajuda="Exemplo: 223/2026. Fica gravado na validação.">
          <input id="num-parecer" value={numero} disabled={travado || !editor} onChange={(e) => mudar("numero_previsto", e.target.value)} />
        </Campo>
        {CAMPOS_TEXTO.map((c) => (
          <Campo key={c.k} rotulo={c.rotulo} id={`tx-${c.k}`} ajuda={c.ajuda || undefined}>
            <textarea id={`tx-${c.k}`} rows={c.linhas} value={textos[c.k] ?? ""} disabled={travado || !editor} onChange={(e) => mudar(c.k, e.target.value)} />
            {c.k === "consideracoes" && !travado && editor && (
              <button className="botao-link" onClick={() => mudar("consideracoes", [textos.consideracoes?.trim(), sugerirConsideracoes(d)].filter(Boolean).join("\n"))}>
                Sugerir a partir dos resultados
              </button>
            )}
          </Campo>
        ))}
        {editor && !travado && (
          <div className="cab-form">
            <button className="botao" disabled={!sujo || ocupado} onClick={salvarTextos}>Salvar textos</button>
            {sujo && <span className="nota">alterações não salvas</span>}
          </div>
        )}

        {editor && !travado && (
          <div className="painel-aprovacao">
            <strong>Validar o trimestre</strong>
            {pendencias.length > 0 ? (
              <Aviso tipo="alerta">Ainda há {pendencias.length} pendência(s). Veja a aba Conferência.</Aviso>
            ) : (
              <span>Tudo lançado. A validação trava os resultados e guarda uma fotografia desta versão.</span>
            )}
            <button className="botao primario" disabled={ocupado || pendencias.length > 0} onClick={validar}>
              {d.t.status === "em_retificacao" ? "Validar a retificação" : "Validar trimestre"}
            </button>
          </div>
        )}
        {editor && travado && (
          <div className="painel-aprovacao">
            <strong>Retificar</strong>
            <span>Reabre os lançamentos. O parecer da retificação mostra o que mudou (“Onde se lê / Leia-se”).</span>
            <textarea rows={2} placeholder="Motivo da retificação" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} />
            <button className="botao perigo" disabled={ocupado} onClick={retificar}>Abrir retificação</button>
          </div>
        )}
        {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      </section>

      <section className="painel">
        <div className="cab-form">
          <h2 style={{ marginRight: "auto" }}>Prévia do parecer</h2>
          <button className="botao primario" onClick={() => baixar(html, nomeArquivo, "doc")}>Baixar Word (.doc)</button>
          <button className="botao" onClick={() => baixar(html, nomeArquivo, "html")}>Baixar .html</button>
          <button className="botao" onClick={imprimir}>Imprimir / PDF</button>
        </div>
        <p className="nota">Antes da validação o documento sai marcado como MINUTA. Confira e ajuste no Word antes de levar ao SEI.</p>
        <iframe className="previa-parecer" title="Prévia do parecer" srcDoc={html} />
      </section>
    </div>
  );
}

function Historico({ d }: { d: DadosTrimestre }) {
  const [nomes, setNomes] = useState<Record<string, string>>({});
  useEffect(() => {
    void supabase
      .from("trimestre_versoes").select("validado_por").eq("trimestre_id", d.t.id)
      .then(async (r) => setNomes(await nomesUsuarios(((r.data ?? []) as { validado_por: string }[]).map((x) => x.validado_por))));
  }, [d.t.id]);
  const muda = d.t.status === "em_retificacao" || d.t.versao > 1 ? mudancas(d) : [];
  return (
    <div className="pilha">
      <section className="painel">
        <h2>Validações</h2>
        {d.versoes.length === 0 ? <p>Ainda não validado.</p> : (
          <table className="dados">
            <thead><tr><th>Versão</th><th>Parecer</th><th>Validado em</th><th>Lançamentos</th></tr></thead>
            <tbody>
              {d.versoes.map((v) => (
                <tr key={v.versao}>
                  <td>{v.versao === 1 ? "Original" : `${v.versao - 1}ª retificação`}</td>
                  <td>{v.numero_parecer ?? "—"}</td>
                  <td>{dataHora(v.validado_em)}</td>
                  <td>{v.resultados.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {Object.keys(nomes).length > 0 && <p className="nota">Validado por: {[...new Set(Object.values(nomes))].join(", ")}</p>}
      </section>
      {(d.t.status === "em_retificacao" || d.t.versao > 1) && (
        <section className="painel">
          <h2>Onde se lê / Leia-se</h2>
          {d.t.justificativa_retificacao && <p><strong>Motivo:</strong> {d.t.justificativa_retificacao}</p>}
          {muda.length === 0 ? <p>Nenhum resultado mudou até agora.</p> : (
            <table className="dados">
              <thead><tr><th>Item</th><th>Onde se lê</th><th>Leia-se</th></tr></thead>
              <tbody>{muda.map((m, i) => <tr key={i}><td>{m.item}</td><td>{m.onde}</td><td>{m.leia}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      )}
    </div>
  );
}
