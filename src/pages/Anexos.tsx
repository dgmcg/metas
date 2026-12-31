import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { mensagemErro } from "../lib/supabase";
import { carregarCatalogo, carregarComponentes, carregarVersoes, type LinhaCatalogo } from "../lib/catalogo";
import { numeroBr, somaPontos, type Grupo, type Indicador as TIndicador } from "../lib/fichas";
import { carregarContratos, carregarItens, carregarQuadros } from "../lib/contratos";
import { STATUS_QUADRO } from "../lib/acervo";
import { supabase } from "../lib/supabase";
import { baixar, montarAnexo, type ItemAnexo } from "../lib/anexo";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

export default function Anexos() {
  const [params] = useSearchParams();
  const q = params.get("quadro");
  return q ? <AnexoDoQuadro id={q} /> : <AnexoDoCatalogo />;
}

/** Anexo técnico de um contrato: os indicadores do quadro, a tabela do IGQ e as metas de produção. */
function AnexoDoQuadro({ id }: { id: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [info, setInfo] = useState<{ contrato: string; contratoId: string; versao: number; status: string; total: number; minuta: boolean } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [titulo, setTitulo] = useState("Anexo Técnico · Indicadores e metas do contrato");
  const [quadroOk, setQuadroOk] = useState(true);
  const [fichasOk, setFichasOk] = useState(true);
  const [base, setBase] = useState<{ itens: ItemAnexo[]; grupos: Grupo[]; extras: Pick<Parameters<typeof montarAnexo>[2], "tabelaIgq" | "producao" | "descontos">; sub: string } | null>(null);
  const ref = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    (async () => {
      const qs = await carregarQuadros();
      const q = qs.find((x) => x.id === id);
      if (!q) throw new Error("Quadro não encontrado.");
      const [cs, its, g, inds] = await Promise.all([
        carregarContratos(),
        carregarItens([q.id]),
        supabase.from("grupos_indicador").select("id, nome, ordem, ativo").order("ordem"),
        supabase.from("indicadores").select("*"),
      ]);
      if (g.error) throw g.error;
      if (inds.error) throw inds.error;
      const c = cs.find((x) => x.id === q.contrato_id);
      const lista = its[q.id] ?? [];
      const versoes = await carregarVersoes({ ids: lista.map((i) => i.ficha_versao_id) });
      const itens: ItemAnexo[] = lista.map((i) => ({
        indicador: (inds.data as TIndicador[]).find((x) => x.id === i.indicador_id)!,
        versao: versoes.find((v) => v.id === i.ficha_versao_id)!,
        comps: i.comps,
      }));
      const prod = lista.filter((i) => i.categoria === "quantitativo" && i.valorado).map((i) => ({ nome: i.nome_curto, meta_mensal: i.meta_mensal, faixas: i.faixas_repasse }));
      const descontos = q.regime === "por_indicador" ? Object.fromEntries(lista.map((i) => [i.indicador_id, i.desconto_percentual])) : undefined;
      const sub = `Contrato de Gestão nº ${c?.numero ?? ""} · ${c?.unidade?.nome ?? ""} · quadro versão ${q.versao} (${STATUS_QUADRO[q.status].rotulo.toLowerCase()})`;
      setBase({ itens, grupos: (g.data ?? []) as Grupo[], extras: { tabelaIgq: q.regime === "igq" ? q.tabela_igq : undefined, producao: prod, descontos }, sub });
      setInfo({
        contrato: c?.numero ?? "", contratoId: q.contrato_id, versao: q.versao, status: STATUS_QUADRO[q.status].rotulo,
        total: lista.filter((i) => i.categoria === "igq").reduce((s, i) => s + somaPontos(i.comps), 0),
        minuta: q.status === "rascunho" || itens.some((i) => i.versao.status !== "aprovada"),
      });
    })().catch((e) => setErro(mensagemErro(e)));
  }, [id]);

  useEffect(() => {
    if (!base || !info) return;
    setHtml(montarAnexo(base.itens, base.grupos, { titulo, subtitulo: base.sub, incluirQuadro: quadroOk, incluirFichas: fichasOk, minuta: info.minuta, ...base.extras }));
  }, [base, info, titulo, quadroOk, fichasOk]);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!info || html === null) return <Carregando texto="Montando o anexo do contrato…" />;
  const nome = `anexo-tecnico-CG-${info.contrato.replace(/\W+/g, "-")}-v${info.versao}`;
  return (
    <>
      <p className="nota"><Link to={`/acervo/${info.contratoId}?aba=indicadores`}>← Contrato {info.contrato}</Link></p>
      <Cabecalho titulo={`Anexo técnico do contrato ${info.contrato}`} sub={`Quadro versão ${info.versao} · ${info.status}`}>
        <button className="botao primario" onClick={() => baixar(html, nome, "doc")}>Baixar Word (.doc)</button>
        <button className="botao" onClick={() => ref.current?.contentWindow?.print()}>Imprimir ou salvar em PDF</button>
        <button className="botao" onClick={() => baixar(html, nome, "html")}>Baixar .html</button>
      </Cabecalho>
      {info.minuta && <Aviso tipo="alerta">O quadro ainda é rascunho ou usa fichas não aprovadas: o documento sai marcado como MINUTA.</Aviso>}
      <div className="layout-ficha">
        <aside className="painel">
          <Campo rotulo="Título" id="aq-tit"><input id="aq-tit" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></Campo>
          <label className="check"><input type="checkbox" checked={quadroOk} onChange={(e) => setQuadroOk(e.target.checked)} /> Quadros de indicadores e metas</label>
          <label className="check"><input type="checkbox" checked={fichasOk} onChange={(e) => setFichasOk(e.target.checked)} /> Fichas técnicas</label>
          <p className="nota">Pontos do IGQ no quadro: <strong className="mono">{numeroBr(info.total)}</strong></p>
        </aside>
        <section className="painel">
          <iframe ref={ref} className="previa-anexo" title="Prévia do anexo técnico do contrato" srcDoc={html} />
        </section>
      </div>
    </>
  );
}

