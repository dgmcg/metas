import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { REGIMES, STATUS_QUADRO, nomeInstrumento, type Instrumento, type Regime } from "../lib/acervo";
import { CATEGORIAS, STATUS, numeroBr, pontosTexto, somaPontos, textoFaixa, type Categoria, type Componente, type Faixa, type Grupo, type StatusFicha } from "../lib/fichas";
import { nomesUsuarios } from "../lib/catalogo";
import {
  carregarItens, carregarQuadros, conferirQuadro, dataBr, maximoFaixas, percentualProducao, pontosIgq,
  type ContratoResumo, type ItemDetalhado, type Quadro,
} from "../lib/contratos";
import { dataHora } from "../lib/util";
import { EditorFaixas, Numero } from "./Faixas";
import { Conferencia } from "./EditorFicha";
import { Aviso, Campo, Carregando, Selo } from "./ui";

interface VersaoFicha {
  id: string;
  indicador_id: string;
  versao: number;
  status: StatusFicha;
  tipos_servico: string[];
}
interface IndicadorCat {
  id: string;
  codigo: string;
  nome_curto: string;
  categoria: Categoria;
  grupo_id: string | null;
  ativo: boolean;
  ordem: number;
}
interface Catalogo {
  grupos: Grupo[];
  indicadores: IndicadorCat[];
  versoes: VersaoFicha[];
  comps: Record<string, Componente[]>;
}

const FAIXAS_PRODUCAO_PADRAO = (pct: number): Faixa[] => [
  { de: 85, inclui_de: true, ate: null, inclui_ate: true, pontos: pct },
  { de: 70, inclui_de: true, ate: 85, inclui_ate: false, pontos: null },
  { de: 55, inclui_de: true, ate: 70, inclui_ate: false, pontos: null },
  { de: 30, inclui_de: true, ate: 55, inclui_ate: false, pontos: null },
  { de: null, inclui_de: true, ate: 30, inclui_ate: false, pontos: 0 },
];

