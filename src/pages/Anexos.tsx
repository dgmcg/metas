import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { mensagemErro } from "../lib/supabase";
import { carregarCatalogo, carregarComponentes, carregarVersoes, type LinhaCatalogo } from "../lib/catalogo";
import { numeroBr, somaPontos, type Grupo } from "../lib/fichas";
import { baixar, montarAnexo, type ItemAnexo } from "../lib/anexo";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

export default function Anexos() {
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
