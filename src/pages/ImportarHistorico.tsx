// Importação do histórico de descontos do AppSheet (aba "Desconto" baixada em CSV).
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase, mensagemErro } from "../lib/supabase";
import { carregarContratos, type ContratoResumo } from "../lib/contratos";
import { STATUS, reais, type StatusDesconto } from "../lib/descontos";
import { conferirLinha, lerPlanilhaDescontos, montarItem, sugerirMapa, type LinhaHistorico } from "../lib/historico";
import { Aviso, Cabecalho, Carregando, Selo } from "../components/ui";

export default function ImportarHistorico() {
  const [contratos, setContratos] = useState<ContratoResumo[] | null>(null);
  const [linhas, setLinhas] = useState<LinhaHistorico[] | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [mapa, setMapa] = useState<Record<string, string>>({});
  const [salvos, setSalvos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<{ feitos: number; total: number; novos: number; existentes: number; erros: string[] } | null>(null);
  const [rodando, setRodando] = useState(false);

  useEffect(() => {
    Promise.all([carregarContratos(), supabase.from("mapa_unidades_historico").select("codigo, contrato_id")])
      .then(([c, m]) => {
        if (m.error) throw m.error;
        setContratos(c);
        const s = Object.fromEntries(((m.data ?? []) as { codigo: string; contrato_id: string }[]).map((x) => [x.codigo, x.contrato_id]));
        setSalvos(s);
      })
      .catch((e) => setErro(mensagemErro(e)));
  }, []);

  async function escolher(f: File | undefined) {
    if (!f) return;
    setErro(null);
    setProgresso(null);
    const r = lerPlanilhaDescontos(await f.text());
    setLinhas(r.linhas);
    setAvisos(r.avisos);
    setMapa({ ...sugerirMapa(r.linhas, contratos ?? []), ...salvos });
  }

  const codigos = useMemo(() => {
    const m = new Map<string, { tipo: string; dicas: Set<string>; itens: number }>();
    for (const l of linhas ?? []) {
      const x = m.get(l.codigo) ?? { tipo: l.tipo, dicas: new Set<string>(), itens: 0 };
      x.dicas.add(l.cg);
      x.itens += l.itens.length;
      m.set(l.codigo, x);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [linhas]);

  const conf = useMemo(() => (linhas ?? []).map((l) => ({ l, c: conferirLinha(l) })), [linhas]);
  const itens = useMemo(
    () => (linhas ?? []).flatMap((l) => (mapa[l.codigo] ? l.itens.map((it) => montarItem(l, it, mapa[l.codigo])) : [])),
    [linhas, mapa],
  );
  const semMapa = (linhas ?? []).filter((l) => !mapa[l.codigo]).reduce((s, l) => s + l.itens.length, 0);
  const porStatus = useMemo(() => {
    const o: Partial<Record<StatusDesconto, { n: number; valor: number }>> = {};
    for (const i of itens) {
      const x = (o[i.status] ??= { n: 0, valor: 0 });
      x.n++;
      x.valor += i.valor_final;
    }
    return o;
  }, [itens]);

  async function mapear(codigo: string, contrato: string) {
    setMapa((m) => ({ ...m, [codigo]: contrato }));
    if (!contrato) return;
    const r = await supabase.from("mapa_unidades_historico").upsert({ codigo, contrato_id: contrato }, { onConflict: "codigo" });
    if (r.error) setErro(mensagemErro(r.error));
    else setSalvos((s) => ({ ...s, [codigo]: contrato }));
  }

  async function salvarSugestoes() {
    const novos = Object.entries(mapa).filter(([k, v]) => v && salvos[k] !== v);
    for (const [k, v] of novos) await mapear(k, v);
  }

  async function importar() {
    if (!window.confirm(`Importar ${itens.length} apontamento(s) do histórico? Itens já importados são pulados.`)) return;
    setRodando(true);
    setErro(null);
    await salvarSugestoes();
    const p = { feitos: 0, total: itens.length, novos: 0, existentes: 0, erros: [] as string[] };
    setProgresso({ ...p });
    for (const it of itens) {
      const r = await supabase.rpc("importar_desconto_historico", { p: it });
      if (r.error) p.erros.push(`${it.id_externo}: ${mensagemErro(r.error)}`);
      else if (r.data) p.novos++;
      else p.existentes++;
      p.feitos++;
      if (p.feitos % 10 === 0 || p.feitos === p.total) setProgresso({ ...p, erros: [...p.erros] });
    }
    setRodando(false);
  }

  async function desfazer() {
    if (!window.confirm("Apagar todo o histórico importado do AppSheet? Itens em que alguém já registrou etapa no sistema ficam.")) return;
    const r = await supabase.rpc("desfazer_importacao_historico");
    if (r.error) return setErro(mensagemErro(r.error));
    setProgresso(null);
    window.alert(`${r.data} apontamento(s) importado(s) apagado(s).`);
  }

  if (!contratos && !erro) return <Carregando />;
  const divergentes = conf.filter((x) => !x.c.confere);

  return (
    <>
      <p className="nota"><Link to="/descontos">← Descontos</Link></p>
      <Cabecalho
        titulo="Importar histórico do AppSheet"
        sub="Traz os descontos da aba “Desconto” da planilha do AppSheet: cada apontamento vira um apontamento do sistema, com notificação, defesa, decisão, compensação, recurso e envio à GAFCG quando a planilha registra. Importar de novo não duplica."
      >
        <button className="botao perigo" onClick={desfazer}>Desfazer importação</button>
      </Cabecalho>
      {erro && <Aviso tipo="erro">{erro}</Aviso>}

      <section className="painel">
        <h2>1. Arquivo</h2>
        <p className="nota">Na planilha: aba Desconto › Arquivo › Fazer download › Valores separados por vírgula (.csv).</p>
        <input type="file" accept=".csv,text/csv" aria-label="Escolher o CSV" disabled={rodando} onChange={(e) => void escolher(e.target.files?.[0])} />
        {avisos.map((a, i) => <Aviso key={i} tipo="alerta">{a}</Aviso>)}
        {linhas && (
          <div className="resumo-mon" style={{ marginTop: 10 }}>
            <div className="cartao-igq"><span className="lista-sub">Registros (unidade × trimestre)</span><strong className="igq-numero">{linhas.length}</strong><span>{codigos.length} unidade(s)</span></div>
            <div className="cartao-igq"><span className="lista-sub">Apontamentos</span><strong className="igq-numero">{linhas.reduce((s, l) => s + l.itens.length, 0)}</strong><span>{reais(conf.reduce((s, x) => s + x.c.apontado, 0))} apontados</span></div>
            <div className="cartao-igq"><span className="lista-sub">Efetivado (pela regra do sistema)</span><strong className="igq-numero">{reais(conf.reduce((s, x) => s + x.c.efetivado, 0))}</strong><span>planilha: {reais(linhas.reduce((s, l) => s + l.planilha.efetivado, 0))}</span></div>
          </div>
        )}
        {divergentes.length > 0 && (
          <Aviso tipo="alerta" titulo={`${divergentes.length} registro(s) com total diferente do da planilha`}>
            O sistema soma item por item: efetivado = apontado − acatado − compensado. Nestes registros, a coluna “Total Efetivado” da planilha não fecha com os próprios itens:
            <ul>
              {divergentes.map(({ l, c }) => (
                <li key={l.id}>{l.codigo} · {l.trimestre}º/{l.ano} (registro {l.id}): sistema {reais(c.efetivado)} × planilha {reais(l.planilha.efetivado)}</li>
              ))}
            </ul>
          </Aviso>
        )}
      </section>

      {linhas && (
        <section className="painel">
          <h2>2. Unidade da planilha → contrato do sistema</h2>
          <p className="nota">A sugestão usa o número do contrato que aparece na coluna C.G. O de-para fica guardado para as próximas importações.</p>
          <div className="tabela-rolagem">
            <table className="dados">
              <thead><tr><th>Código</th><th>Tipo</th><th>Na planilha (C.G)</th><th>Itens</th><th>Contrato no sistema</th></tr></thead>
              <tbody>
                {codigos.map(([cod, x]) => (
                  <tr key={cod}>
                    <td>{cod}</td>
                    <td>{x.tipo}</td>
                    <td className="lista-sub">{[...x.dicas].join(" · ")}</td>
                    <td className="num">{x.itens}</td>
                    <td>
                      <select aria-label={`Contrato para ${cod}`} value={mapa[cod] ?? ""} onChange={(e) => void mapear(cod, e.target.value)}>
                        <option value="">— não importar —</option>
                        {(contratos ?? []).map((c) => <option key={c.id} value={c.id}>{c.unidade?.sigla || c.unidade?.nome} · {c.numero}</option>)}
                      </select>
                      {mapa[cod] && salvos[cod] !== mapa[cod] && <span className="lista-sub"> sugestão</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(contratos ?? []).length === 0 && <Aviso tipo="info">Nenhum contrato cadastrado ainda. Cadastre em <Link to="/cadastros">Cadastros</Link>.</Aviso>}
        </section>
      )}

      {linhas && (
        <section className="painel">
          <h2>3. Conferir e importar</h2>
          <table className="dados">
            <thead><tr><th>Situação depois da importação</th><th>Itens</th><th>Valor atual</th></tr></thead>
            <tbody>
              {(Object.keys(porStatus) as StatusDesconto[]).map((s) => (
                <tr key={s}><td><Selo tipo={STATUS[s].selo}>{STATUS[s].rotulo}</Selo></td><td className="num">{porStatus[s]!.n}</td><td className="num">{reais(porStatus[s]!.valor)}</td></tr>
              ))}
            </tbody>
          </table>
          {semMapa > 0 && <Aviso tipo="info">{semMapa} apontamento(s) de unidades sem contrato escolhido ficam de fora (dá para importar depois).</Aviso>}
          <p className="nota">“Aplicado no repasse” = a planilha registra envio à GAFCG. Sem esse registro, o item fica na etapa em que parou e segue o fluxo normal no sistema.</p>
          <button className="botao primario" disabled={rodando || !itens.length} onClick={importar}>
            {rodando ? "Importando…" : `Importar ${itens.length} apontamento(s)`}
          </button>
          {progresso && (
            <Aviso tipo={progresso.erros.length ? "alerta" : progresso.feitos === progresso.total ? "ok" : "info"} titulo={`${progresso.feitos} de ${progresso.total}`}>
              {progresso.novos} importado(s), {progresso.existentes} já existia(m).
              {progresso.erros.length > 0 && <ul>{progresso.erros.slice(0, 20).map((e, i) => <li key={i}>{e}</li>)}</ul>}
            </Aviso>
          )}
        </section>
      )}
    </>
  );
}
