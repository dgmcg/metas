import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { MARCA_PAGINA, linhasComTermo, nomeInstrumento, normalizar, sumario, type Instrumento as TInstrumento } from "../lib/acervo";
import { dataBr } from "../lib/contratos";
import { Aviso, Cabecalho, Carregando } from "../components/ui";

/** Destaca o termo buscado numa linha, ignorando acentos. */
function Linha({ texto, termo }: { texto: string; termo: string }) {
  const t = normalizar(termo.trim());
  if (t.length < 2) return <>{texto}</>;
  const base = normalizar(texto);
  const partes: (string | JSX.Element)[] = [];
  let i = 0;
  let k = 0;
  for (;;) {
    const p = base.indexOf(t, i);
    if (p < 0) break;
    partes.push(texto.slice(i, p), <mark key={k++}>{texto.slice(p, p + t.length)}</mark>);
    i = p + t.length;
  }
  partes.push(texto.slice(i));
  return <>{partes}</>;
}

export default function Instrumento() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const [doc, setDoc] = useState<(TInstrumento & { contrato: { numero: string } | null }) | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [termo, setTermo] = useState(params.get("busca") ?? "");
  const [atual, setAtual] = useState(0);
  const textoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    supabase
      .from("instrumentos")
      .select("*, contrato:contratos(numero)")
      .eq("id", id)
      .single()
      .then(({ data, error }) => {
        if (error) setErro(mensagemErro(error));
        else setDoc(data as never);
      });
  }, [id]);

  const linhas = useMemo(() => (doc?.texto ?? "").split("\n"), [doc]);
  const indice = useMemo(() => sumario(doc?.texto ?? ""), [doc]);
  const titulos = useMemo(() => new Set(indice.map((s) => s.linha)), [indice]);
  const achados = useMemo(() => linhasComTermo(doc?.texto ?? "", termo), [doc, termo]);

  const irPara = (linha: number) => {
    document.getElementById(`l-${linha}`)?.scrollIntoView({ block: "center" });
  };

  useEffect(() => {
    setAtual(0);
  }, [termo]);
  useEffect(() => {
    if (achados.length) irPara(achados[Math.min(atual, achados.length - 1)]);
  }, [achados, atual]);

  if (erro) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!doc) return <Carregando />;

  return (
    <>
      <p className="nota"><Link to={`/acervo/${doc.contrato_id}`}>← Contrato {doc.contrato?.numero ?? ""}</Link></p>
      <Cabecalho titulo={`${nomeInstrumento(doc)} · CG ${doc.contrato?.numero ?? ""}`} sub={doc.objeto || undefined}>
        {doc.link_documento && <a className="botao" href={doc.link_documento} target="_blank" rel="noopener noreferrer">Abrir o documento oficial ↗</a>}
      </Cabecalho>
      <Aviso tipo="info">
        Versão de leitura, gerada a partir do PDF. O documento oficial é o do SEI. Tabelas podem aparecer desalinhadas: na dúvida, confira no original.
      </Aviso>
      <div className="fatos">
        {doc.vigencia_inicio && <span className="fato">Vigência: {dataBr(doc.vigencia_inicio)}{doc.vigencia_fim ? ` a ${dataBr(doc.vigencia_fim)}` : ""}</span>}
        {doc.documento_sei && <span className="fato mono">SEI {doc.documento_sei}</span>}
        {doc.arquivo_paginas && <span className="fato">{doc.arquivo_paginas} páginas</span>}
        {doc.arquivo_hash && <span className="fato mono" title={doc.arquivo_hash}>SHA-256 {doc.arquivo_hash.slice(0, 12)}…</span>}
      </div>

      {!doc.texto ? (
        <p className="nota">Este documento não tem texto lido. Edite-o no contrato e escolha o PDF.</p>
      ) : (
        <div className="layout-ficha">
          <aside className="painel sumario-doc">
            <label htmlFor="busca-doc"><strong>Procurar neste documento</strong></label>
            <input id="busca-doc" type="search" value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Ex.: vigência" />
            {termo.trim().length >= 2 && (
              <div className="linha-botoes">
                <span className="nota">{achados.length ? `${Math.min(atual, achados.length - 1) + 1} de ${achados.length}` : "Nada encontrado"}</span>
                <button className="botao-link" disabled={!achados.length} onClick={() => setAtual((a) => (a - 1 + achados.length) % achados.length)}>↑ anterior</button>
                <button className="botao-link" disabled={!achados.length} onClick={() => setAtual((a) => (a + 1) % achados.length)}>↓ próximo</button>
              </div>
            )}
            <h2>Sumário</h2>
            {indice.length === 0 ? (
              <p className="nota">Não encontramos cláusulas ou anexos com título.</p>
            ) : (
              <ul className="lista-sumario">
                {indice.map((s) => (
                  <li key={s.linha}>
                    <button className="botao-link" onClick={() => irPara(s.linha)}>{s.titulo}</button>
                    <span className="nota"> p. {s.pagina}</span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <section className="painel texto-documento" ref={textoRef}>
            {linhas.map((l, i) => {
              const m = MARCA_PAGINA.exec(l);
              if (m) return <div key={i} id={`l-${i}`} className="marca-pagina">página {m[1]}</div>;
              if (titulos.has(i)) return <h3 key={i} id={`l-${i}`}><Linha texto={l} termo={termo} /></h3>;
              return <p key={i} id={`l-${i}`} className={achados[atual] === i ? "linha-atual" : undefined}><Linha texto={l} termo={termo} /></p>;
            })}
          </section>
        </div>
      )}
    </>
  );
}
