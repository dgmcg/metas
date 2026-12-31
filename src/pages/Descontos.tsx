import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { useSessao } from "../lib/sessao";
import { pode } from "../lib/areas";
import { carregarContratos, type ContratoResumo } from "../lib/contratos";
import {
  carregarApontamentos, csvApontamentos, mesAno, ORIGENS, pendentesDeGeracao, reais, resumo, STATUS,
  type Apontamento, type Origem, type StatusDesconto,
} from "../lib/descontos";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";

export default function Descontos() {
  const { perfil } = useSessao();
  const editor = pode(perfil?.acessos ?? {}, "descontos", "edicao");
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [lista, setLista] = useState<Apontamento[]>([]);
  const [pendentes, setPendentes] = useState<Awaited<ReturnType<typeof pendentesDeGeracao>>>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [gerando, setGerando] = useState<string | null>(null);
  const [fContrato, setFContrato] = useState("");
  const [fAno, setFAno] = useState("");
  const [fStatus, setFStatus] = useState<"" | "abertos" | StatusDesconto>("abertos");
  const [fOrigem, setFOrigem] = useState<"" | Origem>("");

  const carregar = useCallback(async () => {
    try {
      const [c, a, p] = await Promise.all([carregarContratos(), carregarApontamentos(), pendentesDeGeracao()]);
      setContratos(c);
      setLista(a);
      setPendentes(p);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  useEffect(() => void carregar(), [carregar]);

  const nome = useCallback(
    (id: string) => {
      const c = contratos?.find((x) => x.id === id);
      return c?.unidade?.sigla || c?.unidade?.nome || "Contrato";
    },
    [contratos],
  );

  const filtrada = useMemo(
    () =>
      lista.filter(
        (a) =>
          (!fContrato || a.contrato_id === fContrato) &&
          (!fAno || a.ano === Number(fAno)) &&
          (!fOrigem || a.origem === fOrigem) &&
          (!fStatus || (fStatus === "abertos" ? STATUS[a.status].aberto : a.status === fStatus)),
      ),
    [lista, fContrato, fAno, fStatus, fOrigem],
  );
  const r = resumo(lista.filter((a) => (!fContrato || a.contrato_id === fContrato) && (!fAno || a.ano === Number(fAno))));
  const anos = [...new Set(lista.map((a) => a.ano))].sort((a, b) => b - a);

  async function gerar(id: string) {
    setGerando(id);
    setErro(null);
    setMsg(null);
    const x = await supabase.rpc("gerar_apontamentos", { p_trimestre: id });
    setGerando(null);
    if (x.error) return setErro(mensagemErro(x.error));
    setMsg(x.data ? `${x.data} apontamento(s) gerado(s).` : "Parecer sem desconto: nada a apontar. A geração ficou registrada.");
    await carregar();
  }

  function exportar() {
    const blob = new Blob([csvApontamentos(filtrada, nome)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `descontos_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (!contratos && !erro) return <Carregando />;

  return (
    <>
      <Cabecalho
        titulo="Descontos"
        sub="Apontamentos gerados do parecer CTAI validado, com valor em R$ sobre o repasse mensal, e o caminho de cada um: notificação, defesa, recurso hierárquico e aplicação no repasse. A compensação de produção (art. 15-A) é feita sozinha."
      >
        <Link className="botao" to="/descontos/repasses">Repasses dos contratos</Link>
        {editor && <Link className="botao" to="/descontos/historico">Importar histórico (AppSheet)</Link>}
      </Cabecalho>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}
      {msg && <Aviso tipo="ok">{msg}</Aviso>}

      {pendentes.length > 0 && (
        <section className="painel">
          <h2>Pareceres validados aguardando geração</h2>
          <p className="nota">A geração lê a última validação do trimestre. Se o parecer for retificado, ele volta para esta lista.</p>
          <table className="dados">
            <thead><tr><th>Unidade</th><th>Trimestre</th><th>Parecer</th><th>Versão</th><th></th></tr></thead>
            <tbody>
              {pendentes.map((t) => (
                <tr key={t.id}>
                  <td>{nome(t.contrato_id)}</td>
                  <td>{t.trimestre}º/{t.ano}</td>
                  <td>{t.numero_parecer ?? "—"}</td>
                  <td>{t.versao === 1 ? "original" : `${t.versao - 1}ª retificação`}</td>
                  <td>{editor ? <button className="botao primario" disabled={gerando !== null} onClick={() => gerar(t.id)}>{gerando === t.id ? "Gerando…" : "Gerar apontamentos"}</button> : <span className="lista-sub">aguardando</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="painel">
        <div className="resumo-mon">
          <div className="cartao-igq"><span className="lista-sub">Em andamento</span><strong className="igq-numero">{reais(r.emAberto)}</strong><span>{r.semValor ? `${r.semValor} sem valor (falta repasse)` : "apontado, notificado, em defesa ou recurso"}</span></div>
          <div className="cartao-igq"><span className="lista-sub">Aplicado no repasse</span><strong className="igq-numero">{reais(r.aplicado)}</strong><span>valor final após decisões</span></div>
          <div className="cartao-igq"><span className="lista-sub">Compensado (art. 15-A)</span><strong className="igq-numero">{reais(r.compensado)}</strong><span>valor que deixou de ser descontado</span></div>
        </div>
        <div className="cab-form" style={{ marginTop: 12 }}>
          <select aria-label="Contrato" value={fContrato} onChange={(e) => setFContrato(e.target.value)}>
            <option value="">Todas as unidades</option>
            {(contratos ?? []).map((c) => <option key={c.id} value={c.id}>{c.unidade?.sigla || c.unidade?.nome} · {c.numero}</option>)}
          </select>
          <select aria-label="Ano" value={fAno} onChange={(e) => setFAno(e.target.value)}>
            <option value="">Todos os anos</option>
            {anos.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select aria-label="Situação" value={fStatus} onChange={(e) => setFStatus(e.target.value as typeof fStatus)}>
            <option value="abertos">Em andamento</option>
            <option value="">Todas as situações</option>
            {(Object.keys(STATUS) as StatusDesconto[]).map((s) => <option key={s} value={s}>{STATUS[s].rotulo}</option>)}
          </select>
          <select aria-label="Origem" value={fOrigem} onChange={(e) => setFOrigem(e.target.value as typeof fOrigem)}>
            <option value="">Todas as origens</option>
            {(Object.keys(ORIGENS) as Origem[]).map((o) => <option key={o} value={o}>{ORIGENS[o]}</option>)}
          </select>
          <button className="botao" style={{ marginLeft: "auto" }} disabled={!filtrada.length} onClick={exportar}>Baixar planilha (.csv)</button>
        </div>
        {filtrada.length === 0 ? (
          <p className="nota">Nenhum apontamento com esses filtros.</p>
        ) : (
          <div className="tabela-rolagem">
            <table className="dados">
              <thead><tr><th>Unidade</th><th>Período</th><th>Apontamento</th><th>Desconto</th><th>Valor</th><th>Situação</th></tr></thead>
              <tbody>
                {filtrada.map((a) => (
                  <tr key={a.id}>
                    <td>{nome(a.contrato_id)}</td>
                    <td>{a.competencia ? mesAno(a.competencia) : `${a.trimestre}º/${a.ano}`}<div className="lista-sub">Parecer {a.numero_parecer ?? "—"}</div></td>
                    <td><Link to={`/descontos/${a.id}`}>{a.descricao}</Link><div className="lista-sub">{ORIGENS[a.origem]}</div></td>
                    <td className="num">{a.percentual === null ? <span className="lista-sub">histórico</span> : <>{a.percentual.toLocaleString("pt-BR")}{a.origem === "producao" ? " p.p." : "%"}</>}</td>
                    <td className="num">
                      {a.valor_final === null ? <Selo tipo="alerta">falta repasse</Selo> : reais(a.valor_final)}
                      {a.valor_calculado !== null && a.valor_final !== null && a.valor_final !== a.valor_calculado && <div className="lista-sub">calculado {reais(a.valor_calculado)}</div>}
                    </td>
                    <td>
                      <Selo tipo={STATUS[a.status].selo}>{STATUS[a.status].rotulo}</Selo>
                      {a.compensavel && STATUS[a.status].aberto && <div className="lista-sub">compensável até o {a.compensar_ate}º/{a.ano}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