export default function QuadroContrato({ contrato, instrumentos }: { contrato: ContratoResumo; instrumentos: Instrumento[] }) {
  const { perfil } = useSessao();
  const editar = pode(perfil?.acessos ?? {}, "modelagem", "edicao");
  const [quadros, setQuadros] = useState<Quadro[] | null>(null);
  const [itens, setItens] = useState<Record<string, ItemDetalhado[]>>({});
  const [cat, setCat] = useState<Catalogo | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [sel, setSel] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [qs, g, i, v, c] = await Promise.all([
        carregarQuadros(contrato.id),
        supabase.from("grupos_indicador").select("id, nome, ordem, ativo").order("ordem"),
        supabase.from("indicadores").select("id, codigo, nome_curto, categoria, grupo_id, ativo, ordem").order("ordem"),
        supabase.from("ficha_versoes").select("id, indicador_id, versao, status, tipos_servico").order("versao", { ascending: false }),
        supabase.from("ficha_componentes").select("*").order("ordem"),
      ]);
      for (const r of [g, i, v, c]) if (r.error) throw r.error;
      const comps: Record<string, Componente[]> = {};
      for (const x of (c.data ?? []) as Componente[]) (comps[x.versao_id!] ??= []).push({ ...x, pontos_max: x.pontos_max === null ? null : Number(x.pontos_max) });
      setCat({ grupos: (g.data ?? []) as Grupo[], indicadores: (i.data ?? []) as IndicadorCat[], versoes: (v.data ?? []) as VersaoFicha[], comps });
      const its = await carregarItens(qs.map((q) => q.id));
      setQuadros(qs);
      setItens(its);
      setNomes(await nomesUsuarios(qs.flatMap((q) => [q.criado_por, q.atualizado_por, q.formalizado_por])));
      setSel((s) => (s && qs.some((q) => q.id === s) ? s : qs[0]?.id ?? null));
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [contrato.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (erro && !quadros) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!quadros || !cat) return <Carregando />;

  const q = quadros.find((x) => x.id === sel) ?? null;
  const temRascunho = quadros.some((x) => x.status === "rascunho");

  async function novo() {
    setErro(null);
    setOk(null);
    const r = await supabase.rpc("novo_quadro", { p_contrato: contrato.id });
    if (r.error) return setErro(mensagemErro(r.error));
    setSel(r.data as string);
    await carregar();
  }

  return (
    <div className="layout-ficha">
      <aside className="painel">
        <h2>Versões do quadro</h2>
        {quadros.length === 0 && <p className="nota">Nenhum quadro ainda.</p>}
        <ul className="lista-selecao">
          {quadros.map((x) => (
            <li key={x.id}>
              <button className={x.id === sel ? "ativo" : ""} onClick={() => { setSel(x.id); setOk(null); }}>
                <span className="lista-titulo">Versão {x.versao} <Selo tipo={STATUS_QUADRO[x.status].selo}>{STATUS_QUADRO[x.status].rotulo}</Selo></span>
                <span className="lista-sub">
                  {x.vigencia_inicio ? `${dataBr(x.vigencia_inicio)} a ${x.vigencia_fim ? dataBr(x.vigencia_fim) : "hoje"}` : `Atualizado em ${dataHora(x.atualizado_em)}`}
                  {" · "}{(itens[x.id] ?? []).length} indicador(es)
                </span>
              </button>
            </li>
          ))}
        </ul>
        {editar && !temRascunho && (
          <button className="botao primario" onClick={() => void novo()}>
            {quadros.length ? "Criar nova versão" : "Montar o primeiro quadro"}
          </button>
        )}
        {editar && !temRascunho && quadros.length > 0 && <p className="nota">A nova versão começa como cópia do quadro mais recente.</p>}
      </aside>

      <section className="painel">
        {erro && <Aviso tipo="erro">{erro}</Aviso>}
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        {!q ? (
          <p className="nota">
            {editar ? "Monte o primeiro quadro de indicadores deste contrato." : "Este contrato ainda não tem quadro de indicadores."}
          </p>
        ) : q.status === "rascunho" && editar ? (
          <EditorQuadro
            key={q.id}
            quadro={q}
            itensSalvos={itens[q.id] ?? []}
            cat={cat}
            contrato={contrato}
            instrumentos={instrumentos}
            onMudou={carregar}
            onAviso={(m) => setOk(m)}
          />
        ) : (
          <VisaoQuadro q={q} itens={itens[q.id] ?? []} grupos={cat.grupos} instrumentos={instrumentos} nomes={nomes} />
        )}
      </section>
    </div>
  );
}

function VisaoQuadro({ q, itens, grupos, instrumentos, nomes }: {
  q: Quadro; itens: ItemDetalhado[]; grupos: Grupo[]; instrumentos: Instrumento[]; nomes: Record<string, string>;
}) {
  const ins = instrumentos.find((i) => i.id === q.instrumento_id);
  return (
    <div className="formulario">
      <div className="cab-form">
        <h2>Versão {q.versao}</h2>
        <Selo tipo={STATUS_QUADRO[q.status].selo}>{STATUS_QUADRO[q.status].rotulo}</Selo>
      </div>
      {q.status !== "rascunho" && (
        <p className="nota">
          Formalizado pelo {ins ? nomeInstrumento(ins) : "instrumento"} · vigente de {dataBr(q.vigencia_inicio)} a {q.vigencia_fim ? dataBr(q.vigencia_fim) : "hoje"}
          {q.formalizado_em && <> · registrado por {nomes[q.formalizado_por ?? ""] ?? "—"} em {dataHora(q.formalizado_em)}</>}
        </p>
      )}
      {q.motivo_alteracao && <Aviso tipo="info" titulo="O que mudou">{q.motivo_alteracao}</Aviso>}
      <p><strong>Regime:</strong> {REGIMES[q.regime]}</p>
      <TabelaItens itens={itens} grupos={grupos} regime={q.regime} />
      {q.regime === "igq" && (
        <>
          <h3>Pontuação do IGQ → valor a pagar</h3>
          <ul className="regra">
            {[...q.tabela_igq].sort((a, b) => (b.pontos ?? 0) - (a.pontos ?? 0)).map((f, i) => (
              <li key={i}>{textoFaixa(f)} pontos: {numeroBr(f.pontos)}% do valor global</li>
            ))}
          </ul>
        </>
      )}
      {q.observacoes && <p className="nota">Observações: {q.observacoes}</p>}
      <div className="linha-botoes">
        <Link className="botao" to={`/modelagem/anexos?quadro=${q.id}`}>Gerar anexo técnico deste quadro</Link>
      </div>
    </div>
  );
}

