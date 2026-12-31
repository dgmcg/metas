import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import {
  CATEGORIAS, FUNCOES, STATUS, conferir, diferencas, pontosTexto, somaPontos,
  type Categoria, type Componente, type Decisao, type Funcao, type Grupo, type Indicador as TIndicador, type Versao,
} from "../lib/fichas";
import { carregarAprovadores, carregarComponentes, carregarVersoes, nomesUsuarios, type Aprovador } from "../lib/catalogo";
import { dataCurta, dataHora } from "../lib/util";
import FichaVisao from "../components/FichaVisao";
import EditorFicha, { Conferencia } from "../components/EditorFicha";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

interface Dados {
  indicador: TIndicador;
  grupos: Grupo[];
  versoes: Versao[];
  comps: Record<string, Componente[]>;
  decisoes: Decisao[];
  nomes: Record<string, string>;
  tipos: { id: string; nome: string }[];
  aprovadores: Aprovador[];
}

export default function Indicador() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navegar = useNavigate();
  const { perfil } = useSessao();
  const editarModelagem = pode(perfil?.acessos ?? {}, "modelagem", "edicao");
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const [editando, setEditando] = useState(params.get("editar") === "1");

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [ind, grupos, versoes, tipos, aprovadores] = await Promise.all([
        supabase.from("indicadores").select("*").eq("id", id).single(),
        supabase.from("grupos_indicador").select("id, nome, ordem, ativo").order("ordem"),
        carregarVersoes({ indicador: id }),
        supabase.from("tipos_servico").select("id, nome").order("nome"),
        carregarAprovadores(),
      ]);
      if (ind.error) throw ind.error;
      const ids = versoes.map((v) => v.id);
      const [comps, dec] = await Promise.all([
        carregarComponentes(ids),
        ids.length ? supabase.from("ficha_aprovacoes").select("*").in("versao_id", ids).order("momento") : Promise.resolve({ data: [], error: null }),
      ]);
      if (dec.error) throw dec.error;
      const decisoes = (dec.data ?? []) as Decisao[];
      const nomes = await nomesUsuarios([
        ...versoes.flatMap((v) => [v.criado_por, v.atualizado_por, v.enviado_por]),
        ...decisoes.map((d) => d.usuario_id),
      ]);
      setDados({
        indicador: ind.data as TIndicador,
        grupos: (grupos.data ?? []) as Grupo[],
        versoes,
        comps,
        decisoes,
        nomes,
        tipos: (tipos.data ?? []) as { id: string; nome: string }[],
        aprovadores,
      });
      setSelecionada((s) => (s && versoes.some((v) => v.id === s) ? s : versoes[0]?.id ?? null));
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (erro && !dados) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;

  const { indicador, versoes } = dados;
  const v = versoes.find((x) => x.id === selecionada) ?? null;
  const grupo = dados.grupos.find((g) => g.id === indicador.grupo_id);
  const temAberta = versoes.some((x) => x.status === "rascunho" || x.status === "em_aprovacao");

  async function novaVersao() {
    setErro(null);
    const r = await supabase.rpc("nova_versao_ficha", { p_indicador: indicador.id });
    if (r.error) return setErro(mensagemErro(r.error));
    setSelecionada(r.data as string);
    setEditando(true);
    await carregar();
  }

  return (
    <>
      <p className="nota"><Link to="/modelagem">← Catálogo de indicadores</Link></p>
      <Cabecalho titulo={indicador.nome_curto} sub={`${indicador.codigo} · ${grupo?.nome ?? "Sem grupo"} · ${CATEGORIAS[indicador.categoria]}`}>
        {editarModelagem && !temAberta && versoes.length > 0 && (
          <button className="botao primario" onClick={() => void novaVersao()}>Criar nova versão</button>
        )}
        {editarModelagem && versoes.length === 0 && (
          <button
            className="botao primario"
            onClick={async () => {
              const r = await supabase.from("ficha_versoes").insert({ indicador_id: indicador.id, nome: indicador.nome_curto });
              if (r.error) return setErro(mensagemErro(r.error));
              setEditando(true);
              await carregar();
            }}
          >
            Criar a ficha
          </button>
        )}
      </Cabecalho>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {!indicador.ativo && <Aviso tipo="alerta">Este indicador está inativo: não aparece como opção para novos contratos.</Aviso>}

      {editarModelagem && <DadosIndicador indicador={indicador} grupos={dados.grupos} onSalvo={carregar} />}

      <div className="layout-ficha">
        <aside className="painel">
          <h2>Versões</h2>
          {versoes.length === 0 && <p className="nota">Nenhuma ficha ainda.</p>}
          <ul className="lista-selecao">
            {versoes.map((x) => (
              <li key={x.id}>
                <button
                  className={x.id === selecionada ? "ativo" : ""}
                  onClick={() => {
                    setSelecionada(x.id);
                    setEditando(false);
                  }}
                >
                  <span className="lista-titulo">
                    Versão {x.versao} <Selo tipo={STATUS[x.status].selo}>{STATUS[x.status].rotulo}</Selo>
                  </span>
                  <span className="lista-sub">
                    {x.aprovado_em ? `Aprovada em ${dataCurta(x.aprovado_em)}` : `Atualizada em ${dataCurta(x.atualizado_em)}`}
                    {" · "}{pontosTexto(somaPontos(dados.comps[x.id] ?? []))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="painel">
          {!v ? (
            <p className="nota">Escolha uma versão.</p>
          ) : editando && v.status === "rascunho" && editarModelagem ? (
            <EditorFicha
              key={v.id}
              versao={v}
              componentes={dados.comps[v.id] ?? []}
              categoria={indicador.categoria}
              tiposServico={dados.tipos}
              onSalvo={carregar}
              onCancelar={() => {
                setEditando(false);
                if (params.get("editar")) setParams({});
              }}
            />
          ) : (
            <VersaoDetalhe
              v={v}
              anterior={versoes.find((x) => x.versao === v.versao - 1) ?? null}
              dados={dados}
              editarModelagem={editarModelagem}
              onEditar={() => setEditando(true)}
              onMudou={carregar}
              onExcluida={async () => {
                await carregar();
                if (versoes.length === 1) navegar("/modelagem");
              }}
            />
          )}
        </section>
      </div>
    </>
  );
}

function DadosIndicador({ indicador, grupos, onSalvo }: { indicador: TIndicador; grupos: Grupo[]; onSalvo: () => Promise<void> }) {
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState(indicador.nome_curto);
  const [grupo, setGrupo] = useState(indicador.grupo_id ?? "");
  const [categoria, setCategoria] = useState<Categoria>(indicador.categoria);
  const [ordem, setOrdem] = useState(String(indicador.ordem));
  const [ativo, setAtivo] = useState(indicador.ativo);
  const [erro, setErro] = useState<string | null>(null);

  if (!aberto) {
    return (
      <p className="nota">
        <button className="botao-link" onClick={() => setAberto(true)}>Alterar nome curto, grupo, categoria ou ordem</button>
      </p>
    );
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const r = await supabase
      .from("indicadores")
      .update({ nome_curto: nome.trim(), grupo_id: grupo || null, categoria, ordem: Number(ordem) || 0, ativo })
      .eq("id", indicador.id);
    if (r.error) return setErro(mensagemErro(r.error));
    setAberto(false);
    await onSalvo();
  }

  return (
    <form className="formulario destaque" onSubmit={salvar}>
      <h2>Dados do indicador</h2>
      <p className="nota">Valem para todas as versões. O que muda a ficha (textos, meta, pontuação) vai em uma nova versão.</p>
      <div className="grade-campos">
        <Campo rotulo="Nome curto" id="di-nome"><input id="di-nome" required value={nome} onChange={(e) => setNome(e.target.value)} /></Campo>
        <Campo rotulo="Grupo" id="di-grupo">
          <select id="di-grupo" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">Sem grupo</option>
            {grupos.map((g) => <option key={g.id} value={g.id}>{g.nome}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Categoria" id="di-cat">
          <select id="di-cat" value={categoria} onChange={(e) => setCategoria(e.target.value as Categoria)}>
            {(Object.keys(CATEGORIAS) as Categoria[]).map((c) => <option key={c} value={c}>{CATEGORIAS[c]}</option>)}
          </select>
        </Campo>
        <Campo rotulo="Ordem no quadro" id="di-ordem"><input id="di-ordem" inputMode="numeric" value={ordem} onChange={(e) => setOrdem(e.target.value)} /></Campo>
        <Campo rotulo="Ativo" id="di-ativo"><input id="di-ativo" type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} /></Campo>
      </div>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      <div className="linha-botoes">
        <button className="botao primario" type="submit">Salvar</button>
        <button type="button" className="botao-link" onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </form>
  );
}

function VersaoDetalhe({
  v, anterior, dados, editarModelagem, onEditar, onMudou, onExcluida,
}: {
  v: Versao;
  anterior: Versao | null;
  dados: Dados;
  editarModelagem: boolean;
  onEditar: () => void;
  onMudou: () => Promise<void>;
  onExcluida: () => Promise<void>;
}) {
  const { perfil } = useSessao();
  const comps = useMemo(() => dados.comps[v.id] ?? [], [dados.comps, v.id]);
  const conf = useMemo(() => conferir(v, comps, dados.indicador.categoria), [v, comps, dados.indicador.categoria]);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  const nome = (u: string | null) => (u ? dados.nomes[u] ?? "—" : "carga inicial");

  async function rpc(fn: string, args: Record<string, unknown>, sucesso: string) {
    setErro(null);
    setOk(null);
    setOcupado(true);
    const r = await supabase.rpc(fn, args);
    setOcupado(false);
    if (r.error) return setErro(mensagemErro(r.error));
    setOk(sucesso);
    await onMudou();
  }

  async function excluir() {
    setErro(null);
    const r = await supabase.from("ficha_versoes").delete().eq("id", v.id);
    if (r.error) return setErro(mensagemErro(r.error));
    await onExcluida();
  }

  const decisoesRodada = dados.decisoes.filter((d) => d.versao_id === v.id && d.rodada === v.rodada);
  const historico = dados.decisoes.filter((d) => d.versao_id === v.id);
  const mudou = anterior ? diferencas(anterior, v) : [];
  const ultimaDevolucao = [...historico].reverse().find((d) => d.decisao === "devolvida");

  return (
    <div className="formulario">
      <div className="cab-form">
        <h2>Versão {v.versao}</h2>
        <Selo tipo={STATUS[v.status].selo}>{STATUS[v.status].rotulo}</Selo>
        {v.status === "em_aprovacao" && v.rodada > 1 && <span className="nota">{v.rodada}ª rodada</span>}
      </div>
      <p className="nota">
        Criada em {dataCurta(v.criado_em)} por {nome(v.criado_por)}
        {v.atualizado_em !== v.criado_em && <> · última alteração em {dataHora(v.atualizado_em)} por {nome(v.atualizado_por)}</>}
        {v.enviado_em && <> · enviada em {dataHora(v.enviado_em)} por {nome(v.enviado_por)}</>}
        {v.aprovado_em && <> · aprovada em {dataHora(v.aprovado_em)}</>}
      </p>
      {v.origem && <p className="nota">Origem: {v.origem}</p>}

      {v.status === "rascunho" && ultimaDevolucao && (
        <Aviso tipo="alerta" titulo={`Devolvida por ${nome(ultimaDevolucao.usuario_id)} (${FUNCOES[ultimaDevolucao.funcao]}) em ${dataHora(ultimaDevolucao.momento)}`}>
          {ultimaDevolucao.comentario}
        </Aviso>
      )}
      {v.nota_interna && (
        <Aviso tipo="info" titulo="Nota interna">{v.nota_interna}</Aviso>
      )}
      {v.versao > 1 && (
        <Aviso tipo="info" titulo="O que mudou em relação à versão anterior">
          <p>{v.motivo_alteracao || <span className="nota">Ainda não informado.</span>}</p>
          {mudou.length > 0 && <p className="nota">Campos alterados: {mudou.join(", ")}.</p>}
        </Aviso>
      )}

      {/* Ações */}
      {v.status === "rascunho" && editarModelagem && (
        <>
          <Conferencia bloqueios={conf.bloqueios} avisos={conf.avisos} />
          <div className="linha-botoes">
            <button className="botao" onClick={onEditar}>Editar ficha</button>
            <button
              className="botao primario"
              disabled={ocupado || conf.bloqueios.length > 0}
              onClick={() => void rpc("enviar_ficha", { p_versao: v.id }, "Enviada para aprovação.")}
            >
              Enviar para aprovação
            </button>
            {!confirmarExclusao ? (
              <button className="botao perigo" onClick={() => setConfirmarExclusao(true)}>Excluir rascunho</button>
            ) : (
              <span className="confirmar">
                Excluir este rascunho?
                <button className="botao perigo" onClick={() => void excluir()}>Sim, excluir</button>
                <button className="botao-link" onClick={() => setConfirmarExclusao(false)}>Não</button>
              </span>
            )}
          </div>
        </>
      )}

      {v.status === "em_aprovacao" && (
        <PainelAprovacao
          v={v}
          decisoes={decisoesRodada}
          aprovadores={dados.aprovadores}
          nomes={dados.nomes}
          minhasFuncoes={perfil?.funcoes ?? []}
          meuId={perfil?.id ?? ""}
          ocupado={ocupado}
          editarModelagem={editarModelagem}
          onDecidir={(funcao, decisao, comentario) =>
            void rpc("decidir_ficha", { p_versao: v.id, p_funcao: funcao, p_decisao: decisao, p_comentario: comentario },
              decisao === "aprovada" ? "Aprovação registrada." : "Ficha devolvida para ajuste.")
          }
          onRetirar={() => void rpc("retirar_ficha", { p_versao: v.id }, "Ficha retirada da aprovação. Voltou para rascunho.")}
        />
      )}

      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      <FichaVisao v={v} comps={comps} tiposServico={dados.tipos} />

      {historico.length > 0 && (
        <>
          <h3>Histórico de aprovação</h3>
          <table className="dados">
            <thead><tr><th>Quando</th><th>Rodada</th><th>Função</th><th>Quem</th><th>Decisão</th><th>Comentário</th></tr></thead>
            <tbody>
              {historico.map((d) => (
                <tr key={d.id}>
                  <td className="nota">{dataHora(d.momento)}</td>
                  <td className="mono">{d.rodada}ª</td>
                  <td>{FUNCOES[d.funcao]}</td>
                  <td>{nome(d.usuario_id)}</td>
                  <td>{d.decisao === "aprovada" ? <Selo tipo="ok">Aprovou</Selo> : <Selo tipo="alerta">Devolveu</Selo>}</td>
                  <td>{d.comentario ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

function PainelAprovacao({
  v, decisoes, aprovadores, nomes, minhasFuncoes, meuId, ocupado, editarModelagem, onDecidir, onRetirar,
}: {
  v: Versao;
  decisoes: Decisao[];
  aprovadores: Aprovador[];
  nomes: Record<string, string>;
  minhasFuncoes: Funcao[];
  meuId: string;
  ocupado: boolean;
  editarModelagem: boolean;
  onDecidir: (f: Funcao, d: "aprovada" | "devolvida", comentario: string | null) => void;
  onRetirar: () => void;
}) {
  const jaDecidi = decisoes.some((d) => d.usuario_id === meuId);
  const minhasPendentes = minhasFuncoes.filter((f) => !decisoes.some((d) => d.funcao === f));
  const [funcao, setFuncao] = useState<Funcao | "">(minhasPendentes[0] ?? "");
  const [comentario, setComentario] = useState("");
  const [devolvendo, setDevolvendo] = useState(false);

  return (
    <div className="painel-aprovacao">
      <h3>Aprovação {v.rodada > 1 ? `(${v.rodada}ª rodada)` : ""}</h3>
      <div className="grade-aprovacao">
        {(Object.keys(FUNCOES) as Funcao[]).map((f) => {
          const d = decisoes.find((x) => x.funcao === f);
          const quem = aprovadores.filter((a) => a.funcao === f).map((a) => a.nome).join(", ");
          return (
            <div key={f} className="caixa-funcao">
              <span className="eyebrow">{FUNCOES[f]}</span>
              {d ? (
                <span><Selo tipo="ok">Aprovou</Selo> {nomes[d.usuario_id] ?? ""} · {dataHora(d.momento)}</span>
              ) : (
                <span><Selo tipo="neutro">Pendente</Selo> {quem ? <span className="nota">{quem}</span> : <span className="nota">ninguém indicado</span>}</span>
              )}
              {d?.comentario && <span className="nota">“{d.comentario}”</span>}
            </div>
          );
        })}
      </div>

      {minhasPendentes.length > 0 && !jaDecidi && (
        <div className="formulario destaque">
          {minhasPendentes.length > 1 && (
            <Campo rotulo="Decidir como" id="ap-funcao" ajuda="Você responde pelas duas funções, mas a outra aprovação precisa ser de outra pessoa.">
              <select id="ap-funcao" value={funcao} onChange={(e) => setFuncao(e.target.value as Funcao)}>
                {minhasPendentes.map((f) => <option key={f} value={f}>{FUNCOES[f]}</option>)}
              </select>
            </Campo>
          )}
          <Campo rotulo={devolvendo ? "O que precisa ser ajustado? *" : "Comentário (opcional)"} id="ap-coment">
            <textarea id="ap-coment" rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          </Campo>
          <div className="linha-botoes">
            {!devolvendo ? (
              <>
                <button className="botao primario" disabled={ocupado || !funcao} onClick={() => onDecidir(funcao as Funcao, "aprovada", comentario.trim() || null)}>
                  Aprovar como {funcao ? FUNCOES[funcao as Funcao] : ""}
                </button>
                <button className="botao" disabled={ocupado} onClick={() => setDevolvendo(true)}>Devolver para ajuste</button>
              </>
            ) : (
              <>
                <button className="botao perigo" disabled={ocupado || !comentario.trim() || !funcao} onClick={() => onDecidir(funcao as Funcao, "devolvida", comentario.trim())}>
                  Confirmar devolução
                </button>
                <button className="botao-link" onClick={() => setDevolvendo(false)}>Voltar</button>
              </>
            )}
          </div>
        </div>
      )}
      {jaDecidi && minhasPendentes.length > 0 && (
        <p className="nota">Você já decidiu nesta rodada. A outra função precisa ser aprovada por outra pessoa.</p>
      )}
      {editarModelagem && (
        <p className="nota">
          Precisa corrigir algo antes da decisão?{" "}
          <button className="botao-link" disabled={ocupado} onClick={onRetirar}>Retirar da aprovação</button> (volta para rascunho; as aprovações desta rodada deixam de valer).
        </p>
      )}
    </div>
  );
}
