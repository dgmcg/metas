import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { CATEGORIAS, FUNCOES, STATUS, numeroBr, type Categoria, type Decisao, type Grupo } from "../lib/fichas";
import { carregarAprovadores, carregarCatalogo, type Aprovador, type LinhaCatalogo } from "../lib/catalogo";
import { dataCurta } from "../lib/util";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

type Aba = "indicadores" | "aprovacao" | "grupos";

export default function Catalogo() {
  const { perfil } = useSessao();
  const editar = pode(perfil?.acessos ?? {}, "modelagem", "edicao");
  const minhasFuncoes = perfil?.funcoes ?? [];
  const [aba, setAba] = useState<Aba>("indicadores");
  const [dados, setDados] = useState<{ grupos: Grupo[]; linhas: LinhaCatalogo[]; decisoes: Decisao[] } | null>(null);
  const [aprovadores, setAprovadores] = useState<Aprovador[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [d, a] = await Promise.all([carregarCatalogo(), carregarAprovadores()]);
      setDados(d);
      setAprovadores(a);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const emAprovacao = (dados?.linhas ?? []).filter((l) => l.aberta?.status === "em_aprovacao");
  const minhaVez = emAprovacao.filter((l) => {
    const decididas = (dados?.decisoes ?? []).filter((d) => d.versao_id === l.aberta!.id && d.rodada === l.aberta!.rodada);
    if (decididas.some((d) => d.usuario_id === perfil?.id)) return false;
    return minhasFuncoes.some((f) => !decididas.some((d) => d.funcao === f));
  });

  return (
    <>
      <Cabecalho titulo="Catálogo de indicadores" sub="Cada indicador existe uma vez, com sua ficha técnica, meta e pontuação. Toda versão passa pela aprovação do Gerente de Processos e da Coordenação de Modelagem Técnica.">
        <Link className="botao" to="/modelagem/anexos">Gerar anexo técnico</Link>
        {editar && (
          <button className="botao primario" onClick={() => setNovo(true)}>
            Novo indicador
          </button>
        )}
      </Cabecalho>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {minhaVez.length > 0 && (
        <Aviso tipo="alerta" titulo={`${minhaVez.length} ficha(s) aguardando a sua aprovação`}>
          <button className="botao-link" onClick={() => setAba("aprovacao")}>Ver a lista</button>
        </Aviso>
      )}
      {aprovadores.length > 0 && <ResumoAprovadores aprovadores={aprovadores} />}
      {dados && aprovadores.length === 0 && (
        <Aviso tipo="alerta" titulo="Ninguém foi indicado para aprovar fichas">
          O administrador define o Gerente de Processos e a Coordenação de Modelagem Técnica em Administração › Usuários e acessos.
        </Aviso>
      )}

      {novo && dados && (
        <NovoIndicador grupos={dados.grupos} onCancelar={() => setNovo(false)} />
      )}

      <div className="abas" role="tablist">
        <button role="tab" aria-selected={aba === "indicadores"} className={aba === "indicadores" ? "ativa" : ""} onClick={() => setAba("indicadores")}>
          Indicadores
        </button>
        <button role="tab" aria-selected={aba === "aprovacao"} className={aba === "aprovacao" ? "ativa" : ""} onClick={() => setAba("aprovacao")}>
          Em aprovação {emAprovacao.length > 0 && <span className="contador">{emAprovacao.length}</span>}
        </button>
        <button role="tab" aria-selected={aba === "grupos"} className={aba === "grupos" ? "ativa" : ""} onClick={() => setAba("grupos")}>
          Grupos
        </button>
      </div>

      {!dados ? (
        <Carregando />
      ) : aba === "indicadores" ? (
        <ListaIndicadores dados={dados} />
      ) : aba === "aprovacao" ? (
        <ListaAprovacao linhas={emAprovacao} decisoes={dados.decisoes} minhaVez={new Set(minhaVez.map((l) => l.indicador.id))} />
      ) : (
        <Grupos grupos={dados.grupos} editar={editar} onMudou={carregar} />
      )}
    </>
  );
}

function ResumoAprovadores({ aprovadores }: { aprovadores: Aprovador[] }) {
  return (
    <p className="nota">
      Aprovam fichas:{" "}
      {(Object.keys(FUNCOES) as (keyof typeof FUNCOES)[]).map((f, i) => {
        const nomes = aprovadores.filter((a) => a.funcao === f).map((a) => a.nome);
        return (
          <span key={f}>
            {i > 0 && " · "}
            <strong>{FUNCOES[f]}</strong>: {nomes.length ? nomes.join(", ") : "ninguém indicado"}
          </span>
        );
      })}
    </p>
  );
}

function SituacaoLinha({ l }: { l: LinhaCatalogo }) {
  return (
    <span className="linha-selos">
      {l.vigente ? <Selo tipo="ok">v{l.vigente.versao} aprovada</Selo> : <Selo tipo="neutro">Sem versão aprovada</Selo>}
      {l.aberta && <Selo tipo={STATUS[l.aberta.status].selo}>v{l.aberta.versao} {STATUS[l.aberta.status].rotulo.toLowerCase()}</Selo>}
      {!l.indicador.ativo && <Selo tipo="erro">Inativo</Selo>}
    </span>
  );
}

function ListaIndicadores({ dados }: { dados: { grupos: Grupo[]; linhas: LinhaCatalogo[] } }) {
  const [busca, setBusca] = useState("");
  const [grupo, setGrupo] = useState("");
  const [situacao, setSituacao] = useState("");
  const [categoria, setCategoria] = useState("");

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return dados.linhas.filter((l) => {
      if (t && !`${l.indicador.codigo} ${l.indicador.nome_curto} ${l.vigente?.nome ?? ""} ${l.aberta?.nome ?? ""}`.toLowerCase().includes(t)) return false;
      if (grupo && l.indicador.grupo_id !== grupo) return false;
      if (categoria && l.indicador.categoria !== categoria) return false;
      if (situacao === "aprovada" && !l.vigente) return false;
      if (situacao === "sem_aprovada" && l.vigente) return false;
      if (situacao === "rascunho" && l.aberta?.status !== "rascunho") return false;
      if (situacao === "em_aprovacao" && l.aberta?.status !== "em_aprovacao") return false;
      return true;
    });
  }, [dados.linhas, busca, grupo, situacao, categoria]);

  const blocos = [...dados.grupos, null].map((g) => ({
    grupo: g,
    linhas: filtradas.filter((l) => (g ? l.indicador.grupo_id === g.id : !l.indicador.grupo_id)),
  })).filter((b) => b.linhas.length > 0);

  const totalVigente = filtradas.filter((l) => l.indicador.categoria === "igq").reduce((s, l) => s + (l.pontosVigente ?? 0), 0);
  const totalAberta = filtradas.filter((l) => l.indicador.categoria === "igq").reduce((s, l) => s + (l.pontosAberta ?? l.pontosVigente ?? 0), 0);

  return (
    <section className="painel">
      <div className="grade-filtros">
        <Campo rotulo="Buscar" id="cat-busca">
          <input id="cat-busca" type="search" placeholder="Código ou nome" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </Campo>
        <Campo rotulo="Grupo" id="cat-grupo">
          <select id="cat-grupo" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">Todos</option>
            {dados.grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Situação" id="cat-sit">
          <select id="cat-sit" value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="">Todas</option>
            <option value="aprovada">Com versão aprovada</option>
            <option value="sem_aprovada">Sem versão aprovada</option>
            <option value="rascunho">Com rascunho</option>
            <option value="em_aprovacao">Em aprovação</option>
          </select>
        </Campo>
        <Campo rotulo="Categoria" id="cat-cat">
          <select id="cat-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Todas</option>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <option key={c} value={c}>{CATEGORIAS[c]}</option>)}
          </select>
        </Campo>
      </div>

      <p className="nota">
        {filtradas.length} indicador(es). Pontos do IGQ nas versões aprovadas: <strong className="mono">{numeroBr(totalVigente)}</strong>
        {totalAberta !== totalVigente && <> · contando rascunhos e fichas em aprovação: <strong className="mono">{numeroBr(totalAberta)}</strong></>}
      </p>

      {blocos.length === 0 && <p className="nota">Nenhum indicador com esses filtros.</p>}
      {blocos.map((b) => (
        <div key={b.grupo?.id ?? "sem"} className="bloco-grupo">
          <h2>{b.grupo?.nome ?? "Sem grupo"}</h2>
          <div className="tabela-rolagem">
            <table className="dados">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Indicador</th>
                  <th>Pontos</th>
                  <th>Situação</th>
                  <th>Atualizado</th>
                </tr>
              </thead>
              <tbody>
                {b.linhas.map((l) => (
                  <tr key={l.indicador.id}>
                    <td className="mono">{l.indicador.codigo}</td>
                    <td>
                      <Link to={`/modelagem/${l.indicador.id}`}>{l.indicador.nome_curto}</Link>
                      {l.indicador.categoria !== "igq" && <div className="nota">{CATEGORIAS[l.indicador.categoria]}</div>}
                    </td>
                    <td className="mono">{numeroBr(l.pontosVigente ?? l.pontosAberta)}</td>
                    <td><SituacaoLinha l={l} /></td>
                    <td className="nota">{dataCurta((l.aberta ?? l.vigente)?.atualizado_em)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}

function ListaAprovacao({ linhas, decisoes, minhaVez }: { linhas: LinhaCatalogo[]; decisoes: Decisao[]; minhaVez: Set<string> }) {
  if (linhas.length === 0) return <section className="painel"><p className="nota">Nenhuma ficha em aprovação agora.</p></section>;
  return (
    <section className="painel">
      <div className="tabela-rolagem">
        <table className="dados">
          <thead>
            <tr>
              <th>Indicador</th>
              <th>Versão</th>
              <th>Enviada em</th>
              {(Object.keys(FUNCOES) as (keyof typeof FUNCOES)[]).map((f) => <th key={f}>{FUNCOES[f]}</th>)}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l) => {
              const v = l.aberta!;
              const ds = decisoes.filter((d) => d.versao_id === v.id && d.rodada === v.rodada);
              return (
                <tr key={v.id}>
                  <td>
                    <Link to={`/modelagem/${l.indicador.id}`}>{l.indicador.nome_curto}</Link>
                    {minhaVez.has(l.indicador.id) && <> <Selo tipo="alerta">Sua vez</Selo></>}
                  </td>
                  <td className="mono">v{v.versao}{v.rodada > 1 ? ` · ${v.rodada}ª rodada` : ""}</td>
                  <td className="nota">{dataCurta(v.enviado_em)}</td>
                  {(Object.keys(FUNCOES) as (keyof typeof FUNCOES)[]).map((f) => {
                    const d = ds.find((x) => x.funcao === f);
                    return <td key={f}>{d ? <Selo tipo="ok">Aprovou</Selo> : <Selo tipo="neutro">Pendente</Selo>}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function NovoIndicador({ grupos, onCancelar }: { grupos: Grupo[]; onCancelar: () => void }) {
  const navegar = useNavigate();
  const [nome, setNome] = useState("");
  const [grupo, setGrupo] = useState(grupos[0]?.id ?? "");
  const [categoria, setCategoria] = useState<Categoria>("igq");
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    setOcupado(true);
    const i = await supabase.from("indicadores").insert({ nome_curto: nome.trim(), grupo_id: grupo || null, categoria }).select("id").single();
    if (i.error) {
      setOcupado(false);
      return setErro(mensagemErro(i.error));
    }
    const v = await supabase.from("ficha_versoes").insert({ indicador_id: i.data.id, nome: nome.trim() });
    setOcupado(false);
    if (v.error) return setErro(mensagemErro(v.error));
    navegar(`/modelagem/${i.data.id}?editar=1`);
  }

  return (
    <form className="formulario destaque" onSubmit={criar}>
      <h2>Novo indicador</h2>
      <p className="nota">Cria o indicador e a versão 1 da ficha, em rascunho. Em seguida, você preenche a ficha.</p>
      <div className="grade-campos">
        <Campo rotulo="Nome curto *" id="ni-nome" ajuda="Como aparece nas listas. O nome completo vai na ficha.">
          <input id="ni-nome" required value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo rotulo="Grupo" id="ni-grupo">
          <select id="ni-grupo" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">Sem grupo</option>
            {grupos.filter((g) => g.ativo).map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Categoria" id="ni-cat">
          <select id="ni-cat" value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <option key={c} value={c}>{CATEGORIAS[c]}</option>)}
          </select>
        </Campo>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit" disabled={ocupado || !nome.trim()}>
          {ocupado ? "Criando…" : "Criar e preencher a ficha"}
        </button>
        <button type="button" className="botao-link" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}

function Grupos({ grupos, editar, onMudou }: { grupos: Grupo[]; editar: boolean; onMudou: () => Promise<void> }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  async function incluir(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const ordem = Math.max(0, ...grupos.map((g) => g.ordem)) + 1;
    const r = await supabase.from("grupos_indicador").insert({ nome: nome.trim(), ordem });
    if (r.error) return setErro(mensagemErro(r.error));
    setNome("");
    await onMudou();
  }

  async function alterar(g: Grupo, mudanca: Partial<Grupo>) {
    setErro(null);
    const r = await supabase.from("grupos_indicador").update(mudanca).eq("id", g.id);
    if (r.error) return setErro(mensagemErro(r.error));
    await onMudou();
  }

  async function mover(i: number, d: -1 | 1) {
    const a = grupos[i];
    const b = grupos[i + d];
    if (!a || !b) return;
    setErro(null);
    const r1 = await supabase.from("grupos_indicador").update({ ordem: b.ordem }).eq("id", a.id);
    const r2 = await supabase.from("grupos_indicador").update({ ordem: a.ordem }).eq("id", b.id);
    if (r1.error || r2.error) setErro(mensagemErro(r1.error ?? r2.error));
    await onMudou();
  }

  return (
    <section className="painel">
      <p className="nota">Os grupos organizam o quadro do anexo técnico, nesta ordem.</p>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <table className="dados">
        <thead>
          <tr><th>Ordem</th><th>Grupo</th><th>Situação</th>{editar && <th aria-label="Ações" />}</tr>
        </thead>
        <tbody>
          {grupos.map((g, i) => (
            <tr key={g.id}>
              <td className="mono">{i + 1}</td>
              <td>{g.nome}</td>
              <td>{g.ativo ? <Selo tipo="ok">Ativo</Selo> : <Selo tipo="neutro">Inativo</Selo>}</td>
              {editar && (
                <td className="acoes">
                  <button className="botao-link" disabled={i === 0} onClick={() => void mover(i, -1)} aria-label={`Subir ${g.nome}`}>↑</button>
                  <button className="botao-link" disabled={i === grupos.length - 1} onClick={() => void mover(i, 1)} aria-label={`Descer ${g.nome}`}>↓</button>
                  <button
                    className="botao-link"
                    onClick={() => {
                      const novo = window.prompt("Novo nome do grupo", g.nome);
                      if (novo && novo.trim() && novo.trim() !== g.nome) void alterar(g, { nome: novo.trim() });
                    }}
                  >
                    Renomear
                  </button>
                  <button className="botao-link" onClick={() => void alterar(g, { ativo: !g.ativo })}>{g.ativo ? "Desativar" : "Reativar"}</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {editar && (
        <form className="cab-form" onSubmit={incluir}>
          <label htmlFor="novo-grupo" className="nota">Novo grupo</label>
          <input id="novo-grupo" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Atenção materno-infantil" />
          <button className="botao" type="submit" disabled={!nome.trim()}>Incluir</button>
        </form>
      )}
    </section>
  );
}