function TabelaItens({ itens, grupos, regime }: { itens: ItemDetalhado[]; grupos: Grupo[]; regime: Regime }) {
  const qual = itens.filter((i) => i.categoria !== "quantitativo");
  const prod = itens.filter((i) => i.categoria === "quantitativo");
  const blocos = [...grupos, null]
    .map((g) => ({ g, itens: qual.filter((i) => (g ? i.grupo_id === g.id : !i.grupo_id)) }))
    .filter((b) => b.itens.length);
  return (
    <>
      <h3>Indicadores de qualidade {regime === "igq" && <span className="nota">· {numeroBr(pontosIgq(itens))} de 100 pontos</span>}</h3>
      {qual.length === 0 ? <p className="nota">Nenhum.</p> : (
        <div className="tabela-rolagem">
          <table className="dados">
            <thead><tr><th>Grupo</th><th>Indicador</th><th>Ficha</th><th>{regime === "igq" ? "Pontos" : "Desconto se não cumprir"}</th></tr></thead>
            <tbody>
              {blocos.flatMap((b) => b.itens.map((i, k) => (
                <tr key={i.indicador_id}>
                  {k === 0 && <td rowSpan={b.itens.length}>{b.g?.nome ?? "Sem grupo"}</td>}
                  <td><Link to={`/modelagem/${i.indicador_id}`}>{i.nome_curto}</Link> <span className="nota mono">{i.codigo}</span></td>
                  <td>v{i.ficha_versao} <Selo tipo={STATUS[i.ficha_status].selo}>{STATUS[i.ficha_status].rotulo}</Selo></td>
                  <td className="mono">{regime === "igq" ? numeroBr(somaPontos(i.comps)) : i.desconto_percentual != null ? `${numeroBr(i.desconto_percentual)}%` : "—"}</td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Metas de produção <span className="nota">· {numeroBr(percentualProducao(itens))}% de 20% do valor global</span></h3>
      {prod.length === 0 ? <p className="nota">Nenhuma.</p> : (
        <div className="tabela-rolagem">
          <table className="dados">
            <thead><tr><th>Linha de produção</th><th>Meta mensal</th><th>Repasse por faixa de alcance</th></tr></thead>
            <tbody>
              {prod.map((i) => (
                <tr key={i.indicador_id}>
                  <td><Link to={`/modelagem/${i.indicador_id}`}>{i.nome_curto}</Link></td>
                  <td className="mono">{i.valorado ? numeroBr(i.meta_mensal) : "Envio da informação"}</td>
                  <td>
                    {!i.valorado && <span className="nota">Sem valoração financeira</span>}
                    {i.urgencia_emergencia && <Selo tipo="info">Urgência e emergência</Selo>}
                    <ul className="regra">
                      {[...i.faixas_repasse].sort((a, b) => (b.pontos ?? 0) - (a.pontos ?? 0)).map((f, k) => (
                        <li key={k}>{textoFaixa(f)}% do volume: {numeroBr(f.pontos)}%</li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function EditorQuadro({
  quadro, itensSalvos, cat, contrato, instrumentos, onMudou, onAviso,
}: {
  quadro: Quadro;
  itensSalvos: ItemDetalhado[];
  cat: Catalogo;
  contrato: ContratoResumo;
  instrumentos: Instrumento[];
  onMudou: () => Promise<void>;
  onAviso: (m: string) => void;
}) {
  const [regime, setRegime] = useState<Regime>(quadro.regime);
  const [tabela, setTabela] = useState<Faixa[]>(quadro.tabela_igq);
  const [obs, setObs] = useState(quadro.observacoes ?? "");
  const [motivo, setMotivo] = useState(quadro.motivo_alteracao ?? "");
  const [itens, setItens] = useState<ItemDetalhado[]>(itensSalvos);
  const [salvos] = useState<string[]>(itensSalvos.map((i) => i.id!).filter(Boolean));
  const [alterado, setAlterado] = useState(false);
  const [escolhendo, setEscolhendo] = useState(itensSalvos.length === 0);
  const [instr, setInstr] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const conf = useMemo(() => conferirQuadro({ regime, tabela_igq: tabela }, itens), [regime, tabela, itens]);
  const elegiveis = instrumentos.filter((i) => i.vigencia_inicio).sort((a, b) => (b.vigencia_inicio ?? "").localeCompare(a.vigencia_inicio ?? ""));

  const mudar = (f: () => void) => {
    setAlterado(true);
    f();
  };
  const setItem = (id: string, m: Partial<ItemDetalhado>) => mudar(() => setItens((xs) => xs.map((x) => (x.indicador_id === id ? { ...x, ...m } : x))));

  function trocarVersao(indicador: string, versaoId: string) {
    const v = cat.versoes.find((x) => x.id === versaoId)!;
    setItem(indicador, { ficha_versao_id: v.id, ficha_versao: v.versao, ficha_status: v.status, comps: cat.comps[v.id] ?? [] });
  }

  function adicionar(ids: string[]) {
    mudar(() =>
      setItens((xs) => [
        ...xs,
        ...ids.map((id, k) => {
          const ind = cat.indicadores.find((x) => x.id === id)!;
          const vs = cat.versoes.filter((v) => v.indicador_id === id);
          const v = vs.find((x) => x.status === "aprovada") ?? vs[0];
          return {
            indicador_id: id, ficha_versao_id: v.id, ordem: xs.length + k + 1, meta_mensal: null,
            faixas_repasse: ind.categoria === "quantitativo" ? FAIXAS_PRODUCAO_PADRAO(0) : [], desconto_percentual: null, observacao: null,
            valorado: true, urgencia_emergencia: false,
            codigo: ind.codigo, nome_curto: ind.nome_curto, categoria: ind.categoria, grupo_id: ind.grupo_id,
            ficha_versao: v.versao, ficha_status: v.status, comps: cat.comps[v.id] ?? [],
          } as ItemDetalhado;
        }),
      ]),
    );
    setEscolhendo(false);
  }

  async function salvar(): Promise<boolean> {
    setErro(null);
    setOcupado(true);
    try {
      const r = await supabase.from("contrato_quadros").update({ regime, tabela_igq: tabela, observacoes: obs || null, motivo_alteracao: motivo || null }).eq("id", quadro.id);
      if (r.error) throw r.error;
      const manter = itens.filter((i) => i.id).map((i) => i.id!);
      const remover = salvos.filter((id) => !manter.includes(id));
      if (remover.length) {
        const d = await supabase.from("quadro_itens").delete().in("id", remover);
        if (d.error) throw d.error;
      }
      for (const [k, i] of itens.entries()) {
        const linha = {
          quadro_id: quadro.id, indicador_id: i.indicador_id, ficha_versao_id: i.ficha_versao_id, ordem: k + 1,
          meta_mensal: i.categoria === "quantitativo" && i.valorado ? i.meta_mensal : null,
          faixas_repasse: i.categoria === "quantitativo" && i.valorado ? i.faixas_repasse : [],
          valorado: i.categoria === "quantitativo" ? i.valorado : true,
          urgencia_emergencia: i.categoria === "quantitativo" && i.urgencia_emergencia,
          desconto_percentual: i.categoria !== "quantitativo" && regime === "por_indicador" ? i.desconto_percentual : null,
          observacao: i.observacao,
        };
        const x = i.id ? await supabase.from("quadro_itens").update(linha).eq("id", i.id) : await supabase.from("quadro_itens").insert(linha);
        if (x.error) throw x.error;
      }
      setAlterado(false);
      onAviso("Quadro salvo.");
      await onMudou();
      return true;
    } catch (e) {
      setErro(mensagemErro(e));
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function formalizar() {
    if (alterado && !(await salvar())) return;
    setOcupado(true);
    setErro(null);
    const r = await supabase.rpc("formalizar_quadro", { p_quadro: quadro.id, p_instrumento: instr });
    setOcupado(false);
    if (r.error) return setErro(mensagemErro(r.error));
    onAviso("Quadro formalizado: agora é contratual.");
    await onMudou();
  }

  async function excluir() {
    const r = await supabase.from("contrato_quadros").delete().eq("id", quadro.id);
    if (r.error) return setErro(mensagemErro(r.error));
    await onMudou();
  }

  const prod = itens.filter((i) => i.categoria === "quantitativo");
  const qual = itens.filter((i) => i.categoria !== "quantitativo");

  return (
    <div className="formulario editor-ficha">
      <div className="cab-form">
        <h2>Versão {quadro.versao} · rascunho</h2>
        {alterado && <Selo tipo="alerta">Alterações não salvas</Selo>}
      </div>
      <p className="nota">Monte o quadro, salve e, quando o termo aditivo estiver assinado e cadastrado no acervo, formalize.</p>

      <div className="grade-campos">
        <Campo rotulo="Regime de qualidade" id="qd-regime">
          <select id="qd-regime" value={regime} onChange={(e) => mudar(() => setRegime(e.target.value as Regime))}>
            {(Object.keys(REGIMES) as Regime[]).map((r) => <option key={r} value={r}>{REGIMES[r]}</option>)}
          </select>
        </Campo>
      </div>
      {quadro.versao > 1 && (
        <Campo rotulo="O que muda em relação à versão anterior" id="qd-motivo">
          <textarea id="qd-motivo" rows={2} value={motivo} onChange={(e) => mudar(() => setMotivo(e.target.value))} />
        </Campo>
      )}

      <fieldset className="secao-form">
        <legend>Indicadores de qualidade {regime === "igq" && <>· {numeroBr(pontosIgq(itens))} de 100 pontos</>}</legend>
        {qual.length === 0 && <p className="nota">Nenhum indicador de qualidade no quadro.</p>}
        {qual.length > 0 && (
          <div className="tabela-rolagem">
            <table className="dados">
              <thead><tr><th>Indicador</th><th>Versão da ficha</th><th>{regime === "igq" ? "Pontos" : "Desconto (%)"}</th><th aria-label="Ações" /></tr></thead>
              <tbody>
                {qual.map((i) => (
                  <tr key={i.indicador_id}>
                    <td>{i.nome_curto} <span className="nota mono">{i.codigo}</span></td>
                    <td>
                      <SeletorVersao item={i} versoes={cat.versoes} onChange={(v) => trocarVersao(i.indicador_id, v)} />
                    </td>
                    <td className="mono">
                      {regime === "igq" ? numeroBr(somaPontos(i.comps)) : (
                        <Numero id={`qd-desc-${i.indicador_id}`} rotulo={`Desconto de ${i.nome_curto}`} valor={i.desconto_percentual} onChange={(n) => setItem(i.indicador_id, { desconto_percentual: n })} />
                      )}
                    </td>
                    <td><button className="botao-link" onClick={() => mudar(() => setItens((xs) => xs.filter((x) => x.indicador_id !== i.indicador_id)))}>Tirar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </fieldset>

      <fieldset className="secao-form">
        <legend>Metas de produção · {numeroBr(percentualProducao(itens))}% de 20% do valor global</legend>
        {prod.length === 0 && <p className="nota">Nenhuma linha de produção. Elas vêm de indicadores do catálogo com a categoria "Quantitativo (produção)".</p>}
        {prod.map((i) => (
          <div key={i.indicador_id} className="meta-editor">
            <div className="cab-form">
              <strong>{i.nome_curto}</strong>
              <SeletorVersao item={i} versoes={cat.versoes} onChange={(v) => trocarVersao(i.indicador_id, v)} />
              <button className="botao-link" onClick={() => mudar(() => setItens((xs) => xs.filter((x) => x.indicador_id !== i.indicador_id)))}>Tirar</button>
            </div>
            <div className="lista-checks">
              <label className="check">
                <input type="checkbox" checked={!i.valorado} onChange={(e) => setItem(i.indicador_id, { valorado: !e.target.checked })} />
                Acompanhamento, sem valoração financeira (só envio da informação)
              </label>
              {i.valorado && (
                <label className="check">
                  <input type="checkbox" checked={i.urgencia_emergencia} onChange={(e) => setItem(i.indicador_id, { urgencia_emergencia: e.target.checked })} />
                  Urgência e emergência (sem compensação nem excedente)
                </label>
              )}
            </div>
            {i.valorado && (<>
            <Campo rotulo="Meta mensal (volume contratado)" id={`qd-meta-${i.indicador_id}`}>
              <Numero id={`qd-meta-${i.indicador_id}`} rotulo={`Meta mensal de ${i.nome_curto}`} valor={i.meta_mensal} onChange={(n) => setItem(i.indicador_id, { meta_mensal: n })} />
            </Campo>
            <EditorFaixas
              prefixo={`qd-fx-${i.indicador_id}`}
              faixas={i.faixas_repasse}
              valorRotulo="% do valor global"
              dica="Faixas de % do volume alcançado no trimestre. A maior faixa é a fatia desta linha nos 20% da produção."
              onChange={(f) => setItem(i.indicador_id, { faixas_repasse: f })}
            />
            <p className="nota">Fatia desta linha: {numeroBr(maximoFaixas(i.faixas_repasse))}% do valor global.</p>
            </>)}
          </div>
        ))}
      </fieldset>

      <div className="linha-botoes">
        <button className="botao" onClick={() => setEscolhendo((x) => !x)}>{escolhendo ? "Fechar a lista do catálogo" : "Incluir indicadores do catálogo"}</button>
      </div>
      {escolhendo && <EscolherIndicadores cat={cat} contrato={contrato} jaNoQuadro={new Set(itens.map((i) => i.indicador_id))} onIncluir={adicionar} />}

      {regime === "igq" && (
        <fieldset className="secao-form">
          <legend>Pontuação do IGQ → % do valor global a pagar</legend>
          <EditorFaixas prefixo="qd-igq" faixas={tabela} valorRotulo="% a pagar" dica="Faixas de pontos do IGQ. Padrão do 11º TA: 90–100 = 10%; 80–89 = 8%; … < 50 = 0%." onChange={(f) => mudar(() => setTabela(f))} />
        </fieldset>
      )}

      <Campo rotulo="Observações" id="qd-obs">
        <textarea id="qd-obs" rows={2} value={obs} onChange={(e) => mudar(() => setObs(e.target.value))} />
      </Campo>

      <Conferencia bloqueios={conf.bloqueios} avisos={conf.avisos} />
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <div className="linha-botoes barra-fixa">
        <button className="botao primario" disabled={ocupado || !alterado} onClick={() => void salvar()}>{ocupado ? "Salvando…" : "Salvar quadro"}</button>
        <Link className="botao" to={`/modelagem/anexos?quadro=${quadro.id}`}>Prévia do anexo técnico</Link>
        {!confirmar ? (
          <button className="botao perigo" onClick={() => setConfirmar(true)}>Excluir rascunho</button>
        ) : (
          <span className="confirmar">Excluir este rascunho? <button className="botao perigo" onClick={() => void excluir()}>Sim, excluir</button> <button className="botao-link" onClick={() => setConfirmar(false)}>Não</button></span>
        )}
      </div>

      <fieldset className="secao-form">
        <legend>Formalizar</legend>
        <p className="nota">
          Quando o termo aditivo (ou o contrato) que traz este quadro estiver assinado e cadastrado no acervo, escolha-o abaixo.
          O quadro vira contratual a partir do início de vigência do documento e o anterior passa a "substituído" até a véspera.
        </p>
        {elegiveis.length === 0 ? (
          <Aviso tipo="alerta">Nenhum documento deste contrato tem início de vigência. Cadastre-o na aba "Documentos e linha do tempo".</Aviso>
        ) : (
          <div className="cab-form">
            <select aria-label="Documento que formaliza o quadro" value={instr} onChange={(e) => setInstr(e.target.value)}>
              <option value="">Escolha o documento…</option>
              {elegiveis.map((i) => (
                <option key={i.id} value={i.id}>{nomeInstrumento(i)} · vigência {dataBr(i.vigencia_inicio)}{i.altera_metas ? " · altera metas" : ""}</option>
              ))}
            </select>
            <button className="botao primario" disabled={!instr || ocupado || conf.bloqueios.length > 0} onClick={() => void formalizar()}>
              Formalizar quadro
            </button>
          </div>
        )}
        {conf.bloqueios.length > 0 && <p className="nota">Resolva as pendências acima para formalizar.</p>}
      </fieldset>
    </div>
  );
}

function SeletorVersao({ item, versoes, onChange }: { item: ItemDetalhado; versoes: VersaoFicha[]; onChange: (id: string) => void }) {
  const vs = versoes.filter((v) => v.indicador_id === item.indicador_id);
  return (
    <span className="linha-inline">
      <select aria-label={`Versão da ficha de ${item.nome_curto}`} value={item.ficha_versao_id} onChange={(e) => onChange(e.target.value)}>
        {vs.map((v) => <option key={v.id} value={v.id}>v{v.versao} · {STATUS[v.status].rotulo}</option>)}
      </select>
      {item.ficha_status !== "aprovada" && <Selo tipo="alerta">não aprovada</Selo>}
    </span>
  );
}

function EscolherIndicadores({ cat, contrato, jaNoQuadro, onIncluir }: {
  cat: Catalogo; contrato: ContratoResumo; jaNoQuadro: Set<string>; onIncluir: (ids: string[]) => void;
}) {
  const tipo = contrato.unidade?.tipo_servico_id ?? null;
  const [soSugeridos, setSoSugeridos] = useState(Boolean(tipo));
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const aplica = (id: string) => cat.versoes.some((v) => v.indicador_id === id && tipo && v.tipos_servico.includes(tipo));
  const disponiveis = cat.indicadores.filter((i) => i.ativo && !jaNoQuadro.has(i.id) && cat.versoes.some((v) => v.indicador_id === i.id) && (!soSugeridos || aplica(i.id)));
  const pontos = (id: string) => {
    const vs = cat.versoes.filter((v) => v.indicador_id === id);
    const v = vs.find((x) => x.status === "aprovada") ?? vs[0];
    return v ? somaPontos(cat.comps[v.id] ?? []) : 0;
  };
  const statusDe = (id: string) => {
    const vs = cat.versoes.filter((v) => v.indicador_id === id);
    return (vs.find((x) => x.status === "aprovada") ?? vs[0])?.status;
  };
  return (
    <div className="formulario destaque">
      <h3>Incluir indicadores do catálogo</h3>
      {tipo ? (
        <label className="check"><input type="checkbox" checked={soSugeridos} onChange={(e) => setSoSugeridos(e.target.checked)} /> Só os indicados para o tipo de serviço desta unidade</label>
      ) : (
        <p className="nota">A unidade não tem tipo de serviço no cadastro; todos os indicadores aparecem.</p>
      )}
      {disponiveis.length === 0 ? <p className="nota">Nenhum indicador disponível com esse filtro.</p> : (
        <ul className="lista-checks vertical">
          {disponiveis.map((i) => {
            const st = statusDe(i.id);
            return (
              <li key={i.id}>
                <label className="check">
                  <input type="checkbox" checked={marcados.has(i.id)} onChange={(e) => setMarcados((s) => { const n = new Set(s); if (e.target.checked) n.add(i.id); else n.delete(i.id); return n; })} />
                  <span>
                    {i.nome_curto} <span className="nota mono">{i.codigo}</span>{" "}
                    {i.categoria === "igq" ? <span className="nota">· {pontosTexto(pontos(i.id))}</span> : <span className="nota">· {CATEGORIAS[i.categoria]}</span>}{" "}
                    {st && st !== "aprovada" && <Selo tipo="alerta">ficha {STATUS[st].rotulo.toLowerCase()}</Selo>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      <div className="linha-botoes">
        <button className="botao primario" disabled={!marcados.size} onClick={() => onIncluir([...marcados])}>Incluir {marcados.size || ""} no quadro</button>
        <button className="botao-link" onClick={() => setMarcados(new Set(disponiveis.map((i) => i.id)))}>Marcar todos</button>
      </div>
    </div>
  );
}
