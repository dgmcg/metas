import { useCallback, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { REGIMES, nomeInstrumento, ordemCronologica, type Instrumento } from "../lib/acervo";
import { carregarContratos, carregarInstrumentos, dataBr, moeda, type ContratoResumo } from "../lib/contratos";
import { nomesUsuarios } from "../lib/catalogo";
import InstrumentoForm from "../components/InstrumentoForm";
import QuadroContrato from "../components/QuadroContrato";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";

type Aba = "documentos" | "indicadores";

export default function Contrato() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const aba: Aba = params.get("aba") === "indicadores" ? "indicadores" : "documentos";
  const { perfil } = useSessao();
  const acessos = perfil?.acessos ?? {};
  const editarAcervo = pode(acessos, "acervo", "edicao") || pode(acessos, "admin", "edicao");
  const [contrato, setContrato] = useState<ContratoResumo | null>(null);
  const [docs, setDocs] = useState<Instrumento[] | null>(null);
  const [nomes, setNomes] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<Instrumento | "novo" | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [cs, is] = await Promise.all([carregarContratos(), carregarInstrumentos(id)]);
      const c = cs.find((x) => x.id === id) ?? null;
      if (!c) throw new Error("Contrato não encontrado ou sem permissão de leitura.");
      setContrato(c);
      const ord = [...is].sort(ordemCronologica);
      setDocs(ord);
      setNomes(await nomesUsuarios(ord.flatMap((i) => [i.criado_por, i.atualizado_por])));
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, [id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (erro && !contrato) return <Aviso tipo="erro">{erro}</Aviso>;
  if (!contrato || !docs) return <Carregando />;

  const mudarAba = (a: Aba) => setParams(a === "documentos" ? {} : { aba: a });

  return (
    <>
      <p className="nota"><Link to="/acervo">← Acervo contratual</Link></p>
      <Cabecalho
        titulo={`Contrato de Gestão nº ${contrato.numero}`}
        sub={`${contrato.unidade?.nome ?? "Unidade não informada"} · ${contrato.oss?.nome ?? "OSS não informada"}`}
      >
        {aba === "documentos" && editarAcervo && !form && (
          <button className="botao primario" onClick={() => setForm("novo")}>Incluir documento</button>
        )}
      </Cabecalho>

      <div className="fatos">
        <span className="fato">{contrato.modelo === "emergencial" ? "Emergencial" : "Regular"}</span>
        <span className="fato">{REGIMES[contrato.regime_qualidade]}</span>
        {contrato.vigencia_inicio && <span className="fato">Vigência: {dataBr(contrato.vigencia_inicio)} a {dataBr(contrato.vigencia_fim)}</span>}
        {contrato.processo_sei && <span className="fato mono">Processo {contrato.processo_sei}</span>}
      </div>

      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <div className="abas" role="tablist">
        <button role="tab" aria-selected={aba === "documentos"} className={aba === "documentos" ? "ativa" : ""} onClick={() => mudarAba("documentos")}>
          Documentos e linha do tempo <span className="contador">{docs.length}</span>
        </button>
        <button role="tab" aria-selected={aba === "indicadores"} className={aba === "indicadores" ? "ativa" : ""} onClick={() => mudarAba("indicadores")}>
          Indicadores e metas do contrato
        </button>
      </div>

      {aba === "indicadores" ? (
        <QuadroContrato contrato={contrato} instrumentos={docs} />
      ) : (
        <>
          {form && (
            <InstrumentoForm
              contratoId={contrato.id}
              contratoNumero={contrato.numero}
              existente={form === "novo" ? null : form}
              onCancelar={() => setForm(null)}
              onSalvo={async () => {
                setForm(null);
                await carregar();
              }}
            />
          )}
          <section className="painel">
            <h2>Linha do tempo</h2>
            {docs.length === 0 ? (
              <p className="nota">Nenhum documento cadastrado. Comece pelo contrato original e depois inclua os termos aditivos, rerratificações e apostilamentos.</p>
            ) : (
              <ol className="linha-tempo">
                {docs.map((d) => (
                  <li key={d.id} className={d.altera_metas ? "marca" : ""}>
                    <div className="lt-data mono">{dataBr(d.vigencia_inicio ?? d.data_assinatura)}</div>
                    <div className="lt-corpo">
                      <div className="cab-form">
                        <strong>{nomeInstrumento(d)}</strong>
                        {d.altera_metas && <Selo tipo="info">Altera metas</Selo>}
                        {!d.arquivo_hash && <Selo tipo="neutro">Sem PDF lido</Selo>}
                      </div>
                      <p>{d.objeto || <span className="nota">Objeto não informado.</span>}</p>
                      <p className="nota">
                        {d.vigencia_inicio && <>Vigência {dataBr(d.vigencia_inicio)}{d.vigencia_fim ? ` a ${dataBr(d.vigencia_fim)}` : ""} · </>}
                        {d.data_assinatura && <>assinado em {dataBr(d.data_assinatura)} · </>}
                        {d.data_publicacao && <>publicado em {dataBr(d.data_publicacao)} · </>}
                        {d.valor !== null && <>{moeda(d.valor)} · </>}
                        {d.documento_sei && <>SEI {d.documento_sei} · </>}
                        cadastrado por {nomes[d.criado_por ?? ""] ?? "—"}
                      </p>
                      <div className="linha-botoes">
                        {d.arquivo_hash && <Link className="botao" to={`/acervo/instrumento/${d.id}`}>Ler o texto</Link>}
                        {d.link_documento && (
                          <a className="botao" href={d.link_documento} target="_blank" rel="noopener noreferrer">Abrir o documento ↗</a>
                        )}
                        {editarAcervo && <button className="botao-link" onClick={() => setForm(d)}>Editar</button>}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </>
  );
}
