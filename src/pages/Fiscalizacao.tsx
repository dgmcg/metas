import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { carregarContratos, carregarQuadros, type ContratoResumo, type Quadro } from "../lib/contratos";
import { STATUS_TRIMESTRE, trimestreAnterior, trimestreDe, type StatusTrimestre } from "../lib/apuracao";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";
import { Trecho } from "./Acervo";

interface TrimestreResumo {
  id: string;
  contrato_id: string;
  ano: number;
  trimestre: number;
  status: StatusTrimestre;
  versao: number;
  numero_parecer: string | null;
}

/** Último dia do trimestre (para saber se o quadro já valia nele). */
const fimTrimestre = (ano: number, tri: number) => new Date(ano, tri * 3, 0).toISOString().slice(0, 10);
const inicioTrimestre = (ano: number, tri: number) => `${ano}-${String((tri - 1) * 3 + 1).padStart(2, "0")}-01`;

export default function Fiscalizacao() {
  const { perfil } = useSessao();
  const editor = pode(perfil?.acessos ?? {}, "fiscalizacao", "edicao");
  const navegar = useNavigate();
  const sugerido = trimestreAnterior(trimestreDe(new Date()).ano, trimestreDe(new Date()).tri);
  const [ano, setAno] = useState(sugerido.ano);
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [quadros, setQuadros] = useState<Quadro[]>([]);
  const [trimestres, setTrimestres] = useState<TrimestreResumo[]>([]);
  const [filtro, setFiltro] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      carregarContratos(),
      carregarQuadros(),
      supabase.from("trimestres").select("id, contrato_id, ano, trimestre, status, versao, numero_parecer"),
    ])
      .then(([c, q, t]) => {
        if (t.error) throw t.error;
        setContratos(c);
        setQuadros(q);
        setTrimestres((t.data ?? []) as TrimestreResumo[]);
      })
      .catch((e) => setErro(mensagemErro(e)));
  }, []);

  const anos = useMemo(() => {
    const s = new Set<number>([sugerido.ano, sugerido.ano - 1, ...trimestres.map((t) => t.ano)]);
    return [...s].sort((a, b) => b - a);
  }, [trimestres, sugerido.ano]);

  const lista = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return (contratos ?? []).filter((c) =>
      !t || `${c.numero} ${c.unidade?.nome ?? ""} ${c.unidade?.sigla ?? ""} ${c.oss?.nome ?? ""}`.toLowerCase().includes(t),
    );
  }, [contratos, filtro]);

  /** O contrato tem quadro contratual que valia em algum mês do trimestre? */
  function temQuadro(contrato: string, tri: number) {
    const ini = inicioTrimestre(ano, tri);
    const fim = fimTrimestre(ano, tri);
    return quadros.some(
      (q) => q.contrato_id === contrato && q.status !== "rascunho" && q.vigencia_inicio !== null && q.vigencia_inicio <= fim && (q.vigencia_fim === null || q.vigencia_fim >= ini),
    );
  }

  async function abrir(contrato: string, tri: number) {
    setAbrindo(`${contrato}|${tri}`);
    setErro(null);
    const r = await supabase.rpc("abrir_trimestre", { p_contrato: contrato, p_ano: ano, p_trimestre: tri });
    setAbrindo(null);
    if (r.error) return setErro(mensagemErro(r.error));
    navegar(`/fiscalizacao/${r.data as string}`);
  }

  const resumo = useMemo(() => {
    const doAno = trimestres.filter((t) => t.ano === ano);
    return {
      abertos: doAno.filter((t) => t.status === "aberto").length,
      validados: doAno.filter((t) => t.status === "validado").length,
      retificacao: doAno.filter((t) => t.status === "em_retificacao").length,
    };
  }, [trimestres, ano]);

  if (!contratos && !erro) return <Carregando />;

  return (
    <>
      <Cabecalho
        titulo="Fiscalização CTAI"
        sub="Lançamento mensal dos resultados, conferência do trimestre, parecer técnico e validação. Cada trimestre validado fica travado; correções só por retificação, que guarda a versão anterior."
      >
        {editor && <Link className="botao" to="/fiscalizacao/importar">Importar parecer em PDF</Link>}
      </Cabecalho>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <section className="painel">
        <div className="cab-form">
          <label htmlFor="ano-fisc"><strong>Ano</strong></label>
          <select id="ano-fisc" value={ano} onChange={(e) => setAno(Number(e.target.value))}>
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <input
            type="search"
            placeholder="Filtrar por unidade, OSS ou contrato"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            aria-label="Filtrar contratos"
            style={{ flex: "1 1 240px" }}
          />
        </div>
        <div className="fatos">
          <span className="fato">{resumo.abertos} em lançamento</span>
          <span className="fato">{resumo.validados} validados</span>
          <span className="fato">{resumo.retificacao} em retificação</span>
        </div>

        {lista.length === 0 ? (
          <Aviso tipo="info" titulo="Nenhum contrato cadastrado">
            Os contratos são cadastrados em <Link to="/cadastros">Cadastros</Link> e o quadro de indicadores é formalizado no{" "}
            <Link to="/acervo">Acervo contratual</Link>. Só depois disso o trimestre pode ser aberto aqui.
          </Aviso>
        ) : (
          <div className="tabela-rolagem">
            <table className="matriz">
              <thead>
                <tr>
                  <th>Unidade · contrato</th>
                  {[1, 2, 3, 4].map((t) => <th key={t}>{t}º trimestre</th>)}
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.id}>
                    <th scope="row">
                      <div>{c.unidade?.sigla || c.unidade?.nome || "—"}</div>
                      <div className="lista-sub">{c.unidade?.nome} · Contrato {c.numero} · {c.oss?.nome}</div>
                    </th>
                    {[1, 2, 3, 4].map((tri) => {
                      const t = trimestres.find((x) => x.contrato_id === c.id && x.ano === ano && x.trimestre === tri);
                      if (t) {
                        const s = STATUS_TRIMESTRE[t.status];
                        return (
                          <td key={tri}>
                            <Link to={`/fiscalizacao/${t.id}`} className="celula-tri">
                              <Selo tipo={s.selo}>{s.rotulo}</Selo>
                              {t.numero_parecer && <span className="lista-sub">Parecer {t.numero_parecer}</span>}
                              {t.versao > 1 && <span className="lista-sub">{t.versao - 1}ª retificação</span>}
                            </Link>
                          </td>
                        );
                      }
                      if (!temQuadro(c.id, tri)) return <td key={tri}><span className="lista-sub" title="Sem quadro de indicadores formalizado para estes meses">sem quadro</span></td>;
                      return (
                        <td key={tri}>
                          {editor ? (
                            <button className="botao" disabled={abrindo !== null} onClick={() => abrir(c.id, tri)}>
                              {abrindo === `${c.id}|${tri}` ? "Abrindo…" : "Abrir"}
                            </button>
                          ) : (
                            <span className="lista-sub">não aberto</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <BuscaPareceres contratos={contratos ?? []} />
    </>
  );
}

interface Achado {
  id: string;
  trimestre_id: string;
  contrato_id: string;
  ano: number;
  trimestre: number;
  numero_parecer: string | null;
  arquivo_nome: string;
  trecho: string;
}

/** Busca no texto dos pareceres importados. */
function BuscaPareceres({ contratos }: { contratos: ContratoResumo[] }) {
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<Achado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  async function buscar(e: FormEvent) {
    e.preventDefault();
    if (!termo.trim()) return;
    setErro(null);
    const r = await supabase.rpc("buscar_pareceres", { p_termo: termo.trim() });
    if (r.error) return setErro(mensagemErro(r.error));
    setAchados((r.data ?? []) as Achado[]);
  }
  return (
    <section className="painel">
      <h2>Buscar nos pareceres importados</h2>
      <form className="cab-form" onSubmit={buscar}>
        <input type="search" placeholder="Ex.: glosa, escala médica, satisfação" value={termo} onChange={(e) => setTermo(e.target.value)} aria-label="Termo de busca" style={{ flex: "1 1 260px" }} />
        <button className="botao">Buscar</button>
      </form>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {achados && achados.length === 0 && <p className="nota">Nada encontrado.</p>}
      {achados && achados.length > 0 && (
        <ul className="lista-achados">
          {achados.map((a) => {
            const c = contratos.find((x) => x.id === a.contrato_id);
            return (
              <li key={a.id}>
                <Link to={`/fiscalizacao/${a.trimestre_id}`}>
                  {c?.unidade?.sigla || c?.unidade?.nome || "Contrato"} · {a.trimestre}º trimestre de {a.ano}{a.numero_parecer ? ` · Parecer ${a.numero_parecer}` : ""}
                </Link>
                <div><Trecho texto={a.trecho} /></div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