function AnexoDoCatalogo() {
  const [dados, setDados] = useState<{ grupos: Grupo[]; linhas: LinhaCatalogo[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [incluirRascunhos, setIncluirRascunhos] = useState(false);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [titulo, setTitulo] = useState("Anexo Técnico III · Indicadores de Qualidade (Índice Global de Qualidade)");
  const [subtitulo, setSubtitulo] = useState("");
  const [quadro, setQuadro] = useState(true);
  const [fichas, setFichas] = useState(true);
  const [itens, setItens] = useState<ItemAnexo[] | null>(null);
  const quadroRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    carregarCatalogo()
      .then((d) => {
        setDados(d);
        setMarcados(new Set(d.linhas.filter((l) => l.vigente && l.indicador.ativo).map((l) => l.indicador.id)));
      })
      .catch((e) => setErro(mensagemErro(e)));
  }, []);

  // versão usada para cada indicador: a aprovada; com a opção, a aberta (rascunho/em aprovação) se houver
  const escolha = useMemo(() => {
    const m: Record<string, string> = {};
    for (const l of dados?.linhas ?? []) {
      const v = incluirRascunhos ? l.aberta ?? l.vigente : l.vigente;
      if (v) m[l.indicador.id] = v.id;
    }
    return m;
  }, [dados, incluirRascunhos]);

  useEffect(() => {
    if (!dados) return;
    const ids = dados.linhas.filter((l) => marcados.has(l.indicador.id) && escolha[l.indicador.id]).map((l) => escolha[l.indicador.id]);
    let vivo = true;
    setItens(null);
    Promise.all([carregarVersoes({ ids }), carregarComponentes(ids)])
      .then(([versoes, comps]) => {
        if (!vivo) return;
        const lista: ItemAnexo[] = [];
        for (const l of dados.linhas) {
          const v = versoes.find((x) => x.id === escolha[l.indicador.id]);
          if (marcados.has(l.indicador.id) && v) lista.push({ indicador: l.indicador, versao: v, comps: comps[v.id] ?? [] });
        }
        setItens(lista);
      })
      .catch((e) => setErro(mensagemErro(e)));
    return () => {
      vivo = false;
    };
  }, [dados, marcados, escolha]);

  const minuta = (itens ?? []).some((i) => i.versao.status !== "aprovada");
  const html = useMemo(
    () => (itens && dados ? montarAnexo(itens, dados.grupos, { titulo, subtitulo, incluirQuadro: quadro, incluirFichas: fichas, minuta }) : ""),
    [itens, dados, titulo, subtitulo, quadro, fichas, minuta],
  );
  const total = (itens ?? []).filter((i) => i.indicador.categoria === "igq").reduce((s, i) => s + somaPontos(i.comps), 0);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!dados) return <Carregando />;

  const alternar = (id: string) =>
    setMarcados((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const nomeArquivo = "anexo-tecnico-indicadores";

  return (
    <>
      <p className="nota"><Link to="/modelagem">← Catálogo de indicadores</Link></p>
      <Cabecalho titulo="Gerar anexo técnico" sub="Escolha os indicadores; o sistema monta o quadro de pontuação e as fichas técnicas, prontos para o termo aditivo.">
        <button className="botao primario" disabled={!html} onClick={() => baixar(html, nomeArquivo, "doc")}>Baixar Word (.doc)</button>
        <button className="botao" disabled={!html} onClick={() => quadroRef.current?.contentWindow?.print()}>Imprimir ou salvar em PDF</button>
        <button className="botao" disabled={!html} onClick={() => baixar(html, nomeArquivo, "html")}>Baixar .html</button>
      </Cabecalho>

      <div className="layout-ficha">
        <aside className="painel">
          <Campo rotulo="Título" id="an-tit"><input id="an-tit" value={titulo} onChange={(e) => setTitulo(e.target.value)} /></Campo>
          <Campo rotulo="Subtítulo (opcional)" id="an-sub" ajuda="Ex.: Contrato de Gestão nº 000/2026 · Hospital X">
            <input id="an-sub" value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} />
          </Campo>
          <label className="check"><input type="checkbox" checked={quadro} onChange={(e) => setQuadro(e.target.checked)} /> Quadro de pontuação</label>
          <label className="check"><input type="checkbox" checked={fichas} onChange={(e) => setFichas(e.target.checked)} /> Fichas técnicas</label>
          <label className="check">
            <input
              type="checkbox"
              checked={incluirRascunhos}
              onChange={(e) => {
                const com = e.target.checked;
                setIncluirRascunhos(com);
                // ao incluir rascunhos, já marca todos os indicadores ativos que passam a ter versão
                if (com) setMarcados(new Set(dados.linhas.filter((l) => l.indicador.ativo && (l.aberta ?? l.vigente)).map((l) => l.indicador.id)));
              }}
            />
            Usar rascunhos e fichas em aprovação (gera MINUTA)
          </label>
          <p className="nota">
            Pontuação do IGQ selecionada: <strong className="mono">{numeroBr(total)}</strong> de 100
          </p>
          {itens && total !== 100 && (dados.linhas.some((l) => marcados.has(l.indicador.id) && l.indicador.categoria === "igq")) && (
            <Aviso tipo="alerta">A soma dos indicadores do IGQ selecionados não fecha 100 pontos.</Aviso>
          )}
          <div className="linha-botoes">
            <button className="botao-link" onClick={() => setMarcados(new Set(dados.linhas.filter((l) => escolha[l.indicador.id]).map((l) => l.indicador.id)))}>Marcar todos</button>
            <button className="botao-link" onClick={() => setMarcados(new Set())}>Desmarcar todos</button>
          </div>
          <ul className="lista-checks vertical">
            {dados.linhas.map((l) => {
              const disponivel = Boolean(escolha[l.indicador.id]);
              const v = incluirRascunhos ? l.aberta ?? l.vigente : l.vigente;
              return (
                <li key={l.indicador.id}>
                  <label className={`check ${disponivel ? "" : "desabilitado"}`}>
                    <input type="checkbox" disabled={!disponivel} checked={marcados.has(l.indicador.id) && disponivel} onChange={() => alternar(l.indicador.id)} />
                    <span>
                      {l.indicador.nome_curto}{" "}
                      {v ? <Selo tipo={v.status === "aprovada" ? "ok" : "alerta"}>v{v.versao}</Selo> : <Selo tipo="neutro">sem versão aprovada</Selo>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </aside>
        <section className="painel">
          {minuta && <Aviso tipo="alerta">O documento contém fichas não aprovadas e sai marcado como MINUTA.</Aviso>}
          {!itens ? (
            <Carregando texto="Montando o documento…" />
          ) : itens.length === 0 ? (
            <p className="nota">Nenhum indicador selecionado com versão disponível.</p>
          ) : (
            <iframe ref={quadroRef} className="previa-anexo" title="Prévia do anexo técnico" srcDoc={html} />
          )}
        </section>
      </div>
    </>
  );
}
