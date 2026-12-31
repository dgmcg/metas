import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { REGIMES, STATUS_QUADRO, nomeInstrumento, type Instrumento, type TipoInstrumento } from "../lib/acervo";
import { carregarContratos, carregarInstrumentos, carregarQuadros, dataBr, type ContratoResumo, type Quadro } from "../lib/contratos";
import { Aviso, Cabecalho, Campo, Carregando, Selo } from "../components/ui";

interface Resultado {
  instrumento_id: string;
  contrato_id: string;
  tipo: TipoInstrumento;
  numero: string;
  trecho: string;
}

/** Converte «termo» em destaque, sem interpretar HTML do texto. */
export function Trecho({ texto }: { texto: string }) {
  const partes = texto.split(/(«[^»]*»)/g);
  return (
    <span className="trecho">
      {partes.map((p, i) => (p.startsWith("«") ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}
    </span>
  );
}

export default function Acervo() {
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [instrumentos, setInstrumentos] = useState<Instrumento[]>([]);
  const [quadros, setQuadros] = useState<Quadro[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  const [modelo, setModelo] = useState("");
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<Resultado[] | null>(null);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    Promise.all([carregarContratos(), carregarInstrumentos(), carregarQuadros()])
      .then(([c, i, q]) => {
        setContratos(c);
        setInstrumentos(i);
        setQuadros(q);
      })
      .catch((e) => setErro(mensagemErro(e)));
  }, []);

  const lista = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return (contratos ?? []).filter((c) => {
      if (modelo && c.modelo !== modelo) return false;
      if (!t) return true;
      return `${c.numero} ${c.unidade?.nome ?? ""} ${c.unidade?.sigla ?? ""} ${c.oss?.nome ?? ""}`.toLowerCase().includes(t);
    });
  }, [contratos, filtro, modelo]);

  async function buscar(e: FormEvent) {
    e.preventDefault();
    if (termo.trim().length < 3) return;
    setBuscando(true);
    setErro(null);
    const r = await supabase.rpc("buscar_acervo", { p_termo: termo.trim(), p_limite: 60 });
    setBuscando(false);
    if (r.error) return setErro(mensagemErro(r.error));
    setResultados((r.data ?? []) as Resultado[]);
  }

  const contratoPorId = (id: string) => contratos?.find((c) => c.id === id);

  return (
    <>
      <Cabecalho
        titulo="Acervo contratual"
        sub="Contratos, termos aditivos, rerratificações e apostilamentos, com o texto de cada documento para leitura e busca. O documento oficial continua sendo o PDF no SEI."
      />
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <section className="painel">
        <form className="cab-form" onSubmit={buscar} role="search">
          <label htmlFor="busca-acervo"><strong>Buscar em todos os documentos</strong></label>
          <input
            id="busca-acervo"
            type="search"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            placeholder='Ex.: intervalo de substituição, "ponto facultativo", cirurgias -urologia'
          />
          <button className="botao primario" type="submit" disabled={buscando || termo.trim().length < 3}>
            {buscando ? "Buscando…" : "Buscar"}
          </button>
        </form>
        <p className="nota">Use aspas para a expressão exata e o sinal de menos para excluir uma palavra.</p>
        {resultados && (
          <div className="resultados-busca">
            <p className="nota">{resultados.length === 0 ? "Nenhum documento encontrado." : `${resultados.length} documento(s) encontrado(s).`}</p>
            <ul className="lista-resultados">
              {resultados.map((r) => {
                const c = contratoPorId(r.contrato_id);
                return (
                  <li key={r.instrumento_id}>
                    <Link to={`/acervo/instrumento/${r.instrumento_id}?busca=${encodeURIComponent(termo.trim().replace(/["-]/g, " "))}`}>
                      {nomeInstrumento(r)} · CG {c?.numero ?? "?"} {c?.unidade?.sigla ? `· ${c.unidade.sigla}` : c?.unidade?.nome ? `· ${c.unidade.nome}` : ""}
                    </Link>
                    <Trecho texto={r.trecho} />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <section className="painel">
        <div className="grade-filtros">
          <Campo rotulo="Filtrar contratos" id="ac-filtro">
            <input id="ac-filtro" type="search" placeholder="Número, unidade ou OSS" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          </Campo>
          <Campo rotulo="Modelo" id="ac-modelo">
            <select id="ac-modelo" value={modelo} onChange={(e) => setModelo(e.target.value)}>
              <option value="">Todos</option>
              <option value="regular">Regular</option>
              <option value="emergencial">Emergencial</option>
            </select>
          </Campo>
        </div>
        {!contratos ? (
          <Carregando />
        ) : contratos.length === 0 ? (
          <Aviso tipo="info" titulo="Nenhum contrato cadastrado">
            Cadastre OSS, unidades e contratos em <Link to="/cadastros">Cadastros base</Link>. Depois, os documentos de cada contrato entram aqui.
          </Aviso>
        ) : (
          <div className="tabela-rolagem">
            <table className="dados">
              <thead>
                <tr><th>Contrato</th><th>Unidade</th><th>OSS</th><th>Documentos</th><th>Quadro de indicadores</th></tr>
              </thead>
              <tbody>
                {lista.map((c) => {
                  const docs = instrumentos.filter((i) => i.contrato_id === c.id);
                  const qs = quadros.filter((q) => q.contrato_id === c.id);
                  const vigente = qs.find((q) => q.status === "contratual");
                  const rasc = qs.find((q) => q.status === "rascunho");
                  return (
                    <tr key={c.id}>
                      <td>
                        <Link to={`/acervo/${c.id}`} className="mono">{c.numero}</Link>
                        {c.modelo === "emergencial" && <> <Selo tipo="alerta">Emergencial</Selo></>}
                      </td>
                      <td>{c.unidade?.nome ?? "—"}</td>
                      <td>{c.oss?.nome ?? "—"}</td>
                      <td className="mono">{docs.length}</td>
                      <td>
                        <span className="linha-selos">
                          {vigente ? (
                            <Selo tipo="ok">v{vigente.versao} desde {dataBr(vigente.vigencia_inicio)}</Selo>
                          ) : (
                            <Selo tipo="neutro">Sem quadro contratual</Selo>
                          )}
                          {rasc && <Selo tipo={STATUS_QUADRO.rascunho.selo}>v{rasc.versao} em rascunho</Selo>}
                        </span>
                        {vigente && <div className="nota">{REGIMES[vigente.regime]}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
